from collections import defaultdict
from dataclasses import replace
from decimal import Decimal

import pytest

from kendal import activity, data, finance, forecast, regional
from kendal.contract import Context, fixture, validate, validate_ledger
from kendal.risk import _regenerate


def context(index=4, *, history=False):
    demo = fixture("demo")
    if history:
        demo["inputs"]["forecast"] = {"history": demo["forecast_history"]}
    return Context(demo["project"], demo["scenarios"][index], demo["scenarios"][0],
                   demo["snapshot"], demo["inputs"])


def point(result, metric_id, year, geography="33.24"):
    return next(item for item in result["metrics"]
                if (item["metric_id"], item.get("year"), item["geography_id"], item.get("phase_id"))
                == (metric_id, year, geography, None))


def paired(case):
    baseline = activity.run(replace(case, scenario=case.baseline))
    project = activity.run(case)
    return project, baseline, replace(
        case, activity=tuple(project["ledger"]), baseline_activity=tuple(baseline["ledger"]),
        upstream={"activity": project, "baseline_activity": baseline},
    )


def test_annual_cargo_balance_and_stable_counterfactual_identity():
    case = context(history=True)
    project, baseline, _ = paired(case)
    summaries = []
    for result in (project, baseline):
        assert result["diagnostics"]["status"] == "illustrative"
        assert result["diagnostics"]["coverage"]["covered_years"] == list(case.years)
        assert {row["year"] for row in result["ledger"]} == set(case.years)
        validate_ledger(result["ledger"])
        by_slice = defaultdict(list)
        for row in result["ledger"]:
            assert any(row["cargo_slice_id"].startswith(root + f'/{row["year"]}/')
                       for root in case.project["cargo_slice_ids"])
            assert "asset_id" not in row
            by_slice[row["cargo_slice_id"]].append(row)
        for rows in by_slice.values():
            assert sum(Decimal(row["fraction"]) for row in rows) <= 1
        for item in result["metrics"]:
            validate("MetricPoint", item)
        summaries.append({key: sum(Decimal(r["quantity"]) for r in rows)
                          for key, rows in by_slice.items()})
    assert summaries[0] == summaries[1]
    assert all("phase_id" not in row for row in baseline["ledger"])
    assert {row["geography_id"] for row in baseline["ledger"]} == {"33.25", "33.74"}
    assert {r["channel_id"] for r in baseline["ledger"]} == {"alternate_route", "competitor"}
    assert Decimal(point(baseline, "market_demand", 2027)["value"]) > Decimal(
        point(baseline, "market_demand", 2026)["value"])
    assert point(baseline, "throughput", 2050)["value"] == "0"


@pytest.mark.parametrize("index, year, phase, capacity", [
    (4, 2033, "PH2", "107500"), (5, 2033, "PH2", "127500"),
    (4, 2041, "PH3", "205000"), (6, 2036, "PH2", "107500"),
    (6, 2044, "PH3", "205000"),
])
def test_ramp_capacity_and_phase_transfer_on_actual_calendar(index, year, phase, capacity):
    case = context(index)
    case.inputs["activity"]["teu_base"] = 10_000_000
    result = activity.run(case)
    assert point(result, "capacity", year)["value"] == capacity
    assert point(result, "throughput", year)["value"] == capacity
    physical = [r for r in result["ledger"] if r["year"] == year and r["channel_id"] == "physical"]
    assert {r["phase_id"] for r in physical if r["unit"] == "TEU"} == {phase}
    assert {r["phase_id"] for r in physical if r["unit"] == "ton"} == {"PH1"}
    if index == 6:
        assert point(result, "throughput", 2035)["value"] == "0"


def test_finance_data_and_regional_consume_actual_allocations_once():
    case = context(6)
    case.inputs["activity"].update(bulk_base=1000, teu_base=2000, competitor_growth=0)
    project, baseline, combined = paired(case)
    result = finance.run(combined)
    assert data.run(combined)["diagnostics"]["status"] == "illustrative"
    assert result["diagnostics"]["activity_source"] == "shared"
    assert result["diagnostics"]["schedule"] == project["diagnostics"]["schedule"]
    year = 2036
    assert point(project, "throughput", year)["value"] == "325"
    assert point(project, "throughput_bulk", year)["value"] == "650"
    expected = Decimal(325 * 725000 + 650 * 45000)
    assert Decimal(point(result, "revenue", year)["value"]) == expected
    regional_result = regional.run(replace(combined, upstream={**combined.upstream, "finance": result}))
    displacement = point(regional_result, "regional_displacement", year, "33-rest")
    assert displacement["value"] is not None
    assert Decimal(regional_result["diagnostics"]["reconciliation"][str(year)]
                   ["displaced_first_round_idr"]) == expected
    assert point(regional_result, "regional_displacement", 2035, "33-rest")["value"] is not None

    unconfigured = regional.run(replace(
        combined, inputs={**combined.inputs, "regional": case.inputs["regional"] | {"route_geographies": {}}},
    ))
    assert "DISPLACEMENT_GEOGRAPHY_MISSING" in point(
        unconfigured, "regional_displacement", year, "33-rest")["reason_codes"]


def test_coherent_forecast_upstream_and_risk_regeneration_use_same_activity():
    case = context(history=True)
    prediction = forecast.run(case)
    standalone = activity.run(case)
    wired = activity.run(replace(case, upstream={"forecast": prediction}))
    assert standalone == wired
    assert standalone["diagnostics"]["annual"]["2033"]["ton"]["demand_source"] == "forecast"
    risk_case = replace(case, scenario=case.scenario | {"shocks": {"operation_delay_years": 2}})
    regenerated = _regenerate(risk_case)
    assert regenerated is not None
    assert point(regenerated.upstream["activity"], "throughput", 2034)["value"] == "0"
    assert regenerated.activity == tuple(activity.run(risk_case)["ledger"])


def test_missing_capacity_is_not_reported_as_a_zero_or_shared_complete_ledger():
    case = context()
    del case.inputs["activity"]["teu_capacity"]
    result = activity.run(case)
    assert result["diagnostics"]["status"] == "missing_input"
    assert result["ledger"] == []
    assert point(result, "throughput", 2032)["value"] == "0"
    assert point(result, "throughput", 2033)["value"] is None
    assert point(result, "throughput_bulk", 2033)["value"] is not None


def test_stale_forecast_from_same_snapshot_cannot_supply_a_different_history():
    case = context(history=True)
    prediction = forecast.run(case)
    revised_history = [row | {"target": 0} for row in case.inputs["forecast"]["history"]]
    changed = replace(case, inputs=case.inputs | {"forecast": {"history": revised_history}})
    actual = activity.run(replace(changed, upstream={"forecast": prediction}))
    assert actual == activity.run(changed)
    assert point(actual, "throughput_bulk", 2033)["value"] == "0"


def test_equal_worlds_ignore_scenario_identity_and_have_zero_regional_delta():
    case = replace(context(), scenario=fixture("variants")["identical"])
    case = replace(case, baseline=case.scenario | {
        "scenario_id": "identical-peer", "scenario_version_id": "identical-peer@1",
    })
    project, baseline, combined = paired(case)
    assert [{key: value for key, value in row.items() if key != "scenario_version_id"}
            for row in project["ledger"]] == [
        {key: value for key, value in row.items() if key != "scenario_version_id"}
        for row in baseline["ledger"]
    ]
    result = regional.run(combined)
    assert point(result, "regional_displacement", 2033, "33-rest")["value"] == "0"


def test_operation_year_is_published_for_each_delayed_phase():
    result = activity.run(context(6))
    assert {p["phase_id"]: p["value"] for p in result["metrics"]
            if p["metric_id"] == "operation_year" and "phase_id" in p
            } == {"PH1": "2032", "PH2": "2036", "PH3": "2044"}


def test_phase_three_utilization_screen_compares_planned_schedule_to_phase_two_capacity():
    case = context(4)
    unsatisfied = activity.run(case)["diagnostics"]["ph3_trigger"]
    assert unsatisfied["status"] == "illustrative"
    assert unsatisfied["threshold"] == "0.75"
    assert unsatisfied["gate_met_in_planned_year"] is False
    case.inputs["activity"]["teu_base"] = 10_000_000
    satisfied = activity.run(case)["diagnostics"]["ph3_trigger"]
    assert satisfied["first_year_met"] == 2033
    assert satisfied["gate_met_in_planned_year"] is True
