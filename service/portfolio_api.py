"""Local, append-only county portfolio revisions with optimistic concurrency."""
from contextlib import contextmanager
from datetime import date, datetime, timezone
from decimal import Decimal
import json
from hashlib import sha256
import logging
from pathlib import Path
import sqlite3
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from starlette.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from kendal.contract import canonical_hash, canonical_json, decimal_text
from .kendal_api import _require_local
from .store import ApiError

SCHEMA = """
CREATE TABLE IF NOT EXISTS snapshots (
 id TEXT PRIMARY KEY, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS revisions (
 seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, parent_id TEXT REFERENCES revisions(id),
 snapshot_id TEXT NOT NULL REFERENCES snapshots(id), created_at TEXT NOT NULL,
 payload TEXT NOT NULL, checksum TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS collections (
 id TEXT PRIMARY KEY, status TEXT NOT NULL, snapshot_id TEXT REFERENCES snapshots(id), message TEXT
);
"""


@contextmanager
def database(root, *, write=False):
    db = sqlite3.connect(root / "portfolio.sqlite3", timeout=15)
    try:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db
        db.commit()
    finally:
        db.close()


def initialize(root):
    with database(root, write=True) as db:
        db.executescript(SCHEMA)
        if "source_job_id" not in {row["name"] for row in db.execute("PRAGMA table_info(collections)")}:
            db.execute("ALTER TABLE collections ADD COLUMN source_job_id TEXT")
        if "cutoff" not in {row["name"] for row in db.execute("PRAGMA table_info(collections)")}:
            db.execute("ALTER TABLE collections ADD COLUMN cutoff TEXT")
        db.execute("UPDATE collections SET status='failed',message=? WHERE status='running'",
                   ("Layanan dimulai ulang. Jalankan kembali pengumpulan.",))


def get_snapshot(db, snapshot_id):
    row = db.execute("SELECT payload FROM snapshots WHERE id=?", (snapshot_id,)).fetchone()
    if not row:
        raise ApiError(404, "unknown_snapshot", "Pilih snapshot yang telah dikumpulkan.")
    return json.loads(row[0])


def get_record(db, version_id):
    row = db.execute("SELECT payload, checksum FROM revisions WHERE id=?", (version_id,)).fetchone()
    if not row:
        raise ApiError(404, "unknown_revision", "Versi portofolio tidak ditemukan.")
    try:
        record = json.loads(row[0])
        intact = canonical_hash(record) == row[1]
    except (ValueError, TypeError):
        intact = False
    if not intact:
        raise ApiError(503, "portfolio_integrity", "Checksum versi portofolio tidak cocok.")
    return record


def start_job(root, cutoff=None):
    if cutoff is not None:
        try:
            cutoff = date.fromisoformat(cutoff).isoformat()
        except ValueError:
            raise ApiError(422, "invalid_cutoff", "Gunakan tanggal cutoff berformat YYYY-MM-DD.") from None
    with database(root, write=True) as db:
        job = db.execute("SELECT * FROM collections WHERE status='running' LIMIT 1").fetchone()
        if job:
            if job["cutoff"] != cutoff:
                raise ApiError(409, "collection_running", "Pengumpulan dengan cutoff lain sedang berlangsung.")
            return dict(job), False
        identifier = uuid4().hex
        db.execute("INSERT INTO collections(id,status,cutoff) VALUES(?,'running',?)", (identifier, cutoff))
        return {"id": identifier, "status": "running"}, True


def collect(root, job_id, cutoff=None):
    try:
        from .bps_source import collect_snapshot
        snapshot = collect_snapshot(cutoff=cutoff)
        sid = snapshot["snapshot_id"]
        with database(root, write=True) as db:
            db.execute("INSERT OR IGNORE INTO snapshots VALUES(?,?)", (sid, canonical_json(snapshot)))
            db.execute("UPDATE collections SET status='completed',snapshot_id=?,source_job_id=? WHERE id=?",
                       (sid, str(snapshot["job_id"]), job_id))
            return get_snapshot(db, sid)
    except Exception as error:
        logging.getLogger(__name__).exception("BPS collection failed for %s", job_id)
        message = str(error)[:500] if isinstance(error, (ValueError, RuntimeError)) else "Periksa log job dan koneksi Opini/BPS."
        with database(root, write=True) as db:
            db.execute("UPDATE collections SET status='failed',message=? WHERE id=?", (message, job_id))
        return None


def parse_body(raw):
    keys = {"snapshot_id", "parent_id", "projects", "facilities"}
    if (not isinstance(raw, dict) or not keys <= raw.keys() or raw.keys() - keys - {"baseline_policy"}
            or not isinstance(raw["snapshot_id"], str)
            or raw["parent_id"] is not None and not isinstance(raw["parent_id"], str)
            or any(not isinstance(raw[k], list) for k in ("projects", "facilities"))
            or raw.get("baseline_policy", "observed_only") not in ("observed_only", "constant_real")):
        raise ApiError(422, "invalid_portfolio", "Periksa snapshot, versi induk, proyek, fasilitas, dan kebijakan baseline.")
    return {"baseline_policy": "observed_only", **raw}


def simulate(snapshot, submission):
    from .portfolio_model import calculate
    try:
        return calculate(snapshot | {"baseline_policy": submission["baseline_policy"]},
                         submission["projects"], submission["facilities"])
    except (ValueError, TypeError, ArithmeticError, KeyError) as error:
        raise ApiError(422, "invalid_project", str(error)[:500]) from error


def marginals(parent, result, submission):
    comparable = parent is None or all(parent[k] == submission[k] for k in ("snapshot_id", "baseline_policy")) and (
        parent["result"]["method_version"] == result["method_version"])
    former = {r["year"]: r for r in parent["result"]["annual"]} if parent else {}
    current = {r["year"]: r for r in result["annual"]}
    values = {}
    for year in sorted(former.keys() | current.keys()):
        previous_row = former.get(year, {"delta": "0"})
        current_row = current.get(year, {"delta": "0"})
        complete = all(row.get("delta_status") != "partial" for row in (previous_row, current_row))
        before, after = previous_row["delta"], current_row["delta"]
        values[str(year)] = (decimal_text(Decimal(str(after)) - Decimal(str(before)))
                             if comparable and complete and before is not None and after is not None else None)
    return values


def revision(root, raw, *, preview=False):
    submission = parse_body(raw)
    with database(root) as db:
        snapshot = get_snapshot(db, submission["snapshot_id"])
    result = simulate(snapshot, submission)
    comparison = {}
    if any(f.get("selected") for f in submission["facilities"]):
        off = [{**f, "selected": False} for f in submission["facilities"]]
        without = simulate(snapshot, {**submission, "facilities": off})
        before = {row["year"]: row for row in without["annual"]}
        for row in result["annual"]:
            reference = before.get(row["year"])
            if reference is None:
                continue
            a, b = reference["delta"], row["delta"]
            complete = all(r.get("delta_status") != "partial" for r in (reference, row))
            comparison[str(row["year"])] = {
                "projects_only": a, "with_facilities": b,
                "difference": decimal_text(Decimal(str(b)) - Decimal(str(a)))
                if complete and a is not None and b is not None else None,
            }
    identifier = "portfolio-" + canonical_hash({"input": submission, "method": result["method_version"]})
    with database(root, write=not preview) as db:
        if not preview and db.execute("SELECT 1 FROM revisions WHERE id=?", (identifier,)).fetchone():
            return get_record(db, identifier)
        latest = db.execute("SELECT id FROM revisions ORDER BY seq DESC LIMIT 1").fetchone()
        if (latest[0] if latest else None) != submission["parent_id"]:
            raise ApiError(409, "stale_parent", "Versi aktif sudah berubah. Muat ulang dan bandingkan perubahan.")
        parent = get_record(db, latest[0]) if latest else None
        deltas = marginals(parent, result, submission)
        marginal_year = int(next(reversed(deltas))) if deltas else None
        record = {**submission, "result": result, "marginal_by_year": deltas, "marginal_year": marginal_year,
                  "marginal_delta": deltas.get(str(marginal_year))}
        if comparison:
            record["facility_comparison"] = comparison
        if preview:
            return record
        now = datetime.now(timezone.utc).isoformat()
        record.update(id=identifier, created_at=now)
        db.execute("INSERT INTO revisions(id,parent_id,snapshot_id,created_at,payload,checksum) VALUES(?,?,?,?,?,?)",
                   (identifier, submission["parent_id"], submission["snapshot_id"], now, canonical_json(record), canonical_hash(record)))
        return record


def state(root):
    with database(root) as db:
        snapshots = [json.loads(r[0]) for r in db.execute("SELECT payload FROM snapshots ORDER BY rowid DESC")]
        rows = db.execute("""SELECT id,parent_id,snapshot_id,created_at,
                          json_extract(payload,'$.marginal_delta') AS marginal_delta,
                          json_extract(payload,'$.marginal_year') AS marginal_year
                          FROM revisions ORDER BY seq DESC""").fetchall()
        job = db.execute("SELECT * FROM collections ORDER BY rowid DESC LIMIT 1").fetchone()
        return {"snapshots": snapshots, "versions": [dict(r) for r in rows],
                "head": get_record(db, rows[0]["id"]) if rows else None, "collection": dict(job) if job else None}


def local(request: Request):
    _require_local(request)


def portfolio_router(json_body):
    router = APIRouter(dependencies=[Depends(local)])

    @router.get("/state")
    def read_state(request: Request):
        return state(request.app.state.store.root)

    @router.get("/snapshots/{identifier}")
    def snapshot_detail(identifier: str, request: Request):
        with database(request.app.state.store.root) as db:
            return get_snapshot(db, identifier)

    @router.get("/snapshots/{identifier}/files/{name}")
    def download_evidence(identifier: str, name: str, request: Request):
        types = {"observasi.csv": "text/csv", "sumber.csv": "text/csv", "cakupan.csv": "text/csv",
                 "laporan.md": "text/markdown", "manifest.json": "application/json"}
        if name not in types:
            raise ApiError(404, "unknown_evidence", "Berkas bukti tidak tersedia.")
        with database(request.app.state.store.root) as db:
            snapshot = get_snapshot(db, identifier)
        folder = snapshot.get("package_path")
        if not folder or not Path(folder).is_absolute():
            raise ApiError(404, "missing_evidence", "Direktori paket sumber tidak tersedia.")
        path = (Path(folder) / name).resolve()
        if path.parent != Path(folder).resolve() or not path.is_file():
            raise ApiError(404, "missing_evidence", "Berkas bukti tidak ditemukan pada arsip lokal.")
        manifest = (path.parent / "manifest.json").read_bytes()
        if (sha256(manifest).hexdigest() != snapshot["manifest_sha256"]
                or name != "manifest.json" and sha256(path.read_bytes()).hexdigest() != json.loads(manifest)["files"].get(name)):
            raise ApiError(503, "evidence_integrity", "Checksum bukti berbeda dari snapshot yang disimpan.")
        return FileResponse(path, media_type=types[name], filename=name, headers={"Cache-Control": "no-store"})

    @router.post("/collections", status_code=202)
    def begin(request: Request, background: BackgroundTasks, cutoff: str | None = None):
        root = request.app.state.store.root
        job, new = start_job(root, cutoff)
        if new:
            background.add_task(collect, root, job["id"], cutoff)
        return job

    @router.get("/collections/{identifier}")
    def status(identifier: str, request: Request):
        with database(request.app.state.store.root) as db:
            row = db.execute("SELECT * FROM collections WHERE id=?", (identifier,)).fetchone()
            if row:
                return dict(row)
        raise ApiError(404, "unknown_job", "Job pengumpulan tidak ditemukan.")

    @router.post("/collect")
    def run_collection(request: Request, cutoff: str | None = None):
        root = request.app.state.store.root
        job, new = start_job(root, cutoff)
        if not new:
            raise ApiError(409, "collection_running", "Pengumpulan sedang berjalan.")
        snapshot = collect(root, job["id"], cutoff)
        if snapshot is None:
            raise ApiError(503, "collection_failed", status(job["id"], request)["message"])
        return snapshot

    @router.post("/preview")
    async def preview(request: Request):
        return await run_in_threadpool(revision, request.app.state.store.root, await json_body(request), preview=True)

    @router.post("/versions")
    async def commit(request: Request):
        return await run_in_threadpool(revision, request.app.state.store.root, await json_body(request))

    @router.get("/versions/{identifier}")
    @router.get("/versions/{identifier}/export/json")
    def archived(identifier: str, request: Request):
        with database(request.app.state.store.root) as db:
            return get_record(db, identifier)

    @router.post("/versions/{identifier}/replay")
    def replay(identifier: str, request: Request):
        with database(request.app.state.store.root) as db:
            record = get_record(db, identifier)
            snapshot = get_snapshot(db, record["snapshot_id"])
        result = simulate(snapshot, record)
        if result["method_version"] != record["result"]["method_version"]:
            raise ApiError(409, "method_unavailable", "Versi metode historis belum tersedia untuk replay.")
        return {"version_id": identifier, "matches": canonical_hash(result) == canonical_hash(record["result"])}

    return router
