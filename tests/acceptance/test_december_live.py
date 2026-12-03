"""Exercise December proposals, both depth paths and replay against the localhost preview."""
import gzip
from decimal import Decimal
from hashlib import sha256
import json
import os
import sqlite3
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
    from kendal.contract import canonical_hash
    from service import kendal_model
    from service.kendal_exports import allowed_sources, json_safe, report_result

    destination = Path(os.environ["SANDBOX_DEC_EVIDENCE"])
    audit_directory = destination / "audit-local"
    audit_directory.mkdir(parents=True, exist_ok=True)
    baseline, program = kendal_model.baseline_snapshot(), kendal_model.program_catalog()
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
        cases += [("program-14", {"capex_multiplier": 1.2, "fx_multiplier": 1.1}),
                  ("program-12", {"local_content": 0.4})]
        cases.append(("program-12", {"coastal_risk_multiplier": 1.25, "sedimentation_multiplier": 1.25}))
        for case_id, shocks in cases:
            draft = {"proposal_id": "accept-" + uuid4().hex[:10], "case_id": case_id,
                     "parent_version": None, "groups": {}, "patches": [], "shocks": shocks}
            if "local_content" in shocks:
                draft["groups"] = {"engineering": {"capacity": {"PH2": "60000"}}}
            if "coastal_risk_multiplier" in shocks:
                draft["groups"] = {"environment": {"mitigation_cost": "1000000000", "mitigation_year": 2029},
                                   "engineering": {"sediment_case": "combined"}}
                draft["patches"] = [{
                    "featureId": "site-accept-01", "operation": "add", "baseFeatureId": None,
                    "name": "Tapak uji mitigasi", "phaseId": 1, "startYear": 2027, "endYear": None,
                    "geometry": {"type": "Polygon", "coordinates": [[
                        [110.276, -6.927], [110.277, -6.927], [110.277, -6.926], [110.276, -6.927]]]},
                    "heightM": None, "elevationM": None, "verticalDatum": "unverified",
                    "sourceIds": [], "uncertainty": "Geometri uji penerimaan lokal",
                }]
            saved = checked(client.post(prefix + "/proposals", json=draft))
            restored = checked(client.get(prefix + "/proposals/" + saved["proposal_ref"]))
            assert restored["patches"] == draft["patches"] and restored["groups"] == draft["groups"]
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
            raw = kendal_model.compare(restored, request["seed"])
            if "coastal_risk_multiplier" in shocks:
                assert len(raw["finance"]["mitigation_transactions"]) == 1
                assert raw["finance"]["metrics"]["mitigation_cost_idr"]["value"] == "1000000000"
                raw_cover = raw["environment"]["diagnostics"]["land_cover_by_patch"]
                reported = model["environment"]["diagnostics"]["land_cover_by_patch"][0]
                assert reported["status"] == "computed" and reported["classes"]
                assert sum(Decimal(row["value"]) for row in reported["classes"]) == sum(
                    Decimal(row["area_m2"]) for row in raw_cover)
            dependencies = run["manifest"]["dependency_hashes"]
            allowed, restricted = allowed_sources(baseline, program, [key for key, digest in dependencies.items() if digest])
            assert canonical_hash(report_result(raw, allowed, restricted, patches=restored["patches"])) == run["manifest"]["result_hash"]
            database = Path(os.environ.get("SANDBOX_RUNTIME_DIR", ".runtime")) / "kendal.sqlite3"
            with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as audit_db:
                packed, checksum = audit_db.execute("SELECT private_gzip, sha256 FROM kendal_audits WHERE run_id=?",
                                                   (run["run_id"],)).fetchone()
            assert sha256(packed).hexdigest() == checksum
            stored_audit = json.loads(gzip.decompress(packed))
            assert stored_audit["manifest"] == run["manifest"] and stored_audit["proposal"] == restored
            assert stored_audit["raw_model"] == json_safe(raw)
            (audit_directory / (run["run_id"] + ".json.gz")).write_bytes(packed)
            reports.append({"case_id": case_id, "shocks": shocks, "run_id": run["run_id"],
                            "proposal_ref": saved["proposal_ref"], "manifest": run["manifest"],
                            "local_audit_sha256": sha256(packed).hexdigest(), "exports": outputs, "status": run["status"]})
    (destination / "program-runs.json").write_text(json.dumps(reports, indent=2), encoding="utf-8")
