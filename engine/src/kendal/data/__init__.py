"""SB-11 snapshot intake and evidence diagnostics using contract v1."""

import re

from kendal.contract import (
    Context, canonical_hash, module_result, scenario_errors, validate, validate_ledger,
)

from .baseline import BaselineSnapshot, LayerMetadata, SourceRecord, build_baseline
from .coverage import audit_feature_coverage, normalize_quantity
from .evidence import evidence_label, reconcile_claims, source_catalog, source_gaps
from .kendal_sources import load_baseline
from .snapshot import (
    geography_register, import_snapshot, require_exportable, require_geography, validate_snapshot,
)


__all__ = [
    "BaselineSnapshot", "LayerMetadata", "SourceRecord", "audit_feature_coverage", "build_baseline",
    "load_baseline", "normalize_quantity",
    "geography_register", "import_snapshot", "reconcile_claims", "require_exportable",
    "run", "source_catalog", "stable_id", "validate_snapshot",
]
_NAMESPACE = re.compile(r"[a-z][a-z0-9_-]{0,31}")


def stable_id(namespace, *identity):
    """Derive a v1 ID from ordered, permanent identity components only."""
    if not isinstance(namespace, str) or not _NAMESPACE.fullmatch(namespace):
        raise ValueError("Invalid stable ID namespace")
    if not identity or any(
        not isinstance(part, str) or not part or part.strip() != part for part in identity
    ):
        raise ValueError("Stable ID requires nonblank identity components without edge whitespace")
    return f"{namespace}:{canonical_hash(identity)}"


def _asset_assignments(rows, asset_ids, phase_ids):
    if not isinstance(rows, list):
        raise ValueError("assets must be an array")
    assignments = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("asset_id") not in asset_ids:
            raise ValueError("asset_id is absent from the project register")
        asset_id = row["asset_id"]
        if asset_id in assignments:
            raise ValueError("duplicate asset_id in an asset table")
        phase_id = row.get("phase_id")
        depth_path = row.get("depth_path")
        if phase_id not in phase_ids:
            raise ValueError("asset phase_id is absent from the project register")
        if depth_path is not None and (depth_path not in (-12, -14) or phase_id == "PH1"):
            raise ValueError("asset depth_path must be a supported PH2 route")
        assignments[asset_id] = (phase_id, depth_path)
    return assignments


def _validate_context(context, sources):
    project = context.project
    validate("ProjectSpec", project)
    asset_ids, cargo_ids = set(project["asset_ids"]), set(project["cargo_slice_ids"])
    phase_ids = project["phase_ids"]
    if len(phase_ids) != len(set(phase_ids)):
        raise ValueError("duplicate phase_id in project")
    if not project["location_ids"]:
        raise ValueError("project location_ids must reference the geography register")
    for location_id in project["location_ids"]:
        require_geography(location_id)

    registered = _asset_assignments(
        project["annual_cashflow_inputs"].get("assets", []), asset_ids, phase_ids,
    )
    financed = _asset_assignments(
        context.inputs.get("finance", {}).get("assets", []), asset_ids, phase_ids,
    )
    if any(registered[key] != financed[key] for key in registered.keys() & financed.keys()):
        raise ValueError("asset phase_id or depth_path differs between asset tables")
    assignments = registered | financed

    for scenario, ledger in ((context.scenario, context.activity),
                             (context.baseline, context.baseline_activity)):
        errors = scenario_errors(scenario)
        if errors:
            raise ValueError(f"ScenarioSpec has invalid fields: {', '.join(sorted(errors))}")
        if scenario["snapshot_id"] != context.snapshot["snapshot_id"]:
            raise ValueError("Scenario snapshot_id differs from the imported snapshot")
        if scenario["project_version"] != project["project_version"]:
            raise ValueError("Scenario project_version differs from the project")
        active_phases = {row["phase_id"] for row in scenario["phase_schedule"]}
        if not active_phases.issubset(phase_ids):
            raise ValueError("Scenario phase_id is absent from the project register")
        for assumption in scenario["assumptions"]:
            for field in ("unit", "range_position", "rationale", "valid_period"):
                if not assumption[field].strip():
                    raise ValueError(f"Assumption {field} is blank")
            if not sources.issuperset(assumption["source_ids"]):
                raise ValueError("Assumption source_ids are absent from the snapshot")

        validate_ledger(ledger)
        for row in ledger:
            require_geography(row["geography_id"])
            if row["scenario_version_id"] != scenario["scenario_version_id"]:
                raise ValueError("Allocation scenario_version_id differs from the active scenario")
            if not scenario["start_year"] <= row["year"] <= scenario["end_year"]:
                raise ValueError("Allocation year falls outside the scenario horizon")
            if not row["unit"].strip():
                raise ValueError("Allocation unit is blank")
            if not sources.issuperset(row["linked_source_ids"]):
                raise ValueError("Allocation linked_source_ids are absent from the snapshot")
            if "asset_id" in row:
                asset_id = row["asset_id"]
                if asset_id not in asset_ids:
                    raise ValueError("Allocation asset_id is absent from the project register")
                if row["phase_id"] not in active_phases:
                    raise ValueError("Allocation asset phase_id is outside the active phases")
                if asset_id in assignments:
                    phase_id, depth_path = assignments[asset_id]
                    if row["phase_id"] != phase_id:
                        raise ValueError("Allocation asset phase_id differs from the registered phase")
                    if depth_path is not None and depth_path != scenario["option_depth_lws_m"]:
                        raise ValueError("Allocation asset depth_path differs from the scenario option")
            if "cargo_slice_id" in row and not any(
                row["cargo_slice_id"] == root or row["cargo_slice_id"].startswith(root + "/")
                for root in cargo_ids
            ):
                raise ValueError("Allocation cargo_slice_id is absent from the project register")


def _reconcile_inputs(snapshot, inputs):
    namespace = inputs.get("data", {})
    if not isinstance(namespace, dict):
        raise ValueError("inputs.data must be an object")
    contradictions = namespace.get("contradictions", [])
    if not isinstance(contradictions, list):
        raise ValueError("inputs.data.contradictions must be an array")
    results = []
    seen_bases = set()
    for row in contradictions:
        if not isinstance(row, dict) or "claims" not in row or row.keys() - {
            "claims", "selected_source_id", "rationale",
        }:
            raise ValueError("Invalid inputs.data.contradictions entry")
        result = reconcile_claims(
            snapshot, row["claims"], selected_source_id=row.get("selected_source_id"),
            rationale=row.get("rationale"),
        )
        basis = tuple(result.get(field) for field in (
            "variable_id", "geography_id", "period", "unit", "price_basis",
        ))
        if basis in seen_bases:
            raise ValueError("duplicate contradiction basis")
        seen_bases.add(basis)
        results.append(result)
    return results


def run(context: Context) -> dict:
    """Validate intake and return evidence diagnostics without generating metrics."""
    snapshot = context.snapshot
    try:
        validate_snapshot(snapshot)
    except ValueError:
        raise ValueError("Invalid DatasetSnapshot") from None
    try:
        records = require_exportable(snapshot)
    except PermissionError:
        return module_result(diagnostics={
            "status": "partial", "reason_codes": ["EVIDENCE_EXPORT_BLOCKED"],
        })

    _validate_context(context, {row["source_id"] for row in records})
    contradictions = _reconcile_inputs(snapshot, context.inputs)
    geography = geography_register(snapshot["geography_version"])
    synthetic = any(row["evidence_class"] == "synthetic" for row in records)
    return module_result(diagnostics={
        "status": "illustrative" if synthetic else "partial",
        "reason_codes": ["SYNTHETIC_INPUT"] if synthetic else ["SOURCE_GAPS_OPEN"],
        "provenance": {
            "snapshot_id": snapshot["snapshot_id"],
            "manifest_hash": snapshot["manifest_hash"],
            "inputs_hash": canonical_hash(context.inputs),
            "geography_hash": canonical_hash(geography),
            "license_scope": snapshot["license_scope"],
            "publication_cutoff": snapshot["publication_cutoff"],
        },
        "sources": [dict(row, evidence_label=evidence_label(row)) for row in records],
        "geography": geography,
        "stable_ids": {
            "project_version": context.project["project_version"],
            "asset_ids": list(context.project["asset_ids"]),
            "cargo_slice_ids": list(context.project["cargo_slice_ids"]),
        },
        "contradictions": contradictions,
        "missing_evidence": source_gaps(),
    })
