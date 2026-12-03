from copy import deepcopy
from dataclasses import replace
from decimal import Decimal

import pytest

from kendal.contract import Context, fixture, metric, module_result, validate, validate_ledger
from kendal.environment import run


def context(index=4):
    demo = fixture("demo")
    return Context(demo["project"], demo["scenarios"][index], demo["scenarios"][0],
                   demo["snapshot"], demo["inputs"])


def row(context, identity, quantity, unit, *, phase="PH2", channel="physical"):
    return {
        "allocation_id": identity, "cargo_slice_id": identity, "phase_id": phase,
        "scenario_version_id": context.scenario["scenario_version_id"],
        "year": 2035, "channel_id": channel, "geography_id": context.geography_id,
        "quantity": str(quantity), "unit": unit, "fraction": "1",
        "linked_source_ids": ["SYN-KENDAL-V1"],
    }


def point(result, name, year, phase=None):
    return next(row for row in result["metrics"]
                if row["metric_id"] == name and row.get("year") == year
                and row.get("phase_id") == phase)


def test_hand_inventory_same_phase_shared_quantities_and_channel_scope():
    ctx = context()
    hand = fixture("hand")["environment"]
    quantities = hand["activities"]
    ctx.inputs["environment"].update(teu_factor=quantities[0]["factor"],
                                     bulk_factor=quantities[1]["factor"],
                                     baseline_emissions=hand["baseline"], annual_sediment_m3=0)
    ctx = replace(ctx, activity=(
        row(ctx, "box", quantities[0]["quantity"], "TEU"),
        row(ctx, "bulk", quantities[1]["quantity"], "ton"),
        row(ctx, "diverted", "999", "TEU", channel="competitor"),
    ))
    result = run(ctx)
    for metric_id, expected in (("emissions_project", hand["expected"]["project"]),
                                ("emissions_baseline", hand["baseline"]),
                                ("emissions_net", hand["expected"]["net"])):
        assert point(result, metric_id, 2035)["value"] == str(expected)
    assert point(result, "emissions_project", 2035, "PH2")["value"] == "40"
    assert point(result, "emissions_net", 2035, "PH2")["value"] is None
    assert {entry["activity_id"] for entry in result["diagnostics"]["inventory"]
            if entry["year"] == 2035 and entry["component"] == "port_handling"} == {"box", "bulk"}
    assert result["diagnostics"]["coverage"]["project_activity"] == "shared"
    assert result["diagnostics"]["status"] == "partial"
    for entry in result["metrics"]:
        validate("MetricPoint", entry)
    validate_ledger(result["ledger"])


def test_depth_residual_reconciles_to_same_total_with_different_timing_and_maintenance():
    left, right = context(), context(5)
    for ctx in (left, right):
        ctx.inputs["environment"]["maintenance_depth_multipliers"] = {
            "-7": 1, "-12": 2, "-14": 3
        }
    shallow, deep = run(left), run(right)
    assert point(shallow, "dredging_volume", 2027)["value"] == "450000"
    assert point(shallow, "dredging_volume", 2029)["value"] == "375000"
    assert point(deep, "dredging_volume", 2029)["value"] == "575000"
    assert Decimal(point(shallow, "dredging_volume", 2038, "PH3")["value"]) == pytest.approx(
        Decimal("266666.6666666667"), abs=Decimal("1e-9")
    )
    assert point(deep, "dredging_volume", 2038, "PH3")["value"] == "0"
    for result in (shallow, deep):
        annual = [Decimal(r["value"]) for r in result["metrics"]
                  if r["metric_id"] == "dredging_volume" and "phase_id" not in r]
        assert abs(sum(annual) - 3200000) < Decimal("1e-9")
    assert point(shallow, "sedimentation", 2035)["value"] == "140000"
    assert point(deep, "sedimentation", 2035)["value"] == "210000"
    assert point(shallow, "sedimentation", 2041)["value"] == "210000"


def test_delayed_project_uses_calendar_window_with_stable_asset():
    ctx = context(6)
    output = run(ctx)
    assert point(output, "dredging_volume", 2027)["value"] == "0"
    assert point(output, "dredging_volume", 2030)["value"] == "450000"
    assert point(output, "sedimentation", 2031)["value"] == "0"
    assert point(output, "sedimentation", 2032)["value"] == "70000"
    assert output["diagnostics"]["project_operation_years"]["PH1"] == 2032


def test_missing_factor_and_environmental_layers_remain_null():
    ctx = context()
    del ctx.inputs["environment"][fixture("variants")["missing_input"]["remove_key"]]
    result = run(ctx)
    for metric_id in ("emissions_project", "emissions_net"):
        emission = point(result, metric_id, 2027)
        assert (emission["value"], emission["status"]) == (None, "missing_input")
        assert "DREDGE_FACTOR_MISSING" in emission["reason_codes"]
    assert point(result, "dredging_volume", 2027)["value"] == "450000"
    for metric_id in ("turbidity", "habitat", "water_quality", "coastal_risk"):
        layer = next(r for r in result["metrics"] if r["metric_id"] == metric_id)
        assert layer["value"] is None and layer["status"] == "missing_input"
        assert result["diagnostics"]["layers"][metric_id]["geography_id"] == ctx.geography_id


def test_identical_keeps_nulls_and_equal_known_totals():
    ctx = replace(context(), scenario=fixture("variants")["identical"])
    result = run(ctx)
    assert point(result, "emissions_net", 2035)["value"] == "0"
    del ctx.inputs["environment"]["baseline_emissions"]
    result = run(ctx)
    assert point(result, "emissions_net", 2035)["value"] is None


def test_baseline_shared_activity_uses_same_factor_and_honors_geography():
    ctx = context()
    baseline_context = replace(ctx, scenario=ctx.baseline)
    project = row(ctx, "project", 20, "TEU")
    baseline = row(baseline_context, "baseline", 10, "TEU")
    del baseline["phase_id"]
    other = dict(baseline, allocation_id="other", cargo_slice_id="other", geography_id="33")
    ctx.inputs["environment"]["annual_sediment_m3"] = 0
    ctx.inputs["environment"]["baseline_annual_sediment_m3"] = 0
    result = run(replace(ctx, activity=(project,), baseline_activity=(baseline, other)))
    assert point(result, "emissions_baseline", 2035)["value"] == "0.34"
    assert point(result, "emissions_net", 2035)["value"] == "0.34"
    assert result["diagnostics"]["coverage"]["baseline_activity"] == "shared"


def test_duplicated_activity_rejected_and_mitigation_cost_has_single_owner():
    ctx = context()
    with pytest.raises(ValueError, match="duplicate"):
        run(replace(ctx, activity=tuple(fixture("variants")["duplicate_allocation"])))
    mitigation = next(a for a in ctx.scenario["assumptions"]
                      if a["variable_id"] == "public_mitigation_idr")
    mitigation["value"] = 100
    ctx.inputs["environment"]["mitigation"] = {
        "description": "Pemantauan keruh", "responsible_party": "Operator"
    }
    original = deepcopy(ctx.scenario)
    result = run(ctx)
    assert result["diagnostics"]["mitigation"]["booking_owner"] == "finance"
    assert result["diagnostics"]["mitigation"]["amount_idr"] == "100"
    assert all(not entry["unit"].startswith("IDR") for entry in result["ledger"])
    assert ctx.scenario == original
    ctx.scenario["shocks"]["public_mitigation_idr"] = 125
    assert run(ctx)["diagnostics"]["mitigation"]["amount_idr"] == "125"


def test_existing_port_keep_sediment_volume_outside_aggregate_proxy():
    ctx = context(0)
    ctx.inputs["environment"]["baseline_annual_sediment_m3"] = 50
    result = run(ctx)
    assert point(result, "sedimentation", 2035)["value"] == "50"
    assert point(result, "emissions_project", 2035)["value"] == "2700"
    assert point(result, "emissions_net", 2035)["value"] == "0"


def test_identical_clone_reuses_available_shared_rows_on_both_sides():
    ctx = replace(context(), scenario=fixture("variants")["identical"])
    baseline = row(replace(ctx, scenario=ctx.baseline), "baseline", 10, "TEU")
    del baseline["phase_id"]
    ctx.inputs["environment"]["baseline_annual_sediment_m3"] = 0
    result = run(replace(ctx, baseline_activity=(baseline,)))
    assert point(result, "emissions_project", 2035)["value"] == "0.34"
    assert point(result, "emissions_net", 2035)["value"] == "0"
    validate_ledger(result["ledger"])
    same_version = run(replace(ctx, scenario=ctx.baseline, baseline_activity=(baseline,)))
    validate_ledger(same_version["ledger"])
    assert len(same_version["ledger"]) == 1


def test_missing_residual_package_keeps_short_path_partial():
    ctx = context()
    for register in (ctx.project["annual_cashflow_inputs"], ctx.inputs["finance"]):
        register["assets"] = [asset for asset in register["assets"]
                              if not (asset["phase_id"] == "PH3" and asset["depth_path"] == -12)]
    result = run(ctx)
    point_row = point(result, "dredging_volume", 2038, "PH3")
    assert point_row["value"] is None
    assert "DEPTH_DREDGING_PACKAGE_MISSING" in point_row["reason_codes"]

def test_shared_operation_year_is_used_without_counting_delay_twice():
    ctx = context(6)
    operation = metric(ctx, "operation_year", 2033, "tahun", "activity.v1", phase_id="PH1")
    ctx = replace(ctx, upstream={"activity": module_result(
        metrics=[operation], diagnostics={"status": "illustrative"}
    )})
    result = run(ctx)
    assert point(result, "dredging_volume", 2031)["value"] == "450000"
    assert point(result, "dredging_volume", 2030)["value"] == "0"
    assert point(result, "sedimentation", 2033)["value"] == "70000"
    assert result["diagnostics"]["project_operation_years"]["PH2"] == 2037


def test_effective_asset_override_updates_volume_and_partial_emissions_labels():
    ctx = context()
    asset = next(a for a in ctx.inputs["finance"]["assets"] if a["asset_id"] == "KDL-ALUR-01/T1/-7")
    asset["dredge_m3"] = 800_000
    result = run(ctx)
    assert point(result, "dredging_volume", 2027, "PH1")["value"] == "400000"
    emissions = point(result, "emissions_project", 2027, "PH1")
    assert emissions["value"] == "168"
    assert "PARTIAL_INVENTORY_SCOPE" in emissions["reason_codes"]
