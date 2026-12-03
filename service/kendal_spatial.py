"""Join proposed footprints to the locally indexed WorldCover screening grid."""
from functools import lru_cache
from hashlib import file_digest
import json
from pathlib import Path
import sqlite3

from pyproj import Transformer
from shapely import from_wkb, to_geojson, union_all
from shapely.geometry import shape
from shapely.ops import transform

PROJECT = Transformer.from_crs("EPSG:4326", "EPSG:32749", always_xy=True).transform


@lru_cache(maxsize=4)
def _site_digest(path, size, modified_ns):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def site_digest(path):
    try:
        meta = path.stat()
        return _site_digest(path, meta.st_size, meta.st_mtime_ns)
    except FileNotFoundError:
        return None


def site_inputs(directory: Path, inventory, patches):
    if not inventory:
        return {}, []
    digest = inventory["payload_hash"]
    snapshot_id = "kendal-asof-2026-11-30:" + inventory["manifest_hash"]
    spatial = {"snapshot": {"id": snapshot_id, "manifestSha256": inventory["manifest_hash"],
                            "geographyVersion": inventory["geography_version"]}}
    database = directory / (digest + "-site-v2.sqlite3")
    if not patches or not inventory.get("site_index_hash"):
        return spatial, []
    if site_digest(database) != inventory["site_index_hash"]:
        raise ValueError("SITE_INDEX_PIN_MISMATCH")
    if not database.is_file():
        return spatial, []
    db = sqlite3.connect(database.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        if db.execute("SELECT digest FROM source").fetchone() != (digest,):
            return spatial, []
        baseline, extents = [], []
        for ref in {p.get("baseFeatureId") for p in patches if p.get("baseFeatureId")}:
            row = db.execute("SELECT sources,geom FROM objects WHERE id=?", (ref,)).fetchone()
            if row:
                original = from_wkb(row[1])
                extents.append(original)
                baseline.append({"id": ref, "geometry": json.loads(to_geojson(original)), "source_ids": json.loads(row[0]),
                                 "period": "Versi indeks per 30 November 2026", "access": "local_only",
                                 "snapshot_id": snapshot_id})
        footprints = []
        for patch in patches:
            if patch.get("geometry"):
                proposed = shape(patch["geometry"])
                if proposed.is_valid and not proposed.is_empty:
                    footprints.append((patch, proposed))
                    extents.append(proposed)
        spatial["baseline_features"] = baseline
        if not extents:
            return spatial, []
        extent = union_all(extents)
        west, south, east, north = extent.bounds
        cells = db.execute("""
            SELECT o.category,o.geom FROM bounds b JOIN objects o ON o.rowid=b.idx
            WHERE o.layer='land-cover' AND b.xmax>=? AND b.xmin<=? AND b.ymax>=? AND b.ymin<=?
        """, (west, east, south, north))
        by_class = {}
        for category, wkb in cells:
            original = from_wkb(wkb)
            if original.intersects(extent):
                clipped = original.intersection(extent)
                if clipped.area > 0:
                    by_class.setdefault(category, []).append(clipped)
        categories = {category: union_all(parts) for category, parts in by_class.items()}
        # Boundary precision is assessed after projection, with a one square centimetre tolerance.
        covered = union_all(list(categories.values()))
        complete = transform(PROJECT, extent.difference(covered)).area <= 0.0001
        polygons = []
        for item in categories.values():
            parts = [item] if item.geom_type == "Polygon" else getattr(item, "geoms", [])
            polygons.extend({"geometry": json.loads(to_geojson(part))} for part in parts if part.geom_type == "Polygon")
        spatial["layers"] = {"land-cover": {
            "period": "2021", "snapshot_id": snapshot_id, "source_ids": ["esa-worldcover-2021-v200"],
            "horizontal_crs": "EPSG:4326", "resolution_m": 100, "access": "local_only",
            "coverage_complete": complete, "features": polygons,
        }}
        rows = []
        for patch, geom in footprints:
            for category, area in categories.items():
                overlap = transform(PROJECT, geom.intersection(area)).area
                if overlap > 0:
                    rows.append({"feature_id": patch["featureId"], "phase_id": f"PH{patch['phaseId']}",
                                 "from_year": patch["startYear"], "through_year": patch.get("endYear"),
                                 "worldcover_class": category, "area_m2": format(overlap, ".2f"),
                                 "source_ids": ["esa-worldcover-2021-v200"], "period": "2021",
                                 "resolution_m": 100, "coverage_complete": complete,
                                 "method_id": "utm49s-patch-worldcover-intersection"})
        return spatial, rows
    finally:
        db.close()
