"""SB-14 port assessment over the paired December ActivityRow results."""

from kendal.contract import metric, module_result
from kendal.risk.port import assess_risk

from ._port_inventory import (
    CAPITAL, MAINTENANCE, PHASES, ROUTES, TRUCK, VESSEL, Inventory, Measure,
    difference, identifier, ids, obj,
)
from ._port_spatial import LAYERS, Spatial

METHOD = "environment.port.v1"
OPTIONAL_GAPS = {
    "water_quality": ("indeks", "WATER_QUALITY_OBSERVATIONS_MISSING"),
    "turbidity": ("NTU", "TURBIDITY_MODEL_OR_OBSERVATIONS_MISSING"),
    "dredge_disposal": ("m3", "DREDGED_MATERIAL_FATE_UNVERIFIED"),
    "drainage": ("m3", "RUNOFF_AND_DRAINAGE_MODEL_MISSING"),
    "coastal_damage": ("ha", "COASTAL_IMPACT_MODEL_MISSING"),
    "residual_coastal_risk": ("indeks", "MITIGATION_EFFECTIVENESS_UNVERIFIED"),
    "zoning": ("ha", "AUTHORITATIVE_ZONING_SCREEN_MISSING"),
    "utility_capacity": ("m3", "UTILITY_CAPACITY_UNVERIFIED"),
}
ACTIVITY_METRICS = (
    ("dredging_volume", CAPITAL, "m3"), ("sedimentation", MAINTENANCE, "m3"),
    ("truck_trips", TRUCK, "trip"), ("vessel_calls_equivalent", VESSEL, "call"),
    ("equipment_hours", "equipment_hours", "h"), ("energy_use", "electricity_use", "kWh"),
    ("water_demand", "water_use", "m3"), ("waste_generated", "waste_generated", "ton"),
)


def _same_basis(scenario, baseline):
    keys = ("project_version", "snapshot_id", "start_year", "end_year")
    return all(scenario.get(key) == baseline.get(key) for key in keys)


def _proposal_scope(context, proposal):
    case = proposal.get("case_id")
    expected_count = {"tanpa-program": 0, "aktivasi": 1, "terminal-i-12": 2, "terminal-i-14": 2,
                      "program-12": 3, "program-14": 3}
    if proposal.get("proposal_ref", context.scenario["scenario_version_id"]) != context.scenario["scenario_version_id"]:
        return ("ACTIVITY_PROPOSAL_REF_MISMATCH",)
    if case is not None:
        phases = tuple(row["phase_id"] for row in context.scenario["phase_schedule"])
        count = expected_count.get(case) if isinstance(case, str) else None
        depth = -int(case[-2:]) if count in (2, 3) else None
        if count is None or phases != PHASES[:count] or depth != context.scenario.get("option_depth_lws_m"):
            return ("ACTIVITY_PROPOSAL_CASE_MISMATCH",)
    return ()


def _pair_issues(context, scenario, baseline):
    if not _same_basis(context.scenario, context.baseline):
        return ("ACTIVITY_COMPARISON_BASIS_MISMATCH",)
    for field in ("comparison_depth_lws_m", "market_case", "package_hash"):
        expected = scenario.diagnostics.get(field)
        reference = baseline.diagnostics.get(field)
        if expected is not None and reference is not None and expected != reference:
            return ("ACTIVITY_COMPARISON_BASIS_MISMATCH",)
    shocks = obj(context.scenario.get("shocks"))
    base_shocks = obj(context.baseline.get("shocks"))
    if any(key in shocks and shocks[key] != base_shocks.get(key)
           for key in ("demand_multiplier", "sediment_multiplier")):
        return ("SHARED_ACTIVITY_SHOCK_UNPAIRED",)
    return ()


def _trace(inventory):
    scope = inventory.diagnostics
    return {
        "scenario_ref": inventory.ref,
        "status": "failed" if inventory.status == "failed" else "missing_input" if inventory.unavailable
        else inventory.status if inventory.status in {"computed", "partial", "illustrative"} else "partial",
        "reason_codes": ([inventory.unavailable] if inventory.unavailable else ids(scope.get("reason_codes"))),
        "source_id": inventory.source,
        "package_hash": scope.get("package_hash") if scope.get("package_hash") == inventory.package.get("package_hash")
        else None,
        "market_case": scope.get("market_case") if scope.get("market_case") in {"low", "base", "high"} else None,
    }


def _override_audit(context, proposal):
    shocks = obj(proposal.get("shocks"))
    if "sedimentation_multiplier" in shocks:
        shocks = dict(shocks)
        shocks["sediment_multiplier"] = shocks.pop("sedimentation_multiplier")
    active = {"demand_multiplier", "operation_delay_years", "sediment_multiplier"}
    applied = {key for key in shocks.keys() & active
               if shocks[key] == obj(context.scenario.get("shocks")).get(key)}
    groups = sorted(key for key in obj(proposal.get("groups"))
                    if key in {"identity", "design", "engineering", "market", "finance", "regional", "environment"}
                    and obj(proposal["groups"]).get(key))
    return {
        "status": "partial" if groups or shocks.keys() - applied or proposal.get("patches") else "computed",
        "ledger_controls": sorted(applied),
        "other_shock_ids": ids(list(shocks.keys() - applied)),
        "groups_requiring_recalculation": groups,
        "patch_scope": "horizontal_screening" if proposal.get("patches") else None,
        "reason_codes": ["OVERRIDE_REQUIRES_MODEL_RECONCILIATION"]
        if groups or shocks.keys() - applied or proposal.get("patches") else [],
    }


def assess_port(context, modeled, baseline, financial, proposal) -> dict:
    """Return audited physical metrics, spatial screening and risk on the paired ledger."""
    config = obj(context.inputs.get("environment"))
    proposal = obj(proposal)
    project = Inventory(context, context.scenario, modeled, config)
    reference = Inventory(context, context.baseline, baseline, config)
    issues = _proposal_scope(context, proposal) or _pair_issues(context, project, reference)
    spatial = Spatial(context, config, project.schedule, proposal)
    metrics, comparisons, layer_coverage = [], [], {}
    def route_geographies(inventory):
        return {item["route_id"]: identifier(item.get("geography_id"))
                for item in inventory.diagnostics.get("routes") or ()
                if isinstance(item, dict) and item.get("route_id") in ROUTES}

    routes = route_geographies(project)
    baseline_routes = route_geographies(reference)
    override = _override_audit(context, proposal)

    def point(name, measure, unit, *, year=None, phase=None, geography=None):
        metrics.append(metric(
            context, name, measure.amount, unit, METHOD, year=year, phase_id=phase,
            geography_id=geography, status=measure.status,
            reason_codes=measure.reasons, source_ids=measure.sources,
        ))

    def compare(name, before, after, unit, year, *, phase=None, geography=None, extra_issues=()):
        reasons = issues + extra_issues
        delta = Measure(reasons=reasons) if reasons else difference(after, before)
        comparisons.append({
            "metric_id": name, "year": year, "phase_id": phase, "unit": unit, "method_id": METHOD,
            "geography_id": geography or context.geography_id,
            "baseline_ref": reference.ref, "scenario_ref": project.ref,
            "baseline": before.json(), "scenario": after.json(), "delta": delta.json(),
        })
        return delta

    def add_pair(name, before, after, unit, year, phase=None, geography=None, extra_issues=()):
        delta = compare(name, before, after, unit, year, phase=phase, geography=geography,
                        extra_issues=extra_issues)
        fields = {"year": year, "phase": phase, "geography": geography}
        point(name, after, unit, **fields)
        point(f"{name}_baseline", before, unit, **fields)
        point(f"{name}_delta", delta, unit, **fields)

    for year in context.years:
        for phase in (None, *PHASES):
            if phase is not None and phase not in project.schedule and phase not in reference.schedule:
                continue
            before, after = reference.emission_total(year, phase), project.emission_total(year, phase)
            delta = compare("emissions", before, after, "tCO₂e", year, phase=phase)
            for key, value in (("project", after), ("baseline", before), ("net", delta)):
                point(f"emissions_{key}", value, "tCO₂e", year=year, phase=phase)
            for name, kind, unit in ACTIVITY_METRICS:
                if phase is not None and kind != CAPITAL:
                    continue
                add_pair(name, reference.quantity(year, kind, phase=phase),
                         project.quantity(year, kind, phase=phase), unit, year, phase)
        for route, channel in (*ROUTES.items(), ("unallocated", "unallocated")):
            for unit in ("TEU", "ton"):
                name = f"cargo_route_{route.replace('-', '_')}" if route != "unallocated" else "cargo_unallocated"
                geographic = routes.get(route) if route != "unallocated" else "unallocated"
                kind = f"cargo_{channel}"
                route_issues = ("ROUTE_GEOGRAPHY_MISMATCH",) if route != "unallocated" and (
                    not geographic or geographic != baseline_routes.get(route)) else ()
                add_pair(name, reference.quantity(year, kind, unit=unit),
                         project.quantity(year, kind, unit=unit), unit, year,
                         geography=geographic, extra_issues=route_issues)

        layer_coverage[str(year)] = {}
        for layer, name in LAYERS.items():
            before, after, footprint, hazard, evidence = spatial.overlay(year, layer)
            add_pair(name, before, after, "ha", year)
            if layer in ("flood", "coastal"):
                point(f"{layer}_hazard_in_assessment_extent", hazard, "ha", year=year)
            layer_coverage[str(year)][layer] = {
                **evidence, "status": after.status, "reason_codes": list(after.reasons),
                "source_ids": list(after.sources), "project_footprint_ha": footprint.json(),
            }
        for name, (unit, before, after) in spatial.access(year).items():
            add_pair(name, before, after, unit, year)
    for name, (unit, reason) in OPTIONAL_GAPS.items():
        point(name, Measure(reasons=(reason,)), unit)

    risk = assess_risk(context, project, reference, obj(financial), proposal, issues)
    inventory = [entry for side in (project, reference) for year in context.years
                 for entry in sorted(side.emissions[year], key=lambda row: row["activity_ref"])]
    available = any(row["value"] is not None for row in metrics)
    diagnostics = {
        "status": "partial" if available else "failed" if all(
            side.status == "failed" for side in (project, reference)) else "missing_input",
        "reason_codes": sorted(set(issues + (
            "SOURCE_INVENTORY_SCOPE_LIMITED", "EXPOSURE_AND_RESIDUAL_RISK_REQUIRE_DISTINCT_EVIDENCE",
        ) + tuple(override["reason_codes"]))),
        "method_id": METHOD, "publication_scope": "local_only",
        "geography_version": identifier(context.snapshot.get("geography_version")),
        "revc_snapshot_id": spatial.snapshot_id if not spatial.reason else None,
        "revc_manifest_hash": spatial.manifest if not spatial.reason else None,
        "scenario": _trace(project), "baseline": _trace(reference),
        "coverage": {
            "scope": "modeled_kendal_port_sources",
            "excluded": ["existing_operations_without_inventory", "alternative_port_and_corridor_emissions",
                         "offsite_dredged_material_and_receptors"],
            "scenario": {str(year): project.coverage(year) for year in context.years},
            "baseline": {str(year): reference.coverage(year) for year in context.years},
        },
        "inventory": inventory, "comparison": comparisons, "layers": layer_coverage,
        "overrides": override, "risk": risk, "mitigation": risk["mitigation"],
    }
    return module_result(metrics, diagnostics=diagnostics)
