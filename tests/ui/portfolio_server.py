"""Real API and model with an isolated, explicitly synthetic observation for browser tests."""
from pathlib import Path
import json
import sys
import tempfile

import uvicorn

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT), str(ROOT / "engine" / "src")]
from service.app import create_app
from service.portfolio_api import database, initialize


def serve(port):
    (ROOT / ".tmp").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT / ".tmp", prefix="portfolio-browser-") as folder:
        runtime = Path(folder)
        snapshot = {
            "snapshot_id": "fixture-portfolio-browser", "year": 2025, "baseline": "1000",
            "region_code": "3324", "source_url": "", "published_at": "2026-02-28", "observations": 1,
            "job_id": "fixture-local", "coverage": {"filled": 1, "total": 1}, "manifest_sha256": "fixture",
        }
        initialize(runtime)
        with database(runtime, write=True) as db:
            db.execute("INSERT INTO snapshots VALUES (?,?)", (snapshot["snapshot_id"], json.dumps(snapshot)))
        uvicorn.run(create_app(root=runtime), host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    serve(int(sys.argv[1]))

