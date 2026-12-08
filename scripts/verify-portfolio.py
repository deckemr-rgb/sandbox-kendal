"""Exercise the six portfolio decisions through the real HTTP API on a clean runtime."""
import argparse
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import time

import httpx


def check(response):
    response.raise_for_status()
    return response.json()


def verify(base):
    with httpx.Client(base_url=base.rstrip("/") + "/", timeout=360, trust_env=False) as client:
        assert check(client.get("state"))["head"] is None, "Use an isolated, empty portfolio database."
        job = check(client.post("collections"))
        deadline = time.monotonic() + 900
        while job["status"] == "running" and time.monotonic() < deadline:
            time.sleep(2)
            job = check(client.get("collections/" + job["id"]))
        assert job["status"] == "completed", job
        snapshot = next(s for s in check(client.get("state"))["snapshots"] if s["snapshot_id"] == job["snapshot_id"])
        files_url = "snapshots/" + snapshot["snapshot_id"] + "/files/"
        manifest = client.get(files_url + "manifest.json")
        manifest.raise_for_status()
        assert sha256(manifest.content).hexdigest() == snapshot["manifest_sha256"]
        for name in ("observasi.csv", "sumber.csv", "cakupan.csv", "laporan.md"):
            response = client.get(files_url + name)
            response.raise_for_status()
            assert sha256(response.content).hexdigest() == manifest.json()["files"][name]
        observed = Decimal(snapshot["baseline"])
        year = snapshot["year"] + 1
        location = {"area_id": "33.24.01"}
        common = dict(location=location, start_year=year, end_year=year)
        shared = dict(id="logistik", unit="unit/tahun", existing_capacity=10)
        first = dict(common, id="A", name="Pengolahan hasil pertanian", kind="Pengolahan", sector="C",
                     output_before=0, inputs_before=0, output_after=30, inputs_after=18,
                     local_purchases=10, supplier_va_share=0.4, local_wages=5,
                     service=dict(shared, demand=14, priority=1, reference_served=10, va_per_extra_unit=1))
        second = dict(common, id="B", name="Distribusi hasil panen", kind="Distribusi", sector="H",
                      output_before=0, inputs_before=0, output_after=0, inputs_after=0,
                      service=dict(shared, demand=6, priority=2, reference_served=0, va_per_extra_unit=1.5))
        second["location"] = {"area_id": "33.24.08"}
        support = dict(common, id="S", name="Gudang bersama", service_id="logistik", unit="unit/tahun",
                       added_capacity=8, external_output=2, external_inputs=0,
                       external_source="Asumsi uji: pembeli akhir pihak ketiga", selected=True)
        records, evidence = [], []
        for projects, facilities, total, marginal in [
                ([first], [], 16, 16), ([first], [support], 22, 6), ([first, second], [support], 28, 6)]:
            body = dict(snapshot_id=snapshot["snapshot_id"], parent_id=records[-1]["id"] if records else None,
                        projects=projects, facilities=facilities, baseline_policy="constant_real")
            preview = check(client.post("preview", json=body))
            version = check(client.post("versions", json=body))
            assert preview["result"] == version["result"]
            row = next(r for r in version["result"]["annual"] if r["year"] == year)
            assert Decimal(row["scenario"]) == observed + total and Decimal(row["delta"]) == total, row
            assert Decimal(version["marginal_by_year"][str(year)]) == marginal
            if not records:
                assert row["recommendations"], row
            assert check(client.post("versions", json=body))["id"] == version["id"]
            records.append(version)
            evidence.append({"id": version["id"], "parent": body["parent_id"], "projects": [p["id"] for p in projects],
                             "facilities": [s["id"] for s in facilities], "year": year, "annual": row, "marginal": marginal})
        for version in records:
            assert check(client.get("versions/" + version["id"] + "/export/json")) == version
            assert check(client.post("versions/" + version["id"] + "/replay"))["matches"]
        assert check(client.get("state"))["head"]["id"] == records[-1]["id"]
        return {"snapshot": snapshot, "collection": job, "records": evidence,
                "assumptions": "Uji sintetis proyek A, S dan B. Level riil tahun observasi dibekukan untuk tahun simulasi."}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("api", help="Base URL ending in /v3/kendal/portfolio")
    cli.add_argument("evidence", type=Path)
    args = cli.parse_args()
    result = verify(args.api)
    args.evidence.parent.mkdir(parents=True, exist_ok=True)
    args.evidence.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Verified", [(r["projects"], r["annual"]["scenario"]) for r in result["records"]])
