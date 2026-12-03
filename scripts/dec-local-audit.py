"""Extract a verified private audit only to the local Sandbox evidence directory."""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3


def extract(run_id):
    if not re.fullmatch(r"kendal-[0-9a-f]{64}", run_id):
        raise ValueError("ID run Kendal tidak valid")
    root = Path(__file__).resolve().parents[1]
    database = root / ".runtime/kendal.sqlite3"
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as db:
        row = db.execute("SELECT private_gzip, sha256 FROM kendal_audits WHERE run_id=?", (run_id,)).fetchone()
    if row is None:
        raise ValueError("Paket audit lokal belum tercatat untuk run ini")
    content, digest = row
    if sha256(content).hexdigest() != digest or json.loads(gzip.decompress(content))["run_id"] != run_id:
        raise ValueError("Integritas paket audit lokal gagal")
    directory = root / ".evidence/dec-private-audit"
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / (run_id + ".json.gz")
    target.write_bytes(content)
    print(digest, target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run_id")
    extract(parser.parse_args().run_id)
