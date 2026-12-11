"""Tes hitung tangan akses: F-ACC dan F-ALLOC. MERAH sampai KS-21 selesai (G0 mengizinkan merah di sini)."""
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
