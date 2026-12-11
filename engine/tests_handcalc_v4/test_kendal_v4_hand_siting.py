"""Tes hitung tangan tapak: F-PREF, F-TOL, F-HOUSE. MERAH sampai KS-23 selesai."""
import pytest
from kendal import siting
from kendal.contract_v4 import fixture, schema_errors
from v4_handcalc_util import assert_matches

PREF = fixture("f-pref")["cases"]
TOL = fixture("f-tol")["cases"]
HOUSE = fixture("f-house")["cases"]


@pytest.mark.parametrize("case", PREF, ids=lambda c: f"pref-{c['case']}")
def test_f_pref_matches_hand_calculation(case):
    result = siting.prefer(case["input"])
    assert_matches(case["expected"], result)
    assert schema_errors("PreferenceResult", result) == {}


def test_f_pref_case_6_reports_social_burden_and_non_empty_deltas():
    case = next(c for c in PREF if c["case"] == 6)
    result = siting.prefer(case["input"])
    assert result["social_burden"]["households"] == 18
    assert result["deltas"]


def test_f_pref_case_7_has_no_alternative_b():
    case = next(c for c in PREF if c["case"] == 7)
    assert siting.prefer(case["input"])["result"] == "A_TUNGGAL"


@pytest.mark.parametrize("case", TOL, ids=lambda c: f"tol-{c['case']}")
def test_f_tol_matches_hand_calculation(case):
    result = siting.prefer(case["input"])
    assert_matches(case["expected"], result)


@pytest.mark.parametrize("case", HOUSE, ids=lambda c: f"house-{c['case']}")
def test_f_house_matches_hand_calculation(case):
    result = siting.check_housing(case["input"])
    assert_matches(case["expected"], result)
    assert schema_errors("HousingCheckResult", result) == {}


def test_f_house_never_states_housing_feasible_without_verification():
    case = next(c for c in HOUSE if c["case"] == "dasar_semua_belum_layak")
    result = siting.check_housing(case["input"])
    assert result["feasible_ids"] == []
