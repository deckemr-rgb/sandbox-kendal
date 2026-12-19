"""Uji berkas dunia game simulasi Kendal (scripts/bangun-dunia-permainan.py).

Jalankan: .venv\\Scripts\\python.exe -m pytest tests/permainan -q
Statistik dicetak lewat capsys.disabled() supaya tampil walau memakai -q.
"""

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[2]
SKRIP = ROOT / "scripts" / "bangun-dunia-permainan.py"
BERKAS = ROOT / "web" / "public" / "data" / "permainan" / "dunia-kendal.v1.json"
JENIS_TS = ROOT / "web" / "app" / "atlas" / "simulasi" / "permainan" / "mesin" / "jenis.ts"
EXTENT = (109.913, -7.215, 110.377, -6.719)  # lon_min, lat_min, lon_max, lat_max
RE_ID_ZONA = re.compile(r"^33\.24\.\d{2}\.\d{4}$")


def _families_dari_ts():
    teks = JENIS_TS.read_text(encoding="utf-8")
    blok = re.search(r"export const FAMILIES = \[(.*?)\] as const", teks, re.S).group(1)
    return tuple(re.findall(r'"([a-z_]+)"', blok))


FAMILIES = _families_dari_ts()


@pytest.fixture(scope="module")
def dunia():
    assert BERKAS.exists(), f"Berkas belum dibangun: jalankan {SKRIP}"
    return json.loads(BERKAS.read_text(encoding="utf-8"))


def _dalam_extent(lon, lat):
    return EXTENT[0] <= lon <= EXTENT[2] and EXTENT[1] <= lat <= EXTENT[3]


def _lapor(capsys, *baris):
    with capsys.disabled():
        print()
        for b in baris:
            print("  [lapor]", b)


def test_bentuk_dan_batas_ukuran(dunia):
    assert dunia["versi"] == "dunia-kendal-v1"
    assert dunia["tahunDasar"] == 2026
    assert set(dunia) == {"versi", "tahunDasar", "zones", "facilities", "waktu", "catatan"}
    assert set(dunia["waktu"]) == {"motor", "jalan"}
    for mode, m in dunia["waktu"].items():
        assert m["mode"] == mode and m["sumber"] == "jaringan_jalan"
    assert BERKAS.stat().st_size <= 5 * 1024 * 1024
    assert len(dunia["catatan"]) >= 8


def test_zona(dunia, capsys):
    zones = dunia["zones"]
    assert len(zones) == 286
    ids = [z["id"] for z in zones]
    assert len(set(ids)) == 286
    assert all(RE_ID_ZONA.match(i) for i in ids)
    assert ids == sorted(ids)
    for z in zones:
        assert _dalam_extent(z["lon"], z["lat"]), z
        assert z["id"].startswith(z["kecamatanId"] + ".")
        assert z["nama"] and z["kecamatan"]
        assert z["statusPenduduk"] == "diestimasi"
        assert isinstance(z["penduduk"], int) and z["penduduk"] >= 0
    positif = sum(1 for z in zones if z["penduduk"] > 0)
    assert positif > len(zones) / 2
    total = sum(z["penduduk"] for z in zones)
    _lapor(capsys, f"zona={len(zones)} penduduk_positif={positif} total_penduduk={total} "
                   f"kecamatan={len({z['kecamatanId'] for z in zones})}")


def test_fasilitas(dunia, capsys):
    zones = {z["id"] for z in dunia["zones"]}
    fas = dunia["facilities"]
    assert len(fas) > 0
    ids = [f["id"] for f in fas]
    assert len(set(ids)) == len(ids)
    per = {}
    for f in fas:
        assert f["zoneId"] in zones, f
        assert f["family"] in FAMILIES, f
        assert _dalam_extent(f["lon"], f["lat"]), f
        assert f["id"].endswith(":" + f["family"]) and f["id"].startswith("fas-")
        assert f["statusKapasitas"] == "asumsi"
        assert f.get("kapasitas") is None
        per[f["family"]] = per.get(f["family"], 0) + 1
    _lapor(capsys, f"fasilitas={len(fas)} per_keluarga=" + json.dumps(dict(sorted(per.items())), ensure_ascii=False))


def test_matriks_valid(dunia):
    n_zona, n_fas = len(dunia["zones"]), len(dunia["facilities"])
    for mode, m in dunia["waktu"].items():
        assert len(m["rows"]) == n_zona, mode
        for r in m["rows"]:
            assert len(r["f"]) == len(r["t"])
            assert all(isinstance(k, int) and 0 <= k < n_fas for k in r["f"])
            assert len(set(r["f"])) == len(r["f"])
            assert all(t >= 0 and t <= 45.0 for t in r["t"])


def test_jalan_kaki_tidak_lebih_cepat_dari_motor_di_jaringan_sama(dunia):
    """Untuk pasangan yang ada di kedua matriks, jalan kaki harus lebih lambat dari motor (kecepatan 4,5 < 15)."""
    motor, jalan = dunia["waktu"]["motor"]["rows"], dunia["waktu"]["jalan"]["rows"]
    lebih_cepat = total = 0
    for rm, rj in zip(motor, jalan):
        tm = dict(zip(rm["f"], rm["t"]))
        for f, t in zip(rj["f"], rj["t"]):
            if f in tm:
                total += 1
                lebih_cepat += t < tm[f] - 0.15
    assert total > 0
    assert lebih_cepat / total < 0.02, (lebih_cepat, total)


def _haversine_km(lon1, lat1, lon2, lat2):
    r, rad = 6371.0088, np.pi / 180
    h = np.sin((lat2 - lat1) * rad / 2) ** 2 + np.cos(lat1 * rad) * np.cos(lat2 * rad) * np.sin((lon2 - lon1) * rad / 2) ** 2
    return 2 * r * np.arcsin(np.sqrt(h))


def test_rasio_jaringan_terhadap_garis_lurus(dunia, capsys):
    zones, fas = dunia["zones"], dunia["facilities"]
    pasang = [(i, f, t) for i, r in enumerate(dunia["waktu"]["motor"]["rows"]) for f, t in zip(r["f"], r["t"])]
    assert len(pasang) >= 2000
    rng = np.random.default_rng(20261212)
    pilih = rng.choice(len(pasang), size=2000, replace=False)
    rasio = []
    for k in pilih:
        i, f, t = pasang[k]
        km = _haversine_km(zones[i]["lon"], zones[i]["lat"], fas[f]["lon"], fas[f]["lat"])
        garis_lurus = km * 1.3 / 25 * 60
        if garis_lurus >= 1.0:  # hindari pembagian dengan pasangan yang hampir berimpit
            rasio.append(t / garis_lurus)
    rasio = np.array(rasio)
    med, p5, p95 = np.percentile(rasio, [50, 5, 95])
    _lapor(capsys, f"rasio t_jaringan/(haversine*1.3/25*60) motor, n={len(rasio)}: median={med:.3f} p5={p5:.3f} p95={p95:.3f}")
    assert 0.6 <= med <= 2.0


def test_zona_tanpa_fasilitas(dunia, capsys):
    """Dilaporkan, bukan galat."""
    ringkas = {}
    for mode, m in dunia["waktu"].items():
        kosong = [dunia["zones"][i]["id"] for i, r in enumerate(m["rows"]) if not r["f"]]
        ringkas[mode] = len(kosong)
    _lapor(capsys, "zona tanpa fasilitas dalam 45 menit: " + json.dumps(ringkas),
           "pasangan per moda: " + json.dumps({k: sum(len(r["f"]) for r in m["rows"]) for k, m in dunia["waktu"].items()}))
    assert all(v >= 0 for v in ringkas.values())


def test_deterministik(tmp_path, capsys):
    hasil = []
    for k in range(2):
        out = tmp_path / f"dunia{k}.json"
        proses = subprocess.run([sys.executable, str(SKRIP), "--out", str(out)], cwd=ROOT,
                                capture_output=True, text=True, encoding="utf-8")
        assert proses.returncode == 0, proses.stderr[-2000:]
        hasil.append(hashlib.sha256(out.read_bytes()).hexdigest())
    assert hasil[0] == hasil[1]
    terpasang = hashlib.sha256(BERKAS.read_bytes()).hexdigest()
    _lapor(capsys, f"sha256 dua kali jalan sama: {hasil[0]}; sama dengan berkas terpasang: {hasil[0] == terpasang}")
    assert hasil[0] == terpasang
