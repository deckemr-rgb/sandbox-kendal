import copy
import json

import pytest

from kendal.theory import (
    CATALOG_PATH, FAMILIES, REASON_NO_APPROVED, add_proposals, approve_rule, conflict_report,
    family_summary, load_catalog, render_markdown, rules_for_mode, run, validate_catalog,
    withdraw_rule, write_catalog,
)
from kendal.theory.initial import build
from test_kendal_v4_ks15_support import SYNTH_SOURCE, REAL_LOOKING_SOURCE, rule, synthetic_catalog


def test_katalog_awal_dikomit_memuat_dua_belas_keluarga_tanpa_aturan_dan_tanpa_setujuan():
    catalog = load_catalog()
    assert set(catalog["families"]) == set(FAMILIES)
    assert len(catalog["families"]) == 12
    assert catalog["rules"] == [] and catalog["sources"] == [] and catalog["approvals"] == []
    for family, row in family_summary(catalog).items():
        assert row["jumlah_aturan"] == 0 and row["per_status"] == {"usulan": 0, "disetujui": 0, "ditarik": 0}
        assert row["alasan_kosong"] and "tidak dibuat dari ingatan" in row["alasan_kosong"], family
        assert row["jenis_dokumen_dicari"]


def test_tidak_ada_aturan_berstatus_disetujui_di_katalog_dikomit():
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    assert [r for r in catalog["rules"] if r["approval"] == "disetujui"] == []
    assert catalog["approvals"] == []


def test_katalog_dikomit_sama_dengan_hasil_pembangunan_ulang():
    assert CATALOG_PATH.read_bytes() == __import__("kendal.theory", fromlist=["dump_catalog"]).dump_catalog(build())


def test_modul_tanpa_aturan_disetujui_missing_input_bukan_angka():
    result = run()
    assert result["metrics"] == [] and result["diagnostics"]["status"] == "missing_input"
    assert result["diagnostics"]["jumlah_disetujui"] == 0
    assert result["diagnostics"]["reason_codes"] == [REASON_NO_APPROVED]


def test_mode_keputusan_hanya_disetujui_mode_demo_membaca_usulan_dan_illustrative():
    proposal = rule("uji-usulan", value=3)
    catalog = synthetic_catalog(proposal)
    decision = rules_for_mode(catalog, "keputusan")
    assert decision["rules"] == [] and decision["reason_codes"] == [REASON_NO_APPROVED]
    assert decision["illustrative"] is False
    demo = rules_for_mode(catalog, "demo")
    assert [r["rule_id"] for r in demo["rules"]] == ["uji-usulan"] and demo["illustrative"] is True


def test_aturan_ditarik_tidak_dibaca_mode_apa_pun():
    catalog = synthetic_catalog(rule("uji-tarik", approval="ditarik"))
    assert rules_for_mode(catalog, "demo")["rules"] == []
    assert rules_for_mode(catalog, "keputusan")["rules"] == []


def test_mode_tidak_dikenal_ditolak():
    with pytest.raises(ValueError):
        rules_for_mode(synthetic_catalog(), "rapat")


def test_disetujui_tanpa_catatan_persetujuan_manusia_ditolak():
    catalog = synthetic_catalog(rule("uji-a", approval="disetujui"))
    with pytest.raises(ValueError, match="tanpa catatan persetujuan manusia"):
        validate_catalog(catalog, allow_synthetic=True)


def test_approve_rule_menuntut_konfirmasi_manusia_dan_identitas():
    catalog = synthetic_catalog(rule("uji-a"))
    with pytest.raises(PermissionError):
        approve_rule(catalog, "uji-a", approved_by="penelaah", approved_at="2026-12-12", allow_synthetic=True)
    with pytest.raises(ValueError):
        approve_rule(catalog, "uji-a", approved_by=" ", approved_at="2026-12-12", human_confirmed=True,
                     allow_synthetic=True)
    with pytest.raises(ValueError):
        approve_rule(catalog, "uji-a", approved_by="penelaah", approved_at="", human_confirmed=True,
                     allow_synthetic=True)


def test_alur_persetujuan_pada_katalog_sintetis_dan_mode_keputusan_membacanya():
    catalog = synthetic_catalog(rule("uji-a"))
    approved = approve_rule(catalog, "uji-a", approved_by="Penelaah Uji", approved_at="2026-12-12",
                            human_confirmed=True, allow_synthetic=True)
    assert [r["approval"] for r in approved["rules"]] == ["disetujui"]
    assert approved["approvals"][0]["approved_by"] == "Penelaah Uji"
    assert catalog["rules"][0]["approval"] == "usulan", "salinan, bukan mutasi"
    assert [r["rule_id"] for r in rules_for_mode(approved, "keputusan")["rules"]] == ["uji-a"]
    with pytest.raises(ValueError):
        approve_rule(approved, "uji-a", approved_by="x", approved_at="2026-12-13", human_confirmed=True,
                     allow_synthetic=True)
    withdrawn = withdraw_rule(approved, "uji-a", allow_synthetic=True)
    assert withdrawn["approvals"] == [] and rules_for_mode(withdrawn, "demo")["rules"] == []


def test_penanggung_jawab_belum_ditetapkan_menghalangi_persetujuan():
    catalog = synthetic_catalog(rule("uji-a", owner="belum_ditetapkan"))
    with pytest.raises(ValueError, match="penanggung jawab"):
        approve_rule(catalog, "uji-a", approved_by="Penelaah", approved_at="2026-12-12", human_confirmed=True,
                     allow_synthetic=True)


def test_catatan_persetujuan_untuk_aturan_bukan_disetujui_ditolak():
    catalog = synthetic_catalog(rule("uji-a"), approvals=[{"rule_id": "uji-a", "approved_by": "p",
                                                             "approved_at": "2026-12-12", "note": ""}])
    with pytest.raises(ValueError, match="ada catatan persetujuan"):
        validate_catalog(catalog, allow_synthetic=True)


def test_sumber_sintetis_ditolak_masuk_katalog_nyata():
    catalog = synthetic_catalog(rule("uji-a"))
    with pytest.raises(ValueError, match="sintetis"):
        validate_catalog(catalog)
    with pytest.raises(ValueError, match="sintetis"):
        write_catalog(catalog, "tidak-ditulis.json")


def test_rujukan_ke_sumber_tak_terdaftar_atau_halaman_di_luar_batas_menolak_katalog():
    catalog = synthetic_catalog(rule("uji-a", reference={"source_id": "gaib", "page": 1}))
    with pytest.raises(ValueError, match="tidak terdaftar"):
        validate_catalog(catalog, allow_synthetic=True)
    catalog = synthetic_catalog(rule("uji-a", reference={"source_id": SYNTH_SOURCE["source_id"], "page": 99}))
    with pytest.raises(ValueError, match="melampaui"):
        validate_catalog(catalog, allow_synthetic=True)


def test_rule_id_ganda_ditolak_dan_keluarga_kosong_tanpa_alasan_ditolak():
    with pytest.raises(ValueError, match="rule_id ganda"):
        validate_catalog(synthetic_catalog(rule("uji-a"), rule("uji-a", value=4)), allow_synthetic=True)
    catalog = synthetic_catalog()
    catalog["families"]["rth"]["alasan_kosong"] = None
    with pytest.raises(ValueError, match="rth: kosong tanpa alasan"):
        validate_catalog(catalog, allow_synthetic=True)


def test_add_proposals_hanya_usulan_dan_mengosongkan_alasan_keluarga_terisi():
    base = synthetic_catalog()
    base["sources"].clear()
    with pytest.raises(ValueError, match="hanya boleh menambah aturan berstatus usulan"):
        add_proposals(base, SYNTH_SOURCE, [rule("uji-a", approval="disetujui")], allow_synthetic=True)
    grown = add_proposals(base, SYNTH_SOURCE, [rule("uji-a")], allow_synthetic=True)
    assert grown["families"]["pendidikan"]["alasan_kosong"] is None
    assert grown["families"]["pendidikan"]["sumber_dibaca"] == [SYNTH_SOURCE["source_id"]]
    assert grown["families"]["kesehatan"]["alasan_kosong"], "keluarga lain tetap kosong beralasan"
    assert base["rules"] == []


def test_laporan_konflik_pada_katalog_sintetis_mencakup_usulan_di_mode_demo():
    catalog = synthetic_catalog(rule("uji-a", value=3), rule("uji-b", value=5))
    demo = conflict_report(catalog, "demo")
    assert len(demo["konflik"]) == 1 and demo["jumlah_aturan_diperiksa"] == 2
    assert demo["indikator_tertahan"][0]["reason_codes"] == ["ATURAN_BERTENTANGAN"]
    decision = conflict_report(catalog, "keputusan")
    assert decision["konflik"] == [] and decision["jumlah_aturan_diperiksa"] == 0


def test_konflik_dua_aturan_disetujui_menahan_indikator_pada_mode_keputusan():
    catalog = synthetic_catalog(rule("uji-a", value=3), rule("uji-b", value=5))
    for rid in ("uji-a", "uji-b"):
        catalog = approve_rule(catalog, rid, approved_by="Penelaah Uji", approved_at="2026-12-12",
                               human_confirmed=True, allow_synthetic=True)
    decision = conflict_report(catalog, "keputusan")
    assert len(decision["konflik"]) == 1 and decision["konflik"][0]["rule_ids"] == ["uji-a", "uji-b"]
    from kendal.theory import resolve_indicator
    held = resolve_indicator(rules_for_mode(catalog, "keputusan")["rules"], "pendidikan", "SD uji",
                             "jarak_maks_uji", "Wilayah Uji")
    assert held["held"] and held["value"] is None


def test_laporan_katalog_awal_tanpa_konflik_dan_markdown_memuat_dua_belas_baris():
    catalog = load_catalog()
    report = conflict_report(catalog)
    assert report["konflik"] == [] and report["jumlah_aturan_diperiksa"] == 0
    text = render_markdown(catalog)
    for family in FAMILIES:
        assert f"| {family} | 0 | 0 | 0 | 0 |" in text


def test_penulisan_katalog_deterministik_dan_idempoten(tmp_path):
    catalog = synthetic_catalog(rule("uji-a"))
    path = tmp_path / "k.json"
    assert write_catalog(catalog, path, allow_synthetic=True) is True
    first = path.read_bytes()
    assert write_catalog(copy.deepcopy(catalog), path, allow_synthetic=True) is False
    assert path.read_bytes() == first and first.endswith(b"\n")
    assert load_catalog(path, allow_synthetic=True)["rules"][0]["rule_id"] == "uji-a"


def test_sumber_bukan_sintetis_boleh_masuk_katalog_nyata_bila_valid():
    catalog = synthetic_catalog(rule("uji-a", reference={"source_id": REAL_LOOKING_SOURCE["source_id"], "page": 2}))
    catalog["sources"] = [copy.deepcopy(REAL_LOOKING_SOURCE)]
    assert validate_catalog(catalog)["rules"][0]["approval"] == "usulan"
