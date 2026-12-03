from copy import deepcopy
from dataclasses import FrozenInstanceError
from hashlib import sha256
import json

import pytest

from kendal import data
from kendal.contract import Context, canonical_hash, canonical_json, fixture, validate


def rehash(snapshot):
    snapshot["manifest_hash"] = canonical_hash({
        key: value for key, value in snapshot.items() if key != "manifest_hash"
    })
    return snapshot


def context_for(demo, *, snapshot=None, activity=()):
    return Context(
        demo["project"], demo["scenarios"][4], demo["scenarios"][0],
        snapshot or demo["snapshot"], demo["inputs"], activity=activity,
    )


def test_demo_import_pins_existing_manifest_and_detaches_copies():
    snapshot = fixture("demo")["snapshot"]
    hash_pin = "d2427f9db6a225a19d33f13f594b72a6af13922908fb9eb6ebd7185227965eb3"
    imported = data.import_snapshot(canonical_json(snapshot), expected_manifest_hash=hash_pin)
    assert imported.as_dict() == snapshot
    assert imported.manifest_hash == hash_pin
    snapshot["source_records"][0]["publisher"] = "Changed"
    exported = imported.as_dict()
    exported["source_records"].clear()
    assert imported.as_dict()["source_records"][0]["publisher"] == "Sandbox Kabupaten Kendal"
    with pytest.raises(FrozenInstanceError):
        imported.manifest_hash = "changed"


def test_tamper_and_reused_id_with_new_content_fail_against_original_pin():
    snapshot = fixture("demo")["snapshot"]
    pin = snapshot["manifest_hash"]
    snapshot["source_records"][0]["locator"] = "Revisi pengujian"
    with pytest.raises(ValueError, match="manifest_hash"):
        data.import_snapshot(snapshot)
    rehash(snapshot)
    with pytest.raises(ValueError, match="pinned"):
        data.import_snapshot(snapshot, expected_manifest_hash=pin)


def test_import_checks_original_artifact_bytes_without_opening_source_uri():
    snapshot = fixture("demo")["snapshot"]
    source = snapshot["source_records"][0]
    artifact = b"synthetic test artifact\r\n"
    source["sha256"] = sha256(artifact).hexdigest()
    rehash(snapshot)
    artifacts = {source["source_id"]: artifact}
    assert data.import_snapshot(snapshot, artifacts=artifacts).as_dict() == snapshot
    with pytest.raises(ValueError, match="sha256"):
        data.import_snapshot(snapshot, artifacts={source["source_id"]: artifact.rstrip()})
    with pytest.raises(ValueError, match="artifact"):
        data.import_snapshot(snapshot)


def test_import_rejects_ambiguous_json_and_unlisted_bytes():
    snapshot = fixture("demo")["snapshot"]
    with pytest.raises(ValueError, match="duplicate JSON"):
        data.import_snapshot('{"license_scope":"restricted","license_scope":"public"}')
    with pytest.raises(ValueError, match="artifact"):
        data.import_snapshot(snapshot, artifacts={"extra": b"synthetic"})


@pytest.mark.parametrize(("field", "value"), [
    ("locator", None),
    ("observed_period", "  "),
    ("original_unit", ""),
    ("original_unit", "  "),
    ("geography_id", "33.24.99"),
    ("release_date", "2026-12-04"),
    ("accessed_date", "2026-12-04"),
    ("license", "  "),
    ("verification_status", "verified"),
])
def test_snapshot_rejects_incomplete_or_inconsistent_source(field, value):
    snapshot = fixture("demo")["snapshot"]
    if value is None:
        del snapshot["source_records"][0][field]
    else:
        snapshot["source_records"][0][field] = value
    with pytest.raises(ValueError, match=field):
        data.import_snapshot(rehash(snapshot))


def test_snapshot_rejects_duplicate_source_ids():
    snapshot = fixture("demo")["snapshot"]
    snapshot["source_records"].append(deepcopy(snapshot["source_records"][0]))
    with pytest.raises(ValueError, match="duplicate source_id"):
        data.import_snapshot(rehash(snapshot))


@pytest.mark.parametrize(("access", "license", "scope"), [
    ("restricted", "CC0-1.0", "restricted"),
    ("public", "Terms pending", "public"),
    ("public", "CC-BY-NC-4.0", "public"),
    ("public", "CC0-1.0", "restricted"),
])
def test_export_denies_scope_access_or_unconfirmed_terms(access, license, scope):
    demo = fixture("demo")
    snapshot = demo["snapshot"]
    source = snapshot["source_records"][0]
    source.update(access=access, license=license, evidence_class="observation",
                  verification_status="unverified", title="Protected test marker")
    snapshot["license_scope"] = scope
    rehash(snapshot)
    with pytest.raises(PermissionError, match="EVIDENCE_EXPORT_BLOCKED"):
        data.require_exportable(snapshot, [source["source_id"]])
    output = data.run(context_for(demo))
    assert output == {"metrics": [], "ledger": [], "diagnostics": {
        "status": "partial", "reason_codes": ["EVIDENCE_EXPORT_BLOCKED"],
    }}
    assert "Protected test marker" not in json.dumps(output)


def test_public_snapshot_cannot_declare_restricted_source():
    snapshot = fixture("demo")["snapshot"]
    snapshot["license_scope"] = "public"
    snapshot["source_records"][0].update(access="restricted", evidence_class="observation",
                                         verification_status="unverified")
    with pytest.raises(ValueError, match="license_scope"):
        data.import_snapshot(rehash(snapshot))


def test_export_allows_cc_by_with_attribution_and_rejects_unknown_lineage():
    snapshot = fixture("demo")["snapshot"]
    snapshot["license_scope"] = "public"
    source = snapshot["source_records"][0]
    source.update(access="public", evidence_class="observation",
                  verification_status="verified", license="CC-BY-4.0")
    rehash(snapshot)
    records = data.require_exportable(snapshot)
    assert records == [source]
    records[0]["license"] = "Changed"
    assert source["license"] == "CC-BY-4.0"
    for lineage in ([], ["UNKNOWN"], source["source_id"]):
        with pytest.raises(PermissionError, match="EVIDENCE_EXPORT_BLOCKED"):
            data.require_exportable(snapshot, lineage)


def test_stable_ids_are_namespaced_and_keep_identity_component_boundaries():
    asset = data.stable_id("asset", "KDL", "001")
    assert asset == data.stable_id("asset", "KDL", "001")
    assert asset != data.stable_id("cargo", "KDL", "001")
    assert asset != data.stable_id("asset", "KDL/001")
    with pytest.raises(ValueError, match="identity"):
        data.stable_id("cargo", " ")


def test_run_checks_both_asset_tables_for_duplicate_and_drifting_ids():
    demo = fixture("demo")
    rows = demo["inputs"]["finance"]["assets"]
    rows.reverse()
    assert data.run(context_for(demo))["diagnostics"]["status"] == "illustrative"
    rows[0]["phase_id"] = "PH2"
    with pytest.raises(ValueError, match="asset.*phase_id"):
        data.run(context_for(demo))
    rows[0]["phase_id"] = "PH3"
    rows.append(rows[0])
    with pytest.raises(ValueError, match="duplicate asset_id"):
        data.run(context_for(demo))
    rows.pop()
    rows[0]["asset_id"] = "KDL-UNKNOWN"
    with pytest.raises(ValueError, match="asset_id"):
        data.run(context_for(demo))


def test_run_checks_shared_allocation_variant_against_stable_cargo_register():
    demo = fixture("demo")
    rows = fixture("variants")["duplicate_allocation"]
    assert data.run(context_for(demo, activity=(rows[0],)))["ledger"] == []
    with pytest.raises(ValueError, match="duplicate allocation"):
        data.run(context_for(demo, activity=tuple(rows)))
    allocation = dict(rows[0], cargo_slice_id="KDL/BOX/UNKNOWN")
    with pytest.raises(ValueError, match="cargo_slice_id"):
        data.run(context_for(demo, activity=(allocation,)))


def test_run_reports_provenance_geography_labels_and_gaps():
    demo = fixture("demo")
    validate("ComparisonBundle", fixture("api")["comparison_response"])
    assert fixture("hand")["regional"]["expected"]["induced"] is None
    result = data.run(context_for(demo))["diagnostics"]
    assert result["provenance"]["manifest_hash"] == demo["snapshot"]["manifest_hash"]
    assert result["provenance"]["inputs_hash"] == canonical_hash(demo["inputs"])
    assert result["stable_ids"]["cargo_slice_ids"] == demo["project"]["cargo_slice_ids"]
    kendal = next(row for row in result["geography"]["entries"] if row["geography_id"] == "33.24")
    assert kendal["parent_id"] == "33"
    assert kendal["boundary_status"] == "unavailable"
    assert result["sources"][0]["evidence_label"] == "synthetic"
    assert result["missing_evidence"]
    assert all(row["value"] is None and row["reason_codes"] for row in result["missing_evidence"])
    assert all(row["status"] == "candidate" and row["ingestion_status"] == "not_ingested"
               for row in data.source_catalog())
    assert all(row["verification_status"] == "unverified" for row in data.source_catalog())


def test_removed_factor_changes_inputs_hash_while_primary_gaps_remain():
    demo = fixture("demo")
    variants = fixture("variants")
    original = data.run(context_for(demo))["diagnostics"]
    variant = variants["missing_input"]
    demo["inputs"][variant["module"]].pop(variant["remove_key"])
    changed = data.run(context_for(demo))["diagnostics"]
    assert changed["provenance"]["inputs_hash"] != original["provenance"]["inputs_hash"]
    assert changed["provenance"]["manifest_hash"] == original["provenance"]["manifest_hash"]
    assert changed["missing_evidence"] == original["missing_evidence"]


def test_assumption_must_point_to_an_imported_source():
    demo = fixture("demo")
    demo["scenarios"][4]["assumptions"][0]["source_ids"] = ["UNKNOWN"]
    with pytest.raises(ValueError, match="source_ids"):
        data.run(context_for(demo))


@pytest.mark.parametrize(("field", "value"), [("unit", " "), ("rationale", " ")])
def test_assumption_rejects_blank_required_fields(field, value):
    demo = fixture("demo")
    demo["scenarios"][4]["assumptions"][0][field] = value
    with pytest.raises(ValueError, match=field):
        data.run(context_for(demo))


def evidence_pair():
    demo = fixture("demo")
    snapshot = demo["snapshot"]
    snapshot["license_scope"] = "public"
    synthetic = snapshot["source_records"][0]
    for source_id, evidence_class, verification_status in (
        ("TEST-OBS", "observation", "verified"),
        ("TEST-DRAFT", "draft_quote", "unverified"),
    ):
        snapshot["source_records"].append(dict(synthetic, source_id=source_id, access="public",
                                               evidence_class=evidence_class,
                                               verification_status=verification_status))
    common = {"variable_id": "test_throughput", "geography_id": "33.24",
              "period": "2035", "unit": "TEU"}
    return demo, rehash(snapshot), [
        dict(common, source_id="TEST-DRAFT", value="10"),
        dict(common, source_id="TEST-OBS", value="0.00"),
    ]


def test_contradiction_preserves_claims_and_requires_reason_for_selection():
    demo, snapshot, claims = evidence_pair()
    result = data.reconcile_claims(snapshot, claims)
    assert result["status"] == "conflict_unresolved"
    assert result["value"] is None
    assert result["reason_codes"] == ["CONTRADICTION_UNRESOLVED"]
    assert [(row["source_id"], row["value"], row["source_evidence_label"]) for row in result["claims"]] == [
        ("TEST-OBS", "0", "verified_observation"),
        ("TEST-DRAFT", "10", "draft_quote"),
    ]
    with pytest.raises(ValueError, match="rationale"):
        data.reconcile_claims(snapshot, claims, selected_source_id="TEST-OBS")
    demo["inputs"]["data"] = {"contradictions": [{
        "claims": claims, "selected_source_id": "TEST-OBS", "rationale": "Kontrol sintetis.",
    }]}
    result = data.run(context_for(demo))["diagnostics"]["contradictions"][0]
    assert result["status"] == "conflict_resolved"
    assert result["value"] == "0"
    assert len(result["claims"]) == 2
    assert result["rationale"] == "Kontrol sintetis."


def test_claims_require_same_geography_period_unit_and_price_basis():
    _, snapshot, claims = evidence_pair()
    claims[0]["unit"] = "ton"
    with pytest.raises(ValueError, match="comparable"):
        data.reconcile_claims(snapshot, claims)
    claims[0]["unit"] = claims[1]["unit"] = "IDR"
    with pytest.raises(ValueError, match="price_basis"):
        data.reconcile_claims(snapshot, claims)


def test_blank_claim_preserves_reason_instead_of_converting_to_zero():
    _, snapshot, claims = evidence_pair()
    claims[1]["value"] = None
    with pytest.raises(ValueError, match="reason"):
        data.reconcile_claims(snapshot, [claims[1]])
    claims[1]["reason"] = "Cakupan sampel belum mendukung."
    result = data.reconcile_claims(snapshot, [claims[1]])
    assert result["status"] == "missing_input"
    assert result["value"] is None
    assert result["claims"][0]["reason"] == "Cakupan sampel belum mendukung."



def test_intake_accepts_shared_identical_baseline_variant():
    demo = fixture("demo")
    baseline = demo["scenarios"][0]
    scenario = fixture("variants")["identical"]
    context = Context(demo["project"], scenario, baseline, demo["snapshot"], demo["inputs"])
    assert data.run(context)["diagnostics"]["status"] == "illustrative"


def test_reconciliation_does_not_release_derived_value_when_lineage_is_incomplete():
    _, snapshot, claims = evidence_pair()
    snapshot["source_records"][0]["license"] = "Terms pending"
    snapshot["source_records"][1]["evidence_class"] = "derived"
    rehash(snapshot)
    with pytest.raises(PermissionError, match="EVIDENCE_EXPORT_BLOCKED"):
        data.reconcile_claims(snapshot, claims)


def test_asset_allocation_must_use_registered_phase():
    demo = fixture("demo")
    allocation = fixture("variants")["duplicate_allocation"][0]
    allocation["asset_id"] = demo["project"]["asset_ids"][0]
    del allocation["cargo_slice_id"]
    with pytest.raises(ValueError, match="asset phase_id"):
        data.run(context_for(demo, activity=(allocation,)))


def test_selective_export_cannot_bypass_unpinned_derived_lineage():
    _, snapshot, _ = evidence_pair()
    snapshot["source_records"][0]["license"] = "Terms pending"
    snapshot["source_records"][1]["evidence_class"] = "derived"
    rehash(snapshot)
    with pytest.raises(PermissionError, match="EVIDENCE_EXPORT_BLOCKED"):
        data.require_exportable(snapshot, ["TEST-OBS"])


def test_manual_claims_keep_source_status_separate_from_value_verification():
    _, snapshot, claims = evidence_pair()
    result = data.reconcile_claims(snapshot, claims, selected_source_id="TEST-OBS", rationale="Uji.")
    assert result["verification_status"] == "unverified"
    chosen = result["claims"][0]
    assert chosen["source_verification_status"] == "verified"
    assert chosen["verification_status"] == "unverified"


def test_claim_period_requires_coverage_from_the_source_metadata():
    _, snapshot, claims = evidence_pair()
    snapshot["source_records"][1]["observed_period"] = "2020"
    rehash(snapshot)
    with pytest.raises(ValueError, match="observed_period"):
        data.reconcile_claims(snapshot, claims)



def test_file_source_requires_pinned_bytes_and_cannot_export_a_local_uri():
    snapshot = fixture("demo")["snapshot"]
    source = snapshot["source_records"][0]
    source["source_uri"] = "file:///E:/demo-synthetic.csv"
    with pytest.raises(ValueError, match="sha256"):
        data.import_snapshot(rehash(snapshot))
    artifact = b"test"
    source["sha256"] = sha256(artifact).hexdigest()
    rehash(snapshot)
    data.import_snapshot(snapshot, artifacts={source["source_id"]: artifact})
    with pytest.raises(PermissionError, match="EVIDENCE_EXPORT_BLOCKED"):
        data.require_exportable(snapshot)


@pytest.mark.parametrize(("scenario_index", "phase", "asset_index", "year", "message"), [
    (1, "PH3", -1, 2042, "active phase"),
    (5, "PH3", -1, 2042, "depth_path"),
    (4, "PH2", 3, 2062, "year"),
])
def test_asset_allocation_must_match_scenario_route_and_horizon(
    scenario_index, phase, asset_index, year, message,
):
    demo = fixture("demo")
    scenario = demo["scenarios"][scenario_index]
    allocation = fixture("variants")["duplicate_allocation"][0]
    del allocation["cargo_slice_id"]
    allocation.update(asset_id=demo["project"]["asset_ids"][asset_index], phase_id=phase,
                      year=year, scenario_version_id=scenario["scenario_version_id"])
    context = Context(demo["project"], scenario, demo["scenarios"][0], demo["snapshot"],
                      demo["inputs"], activity=(allocation,))
    with pytest.raises(ValueError, match=message):
        data.run(context)


def test_reconciliation_rejects_multiple_decisions_for_the_same_basis():
    demo, _, claims = evidence_pair()
    demo["inputs"]["data"] = {"contradictions": [{"claims": [claim]} for claim in claims]}
    with pytest.raises(ValueError, match="duplicate contradiction basis"):
        data.run(context_for(demo))



def test_runtime_validation_error_does_not_echo_restricted_metadata():
    demo = fixture("demo")
    snapshot = demo["snapshot"]
    snapshot["license_scope"] = "restricted"
    source = snapshot["source_records"][0]
    source.update(access="restricted", title={"invalid": "Protected test marker"})
    rehash(snapshot)
    with pytest.raises(ValueError, match="Invalid DatasetSnapshot") as error:
        data.run(context_for(demo))
    assert "Protected test marker" not in str(error.value)



def test_all_shared_demo_scenarios_use_the_same_valid_snapshot():
    demo = fixture("demo")
    for scenario in demo["scenarios"]:
        context = Context(demo["project"], scenario, demo["scenarios"][0],
                          demo["snapshot"], demo["inputs"])
        result = data.run(context)["diagnostics"]
        assert result["provenance"]["manifest_hash"] == demo["snapshot"]["manifest_hash"]
        assert result["status"] == "illustrative"
