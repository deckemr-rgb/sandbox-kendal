"""Router impor proposal Kendal v4 (KS-34, K09): POST /proposals/import dan POST /proposals/{id}/confirm.

Pabrik ``proposal_import_router(json_body, *, root=None, prefix="")``: koordinator mendaftarkannya di service.app dengan
prefix ``/v4/kendal`` dan ``/api/v4/kendal``. Unggahan memakai JSON berisi ``content_base64`` di samping bidang
``ProposalImportRequest`` (``size_bytes`` harus sama dengan panjang hasil dekode), dibaca dari stream dengan batas ukuran
sendiri. Berkas tidak disimpan: hanya hash, metadata, hasil ekstraksi (kutipan dengan data pribadi disamarkan) dan draf,
pada SQLite append-only milik modul ini (``proposal-import-v4.sqlite3`` di direktori runtime), terpisah dari store v4.
"""
import base64
import binascii
import hashlib
import json
import os
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from kendal import contract_v4
from kendal.contract import canonical_json
from kendal.intake import CONTENT_TYPES, ExtractionError, MAX_FILE_BYTES, ReadError, confirm, extract
from kendal.intake import rules

from .kendal_api import NO_STORE, _require_local
from .store import ApiError

ROOT = Path(__file__).resolve().parents[1]
DB_NAME = "proposal-import-v4.sqlite3"
MAX_BODY = MAX_FILE_BYTES * 4 // 3 + 8192
SCHEMA = """
CREATE TABLE IF NOT EXISTS imports (import_id TEXT PRIMARY KEY, created_at TEXT NOT NULL, content_sha256 TEXT NOT NULL,
  record TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS drafts (draft_ref TEXT PRIMARY KEY, import_id TEXT NOT NULL REFERENCES imports,
  seq INTEGER NOT NULL, payload_sha256 TEXT NOT NULL, created_at TEXT NOT NULL, draft TEXT NOT NULL,
  UNIQUE (import_id, seq), UNIQUE (import_id, payload_sha256));
CREATE TRIGGER IF NOT EXISTS imports_no_update BEFORE UPDATE ON imports BEGIN SELECT RAISE(ABORT, 'append-only'); END;
CREATE TRIGGER IF NOT EXISTS imports_no_delete BEFORE DELETE ON imports BEGIN SELECT RAISE(ABORT, 'append-only'); END;
CREATE TRIGGER IF NOT EXISTS drafts_no_update BEFORE UPDATE ON drafts BEGIN SELECT RAISE(ABORT, 'append-only'); END;
CREATE TRIGGER IF NOT EXISTS drafts_no_delete BEFORE DELETE ON drafts BEGIN SELECT RAISE(ABORT, 'append-only'); END;
"""


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class ImportStore:
    def __init__(self, directory):
        self.path = Path(directory) / DB_NAME

    def _db(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=15, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.executescript(SCHEMA)
        return db

    def put_import(self, import_id, content_sha256, record):
        db = self._db()
        try:
            db.execute("INSERT OR IGNORE INTO imports VALUES (?, ?, ?, ?)",
                       (import_id, _now(), content_sha256, canonical_json(record)))
        finally:
            db.close()

    def get_import(self, import_id):
        db = self._db()
        try:
            row = db.execute("SELECT record FROM imports WHERE import_id = ?", (import_id,)).fetchone()
        finally:
            db.close()
        return json.loads(row["record"]) if row else None

    def add_draft(self, import_id, draft):
        text = json.dumps(draft, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
        digest = hashlib.sha256(text.encode()).hexdigest()
        db = self._db()
        try:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT draft_ref FROM drafts WHERE import_id = ? AND payload_sha256 = ?",
                             (import_id, digest)).fetchone()
            if row:
                db.execute("COMMIT")
                return row["draft_ref"]
            seq = db.execute("SELECT COALESCE(MAX(seq), 0) + 1 FROM drafts WHERE import_id = ?",
                             (import_id,)).fetchone()[0]
            ref = f"draf-{import_id.removeprefix('impor-')}-{seq}"
            db.execute("INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?)", (ref, import_id, seq, digest, _now(), text))
            db.execute("COMMIT")
            return ref
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise
        finally:
            db.close()


def _json(value, *, status=200):
    return Response(canonical_json(value), status_code=status, media_type="application/json", headers=NO_STORE)


def _invalid(fields, message="Isian tidak sah."):
    return ApiError(422, "invalid_input", message, {key[:180]: value for key, value in fields.items()})


def _schema_fields(name, body):
    """Peta nama kolom -> pesan dari pelanggaran skema; properti berlebih/wajib dinamai, bukan "$"."""
    fields = {}
    for path, message in list(contract_v4.schema_errors(name, body, api=True).items())[:50]:
        names = re.findall(r"'([^']+)'", message) if path == "$" else [path]
        for item in names or [path]:
            fields[item] = "properti tidak dikenal" if "unexpected" in message else "isian tidak sesuai kontrak"
    return fields


async def _read_upload(request):
    length = request.headers.get("content-length")
    too_large = ApiError(413, "payload_too_large", f"Batas unggahan adalah {MAX_FILE_BYTES // 1024 // 1024} MiB.")
    if length is not None and (not length.isascii() or not length.isdecimal() or len(length) > 12):
        raise ApiError(400, "invalid_content_length", "Panjang permintaan tidak sah.")
    if length is not None and int(length) > MAX_BODY:
        raise too_large
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/json":
        raise ApiError(415, "unsupported_media_type", "Gunakan application/json.")
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > MAX_BODY:
            raise too_large
        payload.extend(chunk)
    try:
        body = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise ApiError(400, "invalid_json", "Isi permintaan harus berupa JSON UTF-8 yang sah.") from None
    if not isinstance(body, dict):
        raise _invalid({"$": "permintaan harus berupa objek"})
    return body


def _safe_filename(name):
    base = re.split(r"[\\/]", name)[-1][:120]
    return rules.mask_pii(base)


def proposal_import_router(json_body, *, root=None, prefix="", language_model_fn=None):
    """Bangun router impor. ``root``: direktori DB (bawaan SANDBOX_RUNTIME_DIR, lalu <repo>/.runtime)."""
    router = APIRouter(prefix=prefix)
    directory = Path(root or os.environ.get("SANDBOX_RUNTIME_DIR") or ROOT / ".runtime")
    store = ImportStore(directory)

    @router.post("/proposals/import", status_code=201)
    async def import_proposal(request: Request):
        _require_local(request)
        body = await _read_upload(request)
        encoded = body.pop("content_base64", None)
        errors = _schema_fields("ProposalImportRequest", body)
        if errors:
            raise _invalid(errors)
        if body["size_bytes"] > MAX_FILE_BYTES:
            raise ApiError(413, "payload_too_large", f"Batas unggahan adalah {MAX_FILE_BYTES // 1024 // 1024} MiB.")
        if not isinstance(encoded, str) or not encoded:
            raise _invalid({"content_base64": "isi berkas wajib (base64)"})
        try:
            content = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError):
            raise _invalid({"content_base64": "base64 tidak sah"}) from None
        if len(content) != body["size_bytes"]:
            raise _invalid({"size_bytes": "tidak sama dengan panjang isi berkas"})

        def work():
            try:
                response, internal = extract(content, body["content_type"], body["filename"],
                                             use_language_model=body["use_language_model"],
                                             language_model_fn=language_model_fn)
            except ReadError as error:
                if error.code == "terlalu_besar":
                    raise ApiError(413, "payload_too_large", error.message) from None
                field = "content_type" if error.code == "tipe_tidak_cocok" else "content_base64"
                raise _invalid({field: error.message}, "Berkas tidak dapat diproses.") from None
            record = {"response": response, "internal": internal, "meta": {
                "filename": _safe_filename(body["filename"]), "content_type": body["content_type"],
                "size_bytes": len(content), "use_language_model": body["use_language_model"]}}
            store.put_import(response["import_id"], hashlib.sha256(content).hexdigest(), record)
            return response

        return _json(await run_in_threadpool(work), status=201)

    async def confirm_proposal(request, path_id=None):
        _require_local(request)
        body = await json_body(request)
        errors = _schema_fields("ProposalConfirmRequest", body)
        if errors:
            raise _invalid(errors)
        if path_id is not None and path_id != body["import_id"]:
            raise _invalid({"import_id": "tidak sama dengan id pada alamat"})
        if not body["confirmed"]:
            raise _invalid({"confirmed": "tidak ada field yang dikonfirmasi"})

        def work():
            record = store.get_import(body["import_id"])
            if record is None:
                raise ApiError(404, "import_not_found", "Impor tidak ditemukan.")
            try:
                draft, rejected = confirm(record, body["confirmed"])
            except ExtractionError as error:
                raise _invalid(error.fields) from None
            if not draft:
                raise _invalid({item["field"]: item["reason"] for item in rejected})
            ref = store.add_draft(body["import_id"], {"import_id": body["import_id"], "fields": draft})
            result = {"draft_ref": ref, "rejected": rejected}
            contract_v4.validate("ProposalConfirmResponse", result, api=True)
            return result

        return _json(await run_in_threadpool(work))

    @router.post("/proposals/confirm")
    async def confirm_body(request: Request):
        return await confirm_proposal(request)

    @router.post("/proposals/{import_id}/confirm")
    async def confirm_path(request: Request, import_id: str):
        return await confirm_proposal(request, import_id)

    return router
