"""Validation and import for the frozen v1 evidence manifest."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from hashlib import sha256
import json
import re

from kendal.contract import canonical_hash, canonical_json, validate


GEOGRAPHY_VERSION = "kendal-demo-v1"
_GEOGRAPHIES = (
    ("ID", "Indonesia", "country", None),
    ("33", "Jawa Tengah", "province", "ID"),
    ("33.24", "Kabupaten Kendal", "regency", "33"),
    ("33.25", "Kabupaten Batang", "regency", "33"),
    ("33.74", "Kota Semarang", "municipality", "33"),
)
_GEOGRAPHY_IDS = frozenset(row[0] for row in _GEOGRAPHIES)
_EXPORT_LICENSES = frozenset({"CC0-1.0", "CC-BY-4.0"})
_EXPORT_BLOCKED = "EVIDENCE_EXPORT_BLOCKED"
_URI_SCHEME = re.compile(r"[a-zA-Z][a-zA-Z0-9+.-]+:")


def _local_source_uri(uri):
    uri = uri.lstrip()
    return uri.lower().startswith("file:") or not _URI_SCHEME.match(uri)


def geography_register(version=GEOGRAPHY_VERSION):
    """Return the versioned demo hierarchy and its boundary availability."""
    if version != GEOGRAPHY_VERSION:
        raise ValueError("Unknown geography_version")
    return {
        "geography_version": version,
        "entries": [
            {
                "geography_id": code,
                "name": name,
                "level": level,
                "parent_id": parent,
                "boundary_status": "unavailable",
            }
            for code, name, level, parent in _GEOGRAPHIES
        ],
    }


def require_geography(code):
    if code not in _GEOGRAPHY_IDS:
        raise ValueError("geography_id is absent from the geography register")


@dataclass(frozen=True, slots=True)
class ImportedSnapshot:
    """Canonical manifest text, with no shared mutable record or artifact buffer."""

    manifest_hash: str
    canonical_manifest: str

    def as_dict(self):
        return json.loads(self.canonical_manifest)


def _no_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key in snapshot")
        result[key] = value
    return result


def _reject_json_constant(_):
    raise ValueError("Snapshot JSON must contain finite values")


def validate_snapshot(snapshot, *, expected_manifest_hash=None):
    """Check manifest metadata. File contents are verified by import_snapshot."""
    validate("DatasetSnapshot", snapshot)
    if snapshot["geography_version"] != GEOGRAPHY_VERSION:
        raise ValueError("Unknown geography_version")
    manifest_hash = canonical_hash({
        key: value for key, value in snapshot.items() if key != "manifest_hash"
    })
    if manifest_hash != snapshot["manifest_hash"]:
        raise ValueError("manifest_hash does not match the canonical snapshot")
    if expected_manifest_hash is not None and manifest_hash != expected_manifest_hash:
        raise ValueError("Snapshot differs from its pinned manifest_hash")

    cutoff = snapshot["publication_cutoff"]
    acquired_date = snapshot["acquired_at"][:10]
    if cutoff > acquired_date:
        raise ValueError("publication_cutoff follows acquired_at")

    seen = set()
    scope = snapshot["license_scope"]
    for source in snapshot["source_records"]:
        source_id = source["source_id"]
        if source_id in seen:
            raise ValueError("duplicate source_id in snapshot")
        seen.add(source_id)
        for field, value in source.items():
            if isinstance(value, str) and not value.strip():
                raise ValueError(f"SourceRecord {field} is blank")
        require_geography(source["geography_id"])
        if _local_source_uri(source["source_uri"]) and "sha256" not in source:
            raise ValueError("SourceRecord sha256 is required for a file source")
        if source["accessed_date"] > acquired_date:
            raise ValueError("SourceRecord accessed_date follows acquired_at")
        release_date = source.get("release_date")
        if release_date and (release_date > cutoff or release_date > source["accessed_date"]):
            raise ValueError("SourceRecord release_date follows cutoff or accessed_date")

        kind = source["evidence_class"]
        status = source["verification_status"]
        access = source["access"]
        synthetic = kind == "synthetic"
        if synthetic != (status == "synthetic"):
            raise ValueError("SourceRecord verification_status conflicts with evidence_class")
        if (access == "synthetic" and not synthetic) or (synthetic and access == "public"):
            raise ValueError("SourceRecord access conflicts with evidence_class")
        if kind == "draft_quote" and status == "verified":
            raise ValueError("SourceRecord verification_status cannot verify a draft quotation")
        if kind == "derived" and not source.get("transformation"):
            raise ValueError("SourceRecord transformation is required for derived evidence")
        if (scope == "synthetic" and access != "synthetic") or (
            scope == "public" and access == "restricted"
        ):
            raise ValueError("SourceRecord access conflicts with snapshot license_scope")


def import_snapshot(document, *, artifacts=None, expected_manifest_hash=None):
    """Validate a v1 mapping or UTF-8 JSON and verify explicitly supplied bytes.

    Artifacts are keyed by source_id. URIs in the manifest remain metadata.
    """
    if isinstance(document, bytes):
        document = document.decode("utf-8")
    if isinstance(document, str):
        document = json.loads(
            document, object_pairs_hook=_no_duplicate_keys, parse_constant=_reject_json_constant,
        )
    if not isinstance(document, Mapping):
        raise ValueError("Snapshot must be a JSON object")
    canonical = canonical_json(dict(document))
    snapshot = json.loads(canonical)
    validate_snapshot(snapshot, expected_manifest_hash=expected_manifest_hash)

    declared = {
        row["source_id"]: row["sha256"] for row in snapshot["source_records"] if "sha256" in row
    }
    artifacts = {} if artifacts is None else artifacts
    if not isinstance(artifacts, Mapping) or declared.keys() != artifacts.keys():
        raise ValueError("Supplied artifact IDs must match sources declaring sha256")
    for source_id, digest in declared.items():
        content = artifacts[source_id]
        if not isinstance(content, bytes) or sha256(content).hexdigest() != digest:
            raise ValueError("Source artifact sha256 does not match")
    return ImportedSnapshot(snapshot["manifest_hash"], canonical)


def require_exportable(snapshot, source_ids=None):
    """Return attribution records after checking complete lineage and license scope.

    Omit source_ids for a whole-snapshot check. A supplied sequence must name all
    contributing sources, including transitive inputs to derived results.
    """
    try:
        validate_snapshot(snapshot)
    except ValueError:
        raise PermissionError(_EXPORT_BLOCKED) from None
    if snapshot["license_scope"] == "restricted":
        raise PermissionError(_EXPORT_BLOCKED)
    sources = {row["source_id"]: row for row in snapshot["source_records"]}
    if source_ids is not None and (
        not isinstance(source_ids, Sequence) or isinstance(source_ids, (str, bytes))
        or not source_ids
        or any(not isinstance(source_id, str) or source_id not in sources for source_id in source_ids)
    ):
        raise PermissionError(_EXPORT_BLOCKED)
    ids = sources if source_ids is None else dict.fromkeys(source_ids)
    records = [sources[source_id] for source_id in ids]
    # V1 has no SourceRecord parent links. Check every possible source for a
    # selected derived record before allowing any of its attribution records out.
    relevant = sources.values() if any(row["evidence_class"] == "derived" for row in records) else records
    if any(
        row["access"] == "restricted" or row["license"] not in _EXPORT_LICENSES
        or _local_source_uri(row["source_uri"])
        for row in relevant
    ):
        raise PermissionError(_EXPORT_BLOCKED)
    return [dict(row) for row in records]
