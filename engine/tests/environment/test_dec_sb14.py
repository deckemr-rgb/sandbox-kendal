"""SB-14 checks using hand calculations and the synthetic SB-21 package."""

from dataclasses import replace
import json

import pytest

from engine.tests.activity.test_dec_sb21 import case, document, write_package
from kendal import activity
from kendal.environment.port import assess_port


def worlds(tmp_path, depth=-12):
    ctx = case(write_package(tmp_path), depth=depth)
    return ctx, activity.run(ctx), activity.run(replace(ctx, scenario=ctx.baseline))


def point(result, name, year=2035, phase=None):
    return next(row for row in result["metrics"]
                if (row["metric_id"], row.get("year"), row.get("phase_id")) == (name, year, phase))


def hand_worlds(ctx):
    def side(scenario, handling, maintenance, phase):
        def row(kind, value, unit, row_phase=None, **extra):
            return {
                "scenario_ref": scenario["scenario_version_id"], "site_id": ctx.geography_id,
                "year": 2035, "phase_id": row_phase, "activity_type": kind, "amount": value,
                "unit": unit, "source_ids": ["hand-activity"], "status": "computed",
                "allocation_ref": f"hand/{kind}/{unit}", **extra,
            }
        rows = [
            row("cargo_physical", handling, "TEU", "PH2", cargo_slice_id="hand/cargo"),
            row("maintenance_dredging_annualized", maintenance, "m3", phase, vertical_datum="LWS"),
            row("truck_trips", "0", "trip"),
            row("vessel_calls_equivalent", "0", "call"),
        ]
        return {"diagnostics": {"status": "computed", "activity_rows": rows,
                                "annual": {"2035": {"TEU": {"physical": handling}, "ton": {"physical": "0"}}},
                                "schedule": scenario["phase_schedule"]}}
    return side(ctx.scenario, "10", "5", "PH3"), side(ctx.baseline, "5", "5", None)


def factors():
    return {"factors": {
        "cargo_physical": {"TEU": {"value": "2", "unit": "tCO2e/TEU", "factor_id": "handling-v1",
                                   "source_ids": ["hand-factor"]}},
        "maintenance_dredging_annualized": {
            "m3": {"value": "4", "unit": "tCO2e/m3", "factor_id": "dredge-v1",
                   "source_ids": ["hand-factor"]}},
    }}


def test_hand_inventory_uses_paired_rows_and_keeps_missing_receptors(tmp_path):
    ctx, _, _ = worlds(tmp_path)
    ctx = replace(ctx, inputs=ctx.inputs | {"environment": factors()})
    modeled, baseline = hand_worlds(ctx)
    result = assess_port(ctx, modeled, baseline, {}, {})
    assert [point(result, f"emissions_{name}")["value"] for name in ("project", "baseline", "net")] == [
        "40", "30", "10"
    ]
    assert point(result, "emissions_net")["source_ids"] == ["hand-activity", "hand-factor"]
    assert point(result, "emissions_net", phase="PH3")["value"] is None
    assert point(result, "flood_exposure")["value"] is None
    assert point(result, "sedimentation")["value"] == "5"
    assert result["diagnostics"]["coverage"]["scenario"]["2035"]["known_emissions_tco2e"] == "40"
    assert result == assess_port(ctx, modeled, baseline, {}, {})
    json.dumps(result, allow_nan=False)


def test_no_fallback_or_silent_zero_for_missing_and_duplicate_activity(tmp_path):
    ctx, _, _ = worlds(tmp_path)
    ctx = replace(ctx, inputs=ctx.inputs | {"environment": factors()})
    modeled, baseline = hand_worlds(ctx)
    modeled["diagnostics"]["activity_rows"].append(modeled["diagnostics"]["activity_rows"][0])
    result = assess_port(ctx, modeled, baseline, {}, {})
    assert "DUPLICATE_ACTIVITY_REF" in point(result, "emissions_project")["reason_codes"]
    assert point(result, "emissions_net")["value"] is None
    assert point(result, "emissions_baseline")["value"] == "30"
    result = assess_port(ctx, {"ledger": modeled["diagnostics"]["activity_rows"],
                               "diagnostics": {"status": "failed"}}, baseline, {}, {})
    assert point(result, "emissions_project")["status"] == "failed"
    assert point(result, "dredging_volume")["value"] is None


def test_identical_ledgers_keep_zero_and_null(tmp_path):
    ctx, _, _ = worlds(tmp_path)
    ctx = replace(ctx, inputs=ctx.inputs | {"environment": factors()}, baseline=ctx.scenario)
    modeled, _ = hand_worlds(ctx)
    result = assess_port(ctx, modeled, modeled, {}, {})
    assert point(result, "emissions_net")["value"] == "0"
    assert point(result, "flood_exposure")["value"] is None


@pytest.mark.parametrize("depth, capital, residual", [(-12, "18", "10"), (-14, "8", "0")])
def test_sb21_depth_branch_and_routing_activity(tmp_path, depth, capital, residual):
    ctx, modeled, baseline = worlds(tmp_path, depth)
    result = assess_port(ctx, modeled, baseline, {}, {"case_id": f"program-{abs(depth)}"})
    assert point(result, "dredging_volume", 2033, "PH3")["value"] == str(int(capital) // 2)
    risk = result["diagnostics"]["risk"]
    phase = risk["dredging_by_phase"]["PH3"]
    assert (phase["capital_m3"], phase["residual_deepening_m3"], phase["vertical_datum"]) == (
        capital, residual, "LWS")
    assert risk["depth_lws_m"] == depth
    assert phase["activity_refs"]
    assert point(result, "emissions_net")["value"] is None
    assert point(result, "truck_trips")["value"] is None
    assert point(result, "cargo_route_tanjung_emas")["value"] is not None
    assert point(result, "cargo_unallocated")["geography_id"] == "unallocated"


def test_seeded_paired_sediment_and_financial_trace(tmp_path):
    ctx, _, _ = worlds(tmp_path)
    ctx = replace(ctx, inputs=ctx.inputs | {"environment": factors(), "risk": {
        "port_sediment_multiplier": {"lower": "0.5", "upper": "2", "source_ids": ["hand-stress"]},
        "port_sediment_sampling": {"draws": 16, "correlation_order": ["sediment_multiplier"],
                                  "correlation": [[1]], "distributions": {
                                      "sediment_multiplier": {"kind": "uniform", "lower": 0.5, "upper": 2}
                                  }},
    }})
    modeled, baseline = hand_worlds(ctx)
    baseline["diagnostics"]["activity_rows"][1]["amount"] = "3"
    financial = {"case_id": "12-S-B-rencana", "package_id": "hand-finance", "status": "partial",
                 "metrics": {"funding_gap": {"value": "30", "unit": "IDR", "basis": "nominal",
                                             "status": "recalculated", "evidence": [
                                                 {"source_id": "hand-finance", "path": "private path"}]}}}
    proposal = {"case_id": "program-12", "groups": {"environment": {"mitigation_cost": "60"}}}
    result = assess_port(ctx, modeled, baseline, financial, proposal)
    risk = result["diagnostics"]["risk"]
    stress = risk["sediment"]["annual"]["2035"]
    assert stress["high"] == {"scenario": "10", "baseline": "6", "delta": "4"}
    assert stress["low"] == {"scenario": "2.5", "baseline": "1.5", "delta": "1"}
    assert stress["monte_carlo"]["outcomes"]["delta_m3"]["valid_draws"] == 16
    assert risk["funding"]["gap"]["value"] == "30"
    assert risk["mitigation"]["cost_metric_ref"] == "public_mitigation_idr"
    assert risk["mitigation"]["status"] == "missing_input"
    assert "private path" not in json.dumps(result)
    assert risk == assess_port(ctx, modeled, baseline, financial, proposal)["diagnostics"]["risk"]
    other = replace(ctx, scenario=ctx.scenario | {"seed": ctx.scenario["seed"] + 1})
    assert stress["monte_carlo"] != assess_port(other, modeled, baseline, financial, proposal)[
        "diagnostics"]["risk"]["sediment"]["annual"]["2035"]["monte_carlo"]
    assert assess_port(ctx, modeled, baseline, financial | {"case_id": "14-S-B-rencana"}, proposal)[
        "diagnostics"]["risk"]["funding"]["gap"]["value"] is None


def polygon(x1=400000, y1=9240000, x2=400100, y2=9240100):
    return {"type": "Polygon", "coordinates": [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]]}


def spatial_context(ctx):
    snapshot = {"id": "fixture-revc", "geographyVersion": "fixture-geo", "manifestSha256": "b" * 64}
    evidence = {"snapshot_id": snapshot["id"], "source_ids": ["hand-map"], "period": "2026",
                "resolution_m": 10, "access": "local_only"}
    spatial = {"snapshot": snapshot, "layers": {"flood": evidence | {
        "horizontal_crs": "EPSG:32749", "features": [
            {"geometry": polygon(x2=400050)}, {"geometry": polygon(x1=400025, x2=400050)}],
        "coverage_complete": True}},
        "access": evidence | {"mode": "car", "origin_id": "hand-origin", "destination_id": "hand-gate",
                              "year": 2035, "scenario_ref": ctx.scenario["scenario_version_id"],
                              "baseline_ref": ctx.baseline["scenario_version_id"],
                              "comparison": {"method": "osm-dijkstra-car-v1",
                                             "before": {"status": "available", "minutes": 8, "distanceM": 1000},
                                             "after": {"status": "available", "minutes": 12, "distanceM": 1200}}}}
    return replace(ctx, snapshot=ctx.snapshot | {"geography_version": "fixture-geo",
                                               "revc_manifest_hash": "b" * 64},
                   inputs=ctx.inputs | {"environment": {"spatial": spatial}})


def geometry_patch():
    return {"feature_id": "hand-footprint", "phase_id": "PH3", "operation": "add", "start_year": 2035,
            "horizontal_crs": "EPSG:32749", "geometry": polygon(), "vertical_datum": "terrain-relative"}


def test_pinned_overlay_and_access_compare_using_valid_geometry(tmp_path):
    pytest.importorskip("shapely")
    pytest.importorskip("pyproj")
    ctx, modeled, baseline = worlds(tmp_path)
    ctx = spatial_context(ctx)
    proposal = {"patches": [geometry_patch()]}
    result = assess_port(ctx, modeled, baseline, {}, proposal)
    assert point(result, "flood_exposure")["value"] == "0.5"
    assert point(result, "flood_exposure", 2034)["value"] is None
    assert point(result, "access_time_delta")["value"] == "4"
    assert point(result, "access_distance_delta")["value"] == "200"
    assert point(result, "residual_coastal_risk", None)["value"] is None
    assert "coordinates" not in json.dumps(result)
    spatial = ctx.inputs["environment"]["spatial"]
    spatial["access"]["comparison"]["unrecognizedClosures"] = ["unknown"]
    assert point(assess_port(ctx, modeled, baseline, {}, proposal), "access_time_delta")["value"] is None
    spatial["snapshot"]["manifestSha256"] = "c" * 64
    assert point(assess_port(ctx, modeled, baseline, {}, proposal), "flood_exposure")["value"] is None


@pytest.mark.parametrize("change, reason", [
    ({"horizontal_crs": "EPSG:3857"}, "HORIZONTAL_CRS_UNSUPPORTED"),
    ({"vertical_datum": "LWS", "elevation_m": -14}, "VERTICAL_DATUM_INCOMPATIBLE"),
    ({"geometry": {"type": "Polygon", "coordinates": [
        [[400000, 9240000], [400100, 9240100], [400100, 9240000], [400000, 9240100],
         [400000, 9240000]]]}}, "GEOMETRY_INVALID"),
])
def test_geometry_failures_are_explicit(tmp_path, change, reason):
    pytest.importorskip("shapely")
    pytest.importorskip("pyproj")
    ctx, modeled, baseline = worlds(tmp_path)
    result = assess_port(spatial_context(ctx), modeled, baseline, {}, {"patches": [geometry_patch() | change]})
    assert point(result, "flood_exposure")["value"] is None
    assert reason in point(result, "flood_exposure")["reason_codes"]


def test_scope_and_restricted_rows_withhold_comparisons(tmp_path):
    ctx, _, _ = worlds(tmp_path)
    ctx = replace(ctx, inputs=ctx.inputs | {"environment": factors()})
    modeled, baseline = hand_worlds(ctx)
    wrong_case = assess_port(ctx, modeled, baseline, {}, {"case_id": "program-14"})
    assert point(wrong_case, "emissions_project")["value"] == "40"
    assert point(wrong_case, "emissions_net")["reason_codes"] == ["ACTIVITY_PROPOSAL_CASE_MISMATCH"]

    unpaired = replace(ctx, scenario=ctx.scenario | {"shocks": {"demand_multiplier": "2"}})
    output = assess_port(unpaired, modeled, baseline, {}, {})
    assert point(output, "emissions_net")["reason_codes"] == ["SHARED_ACTIVITY_SHOCK_UNPAIRED"]
    assert output["diagnostics"]["risk"]["sediment"]["annual"]["2035"]["high"] is None

    records = [*ctx.snapshot["source_records"], {"source_id": "restricted-hand", "access": "restricted"}]
    restricted = replace(ctx, snapshot=ctx.snapshot | {"source_records": records})
    modeled["diagnostics"]["activity_rows"][0]["source_ids"] = ["restricted-hand"]
    result = assess_port(restricted, modeled, baseline, {}, {})
    assert point(result, "emissions_project")["value"] is None
    assert "ACTIVITY_SOURCE_RESTRICTED" in point(result, "emissions_project")["reason_codes"]
    assert "restricted-hand" not in json.dumps(result)


def test_removal_preserves_existing_hazard_and_reduces_footprint_exposure(tmp_path):
    pytest.importorskip("shapely")
    pytest.importorskip("pyproj")
    ctx, modeled, baseline = worlds(tmp_path)
    ctx = spatial_context(ctx)
    spatial = ctx.inputs["environment"]["spatial"]
    layer = spatial["layers"]["flood"]
    existing = {key: layer[key] for key in ("snapshot_id", "source_ids", "period", "access", "horizontal_crs")}
    spatial["baseline_features"] = [existing | {"id": "hand-footprint", "geometry": polygon()}]
    # REV-C camelCase patch removes the linked object during its active phase.
    patch = {"featureId": "hand-footprint", "baseFeatureId": "hand-footprint", "operation": "remove",
             "phaseId": 3, "startYear": 2035, "endYear": None, "geometry": None}
    result = assess_port(ctx, modeled, baseline, {}, {"patches": [patch]})
    assert point(result, "flood_hazard_in_assessment_extent")["value"] == "0.5"
    assert point(result, "flood_exposure_baseline")["value"] == "0.5"
    assert point(result, "flood_exposure")["value"] == "0"
    assert point(result, "flood_exposure_delta")["value"] == "-0.5"
    assert point(result, "residual_coastal_risk", None)["value"] is None


@pytest.mark.parametrize(("sediment_case", "source_p50", "with_stress_bounds"), [
    ("none", 12, False), ("breakwater", 9, False), ("combined", 5, True),
])
def test_sb21_project_sediment_survives_missing_baseline(tmp_path, sediment_case, source_p50, with_stress_bounds):
    payload = document()
    payload["simulation"]["sediment"] = {
        stage: {"empirical_m3_per_year": {sediment_case: {
            "p10": source_p50 * scale - 2, "p50": source_p50 * scale, "p90": source_p50 * scale + 3,
        }}}
        for stage, scale in (("T2-12", 2), ("T3", 1))
    }
    ctx = case(write_package(tmp_path, payload), config={"sediment_case": sediment_case},
               shocks={"sediment_multiplier": 2})
    if with_stress_bounds:
        ctx = replace(ctx, inputs=ctx.inputs | {"risk": {
            "port_sediment_multiplier": {"lower": "0.5", "upper": "3", "source_ids": ["hand-stress"]},
            "port_sediment_sampling": {"draws": 16, "correlation_order": ["sediment_multiplier"],
                                      "correlation": [[1]], "distributions": {
                                          "sediment_multiplier": {"kind": "uniform", "lower": 0.5, "upper": 3}
                                      }},
        }})
    modeled = activity.run(ctx)
    baseline = activity.run(replace(ctx, scenario=ctx.baseline))
    result = assess_port(ctx, modeled, baseline, {}, {"case_id": "program-12"})
    years = result["diagnostics"]["risk"]["sediment"]["annual"]

    for year, phase, scale in (("2032", "PH2", 2), ("2035", "PH3", 1)):
        entry = years[year]
        only = entry["project_only"]
        p50 = source_p50 * scale * 2
        expected = {"p10": str(p50 - 4), "p50": str(p50), "p90": str(p50 + 6)}
        assert entry["status"] == "partial"
        assert only["phase_id"] == phase and only["model_case"] == sediment_case
        assert only["interval_kind"] == "fs_engineering_quantiles"
        assert only["annual_volume_range"] == expected
        assert only["source_ids"] == ["fs-tech"]
        assert only["activity_refs"] == [f"port/maintenance_dredge/{year}"]
        assert entry["reference"]["baseline"]["value"] is None
        assert entry["reference"]["delta"]["value"] is None
        assert entry["low"] is None and entry["high"] is None
        assert entry["monte_carlo"]["outcomes"] is None
        stress = only["stress"]
        if with_stress_bounds:
            assert stress["kind"] == "deterministic_scenario_endpoints"
            assert (stress["low"], stress["reference"], stress["high"]) == (str(p50 // 2), str(p50), str(p50 * 3))
        else:
            assert stress["kind"] == "fs_engineering_quantile_endpoints"
            assert (stress["low"], stress["reference"], stress["high"]) == tuple(expected.values())
    assert years["2028"]["project_only"]["annual_volume_range"] is None


def test_project_sediment_does_not_combine_ranges_or_emit_restricted_values(tmp_path):
    ctx, _, _ = worlds(tmp_path)
    modeled, baseline = hand_worlds(ctx)
    maintenance = modeled["diagnostics"]["activity_rows"][1]
    maintenance.update(annual_volume_range={"p10": "3", "p50": "5", "p90": "8"},
                       interval_kind="fs_engineering_quantiles", model_case="combined")
    records = [*ctx.snapshot["source_records"], {"source_id": "sediment-restricted", "access": "restricted"}]
    restricted = replace(ctx, snapshot=ctx.snapshot | {"source_records": records})
    maintenance["source_ids"] = ["sediment-restricted"]
    risk = assess_port(restricted, modeled, baseline, {}, {})["diagnostics"]
    year = risk["risk"]["sediment"]["annual"]["2035"]
    assert year["project_only"]["annual_volume_range"] is None
    assert year["project_only"]["stress"] is None
    assert not any(row["annual_volume_range"] for row in risk["inventory"]
                   if row.get("activity_type") == "maintenance_dredging_annualized")

    maintenance["source_ids"] = ["hand-activity"]
    modeled["diagnostics"]["activity_rows"].append(dict(maintenance, allocation_ref="hand/extra-sediment", phase_id="PH2"))
    year = assess_port(ctx, modeled, baseline, {}, {})["diagnostics"]["risk"]["sediment"]["annual"]["2035"]
    assert year["project_only"]["annual_volume_range"] is None
    assert "SEDIMENT_SINGLE_ANNUAL_PHASE_UNVERIFIED" in year["project_only"]["reason_codes"]


def test_paired_sediment_without_sampling_and_single_mitigation_booking(tmp_path):
    ctx, _, _ = worlds(tmp_path)
    ctx = replace(ctx, inputs=ctx.inputs | {"risk": {
        "port_sediment_multiplier": {"lower": "0.5", "upper": "2", "source_ids": ["hand-stress"]},
    }})
    modeled, baseline = hand_worlds(ctx)
    baseline["diagnostics"]["activity_rows"][1]["amount"] = "3"
    financial = {"case_id": "12-S-B-rencana", "metrics": {
        "public_mitigation_idr": {"value": "55", "unit": "IDR", "basis": "nominal",
                                 "status": "recalculated", "evidence": [{"source_id": "hand-finance"}]},
    }}
    proposal = {"case_id": "program-12", "groups": {"environment": {"mitigation_cost": "60"}}}
    result = assess_port(ctx, modeled, baseline, financial, proposal)
    risk = result["diagnostics"]["risk"]
    year = risk["sediment"]["annual"]["2035"]
    assert year["reference"]["delta"]["value"] == "2"
    assert year["monte_carlo"]["outcomes"] is None
    assert year["monte_carlo"]["reason_codes"] == ["DISTRIBUTIONS_MISSING"]
    assert risk["mitigation"]["value"] == "55"
    assert risk["mitigation"]["booking_owner"] == "finance"
    assert result["ledger"] == []
    assert all(point["unit"] != "IDR" for point in result["metrics"])


def proposal_mitigation():
    return {"case_id": "12-S-B-rencana", "metrics": {
        "mitigation_cost_idr": {
            "value": "100.25", "unit": "IDR", "basis": "nominal", "status": "illustrative",
            "evidence": [{"source_id": "proposal_mitigation", "path": "private/owner.xlsx",
                          "locator": "private/owner.xlsx", "note": "private memo"}],
        },
        "mitigation_cost_year": {"value": "2035", "unit": "tahun", "status": "illustrative"},
        "public_mitigation_idr": {"value": "44", "unit": "IDR", "basis": "nominal", "status": "imported"},
        "public_mitigation_year": {"value": "2032", "unit": "tahun", "status": "imported"},
    }}


@pytest.mark.parametrize("direct_source", [False, True])
def test_proposal_mitigation_pair_has_precedence_and_unallocated_payer(tmp_path, direct_source):
    ctx, modeled, baseline = worlds(tmp_path)
    financial = proposal_mitigation()
    cost = financial["metrics"]["mitigation_cost_idr"]
    year = financial["metrics"]["mitigation_cost_year"]
    year.update(basis="private/year.xlsx", reason_codes=["private/year.xlsx"])
    if direct_source:
        cost.pop("evidence")
        cost.update(source_id="proposal_mitigation", path="private/source.xlsx")
        year["source_id"] = "proposal_mitigation"
    proposed = {"case_id": "program-12", "groups": {"environment": {"mitigation_cost": "200"}}}
    result = assess_port(ctx, modeled, baseline, financial, proposed)
    mitigation = result["diagnostics"]["risk"]["mitigation"]
    assert mitigation["cost_metric_ref"] == "mitigation_cost_idr"
    assert mitigation["year_metric_ref"] == "mitigation_cost_year"
    assert mitigation["timing"]["metric_id"] == "mitigation_cost_year"
    assert mitigation["value"] == "100.25" and mitigation["timing"]["value"] == "2035"
    assert mitigation["basis"] == "nominal" and mitigation["status"] == "illustrative"
    assert mitigation["timing"]["basis"] == "calendar"
    assert mitigation["booking_owner"] == "finance"
    assert mitigation["payer_id"] is None and mitigation["payer_status"] == "unallocated"
    assert mitigation["evidence"] == mitigation["timing"]["evidence"] == [{"source_id": "proposal_mitigation"}]
    assert "private" not in json.dumps(result)
    assert not result["ledger"] and all(point["unit"] != "IDR" for point in result["metrics"])


@pytest.mark.parametrize("invalid", ["missing-year", "fractional-year", "wrong-basis",
                                     "restricted-year", "restricted-source", "mixed-evidence"])
def test_proposal_mitigation_pair_falls_back_atomically(tmp_path, invalid):
    ctx, modeled, baseline = worlds(tmp_path)
    financial = proposal_mitigation()
    cost, year = (financial["metrics"][name] for name in ("mitigation_cost_idr", "mitigation_cost_year"))
    if invalid == "missing-year":
        del financial["metrics"]["mitigation_cost_year"]
    elif invalid == "fractional-year":
        year["value"] = "2035.5"
    elif invalid == "wrong-basis":
        cost["basis"] = "real"
    elif invalid == "restricted-year":
        year["source_id"] = "proposal_mitigation"
        year["access"] = "restricted"
    elif invalid == "restricted-source":
        ctx = replace(ctx, snapshot=ctx.snapshot | {"source_records": [
            *ctx.snapshot["source_records"], {"source_id": "proposal_mitigation", "access": "restricted"},
        ]})
    else:
        cost["evidence"].append({"source_id": "owner-mixed", "access": "prohibited", "path": "private.csv"})
    financial["metrics"]["public_mitigation_idr"]["evidence"] = [
        {"source_id": "legacy-finance", "locator": "private/legacy.xlsx"},
    ]
    result = assess_port(ctx, modeled, baseline, financial, {"case_id": "program-12"})
    mitigation = result["diagnostics"]["risk"]["mitigation"]
    assert mitigation["cost_metric_ref"] == "public_mitigation_idr"
    assert mitigation["year_metric_ref"] == "public_mitigation_year"
    assert mitigation["value"] == "44" and mitigation["timing"]["value"] == "2032"
    assert mitigation["evidence"] == [{"source_id": "legacy-finance"}]
    assert "private" not in json.dumps(result) and "owner-mixed" not in json.dumps(result)
