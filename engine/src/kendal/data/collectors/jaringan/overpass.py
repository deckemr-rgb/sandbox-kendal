"""Penyangga lintas batas dari Overpass: perencanaan kotak kecil dan pembacaan respons (KS-13).

Status pengambilan nyata (allowlist kendal-v2 cf42ffd, 2026-12-11): ``robots.txt`` overpass-api.de
melarang ``/api/`` (jalur kueri) dan halaman kebijakan tidak terbaca, sehingga klien KS-10 akan
menjawab ``dilarang_robots`` pada pengambilan nyata. Modul ini hanya kerangka yang diuji terhadap
rekaman sintetis; tidak ada jalan memutar.

Perencanaan: kotak kabupaten diperluas ``jarak_km`` (bawaan 15 km), dipecah menjadi sel
``sel_derajat`` (bawaan 0,1 derajat, sekitar 11 km, kueri kecil berbatas kotak), dan sel yang
seluruhnya berada di dalam kotak graf REV-C dilewati (sudah tercakup). Satu sel = satu kueri
``GET`` dengan ``bbox`` global dan ``out body qt``.
"""

from collections import Counter
from dataclasses import dataclass
import math
import re
from urllib.parse import quote

from .graf import WaySpec

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
_EXCLUDED_CLASS = ("path|footway|steps|cycleway|pedestrian|bridleway|corridor|construction|proposed|"
                   "abandoned|disused|raceway")
_MAXSPEED = re.compile(r"(\d+)(?:\s*km/h)?")
_PRIVATE = ("no", "private", "destination")
_PRIVATE_SERVICE = ("driveway", "parking_aisle", "drive-through")
_EXCLUDED_SET = frozenset(_EXCLUDED_CLASS.split("|"))
KM_PER_DERAJAT = 111.32


@dataclass(frozen=True)
class Tile:
    ix: int
    iy: int
    south: float
    west: float
    north: float
    east: float

    @property
    def tile_id(self):
        return f"{self.ix:03d}-{self.iy:03d}"


def expand_bbox(bbox, km):
    """Kotak (minx, miny, maxx, maxy) diperluas ``km`` ke semua sisi (aproksimasi lintang tengah)."""
    minx, miny, maxx, maxy = bbox
    dlat = km / KM_PER_DERAJAT
    dlon = km / (KM_PER_DERAJAT * math.cos(math.radians((miny + maxy) / 2)))
    return minx - dlon, miny - dlat, maxx + dlon, maxy + dlat


def _inside(tile, covered):
    cx0, cy0, cx1, cy1 = covered
    return tile.west >= cx0 and tile.east <= cx1 and tile.south >= cy0 and tile.north <= cy1


def plan_tiles(target_bbox, covered_bbox=None, *, sel_derajat=0.1):
    """Sel kueri yang menutup ``target_bbox`` dan belum seluruhnya berada di ``covered_bbox``."""
    minx, miny, maxx, maxy = target_bbox
    nx = max(1, math.ceil((maxx - minx) / sel_derajat - 1e-9))
    ny = max(1, math.ceil((maxy - miny) / sel_derajat - 1e-9))
    tiles = []
    for iy in range(ny):
        for ix in range(nx):
            tile = Tile(ix, iy, round(miny + iy * sel_derajat, 7), round(minx + ix * sel_derajat, 7),
                        round(min(maxy, miny + (iy + 1) * sel_derajat), 7),
                        round(min(maxx, minx + (ix + 1) * sel_derajat), 7))
            if covered_bbox is not None and _inside(tile, covered_bbox):
                continue
            tiles.append(tile)
    return tiles


def build_query(tile):
    """Teks kueri Overpass QL berbatas kotak (ways berkelas jalan raya kendaraan + simpulnya)."""
    return (f'[out:json][timeout:60][bbox:{tile.south},{tile.west},{tile.north},{tile.east}];'
            f'(way["highway"]["highway"!~"^({_EXCLUDED_CLASS})$"];>;);out body qt;')


def build_url(tile, base=OVERPASS_URL):
    return f"{base}?data={quote(build_query(tile), safe='')}"


def _routable(tags):
    highway = tags.get("highway")
    if not highway or highway in _EXCLUDED_SET:
        return False
    access = tags.get("motor_vehicle", tags.get("motorcar", tags.get("vehicle", tags.get("access"))))
    return access not in _PRIVATE and tags.get("service") not in _PRIVATE_SERVICE


def parse_overpass(document):
    """(daftar ``WaySpec``, ringkasan) dari JSON Overpass. Aturan akses/arah sama dengan pipa REV-C."""
    elements = document.get("elements") or []
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in elements if e.get("type") == "node"}
    ways, skipped = [], Counter()
    for element in elements:
        if element.get("type") != "way":
            continue
        tags = element.get("tags") or {}
        if not _routable(tags):
            skipped["bukan_jalan_kendaraan"] += 1
            continue
        refs = element.get("nodes") or []
        if any(ref not in nodes for ref in refs) or len(refs) < 2:
            skipped["simpul_hilang_atau_kurang_dari_dua"] += 1
            continue
        reverse = tags.get("oneway") == "-1"
        oneway = reverse or tags.get("oneway") in ("yes", "1", "true") or (
            tags.get("junction") == "roundabout" and tags.get("oneway") != "no")
        match = _MAXSPEED.fullmatch(tags.get("maxspeed", ""))
        speed = int(match[1]) if match and 4 <= int(match[1]) <= 130 else None
        ways.append(WaySpec(
            way_id=f"osm:way/{element['id']}", kelas=tags["highway"],
            arah="reverse" if reverse else "forward" if oneway else "both", maxspeed=speed,
            points=tuple((ref, *nodes[ref]) for ref in refs), sumber="overpass"))
    base = (document.get("osm3s") or {}).get("timestamp_osm_base")
    return ways, {"jumlah_way": len(ways), "dilewati": dict(skipped), "timestamp_osm_base": base}

