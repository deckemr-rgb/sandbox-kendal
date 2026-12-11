"""Dokumentasikan satu run lengkap dan satu run sebagian (biaya operasi tidak diketahui) untuk KS-99.

Pemakaian: python scripts/dokumentasi-run-v4.py <runtime-kosong-di-E> <keluaran.json>
Semua masukan SINTETIS berlabel; hasilnya `illustrative`. Tidak menyentuh runtime hidup.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    runtime, out = Path(argv[1]).resolve(), Path(argv[2])
    runtime.mkdir(parents=True, exist_ok=True)
    if any(runtime.iterdir()):
        print(f"Runtime harus kosong: {runtime}")
        return 2
    os.environ["SANDBOX_RUNTIME_DIR"] = str(runtime)
    os.environ.setdefault("SANDBOX_DATA_DIR", str(ROOT / "data-kendal"))
    sys.path[:0] = [str(ROOT), str(ROOT / "engine" / "src")]
    from fastapi.testclient import TestClient
    from kendal import contract_v4
    from service.app import create_app
    from service.v4_store import V4Store

    app = create_app()
    P = "/api/v4/kendal"
    H = {"X-Sandbox-Role": "perencana"}
    ringkas = {}
    with TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 34343)) as client:
        store = V4Store(Path(app.state.store.root)).initialize()
        contoh = contract_v4.fixture("api/decision-sheets-post")
        for option in contoh["response"]["options"]:
            store.append("alternative", option["alt_id"], {
                "alternative": option,
                "facts": {"feasible": True, "group_impact_known": True, "violates_group_limit": False},
                "diagnosis_id": option["diagnosis_id"], "snapshot_id": "snap-sintetis-0001",
                "rule_version": "aturan-sintetis-1", "policy_version": "policy-sintetis-1"})
        alts = ["alt-a-sintetis", "alt-b-sintetis"]
        handoff = client.post(P + "/handoff", json={"alt_ids": alts}, headers=H)
        assert handoff.status_code == 201, handoff.text
        run = client.post(P + "/runs", json={"alt_ids": alts, "proposed_alt_id": "alt-b-sintetis"}, headers=H)
        assert run.status_code == 201, run.text
        run_id = run.json()["run_id"]
        kasus = {
            "lengkap": {"budget_ceiling": {"value": "15000000000", "price_year": 2026, "source": "sintetis",
                                           "evidence_class": "synthetic"},
                        "financial_feasibility": "computed", "vulnerable_route_verified": True},
            "sebagian_biaya_operasi_tidak_diketahui": {"budget_ceiling": None,
                                                       "financial_feasibility": "missing_input",
                                                       "vulnerable_route_verified": False},
        }
        for nama, masukan in kasus.items():
            req = dict(contoh["request"], run_id=run_id, inputs=masukan)
            resp = client.post(P + "/decision-sheets", json=req, headers=H)
            body = resp.json()
            ringkas[nama] = {
                "http": resp.status_code, "status": body.get("status"), "mode": body.get("mode"),
                "illustrative_reasons": body.get("illustrative_reasons"),
                "blockers": body.get("blockers"), "safe_next_steps": body.get("safe_next_steps"),
                "status_basis": body.get("status_basis"), "reversal_evidence": body.get("reversal_evidence"),
                "sheet_id": body.get("sheet_id"), "revision": body.get("revision")}
    out.write_text(json.dumps(ringkas, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: {"status": v["status"], "mode": v["mode"], "blockers": len(v["blockers"] or [])}
                      for k, v in ringkas.items()}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
