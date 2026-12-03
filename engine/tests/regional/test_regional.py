from copy import deepcopy
from dataclasses import replace
from decimal import Decimal

import pytest

from kendal.contract import Context, canonical_json, fixture, metric, module_result, validate
from kendal.regional import run


YEAR = 2029
SOURCE = "SYN-KENDAL-V1"
MONEY = ("capex", "opex", "revenue")


@pytest.fixture
def case():
    demo = fixture("demo")
    hand = fixture("hand")["regional"]
    inputs = deepcopy(demo["inputs"])
    inputs["regional"].update(
        matrix=hand["matrix"], value_added=hand["value_added"],
        kendal_share=["0.5", "0.6"], jateng_share=["0.8", "0.9"],
        fte_construction_per_billion=10**9, fte_operation_per_billion=2 * 10**9,
        local_recruitment_capacity=60, alternate_public_spending={},
    )
    project = deepcopy(demo["scenarios"][4])
    baseline = deepcopy(demo["scenarios"][0])
    for scenario in (project, baseline):
        for row in scenario["assumptions"]:
            if row["variable_id"] in ("local_content", "tariff_teu_idr"):
                row["value"] = {"local_content": 1, "tariff_teu_idr": 2}[row["variable_id"]]
    context = Context(demo["project"], project, baseline, demo["snapshot"], inputs)
    context = replace(context, activity=(allocation(context, "explicit-zero", "physical", 0),),
                      baseline_activity=(allocation(context, "base-zero", "physical", 0, baseline=True),))
    return funded(context, (hand["demand"][0], 40, hand["demand"][1]), (0, 0, 0))


def funded(case, project, baseline, *, extra=()):
    rows = list(extra)
    for scenario, amounts in ((case.scenario, project), (case.baseline, baseline)):
        rows.extend(
            metric(replace(case, scenario=scenario), key, value, "IDR", "finance.v1",
                   year=YEAR, source_ids=[SOURCE])
            for key, value in zip(MONEY, amounts, strict=True)
        )
    return replace(case, upstream={"finance": module_result(rows)})


def point(result, indicator, geography="ID", year=YEAR, group=None):
    return next(row for row in result["metrics"]
                if (row["metric_id"], row["geography_id"], row["year"],
                    row.get("beneficiary_group_id")) == (indicator, geography, year, group))


def allocation(case, name, channel, quantity, *, baseline=False, geo="33.24",
               unit="TEU", cargo=None, fraction="1", phase=None):
    scenario = case.baseline if baseline else case.scenario
    row = {
        "allocation_id": name, "cargo_slice_id": cargo or case.project["cargo_slice_ids"][1],
        "scenario_version_id": scenario["scenario_version_id"], "year": YEAR,
        "channel_id": channel, "geography_id": geo, "quantity": str(quantity),
        "unit": unit, "fraction": fraction, "linked_source_ids": [SOURCE],
    }
    if phase is not None:
        row["phase_id"] = phase
    return row


def test_hand_type_i_and_nested_geography(case):
    hand = fixture("hand")["regional"]["expected"]
    result = run(case)
    assert point(result, "regional_gross")["value"] == str(sum(hand["output"]))
    assert point(result, "regional_direct")["value"] == str(hand["direct"])
    assert point(result, "regional_indirect")["value"] == str(hand["indirect"])
    assert point(result, "regional_ntb")["value"] == str(hand["ntb"])
    assert point(result, "regional_wages")["value"] == "35"
    assert point(result, "regional_induced")["value"] is hand["induced"]
    assert point(result, "regional_induced")["reason_codes"] == ["HOUSEHOLD_CLOSURE_MISSING"]
    assert point(result, "regional_gross", "33.24")["value"] == "130"
    assert point(result, "regional_gross", "33")["value"] == "175"
    assert point(result, "regional_gross", "33-rest")["value"] == "45"
    assert point(result, "regional_gross", "outside-33")["value"] == "25"
    assert point(result, "construction_fte")["value"] == "70"
    assert point(result, "operation_fte")["value"] == "100"
    assert point(result, "local_hires", "33.24")["value"] == "60"
    assert point(result, "regional_supply")["value"] == "110"
    assert point(result, "regional_supply", "33.24")["value"] == "59"
    assert point(result, "regional_leakage", "33")["value"] == "18"
    assert point(result, "regional_net")["source_ids"] == [SOURCE]
    assert point(result, "regional_net")["status"] == "illustrative"
    assert result["diagnostics"]["reconciliation"][str(YEAR)]["gross_output_by_sector"] == ["100", "100"]
    for row in result["metrics"]:
        validate("MetricPoint", row)
    keys = {(p["metric_id"], p["geography_id"], p["year"], p.get("beneficiary_group_id"))
            for p in result["metrics"]}
    assert len(keys) == len(result["metrics"])
    assert canonical_json(result) == canonical_json(run(case))


def test_counterfactual_and_public_spend_reconcile_by_location(case):
    case = funded(case, (70, 40, 50), (0, 0, 20))
    case.inputs["regional"]["route_geographies"] = {"33.74": "33-rest"}
    case.inputs["regional"]["alternate_public_spending"] = {
        case.scenario["scenario_version_id"]: {},
        case.baseline["scenario_version_id"]: {str(YEAR): "8"},
    }
    case = replace(case, activity=(
        allocation(case, "p1", "physical", 10, phase="PH1", fraction="0.5"),
        allocation(case, "p2", "physical", 5, phase="PH2", fraction="0.5"),
        allocation(case, "alt", "alternate_route", 25, geo="outside-33"),
        allocation(case, "comp", "competitor", 5, geo="33.74"),
    ), baseline_activity=(
        allocation(case, "base-phys", "physical", 10, baseline=True),
        allocation(case, "base-alt", "alternate_route", 25, baseline=True, geo="outside-33"),
        allocation(case, "base-comp", "competitor", 15, baseline=True, geo="33.74"),
    ))
    result = run(case)
    assert point(result, "regional_displacement")["value"] == "22.5"
    assert point(result, "regional_displacement", "33.24")["value"] == "7.25"
    assert point(result, "regional_public_alternative")["value"] == "10"
    assert point(result, "regional_net")["value"] == "122.5"
    assert point(result, "operation_fte")["value"] == "40"
    assert point(result, "regional_gross")["value"] == "200"
    assert result["diagnostics"]["reconciliation"][str(YEAR)]["baseline_output"] == "45"


def test_identical_variant_zero_delta_and_missing_induced(case):
    scenario = fixture("variants")["identical"]
    case = replace(case, scenario=scenario, activity=())
    case = replace(case, activity=(allocation(case, "clone-zero", "physical", 0),))
    result = run(funded(case, (0, 40, 50), (0, 40, 50)))
    assert point(result, "regional_gross")["value"] == "112.5"
    for key in ("regional_net", "regional_direct", "regional_indirect", "regional_ntb",
                "regional_wages", "regional_displacement", "regional_public_alternative",
                "construction_fte", "operation_fte", "local_hires"):
        assert point(result, key, "33.24")["value"] == "0", key
    assert point(result, "regional_induced")["value"] is None
    assert point(result, "fishers_access", "33.24")["value"] is None


def test_program_finance_point_wins_and_null_does_not_fall_back(case):
    phase = metric(case, "capex", "999", "IDR", "finance.v1", year=YEAR, phase_id="PH1")
    case = funded(case, (70, None, 50), (0, 0, 0), extra=(phase,))
    result = run(case)
    assert point(result, "regional_gross")["value"] == "200"
    assert point(result, "regional_supply")["value"] is None
    assert point(result, "regional_supply")["reason_codes"] == ["INPUT_MISSING"]


def test_explicit_null_revenue_keeps_output_missing_with_known_procurement(case):
    result = run(funded(case, (70, 40, None), (0, 0, 0)))
    assert point(result, "regional_gross")["value"] is None
    assert point(result, "regional_net")["value"] is None
    assert point(result, "regional_supply")["value"] == "110"


def test_missing_matrix_keeps_procurement_and_marks_output(case):
    del case.inputs["regional"]["matrix"]
    result = run(case)
    assert point(result, "regional_gross")["reason_codes"] == ["IO_MATRIX_MISSING"]
    assert point(result, "regional_supply")["value"] == "110"


def test_duplicate_allocation_disables_displacement_without_emitting_raw_ledger(case):
    rows = fixture("variants")["duplicate_allocation"]
    result = run(replace(case, activity=tuple(rows)))
    assert point(result, "regional_gross")["value"] == "200"
    assert point(result, "regional_displacement")["reason_codes"] == ["ACTIVITY_LEDGER_INVALID"]
    assert point(result, "regional_net")["value"] is None
    assert result["ledger"] == []


def test_shared_activity_fallback_distinguishes_tons_teu_and_ignores_competitor(case):
    case = replace(case, activity=(
        allocation(case, "project-teu", "physical", 5, phase="PH1"),
        allocation(case, "project-ton", "physical", 3, phase="PH1", unit="ton",
                   cargo=case.project["cargo_slice_ids"][0]),
        allocation(case, "other", "competitor", 999, geo="33-rest"),
    ), baseline_activity=(allocation(case, "baseline-zero", "physical", 0, baseline=True),))
    rows = [row for row in case.upstream["finance"]["metrics"]
            if row["metric_id"] != "revenue"]
    result = run(replace(case, upstream={"finance": module_result(rows)}))
    assert point(result, "regional_gross")["value"] == "303860"
    assert "REVENUE_FROM_ACTIVITY" in point(result, "regional_gross")["reason_codes"]


def test_inconsistent_price_basis_is_not_comparable(case):
    case.upstream["finance"]["metrics"][0]["price_basis"] = "IDR real 2025"
    result = run(case)
    assert point(result, "regional_gross")["value"] is None
    assert point(result, "regional_gross")["reason_codes"] == ["FINANCE_BASIS_MISMATCH"]


def test_fiscal_recipient_and_social_privacy(case):
    private_source = dict(case.snapshot["source_records"][0], source_id="private-source",
                          access="restricted")
    case.snapshot["source_records"].append(private_source)
    base = {
        "year": YEAR, "geography_id": "33.24", "project_value": "123456.789",
        "baseline_value": "1", "source_ids": [SOURCE],
    }
    base.update(scenario_version_id=case.scenario["scenario_version_id"],
                baseline_version_id=case.baseline["scenario_version_id"])
    case.inputs["regional"]["distribution"] = [
        dict(base, metric_id="fiscal_revenue", beneficiary_group_id="pemkab",
             project_value="12", baseline_value="10"),
        dict(base, metric_id="fishers_access", beneficiary_group_id="private-village",
             source_ids=["private-source"], release_allowed=True, min_sample=10,
             project_count=15, baseline_count=14),
        dict(base, metric_id="sme_income", beneficiary_group_id="small-cell",
             release_allowed=True, min_sample=10, project_count=9, baseline_count=14),
        dict(base, metric_id="traffic_burden", beneficiary_group_id="road-users",
             release_allowed=True, min_sample=10, project_count=15, baseline_count=14,
             project_value="40", baseline_value="50"),
    ]
    result = run(case)
    assert point(result, "fiscal_revenue", "33.24", group="pemkab")["value"] == "2"
    assert point(result, "traffic_burden", "33.24", group="road-users")["value"] == "-10"
    for key in ("fishers_access", "sme_income"):
        row = point(result, key, "33.24")
        assert row["value"] is None and row["reason_codes"] == ["DISTRIBUTION_SUPPRESSED"]
    for secret in ("private-source", "private-village", "small-cell", "123456.789"):
        assert secret not in canonical_json(result)


def test_restricted_finance_source_does_not_appear_in_derived_outputs(case):
    case.snapshot["source_records"].append(dict(case.snapshot["source_records"][0],
                                                source_id="private-evidence", access="restricted"))
    row = case.upstream["finance"]["metrics"][0]
    row["value"], row["source_ids"] = "87654321", ["private-evidence"]
    result = run(case)
    assert point(result, "regional_gross")["reason_codes"] == ["EVIDENCE_WITHHELD"]
    assert "private-evidence" not in canonical_json(result)
    assert "87654321" not in canonical_json(result)


def test_demo_depth_specific_construction_and_missing_operation(case):
    demo = fixture("demo")
    first = Context(demo["project"], demo["scenarios"][4], demo["scenarios"][0],
                    demo["snapshot"], demo["inputs"])
    a = run(first)
    b = run(replace(first, scenario=demo["scenarios"][5]))
    assert Decimal(point(a, "construction_fte", year=2038)["value"]) > Decimal(
        point(b, "construction_fte", year=2038)["value"]
    )
    assert point(a, "regional_gross", year=2027)["value"] is not None
    assert point(a, "regional_gross", year=2042)["value"] is None
    assert point(a, "fiscal_revenue", "33.24")["value"] is None


def test_same_revenue_is_insufficient_to_assume_zero_displacement(case):
    case = funded(case, (0, 10, 50), (0, 10, 50))
    result = run(replace(case, activity=(), baseline_activity=()))
    assert point(result, "regional_displacement")["reason_codes"] == ["DISPLACEMENT_ACTIVITY_PAIR_MISSING"]
    assert point(result, "regional_net")["value"] is None


def test_a_route_cannot_be_counted_as_both_competitor_and_alternate(case):
    result = run(replace(case, activity=(
        allocation(case, "physical", "physical", 8),
        allocation(case, "alternate", "alternate_route", 5, geo="33-rest"),
        allocation(case, "competitor", "competitor", 5, geo="33-rest"),
    )))
    assert point(result, "regional_displacement")["reason_codes"] == ["ACTIVITY_LEDGER_INVALID"]


def test_restricted_activity_with_equal_physical_volume_still_suppresses_comparison(case):
    case.snapshot["source_records"].append(dict(case.snapshot["source_records"][0],
                                                source_id="route-private", access="restricted"))
    row = allocation(case, "confidential", "competitor", 14, baseline=True, geo="33-rest")
    row["linked_source_ids"] = ["route-private"]
    result = run(replace(case, baseline_activity=(*case.baseline_activity, row)))
    assert point(result, "regional_displacement")["reason_codes"] == ["EVIDENCE_WITHHELD"]
    assert "route-private" not in canonical_json(result)


def test_nonproductive_matrix_yields_partial_result(case):
    case.inputs["regional"]["matrix"] = [[1, 0], [0, 0.5]]
    result = run(case)
    assert point(result, "regional_gross")["reason_codes"] == ["IO_MATRIX_INVALID"]
    assert point(result, "regional_supply")["value"] == "110"


def test_signed_finance_phase_points_are_used_once(case):
    extra = tuple(metric(case, "capex", amount, "IDR", "finance.v1",
                         year=YEAR, phase_id=phase, source_ids=[SOURCE])
                  for amount, phase in (("-40", "PH1"), ("-30", "PH2")))
    case = funded(case, (70, 40, 50), (0, 0, 0), extra=extra)
    rows = [row for row in case.upstream["finance"]["metrics"]
            if not (row["metric_id"] == "capex" and row["scenario_version_id"] ==
                    case.scenario["scenario_version_id"] and "phase_id" not in row)]
    result = run(replace(case, upstream={"finance": module_result(rows)}))
    assert point(result, "regional_gross")["value"] == "200"
    assert point(result, "regional_supply")["value"] == "110"


def test_linked_assumption_changes_procurement_and_output(case):
    row = next(row for row in case.scenario["assumptions"] if row["variable_id"] == "local_content")
    row["value"] = "0.5"
    result = run(case)
    assert point(result, "regional_gross")["value"] == "156.25"
    assert point(result, "regional_supply")["value"] == "110"
    assert point(result, "regional_supply", "33.24")["value"] == "29.5"
    assert point(result, "regional_leakage", "33")["value"] == "64"
    assert row["assumption_id"] in point(result, "regional_gross")["assumption_ids"]


def test_verified_snapshot_stays_blank_for_synthetic_only_release(case):
    result = run(replace(case, snapshot=dict(case.snapshot, license_scope="public")))
    assert result["diagnostics"]["status"] == "missing_input"
    assert all(row["value"] is None and row["reason_codes"] == ["NON_SYNTHETIC_EVIDENCE_UNSUPPORTED"]
               for row in result["metrics"])


def test_public_schedule_adjustment_uses_first_construction_year_once(case):
    del case.inputs["regional"]["alternate_public_spending"]
    result = run(case)
    assert point(result, "regional_public_alternative", year=2027)["value"] == "22500000000"
    assert point(result, "regional_public_alternative", year=2028)["value"] == "0"
    assert "SYN-alternate_public_spend_idr" in point(
        result, "regional_public_alternative", year=2027
    )["assumption_ids"]


def test_displaced_routes_are_capped_at_matched_physical_growth(case):
    case = replace(case, activity=(
        allocation(case, "project", "physical", 15),
    ), baseline_activity=(
        allocation(case, "baseline", "physical", 10, baseline=True),
        allocation(case, "lost-jateng", "competitor", 10, baseline=True, geo="33-rest"),
        allocation(case, "lost-other", "alternate_route", 10, baseline=True, geo="outside-33"),
    ))
    result = run(case)
    assert point(result, "regional_displacement")["value"] == "22.5"
    assert result["diagnostics"]["reconciliation"][str(YEAR)]["displaced_first_round_idr"] == "10"
    assert point(result, "regional_displacement", "33-rest")["value"] == "8.75"
    assert point(result, "regional_displacement", "outside-33")["value"] == "6.5"


def test_fiscal_distribution_is_specific_to_exact_scenario_pair(case):
    case.inputs["regional"]["distribution"] = [{
        "metric_id": "fiscal_revenue", "year": 2035, "geography_id": "33.24",
        "scenario_version_id": case.scenario["scenario_version_id"],
        "baseline_version_id": case.baseline["scenario_version_id"],
        "beneficiary_group_id": "pemkab", "project_value": 12, "baseline_value": 10,
        "source_ids": ["SYN-KENDAL-V1"],
    }]
    linked = run(case)
    assert any(row["metric_id"] == "fiscal_revenue" and row["value"] == "2" for row in linked["metrics"])
    other = replace(case, scenario=case.scenario | {"scenario_version_id": "other@1", "scenario_id": "other"})
    assert all(row["value"] is None for row in run(other)["metrics"] if row["metric_id"] == "fiscal_revenue")
