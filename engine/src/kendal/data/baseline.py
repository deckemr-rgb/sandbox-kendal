"""Immutable as-of manifest for current-state evidence, apart from v1 run inputs."""

from dataclasses import asdict, dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from hashlib import file_digest, sha256
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from kendal.contract import canonical_hash, canonical_json

from .coverage import positive_decimal

_WIB = timezone(timedelta(hours=7))
BASELINE_CUTOFF = "2026-11-30T23:59:59+07:00"
CATALOG_VERSION = "kendal-evidence-2026-12-v1"
_OPEN_LICENSES = {"CC0-1.0", "CC-BY-4.0", "ODbL-1.0"}
_EXPORT_LICENSES = _OPEN_LICENSES - {"ODbL-1.0"}
_RIGHTS = {"open", "reference_only", "local_only", "unconfirmed"}
_CLASSES = {"primary", "derived", "draft_quote", "assumption", "reference"}
_ID = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.:@/-]{0,159}")
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
_HIDDEN = {"local_only", "unconfirmed"}


def _timestamp(value):
    """Treat a date-only publication as known by the end of that WIB date."""
    if not isinstance(value, str):
        raise ValueError("Expected an ISO date or offset-aware datetime")
    if _DATE.fullmatch(value):
        return datetime.combine(date.fromisoformat(value), time(23, 59, 59), _WIB)
    instant = datetime.fromisoformat(value)
    if instant.utcoffset() is None or "T" not in value:
        raise ValueError("Expected an ISO date or offset-aware datetime")
    return instant


def _https(uri):
    if not isinstance(uri, str):
        return False
    parsed = urlsplit(uri)
    return parsed.scheme == "https" and bool(parsed.hostname) and parsed.username is None


@dataclass(frozen=True, slots=True, kw_only=True)
class SourceRecord:
    source_id: str
    publisher: str
    title: str
    source_version: str
    spatial_scope: str
    evidence_class: str
    rights: str
    accessed_at: str | None = None
    license: str | None = None
    uri: str | None = None
    locator: str | None = None
    observed_from: str | None = None
    observed_to: str | None = None
    released_at: str | None = None
    available_by: str | None = None
    availability_evidence: str | None = None
    resolution_or_scale: str | None = None
    sha256: str | None = None
    artifact_missing: bool = False
    purpose: str = "baseline"
    parent_source_ids: tuple[str, ...] = ()
    reconciliation_notes: str | None = None

    def __post_init__(self):
        if not isinstance(self.source_id, str) or not _ID.fullmatch(self.source_id):
            raise ValueError("Invalid source_id")
        if any(not isinstance(text, str) or not text.strip() for text in (
            self.publisher, self.title, self.source_version, self.spatial_scope,
        )):
            raise ValueError("Source publisher, title, version and scope are required")
        if self.evidence_class not in _CLASSES or self.rights not in _RIGHTS:
            raise ValueError("Invalid source evidence class or rights")
        if self.purpose not in {"baseline", "context"}:
            raise ValueError("Invalid source purpose")
        if self.sha256 is not None and not re.fullmatch(r"[0-9a-f]{64}", self.sha256):
            raise ValueError("Invalid source sha256")
        if (self.locator is not None and not self.sha256) or (self.sha256 and not self.accessed_at):
            raise ValueError("File sources require sha256 and accessed_at")
        if self.rights == "open" and (self.license not in _OPEN_LICENSES or not _https(self.uri)):
            raise ValueError("Open source requires a supported license and public HTTPS URI")
        if self.rights == "reference_only" and not _https(self.uri):
            raise ValueError("Reference source requires a public HTTPS URI")
        if (self.rights not in _HIDDEN and self.availability_evidence is not None
                and not _https(self.availability_evidence)):
            raise ValueError("Availability evidence requires a public HTTPS URI")
        if self.available_by and not self.availability_evidence:
            raise ValueError("available_by requires exact-version availability evidence")
        accessed = _timestamp(self.accessed_at) if self.accessed_at else None
        for available in (self.released_at, self.available_by):
            if available is not None and (accessed is None or _timestamp(available) > accessed):
                raise ValueError("Source availability follows accessed_at or has no access date")
        observed = [_timestamp(day) for day in (self.observed_from, self.observed_to) if day is not None]
        if len(observed) == 2 and observed[0] > observed[1]:
            raise ValueError("Invalid source observation interval")
        if self.evidence_class == "derived" and not self.parent_source_ids:
            raise ValueError("Derived source requires parent_source_ids")
        if len(self.parent_source_ids) != len(set(self.parent_source_ids)):
            raise ValueError("duplicate parent source_id")

    def availability(self, cutoff):
        if self.purpose == "context":
            return "context_only"
        available = self.released_at or self.available_by
        if available is None:
            return "release_unknown"
        if _timestamp(available) > cutoff:
            return "post_cutoff"
        if self.observed_to is None:
            return "observation_unknown"
        if _timestamp(self.observed_to) > cutoff:
            return "observation_after_cutoff"
        if self.artifact_missing:
            return "artifact_missing"
        if self.evidence_class not in {"primary", "derived"} or not self.sha256:
            return "reference_only"
        return "historical"


@dataclass(frozen=True, slots=True, kw_only=True)
class LayerMetadata:
    layer_id: str
    source_ids: tuple[str, ...]
    thematic_group: str
    geography_scope: str
    resolution_m: str | None = None
    max_resolution_m: str | None = None
    coverage_count: int | None = None
    coverage_denominator: int | None = None
    coverage_unit: str | None = None
    attribution: str | None = None
    missing_reason: str | None = None
    audit: dict | None = None
    stale_after: str | None = None
    min_zoom: int | None = None
    max_zoom: int | None = None
    service_health: str = "not_checked"
    data_ready: bool = True

    def __post_init__(self):
        if not isinstance(self.layer_id, str) or not _ID.fullmatch(self.layer_id):
            raise ValueError("Invalid layer_id")
        if len(self.source_ids) != len(set(self.source_ids)):
            raise ValueError("duplicate layer source_id")
        for name in ("resolution_m", "max_resolution_m"):
            val = getattr(self, name)
            if val is not None:
                positive_decimal(val)
        for qty in (self.coverage_count, self.coverage_denominator):
            if qty is not None and (type(qty) is not int or qty < 0):
                raise ValueError("Coverage requires a nonnegative integer or null")
        if self.coverage_count is not None and not self.coverage_unit:
            raise ValueError("Coverage counts require a unit")
        if (self.coverage_count is not None and self.coverage_denominator is not None
                and self.coverage_count > self.coverage_denominator):
            raise ValueError("Coverage count exceeds its denominator")
        if any(z is not None and (type(z) is not int or not 0 <= z <= 30)
               for z in (self.min_zoom, self.max_zoom)):
            raise ValueError("Zoom must be an integer between 0 and 30 or null")
        if self.min_zoom is not None and self.max_zoom is not None and self.min_zoom > self.max_zoom:
            raise ValueError("Minimum zoom cannot exceed maximum zoom")
        if self.stale_after is not None:
            date.fromisoformat(self.stale_after)


@dataclass(frozen=True, slots=True)
class BaselineSnapshot:
    snapshot_id: str
    manifest_hash: str
    _public_manifest: str = field(repr=False)
    _local_manifest: str = field(repr=False)

    def as_dict(self):
        """Return a public metadata projection, without local locators or counts."""
        return json.loads(self._public_manifest)

    def as_local_dict(self):
        """Return the complete manifest for explicitly authorized local callers."""
        return json.loads(self._local_manifest)

    def require_exportable(self, source_ids):
        """Allow data export only for complete historical CC lineage."""
        try:
            if isinstance(source_ids, (str, bytes)):
                raise ValueError
            ids = list(source_ids)
            if not ids or not all(isinstance(item, str) for item in ids):
                raise ValueError
            rows = {row["source_id"]: row for row in self.as_dict()["sources"]}
            lineage = dict.fromkeys(item for source_id in ids for item in _lineage(rows, source_id))
            if any(
                rows[item]["rights"] != "open" or rows[item]["availability"] != "historical"
                or rows[item].get("license") not in _EXPORT_LICENSES
                for item in lineage
            ):
                raise ValueError
        except (KeyError, TypeError, ValueError):
            raise PermissionError("EVIDENCE_EXPORT_BLOCKED") from None
        return [rows[item] for item in lineage]


def _lineage(records, source_id, trail=()):
    if source_id in trail:
        raise ValueError("Source lineage contains a cycle")
    if source_id not in records:
        raise ValueError("Layer or lineage references an unknown source")
    yield source_id
    for parent in records[source_id].get("parent_source_ids", ()):
        yield from _lineage(records, parent, (*trail, source_id))


def _index(rows, key):
    indexed = {}
    for row in rows:
        value = getattr(row, key)
        if value in indexed:
            raise ValueError(f"duplicate {key}")
        indexed[value] = row
    return dict(sorted(indexed.items()))


def _check_artifacts(records, artifacts):
    declared = {row.source_id: row.sha256 for row in records.values() if row.sha256}
    if artifacts.keys() != declared.keys():
        raise ValueError("Supplied artifact IDs must match sources declaring sha256")
    for source_id, artifact in artifacts.items():
        if isinstance(artifact, bytes):
            digest = sha256(artifact).hexdigest()
        elif isinstance(artifact, Path):
            try:
                with artifact.open("rb") as stream:
                    digest = file_digest(stream, "sha256").hexdigest()
            except OSError:
                raise ValueError("Source artifact could not be read") from None
        else:
            raise ValueError("Source artifacts must be bytes or Path objects")
        if digest != declared[source_id]:
            raise ValueError("Source artifact sha256 does not match")


def _public_source(row):
    if row["rights"] in _HIDDEN:
        return {key: row[key] for key in (
            "source_id", "rights", "evidence_class", "availability", "purpose",
        )}
    hidden_fields = {"locator"}
    if row["rights"] != "open":
        hidden_fields.add("sha256")
    return {key: value for key, value in row.items() if key not in hidden_fields}


def _layer_record(layer, records, cutoff):
    lineage = {item for source_id in layer.source_ids for item in _lineage(records, source_id)}
    sources = [records[key] for key in layer.source_ids]
    periods = [{"source_id": row["source_id"], "observed_from": row["observed_from"],
                "observed_to": row["observed_to"]} for row in sources]
    reasons = set()
    if not layer.data_ready:
        reasons.add("LAYER_NOT_PREPARED")
    if not sources:
        reasons.add("SOURCE_MISSING")
    if any(records[key]["rights"] != "open" for key in lineage):
        reasons.add("RIGHTS_UNCONFIRMED_OR_RESTRICTED")
    reasons.update(
        records[key]["availability"].upper() for key in lineage
        if records[key]["availability"] != "historical"
    )
    if layer.max_resolution_m is not None:
        if layer.resolution_m is None:
            reasons.add("RESOLUTION_UNKNOWN")
        elif positive_decimal(layer.resolution_m) > positive_decimal(layer.max_resolution_m):
            reasons.add("RESOLUTION_INSUFFICIENT")
    status = "missing_input" if reasons else "available"
    if status == "available":
        if layer.coverage_denominator is None or layer.coverage_count is None:
            reasons.add("COVERAGE_UNMEASURED")
        elif layer.coverage_count < layer.coverage_denominator:
            reasons.add("COVERAGE_PARTIAL")
        if layer.stale_after and date.fromisoformat(layer.stale_after) < cutoff.astimezone(_WIB).date():
            reasons.add("OBSERVATION_STALE")
        if reasons:
            status = "partial"
    if layer.audit and any(layer.audit.get(key) for key in ("conflicting_ids", "duplicate_row_count", "rows_without_id")):
        reasons.add("COVERAGE_ID_ISSUES")
        if status == "available":
            status = "partial"
    row = asdict(layer)
    row["coverage_count_or_status"] = row.pop("coverage_count")
    row.update(
        observed_period=periods,
        precision={"resolution_m": layer.resolution_m, "max_resolution_m": layer.max_resolution_m},
        status=status, reason_codes=sorted(reasons),
        missing_reason=layer.missing_reason or (", ".join(sorted(reasons)) if reasons else None),
    )
    public = dict(row)
    if status == "missing_input":
        public.update(coverage_count_or_status=None, coverage_denominator=None, audit=None)
    if any(records[key]["rights"] in _HIDDEN for key in lineage):
        public.update(
            attribution=None, observed_period=[], resolution_m=None, max_resolution_m=None,
            precision={"resolution_m": None, "max_resolution_m": None},
            coverage_unit=None, stale_after=None, min_zoom=None, max_zoom=None,
            service_health="not_disclosed", missing_reason=", ".join(sorted(reasons)),
        )
    return row, public


def build_baseline(sources, layers, *, geography_version, geography_hash=None, artifacts=None,
                   cutoff_at=BASELINE_CUTOFF, expected_manifest_hash=None):
    """Validate artifact identity, reconstruct as-of availability and pin a manifest."""
    cutoff = _timestamp(cutoff_at)
    if _DATE.fullmatch(cutoff_at) or cutoff.utcoffset() != _WIB.utcoffset(None):
        raise ValueError("cutoff_at requires a timestamp with WIB offset +07:00")
    if not isinstance(geography_version, str) or not geography_version.strip():
        raise ValueError("geography_version is required")
    if geography_hash is not None and not re.fullmatch(r"[0-9a-f]{64}", geography_hash):
        raise ValueError("Invalid geography_hash")
    sources = _index(sources, "source_id")
    layers = _index(layers, "layer_id")
    _check_artifacts(sources, artifacts if artifacts is not None else {})
    records = {
        key: dict(asdict(source), availability=source.availability(cutoff))
        for key, source in sources.items()
    }
    initially_historical = {key for key, row in records.items() if row["availability"] == "historical"}
    public_records = []
    for key, row in records.items():
        parents = list(_lineage(records, key))[1:]
        if row["availability"] == "historical" and any(
            parent not in initially_historical for parent in parents
        ):
            row["availability"] = "lineage_unavailable"
        if any(records[parent]["rights"] in _HIDDEN for parent in parents):
            # Redact even if the downstream producer declared its own record open.
            public_records.append(_public_source(dict(row, rights="local_only")))
        else:
            public_records.append(_public_source(row))

    layer_rows, public_layers = [], []
    for layer in layers.values():
        local, public = _layer_record(layer, records, cutoff)
        layer_rows.append(local)
        public_layers.append(public)
    layer_ids = [row["layer_id"] for row in layer_rows if row["status"] in {"available", "partial"}]
    local = {
        "cutoff_at": cutoff.isoformat(),
        "time_policy": "Asia/Jakarta, inclusive; date-only evidence by end of local date",
        "source_availability_policy": "exact_version_release_or_documented_available_by_cutoff",
        "catalog_version": CATALOG_VERSION,
        "geography_version": geography_version,
        "geography_hash": geography_hash,
        "status": ("available" if all(row["status"] == "available" for row in layer_rows)
                   else "partial") if layer_ids else "missing_input",
        "layer_ids": layer_ids,
        "sources": list(records.values()),
        "layers": layer_rows,
        "supplemental_source_ids": [key for key, row in records.items() if row["availability"] != "historical"],
        "gaps": [{"layer_id": row["layer_id"], "value": None, "status": row["status"],
                  "reason_codes": row["reason_codes"]} for row in layer_rows if row["reason_codes"]],
    }
    digest = canonical_hash(local)
    if expected_manifest_hash is not None and expected_manifest_hash != digest:
        raise ValueError("Snapshot differs from its pinned manifest_hash")
    snapshot_id = f"kendal-status-quo:{digest}"
    local.update(snapshot_id=snapshot_id, manifest_hash=digest)
    public = {**local, "sources": public_records, "layers": public_layers}
    return BaselineSnapshot(snapshot_id, digest, canonical_json(public), canonical_json(local))
