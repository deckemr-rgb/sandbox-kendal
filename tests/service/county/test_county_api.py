import csv
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from decimal import Decimal
from importlib.util import find_spec
from io import StringIO
import sqlite3

from fastapi.testclient import TestClient
import pytest

from kendal.contract import CONTRACTS, canonical_hash, read_json
from service.app import create_app

API = "/v2/county"
FIXTURES = CONTRACTS / "county" / "fixtures"
PLAN = "jangkar-plan@1"
BASELINE = "jangkar-baseline@1"
REQUEST = {"baseline_ref": BASELINE, "scenario_refs": [PLAN]}


def fake_engine(baseline, alternatives, geography, *, amount="-100"):
    assert baseline["scenario_ref"] == BASELINE
    village = geography["desa"][0]["id"]

    def measure(value):
        return {"value": value, "status": "computed" if value is not None else "missing_input",
                "reason_codes": [] if value is not None else ["INPUT_MISSING"]}

    annual = [
        {"year": year, "values": {"cashflow": measure(amount), "water": measure(None)},
         "baseline_values": {"cashflow": measure("0")}, "scenario_values": {"cashflow": measure(amount)}}
        for year in range(baseline["start_year"], baseline["end_year"] + 1)
    ]
    areas = {"county": {"emissions": measure("0")},
             "districts": {"33.24.03": {"emissions": measure("0")}},
             "villages": {village: {"emissions": measure("0")}},
             "unallocated": {"emissions": measure("0")},
             "outside": {"leakage": measure("0")}}
    comparisons = []
    for scenario in alternatives:
        first = scenario["operation_year"]
        last = min(scenario["end_year"], first + scenario["life_years"] - 1)
        comparisons.append({
            "scenario_ref": scenario["scenario_ref"],
            "annual": deepcopy(annual),
            "spatial": {str(point["year"]): deepcopy(areas) for point in annual},
            "summary": {"fnpv": measure("4.13223140495867768595"), "firr": measure("13.06623862918"),
                        "funding_peak": measure("100"), "funding_gap": measure("30"),
                        "funding_gap_year": measure("2026")},
            "horizons": [{"years": years, "from_year": first, "through_year": last,
                          "covered_years": last - first + 1, "values": {"emissions": measure("10")}}
                         for years in (5, 10, 20, 30)],
            "policy": [{"dimension": "environment", "status": "missing_input", "reason": "INPUT_MISSING",
                        "conditions": [], "responsible_party": "DLH", "monitoring": []}],
            "forecast": {"status": "fallback", "method": "structural", "reason": "NO_HISTORY",
                         "lower_multiplier": "0.9", "upper_multiplier": "1.1"},
            "reconciliation": {"sensitivity": [{"factor": "capex", "label": "CAPEX +20%",
                                                 "summary": {"fnpv": measure("-15.86776859504132231405")}}]},
        })
    return comparisons


def app_at(root, *, geography=..., engine=fake_engine, code_ref="rev-a-test", examples=None):
    return create_app(
        root=root, code_ref=code_ref, county_engine=engine,
        county_geography=read_json(FIXTURES / "geography.json") if geography is ... else geography,
        county_examples=read_json(FIXTURES / "hand.json") if examples is None else examples,
    )


def draft(ref=PLAN):
    scenario = next(s for s in read_json(FIXTURES / "hand.json")["scenarios"] if s["scenario_ref"] == ref)
    return {key: value for key, value in scenario.items() if key not in {"version", "scenario_ref"}}


def submit(client, request=REQUEST):
    response = client.post(f"{API}/runs", json=request)
    assert response.status_code == 201, response.text
    return response.json()


def test_scenarios_seed_clone_edit_and_survive_restart(tmp_path):
    api = app_at(tmp_path, examples=read_json(CONTRACTS / "county" / "examples.json"))
    with TestClient(api) as client:
        assert client.get("/health").json()["contract"] == "v1"
        assert client.get("/v1/metrics").status_code == 200
        metadata = client.get(f"{API}/metadata").json()
        assert set(metadata) == {"contract_version", "metrics", "sources", "geography_version"}
        assert metadata["geography_version"]
        initial = client.get(f"{API}/scenarios").json()
        assert len(initial) == 6
        plan = next(row for row in initial if row["scenario_ref"] == "kopi-sukorejo-plan@1")
        new = {key: deepcopy(value) for key, value in plan.items() if key not in {"version", "scenario_ref"}}
        new.update(scenario_id="kopi-copy", clone_from=plan["scenario_ref"], label="Salinan")
        saved = client.post(f"{API}/scenarios", json=new)
        assert saved.status_code == 201, saved.text
        assert saved.json()["scenario_ref"] == "kopi-copy@1"
        assert client.post(f"{API}/scenarios", json=new).status_code == 409
        new.pop("clone_from")
        new["inputs"].update(capex_idr=None, opex_idr=0)
        updated = client.post(f"{API}/scenarios", json=new)
        assert updated.status_code == 201, updated.text
        assert updated.json()["scenario_ref"] == "kopi-copy@2"
        assert updated.json()["clone_from"] == plan["scenario_ref"]
        assert updated.json()["inputs"]["capex_idr"] is None
        assert updated.json()["inputs"]["opex_idr"] == 0

    with TestClient(api) as client:
        assert client.get(f"{API}/scenarios/kopi-copy@1").json() == saved.json()
        assert client.get(f"{API}/scenarios/kopi-copy@2").json() == updated.json()
        assert client.get(f'{API}/scenarios/{plan["scenario_ref"]}').json() == plan
        assert (tmp_path / "county.sqlite3").is_file()
        assert (tmp_path / "service.sqlite3").is_file()


def test_run_dedupe_is_atomic_and_export_uses_stored_bundle(tmp_path):
    with TestClient(app_at(tmp_path)) as client, ThreadPoolExecutor(max_workers=4) as pool:
        clone = dict(draft(), scenario_id="jangkar-stress", label="<script>contoh</script>",
                     kind="stress", clone_from=PLAN)
        clone.update(operation_year=2028, life_years=1)
        created = client.post(f"{API}/scenarios", json=clone)
        assert created.status_code == 201, created.text
        body = dict(REQUEST, scenario_refs=[PLAN, "jangkar-stress@1"])
        responses = list(pool.map(lambda _: client.post(f"{API}/runs", json=body), range(4)))
        assert sorted(response.status_code for response in responses) == [200, 200, 200, 201]
        bundle = responses[0].json()
        assert all(response.json() == bundle for response in responses)
        assert set(bundle) == {"run_id", "status", "manifest", "scenarios", "baseline_ref", "comparisons"}
        assert bundle["status"] == "partial"
        assert [case["scenario_ref"] for case in bundle["comparisons"]] == body["scenario_refs"]
        manifest = bundle["manifest"]
        assert manifest["result_hash"] == canonical_hash(bundle["comparisons"])
        assert manifest["geography_hash"] == canonical_hash(read_json(FIXTURES / "geography.json"))
        assert manifest["source_ids"] == ["county-synthetic-v1"]
        assert manifest["code_ref"] == "rev-a-test"

    with TestClient(app_at(tmp_path, geography=None, engine=None)) as client:
        path = f'{API}/runs/{bundle["run_id"]}'
        result = client.get(path)
        assert result.json() == bundle
        exported = client.get(f"{path}/export/json")
        assert exported.content == result.content
        downloaded = client.get(f"{path}/export/csv")
        assert downloaded.status_code == 200, downloaded.text
        rows = list(csv.DictReader(StringIO(downloaded.text)))
        assert all(row["run_id"] == bundle["run_id"] and row["result_hash"] == manifest["result_hash"]
                   for row in rows)
        assert any(row["metric_id"] == "cashflow" and row["value"] == "-100" and row["unit"] == "IDR"
                   for row in rows)
        assert any(row["metric_id"] == "fnpv" and row["value"] == "4.13223140495867768595"
                   for row in rows)
        assert any(row["metric_id"] == "water" and row["value"] == "" and row["status"] == "missing_input"
                   for row in rows)
        assert any(row["geography_id"] == "33.24.03.2017" and row["value"] == "0" for row in rows)
        assert all("county-synthetic-v1" in row["source_ids"] for row in rows)
        printed = client.get(f"{path}/export/html")
        assert bundle["run_id"] in printed.text and "4.13223140495867768595" in printed.text
        assert "&lt;script&gt;contoh&lt;/script&gt;" in printed.text
        assert "<script>" not in printed.text
        assert printed.headers["content-security-policy"].startswith("default-src 'none'")
        assert client.get(f"{path}/export/xml").json()["code"] == "export_not_found"


def test_replay_recomputes_with_pinned_geography_and_keeps_prior_run(tmp_path):
    calls = []

    def counting_engine(baseline, alternatives, geography):
        calls.append((deepcopy(baseline), deepcopy(alternatives), deepcopy(geography)))
        return fake_engine(baseline, alternatives, geography)

    with TestClient(app_at(tmp_path, engine=counting_engine)) as client:
        bundle = submit(client)
        assert client.post(f"{API}/runs", json=REQUEST).status_code == 200
    path = f'{API}/runs/{bundle["run_id"]}'
    with TestClient(app_at(tmp_path, geography=None, engine=counting_engine)) as client:
        replay = client.post(f"{path}/replay")
        assert replay.status_code == 200, replay.text
        assert replay.json() == {"run_id": bundle["run_id"], "matches": True,
                                 "input_hash": bundle["manifest"]["input_hash"],
                                 "result_hash": bundle["manifest"]["result_hash"]}
        assert calls[0] == calls[1] and len(calls) == 2

    def drifted_engine(baseline, alternatives, geography):
        return fake_engine(baseline, alternatives, geography, amount="-101")

    with TestClient(app_at(tmp_path, engine=drifted_engine)) as client:
        changed = client.post(f"{path}/replay").json()
        assert changed["matches"] is False and changed["result_hash"] != bundle["manifest"]["result_hash"]
        assert client.get(path).json() == bundle

    with TestClient(app_at(tmp_path, code_ref="different")) as client:
        assert client.post(f"{path}/replay").json()["code"] == "replay_version_unavailable"
        assert submit(client)["run_id"] != bundle["run_id"]


@pytest.mark.parametrize(("field", "value", "expected"), [
    ("village_id", "33.24.03.2018", "village_id"),
    ("village_id", "ID-JT", "village_id"),
    ("scenario_id", "../fake", "scenario_id"),
    ("currency", "USD", "currency"),
    ("real_base_year", 2025, "real_base_year"),
    ("operation_year", 2029, "operation_year"),
    ("end_year", 2151, "end_year"),
    ("source_ids", ["missing"], "source_ids.0"),
    ("baseline_ref", "jangkar-baseline@99", "baseline_ref"),
])
def test_invalid_scenarios_return_field_paths(tmp_path, field, value, expected):
    with TestClient(app_at(tmp_path)) as client:
        response = client.post(f"{API}/scenarios", json=dict(draft(), **{field: value}))
        assert response.status_code == 422, response.text
        assert expected in response.json()["fields"]


def test_invalid_bodies_paths_and_comparison_basis(tmp_path):
    with TestClient(app_at(tmp_path)) as client:
        proposal = draft()
        proposal["inputs"].update(discount_rate=1.01, funding_year=None)
        response = client.post(f"{API}/scenarios", json=proposal)
        assert "inputs.discount_rate" in response.json()["fields"]
        proposal["inputs"]["discount_rate"] = 0.1
        assert "inputs.funding_year" in client.post(f"{API}/scenarios", json=proposal).json()["fields"]
        bad_bodies = ('{"x":NaN}', '{"x":1e900}', '{"x":1e-900}', '{"x":0.1234567890123456789}',
                      '{"x":1,"x":2}', '{"x":"\\ud800"}')
        for content in bad_bodies:
            result = client.post(f"{API}/runs", content=content, headers={"Content-Type": "application/json"})
            assert result.status_code == 400 and result.json()["code"] == "invalid_json"
        result = client.post(f"{API}/runs", content=b" " * (256 * 1024 + 1),
                             headers={"Content-Type": "application/json"})
        assert result.status_code == 413
        assert client.post(f"{API}/runs", content=b"{}").status_code == 415
        assert client.get(f"{API}/runs/" + "a" * 210).status_code == 404
        assert client.get(f"{API}/scenarios/fake@{'9' * 80}").status_code == 404
        assert client.post(f"{API}/runs", json=dict(REQUEST, scenario_refs=[BASELINE])).status_code == 422
        assert client.post(f"{API}/runs", json=dict(REQUEST, scenario_refs=[PLAN, PLAN])).status_code == 422
        for extra in ({"village_id": "33.24.20.2006"}, {"end_year": 2029}, {"project_id": "different"}):
            result = client.post(f"{API}/scenarios", json=dict(draft(), scenario_id="incompatible", **extra))
            assert result.status_code == 422, result.text


def test_missing_geography_and_engine_report_structured_unavailability(tmp_path):
    with TestClient(app_at(tmp_path, geography=None)) as client:
        assert client.get(f"{API}/metadata").json()["geography_version"] is None
        assert len(client.get(f"{API}/scenarios").json()) == 2
        response = client.post(f"{API}/runs", json=REQUEST)
        assert response.status_code == 503 and response.json()["code"] == "geography_unavailable"
    with TestClient(app_at(tmp_path, engine=None)) as client:
        response = client.post(f"{API}/runs", json=REQUEST)
        assert response.status_code == 503 and response.json()["code"] == "engine_unavailable"


def test_license_and_nonfinite_result_are_blocked(tmp_path):
    examples = read_json(FIXTURES / "hand.json")
    examples["sources"][0].update(license="restricted", uri="file:///E:/private/record")
    with TestClient(app_at(tmp_path, examples=examples)) as client:
        assert client.get(f"{API}/metadata").json()["sources"] == []
        response = client.post(f"{API}/runs", json=REQUEST)
        assert response.status_code == 403 and response.json()["code"] == "evidence_export_blocked"
        assert "private" not in response.text

    def bad_engine(*args):
        result = fake_engine(*args)
        result[0]["reconciliation"]["problem"] = float("inf")
        return result

    with TestClient(app_at(tmp_path, engine=bad_engine)) as client:
        response = client.post(f"{API}/runs", json=REQUEST)
        assert response.status_code == 502 and response.json()["code"] == "invalid_engine_result"

    with sqlite3.connect(tmp_path / "county.sqlite3") as db:
        assert db.execute("SELECT COUNT(*) FROM runs").fetchone()[0] == 0


def test_result_can_be_exported_after_persistence(tmp_path):
    def malformed_export(*args):
        comparison = fake_engine(*args)
        del comparison[0]["horizons"][0]["through_year"]
        return comparison

    with TestClient(app_at(tmp_path, engine=malformed_export)) as client:
        response = client.post(f"{API}/runs", json=REQUEST)
        assert response.status_code == 502 and response.json()["code"] == "invalid_engine_result"

    with TestClient(app_at(tmp_path)) as client:
        bundle = submit(client)
        response = client.get(f'{API}/runs/{bundle["run_id"]}/export/csv')
        assert response.status_code == 200

    with sqlite3.connect(tmp_path / "county.sqlite3") as db:
        with pytest.raises(sqlite3.IntegrityError, match="immutable"):
            db.execute("UPDATE runs SET bundle = '{}'")
        with pytest.raises(sqlite3.IntegrityError, match="immutable"):
            db.execute("DELETE FROM scenarios")


@pytest.mark.parametrize("missing", ["annual", "spatial", "summary", "horizons"])
def test_unusable_engine_comparison_cannot_be_saved(tmp_path, missing):
    def incomplete_comparison(*args):
        result = fake_engine(*args)
        result[0][missing].clear()
        return result

    with TestClient(app_at(tmp_path, engine=incomplete_comparison)) as client:
        response = client.post(f"{API}/runs", json=REQUEST)
        assert response.status_code == 502 and response.json()["code"] == "invalid_engine_result"


def test_fixture_version_conflict_keeps_previous_runs_readable_and_replayable(tmp_path):
    with TestClient(app_at(tmp_path)) as client:
        bundle = submit(client)
    path = f'{API}/runs/{bundle["run_id"]}'
    changed = read_json(FIXTURES / "hand.json")
    changed["scenarios"][1]["label"] = "Benturan versi fixture"
    with TestClient(app_at(tmp_path, examples=changed)) as client:
        assert client.get(path).json() == bundle
        assert client.get(f"{path}/export/json").json() == bundle
        assert client.post(f"{path}/replay").json()["matches"] is True
        assert client.get(f"{API}/scenarios/{PLAN}").json()["label"] == "Jangkar rencana"
        rejected = client.post(f"{API}/runs", json=REQUEST)
        assert rejected.status_code == 503 and rejected.json()["code"] == "county_fixture_conflict"


def test_engine_b_hand_fixture_through_api(tmp_path):
    if find_spec("kendal.county") is None:
        pytest.skip("County engine B belongs to the integration checkout.")
    expected = read_json(FIXTURES / "hand.json")["expected"]
    with TestClient(app_at(tmp_path, engine=...)) as client:
        bundle = submit(client)
        assert bundle["status"] == "partial"
        result = bundle["comparisons"][0]
        assert [point["scenario_values"]["cashflow"]["value"] for point in result["annual"]] == expected["cashflow"]
        assert result["summary"]["funding_gap"]["value"] == expected["funding_gap"]
        assert abs(Decimal(result["summary"]["fnpv"]["value"]) - Decimal(expected["fnpv"])) < Decimal("1e-20")
        path = f'{API}/runs/{bundle["run_id"]}'
        exported = client.get(f"{path}/export/csv")
        assert exported.status_code == 200
        rows = list(csv.DictReader(StringIO(exported.text)))
        assert any(row["scope"] == "summary" and row["metric_id"] == "funding_gap"
                   and row["value"] == "30" and row["unit"] == "IDR" for row in rows)
        assert client.get(f"{path}/export/html").status_code == 200
    with TestClient(app_at(tmp_path, geography=None, engine=...)) as client:
        assert client.post(f"{path}/replay").json()["matches"] is True



def test_public_alternative_and_input_evidence_persist(tmp_path):
    with TestClient(app_at(tmp_path)) as client:
        proposal = dict(draft(), scenario_id="planned-alternative")
        proposal["inputs"].update(public_alternative_va_idr=40, public_alternative_start_year=2026,
                                  public_alternative_end_year=2027)
        proposal["input_evidence"] = {"capex_idr": {"source_id": "county-synthetic-v1", "date": "2026-12-03"}}
        saved = client.post(f"{API}/scenarios", json=proposal)
        assert saved.status_code == 201, saved.text
        assert saved.json()["inputs"]["public_alternative_va_idr"] == 40
        bound = saved.json()["input_evidence"]
        assert bound["capex_idr"] == dict(proposal["input_evidence"]["capex_idr"], value=100)
        expired = {**proposal, "inputs": dict(proposal["inputs"], capex_idr=200), "input_evidence": bound}
        response = client.post(f"{API}/scenarios", json=expired)
        assert response.status_code == 422
        assert "input_evidence.capex_idr" in response.json()["fields"]
        proposal["input_evidence"]["capex_idr"]["date"] = "2026-02-30"
        response = client.post(f"{API}/scenarios", json=proposal)
        assert response.status_code == 422
        assert "input_evidence.capex_idr.date" in response.json()["fields"]


def test_user_assumptions_keep_unverified_provenance(tmp_path):
    examples = read_json(CONTRACTS / "county" / "examples.json")
    source_id = "county-submitted-assumptions-v1"
    with TestClient(app_at(tmp_path, examples=examples)) as client:
        sources = {item["source_id"]: item for item in client.get(f"{API}/metadata").json()["sources"]}
        assert sources["county-synthetic-v1"]["evidence_class"] == "synthetic"
        assert sources[source_id]["evidence_class"] == "simulation_input"
        assert sources[source_id]["verification_status"] == "unverified"
        base = dict(draft(BASELINE), project_id="usulan-uji", scenario_id="usulan-uji-baseline",
                    source_ids=[source_id])
        response = client.post(f"{API}/scenarios", json=base)
        assert response.status_code == 201, response.text
        assert response.json()["source_ids"] == [source_id]