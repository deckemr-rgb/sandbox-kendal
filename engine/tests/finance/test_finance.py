from copy import deepcopy
from dataclasses import replace
from decimal import Decimal as D

import pytest

from kendal.contract import Context, canonical_json, fixture, validate, validate_ledger
from kendal.finance import run
from kendal.finance.returns import irr, npv


def demo_context(name="program-12"):
    demo = fixture("demo")
    scenario = next(s for s in demo["scenarios"] if s["scenario_id"] == name)
    return Context(demo["project"], scenario, demo["scenarios"][0], demo["snapshot"], demo["inputs"])


def assumptions(scenario, **values):
    for entry in scenario["assumptions"]:
        key = entry["variable_id"]
        if key in values:
            entry["value"] = values[key]


def cargo(scenario, year, phase, value, *, unit="TEU", channel="physical", fraction="1"):
    sid = "KDL/BOX/KEK/SEA/OUT/STD" if unit == "TEU" else "KDL/CURAH/KEK/DOM/OUT/DRY"
    row = {
        "allocation_id": f"{channel}/{year}/{phase or 'base'}/{unit}",
        "scenario_version_id": scenario["scenario_version_id"],
        "cargo_slice_id": sid,
        "year": year,
        "channel_id": channel,
        "geography_id": "33.24",
        "quantity": str(value),
        "unit": unit,
        "fraction": fraction,
        "linked_source_ids": ["SYN-KENDAL-V1"],
    }
    if phase is not None:
        row["phase_id"] = phase
    return row


def point(result, name, **keys):
    if "year" not in keys:
        keys["year"] = None
    return next(row for row in result["metrics"] if row["metric_id"] == name
                and all(row.get(key) == val for key, val in keys.items()))


def value(result, name, **keys):
    text = point(result, name, **keys)["value"]
    return D(text) if text is not None else None


def hand_context():
    c = demo_context("aktivasi")
    c.project["annual_cashflow_inputs"]["assets"] = []
    c.scenario.update(end_year=2028, phase_schedule=[
        {"phase_id": "PH1", "construction_start_year": 2026, "operation_year": 2027},
    ])
    c.baseline.update(end_year=2028)
    assumptions(c.scenario, tariff_teu_idr=1, committed_funding_idr=70)
    c.inputs["finance"].update(
        assets=[{"asset_id": c.project["asset_ids"][0], "phase_id": "PH1",
                 "capex_idr": 100, "dredge_m3": 0, "life_years": 2}],
        opex_share=0, income_tax_rate=0, maintenance_capex_share=0, working_capital_share=0,
        logistics_benefit_teu_idr=1, baseline_annual_opex_idr=0, baseline_annual_revenue_idr=0,
    )
    return replace(c, activity=tuple(cargo(c.scenario, year, "PH1", 60) for year in (2027, 2028)))


def test_hand_program_matches_cash_gap_returns_and_switches():
    anchor = fixture("hand")["finance"]
    expected = anchor["expected"]
    result = run(hand_context())
    for year, cf in zip(range(2026, 2029), anchor["cashflow"]):
        assert value(result, "project_cashflow", year=year) == D(cf)
    assert abs(value(result, "fnpv") - D(expected["fnpv"])) < D("1e-9")
    assert abs(value(result, "firr") - D(expected["firr_percent"])) < D("1e-9")
    assert value(result, "equity_irr") == value(result, "firr")
    assert value(result, "funding_peak") == value(result, "funding_cumulative") == D(100)
    assert value(result, "funding_gap") == D(expected["gap"])
    assert value(result, "funding_gap_year") == 2026 + expected["gap_t"]
    assert abs(value(result, "break_even_year") - (D(2027) + D(2) / 3)) < D("1e-9")
    # 100 / (60/1.1 + 60/1.1**2), in real IDR per TEU.
    assert abs(value(result, "break_even_tariff") - D(121) / 126) < D("1e-9")
    assert value(result, "phase_npv", phase_id="PH1") == value(result, "fnpv")
    assert point(result, "dscr", year=2027)["status"] == "not_applicable"
    assert value(result, "economic_cashflow", year=2027) == 60
    assert value(result, "enpv") == npv([D(-100), D(60), D(60)], D(".08"))
    assert result["diagnostics"]["annual"][0]["cash_after_commitments_idr"] == "-30"


@pytest.mark.parametrize(("series", "expected", "reason"), [
    ([-100, 230, -132], [10, 20], "IRR_NON_UNIQUE"),
    ([-100, 0, 60], [-22.54033307585166], None),
    ([-100, 220, -121], [10], None),
    ([100, 1, 2], [], "IRR_NO_ROOT"),
    ([-100, 200, -200], [], "IRR_NO_ROOT"),
    ([0, 0, 0], [], "IRR_INDETERMINATE"),
    ([0, -100, 60, 60, 0], [13.06623862918075], None),
])
def test_irr_isolates_roots_and_reports_undefined(series, expected, reason):
    result = irr(tuple(map(D, series)))
    assert result.reason == reason
    assert [float(root) for root in result.roots] == pytest.approx(expected)


def test_shared_physical_is_authoritative_and_moves_between_phases():
    c = demo_context()
    first = cargo(c.scenario, 2040, "PH2", 90)
    moved = cargo(c.scenario, 2041, "PH3", 94, fraction="0.94")
    split = cargo(c.scenario, 2041, "PH2", 6, fraction="0.06")
    alternate = cargo(c.scenario, 2041, None, 300, channel="alternate_route")
    outside = cargo(c.scenario, 2041, "PH3", 3, unit="ton")
    assumptions(c.scenario, demand_multiplier=0)
    result = run(replace(c, activity=(first, moved, split, alternate, outside)))
    assert value(result, "revenue", year=2040) == 90 * 725000
    assert value(result, "revenue", year=2041) == 100 * 725000 + 3 * 45000
    assert value(result, "revenue", year=2042) == 0
    phase = result["diagnostics"]["phases"]["PH3"]["annual"]
    assert next(row for row in phase if row["year"] == 2041)["throughput_teu"] == "94"
    assert result["diagnostics"]["activity_source"] == "shared"
    assert {row["allocation_id"] for row in result["ledger"] if "cargo_slice_id" in row} == {
        first["allocation_id"], moved["allocation_id"], split["allocation_id"], outside["allocation_id"],
    }


def test_authoritative_asset_fractions_and_no_double_count_with_project_asset_registry():
    c = hand_context()
    asset = c.inputs["finance"]["assets"][0]["asset_id"]
    row = dict(cargo(c.scenario, 2026, "PH1", 100), allocation_id="build/1",
               channel_id="construction", asset_id=asset, unit="IDR")
    del row["cargo_slice_id"]
    c.project["annual_cashflow_inputs"]["assets"] = deepcopy(c.inputs["finance"]["assets"])
    result = run(replace(c, activity=c.activity + (row,)))
    assert value(result, "capex", year=2026) == 100
    validate_ledger(result["ledger"])
    assert [r for r in result["ledger"] if r.get("asset_id") == asset] == [row]


def test_depth_maintenance_and_derivative_compare_predecessor():
    c12 = demo_context()
    r12 = run(c12)
    r14 = run(demo_context("program-14"))
    t12 = run(demo_context("terminal-12"))
    a = run(demo_context("aktivasi"))
    assert value(r12, "incremental_npv", phase_id="PH3") == pytest.approx(
        value(r12, "fnpv") - value(t12, "fnpv"), abs=D(".0001"))
    assert value(r12, "incremental_npv", phase_id="PH2") == pytest.approx(
        value(t12, "fnpv") - value(a, "fnpv"), abs=D(".0001"))
    assert value(r12, "incremental_npv", phase_id="PH3") != value(r12, "phase_npv", phase_id="PH3")
    assert sum(value(r12, "capex", year=y) for y in range(2038, 2041)) - sum(
        value(r14, "capex", year=y) for y in range(2038, 2041)) == 300_000_000_000
    assert value(r14, "opex", year=2033) > value(r12, "opex", year=2033)
    assert sum(value(r12, "phase_npv", phase_id=p) for p in ("PH1", "PH2", "PH3")) == pytest.approx(
        value(r12, "fnpv"), abs=D(".0001"))
    assert r12["diagnostics"]["incremental"]["PH3"]["predecessor_phase_ids"] == ["PH1", "PH2"]
    assert run(demo_context("proyek-tertunda"))["diagnostics"]["schedule"][1]["operation_year"] == 2036
    assert value(run(demo_context("tekanan-biaya")), "opex", year=2033) > value(r12, "opex", year=2033)


def test_debt_schedule_dscr_and_equity_are_separate_from_project():
    c = hand_context()
    assumptions(c.scenario, debt_share=.6, committed_funding_idr=20)
    c.inputs["finance"].update(debt_rate=.1, debt_tenor=2)
    result = run(c)
    rows = result["diagnostics"]["annual"]
    assert [D(row["equity_cashflow_idr"]) for row in rows] == [D(-40), D(24), D(27)]
    assert [D(row["debt_service_idr"]) for row in rows] == [D(0), D(36), D(33)]
    assert [D(row["debt_balance_idr"]) for row in rows] == [D(60), D(30), D(0)]
    assert value(result, "dscr", year=2027) == D(60) / 36
    assert value(result, "dscr") == value(result, "dscr", year=2027)
    assert value(result, "funding_gap") == 20
    assert value(result, "equity_irr") != value(result, "firr")
    c.inputs["finance"].pop("debt_tenor")
    missing = run(c)
    assert point(missing, "equity_irr")["status"] == "missing_input"
    assert value(missing, "fnpv") == value(result, "fnpv")


def test_case_pair_identical_and_missing_values():
    c = demo_context("tanpa-proyek")
    c = replace(c, scenario=fixture("variants")["identical"])
    result = run(c)
    assert value(result, "enpv") == 0
    assert result["diagnostics"]["comparison"]["financial_npv_delta_idr"] == "0"
    assert all(row["economic_cashflow_idr"] == "0" for row in result["diagnostics"]["annual"])
    c.inputs["finance"].pop("baseline_annual_opex_idr")
    result = run(c)
    assert point(result, "enpv")["status"] == "missing_input"
    assert result["diagnostics"]["comparison"]["financial_npv_delta_idr"] is None


def test_duplicate_activity_returns_reasoned_empty_lines():
    c = demo_context()
    result = run(replace(c, activity=tuple(fixture("variants")["duplicate_allocation"])))
    assert point(result, "revenue", year=2035)["status"] == "failed"
    assert "INVALID_ACTIVITY_LEDGER" in point(result, "fnpv")["reason_codes"]


def test_result_serializes_and_uses_v1_api_metrics():
    r = run(demo_context())
    canonical_json(r)
    sample = fixture("api")["comparison_response"]["comparisons"][0]["decision_metrics"][0]
    assert point(r, "fnpv")["method_id"] == sample["method_id"]
    assert point(r, "fnpv")["price_basis"] == sample["price_basis"]
    for row in r["metrics"]:
        validate("MetricPoint", row)
        assert row["status"] == "illustrative" if row["value"] is not None else row["reason_codes"]
    validate_ledger(r["ledger"])



def test_construction_uses_shared_allocated_quantity_per_year():
    c = hand_context()
    c.scenario["phase_schedule"][0]["operation_year"] = 2028
    asset = c.inputs["finance"]["assets"][0]["asset_id"]

    def build(year, quantity):
        row = dict(cargo(c.scenario, year, "PH1", quantity), allocation_id=f"build/{year}",
                   channel_id="construction", asset_id=asset, unit="m3")
        del row["cargo_slice_id"]
        return row

    result = run(replace(c, activity=(build(2026, 20), build(2027, 80),
                                      cargo(c.scenario, 2028, "PH1", 60))))
    assert value(result, "capex", year=2026) == 20
    assert value(result, "capex", year=2027) == 80
    assert value(result, "revenue", year=2027) == 0


def test_lifecycle_working_capital_tax_and_resource_costs_by_hand():
    c = hand_context()
    c.scenario["end_year"] = c.baseline["end_year"] = 2029
    c.inputs["finance"].update(
        opex_share=".1", opex_reference_teu_idr=1, working_capital_share=".1", income_tax_rate=".25",
        maintenance_capex_share=".05", external_cost_idr_by_year={2027: 3},
    )
    c.inputs["finance"]["assets"][0]["dredge_m3"] = 1
    assumptions(c.scenario, sedimentation_multiplier=2)
    rows = run(replace(c, activity=(*c.activity, cargo(c.scenario, 2029, "PH1", 60))))["diagnostics"]["annual"]
    assert [D(x["project_cashflow_idr"]) for x in rows] == [D(-100), D(38), D(44), D(0)]
    # Replacement 100 and end-year replacement residual 50 offset at t3.
    assert [D(x["capex_idr"]) for x in rows] == [100, 0, 0, 100]
    assert [D(x["residual_idr"]) for x in rows] == [0, 0, 0, 50]
    assert [D(x["tax_idr"]) for x in rows] == [0, 0, 0, 0]
    assert D(rows[1]["economic_cashflow_idr"]) == 41

    c.inputs["finance"]["assets"][0]["capex_idr"] = 20
    taxable = run(c)["diagnostics"]["annual"][1]
    assert D(taxable["tax_idr"]) == D("10.5")  # (60 - 6 - 2 - 10) * .25.


def test_gap_preserves_year_commitment_is_available():
    c = hand_context()
    c.inputs["finance"]["commitments_idr_by_year"] = {2027: 70}
    r = run(c)
    assert value(r, "fnpv") > 0
    assert value(r, "funding_gap") == 100
    assert r["diagnostics"]["annual"][1]["cash_after_commitments_idr"] == "30"


def test_shared_predecessor_redispatch_preserves_cargo_once():
    c = demo_context()
    shared = (cargo(c.scenario, 2041, "PH3", 100), cargo(c.scenario, 2041, None, 100, channel="competitor"))
    result = run(replace(c, activity=shared))
    line = next(row for row in result["diagnostics"]["incremental"]["PH3"]["annual"] if row["year"] == 2041)
    assert value(result, "revenue", year=2041) == 72_500_000
    assert D(line["predecessor_cashflow_idr"]) < 72_500_000
    assert D(line["predecessor_cashflow_idr"]) > D(line["project_cashflow_idr"])
    assert result["diagnostics"]["incremental"]["PH3"]["activity_source"] == "shared_with_capacity_redispatch"


def test_baseline_physical_benefits_reduce_incremental_economics():
    c = hand_context()
    baseline_ledger = (cargo(c.baseline, 2027, None, 15),
                       cargo(c.baseline, 2027, None, 99, channel="alternate_route"))
    result = run(replace(c, baseline_activity=baseline_ledger))
    assert value(result, "revenue", year=2027) == 60
    assert value(result, "economic_cashflow", year=2027) == 45
    assert result["diagnostics"]["baseline"]["annual"][1]["economic_benefits_idr"] == "15"
    assert abs(value(result, "bcr") - (D(45) / D("1.08") + D(60) / D("1.08") ** 2) / 100) < D("1e-20")


def test_shared_empty_and_missing_tariff_have_different_outcomes():
    c = hand_context()
    assumptions(c.scenario, tariff_teu_idr=None)
    c.inputs["finance"].update(opex_share=".1", opex_reference_teu_idr=1)
    result = run(c)
    assert point(result, "revenue", year=2027)["status"] == "missing_input"
    assert value(result, "capex", year=2026) == 100
    assert value(result, "economic_cashflow", year=2027) == 54
    assert value(result, "break_even_tariff") == pytest.approx(D(121) / 126 / D(".9"), abs=D("1e-9"))
    empty = run(replace(c, activity=(), upstream={"activity": {"ledger": []}}))
    assert value(empty, "revenue", year=2027) == 0


def test_baseline_basis_mismatch_leaves_program_finance_usable():
    c = hand_context()
    c.baseline["real_base_year"] = 2025
    result = run(c)
    assert value(result, "fnpv") > 0
    assert point(result, "enpv")["reason_codes"] == ["INCOMPATIBLE_BASELINE_BASIS"]
    assert value(result, "economic_cashflow", year=2027) is None


def test_depth_timeline_and_real_synthetic_boundary():
    r = run(demo_context())
    depths = {row["year"]: row["operating_depth_lws_m"] for row in r["diagnostics"]["annual"]}
    assert [depths[y] for y in (2028, 2029, 2033, 2041)] == [None, -7, -12, -14]
    c = hand_context()
    c.snapshot["license_scope"] = "public"
    assert point(run(c), "fnpv")["reason_codes"] == ["SYNTHETIC_SNAPSHOT_REQUIRED"]


def test_nonunique_irr_is_empty_on_the_contract_but_profile_keeps_both_roots():
    c = hand_context()
    c.scenario["end_year"] = c.baseline["end_year"] = 2029
    c.scenario["option_depth_lws_m"] = -12
    c.scenario["phase_schedule"].append(
        {"phase_id": "PH2", "construction_start_year": 2028, "operation_year": 2029})
    c.inputs["finance"]["assets"][0]["life_years"] = 3
    c.inputs["finance"]["assets"].append(
        {"asset_id": c.project["asset_ids"][3], "phase_id": "PH2", "capex_idr": 132, "life_years": 1})
    c = replace(c, activity=(cargo(c.scenario, 2027, "PH1", 230),))
    r = run(c)
    assert [value(r, "project_cashflow", year=y) for y in c.years] == [-100, 230, -132, 0]
    assert point(r, "firr")["reason_codes"] == ["IRR_NON_UNIQUE"]
    assert value(r, "firr") is None
    profile = r["diagnostics"]["npv_profile"]["project"]
    assert list(map(D, profile["roots_percent"])) == [D(10), D(20)]
    assert next(row for row in profile["points"] if row["rate_percent"] == "10")["npv_idr"] == "0"


def test_tariff_switch_solves_the_after_tax_segment():
    c = hand_context()
    c.inputs["finance"]["income_tax_rate"] = ".25"
    # Disposable annual cash is T*60 - .25*(T*60 - 50) once T*60 exceeds 50.
    target = (D(100) / (1 / D("1.1") + 1 / D("1.1") ** 2) - D("12.5")) / 45
    tariff = value(run(c), "break_even_tariff")
    assert abs(tariff - target) < D("1e-23")
    assumptions(c.scenario, tariff_teu_idr=str(tariff))
    assert abs(value(run(c), "fnpv")) < D("1e-23")


def test_monetary_shared_construction_supplies_absent_cost_basis():
    c = hand_context()
    c.project["annual_cashflow_inputs"]["assets"] = []
    asset = c.inputs["finance"]["assets"][0]
    asset.pop("capex_idr")
    construction = dict(
        cargo(c.scenario, 2026, "PH1", 100), allocation_id="cost/PH1/2026",
        channel_id="capex", unit="IDR", asset_id=asset["asset_id"],
    )
    del construction["cargo_slice_id"]
    result = run(replace(c, activity=(*c.activity, construction)))
    assert value(result, "capex", year=2026) == 100
    assert result["diagnostics"]["missing_inputs"] == []


@pytest.mark.parametrize("scenario", [
    "tanpa-proyek", "aktivasi", "terminal-12", "terminal-14", "program-12", "program-14",
    "proyek-tertunda", "permintaan-rendah", "tekanan-biaya", "tekanan-gabungan",
])
def test_all_demo_scenarios_have_usable_annual_series(scenario):
    c = demo_context(scenario)
    r = run(c)
    assert len(r["diagnostics"]["annual"]) == len(c.years)
    assert len(r["diagnostics"]["baseline"]["annual"]) == len(c.years)
    assert r["diagnostics"]["status"] == "illustrative"
    assert value(r, "fnpv") is not None and value(r, "enpv") is not None
    assert value(r, "funding_gap") is not None
    assert sum(1 for row in r["metrics"] if row["metric_id"] == "capex") == len(c.years)
    assert list(r["diagnostics"]["phases"]) == [p["phase_id"] for p in c.scenario["phase_schedule"]]


@pytest.mark.parametrize("debt_share", [0, .35])
def test_risk_outcomes_use_identical_finance_basis(debt_share):
    context = hand_context()
    assumptions(context.scenario, debt_share=debt_share)
    complete = run(context)
    outcomes = run(context, outcomes_only=True)
    assert {row["metric_id"] for row in outcomes["metrics"]} == {"fnpv", "enpv", "funding_gap"}
    assert all(row == point(complete, row["metric_id"]) for row in outcomes["metrics"])


def test_incremental_uses_independently_modeled_predecessor_traffic():
    context = demo_context()
    actual = (cargo(context.scenario, 2035, "PH2", 600),
              cargo(context.scenario, 2045, "PH3", 300))
    predecessor = (cargo(context.scenario, 2035, "PH2", 600),
                   cargo(context.scenario, 2045, "PH2", 650))
    prior = replace(context, scenario=context.scenario | {
        "phase_schedule": context.scenario["phase_schedule"][:2],
    }, activity=predecessor)
    program = replace(context, activity=actual, upstream={"predecessor_activity": {"PH2": predecessor}})
    cases = run(program), run(prior)
    independent_delta = value(cases[0], "fnpv") - value(cases[1], "fnpv")
    assert abs(value(cases[0], "incremental_npv", phase_id="PH3") - independent_delta) < D("1e-9")
    assert cases[0]["diagnostics"]["incremental"]["PH3"]["activity_source"] == "independent_predecessor"


def test_tariff_only_changes_finance_not_economic_resource_flows():
    case = hand_context()
    case.inputs["finance"].update(opex_share=".38", opex_reference_teu_idr=100)
    assumptions(case.scenario, tariff_teu_idr=100)
    first = run(case)
    assumptions(case.scenario, tariff_teu_idr=200)
    second = run(case)
    assert value(first, "fnpv") != value(second, "fnpv")
    assert value(first, "enpv") == value(second, "enpv")
