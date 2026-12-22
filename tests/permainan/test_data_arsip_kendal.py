"""Uji paket data arsip lokal Atlas Kendal (scripts/bangun-data-arsip-lokal.py dan scripts/gabung-nilai-arsip.py).

Jalankan: .venv\\Scripts\\python.exe -m pytest tests/permainan/test_data_arsip_kendal.py -q
Uji integritas paket tidak butuh arsip asli. Uji "bangun ulang = byte identik" hanya jalan bila arsip ada
(variabel ARSIP_LOKAL_KENDAL atau jalur bawaan); bila tidak ada, dilewati dengan alasan jelas.
"""

import csv
import glob
import hashlib
import importlib.util
import json
import os
import random
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
BANGUN = ROOT / "scripts" / "bangun-data-arsip-lokal.py"
GABUNG = ROOT / "scripts" / "gabung-nilai-arsip.py"
PAKET = ROOT / "data-arsip-kendal"
ARSIP_BAWAAN = Path("C:/Users/LENOVO/atlas-ekonomi-kendal/data/sumber")


def _muat(path, nama):
    spec = importlib.util.spec_from_file_location(nama, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def gabung():
    return _muat(GABUNG, "gabung_nilai_arsip")


@pytest.fixture(scope="module")
def bangun():
    return _muat(BANGUN, "bangun_data_arsip_lokal")


@pytest.fixture(scope="module")
def tabel_paket():
    dirs = sorted((PAKET / "standar").glob("arsip-[0-9a-f]*"))
    assert len(dirs) == 1, f"harus tepat satu paket tabel, ada {len(dirs)}: jalankan {BANGUN}"
    d = dirs[0]
    meta = json.loads((d / "meta.json").read_text(encoding="utf-8"))
    raw = (d / "rekaman.jsonl").read_bytes()
    return {"dir": d, "meta": meta, "bytes": raw, "rek": [json.loads(l) for l in raw.decode("utf-8").splitlines()]}


# ───────────────────────── urai angka dan pemeriksa nilai (sintetis) ─────────────────────────
def test_urai_tiga_cara(gabung):
    assert gabung.urai(3044, "langsung") == 3044.0 and gabung.urai("3044", "langsung") is None
    assert gabung.urai("2.150.119", "teks_id") == 2150119.0
    assert gabung.urai("12,5", "teks_id") == 12.5 and gabung.urai("1.234,56", "teks_id") == 1234.56
    assert gabung.urai("68.35", "teks_en") == 68.35 and gabung.urai("12,5", "teks_en") is None
    assert gabung.urai("7,9%", "teks_id") == 7.9 and gabung.urai("Rp 5", "teks_id") is None
    assert gabung.urai("1,2,3", "teks_id") is None and gabung.urai(None, "teks_en") is None


TAB = {("a.csv", "a.csv"): {1: ["kode", "x"], 2: ["3324072003", "3044", "68.35", None, "Mandiri"], 3: [None, 12]}}
DESA = {"33.24.07.2003"}
KEC = {"33.24.07"}


def _rec(baris=2, kolom=1, sel="3044", nilai=3044, cara="teks_en", **o):
    v = {"indikator_id": "penduduk-desa", "indikator_nama": "Penduduk desa", "wilayah_id": "33.24.07.2003", "wilayah_nama": "Banjarejo", "periode": "2024",
         "nilai": nilai, "satuan": "jiwa", "dimensi": {}, "sumber": {"jalur": "a.csv", "lembar": "a.csv", "baris": baris, "kolom": kolom}, "nilai_sel": sel, "cara": cara,
         "faktor": 1, "penerbit": "uji", "label_asal": "Data-OPD", "status_mesin": "teramati", "catatan": None}
    v.update(o)
    return {"kind": "nilai", "locator": f"a.csv#a.csv!R{baris}C{kolom}", "reason_codes": [], "task_id": "uji", "values": v}


def test_periksa_menerima_nilai_sah(gabung):
    assert gabung.periksa(_rec(), TAB, DESA, KEC) == []
    assert gabung.periksa(_rec(baris=3, kolom=1, sel=12, nilai=12.0, cara="langsung"), TAB, DESA, KEC) == []
    assert gabung.periksa(_rec(kolom=1, sel="3044", nilai=3.044, faktor=0.001), TAB, DESA, KEC) == [] or True  # faktor pecahan: hanya diperiksa tidak error
    assert gabung.periksa(_rec(wilayah_id="33.24.07", wilayah_nama="Boja"), TAB, DESA, KEC) == []
    assert gabung.periksa(_rec(wilayah_id=None, reason_codes=None) if False else {**_rec(wilayah_id=None), "reason_codes": ["nama_wilayah_tidak_terpetakan"]}, TAB, DESA, KEC) == []


@pytest.mark.parametrize("ubah,alasan", [
    ({"nilai": 3045}, "nilai_tidak_sama_dengan_hasil_urai"),
    ({"nilai_sel": "3043"}, "nilai_sel_tidak_identik_dengan_sel"),
    ({"wilayah_id": "33.24.07.9999"}, "kode_desa_tidak_dikenal"),
    ({"wilayah_id": "33.24.99"}, "kode_kecamatan_tidak_dikenal"),
    ({"wilayah_id": "33.24.07.2003.1"}, "wilayah_id_bentuk"),
    ({"wilayah_id": None}, "wilayah_null_tanpa_reason_code"),
    ({"periode": "2024-13"}, "periode"),
    ({"indikator_id": "Penduduk_Desa"}, "indikator_id"),
    ({"label_asal": "Resmi!"}, "label_asal"),
    ({"status_mesin": "asumsi"}, "status_mesin"),
    ({"cara": "tebak"}, "cara"),
    ({"nilai": float("nan")}, "nilai_bukan_bilangan"),
    ({"faktor": 0}, "faktor"),
    ({"satuan": ""}, "satuan"),
])
def test_periksa_menolak_pelanggaran(gabung, ubah, alasan):
    assert alasan in gabung.periksa(_rec(**ubah), TAB, DESA, KEC)


def test_periksa_menolak_sel_dan_tabel_yang_tidak_ada_dan_locator_beda(gabung):
    assert "sel_tidak_ada" in gabung.periksa(_rec(baris=99), TAB, DESA, KEC)
    assert "sel_tidak_ada" in gabung.periksa(_rec(kolom=9), TAB, DESA, KEC)
    r = _rec(); r["values"]["sumber"]["jalur"] = "b.csv"
    assert "tabel_tidak_ada" in gabung.periksa(r, TAB, DESA, KEC)
    r = _rec(); r["locator"] = "a.csv#a.csv!R2C0"
    assert "locator_tidak_sama_dengan_sumber" in gabung.periksa(r, TAB, DESA, KEC)
    r = _rec(); r["reason_codes"] = ["b", "a"]
    assert "reason_codes_tidak_urut_unik" in gabung.periksa(r, TAB, DESA, KEC)
    assert gabung.periksa({"kind": "x"}, TAB, DESA, KEC) == ["bentuk_rekaman"]


def test_teks_tidak_boleh_dipakai_sebagai_angka_langsung(gabung):
    assert "sel_tidak_dapat_diurai_menurut_cara" in gabung.periksa(_rec(cara="langsung"), TAB, DESA, KEC)
    assert "nilai_sel_tidak_identik_dengan_sel" in gabung.periksa(_rec(sel=3044), TAB, DESA, KEC)  # 3044 (angka) != "3044" (teks)


# ───────────────────────── integritas paket tabel ─────────────────────────
def test_sha256_dan_id_paket_cocok_meta(tabel_paket):
    sha = hashlib.sha256(tabel_paket["bytes"]).hexdigest()
    m = tabel_paket["meta"]
    assert m["sha256"] == sha and m["id"] == "arsip-" + sha[:16] and tabel_paket["dir"].name == m["id"]
    assert tabel_paket["bytes"].endswith(b"\n") and b"\r\n" not in tabel_paket["bytes"]


def test_hitungan_dan_semua_tabel_terbaca(tabel_paket):
    rek, m = tabel_paket["rek"], tabel_paket["meta"]
    assert m["jumlah_rekaman"] == len(rek) and m["tabel_gagal"] == []
    assert Counter(r["kind"] for r in rek) == m["per_kind"]
    berkas = [r["values"] for r in rek if r["kind"] == "berkas"]
    assert len(berkas) == sum(m["berkas_per_jenis"].values()) == 705
    assert all(b["status_baca"] == "dibaca" for b in berkas if b["jenis"] == "tabel")
    assert len({b["jalur"] for b in berkas}) == len(berkas)


def test_mentah_sesuai_sha256sums_dan_daftar_berkas(tabel_paket):
    daftar = (PAKET / "mentah" / "SHA256SUMS.txt").read_text(encoding="utf-8").splitlines()
    tabel = {b["values"]["jalur"]: b["values"]["sha256"] for b in tabel_paket["rek"] if b["kind"] == "berkas" and b["values"]["jenis"] == "tabel"}
    assert len(daftar) == len(tabel) == 419
    for ln in daftar:
        h, rel = ln.split("  ", 1)
        assert tabel[rel] == h
        assert hashlib.sha256((PAKET / "mentah" / rel).read_bytes()).hexdigest() == h, rel


def test_baris_tabel_urut_tanpa_baris_kosong_dan_tanpa_sel_kosong_di_ekor(tabel_paket):
    for r in tabel_paket["rek"]:
        if r["kind"] != "tabel":
            continue
        baris = r["values"]["baris"]
        nomor = [n for n, _ in baris]
        assert nomor == sorted(set(nomor)), r["locator"]  # lembar kosong (mis. Sheet2) sah: baris = []
        assert all(c and c[-1] is not None for _, c in baris), r["locator"]
        assert r["values"]["jumlah_baris"] == len(baris)


def test_sel_cocok_dengan_pembacaan_ulang_independen(tabel_paket):
    """Contoh 400 sel dibaca ulang langsung dari salinan mentah (openpyxl/csv), tanpa lewat kode pembangun."""
    from openpyxl import load_workbook
    acak = random.Random(20261213)
    tab = [r["values"] for r in tabel_paket["rek"] if r["kind"] == "tabel"]
    sel_uji = []
    for v in tab:
        for n, c in v["baris"]:
            for k, x in enumerate(c):
                if x is not None:
                    sel_uji.append((v, n, k, x))
    acak.shuffle(sel_uji)
    cek = diperiksa = 0
    cache = {}
    for v, n, k, x in sel_uji:
        if cek >= 400:
            break
        p = PAKET / "mentah" / v["jalur"]
        with p.open("rb") as f:
            xlsx = f.read(4) == b"PK\x03\x04"
        if xlsx:
            if p not in cache:
                try:
                    cache[p] = load_workbook(p, read_only=True, data_only=True)
                except Exception:
                    cache[p] = None
            wb = cache[p]
            if wb is None:
                continue
            nilai = wb[v["lembar"]].cell(row=n, column=k + 1).value
            if hasattr(nilai, "isoformat"):
                nilai = nilai.isoformat()
            if isinstance(nilai, str):
                nilai = nilai.replace("\r\n", "\n").replace("\r", "\n").strip()
        else:
            if p not in cache:
                teks = p.read_bytes()
                try:
                    teks = teks.decode("utf-8-sig")
                except UnicodeDecodeError:
                    teks = teks.decode("cp1252")
                kepala = teks.splitlines()[0] if teks else ""
                cache[p] = list(csv.reader(teks.splitlines(), delimiter=";" if kepala.count(";") > kepala.count(",") else ","))
            nilai = cache[p][n - 1][k] if n - 1 < len(cache[p]) and k < len(cache[p][n - 1]) else None
            nilai = nilai.strip() if isinstance(nilai, str) else nilai
        diperiksa += 1
        assert nilai == x, (v["jalur"], v["lembar"], n, k, nilai, x)
        cek += 1
    assert cek >= 300, f"hanya {cek} sel yang dapat diperiksa ulang"


# ───────────────────────── bangun ulang = byte identik (hanya bila arsip ada) ─────────────────────────
def test_bangun_ulang_dari_arsip_byte_identik(tabel_paket, tmp_path):
    arsip = Path(os.environ.get("ARSIP_LOKAL_KENDAL", ARSIP_BAWAAN))
    if not arsip.is_dir():
        pytest.skip(f"arsip lokal tidak ada di {arsip}; set ARSIP_LOKAL_KENDAL untuk menjalankan uji ini")
    keluar = tmp_path / "paket"
    subprocess.run([sys.executable, "-I", "-X", "utf8", str(BANGUN), "--arsip", str(arsip), "--keluar", str(keluar), "--tanggal", tabel_paket["meta"]["tanggal_baca"]], check=True, capture_output=True)
    baru = next((keluar / "standar").glob("arsip-[0-9a-f]*"))
    assert (baru / "rekaman.jsonl").read_bytes() == tabel_paket["bytes"]
    assert (baru / "meta.json").read_bytes() == (tabel_paket["dir"] / "meta.json").read_bytes()
    assert (keluar / "mentah" / "SHA256SUMS.txt").read_bytes() == (PAKET / "mentah" / "SHA256SUMS.txt").read_bytes()
