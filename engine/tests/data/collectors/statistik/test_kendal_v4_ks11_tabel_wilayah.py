"""KS-11: pembaca tabel KDA (koordinat kata, gagal tertutup) dan rekonsiliasi kode wilayah.

Rekaman ``kda-*.kata.json`` = kutipan kecil berkas lokal KDA 2026; geometri uji bersifat sintetis.
"""

import copy
from decimal import Decimal
import json
from pathlib import Path

import pytest

from kendal.data.collectors.statistik import pdf_kda, wilayah
from kendal_v4_ks11_support import kata_dari_rekaman

REPO = Path(__file__).resolve().parents[5]
INDEKS = json.loads((REPO / "contracts" / "county" / "geography-index.json").read_text(encoding="utf-8"))


def ganti(words, index, **fields):
    row = words[index]
    return words[:index] + [pdf_kda.Kata(fields.get("teks", row.teks), row.x0, row.y0, row.x1, row.y1)] + words[index + 1:]


def cari(words, teks, nth=0, **where):
    hits = [i for i, w in enumerate(words) if w.teks == teks and all(getattr(w, k) >= v for k, v in where.items())]
    return hits[nth]


# -- pembaca tabel ---------------------------------------------------------------------


def test_angka_id_format_indonesia_dan_strip_nihil():
    assert pdf_kda.angka_id("1.076.483") == Decimal(1076483)
    assert pdf_kda.angka_id("1,09") == Decimal("1.09")
    assert pdf_kda.angka_id("34.419") == Decimal(34419)
    assert pdf_kda.angka_id("–") == 0 and pdf_kda.angka_id("12") == 12


def test_tabel_desa_kelurahan_podes_cocok_total_dan_nihil():
    table = pdf_kda.tabel_desa_kelurahan(kata_dari_rekaman("kda-tabel-1-1-3.kata.json"))
    assert table.total == ("25", "26", "26", "261", "260", "260")
    assert len(table.baris) == 20
    assert table.baris["Kaliwungu Selatan"][3:] == ("8", "8", "8")
    assert table.baris["Cepiring"] == ("6", "7", "7", "9", "8", "8")
    assert sum(pdf_kda.angka_id(t[2]) + pdf_kda.angka_id(t[5]) for t in table.baris.values()) == 286
    assert ("Plantungan", 0) in table.nol_dari_strip and ("Cepiring", 0) not in table.nol_dari_strip


def test_tabel_penduduk_kecamatan_jumlah_sama_total_sumber():
    table = pdf_kda.tabel_penduduk_kecamatan(kata_dari_rekaman("kda-tabel-3-1-1.kata.json"))
    assert table.total == ("1.076.483", "1,10")
    assert table.baris["Kendal"] == ("62.571", "0,94") and table.baris["Pageruyung"] == ("37.714", "1,10")
    assert sum(pdf_kda.angka_id(t[0]) for t in table.baris.values()) == 1076483


def test_tabel_umur_sekolah_tiga_kolom_dijumlah():
    table = pdf_kda.baca_tabel(kata_dari_rekaman("kda-tabel-3-1-5.kata.json"), kolom=3, kolom_dijumlah=(0, 1, 2))
    assert table.total == ("33.149", "98.809", "52.422")
    assert table.baris["Ngampel"] == ("1.160", "3.541", "1.848")


def test_gagal_tertutup_bila_angka_diubah_total_tidak_cocok():
    words = kata_dari_rekaman("kda-tabel-1-1-3.kata.json")
    # nilai bukan-tepi-laut 2021 Plantungan 12 -> 13: jumlah kolom 3 tidak sama total 261.
    first_12 = next(i for i, w in enumerate(words) if w.teks == "12" and w.x0 < 300)
    with pytest.raises(pdf_kda.TabelKdaError, match="jumlah_kolom_3_tidak_sama_dengan_total_sumber"):
        pdf_kda.tabel_desa_kelurahan(ganti(words, first_12, teks="13"))


def test_gagal_tertutup_bila_sel_hilang_atau_ganda():
    words = kata_dari_rekaman("kda-tabel-3-1-1.kata.json")
    i = cari(words, "34.419")
    with pytest.raises(pdf_kda.TabelKdaError, match="sel_tidak_tunggal"):
        pdf_kda.tabel_penduduk_kecamatan(words[:i] + words[i + 1:])
    dup = words + [pdf_kda.Kata("99", words[i].x0, words[i].y0, words[i].x1, words[i].y1)]
    with pytest.raises(pdf_kda.TabelKdaError, match="sel_tidak_tunggal"):
        pdf_kda.tabel_penduduk_kecamatan(dup)


def test_gagal_tertutup_bila_nama_kecamatan_hilang_atau_total_tidak_ada():
    words = kata_dari_rekaman("kda-tabel-3-1-1.kata.json")
    i = cari(words, "Pageruyung")
    with pytest.raises(pdf_kda.TabelKdaError, match="nama_kecamatan_tidak_lengkap"):
        pdf_kda.tabel_penduduk_kecamatan(words[:i] + words[i + 1:])
    j = cari(words, "Regency")
    with pytest.raises(pdf_kda.TabelKdaError, match="nama_kecamatan_ganda|baris_total_tidak_ditemukan"):
        pdf_kda.tabel_penduduk_kecamatan(words[:j] + words[j + 1:])


def test_kepala_kolom_tidak_ada_gagal():
    words = [w for w in kata_dari_rekaman("kda-tabel-3-1-1.kata.json") if w.teks != "(3)"]
    with pytest.raises(pdf_kda.TabelKdaError, match=r"kepala_kolom_\(3\)_tidak_tunggal"):
        pdf_kda.tabel_penduduk_kecamatan(words)


def test_halaman_tabel_memilih_halaman_dengan_semua_penanda_dan_gagal_bila_tidak_ada():
    text = "daftar isi 3.1.1\fisi 3.1.1 Rasio Jenis Kelamin Penduduk (ribu)\fakhir"
    assert pdf_kda.halaman_tabel(text, "3.1.1", "Rasio") == 2
    with pytest.raises(pdf_kda.TabelKdaError):
        pdf_kda.halaman_tabel(text, "9.9.9")


# -- rekonsiliasi wilayah --------------------------------------------------------------


def persegi(x, y, size=1.0):
    return {"type": "Polygon", "coordinates": [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]]}


def mini():
    """Dua kecamatan dan tiga desa pada persegi sintetis (bukan geografi Kendal)."""
    indeks = {
        "kecamatan": [{"id": "33.24.01", "nama": "KecA", "centroidLon": 0.5, "centroidLat": 0.5},
                      {"id": "33.24.02", "nama": "KecB", "centroidLon": 2.5, "centroidLat": 0.5}],
        "desa": [{"id": "33.24.01.2001", "nama": "D1", "districtId": "33.24.01", "kind": "Desa",
                  "centroidLon": 0.25, "centroidLat": 0.25},
                 {"id": "33.24.01.2002", "nama": "D2", "districtId": "33.24.01", "kind": "Kelurahan",
                  "centroidLon": 0.75, "centroidLat": 0.75},
                 {"id": "33.24.02.2001", "nama": "D1", "districtId": "33.24.02", "kind": "Desa",
                  "centroidLon": 2.5, "centroidLat": 0.5}]}
    kec = {"features": [{"properties": {"nama": "KecA"}, "geometry": persegi(0, 0)},
                        {"properties": {"nama": "KecB"}, "geometry": persegi(2, 0)}]}
    desa = {"features": [{"properties": {"nama": "D1", "tipadm": 1}, "geometry": persegi(0, 0, 0.5)},
                         {"properties": {"nama": "D2", "tipadm": 2}, "geometry": persegi(0.5, 0.5, 0.5)},
                         {"properties": {"nama": "D1", "tipadm": 1}, "geometry": persegi(2, 0)}]}
    return indeks, kec, desa


def jenis(items):
    return sorted(item.jenis for item in items)


def test_padanan_big_sintetis_cocok_walau_nama_desa_kembar():
    indeks, kec, desa = mini()
    assert wilayah.padanan_big(indeks, kec, desa) == []


def test_padanan_big_menandai_titik_di_luar_jenis_beda_dan_poligon_tersisa():
    indeks, kec, desa = mini()
    indeks["desa"][1]["centroidLon"] = 1.9  # di luar poligon D2 dan kecamatan induknya
    desa["features"].append({"properties": {"nama": "Hantu", "tipadm": 1}, "geometry": persegi(5, 5)})
    found = jenis(wilayah.padanan_big(indeks, kec, desa))
    assert found == ["poligon_big_desa_tidak_terpakai", "poligon_big_desa_tidak_terpakai",
                     "poligon_big_desa_tidak_tunggal"]
    indeks, kec, desa = mini()
    indeks["desa"][1]["kind"] = "Desa"
    assert jenis(wilayah.padanan_big(indeks, kec, desa)) == ["jenis_tidak_cocok_tipadm"]


def test_struktur_kode_indeks_nyata_20_kecamatan_286_desa_266_dan_20_kelurahan():
    selisih, counts = wilayah.struktur_kode(INDEKS)
    assert selisih == [] and counts == {"Desa": 266, "Kelurahan": 20}
    assert [k["id"] for k in INDEKS["kecamatan"]] == [f"33.24.{n:02d}" for n in range(1, 21)]


def test_struktur_kode_mendeteksi_kode_ganda_awalan_salah_dan_jumlah():
    broken = copy.deepcopy(INDEKS)
    broken["desa"][1]["id"] = broken["desa"][0]["id"]
    broken["desa"][2]["districtId"] = "33.24.02"
    broken["desa"].pop()
    found = jenis(wilayah.struktur_kode(broken)[0])
    assert "kode_ganda" in found and "awalan_kode_bukan_kecamatan_induk" in found
    assert "jumlah_desa_bukan_286" in found and "jumlah_desa_bukan_266" in found


def test_struktur_kode_kecamatan_hilang_dari_urutan():
    broken = copy.deepcopy(INDEKS)
    broken["kecamatan"].pop(4)
    found = jenis(wilayah.struktur_kode(broken)[0])
    assert "jumlah_kecamatan_bukan_20" in found and "kode_kecamatan_tidak_ada_dalam_urutan_01_20" in found
    assert "kecamatan_induk_tidak_ada" in found


def test_padanan_podes_cocok_indeks_dan_menandai_selisih():
    table = pdf_kda.tabel_desa_kelurahan(kata_dari_rekaman("kda-tabel-1-1-3.kata.json"))
    assert wilayah.padanan_podes(INDEKS, table) == []
    broken = copy.deepcopy(INDEKS)
    assert broken["desa"][0]["districtId"] == "33.24.01"
    broken["desa"] = broken["desa"][1:]  # satu desa Plantungan hilang dari indeks
    found = wilayah.padanan_podes(broken, table)
    assert [s.jenis for s in found] == ["jumlah_desa_beda_dari_podes"]
    assert "indeks=" in found[0].detail and "podes_2025=" in found[0].detail


def test_memuat_menghormati_lubang():
    ring = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]
    hole = [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]
    geometry = {"type": "Polygon", "coordinates": [ring, hole]}
    assert wilayah.memuat(geometry, (0.5, 0.5)) and not wilayah.memuat(geometry, (2, 2))
    assert not wilayah.memuat(geometry, (5, 5))


# -- pencarian halaman dan jalur pengambilan --------------------------------------------


def test_cari_halaman_per_potongan_berhenti_bila_semua_ditemukan_dan_berhenti_di_akhir_dokumen(monkeypatch):
    from kendal.data.collectors.statistik.lokal import LokalError

    pages = {1: "a", 2: "b 3.1.1 X", 3: "c"}
    calls = []

    def fake(build_args, timeout=0):
        args = build_args(None)
        first, last = int(args[args.index("-f") + 1]), int(args[args.index("-l") + 1])
        calls.append((first, last))
        if first > 3:
            raise LokalError("pdftotext_gagal:99")
        return "\f".join(pages.get(i, "") for i in range(first, min(last, 3) + 1)).encode()

    monkeypatch.setattr(pdf_kda, "jalankan_pdftotext", fake)
    assert pdf_kda.cari_halaman("x.pdf", {"t": ("3.1.1", "X")}, chunk=2) == {"t": 2}
    assert calls == [(1, 2)], "berhenti segera setelah ditemukan, tidak mengekstrak sisa dokumen"
    calls.clear()
    assert pdf_kda.cari_halaman("x.pdf", {"t": ("tidak ada",)}, chunk=2) == {}
    assert calls == [(1, 2), (3, 4), (5, 6)]


def test_kolektor_tidak_memakai_jaringan_selain_lewat_klien_ks10():
    """Semua pengambilan data lewat HttpClient KS-10: modul statistik tidak mengimpor pustaka jaringan."""
    folder = REPO / "engine" / "src" / "kendal" / "data" / "collectors" / "statistik"
    banned = ("import httpx", "import requests", "urllib.request", "import socket", "from socket", "urlopen",
              "import ftplib", "import http.client", "from http.client")
    for path in folder.glob("*.py"):
        text = path.read_text(encoding="utf-8")
        assert not [b for b in banned if b in text], path.name
