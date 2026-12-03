"""SB-11 December as-of, permission and real intake tests."""

from dataclasses import replace
from hashlib import sha256
import json
import os
from pathlib import Path

import pytest

import kendal.data as intake


def _source(source_id, **overrides):
    payload = source_id.encode()
    fields = dict(
        source_id=source_id, publisher="Fixture publisher", title="Fixture series",
        source_version="1", spatial_scope="Kendal", evidence_class="primary",
        rights="open", license="CC-BY-4.0", uri="https://example.org/dataset",
        observed_from="2026-11-01", observed_to="2026-11-28",
        released_at="2026-11-29T20:00:00+07:00",
        accessed_at="2026-12-04", sha256=sha256(payload).hexdigest(),
    )
    return intake.SourceRecord(**(fields | overrides))


def _build(sources, layers=(), **options):
    artifacts = {source.source_id: source.source_id.encode() for source in sources if source.sha256}
    return intake.build_baseline(
        sources, layers, geography_version="fixture-geography", artifacts=artifacts, **options,
    )


def _layer(source_id, **overrides):
    data = dict(layer_id=source_id, source_ids=(source_id,), thematic_group="test",
                geography_scope="Kendal", resolution_m="10", max_resolution_m="20",
                coverage_count=0, coverage_denominator=0, coverage_unit="fitur")
    return intake.LayerMetadata(**(data | overrides))


def test_historical_and_supplemental_preserve_observation_period():
    early = _source("early")
    boundary = _source("boundary", released_at="2026-11-30T16:59:59Z")
    late = _source("late", released_at="2026-12-02T00:00:00+07:00")
    one_second_late = _source("one-second-late", released_at="2026-11-30T17:00:00Z")
    unknown = _source("unknown", released_at=None)
    independently_proven = _source(
        "proven", released_at=None, available_by="2026-11-30",
        availability_evidence="https://example.org/version/1",
    )
    context = _source("context", purpose="context")
    undated = _source("undated", observed_from=None, observed_to=None)
    sources = [early, boundary, late, one_second_late, unknown, independently_proven, context, undated]
    snapshot = _build(sources, [_layer(row.source_id) for row in sources]).as_dict()
    assert snapshot["cutoff_at"] == "2026-11-30T23:59:59+07:00"
    assert snapshot["layer_ids"] == ["boundary", "early", "proven"]
    rows = {row["source_id"]: row for row in snapshot["sources"]}
    assert rows["late"]["observed_to"] == "2026-11-28"
    assert rows["late"]["released_at"] == "2026-12-02T00:00:00+07:00"
    assert rows["late"]["availability"] == "post_cutoff"
    assert rows["unknown"]["availability"] == "release_unknown"
    assert rows["unknown"]["released_at"] is None
    assert rows["undated"]["availability"] == "observation_unknown"
    assert rows["context"]["availability"] == "context_only"


def test_snapshot_hash_and_exact_artifact_are_pinned(tmp_path):
    source = _source("first")
    path = tmp_path / "real-bytes"
    path.write_bytes(b"first")
    params = dict(geography_version="fixture-geography", artifacts={"first": path})
    snapshot = intake.build_baseline([source], [_layer("first")], **params)
    assert intake.build_baseline([source], [_layer("first")], **params,
                                 expected_manifest_hash=snapshot.manifest_hash) == snapshot
    changed = replace(source, title="Revised title")
    with pytest.raises(ValueError, match="pinned manifest_hash"):
        intake.build_baseline([changed], [_layer("first")], **params,
                              expected_manifest_hash=snapshot.manifest_hash)
    path.write_bytes(b"first with different bytes")
    with pytest.raises(ValueError, match="artifact sha256"):
        intake.build_baseline([source], [_layer("first")], **params)


def test_restricted_lineage_redacts_layer_and_blocks_export():
    private = _source("internal", rights="local_only", license="local agreement",
                      uri=None, locator="owner-only/private-artifact", title="PRIVATE TITLE",
                      reconciliation_notes="PRIVATE NOTE")
    derived = _source("derived", evidence_class="derived", parent_source_ids=("internal",))
    snapshot = _build([private, derived], [_layer("derived")])
    public = snapshot.as_dict()
    public_json = json.dumps(public)
    assert "PRIVATE" not in public_json
    assert "owner-only" not in public_json
    assert private.sha256 not in public_json
    assert "derived" not in public["layer_ids"]
    assert snapshot.as_local_dict()["sources"][1]["locator"] == "owner-only/private-artifact"
    with pytest.raises(PermissionError, match="EVIDENCE_EXPORT_BLOCKED"):
        snapshot.require_exportable(["derived"])


def test_odbl_attribution_is_public_and_bulk_export_requires_separate_license_handling():
    source = _source("osm", rights="open", license="ODbL-1.0")
    snapshot = _build([source], [_layer("osm")])
    assert snapshot.as_dict()["sources"][0]["license"] == "ODbL-1.0"
    with pytest.raises(PermissionError, match="EVIDENCE_EXPORT_BLOCKED"):
        snapshot.require_exportable(["osm"])


@pytest.mark.parametrize("case", ["source", "layer", "unknown_source", "lineage_cycle"])
def test_duplicate_ids_and_invalid_links_are_rejected(case):
    first = _source("first")
    cases = {
        "source": ([first, first], [_layer("first")], "duplicate source_id"),
        "layer": ([first], [_layer("first"), _layer("first")], "duplicate layer_id"),
        "unknown_source": ([first], [_layer("other")], "unknown source"),
        "lineage_cycle": ([replace(first, evidence_class="derived", parent_source_ids=("first",))],
                          [], "cycle"),
    }
    sources, layers, message = cases[case]
    with pytest.raises(ValueError, match=message):
        _build(sources, layers)


def test_resolution_gap_and_null_are_distinct_from_zero():
    rows = [_source(key) for key in ("coarse", "unknown", "zero", "unmeasured")]
    specs = [_layer("coarse", resolution_m="30"), _layer("unknown", resolution_m=None),
             _layer("zero", coverage_count=0, coverage_denominator=1),
             _layer("unmeasured", coverage_count=None, coverage_denominator=None)]
    manifest = _build(rows, specs).as_dict()
    layers = {row["layer_id"]: row for row in manifest["layers"]}
    assert manifest["layer_ids"] == ["unmeasured", "zero"]
    assert layers["coarse"]["reason_codes"] == ["RESOLUTION_INSUFFICIENT"]
    assert layers["unknown"]["reason_codes"] == ["RESOLUTION_UNKNOWN"]
    assert layers["unmeasured"]["coverage_count_or_status"] is None
    assert layers["zero"]["coverage_count_or_status"] == 0
    assert layers["zero"]["status"] == "partial"
    assert manifest["status"] == "partial"


def test_coverage_counts_occurrences_duplicates_conflicts_and_unknown_ids():
    rows = [
        {"id": "01", "attributes": {"height": 0}},
        {"id": "01", "attributes": {"height": 0}},
        {"id": "01", "attributes": {"height": 3}},
        {"id": "02", "attributes": {"height": None}},
        {"id": "99", "attributes": {"height": 7}},
        {"attributes": {}},
    ]
    result = intake.audit_feature_coverage(rows, expected_ids={"01", "02", "03"},
                                           required_attributes=("height",))
    assert result == {
        "row_count": 6, "unique_id_count": 3, "duplicate_row_count": 2,
        "conflicting_ids": ["01"], "rows_without_id": 1,
        "coverage_count": 2, "coverage_denominator": 3,
        "missing_expected_ids": ["03"], "unexpected_ids": ["99"],
        "missing_attributes": {"height": 1},
    }


def test_unit_normalization_preserves_zero_and_missing():
    assert intake.normalize_quantity("1.25", "ha", "m2") == "12500"
    assert intake.normalize_quantity("0", "cm", "m") == "0"
    assert intake.normalize_quantity(None, "kg", "t") is None
    with pytest.raises(ValueError, match="compatible"):
        intake.normalize_quantity("1", "TEU", "t")


@pytest.mark.skipif(not os.getenv("SANDBOX_SB11_ATLAS_ROOT"), reason="Set SB-11 Atlas root for read-only intake")
def test_real_kendal_inputs():
    snapshot = intake.load_baseline(
        Path(os.environ["SANDBOX_SB11_ATLAS_ROOT"]),
        fs_root=os.getenv("SANDBOX_SB11_FS_ROOT"),
    )
    public = snapshot.as_dict()
    local = snapshot.as_local_dict()
    sources = {row["source_id"]: row for row in local["sources"]}
    layers = {row["layer_id"]: row for row in local["layers"]}
    assert public["layer_ids"] == ["land-cover", "osm-inventory"]
    assert public["status"] == "partial"
    assert sources["osm-java-2026-11-29"]["availability"] == "historical"
    assert sources["esa-worldcover-2021-v200-kendal"]["released_at"] == "2022-10-28"
    assert sources["big-kendal-admin"]["availability"] == "release_unknown"
    assert layers["admin-districts"]["coverage_count_or_status"] == 20
    assert layers["admin-villages"]["coverage_count_or_status"] == 286
    assert layers["admin-villages"]["audit"]["duplicate_row_count"] == 0
    assert layers["atlas-buildings"]["coverage_count_or_status"] == 4309
    assert layers["water-network"]["coverage_count_or_status"] is None
    assert snapshot.require_exportable(["esa-worldcover-2021-v200-kendal"])[0]["license"] == "CC-BY-4.0"
    if os.getenv("SANDBOX_SB11_FS_ROOT"):
        assert sources["fs-f1-model-context"]["availability"] == "context_only"
        assert sources["fs-f1-model-context"]["sha256"] is not None
        assert all("locator" not in row for row in public["sources"] if row["rights"] == "local_only")


def test_two_editions_are_retained_even_when_only_earlier_version_qualifies():
    early = _source("edition-1", source_version="1")
    late = _source("edition-2", source_version="2", released_at="2026-12-02",
                   reconciliation_notes="December revision has its own observation and release labels.")
    plan = [_layer("series", source_ids=("edition-1",))]
    baseline = _build([early, late], plan)
    reordered = _build([late, early], plan)
    assert baseline == reordered
    assert baseline.as_dict()["layers"][0]["source_ids"] == ["edition-1"]
    assert baseline.as_dict()["supplemental_source_ids"] == ["edition-2"]
    assert baseline.as_dict()["sources"][1]["source_version"] == "2"


def test_observation_time_after_cutoff_fails_as_of_filter():
    source = _source("later-observation", observed_to="2026-11-30T14:00:00+07:00")
    manifest = _build([source], [_layer(source.source_id)],
                      cutoff_at="2026-11-30T12:00:00+07:00").as_dict()
    assert manifest["layer_ids"] == []
    assert manifest["sources"][0]["availability"] == "observation_after_cutoff"


def test_public_record_rejects_nonpublic_availability_locator():
    with pytest.raises(ValueError, match="public HTTPS"):
        _source("open-but-unsafe", available_by="2026-11-28",
                availability_evidence="E:/restricted/proof.md")


def test_missing_atlas_root_retains_metadata_and_null(tmp_path):
    snapshot = intake.load_baseline(tmp_path)
    public = snapshot.as_dict()
    assert public["status"] == "missing_input"
    assert public["layer_ids"] == []
    layers = {row["layer_id"]: row for row in public["layers"]}
    assert layers["osm-inventory"]["reason_codes"] == ["ARTIFACT_MISSING"]
    assert layers["admin-villages"]["coverage_count_or_status"] is None


def test_duplicate_coverage_is_flagged_even_with_matching_denominator():
    source = _source("repeated")
    audit = intake.audit_feature_coverage([{"id": "x"}, {"id": "x"}], expected_ids={"x"})
    manifest = _build([source], [_layer("repeated", coverage_count=1, coverage_denominator=1,
                                       audit=audit)]).as_dict()
    assert manifest["layers"][0]["status"] == "partial"
    assert manifest["layers"][0]["reason_codes"] == ["COVERAGE_ID_ISSUES"]
