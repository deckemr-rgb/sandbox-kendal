"""Tes diagnosis KS-22. Data dan aturan di sini SINTETIS: hanya menguji mekanisme, bukan standar nyata."""
import copy

import pytest

from kendal.contract_v4 import fixture, schema_errors, validate
from kendal.diagnosis import build_options, classify_cause, compute_gap, diagnose, prioritize, screen_site
from kendal.theory import approve_rule, empty_catalog

FAMILIES = ("pendidikan", "kesehatan", "pasar_rakyat", "pemerintahan", "pelayanan_sosial", "budaya",
            "olahraga", "keselamatan", "kebencanaan", "transportasi", "utilitas", "rth")
SOURCE = {"source_id": "sintetis-dokumen-uji", "title": "Dokumen sintetis uji (bukan regulasi)", "publisher": "uji",
          "source_uri": "https://dokumen.example.invalid/uji.pdf", "sha256": "0" * 64, "page_count": 10,
          "evidence_class": "synthetic", "accessed_date": "2026-12-11"}


def rule(rule_id, family, value, approval="usulan", variable="target_cakupan"):
    return {"rule_id": rule_id, "family_id": family, "level": "layanan", "concept": "konsep sintetis",
            "reference": {"source_id": "sintetis-dokumen-uji", "page": 3}, "variable": variable, "unit": "%",
            "region_scope": "Kabupaten Kendal", "valid_from": "2020-01-01", "valid_to": None, "kind": "hard",
            "value": value, "owner": "penelaah_uji", "version": "v1", "approval": approval}


def catalog(*rules, approve=()):
    cat = empty_catalog("aturan-uji-1", {f: ("kosong uji", ["uji"]) for f in FAMILIES})
    cat["sources"].append(copy.deepcopy(SOURCE))
    cat["rules"].extend(copy.deepcopy(list(rules)))
    for rid in approve:
        cat = approve_rule(cat, rid, approved_by="penelaah_uji", approved_at="2026-12-11",
                           human_confirmed=True, allow_synthetic=True)
    return cat


def request(mode="demo", **over):
    return dict({"snapshot_id": "snap-uji", "zone_ids": ["Z1"], "family_ids": ["kesehatan"], "access_mode": "motor",
                 "rule_version": "aturan-uji-1", "policy_version": "policy-uji-1", "mode": mode}, **over)


FAC_OK = {"facility_id": "f1", "capacity": 10, "time_min": 10, "straight_line_min": 9, "hours_overlap": True,
          "utilization": 0.5}
PROFILE = {"kesehatan": {"t_max_min": 20, "tau_ratio": 1.5}}
POLICY = {"policy-uji-1": {"default_weight": 1, "group_weights": {"rentan": 2}}}


def data(groups, **cell):
    return {"zones": {"Z1": {"kesehatan": dict({"groups": groups}, **cell)}}, "profiles": PROFILE}


GROUP = {"group_id": "semua", "need": 1000, "effective_access": 600, "data_quality": "sintetis"}


# -- F-PRIO lewat modul ------------------------------------------------------------------------------

def test_perubahan_bobot_adalah_versi_kebijakan_baru_dan_urutan_berubah():
    v1, v2 = fixture("f-prio")["cases"][:2]
    assert prioritize(v1["input"])["order"] == ["Z1", "Z3", "Z2"]
    assert prioritize(v2["input"])["order"] == ["Z1", "Z2", "Z3"]
    assert v1["policy_version"] != v2["policy_version"]


def test_skor_dihitung_ulang_dari_kesenjangan_dan_bobot_bukan_dari_masukan():
    zones = [{"zone_id": "A", "gap_pp": 10, "weight": 3, "rate_pp_per_year": 1, "score": 999}]
    result = prioritize({"zones": zones})
    assert result["scores"] == {"A": 30} and result["consequence_if_delayed"]["A"]["value"] == 3


def test_laju_berlabel_asumsi_menjadi_illustrative():
    result = prioritize({"zones": [{"zone_id": "A", "gap_pp": 10, "weight": 1, "rate_pp_per_year": 1,
                                    "rate_label": "asumsi"}]})
    entry = result["entries"][0]["consequence_if_delayed"]
    assert entry["status"] == "illustrative" and entry["reason_codes"] == ["laju_berlabel_asumsi"]


def test_dua_sektor_dibandingkan_lewat_proporsi_kesenjangan_terhadap_target_masing_masing():
    cat = catalog(rule("t-kes", "kesehatan", 100), rule("t-pend", "pendidikan", 50))
    kes = compute_gap("Z1", "kesehatan", GROUP, resolve(cat, "kesehatan"))
    pend = compute_gap("Z1", "pendidikan", {"group_id": "semua", "need": 1000, "effective_access": 300,
                                            "data_quality": "sintetis"}, resolve(cat, "pendidikan"))
    # kesehatan: wajib 1000, terlayani 600 -> 40 persen terhadap target; pendidikan: wajib 500, terlayani 300 -> 40
    assert (kes["gap_pp"], pend["gap_pp"]) == (40, 40)
    worse = compute_gap("Z1", "pendidikan", {"group_id": "semua", "need": 1000, "effective_access": 200,
                                             "data_quality": "sintetis"}, resolve(cat, "pendidikan"))
    assert worse["gap_pp"] == 60 and worse["target"] == 50


def resolve(cat, family):
    from kendal.theory import resolve_indicator, rules_for_mode
    return resolve_indicator(rules_for_mode(cat, "demo")["rules"], family, "layanan", "target_cakupan", "Kabupaten Kendal")


# -- penyebab ----------------------------------------------------------------------------------------

def test_penyebab_tak_dapat_ditentukan_menyebut_field_yang_kurang():
    cause = classify_cause("Z1", "kesehatan", {"facilities": [{"facility_id": "f1", "capacity": 5}]},
                           PROFILE["kesehatan"])
    assert cause["cause_code"] == "penyebab_belum_dapat_ditentukan"
    assert cause["missing_fields"] == ["waktu_tempuh"] and cause["data_quality"] == "tidak_ada"
    assert not schema_errors("Cause", cause)


def test_penyebab_berurutan_jauh_terhalang_jadwal_penuh():
    p = PROFILE["kesehatan"]
    far = classify_cause("Z1", "kesehatan", {"facilities": [dict(FAC_OK, time_min=45)]}, p)
    blocked = classify_cause("Z1", "kesehatan", {"facilities": [dict(FAC_OK, time_min=18, straight_line_min=6)]}, p)
    closed = classify_cause("Z1", "kesehatan", {"facilities": [dict(FAC_OK, hours_overlap=False)]}, p)
    full = classify_cause("Z1", "kesehatan", {"facilities": [dict(FAC_OK, utilization=1.2)]}, p)
    assert [c["cause_code"] for c in (far, blocked, closed, full)] == ["jauh", "terhalang", "jadwal", "penuh"]
    assert blocked["measured"]["rasio"] == 3


def test_langkah_awal_tanpa_data_tidak_dilewati():
    # jam buka tidak ada TIDAK boleh membuat penyebab 'penuh' ditebak
    cause = classify_cause("Z1", "kesehatan", {"facilities": [dict(FAC_OK, hours_overlap=None, utilization=1.5)]},
                           PROFILE["kesehatan"])
    assert cause["cause_code"] == "penyebab_belum_dapat_ditentukan" and "jam_buka_atau_jam_kelompok" in cause["missing_fields"]
    no_tmax = classify_cause("Z1", "kesehatan", {"facilities": [FAC_OK]}, {})
    assert no_tmax["missing_fields"] == ["t_max_min"]


# -- tapak dan opsi ----------------------------------------------------------------------------------

def site(site_id, **checks):
    return {"site_id": site_id, "geometry": {}, "checks": checks}


FULL = {"daya_tampung": {"site_capacity": 10, "required_capacity": 5}, "rtrw": {"rtrw_allowed": True},
        "bahaya_rob": {"hazard_exposed": False}, "bahaya_banjir": {"hazard_exposed": False},
        "bahaya_longsor": {"hazard_exposed": False}, "penguasaan": {"tenure_clear": True},
        "biaya": {"cost": 5, "budget_ceiling": 8}}


def test_saringan_tapak_tiga_nilai_dan_alasan_disimpan():
    ok = screen_site(site("s-ok", **FULL), "2026-12-11")
    assert ok["verdict"] == "layak" and ok["candidate"]["exclusion_reason"] is None
    no_tenure = screen_site(site("s-1", **{k: v for k, v in FULL.items() if k != "penguasaan"}), "2026-12-11")
    assert no_tenure["verdict"] == "perlu_verifikasi"
    assert {s["criterion"]: s["status"] for s in no_tenure["candidate"]["screens"]}["penguasaan"] == "perlu_verifikasi"
    bad = screen_site(site("s-2", **dict(FULL, bahaya_rob={"hazard_exposed": True})), "2026-12-11")
    assert bad["verdict"] == "gugur" and "gagal:bahaya_rob" in bad["candidate"]["exclusion_reason"]


def test_tanpa_proyek_selalu_hadir_untuk_setiap_penyebab():
    for cause in ("jauh", "terhalang", "jadwal", "penuh", "penyebab_belum_dapat_ditentukan"):
        alts, _ = build_options("d1", "Z1", "kesehatan", cause)
        assert "tanpa_proyek" in {a["kind"] for a in alts}


def test_calon_tanpa_penguasaan_tidak_diperingkat_layak_pada_alternatif():
    alts, cands = build_options("d1", "Z1", "kesehatan", "jauh",
                                sites=[site("s-1", **{k: v for k, v in FULL.items() if k != "penguasaan"}),
                                       site("s-ok", **FULL)])
    new = {a["site_candidate_id"]: a for a in alts if a["kind"] == "bangunan_baru"}
    assert new["s-1"]["excluded_reasons"] == ["perlu_verifikasi:penguasaan"] and new["s-ok"]["excluded_reasons"] == []
    assert len(cands) == 2


# -- diagnosis penuh ---------------------------------------------------------------------------------

def test_mode_demo_dengan_usulan_berlabel_illustrative_dan_valid_skema():
    cat = catalog(rule("t-kes", "kesehatan", 100))
    result = diagnose(request("demo"), data([GROUP], access={"facilities": [dict(FAC_OK, time_min=45)]},
                                            gap_change_rate={"value": 2, "label": "asumsi"}),
                      catalog=cat, policies=POLICY, as_of="2026-12-11")
    assert not schema_errors("Diagnosis", result)
    assert result["status"] == "illustrative" and result["gaps"][0]["status"] == "illustrative"
    assert result["gaps"][0]["gap_pp"] == 40
    assert result["causes"][0]["cause_code"] == "jauh"
    top = result["priority_list"][0]
    assert top["score"] == 40 and top["rank"] == 1
    assert top["consequence_if_delayed"] == {"value": 6, "unit": "poin persen", "horizon_years": 3,
                                             "status": "illustrative", "reason_codes": ["laju_berlabel_asumsi"]}
    assert "tanpa_proyek" in {a["kind"] for a in result["options"]}


def test_mode_keputusan_tanpa_aturan_disetujui_missing_input_tanpa_angka_karangan():
    cat = catalog(rule("t-kes", "kesehatan", 100))  # hanya usulan
    result = diagnose(request("keputusan"), data([GROUP]), catalog=cat, policies=POLICY)
    assert result["status"] == "missing_input"
    assert result["gaps"][0]["gap_pp"] is None and result["gaps"][0]["target"] is None
    assert result["causes"][0]["cause_code"] == "penyebab_belum_dapat_ditentukan"
    held = {h["indicator_id"]: h["reason_codes"] for h in result["held_indicators"]}
    assert "ATURAN_BELUM_DISETUJUI" in held["kesehatan:layanan:target_cakupan"]
    assert result["priority_list"][0]["score"] is None
    assert result["priority_list"][0]["consequence_if_delayed"]["status"] == "missing_input"
    assert not schema_errors("Diagnosis", result)


def test_mode_keputusan_aturan_disetujui_data_terverifikasi_computed():
    cat = catalog(rule("t-kes", "kesehatan", 100), approve=("t-kes",))
    group = dict(GROUP, data_quality="terverifikasi")
    result = diagnose(request("keputusan"), data([group], access={"facilities": [dict(FAC_OK, time_min=45)]},
                                                gap_change_rate={"value": 1, "label": "deret_waktu"}),
                      catalog=cat, policies=POLICY)
    assert result["status"] == "computed" and result["gaps"][0]["status"] == "computed"
    assert result["priority_list"][0]["consequence_if_delayed"]["status"] == "computed"
    assert not schema_errors("Diagnosis", result)


def test_data_sintetis_selalu_illustrative_walau_aturan_disetujui():
    cat = catalog(rule("t-kes", "kesehatan", 100), approve=("t-kes",))
    result = diagnose(request("keputusan"), data([GROUP]), catalog=cat, policies=POLICY)
    assert result["gaps"][0]["status"] == "illustrative" and result["status"] == "illustrative"


def test_kebijakan_tidak_dikenal_menahan_daftar_prioritas_bukan_bobot_karangan():
    cat = catalog(rule("t-kes", "kesehatan", 100))
    result = diagnose(request("demo"), data([GROUP]), catalog=cat, policies={})
    assert result["priority_list"] == []
    assert {"indicator_id": "kebijakan_prioritas", "reason_codes": ["bobot_kebijakan_tidak_ada"]} in result["held_indicators"]


def test_bobot_kelompok_rentan_mengubah_urutan_dan_versi_kebijakan_tercatat():
    cat = catalog(rule("t-kes", "kesehatan", 100))
    groups = [{"group_id": "semua", "need": 1000, "effective_access": 600, "data_quality": "sintetis"},
              {"group_id": "rentan", "need": 100, "effective_access": 70, "data_quality": "sintetis"}]
    req = request("demo", zone_ids=["Z1", "Z2"])
    d = {"zones": {"Z1": {"kesehatan": {"groups": groups[:1]}}, "Z2": {"kesehatan": {"groups": groups[1:]}}},
         "profiles": PROFILE}
    heavy = diagnose(req, d, catalog=cat, policies={"policy-uji-1": {"default_weight": 1, "group_weights": {"rentan": 2}}})
    flat = diagnose(dict(req, policy_version="policy-uji-2"), d, catalog=cat,
                    policies={"policy-uji-2": {"default_weight": 1, "group_weights": {"rentan": 1}}})
    assert [e["zone_id"] for e in heavy["priority_list"]] == ["Z2", "Z1"] and heavy["priority_list"][0]["score"] == 60
    assert [e["zone_id"] for e in flat["priority_list"]] == ["Z1", "Z2"]
    assert (heavy["policy_version"], flat["policy_version"]) == ("policy-uji-1", "policy-uji-2")
    assert heavy["priority_list"][0]["vulnerable_groups"] == ["rentan"]


def test_versi_aturan_berbeda_menahan_target():
    cat = catalog(rule("t-kes", "kesehatan", 100))
    result = diagnose(request("demo", rule_version="aturan-lain"), data([GROUP]), catalog=cat, policies=POLICY)
    assert result["gaps"][0]["status"] == "missing_input"
    assert "rule_version_tidak_cocok" in result["held_indicators"][0]["reason_codes"]


def test_diagnosis_deterministik_dan_tanpa_kesenjangan_tidak_menghasilkan_prioritas():
    cat = catalog(rule("t-kes", "kesehatan", 100))
    full = dict(GROUP, effective_access=1000)
    a = diagnose(request(), data([full]), catalog=cat, policies=POLICY)
    assert a == diagnose(request(), data([full]), catalog=cat, policies=POLICY)
    assert a["priority_list"] == [] and a["causes"] == [] and a["gaps"][0]["gap_pp"] == 0


def test_seri_skor_diputus_konsekuensi_lalu_populasi_lalu_kunci():
    zones = [{"zone_id": "B", "gap_pp": 10, "weight": 1, "rate_pp_per_year": 1, "target_population": 5},
             {"zone_id": "A", "gap_pp": 10, "weight": 1, "rate_pp_per_year": 1, "target_population": 9},
             {"zone_id": "C", "gap_pp": 10, "weight": 1, "rate_pp_per_year": 2}]
    result = prioritize({"zones": zones})
    assert result["order"] == ["C", "A", "B"] and result["tie_broken_by"] == "consequence_if_delayed terbesar"
    assert prioritize({"zones": list(reversed(zones))})["order"] == result["order"]


# -- perbaikan review KS-91 --------------------------------------------------------------------------

def test_laju_tanpa_label_di_diagnosis_missing_input_bukan_computed():
    cat = catalog(rule("t-kes", "kesehatan", 100))
    result = diagnose(request("demo"), data([GROUP], gap_change_rate={"value": 2}), catalog=cat, policies=POLICY)
    cons = result["priority_list"][0]["consequence_if_delayed"]
    assert cons["value"] is None and cons["status"] == "missing_input" and cons["reason_codes"] == ["laju_tidak_berlabel"]
    observed = diagnose(request("demo"), data([GROUP], gap_change_rate={"value": 2, "label": "deret_waktu"}),
                        catalog=cat, policies=POLICY)
    assert observed["priority_list"][0]["consequence_if_delayed"]["status"] == "computed"
    assert not schema_errors("Diagnosis", result)


def test_proyeksi_kesenjangan_tidak_negatif_dipotong_pada_nol_dengan_alasan():
    result = prioritize({"zones": [{"zone_id": "A", "gap_pp": 2, "weight": 1, "rate_pp_per_year": -1}]})
    cons = result["entries"][0]["consequence_if_delayed"]
    assert cons["value"] == -2 and cons["reason_codes"] == ["proyeksi_dipotong_pada_nol"] and cons["status"] == "computed"
    # tidak terpotong: perubahan -3 dari kesenjangan 12 (kasus F-PRIO) tetap -3
    assert prioritize({"zones": [{"zone_id": "Z3", "gap_pp": 12, "weight": 2, "rate_pp_per_year": -1}]})[
        "consequence_if_delayed"]["Z3"]["value"] == -3


def test_kebutuhan_nol_terukur_adalah_nol_sah_dan_kebutuhan_tidak_ada_missing_input():
    cat = catalog(rule("t-kes", "kesehatan", 100))
    target = resolve(cat, "kesehatan")
    zero = compute_gap("Z1", "kesehatan", {"group_id": "semua", "need": 0, "effective_access": 0,
                                           "data_quality": "sintetis"}, target)
    assert zero["gap_pp"] == 0 and zero["status"] == "illustrative"
    none = compute_gap("Z1", "kesehatan", {"group_id": "semua", "need": None, "effective_access": 0,
                                           "data_quality": "sintetis"}, target)
    assert none["gap_pp"] is None and none["status"] == "missing_input"
