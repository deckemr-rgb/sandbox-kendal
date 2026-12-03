"""Build the local REV-C spatial index from pinned, read-only source files."""
import argparse
from base64 import b64decode
from collections import Counter, defaultdict
from datetime import datetime
from hashlib import file_digest, sha256
import json
from math import hypot, floor
from pathlib import Path
import re
import sys
from unicodedata import normalize

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--atlas", type=Path, required=True)
parser.add_argument("--deps", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--direct-osm", action="store_true", help="Re-extract from the PBF instead of the pinned Atlas intermediate")
args = parser.parse_args()
sys.path.insert(0, str(args.deps.resolve(strict=True)))

import numpy as np
import osmium
import pyproj
import pyarrow.parquet as parquet
import rasterio
from rasterio.enums import Resampling
from rasterio.features import shapes
from rasterio.transform import from_bounds
from rasterio.warp import reproject
from shapely import force_2d, from_wkb, make_valid, prepare, union_all
from shapely.geometry import LineString, Point, Polygon, box, mapping, shape
from shapely.ops import transform
from shapely.strtree import STRtree

CUTOFF = datetime.fromisoformat("2026-11-30T23:59:59+07:00")
GEO = "kendal-big-atlas-2026-12-03"
OSM = "osm-java-20261129"
BIG = "big-kendal-archive"
COVER = "esa-worldcover-2021-v200"
OVERTURE = "overture-places-20261118"
root = args.atlas.resolve(strict=True)
raw = root / "dunia-mentah-kabupaten"
out = args.output.resolve()
repo = Path(__file__).resolve().parents[3]
if out.is_relative_to(root) or not out.is_relative_to(repo / ".runtime"):
    raise ValueError("Output must be in this worktree's private .runtime, outside Atlas")
entries = {item["jalur"]: item for item in json.loads((raw / "manifest-sumber.json").read_bytes())["entri"]}
sources = []


def digest(path):
    with path.open("rb") as fp:
        return file_digest(fp, "sha256").hexdigest()


def checked(relative):
    path = (raw / relative).resolve(strict=True)
    item = entries[relative]
    if not path.is_relative_to(raw) or path.stat().st_size != item["ukuran"] or digest(path) != item["sha256"]:
        raise ValueError(f"Manifest mismatch: {relative}")
    return path, item


def source(item, id_, title, publisher, observed, resolution, released=None, available=None, evidence=None):
    if available and datetime.fromisoformat(available) > CUTOFF:
        raise ValueError("No pre-cutoff version evidence")
    return dict(id=id_, title=title, publisher=publisher,
                url=item["url"] if item["url"].startswith("https://") else None,
                version=item["versi"], observedPeriod=observed, releasedAt=released,
                availableBy=available, availabilityEvidence=evidence, accessedAt=item["tanggal"],
                sha256=item["sha256"], rights=item["lisensi"], attribution=item["atribusi"], resolution=resolution)

admin = {}
hashes = {}
for level in ("kabupaten", "kecamatan", "desa"):
    path, item = checked(f"big/kendal-{level}.geojson")
    document = json.loads(path.read_bytes())
    admin[level] = [(str(f["id"]), force_2d(make_valid(shape(f["geometry"])))) for f in document["features"]]
    hashes[level] = item["sha256"]
    if level == "desa":
        sources.append({**source(item, BIG, "Batas administrasi arsip Atlas", "BIG / Atlas", None,
                                 "Presisi survei belum diverifikasi"), "boundaryHashes": hashes})
geo_index = json.loads((repo / "contracts/county/geography-index.json").read_bytes())
for level, count in (("kecamatan", 20), ("desa", 286)):
    ids = {key for key, _ in admin[level]}
    if len(ids) != count or len(admin[level]) != count or ids != {row["id"] for row in geo_index[level]}:
        raise ValueError(f"Administrative IDs mismatch: {level}")
parents = {row["id"]: row["districtId"] for row in geo_index["desa"]}
districts = {key for key, _ in admin["kecamatan"]}
if any(parent not in districts or not child.startswith(parent + ".") for child, parent in parents.items()):
    raise ValueError("Invalid BIG parent relationship")

county = union_all([geometry for _, geometry in admin["kabupaten"]])
villages = [geometry for _, geometry in admin["desa"]]
prepare(county)
for village in villages:
    prepare(village)
admin_tree = STRtree(villages)
to_utm = pyproj.Transformer.from_crs(4326, 32749, always_xy=True).transform
to_wgs = pyproj.Transformer.from_crs(32749, 4326, always_xy=True).transform
features = []
road_graph = {}
pbf, item = checked("osm/java-261129.osm.pbf")
reader = osmium.io.Reader(str(pbf), osmium.osm.NOTHING)
header = reader.header()
replication_timestamp = header.get("osmosis_replication_timestamp")
reader.close()
if not replication_timestamp.startswith("2026-11-29T") or not header.get("osmosis_replication_base_url").startswith("https://download.geofabrik.de/"):
    raise ValueError("Unexpected OSM extract header")
sources.append(source(item, OSM, "Ekstrak OSM Jawa 29 November 2026", "OpenStreetMap / Geofabrik",
                      "Pemetaan hingga ekstrak 29 November 2026", "Ketelitian bervariasi menurut objek",
                      available="2026-11-29T23:56:54Z",
                      evidence="Geofabrik HEAD: Last-Modified 2026-11-29 23:56:54 UTC; ukuran 899797646 byte; MD5 publik 688d55aa367bacd84d32b15c956e8b13 cocok dengan arsip lokal. Header replikasi PBF 2026-11-29T21:21:19Z."))
minx, miny, maxx, maxy = county.bounds
west, south, east, north = minx - .03, miny - .03, maxx + .03, maxy + .03
search_extent = box(west, south, east, north)


def food_or_facility(tags):
    amenity, shop, healthcare = tags.get("amenity"), tags.get("shop"), tags.get("healthcare")
    if amenity in ("school", "college", "university", "kindergarten"):
        return "school", amenity
    if healthcare or amenity in ("hospital", "clinic", "doctors", "dentist", "pharmacy"):
        return "health", healthcare or amenity
    if amenity == "marketplace":
        return "market", amenity
    if shop and shop not in ("no", "vacant"):
        return "shop", shop
    for key in ("amenity", "tourism", "leisure", "office"):
        tag = tags.get(key)
        if tag and tag not in ("no", "yes"):
            return "poi", tag
    return None


def plain(text):
    return " ".join("".join(c for c in normalize("NFKD", text.lower()) if not 0x300 <= ord(c) <= 0x36f).split())


def height(raw_height):
    if not raw_height or not re.fullmatch(r"\d+(?:\.\d+)?(?: ?m)?", raw_height):
        return None
    number = float(raw_height.removesuffix("m").strip())
    return number if 0 < number < 1000 else None


def coords(value):
    if isinstance(value, (tuple, list)):
        return [coords(part) for part in value]
    return round(value, 7)


def add(id_, layer, category, geometry, tags, source_id=OSM, refs=None, intersects=None, rights=None):
    if geometry.is_empty or (intersects is None and not county.intersects(geometry)) or intersects is False:
        return False
    matched = []
    for index in admin_tree.query(geometry, predicate="intersects"):
        village = villages[index]
        # Ignore contacts of zero length/area while allowing a point on an administrative boundary.
        if not village.covers(geometry):
            piece = geometry.intersection(village)
            if (geometry.area and not piece.area) or (not geometry.area and geometry.length and not piece.length):
                continue
        matched.append(admin["desa"][index][0])
    matched.sort()
    recorded_height = height(tags.get("height")) if layer == "building" else None
    serial = mapping(geometry)
    properties = dict(layer=layer, category=category, name=(tags.get("name") or "")[:160] or None,
                      adminIds=matched, districtIds=sorted({parents[id_] for id_ in matched}),
                      sourceIds=[source_id, BIG], sourceObjectRefs=refs or [id_],
                      containment="intersects-no-allocation" if matched else "unassigned",
                      validPeriod=None, rights=rights or ("ODbL 1.0" if source_id == OSM else "CC BY 4.0"), heightM=recorded_height,
                      heightProvenance="OSM height tag, unverified" if recorded_height is not None else None)
    features.append(dict(type="Feature", id=id_, properties=properties,
                         geometry=dict(type=serial["type"], coordinates=coords(serial["coordinates"]))))
    return True


def register_road(id_, road, tags, geometry, parts):
    # Preserve surrounding roads so local trips can leave and return to the county.
    if not search_extent.intersects(geometry) or road in (
        "path", "footway", "steps", "cycleway", "pedestrian", "bridleway", "corridor",
        "construction", "proposed", "abandoned", "disused", "raceway",
    ) or tags.get("motor_vehicle", tags.get("motorcar", tags.get("vehicle", tags.get("access")))) in (
        "no", "private", "destination",
    ) or tags.get("service") in ("driveway", "parking_aisle", "drive-through"):
        return
    reverse = tags.get("oneway") == "-1"
    oneway = reverse or tags.get("oneway") in ("yes", "1", "true") or (
        tags.get("junction") == "roundabout" and tags.get("oneway") != "no")
    match = re.fullmatch(r"(\d+)(?:\s*km/h)?", tags.get("maxspeed", ""))
    speed = int(match[1]) if match and 4 <= int(match[1]) <= 130 else None
    road_graph[id_] = [road, "reverse" if reverse else "forward" if oneway else "both", speed,
                       [[[ref, *point] for ref, point in part] for part in parts]]


class CollectOSM(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.points = {}
        self.poi = []

    def node(self, node):
        if not node.location.valid():
            return
        x, y = node.location.lon, node.location.lat
        if not (west <= x <= east and south <= y <= north):
            return
        self.points[node.id] = (x, y)
        poi = food_or_facility(node.tags)
        if poi:
            self.poi.append((f"osm:node/{node.id}", *poi, Point(x, y), dict(node.tags)))

    def way(self, way):
        road = way.tags.get("highway")
        building = way.tags.get("building")
        water = way.tags.get("waterway")
        poi = food_or_facility(way.tags)
        if not (road or building or water or poi):
            return
        nodes = [(node.ref, self.points.get(node.ref)) for node in way.nodes]
        local = [point for _, point in nodes if point is not None]
        if len(local) < 2:
            return
        id_ = f"osm:way/{way.id}"
        tags = dict(way.tags)
        if road and road not in ("construction", "proposed", "abandoned", "disused", "raceway"):
            parts = []
            section = []
            for ref, point in nodes + [(0, None)]:
                if point is not None:
                    section.append((ref, point))
                else:
                    if len(section) >= 2:
                        parts.append(section)
                    section = []
            lines = [LineString([point for _, point in part]) for part in parts]
            geometry = lines[0] if len(lines) == 1 else union_all(lines)
            # Union of lines stays linear. Stable ID covers all sections and all intersected villages.
            if geometry.geom_type not in ("LineString", "MultiLineString"):
                return
            register_road(id_, road, tags, geometry, parts)
            add(id_, "road", road, geometry, tags)
        if len(local) != len(nodes):
            return
        polygon = None
        if len(local) >= 4 and nodes[0][0] == nodes[-1][0]:
            polygon = make_valid(Polygon(local))
            if polygon.geom_type not in ("Polygon", "MultiPolygon") or not polygon.area:
                polygon = None
        if building and building != "no" and polygon is not None:
            add(id_, "building", building, polygon, tags)
        if water in ("drain", "ditch", "canal", "stream", "river"):
            add(id_, "drainage", water, LineString(local), tags)
        if poi:
            point = polygon.representative_point() if polygon is not None else LineString(local).interpolate(.5, normalized=True)
            self.poi.append((id_, *poi, point, tags))


def prepared_osm():
    intermediate = (root / "dunia-antara-kabupaten/osm-pesisir.ndjson").resolve(strict=True)
    expected = "cfc3c64c8a7f441f2d9f330fb682749f9614db822489de89f4044e2b6b536ff2"
    if not intermediate.is_relative_to(root) or digest(intermediate) != expected:
        raise ValueError("Atlas OSM vector intermediate does not match the pinned digest")
    sources[1]["derivativeSha256"] = expected
    sources[1]["derivativeMethod"] = "Penyaringan geometri Kendal oleh pipeline Atlas; simpul graf berdasarkan koordinat."
    node_ids = {}
    poi = []
    with intermediate.open("rb") as fp:
        for line in fp:
            row = json.loads(line)
            kind = row["kelas"]
            if kind not in ("jalan", "bangunan", "air", "poi"):
                continue
            tags = row.get("tag") or {}
            id_ = row["id"]
            geom = from_wkb(b64decode(row["wkb"], validate=True), on_invalid="ignore")
            if geom is None or geom.is_empty:
                continue
            geom = force_2d(geom)
            if kind == "jalan" and geom.geom_type in ("LineString", "MultiLineString") and tags.get("highway"):
                road = tags["highway"]
                lines = [geom] if geom.geom_type == "LineString" else geom.geoms
                parts = []
                for line in lines:
                    points = []
                    for i, (x, y) in enumerate(line.coords):
                        # At shared ends connect approaches and ramps. Intermediate points are
                        # grade-aware so equal XY at an overpass cannot create a false crossing.
                        grade = "" if i in (0, len(line.coords) - 1) else tags.get("layer", "0")
                        if grade == "0":
                            grade = ""
                        point = round(x, 7), round(y, 7)
                        ref = node_ids.setdefault((*point, grade), len(node_ids) + 1)
                        points.append((ref, point))
                    parts.append(points)
                register_road(id_, road, tags, geom, parts)
                if road not in ("construction", "proposed", "abandoned", "disused", "raceway"):
                    add(id_, "road", road, geom, tags)
            elif kind == "bangunan" and geom.geom_type in ("Polygon", "MultiPolygon"):
                if not geom.is_valid:
                    geom = make_valid(geom)
                if geom.geom_type in ("Polygon", "MultiPolygon") and geom.area:
                    add(id_, "building", tags.get("building", "yes"), geom, tags)
            elif kind == "air" and geom.geom_type in ("LineString", "MultiLineString"):
                if (water := tags.get("waterway")) in ("drain", "ditch", "canal", "stream", "river"):
                    add(id_, "drainage", water, geom, tags)
            elif kind == "poi" and (classification := food_or_facility(tags)):
                poi.append((id_, *classification, geom.representative_point(), tags))
    return poi


if args.direct_osm:
    collector = CollectOSM()
    collector.apply_file(str(pbf))
    poi_candidates = collector.poi
    collector.points.clear()
else:
    poi_candidates = prepared_osm()
print(f"OSM: {len(features)} geometries, {len(poi_candidates)} POI candidates", flush=True)
found = defaultdict(list)
merged = 0
for id_, layer, category, point, tags in sorted(poi_candidates, key=lambda row: ("node/" not in row[0], row[0])):
    if not county.covers(point):
        continue
    name = plain(tags.get("name", ""))
    metric = transform(to_utm, point)
    cell = floor(metric.x / 25), floor(metric.y / 25)
    previous = next((f for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                     for x, y, f in found[(layer, name, cell[0] + dx, cell[1] + dy)]
                     if name and any(p.startswith("osm:node/") for p in f["properties"]["sourceObjectRefs"])
                     and "way/" in id_ and hypot(metric.x - x, metric.y - y) <= 25), None)
    if previous is not None:
        previous["properties"]["sourceObjectRefs"].append(id_)
        merged += 1
        continue
    add(id_, layer, category, point, tags, intersects=True)
    found[(layer, name, *cell)].append((metric.x, metric.y, features[-1]))

# Compare normalized names only within the same category and 25 m. Keep the
# two licensed datasets apart and use a crosswalk for duplicate display entries.
places_file, places_item = checked("overture/overture-places.parquet")
sources.append(source(places_item, OVERTURE, "Overture Places November 2026", "Overture Maps Foundation",
                      "Kompilasi tempat, rilis November 2026", "POI titik; kelengkapan dan status buka bervariasi",
                      released="2026-11-18T00:00:00Z",
                      evidence="https://docs.overturemaps.org/blog/2026/11/18/release-notes/"))
place_columns = ["id", "basic_category", "taxonomy", "names", "sources", "geometry"]
overture_matches = []
allowed = {"CDLA-Permissive-2.0", "Apache-2.0", "CC0-1.0"}
features_by_id = {f["id"] for f in features}
for row in parquet.read_table(places_file, columns=place_columns).to_pylist():
    categories = (row["taxonomy"] or {}).get("hierarchy") or []
    category = row["basic_category"] or (row["taxonomy"] or {}).get("primary") or ""
    kinds = set(categories) | {category}
    if kinds & {"river", "lake", "mountain", "geographic_entities", "waterway"}:
        continue
    if kinds & {"hospital", "medical_and_health", "health_and_medical", "pharmacy", "clinic", "doctor"}:
        layer = "health"
    elif kinds & {"place_of_learning", "elementary_school", "high_school", "school", "university", "education"}:
        layer = "school"
    elif kinds & {"market", "farmers_market", "public_market"}:
        layer = "market"
    elif ("shopping" in kinds or any(kind.endswith(("_store", "_retailer")) for kind in kinds)):
        layer = "shop"
    else:
        layer = "poi"
    license_ids = {item["license"] for item in (row["sources"] or []) if item["license"]}
    if not license_ids or not license_ids <= allowed:
        continue
    if not row["geometry"] or not row["id"]:
        continue
    point = from_wkb(row["geometry"])
    if point.geom_type != "Point" or not county.covers(point):
        continue
    name = (row["names"] or {}).get("primary") or ""
    normalized = plain(name)
    metric = transform(to_utm, point)
    cell = floor(metric.x / 25), floor(metric.y / 25)
    id_ = "overture:place/" + row["id"]
    matches = [(hypot(metric.x-x, metric.y-y), other["id"]) for dx in (-1, 0, 1) for dy in (-1, 0, 1)
               for x, y, other in found[(layer, normalized, cell[0] + dx, cell[1] + dy)]
               if normalized and hypot(metric.x-x, metric.y-y) <= 25]
    if matches:
        overture_matches.append([id_, min(matches)[1]])
    elif id_ not in features_by_id:
        add(id_, layer, category or "place", point, {"name": name}, OVERTURE, intersects=True,
            rights="; ".join(sorted(license_ids)))
        features_by_id.add(id_)

# Screen with nearest-neighbor cells on a metric grid. The original stays read-only.
cover_file, cover_item = checked("worldcover/ESA_WorldCover_10m_2021_v200_S09E108_Map.tif")
sources.append(source(cover_item, COVER, "ESA WorldCover 2021 v200", "ESA WorldCover", "2021",
                      "Asli 10 m; skrining peta pada grid UTM 100 m", released="2022-11-03T00:00:00Z",
                      evidence="Pengumuman rilis ESA: https://esa-worldcover.org/en/news"))
utm_county = transform(to_utm, county)
w, s, e, n = utm_county.bounds
step = 100
w, s = floor(w / step) * step, floor(s / step) * step
cols, rows = int((e - w) / step) + 1, int((n - s) / step) + 1
grid = from_bounds(w, s, w + cols * step, s + rows * step, cols, rows)
values = np.zeros((rows, cols), dtype=np.uint8)
with rasterio.open(cover_file) as image:
    reproject(rasterio.band(image, 1), values, dst_transform=grid, dst_crs="EPSG:32749",
              dst_nodata=0, resampling=Resampling.nearest)
cover_labels = {10:"Pohon",20:"Semak",30:"Rumput",40:"Lahan pertanian",50:"Terbangun",60:"Gundul",
                70:"Salju/es",80:"Perairan permanen",90:"Lahan basah herba",95:"Mangrove",100:"Lumut"}
for i, (geom, code) in enumerate(shapes(values, mask=values != 0, transform=grid)):
    clipped = make_valid(shape(geom)).intersection(utm_county)
    if not clipped.area:
        continue
    if clipped.geom_type == "GeometryCollection":
        clipped = union_all([g for g in clipped.geoms if g.area])
    add(f"esa:worldcover/2021/{i}", "land-cover", str(int(code)), transform(to_wgs, clipped),
        {"name":cover_labels.get(int(code), f"Kelas {code:g}")}, COVER, intersects=True)

feature_counts = Counter(f["properties"]["layer"] for f in features)
for f in features:
    # Feature variants can share a source way, but each selectable role needs its own stable ID.
    if f["properties"]["layer"] != "road" and f["id"] in road_graph:
        f["id"] += "#" + f["properties"]["layer"]
duplicates = Counter(f["id"] for f in features)
for f in features:
    if duplicates[f["id"]] > 1:
        f["id"] += "#" + f["properties"]["layer"]
if len({f["id"] for f in features}) != len(features):
    raise ValueError("Duplicate selectable feature")
features.sort(key=lambda f: f["id"])
audit = dict(featureCounts=feature_counts, routeWays=len(road_graph), collapsedPoiWayAliases=merged,
             reconciledOvertureAliases=len(overture_matches), crossBoundary=sum(len(f["properties"]["adminIds"]) > 1 for f in features),
             unmappedAdmin=sum(not f["properties"]["adminIds"] for f in features),
             buildingsWithHeight=sum(f["properties"]["heightM"] is not None for f in features))
labels = {"road":"Jalan", "building":"Bangunan OSM", "poi":"POI umum", "shop":"Toko",
          "school":"Sekolah", "health":"Kesehatan", "market":"Pasar", "drainage":"Aliran air dan drainase terpetakan",
          "land-cover":"Tutupan lahan"}
missing = {"water-network":("Jaringan air bersih","Jaringan utilitas belum tersedia untuk snapshot."),
           "hazard":("Bahaya banjir/rob","Peta bahaya tervalidasi pada skala tapak belum tersedia."),
           "zoning":("Zonasi RTRW/RDTR","Poligon resmi berizin dan versi terkunci belum tersedia."),
           "parcels":("Persil","Batas persil berizin belum tersedia.")}
layers = []
for id_, label in labels.items():
    matches = [f for f in features if f["properties"]["layer"] == id_]
    layers.append(dict(id=id_, title=label, count=len(matches), status="available",
                       mappedVillages=len({a for f in matches for a in f["properties"]["adminIds"]}),
                       unnamed=sum(f["properties"]["name"] is None for f in matches),
                       sourceIds=sorted({source_id for f in matches for source_id in f["properties"]["sourceIds"]}), reason=None))
for id_, (label, reason) in missing.items():
    layers.append(dict(id=id_, title=label, count=None, mappedVillages=None, unnamed=None,
                       status="missing", sourceIds=[], reason=reason))

out.mkdir(parents=True, exist_ok=True)
payload = dict(features=features, roadGraph=road_graph, poiCrosswalk=overture_matches)
data = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf8")
manifest = dict(schema=1, geographyVersion=GEO, cutoffAt=CUTOFF.isoformat(),
                payloadSha256=sha256(data).hexdigest(), sources=sources, layers=layers,
                admin=dict(counts=dict(kecamatan=20, desa=286), boundaryHashes=hashes), audit=audit)
# Old or new data always verify against the named hash during deployment or replacement.
payload_path = out / (manifest["payloadSha256"] + ".json")
if not payload_path.exists():
    staged = payload_path.with_suffix(".tmp")
    staged.write_bytes(data)
    staged.replace(payload_path)
staged = out / "manifest.tmp"
staged.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf8")
staged.replace(out / "manifest.json")
print(json.dumps(audit, ensure_ascii=False, sort_keys=True))
