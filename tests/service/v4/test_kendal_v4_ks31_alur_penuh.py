"""Smoke ujung-ke-ujung KS-31: diagnosis -> perbandingan -> hunian -> handoff -> run -> aliran -> lembar -> ekspor."""

from copy import deepcopy
import json
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from kendal import contract_v4
from service.app import _json_body
from service.decision_api import decision_router
from service.diagnosis_api import diagnosis_router
from service.facility_api import facility_router
from service.store import ApiError
from service.v4_store import V4Store


def fx(name):
    return contract_v4.fixture("api/" + name.removesuffix(".json"))


def H(role):
    return {"X-Sandbox-Role": role}


def mini_app(root):
    app = FastAPI()
    app.state.store = SimpleNamespace(root=root, code_ref="test")

    @app.exception_handler(ApiError)
    async def handle(_request, error):
        return JSONResponse(error.body, status_code=error.status)

    for make in (lambda: facility_router(_json_body), lambda: diagnosis_router(_json_body),
                 lambda: decision_router(_json_body)):
        app.include_router(make())
        app.include_router(make(), prefix="/api")
    return TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 34343))


def test_full_flow_both_prefixes(tmp_path, monkeypatch):
    monkeypatch.setenv("SANDBOX_DATA_DIR", str(tmp_path / "data"))
    client = mini_app(tmp_path)
    store = V4Store(tmp_path).initialize()
    for prefix in ("/v4/kendal", "/api/v4/kendal"):
        assert client.get(prefix + "/metrics").status_code == 200
    P = "/api/v4/kendal"

    # 1. diagnosis nyata: katalog teori komit kosong -> missing_input (benar, bukan karangan)
    posted = client.post(f"{P}/diagnoses", json=fx("diagnoses-post.json")["request"], headers=H("analis"))
    assert posted.status_code == 202
    diagnosis = client.get(f"{P}/diagnoses/{posted.json()['run_id']}").json()
    assert not contract_v4.schema_errors("Diagnosis", diagnosis, api=True)
    assert diagnosis["status"] == "missing_input" and diagnosis["held_indicators"]

    supply = store.latest("diagnosis", posted.json()["run_id"])["payload"]["supply"]
    assert supply["need"]["status"] == "missing_input" and supply["empty_zones"] == ["33.24.01.2001"]
    assert supply["population"]["status"] in ("tersedia_estimasi", "missing_input")

    # alternatif tersimpan (opsi tersedia hanya bila diagnosis berisi; di sini dari fixture beku)
    for option in fx("decision-sheets-post.json")["response"]["options"]:
        store.append("alternative", option["alt_id"], {
            "alternative": option, "facts": {"feasible": True, "group_impact_known": True,
                                             "violates_group_limit": False},
            "diagnosis_id": option["diagnosis_id"], "snapshot_id": "snap-sintetis-0001",
            "rule_version": "aturan-sintetis-1", "policy_version": "policy-sintetis-1"})
    alt_ids = ["alt-a-sintetis", "alt-b-sintetis"]

    # 2-4. perbandingan tapak, hunian, handoff
    comparison = client.post(f"{P}/site-comparisons", json=fx("site-comparisons.json")["request"])
    assert comparison.status_code == 200 and comparison.json()["preference"]["result"] == "DAHULUKAN_A"
    assert client.post(f"{P}/housing-checks", json=fx("housing-checks.json")["request"],
                       headers=H("petugas_perumahan")).status_code == 200
    handoff = client.post(f"{P}/handoff", json={"alt_ids": alt_ids}, headers=H("perencana"))
    assert handoff.status_code == 201 and handoff.json()["locked"] is True

    # 5. run v4 dari alternatif (idempoten)
    body = {"alt_ids": alt_ids, "proposed_alt_id": "alt-b-sintetis"}
    run = client.post(f"{P}/runs", json=body, headers=H("perencana"))
    assert run.status_code == 201
    run_id = run.json()["run_id"]
    again = client.post(f"{P}/runs", json=body, headers=H("perencana"))
    assert again.status_code == 200 and again.json()["run_id"] == run_id
    assert client.post(f"{P}/runs", json={"alt_ids": ["tidak-ada"]}, headers=H("perencana")).status_code == 404
    assert client.post(f"{P}/runs", json={"alt_ids": []}, headers=H("perencana")).json()["fields"]

    # 6. aliran dan penelusuran angka
    flows = {"channel": "procurement", "spend": "12000000000", "local_share": "0.6", "supplier_share": "0.4",
             "wage_share": "0.25", "local_spend_share": "0.6", "scenario_version_id": "A60"}
    assert client.post(f"{P}/runs/{run_id}/flows", json=flows, headers=H("analis")).status_code == 201
    got = client.get(f"{P}/runs/{run_id}/flows")
    assert got.status_code == 200 and not contract_v4.schema_errors("FlowsResponse", got.json(), api=True)
    trace = client.get(f"{P}/runs/{run_id}/numbers/worker_spending_local/trace").json()
    assert trace["value"] == "432000000" and trace["trail"][-1]["figure_id"] == "A60-1"

    # 7. lembar dari modul keputusan nyata, ulasan, ekspor
    request = dict(fx("decision-sheets-post.json")["request"], run_id=run_id)
    sheet = client.post(f"{P}/decision-sheets", json=request, headers=H("perencana"))
    assert sheet.status_code == 201, sheet.text
    sheet = sheet.json()
    assert not contract_v4.schema_errors("DecisionSheet", sheet, api=True)
    assert [o["alt_id"] for o in sheet["options"]] == alt_ids and sheet["policy_version"]
    review = client.post(f"{P}/decision-sheets/{sheet['sheet_id']}/reviews",
                         json=fx("decision-sheets-review.json")["request"], headers=H("penelaah"))
    assert review.status_code == 201
    exported = client.get(f"{P}/decision-sheets/{sheet['sheet_id']}/export/json", params={"raw": "true"}).json()
    assert exported["sheet"]["status"] == sheet["status"] and exported["package_hash"]

    # 8. realisasi (K17) dan pemulihan model
    real = {"sheet_id": sheet["sheet_id"], "metric_id": "additional_people_served", "target": "280",
            "unit": "warga", "realized": "250"}
    r = client.post(f"{P}/realizations", json=real, headers=H("analis"))
    assert r.status_code == 201 and r.json()["comparison"]["difference"] == "-30"
    assert client.post(f"{P}/realizations", json=dict(real, target="abc"), headers=H("analis")).status_code == 422
    assert client.post(f"{P}/realizations", json=dict(real, metric_id="ngawur"), headers=H("analis")).status_code == 404
    card = fx("models.json")["response"]["cards"][0]
    store.append("model_card", card["card_id"], card)
    store.append("model_card", card["card_id"], dict(card, n=5), expected_revision=1)
    restored = client.post(f"{P}/models/{card['card_id']}/restore", json={"revision": 1, "reason": "uji"},
                           headers=H("analis"))
    assert restored.status_code == 201 and restored.json()["revision"] == 3
    after = client.get(f"{P}/models/{card['card_id']}").json()
    assert after["n"] == card["n"] and not contract_v4.schema_errors("ModelCard", after, api=True)
    assert client.post(f"{P}/models/{card['card_id']}/restore", json={"revision": 9, "reason": "x"},
                       headers=H("analis")).status_code == 404
    assert client.post(f"{P}/models/{card['card_id']}/restore", json={"reason": ""},
                       headers=H("analis")).status_code == 422

