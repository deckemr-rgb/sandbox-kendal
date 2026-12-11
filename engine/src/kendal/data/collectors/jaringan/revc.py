"""Pembaca indeks REV-C lokal (baca-saja) untuk kolektor jaringan KS-13.

Berkas ``<sha256>.json`` di ``REVC_RUNTIME_DIR/geography`` (kunci ``features``, ``roadGraph``,
``poiCrosswalk``) dialirkan dengan ``ijson``; tidak pernah dimuat utuh, dieksekusi, atau ditulis.
Integritas diperiksa terhadap ``manifest.json`` (``payloadSha256``) sebelum dipakai.

Isi ``roadGraph``: ``{way_id: [kelas, arah, maxspeed|null, [[ [ref, lon, lat], ... ]]]}``; ``ref``
adalah penomoran simpul REV-C. Penyaringan kelas dan akses dilakukan oleh pipa REV-C (jalan setapak,
jalan pribadi dan sejenisnya tidak ikut); penyangga REV-C hanya 0,03 derajat di luar kotak kabupaten
(``search_extent`` di map-revc-ingest.py).
"""

from collections import Counter
from dataclasses import dataclass, field
import hashlib
import json
import os
from pathlib import Path

import ijson

from .graf import WaySpec

DEFAULT_REVC_DIR = Path(r"E:\sandbox-kendal\.runtime\dec-revc")
BUFFER_REVC_DERAJAT = 0.03  # search_extent di web/app/wilayah-data/map-revc-ingest.py


def resolve_revc_dir(override=None):
    """Direktori ``geography`` REV-C: override, lalu ``REVC_RUNTIME_DIR``, lalu bawaan proyek."""
    if override is not None:
        return Path(override)
    env = os.environ.get("REVC_RUNTIME_DIR")
    return (Path(env) if env else DEFAULT_REVC_DIR) / "geography"


def load_revc_manifest(directory):
    return json.loads((Path(directory) / "manifest.json").read_text(encoding="utf-8"))


def payload_path(directory, manifest):
    return Path(directory) / f"{manifest['payloadSha256']}.json"


def sha256_file(path, chunk=1 << 20):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(chunk), b""):
            digest.update(block)
    return digest.hexdigest()


def revc_source(manifest, source_id):
    for row in manifest.get("sources", []):
        if row["id"] == source_id:
            return row
    return None


def iter_road_ways(path):
    """``WaySpec`` dari ``roadGraph`` (aliran, urutan berkas)."""
    with open(path, "rb") as handle:
        for way_id, value in ijson.kvitems(handle, "roadGraph", use_float=True):
            kelas, arah, maxspeed, parts = value
            for number, part in enumerate(parts):
                suffix = "" if len(parts) == 1 else f"#{number}"
                yield WaySpec(
                    way_id=f"{way_id}{suffix}", kelas=kelas, arah=arah,
                    maxspeed=None if maxspeed is None else float(maxspeed),
                    points=tuple((int(ref), float(x), float(y)) for ref, x, y in part), sumber="revc")


@dataclass
class FeatureScan:
    """Ringkasan lapisan fitur REV-C (satu lintasan aliran)."""

    counts: Counter = field(default_factory=Counter)
    road_admin: dict = field(default_factory=dict)  # way_id -> tuple adminIds
    landcover_classes: Counter = field(default_factory=Counter)
    landcover_names: dict = field(default_factory=dict)
    landcover_admin: set = field(default_factory=set)
    building_per_desa: Counter = field(default_factory=Counter)
    building_unassigned: int = 0
    building_with_height: int = 0
    building_rights: set = field(default_factory=set)
    landcover_rights: set = field(default_factory=set)


def scan_features(path):
    scan = FeatureScan()
    with open(path, "rb") as handle:
        for feature in ijson.items(handle, "features.item", use_float=True):
            props = feature["properties"]
            layer = props["layer"]
            scan.counts[layer] += 1
            admin = tuple(props.get("adminIds") or ())
            if layer == "road":
                scan.road_admin[feature["id"]] = admin
            elif layer == "land-cover":
                scan.landcover_classes[props["category"]] += 1
                scan.landcover_names[props["category"]] = props.get("name")
                scan.landcover_admin.update(admin)
                scan.landcover_rights.add(props.get("rights"))
            elif layer == "building":
                scan.building_rights.add(props.get("rights"))
                if props.get("heightM") is not None:
                    scan.building_with_height += 1
                if admin:
                    for desa in admin:
                        scan.building_per_desa[desa] += 1
                else:
                    scan.building_unassigned += 1
    return scan
