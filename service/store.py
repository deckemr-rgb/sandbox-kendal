"""Immutable scenario versions and atomic run transitions in the local SQLite store."""

from contextlib import contextmanager
import json
import re
from pathlib import Path
import sqlite3
from uuid import uuid4

from kendal.contract import canonical_hash, canonical_json, scenario_errors, validate
from kendal.data import require_exportable, validate_snapshot

MAX_ATTEMPTS = 3
SHARED_FACTORS = ("demand_multiplier", "fx_multiplier", "sedimentation_multiplier",
                  "coastal_risk_multiplier")
VERSION_SUFFIX = re.compile(r"/versions/[0-9]+$")
BASIS = ("project_version", "snapshot_id", "start_year", "end_year",
         "real_base_year", "currency", "price_mode", "seed")
MODEL_VERSIONS = {name: f"{name}.v1" for name in
                  ("forecast", "activity", "data", "finance", "regional", "environment", "risk")}

SCHEMA = """
CREATE TABLE IF NOT EXISTS snapshots (
    snapshot_id TEXT PRIMARY KEY, manifest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scenarios (
    scenario_version_id TEXT PRIMARY KEY,
    scenario_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    spec TEXT NOT NULL,
    UNIQUE (scenario_id, version)
);
CREATE TABLE IF NOT EXISTS runs (
    sequence INTEGER PRIMARY KEY,
    run_id TEXT UNIQUE NOT NULL,
    input_hash TEXT NOT NULL,
    attempt INTEGER NOT NULL CHECK (attempt >= 1),
    retry_of TEXT UNIQUE REFERENCES runs(run_id),
    status TEXT NOT NULL CHECK (status IN ('queued','running','failed','partial','succeeded')),
    payload TEXT NOT NULL,
    claim_id TEXT,
    error TEXT,
    result TEXT,
    UNIQUE (input_hash, attempt),
    CHECK ((status = 'running') = (claim_id IS NOT NULL)),
    CHECK ((status = 'failed') = (error IS NOT NULL)),
    CHECK ((status IN ('partial', 'succeeded')) = (result IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS run_queue ON runs(status, sequence);
"""


class ApiError(Exception):
    def __init__(self, status, code, message, fields=None, *, run_id=None):
        super().__init__(code)
        self.status = status
        self.body = {"code": code, "message": message, "fields": fields or {}}
        if run_id is not None:
            self.body["run_id"] = run_id


def check_exportable(snapshot):
    try:
        return require_exportable(snapshot)
    except PermissionError:
        raise ApiError(403, "evidence_export_blocked", "Izin ekspor bukti belum tersedia.") from None


def _state(row):
    result = {key: row[key] for key in ("run_id", "status", "input_hash", "attempt")}
    if row["error"] is not None:
        result["error"] = json.loads(row["error"])
    return result


def _run_row(db, run_id):
    row = db.execute("SELECT * FROM runs WHERE run_id = ?", (run_id,)).fetchone()
    if row is None:
        raise ApiError(404, "run_not_found", "Run tidak ditemukan.")
    return row


def _version(db, version_id):
    row = db.execute("SELECT spec FROM scenarios WHERE scenario_version_id = ?", (version_id,)).fetchone()
    return json.loads(row["spec"]) if row else None


def _put_version(db, scenario):
    db.execute("INSERT INTO scenarios VALUES (?, ?, ?, ?)", (
        scenario["scenario_version_id"], scenario["scenario_id"], scenario["scenario_version"],
        canonical_json(scenario),
    ))


def _insert_attempt(db, run_id, input_hash, attempt, payload, retry_of=None):
    db.execute("""
        INSERT INTO runs (run_id, input_hash, attempt, retry_of, payload, status)
        VALUES (?, ?, ?, ?, ?, 'queued')
        """, (run_id, input_hash, attempt, retry_of, payload))
    return _state(_run_row(db, run_id))


class Store:
    def __init__(self, root, source, code_ref):
        self.root = Path(root).resolve()
        self.path = self.root / "service.sqlite3"
        self.source = json.loads(canonical_json(source))
        self.snapshot_id = self.source["snapshot"]["snapshot_id"]
        self.code_ref = code_ref
        self.fixture_hash = canonical_hash(self.source)
        self.inputs = json.loads(canonical_json(self.source["inputs"]))
        if "forecast_history" in self.source:
            self.inputs.setdefault("forecast", {})["history"] = self.source["forecast_history"]
        self.inputs_hash = canonical_hash(self.inputs)
        self.real_base_year = self.inputs.get("finance", {}).get(
            "price_base_year", self.source["scenarios"][0]["real_base_year"])

    @contextmanager
    def connect(self, *, write=False):
        db = sqlite3.connect(self.path, timeout=10)
        try:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys = ON")
            db.execute("PRAGMA synchronous = FULL")
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def initialize(self):
        snapshot = self.source["snapshot"]
        validate_snapshot(snapshot)
        validate("ProjectSpec", self.source["project"])
        for scenario in self.source["scenarios"]:
            if scenario_errors(scenario) or scenario["real_base_year"] != self.real_base_year:
                raise ValueError("Fixture ScenarioSpec is invalid")
        self.root.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("PRAGMA journal_mode = WAL")
            db.executescript(SCHEMA)
        with self.connect(write=True) as db:
            manifest = canonical_json(snapshot)
            db.execute("INSERT OR IGNORE INTO snapshots VALUES (?, ?)", (self.snapshot_id, manifest))
            row = db.execute("SELECT manifest FROM snapshots WHERE snapshot_id = ?",
                             (self.snapshot_id,)).fetchone()
            if row["manifest"] != manifest:
                raise ValueError("Snapshot ID is already bound to another manifest")
            for scenario in self.source["scenarios"]:
                saved = _version(db, scenario["scenario_version_id"])
                if saved is None:
                    _put_version(db, scenario)
                elif saved != scenario:
                    raise ValueError("Fixture scenario ID is already bound to another version")

    def _snapshot(self, db, snapshot_id, *, expose=True):
        row = db.execute("SELECT manifest FROM snapshots WHERE snapshot_id = ?", (snapshot_id,)).fetchone()
        if row is None:
            raise ApiError(404, "snapshot_not_found", "Snapshot tidak ditemukan.")
        snapshot = json.loads(row["manifest"])
        if expose:
            check_exportable(snapshot)
        return snapshot

    def snapshot(self, snapshot_id):
        with self.connect() as db:
            return self._snapshot(db, snapshot_id)

    def scenarios(self, scenario_id=None):
        clause, params = (" WHERE scenario_id = ?", (scenario_id,)) if scenario_id is not None else ("", ())
        with self.connect() as db:
            result = [json.loads(row["spec"]) for row in db.execute(
                "SELECT spec FROM scenarios" + clause + " ORDER BY scenario_id, version", params)]
            for snapshot_id in sorted({row["snapshot_id"] for row in result}):
                self._snapshot(db, snapshot_id)
        if scenario_id is not None and not result:
            raise ApiError(404, "scenario_not_found", "Skenario tidak ditemukan.")
        return result

    def version(self, scenario_id, version):
        with self.connect() as db:
            scenario = _version(db, f"{scenario_id}@{version}")
            if scenario is None:
                raise ApiError(404, "scenario_not_found", "Versi skenario tidak ditemukan.")
            self._snapshot(db, scenario["snapshot_id"])
            return scenario

    def add_scenario(self, submission):
        draft = dict(submission["scenario"])
        clone_from = submission.get("clone_from")
        scenario_id = draft["scenario_id"]
        with self.connect(write=True) as db:
            latest = db.execute("SELECT MAX(version) FROM scenarios WHERE scenario_id = ?",
                                (scenario_id,)).fetchone()[0]
            version = (latest or 0) + 1
            draft.update(scenario_version=version, scenario_version_id=f"{scenario_id}@{version}")
            draft.pop("cloned_from", None)
            if clone_from:
                draft["cloned_from"] = clone_from
            fields = scenario_errors(draft)
            if draft["real_base_year"] != self.real_base_year:
                fields["real_base_year"] = f"Snapshot memakai IDR riil {self.real_base_year}. Konversi harga belum tersedia."
            if VERSION_SUFFIX.search(scenario_id):
                fields["scenario_id"] = "Akhiran ini dicadangkan untuk rute versi."
            if draft["snapshot_id"] != self.snapshot_id:
                fields["snapshot_id"] = "Snapshot masukan untuk proyek ini tidak tersedia."
            if draft["project_version"] != self.source["project"]["project_version"]:
                fields["project_version"] = "Versi proyek tidak tersedia."
            if fields:
                raise ApiError(422, "invalid_scenario", "Periksa isian skenario.", fields)
            snapshot = self._snapshot(db, draft["snapshot_id"])
            source_ids = {row["source_id"] for row in snapshot["source_records"]}
            for idx, row in enumerate(draft["assumptions"]):
                for key in ("unit", "range_position", "rationale", "valid_period"):
                    if not row[key].strip():
                        fields[f"assumptions.{idx}.{key}"] = "Isian wajib diisi."
                if not source_ids.issuperset(row["source_ids"]):
                    fields[f"assumptions.{idx}.source_ids"] = "Sumber wajib terdaftar pada snapshot."
            if draft["baseline_ref"] is not None:
                baseline = _version(db, draft["baseline_ref"])
                if baseline is None or baseline["baseline_ref"] is not None or baseline["phase_schedule"]:
                    fields["baseline_ref"] = "Gunakan versi baseline tanpa tahap."
                else:
                    fields.update(_basis_errors(draft, baseline))
            if clone_from:
                original = _version(db, clone_from)
                if original is None or original["project_version"] != draft["project_version"]:
                    fields["clone_from"] = "Versi asal klon tidak tersedia untuk proyek ini."
                else:
                    self._snapshot(db, original["snapshot_id"])
            if fields:
                raise ApiError(422, "invalid_scenario", "Periksa isian skenario.", fields)
            _put_version(db, draft)
        return draft

    def submit(self, request):
        baseline_ref = request["baseline_ref"]
        scenario_ids = request["scenario_version_ids"]
        with self.connect(write=True) as db:
            if retry_of := request.get("retry_of"):
                return self._retry(db, retry_of, baseline_ref, scenario_ids)
            if baseline_ref not in scenario_ids:
                raise ApiError(422, "invalid_run", "Periksa versi yang dibandingkan.",
                               {"baseline_ref": "Baseline harus termasuk dalam pilihan."})
            ordered = [baseline_ref, *sorted(set(scenario_ids) - {baseline_ref})]
            scenarios = [_version(db, ref) for ref in ordered]
            fields = {
                f"scenario_version_ids.{idx}": "Versi skenario tidak ditemukan."
                for idx, ref in enumerate(scenario_ids) if scenarios[ordered.index(ref)] is None
            }
            if fields:
                raise ApiError(422, "invalid_run", "Periksa versi yang dibandingkan.", fields)
            baseline, *cases = scenarios
            if baseline["baseline_ref"] is not None or baseline["phase_schedule"]:
                fields["baseline_ref"] = "Pilih tepat satu baseline tanpa tahap."
            if (baseline["snapshot_id"] != self.snapshot_id
                    or baseline["project_version"] != self.source["project"]["project_version"]):
                fields["baseline_ref"] = "Masukan untuk proyek dan snapshot baseline tidak tersedia."
            for item in scenarios:
                if item["real_base_year"] != self.real_base_year:
                    idx = scenario_ids.index(item["scenario_version_id"])
                    fields[f"scenario_version_ids.{idx}.real_base_year"] = (
                        f"Snapshot memakai IDR riil {self.real_base_year}.")
            for case in cases:
                idx = scenario_ids.index(case["scenario_version_id"])
                if case["baseline_ref"] != baseline_ref:
                    fields[f"scenario_version_ids.{idx}.baseline_ref"] = "Versi baseline harus sama."
                for key, message in _basis_errors(case, baseline).items():
                    fields[f"scenario_version_ids.{idx}.{key}"] = message
            if fields:
                raise ApiError(422, "invalid_run", "Periksa versi yang dibandingkan.", fields)
            snapshot = self._snapshot(db, baseline["snapshot_id"])
            pinned = {
                "baseline_ref": baseline_ref, "scenarios": scenarios, "snapshot": snapshot,
                "project": self.source["project"], "inputs": self.inputs,
                "fixture_hash": self.fixture_hash, "inputs_hash": self.inputs_hash,
                "code_ref": self.code_ref, "method_version": "v1", "model_versions": MODEL_VERSIONS,
                "seed": baseline["seed"],
            }
            input_hash = canonical_hash(pinned)
            run_id = f"run-{input_hash}"
            existing = db.execute("SELECT * FROM runs WHERE run_id = ?", (run_id,)).fetchone()
            if existing:
                return _state(existing)
            return _insert_attempt(db, run_id, input_hash, 1, canonical_json(pinned))

    def _retry(self, db, run_id, baseline_ref, scenario_ids):
        parent = _run_row(db, run_id)
        payload = json.loads(parent["payload"])
        self._snapshot(db, payload["snapshot"]["snapshot_id"])
        if (baseline_ref != payload["baseline_ref"]
                or set(scenario_ids) != {s["scenario_version_id"] for s in payload["scenarios"]}):
            raise ApiError(422, "invalid_retry", "Retry harus memakai pilihan versi asal.",
                           {"retry_of": "Baseline dan versi skenario wajib sama."}, run_id=run_id)
        existing = db.execute("SELECT * FROM runs WHERE retry_of = ?", (run_id,)).fetchone()
        if existing:
            return _state(existing)
        if parent["status"] != "failed" or parent["attempt"] >= MAX_ATTEMPTS:
            raise ApiError(409, "retry_unavailable", "Retry hanya tersedia untuk run gagal dengan sisa percobaan.",
                           run_id=run_id)
        if payload["code_ref"] != self.code_ref:
            raise ApiError(409, "pinned_code_unavailable", "Jalankan kembali dengan versi kode asal.",
                           run_id=run_id)
        attempt = parent["attempt"] + 1
        return _insert_attempt(db, f"run-{parent['input_hash']}-{attempt}", parent["input_hash"],
                               attempt, parent["payload"], retry_of=run_id)

    def state(self, run_id):
        with self.connect() as db:
            return _state(_run_row(db, run_id))

    def result(self, run_id):
        with self.connect() as db:
            row = _run_row(db, run_id)
            if row["result"] is None:
                raise ApiError(409, "result_unavailable", "Paket hasil belum tersedia.", run_id=run_id)
            check_exportable(json.loads(row["payload"])["snapshot"])
            return row["result"]

    def recover(self):
        with self.connect(write=True) as db:
            for row in db.execute("SELECT run_id FROM runs WHERE status = 'running'").fetchall():
                run_id = row["run_id"]
                error = ApiError(409, "run_interrupted", "Worker berhenti sebelum hasil disimpan.",
                                 run_id=run_id)
                db.execute("UPDATE runs SET status = 'failed', error = ?, claim_id = NULL WHERE run_id = ?",
                           (canonical_json(error.body), run_id))

    def claim(self):
        with self.connect(write=True) as db:
            row = db.execute("SELECT * FROM runs WHERE status = 'queued' ORDER BY sequence LIMIT 1").fetchone()
            if row is None:
                return None
            claim_id = uuid4().hex
            db.execute("UPDATE runs SET status = 'running', claim_id = ? WHERE run_id = ?",
                       (claim_id, row["run_id"]))
            return dict(row, claim_id=claim_id, payload=json.loads(row["payload"]))

    def finish(self, run_id, claim_id, result):
        return self._finish(run_id, claim_id, result["status"], canonical_json(result), None)

    def fail(self, run_id, claim_id, error):
        return self._finish(run_id, claim_id, "failed", None, canonical_json(error))

    def _finish(self, run_id, claim_id, status, result, error):
        with self.connect(write=True) as db:
            update = db.execute("""
                UPDATE runs SET status = ?, result = ?, error = ?, claim_id = NULL
                WHERE run_id = ? AND status = 'running' AND claim_id = ?
                """, (status, result, error, run_id, claim_id))
            return update.rowcount == 1


def _basis_errors(case, baseline):
    fields = {key: "Basis harus sama dengan versi baseline."
              for key in BASIS if case[key] != baseline[key]}
    for key in SHARED_FACTORS:
        if key in case["shocks"] and key in baseline["shocks"] and case["shocks"][key] != baseline["shocks"][key]:
            fields[f"shocks.{key}"] = "Nilai shock eksternal eksplisit harus sama dalam pasangan."
    return fields
