"""HTTP and persistence coverage for the December SB-22 contract."""

from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import csv
from decimal import Decimal
import gzip
from hashlib import sha256
import io
import json
import sqlite3
from threading import Event
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
import pytest

from service.app import _json_body
from service.store import ApiError

PREFIX = "/v3/kendal"
DIGEST = "f" * 64
PRIVATE = "FIXTURE-PRIVATE-IDENTITY"
EXACT = "-1234567890123456789.000123"


class Model:
    def __init__(self):
        self.calls = 0
        self.value = Decimal(EXACT)
        self.entered = Event()
        self.resume = Event()
        self.resume.set()
        self.snapshot = {
            "snapshot_id": "kendal-status-quo:" + DIGEST, "manifest_hash": DIGEST,
            "cutoff_at": "2026-11-30T23:59:59+07:00", "geography_version": "test",
            "geography_hash": "e" * 64, "status": "partial", "layer_ids": [], "layers": [],
            "sources": [{"source_id": "private-evidence", "rights": "restricted",
                         "title": PRIVATE, "uri": "file:///E:/secret.xlsx"}],
        }
        self.catalog = {
            "version": "fixture.1", "package_id": "package-fixture",
            "model": {"file_hashes": {"fixture-finance": "a" * 64}},
            "scenario_matrix": [
                {"id": "program-12", "depth_lws": -12, "phase_ids": ["PH1", "PH2", "PH3"]},
                {"id": "program-14", "depth_lws": -14, "phase_ids": ["PH1", "PH2", "PH3"]},
                {"id": "aktivasi", "depth_lws": None, "phase_ids": ["PH1"]},
                {"id": "tanpa-program", "depth_lws": None, "phase_ids": []},
            ],
            "schedules": {
                "program-12": [{"phase_id": f"PH{phase}", "construction_start_year": year,
                                "operation_year": year + 2, "private_field": PRIVATE}
                               for phase, year in enumerate((2026, 2030, 2036), 1)],
                "program-14": [{"phase_id": f"PH{phase}", "construction_start_year": year,
                                "operation_year": year + 2}
                               for phase, year in enumerate((2026, 2033, 2038), 1)],
                "aktivasi": [{"phase_id": "PH1", "construction_start_year": 2026, "operation_year": 2028}],
                "tanpa-program": [],
            },
            "groups": [{"id": "identity", "fields": ["proponent", "polygon", "sector", "project_id"]},
                       {"id": "finance", "fields": ["capex", "discount_rate", "institution", "financing_schedule"]},
                       {"id": "engineering", "fields": ["capacity"]}],
            "prefill": {"capex": {"value": EXACT, "source_id": "fixture-finance", "unit": "IDR"}},
        }

    def baseline_snapshot(self):
        return deepcopy(self.snapshot)

    def program_catalog(self):
        return deepcopy(self.catalog)

    def compare(self, proposal, seed):
        self.calls += 1
        self.entered.set()
        assert self.resume.wait(10)
        point = {"value": self.value, "status": "computed", "unit": "IDR",
                 "source_ids": ["fixture-finance"],
                 "evidence": [{"source_id": "fixture-finance", "locator": "E:/secret.xlsx"}]}
        return {
            "status": "partial",
            "finance": {
                "metrics": {"fnpv": point, "gap": {"value": 0, "unit": "IDR", "status": "computed"},
                            "formula_unit": {"value": 5, "unit": "=1+1", "status": "computed"}},
                "annual": [{"year": 2027, "fcff_nominal_idr": self.value}],
                "phases": [], "reconciliation": [],
            },
            "activity": {"metrics": [], "ledger": [{"name": PRIVATE, "value": 123}],
                         "diagnostics": {"status": "partial", "raw_rows": [{"identity": PRIVATE}]}},
            "regional": {"metrics": [{"metric_id": "withheld", "value": 12, "unit": "FTE",
                                      "status": "computed", "access": "restricted"}], "diagnostics": {}},
            "environment": {"metrics": [], "diagnostics": {}},
            "policy": [{"metric_id": "fnpv", "status": "computed", "value": self.value,
                        "unit": "IDR", "monitoring": "<script>alert(1)</script>"}],
            "annual_comparison": [{"metric_id": "trips", "year": 2027, "unit": "trips",
                                   "baseline": 3, "scenario": 3, "delta": 0, "status": "computed"}],
            "evidence": [{"source_id": "private-evidence", "raw_rows": [PRIVATE]}],
            "raw_rows": [PRIVATE], "private": PRIVATE,
        }


def client_for(tmp_path, model, *, code_ref="fixture-code", address="127.0.0.1"):
    from service.kendal_api import kendal_router

    app = FastAPI()
    app.state.store = SimpleNamespace(root=tmp_path, code_ref=code_ref)

    @app.exception_handler(ApiError)
    async def error_handler(_request, error):
        return JSONResponse(error.body, status_code=error.status)

    app.include_router(kendal_router(_json_body, model=model, implementation_ref=code_ref))
    return TestClient(app, base_url="http://127.0.0.1", client=(address, 34343))


@pytest.fixture
def api(tmp_path):
    model = Model()
    with client_for(tmp_path, model) as client:
        yield client, model


def draft(**changes):
    return {"proposal_id": "uji", "parent_version": None, "case_id": "program-12",
            "groups": {}, "patches": [], "shocks": {}} | changes


def patch(**changes):
    return {"featureId": "new/pad", "baseFeatureId": None, "operation": "add",
            "name": "Pad", "phaseId": 2, "startYear": 2031, "endYear": None,
            "heightM": 12.5, "elevationM": None, "verticalDatum": "LWS", "sourceIds": [],
            "uncertainty": "Konseptual", "geometry": {"type": "Polygon", "coordinates": [
                [[110.20, -6.90], [110.21, -6.90], [110.21, -6.89], [110.20, -6.90]]
            ]}} | changes


def post_run(client):
    saved = client.post(PREFIX + "/proposals", json=draft())
    assert saved.status_code == 201, saved.text
    request = {"proposal_ref": saved.json()["proposal_ref"], "seed": 9}
    return client.post(PREFIX + "/runs", json=request), request


def test_proposals_save_reopen_and_clone_revc_patches(api):
    client, _ = api
    first = draft(patches=[patch()])
    response = client.post(PREFIX + "/proposals", json=first)
    assert response.status_code == 201, response.text
    assert response.json() == first | {"proposal_ref": "uji@1", "version": 1}
    second = client.post(PREFIX + "/proposals", json=first | {"parent_version": 1})
    assert second.status_code == 201
    assert client.post(PREFIX + "/proposals", json=first | {"parent_version": 1}).status_code == 409
    assert client.get(PREFIX + "/proposals/uji@1").json() == response.json()
    clone = client.post(PREFIX + "/proposals", json=first | {"proposal_id": "klon", "clone_from": "uji@1"})
    assert clone.status_code == 201
    assert clone.json()["clone_from"] == "uji@1"
    assert clone.json()["proposal_ref"] == "klon@1"


@pytest.mark.parametrize("changes", [
    {"case_id": "other"}, {"parent_version": True}, {"groups": {"bogus": {}}},
    {"groups": {"identity": {"not_a_field": 1}}}, {"groups": {"finance": {"capex": 1.2}}},
    {"shocks": {"demand_multiplier": False}}, {"shocks": {"operation_delay_years": "1.5"}},
    {"shocks": {"unknown": 2}}, {"patches": [patch()] * 501},
    {"groups": {"finance": {"discount_rate": "1.01"}}},
    {"groups": {"finance": {"discount_rate": ""}}},
    {"shocks": {"operation_delay_years": "1.0"}},
    {"groups": {"finance": {"institution": "S-F"}}},
    {"groups": {"finance": {"financing_schedule": {"2027": -5}}}},
    {"groups": {"finance": {"financing_schedule": {"2027": 1.9}}}},
    {"groups": {"finance": {"financing_schedule": {"2027.0": "1"}}}},
    {"groups": {"finance": {"financing_schedule": {"1900": "1"}}}},
    {"patches": [patch(geometry={"type": "MultiPolygon", "coordinates": []})]},
    {"patches": [patch(geometry={"type": "Polygon", "coordinates": [[[110, -7]] * 501]})]},
    {"patches": [patch(geometry={"type": "Polygon", "coordinates": [
        [[110, -7], [110.1, -7], [110, -6.9], [110.1, -6.9], [110, -7]] ]})]},
    {"patches": [patch(elevationM=5)]}, {"patches": [patch(phaseId=True)]},
    {"patches": [patch(operation="remove", baseFeatureId="new/pad")]},
    {"patches": [patch(), patch()]},
])
def test_invalid_proposals_do_not_create_versions(api, changes):
    client, _ = api
    rejected = client.post(PREFIX + "/proposals", json=draft(**changes))
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["fields"]
    assert client.get(PREFIX + "/proposals/uji@1").status_code == 404


def test_same_seed_and_proposal_are_stable_and_replay_recomputes(api):
    client, model = api
    run, request = post_run(client)
    assert run.status_code == 201, run.text
    bundle = run.json()
    url = PREFIX + "/runs/" + bundle["run_id"]
    assert client.post(PREFIX + "/runs", json=request).content == run.content
    assert client.get(url).content == run.content
    assert model.calls == 1
    context = client.get(url + "/context").json()
    assert context["baseline_snapshot_id"] == model.snapshot["snapshot_id"]
    assert context["project_cost_snapshot_id"] == "package-fixture"
    assert context["seed"] == 9
    replay = client.post(url + "/replay").json()
    assert replay["matches"] is True and model.calls == 2
    assert replay["stored_result_hash"] == replay["replayed_result_hash"]
    assert replay["stored_result_hash"] == bundle["manifest"]["result_hash"]
    model.value = Decimal(0)
    replay = client.post(url + "/replay").json()
    assert replay["matches"] is False and model.calls == 3
    assert replay["stored_result_hash"] != replay["replayed_result_hash"]
    assert client.get(url).content == run.content


@pytest.mark.parametrize("shift", ["baseline", "package", "code"])
def test_pin_drift_disables_replay_and_preserves_historical_result(tmp_path, shift):
    model = Model()
    with client_for(tmp_path, model) as client:
        run, request = post_run(client)
        assert run.status_code == 201, run.text
        url = PREFIX + "/runs/" + run.json()["run_id"]
    if shift == "baseline":
        model.snapshot["geography_version"] = "changed"
    if shift == "package":
        model.catalog["model"]["file_hashes"]["fixture-finance"] = "b" * 64
    with client_for(tmp_path, model, code_ref="new" if shift == "code" else "fixture-code") as client:
        assert client.get(url).content == run.content
        assert client.post(PREFIX + "/runs", json=request).content == run.content
        replay = client.post(url + "/replay")
        assert replay.status_code == 409
        assert replay.json()["code"] == "replay_version_unavailable"
        assert model.calls == 1


def test_public_boundary_and_exact_local_exports(api, tmp_path):
    client, _ = api
    response, _ = post_run(client)
    assert response.status_code == 201, response.text
    run = response.json()
    url = PREFIX + "/runs/" + run["run_id"]
    assert run["result"]["finance"]["metrics"]["fnpv"]["value"] == EXACT
    assert run["result"]["regional"]["metrics"][0]["value"] is None
    assert run["result"]["activity"]["ledger"] == []
    assert client.get(url + "/export/json").content == response.content
    csv_response = client.get(url + "/export/csv")
    html_response = client.get(url + "/export/html")
    rows = list(csv.DictReader(io.StringIO(csv_response.text)))
    assert any(row["metric_id"] == "fnpv" and row["value"] == EXACT for row in rows)
    assert any(row["metric_id"] == "fcff_nominal_idr" and row["value"] == EXACT for row in rows)
    assert any(row["metric_id"] == "gap" and row["value"] == "0" for row in rows)
    assert any(row["metric_id"] == "formula_unit" and row["unit"] == "'=1+1" for row in rows)
    assert any(row["metric_id"] == "trips" and row["series"] == "delta" and row["value"] == "0" for row in rows)
    assert EXACT in html_response.text and "<script>" not in html_response.text
    for output in (response, csv_response, html_response, client.get(url + "/context")):
        assert PRIVATE not in output.text and "secret.xlsx" not in output.text
        assert "private-evidence" not in output.text
    assert client.get(url + "/export/json", headers={"X-Forwarded-For": "203.0.113.10"}).status_code == 403
    assert client.get(url + "/export/json", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    with client_for(tmp_path, Model(), address="203.0.113.10") as remote:
        public = remote.get(PREFIX + "/snapshot")
        assert public.status_code == 200
        assert PRIVATE not in public.text and "secret.xlsx" not in public.text
        for suffix in ("", "/context", "/export/json", "/export/csv", "/export/html"):
            assert remote.get(url + suffix).status_code == 403


def test_concurrent_runs_share_a_single_result(api):
    client, model = api
    saved = client.post(PREFIX + "/proposals", json=draft()).json()
    payload = {"proposal_ref": saved["proposal_ref"], "seed": 9}
    with ThreadPoolExecutor(2) as pool:
        model.resume.clear()
        first = pool.submit(client.post, PREFIX + "/runs", json=payload)
        try:
            assert model.entered.wait(5)
            second = pool.submit(client.post, PREFIX + "/runs", json=payload)
        finally:
            model.resume.set()
        outcomes = [first.result(), second.result()]
    assert sorted(response.status_code for response in outcomes) == [200, 201]
    assert outcomes[0].content == outcomes[1].content
    assert model.calls == 1


def test_pinned_package_conflict_fails_before_a_new_comparison(api):
    client, model = api
    initial, request = post_run(client)
    assert initial.status_code == 201
    model.catalog["model"]["file_hashes"]["fixture-finance"] = "c" * 64
    rejected = client.post(PREFIX + "/runs", json=request | {"seed": 10})
    assert rejected.status_code == 409
    assert rejected.json()["code"] == "snapshot_pin_conflict"
    assert model.calls == 1


def test_snapshot_drift_during_comparison_cannot_commit(api):
    client, model = api
    original = model.compare

    def drift(proposal, seed):
        result = original(proposal, seed)
        model.snapshot["geography_version"] = "changed"
        return result

    model.compare = drift
    failed, request = post_run(client)
    assert failed.status_code == 409, failed.text
    assert failed.json()["code"] == "run_version_unavailable"
    url = PREFIX + "/runs/" + failed.json()["run_id"]
    assert client.get(url).json()["code"] == "run_pending"
    model.snapshot["geography_version"] = "test"
    model.compare = original
    retried = client.post(PREFIX + "/runs", json=request)
    assert retried.status_code == 201
    assert retried.json()["run_id"] == failed.json()["run_id"]


def test_failed_compute_keeps_same_pin_across_restart(tmp_path):
    model = Model()
    compare = model.compare

    def unavailable(*_):
        raise ValueError(PRIVATE)

    model.compare = unavailable
    with client_for(tmp_path, model) as client:
        failed, request = post_run(client)
        assert failed.status_code == 503
        assert PRIVATE not in failed.text
    model.compare = compare
    with client_for(tmp_path, model) as client:
        success = client.post(PREFIX + "/runs", json=request)
        assert success.status_code == 201
        assert model.calls == 1
        assert failed.json()["run_id"] == success.json()["run_id"]


def test_busy_database_retries_whole_transaction(api, tmp_path):
    client, _ = api
    assert client.post(PREFIX + "/proposals", json=draft()).status_code == 201
    with sqlite3.connect(tmp_path / "kendal.sqlite3") as db, ThreadPoolExecutor(1) as pool:
        db.execute("BEGIN IMMEDIATE")
        started = Event()

        def submit():
            started.set()
            return client.post(PREFIX + "/proposals", json=draft(parent_version=1))

        future = pool.submit(submit)
        assert started.wait(5)
        from time import sleep
        sleep(0.35)
        db.rollback()
        assert future.result().status_code == 201


def test_joined_decision_aggregates_and_nested_comparisons(api):
    client, model = api
    original = model.compare
    cell = {"value": EXACT, "status": "illustrative", "source_ids": ["fixture-finance"],
            "reason_codes": ["FIXTURE"]}
    pair = {"metric_id": "emissions", "year": 2027, "unit": "tCO₂e", "baseline": cell,
            "scenario": cell | {"value": "0"}, "delta": cell, "baseline_ref": "tanpa-program@1"}
    period = {"metric_id": "regional_ntb", "period": "2027–2029", "unit": "IDR",
              "geography_id": "33-rest", "baseline": "0", "scenario": EXACT, "delta": EXACT,
              "status": "illustrative", "source_ids": ["fixture-finance"]}
    stress = {"metric_id": "regional_ntb", "period": "2027–2029", "unit": "IDR",
              "kind": "fs_local_content_scenarios", "values": {"rendah": EXACT, "tengah": 0, "tinggi": None},
              "source_ids": ["fixture-finance"]}

    def assembled(proposal, seed):
        result = original(proposal, seed)
        result["regional"].update(period_comparison=[period], sensitivity=[stress])
        result["environment"]["diagnostics"].update(
            baseline={"scenario_ref": "tanpa-program@1", "status": "partial", "raw_rows": [PRIVATE]},
            scenario={"scenario_ref": "uji@1", "status": "partial"},
            comparison=[pair],
            inventory=[{"identity": PRIVATE, "value": 5}],
            risk={"status": "partial", "method_id": "risk.port.v1", "seed": seed,
                  "funding": {"gap": cell | {"metric_id": "funding_gap", "unit": "IDR"}},
                  "dredging_by_phase": {"PH1": {"capital_m3": "50", "activity_refs": [PRIVATE]}},
                  "sediment": {"unit": "m3", "annual": {"2027": {
                      "reference": {"scenario": cell, "baseline": cell, "delta": cell},
                      "project_only": {
                          "value": "5.125", "phase_id": "PH2", "model_case": "breakwater",
                          "status": "computed", "annual_volume_range": {"p10": "3", "p50": "5.125", "p90": "8"},
                          "stress": {"kind": "deterministic_scenario_endpoints",
                                     "low": "4.5", "reference": "5.125", "high": "6.3331",
                                     "source_ids": ["fixture-finance"]},
                          "source_ids": ["fixture-finance"], "activity_refs": [PRIVATE],
                      },
                      "monte_carlo": {"status": "partial", "seed": seed, "outcomes": {"delta_m3": {
                          "status": "illustrative", "interval": {"kind": "parameter", "p50": "7.123"},
                          "distributions": [PRIVATE], "valid_draws": 100}}},

                  }, "2028": {"monte_carlo": {"status": "missing_input", "outcomes": None}}}}},
        )
        result["forecast"] = {"facility": "Fixture port", "series": {"TEU": {
            "model_card": {"selected_model": "naive", "observations": 2, "raw_rows": [PRIVATE]},
            "annual": {"2027": {"value": EXACT, "reason_code": None}},
        }}}
        return result

    model.compare = assembled
    run, _ = post_run(client)
    assert run.status_code == 201, run.text
    assert PRIVATE not in run.text
    data = run.json()["result"]
    assert data["regional"]["period_comparison"][0]["geography_id"] == "33-rest"
    assert data["regional"]["sensitivity"][0]["values"] == {"rendah": EXACT, "tengah": "0", "tinggi": None}
    diagnostics = data["environment"]["diagnostics"]
    assert diagnostics["baseline"]["scenario_ref"] == "tanpa-program@1"
    assert diagnostics["comparison"][0]["baseline"]["value"] == EXACT
    assert diagnostics["risk"]["funding"]["gap"]["value"] == EXACT
    assert diagnostics["risk"]["dredging_by_phase"]["PH1"]["capital_m3"] == "50"
    assert diagnostics["risk"]["sediment"]["annual"]["2027"]["reference"]["scenario"]["value"] == EXACT
    year = diagnostics["risk"]["sediment"]["annual"]["2027"]
    assert year["project_only"]["model_case"] == "breakwater"
    assert year["project_only"]["annual_volume_range"]["p50"] == "5.125"
    assert year["project_only"]["stress"]["high"] == "6.3331"
    monte_carlo = year["monte_carlo"]
    assert monte_carlo["outcomes"]["delta_m3"]["interval"]["p50"] == "7.123"
    assert data["forecast"]["series"]["TEU"]["annual"]["2027"]["value"] == EXACT
    url = PREFIX + "/runs/" + run.json()["run_id"]
    rows = list(csv.DictReader(io.StringIO(client.get(url + "/export/csv").text)))
    assert any(row["metric_id"] == "emissions" and row["series"] == "scenario" and row["value"] == "0"
               and row["status"] == "illustrative" for row in rows)
    assert any(row["metric_id"] == "regional_ntb" and row["series"] == "rendah" and row["value"] == EXACT
               for row in rows)
    assert any(row["metric_id"] == "delta_m3" and row["series"] == "p50" and row["value"] == "7.123"
               for row in rows)
    assert any(row["metric_id"] == "project_sediment_m3" and row["series"] == "stress.high"
               and row["value"] == "6.3331" and row["phase_id"] == "PH2" for row in rows)
    assert "6.3331" in client.get(url + "/export/html").text


def test_decimal_discount_and_dated_commitments_roundtrip(api):
    client, _ = api
    finance = {"institution": "S-A", "discount_rate": "0.08000000000000001",
               "financing_schedule": {"2026": "0", "2030": "1234567890123456789.000123"}}
    response = client.post(PREFIX + "/proposals", json=draft(groups={"finance": finance}))
    assert response.status_code == 201, response.text
    assert response.json()["groups"]["finance"] == finance


@pytest.mark.parametrize("shape", ["old", "null", "inventory", "site_index", "new_without_inventory"])
def test_snapshot_checksum_supports_inventory_without_exposing_geometries(api, shape):
    from kendal.contract import canonical_hash

    client, model = api
    snapshot = model.snapshot
    source_manifest = "a" * 64
    payload = {"sources": source_manifest, "series": []}
    snapshot.update(source_manifest_hash=source_manifest, series=[])
    if shape != "old":
        snapshot["spatial_inventory"] = None
        payload["inventory"] = None
    if shape in ("site_index", "new_without_inventory"):
        payload["site_index"] = "d" * 64 if shape == "site_index" else None
    if shape in ("inventory", "site_index"):
        payload["inventory"] = "b" * 64
        snapshot["spatial_inventory"] = {
            "manifest_hash": payload["inventory"], "payload_hash": "c" * 64,
            "geography_version": "BIG fixture",
            "layers": [
                {"id": "road", "title": "Jalan", "status": "available", "count": 11,
                 "mappedVillages": 4, "unnamed": 1, "sourceIds": ["osm"], "geometry": PRIVATE},
                {"id": "private", "title": PRIVATE, "status": "available", "count": 987,
                 "sourceIds": ["private-map"]},
            ],
            "sources": [{"id": "osm", "rights": "ODbL-1.0", "title": "OSM"},
                        {"id": "private-map", "rights": "restricted", "title": PRIVATE}],
            "audit": {"featureCounts": {"road": 11, "private": 987}, "raw_rows": [PRIVATE]},
            "admin": {"counts": {"kecamatan": 20, "desa": 286}, "raw_rows": [PRIVATE]},
        }
    if shape == "site_index":
        snapshot["spatial_inventory"]["site_index_hash"] = payload["site_index"]
    snapshot["manifest_hash"] = canonical_hash(payload)
    snapshot["snapshot_id"] = "kendal-status-quo:" + snapshot["manifest_hash"]
    response = client.get(PREFIX + "/snapshot")
    assert response.status_code == 200, response.text
    assert PRIVATE not in response.text
    if shape in ("inventory", "site_index"):
        inventory = response.json()["spatial_inventory"]
        if shape == "site_index":
            assert inventory["site_index_hash"] == payload["site_index"]
            run, _ = post_run(client)
            assert run.status_code == 201, run.text
            assert run.json()["manifest"]["spatial_site_index_hash"] == payload["site_index"]
        assert inventory["layers"][0]["count"] == 11
        assert inventory["audit"]["featureCounts"] == {"road": 11}
        assert inventory["admin"]["counts"]["desa"] == 286
        assert "987" not in response.text
    snapshot["series"] = [{"changed": True}]
    assert client.get(PREFIX + "/snapshot").status_code == 503


@pytest.mark.parametrize(("identity", "field"), [
    ({"project_id": "agri-project"}, "groups.identity.project_id"),
    ({"project_id": "", "sector": "pertanian"}, "groups.identity.sector"),
    ({"project_id": "pelabuhan-kendal", "sector": "pertanian"}, "groups.identity.sector"),
])
def test_other_sector_can_save_but_cannot_run_port_model(api, identity, field):
    client, _ = api
    saved = client.post(PREFIX + "/proposals", json=draft(groups={"identity": identity}))
    assert saved.status_code == 201, saved.text
    ref = saved.json()["proposal_ref"]
    assert client.get(PREFIX + "/proposals/" + ref).json()["groups"]["identity"] == identity
    refused = client.post(PREFIX + "/runs", json={"proposal_ref": ref, "seed": 15})
    assert refused.status_code == 422 and field in refused.json()["fields"]


@pytest.mark.parametrize(("changes", "field"), [
    ({"case_id": "tanpa-program", "patches": [patch(phaseId=1)]}, "patches.0.phaseId"),
    ({"case_id": "aktivasi", "patches": [patch()]}, "patches.0.phaseId"),
    ({"case_id": "program-14", "patches": [patch()]}, "patches.0.startYear"),
    ({"patches": [patch(startYear=2031)], "shocks": {"operation_delay_years": 2}}, "patches.0.startYear"),
    ({"patches": [patch(endYear=2062)]}, "patches.0.endYear"),
])
def test_port_scope_and_actual_patch_calendar(api, changes, field):
    client, _ = api
    response = client.post(PREFIX + "/proposals", json=draft(**changes))
    assert response.status_code == 422, response.text
    assert field in response.json()["fields"]
    assert client.get(PREFIX + "/proposals/uji@1").status_code == 404


def test_program_projects_schedule_and_accepts_delayed_patch(api):
    client, model = api
    catalog = client.get(PREFIX + "/program").json()
    assert catalog["schedules"]["program-12"][1] == {
        "phase_id": "PH2", "construction_start_year": 2030, "operation_year": 2032,
    }
    assert catalog["schedules"]["tanpa-program"] == []
    saved = client.post(PREFIX + "/proposals", json=draft(
        case_id="program-14", patches=[patch(startYear=2035)], shocks={"operation_delay_years": 2},
    ))
    assert saved.status_code == 201, saved.text
    del model.catalog["schedules"]["program-12"]
    unavailable = client.post(PREFIX + "/proposals", json=draft(proposal_id="new", patches=[patch()]))
    assert unavailable.status_code == 503
    assert unavailable.json()["code"] == "proposal_schedule_unavailable"


@pytest.mark.parametrize(("case_id", "capacity"), [
    ("aktivasi", {"PH2": "1"}), ("tanpa-program", "1"), ("tanpa-program", {"PH1": "0"}),
    ("program-12", {"PHX": "2"}), ("program-12", {"PH2": "-0.01"}),
    ("program-12", {"PH3": {"TEU": 4}}), ("program-12", {"PH2": False}),
    ("program-12", ["10"]), ("program-12", "-1"), ("program-12", "NaN"),
])
def test_rejects_capacity_outside_active_phases_and_quantity_contract(api, case_id, capacity):
    client, _ = api
    rejected = client.post(PREFIX + "/proposals", json=draft(
        case_id=case_id, groups={"engineering": {"capacity": capacity}},
    ))
    assert rejected.status_code == 422, rejected.text
    assert any(key.startswith("groups.engineering.capacity") for key in rejected.json()["fields"])


@pytest.mark.parametrize("capacity", ["10.00001", {"PH1": "0", "PH2": "2000.123", "PH3": 3000}])
def test_active_capacity_preserves_exact_proposal_inputs(api, capacity):
    client, _ = api
    saved = client.post(PREFIX + "/proposals", json=draft(groups={"engineering": {"capacity": capacity}}))
    assert saved.status_code == 201, saved.text
    assert saved.json()["groups"]["engineering"]["capacity"] == capacity


def test_saved_patch_calendar_is_immutable_on_catalog_drift(api):
    client, model = api
    saved = client.post(PREFIX + "/proposals", json=draft(patches=[patch()]))
    assert saved.status_code == 201
    model.catalog["schedules"]["program-12"][1]["operation_year"] = 2033
    failed = client.post(PREFIX + "/runs", json={"proposal_ref": "uji@1", "seed": 9})
    assert failed.status_code == 409
    assert failed.json()["code"] == "proposal_schedule_conflict"


def test_nested_restrictions_exclude_values_and_ledger_before_aggregation(api):
    client, model = api
    original = model.compare

    def assembled(proposal, seed):
        result = original(proposal, seed)
        forbidden = {"access": "prohibited", "source_id": "fixture-finance", "private_field": PRIVATE}
        denied = {"access": "restricted", "source_id": "never-registered"}
        result["finance"]["metrics"]["fnpv"] = {
            "status": "computed", "unit": "IDR", "value": "8123440",
            "evidence": [{"source_id": "fixture-finance", "evidence": [denied]}],
        }
        result["finance"]["annual"][0].update(annual_evidence=[forbidden], fcff_nominal_idr="8123441")
        result["policy"][0].update(value="8123440")
        result["regional"]["metrics"].append({
            "metric_id": "restricted-number", "value": "8123442", "unit": "IDR",
            "evidence": [{"source_id": "private-evidence"}],
        })
        ledger = {"year": 2027, "channel_id": "physical", "geography_id": "33.24", "unit": "TEU"}
        result["activity"]["ledger"] = [
            ledger | {"quantity": "2", "linked_source_ids": ["fixture-finance"]},
            ledger | {"quantity": "3", "linked_source_ids": ["fixture-finance"]},
            ledger | {"quantity": "8123443", "evidence": [denied]},
            ledger | {"quantity": "8123444", "linked_source_ids": ["private-evidence"]},
            ledger | {"quantity": "8123445", "linked_source_ids": [forbidden]},
        ]
        return result

    model.compare = assembled
    run, _ = post_run(client)
    assert run.status_code == 201, run.text
    result = run.json()["result"]
    assert "fnpv" not in result["finance"]["metrics"]
    assert result["finance"]["annual"] == []
    assert result["policy"][0]["value"] is None
    assert [row["quantity"] for row in result["activity"]["ledger"]] == ["5"]
    url = PREFIX + "/runs/" + run.json()["run_id"]
    for artifact in (run, *(client.get(url + "/export/" + kind) for kind in ("json", "csv", "html"))):
        assert "812344" not in artifact.text and PRIVATE not in artifact.text


NORMALIZED_FS = "c5c14022043ab93781fcf87ea9f056ff3397563c"
EARLY_UNIT_SHA = "fc6145821969339b6d5f8cdd108daa4a910754ab"
ARCHIVE_METRIC = "390172135460.01001"


class ArchiveModel(Model):
    def __init__(self):
        super().__init__()
        self.catalog["model"]["source_files"] = [
            {"source_id": key, "sha256": digest, "access": "local_authorized"}
            for key, digest in self.catalog["model"]["file_hashes"].items()
        ]
        self.finance_reads = 0
        self.current_value = ARCHIVE_METRIC

    def normalized_finance(self, value):
        return {
            "package_id": self.catalog["package_id"], "metrics": {
                "fnpv": {"value": value, "basis": "nominal", "unit": "IDR", "status": "recalculated",
                         "reason_codes": ["REFERENCE_CASE"],
                         "evidence": [{"source_id": "fixture-finance", "sha256": "a" * 64}]},
            },
        }

    def compare(self, proposal, seed):
        result = super().compare(proposal, seed)
        result["finance"].update(package_id=self.catalog["package_id"], case_id="12-S-B-rencana")
        result["finance"]["metrics"].update(self.normalized_finance(ARCHIVE_METRIC)["metrics"])
        return result

    def finance_for_scope(self, proposal, selection):
        self.finance_reads += 1
        return self.normalized_finance(self.current_value)


def legacy_run(tmp_path, monkeypatch, model, code_ref=NORMALIZED_FS, *, audit=None):
    from kendal.contract import canonical_json
    from service import kendal_store
    from service.kendal_exports import json_safe

    with monkeypatch.context() as old:
        old.setattr(kendal_store, "CONTRACT_VERSION", "kendal.v3.1")
        with client_for(tmp_path, model, code_ref=code_ref) as client:
            run, _ = post_run(client)
            assert run.status_code == 201, run.text
            value = run.json()
            selected = client.get(PREFIX + "/proposals/" + value["proposal_ref"]).json()
    # Recreate the v3.1 schema in this test's own temporary database.
    # The current writer has already created an audit that early releases lacked.
    with sqlite3.connect(tmp_path / "kendal.sqlite3") as fixture:
        fixture.execute("DROP TABLE IF EXISTS kendal_audits")
    if audit:
        model_data = model.compare(selected, 9)
        audit(model_data)
        content = {"run_id": value["run_id"], "manifest": value["manifest"], "proposal": selected,
                   "raw_model": model_data, "usage": "restricted_local_audit"}
        packed = gzip.compress(canonical_json(json_safe(content)).encode(), mtime=0)
        with sqlite3.connect(tmp_path / "kendal.sqlite3") as db:
            db.execute("CREATE TABLE kendal_audits (run_id TEXT PRIMARY KEY, private_gzip BLOB, sha256 TEXT)")
            db.execute("INSERT INTO kendal_audits VALUES (?, ?, ?)", (value["run_id"], packed, sha256(packed).hexdigest()))
    return value


def legacy_rows(tmp_path):
    with sqlite3.connect(tmp_path / "kendal.sqlite3") as db:
        return [db.execute(f"SELECT * FROM {name}").fetchall()
                for name in ("kendal_proposals", "kendal_runs", "kendal_pins", "kendal_results")]


def test_c5c1402_program_fnpv_reads_from_verified_source_at_same_run_id(tmp_path, monkeypatch):
    from kendal.contract import canonical_hash

    model = ArchiveModel()
    old = legacy_run(tmp_path, monkeypatch, model)
    initial = legacy_rows(tmp_path)
    url = PREFIX + "/runs/" + old["run_id"]
    with client_for(tmp_path, model, code_ref="changed") as client:
        get = client.get(url)
        assert get.status_code == 200, get.text
        view = get.json()
        assert old["run_id"] == view["run_id"]
        assert view["status"] == old["status"] and view["manifest"]["view_kind"] == "historical"
        assert view["manifest"]["original_result_hash"] == old["manifest"]["result_hash"]
        assert view["manifest"]["view_result_hash"] == canonical_hash(view["result"])
        assert view["manifest"]["result_hash"] == view["manifest"]["view_result_hash"]
        assert view["manifest"]["view_result_hash"] != view["manifest"]["original_result_hash"]
        points = view["result"]["finance"]["metrics"]
        assert points["fnpv"]["value"] == ARCHIVE_METRIC
        assert points["fnpv"]["historical_status"] == "recalculated"
        assert points["fnpv"]["provenance_status"] == "verified_pinned_source"
        assert points["gap"]["value"] is None and points["gap"]["historical_status"] == "computed"
        assert "HISTORICAL_LINEAGE_UNAVAILABLE" in points["gap"]["reason_codes"]
        assert client.get(url + "/export/json").content == get.content
        for kind in ("csv", "html"):
            downloaded = client.get(url + "/export/" + kind)
            assert downloaded.status_code == 200
            assert ARCHIVE_METRIC in downloaded.text and EXACT not in downloaded.text
        replay = client.post(url + "/replay")
        assert replay.status_code == 409 and replay.json()["code"] == "replay_version_unavailable"
        assert model.calls == 1 and model.finance_reads > 0
    assert legacy_rows(tmp_path) == initial


@pytest.mark.parametrize("fault", ["no-authority", "changed-value", "old-unit", "damaged-pin"])
def test_legacy_withholds_unproven_money_and_validates_pin(tmp_path, monkeypatch, fault):
    model = ArchiveModel()
    old = legacy_run(tmp_path, monkeypatch, model, EARLY_UNIT_SHA if fault == "old-unit" else NORMALIZED_FS)
    if fault == "no-authority":
        model.catalog["model"]["source_files"][0]["access"] = "restricted"
    if fault == "changed-value":
        model.current_value = "123.45"
    if fault == "damaged-pin":
        with sqlite3.connect(tmp_path / "kendal.sqlite3") as db:
            db.execute("DROP TRIGGER kendal_pins_no_update")
            db.execute("UPDATE kendal_pins SET projection_hash = ?", ("c" * 64,))
    with client_for(tmp_path, model, code_ref="changed") as client:
        response = client.get(PREFIX + "/runs/" + old["run_id"])
        if fault == "damaged-pin":
            assert response.status_code == 503 and response.json()["code"] == "kendal_storage_integrity"
            return
        assert response.status_code == 200, response.text
        point = response.json()["result"]["finance"]["metrics"]["fnpv"]
        assert point["value"] is None and point["historical_status"] == "recalculated"
        assert "REFERENCE_CASE" in point["reason_codes"]
        assert ARCHIVE_METRIC not in response.text
        if fault == "old-unit":
            assert "HISTORICAL_FINANCE_UNIT_UNVERIFIED" in point["reason_codes"]


@pytest.mark.parametrize("audit_authorized", [True, False])
def test_legacy_checks_exact_audit_lineage_before_using_numbers(tmp_path, monkeypatch, audit_authorized):
    model = ArchiveModel()

    def raw_audit(result):
        result["finance"]["metrics"]["gap"]["evidence"] = [
            {"source_id": "fixture-finance", "sha256": "a" * 64, "access": "local_authorized"},
        ]
        if not audit_authorized:
            result["finance"]["metrics"]["gap"]["evidence"].append({"access": "prohibited"})

    old = legacy_run(tmp_path, monkeypatch, model, code_ref="historic-with-audit", audit=raw_audit)
    with client_for(tmp_path, model, code_ref="changed") as client:
        response = client.get(PREFIX + "/runs/" + old["run_id"])
        assert response.status_code == 200, response.text
        point = response.json()["result"]["finance"]["metrics"]["gap"]
        assert point["historical_status"] == "computed"
        if audit_authorized:
            assert point["value"] == "0" and point["provenance_status"] == "verified_archive_audit"
        else:
            assert point["value"] is None and "HISTORICAL_EVIDENCE_WITHHELD" in point["reason_codes"]


def test_numeric_finance_and_worldcover_allowlists(api):
    client, model = api
    original = model.compare

    def assembled(proposal, seed):
        result = original(proposal, seed)
        result["finance"]["metrics"]["firr"] = {
            "value": None, "status": "ambiguous", "unit": "%", "roots_percent": ["5.0001", 12, PRIVATE],
        }
        result["finance"]["sensitivity"] = {
            "curves": {"capex": [{"kedalaman": "-12", "faktor": "1.2", "fnpv": EXACT, "firr": PRIVATE,
                                  "private_field": PRIVATE}], PRIVATE: [{"fnpv": 68}]},
            "tornado": [{"parameter": "capex", "rendah": "-30", "tinggi": 2, "span": 32, "notes": PRIVATE}],
            "matched_schedule": {"fnpv": {"value": 4, "unit": "IDR"}},
        }
        result["finance"]["capital_assets"] = [{"asset_id": PRIVATE, "capex_real_idr": 98}]
        result["environment"]["diagnostics"]["land_cover_by_patch"] = [
            {"feature_id": PRIVATE, "phase_id": "PH2", "worldcover_class": "10", "area_m2": "100.125",
             "source_ids": ["fixture-finance"], "coordinates": [110, -7]},
            {"feature_id": PRIVATE, "phase_id": "PH2", "worldcover_class": 10, "area_m2": "3",
             "source_ids": ["fixture-finance"]},
            {"feature_id": "second", "phase_id": "PH2", "worldcover_class": 10, "area_m2": "600.111",
             "source_ids": ["private-evidence"]},
        ]
        return result

    model.compare = assembled
    saved = client.post(PREFIX + "/proposals", json=draft(patches=[patch(featureId=PRIVATE),
                                                                 patch(featureId="second")]))
    assert saved.status_code == 201, saved.text
    run = client.post(PREFIX + "/runs", json={"proposal_ref": "uji@1", "seed": 9})
    assert run.status_code == 201, run.text
    result = run.json()["result"]
    assert result["finance"]["metrics"]["firr"]["roots_percent"] == ["5.0001", "12"]
    sensitivity = result["finance"]["sensitivity"]
    assert sensitivity["curves"] == {"capex": [{"kedalaman": "-12", "faktor": "1.2", "fnpv": EXACT}]}
    assert sensitivity["tornado"] == [{"parameter": "capex", "rendah": "-30", "tinggi": "2", "span": "32"}]
    assert sensitivity["matched_schedule"]["fnpv"]["value"] == "4"
    overlay = result["environment"]["diagnostics"]["land_cover_by_patch"]
    assert [(row["patch_number"], row["status"]) for row in overlay] == [(1, "computed"), (2, "withheld")]
    assert overlay[0]["classes"][0]["value"] == "103.125"
    assert overlay[1]["classes"] == []
    assert result["finance"]["private_audit_register"]["capital_assets"] == {"status": "withheld", "count": 1}
    url = PREFIX + "/runs/" + run.json()["run_id"]
    for response in (run, *(client.get(url + "/export/" + kind) for kind in ("json", "csv", "html"))):
        assert PRIVATE not in response.text and "600.111" not in response.text and "coordinates" not in response.text
    csv_text = client.get(url + "/export/csv").text
    assert "103.125" in csv_text and "5.0001" in csv_text and EXACT in csv_text


def test_sha256_verifies_stored_result_and_context(api, tmp_path):
    client, _ = api
    run, _ = post_run(client)
    assert run.status_code == 201
    url = PREFIX + "/runs/" + run.json()["run_id"]
    serialized = json.dumps(run.json()["result"], sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    assert sha256(serialized.encode()).hexdigest() == run.json()["manifest"]["result_hash"]
    with sqlite3.connect(tmp_path / "kendal.sqlite3") as db:
        db.execute("DROP TRIGGER kendal_results_no_update")
        db.execute("UPDATE kendal_results SET bundle = '{}'")
    broken = client.get(url)
    assert broken.status_code == 503
    assert broken.json()["code"] == "kendal_storage_integrity"
