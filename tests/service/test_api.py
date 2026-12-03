from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from decimal import Decimal
import csv
import re
from io import StringIO
import sqlite3
from time import monotonic, sleep

from fastapi.testclient import TestClient
import pytest

from kendal import activity, finance, forecast, regional
from kendal.contract import canonical_hash, fixture, module_result, validate
from service.app import create_app
from service.store import Store
from service.worker import Worker


def wait_for_run(client, run_id, timeout=90):
    deadline = monotonic() + timeout
    while monotonic() < deadline:
        response = client.get(f"/v1/runs/{run_id}")
        assert response.status_code == 200, response.text
        state = validate("RunState", response.json())
        if state["status"] in {"succeeded", "partial", "failed"}:
            return state
        sleep(0.03)
    pytest.fail(f"Run {run_id} did not finish")


def submit(client, request=None):
    response = client.post("/v1/runs", json=request or fixture("api")["run_request"])
    assert response.status_code == 202, response.text
    return validate("RunState", response.json())


def app_at(root, source=None, code_ref="test-sb22"):
    return create_app(root=root, source=source if source is not None else small_demo(), code_ref=code_ref)


def small_demo():
    source = fixture("demo")
    # Keep the real finance/risk path while bounding the work for repeated queue tests.
    for scenario in source["scenarios"]:
        scenario["end_year"] = 2042
    source["inputs"]["risk"].update(draws=2)
    return source


def test_endpoints_match_fixture_and_scenario_versions_are_immutable(tmp_path):
    api = fixture("api")
    with TestClient(app_at(tmp_path, fixture("demo"))) as client:
        assert client.get("/health").json()["status"] == "ok"
        projects = client.get("/v1/projects").json()
        expected = api["projects"][0]
        assert dict(projects[0], demo_scenarios=projects[0]["demo_scenarios"][:2]) == expected
        assert len(projects[0]["demo_scenarios"]) == 10
        for item in projects[0]["demo_scenarios"]:
            assert client.get(f"/v1/scenarios/{item['scenario_id']}/versions/1").json() == item
        assert "fnpv" in {row["metric_id"] for row in client.get("/v1/metrics").json()}
        snapshot = client.get("/v1/snapshots/synth-kendal-v1").json()
        assert snapshot == fixture("demo")["snapshot"]

        request = deepcopy(api["scenario_request"])
        original = request["scenario"]["scenario_version_id"]
        request["clone_from"] = original
        request["scenario"]["label"] = "Revisi"
        result = client.post("/v1/scenarios", json=request)
        assert result.status_code == 201, result.text
        saved = validate("ScenarioSpec", result.json())
        assert saved["cloned_from"] == original
        assert saved["scenario_version"] == 2
        versions = client.get(f"/v1/scenarios/{saved['scenario_id']}").json()
        assert [row["scenario_version"] for row in versions] == [1, 2]
        assert versions[0]["label"] != "Revisi"
        assert saved in client.get("/v1/scenarios").json()


def test_invalid_and_streamed_oversized_requests_return_v1_errors(tmp_path):
    api = fixture("api")
    with TestClient(app_at(tmp_path)) as client:
        bad = api["scenario_request"]
        bad["scenario"]["phase_schedule"][1]["operation_year"] = 2027
        err = client.post("/v1/scenarios", json=bad)
        assert err.status_code == 422
        assert "phase_schedule.1.operation_year" in validate("Error", err.json())["fields"]
        for raw in (b'{"x":NaN}', b'{"x":1e999}', b'{"x":1,"x":2}', b'{'):
            err = client.post("/v1/runs", content=raw, headers={"Content-Type": "application/json"})
            assert err.status_code == 400
            validate("Error", err.json())
        incompatible = api["run_request"]
        incompatible["baseline_ref"] = "program-12@1"
        err = client.post("/v1/runs", json=incompatible)
        assert err.status_code == 422
        validate("Error", err.json())
        unknown = client.get("/v1/unknown")
        assert unknown.status_code == 404
        validate("Error", unknown.json())

        oversized = client.post("/v1/scenarios", content=(b" " * 65536 for _ in range(8)),
                                headers={"Content-Type": "application/json"})
        assert oversized.status_code == 413
        assert validate("Error", oversized.json())["code"] == "payload_too_large"


def test_partial_bundle_and_three_persisted_exports(tmp_path):
    demo = small_demo()
    variant = fixture("variants")["identical"]
    label = '<script>alert("uji")</script>'
    demo["inputs"]["regional"]["distribution"] = [{
        "metric_id": "fishers_access", "year": 2026, "geography_id": "33.24",
        "beneficiary_group_id": "group-private-test", "project_value": "999999997", "baseline_value": "999999991",
        "scenario_version_id": "baseline-identik@1", "baseline_version_id": "tanpa-proyek@1",
        "project_count": 1, "baseline_count": 2, "min_sample": 10, "release_allowed": True,
        "source_ids": ["SYN-KENDAL-V1"],
    }]
    variant["label"] = label
    variant["end_year"] = 2042
    with TestClient(app_at(tmp_path, demo)) as client:
        saved = client.post("/v1/scenarios", json={"scenario": variant})
        assert saved.status_code == 201, saved.text
        baseline = variant["baseline_ref"]
        request = {"baseline_ref": baseline, "scenario_version_ids": [
            baseline, variant["scenario_version_id"], "proyek-tertunda@1",
        ]}
        first = submit(client, request)
        assert submit(client, dict(request, scenario_version_ids=request["scenario_version_ids"][::-1]))[
            "run_id"] == first["run_id"]
        assert wait_for_run(client, first["run_id"])["status"] == "partial"
        url = f"/v1/runs/{first['run_id']}"
        response = client.get(url + "/comparison")
        assert response.status_code == 200, response.text
        bundle = validate("ComparisonBundle", response.json())
        assert bundle["provenance"]["fixture_hash"] == canonical_hash(demo)
        assert bundle["provenance"]["manifest_hash"] == demo["snapshot"]["manifest_hash"]
        by_case = {case["scenario_ref"]: case for case in bundle["comparisons"]}
        assert by_case["proyek-tertunda@1"]["reconciliation"]["actual_schedule"][0]["operation_year"] == 2032
        assert len(by_case["proyek-tertunda@1"]["reconciliation"]["horizons"]) == 4
        same = by_case[variant["scenario_version_id"]]
        assert {row["dimension"] for row in same["decisions"]} == {
            "finance", "economic", "social", "environment", "evidence",
        }
        points = [row for case in bundle["comparisons"]
                  for row in case["series"] + case["decision_metrics"]]
        for row in same["series"] + same["decision_metrics"]:
            if row["metric_id"] in ("enpv", "economic_cashflow", "emissions_net") and row["value"] is not None:
                assert row["value"] == "0"
        assert any(row["metric_id"] == "emissions_net" and row["value"] == "0" for row in same["series"])
        assert {row["status"] for row in points} >= {"illustrative", "missing_input"}

    demo["inputs"]["finance"]["discount_rate"] = 0.2
    with TestClient(app_at(tmp_path, demo, code_ref="test-later")) as client:
        assert client.get(url + "/comparison").json() == bundle
        json_response = client.get(url + "/export/json")
        assert json_response.json() == bundle
        csv_response = client.get(url + "/export/csv")
        assert csv_response.status_code == 200
        fields = ("scenario_version_id", "metric_id", "value", "status", "method_id")
        rows = list(csv.DictReader(StringIO(csv_response.content.decode("utf-8-sig"))))
        assert Counter(tuple(row[key] for key in fields) for row in rows) == Counter(
            tuple(row[key] or "" for key in fields) for row in points)
        assert {row["code_ref"] for row in rows} == {"test-sb22"}
        assert {row["snapshot_id"] for row in rows} == {"synth-kendal-v1"}
        html_response = client.get(url + "/export/html")
        assert html_response.status_code == 200
        assert "<script" not in html_response.text.lower()
        assert "&lt;script&gt;" in html_response.text
        assert "@media print" in html_response.text
        for export in (json_response, csv_response, html_response):
            assert "group-private-test" not in export.text
            assert re.search(r"(?<![\d.])99999999[17](?![\d.])", export.text) is None


def test_restart_fences_interrupted_attempt_and_retry_remains_pinned(tmp_path):
    old = small_demo()
    store = Store(tmp_path, old, "test-sb22")
    store.initialize()
    request = fixture("api")["run_request"]
    first = store.submit(request)
    running = store.claim()
    assert running["run_id"] == first["run_id"]
    claim_id = running["claim_id"]

    updated = deepcopy(old)
    updated["inputs"]["finance"]["discount_rate"] = 0.25
    with TestClient(app_at(tmp_path, updated)) as client:
        url = f"/v1/runs/{first['run_id']}"
        interrupted = client.get(url).json()
        assert interrupted["status"] == "failed"
        assert interrupted["error"]["code"] == "run_interrupted"
        assert client.get(url + "/export/json").status_code == 409
        assert store.finish(first["run_id"], claim_id, {"status": "partial"}) is False
        request["retry_of"] = first["run_id"]
        retried = submit(client, request)
        assert retried["attempt"] == 2 and retried["run_id"] != first["run_id"]
        assert retried["input_hash"] == first["input_hash"]
        assert submit(client, request)["run_id"] == retried["run_id"]
        assert wait_for_run(client, retried["run_id"])["status"] == "partial"
        bundle = client.get(f"/v1/runs/{retried['run_id']}/comparison").json()
        assert bundle["provenance"]["retry_of"] == first["run_id"]
        assert bundle["provenance"]["fixture_hash"] == canonical_hash(old)


def test_single_worker_lock_and_recovery_leave_queued_work(tmp_path):
    demo = small_demo()
    store = Store(tmp_path, demo, "test-sb22")
    store.initialize()
    request = dict(fixture("api")["run_request"], scenario_version_ids=["tanpa-proyek@1", "aktivasi@1"])
    with ThreadPoolExecutor(max_workers=4) as threads:
        submitted = list(threads.map(store.submit, [request] * 4))
    assert len({run["run_id"] for run in submitted}) == 1
    run = submitted[0]
    replay = Store(tmp_path / "independent", demo, "test-sb22")
    replay.initialize()
    assert replay.submit(request) == run
    with Worker(store):
        with pytest.raises(RuntimeError, match="worker"):
            with Worker(store):
                pytest.fail("second worker entered the same store")
    with TestClient(app_at(tmp_path)) as client:
        assert wait_for_run(client, run["run_id"])["status"] == "partial"


def test_forecast_history_is_wired_and_both_finance_versions_reach_regional(tmp_path, monkeypatch):
    source = small_demo()
    history = source["forecast_history"]
    baseline = source["scenarios"][0]
    demand = next(row for row in baseline["assumptions"] if row["variable_id"] == "demand_multiplier")
    demand["value"] = 0.8
    bases = []
    actual_forecast = forecast.run
    actual_activity = activity.run
    actual_finance = finance.run
    actual_regional = regional.run

    def forecast_with_card(context):
        assert context.inputs["forecast"]["history"] == history
        result = actual_forecast(context)
        return module_result(result["metrics"], dict(result["diagnostics"], model_card={"model": "uji"}))

    def activity_with_forecast(context):
        assert context.upstream["forecast"]["diagnostics"]["model_card"] == {"model": "uji"}
        return actual_activity(context)

    def observe_finance(context, **options):
        if context.upstream.get("data") and not options.get("outcomes_only"):
            bases.append((context.scenario["shocks"], context.baseline["shocks"]))
        return actual_finance(context, **options)

    def observe_regional(context):
        assert {p["scenario_version_id"] for p in context.upstream["finance"]["metrics"]} == {
            context.scenario["scenario_version_id"], context.baseline["scenario_version_id"],
        }
        return actual_regional(context)

    monkeypatch.setattr(forecast, "run", forecast_with_card)
    monkeypatch.setattr(activity, "run", activity_with_forecast)
    monkeypatch.setattr(finance, "run", observe_finance)
    monkeypatch.setattr(regional, "run", observe_regional)
    with TestClient(app_at(tmp_path, source)) as client:
        request = dict(fixture("api")["run_request"], scenario_version_ids=[
            "tanpa-proyek@1", "permintaan-rendah@1",
        ])
        run = submit(client, request)
        assert wait_for_run(client, run["run_id"])["status"] == "partial"
        result = client.get(f"/v1/runs/{run['run_id']}/comparison").json()
        provenance = result["comparisons"][0]["provenance"]
        assert provenance["forecast_model_card"]["case"]["model"] == "uji"
        assert result["provenance"]["forecast_model_card"]["permintaan-rendah@1"] == provenance["forecast_model_card"]
        comparison = result["comparisons"][0]
        assert comparison["financing"]["funding_gap_idr"] is not None
        assert comparison["risks"]["monte_carlo"]["draws"] == 2
        assert any(row["metric_id"] == "throughput" and row["value"] is not None
                   and Decimal(row["value"]) > 0 for row in comparison["series"])
        assert comparison["reconciliation"]["finance"]["incremental"]["PH3"]["activity_source"] == "independent_predecessor"
        numbers = {row["metric_id"]: Decimal(row["value"]) for row in comparison["decision_metrics"]
                   if row["value"] is not None}
        contributions = [Decimal(row["value"]) for row in comparison["decision_metrics"]
                         if row["metric_id"] == "phase_npv" and row["value"] is not None]
        assert len(contributions) == 3
        assert sum(contributions) == pytest.approx(numbers["fnpv"], rel=Decimal("1e-9"))
        assert len(bases) == 2
        assert bases[0][0]["demand_multiplier"] == bases[0][1]["demand_multiplier"] == 0.52
        assert bases[1][0]["demand_multiplier"] == 0.65
        assert bases[1][1]["demand_multiplier"] == 0.52
        assert provenance["shared_exogenous_shocks"]["demand_multiplier"]["multiplier"] == "0.65"


def test_restricted_snapshot_blocks_metadata_and_computation(tmp_path):
    source = fixture("demo")
    manifest = source["snapshot"]
    manifest["license_scope"] = "restricted"
    record = manifest["source_records"][0]
    record["access"] = "restricted"
    record["title"] = "Informasi privat"
    manifest["manifest_hash"] = canonical_hash({k: v for k, v in manifest.items() if k != "manifest_hash"})
    with TestClient(app_at(tmp_path, source)) as client:
        for res in (client.get("/v1/snapshots/synth-kendal-v1"), client.get("/v1/projects"),
                    client.post("/v1/runs", json=fixture("api")["run_request"])):
            assert res.status_code == 403
            validate("Error", res.json())
            assert "Informasi privat" not in res.text



def test_bad_activity_ledger_is_not_used_or_emitted(tmp_path, monkeypatch):
    bad = fixture("variants")["duplicate_allocation"]
    original = activity.run

    def duplicate(context):
        if context.scenario["scenario_version_id"] == "program-12@1":
            return module_result(ledger=bad)
        return original(context)

    monkeypatch.setattr(activity, "run", duplicate)
    with TestClient(app_at(tmp_path)) as client:
        request = dict(fixture("api")["run_request"], scenario_version_ids=[
            "tanpa-proyek@1", "program-12@1",
        ])
        run = submit(client, request)
        assert wait_for_run(client, run["run_id"])["status"] == "partial"
        result = client.get(f"/v1/runs/{run['run_id']}/comparison")
        case = result.json()["comparisons"][0]
        assert "LEDGER_OR_EVIDENCE_NOT_VALIDATED" in case["missing_evidence"]
        assert "alloc-duplicate" not in result.text
        assert all(row["value"] is None for row in case["series"] + case["decision_metrics"])


def test_queued_job_with_unavailable_code_fails_without_using_new_code(tmp_path):
    demo = small_demo()
    store = Store(tmp_path, demo, "test-original")
    store.initialize()
    request = fixture("api")["run_request"]
    initial = store.submit(request)
    with TestClient(app_at(tmp_path, demo, code_ref="test-new")) as client:
        state = wait_for_run(client, initial["run_id"])
        assert state["error"]["code"] == "pinned_code_unavailable"
        response = client.post("/v1/runs", json=dict(request, retry_of=initial["run_id"]))
        assert response.status_code == 409
        assert response.json()["code"] == "pinned_code_unavailable"


def test_worker_retries_busy_claim_and_commit(tmp_path, monkeypatch):
    source = small_demo()
    manifest = source["snapshot"]
    manifest["license_scope"] = "public"
    manifest["manifest_hash"] = canonical_hash({k: v for k, v in manifest.items() if k != "manifest_hash"})
    claim, finish = Store.claim, Store.finish
    failures = {"claim", "finish"}

    def fail_once(name, operation, *args):
        if name in failures:
            failures.remove(name)
            error = sqlite3.OperationalError("busy")
            error.sqlite_errorcode = sqlite3.SQLITE_BUSY
            raise error
        return operation(*args)

    monkeypatch.setattr(Store, "claim", lambda *args: fail_once("claim", claim, *args))
    monkeypatch.setattr(Store, "finish", lambda *args: fail_once("finish", finish, *args))
    with TestClient(app_at(tmp_path, source)) as client:
        run = submit(client)
        assert wait_for_run(client, run["run_id"], timeout=8)["status"] == "partial"
        assert not failures
        assert client.get("/health").json()["status"] == "ok"
        result = client.get(f"/v1/runs/{run['run_id']}/export/json").json()
        assert result["provenance"]["attempt"] == 1


def test_conflicting_explicit_shocks_and_ambiguous_scenario_id_rejected(tmp_path):
    with TestClient(app_at(tmp_path)) as client:
        baseline, _, _, _, program, *_ = small_demo()["scenarios"]
        baseline["shocks"] = {"demand_multiplier": 0.8}
        new_baseline = client.post("/v1/scenarios", json={"scenario": baseline})
        assert new_baseline.status_code == 201, new_baseline.text
        program["baseline_ref"] = new_baseline.json()["scenario_version_id"]
        program["shocks"] = {"demand_multiplier": 0.65}
        response = client.post("/v1/scenarios", json={"scenario": program})
        assert response.status_code == 422
        assert "shocks.demand_multiplier" in validate("Error", response.json())["fields"]
        program["shocks"] = {}
        program["scenario_id"] = "ambiguous/versions/1"
        response = client.post("/v1/scenarios", json={"scenario": program})
        assert response.status_code == 422
        assert "scenario_id" in validate("Error", response.json())["fields"]
        response = client.get("/v1/scenarios/program-12/versions/" + "9" * 20)
        assert response.status_code == 404
        validate("Error", response.json())


def test_integral_json_numbers_are_saved_as_engine_integers(tmp_path):
    program = deepcopy(small_demo()["scenarios"][4])
    program["scenario_id"] = "angka-json"
    for key in ("start_year", "end_year", "real_base_year", "seed", "option_depth_lws_m"):
        program[key] = float(program[key])
    for phase in program["phase_schedule"]:
        phase["construction_start_year"] = float(phase["construction_start_year"])
        phase["operation_year"] = float(phase["operation_year"])
    with TestClient(app_at(tmp_path)) as client:
        response = client.post("/v1/scenarios", json={"scenario": program})
        assert response.status_code == 201, response.text
        saved = response.json()
        for key in ("start_year", "end_year", "real_base_year", "seed", "option_depth_lws_m"):
            assert type(saved[key]) is int
        for phase in saved["phase_schedule"]:
            assert type(phase["construction_start_year"]) is int
            assert type(phase["operation_year"]) is int


def test_rejects_relabeling_snapshot_price_year(tmp_path):
    variant = deepcopy(fixture("demo")["scenarios"][0])
    variant.update(scenario_id="basis-salah", scenario_version_id="basis-salah@1", real_base_year=2025)
    for row in variant["assumptions"]:
        if row.get("price_basis"):
            row["price_basis"] = "IDR real 2025"
    with TestClient(app_at(tmp_path)) as client:
        response = client.post("/v1/scenarios", json={"scenario": variant})
        assert response.status_code == 422
        assert "real_base_year" in response.json()["fields"]


def test_missing_activity_blocks_dependent_amounts_but_valid_empty_ledger_does_not(tmp_path, monkeypatch):
    source = small_demo()
    del source["inputs"]["activity"]["alternate_route_share"]
    request = {"baseline_ref": "tanpa-proyek@1", "scenario_version_ids": ["tanpa-proyek@1", "aktivasi@1"]}
    with TestClient(app_at(tmp_path / "missing", source)) as client:
        run = submit(client, request)
        assert wait_for_run(client, run["run_id"])["status"] == "partial"
        case = client.get(f"/v1/runs/{run['run_id']}/comparison").json()["comparisons"][0]
        rows = case["decision_metrics"] + case["series"]
        blocked = [row for row in rows if row["metric_id"] in ("fnpv", "enpv", "funding_gap", "emissions_net")]
        assert blocked and all(row["value"] is None and "SHARED_ACTIVITY_UNAVAILABLE" in row["reason_codes"] for row in blocked)
        assert any(row["metric_id"] == "dredging_volume" and row["value"] not in (None, "0") for row in rows)
    monkeypatch.setattr(activity, "run", lambda context: module_result(diagnostics={"status": "illustrative"}))
    with TestClient(app_at(tmp_path / "valid")) as client:
        run = submit(client, request)
        assert wait_for_run(client, run["run_id"])["status"] == "partial"
        case = client.get(f"/v1/runs/{run['run_id']}/comparison").json()["comparisons"][0]
        assert next(row["value"] for row in case["decision_metrics"] if row["metric_id"] == "fnpv") is not None


def test_positive_finance_keeps_permit_and_mitigation_constraints():
    from kendal.contract import Context, metric
    from service.compute import _decision_rows

    demo = fixture("demo")
    context = Context(demo["project"], demo["scenarios"][1], demo["scenarios"][0],
                      demo["snapshot"], demo["inputs"])
    numbers = [metric(context, name, value, "IDR", "finance.v1")
               for name, value in (("fnpv", 10), ("funding_gap", 0), ("enpv", 10))]
    result = _decision_rows(context, numbers, [], {}, {"amount_idr": "100",
                            "responsible_party": "Operator", "description": "Pemantauan kekeruhan"})
    environment = next(row for row in result if row["dimension"] == "environment")
    assert environment["status"] == "missing_input"
    assert environment["responsible_party"] == "Operator"
    assert any("Batimetri datum LWS" in row for row in environment["conditions"])
    assert any("100 IDR" in row for row in environment["conditions"])
