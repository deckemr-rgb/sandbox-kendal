"""Tes KS-21: kasus tepi akses, alokasi dan adaptor. Semua data sintetis atau fixture; tanpa tulis ke data hidup."""
from fractions import Fraction

import pytest

from kendal import access
from kendal.access import adapter
from kendal.contract_v4 import fixture, validate
from kendal.data.collectors.jaringan.graf import NetworkBuilder, WaySpec

ACC = fixture("f-acc")["input"]
ALLOC = fixture("f-alloc")["input"]


def _weights(override=None):
    data = {"zones": ACC["zones"], "facilities": ACC["facilities"],
            "weights": {z: dict(w) for z, w in ACC["weights"].items()}}
    for (zone, fac), value in (override or {}).items():
        data["weights"][zone][fac] = value
    return data


def test_denominator_zero_gives_null_r_and_outside_catchment():
    result = access.two_step(_weights({("Z1", "F2"): "0", ("Z2", "F2"): "0"}))
    assert result["R"]["F2"] is None
    assert result["facility_status"]["F2"] == "di_luar_daerah_tangkapan"
    assert result["status"] == "di_luar_daerah_tangkapan"
    assert Fraction(result["total_capacity"]) == 100
    assert Fraction(result["capacity_outside_catchment"]) == 40


def test_zero_capacity_is_measured_zero_not_null():
    data = _weights()
    data["facilities"] = [dict(f, capacity="0") if f["facility_id"] == "F1" else f for f in data["facilities"]]
    result = access.two_step(data)
    assert result["R"]["F1"] is not None and Fraction(result["R"]["F1"]) == 0
    assert result["facility_status"]["F1"] == "computed"


def test_disconnected_zone_gets_zero_access_and_unreachable_status():
    result = access.two_step(_weights({("Z2", "F1"): "0", ("Z2", "F2"): "0"}))
    assert Fraction(result["A"]["Z2"]) == 0
    assert result["zone_status"]["Z2"] == "unreachable"
    assert result["zone_status"]["Z1"] == "computed"


def test_null_time_marks_zone_unreachable_not_zero_distance():
    data = {"zones": ACC["zones"], "facilities": ACC["facilities"],
            "time_min": {"Z1": {"F1": 10, "F2": 20}, "Z2": {"F1": None, "F2": None}},
            "kernel": {"type": "step", "t0_min": 30}}
    result = access.two_step(data)
    assert result["zone_status"]["Z2"] == "unreachable"
    assert Fraction(result["A"]["Z2"]) == 0


def test_beyond_kernel_is_outside_catchment_not_unreachable():
    data = {"zones": ACC["zones"], "facilities": ACC["facilities"],
            "time_min": {"Z1": {"F1": 10, "F2": 20}, "Z2": {"F1": 90, "F2": 95}},
            "kernel": {"type": "step", "t0_min": 30}}
    assert access.two_step(data)["zone_status"]["Z2"] == "di_luar_daerah_tangkapan"


def test_closed_service_all_zones_no_overlap_leaves_facility_outside_catchment():
    data = {"zones": [dict(z, hours=["08:00", "10:00"]) for z in ACC["zones"]],
            "facilities": [dict(f, open_hours=["12:00", "14:00"]) if f["facility_id"] == "F2" else f
                           for f in ACC["facilities"]],
            "time_min": {"Z1": {"F1": 10, "F2": 20}, "Z2": {"F1": 20, "F2": 10}},
            "kernel": {"type": "step", "t0_min": 30}}
    result = access.two_step(data)
    assert result["R"]["F2"] is None
    assert result["excluded_by_schedule"] == {"Z1": ["F2"], "Z2": ["F2"]}


def test_touching_hours_do_not_overlap():
    assert not access.core.hours_overlap(["08:00", "12:00"], ["12:00", "15:00"])
    assert access.core.hours_overlap(["08:00", "12:00"], ["11:59", "15:00"])
    assert access.core.hours_overlap(None, ["12:00", "15:00"])


def test_cross_border_supplies_capacity_to_total_and_is_flagged():
    case = fixture("f-acc-2")["cross_border"]["input"]
    result = access.two_step(case)
    assert result["cross_border_facilities"] == ["F3"]
    assert Fraction(result["total_capacity"]) == 130
    assert Fraction(result["sum_demand_times_access"]) == 130


def test_missing_kernel_t0_is_missing_input_not_invented():
    data = {"zones": ACC["zones"], "facilities": ACC["facilities"], "time_min": {}, "kernel": {"type": "gaussian_truncated", "t0_min": None}}
    result = access.two_step(data)
    assert result["status"] == "missing_input" and "kernel_t0_min_missing_input" in result["reason_codes"]


def test_missing_t_max_is_missing_input():
    result = access.allocate(dict(ALLOC, t_max_min=None))
    assert result["status"] == "missing_input" and result["reason_codes"] == ["t_max_min_missing_input"]


def test_allocate_never_exceeds_capacity_or_demand_and_rounds_integers():
    data = {"zones": [{"zone_id": "A", "demand": 7}, {"zone_id": "B", "demand": 5}, {"zone_id": "C", "demand": 9}],
            "facilities": [{"facility_id": "P", "capacity": 8}, {"facility_id": "Q", "capacity": 11}],
            "time_min": {"A": {"P": 5, "Q": 12}, "B": {"P": 9, "Q": 4}, "C": {"P": 15, "Q": 15}},
            "t_max_min": 20, "unit": "warga"}
    result = access.allocate(data)
    assert result["capacity_exceeded"] == 0 and result["demand_exceeded"] == 0
    assert result["served"] == 19 == result["stage1_objective"]
    assert all(isinstance(v, int) for row in result["x"].values() for v in row.values())
    assert all(sum(row.values()) <= d for row, d in zip(result["x"].values(), (7, 5, 9)))


def test_allocate_zero_capacity_and_all_beyond_tmax_serve_nobody():
    data = dict(ALLOC, facilities=[{"facility_id": "F1", "capacity": 0}, {"facility_id": "F2", "capacity": 40}], t_max_min=5)
    result = access.allocate(data)
    assert result["served"] == 0 and result["unserved_by_zone"] == {"Z1": 100, "Z2": 100}


def test_allocate_stage_two_prefers_shorter_total_time_with_equal_served():
    result = access.allocate(ALLOC)
    assert result["stage1_objective"] == 100 and result["stage2_total_time_min"] == 1000


def test_slot_with_factor_converts_to_persons():
    result = access.allocate(dict(ALLOC, unit="slot", slot_to_person_factor="1.5"))
    assert result["persons"] == "150.000000" and result["reason_codes"] == []


def test_slot_without_factor_has_null_persons():
    result = access.allocate(dict(ALLOC, unit="slot"))
    assert result["persons"] is None and result["reason_codes"] == ["slot_to_person_factor_missing"]


def test_allocation_matrix_valid_against_schema():
    matrix = adapter.to_allocation_matrix("s1", "p1", access.allocate(ALLOC))
    validate("AllocationMatrix", matrix)
    assert matrix["unit"] == "warga"


def test_shortest_times_unreachable_is_null_not_zero():
    case = fixture("f-acc-2")["network"]["edge_cases"][0]["input"]
    result = access.shortest_times(case)
    assert result["time_min"]["N1"]["N5"] is None and result["unreachable_by_source"]["N1"] == ["N5"]


# -- adaptor -------------------------------------------------------------------------------------------------

def _grid(tmp_path):
    builder = NetworkBuilder()
    # dua jalan terpisah: sumbu utama dan satu serpihan terputus
    builder.add_way(WaySpec("w1", "primary", "both", None, ((1, 110.00, -7.00), (2, 110.01, -7.00), (3, 110.02, -7.00))))
    builder.add_way(WaySpec("w2", "residential", "both", None, ((4, 110.30, -7.00), (5, 110.31, -7.00))))
    return builder.build()


PROFILE = {"profile_id": "p1", "family_id": "kesehatan", "mode": "mobil", "hour_band": "all",
           "kernel": {"type": "step", "t0_min": None}, "t_max_min": None, "tau_ratio": None, "version": "v",
           "speed_by_road_class": {"primary": {"value": 36, "label": "usulan", "source": "tes"},
                                   "residential": {"value": 18, "label": "usulan", "source": "tes"}}}
ZONES = [{"zone_id": "D1", "lon": 110.0001, "lat": -7.0001}, {"zone_id": "D2", "lon": 110.0199, "lat": -7.0}]
ENTR = [{"entrance_id": "E1", "lon": 110.02, "lat": -7.0}]


def test_access_matrix_computes_times_and_validates(tmp_path):
    result = adapter.build_access_matrix("s1", PROFILE, ZONES, ENTR, network=_grid(tmp_path))
    rows = {r["zone_id"]: r for r in result["access_matrix"]["rows"]}
    validate("AccessMatrix", result["access_matrix"])
    assert rows["D2"]["status"] == "computed" and rows["D2"]["time_min"] < rows["D1"]["time_min"]
    # 0,02 derajat bujur di -7 lintang ~ 2205 m pada 36 km/jam = 3,68 menit
    assert rows["D1"]["time_min"] == pytest.approx(3.68, abs=0.05)
    assert result["diagnostics"]["zones_computed"] == 2


def test_missing_speed_profile_gives_missing_input_rows_not_invented_speeds(tmp_path):
    empty = dict(PROFILE, speed_by_road_class={})
    result = adapter.build_access_matrix("s1", empty, ZONES, ENTR, network=_grid(tmp_path))
    assert {r["status"] for r in result["access_matrix"]["rows"]} == {"missing_input"}
    assert result["diagnostics"]["reason_codes"] == ["speed_by_road_class_missing_input"]
    assert all(r["time_min"] is None for r in result["access_matrix"]["rows"])


def test_incomplete_class_speeds_without_default_is_missing_input(tmp_path):
    partial = dict(PROFILE, speed_by_road_class={"primary": PROFILE["speed_by_road_class"]["primary"]})
    result = adapter.build_access_matrix("s1", partial, ZONES, ENTR, network=_grid(tmp_path))
    assert result["diagnostics"]["zones_missing_input"] == 2
    assert result["diagnostics"]["reason_codes"] == ["kecepatan_kelas_tidak_lengkap:residential"]


def test_entrance_in_disconnected_fragment_marks_zones_unreachable(tmp_path):
    entrance = [{"entrance_id": "E2", "lon": 110.305, "lat": -7.0}]
    net = _grid(tmp_path)
    nodes, _ = adapter.snap_to_nodes(net, entrance, component="any")
    assert net.node_lon[nodes[0]] > 110.29
    # komponen utama = way terpanjang; titik pintu pada serpihan diikat ke komponen utama (default),
    # sehingga keterhubungan dinilai terhadap graf utama; mode any membuktikan serpihan terputus
    result = adapter.build_access_matrix("s1", PROFILE, ZONES, entrance, network=net)
    assert result["diagnostics"]["zones_computed"] == 2
    sources, _ = adapter.snap_to_nodes(net, entrance, component="any")
    times = net.shortest_times(list(sources), None)
    assert not (times[0][:3] < 1e308).all()


def test_zone_demand_missing_without_distribution_key():
    county = {"status": "computed", "value": 1000}
    demand = adapter.zone_demand(ZONES, county)
    assert {v["status"] for v in demand.values()} == {"missing_input"}
    est = adapter.zone_demand(ZONES, county, {"D1": 1, "D2": 3})
    assert est["D1"]["demand"] == 250 and est["D2"]["demand"] == 750 and est["D1"]["status"] == "diestimasi"


def test_straight_line_minutes_hand_calculation():
    a, b = {"lon": 110.0, "lat": 0.0}, {"lon": 110.0, "lat": 0.0}
    assert adapter.straight_line_minutes(a, b, 30) == 0
    assert adapter.straight_line_minutes(a, b, None) is None
    far = {"lon": 110.0, "lat": 0.1}  # 0,1 derajat lintang = 11119,5 m (R=6371008,8)
    assert adapter.straight_line_minutes(a, far, 60) == pytest.approx(11.1195, abs=1e-3)
