"""SB-12 acceptance. Optional source checks report structural assertions only."""

import json
import os
from decimal import Decimal
from pathlib import Path

import pytest

from kendal.finance import load_project_cost_snapshot, run_project_finance, value_finance_series
from kendal.finance.project_cost import ProjectCostInputError


def value(result, name):
    return result["metrics"][name]["value"]


def test_hand_checked_project_and_dated_funding():
    rows = [
        {"year": 2026, "project_idr": "-100"},
        {"year": 2027, "project_idr": "60"},
        {"year": 2028, "project_idr": "60"},
    ]
    early = value_finance_series(rows, base_year=2026, wacc="0.10", commitments_by_year={2026: "70"})
    late = value_finance_series(rows, base_year=2026, wacc="0.10", commitments_by_year={2027: "70"})
    unknown = value_finance_series(rows, base_year=2026, wacc="0.10")
    assert Decimal(value(early, "fnpv")) == pytest.approx(Decimal("4.132231404959"), abs=Decimal("1e-12"))
    assert Decimal(value(early, "firr")) == pytest.approx(Decimal("13.06623862918"), abs=Decimal("1e-10"))
    assert value(early, "funding_gap") == "30"
    assert value(early, "funding_gap_year") == "2026"
    assert value(late, "funding_gap") == "100"
    assert value(early, "funding_cumulative") == "70"
    assert value(unknown, "funding_gap") is None
    assert unknown["metrics"]["funding_gap"]["reason_codes"] == ["DISBURSEMENT_SCHEDULE_MISSING"]
    assert early["annual"][1]["committed_funding_idr"] == "0"


def test_separate_perspectives_and_cfads_and_ambiguous_irr():
    rows = [
        {"year": 2026, "project_idr": "-100", "equity_idr": "-50", "public_idr": "-40",
         "cfads_idr": "0", "debt_service_idr": "0", "economic_cost_idr": "100", "economic_benefit_idr": "0"},
        {"year": 2027, "project_idr": "230", "equity_idr": "60", "public_idr": "12",
         "cfads_idr": "30", "debt_service_idr": "20", "economic_cost_idr": "0", "economic_benefit_idr": "143"},
        {"year": 2028, "project_idr": "-132", "equity_idr": "10", "public_idr": "0",
         "cfads_idr": "15", "debt_service_idr": "20", "economic_cost_idr": "0", "economic_benefit_idr": "0"},
    ]
    result = value_finance_series(
        rows, base_year=2026, wacc="0.1", equity_rate="0.1", public_rate="0.1", economic_rate="0.1",
    )
    assert value(result, "firr") is None
    assert result["metrics"]["firr"]["reason_codes"] == ["IRR_NON_UNIQUE"]
    assert [round(Decimal(v), 7) for v in result["metrics"]["firr"]["roots_percent"]] == [10, 20]
    assert Decimal(value(result, "fnpv")) == pytest.approx(Decimal(0), abs=Decimal("1e-25"))
    assert Decimal(value(result, "equity_npv")) == pytest.approx(Decimal("12.80991735537"), abs=Decimal("1e-11"))
    assert Decimal(value(result, "public_npv")) == pytest.approx(Decimal("-29.09090909091"), abs=Decimal("1e-11"))
    assert value(result, "enpv") == "30"
    assert value(result, "bcr") == "1.3"
    assert value(result, "dscr") == "0.75"
    assert result["annual"][0]["dscr"] is None


def test_missing_cash_is_neither_zero_nor_incomplete_dscr():
    rows = [{"year": 2026, "project_idr": "-10", "debt_service_idr": "0"},
            {"year": 2027, "cfads_idr": "12", "debt_service_idr": "6"},
            {"year": 2028, "debt_service_idr": "2"}]
    result = value_finance_series(rows, base_year=2026, wacc="0.1", commitments_by_year={})
    for name in ("fnpv", "firr", "funding_gap", "dscr"):
        assert value(result, name) is None
    assert result["annual"][1]["dscr"] == "2"
    assert value(result, "funding_cumulative") == "0"


@pytest.mark.parametrize("years, commitments", [
    ([2026, 2028], None),
    ([2026, 2026], None),
    ([2026, 2027], {2028: 7}),
    ([2026, 2027], {2026: -7}),
])
def test_series_rejects_invalid_calendar_or_commitments(years, commitments):
    with pytest.raises(ProjectCostInputError):
        value_finance_series([{"year": y, "project_idr": "1"} for y in years], base_year=2026,
                             wacc="0.1", commitments_by_year=commitments)


def test_loader_requires_readable_artifacts(tmp_path):
    with pytest.raises(ProjectCostInputError, match="SOURCE_UNAVAILABLE"):
        load_project_cost_snapshot(tmp_path, tmp_path)


@pytest.fixture(scope="module")
def snapshot():
    fs, atlas = (os.getenv(item) for item in ("SB12_FS_ROOT", "SB12_ATLAS_PACKAGE"))
    if not fs or not atlas:
        pytest.skip("requires authorized local FS and Atlas fixtures")
    return load_project_cost_snapshot(Path(fs), Path(atlas))


def test_authorized_package_snapshot_and_workbook_bindings(snapshot):
    meta = snapshot.public_metadata()
    assert meta["package_id"] == snapshot.package_id
    assert meta["base_year"] == 2026
    assert meta["as_of_model"] == "2026-12-01"
    assert meta["effective_at"] == "2026-12-03"
    assert meta["review_state"] == "F1_SCOPE_APPROVED_MODEL_UNVERIFIED"
    assert all(len(entry["sha256"]) == 64 and "path" not in entry for entry in meta["source_files"])
    assert "assumptions" not in meta and "locator" not in json.dumps(meta)
    assert len(snapshot.case_ids) == 42
    result = run_project_finance(snapshot)
    assert result["case_id"] == snapshot.default_case_id
    assert result["package_id"] == snapshot.package_id
    metrics = result["metrics"]
    assert metrics["fnpv"]["status"] == "recalculated"
    assert metrics["firr"]["status"] == "recalculated"
    assert metrics["equity_irr"]["status"] == "recalculated"
    assert metrics["public_npv"]["status"] == "recalculated"
    assert metrics["fs_program_gap"]["status"] == "imported"
    assert metrics["funding_gap"]["status"] == "missing_input"
    assert metrics["enpv"]["status"] == "missing_input"
    assert metrics["identified_enpv"]["status"] == "recalculated"
    assert metrics["identified_bcr"]["status"] == "recalculated"
    assert result["assumptions"]["f1"]
    assert result["assumptions"]["model"]
    assert result["annual"][0]["year"] == result["base_year"]
    assert all(any(p["source_id"] == "atlas_workbook" for p in metrics[k]["evidence"])
               for k in ("fnpv", "firr", "dscr", "fs_program_gap"))
    assert any(item["check"] == "atlas_fs_technical" and item["status"] == "variant"
               for item in result["reconciliation"])
    assert any(item["check"] == "fnpv.workbook" and item["status"] == "matched"
               for item in result["reconciliation"])
    json.dumps(result)


def test_authorized_branch_capital_cargo_calendar_and_comparator(snapshot):
    shallow = run_project_finance(snapshot, case_id="12-S-B-rencana")
    deep = run_project_finance(snapshot, case_id="14-S-B-rencana")
    for result, phase_with_depth_cost, expected_depth in ((shallow, "PH3", -12), (deep, "PH2", -14)):
        assert result["phase2_depth_lws"] == expected_depth
        assert result["status"] == "partial"
        assert result["sensitivity"]["matched_schedule"]["fnpv"]["status"] == "imported"
        assert result["sensitivity"]["hold_phase3"]["fnpv"]["status"] == "imported"
        assert result["cargo_slices"]
        assets = result["capital_assets"]
        assert len({a["asset_id"] for a in assets}) == len(assets)
        assert {a["phase_id"] for a in assets if a["deepening_shift"]} == {phase_with_depth_cost}
        assert {a["phase_id"] for a in result["phases"]} == {"PH1", "PH2", "PH3"}
        assert all(a["metrics"]["phase_npv"]["status"] == "imported" for a in result["phases"])
        assert any(r["check"] == "phase_npv_sum" and r["status"] == "matched"
                   for r in result["reconciliation"])
        keys = {(row["year"], row["cargo_slice_id"], row["unit"]) for row in result["cargo_slices"]}
        assert len(keys) == len(result["cargo_slices"])
        paired = result["annual"]
        assert any(Decimal(row["project_idr"]) == Decimal(row["baseline_idr"]) for row in paired)
        for row in paired:
            delta = Decimal(row["project_idr"]) - Decimal(row["baseline_idr"])
            assert Decimal(row["delta_idr"]) == pytest.approx(delta, rel=Decimal("1e-9"), abs=Decimal("0.01"))
    shifted = lambda r: {a["asset_id"] for a in r["capital_assets"] if a["deepening_shift"]}
    assert shifted(shallow) == shifted(deep)
    assert shifted(shallow)


@pytest.mark.parametrize("discount", [6, 9, 12])
def test_authorized_cba_matches_workbook_after_units_and_preserves_full_gaps(snapshot, discount):
    result = run_project_finance(snapshot, cba_discount_percent=discount)
    checks = {row["check"]: row for row in result["reconciliation"]}
    for name in ("enpv", "bcr", "pv_biaya", "pv_manfaat"):
        assert checks[f"identified_economics.{name}.workbook"]["status"] == "matched"
    assert checks["public_npv.atlas_variant"]["status"] == "matched"
    assert checks["public_real_npv.atlas_series"]["status"] == "matched"
    assert checks["public_npv.annual_series"]["status"] == "matched"
    assert result["metrics"]["enpv"]["value"] is None
    assert result["fiscal"]["real_npv_9_percent_variant"]["unit"] == "IDR"


def test_all_published_cases_reconcile_finance_series(snapshot):
    for case_id in snapshot.case_ids:
        result = run_project_finance(snapshot, case_id=case_id)
        checks = {row["check"]: row for row in result["reconciliation"]}
        for name in ("fnpv", "firr", "public_npv"):
            assert checks[f"{name}.annual_series"]["status"] == "matched"
        if result["metrics"]["dscr"]["status"] != "not_applicable":
            assert checks["dscr.annual_series"]["status"] == "matched"


def test_real_source_override_is_guarded_and_snapshot_can_be_pinned(snapshot):
    case = snapshot.default_case_id
    result = run_project_finance(snapshot, case_id=case, overrides={"tariff": "100"})
    assert result["status"] == "partial"
    assert result["metrics"]["fnpv"]["value"] is None
    assert result["metrics"]["fnpv"]["reason_codes"] == ["OVERRIDE_MODEL_INPUTS_UNVERIFIED"]
    assert result["published_reference"]["case_id"] == case
    assert result["published_reference"]["metrics"]["fnpv"]["status"] == "imported"
    assert result["annual"] == []
    with pytest.raises(ProjectCostInputError, match="PACKAGE_ID_MISMATCH"):
        load_project_cost_snapshot(os.environ["SB12_FS_ROOT"], os.environ["SB12_ATLAS_PACKAGE"],
                                   expected_package_id="unmatched")
