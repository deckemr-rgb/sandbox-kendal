"""Acceptance against the Kabupaten preview and its same-origin API."""

from copy import deepcopy
import csv
from decimal import Decimal
import gzip
from hashlib import sha256
import io
import json
import os
from pathlib import Path
from time import monotonic
from uuid import uuid4

import httpx
import pytest

from kendal.contract import ROOT

URL = os.getenv("SANDBOX_COUNTY_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Set SANDBOX_COUNTY_URL for live verification")
CONTRACT = ROOT / "contracts" / "county"
HAND = json.loads((CONTRACT / "fixtures" / "hand.json").read_text(encoding="utf-8"))
METRICS = json.loads((CONTRACT / "metrics.json").read_text(encoding="utf-8"))
SPATIAL_IDS = {metric["metric_id"] for metric in METRICS if metric["spatial"]}


@pytest.fixture(scope="module")
def client():
    with httpx.Client(base_url=URL.rstrip("/"), timeout=200) as session:
        yield session


def get_json(response, statuses=(200,)):
    assert response.status_code in statuses, response.text[:2000]
    return response.json()


def run(client, baseline, *alternatives):
    return get_json(client.post("/api/v2/county/runs", json={
        "baseline_ref": baseline, "scenario_refs": alternatives,
    }), (200, 201))


def value(point):
    return Decimal(point["value"])


def save(client, scenario, **changes):
    draft = deepcopy(scenario)
    draft.pop("scenario_ref", None)
    draft.pop("version", None)
    draft.update(changes)
    return get_json(client.post("/api/v2/county/scenarios", json=draft), (201,))


def test_routes_and_local_index(client):
    assert client.get("/").status_code == 200
    assert client.get("/pelabuhan").status_code == 200
    assert client.get("/api/v1/projects").status_code == 200
    data = get_json(client.get("/wilayah-data/indeks"))
    districts = {entry["id"] for entry in data["kecamatan"]}
    villages = {entry["id"]: entry for entry in data["desa"]}
    assert len(data["kecamatan"]) == len(districts) == 20
    assert len(data["desa"]) == len(villages) == 286
    assert {entry["districtId"] for entry in villages.values()} == districts
    assert villages["33.24.03.2017"]["nama"].upper() == "SUKOREJO"
    assert villages["33.24.20.2006"]["nama"].upper() == "PLANTARAN"


def test_manual_anchors_clones_and_missing_inputs(client):
    project = "jangkar-" + uuid4().hex[:12]
    base = save(client, HAND["scenarios"][0], project_id=project, scenario_id=project + "-baseline")
    plan = save(client, HAND["scenarios"][1], project_id=project, scenario_id=project + "-plan",
                baseline_ref=base["scenario_ref"])
    same = save(client, base, scenario_id=project + "-identik", kind="plan",
                baseline_ref=base["scenario_ref"], clone_from=base["scenario_ref"])
    changed = dict(plan["inputs"], revenue_idr=75)
    stress = save(client, plan, scenario_id=project + "-stress", kind="stress",
                  inputs=changed, clone_from=plan["scenario_ref"])
    revised = save(client, plan, inputs=dict(plan["inputs"], revenue_idr=85))
    assert revised["version"] == plan["version"] + 1
    prefix = "/api/v2/county/scenarios/"
    assert get_json(client.get(prefix + plan["scenario_ref"]))["inputs"]["revenue_idr"] == 80
    assert get_json(client.get(prefix + stress["scenario_ref"]))["inputs"]["revenue_idr"] == 75
    bundle = run(client, base["scenario_ref"], plan["scenario_ref"], same["scenario_ref"], stress["scenario_ref"])
    cases = {case["scenario_ref"]: case for case in bundle["comparisons"]}
    case = cases[plan["scenario_ref"]]
    money = Decimal(60)
    discount = Decimal("1.1")
    npv = -100 + money / discount + money / discount**2
    irr_pct = ((money + (money**2 + 4 * 100 * money).sqrt()) / 200 - 1) * 100
    summary = case["summary"]
    assert abs(value(summary["fnpv"]) - npv) < Decimal("0.000001")
    assert abs(value(summary["firr"]) - irr_pct) < Decimal("0.000001")
    assert value(summary["funding_peak"]) == 100
    assert value(summary["funding_gap"]) == 100 - 70
    assert value(summary["funding_gap_year"]) == 2026
    assert [value(year["values"]["cashflow"]) for year in case["annual"]] == [-100, 60, 60]
    operating = next(row for row in case["annual"] if row["year"] == 2027)
    assert value(operating["scenario_values"]["emissions"]) == 20 * 2
    assert value(operating["baseline_values"]["emissions"]) == 15 * 2
    assert value(operating["values"]["emissions"]) == (20 - 15) * 2
    assert value(operating["values"]["supplier_va"]) == Decimal(100) * Decimal("0.4") * Decimal("0.25")
    for metric in ("water", "flood", "habitat", "beneficiary_profile", "induced_va"):
        point = operating["values"][metric]
        assert point["value"] is None and point["status"] == "missing_input" and point["reason_codes"]
    assert [item["years"] for item in case["horizons"]] == [5, 10, 20, 30]
    assert all(item["covered_years"] == 2 and item["through_year"] == 2028 for item in case["horizons"])
    assert all(value(item["values"]["operation_fte"]) == 5 for item in case["horizons"])
    assert value(cases[stress["scenario_ref"]]["summary"]["fnpv"]) < value(summary["fnpv"])
    identical = cases[same["scenario_ref"]]
    for year in identical["annual"]:
        for metric in SPATIAL_IDS:
            point = year["values"][metric]
            if point["value"] is not None:
                assert value(point) == 0, (year["year"], metric, point)
    assert get_json(client.get("/api/v2/county/runs/" + bundle["run_id"])) == bundle


def reconcile(case):
    """Check both rollups independently at all years, including unallocated values."""
    for year, geography in case["spatial"].items():
        for metric in SPATIAL_IDS:
            county = geography["county"].get(metric)
            if county is None or county["value"] is None:
                continue
            unallocated = geography["unallocated"].get(metric)
            residual = value(unallocated) if unallocated and unallocated["value"] is not None else Decimal(0)
            for level in ("districts", "villages"):
                measures = [area[metric] for area in geography[level].values()
                            if metric in area and area[metric]["value"] is not None]
                actual = sum(map(value, measures), residual)
                expected = value(county)
                assert abs(actual - expected) <= max(Decimal("0.000001"), abs(expected) * Decimal("0.000000001")), (
                    case["scenario_ref"], year, level, metric, actual, expected,
                )



@pytest.mark.parametrize("slug", ["kopi-sukorejo", "energi-plantaran"])
def test_demo_exports_replay_and_spatial_reconciliation(client, slug):
    start = monotonic()
    refs = [f"{slug}-{kind}@1" for kind in ("baseline", "plan", "stress")]
    bundle = run(client, *refs)
    elapsed = monotonic() - start
    manifest = bundle["manifest"]
    assert bundle["baseline_ref"] == refs[0]
    assert {case["scenario_ref"] for case in bundle["comparisons"]} == set(refs[1:])
    assert len({(row["start_year"], row["end_year"]) for row in bundle["scenarios"]}) == 1
    assert all(manifest[key] for key in ("input_hash", "result_hash", "geography_hash",
                                         "code_ref", "contract_version", "model_version", "sources"))
    for case in bundle["comparisons"]:
        reconcile(case)
        assert len(case["reconciliation"]["sensitivity"]) >= 3
        forecast = case["forecast"]
        assert forecast["status"] == "fallback"
        assert forecast["reason"]
        assert Decimal(str(forecast["lower_multiplier"])) < Decimal(str(forecast["upper_multiplier"]))

    run_id = bundle["run_id"]
    assert run(client, *refs)["run_id"] == run_id
    prefix = f"/api/v2/county/runs/{run_id}"
    assert get_json(client.get(prefix)) == bundle
    context = get_json(client.get(prefix + "/context"))
    assert context["run_id"] == run_id
    assert context["geography_hash"] == manifest["geography_hash"]
    assert context["geography_version"] == manifest["geography_version"]
    assert len(context["geography"]["desa"]) == 286
    assert any(metric["metric_id"] == "emissions" and "emission_factor" in metric["input_keys"]
               for metric in context["metrics"])
    exports = {suffix: client.get(f"{prefix}/export/{suffix}") for suffix in ("json", "csv", "html")}
    for response in exports.values():
        assert response.status_code == 200, (str(response.url), response.text[:2000])
    assert exports["json"].json() == bundle
    assert all(item in exports["html"].text for item in (run_id, manifest["result_hash"]))
    assert "<script" not in exports["html"].text.lower()
    expected_summary = {case["scenario_ref"]: case["summary"] for case in bundle["comparisons"]}
    seen_summary = set()
    missing = False
    row_count = 0
    with io.TextIOWrapper(io.BytesIO(exports["csv"].content), encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            row_count += 1
            assert row["run_id"] == run_id and row["result_hash"] == manifest["result_hash"]
            if row["status"] == "missing_input":
                assert row["value"] == "" and row["reason_codes"]
                missing = True
            if row["scope"] == "summary":
                ref, metric = row["comparison_ref"], row["metric_id"]
                point = expected_summary[ref][metric]
                assert row["value"] == (point["value"] or "") and row["status"] == point["status"]
                assert (ref, metric) not in seen_summary
                seen_summary.add((ref, metric))
    assert row_count and missing
    assert seen_summary == {(ref, metric) for ref, points in expected_summary.items() for metric in points}

    replay = get_json(client.post(f"{prefix}/replay"))
    assert replay == {"run_id": run_id, "input_hash": manifest["input_hash"],
                      "result_hash": manifest["result_hash"], "matches": True}
    evidence = os.getenv("SANDBOX_COUNTY_EVIDENCE")
    if evidence:
        folder = Path(evidence).resolve()
        assert folder.is_relative_to((ROOT / ".evidence").resolve())
        folder.mkdir(parents=True, exist_ok=True)
        for suffix, response in exports.items():
            artifact = folder / f"{run_id}.{suffix}"
            if suffix in {"csv", "json"}:
                with gzip.open(artifact.with_suffix(artifact.suffix + ".gz"), "wb", compresslevel=3) as compressed:
                    compressed.write(response.content)
            else:
                artifact.write_bytes(response.content)
        (folder / f"{slug}-audit.json").write_text(json.dumps({
            "run_id": run_id, "seconds_submit_and_result": elapsed,
            "export_rows": row_count, "export_bytes": {key: len(res.content) for key, res in exports.items()},
            "export_sha256": {key: sha256(res.content).hexdigest() for key, res in exports.items()},
            "refs": refs, "status": bundle["status"], "manifest": manifest, "replay": replay,
            "summary": {case["scenario_ref"]: case["summary"] for case in bundle["comparisons"]},
        }, ensure_ascii=False, indent=2), encoding="utf-8")




@pytest.mark.parametrize("slug", ["kopi-sukorejo", "energi-plantaran"])
def test_rerun_in_empty_store(client, slug):
    empty = os.getenv("SANDBOX_COUNTY_EMPTY_URL")
    if not empty:
        pytest.skip("Set SANDBOX_COUNTY_EMPTY_URL to a second API using a fresh E: runtime")
    baseline, *alternatives = [f"{slug}-{kind}@1" for kind in ("baseline", "plan", "stress")]
    expected = run(client, baseline, *alternatives)
    path = "/v2/county/runs/" + expected["run_id"]
    request = {"baseline_ref": baseline, "scenario_refs": alternatives}
    with httpx.Client(base_url=empty, timeout=120) as independent:
        assert independent.get(path).status_code == 404
        rerun = get_json(independent.post("/v2/county/runs", json=request), (201,))
        assert rerun == expected
        assert get_json(independent.post(path + "/replay"))["matches"] is True
