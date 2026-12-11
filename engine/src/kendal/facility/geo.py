"""Validasi titik fasilitas terhadap batas Kendal (KS-12).

Catatan desain
--------------
Aturan (design.md bagian 4, "Validasi geografi"): titik harus jatuh di batas Kendal atau penyangga
lintas batas yang ditetapkan. Titik di luar batas atau di laut ditandai dan dikeluarkan dari akses,
bukan dibuang diam-diam (``registry`` menyimpannya di daftar ``dikeluarkan``).

``Boundary.classify(lon, lat)`` mengembalikan ``GeoResult(status, admin_code)`` dengan ``status``:
``di_dalam_batas``, ``penyangga_lintas_batas``, ``di_luar_batas``, ``di_laut`` (nilai yang sama dengan
``FacilityAsset.geo_status`` pada kontrak v4). ``admin_code`` (kode BIG desa/kelurahan) hanya terisi bila titik
di dalam batas.

Dua sumber batas:

* batas kabupaten asli BIG (``kendal-kabupaten.geojson`` dari arsip Atlas, dibaca saja) bila ada;
* batas desa/kelurahan 286 poligon di ``web/app/wilayah-data/batas-desa.json`` (terlacak di repo;
  koordinat dibulatkan 4 desimal, sekitar 11 m). Dipakai untuk mencari kode desa. Bila batas kabupaten
  asli tidak ada, batas kabupaten = gabungan poligon desa diperlebar ``ROUNDING_TOLERANCE_M`` (25 m)
  karena pembulatan menyisakan celah sempit. Toleransi ini mengganti kehilangan presisi berkas
  tersederhanakan; BUKAN pelonggaran tes.

Titik pada garis batas dua desa memakai kode terkecil. Titik di dalam kabupaten tetapi di luar semua
poligon desa (celah pembulatan) memakai desa terdekat dalam ``ROUNDING_TOLERANCE_M``; di luar itu tidak
mendapat kode dan ditandai ``admin_code_tidak_ditemukan`` oleh registri.

``di_laut`` hanya dapat ditentukan bila topeng laut (``sea``) diberikan. Tanpa topeng, titik di luar batas
ke arah laut tetap ``di_luar_batas`` (tidak ada tebakan).
"""

from dataclasses import dataclass
import json
import math
import os
from pathlib import Path

from shapely import prepare
from shapely.geometry import MultiPolygon, Point, Polygon, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROUNDING_TOLERANCE_M = 25.0
M_PER_DEGREE = 111_320.0
REPO_ROOT = Path(__file__).resolve().parents[4]
DESA_PATH = REPO_ROOT / "web" / "app" / "wilayah-data" / "batas-desa.json"
KABUPATEN_ATLAS_PATH = Path(r"E:\atlas-kendal-runtime\dunia-mentah-kabupaten\big\kendal-kabupaten.geojson")
ENV_KABUPATEN = "KENDAL_BATAS_KABUPATEN"

DI_DALAM, PENYANGGA, DI_LUAR, DI_LAUT = "di_dalam_batas", "penyangga_lintas_batas", "di_luar_batas", "di_laut"


@dataclass(frozen=True)
class GeoResult:
    status: str
    admin_code: str | None = None
    detail: str = ""


def haversine_m(lon1, lat1, lon2, lat2):
    """Jarak lingkaran besar (meter) antara dua titik WGS84."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dlam = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlam / 2) ** 2
    return 2 * 6_371_008.8 * math.asin(min(1.0, math.sqrt(a)))


def _ring_polygon(rings):
    shell, holes = rings[0], rings[1:]
    return Polygon(shell, holes)


def _village_geometry(multi):
    geometry = MultiPolygon([_ring_polygon(part) for part in multi])
    return geometry if geometry.is_valid else geometry.buffer(0)


class Boundary:
    """Batas kabupaten, desa/kelurahan dan (opsional) topeng laut."""

    def __init__(self, county, villages, *, buffer_m=0.0, sea=None, source=""):
        self.source = source
        self.county = county
        self.villages = list(villages)  # [(kode, geometri)]
        self.buffer_m = float(buffer_m or 0.0)
        self.sea = sea
        prepare(self.county)
        self._codes = [code for code, _ in self.villages]
        self._geoms = [geometry for _, geometry in self.villages]
        for geometry in self._geoms:
            prepare(geometry)
        self._tree = STRtree(self._geoms) if self._geoms else None
        self._buffered = None
        if self.buffer_m > 0:
            self._buffered = county.buffer(self.buffer_m / M_PER_DEGREE)
            prepare(self._buffered)
        if sea is not None:
            prepare(sea)

    @classmethod
    def from_villages(cls, villages, *, county=None, buffer_m=0.0, sea=None, source=""):
        """``villages``: iterable (kode, geometri shapely). Batas kabupaten bawaan = gabungan desa diperlebar."""
        villages = list(villages)
        if county is None:
            union = unary_union([g for _, g in villages])
            county = union.buffer(ROUNDING_TOLERANCE_M / M_PER_DEGREE)
        return cls(county, villages, buffer_m=buffer_m, sea=sea, source=source)

    @classmethod
    def load_default(cls, *, desa_path=None, county_path=None, buffer_m=0.0, sea=None):
        """Batas dari berkas repo (desa) dan batas kabupaten asli BIG bila terbaca (baca saja)."""
        desa_path = Path(desa_path) if desa_path else DESA_PATH
        data = json.loads(desa_path.read_text(encoding="utf-8"))
        villages = [(str(code), _village_geometry(multi)) for code, multi in data]
        county = None
        source = f"gabungan batas desa ({desa_path.name}) +{ROUNDING_TOLERANCE_M:g} m"
        chosen = county_path or os.environ.get(ENV_KABUPATEN) or KABUPATEN_ATLAS_PATH
        path = Path(chosen)
        if path.is_file():
            document = json.loads(path.read_text(encoding="utf-8"))
            county = unary_union([shape(f["geometry"]) for f in document["features"]])
            source = f"batas kabupaten BIG ({path.name}) + kode desa dari {desa_path.name}"
        return cls.from_villages(villages, county=county, buffer_m=buffer_m, sea=sea, source=source)

    def _village_code(self, point):
        if self._tree is None:
            return None
        hits = [self._codes[i] for i in self._tree.query(point, predicate="intersects")]
        if hits:
            return min(hits)
        tolerance = ROUNDING_TOLERANCE_M / M_PER_DEGREE
        near = [(point.distance(self._geoms[i]), self._codes[i]) for i in self._tree.query(point.buffer(tolerance))]
        near = [item for item in near if item[0] <= tolerance]
        return min(near)[1] if near else None

    def locate(self, lon, lat):
        """Kode desa untuk titik (tanpa memeriksa batas kabupaten) atau ``None``."""
        return self._village_code(Point(lon, lat))

    def classify(self, lon, lat):
        try:
            lon, lat = float(lon), float(lat)
        except (TypeError, ValueError):
            return GeoResult(DI_LUAR, None, "koordinat_bukan_angka")
        if not (math.isfinite(lon) and math.isfinite(lat)) or not (-180 <= lon <= 180 and -90 <= lat <= 90):
            return GeoResult(DI_LUAR, None, "koordinat_tidak_sah")
        point = Point(lon, lat)
        if self.county.covers(point):
            return GeoResult(DI_DALAM, self._village_code(point))
        if self.sea is not None and self.sea.covers(point):
            return GeoResult(DI_LAUT, None, "di_topeng_laut")
        if self._buffered is not None and self._buffered.covers(point):
            return GeoResult(PENYANGGA, None, f"dalam_penyangga_{self.buffer_m:g}_m")
        return GeoResult(DI_LUAR, None, "di_luar_batas_kabupaten")
