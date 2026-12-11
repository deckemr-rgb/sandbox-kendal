"""Penjaga regresi v1-v3 (usulan KS-95): berkas kontrak lama dan rute lama tidak boleh berubah tanpa diff terdokumentasi.

Hash dihitung dari pohon pra-v2 (commit 6c3f771). Mengubahnya memerlukan keputusan tertulis di
docs/koordinasi-kendal-v2.md (bagian keputusan K) beserta diff sebelum/sesudah.
"""
from hashlib import sha256
from pathlib import Path

from service.app import create_app

ROOT = Path(__file__).resolve().parents[3]
FROZEN_HASHES = {
    "contracts/county/examples.json": "b504ed17d4d313c210ced541a373f36cdbe4db1e6d50676e77d9caabd5d49dbe",
    "contracts/county/geography-index.json": "b30510d488ec65737569d56f56c112a10d0a2f353262861812e8103770be69cc",
    "contracts/county/metrics.json": "f6c51105c76b1fa9cfb6a8b0f9f5db5894e7a3d4de9e023da53c7d634f04a5ae",
    "contracts/county/schema.json": "a084cb557c8825c4dff2a67613786e5e9a87eb1a57eb682d51f9dc385b9cd513",
    "contracts/kendal/atlas-port-regional.json": "c55d623f1706640eae25ebb1ad8b19bc613886db1bb1c21f4c62a7354f38ef85",
    "contracts/kendal/macro-2026-11-30.json": "9e24434e717da46071b2661cbeeef8b20a64bbd873e4511152f8367aeae9180c",
    "contracts/kendal/port-actuals-audit-2026-12-06.json": "eb2bc80782a7400f6c924fbf6c796b2c55bfc000bcdf2b8441f8e99075db90f9",
    "contracts/kendal/port-calibration-v1.json": "e7af7025cd48de4b2451f3ac9425d810c3ff98e85317c125628c85475cb99bcd",
    "contracts/kendal/port-portfolio-ph1.json": "92c8b14e6ab4fd6d81f104a4d22959c07910004586e4884603534e3716387195",
    "contracts/kendal/program.json": "e18a371f3fd00fa5299670d42e01ee39f54c30594705153acfad2d0110c9dfdf",
    "contracts/metrics.json": "5d9b5baca4a4a27d562910f72d7266d6ffd9d5bcbc9f9188710ea044a08cda7d",
    "contracts/v1.schema.json": "b50ce1a1d770db7821b9d20ee4fcaf8359a805640165e3d1d16315b5680ad9e8",
    "engine/src/kendal/contract.py": "69726c05a9f166527328cb4e28a2eeca0a0eb5977fa4cba0fcac626dffb43eb7"
}
OLD_ROUTES = [["GET", "/api/v3/kendal/macro/atlas-series"], ["GET", "/api/v3/kendal/macro/port-calibration"], ["GET", "/api/v3/kendal/macro/port-cost-reference"], ["GET", "/api/v3/kendal/macro/port-import/{kind}/template"], ["GET", "/api/v3/kendal/macro/runs/{run_id}"], ["GET", "/api/v3/kendal/macro/runs/{run_id}/export/json"], ["GET", "/api/v3/kendal/macro/snapshot"], ["GET", "/api/v3/kendal/portfolio/collections/{identifier}"], ["GET", "/api/v3/kendal/portfolio/snapshots/{identifier}"], ["GET", "/api/v3/kendal/portfolio/snapshots/{identifier}/files/{name}"], ["GET", "/api/v3/kendal/portfolio/state"], ["GET", "/api/v3/kendal/portfolio/versions/{identifier}"], ["GET", "/api/v3/kendal/portfolio/versions/{identifier}/export/json"], ["GET", "/health"], ["GET", "/v1/metrics"], ["GET", "/v1/projects"], ["GET", "/v1/runs/{run_id}"], ["GET", "/v1/runs/{run_id}/comparison"], ["GET", "/v1/runs/{run_id}/export/{format}"], ["GET", "/v1/scenarios"], ["GET", "/v1/scenarios/{scenario_id:path}"], ["GET", "/v1/snapshots/{snapshot_id:path}"], ["GET", "/v2/county/metadata"], ["GET", "/v2/county/runs/{run_id}"], ["GET", "/v2/county/runs/{run_id}/context"], ["GET", "/v2/county/runs/{run_id}/export/{format}"], ["GET", "/v2/county/scenarios"], ["GET", "/v2/county/scenarios/{scenario_ref}"], ["GET", "/v3/kendal/macro/atlas-series"], ["GET", "/v3/kendal/macro/port-calibration"], ["GET", "/v3/kendal/macro/port-cost-reference"], ["GET", "/v3/kendal/macro/port-import/{kind}/template"], ["GET", "/v3/kendal/macro/runs/{run_id}"], ["GET", "/v3/kendal/macro/runs/{run_id}/export/json"], ["GET", "/v3/kendal/macro/snapshot"], ["GET", "/v3/kendal/portfolio/collections/{identifier}"], ["GET", "/v3/kendal/portfolio/snapshots/{identifier}"], ["GET", "/v3/kendal/portfolio/snapshots/{identifier}/files/{name}"], ["GET", "/v3/kendal/portfolio/state"], ["GET", "/v3/kendal/portfolio/versions/{identifier}"], ["GET", "/v3/kendal/portfolio/versions/{identifier}/export/json"], ["GET", "/v3/kendal/program"], ["GET", "/v3/kendal/proposals/{proposal_ref}"], ["GET", "/v3/kendal/runs/{run_id}"], ["GET", "/v3/kendal/runs/{run_id}/context"], ["GET", "/v3/kendal/runs/{run_id}/export/{format}"], ["GET", "/v3/kendal/snapshot"], ["POST", "/api/v3/kendal/macro/port-import/{kind}/{file_type}"], ["POST", "/api/v3/kendal/macro/preview"], ["POST", "/api/v3/kendal/macro/runs/{run_id}/replay"], ["POST", "/api/v3/kendal/macro/simulate"], ["POST", "/api/v3/kendal/portfolio/collect"], ["POST", "/api/v3/kendal/portfolio/collections"], ["POST", "/api/v3/kendal/portfolio/preview"], ["POST", "/api/v3/kendal/portfolio/versions"], ["POST", "/api/v3/kendal/portfolio/versions/{identifier}/replay"], ["POST", "/v1/runs"], ["POST", "/v1/scenarios"], ["POST", "/v2/county/runs"], ["POST", "/v2/county/runs/{run_id}/replay"], ["POST", "/v2/county/scenarios"], ["POST", "/v3/kendal/macro/port-import/{kind}/{file_type}"], ["POST", "/v3/kendal/macro/preview"], ["POST", "/v3/kendal/macro/runs/{run_id}/replay"], ["POST", "/v3/kendal/macro/simulate"], ["POST", "/v3/kendal/portfolio/collect"], ["POST", "/v3/kendal/portfolio/collections"], ["POST", "/v3/kendal/portfolio/preview"], ["POST", "/v3/kendal/portfolio/versions"], ["POST", "/v3/kendal/portfolio/versions/{identifier}/replay"], ["POST", "/v3/kendal/proposals"], ["POST", "/v3/kendal/runs"], ["POST", "/v3/kendal/runs/{run_id}/replay"]]


def test_kontrak_v1_v3_dan_contract_py_tidak_berubah():
    changed = {p: sha256((ROOT / p).read_bytes().replace(b"\r\n", b"\n")).hexdigest() for p in FROZEN_HASHES}
    assert {p: h for p, h in changed.items() if h != FROZEN_HASHES[p]} == {}


def test_rute_lama_tetap_ada(tmp_path):
    app = create_app(root=tmp_path)
    now = {(m, r.path) for r in app.routes if hasattr(r, "methods") for m in r.methods if m != "HEAD"}
    missing = [tuple(x) for x in OLD_ROUTES if tuple(x) not in now]
    assert missing == []
