"""Prepare a local SQLite lookup for site analysis from the signed REV-C payload."""
import argparse
from hashlib import file_digest
import json
from pathlib import Path
import re
import sqlite3
import tempfile

import ijson
from shapely.geometry import shape


def prepare(root):
    manifest = json.loads((root / "manifest.json").read_bytes())
    digest = manifest["payloadSha256"]
    if not re.fullmatch(r"[0-9a-f]{64}", digest):
        raise ValueError("Invalid geography digest")
    target = root / (digest + "-site-v2.sqlite3")
    if target.exists():
        return target
    source = root / (digest + ".json")
    with source.open("rb") as stream:
        if file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError("Geography payload differs from manifest")
    with tempfile.NamedTemporaryFile(dir=root, suffix=".building", delete=False) as temporary:
        staging = Path(temporary.name)
    try:
        db = sqlite3.connect(staging)
        try:
            db.executescript("""
                CREATE TABLE objects(id TEXT PRIMARY KEY, layer TEXT, category TEXT, sources TEXT, geom BLOB);
                CREATE VIRTUAL TABLE bounds USING rtree(idx, xmin, xmax, ymin, ymax);
                CREATE TABLE source(digest TEXT PRIMARY KEY);
            """)
            db.execute("INSERT INTO source VALUES (?)", (digest,))
            with source.open("rb") as stream:
                for feature in ijson.items(stream, "features.item", use_float=True):
                    geom = feature["geometry"]
                    if geom["type"] not in ("Polygon", "MultiPolygon"):
                        continue
                    props = feature["properties"]
                    obj = shape(geom)
                    key = db.execute("INSERT INTO objects VALUES (?,?,?,?,?)", (
                        feature["id"], props["layer"], props["category"], json.dumps(props["sourceIds"]), obj.wkb)).lastrowid
                    if props["layer"] == "land-cover":
                        west, south, east, north = obj.bounds
                        db.execute("INSERT INTO bounds VALUES (?,?,?,?,?)", (key, west, east, south, north))
            db.commit()
        finally:
            db.close()
        staging.replace(target)
    finally:
        staging.unlink(missing_ok=True)
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    print(prepare(parser.parse_args().root.resolve()))
