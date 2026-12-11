"""Kolektor POI OpenStreetMap lewat Overpass (KS-12): pemerintahan, olahraga, budaya, sosial, keselamatan,
tempat ibadah, taman, terminal, utilitas, dan tempat evakuasi yang ditandai eksplisit.

Overpass hanya untuk kueri kecil berbatas kotak dan satu permintaan aktif per domain (klien KS-10 menegakkan
jeda dan kunci domain). ``overpass-api.de`` berstatus ``ditahan_tos_belum_dibaca`` di allowlist dan kontak
User-Agent belum ditetapkan, sehingga pengambilan langsung ditolak: tugas tercatat sebagai kesenjangan.
Jalur bawaan POI tetap JSON REV-C lokal (``revc.py``); kolektor ini melengkapi penyangga lintas batas dan memberi
sumber tag (jam buka, agama tempat ibadah) bila diizinkan.

Hanya tag whitelist yang dibaca: ``name``, tag klasifikasi (``amenity``, ``leisure``, ``tourism``, ``railway``,
``aeroway``, ``emergency``, ``religion``) dan ``opening_hours``. Tag ``operator``, ``contact:*``, ``phone``,
``email``, ``website`` dan sejenisnya TIDAK dibaca. Nilai ``opening_hours`` diurai konservatif
(``parse_opening_hours``); format yang tidak dikenal dibiarkan kosong, bukan ditebak. Kapasitas tidak dibaca
dari OSM (arti tag ``capacity`` tidak seragam).
"""

import json
import re
from urllib.parse import quote

from .common import FasilitasSourceCollector, make_record, to_float

BASE_URL = "https://overpass-api.de/api/interpreter"

# (kunci, nilai) -> kategori katalog
TAG_CATEGORY = {
    ("amenity", "townhall"): "townhall", ("amenity", "community_centre"): "community_centre",
    ("amenity", "social_facility"): "social_facility", ("amenity", "fire_station"): "fire_station",
    ("amenity", "police"): "police", ("amenity", "library"): "library", ("amenity", "theatre"): "theatre",
    ("amenity", "arts_centre"): "arts_centre", ("amenity", "bus_station"): "bus_station",
    ("amenity", "ferry_terminal"): "ferry_terminal", ("amenity", "shelter"): "shelter",
    ("amenity", "toilets"): "toilets", ("amenity", "drinking_water"): "drinking_water",
    ("amenity", "marketplace"): "marketplace", ("amenity", "courthouse"): "courthouse",
    ("leisure", "park"): "park", ("leisure", "garden"): "garden", ("leisure", "playground"): "playground",
    ("leisure", "pitch"): "pitch", ("leisure", "sports_centre"): "sports_centre",
    ("leisure", "stadium"): "stadium", ("leisure", "swimming_pool"): "swimming_pool",
    ("leisure", "fitness_centre"): "fitness_centre", ("tourism", "museum"): "museum",
    ("railway", "station"): "railway_station", ("aeroway", "aerodrome"): "aerodrome",
    ("emergency", "assembly_point"): "assembly_point",
    ("amenity", "school"): "school", ("amenity", "kindergarten"): "kindergarten",
    ("amenity", "college"): "college", ("amenity", "university"): "university",
    ("amenity", "hospital"): "hospital", ("amenity", "clinic"): "clinic", ("amenity", "doctors"): "doctors",
    ("amenity", "pharmacy"): "pharmacy",
}
WORSHIP_BY_RELIGION = {"muslim": "muslim_place_of_worship", "christian": "christian_place_of_worship",
                       "buddhist": "buddhist_place_of_worship", "hindu": "hindu_place_of_worship"}
CLASS_KEYS = ("amenity", "leisure", "tourism", "railway", "aeroway", "emergency")

_DAYS = {"mo": "sen", "tu": "sel", "we": "rab", "th": "kam", "fr": "jum", "sa": "sab", "su": "min"}
_ORDER = ("mo", "tu", "we", "th", "fr", "sa", "su")
_RULE = re.compile(
    r"^(?P<days>(?:mo|tu|we|th|fr|sa|su)(?:-(?:mo|tu|we|th|fr|sa|su))?(?:,(?:mo|tu|we|th|fr|sa|su)(?:-(?:mo|tu|we|th|fr|sa|su))?)*)"
    r"\s+(?P<open>[0-2]\d:[0-5]\d)-(?P<close>[0-2]\d:[0-5]\d)$")


def parse_opening_hours(text):
    """Jadwal ``[{day, open, close}]`` dari subset ``opening_hours`` OSM, atau ``None`` bila tak dikenal.

    Didukung: ``24/7`` dan aturan ``Mo-Fr 07:00-14:00; Sa 07:00-12:00`` (satu rentang jam per aturan, hari tunggal,
    rentang atau daftar). Libur ("PH"), bulan, "off", beberapa rentang jam per hari dan semua bentuk lain
    menghasilkan ``None``: tidak ada tebakan.
    """
    if not isinstance(text, str) or not text.strip():
        return None
    value = text.strip().lower()
    if value == "24/7":
        return [{"day": _DAYS[d], "open": "00:00", "close": "24:00"} for d in _ORDER]
    rows = {}
    for part in value.split(";"):
        match = _RULE.match(part.strip())
        if not match:
            return None
        if match["open"] >= match["close"] and match["close"] != "00:00":
            return None
        for chunk in match["days"].split(","):
            first, _, last = chunk.partition("-")
            span = [first] if not last else list(_ORDER[_ORDER.index(first):_ORDER.index(last) + 1])
            if last and _ORDER.index(first) > _ORDER.index(last):
                return None
            for day in span:
                if _DAYS[day] in rows:
                    return None  # dua aturan untuk hari yang sama: ambigu
                rows[_DAYS[day]] = {"day": _DAYS[day], "open": match["open"], "close": match["close"]}
    order = [_DAYS[d] for d in _ORDER]
    return [rows[d] for d in order if d in rows] or None


def classify_tags(tags):
    """Kategori katalog dari tag OSM, atau ``None``. Tempat ibadah memakai tag agama bila ada."""
    if tags.get("amenity") == "place_of_worship":
        return WORSHIP_BY_RELIGION.get(str(tags.get("religion", "")).lower(), "place_of_worship")
    for key in CLASS_KEYS:
        category = TAG_CATEGORY.get((key, str(tags.get(key, "")).lower()))
        if category:
            return category
    return None


def overpass_query(bbox):
    south, west, north, east = bbox
    box = f"({south:.5f},{west:.5f},{north:.5f},{east:.5f})"
    amenity = "|".join(sorted({v for (k, v) in TAG_CATEGORY if k == "amenity"} | {"place_of_worship"}))
    leisure = "|".join(sorted(v for (k, v) in TAG_CATEGORY if k == "leisure"))
    return ("[out:json][timeout:60];("
            f'nwr["amenity"~"^({amenity})$"]{box};'
            f'nwr["leisure"~"^({leisure})$"]{box};'
            f'nwr["tourism"="museum"]{box};nwr["railway"="station"]{box};'
            f'nwr["aeroway"="aerodrome"]{box};nwr["emergency"="assembly_point"]{box};'
            ");out center tags;")


class OverpassCollector(FasilitasSourceCollector):
    key = "osm-overpass"
    publisher = "OpenStreetMap contributors (Overpass API)"
    title = "POI fasilitas publik Kendal dari OpenStreetMap (kueri berbatas kotak)"
    filename = "osm-overpass-poi-kendal.json"
    requested_data = "POI OSM berbatas kotak Kendal: pemerintahan, olahraga, budaya, sosial, keselamatan, ibadah, taman, terminal, utilitas"
    source_rank = 1
    unverified_address = False
    license_text = "ODbL 1.0 (OpenStreetMap contributors)"

    def __init__(self, client=None, *, bbox, base_url=BASE_URL, **kwargs):
        super().__init__(client, **kwargs)
        self.bbox = tuple(bbox)
        self.url = f"{base_url}?data={quote(overpass_query(self.bbox), safe='')}"

    def attribution(self, artifact):
        base = super().attribution(artifact)
        base["atribusi"] = "© OpenStreetMap contributors, ODbL 1.0"
        return base

    def normalize(self, artifact):
        data = json.loads(artifact.file_path.read_bytes().decode("utf-8-sig"))
        elements = data.get("elements", []) if isinstance(data, dict) else data
        stat = self._stat(artifact)
        source_id = self.source_id(artifact)
        records = []
        for index, element in enumerate(elements, start=1):
            stat["baris_dibaca"] += 1
            tags = element.get("tags") or {}
            kind, ident = element.get("type"), element.get("id")
            if kind not in ("node", "way", "relation") or ident is None:
                continue
            name = tags.get("name")
            if not self.pii_gate(artifact, [str(name or "")]):
                continue
            center = element if kind == "node" else (element.get("center") or {})
            lon, lat = to_float(center.get("lon")), to_float(center.get("lat"))
            if lon is None or lat is None:
                stat["baris_tanpa_koordinat"] += 1
                lon = lat = None
            category = classify_tags(tags)
            if category is None:
                stat["baris_kategori_tidak_dikenal"] = stat.get("baris_kategori_tidak_dikenal", 0) + 1
                continue
            records.append(make_record(
                artifact.task_id, f"elemen {index}", object_ref=f"osm:{kind}/{ident}", source_id=source_id,
                source_rank=self.source_rank, name=(str(name).strip() if name else None), category=category,
                lon=lon, lat=lat, schedule=parse_opening_hours(tags.get("opening_hours"))))
        return records
