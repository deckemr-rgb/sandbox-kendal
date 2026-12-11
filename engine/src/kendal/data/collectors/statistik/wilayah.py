"""Rekonsiliasi kode wilayah Kendal: 20 kecamatan dan 286 desa/kelurahan (KS-11).

Catatan desain
--------------
Sumbernya tiga: indeks wilayah proyek (``contracts/county/geography-index.json``, kode
Kemendagri), batas administrasi BIG (GeoJSON lokal; hanya nama dan ``tipadm``, tanpa kode),
dan jumlah desa/kelurahan per kecamatan dari Podes (tabel 1.1.3 KDA 2026). Pemeriksaan:

1. Struktur kode: 20 kecamatan ``33.24.01``..``33.24.20`` berurutan, 286 desa ``33.24.KK.NNNN``
   berawalan kode kecamatannya, tanpa kode ganda; 266 Desa + 20 Kelurahan (PRD 3.2).
2. Padanan BIG (tidak bergantung pada kode): tiap kecamatan indeks punya tepat satu poligon BIG
   bernama sama; tiap desa indeks punya tepat satu poligon BIG bernama sama yang MEMUAT titik
   pusatnya; titik itu juga berada dalam poligon kecamatan induknya; ``tipadm`` 1 = Desa,
   2 = Kelurahan; tidak ada poligon BIG yang tersisa.
3. Jumlah desa/kelurahan per kecamatan indeks = jumlah menurut Podes (tepi laut + bukan tepi laut)
   2025, total 286.

Setiap ketidakcocokan menjadi ``Selisih`` (tidak diperbaiki diam-diam). Yang TIDAK dapat
diperiksa di sini dicatat sebagai ``tidak_diperiksa`` oleh pemanggil: padanan kode desa
BPS-Kemendagri dan kode Kemendagri terhadap Kepmendagri (sumber itu belum diambil).
"""

from collections import defaultdict
from dataclasses import dataclass
import re

KODE_KECAMATAN = re.compile(r"33\.24\.(\d{2})")
KODE_DESA = re.compile(r"33\.24\.(\d{2})\.(\d{4})")
TIPADM = {1: "Desa", 2: "Kelurahan"}
HARAPAN = {"kecamatan": 20, "desa": 286, "Desa": 266, "Kelurahan": 20}


@dataclass(frozen=True)
class Selisih:
    tingkat: str
    id: str
    nama: str
    jenis: str
    detail: str = ""

    def to_dict(self):
        return {"tingkat": self.tingkat, "id": self.id, "nama": self.nama, "jenis": self.jenis,
                "detail": self.detail}


def _polys(geometry):
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiPolygon":
        return geometry["coordinates"]
    raise ValueError("geometri bukan Polygon/MultiPolygon")


def _in_ring(point, ring):
    x, y = point
    inside = False
    for i in range(len(ring)):
        x1, y1 = ring[i][:2]
        x2, y2 = ring[(i + 1) % len(ring)][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def memuat(geometry, point):
    """Titik (bujur, lintang) di dalam poligon (lubang diperhitungkan)."""
    return any(_in_ring(point, poly[0]) and not any(_in_ring(point, hole) for hole in poly[1:])
               for poly in _polys(geometry))


def bbox(geometry):
    xs = [c[0] for poly in _polys(geometry) for ring in poly for c in ring]
    ys = [c[1] for poly in _polys(geometry) for ring in poly for c in ring]
    return [round(min(xs), 5), round(min(ys), 5), round(max(xs), 5), round(max(ys), 5)]


def _fitur(geojson):
    return [{"nama": f["properties"].get("nama"), "tipadm": f["properties"].get("tipadm"),
             "geometry": f["geometry"]} for f in geojson["features"]]


def struktur_kode(indeks):
    out = []
    kec = indeks.get("kecamatan", [])
    desa = indeks.get("desa", [])
    if len(kec) != HARAPAN["kecamatan"]:
        out.append(Selisih("kecamatan", "-", "-", "jumlah_kecamatan_bukan_20", str(len(kec))))
    if len(desa) != HARAPAN["desa"]:
        out.append(Selisih("desa", "-", "-", "jumlah_desa_bukan_286", str(len(desa))))
    seen = set()
    for row in kec:
        m = KODE_KECAMATAN.fullmatch(row["id"])
        if not m:
            out.append(Selisih("kecamatan", row["id"], row["nama"], "format_kode_kecamatan_tidak_sah"))
        if row["id"] in seen:
            out.append(Selisih("kecamatan", row["id"], row["nama"], "kode_ganda"))
        seen.add(row["id"])
    expected = {f"33.24.{n:02d}" for n in range(1, 21)}
    for missing in sorted(expected - seen):
        out.append(Selisih("kecamatan", missing, "-", "kode_kecamatan_tidak_ada_dalam_urutan_01_20"))
    for extra in sorted(seen - expected):
        out.append(Selisih("kecamatan", extra, "-", "kode_kecamatan_di_luar_urutan_01_20"))
    seen_d = set()
    for row in desa:
        m = KODE_DESA.fullmatch(row["id"])
        if not m:
            out.append(Selisih("desa", row["id"], row["nama"], "format_kode_desa_tidak_sah"))
        elif row.get("districtId") != f"33.24.{m.group(1)}":
            out.append(Selisih("desa", row["id"], row["nama"], "awalan_kode_bukan_kecamatan_induk",
                               f"districtId={row.get('districtId')}"))
        if row["id"] in seen_d:
            out.append(Selisih("desa", row["id"], row["nama"], "kode_ganda"))
        seen_d.add(row["id"])
        if row.get("districtId") not in seen:
            out.append(Selisih("desa", row["id"], row["nama"], "kecamatan_induk_tidak_ada", str(row.get("districtId"))))
    counts = {kind: sum(1 for r in desa if r.get("kind") == kind) for kind in ("Desa", "Kelurahan")}
    for kind in ("Desa", "Kelurahan"):
        if counts[kind] != HARAPAN[kind]:
            out.append(Selisih("desa", "-", "-", f"jumlah_{kind.lower()}_bukan_{HARAPAN[kind]}", str(counts[kind])))
    return out, counts


def padanan_big(indeks, kecamatan_geojson, desa_geojson):
    """Cocokkan indeks ke poligon BIG tanpa memakai kode. Mengembalikan daftar ``Selisih``."""
    out = []
    kec_features = _fitur(kecamatan_geojson)
    by_kec = defaultdict(list)
    for f in kec_features:
        by_kec[f["nama"]].append(f)
    kec_geom = {}
    for row in indeks["kecamatan"]:
        found = by_kec.get(row["nama"], [])
        if len(found) != 1:
            out.append(Selisih("kecamatan", row["id"], row["nama"], "poligon_big_kecamatan_tidak_tunggal",
                               str(len(found))))
            continue
        kec_geom[row["id"]] = found[0]["geometry"]
        if not memuat(found[0]["geometry"], (row["centroidLon"], row["centroidLat"])):
            out.append(Selisih("kecamatan", row["id"], row["nama"], "titik_pusat_di_luar_poligon_big"))
    for name in sorted(set(by_kec) - {r["nama"] for r in indeks["kecamatan"]}):
        out.append(Selisih("kecamatan", "-", name, "poligon_big_tanpa_kecamatan_indeks"))
    desa_features = _fitur(desa_geojson)
    by_name = defaultdict(list)
    for index, f in enumerate(desa_features):
        by_name[f["nama"]].append((index, f))
    used = set()
    for row in indeks["desa"]:
        point = (row["centroidLon"], row["centroidLat"])
        hits = [(i, f) for i, f in by_name.get(row["nama"], []) if memuat(f["geometry"], point)]
        if len(hits) != 1:
            out.append(Selisih("desa", row["id"], row["nama"], "poligon_big_desa_tidak_tunggal",
                               f"kandidat_nama={len(by_name.get(row['nama'], []))} memuat_titik={len(hits)}"))
            continue
        index, feature = hits[0]
        if index in used:
            out.append(Selisih("desa", row["id"], row["nama"], "poligon_big_dipakai_dua_desa"))
        used.add(index)
        if TIPADM.get(feature["tipadm"]) != row.get("kind"):
            out.append(Selisih("desa", row["id"], row["nama"], "jenis_tidak_cocok_tipadm",
                               f"indeks={row.get('kind')} big_tipadm={feature['tipadm']}"))
        parent = kec_geom.get(row.get("districtId"))
        if parent is None or not memuat(parent, point):
            out.append(Selisih("desa", row["id"], row["nama"], "titik_pusat_di_luar_poligon_kecamatan_induk"))
    for index, feature in enumerate(desa_features):
        if index not in used:
            out.append(Selisih("desa", "-", feature["nama"], "poligon_big_desa_tidak_terpakai"))
    return out


def padanan_podes(indeks, tabel_podes):
    """Jumlah desa/kelurahan per kecamatan menurut indeks vs Podes 2025 (kolom 2 + kolom 5)."""
    from .pdf_kda import angka_id

    out = []
    per_kec = defaultdict(int)
    for row in indeks["desa"]:
        per_kec[row["districtId"]] += 1
    names = {row["nama"]: row["id"] for row in indeks["kecamatan"]}
    total = 0
    for nama, tokens in tabel_podes.baris.items():
        podes = int(angka_id(tokens[2]) + angka_id(tokens[5]))
        total += podes
        kode = names.get(nama)
        if kode is None:
            out.append(Selisih("kecamatan", "-", nama, "kecamatan_podes_tidak_ada_di_indeks"))
        elif per_kec[kode] != podes:
            out.append(Selisih("kecamatan", kode, nama, "jumlah_desa_beda_dari_podes",
                               f"indeks={per_kec[kode]} podes_2025={podes}"))
    if total != HARAPAN["desa"]:
        out.append(Selisih("desa", "-", "-", "total_desa_podes_bukan_286", str(total)))
    return out


def rekonsiliasi(indeks, kecamatan_geojson, desa_geojson, tabel_podes=None):
    """Seluruh pemeriksaan. Mengembalikan ``(selisih, ringkasan)``; ringkasan tanpa data pribadi."""
    selisih, counts = struktur_kode(indeks)
    selisih += padanan_big(indeks, kecamatan_geojson, desa_geojson)
    podes = "tidak_diperiksa:tabel_podes_tidak_tersedia"
    if tabel_podes is not None:
        selisih += padanan_podes(indeks, tabel_podes)
        podes = "diperiksa"
    ringkasan = {
        "kecamatan": len(indeks.get("kecamatan", [])),
        "desa_kelurahan": len(indeks.get("desa", [])),
        "desa": counts["Desa"],
        "kelurahan": counts["Kelurahan"],
        "poligon_big_kecamatan": len(kecamatan_geojson["features"]),
        "poligon_big_desa": len(desa_geojson["features"]),
        "jumlah_selisih": len(selisih),
        "perbandingan_podes": podes,
        "tidak_diperiksa": [
            "padanan_kode_desa_bps_kemendagri:tabel_padanan_belum_diambil",
            "kode_kemendagri_terhadap_kepmendagri:sumber_belum_diambil",
        ],
    }
    return selisih, ringkasan
