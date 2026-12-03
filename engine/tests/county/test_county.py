import json
from copy import deepcopy
from decimal import Decimal
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from kendal.contract import canonical_json


CONTRACT = Path(__file__).resolve().parents[3] / "contracts" / "county"
D = Decimal


def load(path):
    return json.loads((CONTRACT / path).read_text(encoding="utf-8"))


def simulate(baseline, options, geography=None):
    from kendal.county import run

    return run(baseline, options, load("fixtures/geography.json") if geography is None else geography)


def hand():
    return load("fixtures/hand.json")["scenarios"]


def value(measure):
    return None if measure["value"] is None else D(measure["value"])


def test_positive_npv_can_have_an_immediate_funding_gap():
    baseline, plan = hand()
    result, = simulate(baseline, [plan])
    expected = load("fixtures/hand.json")["expected"]
    summary = result["summary"]
    assert [value(row["values"]["cashflow"]) for row in result["annual"]] == [D(-100), D(60), D(60)]
    assert abs(value(summary["fnpv"]) - (D(-100) + D(600) / 11 + D(6000) / 121)) < D("1e-20")
    # Solve 100x² - 60x - 60 = 0 for x = 1 + IRR.
    assert abs(value(summary["firr"]) - (D(6900).sqrt() - 70)) < D("1e-11")
    assert value(summary["funding_peak"]) == 100
    for key in ("funding_gap", "funding_gap_year"):
        assert value(summary[key]) == D(expected[key])
    assert value(summary["fnpv"]) > 0
    assert any(rule["dimension"] == "financial" and rule["status"] == "conditional"
               for rule in result["policy"])


def test_funding_ledgers_preserve_years_and_never_backdate_commitments():
    baseline, plan = hand()
    plan["inputs"]["funding_year"] = 2027
    result, = simulate(baseline, [plan])
    assert value(result["summary"]["funding_gap"]) == 100
    assert value(result["summary"]["funding_gap_year"]) == 2026
    assert [value(row["committed"]) for row in result["reconciliation"]["financing"]] == [0, 70, 0]

    plan["inputs"]["funding_year"] = 2025
    result, = simulate(baseline, [plan])
    assert value(result["summary"]["funding_gap"]) == 30
    assert result["reconciliation"]["financing"][0]["year"] == 2025
    plan["inputs"]["funding_year"] = None
    result, = simulate(baseline, [plan])
    assert value(result["summary"]["funding_peak"]) == 100
    assert result["summary"]["funding_gap"]["status"] == "missing_input"


def test_financial_comparison_uses_incremental_cashflow_and_real_base_year():
    baseline, plan = hand()
    baseline["inputs"]["revenue_idr"] = 10
    for scenario in (baseline, plan):
        scenario.update(start_year=2027, operation_year=2028, end_year=2029)
    result, = simulate(baseline, [plan])
    assert [value(row["values"]["cashflow"]) for row in result["annual"]] == [-100, 50, 50]
    assert abs(value(result["summary"]["fnpv"]) - (D(-1000) / 11 + D(5000) / 121 + D(50000) / 1331)) < D("1e-20")
    assert value(result["summary"]["firr"]) == 0
    assert value(result["summary"]["funding_gap"]) == 30
    assert result["annual"][1]["baseline_values"]["cashflow"]["value"] == "10"


def test_hand_emissions_supplier_va_and_public_alternative_count_once():
    baseline, plan = hand()
    baseline["inputs"]["public_alternative_va_idr"] = 4
    result, = simulate(baseline, [plan])
    row = result["annual"][1]
    assert value(row["scenario_values"]["emissions"]) == 40
    assert value(row["baseline_values"]["emissions"]) == 30
    assert value(row["values"]["emissions"]) == 10
    assert value(row["values"]["local_procurement"]) == 40
    assert value(row["values"]["supplier_va"]) == 10
    assert value(row["values"]["leakage"]) == 60
    assert value(row["baseline_values"]["public_alternative_va"]) == 4
    assert value(row["scenario_values"]["net_va"]) == 10
    assert value(row["values"]["net_va"]) == 6
    place = result["spatial"]["2027"]
    assert value(place["outside"]["leakage"]) == 60
    assert "leakage" not in place["county"]
    assert value(place["unallocated"]["net_va"]) == -4
    assert value(place["villages"][plan["village_id"]]["emissions"]) == 10
    assert result["reconciliation"]["geography"]["exposure"]["status"] == "missing_input"


@pytest.mark.parametrize(
    "prefix,sector,values,gaps",
    (
        ("kopi-sukorejo", "agro", (113, 12840000000, -320, 1540000000), (25000000000, 47500000000)),
        ("energi-plantaran", "energy", (16, 3539000000, -939.2, 539000000), (13000000000, 29250000000)),
    ),
)
def test_two_sector_cases_and_horizons(prefix, sector, values, gaps):
    baseline, plan, stress = [row for row in load("examples.json")["scenarios"] if row["project_id"] == prefix]
    assert plan["sector"] == sector
    comparison, pressure = simulate(baseline, [plan, stress])
    assert [r["scenario_ref"] for r in (comparison, pressure)] == [plan["scenario_ref"], stress["scenario_ref"]]
    annual = {row["year"]: row["values"] for row in comparison["annual"]}
    metrics = ("operation_fte", "net_va", "emissions", "supplier_va")
    assert [value(annual[2029][metric]) for metric in metrics] == [D(str(x)) for x in values]
    assert [value(r["summary"]["funding_gap"]) for r in (comparison, pressure)] == list(gaps)
    assert value(pressure["annual"][2]["values"]["operation_fte"]) == -12
    assert value(annual[2027]["construction_fte_years"]) == (85 if sector == "agro" else 70)
    assert value(annual[2054]["operation_fte"]) == 0
    assert [h["covered_years"] for h in comparison["horizons"]] == [5, 10, 20, 25]
    assert [h["through_year"] for h in comparison["horizons"]] == [2033, 2038, 2048, 2053]
    assert value(comparison["horizons"][-1]["values"]["operation_fte"]) == values[0]
    assert comparison["forecast"]["status"] == "fallback"
    assert comparison["forecast"]["model_card"]["backtest"]["status"] == "not_run"


def test_distance_proxy_reconciles_components_when_radii_differ():
    baseline, plan = hand()
    geography = load("fixtures/geography.json")
    baseline["inputs"].update(operation_fte=2, radius_km=0)
    plan["inputs"]["radius_km"] = 60
    result, = simulate(baseline, [plan], geography)
    place = result["spatial"]["2027"]
    site, neighbour = [place["villages"][v]["operation_fte"] for v in ("33.24.03.2017", "33.24.20.2006")]
    assert 0 < value(neighbour) < value(site) + 2
    assert sum(value(row["operation_fte"]) for row in place["districts"].values()) == value(site) + value(neighbour)
    assert value(site) + value(neighbour) + value(place["unallocated"]["operation_fte"]) == 3
    assert result["reconciliation"]["geography"]["benefits"]["scenario_radius_km"] == "60"
    assert result["reconciliation"]["geography"]["benefits"]["baseline_radius_km"] == "0"

    plan["inputs"]["radius_km"] = None
    result, = simulate(baseline, [plan], geography)
    place = result["spatial"]["2027"]
    assert value(place["unallocated"]["operation_fte"]) == 3
    assert value(place["county"]["operation_fte"]) == 3
    for level in ("districts", "villages"):
        for measures in place[level].values():
            point = measures["operation_fte"]
            assert point["status"] == "missing_input" and point["value"] is None
            assert point["reason_codes"] == ["DISTRIBUTION_RADIUS_MISSING"]
    unresolved = result["reconciliation"]["geography"]["unresolved_distribution"]["2027"]["operation_fte"]
    assert value(unresolved["known_allocated_delta"]) == -2
    assert value(unresolved["scenario_unallocated"]) == 5


def test_public_alternative_schedule_and_partial_displacement():
    baseline, plan = hand()
    baseline["inputs"].update(public_alternative_va_idr=100, public_alternative_start_year=2026,
                              public_alternative_end_year=2027)
    plan["inputs"].update(public_alternative_start_year=2026, public_alternative_end_year=2027)
    for remaining in (100, 40, 0):
        plan["inputs"]["public_alternative_va_idr"] = remaining
        result, = simulate(baseline, [plan])
        assert [value(row["values"]["public_alternative_va"]) for row in result["annual"]] == [
            remaining - 100, remaining - 100, 0
        ]
        assert value(result["spatial"]["2026"]["unallocated"]["net_va"]) == remaining - 100


def test_unknown_later_funding_reports_earlier_confirmed_deficit():
    baseline, plan = hand()
    plan["inputs"].update(committed_idr=None, funding_year=2028)
    result, = simulate(baseline, [plan])
    assert result["summary"]["funding_gap"]["value"] is None
    evidence = result["reconciliation"]["funding_evidence"]
    assert value(evidence["funding_gap_known_min"]) == 100
    assert value(evidence["funding_first_known_deficit_year"]) == 2026


def test_missing_data_is_partial_but_known_inactive_years_stay_zero():
    baseline, plan = hand()
    plan["inputs"].update(emission_factor=None, revenue_idr=None, mitigation_cost_idr=None)
    result, = simulate(baseline, [plan])
    row = result["annual"][1]["values"]
    for key in ("water", "flood", "habitat", "induced_va", "beneficiary_profile", "emissions", "cashflow"):
        assert row[key]["status"] == "missing_input"
        assert row[key]["value"] is None
        assert row[key]["reason_codes"]
    assert value(result["annual"][0]["values"]["emissions"]) == 0
    assert result["summary"]["fnpv"]["status"] == "missing_input"
    assert result["horizons"][0]["values"]["emissions"]["status"] == "missing_input"
    assert result["reconciliation"]["intervals"]["2027"]["emissions"]["status"] == "missing_input"


def test_identical_paths_have_zero_delta_and_undefined_irr():
    baseline, _ = hand()
    baseline["inputs"]["public_alternative_va_idr"] = 20
    option = deepcopy(baseline)
    option.update(scenario_ref="identik@1", kind="plan", baseline_ref=baseline["scenario_ref"])
    result, = simulate(baseline, [option])
    assert all(value(metric) in (None, D(0)) for row in result["annual"] for metric in row["values"].values())
    assert value(result["summary"]["fnpv"]) == 0
    assert result["summary"]["firr"]["status"] == "not_applicable"
    assert "IRR_INDETERMINATE" in result["summary"]["firr"]["reason_codes"]
    assert result["summary"]["funding_gap_year"]["status"] == "not_applicable"


def test_sensitivity_reruns_and_reports_distinct_finance_switches():
    baseline, plan = hand()
    result, = simulate(baseline, [plan])
    audit = result["reconciliation"]
    stress = {row["factor"]: row["summary"] for row in audit["sensitivity"]}
    assert value(stress["capex"]["funding_gap"]) == 55
    assert value(stress["delay"]["funding_gap"]) == 30
    assert abs(value(stress["delay"]["fnpv"]) - (D(-100) + D(6000) / 121)) < D("1e-20")
    assert abs(value(stress["demand"]["fnpv"]) - (D(-100) + D(400) / 11 + D(4000) / 121)) < D("1e-20")
    switches = {row["factor"]: row for row in audit["switches"]}
    assert abs(D(switches["capex"]["threshold"]["value"]) - (D(600) / 11 + D(6000) / 121)) < D("1e-20")
    assert abs(D(switches["demand"]["threshold"]["value"]) - D(163) / 168) < D("1e-20")
    assert value(switches["delay"]["threshold"]) == 1
    assert value(switches["funding"]["threshold"]) == 100
    assert value(audit["intervals"]["2027"]["revenue"]["lower"]) == 60
    assert value(audit["intervals"]["2027"]["revenue"]["upper"]) == 100


def test_contract_measures_reproduce_and_geography_needs_a_valid_site():
    baseline, plan = hand()
    result, = simulate(baseline, [plan])
    schema = load("schema.json")
    validator = Draft202012Validator(dict(schema, **{"$ref": "#/$defs/Measure"}))
    catalog = {row["metric_id"] for row in load("metrics.json")}

    def measures(node):
        if isinstance(node, dict):
            if "value" in node:
                yield node
            else:
                for item in node.values():
                    yield from measures(item)
        elif isinstance(node, list):
            for item in node:
                yield from measures(item)

    assert set(result) == {"scenario_ref", "annual", "spatial", "summary", "horizons", "policy", "forecast", "reconciliation"}
    row = result["annual"][0]
    assert set(row["values"]) | set(result["summary"]) == catalog
    for measure in measures(result):
        validator.validate(measure)
    assert canonical_json(result) == canonical_json(simulate(baseline, [plan])[0])
    with pytest.raises(ValueError, match="SITE_NOT_IN_GEOGRAPHY"):
        simulate(baseline, [plan], {"desa": [], "kecamatan": []})


def test_nonunique_irr_on_a_counterfactual_with_late_operation():
    baseline, plan = hand()
    baseline.update(operation_year=2028, life_years=1)
    baseline["inputs"]["revenue_idr"] = 132
    plan.update(life_years=1)
    plan["inputs"].update(revenue_idr=250, funding_year=2029)
    result, = simulate(baseline, [plan])
    # At discount factors 1/1.10 and 1/1.20, -100 + 230x - 132x² vanishes.
    assert [value(row["values"]["cashflow"]) for row in result["annual"]] == [-100, 230, -132]
    assert result["summary"]["firr"]["status"] == "not_applicable"
    assert "IRR_NON_UNIQUE" in result["summary"]["firr"]["reason_codes"]
    assert value(result["summary"]["funding_gap"]) == 100
    assert result["reconciliation"]["financial_basis"]["funding_beyond_calendar"] is True
    assert result["horizons"][0]["covered_years"] == 1
    assert value(result["horizons"][0]["values"]["operation_fte"]) == 5


def test_demand_unknown_preserves_deterministic_inactive_and_missing_active_ranges():
    baseline, plan = hand()
    plan["inputs"]["demand_multiplier"] = None
    result, = simulate(baseline, [plan])
    assert result["forecast"]["lower_multiplier"] is None
    intervals = result["reconciliation"]["intervals"]
    assert value(intervals["2026"]["revenue"]["lower"]) == 0
    assert value(intervals["2026"]["cashflow"]["upper"]) == -100
    assert intervals["2027"]["revenue"]["status"] == "missing_input"


def test_small_fractional_procurement_and_construction_still_partition_exactly():
    baseline, plan = hand()
    for scenario in (baseline, plan):
        scenario.update(operation_year=2033, end_year=2034)
    plan["inputs"].update(procurement_idr=3e-40, local_share=0.5, construction_fte_years=1.1e-39)
    result, = simulate(baseline, [plan])
    jobs = [value(row["values"]["construction_fte_years"]) for row in result["annual"]]
    assert min(jobs) >= 0
    assert sum(jobs) == D("1.1e-39")
    row = result["annual"][7]["values"]
    assert value(row["local_procurement"]) + value(row["leakage"]) == D("3e-40")


def test_missing_funding_inputs_retain_specific_reasons_and_do_not_block_returns():
    baseline, plan = hand()
    plan["inputs"].update(committed_idr=None, funding_year=None)
    result, = simulate(baseline, [plan])
    gap = result["summary"]["funding_gap"]
    assert set(gap["reason_codes"]) == {"COMMITTED_IDR_MISSING", "FUNDING_YEAR_MISSING"}
    assert value(result["summary"]["fnpv"]) > 0
    assert value(result["summary"]["funding_peak"]) == 100


def test_operation_horizons_use_available_terminal_stock_and_no_negative_coverage():
    baseline, plan = hand()
    plan.update(operation_year=2028, life_years=25)
    result, = simulate(baseline, [plan])
    window = result["horizons"][3]
    assert (window["from_year"], window["through_year"], window["covered_years"]) == (2028, 2028, 1)
    assert value(window["values"]["operation_fte"]) == 5

    plan.update(operation_year=2029)
    result, = simulate(baseline, [plan])
    assert result["horizons"][0]["through_year"] is None
    assert result["horizons"][0]["covered_years"] == 0
    assert result["horizons"][0]["values"]["operation_fte"]["reason_codes"] == ["NO_OPERATION_IN_CALENDAR"]
