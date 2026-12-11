"""Tes API v4 (KS-31): fixture beku, idempotensi, 409/422/403, restart worker, ekspor, append-only."""

from copy import deepcopy
import json
import sqlite3
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
import pytest

from kendal import contract_v4
from kendal.facility import catalog as facility_catalog
from service.app import _json_body
from service.decision_api import decision_router
from service.diagnosis_api import diagnosis_router
from service.facility_api import facility_router
from service.store import ApiError
from service.v4_store import V4Store

P = "/v4/kendal"
FIX = "api/"


def fx(name):
    return contract_v4.fixture(FIX + name.removesuffix(".json"))


def collector_stub(group, period=None):
    return {"status": "succeeded", "manifest": {"files": 0},
            "gaps": [{"source": "portal-sintetis", "status": "perlu_akun", "requested_from": "pemilik data"}]}


def build_app(root, collector=collector_stub):
    app = FastAPI()
    app.state.store = SimpleNamespace(root=root, code_ref="test")

    @app.exception_handler(ApiError)
    async def handle(_request, error):
        return JSONResponse(error.body, status_code=error.status)

    for router in (facility_router(_json_body, collector=collector), diagnosis_router(_json_body),
                   decision_router(_json_body)):
        app.include_router(router)
    return TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 34343))


def registry_json():
    pend, bencana = facility_catalog.subtypes_of("pendidikan")[1].subtype_id, \
        facility_catalog.subtypes_of("kebencanaan")[0].subtype_id
    detail = fx("facility-detail.json")["response"]
    asset = detail["asset"]
    services = deepcopy(detail["services"])
    services[0]["subtype"], services[1]["subtype"] = pend, bencana
    return {"snapshot_id": asset["snapshot_id"], "katalog_versi": facility_catalog.CATALOG_VERSION,
            "jarak_konflasi_m": 150, "batas": "uji", "total_kandidat": 1,
            "aset": [{"asset": asset, "services": services, "merged_from": [], "catatan": {}}],
            "dikeluarkan": [], "tanpa_koordinat": [], "luar_katalog": {}, "duplikat_object_ref": [],
            "sumber": {s["source_id"]: dict(s, evidence_class="synthetic") for s in detail["sources"]}}


@pytest.fixture
def env(tmp_path, monkeypatch):
    data = tmp_path / "data"
    snap = registry_json()
    folder = data / "standar" / "fasilitas-uji"
    folder.mkdir(parents=True)
    (folder / "fasilitas.json").write_text(json.dumps(snap), encoding="utf-8")
    monkeypatch.setenv("SANDBOX_DATA_DIR", str(data))
    runtime = tmp_path / "rt"
    runtime.mkdir()
    return SimpleNamespace(root=runtime, client=build_app(runtime), store=V4Store(runtime).initialize(),
                           asset_id=snap["aset"][0]["asset"]["asset_id"])


def H(role):
    return {"X-Sandbox-Role": role}


def seed(env):
    """Alternatif, run dan kartu model sintetis dari fixture beku."""
    sheet = fx("decision-sheets-post.json")["response"]
    for option in sheet["options"]:
        env.store.append("alternative", option["alt_id"], {
            "alternative": option, "facts": {"feasible": True, "group_impact_known": True,
                                             "violates_group_limit": False},
            "diagnosis_id": option["diagnosis_id"], "snapshot_id": "snap-sintetis-0001",
            "rule_version": "aturan-sintetis-1", "policy_version": "policy-sintetis-1"})
    env.store.append("model_card", "kartu-sintetis-1", fx("models.json")["response"]["cards"][0])
    flows = {"channel": "procurement", "spend": "12000000000", "local_share": "0.6", "supplier_share": "0.4",
             "wage_share": "0.25", "local_spend_share": "0.6", "scenario_version_id": "A60"}
    r = env.client.post(f"{P}/runs/run-sintetis-1/flows", json=flows, headers=H("analis"))
    assert r.status_code == 201, r.text
    return flows


def check(name, response, expected_status=None):
    f = fx(name + ".json")
    assert response.status_code == (expected_status or f["http_status"]), response.text
    errors = contract_v4.schema_errors(f["response_schema"], response.json(), api=True)
    assert not errors, errors
    return response.json()


def test_every_api_fixture_matches_status_and_schema(env):
    seed(env)
    c = env.client
    check("catalog", c.get(f"{P}/catalog"))
    check("coverage", c.get(f"{P}/coverage", params={"snapshot_id": "fasilitas-uji"}))
    check("facilities", c.get(f"{P}/facilities", params={"family_id": "pendidikan"}))
    check("facility-detail", c.get(f"{P}/facilities/{env.asset_id}"))
    check("models", c.get(f"{P}/models"))
    metrics = check("metrics", c.get(f"{P}/metrics"))
    assert {m["metric_id"] for m in metrics["metrics"]} == {m["metric_id"] for m in contract_v4.metrics()}
    post = check("collections-post", c.post(f"{P}/collections", json=fx("collections-post.json")["request"],
                                            headers=H("analis")))
    state = check("collections-get", c.get(f"{P}/collections/{post['run_id']}"))
    assert state["status"] == "succeeded" and state["gaps"][0]["status"] == "perlu_akun"
    d = check("diagnoses-post", c.post(f"{P}/diagnoses", json=fx("diagnoses-post.json")["request"],
                                       headers=H("analis")))
    got = check("diagnoses-get", c.get(f"{P}/diagnoses/{d['run_id']}"))
    assert got["status"] == "missing_input" and got["held_indicators"]  # modul KS-22 belum masuk: tanpa angka karangan
    check("site-comparisons", c.post(f"{P}/site-comparisons", json=fx("site-comparisons.json")["request"]))
    check("housing-checks", c.post(f"{P}/housing-checks", json=fx("housing-checks.json")["request"],
                                   headers=H("petugas_perumahan")))
    check("handoff", c.post(f"{P}/handoff", json=fx("handoff.json")["request"], headers=H("perencana")))
    check("run-flows", c.get(f"{P}/runs/run-sintetis-1/flows"))
    sheet = check("decision-sheets-post", c.post(f"{P}/decision-sheets",
                                                 json=fx("decision-sheets-post.json")["request"],
                                                 headers=H("perencana")))
    check("decision-sheets-review", c.post(f"{P}/decision-sheets/{sheet['sheet_id']}/reviews",
                                           json=fx("decision-sheets-review.json")["request"], headers=H("penelaah")))
    check("decision-sheets-export", c.get(f"{P}/decision-sheets/{sheet['sheet_id']}/export/html",
                                          headers=H("perencana")))
    check("corrections", c.post(f"{P}/corrections", json=fx("corrections.json")["request"],
                                headers=H("fasilitator")))


def test_error_fixtures_codes_and_status(env):
    seed(env)
    c = env.client
    sheet = c.post(f"{P}/decision-sheets", json=fx("decision-sheets-post.json")["request"],
                   headers=H("perencana")).json()
    cases = [
        ("error-403-forbidden_role", c.post(f"{P}/housing-checks", json=fx("housing-checks.json")["request"],
                                            headers=H("warga"))),
        ("error-409-revision_conflict", c.post(
            f"{P}/decision-sheets/{sheet['sheet_id']}/reviews",
            json=dict(fx("decision-sheets-review.json")["request"], expected_revision=7), headers=H("penelaah"))),
        ("error-422-invalid_input", c.post(f"{P}/collections", json={"group": "ngawur"}, headers=H("analis"))),
        ("error-422-cross_stage_sum_forbidden", None),
    ]
    flows = {"channel": "operation", "spend": "100", "local_share": "0.5", "supplier_share": "0.5",
             "wage_share": "0.5", "local_spend_share": "0.5", "scenario_version_id": "OP"}
    assert c.post(f"{P}/runs/run-sintetis-1/flows", json=flows, headers=H("analis")).status_code == 201
    cases[3] = (cases[3][0], c.get(f"{P}/runs/run-sintetis-1/flows", params={"aggregate": "sum"}))
    for name, response in cases:
        f = fx(name + ".json")
        assert response.status_code == f["http_status"], (name, response.text)
        body = response.json()
        assert not contract_v4.schema_errors("ErrorEnvelope", body, api=True)
        assert body["code"] == f["response"]["code"]
    invalid = cases[2][1].json()
    assert "group" in invalid["fields"]


def test_single_step_sum_allowed_and_four_chain_steps_forbidden(env):
    seed(env)
    one = env.client.get(f"{P}/runs/run-sintetis-1/flows", params={"aggregate": "sum", "payee": "pemasok-lokal"})
    assert one.status_code == 200 and one.json()["aggregate"] == {"value": "2880000000", "count": 1}
    four = env.client.get(f"{P}/runs/run-sintetis-1/flows",
                          params={"aggregate": "sum", "channel": "procurement", "phase_id": "konstruksi"})
    assert four.status_code == 422 and four.json()["code"] == "cross_stage_sum_forbidden"
    assert four.json()["fields"] == {"flows": "cross_stage"}


def test_idempotent_requests(env):
    seed(env)
    c = env.client
    body = fx("diagnoses-post.json")["request"]
    one = c.post(f"{P}/diagnoses", json=body, headers=H("analis")).json()
    two = c.post(f"{P}/diagnoses", json=body, headers=H("analis")).json()
    assert one["run_id"] == two["run_id"] and one["idempotent_replay"] is False and two["idempotent_replay"] is True
    clash = c.post(f"{P}/diagnoses", json=dict(body, mode="keputusan"), headers=H("analis"))
    assert clash.status_code == 409 and clash.json()["code"] == "idempotency_conflict"
    assert len(env.store.history("diagnosis", one["run_id"])) == 3  # queued, running, done: tidak dobel
    req = fx("decision-sheets-post.json")["request"]
    first = c.post(f"{P}/decision-sheets", json=req, headers=H("perencana"))
    again = c.post(f"{P}/decision-sheets", json=req, headers=H("perencana"))
    assert first.status_code == 201 and again.status_code == 200 and first.json() == again.json()
    changed = deepcopy(req)
    changed["requested_decision"] = "Apakah usulan ditunda?"
    third = c.post(f"{P}/decision-sheets", json=changed, headers=H("perencana"))
    assert third.json()["revision"] == 2 and third.json()["sheet_id"] == first.json()["sheet_id"]
    a, b = (c.post(f"{P}/corrections", json=fx("corrections.json")["request"], headers=H("fasilitator")).json()
            for _ in range(2))
    assert a == b


def test_review_conflict_and_not_inherited(env):
    seed(env)
    c = env.client
    req = fx("decision-sheets-post.json")["request"]
    sheet = c.post(f"{P}/decision-sheets", json=req, headers=H("perencana")).json()
    rev = fx("decision-sheets-review.json")["request"]
    ok = c.post(f"{P}/decision-sheets/{sheet['sheet_id']}/reviews", json=rev, headers=H("penelaah"))
    assert ok.status_code == 201 and ok.json()["revision"] == 1
    changed = dict(req, requested_decision="Apakah usulan ditunda?")
    c.post(f"{P}/decision-sheets", json=changed, headers=H("perencana"))
    stale = c.post(f"{P}/decision-sheets/{sheet['sheet_id']}/reviews", json=rev, headers=H("penelaah"))
    assert stale.status_code == 409 and stale.json()["fields"] == {"expected_revision": "stale"}
    mismatch = c.post(f"{P}/decision-sheets/{sheet['sheet_id']}/reviews", json=dict(rev, role="analis"),
                      headers=H("penelaah"))
    assert mismatch.status_code == 403
    pii = c.post(f"{P}/decision-sheets/{sheet['sheet_id']}/reviews",
                 json=dict(rev, expected_revision=2, reason="hubungi 081234567890"), headers=H("penelaah"))
    assert pii.status_code == 422 and "reason" in pii.json()["fields"]


def test_roles_and_validation(env):
    seed(env)
    c = env.client
    assert c.post(f"{P}/corrections", json=fx("corrections.json")["request"], headers=H("analis")).status_code == 403
    assert c.post(f"{P}/corrections", json=fx("corrections.json")["request"]).status_code == 403
    bad = dict(fx("corrections.json")["request"], text="NIK 3324010101010001")
    r = c.post(f"{P}/corrections", json=bad, headers=H("fasilitator"))
    assert r.status_code == 422 and "text" in r.json()["fields"]
    assert c.post(f"{P}/corrections", json={"subject_ref": "x"}, headers=H("fasilitator")).json()["fields"]
    unknown = c.get(f"{P}/catalog", headers=H("tukang"))
    assert unknown.status_code in (200, 422)
    assert c.post(f"{P}/diagnoses", json=fx("diagnoses-post.json")["request"]).status_code == 403
    assert c.get(f"{P}/facilities", params={"family_id": "ngawur"}).json()["fields"] == {"family_id": "keluarga tidak dikenal"}
    assert c.get(f"{P}/facilities/tidak-ada").status_code == 404
    assert c.get(f"{P}/runs/tidak-ada/flows").status_code == 404
    assert c.post(f"{P}/decision-sheets", json=dict(fx("decision-sheets-post.json")["request"], run_id="tidak-ada"),
                  headers=H("perencana")).status_code == 404


def test_worker_restart_and_retry(env):
    """Tugas queued tanpa pekerja diselesaikan oleh instance baru; GET berulang tidak menambah revisi."""
    body = fx("diagnoses-post.json")["request"]
    core = {k: v for k, v in body.items() if k != "idempotency_key"}
    env.store.append("diagnosis", "diag-tertahan", {"request": core, "job_status": "running", "result": None,
                                                    "claimed_at": "2020-01-01T00:00:00+07:00"})
    env.store.append("collection", "koleksi-tertahan", {"group": "fasilitas", "period": None, "status": "queued",
                                                         "job_status": "queued", "manifest": None, "gaps": []})
    restarted = build_app(env.root)
    got = restarted.get(f"{P}/diagnoses/diag-tertahan")
    assert got.status_code == 200 and got.json()["diagnosis_id"] == "diag-tertahan"
    revisions = len(env.store.history("diagnosis", "diag-tertahan"))
    again = restarted.get(f"{P}/diagnoses/diag-tertahan")
    assert again.json() == got.json() and len(env.store.history("diagnosis", "diag-tertahan")) == revisions
    state = restarted.get(f"{P}/collections/koleksi-tertahan").json()
    assert state["status"] == "succeeded"


def test_collection_failure_is_recorded_as_gap(env):
    def failing(group, period=None):
        return {"status": "failed", "manifest": None,
                "gaps": [{"source": group, "status": "ditolak_klien_tanpa_kontak", "requested_from": "pemilik data"}]}

    client = build_app(env.root, failing)
    posted = client.post(f"{P}/collections", json={"group": "fasilitas"}, headers=H("analis")).json()
    state = client.get(f"{P}/collections/{posted['run_id']}").json()
    assert state["status"] == "failed" and state["gaps"][0]["status"] == "gagal"
    assert "ditolak_klien_tanpa_kontak" in state["gaps"][0]["source"]
    assert not contract_v4.schema_errors("CollectionState", state, api=True)


def test_append_only_triggers(env):
    env.store.append("model_card", "k1", {"a": 1})
    db = sqlite3.connect(env.store.path)
    with pytest.raises(sqlite3.DatabaseError):
        db.execute("UPDATE records SET payload='{}'")
    with pytest.raises(sqlite3.DatabaseError):
        db.execute("DELETE FROM records")
    db.close()
    second = env.store.append("model_card", "k1", {"a": 2}, expected_revision=1)
    assert second["revision"] == 2 and len(env.store.history("model_card", "k1")) == 2
    with pytest.raises(ApiError) as error:
        env.store.append("model_card", "k1", {"a": 3}, expected_revision=1)
    assert error.value.status == 409


def test_export_same_package_and_small_cell_suppression(env):
    seed(env)
    option = deepcopy(fx("decision-sheets-post.json")["response"]["options"][1])
    option["alt_id"] = "alt-kecil"
    option["affected"]["households"] = 3
    env.store.append("run", "run-kecil", {})
    env.store.append("diagnosis", "run-kecil", {"job_status": "done", "request": {}, "result": {
        "options": [option], "policy_version": "policy-sintetis-1", "snapshot_id": "s", "rule_version": "r"}})
    req = dict(fx("decision-sheets-post.json")["request"], run_id="run-kecil")
    sheet = env.client.post(f"{P}/decision-sheets", json=req, headers=H("perencana")).json()
    sid = sheet["sheet_id"]
    public = env.client.get(f"{P}/decision-sheets/{sid}/export/json", params={"raw": "true"}).json()
    internal = env.client.get(f"{P}/decision-sheets/{sid}/export/json", params={"raw": "true"},
                              headers=H("perencana")).json()
    assert public["sheet"]["options"][0]["affected"]["households"] is None
    assert public["sheet"]["options"][0]["affected"]["suppressed_cells"] == ["households"]
    assert internal["sheet"]["options"][0]["affected"]["households"] == 3
    html = env.client.get(f"{P}/decision-sheets/{sid}/export/html", params={"raw": "true"})
    csv_ = env.client.get(f"{P}/decision-sheets/{sid}/export/csv")
    assert html.headers["content-type"].startswith("text/html")
    assert "OpenStreetMap contributors" not in html.text and "lineage_data_tidak_diketahui" in html.text
    assert "ILUSTRATIF" in html.text and public["package_hash"] in html.text and public["package_hash"] in csv_.text
    assert "bukan persetujuan resmi" in public["disclaimer"]
    assert env.client.get(f"{P}/decision-sheets/{sid}/export/pdf").status_code == 404
    assert len(env.store.history("download_log", sid)) >= 4


def test_trace_and_version_diff_and_handoff_lock(env):
    seed(env)
    c = env.client
    t = c.get(f"{P}/runs/run-sintetis-1/numbers/supplier_orders_local/trace").json()
    assert t["value"] == "2880000000" and [n["figure_id"] for n in t["trail"]] == ["supplier_orders_local", "A60-2", "A60-1"]
    assert c.get(f"{P}/runs/run-sintetis-1/numbers/fte_operation/trace").json()["status"] == "missing_input"
    assert c.get(f"{P}/runs/run-sintetis-1/numbers/ngawur/trace").status_code == 404
    v1 = {"version_id": "v1", "network_time_min": 10, "capacity": 100, "hours": [["07:00", "13:00"]],
          "metrics": {"additional_people_served": 100}}
    v2 = dict(v1, version_id="v2", network_time_min=8, capacity=120)
    for v in (v1, v2):
        assert c.post(f"{P}/runs/run-sintetis-1/versions", json=v, headers=H("analis")).status_code == 201
    diff = c.get(f"{P}/runs/run-sintetis-1/versions/diff", params={"before": "v1", "after": "v2"}).json()
    assert {x["cause"]: x["status"] for x in diff["report"]["causes"]}["waktu_jaringan"] == "berubah"
    env.store.append("alternative", "alt-lain", {"alternative": fx("decision-sheets-post.json")["response"]["options"][0],
                                                  "facts": {}, "snapshot_id": "snap-lain",
                                                  "rule_version": "r", "policy_version": "p"})
    mixed = c.post(f"{P}/handoff", json={"alt_ids": ["alt-a-sintetis", "alt-lain"]}, headers=H("perencana"))
    assert mixed.status_code == 422 and "alt_ids" in mixed.json()["fields"]
    assert c.post(f"{P}/handoff", json={"alt_ids": ["alt-a-sintetis", "alt-b-sintetis"]},
                  headers=H("perencana")).json()["locked"] is True


def test_site_comparison_without_tolerance_hides_b(env):
    seed(env)
    req = dict(fx("site-comparisons.json")["request"], tolerance_set=None)
    r = env.client.post(f"{P}/site-comparisons", json=req).json()
    assert r["preference"]["result"] == "DITOLAK" and r["b_group"] == [] and r["panel_b_reason"] == "butuh_toleransi"
    assert not contract_v4.schema_errors("SiteComparisonResponse", r, api=True)


def test_real_collector_runner_reports_direct_fetch_refusal_as_gaps(tmp_path):
    """Pengambilan langsung ditolak klien KS-10 (kontak belum ditetapkan): tercatat sebagai kesenjangan, tidak dihindari."""
    from service import collector_runner

    result = collector_runner.run_group("fasilitas", None, tmp_path)
    assert result["status"] in ("succeeded", "failed")
    assert result["gaps"], result
    assert all(g["status"] in collector_runner.GAP_STATUSES for g in result["gaps"])
    other = collector_runner.run_group("jaringan")
    assert other["gaps"][0]["status"] == "gagal" and "kolektor_belum_dihubungkan" in other["gaps"][0]["source"]
