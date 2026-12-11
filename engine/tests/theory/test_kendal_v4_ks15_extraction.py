import pytest

from kendal.theory import Mapping, find_statements, propose_rules
from kendal.theory.extraction import parse_number
from test_kendal_v4_ks15_support import SYNTH_SOURCE, rule

SID = "sintetis-dokumen-uji"
PAGES = [
    (1, "DOKUMEN SINTETIS. Pasal 5 ayat 2 dan Nomor 12 Tahun 2018 tidak berisi angka normatif."),
    (2, "DOKUMEN SINTETIS. Jarak ke sekolah dasar uji paling jauh 7 (tujuh) km dari permukiman."),
    (3, "DOKUMEN SINTETIS. Luas lahan sekolah dasar uji minimal 2.000 m2 per sekolah. "
        "Waktu tempuh klinik uji paling lama 1,5 jam."),
]
SD_JARAK = Mapping("sd-jarak", "pendidikan", "SD uji", "jarak_maks_uji", "km", "hard", ("sekolah dasar", "permukiman"))
SD_LUAS = Mapping("sd-luas", "pendidikan", "SD uji", "luas_min_uji", "m²", "hard", ("sekolah dasar", "lahan"))
CONTEXT = {"region_scope": "Wilayah Uji", "valid_from": "2020-01-01", "sources": {SID: SYNTH_SOURCE}}


@pytest.mark.parametrize("text,expected", [
    ("7", 7), ("1,5", 1.5), ("2.000", 2000), ("1.250,75", 1250.75), ("0", 0), ("1.5", None), ("12.34", None),
])
def test_parse_number(text, expected):
    assert parse_number(text) == expected


def test_find_statements_hanya_kalimat_normatif_berangka():
    found = find_statements(SID, PAGES)
    assert [(s.page, s.modal, s.value, s.unit) for s in found] == [
        (2, "paling jauh", 7, "km"), (3, "minimal", 2000, "m²"), (3, "paling lama", 1.5, "jam")]
    assert "paling jauh 7 (tujuh) km" in found[0].quote and found[0].source_id == SID


def test_propose_rules_menghasilkan_usulan_dengan_rujukan_dan_halaman_nyata():
    rules, skipped = propose_rules(find_statements(SID, PAGES), [SD_JARAK, SD_LUAS], **CONTEXT)
    assert [(r["reference"]["page"], r["variable"], r["value"], r["unit"]) for r in rules] == [
        (2, "jarak_maks_uji", 7, "km"), (3, "luas_min_uji", 2000, "m²")]
    assert all(r["approval"] == "usulan" and r["owner"] == "belum_ditetapkan" for r in rules)
    assert all(r["reference"]["source_id"] == SID and r["valid_to"] is None for r in rules)
    assert "[paling jauh]" in rules[0]["concept"]
    assert [s["reason"] for s in skipped] == ["tanpa_pemetaan"] and skipped[0]["page"] == 3


def test_tanpa_pemetaan_tidak_ada_aturan_dan_semua_kutipan_dicatat():
    rules, skipped = propose_rules(find_statements(SID, PAGES), [], **CONTEXT)
    assert rules == [] and len(skipped) == 3 and {s["reason"] for s in skipped} == {"tanpa_pemetaan"}


def test_satuan_berbeda_tidak_dikonversi():
    km_as_m = Mapping("sd-jarak-m", "pendidikan", "SD uji", "jarak_maks_uji", "m", "hard", ("sekolah dasar", "permukiman"))
    rules, skipped = propose_rules(find_statements(SID, PAGES), [km_as_m], **CONTEXT)
    assert rules == [] and any(s["reason"] == "satuan_berbeda:km_vs_m" for s in skipped)


def test_pemetaan_ganda_tidak_menebak():
    twin = Mapping("sd-jarak-kembar", "pendidikan", "SD uji", "jarak_lain", "km", "hard", ("sekolah dasar",))
    rules, skipped = propose_rules(find_statements(SID, PAGES), [SD_JARAK, twin], **CONTEXT)
    assert not any(r["reference"]["page"] == 2 for r in rules)
    assert any(s["reason"].startswith("pemetaan_ganda:") for s in skipped)


def test_metadata_kurang_melewati_semua_tanpa_karangan_tanggal():
    for missing in ({"valid_from": None}, {"region_scope": ""}):
        rules, skipped = propose_rules(find_statements(SID, PAGES), [SD_JARAK, SD_LUAS], **{**CONTEXT, **missing})
        assert rules == [] and {s["reason"] for s in skipped} == {"metadata_sumber_kurang"}


def test_angka_ambigu_dilewati():
    pages = [(1, "Uji sintetis sekolah dasar permukiman paling jauh 1.5 km.")]
    rules, skipped = propose_rules(find_statements(SID, pages), [SD_JARAK], **CONTEXT)
    assert rules == [] and skipped[0]["reason"] == "angka_ambigu"


def test_pembatasan_modal_pemetaan():
    only_min = Mapping("sd-jarak-min", "pendidikan", "SD uji", "jarak_min_uji", "km", "hard",
                       ("sekolah dasar", "permukiman"), modal="paling sedikit")
    rules, skipped = propose_rules(find_statements(SID, PAGES), [only_min], **CONTEXT)
    assert rules == []


def test_halaman_ke_dua_aturan_sama_diberi_nomor_urut_unik():
    pages = [(4, "Sekolah dasar permukiman paling jauh 3 km. Sekolah dasar permukiman paling jauh 4 km.")]
    rules, _ = propose_rules(find_statements(SID, pages), [SD_JARAK], **CONTEXT)
    assert len({r["rule_id"] for r in rules}) == 2


def test_dua_aturan_hasil_ekstraksi_bertentangan_terdeteksi_sebagai_konflik():
    from kendal.theory import detect_conflicts
    pages = [(2, "Sekolah dasar permukiman paling jauh 3 km."), (6, "Sekolah dasar permukiman paling jauh 5 km.")]
    rules, _ = propose_rules(find_statements(SID, pages), [SD_JARAK], **CONTEXT)
    (conflict,) = detect_conflicts(rules)
    assert all(rid in conflict["message"] for rid in conflict["rule_ids"]) and len(conflict["rule_ids"]) == 2


def test_pemetaan_tanpa_kata_kunci_atau_keluarga_palsu_ditolak():
    with pytest.raises(ValueError):
        Mapping("x", "pendidikan", "l", "v", "km", "hard", ())
    with pytest.raises(ValueError):
        Mapping("x", "bukan_keluarga", "l", "v", "km", "hard", ("a",))
    with pytest.raises(ValueError):
        Mapping("x", "pendidikan", "l", "v", "km", "wajib", ("a",))
