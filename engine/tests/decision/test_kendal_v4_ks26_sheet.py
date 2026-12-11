"""Tes KS-26: parameter kosong, bukti sintetis, lembar sah skema, uji audit pemda 2, 3, 4 (K14), bentuk K17."""
import copy

import pytest

from kendal import decision
from kendal.contract_v4 import fixture, schema_errors
from kendal.decision.rules import LABELS

CASES = {c["case"]: c["input"] for c in fixture("f-sheet")["cases"]}
BASE = CASES["1_lengkap"]


def _with(**changes):
    data = copy.deepcopy(BASE)
    for key, value in changes.items():
        data[key] = value
    return data


def _evidence(**states):
    data = copy.deepcopy(BASE)
    for key, (status, kelas) in states.items():
        data["evidence"][key] = {"status": status, "class": kelas}
    return data


# ---- parameter kosong dan bukti sintetis ------------------------------------------------------------

def test_empty_theta_with_operational_option_falls_to_verifikasi_parameter_tidak_ada():
    data = _with(theta=None, operational_option={"benefit_ratio": 0.9, "cost_lower": True})
    out = decision.decide_status(data)
    assert (out["status"], out["rule_row"], out["reason_code"]) == ("verifikasi_lapangan", 5, "parameter_tidak_ada")
    assert "theta_operational_vs_investment" in out["missing_parameters"]


def test_empty_tolerance_does_not_activate_row_0_or_4():
    out = decision.decide_status(_with(benefit_beyond_tolerance=None))
    assert (out["status"], out["reason_code"]) == ("verifikasi_lapangan", "parameter_tidak_ada")


def test_empty_theta_without_operational_option_does_not_block_row_4():
    assert decision.decide_status(_with(theta=None))["status"] == "pertimbangkan_penganggaran"


def test_empty_budget_ceiling_is_blocker_budget():
    out = decision.decide_status(_with(budget_ceiling=None))
    assert (out["status"], out["rule_row"], out["blockers"]) == ("verifikasi_lapangan", 1, ["budget"])


@pytest.mark.parametrize("kelas", ["synthetic", "estimated", "diestimasi", "imputed", "tak_dikenal"])
def test_non_observed_evidence_never_gives_tunda_and_is_illustrative(kelas):
    for extra in ({"vulnerable_impact": "exceeds_verified"}, {"benefit_beyond_tolerance": False}):
        data = _evidence(capacity=("terverifikasi", kelas), vulnerable_route=("terverifikasi", kelas))
        data.update(extra)
        out = decision.decide_status(data)
        assert out["status"] == "verifikasi_lapangan" and out["mode"] == "illustrative"
        assert out["illustrative_reasons"] and "capacity" in out["blockers"]


def test_inventory_not_cross_validated_caps_at_lanjut_studi():
    out = decision.decide_status(_with(inventory_cross_validated=False))
    assert out["status"] == "lanjut_studi_kelayakan" and out["reason_code"] == "inventaris_tak_lengkap"


# ---- penyusun lembar -------------------------------------------------------------------------------

def _alt(alt_id, kind, cost, people, relocation="tanpa", affected=None):
    return {"alt_id": alt_id, "diagnosis_id": "diag-1", "kind": kind, "site_candidate_id": None, "relocation": relocation,
            "costs": {"investasi": cost}, "benefits": {"additional_people_served": people},
            "excluded_reasons": [], "affected": affected}


def _run(**evidence):
    ok = {"status": "terverifikasi", "class": "observation"}
    ev = {k: dict(ok) for k in ("capacity", "land_status", "housing", "opex", "vulnerable_route")}
    ev.update(evidence)
    return {
        "run_id": "run-uji-1", "evidence": ev, "vulnerable_impact": "within_limit", "benefit_beyond_tolerance": True,
        "proposed_alt_id": "alt-b",
        "alternatives": [
            _alt("alt-0", "tanpa_proyek", "0", 0),
            _alt("alt-b", "bangunan_baru", "12000000000", 300, relocation="berpotensi", affected={
                "scope_id": "alt-b", "households": 18, "tenants": 4, "owners": 0, "businesses": 0, "local_services": 0,
                "livelihood_networks": 0, "as_of": "2026-12-11", "source_ids": []}),
        ],
        "flows": [
            {"flow_id": "F1", "scenario_version_id": "A", "phase_id": "konstruksi", "channel": "procurement",
             "value": "7200000000", "ratio": "0.6", "evidence_ids": ["bukti-1"]},
            {"flow_id": "F2", "parent_flow_id": "F1", "scenario_version_id": "A", "phase_id": "konstruksi",
             "channel": "procurement", "value": "2880000000", "ratio": "0.4", "evidence_ids": []},
        ],
    }


GOOD = {"budget_ceiling": {"value": "15000000000", "price_year": 2026, "source": "dokumen anggaran uji", "evidence_class": "official"},
        "financial_feasibility": "computed", "vulnerable_route_verified": True}
FOLLOW = [{"owner": "Bappeda uji", "due": "2027-01-31"}]


def _sheet(run=None, inputs=None, **kw):
    return decision.compose_sheet(run or _run(), inputs or GOOD, "Apakah usulan dianggarkan?", FOLLOW, **kw)


def test_sheet_valid_schema_and_aggregate_only():
    sheet = _sheet()
    assert schema_errors("DecisionSheet", sheet) == {}
    assert sheet["status"] == "pertimbangkan_penganggaran" and sheet["mode"] == "keputusan"
    assert sheet["realization_plan"] and decision.banner(sheet) is None
    assert any("rumah tangga" in p and "lihat agregat" in p for p in sheet["affected_parties"])
    assert sheet["options"][1]["affected"]["households"] == 18
    assert all(a["alt_id"] for a in sheet["options"]) and sheet["authority"]


def test_default_theta_is_missing_so_operational_comparison_cannot_activate():
    run = _run()
    run["alternatives"].append(_alt("alt-op", "operasional", "3000000000", 280))
    sheet = _sheet(run)
    assert sheet["status"] == "verifikasi_lapangan"
    assert "parameter_tidak_ada" in " ".join(b["rule"] for b in sheet["status_basis"])
    configured = _sheet(run, parameters={"theta": "0.8"})
    assert configured["status"] == "ubah_usulan"


def test_synthetic_budget_source_makes_sheet_illustrative_with_banner():
    inputs = dict(GOOD, budget_ceiling={"value": "15000000000", "price_year": 2026, "source": "sintetis", "evidence_class": "synthetic"})
    sheet = _sheet(inputs=inputs)
    assert sheet["mode"] == "illustrative" and sheet["status"] == "verifikasi_lapangan"
    assert sheet["illustrative_reasons"] and decision.banner(sheet).startswith("ILUSTRATIF")


# ---- uji audit pemda 2: satu bukti penentu mengubah status dengan alasan tertelusur ------------------

@pytest.mark.parametrize("name,run_change,input_change,key", [
    ("capacity", {"capacity": {"status": "tidak_ada", "class": "observation"}}, {}, "capacity"),
    ("pagu", {}, {"budget_ceiling": None}, "budget"),
    ("rute", {}, {"vulnerable_route_verified": False}, "vulnerable_route"),
])
def test_audit_2_single_evidence_change_changes_status_with_traceable_reason(name, run_change, input_change, key):
    base = _sheet()
    changed = _sheet(_run(**run_change), dict(GOOD, **input_change))
    assert base["status"] != changed["status"] == "verifikasi_lapangan"
    assert changed["blockers"] == [key]
    label = LABELS[key]
    # alasan tertelusur: kunci mentah pada bidang terstruktur, kalimat awam pada detail (teks tak memuat kunci mentah)
    assert any(item["metric_id"] == key and label in item["detail"].lower() and item["rule"].startswith("baris_1")
               for item in changed["status_basis"])
    assert changed["reversal_evidence"] and label in changed["reversal_evidence"][0]


# ---- uji audit pemda 3: biaya operasi dan hunian belum diverifikasi ------------------------------------

def test_audit_3_opex_unknown_and_housing_unverified_keep_safe_steps_and_name_blockers():
    run = _run(opex={"status": "tidak_ada", "class": "observation"},
               housing={"status": "belum_terverifikasi", "class": "observation"})
    sheet = _sheet(run)
    assert sheet["status"] == "verifikasi_lapangan" and sheet["blockers"] == ["housing", "opex"]
    assert sheet["safe_next_steps"]
    text = " ".join(b["detail"] for b in sheet["status_basis"])
    assert "keputusan pendanaan" in text and "keputusan relokasi" in text
    assert "hunian tidak dinyatakan layak" in text and "dinyatakan layak." not in text.replace("tidak dinyatakan layak", "")


# ---- uji audit pemda 4: keputusan forum, buka kembali, penelusuran angka -----------------------------

def test_audit_4_forum_decision_reopen_and_trace_figure():
    first = _sheet()
    history = decision.append_revision((), first)
    review = decision.make_review(first, "penelaah", "ubah_status", "Pagu belum disahkan", "2026-12-11T10:00:00+07:00",
                                  "tinjau-1", expected_revision=1)
    second = decision.apply_review(first, review, new_status="tunda")
    history = decision.append_revision(history, second)
    record = decision.record_decision(second, decision_id="putusan-1", decided_at="2026-12-12T09:00:00+07:00",
                                      decision="lanjut_studi_kelayakan", reason="Forum meminta studi lebih dulu",
                                      checked_by="Sekretaris forum uji", owners=FOLLOW,
                                      objections=["Satu peserta keberatan atas waktu"])
    assert record["differs_from_recommendation"] is True
    assert record["checked_by"] and record["decided_at"] and record["reason"]
    # revisi lama dapat dibuka kembali tanpa berubah dan salinan tidak memengaruhi riwayat
    opened = decision.reopen(history, 1)
    assert opened == first and opened is not history[0]
    opened["status"] = "tunda"
    assert history[0]["status"] == "pertimbangkan_penganggaran"
    assert history[1]["status_basis"][-1]["rule"] == "tinjauan_penelaah" and "tinjau-1" in history[1]["status_basis"][-1]["detail"]
    chain = decision.trace_figure(_run(), "F2")
    assert [n["figure_id"] for n in chain] == ["F2", "F1"]
    assert chain[-1]["source_ids"] == ["bukti-1"] and "ratio 0.6" in chain[-1]["assumptions"][0]


def test_review_does_not_carry_over_and_revisions_are_ordered():
    first = _sheet()
    review = decision.make_review(first, "penelaah", "tetap", "Setuju", "2026-12-11T10:00:00+07:00", "tinjau-2", 1)
    second = decision.apply_review(first, review)
    with pytest.raises(decision.RevisionConflict):
        decision.apply_review(second, review)
    with pytest.raises(decision.RevisionConflict):
        decision.make_review(second, "penelaah", "tetap", "x", "2026-12-11T10:00:00+07:00", "tinjau-3", expected_revision=1)
    with pytest.raises(decision.RevisionConflict):
        decision.append_revision(decision.append_revision((), first), first)


def test_illustrative_sheet_cannot_be_raised_above_verifikasi_lapangan_by_review():
    inputs = dict(GOOD, budget_ceiling={"value": "15000000000", "price_year": 2026, "source": "sintetis", "evidence_class": "synthetic"})
    sheet = _sheet(inputs=inputs)
    review = decision.make_review(sheet, "penelaah", "ubah_status", "x", "2026-12-11T10:00:00+07:00", "tinjau-4", 1)
    with pytest.raises(ValueError):
        decision.apply_review(sheet, review, new_status="pertimbangkan_penganggaran")


# ---- K17: bentuk catatan realisasi ----------------------------------------------------------------------

def test_realization_record_shape_and_comparison():
    sheet = _sheet()
    record = decision.realization_record(sheet, "additional_people_served", "300", "orang")
    assert decision.compare_realization(record) is None
    done = dict(record, realized="270")
    assert decision.compare_realization(done) == {"difference": "-30", "ratio": "0.9"}


@pytest.mark.parametrize("small", [1, 2, 3, 4])
def test_small_counts_appear_only_in_options_affected(small):
    import json
    import re
    run = _run()
    aggregate = run["alternatives"][1]["affected"]
    for key in ("households", "tenants", "owners", "businesses", "local_services", "livelihood_networks"):
        aggregate[key] = small
    sheet = _sheet(run)
    assert sheet["options"][1]["affected"]["households"] == small
    stripped = copy.deepcopy(sheet)
    for option in stripped["options"]:
        option.pop("affected", None)
    text = json.dumps(stripped, ensure_ascii=False).replace("2026-12-11", "")
    labels = r"(rumah tangga|penyewa|pemilik|usaha|layanan lokal|jejaring penghidupan)"
    assert not re.search(labels + r'[^"]{0,80}\b' + str(small) + r"\b", text)
    assert not any(re.search(r"\d", p.replace("2026-12-11", "")) for p in sheet["affected_parties"])


@pytest.mark.parametrize("source", ["asumsi analis (belum ada dokumen)", "perkiraan kasar", "dugaan", "draft usulan OPD",
                                    "dokumen anggaran resmi"])
@pytest.mark.parametrize("kelas", [None, "assumption", "estimated", "imputed", "synthetic", "bebas", 7, "observation_x"])
def test_budget_class_only_from_explicit_field_never_from_source_text(source, kelas):
    ceiling = {"value": "15000000000", "price_year": 2026, "source": source}
    if kelas is not None:
        ceiling["evidence_class"] = kelas
    sheet = _sheet(inputs=dict(GOOD, budget_ceiling=ceiling))
    assert sheet["status"] == "verifikasi_lapangan" and sheet["mode"] == "illustrative"
    assert sheet["blockers"] == ["budget"] and sheet["illustrative_reasons"]


def test_budget_without_explicit_class_states_kelas_bukti_tidak_tegas():
    ceiling = {"value": "15000000000", "price_year": 2026, "source": "dokumen anggaran resmi"}
    sheet = _sheet(inputs=dict(GOOD, budget_ceiling=ceiling))
    assert any("kelas_bukti_tidak_tegas" in r for r in sheet["illustrative_reasons"])


@pytest.mark.parametrize("kelas", ["observation", "official", "survey"])
def test_budget_explicit_observed_class_allows_decision_mode(kelas):
    ceiling = dict(GOOD["budget_ceiling"], evidence_class=kelas)
    sheet = _sheet(inputs=dict(GOOD, budget_ceiling=ceiling))
    assert (sheet["status"], sheet["mode"]) == ("pertimbangkan_penganggaran", "keputusan")


def test_vulnerable_route_class_absent_is_not_assumed_observation():
    run = _run()
    del run["evidence"]["vulnerable_route"]
    sheet = _sheet(run)
    assert sheet["mode"] == "illustrative" and sheet["blockers"] == ["vulnerable_route"]

RAW_WORDS = ("=None", "synthetic", "estimated", "imputed", "observation", "tidak_ada", "belum_terverifikasi",
             "opex", "budget", "capacity", "land_status", "vulnerable_route", "housing", "missing_input", "_")


def _texts(sheet):
    return [item["detail"] for item in sheet["status_basis"]] + list(sheet["reversal_evidence"])


def _scenarios():
    synthetic = dict(GOOD, budget_ceiling=dict(GOOD["budget_ceiling"], evidence_class="synthetic"))
    no_ceiling = dict(GOOD, budget_ceiling=None)
    both = _run(opex={"status": "tidak_ada", "class": "observation"},
                housing={"status": "belum_terverifikasi", "class": "observation"})
    no_class = dict(GOOD, budget_ceiling={"value": "1", "price_year": 2026, "source": "dugaan"})
    run_op = _run()
    run_op["alternatives"].append(_alt("alt-op", "operasional", "3000000000", 280))
    unknown = _run()
    unknown["vulnerable_impact"] = "unknown"
    return [_sheet(), _sheet(inputs=synthetic), _sheet(inputs=no_ceiling), _sheet(both), _sheet(inputs=no_class),
            _sheet(run_op), _sheet(unknown), _sheet(_run(capacity={"status": "tidak_ada", "class": None})),
            _sheet(run_op, parameters={"theta": "0.8"}),
            _sheet(_run(), dict(GOOD, financial_feasibility="missing_input")),
            _sheet(dict(_run(), benefit_beyond_tolerance=False)), _sheet(dict(_run(), vulnerable_impact="exceeds_verified")),
            _sheet(_run(), dict(GOOD, budget_ceiling=dict(GOOD["budget_ceiling"], value="9000000000")))]


def test_status_basis_and_reversal_do_not_leak_raw_keys_or_enums():
    for sheet in _scenarios():
        for text in _texts(sheet):
            for word in RAW_WORDS:
                assert word not in text, (sheet["status"], word, text)


def test_status_basis_has_no_duplicates_and_reversal_is_conditional_form():
    for sheet in _scenarios():
        details = [item["detail"] for item in sheet["status_basis"]]
        assert len(details) == len(set(details))
        assert sheet["reversal_evidence"] or sheet["status"] == "pertimbangkan_penganggaran"
        assert all(r.startswith("Perlu") for r in sheet["reversal_evidence"])


def test_missing_budget_is_not_described_as_verified_and_matches_blocker():
    sheet = _sheet(inputs=dict(GOOD, budget_ceiling=None))
    detail = sheet["status_basis"][0]["detail"]
    assert sheet["blockers"] == ["budget"] and "belum diketahui" in detail and "terverifikasi" not in detail.replace("belum terverifikasi", "")


def test_synthetic_budget_class_stated_in_plain_words_and_not_as_verified():
    ceiling = dict(GOOD["budget_ceiling"], evidence_class="synthetic")
    sheet = _sheet(inputs=dict(GOOD, budget_ceiling=ceiling))
    detail = sheet["status_basis"][0]["detail"]
    assert "sintetis" in detail and "belum dapat dianggap terverifikasi" in detail