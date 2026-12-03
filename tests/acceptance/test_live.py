"""Acceptance evidence on the production preview over the same-origin proxy."""

from collections import Counter
from copy import deepcopy
import csv
from decimal import Decimal
import io
import json
import os
from pathlib import Path
from time import monotonic, sleep

import httpx
import pytest

from kendal.contract import ROOT, fixture, validate

UI = os.getenv("SANDBOX_ACCEPTANCE_URL")
pytestmark = pytest.mark.skipif(not UI, reason="Set SANDBOX_ACCEPTANCE_URL to exercise a live preview")


@pytest.fixture(scope="module")
def http():
    with httpx.Client(base_url=UI.rstrip("/") + "/api/", timeout=60) as client:
        yield client


def checked(res, status=200):
    assert res.status_code == status, res.text[:2000]
    return res.json()


def complete(http, run_id):
    deadline = monotonic() + 180
    while monotonic() < deadline:
        state = checked(http.get(f"v1/runs/{run_id}"))
        validate("RunState", state)
        if state["status"] in {"partial", "succeeded"}:
            result = checked(http.get(f"v1/runs/{run_id}/comparison"))
            validate("ComparisonBundle", result)
            return result
        assert state["status"] != "failed", state
        sleep(0.4)
    pytest.fail(f"Timed out waiting for {run_id}")


@pytest.fixture(scope="module")
def comparison_run(http):
    assert http.get("health").status_code == 200
    start = monotonic()
    projects = checked(http.get("v1/projects"))
    demo = projects[0]["demo_scenarios"]
    assert {(len(x["phase_schedule"]), x["option_depth_lws_m"]) for x in demo} >= {
        (0, None), (1, None), (2, -12), (2, -14), (3, -12), (3, -14)
    }
    baseline = "tanpa-proyek@1"
    request = {"baseline_ref": baseline, "scenario_version_ids": [
        baseline, "aktivasi@1", "terminal-12@1", "terminal-14@1",
        "program-12@1", "program-14@1",
    ]}
    first = checked(http.post("v1/runs", json=request), 202)
    bundle = complete(http, first["run_id"])
    elapsed = monotonic() - start
    warm = monotonic()
    replay = checked(http.post("v1/runs", json=request), 202)
    assert replay["run_id"] == first["run_id"]
    assert bundle == checked(http.get(f'v1/runs/{first["run_id"]}/comparison'))
    durations = {"first_submit_and_result_seconds": elapsed, "repeat_submit_and_read_seconds": monotonic() - warm}
    return first["run_id"], bundle, durations


def amount(row):
    return Decimal(row["value"])


def test_paths_decisions_reconcile_and_gap(comparison_run):
    _, result, _ = comparison_run
    assert len(result["comparisons"]) == 5
    assert result["provenance"].get("snapshot_id") == "synth-kendal-v1"
    assert {row["end_year"] for row in result["scenarios"]} == {2061}
    for comparison in result["comparisons"]:
        metrics = comparison["decision_metrics"]
        financial = next(row for row in metrics if row["metric_id"] == "fnpv")
        contributions = [amount(row) for row in metrics if row["metric_id"] == "phase_npv" and row["value"] is not None]
        assert contributions
        gap = next(row for row in metrics if row["metric_id"] == "funding_gap")
        assert abs(sum(contributions) - amount(financial)) <= max(Decimal("0.000000001"), abs(amount(financial)) / 10**9)
        assert amount(gap) >= 0
        assert financial["status"] == "illustrative"
        assert {item["dimension"] for item in comparison["decisions"]} == {
            "finance", "economic", "social", "environment", "evidence"
        }
        assert all(row["value"] is None for row in metrics + comparison["series"]
                   if row["status"] in {"missing_input", "not_applicable", "failed"})


def test_export_matches_canonical_point_values(http, comparison_run):
    run_id, result, durations = comparison_run
    base = f"v1/runs/{run_id}/export/"
    json_export = http.get(base + "json")
    csv_export = http.get(base + "csv")
    html_export = http.get(base + "html")
    assert json_export.status_code == csv_export.status_code == html_export.status_code == 200
    assert json_export.json() == result
    rows = list(csv.DictReader(io.StringIO(csv_export.content.decode("utf-8-sig"))))
    expected = Counter(
        (point["scenario_version_id"], point["metric_id"], point["value"] or "",
         point["status"], point["method_id"])
        for comparison in result["comparisons"]
        for point in comparison["decision_metrics"] + comparison["series"]
    )
    actual = Counter((row["scenario_version_id"], row["metric_id"], row["value"],
                      row["status"], row["method_id"]) for row in rows)
    assert actual == expected
    assert "synth-kendal-v1" in html_export.text
    assert "20261203" in html_export.text
    assert "<script" not in html_export.text.lower()
    evidence = os.getenv("SANDBOX_EVIDENCE_DIR")
    if evidence:
        evidence_path = Path(evidence).resolve()
        assert evidence_path.is_relative_to((ROOT / ".evidence").resolve())
        evidence_path.mkdir(exist_ok=True, parents=True)
        for suffix, response in [("json",json_export), ("csv",csv_export), ("html",html_export)]:
            (evidence_path / f"{run_id}.{suffix}").write_bytes(response.content)
        (evidence_path / "timings.json").write_text(json.dumps({
            **durations, "run_id": run_id, "status": result["status"], "export_rows": len(rows),
            "case_count": len(result["comparisons"]), "export_bytes": len(json_export.content),
            "provenance": result["provenance"]
        }, ensure_ascii=False, indent=2), encoding="utf-8")


def test_clone_versions_and_field_error(http):
    original = deepcopy(fixture("demo")["scenarios"][4])
    draft = dict(original, scenario_id="acceptance-clone", scenario_version_id="acceptance-clone@1",
                 label="Salinan penerimaan Sandbox")
    draft["assumptions"][0]["value"] = 0.12
    clone = checked(http.post("v1/scenarios", json={"scenario": draft, "clone_from": original["scenario_version_id"]}), 201)
    assert clone["cloned_from"] == original["scenario_version_id"]
    assert clone["assumptions"][0]["value"] == 0.12
    old = checked(http.get("v1/scenarios/program-12/versions/1"))
    assert old["assumptions"][0]["value"] == 0.1
    draft["phase_schedule"][1]["operation_year"] = 2027
    res = http.post("v1/scenarios", json={"scenario": draft})
    assert res.status_code in (400, 422)
    validate("Error", res.json())
    assert "phase_schedule.1.operation_year" in res.json()["fields"]


def test_identical_scenario_delta_and_missing_evidence(http):
    scenario = fixture("variants")["identical"]
    saved = checked(http.post("v1/scenarios", json={"scenario": scenario,
                    "clone_from": "tanpa-proyek@1"}), 201)
    state = checked(http.post("v1/runs", json={"baseline_ref": "tanpa-proyek@1",
                    "scenario_version_ids": ["tanpa-proyek@1", saved["scenario_version_id"]]}), 202)
    bundle = complete(http, state["run_id"])
    comparison = bundle["comparisons"][0]
    comparable = {"enpv", "economic_cashflow", "emissions_net",
                  "regional_direct", "regional_indirect", "regional_net", "regional_ntb"}
    rows = comparison["decision_metrics"] + comparison["series"]
    computed = [row for row in rows if row["metric_id"] in comparable and row["value"] is not None]
    assert {row["metric_id"] for row in computed} >= {"enpv", "economic_cashflow", "emissions_net"}
    assert all(amount(row) == 0 for row in computed)
    assert any(row["value"] is None and row["status"] == "missing_input" for row in rows)
    assert bundle["status"] == "partial"


def test_replay_on_empty_store(comparison_run):
    independent = os.getenv("SANDBOX_EMPTY_API_URL")
    if not independent:
        pytest.skip("Set SANDBOX_EMPTY_API_URL to a second API instance with an empty E: data directory")
    run_id, expected, _ = comparison_run
    request = {"baseline_ref": expected["baseline_ref"],
               "scenario_version_ids": [row["scenario_version_id"] for row in expected["scenarios"]]}
    with httpx.Client(base_url=independent.rstrip("/") + "/", timeout=60) as target:
        state = checked(target.post("v1/runs", json=request), 202)
        assert state["run_id"] == run_id
        assert complete(target, run_id) == expected


def test_combined_domains_use_one_calendar_and_distinct_routes(comparison_run):
    _, result, _ = comparison_run
    cases = {case["scenario_ref"]: case for case in result["comparisons"]}
    for ref, expected in [("program-12@1", Decimal(800_000)), ("program-14@1", Decimal(0))]:
        comparison = cases[ref]
        series = comparison["series"]
        keys = [(point["metric_id"], point["geography_id"], point.get("year"), point.get("phase_id"),
                 point.get("beneficiary_group_id"), point["unit"], point.get("price_basis"))
                for point in series]
        assert len(keys) == len(set(keys))
        dredging = [amount(point) for point in series if point["metric_id"] == "dredging_volume"
                    and point.get("phase_id") == "PH3" and point["value"] is not None]
        assert abs(sum(dredging, Decimal(0)) - expected) < Decimal("0.000000001")
        assert [entry["years"] for entry in comparison["reconciliation"]["horizons"]] == [5, 10, 20, 30]
        operations = [entry["operation_year"] for entry in comparison["reconciliation"]["actual_schedule"]]
        assert operations and operations[0] == 2029
        net_output = [point for point in series if point["metric_id"] == "regional_net"
                      and point["geography_id"] == "33.24" and point["year"] == 2035]
        assert net_output and net_output[0]["value"] is not None
        assert any(point["metric_id"] == "regional_displacement" and point["value"] is not None
                   and amount(point) > 0 for point in series)
        no_debt = next(point for point in comparison["decision_metrics"] if point["metric_id"] == "dscr")
        assert no_debt["value"] is None and no_debt["status"] == "not_applicable"
        model_card = comparison["provenance"]["forecast_model_card"]
        assert model_card["case"]
        sampling = comparison["risks"]["monte_carlo"]
        assert sampling["seed"] == 20261203 and sampling["draws"] == 32
        assert sampling["outcomes"]["fnpv"]["valid_draws"] == 32
        terminal = cases[ref.replace("program-", "terminal-")]
        program_npv = next(amount(point) for point in comparison["decision_metrics"] if point["metric_id"] == "fnpv")
        terminal_npv = next(amount(point) for point in terminal["decision_metrics"] if point["metric_id"] == "fnpv")
        increment = next(amount(point) for point in comparison["decision_metrics"]
                         if point["metric_id"] == "incremental_npv" and point.get("phase_id") == "PH3")
        assert abs(increment - (program_npv - terminal_npv)) < Decimal("0.0001")
        ledger = comparison["reconciliation"]["allocation_ledger"]
        assert len({row["allocation_id"] for row in ledger}) == len(ledger)
        assert any("cargo_slice_id" in row for row in ledger)
        assert any("asset_id" in row for row in ledger)
