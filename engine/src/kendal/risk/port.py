"""Trace funding and environmental uncertainty for the selected port branch."""

from dataclasses import dataclass
from decimal import Decimal

from kendal.environment._port_inventory import (
    CAPITAL, MAINTENANCE, PHASES, ZERO, HASH, Measure, difference, identifier, ids, number, obj, text,
)

from .sampling import simulate

ONE = Decimal(1)


@dataclass(frozen=True)
class SedimentBound:
    lower: Decimal
    upper: Decimal
    integral: bool = False


def _finance_measure(financial, name, blocked, unit, *, mismatch, include_locator=True):
    entry = obj(obj(financial.get("metrics")).get(name))
    reasons = ids(entry.get("reason_codes"))
    evidence = []
    evidence_blocked = False
    for item in entry.get("evidence") or ():
        item = obj(item)
        source = identifier(item.get("source_id"))
        if not source or source in blocked or item.get("access") in {"restricted", "prohibited"}:
            evidence_blocked = True
            continue
        row = {"source_id": source}
        digest = item.get("sha256")
        if isinstance(digest, str) and HASH.fullmatch(digest):
            row["sha256"] = digest
        if include_locator and (locator := identifier(item.get("locator"))):
            row["locator"] = locator
        evidence.append(row)
    value = number(entry.get("value"))
    basis = entry.get("basis")
    status = entry.get("status")
    if mismatch:
        value = None
        reasons.append("FINANCE_SCOPE_MISMATCH")
    if unit == "tahun" and value is not None and (value != value.to_integral_value() or not 1900 <= value <= 2200):
        value = None
        reasons.append("FINANCE_YEAR_INVALID")
    if entry.get("unit") != unit or status not in {"computed", "imported", "recalculated", "illustrative"}:
        value = None
    if entry.get("value") is not None and evidence_blocked:
        value = None
        reasons.append("FINANCE_EVIDENCE_RESTRICTED_OR_INVALID")
    if value is None and not reasons:
        reasons.append("FINANCIAL_METRIC_UNAVAILABLE")
    return {
        "metric_id": name, "value": text(value), "unit": unit, "basis": identifier(basis),
        "status": status if value is not None else "missing_input", "evidence": evidence,
        "reason_codes": sorted(set(reasons)),
    }


def _dredging_by_phase(inventory, years):
    results = {}
    for phase in PHASES:
        rows = [row for year in years for row in inventory.rows[year, CAPITAL] if row["phase_id"] == phase]
        start, end = inventory.schedule.get(phase, (None, None))
        series = [inventory.quantity(year, CAPITAL, phase=phase) for year in years if start is not None
                  and start <= year < end]
        values = [item.amount for item in series]
        complete = start is not None and len(series) == end - start and None not in values
        reasons = {reason for item in series for reason in item.reasons}
        if not series or not complete:
            reasons.add(inventory.unavailable or ("DREDGING_STAGE_OUTSIDE_OR_INCOMPLETE_HORIZON"
                         if start is not None else "DREDGING_STAGE_UNAVAILABLE"))
        variants = {row["package_variant"] for row in rows if row["package_variant"]}
        distributions = {tuple(row["stage_volume_range"].items()) for row in rows if row["stage_volume_range"]}
        residuals = [number(row["residual_deepening_m3"]) for row in rows]
        residual = sum(residuals, ZERO) if complete and rows and None not in residuals else None
        results[phase] = {
            "capital_m3": text(sum(values, ZERO)) if complete else None,
            "residual_deepening_m3": text(residual),
            "status": ("illustrative" if any(item.status == "illustrative" for item in series) else "computed")
            if complete else ("failed" if any(item.status == "failed" for item in series) else "missing_input"),
            "reason_codes": sorted(reasons), "construction_start_year": start,
            "first_operation_year": end, "package_variants": sorted(variants),
            "depths_lws_m": sorted({row["depth_lws_m"] for row in rows if row["depth_lws_m"] is not None}),
            "vertical_datum": "LWS" if rows and all(row["vertical_datum"] == "LWS" for row in rows) else None,
            "engineering_stage_range": dict(next(iter(distributions))) if len(distributions) == 1 else None,
            "interval_kind": "fs_engineering_quantiles" if len(distributions) == 1 else None,
            "activity_refs": sorted({row["activity_ref"] for row in rows}),
            "source_ids": sorted({ref for row in rows for ref in row["source_ids"]}),
        }
    return results


def _project_sediment(rows, project, bound, bound_sources, scope_issues):
    row = rows[0] if len(rows) == 1 else {}
    reasons = list(project.reasons) + list(scope_issues)
    phase = row.get("phase_id")
    value = None
    if project.amount is not None and not scope_issues:
        if not phase:
            reasons.append("SEDIMENT_SINGLE_ANNUAL_PHASE_UNVERIFIED")
        else:
            value = project.amount

    annual_range = row.get("annual_volume_range")
    if (value is None or row.get("interval_kind") != "fs_engineering_quantiles"
            or not annual_range or number(annual_range["p50"]) != value or not row["source_ids"]):
        annual_range = None
        if value is not None:
            reasons.append("SEDIMENT_ENGINEERING_RANGE_UNVERIFIED")

    stress = None
    if value is not None and bound is not None:
        stress = {"kind": "deterministic_scenario_endpoints", "low": text(value * bound.lower),
                  "reference": text(value), "high": text(value * bound.upper),
                  "source_ids": sorted(set(project.sources) | bound_sources)}
    elif annual_range:
        stress = {"kind": "fs_engineering_quantile_endpoints", "low": annual_range["p10"],
                  "reference": annual_range["p50"], "high": annual_range["p90"],
                  "source_ids": row["source_ids"]}

    status = (project.status if annual_range else "partial") if value is not None else (
        "failed" if project.status == "failed" else "missing_input")
    return {
        "status": status, "phase_id": phase, "model_case": row.get("model_case"), "value": text(value),
        "annual_volume_range": annual_range, "interval_kind": row["interval_kind"] if annual_range else None,
        "stress": stress, "reason_codes": sorted(set(reasons)),
        "source_ids": list(project.sources), "activity_refs": list(project.refs),
    }


def _sediment(context, scenario, baseline, seed, issues):
    config = obj(context.inputs.get("risk"))
    entry = obj(config.get("port_sediment_multiplier"))
    lower, upper = number(entry.get("lower")), number(entry.get("upper"))
    sources = set(ids(entry.get("source_ids")))
    bounded = bool(None not in (lower, upper) and lower <= ONE <= upper and lower < upper
                   and sources and not sources & scenario.blocked
                   and entry.get("access") not in {"restricted", "prohibited"})
    bound = SedimentBound(lower, upper) if bounded else None
    sampling = obj(config.get("port_sediment_sampling"))
    scope_issues = tuple(reason for reason in issues if reason.startswith("ACTIVITY_PROPOSAL_"))
    years = {}
    for year in context.years:
        project = scenario.quantity(year, MAINTENANCE)
        base = baseline.quantity(year, MAINTENANCE)
        delta = Measure(reasons=issues) if issues else difference(project, base)
        project_only = _project_sediment(scenario.rows[year, MAINTENANCE], project, bound, sources, scope_issues)

        def perturbed(multiplier):
            return {"scenario": text(project.amount * multiplier), "baseline": text(base.amount * multiplier),
                    "delta": text(delta.amount * multiplier)}

        usable = delta.amount is not None and bounded
        reasons = list(delta.reasons)
        if not bounded:
            reasons.append("SEDIMENT_STRESS_BOUNDS_UNAVAILABLE")
        valid_seed = type(seed) is int and seed >= 0
        config_codes = reasons.copy()
        if delta.amount is None:
            config_codes.append("PAIRED_SEDIMENT_COMPARISON_UNAVAILABLE")
        if usable and not valid_seed:
            config_codes = ["SAMPLING_SEED_INVALID"]
        monte_carlo = {"status": "missing_input", "reason_codes": config_codes, "seed": seed}
        if usable and valid_seed:
            monte_carlo = simulate(
                sampling, {"sediment_multiplier": bound}, seed,
                lambda values: {"delta_m3": delta.amount * values["sediment_multiplier"]},
                {"delta_m3": lambda value: value > ZERO},
            )
            # Sampling input is private. The bounds/sources and derived diagnostics explain the output.
            monte_carlo.pop("distributions", None)
            monte_carlo.pop("detail", None)
        monte_carlo.setdefault("outcomes", None)
        years[str(year)] = {
            "status": "illustrative" if usable else "partial" if project_only["value"] is not None else "missing_input",
            "project_only": project_only, "reference": {
                "scenario": project.json(), "baseline": base.json(), "delta": delta.json()},
            "low": perturbed(lower) if usable else None,
            "high": perturbed(upper) if usable else None,
            "reason_codes": sorted(set(reasons)), "monte_carlo": monte_carlo,
        }
    return {
        "method": "paired_relative_sediment_volume_screen", "unit": "m3", "annual": years,
        "interval_kind": "deterministic_scenario_endpoints" if bounded else None,
        "source_ids": sorted(sources) if bounded else [],
        "lower": text(lower) if bounded else None, "upper": text(upper) if bounded else None,
    }


def _proposal_mitigation_evidence(entry, blocked, *, inherit=False):
    source = "proposal_mitigation"
    access = (None, "public", "local_only", "synthetic")
    evidence = entry.get("evidence")
    if source in blocked or entry.get("access") not in access:
        return False
    if evidence is not None and not isinstance(evidence, (list, tuple)):
        return False
    if "source_id" in entry and entry["source_id"] != source:
        return False
    if not evidence:
        return "source_id" in entry or inherit
    return all(isinstance(item, dict) and item.get("source_id") == source and item.get("access") in access
               for item in evidence)


def _mitigation(financial, blocked, proposal, *, mismatch):
    metrics = obj(financial.get("metrics"))
    cost_key, year_key = "mitigation_cost_idr", "mitigation_cost_year"
    cost, year = obj(metrics.get(cost_key)), obj(metrics.get(year_key))
    pending = []
    payer = {}
    mitigation, timing = None, None
    if cost or year:
        cost_trace = _proposal_mitigation_evidence(cost, blocked)
        year_trace = _proposal_mitigation_evidence(year, blocked, inherit=cost_trace)
        if cost_trace and year_trace and cost.get("basis") == "nominal" and cost.get("status") == "illustrative":
            # These points share the same finance booking source. Expose only its fixed ID.
            evidence = [{"source_id": "proposal_mitigation"}]
            approved = {"metrics": {
                key: {"value": point.get("value"), "unit": point.get("unit"), "status": point.get("status"),
                      "basis": basis, "evidence": evidence}
                for key, point, basis in ((cost_key, cost, "nominal"), (year_key, year, "calendar"))
            }}
            selected_cost = _finance_measure(approved, cost_key, blocked, "IDR", mismatch=mismatch)
            selected_year = _finance_measure(approved, year_key, blocked, "tahun", mismatch=mismatch)
            if selected_cost["value"] is not None and selected_year["value"] is not None:
                mitigation, timing = selected_cost, selected_year
                payer = {"payer_id": None, "payer_status": "unallocated"}
        if mitigation is None:
            pending.append("PROPOSAL_MITIGATION_PAIR_UNAVAILABLE")
            if not cost_trace or not year_trace:
                pending.append("FINANCE_EVIDENCE_RESTRICTED_OR_INVALID")

    if mitigation is None:
        cost_key, year_key = "public_mitigation_idr", "public_mitigation_year"
        mitigation = _finance_measure(financial, cost_key, blocked, "IDR", mismatch=mismatch, include_locator=False)
        timing = _finance_measure(financial, year_key, blocked, "tahun", mismatch=mismatch, include_locator=False)
        if mitigation["value"] is None and obj(obj(proposal.get("groups")).get("environment")).get(
                "mitigation_cost") is not None:
            pending.append("MITIGATION_OVERRIDE_UNBOOKED")

    return dict(mitigation, **payer, cost_metric_ref=cost_key, year_metric_ref=year_key,
                booking_owner="finance", timing=timing, reason_codes=sorted(set(mitigation["reason_codes"] + pending)),
                residual_risk_status="missing_input", residual_reason_codes=["MITIGATION_EFFECTIVENESS_UNVERIFIED"])


def assess_risk(context, scenario, baseline, financial, proposal, issues):
    depth = context.scenario.get("option_depth_lws_m")
    phases = [row["phase_id"] for row in context.scenario["phase_schedule"]]
    case = identifier(financial.get("case_id"))
    mismatch = bool(
        any(reason.startswith("ACTIVITY_PROPOSAL_") for reason in issues)
        or (depth in (-12, -14) and case and not case.startswith(f"{abs(depth)}-"))
        or ("phase_ids" in financial and financial["phase_ids"] != phases)
        or ("phase_ids" not in financial and phases != list(PHASES) and case)
    )
    funding = {
        "status": "missing_input" if mismatch else identifier(financial.get("status")) or "missing_input",
        "case_id": case, "package_id": identifier(financial.get("package_id")),
        "gap": _finance_measure(financial, "funding_gap", scenario.blocked, "IDR", mismatch=mismatch),
        "gap_year": _finance_measure(financial, "funding_gap_year", scenario.blocked, "tahun", mismatch=mismatch),
    }
    mitigation = _mitigation(financial, scenario.blocked, proposal, mismatch=mismatch)
    seed = context.scenario.get("seed")
    seed = seed if type(seed) is int else None
    branch = scenario.diagnostics.get("comparison_depth_lws_m")
    return {
        "status": "partial" if not scenario.unavailable else "missing_input",
        "method_id": "risk.port.v1", "scenario_ref": scenario.ref, "baseline_ref": baseline.ref,
        "case_id": identifier(proposal.get("case_id")), "depth_lws_m": depth,
        "comparison_depth_lws_m": branch if branch in (-12, -14) else None,
        "seed": seed, "horizon": [context.years.start, context.years.stop - 1],
        "dredging_by_phase": _dredging_by_phase(scenario, context.years),
        "sediment": _sediment(context, scenario, baseline, seed, issues),
        "funding": funding, "mitigation": mitigation,
        "reason_codes": ["ENVIRONMENTAL_DAMAGE_AND_RESIDUAL_RISK_UNVERIFIED"],
    }
