"""Immutable County scenario versions, inputs and results in a separate SQLite file."""

from contextlib import contextmanager
from hashlib import sha256
from importlib import import_module
import json
from threading import Lock
import sqlite3

from kendal.contract import canonical_hash, canonical_json, read_json

from .county_validation import (
    CONTRACT_VERSION, COUNTY, DEFAULT_MODEL_VERSION, RUN_ID, SLUG, basis_errors, exportable_source,
    geography_snapshot, invalid_run, invalid_scenario, require_exportable_sources,
    unavailable_geography, valid_ref, validate_result, validate_run, validate_scenario,
)
from .store import ApiError

DDL = """
CREATE TABLE IF NOT EXISTS scenarios (
    scenario_ref TEXT PRIMARY KEY,
    scenario_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    spec TEXT NOT NULL,
    UNIQUE (scenario_id, version)
);
CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY,
    input_hash TEXT NOT NULL UNIQUE,
    payload TEXT NOT NULL,
    bundle TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS county_scenarios_no_update BEFORE UPDATE ON scenarios
    BEGIN SELECT RAISE(ABORT, 'Scenario versions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS county_scenarios_no_delete BEFORE DELETE ON scenarios
    BEGIN SELECT RAISE(ABORT, 'Scenario versions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS county_runs_no_update BEFORE UPDATE ON runs
    BEGIN SELECT RAISE(ABORT, 'Runs are immutable'); END;
CREATE TRIGGER IF NOT EXISTS county_runs_no_delete BEFORE DELETE ON runs
    BEGIN SELECT RAISE(ABORT, 'Runs are immutable'); END;
"""
ERR_STORAGE = "county_storage_unavailable"


def county_unavailable():
    return ApiError(503, ERR_STORAGE, "Penyimpanan atau kontrak Kabupaten Kendal belum tersedia.")


def _version(db, ref):
    row = db.execute("SELECT spec FROM scenarios WHERE scenario_ref = ?", (ref,)).fetchone()
    return json.loads(row["spec"]) if row else None


def _insert_scenario(db, record):
    db.execute("INSERT INTO scenarios VALUES (?, ?, ?, ?)", (
        record["scenario_ref"], record["scenario_id"], record["version"], canonical_json(record),
    ))


class CountyStore:
    def __init__(self, root, code_ref, implementation_ref, *, engine=..., geography=..., examples=None):
        self.path = root / "county.sqlite3"
        self.code_ref = code_ref
        self.implementation_ref = implementation_ref
        self.engine = engine
        self.geography = geography_snapshot(geography)
        self.schema = read_json(COUNTY / "schema.json")
        self.catalog = read_json(COUNTY / "metrics.json")
        self.metrics = {row["metric_id"]: row for row in self.catalog}
        examples = read_json(COUNTY / "examples.json") if examples is None else examples
        self.sources = {row["source_id"]: row for row in examples["sources"]}
        if len(self.sources) != len(examples["sources"]) or any(not SLUG.fullmatch(key) for key in self.sources):
            raise ValueError("Invalid county source IDs")
        self.fixture_hash = canonical_hash(examples)
        self.contract_hash = canonical_hash({"schema": self.schema, "metrics": self.catalog})
        self.seed = [validate_scenario(self.schema, row, seed=True) for row in examples["scenarios"]]
        # Avoid duplicate expensive computations in this process. SQLite's unique
        # constraint remains the arbiter of successful inserts across processes.
        self.run_locks = tuple(Lock() for _ in range(16))
        self.seed_conflict = False

    @contextmanager
    def _connect(self, *, write=False):
        db = None
        try:
            db = sqlite3.connect(self.path, timeout=10)
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA synchronous = FULL")
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except sqlite3.Error:
            if db is not None:
                db.rollback()
            raise county_unavailable() from None
        finally:
            if db is not None:
                db.close()

    def initialize(self):
        with self._connect() as db:
            db.execute("PRAGMA journal_mode = WAL")
            db.executescript(DDL)
        with self._connect(write=True) as db:
            saved = [_version(db, record["scenario_ref"]) for record in self.seed]
            if any(previous is not None and previous != current
                   for previous, current in zip(saved, self.seed, strict=True)):
                self.seed_conflict = True
                return
            for previous, record in zip(saved, self.seed, strict=True):
                if previous is None:
                    _insert_scenario(db, record)
            for record in self.seed:
                if set(record["source_ids"]) - self.sources.keys():
                    raise county_unavailable()
                self._check_baseline(db, record)

    def _require_current_fixture(self):
        if self.seed_conflict:
            raise ApiError(503, "county_fixture_conflict", "Versi contoh bertentangan dengan skenario tersimpan.")

    def metadata(self):
        return {
            "contract_version": CONTRACT_VERSION,
            "metrics": self.catalog,
            "sources": [require_exportable_sources([source_id], self.sources)[0]
                        for source_id in sorted(self.sources) if exportable_source(self.sources[source_id])],
            "geography_version": self.geography[1] if self.geography is not None else None,
        }

    def scenarios(self):
        with self._connect() as db:
            return [json.loads(row["spec"]) for row in db.execute("SELECT spec FROM scenarios ORDER BY rowid")]

    def scenario(self, ref):
        if valid_ref(ref):
            with self._connect() as db:
                record = _version(db, ref)
                if record is not None:
                    return record
        raise ApiError(404, "scenario_not_found", "Versi skenario tidak ditemukan.")

    def add_scenario(self, draft):
        self._require_current_fixture()
        record = validate_scenario(self.schema, draft)
        if self.geography is None:
            raise unavailable_geography()
        fields = {}
        if record["village_id"] not in self.geography[4]:
            fields["village_id"] = "Kode desa/kelurahan tidak ada pada indeks Kendal."
        for i, key in enumerate(draft["source_ids"]):
            if key not in self.sources:
                fields[f"source_ids.{i}"] = "Kode sumber tidak terdaftar."
        if fields:
            raise invalid_scenario(fields)
        require_exportable_sources(record["source_ids"], self.sources)

        with self._connect(write=True) as db:
            self._check_baseline(db, record)
            latest = db.execute("SELECT spec, version FROM scenarios WHERE scenario_id = ? "
                                "ORDER BY version DESC LIMIT 1", (record["scenario_id"],)).fetchone()
            if "clone_from" in record:
                if latest is not None:
                    raise ApiError(409, "clone_id_conflict", "Klon harus memakai ID skenario baru.",
                                   {"scenario_id": "ID skenario sudah ada."})
                parent = _version(db, record["clone_from"])
                if parent is None or parent["project_id"] != record["project_id"]:
                    raise invalid_scenario({"clone_from": "Pilih versi asal dari proyek yang sama."})
            elif latest is not None:
                previous = json.loads(latest["spec"])
                if previous["project_id"] != record["project_id"]:
                    raise invalid_scenario({"project_id": "Versi baru harus memakai proyek yang sama."})
                if "clone_from" in previous:
                    record["clone_from"] = previous["clone_from"]
            version = latest["version"] + 1 if latest else 1
            record.update(version=version, scenario_ref=f'{record["scenario_id"]}@{version}')
            _insert_scenario(db, record)
        return record

    @staticmethod
    def _check_baseline(db, record):
        if record["baseline_ref"] is None:
            return
        baseline = _version(db, record["baseline_ref"])
        if baseline is None or baseline["kind"] != "baseline":
            raise invalid_scenario({"baseline_ref": "Pilih versi baseline yang tersimpan."})
        if errors := basis_errors(baseline, record):
            raise invalid_scenario(errors)

    def _load_engine(self):
        try:
            if self.engine is ...:
                module = import_module("kendal.county")
                engine = module.run
                version = getattr(module, "MODEL_VERSION", DEFAULT_MODEL_VERSION)
            else:
                engine, version = self.engine, DEFAULT_MODEL_VERSION
            if callable(engine) and isinstance(version, str) and 0 < len(version) <= 120 and version.isprintable():
                return engine, version
        except (ImportError, AttributeError):
            pass
        raise ApiError(503, "engine_unavailable", "Model Kabupaten Kendal belum tersedia.")

    def _comparison_inputs(self, request):
        with self._connect() as db:
            baseline = _version(db, request["baseline_ref"])
            if baseline is None or baseline["kind"] != "baseline":
                raise invalid_run({"baseline_ref": "Pilih versi baseline yang tersimpan."})
            alternatives = []
            fields = {}
            for i, ref in enumerate(request["scenario_refs"]):
                path = f"scenario_refs.{i}"
                option = _version(db, ref)
                if option is None or option["kind"] == "baseline" or option["baseline_ref"] != baseline["scenario_ref"]:
                    fields[path] = "Alternatif harus merujuk versi baseline yang dipilih."
                    continue
                fields.update({f"{path}.{key}": error for key, error in basis_errors(baseline, option).items()})
                alternatives.append(option)
            if fields:
                raise invalid_run(fields)
        return [baseline, *alternatives]

    @staticmethod
    def _compare(engine, pinned):
        # Decode a fresh copy so mutation by an engine cannot alter the recorded inputs.
        arguments = json.loads(canonical_json([pinned["scenarios"], pinned["geography"]]))
        scenarios, geography = arguments
        try:
            comparisons = engine(scenarios[0], scenarios[1:], geography)
        except Exception:
            raise ApiError(502, "county_engine_failed", "Model Kabupaten Kendal gagal menghitung skenario.") from None
        digest, status = validate_result(comparisons, pinned)
        return comparisons, digest, status

    def submit(self, request):
        self._require_current_fixture()
        validate_run(self.schema, request)
        scenarios = self._comparison_inputs(request)
        if self.geography is None:
            raise unavailable_geography()
        geography, geography_version, geography_hash, _, villages = self.geography
        if scenarios[0]["village_id"] not in villages:
            raise invalid_run({"baseline_ref.village_id": "Tapak tidak ada pada versi indeks Kendal saat ini."})
        source_ids = sorted({key for record in scenarios for key in record["source_ids"]})
        sources = require_exportable_sources(source_ids, self.sources)
        engine, model_version = self._load_engine()
        version_pins = {
            "contract_version": CONTRACT_VERSION, "model_version": model_version, "code_ref": self.code_ref,
            "geography_version": geography_version, "geography_hash": geography_hash,
            "source_ids": source_ids, "sources": sources,
        }
        pinned = dict(version_pins, scenarios=scenarios, geography=geography, metrics=self.metrics,
                      fixture_hash=self.fixture_hash, contract_hash=self.contract_hash,
                      implementation_ref=self.implementation_ref)
        payload = canonical_json(pinned)
        input_hash = sha256(payload.encode("utf-8")).hexdigest()
        run_id = f"county-{input_hash}"
        with self.run_locks[int(input_hash[0], 16)]:
            with self._connect() as db:
                saved = db.execute("SELECT bundle FROM runs WHERE run_id = ?", (run_id,)).fetchone()
            if saved is not None:
                return saved["bundle"], False
            comparisons, result_hash, status = self._compare(engine, pinned)
            result = canonical_json({
                "run_id": run_id, "status": status, "baseline_ref": request["baseline_ref"],
                "scenarios": scenarios, "comparisons": comparisons,
                "manifest": dict(version_pins, input_hash=input_hash, result_hash=result_hash),
            })
            with self._connect(write=True) as db:
                inserted = db.execute("INSERT INTO runs VALUES (?, ?, ?, ?) ON CONFLICT(input_hash) DO NOTHING",
                                      (run_id, input_hash, payload, result))
                if inserted.rowcount:
                    return result, True
                saved = db.execute("SELECT bundle FROM runs WHERE run_id = ?", (run_id,)).fetchone()
                return saved["bundle"], False

    def _run(self, run_id, *, pinned=False):
        if RUN_ID.fullmatch(run_id):
            with self._connect() as db:
                if pinned:
                    query = "SELECT bundle, input_hash, payload FROM runs WHERE run_id = ?"
                else:
                    query = "SELECT bundle FROM runs WHERE run_id = ?"
                row = db.execute(query, (run_id,)).fetchone()
                if row is not None:
                    return row
        raise ApiError(404, "run_not_found", "Run tidak ditemukan.")

    def result(self, run_id):
        return self._run(run_id)["bundle"]

    def context(self, run_id):
        row = self._run(run_id, pinned=True)
        pinned = json.loads(row["payload"])
        if (canonical_hash(pinned) != row["input_hash"] or
                canonical_hash(pinned["geography"]) != pinned["geography_hash"]):
            raise ApiError(409, "invalid_run_snapshot", "Snapshot input run gagal diverifikasi.")
        return {"run_id": run_id, "metrics": list(pinned["metrics"].values()),
                "geography": pinned["geography"], "geography_hash": pinned["geography_hash"],
                "geography_version": pinned["geography_version"]}

    def export(self, run_id):
        row = self._run(run_id, pinned=True)
        payload = json.loads(row["payload"])
        source_ids = payload["source_ids"]
        sources = {source["source_id"]: source for source in payload["sources"]}
        require_exportable_sources(source_ids, sources)
        return row["bundle"], payload["metrics"]

    def replay(self, run_id):
        row = self._run(run_id, pinned=True)
        pinned = json.loads(row["payload"])
        input_hash = row["input_hash"]
        manifest = json.loads(row["bundle"])["manifest"]
        if (canonical_hash(pinned) != input_hash or manifest["input_hash"] != input_hash or
                canonical_hash(pinned["geography"]) != pinned["geography_hash"]):
            raise ApiError(409, "invalid_run_snapshot", "Snapshot input run gagal diverifikasi.")
        if (pinned["code_ref"], pinned["contract_version"], pinned["implementation_ref"]) != (
            self.code_ref, CONTRACT_VERSION, self.implementation_ref
        ):
            raise ApiError(409, "replay_version_unavailable", "Versi kode atau model run belum tersedia.")
        engine, model_version = self._load_engine()
        if pinned["model_version"] != model_version:
            raise ApiError(409, "replay_version_unavailable", "Versi kode atau model run belum tersedia.")
        _, result_hash, _ = self._compare(engine, pinned)
        return {"run_id": run_id, "input_hash": input_hash, "result_hash": result_hash,
                "matches": result_hash == manifest["result_hash"]}
