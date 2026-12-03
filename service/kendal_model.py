"""Read the authorized Kendal packages on the local host and assemble program comparisons."""

from dataclasses import replace
from functools import lru_cache
import json
import os
from pathlib import Path

from kendal import activity, data, finance
from kendal.contract import CONTRACTS, Context

CATALOG = CONTRACTS / "kendal" / "program.json"
ATLAS = Path(os.getenv("SANDBOX_ATLAS_ROOT", "E:/atlas-kendal-runtime"))
FS = Path(os.getenv("SANDBOX_FS_ROOT", "E:/fs-pelabuhan-kendal"))
ARCHIVE = ATLAS / "arsip-bab-kelayakan-2026-12-03/public/financial-feasibility"


@lru_cache(maxsize=1)
def baseline_snapshot():
    return data.load_baseline(ATLAS, fs_root=FS).as_dict()


@lru_cache(maxsize=1)
def project_cost():
    return finance.load_project_cost_snapshot(FS, ARCHIVE)


@lru_cache(maxsize=1)
def port_package():
    return activity.load_port_package(
        ARCHIVE / "teknis-pasar.json", source_id="atlas_technical", model_as_of="2026-12-01",
        expected_sha256=project_cost().file_hashes["atlas_technical"],
    )


def program_catalog():
    catalog = json.loads(CATALOG.read_text(encoding="utf-8-sig"))
    cost = project_cost()
    package = port_package()
    catalog["package_id"] = cost.package_id
    catalog["model"] = cost.public_metadata()
    catalog["prefill"] = {
        "project_id": {"value": "pelabuhan-kendal", "source_id": "fs-f1-model-context"},
        "vertical_datum": {"value": "LWS", "source_id": "fs-f1-model-context"},
        "construction_schedule": {"value": package["timing"]["t1_construction_years"],
                                  "source_id": "atlas_technical", "unit": "tahun", "phase_id": "PH1"},
        "operation_schedule": {"value": package["timing"]["t1_operation"],
                               "source_id": "atlas_technical", "unit": "tahun", "phase_id": "PH1"},
        "capacity": {"value": package["timing"]["t1_max_tonnes_year"], "unit": "ton/tahun",
                     "source_id": "atlas_technical", "phase_id": "PH1"},
        "institution": {"value": "S-B", "source_id": "fs-f1-model-context"},
    }
    return catalog


def port_context(proposal, seed):
    catalog = program_catalog()
    selected = next((row for row in catalog["scenario_matrix"] if row["id"] == proposal["case_id"]), None)
    if selected is None:
        raise ValueError("UNKNOWN_PORT_CASE")
    phases = selected["phase_ids"]
    depth = selected["depth_lws"] or -12
    schedule = activity.port_schedule(port_package(), depth, "base", len(phases))
    geography = baseline_snapshot()
    shocks = proposal.get("shocks", {})
    scenario = {
        "scenario_version_id": proposal["proposal_ref"], "project_version": catalog["version"],
        "start_year": 2026, "end_year": catalog["end_year"], "real_base_year": 2026,
        "currency": "IDR", "price_mode": "real", "phase_schedule": schedule,
        "option_depth_lws_m": selected["depth_lws"], "seed": seed, "assumptions": [], "shocks": shocks,
    }
    baseline = dict(scenario, scenario_version_id="tanpa-program@1", phase_schedule=[], option_depth_lws_m=None,
                    shocks={k: v for k, v in shocks.items() if k in ("demand_multiplier", "sedimentation_multiplier")})
    assets = {"PH1": "KDL-ALUR-01/T1/-7", "PH2": f"KDL-ALUR-01/T2/-7-{depth}",
              "PH3": "KDL-ALUR-01/T3/-12--14" if depth == -12 else "KDL-KOLAM-01/T3/EXT"}
    project = {"project_id": "pelabuhan-kendal", "location_ids": ["33.24"], "asset_ids": list(assets.values()),
               "phase_ids": ["PH1", "PH2", "PH3"], "cargo_slice_ids": []}
    snapshot = {"snapshot_id": geography["snapshot_id"], "geography_version": geography["geography_version"],
                "license_scope": "local_only", "publication_cutoff": "2026-11-30",
                "source_records": [{"source_id": "atlas_technical", "access": "local_only"}]}
    config = {"port_package": port_package(), "market_case": "base", "dredging_asset_ids": assets,
              "comparison_depth_lws_m": depth}
    return Context(project, scenario, baseline, snapshot, {"activity": config}), selected


def paired_activity(context):
    modeled = activity.run(context)
    baseline = activity.run(replace(context, scenario=context.baseline))
    return modeled, baseline
