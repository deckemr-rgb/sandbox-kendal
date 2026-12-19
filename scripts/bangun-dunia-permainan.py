#!/usr/bin/env python
"""Bangun berkas data statis dunia game simulasi Kendal.

Keluaran: ``web/public/data/permainan/dunia-kendal.v1.json`` (bentuk ``DuniaBerkas`` di
``web/app/atlas/simulasi/permainan/mesin/dunia.ts``). Deterministik: urutan zona = urut id, fasilitas =
urut id, kunci JSON terurut, tanpa cap waktu; dua kali jalan menghasilkan byte identik.

Sumber (hanya baca, semuanya lokal):
  * data-kendal/standar/fasilitas-f0a52b0b1245/fasilitas.json      (aset + keluarga layanan)
  * data-kendal/standar/penduduk/penduduk-desa-bcb70aee37618362/penduduk-desa.json
  * contracts/county/geography-index.json                          (nama desa/kecamatan)
  * web/app/wilayah-data/batas-desa.json                           (poligon desa -> titik pusat zona)
  * data-kendal/standar/jaringan/ed6584a15104/graf.npz (+ graf.meta.json)

Pemakaian: python scripts/bangun-dunia-permainan.py [--out BERKAS]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
from pathlib import Path

import numpy as np
from scipy.sparse import csgraph, csr_matrix
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "engine" / "src"))

from kendal.data.collectors.jaringan.graf import (  # noqa: E402  (jalur ditambahkan di atas)
    EARTH_RADIUS_M, ProfilKecepatan, RoadNetwork,
)

SUMBER = {
    "fasilitas": ROOT / "data-kendal/standar/fasilitas-f0a52b0b1245/fasilitas.json",
    "penduduk": ROOT / "data-kendal/standar/penduduk/penduduk-desa-bcb70aee37618362/penduduk-desa.json",
    "geografi": ROOT / "contracts/county/geography-index.json",
    "batas_desa": ROOT / "web/app/wilayah-data/batas-desa.json",
    "graf_dir": ROOT / "data-kendal/standar/jaringan/ed6584a15104",
}
KELUAR_BAWAAN = ROOT / "web/public/data/permainan/dunia-kendal.v1.json"

# Harus sama dengan FAMILIES di web/app/atlas/simulasi/permainan/mesin/jenis.ts.
FAMILIES = (
    "pendidikan", "kesehatan", "pasar_rakyat", "pemerintahan", "pelayanan_sosial", "budaya",
    "olahraga", "keselamatan", "kebencanaan", "transportasi", "utilitas", "rth",
)
STATUS_SAH = {"teramati", "diestimasi", "asumsi", "belum_tersedia"}
BATAS_MENIT = 45.0
KECEPATAN_JALAN_KM_JAM = 4.5
JALAN_M_PER_MENIT = KECEPATAN_JALAN_KM_JAM * 1000.0 / 60.0
KELAS_TANPA_PEJALAN = ("motorway", "motorway_link")
RE_ZONA = re.compile(r"^33\.24\.\d{2}\.\d{4}$")
CHUNK_DIJKSTRA = 16


# --------------------------------------------------------------------------------------------
# Geometri
# --------------------------------------------------------------------------------------------

def _baca_json(path: Path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def haversine_m(lon1, lat1, lon2, lat2):
    """Jarak haversine meter (R sama dengan graf), vektor numpy atau skalar."""
    rad = math.pi / 180.0
    lon1, lat1, lon2, lat2 = (np.asarray(v, dtype=np.float64) * rad for v in (lon1, lat1, lon2, lat2))
    h = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return EARTH_RADIUS_M * 2 * np.arcsin(np.sqrt(np.minimum(1.0, h)))


def _luas_dan_pusat(ring, kx):
    """Luas bertanda dan sentroid ring pada bidang lokal (x dikali kx)."""
    pts = [(p[0] * kx, p[1]) for p in ring]
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        k = x0 * y1 - x1 * y0
        a += k
        cx += (x0 + x1) * k
        cy += (y0 + y1) * k
    a *= 0.5
    if a == 0:
        return 0.0, 0.0, 0.0
    return a, cx / (6 * a), cy / (6 * a)


def _titik_dalam(x, y, rings):
    """Ganjil-genap atas semua ring (lubang ikut terhitung)."""
    dalam = False
    for ring in rings:
        n = len(ring)
        j = n - 1
        for i in range(n):
            xi, yi = ring[i][0], ring[i][1]
            xj, yj = ring[j][0], ring[j][1]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                dalam = not dalam
            j = i
    return dalam


def _titik_di_permukaan(poligon):
    """Titik di dalam poligon (outer + lubang): tengah interval terlebar pada garis pindai."""
    rings = poligon
    ys = [p[1] for r in rings for p in r]
    ymin, ymax = min(ys), max(ys)
    terbaik = None
    for frac in (0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9):
        y = ymin + (ymax - ymin) * frac
        xs = []
        for ring in rings:
            n = len(ring)
            for i in range(n):
                (x0, y0), (x1, y1) = ring[i][:2], ring[(i + 1) % n][:2]
                if (y0 > y) != (y1 > y):
                    xs.append(x0 + (y - y0) * (x1 - x0) / (y1 - y0))
        xs.sort()
        for a, b in zip(xs[0::2], xs[1::2]):
            if terbaik is None or (b - a) > terbaik[0]:
                terbaik = (b - a, (a + b) / 2, y)
        if terbaik is not None and frac == 0.5:
            break
    if terbaik is None:
        raise ValueError("Poligon tanpa interval dalam")
    return terbaik[1], terbaik[2]


def titik_pusat_desa(multipoligon):
    """(lon, lat, metode). Sentroid berbobot luas; bila jatuh di luar -> titik di permukaan bagian terbesar."""
    lat0 = np.mean([p[1] for poly in multipoligon for p in poly[0]])
    kx = math.cos(math.radians(lat0))
    total = sx = sy = 0.0
    luas_bagian = []
    for poly in multipoligon:
        luas = 0.0
        mx = my = 0.0
        for k, ring in enumerate(poly):
            a, cx, cy = _luas_dan_pusat(ring, kx)
            tanda = 1.0 if k == 0 else -1.0  # ring luar +, lubang -
            a = abs(a) * tanda
            luas += a
            mx += a * cx
            my += a * cy
        luas_bagian.append(luas)
        total += luas
        sx += mx
        sy += my
    lon, lat = sx / total / kx, sy / total
    semua_ring = [r for poly in multipoligon for r in poly]
    if _titik_dalam(lon, lat, semua_ring):
        return lon, lat, "sentroid"
    terbesar = multipoligon[int(np.argmax(luas_bagian))]
    plon, plat = _titik_di_permukaan(terbesar)
    return plon, plat, "titik_di_permukaan"


# --------------------------------------------------------------------------------------------
# Zona dan fasilitas
# --------------------------------------------------------------------------------------------

def muat_zona():
    penduduk = _baca_json(SUMBER["penduduk"])
    geo = _baca_json(SUMBER["geografi"])
    batas = _baca_json(SUMBER["batas_desa"])

    id_batas = [r[0] for r in batas]
    if len(id_batas) != len(set(id_batas)):
        raise ValueError("batas-desa.json: id desa ganda")
    poligon = {r[0]: r[1] for r in batas}
    desa_geo = {d["id"]: d for d in geo["desa"]}
    kec_geo = {k["id"]: k["nama"] for k in geo["kecamatan"]}
    kec_pend = {k["kecamatan_id"]: k["nama"] for k in penduduk["kecamatan"]}
    desa_pend = {d["desa_id"]: d for d in penduduk["desa"]}

    if not (set(desa_pend) == set(desa_geo) == set(poligon)):
        raise ValueError(
            "Himpunan id desa tak sama antar sumber: penduduk=%d geografi=%d batas=%d"
            % (len(desa_pend), len(desa_geo), len(poligon)))
    if kec_geo != kec_pend:
        raise ValueError("Nama kecamatan tak cocok antara geography-index dan penduduk-desa")

    zona, metode, selisih_nama, selisih_pusat = [], {"sentroid": 0, "titik_di_permukaan": 0}, [], []
    for zid in sorted(desa_pend):
        d = desa_pend[zid]
        g = desa_geo[zid]
        if d["nama"] != g["nama"]:
            selisih_nama.append((zid, d["nama"], g["nama"]))
        if d["kecamatan_id"] != g["districtId"]:
            raise ValueError(f"Kecamatan desa {zid} tak cocok: {d['kecamatan_id']} vs {g['districtId']}")
        status = d["quality"]
        if status not in STATUS_SAH:
            raise ValueError(f"Status penduduk tak sah pada {zid}: {status}")
        lon, lat, m = titik_pusat_desa(poligon[zid])
        metode[m] += 1
        selisih_pusat.append(float(haversine_m(lon, lat, g["centroidLon"], g["centroidLat"])))
        zona.append({
            "id": zid, "nama": d["nama"], "kecamatanId": d["kecamatan_id"],
            "kecamatan": kec_geo[d["kecamatan_id"]],
            "lon": round(lon, 5), "lat": round(lat, 5),
            "penduduk": int(d["estimasi_jiwa"]), "statusPenduduk": status,
        })
    info = {"metode_pusat": metode, "selisih_nama": selisih_nama,
            "selisih_pusat_m_median": float(np.median(selisih_pusat)),
            "selisih_pusat_m_maks": float(np.max(selisih_pusat)),
            "total_penduduk": sum(z["penduduk"] for z in zona),
            "tahun_penduduk": penduduk["tahun"]}
    return zona, info


def muat_fasilitas(id_zona):
    data = _baca_json(SUMBER["fasilitas"])
    fas, dilewati_koordinat, keluarga_luar, dilewati_zona = {}, 0, 0, []
    for a in data["aset"]:
        aset = a["asset"]
        titik = aset.get("entrance_points") or []
        if not titik or titik[0].get("lat") is None or titik[0].get("lon") is None:
            dilewati_koordinat += 1
            continue
        keluarga = sorted({s["family_id"] for s in a["services"]})
        for fam in keluarga:
            if fam not in FAMILIES:
                keluarga_luar += 1
                continue
            if aset["admin_code"] not in id_zona:
                dilewati_zona.append(f"{aset['asset_id']}:{fam}")
                continue
            fid = f"{aset['asset_id']}:{fam}"
            fas[fid] = {
                "id": fid, "nama": aset["name"], "family": fam,
                "lon": round(float(titik[0]["lon"]), 6), "lat": round(float(titik[0]["lat"]), 6),
                "zoneId": aset["admin_code"], "statusKapasitas": "asumsi",
            }
    if dilewati_zona:
        raise ValueError(f"{len(dilewati_zona)} fasilitas dengan admin_code di luar zona: {dilewati_zona[:3]}")
    daftar = [fas[k] for k in sorted(fas)]
    info = {"aset": len(data["aset"]), "pasangan": len(daftar), "dilewati_tanpa_koordinat": dilewati_koordinat,
            "pasangan_keluarga_luar_daftar": keluarga_luar,
            "atribusi": data["atribusi_sumber"], "tinjauan_lisensi": data["tinjauan_lisensi"]}
    return daftar, info


# --------------------------------------------------------------------------------------------
# Jaringan jalan
# --------------------------------------------------------------------------------------------

def csr_dari_segmen(n, a, b, menit, dua_arah_semua=False, way_dir=None):
    """CSR menit terarah; busur sejajar diambil yang terkecil (csr_matrix akan menjumlahkan duplikat)."""
    if dua_arah_semua:
        rows = np.concatenate([a, b]).astype(np.int64)
        cols = np.concatenate([b, a]).astype(np.int64)
        vals = np.concatenate([menit, menit])
    else:
        fwd, rev = way_dir != 2, way_dir != 1
        rows = np.concatenate([a[fwd], b[rev]]).astype(np.int64)
        cols = np.concatenate([b[fwd], a[rev]]).astype(np.int64)
        vals = np.concatenate([menit[fwd], menit[rev]])
    key = rows * n + cols
    order = np.argsort(key, kind="stable")
    key, vals = key[order], vals[order]
    mulai = np.flatnonzero(np.concatenate([[True], key[1:] != key[:-1]]))
    vals = np.minimum.reduceat(vals, mulai)
    key = key[mulai]
    return csr_matrix((vals, (key // n, key % n)), shape=(n, n))


def graf_moda(net: RoadNetwork):
    """(graf motor, graf jalan kaki, profil). Motor = konvensi resmi RoadNetwork.csr (profil usulan v0)."""
    profil = ProfilKecepatan()
    motor = net.csr(profil)
    kelas = np.array([str(c) for c in net.way_class])
    boleh = ~np.isin(kelas, KELAS_TANPA_PEJALAN)
    seg_ok = boleh[net.seg_way]
    a, b = net.seg_a[seg_ok], net.seg_b[seg_ok]
    menit = np.maximum(net.seg_len_m[seg_ok] / JALAN_M_PER_MENIT, 1e-9)
    jalan = csr_dari_segmen(net.n_nodes, a, b, menit, dua_arah_semua=True)
    return motor, jalan, profil


def komponen_terbesar(graph, kuat):
    if kuat:
        label = csgraph.connected_components(graph, directed=True, connection="strong")[1]
    else:
        label = csgraph.connected_components(graph, directed=False)[1]
    besar = np.bincount(label).argmax()
    return np.flatnonzero(label == besar)


def snap(net: RoadNetwork, simpul_boleh, lon, lat):
    """Simpul terdekat (di komponen terbesar) dan jarak haversine meter."""
    lat0 = float(np.mean(net.node_lat[simpul_boleh]))
    kx = math.cos(math.radians(lat0))
    pohon = cKDTree(np.column_stack([net.node_lon[simpul_boleh] * kx, net.node_lat[simpul_boleh]]))
    _, idx = pohon.query(np.column_stack([np.asarray(lon) * kx, np.asarray(lat)]))
    simpul = simpul_boleh[idx]
    jarak = haversine_m(lon, lat, net.node_lon[simpul], net.node_lat[simpul])
    return simpul, np.asarray(jarak)


def matriks_waktu(graph, net, mode, zona, fas):
    zlon = np.array([z["lon"] for z in zona]); zlat = np.array([z["lat"] for z in zona])
    flon = np.array([f["lon"] for f in fas]); flat = np.array([f["lat"] for f in fas])
    boleh = komponen_terbesar(graph, kuat=(mode == "motor"))
    zn, zd = snap(net, boleh, zlon, zlat)
    fn, fd = snap(net, boleh, flon, flat)
    zsnap_menit = zd / JALAN_M_PER_MENIT
    fsnap_menit = fd / JALAN_M_PER_MENIT

    sumber_unik = np.unique(zn)
    baris_sumber = {int(s): i for i, s in enumerate(sumber_unik)}
    kolom_unik, kolom_balik = np.unique(fn, return_inverse=True)
    D = np.empty((len(sumber_unik), len(kolom_unik)), dtype=np.float64)
    for awal in range(0, len(sumber_unik), CHUNK_DIJKSTRA):
        potong = sumber_unik[awal:awal + CHUNK_DIJKSTRA]
        d = csgraph.dijkstra(graph, directed=True, indices=potong, limit=BATAS_MENIT)
        D[awal:awal + len(potong)] = d[:, kolom_unik]

    rows = []
    for i in range(len(zona)):
        total = D[baris_sumber[int(zn[i])]][kolom_balik] + fsnap_menit + zsnap_menit[i]
        ok = np.flatnonzero(total <= BATAS_MENIT)  # inf otomatis gugur; indeks naik
        rows.append({"f": [int(k) for k in ok], "t": [round(float(v), 1) for v in total[ok]]})
    stat = {
        "simpul_komponen": int(len(boleh)), "simpul_total": int(net.n_nodes),
        "snap_zona_m_maks": float(zd.max()), "snap_zona_m_median": float(np.median(zd)),
        "snap_fasilitas_m_maks": float(fd.max()), "snap_fasilitas_m_median": float(np.median(fd)),
        "fasilitas_snap_di_atas_1km": int((fd > 1000).sum()),
        "pasangan": int(sum(len(r["f"]) for r in rows)),
        "zona_tanpa_fasilitas": int(sum(1 for r in rows if not r["f"])),
    }
    return {"mode": mode, "sumber": "jaringan_jalan", "rows": rows}, stat


# --------------------------------------------------------------------------------------------
# Rakitan
# --------------------------------------------------------------------------------------------

def bangun():
    zona, iz = muat_zona()
    id_zona = {z["id"] for z in zona}
    fas, ifa = muat_fasilitas(id_zona)

    meta_graf = _baca_json(SUMBER["graf_dir"] / "graf.meta.json")
    net = RoadNetwork.load(SUMBER["graf_dir"])
    motor_g, jalan_g, profil = graf_moda(net)
    mm, sm = matriks_waktu(motor_g, net, "motor", zona, fas)
    mj, sj = matriks_waktu(jalan_g, net, "jalan", zona, fas)

    per_keluarga = {}
    for f in fas:
        per_keluarga[f["family"]] = per_keluarga.get(f["family"], 0) + 1
    kec_txt = ", ".join(f"{k} {v}" for k, v in sorted(per_keluarga.items()))
    kecepatan = ", ".join(f"{k} {v}" for k, v in sorted(profil.kecepatan.items()))
    atribusi = ifa["atribusi"]

    catatan = [
        "Dibangun oleh scripts/bangun-dunia-permainan.py dari data lokal; tidak ada data yang diambil dari internet saat membangun.",
        "Lisensi dan atribusi: " + atribusi["revc-osm-java-20261129"]["atribusi"] + " (jaringan jalan dan proksi bangunan; lisensi ODbL 1.0, "
        "olahan Geofabrik, rilis OSM Java 2026-11-29). Lokasi fasilitas: " + atribusi["revc-overture-places-20261118"]["atribusi"]
        + " (lisensi " + atribusi["revc-overture-places-20261118"]["license"] + ").",
        "Tinjauan lisensi: " + ifa["tinjauan_lisensi"]["catatan"] + " Status: " + ifa["tinjauan_lisensi"]["status"] + ".",
        "Batas desa dari Badan Informasi Geospasial (BIG), olahan Atlas Kendal; izin publikasi tertulis BIG belum diverifikasi, untuk pemakaian lokal.",
        f"Penduduk: {len(zona)} desa, total {iz['total_penduduk']} jiwa, status diestimasi/ilustratif. Estimasi alokasi proporsional terhadap proksi bangunan OSM "
        f"(jumlah per kecamatan sama dengan Kecamatan Dalam Angka BPS {iz['tahun_penduduk']}); BUKAN data resmi BPS atau Dukcapil per desa.",
        f"Fasilitas: {ifa['aset']} aset menjadi {ifa['pasangan']} pasangan (aset, keluarga); dilewati karena tanpa koordinat: {ifa['dilewati_tanpa_koordinat']}; "
        f"keluarga di luar daftar: {ifa['pasangan_keluarga_luar_daftar']}. Per keluarga: {kec_txt}. Titik = titik pintu pertama aset. "
        "Kapasitas dan jam buka tidak tersedia di sumber; nilai bawaan ilustratif diisi pemuat (statusKapasitas asumsi).",
        f"Titik pusat zona: sentroid poligon desa berbobot luas (bidang lokal, lon dikoreksi cos lintang); jatuh di luar poligon pada "
        f"{iz['metode_pusat']['titik_di_permukaan']} desa, diganti titik di permukaan bagian terbesar (tengah interval terlebar pada garis pindai).",
        f"Waktu tempuh: Dijkstra pada graf jalan {meta_graf['format']} (OSM, {meta_graf['n_nodes']} simpul, {meta_graf['n_segments']} segmen, "
        f"payload_sha256 {meta_graf['meta']['payload_sha256'][:12]}) dari titik pusat zona ke titik fasilitas; hanya pasangan t <= {BATAS_MENIT:g} menit disimpan. "
        "Titik di luar jalan di-snap ke simpul terdekat pada komponen terhubung terbesar, lalu ditambah jalan kaki garis lurus "
        f"{KECEPATAN_JALAN_KM_JAM} km/jam (di kedua ujung).",
        f"Moda motor: profil kecepatan per kelas jalan {profil.profil_id} (ASUMSI berlabel '{profil.status}', belum dikalibrasi; km/jam): {kecepatan}; "
        f"kelas lain (living_street, track, unclassified, services) memakai bawaan {profil.bawaan:g}. Tag maxspeed tidak ada pada graf. Ruas searah dihormati. "
        "Tidak ada faktor jam, kemacetan, atau jenis permukaan.",
        f"Snap: jarak titik ke simpul jalan terdekat, median zona {sm['snap_zona_m_median']:.0f} m (maks {sm['snap_zona_m_maks']:.0f} m), "
        f"median fasilitas {sm['snap_fasilitas_m_median']:.0f} m (maks {sm['snap_fasilitas_m_maks']:.0f} m; {sm['fasilitas_snap_di_atas_1km']} fasilitas di atas 1 km, "
        "terjauh di tepi barat daya di luar cakupan jalan graf). Jarak snap dikonversi ke waktu jalan kaki dan ikut dihitung.",
        f"Moda jalan: {KECEPATAN_JALAN_KM_JAM} km/jam pada semua ruas selain motorway dan motorway_link; arah searah diabaikan (pejalan dua arah).",
        "Asumsi dan keterbatasan: tidak ada hambatan sungai, rel kereta, jembatan, arungan, maupun gerbang tol (motorway dianggap dapat dilalui motor); "
        "tidak ada angkutan umum dan mobil (moda itu memakai garis lurus x kelokan di mesin); pusat desa bukan lokasi rumah sebenarnya.",
        f"Cakupan matriks motor: {sm['pasangan']} pasangan; zona tanpa fasilitas dalam {BATAS_MENIT:g} menit: {sm['zona_tanpa_fasilitas']}. "
        f"Matriks jalan kaki: {sj['pasangan']} pasangan; zona tanpa fasilitas: {sj['zona_tanpa_fasilitas']}.",
    ]
    berkas = {
        "versi": "dunia-kendal-v1", "tahunDasar": 2026, "zones": zona, "facilities": fas,
        "waktu": {"motor": mm, "jalan": mj}, "catatan": catatan,
    }
    laporan = {"zona": iz, "fasilitas": ifa | {"per_keluarga": per_keluarga}, "motor": sm, "jalan": sj}
    return berkas, laporan


def serialisasi(berkas) -> bytes:
    teks = json.dumps(berkas, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return (teks + "\n").encode("utf-8")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", type=Path, default=KELUAR_BAWAAN)
    ap.add_argument("--ringkas", action="store_true", help="cetak ringkasan JSON ke stdout")
    args = ap.parse_args(argv)
    berkas, laporan = bangun()
    data = serialisasi(berkas)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(data)
    print(f"{args.out}  {len(data)} bita  sha256={hashlib.sha256(data).hexdigest()}")
    if args.ringkas:
        print(json.dumps(laporan, ensure_ascii=False, indent=2, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
