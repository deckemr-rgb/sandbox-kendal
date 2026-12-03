"""December port package contract tests. The in-memory numbers are hand fixtures."""
from collections import defaultdict
from copy import deepcopy
from dataclasses import replace
from decimal import Decimal
from pathlib import Path
import hashlib
import json
import os

import pytest

from kendal import activity, forecast
from kendal.contract import Context, fixture, validate_ledger


def cargo(pool=200, captured=100):
    return {
        "cargo_id": "test/catchment", "pool_teu": pool, "kendal_teu_potential": captured,
        "no_project_to_tanjung_emas_teu": 80, "no_project_to_batang_teu": 30,
        "kendal_teu_allocated": captured, "allocated_alternative_tanjung_emas_teu": 20,
        "allocated_alternative_batang_teu": 20,
    }


def document():
    def row(year):
        phase2, phase3 = (0, 0) if year < 2032 else (60, 40) if year >= 2035 else (70, 0)
        return {
            "year": year, "activation_tonnes": 0, "activation_cargo": [], "activation_calls": 0,
            "terminal_calls_equivalent": 0 if year < 2032 else 2,
            "teu_potential": 100, "teu_capacity": 0 if year < 2032 else 120 if year >= 2035 else 80,
            "teu_total": phase2 + phase3, "teu_t2": phase2, "teu_t3": phase3,
            "teu_pools": [cargo(captured=phase2 + phase3)] if year >= 2032 else [],
        }

    t3 = {"utilization_trigger_year": 2032, "construction": [2033, 2034], "first_operation": 2035}
    depth_inputs = {"t2_effective_teu": 80, "t3_effective_teu": 120,
                    "t3_timing_by_market": {"base": t3}}
    return {
        "financial_inputs": {
            "t1_construction_years": [2028], "t1_operation": 2029, "t1_max_tonnes_year": 10,
            "t2_construction_years": [2030, 2031], "t2_operation": 2032,
            "depth_paths": {"12": depth_inputs, "14": depth_inputs | {"t2_effective_teu": 90}},
        },
        "annual": {f"{depth}-base": [row(year) for year in range(2028, 2037)] for depth in (12, 14)},
        "simulation": {"in_situ_m3": {
            key: {"p10": qty, "p50": qty, "p90": qty * 2}
            for key, qty in {"T1": 10, "T2-12": 20, "T2-14": 30, "T3-after-12": 18,
                             "T3-after-14": 8}.items()
        }, "sediment": {}},
    }


def write_package(tmp_path, payload=None):
    path = tmp_path / "technical.json"
    path.write_text(json.dumps(document() if payload is None else payload), encoding="utf-8")
    return activity.load_port_package(path, source_id="fs-tech", model_as_of="2026-12-01")


def case(package, *, depth=-12, market="base", phase_count=3, year=2036, shocks=None, config=None):
    demo = fixture("demo")
    scenario = demo["scenarios"][4] | {
        "phase_schedule": activity.port_schedule(package, depth, market, phase_count),
        "option_depth_lws_m": depth if phase_count >= 2 else None,
        "start_year": 2028, "end_year": year, "shocks": shocks or {},
    }
    baseline = scenario | {"scenario_version_id": "sb21-base@1", "phase_schedule": [],
                           "option_depth_lws_m": None}
    snapshot = demo["snapshot"] | {"license_scope": "public"}
    return Context(demo["project"], scenario, baseline, snapshot,
                   {"activity": {"port_package": package, "market_case": market,
                                 "comparison_depth_lws_m": depth, **(config or {})}})


def values(result, metric, year):
    return next(row["value"] for row in result["metrics"]
                if (row["metric_id"], row.get("year")) == (metric, year)
                and "phase_id" not in row)


def data_by_slice(rows):
    groups = defaultdict(Decimal)
    for row in rows:
        groups[(row["cargo_slice_id"], row["unit"])] += Decimal(row["quantity"])
    return dict(groups)


def test_import_uses_same_cargo_slices_in_baseline_and_program(tmp_path):
    context = case(write_package(tmp_path))
    result = activity.run(context)
    baseline = activity.run(replace(context, scenario=context.baseline))
    year = 2035
    project_rows = [r for r in result["ledger"] if r["year"] == year and r["unit"] == "TEU"]
    baseline_rows = [r for r in baseline["ledger"] if r["year"] == year and r["unit"] == "TEU"]
    assert data_by_slice(project_rows) == data_by_slice(baseline_rows)
    assert activity.run(context) == result
    assert sum(data_by_slice(project_rows).values()) == 200
    physical = [row for row in project_rows if row["channel_id"] == "physical"]
    assert sum(Decimal(row["quantity"]) for row in physical if row["phase_id"] == "PH2") == 60
    assert sum(Decimal(row["quantity"]) for row in physical if row["phase_id"] == "PH3") == 40
    assert values(result, "throughput", year) == "100"
    assert values(baseline, "throughput", year) == "0"
    assert result["diagnostics"]["annual"][str(year)]["TEU"]["market_demand"] == "200"
    assert any(row["channel_id"] == "unallocated" for row in project_rows)
    assert all(row["channel_id"] != "unallocated" or "phase_id" not in row for row in project_rows)
    validate_ledger(result["ledger"])


def test_shock_caps_terminal_and_preserves_identity(tmp_path):
    context = case(write_package(tmp_path), shocks={"demand_multiplier": 2})
    result = activity.run(context)
    baseline = activity.run(replace(context, scenario=context.baseline))
    assert values(result, "throughput", 2035) == "120"
    assert data_by_slice(result["ledger"]) == data_by_slice(baseline["ledger"])
    assert result["diagnostics"]["ph3_trigger"]["status"] == "computed"
    assert result["diagnostics"]["ph3_trigger"]["source_trigger_year"] == 2032


def test_depth_only_counts_residual_deepening_on_shallower_branch(tmp_path):
    assets = {"PH1": "test-dredge-1", "PH2": "test-dredge-2", "PH3": "test-dredge-3"}
    package = write_package(tmp_path)
    for depth, full, residual in ((-12, Decimal(18), Decimal(10)), (-14, Decimal(8), Decimal(0))):
        context = case(package, depth=depth, config={"dredging_asset_ids": assets})
        context = replace(context, project=context.project | {"asset_ids": list(assets.values())})
        result = activity.run(context)
        rows = [row for row in result["diagnostics"]["activity_rows"]
                if row["activity_type"] == "capital_dredging" and row["phase_id"] == "PH3"]
        assert {row["asset_id"] for row in rows} == {"test-dredge-3"}
        assert sum(Decimal(row["amount"]) for row in rows) == full
        assert sum(Decimal(row["components"]["residual_deepening_m3"]) for row in rows) == residual
        assert all(row["vertical_datum"] == "LWS" for row in rows)


def test_program_truncation_delay_and_asset_life_are_explicit(tmp_path):
    context = case(write_package(tmp_path), year=2040, shocks={"operation_delay_years": 1},
                   config={"asset_life_years": {"PH2": 2, "PH3": 2}})
    result = activity.run(context)
    assert values(result, "throughput", 2032) == "0"
    assert values(result, "throughput", 2033) == "70"
    assert values(result, "throughput", 2035) == "0"
    assert values(result, "throughput", 2038) == "0"
    assert result["diagnostics"]["annual"]["2038"]["TEU"]["market_demand"] is None
    assert "OUTSIDE_SOURCE_HORIZON" in result["diagnostics"]["annual"]["2038"]["TEU"]["reason_codes"]
    assert result["diagnostics"]["horizons"][0]["covered_years"] == 5


def test_no_ph3_in_source_is_an_explicit_unscheduled_gate(tmp_path):
    payload = document()
    depth = payload["financial_inputs"]["depth_paths"]["12"]
    depth["t3_timing_by_market"]["base"] = {"utilization_trigger_year": None,
                                          "construction": [], "first_operation": None}
    for row in payload["annual"]["12-base"]:
        if row["teu_t3"]:
            row.update(teu_t2=70, teu_total=70, teu_t3=0, teu_capacity=80, teu_pools=[cargo(captured=70)])
    context = case(write_package(tmp_path, payload))
    assert [p["phase_id"] for p in context.scenario["phase_schedule"]] == ["PH1", "PH2"]
    assert activity.run(context)["diagnostics"]["ph3_trigger"]["source_trigger_year"] is None


def test_inputs_reject_wrong_digest_and_invalid_annual_partition(tmp_path):
    path = tmp_path / "technical.json"
    path.write_text(json.dumps(document()), encoding="utf-8")
    with pytest.raises(ValueError, match="PORT_PACKAGE_HASH_MISMATCH"):
        activity.load_port_package(path, source_id="fs-tech", model_as_of="2026-12-01",
                                   expected_sha256="0" * 64)
    payload = document()
    payload["annual"]["12-base"][-1]["teu_t3"] = 500
    context = case(write_package(tmp_path, payload))
    assert activity.run(context)["diagnostics"]["reason_codes"] == ["PORT_TEU_PHASE_BALANCE"]


def test_real_history_holds_out_late_and_foreign_facility():
    demo = fixture("demo")
    records = [{"year": year, "release_date": release, "target": value, "unit": "ton",
                "geography_id": "33.74", "evidence_class": "primary", "source_id": "bps-test",
                "facility_id": facility, "measure_id": "port_cargo"}
               for year, release, value, facility in [
                   (2023, "2024-11-10", 90, "tanjung-emas"),
                   (2024, "2025-12-01", 100, "tanjung-emas"),
                   (2024, "2025-06-01", 7000, "other-terminal"),
                   (2025, "2026-12-02", 6000, "tanjung-emas"),
               ]]
    scenario = demo["scenarios"][4] | {"start_year": 2027}
    snapshot = demo["snapshot"] | {"license_scope": "public", "publication_cutoff": "2026-11-30"}
    scope = {"geography_id": "33.74", "facility_id": "tanjung-emas", "measure_id": "port_cargo"}
    context = Context(demo["project"], scenario, demo["scenarios"][0], snapshot,
                      {"forecast": {"history": records, "series_scope": {"ton": scope}}})
    result = forecast.run(context)["diagnostics"]
    series = result["series"]["ton"]
    assert series["model_card"]["observations"] == 2
    assert series["model_card"]["selected_model"] == "naive"
    assert series["model_card"]["fallback_reason"] == "INSUFFICIENT_OBSERVATIONS"
    assert series["model_card"]["audit"]["post_cutoff_vintages"] == 1
    assert series["annual"]["2027"]["value"] == "100"
    assert result["series"]["TEU"]["annual"]["2027"]["value"] is None


@pytest.mark.skipif(not os.environ.get("SB21_REAL_ATLAS"), reason="local evidence paths are opt-in")
def test_local_port_package_reconciles_with_fs_release():
    fs_path = Path(os.environ["SB21_REAL_FS"])
    archive = Path(os.environ["SB21_REAL_ATLAS"])
    fs_raw, archive_raw = (json.loads(path.read_bytes()) for path in (fs_path, archive))
    for key in ("annual", "financial_inputs", "capacity"):
        if fs_raw[key] != archive_raw[key]:
            pytest.fail(f"Source variants differ in {key}", pytrace=False)
    for name in ("T1", "T2-12", "T2-14", "T3-after-12", "T3-after-14"):
        if fs_raw["simulation"]["in_situ_m3"][name]["p50"] != archive_raw["simulation"]["in_situ_m3"][name]["p50"]:
            pytest.fail("Dredging median differs between variants", pytrace=False)
    package = activity.load_port_package(archive, source_id="fs-tech", model_as_of="2026-12-01",
                                          expected_sha256=hashlib.sha256(archive.read_bytes()).hexdigest())
    for branch, annual_rows in archive_raw["annual"].items():
        depth_key, market = branch.split("-", 1)
        depth = -int(depth_key)
        context = case(package, depth=depth, market=market, year=annual_rows[-1]["year"],
                       config={"sediment_case": "combined"})
        context = replace(context, scenario=context.scenario | {"start_year": annual_rows[0]["year"]})
        actual = activity.run(context)
        if not actual["ledger"] or actual["diagnostics"]["status"] in ("failed", "missing_input"):
            pytest.fail(f"Activity import failed for branch {branch}: {actual['diagnostics']['reason_codes']}",
                        pytrace=False)
        for annual in annual_rows:
            year = annual["year"]
            if values(actual, "throughput", year) != str(annual["teu_total"]):
                pytest.fail(f"Archive throughput mismatch for branch {branch}", pytrace=False)
            if values(actual, "throughput_bulk", year) != str(annual["activation_tonnes"]):
                pytest.fail(f"Archive activation mismatch for branch {branch}", pytrace=False)
            handled = actual["diagnostics"]["annual"][str(year)]["TEU"]["handled_by_phase"]
            if handled != {"PH2": str(annual["teu_t2"]), "PH3": str(annual["teu_t3"])}:
                pytest.fail(f"Archive phase partition mismatch for branch {branch}", pytrace=False)



def test_unbalanced_route_is_withheld_in_both_worlds(tmp_path):
    payload = document()
    for depth in ("12", "14"):
        cargo_row = payload["annual"][depth + "-base"][-1]["teu_pools"][0]
        cargo_row.update(pool_teu=130, allocated_alternative_tanjung_emas_teu=60)
    context = case(write_package(tmp_path, payload))
    project = activity.run(context)
    reference = activity.run(replace(context, scenario=context.baseline))
    for result in (project, reference):
        rows = [row for row in result["ledger"] if row["year"] == 2036 and row["unit"] == "TEU"]
        assert {r["channel_id"] for r in rows} <= {"physical", "unallocated"}
        assert sum(data_by_slice(rows).values()) == 130
        assert "PORT_ROUTE_BALANCE_UNVERIFIED" in result["diagnostics"]["reason_codes"]
    assert values(project, "throughput", 2036) == "100"


def test_loaded_package_cannot_change_without_new_digest(tmp_path):
    package = write_package(tmp_path)
    package["annual"]["12-base"][-1]["teu_capacity"] = 1
    result = activity.run(case(package))
    assert result["diagnostics"]["reason_codes"] == ["PORT_NORMALIZED_HASH_MISMATCH"]


def test_truck_conversion_and_ship_calls_are_separate_rows(tmp_path):
    context = case(write_package(tmp_path), config={"truck_factors": {
        "TEU": {"road_share": "0.8", "units_per_loaded_trip": 2,
                "empty_trips_per_loaded": "0.25", "source_id": "truck-test"},
    }})
    result = activity.run(context)["diagnostics"]
    truck, = [row for row in result["activity_rows"] if row["year"] == 2035
              and row["activity_type"] == "truck_trips" and row["cargo_unit"] == "TEU"]
    assert truck["amount"] == "50"
    assert truck["source_ids"] == ["fs-tech", "truck-test"]
    ship, = [row for row in result["activity_rows"] if row["year"] == 2035
             and row["activity_type"] == "vessel_calls_equivalent" and row["cargo_unit"] == "TEU"]
    assert ship["amount"] == "2"


def test_bps_appendix_reader_uses_facility_total_and_publication(tmp_path):
    extract = tmp_path / "appendix.txt"
    extract.write_text("99 Other 9 6 8 3\nTanjung Emas 1.500 350 5.000 100\n", encoding="utf-8")
    result = forecast.load_bps_tanjung_emas(extract, edition_year=2025)
    assert result["record"]["target"] == 6950
    assert result["record"]["release_date"] == "2026-11-27"
    assert result["record"]["facility_id"] == "tanjung-emas"
    assert result["record"]["unit"] == "ton"
    assert result["source"]["extract_sha256"] == hashlib.sha256(extract.read_bytes()).hexdigest()
    extract.write_text("Tanjung Emas 7 6 8 3\nTanjung Emas 6 6 8 3\n", encoding="utf-8")
    with pytest.raises(ValueError, match="BPS_FACILITY_TOTAL_NOT_UNIQUE"):
        forecast.load_bps_tanjung_emas(extract, edition_year=2025)


@pytest.mark.skipif(not os.environ.get("SB21_REAL_BPS"), reason="local evidence paths are opt-in")
def test_local_bps_vintages_calibrate_only_the_named_tonnage_comparator():
    bps_root = Path(os.environ["SB21_REAL_BPS"])
    loaded = [forecast.load_bps_tanjung_emas(bps_root / f"STL_{year}_TanjungEmas.txt", edition_year=year)
              for year in (2024, 2025)]
    if [item["record"]["target"] for item in loaded] != [14303886, 16013631]:
        pytest.fail("Public BPS annex column totals did not match", pytrace=False)
    demo = fixture("demo")
    snapshot = demo["snapshot"] | {"publication_cutoff": "2026-11-30", "license_scope": "public"}
    context = Context(demo["project"], demo["scenarios"][0] | {"start_year": 2027},
                      demo["scenarios"][0], snapshot,
                      {"forecast": {"history": [r["record"] for r in loaded],
                                    "series_scope": {"ton": forecast.TANJUNG_EMAS_CARGO_SCOPE}}})
    result = forecast.run(context)["diagnostics"]["series"]
    assert result["ton"]["model_card"]["selected_model"] == "naive"
    assert result["ton"]["model_card"]["scores"]["ridge"]["folds"] == 0
    assert result["TEU"]["annual"]["2027"]["value"] is None


def test_maintenance_uses_one_active_stage_and_labels_its_range(tmp_path):
    payload = document()
    payload["simulation"]["sediment"] = {"T3": {"empirical_m3_per_year": {
        "combined": {"p10": 3, "p50": 5, "p90": 8},
    }}}
    context = case(write_package(tmp_path, payload), config={"sediment_case": "combined"},
                   shocks={"sediment_multiplier": 2})
    result = activity.run(context)["diagnostics"]
    row, = [r for r in result["activity_rows"] if r["year"] == 2035
            and r["activity_type"] == "maintenance_dredging_annualized"]
    assert row["phase_id"] == "PH3"
    assert row["amount"] == "10"
    assert row["annual_volume_range"] == {"p10": "6", "p50": "10", "p90": "16"}


def test_case_envelope_remains_separate_from_quantiles_and_shocks(tmp_path):
    payload = document()
    for market, volume in (("low", 50), ("high", 120)):
        base = payload["annual"]["12-base"]
        variant = deepcopy(base)
        for row in variant:
            if row["year"] >= 2035:
                row.update(teu_t2=60 if volume >= 60 else volume,
                           teu_t3=max(0, volume - 60), teu_total=volume,
                           teu_pools=[cargo(captured=volume)])
        payload["annual"]["12-" + market] = variant
        payload["financial_inputs"]["depth_paths"]["12"]["t3_timing_by_market"][market] = (
            payload["financial_inputs"]["depth_paths"]["12"]["t3_timing_by_market"]["base"]
        )
    result = activity.run(case(write_package(tmp_path, payload), shocks={"demand_multiplier": "0.5"}))
    assert values(result, "throughput", 2035) == "50"
    envelope = result["diagnostics"]["annual"]["2035"]["source_scenario_range"]
    assert envelope["kind"] == "fs_market_cases"
    assert envelope["throughput_teu"] == {"low": "50", "base": "100", "high": "120"}


def test_capacity_override_respects_delay_ramp_and_zero_bulk(tmp_path):
    payload = document()
    for rows in payload["annual"].values():
        for row in rows:
            if row["year"] >= 2029:
                row.update(activation_tonnes=8, activation_cargo=[{"cargo_id": "test/bulk", "tonnes": 8}])
            if row["year"] == 2032:
                row.update(teu_capacity=40, teu_t2=35, teu_total=35, teu_pools=[cargo(captured=35)])
    context = case(write_package(tmp_path, payload), shocks={"operation_delay_years": 1},
                   config={"capacity_overrides": {"PH1": 0, "PH2": "40"}})
    result = activity.run(context)
    assert values(result, "throughput_bulk", 2030) == "0"
    assert values(result, "throughput", 2032) == "0"
    assert values(result, "capacity", 2033) == "20"
    assert values(result, "throughput", 2033) == "20"
    assert values(result, "market_demand", 2033) == "200"
    assert not any(row["channel_id"] == "physical" and row["unit"] == "ton" for row in result["ledger"])
    annual = result["diagnostics"]["annual"]
    assert annual["2033"]["capacity_evidence"]["base_by_phase"] == {"PH1": "10", "PH2": "40", "PH3": "0"}
    assert annual["2033"]["capacity_evidence"]["effective_by_phase"] == {"PH1": "0", "PH2": "20", "PH3": "0"}
    assert annual["2028"]["capacity_evidence"]["scope"] == "base"
    assert annual["2033"]["capacity_evidence"]["scope"] == "override"
    assert "CAPACITY_OVERRIDE_ZERO" in annual["2033"]["capacity_evidence"]["reason_codes"]
    assert "CAPACITY_OVERRIDE_REDUCED" in annual["2033"]["capacity_evidence"]["reason_codes"]


@pytest.mark.parametrize("limit, expected", [(0, "0"), (50, "50")])
def test_phase3_override_limits_the_whole_terminal_and_conserves_cargo(tmp_path, limit, expected):
    payload = document()
    for rows in payload["annual"].values():
        for row in rows:
            if row["year"] >= 2035:
                row["teu_pools"] = [cargo(captured=75), cargo(pool=160, captured=25) | {
                    "cargo_id": "test/other-catchment",
                }]
    context = case(write_package(tmp_path, payload), config={"capacity_overrides": {"PH3": limit}})
    result = activity.run(context)
    baseline = activity.run(replace(context, scenario=context.baseline))
    year = 2035
    assert values(result, "capacity", 2034) == "80"
    assert values(result, "capacity", year) == expected
    assert values(result, "throughput", year) == expected
    assert values(result, "market_demand", year) == "360"
    assert result["diagnostics"]["annual"][str(year)]["TEU"]["handled_by_phase"]["PH3"] == "0"
    assert data_by_slice(result["ledger"]) == data_by_slice(baseline["ledger"])
    physical = [row for row in result["ledger"] if row["year"] == year and row["channel_id"] == "physical"]
    assert sorted(Decimal(row["quantity"]) for row in physical) == (
        [Decimal("12.5"), Decimal("37.5")] if limit else []
    )
    validate_ledger(result["ledger"])


def test_higher_nameplate_does_not_create_terminal_demand(tmp_path):
    context = case(write_package(tmp_path), config={"capacity_overrides": {"PH2": 100, "PH3": 180}})
    result = activity.run(context)
    assert values(result, "capacity", 2035) == "180"
    assert values(result, "throughput", 2035) == "100"
    assert result["diagnostics"]["annual"]["2035"]["TEU"]["handled_by_phase"] == {"PH2": "60", "PH3": "40"}
    assert result["diagnostics"]["capacity_overrides"]["scope"] == "override"
    assert result["diagnostics"]["capacity_overrides"]["base_nameplate"]["PH3"] == "120"


def test_phase2_only_override_does_not_increase_phase3_ramp_capacity(tmp_path):
    context = case(write_package(tmp_path), config={"capacity_overrides": {"PH2": 40}})
    result = activity.run(context)
    assert values(result, "capacity", 2035) == "80"
    assert result["diagnostics"]["annual"]["2035"]["TEU"]["capacity_by_phase"] == {"PH2": "40", "PH3": "40"}


def test_phase3_override_preserves_unfinished_ramp(tmp_path):
    payload = document()
    for rows in payload["annual"].values():
        row = next(row for row in rows if row["year"] == 2035)
        row.update(teu_capacity=100, teu_total=80, teu_t3=20, teu_pools=[cargo(captured=80)])
    context = case(write_package(tmp_path, payload), config={"capacity_overrides": {"PH3": 100}})
    result = activity.run(context)
    assert values(result, "capacity", 2035) == "90"
    assert values(result, "throughput", 2035) == "80"
    assert result["diagnostics"]["annual"]["2035"]["TEU"]["capacity_by_phase"] == {"PH2": "80", "PH3": "10"}


@pytest.mark.parametrize("overrides", [{"PH2": -1}, {"PH3": True}, {"PH4": 20}, {"PH1": None},
                                       {"PH2": "NaN"}, {"PH1": "bad"}, []])
def test_invalid_capacity_override_is_rejected(tmp_path, overrides):
    context = case(write_package(tmp_path), config={"capacity_overrides": overrides})
    assert activity.run(context)["diagnostics"]["reason_codes"] == ["INVALID_PORT_CAPACITY_OVERRIDES"]
