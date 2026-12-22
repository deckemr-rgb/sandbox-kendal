"""Uji paket data hasil klon GitHub Atlas Kendal (scripts/bangun-data-github-kendal.py).

Jalankan: .venv\\Scripts\\python.exe -m pytest tests/permainan/test_data_github_kendal.py -q
Uji integritas paket (sha256, hitungan, kunci, status) tidak butuh klon. Uji "bangun ulang = byte identik" hanya jalan bila klon ada
(variabel lingkungan KLON_GITHUB_KENDAL, atau folder bawaan di scratchpad); bila tidak ada, uji itu dilewati dengan alasan jelas.
"""

import hashlib
import importlib.util
import json
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SKRIP = ROOT / "scripts" / "bangun-data-github-kendal.py"
PAKET = ROOT / "data-github-kendal"
KLON_BAWAAN = Path("E:/Temp/claude/s/267788815180/scratchpad/gh/kendal-gh")
KOMIT = "0a8a81f1f9d9013113d838daa452e425a530ce24"
STATUS_BOLEH = {"teramati", "diestimasi"}


def _muat_skrip():
    spec = importlib.util.spec_from_file_location("bangun_data_github_kendal", SKRIP)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def modul():
    return _muat_skrip()


@pytest.fixture(scope="module")
def paket():
    dirs = sorted((PAKET / "standar").glob("statistik-github-*"))
    assert len(dirs) == 1, f"harus tepat satu paket standar, ada {len(dirs)}: jalankan {SKRIP}"
    d = dirs[0]
    meta = json.loads((d / "meta.json").read_text(encoding="utf-8"))
    baris = (d / "rekaman.jsonl").read_bytes()
    rek = [json.loads(l) for l in baris.decode("utf-8").splitlines()]
    return {"dir": d, "meta": meta, "bytes": baris, "rek": rek}


# ───────────────────────── pengurai literal ─────────────────────────
def test_pengurai_aritmetika_larik_dan_tipe(modul):
    t = 'const x: Observasi[] = [[1, 2.5, (3 + 4) * 2, -1, "a", null, undefined], ["b", 7 / 2,],];'
    assert modul.ambil_const(t, "x") == [[1, 2.5, 14, -1, "a", None, None], ["b", 3.5]]


def test_pengurai_objek_spread_dan_pemanggilan_yang_diizinkan(modul):
    t = 'const k = "G"; export const o = { a: { b: 1 }, "c d": [1, 2,], e: { ...f("x", k), z: 3 }, };'
    hasil = modul.ambil_const(t, "o", {"k": "G"}, {"f": lambda a, b: {"a": a, "b": b}})
    assert hasil == {"a": {"b": 1}, "c d": [1, 2], "e": {"a": "x", "b": "G", "z": 3}}


def test_pengurai_menolak_fungsi_dan_nama_tak_dikenal(modul):
    with pytest.raises(modul.JsGalat):
        modul.ambil_const("const a = evil(1);", "a")
    with pytest.raises(modul.JsGalat):
        modul.ambil_const("const a = process;", "a")


def test_pengurai_malas_tidak_menyentuh_sisa_berkas(modul):
    # sisa berkas berisi sintaks TS yang tak dikenal pengurai; tidak boleh menggagalkan
    t = "const a = [1, 2] as const;\nconst b: Record<string, number> = <<<###>>>;"
    assert modul.ambil_const(t, "a") == [1, 2]


def test_templat_dan_string_berkutip_ganda_ber_escape(modul):
    assert modul.ambil_const('const s = "a\\"b\\u00e9";', "s") == 'a"bé'
    assert modul.ambil_const("const s = `${x} y`;", "s", {"x": "BPS"}) == "BPS y"


# ───────────────────────── integritas paket ─────────────────────────
def test_sha256_rekaman_dan_id_paket_cocok_meta(paket):
    sha = hashlib.sha256(paket["bytes"]).hexdigest()
    assert paket["meta"]["sha256"] == sha
    assert paket["meta"]["id"] == "statistik-github-" + sha[:16]
    assert paket["dir"].name == paket["meta"]["id"]


def test_hitungan_cocok_meta_dan_berakhir_baris_baru(paket):
    assert paket["bytes"].endswith(b"\n") and b"\r" not in paket["bytes"]
    assert paket["meta"]["jumlah_rekaman"] == len(paket["rek"])
    assert dict(Counter(r["kind"] for r in paket["rek"])) == paket["meta"]["per_jenis"]


def test_mentah_sesuai_sha256sums(paket):
    daftar = (PAKET / "mentah" / "SHA256SUMS.txt").read_text(encoding="utf-8").splitlines()
    assert len(daftar) == len(paket["meta"]["sha256_berkas_sumber"]) > 10
    for ln in daftar:
        h, rel = ln.split("  ", 1)
        assert hashlib.sha256((PAKET / "mentah" / rel).read_bytes()).hexdigest() == h, rel
        assert paket["meta"]["sha256_berkas_sumber"][rel] == h


def test_bentuk_setiap_rekaman_dan_status(paket):
    kunci = {"kind", "locator", "reason_codes", "task_id", "values"}
    for r in paket["rek"]:
        assert set(r) == kunci
        assert r["locator"] and isinstance(r["reason_codes"], list) and r["reason_codes"] == sorted(set(r["reason_codes"]))
        v = r["values"]
        if r["kind"] in ("observasi_kurasi", "seri_bps", "pdrb_sektor_adhk"):
            assert v["status_mesin"] in STATUS_BOLEH, r["locator"]
            nilai = v["nilai"]
            assert isinstance(nilai, (int, float)) and nilai == nilai and abs(nilai) < 1e18, r["locator"]


def test_angka_sementara_dan_olahan_diberi_kode_alasan(paket):
    for r in paket["rek"]:
        v = r["values"]
        if r["kind"] in ("observasi_kurasi", "seri_bps"):
            if v["label_asal"] == "Resmi-sementara":
                assert "angka_sementara" in r["reason_codes"]
            if v["label_asal"] == "Olahan":
                assert v["status_mesin"] == "diestimasi" and "olahan_atlas_dari_angka_sumber" in r["reason_codes"]
            if v["label_asal"] in ("Resmi", "Korporasi", "Media", "Kajian"):
                assert v["status_mesin"] == "teramati"
        if r["kind"] == "observasi_kurasi" and v["sumber_kunci"] in ("kekBupp", "kija", "kekEkspor", "kekEksporS1"):
            assert "dilaporkan_korporasi_belum_diverifikasi_independen" in r["reason_codes"]


def test_semua_olahan_membawa_rumus_dan_semua_nilai_punya_sumber(paket):
    for r in paket["rek"]:
        v = r["values"]
        if r["kind"] == "observasi_kurasi":
            assert v["sumber_judul"] and v["sumber_penerbit"]
            if v["label_asal"] == "Olahan":
                # rumus tertulis, atau (hanya bila tidak ada) kode alasan + catatan penjelas
                assert v["rumus"] or ("olahan_tanpa_rumus_tertulis" in r["reason_codes"] and v["catatan"]), r["locator"]
        if r["kind"] == "seri_bps":
            assert v["sumber_penerbit"] and v["halaman"], r["locator"]


# ───────────────────────── konsistensi isi (uji silang dalam data repo) ─────────────────────────
def _pdrb(paket):
    d = {}
    for r in paket["rek"]:
        if r["kind"] == "pdrb_sektor_adhk":
            v = r["values"]
            d.setdefault(v["wilayah_id"], {}).setdefault(v["tahun"], {})[v["kode_lapangan_usaha"]] = v["nilai"]
    return d


def test_jumlah_17_lapangan_usaha_sama_dengan_total(paket):
    d = _pdrb(paket)
    assert set(d) == {"33.24", "33"}
    for w, per_thn in d.items():
        assert sorted(per_thn) == [2020, 2021, 2022, 2023, 2024, 2025]
        for t, s in per_thn.items():
            assert len(s) == 18
            jumlah = sum(v for k, v in s.items() if k != "total")
            assert abs(jumlah - s["total"]) <= 0.05 + s["total"] * 1e-7, (w, t, jumlah, s["total"])


def test_empat_triwulan_menjumlah_ke_total_tahunan_2022_2025(paket):
    tot = {t: s["total"] for t, s in _pdrb(paket)["33.24"].items()}
    tri = [r["values"] for r in paket["rek"] if r["kind"] == "seri_bps" and r["values"]["indikator_id"] == "pdrb-adhk-pengeluaran-total"]
    for t in (2022, 2023, 2024, 2025):
        jumlah = sum(v["nilai"] for v in tri if v["periode"].startswith(f"{t}-T")) / 1e9
        assert abs(jumlah - tot[t]) <= 0.02, (t, jumlah, tot[t])


def test_pertumbuhan_2024_2025_cocok_kurasi(paket):
    tot = {t: s["total"] for t, s in _pdrb(paket)["33.24"].items()}
    kur = {(r["values"]["indikator_id"], r["values"]["periode"]): r["values"]["nilai"] for r in paket["rek"] if r["kind"] == "observasi_kurasi" and r["values"]["wilayah_id"] == "33.24"}
    assert round((tot[2025] / tot[2024] - 1) * 100, 2) == kur[("pertumbuhan-ekonomi", "2025")] == 7.99
    assert round((tot[2024] / tot[2023] - 1) * 100, 2) == 5.47
    assert abs(kur[("pdrb-adhk", "2025")] / 1e9 - tot[2025]) < 1e-6


def test_olahan_tanpa_rumus_dapat_dihitung_ulang_dari_data_paket(paket):
    # satu-satunya Olahan tanpa rumus: pertumbuhan ekonomi Jawa Tengah 2025 = 5,37 (catatan: dihitung dari PDRB ADHK)
    tanpa = [r for r in paket["rek"] if "olahan_tanpa_rumus_tertulis" in r["reason_codes"]]
    assert [(r["values"]["indikator_id"], r["values"]["wilayah_id"], r["values"]["periode"]) for r in tanpa] == [("pertumbuhan-ekonomi", "33", "2025")]
    tot = {t: s["total"] for t, s in _pdrb(paket)["33"].items()}
    assert round((tot[2025] / tot[2024] - 1) * 100, 2) == tanpa[0]["values"]["nilai"] == 5.37


def test_kamus_menandai_indikator_tanpa_nilai(paket):
    kam = [r["values"] for r in paket["rek"] if r["kind"] == "kamus_indikator"]
    md = [k for k in kam if k["ada_di_kamus"]]
    assert len(md) == paket["meta"]["kamus_data_md"]["jumlah_indikator"] == 70
    tanpa = [k for k in md if not k["punya_nilai_di_repo"]]
    assert len(tanpa) == paket["meta"]["kamus_data_md"]["tanpa_nilai_di_repo"]
    assert {"produksi-perikanan", "dana-desa", "koperasi-aktif"} <= {k["indikator_id"] for k in tanpa}
    assert next(k for k in md if k["indikator_id"] == "status-indeks-desa")["punya_nilai_di_repo"]  # lewat padanan desa-mandiri/maju/...


# ───────────────────────── bangun ulang = byte identik (hanya bila klon ada) ─────────────────────────
def test_bangun_ulang_dari_klon_byte_identik(paket, tmp_path):
    klon = Path(os.environ.get("KLON_GITHUB_KENDAL", KLON_BAWAAN))
    if not (klon / ".git").exists():
        pytest.skip(f"klon GitHub tidak ada di {klon}; set KLON_GITHUB_KENDAL untuk menjalankan uji ini")
    keluar = tmp_path / "paket"
    subprocess.run([sys.executable, "-I", str(SKRIP), "--klon", str(klon), "--komit", KOMIT, "--keluar", str(keluar), "--tanggal", paket["meta"]["sumber_repo"]["tanggal_ambil"]], check=True, capture_output=True)
    baru = next((keluar / "standar").glob("statistik-github-*"))
    assert (baru / "rekaman.jsonl").read_bytes() == paket["bytes"]
    assert (baru / "meta.json").read_bytes() == (paket["dir"] / "meta.json").read_bytes()
