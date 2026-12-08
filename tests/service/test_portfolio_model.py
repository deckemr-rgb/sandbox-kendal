from copy import deepcopy
from decimal import Decimal

import pytest

from kendal.contract import CONTRACTS, read_json
from service.port_calibration import port_calibration
from service.portfolio_model import calculate


BASE = {"year": 2025, "baseline": "1000"}
SITE = {"area_id": "33.24.01"}
COMMON = {"start_year": 2025, "end_year": 2025, "location": SITE, "source": "Fixture sintetis"}
SERVICE = {"id": "logistik", "unit": "unit/tahun", "existing_capacity": 10,
           "demand": 14, "reference_served": 10, "priority": 1, "va_per_extra_unit": 1}
A = {**COMMON, "id": "A", "name": "Penggilingan", "kind": "Jenis baru", "sector": "C",
     "output_before": 0, "output_after": 30, "inputs_before": 0, "inputs_after": 18,
     "local_purchases": 10, "supplier_va_share": ".4", "local_wages": 5, "service": SERVICE}
B = {**COMMON, "id": "B", "name": "Distribusi", "kind": "Angkutan", "sector": "H",
     "output_before": 0, "output_after": 0, "inputs_before": 0, "inputs_after": 0,
     "service": {**SERVICE, "demand": 6, "reference_served": 0, "priority": 2, "va_per_extra_unit": "1.5"}}
S = {**COMMON, "id": "S", "name": "Gudang bersama", "service_id": "logistik", "unit": "unit/tahun",
     "added_capacity": 8, "selected": True, "external_output": 2, "external_inputs": 0,
     "external_source": "Penjualan tambahan ke pembeli akhir di luar proyek A dan B."}


def annual(projects, facilities=(), snapshot=BASE):
    return calculate(snapshot, list(projects), list(facilities))["annual"][-1]


def test_full_rebuild_golden_and_shared_economics():
    empty, a, s, both, final = [annual(p, f) for p, f in
                                [([], []), ([A], []), ([], [S]), ([A], [S]), ([A, B], [S])]]
    assert [r["scenario"] for r in [empty, a, s, both, final]] == ["1000", "1016", "1002", "1022", "1028"]
    assert a["supplier_va"] == "4" and a["local_wages"] == "5" and a["leakage"] == "8"
    assert a["household_va"] is None
    assert both["capacity"][0]["remaining"] == "4"
    assert final["capacity"][0]["unmet"] == "2"
    assert final["facility_va"] == "2" and final["delta"] == "28"
    assert both["interaction_va"] == both["capacity_enabled_va"] == "4"
    # Standalone B could use all six units. Jointly, A's entitlement leaves four.
    assert (final["capacity_enabled_va"], final["contention_va"], final["interaction_va"]) == ("10", "-9", "1")
    assert final["recommendations"][0]["beneficiary_allocations"] == {"A": "4", "B": "4"}
    assert len([r for r in final["ledger"] if r["mechanism"] == "facility_va"]) == 1
    assert final == annual([deepcopy(B), deepcopy(A)], [S])
    assert both == annual([A], [S])


def test_physical_output_and_household_round_reconcile():
    project = {**A, "activity_before": 1, "activity_after": 3, "activity_unit": "kunjungan",
               "household_spend_share": ".8", "household_local_share": ".75", "household_va_share": ".4",
               "allocations": {"workers": {"33.24.01": ".25"}, "supplier": {"33.24.02": 1}}}
    row = annual([project])
    assert row["household_va"] == "1.2" and row["delta"] == "17.2"
    assert row["leakage"] == "9"
    events = {r["mechanism"]: r for r in row["ledger"]}
    assert events["activity"]["delta"] == "2" and events["activity"]["unit"] == "kunjungan"
    assert events["local_wages"]["allocation"] == {"33.24.01": "1.25", "unallocated": "3.75"}
    assert events["supplier_va"]["allocation"] == {"33.24.02": "4", "unallocated": "0"}
    assert sum(Decimal(r["delta"]) for r in events.values() if r["contribution"]) == Decimal(row["delta"])


def test_sector_orders_household_basket_and_leakage_locations():
    project = {k: v for k, v in A.items() if k != "supplier_va_share"}
    project.update(supplier_orders=[{"sector": "A", "local_purchases": 4, "va_share": ".25"},
                                    {"sector": "G", "local_purchases": 6, "va_share": ".5"}],
                   household_spend_share=".8", household_basket=[
                       {"name": "Pangan", "sector": "A", "spending_share": ".75", "local_share": "1", "va_share": ".4"},
                       {"name": "Jasa", "sector": "G", "spending_share": ".25", "local_share": ".5", "va_share": ".2"}])
    row = annual([project])
    assert row["supplier_va"] == "4" and row["household_va"] == "1.3"
    assert row["leakage"] == "8.5" and row["va_by_sector"] == {"A": "2.2", "C": "12", "G": "3.1"}
    assert row["scenario"] == "1017.3"
    external = [r for r in row["ledger"] if r["mechanism"].endswith("_leakage")]
    assert all(r["allocation"] == {"external": r["delta"]} for r in external)
    with pytest.raises(ValueError, match="Jumlah pesanan"):
        annual([{**project, "local_purchases": 11}])


def test_calendar_snapshot_policy_and_construction_cost():
    candidate = {**S, "start_year": 2027, "end_year": 2028,
                 "construction": [{"year": 2026, "capex": 12, "local_share": ".5", "va_share": ".25"}]}
    projects = [{**A, "end_year": 2028}]
    rows = calculate({**BASE, "baseline_policy": "constant_real"}, projects, [candidate])["annual"]
    assert [(r["year"], r["delta"]) for r in rows] == [(2025, "16"), (2026, "17.5"), (2027, "22"), (2028, "22")]
    assert [r["construction_va"] for r in rows] == ["0", "1.5", "0", "0"]
    assert [r["scenario"] for r in rows] == ["1016", "1017.5", "1022", "1022"]
    future = annual(projects, [candidate])
    assert future["scenario"] is None and future["delta"] == "22"


def test_options_deferred_and_capacity_with_simultaneous_equal_priority():
    f = {**S, "selected": False}
    f2 = {**f, "name": "Modul kecil", "id": "T", "added_capacity": 2}
    row = annual([A], [f, f2])
    assert row["scenario"] == "1016" and row["capacity"][0]["unmet"] == "4"
    assert [(r["facility_id"], r["covered"]) for r in row["recommendations"]] == [("S", "4"), ("T", "2")]
    b_equal = {**B, "service": {**B["service"], "priority": 1}}
    equal = annual([A, b_equal])
    assert [r["served"] for r in equal["capacity"][0]["allocations"]] == ["7", "3"]
    assert equal == annual([b_equal, A])
    assert equal["recommendations"][0]["covered"] == "10"


def test_missing_data_zero_and_unit_price():
    missing = {**COMMON, "id": "R", "name": "Ruang baca", "kind": "Perpustakaan", "activity_before": 0,
               "activity_after": 100, "activity_unit": "kunjungan"}
    row = annual([missing])
    assert row["direct_va"] is None and row["delta"] is None and row["scenario"] is None
    assert row["ledger"][0]["delta"] == "100" and row["gaps"]
    priced = {**missing, "unit_price": ".02", "inputs_before": 0, "inputs_after": 1}
    assert annual([priced])["direct_va"] == "1"
    assert annual([{**priced, "inputs_after": 2}])["scenario"] == "1000"
    incomplete = annual([{**A, "supplier_va_share": None}])
    assert incomplete["delta"] == "12" and incomplete["delta_status"] == "partial" and incomplete["scenario"] is None
    missing_closure = annual([{**A, "household_spend_share": ".8"}])
    assert missing_closure["local_wages"] == "5" and missing_closure["scenario"] is None


def test_service_demand_responds_to_incremental_physical_activity():
    derived = {k: v for k, v in SERVICE.items() if k != "demand"}
    project = {**A, "activity_unit": "ton", "activity_before": 10, "activity_after": 17,
               "service": {**derived, "units_per_activity": 2, "source": "Dua slot per ton"}}
    row = annual([project])
    a = row["capacity"][0]["allocations"][0]
    assert (a["demand"], a["units_per_activity"], a["basis_unit"], a["source"]) == ("14", "2", "ton", "Dua slot per ton")
    assert row["recommendations"][0]["covered"] == "4"
    assert annual([{**project, "activity_after": 15}])["recommendations"] == []
    declining = {**project, "activity_after": 8, "service": {**project["service"], "reference_served": 0}}
    assert annual([declining])["capacity"][0]["demand"] == "0"
    with pytest.raises(ValueError, match="activity_before"):
        annual([A | {"service": project["service"]}])


def test_weighted_ranking_responds_to_cost_and_timing():
    small = {**S, "id": "T", "selected": False, "added_capacity": 2, "operating_cost": 1,
             "construction": [{"year": 2024, "capex": 1}]}
    large = {**small, "id": "S", "added_capacity": 8, "construction": [{"year": 2024, "capex": 12}]}
    assert annual([A], [small, large])["recommendations"][0]["facility_id"] == "S"
    cost_sensitive = {**A, "service": {**SERVICE, "ranking_weights": {"coverage": ".1", "capex": ".9", "operating_cost": 0}}}
    assert annual([cost_sensitive], [small, large])["recommendations"][0]["facility_id"] == "T"
    delayed = {**large, "start_year": 2026, "end_year": 2026}
    rows = calculate(BASE, [A], [delayed, small])["annual"]
    year = next(r for r in rows if r["year"] == 2025)
    assert year["recommendations"][0]["facility_id"] == "T" and year["recommendations"][1]["covered"] == "0"


def test_shared_boundary_and_polygon_external_production():
    location = {"longitude": 109.9386, "latitude": -7.1721}
    run = calculate(BASE, [{**A, "location": location}], [])
    site = run["locations"]["A"]
    assert site["area_id"] == min(site["boundary_matches"]) == "33.24.01.2001"
    assert "33.24.01.2002" in site["boundary_matches"] and len(site["geography_version"]) == 64
    # Broad polygon straddles the county perimeter. Mapped area alone is insufficient
    # to allocate economic output, which need not be uniform by square metre.
    polygon = {"type": "Polygon", "coordinates": [[[109.9, -7.2], [110, -7.2], [110, -7.1],
                                                    [109.9, -7.1], [109.9, -7.2]]]}
    cross = {**A, "location": {"geometry": polygon}}
    run = calculate(BASE, [cross], [])
    assert 0 < Decimal(run["locations"]["A"]["local_area_share"]) < 1
    assert run["annual"][0]["scenario"] is None
    assert annual([{**cross, "local_production_share": ".25"}])["scenario"] == "1007"


def test_separate_demand_sources_and_negative_deltas():
    unlinked = {**S, "external_source": None}
    assert annual([A], [unlinked])["scenario"] is None
    decreased = {**COMMON, "id": "D", "kind": "Koreksi kegiatan", "name": "D", "sector": "C",
                 "output_before": 5, "inputs_before": 1, "output_after": 2, "inputs_after": 1,
                 "displacement_va": ".5"}
    row = annual([decreased])
    assert row["scenario"] == "996.5" and row["displacement_va"] == "-0.5"


def test_kendal_warehouse_fisheries_and_shared_loading_uses_pinned_public_benchmarks():
    catalogue = read_json(CONTRACTS / "kendal" / "macro-2026-11-30.json")
    observation = catalogue["baseline"]["history"][-1]
    snapshot = {"year": observation["year"], "baseline": observation["pdrb_real_idr_billion"],
                "baseline_policy": "constant_real"}
    ratios = port_calibration()["benchmarks"]
    # Amounts, capacities and orders are scenario inputs. Regional supplier/construction
    # ratios are provisional proxies from the cited Central Java IO 2016 industries.
    common = {"start_year": 2027, "end_year": 2029, "source": "Skenario analis, volume dan harga ADHK 2010."}
    service = {"id": "bongkar-muat-pesisir", "unit": "ton/tahun", "existing_capacity": 1500}
    warehouse = {**common, "id": "gudang", "name": "Pergudangan pesisir", "kind": "Pergudangan", "sector": "H",
                 "location": {"area_id": "33.24.15"}, "activity_before": 10000, "activity_after": 12000, "activity_unit": "ton",
                 "output_before": 8, "output_after": "9.6", "inputs_before": "3.46640856", "inputs_after": "4.159690272",
                 "local_purchases": ".4", "supplier_va_share": ratios["operation"]["supplier_va_share"],
                 "service": {**service, "units_per_activity": 1, "priority": 1, "reference_served": 1500,
                             "va_per_extra_unit": ".00014"}}
    fishery = {**common, "id": "ikan", "name": "Perikanan Rowosari", "kind": "Pengiriman hasil tangkapan", "sector": "A",
               "location": {"area_id": "33.24.16"}, "output_before": 0, "output_after": 0,
               "inputs_before": 0, "inputs_after": 0, "service": {**service, "demand": 600, "priority": 2,
                                                                  "reference_served": 0, "va_per_extra_unit": ".00032"}}
    dock = {**common, "id": "muat", "name": "Peralatan muat bersama", "sector": "H", "location": {"area_id": "33.24.15"},
            "service_id": service["id"], "unit": service["unit"], "added_capacity": 800, "selected": True,
            "external_output": ".45", "external_inputs": ".25", "external_source": "Asumsi order tambahan pihak ketiga",
            "construction": [{"year": 2026, "capex": "2.4", "local_share": ".65",
                              "va_share": ratios["construction"]["direct_va_share"], "source": "bps-io-jateng-2016; asumsi pangsa lokal"}]}
    levels = [annual(p, f, snapshot)["scenario"] for p, f in
              [([warehouse], []), ([warehouse], [dock]), ([warehouse, fishery], [dock])]]
    assert levels == ["40193.157754592", "40193.427754592", "40193.523754592"]
    rows = calculate(snapshot, [warehouse, fishery], [dock])["annual"]
    assert rows[1]["year"] == 2026 and rows[1]["construction_va"] == "0.55567746"
    assert rows[2]["capacity"][0]["unmet"] == "300" and rows[2]["facility_va"] == "0.2"
    lower = {**warehouse, "supplier_va_share": str(Decimal(str(warehouse["supplier_va_share"])) - Decimal(".1"))}
    assert Decimal(annual([lower], [], snapshot)["scenario"]) == Decimal(levels[0]) - Decimal(".04")


@pytest.mark.parametrize("project,facilities", [
    ({**A, "location": {"area_id": "99.99.01"}}, []),
    ({**A, "location": {"longitude": 110, "latitude": -5}}, []),
    ({**A, "end_year": 2024}, []), ({**A, "supplier_va_share": "1.5"}, []),
    ({**A, "service": {**SERVICE, "units_per_activity": 1}}, []),
    ({**A, "local_purchases": 20}, []),
    ({**A, "allocations": {"workers": {"33.24.01": ".8", "33.24.02": ".3"}}}, []),
    (A, [S, S]), (A, [{**S, "unit": "ton"}]),
])
def test_invalid_inputs_fail_before_calculation(project, facilities):
    with pytest.raises(ValueError):
        annual([project], facilities)


@pytest.mark.parametrize(("price_year", "impact", "expected"), [(2010, "2.5", "2.5"), (2010, None, None), (2026, "2.5", None)])
def test_imported_simulation_preserves_direct_delta_and_price_basis(price_year, impact, expected):
    imported = {**COMMON, "id": "sim-a", "name": "Skenario A", "kind": "Skenario simulasi",
                "simulation": {"run_id": "run", "snapshot_id": "source", "basis": "Simulasi",
                               "selected_year": 2025, "price_base_year": price_year, "annual_delta": {2025: impact}}}
    result = annual([imported])
    assert result["delta"] == expected
    assert result["scenario"] == ("1002.5" if expected else None)

def test_port_ph1_portfolio_uses_annual_cargo_and_counts_facility_gain_once():
    preset = read_json(CONTRACTS / "kendal" / "port-portfolio-ph1.json")
    project = preset["project"]
    project["simulation"] = {
        "valuation": "portfolio_inputs", "run_id": "port-preview", "snapshot_id": "port-snapshot",
        "basis": "Proyeksi presentasi PH1", "price_base_year": 2010, "selected_year": 2033,
        "annual_delta": {year: None for year in range(2027, 2034)},
    }
    option = preset["facilities"][0]
    rows = calculate(BASE, [project], [option])["annual"]
    by_year = {row["year"]: row for row in rows}
    assert by_year[2027]["capacity"][0]["demand"] == "0"
    assert Decimal(by_year[2027]["construction_va"]) > 0
    assert by_year[2031]["capacity"][0]["unmet"] == "0"
    last = by_year[2033]
    assert last["capacity"][0]["unmet"] == "83040"
    assert last["recommendations"][0]["covered"] == "83040"
    assert last["delta"] == "2.5597579735"
    assert last["va_by_area"]["33.24.08.2014"] == last["delta"]
    enabled = annual([project], [{**option, "selected": True}])
    assert enabled["capacity"][0]["unmet"] == "0"
    change = Decimal(enabled["delta"]) - Decimal(last["delta"])
    assert change == Decimal(last["recommendations"][0]["capacity_enabled_va"]) == Decimal("0.85024920847776")
    assert enabled["facility_va"] == "0"
    assert not any(row["mechanism"] == "simulation_delta" for row in enabled["ledger"])
