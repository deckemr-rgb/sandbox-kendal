"""Uji pembangun angka kunci Ikhtisar dari paket nilai arsip (scripts/bangun-ikhtisar-arsip.py).

Aturan yang dijaga: hanya Kabupaten Kendal (33.24), hanya dimensi persis yang diminta, satuan dinormalkan atau dilewati (tidak ditebak),
nilai berbeda antar sumber ditandai (bukan dipilih diam-diam), keluaran deterministik, dan tiap angka menunjuk sumbernya.
"""
import importlib.util
import json
from pathlib import Path

import pytest

RAIN = Path(__file__).resolve().parents[2]
SKRIP = RAIN / "scripts" / "bangun-ikhtisar-arsip.py"
PAKET = next(iter(sorted((RAIN / "data-arsip-kendal" / "standar").glob("arsip-nilai-*"))), None)


def muat():
    spec = importlib.util.spec_from_file_location("bangun_ikhtisar_arsip", SKRIP)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def rek(indikator, periode, nilai, satuan, dimensi=None, label="Resmi", wilayah="33.24", cara="langsung", penerbit="BPS", locator="berkas.xlsx#Sheet1!R1C1"):
    return {"kind": "nilai", "locator": locator, "reason_codes": [], "task_id": "t", "values": {
        "indikator_id": indikator, "indikator_nama": indikator.upper(), "wilayah_id": wilayah, "wilayah_nama": "x", "periode": periode,
        "nilai": nilai, "satuan": satuan, "dimensi": dimensi or {}, "label_asal": label, "status_mesin": "teramati", "cara": cara, "penerbit": penerbit,
        "sumber": {"jalur": "berkas.xlsx", "lembar": "Sheet1", "baris": 1, "kolom": 1}, "faktor": 1, "nilai_sel": nilai, "catatan": None}}


def paket(tmp_path, rows):
    d = tmp_path / "arsip-nilai-uji"
    d.mkdir()
    (d / "rekaman.jsonl").write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows), encoding="utf-8")
    (d / "meta.json").write_text(json.dumps({"id": "arsip-nilai-uji", "sha256": "ab" * 32, "jumlah_rekaman": len(rows), "jumlah_indikator": 1, "kelompok_bertentangan": 0, "per_label": {"Resmi": len(rows)}}), encoding="utf-8")
    return d


SPEC_PDRB = [{"id": "pdrb", "kelompok": "Ekonomi", "judul": "PDRB", "satuan": "miliar Rp", "dimensi": {}, "periode": "tahunan"}]


def test_satuan_rupiah_dinormalkan_ke_miliar(tmp_path):
    m = muat()
    d = paket(tmp_path, [rek("pdrb", "2024", 37201450000000, "Rp")])
    out = m.bangun(d, SPEC_PDRB)
    assert out["indikator"][0]["terbaru"]["nilai"] == pytest.approx(37201.45)


def test_hanya_kendal_dan_dimensi_persis(tmp_path):
    m = muat()
    d = paket(tmp_path, [rek("pdrb", "2025", 1.0, "miliar Rp", {"pendekatan": "pengeluaran"}), rek("pdrb", "2025", 5.0, "miliar Rp", wilayah="33.24.01"), rek("pdrb", "2025", 40192.08, "miliar Rp")])
    t = m.bangun(d, SPEC_PDRB)["indikator"][0]["terbaru"]
    assert t["nilai"] == 40192.08 and not t["konflik"] and t["pembanding"] == []


def test_nilai_berbeda_antar_sumber_ditandai_bukan_dipilih_diam_diam(tmp_path):
    m = muat()
    d = paket(tmp_path, [rek("pdrb", "2025", 100.0, "miliar Rp", label="Data-OPD", penerbit="OPD"), rek("pdrb", "2025", 120.0, "miliar Rp", label="Resmi", penerbit="BPS")])
    t = m.bangun(d, SPEC_PDRB)["indikator"][0]["terbaru"]
    assert t["konflik"] is True
    assert t["nilai"] == 120.0 and t["label"] == "Resmi"
    assert [p["nilai"] for p in t["pembanding"]] == [100.0] and t["pembanding"][0]["label"] == "Data-OPD"


def test_selisih_pembulatan_kecil_bukan_konflik_tetapi_pembanding_tetap_dicatat(tmp_path):
    m = muat()
    d = paket(tmp_path, [rek("pdrb", "2024", 37217.51, "miliar Rp", cara="teks_en"), rek("pdrb", "2024", 37201450000000, "Rp")])
    t = m.bangun(d, SPEC_PDRB)["indikator"][0]["terbaru"]
    assert t["konflik"] is False and len(t["pembanding"]) == 1


def test_periode_terbaru_dan_titik_maksimal_lima_berurutan(tmp_path):
    m = muat()
    d = paket(tmp_path, [rek("pdrb", str(y), float(y), "miliar Rp") for y in range(2018, 2027)] + [rek("pdrb", "2026-S1", 9.0, "miliar Rp")])
    ind = m.bangun(d, SPEC_PDRB)["indikator"][0]
    assert ind["terbaru"]["periode"] == "2026"
    assert [t["periode"] for t in ind["titik"]] == ["2022", "2023", "2024", "2025", "2026"]


def test_satuan_tak_bisa_dinormalkan_dilewati_dan_dicatat(tmp_path):
    m = muat()
    d = paket(tmp_path, [rek("pdrb", "2025", 3.0, "USD")])
    out = m.bangun(d, SPEC_PDRB)
    assert out["indikator"] == [] and out["dilewati"][0]["id"] == "pdrb" and "satuan" in out["dilewati"][0]["alasan"]


def test_indikator_tanpa_data_dilewati_dengan_alasan(tmp_path):
    m = muat()
    d = paket(tmp_path, [rek("lain", "2025", 3.0, "miliar Rp")])
    out = m.bangun(d, SPEC_PDRB)
    assert out["indikator"] == [] and out["dilewati"][0]["alasan"] == "tidak ada data pada dimensi dan periode yang diminta"


def test_varian_dimensi_menghasilkan_satu_baris_per_varian(tmp_path):
    m = muat()
    spec = [{"id": "kerja", "kelompok": "Investasi", "judul": "Tenaga kerja KEK", "satuan": "orang", "dimensi_dasar": {}, "varian": "versi", "periode": "tahunan"}]
    d = paket(tmp_path, [rek("kerja", "2026", 74835, "orang", {"versi": "pengelola kik"}), rek("kerja", "2026", 128809, "orang", {"versi": "bupp kek (definisi berbeda)"})])
    ind = m.bangun(d, spec)["indikator"]
    assert sorted(i["varian"] for i in ind) == ["bupp kek (definisi berbeda)", "pengelola kik"]


def test_keluaran_deterministik_dan_punya_jejak_sumber(tmp_path):
    m = muat()
    d = paket(tmp_path, [rek("pdrb", "2024", 1.0, "miliar Rp"), rek("pdrb", "2025", 2.0, "miliar Rp")])
    a, b = m.bangun(d, SPEC_PDRB), m.bangun(d, SPEC_PDRB)
    assert json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)
    t = a["indikator"][0]["terbaru"]
    assert t["locator"] and t["label"] and t["penerbit"]
    assert a["paket"]["sha256"] == "ab" * 32


@pytest.mark.skipif(PAKET is None, reason="paket arsip tidak ada")
def test_paket_nyata_semua_angka_kunci_punya_sumber_dan_tanpa_nilai_tak_hingga():
    m = muat()
    out = m.bangun(PAKET, m.SPEC)
    assert len(out["indikator"]) >= 12
    for i in out["indikator"]:
        t = i["terbaru"]
        assert t["locator"] and t["label"] and isinstance(t["nilai"], (int, float)) and t["nilai"] == t["nilai"] and abs(t["nilai"]) != float("inf")
        assert i["satuan"] and i["judul"] and i["kelompok"]
