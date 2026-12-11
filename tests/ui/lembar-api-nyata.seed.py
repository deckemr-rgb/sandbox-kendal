"""Menyiapkan data demo SINTETIS pada runtime kosong untuk uji UI terhadap API nyata (lembar-api-nyata.spec.ts).

Urutan mengikuti scripts/verify-v4.py: alternatif sintetis diisi lewat V4Store, lalu run, aliran, lembar, dan tinjauan
lewat aplikasi nyata (service.app.create_app). Menulis ID ke <runtime>/ids.json.

Pakai (dari akar repo, setelah `. scripts/enter-env.ps1`):
    python tests/ui/lembar-api-nyata.seed.py <direktori-runtime-kosong>
"""
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def main():
    runtime = Path(sys.argv[1]).resolve()
    runtime.mkdir(parents=True, exist_ok=True)
    if any(runtime.iterdir()):
        raise SystemExit(f"Runtime harus kosong: {runtime}")
    os.environ["SANDBOX_RUNTIME_DIR"] = str(runtime)
    os.environ.setdefault("SANDBOX_DATA_DIR", str(ROOT / "data-kendal"))
    sys.path[:0] = [str(ROOT), str(ROOT / "engine" / "src")]
    from fastapi.testclient import TestClient
    from kendal import contract_v4
    from service.app import create_app
    from service.v4_store import V4Store

    app = create_app()
    P = "/api/v4/kendal"
    fx = lambda name: contract_v4.fixture("api/" + name)  # noqa: E731
    H = lambda role: {"X-Sandbox-Role": role}  # noqa: E731
    with TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 34343)) as client:
        store = V4Store(Path(app.state.store.root)).initialize()
        for option in fx("decision-sheets-post")["response"]["options"]:
            store.append("alternative", option["alt_id"], {
                "alternative": option,
                "facts": {"feasible": True, "group_impact_known": True, "violates_group_limit": False},
                "diagnosis_id": option["diagnosis_id"], "snapshot_id": "snap-sintetis-0001",
                "rule_version": "aturan-sintetis-1", "policy_version": "policy-sintetis-1"})
        alts = ["alt-a-sintetis", "alt-b-sintetis"]
        client.post(P + "/handoff", json={"alt_ids": alts}, headers=H("perencana"))
        run = client.post(P + "/runs", json={"alt_ids": alts, "proposed_alt_id": "alt-b-sintetis"}, headers=H("perencana")).json()["run_id"]
        flows = {"channel": "procurement", "spend": "12000000000", "local_share": "0.6", "supplier_share": "0.4",
                 "wage_share": "0.25", "local_spend_share": "0.6", "scenario_version_id": "A60"}
        assert client.post(f"{P}/runs/{run}/flows", json=flows, headers=H("analis")).status_code == 201
        sheet = client.post(P + "/decision-sheets", json=dict(fx("decision-sheets-post")["request"], run_id=run),
                            headers=H("perencana")).json()
        # Run kedua khusus uji tinjauan/409 (uji itu menambah revisi, jadi tidak memutasi lembar utama).
        run2 = client.post(P + "/runs", json={"alt_ids": alts, "proposed_alt_id": "alt-a-sintetis"}, headers=H("perencana")).json()["run_id"]
        sheet2 = client.post(P + "/decision-sheets", json=dict(fx("decision-sheets-post")["request"], run_id=run2),
                             headers=H("perencana")).json()
        out = {"run_id": run, "run_id_tinjau": run2, "sheet_id_tinjau": sheet2["sheet_id"], "sheet_id": sheet["sheet_id"], "alts": alts, "metric_id": "worker_spending_local"}
    (runtime / "ids.json").write_text(json.dumps(out), encoding="utf-8")
    print(json.dumps(out))


if __name__ == "__main__":
    main()
