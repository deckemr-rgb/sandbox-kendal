"""HTTP and immutable result archive for baseline and macro scenario comparisons."""

from contextlib import closing, contextmanager
import json
import re
import sqlite3

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from kendal.contract import canonical_hash, canonical_json

from .atlas_macro_series import regional_series
from .kendal_api import _require_local
from .kendal_macro import (
    compare_macro, macro_model_version, official_snapshot, parse_input, port_cost_reference, port_example, snapshot_response,
)
from .port_calibration import port_calibration
from .port_evidence import HEADERS, MAX_FILE, csv_template, read_port_evidence, save_port_evidence
from .store import ApiError

NO_STORE = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
RUN_ID = re.compile(r"macro-[0-9a-f]{64}")
ARCHIVE_SCHEMA = """
CREATE TABLE IF NOT EXISTS macro_runs (
    run_id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, example TEXT NOT NULL,
    result TEXT NOT NULL, result_hash TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS macro_runs_no_update BEFORE UPDATE ON macro_runs
BEGIN SELECT RAISE(ABORT, 'immutable macro run'); END;
CREATE TRIGGER IF NOT EXISTS macro_runs_no_delete BEFORE DELETE ON macro_runs
BEGIN SELECT RAISE(ABORT, 'immutable macro run'); END;
"""


@contextmanager
def _database(root):
    try:
        with closing(sqlite3.connect(root / "kendal-macro.sqlite3", timeout=5)) as db:
            db.executescript(ARCHIVE_SCHEMA)
            with db:
                yield db
    except (OSError, sqlite3.Error):
        raise ApiError(503, "macro_archive_unavailable", "Arsip run ekonomi tidak dapat diakses.") from None


def _evidence(root, request):
    try:
        return {key: read_port_evidence(root, key, id) for key, id in sorted(request.get("port_evidence", {}).items())}
    except (OSError, sqlite3.Error):
        raise ApiError(503, "port_import_unavailable", "Penyimpanan impor Pelabuhan Kendal tidak dapat diakses.") from None


def _calculate(root, submission):
    request = parse_input(submission)
    snapshot = official_snapshot()
    example = port_example() if request.get("example_id") else None
    result = compare_macro(request, snapshot, example, _evidence(root, request))
    return result, snapshot, example


def _archive(root, submission):
    result, snapshot, example = _calculate(root, submission)
    with _database(root) as db:
        db.execute("INSERT OR IGNORE INTO macro_runs VALUES (?, ?, ?, ?, ?)", (
            result["run_id"], canonical_json(snapshot), canonical_json(example),
            canonical_json(result), canonical_hash(result),
        ))
    saved, _, _ = _read(root, result["run_id"])
    if saved != result:
        raise ApiError(409, "macro_run_mismatch", "Versi model menghasilkan isi berbeda untuk run yang sudah disimpan.")
    return saved


def _read(root, run_id):
    if not RUN_ID.fullmatch(run_id):
        raise ApiError(404, "macro_run_not_found", "Run ekonomi tidak ditemukan.")
    with _database(root) as db:
        row = db.execute("SELECT snapshot, example, result, result_hash FROM macro_runs WHERE run_id = ?", (run_id,)).fetchone()
    if row is None:
        raise ApiError(404, "macro_run_not_found", "Run ekonomi tidak ditemukan.")
    raw_snapshot, raw_example, raw_result, digest = row
    try:
        snapshot = json.loads(raw_snapshot)
        example = json.loads(raw_example)
        result = json.loads(raw_result)
        snapshot_hash = canonical_hash({key: value for key, value in snapshot.items()
                                        if key not in ("snapshot_id", "manifest_hash")})
        pinned_run_id = "macro-" + canonical_hash({
            "snapshot_id": snapshot["snapshot_id"], "model_version": result["model_version"],
            "input": result["input"], "example": example,
        })
        integrity = (run_id == result["run_id"] == pinned_run_id
                     and snapshot["snapshot_id"] == result["snapshot_id"] == "kendal-macro-" + snapshot_hash
                     and snapshot["manifest_hash"] == snapshot_hash and canonical_hash(result) == digest)
    except (TypeError, KeyError, ValueError):
        integrity = False
    if not integrity:
        raise ApiError(503, "macro_archive_integrity_error", "Isi arsip run ekonomi tidak cocok dengan hash.")
    return result, snapshot, example


def _json(value, *, headers=NO_STORE):
    return Response(canonical_json(value), media_type="application/json", headers=headers)


def _local_access(request: Request):
    _require_local(request)


def kendal_macro_router(json_body):
    router = APIRouter()
    local = APIRouter(dependencies=[Depends(_local_access)])

    @router.get("/snapshot")
    def snapshot():
        return _json(snapshot_response())

    @router.get("/atlas-series")
    def atlas_series():
        return _json(regional_series(official_snapshot()["cutoff"]))

    @router.get("/port-calibration")
    def port_calibration_reference():
        return _json(port_calibration())

    @local.get("/port-cost-reference")
    def phase_cost():
        reference = port_cost_reference()
        if reference is None:
            raise ApiError(404, "port_cost_reference_unavailable", "Data biaya tahap pertama belum tersedia.")
        return _json(reference)

    @local.get("/port-import/{kind}/template")
    def import_template(kind: str):
        if kind not in HEADERS:
            raise ApiError(404, "port_template_unknown", "Jenis templat tidak ditemukan.")
        return Response(csv_template(kind), media_type="text/csv", headers=NO_STORE | {
            "Content-Disposition": f'attachment; filename="pelabuhan-kendal-{kind}.csv"'})

    @local.post("/port-import/{kind}/{file_type}")
    async def port_import(request: Request, kind: str, file_type: str):
        types = {"csv": "text/csv", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
        if kind not in HEADERS or request.headers.get("content-type", "").split(";", 1)[0] != types.get(file_type):
            raise ApiError(415, "invalid_port_import_type", "Gunakan jenis data yang tersedia dan berkas CSV atau XLSX.")
        length = request.headers.get("content-length")
        if length is not None and (not length.isascii() or not length.isdecimal() or len(length) > 12):
            raise ApiError(400, "invalid_content_length", "Panjang permintaan tidak sah.")
        if length is not None and int(length) > MAX_FILE:
            raise ApiError(413, "port_import_too_large", "Ukuran maksimum setiap berkas adalah 5 MiB.")
        payload = bytearray()
        async for chunk in request.stream():
            if len(payload) + len(chunk) > MAX_FILE:
                raise ApiError(413, "port_import_too_large", "Ukuran maksimum setiap berkas adalah 5 MiB.")
            payload.extend(chunk)
        try:
            return _json(await run_in_threadpool(save_port_evidence, request.app.state.store.root, kind, file_type, bytes(payload)))
        except (OSError, sqlite3.Error):
            raise ApiError(503, "port_import_unavailable", "Penyimpanan impor Pelabuhan Kendal tidak dapat diakses.") from None

    @local.post("/simulate")
    async def simulate(request: Request):
        body = await json_body(request)
        result = await run_in_threadpool(_archive, request.app.state.store.root, body)
        return _json(result)

    @local.post("/preview")
    async def preview(request: Request):
        body = await json_body(request)
        result, _, _ = await run_in_threadpool(_calculate, request.app.state.store.root, body)
        return _json(result)

    @local.get("/runs/{run_id}")
    def result(request: Request, run_id: str):
        saved, _, _ = _read(request.app.state.store.root, run_id)
        return _json(saved)

    @local.post("/runs/{run_id}/replay")
    def replay(request: Request, run_id: str):
        saved, vintage, example = _read(request.app.state.store.root, run_id)
        if saved["model_version"] != macro_model_version(saved["input"]):
            raise ApiError(409, "macro_model_version_unavailable", "Versi model untuk menghitung ulang run ini tidak tersedia.")
        if compare_macro(saved["input"], vintage, example, _evidence(request.app.state.store.root, saved["input"])) != saved:
            raise ApiError(409, "macro_replay_mismatch", "Hasil hitung ulang berbeda dari arsip.")
        return _json(saved)

    @local.get("/runs/{run_id}/export/json")
    def export(request: Request, run_id: str):
        saved, _, _ = _read(request.app.state.store.root, run_id)
        return _json(saved, headers=NO_STORE | {"Content-Disposition": f'attachment; filename="{run_id}.json"'})

    router.include_router(local)
    return router
