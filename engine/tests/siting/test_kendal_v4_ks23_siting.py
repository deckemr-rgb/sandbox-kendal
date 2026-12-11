"""Tes KS-23: interval, batas tepat, tanpa unit ganda, syarat hunian, selisih versi."""
import copy

import pytest
from kendal import siting
from kendal.contract_v4 import fixture, schema_errors

PREF = {c["case"]: c["input"] for c in fixture("f-pref")["cases"]}
HOUSE = {c["case"]: c["input"] for c in fixture("f-house")["cases"]}


def _pref(base=1, **changes):
    data = copy.deepcopy(PREF[base])
    data.update(changes)
    return data


def _delta(people, minutes):
    return {"additional_people_served": people, "travel_time_saving_min": minutes}


def test_scalar_delta_without_interval_is_a_point():
    result = siting.prefer(_pref(delta=_delta(10, 2)))
    assert result["result"] == "DAHULUKAN_A"
    assert result["deltas"][0] == {"indicator_id": "additional_people_served", "lo": 10, "hi": 10}


def test_just_above_tolerance_is_not_within():
    assert siting.prefer(_pref(delta=_delta(10.0001, 2)))["result"] == "TAMPILKAN_KEDUANYA"


def test_exact_boundary_with_interval_upper_equal_is_within():
    assert siting.prefer(_pref(delta=_delta({"lo": 4, "hi": 10}, 2)))["result"] == "DAHULUKAN_A"


def test_interval_lower_equal_to_tolerance_is_not_clearly_above():
    # lo == tol bukan lo > tol, hi > tol: rentang melintasi batas.
    assert siting.prefer(_pref(delta=_delta({"lo": 10, "hi": 14}, 2)))["result"] == "TELAAH"


def test_interval_wholly_above_tolerance_shows_both():
    assert siting.prefer(_pref(delta=_delta({"lo": 11, "hi": 14}, 2)))["result"] == "TAMPILKAN_KEDUANYA"


def test_decimal_boundary_has_no_float_error():
    ts = copy.deepcopy(PREF[1]["tolerance_set"])
    ts["items"][0]["tolerance"] = 0.3
    assert siting.prefer(_pref(tolerance_set=ts, delta=_delta(0.3, 1)))["result"] == "DAHULUKAN_A"


def test_missing_tolerance_for_indicator_goes_to_review():
    data = _pref(delta=dict(_delta(6, 1), lain=1))
    result = siting.prefer(data)
    assert result["result"] == "TELAAH" and "toleransi_tidak_ada:lain" in result["reason_codes"]


def test_infeasible_option_goes_to_review():
    assert siting.prefer(_pref(b_feasible=False))["result"] == "TELAAH"


def test_unagreed_cap_never_exceeds_review_and_a_tunggal_stays():
    ts = copy.deepcopy(PREF[1]["tolerance_set"])
    ts["agreed_by"], ts["agreed_at"], ts["label"] = None, None, "usulan"
    capped = siting.prefer(_pref(tolerance_set=ts))
    assert capped["result"] == "TELAAH" and capped["uncapped_result"] == "DAHULUKAN_A"
    assert siting.prefer(_pref(tolerance_set=ts, b_candidates_empty=True))["result"] == "A_TUNGGAL"


def test_rejected_without_tolerance_set_is_schema_valid():
    result = siting.prefer(_pref(tolerance_set=None))
    assert result["result"] == "DITOLAK" and schema_errors("PreferenceResult", result) == {}


def test_invalid_interval_raises():
    with pytest.raises(ValueError):
        siting.prefer(_pref(delta=_delta({"lo": 5, "hi": 1}, 1)))


def test_housing_does_not_trust_declared_overall():
    data = copy.deepcopy(HOUSE["dasar_semua_belum_layak"])
    data["candidates"][1]["checks"]["bahaya"]["status"] = "lolos"  # tanpa bukti dan reviewer
    result = siting.check_housing(data)
    assert result["overall"]["H2"] == "perlu_verifikasi" and result["feasible_ids"] == []


def test_housing_pass_without_reviewer_is_not_feasible():
    data = copy.deepcopy(HOUSE["h2_terverifikasi"])
    data["candidates"][1]["checks"]["air_sanitasi"]["reviewer"] = None
    result = siting.check_housing(data)
    assert result["overall"]["H2"] == "perlu_verifikasi"
    assert result["headline"] == "Belum ada hunian layak terverifikasi"


def test_housing_all_pass_but_no_verified_units_is_not_feasible():
    data = copy.deepcopy(HOUSE["h2_terverifikasi"])
    data["candidates"][1]["verified_unit_ids"] = []
    assert siting.check_housing(data)["feasible_ids"] == []


def test_ten_checks_are_all_evaluated():
    assert len(siting.CHECKS) == 10
    for name in siting.CHECKS:
        data = copy.deepcopy(HOUSE["h2_terverifikasi"])
        data["candidates"][1]["checks"][name]["status"] = "gagal"
        assert siting.check_housing(data)["overall"]["H2"] == "gagal", name


def test_no_double_units_across_candidates():
    result = siting.check_housing(HOUSE["a_unit_ganda"])
    assert result["combination"] == {"unit_count": 10, "remaining_need": 8, "need_met": False}


def test_partial_overlap_counts_union_once():
    data = copy.deepcopy(HOUSE["b_kapasitas_kurang"])
    b1, b2 = data["candidates"]
    b2["verified_unit_ids"] = b1["verified_unit_ids"][:2] + b2["verified_unit_ids"][:4]
    result = siting.check_housing(data)
    assert result["combination"]["unit_count"] == 6 + 4 and result["combination"]["remaining_need"] == 8


def test_failed_candidate_never_enters_ranking_even_if_closest():
    result = siting.check_housing(HOUSE["h2_terverifikasi"])
    assert "H1" not in result["ranking"] and result["overall"]["H1"] == "gagal"


def test_proximity_tiebreak_only_within_tolerance():
    data = copy.deepcopy(HOUSE["c_kedekatan_warga"])
    data["tolerance_min"] = 0.5
    assert siting.check_housing(data)["ranking"] == ["C2", "C1"]


def test_empty_candidates_headline_and_schema():
    result = siting.check_housing({"alt_id": "x", "need_households": 5, "access_mode": "motor",
                                   "tolerance_min": 2, "candidates": []})
    assert result["headline"] == "Belum ada hunian layak terverifikasi"
    assert result["combination"] == {"unit_count": 0, "remaining_need": 5, "need_met": False}
    assert schema_errors("HousingCheckResult", result) == {}


def test_version_diff_names_changed_causes():
    before = {"version_id": "v1", "site_candidate_id": "t1", "network_time_min": 12, "capacity": 100,
              "hours": [["08:00", "12:00"], ["13:00", "16:00"]], "metrics": {"additional_people_served": 280}}
    after = dict(before, version_id="v2", network_time_min=10, capacity=120,
                 hours=[["08:00", "12:00"]], metrics={"additional_people_served": 300})
    report = siting.diff_versions(before, after)
    by = {c["cause"]: c for c in report["causes"]}
    assert by["waktu_jaringan"]["delta"] == -2 and by["kapasitas"]["delta"] == 20
    assert by["jam"]["delta"] == -180 and report["changed_causes"] == ["waktu_jaringan", "kapasitas", "jam"]
    assert report["attribution"] == "tidak_dipisahkan"


def test_version_diff_single_cause_and_unknown_cause():
    before = {"version_id": "v1", "network_time_min": 12, "capacity": 100, "hours": [["08:00", "12:00"]],
              "metrics": {"m": 1}}
    one = siting.diff_versions(before, dict(before, version_id="v2", capacity=90, metrics={"m": 2}))
    assert one["attribution"] == "kapasitas"
    none = siting.diff_versions(before, dict(before, version_id="v3", metrics={"m": 2}))
    assert none["attribution"] == "penyebab_belum_dapat_ditentukan"


def test_version_diff_missing_input_is_not_invented():
    report = siting.diff_versions({"version_id": "v1", "capacity": 5}, {"version_id": "v2", "capacity": 6})
    by = {c["cause"]: c for c in report["causes"]}
    assert by["waktu_jaringan"]["status"] == "tidak_dapat_dibandingkan" and by["jam"]["delta"] is None


def test_group_violation_detected_from_group_impacts_ignoring_caller_flags():
    # batas kelompok_rentan = 0; dampak A = 0.1 > 0. Bendera pemanggil bilang aman, mesin tetap mendeteksi.
    data = _pref(group_impacts={"a": {"kelompok_rentan": 0.1}, "b": {"kelompok_rentan": 0}},
                 a_violates_group_limit=False, b_violates_group_limit=False, group_impact_known=True)
    result = siting.prefer(data)
    assert result["result"] == "TELAAH"
    assert "batas_kelompok_dilanggar:a:kelompok_rentan" in result["reason_codes"]
    assert result["a_shown"] and result["b_shown"]


def test_group_impacts_within_limit_pass_even_if_caller_flag_claims_violation():
    data = _pref(group_impacts={"a": {"kelompok_rentan": 0}, "b": {"kelompok_rentan": 0}},
                 a_violates_group_limit=True)
    assert siting.prefer(data)["result"] == "DAHULUKAN_A"


def test_group_limit_present_but_impacts_empty_is_not_dahulukan():
    for impacts in ({}, {"a": {}, "b": {}}, {"a": {"kelompok_rentan": 0}}):
        result = siting.prefer(_pref(group_impacts=impacts))
        assert result["result"] == "TELAAH", impacts
        assert any(r.startswith("dampak_kelompok_tidak_diketahui") for r in result["reason_codes"])


def test_caller_flags_used_only_without_group_impacts_and_labelled():
    result = siting.prefer(_pref())
    assert result["result"] == "DAHULUKAN_A" and "batas_kelompok_dari_pemanggil" in result["reason_codes"]
