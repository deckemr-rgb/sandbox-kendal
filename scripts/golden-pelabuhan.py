"""Rekam atau bandingkan sidik kanonik hasil pelabuhan referensi (run proposal dasar /v3/kendal).

Pemakaian (dari akar repo, setelah `. .\\scripts\\enter-env.ps1`):
    python scripts/golden-pelabuhan.py rekam  <runtime-dir-kosong-di-E> <keluaran.json>
    python scripts/golden-pelabuhan.py bandingkan <runtime-dir-kosong-di-E> <golden.json>

Menjalankan enam kasus `scenario_matrix` dengan proposal kosong (tanpa patch) dan seed 9 pada
runtime kosong lewat TestClient loopback. Hanya membaca Atlas dan FS (model lokal). Sidik yang
disimpan tidak memuat `code_ref`, sehingga tetap sebanding setelah modul baru ditambahkan.
Dipakai untuk K12, K19 dan KA4: "hasil pelabuhan tidak berubah".
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "engine" / "src")]

from fastapi.testclient import TestClient  # noqa: E402

from kendal.contract import canonical_hash  # noqa: E402
from service.app import create_app  # noqa: E402

CASES = ("tanpa-program", "aktivasi", "terminal-i-12", "terminal-i-14", "program-12", "program-14")
SEED = 9
VOLATILE = {"input_hash"}
KEYS = ("input_hash", "result_hash", "baseline_manifest_hash", "baseline_projection_hash",
        "catalog_hash", "package_hash", "geography_hash", "geography_version",
        "project_cost_snapshot_id", "model_version", "contract_version")


def collect(runtime: Path) -> dict:
    runtime.mkdir(parents=True, exist_ok=True)
    if any(runtime.iterdir()):
        raise SystemExit(f"Runtime harus kosong: {runtime}")
    cases = {}
    with TestClient(create_app(root=runtime), base_url="http://127.0.0.1",
                    client=("127.0.0.1", 34343)) as client:
        for case in CASES:
            proposal = client.post("/v3/kendal/proposals", json={
                "proposal_id": f"golden-{case}", "parent_version": None, "case_id": case,
                "groups": {}, "patches": [], "shocks": {}})
            proposal.raise_for_status()
            run = client.post("/v3/kendal/runs", json={
                "proposal_ref": proposal.json()["proposal_ref"], "seed": SEED})
            run.raise_for_status()
            stored = client.get(f"/v3/kendal/runs/{run.json()['manifest']['run_id']}")
            stored.raise_for_status()
            body = stored.json()
            manifest = body["manifest"]
            cases[case] = {"status": body["status"], "result_sha256": canonical_hash(body["result"]),
                           **{key: manifest.get(key) for key in KEYS}}
    return {"seed": SEED, "cases": cases}


def main(argv: list[str]) -> int:
    if len(argv) != 4 or argv[1] not in {"rekam", "bandingkan"}:
        print(__doc__)
        return 2
    current = collect(Path(argv[2]))
    target = Path(argv[3])
    if argv[1] == "rekam":
        record = {"keterangan": "Sidik hasil pelabuhan referensi sebelum perubahan Kendal v2",
                  **current}
        target.write_text(json.dumps(record, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                          encoding="utf-8")
        print(f"Direkam: {target}")
        return 0
    golden = json.loads(target.read_text(encoding="utf-8"))
    changed = {}
    for case, expected in golden["cases"].items():
        actual = current["cases"].get(case, {})
        # input_hash memuat sidik pohon kode (code_ref) sehingga berubah pada setiap berkas baru; hasil tidak.
        diff = {k: [expected[k], actual.get(k)] for k in expected
                if k not in VOLATILE and expected[k] != actual.get(k)}
        if diff:
            changed[case] = diff
    if changed:
        print(json.dumps({"berubah": changed}, ensure_ascii=False, indent=2))
        return 1
    print(f"Identik: {len(golden['cases'])} kasus")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
