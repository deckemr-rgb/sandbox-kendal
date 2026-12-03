"""Append-only proposal, snapshot and run storage for the December API."""

from contextlib import closing, contextmanager
import gzip
from hashlib import file_digest, sha256
import io
import json
import os
from pathlib import Path
import sqlite3
from time import monotonic, sleep
from zlib import error as CompressionError

from kendal.contract import CONTRACTS, ROOT, canonical_hash, canonical_json

from .kendal_exports import (
    allowed_sources, archive_lineage, historical_result, json_safe, program_report, public_snapshot, report_result,
)
from .kendal_validation import MAX_VERSION, SHA256, identifier, patch_schedule, proposal, ref, submission, validate_scope
from .store import ApiError
from .worker import _exclusive_worker

CONTRACT_VERSION = "kendal.v3.2"
ARCHIVE_CONTRACT = "kendal.v3.1"
ARCHIVE_VIEW_VERSION = "kendal.archive.1"
NORMALIZED_PROGRAM_REVISION = "c5c14022043ab93781fcf87ea9f056ff3397563c"
MAX_PRIVATE_AUDIT = 64 * 1024 * 1024
RETRY_DELAYS = (0.05, 0.10, 0.20, 0.40, 0.80)
FORECAST_EDITIONS = (2024, 2025)
SCHEMA = """
CREATE TABLE IF NOT EXISTS kendal_proposals (
    proposal_ref TEXT PRIMARY KEY,
    proposal_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    proposal TEXT NOT NULL,
    proposal_hash TEXT NOT NULL,
    UNIQUE(proposal_id, version)
);
CREATE TABLE IF NOT EXISTS kendal_proposal_calendars (
    proposal_ref TEXT PRIMARY KEY REFERENCES kendal_proposals(proposal_ref),
    calendar TEXT NOT NULL,
    calendar_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kendal_pins (
    kind TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    manifest_hash TEXT NOT NULL,
    projection_hash TEXT NOT NULL,
    PRIMARY KEY(kind, snapshot_id)
);
CREATE TABLE IF NOT EXISTS kendal_runs (
    run_id TEXT PRIMARY KEY,
    proposal_ref TEXT NOT NULL REFERENCES kendal_proposals(proposal_ref),
    seed INTEGER NOT NULL,
    input_hash TEXT NOT NULL UNIQUE,
    payload TEXT NOT NULL,
    UNIQUE(proposal_ref, seed)
);
CREATE TABLE IF NOT EXISTS kendal_audits (
    run_id TEXT PRIMARY KEY REFERENCES kendal_runs(run_id),
    private_gzip BLOB NOT NULL,
    sha256 TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kendal_results (
    run_id TEXT PRIMARY KEY REFERENCES kendal_runs(run_id),
    bundle TEXT NOT NULL,
    bundle_hash TEXT NOT NULL
);
"""
TABLES = ("kendal_proposals", "kendal_proposal_calendars", "kendal_pins", "kendal_runs", "kendal_results", "kendal_audits")
EXPORT_POLICY = {
    "scope": "local_authorized", "redistribution": False,
    "contents": "decision_aggregates_and_permitted_provenance",
}


def _missing(entity):
    return ApiError(404, f"{entity}_not_found", "Referensi Kendal tidak ditemukan.")


def _integrity():
    return ApiError(503, "kendal_storage_integrity", "Checksum penyimpanan Kendal tidak cocok.")


def _unavailable(run_id, *, replay):
    action = "replay" if replay else "run"
    return ApiError(409, f"{action}_version_unavailable",
                    "Versi kode, snapshot, atau sumber yang dipatok tidak tersedia.", run_id=run_id)


def _stored_json(row, value_key, hash_key):
    try:
        parsed = json.loads(row[value_key])
        if canonical_hash(parsed) != row[hash_key]:
            raise ValueError
        return parsed
    except (ValueError, TypeError, RecursionError):
        raise _integrity() from None


def _storage_retry(operation):
    for delay in (*RETRY_DELAYS, None):
        try:
            return operation()
        except sqlite3.OperationalError as error:
            code = getattr(error, "sqlite_errorcode", 0) & 0xff
            if delay is not None and code in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                sleep(delay)
                continue
            break
        except (sqlite3.DatabaseError, OSError):
            break
    raise ApiError(503, "kendal_storage_unavailable", "Penyimpanan Kendal sementara tidak tersedia.") from None


def implementation_fingerprint():
    files = [
        *ROOT.joinpath("engine", "src", "kendal").rglob("*.py"),
        *ROOT.joinpath("service").glob("*.py"),
        *CONTRACTS.rglob("*.json"),
    ]
    return "tree-" + canonical_hash({path.relative_to(ROOT).as_posix(): sha256(path.read_bytes()).hexdigest()
                                     for path in files})


@contextmanager
def _claim(path, run_id):
    # A restarted process can reclaim a request left without a committed result.
    deadline = monotonic() + 150
    while True:
        lock = _exclusive_worker(path)
        try:
            lock.__enter__()
            break
        except RuntimeError:
            if monotonic() >= deadline:
                raise ApiError(503, "run_in_progress", "Run sedang diproses. Ulangi permintaan yang sama.",
                               run_id=run_id) from None
            sleep(0.05)
        except OSError:
            raise ApiError(503, "kendal_storage_unavailable", "Klaim run tidak dapat dibuat.",
                           run_id=run_id) from None
    try:
        yield
    finally:
        lock.__exit__(None, None, None)


class KendalStore:
    def __init__(self, directory, code_ref, implementation_ref, model=None):
        self.root = Path(directory).resolve()
        if os.name == "nt" and self.root.drive.upper() != "E:":
            raise ValueError("Kendal runtime must resolve to drive E:")
        self.db_path = self.root / "kendal.sqlite3"
        self.locks = self.root / "kendal-run-locks"
        self.code_ref = code_ref
        self.implementation_ref = implementation_ref
        self.model = model

    def _connect(self):
        db = sqlite3.connect(self.db_path, timeout=0.12, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        return db

    def initialize(self):
        def setup():
            self.locks.mkdir(parents=True, exist_ok=True)
            with closing(self._connect()) as db:
                db.execute("PRAGMA journal_mode=WAL")
                db.executescript(SCHEMA)
                for table in TABLES:
                    for action in ("UPDATE", "DELETE"):
                        db.execute(f"""
                            CREATE TRIGGER IF NOT EXISTS {table}_no_{action.lower()}
                            BEFORE {action} ON {table}
                            BEGIN SELECT RAISE(ABORT, 'immutable Kendal row'); END
                        """)
        _storage_retry(setup)
        return self

    def _read(self, operation):
        def query():
            with closing(self._connect()) as db:
                return operation(db)
        return _storage_retry(query)

    def _write(self, operation):
        def transaction():
            with closing(self._connect()) as db:
                db.execute("BEGIN IMMEDIATE")
                try:
                    value = operation(db)
                    db.commit()
                    return value
                except BaseException:
                    db.rollback()
                    raise
        return _storage_retry(transaction)

    def _model(self):
        if self.model is not None:
            return self.model
        from . import kendal_model
        return kendal_model

    def _read_model(self, method):
        try:
            value = json_safe(getattr(self._model(), method)())
            if not isinstance(value, dict):
                raise TypeError
            canonical_json(value).encode("utf-8")
            return value
        except Exception:
            raise ApiError(503, f"{method}_unavailable", "Bukti model Kendal sementara tidak tersedia.") from None

    def _baseline(self):
        snapshot = self._read_model("baseline_snapshot")
        if (not identifier(SHA256, snapshot.get("manifest_hash"))
                or snapshot.get("snapshot_id") != "kendal-status-quo:" + snapshot["manifest_hash"]
                or not identifier(SHA256, snapshot.get("geography_hash"))
                or not isinstance(snapshot.get("geography_version"), str)
                or snapshot.get("cutoff_at") != "2026-11-30T23:59:59+07:00"
                or not all(isinstance(snapshot.get(key), list) for key in ("layer_ids", "sources", "layers"))
                or any(not isinstance(row, dict) or not isinstance(row.get("source_id"), str)
                       for row in snapshot["sources"])):
            raise ApiError(503, "baseline_snapshot_unavailable", "Manifest snapshot kondisi Kendal tidak sah.")
        if "source_manifest_hash" in snapshot:
            source_hash = snapshot["source_manifest_hash"]
            checksum_input = {"sources": source_hash, "series": snapshot.get("series", [])}
            if "spatial_inventory" in snapshot:
                inventory = snapshot["spatial_inventory"]
                if inventory is not None and (
                    not isinstance(inventory, dict) or not identifier(SHA256, inventory.get("manifest_hash"))
                    or not identifier(SHA256, inventory.get("payload_hash"))
                ):
                    raise ApiError(503, "baseline_snapshot_unavailable", "Manifest inventaris spasial tidak sah.")
                checksum_input["inventory"] = inventory["manifest_hash"] if inventory else None

            accepted = []
            if "spatial_inventory" in snapshot:
                inventory = snapshot["spatial_inventory"]
                if inventory is not None and "site_index_hash" in inventory:
                    site_hash = inventory["site_index_hash"]
                    if site_hash is not None and not identifier(SHA256, site_hash):
                        raise ApiError(503, "baseline_snapshot_unavailable", "Checksum indeks tapak tidak sah.")
                    checksum_input["site_index"] = site_hash
                elif inventory is None:
                    # A null inventory can come from either coordinator schema.
                    accepted.append(canonical_hash(checksum_input | {"site_index": None}))
            accepted.append(canonical_hash(checksum_input))
            if snapshot.get("manifest_schema") == "kendal.catalog.full.v1":
                accepted = [canonical_hash({key: value for key, value in snapshot.items()
                                            if key not in ("snapshot_id", "manifest_hash")})]
            if not identifier(SHA256, source_hash) or snapshot["manifest_hash"] not in accepted:
                raise ApiError(503, "baseline_snapshot_unavailable", "Checksum snapshot kondisi Kendal tidak cocok.")
        return snapshot

    def _catalog(self):
        catalog = self._read_model("program_catalog")
        package = catalog.get("model", {})
        if (not isinstance(catalog.get("package_id"), str) or not catalog["package_id"]
                or not isinstance(catalog.get("version"), str)
                or not isinstance(package, dict) or package.get("package_id", catalog["package_id"]) != catalog["package_id"]
                or not isinstance(package.get("file_hashes"), dict) or not package["file_hashes"]
                or any(not identifier(SHA256, digest) for digest in package["file_hashes"].values())
                or not isinstance(catalog.get("groups"), list)
                or not isinstance(catalog.get("scenario_matrix"), list)):
            raise ApiError(503, "program_catalog_unavailable", "Manifest paket biaya program tidak sah.")
        return catalog

    def _live_dependencies(self):
        # At d8e0911 the forecast is the only reader inside compare() that
        # bypasses a model-owned, memoized snapshot. Hash bytes, never expose paths.
        if self.model is not None:
            return {}
        try:
            directory = self._model().FS / "data/jateng/teks"
            result = {}
            for year in FORECAST_EDITIONS:
                try:
                    with (directory / f"STL_{year}_TanjungEmas.txt").open("rb") as stream:
                        digest = file_digest(stream, "sha256").hexdigest()
                except FileNotFoundError:
                    digest = None
                result[f"bps-stl-{year}-te"] = digest
            return result
        except OSError:
            raise ApiError(503, "model_inputs_unavailable", "Bukti prakiraan tidak dapat diverifikasi.") from None

    def snapshot(self):
        return public_snapshot(self._baseline())

    def program(self):
        snapshot, catalog = self._baseline(), self._catalog()
        approved, blocked = allowed_sources(snapshot, catalog)
        return program_report(catalog, approved, blocked)

    @staticmethod
    def _proposal_row(db, proposal_ref):
        return db.execute("SELECT * FROM kendal_proposals WHERE proposal_ref = ?", (proposal_ref,)).fetchone()

    def add_proposal(self, draft):
        catalog = (self._catalog() if self.model is not None else
                   json.loads((CONTRACTS / "kendal/program.json").read_text(encoding="utf-8-sig")))
        proposal(draft, catalog)
        calendar = None
        if draft["patches"]:
            calendar = patch_schedule(draft, catalog if self.model is not None else self._catalog())
        proposal_id, parent = draft["proposal_id"], draft["parent_version"]

        def save(db):
            latest = db.execute(
                "SELECT * FROM kendal_proposals WHERE proposal_id = ? ORDER BY version DESC LIMIT 1",
                (proposal_id,),
            ).fetchone()
            if parent != (latest["version"] if latest else None) or parent == MAX_VERSION:
                raise ApiError(409, "proposal_parent_conflict", "Versi induk bukan versi aktif usulan.",
                               {"parent_version": "Buka kembali versi terbaru."})
            clone = draft.get("clone_from")
            if clone is not None:
                original = self._proposal_row(db, clone)
                if original is None:
                    raise _missing("proposal")
                _stored_json(original, "proposal", "proposal_hash")
            elif latest:
                clone = _stored_json(latest, "proposal", "proposal_hash").get("clone_from")
            version = 1 if parent is None else parent + 1
            proposal_ref = f"{proposal_id}@{version}"
            value = draft | {"version": version, "proposal_ref": proposal_ref}
            if clone is not None:
                value["clone_from"] = clone
            db.execute("INSERT INTO kendal_proposals VALUES (?, ?, ?, ?, ?)", (
                proposal_ref, proposal_id, version, canonical_json(value), canonical_hash(value),
            ))
            if calendar is not None:
                db.execute("INSERT INTO kendal_proposal_calendars VALUES (?, ?, ?)", (
                    proposal_ref, canonical_json(calendar), canonical_hash(calendar),
                ))
            return value

        return self._write(save)

    def get_proposal(self, proposal_ref):
        if not ref(proposal_ref):
            raise _missing("proposal")
        row = self._read(lambda db: self._proposal_row(db, proposal_ref))
        if row is None:
            raise _missing("proposal")
        value = _stored_json(row, "proposal", "proposal_hash")
        if value.get("proposal_ref") != proposal_ref:
            raise _integrity()
        return value

    def _pin(self, catalog=None):
        snapshot = self._baseline()
        catalog = self._catalog() if catalog is None else catalog
        dependencies = self._live_dependencies()
        allowed, blocked = allowed_sources(snapshot, catalog, (key for key, value in dependencies.items() if value))
        # Verify complete input views internally, while returning public snapshot
        # metadata and only authorized project source provenance from the run.
        baseline_hash = canonical_hash(snapshot)
        package_hash = canonical_hash({"package_id": catalog["package_id"], "model": catalog["model"]})
        binding = {
            "contract_version": CONTRACT_VERSION, "code_ref": self.code_ref,
            "implementation_ref": self.implementation_ref, "model_version": catalog["version"],
            "baseline_snapshot_id": snapshot["snapshot_id"], "baseline_manifest_hash": snapshot["manifest_hash"],
            "baseline_projection_hash": baseline_hash, "geography_version": snapshot["geography_version"],
            "geography_hash": snapshot["geography_hash"], "project_cost_snapshot_id": catalog["package_id"],
            "package_hash": package_hash, "catalog_hash": canonical_hash(catalog),
            "dependency_hashes": dependencies,
        }
        if "spatial_inventory" in snapshot:
            inventory = snapshot["spatial_inventory"] or {}
            binding["spatial_inventory_manifest_hash"] = inventory.get("manifest_hash")
            binding["spatial_inventory_payload_hash"] = inventory.get("payload_hash")
            if "site_index_hash" in inventory:
                binding["spatial_site_index_hash"] = inventory["site_index_hash"]
        projected_program = program_report(catalog, allowed, blocked)
        public_context = {
            "baseline_snapshot": public_snapshot(snapshot, omit_restricted=True),
            "project_cost_snapshot": projected_program["model"] | {"package_id": catalog["package_id"]},
            "usage_limits": EXPORT_POLICY,
        }
        return binding, public_context, allowed, blocked

    @staticmethod
    def _bind(db, binding):
        pins = (
            ("baseline", binding["baseline_snapshot_id"], binding["baseline_manifest_hash"],
             binding["baseline_projection_hash"]),
            ("project_cost", binding["project_cost_snapshot_id"], binding["package_hash"], binding["package_hash"]),
        )
        for kind, snapshot_id, manifest, projection in pins:
            db.execute("INSERT OR IGNORE INTO kendal_pins VALUES (?, ?, ?, ?)",
                       (kind, snapshot_id, manifest, projection))
            row = db.execute(
                "SELECT manifest_hash, projection_hash FROM kendal_pins WHERE kind = ? AND snapshot_id = ?",
                (kind, snapshot_id),
            ).fetchone()
            if tuple(row) != (manifest, projection):
                raise ApiError(409, "snapshot_pin_conflict", "Isi snapshot berubah pada ID yang sudah dipatok.")

    @staticmethod
    def _request_row(db, request):
        return db.execute("SELECT * FROM kendal_runs WHERE proposal_ref = ? AND seed = ?",
                          (request["proposal_ref"], request["seed"])).fetchone()

    def _reserve(self, request):
        existing = self._read(lambda db: self._request_row(db, request))
        if existing is not None:
            return existing
        selected = self.get_proposal(request["proposal_ref"])
        validate_scope(selected["groups"].get("identity", {}))
        catalog = self._catalog()
        if selected["patches"]:
            stored_calendar = self._read(lambda db: db.execute(
                "SELECT * FROM kendal_proposal_calendars WHERE proposal_ref = ?", (request["proposal_ref"],),
            ).fetchone())
            if stored_calendar is not None:
                try:
                    current = patch_schedule(selected, catalog)
                except ApiError as error:
                    if error.status != 422:
                        raise
                    current = None
                if current != _stored_json(stored_calendar, "calendar", "calendar_hash"):
                    raise ApiError(409, "proposal_schedule_conflict",
                                   "Kalender fase berbeda dari versi yang disimpan. Simpan versi usulan baru.")
            else:
                patch_schedule(selected, catalog)
        binding, context, _, _ = self._pin(catalog)
        payload = {
            "pin": binding, "proposal": selected, "seed": request["seed"], "report_context": context,
        }
        digest = canonical_hash(payload)
        run_id = "kendal-" + digest

        def reserve(db):
            row = self._request_row(db, request)
            if row is None:
                self._bind(db, binding)
                db.execute("INSERT INTO kendal_runs VALUES (?, ?, ?, ?, ?)", (
                    run_id, request["proposal_ref"], request["seed"], digest, canonical_json(payload),
                ))
                row = self._request_row(db, request)
            return row

        return self._write(reserve)

    def _read_run(self, run_id):
        if not run_id.startswith("kendal-") or not identifier(SHA256, run_id[7:]):
            raise _missing("run")
        row = self._read(lambda db: db.execute("SELECT * FROM kendal_runs WHERE run_id = ?", (run_id,)).fetchone())
        if row is None:
            raise _missing("run")
        return row

    @staticmethod
    def _payload(row):
        value = _stored_json(row, "payload", "input_hash")
        if (row["run_id"] != "kendal-" + row["input_hash"] or value["seed"] != row["seed"]
                or value["proposal"]["proposal_ref"] != row["proposal_ref"]):
            raise _integrity()
        return value

    def _read_result(self, row, payload=None):
        stored = self._read(lambda db: db.execute(
            "SELECT * FROM kendal_results WHERE run_id = ?", (row["run_id"],)
        ).fetchone())
        if stored is None:
            return None
        payload = self._payload(row) if payload is None else payload
        bundle = _stored_json(stored, "bundle", "bundle_hash")
        try:
            if (bundle["run_id"] != row["run_id"] or bundle["proposal_ref"] != row["proposal_ref"]
                    or bundle["manifest"] != self._manifest(row, payload, bundle["result"])
                    or bundle["status"] != bundle["result"]["status"]):
                raise ValueError
        except (KeyError, TypeError, ValueError):
            raise _integrity() from None
        version = payload["pin"]["contract_version"]
        if version == CONTRACT_VERSION:
            return bundle
        if version == ARCHIVE_CONTRACT:
            return self._historical_view(row, payload, bundle)
        raise ApiError(409, "run_projection_version_unavailable",
                       "Versi proyeksi arsip run tidak tersedia.", run_id=row["run_id"])

    def _verify_archive_pins(self, payload):
        pin = payload["pin"]
        context = payload["report_context"]
        checks = (
            ("baseline", pin["baseline_snapshot_id"], pin["baseline_manifest_hash"], pin["baseline_projection_hash"]),
            ("project_cost", pin["project_cost_snapshot_id"], pin["package_hash"], pin["package_hash"]),
        )
        baseline = context["baseline_snapshot"]
        cost = context["project_cost_snapshot"]
        if (baseline.get("snapshot_id") != pin["baseline_snapshot_id"]
                or baseline.get("manifest_hash") != pin["baseline_manifest_hash"]
                or baseline.get("geography_hash") != pin["geography_hash"]
                or cost.get("package_id") != pin["project_cost_snapshot_id"]
                or any(not identifier(SHA256, digest) for digest in (
                    pin["baseline_manifest_hash"], pin["baseline_projection_hash"], pin["package_hash"],
                    pin["geography_hash"], pin["catalog_hash"],
                ))):
            raise _integrity()

        def verify(db):
            for kind, snapshot_id, manifest, projection in checks:
                saved = db.execute(
                    "SELECT manifest_hash, projection_hash FROM kendal_pins WHERE kind = ? AND snapshot_id = ?",
                    (kind, snapshot_id),
                ).fetchone()
                if saved is None or tuple(saved) != (manifest, projection):
                    raise _integrity()

        self._read(verify)

    def _private_archive(self, row, bundle, payload):
        def audit_row(db):
            if not db.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'kendal_audits'"
            ).fetchone():
                return None
            return db.execute("SELECT private_gzip, sha256 FROM kendal_audits WHERE run_id = ?",
                              (row["run_id"],)).fetchone()

        saved = self._read(audit_row)
        if saved is None:
            return {}, "unavailable"
        try:
            packed = saved["private_gzip"]
            if len(packed) > MAX_PRIVATE_AUDIT or sha256(packed).hexdigest() != saved["sha256"]:
                raise ValueError
            with gzip.GzipFile(fileobj=io.BytesIO(packed)) as stream:
                content = stream.read(MAX_PRIVATE_AUDIT + 1)
            if len(content) > MAX_PRIVATE_AUDIT:
                raise ValueError
            audit = json.loads(content)
            raw = audit["raw_model"]
            if (audit["run_id"] != row["run_id"] or audit["manifest"] != bundle["manifest"]
                    or audit["proposal"] != payload["proposal"] or audit["usage"] != "restricted_local_audit"
                    or not isinstance(raw, dict) or not isinstance(raw.get("finance"), dict)
                    or raw["finance"].get("package_id") != payload["pin"]["project_cost_snapshot_id"]):
                raise ValueError
        except (OSError, EOFError, CompressionError, TypeError, ValueError, KeyError, AttributeError, RecursionError):
            return {}, "integrity_failed"
        return raw, "verified"

    def _archive_sources(self, payload, audit):
        pin = payload["pin"]
        saved = payload["report_context"]
        digests = {}
        try:
            catalog = self._catalog()
        except ApiError:
            catalog = None
        if catalog is not None:
            model = catalog["model"]
            if (catalog["package_id"] != pin["project_cost_snapshot_id"]
                    or canonical_hash({"package_id": catalog["package_id"], "model": model}) != pin["package_hash"]):
                catalog = None
            else:
                expected = saved["project_cost_snapshot"]["file_hashes"]
                for source in model.get("source_files", ()):
                    key, digest = source.get("source_id"), source.get("sha256")
                    if (isinstance(key, str) and identifier(SHA256, digest)
                            and digest == expected.get(key) == model["file_hashes"].get(key)
                            and source.get("access") in ("local_authorized", "local_only", "open", "public", "synthetic")):
                        digests[key] = digest
        if audit:
            try:
                baseline = self._baseline()
            except ApiError:
                baseline = None
            if baseline is not None and canonical_hash(baseline) == pin["baseline_projection_hash"]:
                trusted, denied = allowed_sources(baseline, {})
                for source in baseline["sources"]:
                    key, digest = source["source_id"], source.get("sha256")
                    if key in trusted and source.get("rights") == "open" and identifier(SHA256, digest):
                        digests[key] = digest
                for key in denied:
                    digests.pop(key, None)
        return catalog, digests

    def _verify_historical_fnpv(self, payload, bundle, catalog, digests):
        proposal = payload["proposal"]
        key = proposal["case_id"]
        if (payload["pin"]["code_ref"] != NORMALIZED_PROGRAM_REVISION or catalog is None or not digests
                or key not in ("program-12", "program-14")
                or any(proposal[field] for field in ("groups", "patches", "shocks"))):
            return {}
        historical = bundle["result"]["finance"]
        expected_case = key.rsplit("-", 1)[1] + "-S-B-rencana"
        if (historical.get("case_id") != expected_case
                or historical.get("package_id") != payload["pin"]["project_cost_snapshot_id"]):
            return {}
        try:
            selected = next(case for case in catalog["scenario_matrix"] if case["id"] == key)
            fresh = self._model().finance_for_scope(json.loads(canonical_json(proposal)), selected)
            point = fresh["metrics"]["fnpv"]
            if (fresh.get("package_id") != payload["pin"]["project_cost_snapshot_id"]
                    or point.get("unit") != "IDR" or point.get("basis") != "nominal"
                    or not isinstance(archive_lineage(point, digests), list)):
                return {}
        except Exception:
            # The input/run integrity is intact. An unavailable independent
            # source must withhold the number without blocking the archive.
            return {}
        return {"fnpv": point}

    def _historical_view(self, row, payload, bundle):
        try:
            self._verify_archive_pins(payload)
            audit, audit_status = self._private_archive(row, bundle, payload)
            catalog, digests = self._archive_sources(payload, audit)
            independent = self._verify_historical_fnpv(payload, bundle, catalog, digests)
            result = historical_result(bundle["result"], audit, digests, independent, payload["pin"]["code_ref"])
            digest = canonical_hash(result)
        except (KeyError, TypeError, ValueError, AttributeError, RecursionError):
            raise _integrity() from None
        return bundle | {"result": result, "manifest": bundle["manifest"] | {
            "view_kind": "historical", "view_contract_version": ARCHIVE_VIEW_VERSION,
            "original_result_hash": bundle["manifest"]["result_hash"],
            "result_hash": digest, "view_result_hash": digest,
            "archive_audit_status": audit_status, "replay_status": "version_unavailable",
        }}

    def _verify_active(self, row, payload, replay):
        try:
            binding, _, allowed, blocked = self._pin()
        except ApiError:
            raise _unavailable(row["run_id"], replay=replay) from None
        if binding != payload["pin"]:
            raise _unavailable(row["run_id"], replay=replay)
        return allowed, blocked

    def _compare(self, row, payload, *, replay=False):
        allowed, blocked = self._verify_active(row, payload, replay)
        try:
            # Give the model a fresh copy of the exact stored proposal.
            selected = json.loads(canonical_json(payload["proposal"]))
            raw = self._model().compare(selected, payload["seed"])
            if (raw["status"] not in ("complete", "succeeded", "partial", "failed", "missing_input", "computed")
                    or raw["finance"].get("package_id", payload["pin"]["project_cost_snapshot_id"])
                    != payload["pin"]["project_cost_snapshot_id"]
                    or not all(isinstance(raw[key], dict) for key in ("activity", "regional", "environment"))
                    or not isinstance(raw["policy"], (list, tuple))):
                raise ValueError
            spatial = raw["environment"].get("diagnostics", {}).get("revc_manifest_hash")
            if spatial is not None and spatial != payload["pin"].get("spatial_inventory_manifest_hash"):
                raise _unavailable(row["run_id"], replay=replay)
            result = report_result(raw, allowed, blocked, patches=selected["patches"])
            canonical_json(result).encode("utf-8")
        except ApiError:
            raise
        except Exception as error:
            if isinstance(error, ValueError) and error.args == ("SITE_INDEX_PIN_MISMATCH",):
                raise _unavailable(row["run_id"], replay=replay) from None
            raise ApiError(503, "kendal_comparison_unavailable", "Perbandingan Kendal tidak dapat diselesaikan.",
                           run_id=row["run_id"]) from None
        self._verify_active(row, payload, replay)
        return result, raw

    @staticmethod
    def _manifest(row, payload, result):
        return payload["pin"] | {
            "run_id": row["run_id"], "input_hash": row["input_hash"], "proposal_ref": row["proposal_ref"],
            "seed": row["seed"], "result_hash": canonical_hash(result), "export_policy": EXPORT_POLICY,
            "replay_status": "recompute_with_pinned_versions",
        }

    def submit(self, request):
        submission(request)
        row = self._reserve(request)
        payload = self._payload(row)
        ready = self._read_result(row, payload)
        if ready is not None:
            return ready, False
        run_id = row["run_id"]
        with _claim(self.locks / (run_id + ".lock"), run_id):
            ready = self._read_result(row, payload)
            if ready is not None:
                return ready, False
            result, raw = self._compare(row, payload)
            bundle = {"run_id": run_id, "proposal_ref": row["proposal_ref"], "status": result["status"],
                      "manifest": self._manifest(row, payload, result), "result": result}
            audit = {"run_id": run_id, "manifest": bundle["manifest"], "proposal": payload["proposal"],
                     "raw_model": raw, "usage": "restricted_local_audit"}
            content = canonical_json(json_safe(audit)).encode("utf-8")
            packed = gzip.compress(content, compresslevel=3, mtime=0)

            def save_completed(db):
                db.execute("INSERT INTO kendal_audits VALUES (?, ?, ?)", (run_id, packed, sha256(packed).hexdigest()))
                db.execute("INSERT INTO kendal_results VALUES (?, ?, ?)", (run_id, canonical_json(bundle), canonical_hash(bundle)))

            self._write(save_completed)
            return bundle, True

    def result(self, run_id):
        row = self._read_run(run_id)
        result = self._read_result(row)
        if result is None:
            raise ApiError(409, "run_pending", "Kirim ulang permintaan untuk run tanpa hasil tersimpan.",
                           run_id=run_id)
        return result

    def context(self, run_id):
        row = self._read_run(run_id)
        payload = self._payload(row)
        selected = payload["proposal"]
        pin = payload["pin"]
        return payload["report_context"] | pin | {
            "run_id": run_id, "input_hash": row["input_hash"], "proposal_ref": row["proposal_ref"],
            "case_id": selected["case_id"], "seed": payload["seed"],
            "input": {"proposal_hash": canonical_hash(selected), "patch_count": len(selected["patches"]),
                      "group_ids": sorted(selected["groups"]), "shocks": selected["shocks"]},
        }

    def replay(self, run_id):
        row = self._read_run(run_id)
        payload = self._payload(row)
        if (payload["pin"]["contract_version"] != CONTRACT_VERSION
                or payload["pin"]["code_ref"] != self.code_ref
                or payload["pin"]["implementation_ref"] != self.implementation_ref):
            raise _unavailable(run_id, replay=True)
        stored = self._read_result(row, payload)
        if stored is None:
            raise ApiError(409, "run_pending", "Run belum memiliki hasil tersimpan.", run_id=run_id)
        result, _ = self._compare(row, payload, replay=True)
        previous = stored["manifest"]["result_hash"]
        replayed = canonical_hash(result)
        return {"run_id": run_id, "input_hash": row["input_hash"], "matches": previous == replayed,
                "stored_result_hash": previous, "replayed_result_hash": replayed}
