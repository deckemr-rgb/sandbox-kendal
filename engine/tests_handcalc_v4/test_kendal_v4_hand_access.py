"""Tes hitung tangan akses: F-ACC dan F-ALLOC. MERAH sampai KS-21 selesai (G0 mengizinkan merah di sini)."""
import pytest
from kendal import access
from kendal.contract_v4 import fixture
from v4_handcalc_util import assert_matches


def test_f_acc_two_step_matches_hand_calculation():
    data = fixture("f-acc")
    assert_matches(data["expected"], access.two_step(data["input"]))


def test_f_acc_total_access_equals_capacity():
    data = fixture("f-acc")
    result = access.two_step(data["input"])
    assert_matches({"sum_demand_times_access": data["expected"]["total_capacity"]}, result)


def test_f_alloc_two_stage_matches_hand_calculation():
    data = fixture("f-alloc")
    assert_matches(data["expected"], access.allocate(data["input"]))


ACC2 = fixture("f-acc-2")


@pytest.mark.parametrize("kernel", sorted(ACC2["kernels"]))
def test_f_acc_2_kernel_shapes_match_hand_calculation(kernel):
    case = ACC2["kernels"][kernel]
    assert_matches(case["expected"], access.two_step(case["input"]))


def test_f_acc_2_closed_service_is_excluded_for_non_overlapping_hours():
    case = ACC2["schedule"]
    assert_matches(case["expected"], access.two_step(case["input"]))


def test_f_acc_2_cross_border_facility_supplies_but_is_flagged():
    case = ACC2["cross_border"]
    assert_matches(case["expected"], access.two_step(case["input"]))


def test_f_acc_2_five_node_network_shortest_times():
    case = ACC2["network"]
    assert_matches(case["expected"], access.shortest_times(case["input"]))


def test_f_acc_2_disconnected_node_is_unreachable_not_zero():
    case = ACC2["network"]["edge_cases"][0]
    assert_matches(case["expected"], access.shortest_times(case["input"]))
