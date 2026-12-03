"""Exercise December proposals, both depth paths and replay against the localhost preview."""
from hashlib import sha256
import json
import os
from pathlib import Path
from uuid import uuid4

import httpx
import pytest

URL = os.getenv("SANDBOX_DEC_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Set SANDBOX_DEC_URL for the December localhost preview")


def checked(response):
    assert response.is_success, (response.status_code, response.text[:320])
    return response.json()


def test_live_port_cases_and_replay():
    reports = []
    historical_id = "county-21598049b2b289abbcc780540f993ef94c521647ce1e6292039103fc47a47d87"
    with httpx.Client(base_url=URL, timeout=240) as client:
        old = checked(client.get("/api/v2/county/runs/" + historical_id))
        assert old["run_id"] == historical_id
        prefix = "/api/v3/kendal"
        snapshot = checked(client.get(prefix + "/snapshot"))
        assert snapshot["cutoff_at"] == "2026-11-30T23:59:59+07:00"
        catalog = checked(client.get(prefix + "/program"))
        assert len(catalog["examples"]) == 1 and len(catalog["groups"]) == 8
        cases = [(row["id"], {}) for row in catalog["scenario_matrix"]]
        cases += [("program-12", {"demand_multiplier": 0.8}), ("program-14", {"operation_delay_years": 1})]
        for case_id, shocks in cases:
            draft = {"proposal_id": "accept-" + uuid4().hex[:10], "case_id": case_id,
                     "parent_version": None, "groups": {}, "patches": [], "shocks": shocks}
            saved = checked(client.post(prefix + "/proposals", json=draft))
            request = {"proposal_ref": saved["proposal_ref"], "seed": 20261130}
            run = checked(client.post(prefix + "/runs", json=request))
            route = prefix + "/runs/" + run["run_id"]
            assert checked(client.post(prefix + "/runs", json=request))["run_id"] == run["run_id"]
            assert checked(client.get(route)) == run
            assert checked(client.get(route + "/export/json")) == run
            assert checked(client.post(route + "/replay"))["matches"]
            outputs = {}
            for fmt in ("csv", "html"):
                artifact = client.get(route + "/export/" + fmt)
                assert artifact.is_success and artifact.content
                outputs[fmt] = sha256(artifact.content).hexdigest()
            model = run["result"]
            assert model["activity"]["metrics"] and model["regional"]["metrics"] and model["environment"]["metrics"]
            assert model["finance"]["package_id"] == catalog["package_id"]
            if case_id.startswith("program") and not shocks:
                assert model["finance"]["metrics"]["fnpv"]["value"] is not None
            reports.append({"case_id": case_id, "shocks": shocks, "run_id": run["run_id"],
                            "proposal_ref": saved["proposal_ref"], "manifest": run["manifest"],
                            "exports": outputs, "status": run["status"]})
    destination = Path(os.environ["SANDBOX_DEC_EVIDENCE"])
    destination.mkdir(parents=True, exist_ok=True)
    (destination / "program-runs.json").write_text(json.dumps(reports, indent=2), encoding="utf-8")
