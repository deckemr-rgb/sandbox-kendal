"""Financial and economic appraisal for Sandbox cases and the local FS package."""

from decimal import Decimal, DecimalException, localcontext

from kendal.contract import Context, decimal_text, metric, module_result

from .allocations import Allocation, FinanceInputError, Parameters, actual_schedule, checked_activity
from .cash import cashflows, financing, tariff_switch
from .project_cost import ProjectCostInputError, ProjectCostSnapshot, load_project_cost_snapshot, run_project_finance
from .sb12_series import value_finance_series
from .returns import HUNDRED, ONE, PROFILE_RATES, ZERO, difference, irr, npv, payback_year, total


METHOD = "finance.v1"
ANNUAL = {
    "capex": "capex_idr",
    "opex": "opex_idr",
    "revenue": "revenue_idr",
    "project_cashflow": "project_cashflow_idr",
    "economic_cashflow": "economic_cashflow_idr",
}
DECISIONS = {
    "fnpv": "IDR",
    "firr": "%",
    "equity_irr": "%",
    "enpv": "IDR",
    "eirr": "%",
    "bcr": "x",
    "dscr": "x",
    "funding_peak": "IDR",
    "funding_cumulative": "IDR",
    "funding_gap": "IDR",
    "funding_gap_year": "tahun",
    "break_even_year": "tahun",
    "break_even_tariff": "IDR per TEU",
}
CONTRIBUTION = {"phase_npv": "IDR", "incremental_npv": "IDR", "incremental_irr": "%"}
NOT_APPLICABLE = {
    "NO_DEBT_SERVICE", "NO_EQUITY_CASHFLOW", "IRR_NO_ROOT", "IRR_NON_UNIQUE",
    "IRR_INDETERMINATE", "NO_POSITIVE_INCREMENTAL_COST", "NO_FUNDING_GAP",
    "NO_CUMULATIVE_DEFICIT", "PAYBACK_OUTSIDE_HORIZON", "NO_TEU_CASHFLOW", "NO_TARIFF_SWITCH",
}


def run(context: Context, *, outcomes_only=False) -> dict:
    """Compute one pair; risk sweeps may request only their three financial outcomes."""
    if context.snapshot["license_scope"] != "synthetic":
        return _empty(context, "SYNTHETIC_SNAPSHOT_REQUIRED", status="missing_input")
    with localcontext() as arithmetic:
        arithmetic.prec = 28
        try:
            return _run(context, outcomes_only=outcomes_only)
        except FinanceInputError as error:
            return _empty(context, error.reason, message=str(error))
        except (DecimalException, TypeError, KeyError) as error:
            return _empty(context, "INVALID_FINANCE_INPUT", message=str(error))


def _params(context, scenario):
    return Parameters(scenario, context.inputs.get("finance", {}), context.inputs.get("activity", {}))


def _shared(context, baseline=False):
    rows = context.baseline_activity if baseline else context.activity
    if rows:
        return rows
    result = context.upstream.get("baseline_activity" if baseline else "activity", {})
    if "ledger" in result and result.get("diagnostics", {}).get("status") not in ("missing_input", "failed"):
        return tuple(result["ledger"])
    return None


def _run(context, *, outcomes_only):
    params = _params(context, context.scenario)
    sources = [s["source_id"] for s in context.snapshot["source_records"] if s["access"] != "restricted"]
    schedule = actual_schedule(params)
    rows = _shared(context)
    shared = checked_activity(context.scenario, rows) if rows is not None else None
    alloc = _build(context, params, schedule, sources, shared)
    annual, phases = cashflows(alloc)
    tranches = financing(alloc, annual, phases)
    baseline, baseline_info, comparison_issue = _baseline(context, sources)
    diag = {
        "status": "illustrative",
        "schedule": list(schedule.values()),
        "activity_source": _activity_source(shared),
        "assets": alloc.active_assets,
        "baseline": baseline_info,
    }
    metrics = []
    assumption_ids = [entry["assumption_id"] for entry in context.scenario["assumptions"]]

    def emit(name, val, unit, *, reason=None, **keys):
        failed = bool(reason and (reason.startswith("INVALID_") or reason == "INCOMPATIBLE_BASELINE_BASIS"))
        status = ("failed" if failed else "not_applicable" if reason in NOT_APPLICABLE else None)
        metrics.append(metric(context, name, val, unit, METHOD, assumption_ids=assumption_ids,
                              status=status, reason_codes=(reason,) if reason else (), **keys))

    financial_rate = params.get("discount_rate")
    economic_rate = params.get("economic_discount_rate")
    _compare(annual, baseline)
    for year, line in annual.items():
        line["operating_depth_lws_m"] = _operating_depth(year, schedule, alloc.depth)
    project_flow = _flow(annual, "project_cashflow_idr")
    equity_flow = _flow(annual, "equity_cashflow_idr")
    economic_flow = _flow(annual, "economic_cashflow_idr")
    financial_npv = npv(project_flow, financial_rate)
    economic_npv = npv(economic_flow, economic_rate)
    emit("fnpv", financial_npv, "IDR", reason=_valuation_reason(financial_npv, financial_rate))
    emit("enpv", economic_npv, "IDR", reason=comparison_issue or _valuation_reason(economic_npv, economic_rate))
    if outcomes_only:
        gap = _funding_gap(annual)
        emit("funding_gap", gap, "IDR", reason="FUNDING_INPUT_MISSING" if gap is None else None)
        return module_result(metrics)
    diag["npv_profile"] = {
        "project": _report_irr(emit, "firr", project_flow, financial_rate),
        "economic": _report_irr(emit, "eirr", economic_flow, economic_rate, reason=comparison_issue),
        "equity": _report_irr(emit, "equity_irr", equity_flow, financial_rate,
                              reason=None if schedule else "NO_EQUITY_CASHFLOW"),
    }
    benefit_pv = npv(_flow(annual, "economic_incremental_benefits_idr"), economic_rate)
    cost_pv = npv(_flow(annual, "economic_incremental_costs_idr"), economic_rate)
    bcr = None if benefit_pv is None or cost_pv is None or cost_pv <= 0 else benefit_pv / cost_pv
    bcr_reason = comparison_issue or _valuation_reason(economic_npv, economic_rate)
    if cost_pv is not None and cost_pv <= 0:
        bcr_reason = "NO_POSITIVE_INCREMENTAL_COST"
    emit("bcr", bcr, "x", reason=bcr_reason)

    baseline_npv = None if baseline is None else npv(_flow(baseline, "project_cashflow_idr"), financial_rate)
    diag["comparison"] = {
        "baseline_ref": context.baseline["scenario_version_id"],
        "reason": comparison_issue,
        "baseline_financial_npv_idr": baseline_npv,
        "financial_npv_delta_idr": difference(financial_npv, baseline_npv),
        "incremental_benefits_pv_idr": benefit_pv,
        "incremental_costs_pv_idr": cost_pv,
    }
    diag["phases"] = _phase_report(emit, schedule, phases, financial_rate)
    diag["incremental"] = _incremental(
        context, emit, params, schedule, shared, annual, financial_rate, sources)
    diag["financing"] = _financing_report(emit, annual, tranches)
    payback, payback_reason = payback_year(context.years, project_flow)
    emit("break_even_year", payback, "tahun", reason=payback_reason)
    switch, switch_reason = tariff_switch(alloc, financial_rate)
    emit("break_even_tariff", switch, "IDR per TEU", reason=switch_reason)

    for year, line in annual.items():
        for name, key in ANNUAL.items():
            reason = "CASHFLOW_INPUT_MISSING"
            if name == "economic_cashflow":
                reason = comparison_issue or "ECONOMIC_INPUT_MISSING"
            emit(name, line[key], "IDR", year=year, reason=reason if line[key] is None else None)
    diag.update(annual=_annual_rows(annual), missing_inputs=sorted(params.missing),
                switch_case={"payback_year": payback, "payback_reason": payback_reason,
                             "tariff_teu_idr": switch, "tariff_reason": switch_reason})
    if (params.missing or baseline_info.get("missing_inputs") or comparison_issue
        or any(point["status"] in {"missing_input", "failed"} for point in metrics)):
        diag["status"] = "partial"
    return module_result(metrics, _serialized(diag), alloc.ledger)


def _build(context, params, schedule, sources, shared, *, predecessor=False):
    alloc = Allocation(context.project, params, context.years, schedule, sources)
    alloc.cargo(shared, predecessor=predecessor)
    alloc.assets(shared)
    return alloc


def _operating_depth(year, schedule, depth):
    for phase, candidate in (("PH3", -14), ("PH2", depth), ("PH1", -7)):
        if phase in schedule and year >= schedule[phase]["operation_year"]:
            return candidate
    return None


def _activity_source(shared):
    return "local_fallback" if shared is None else "shared"


def _baseline(context, sources):
    scenario = context.baseline
    basis = ("start_year", "end_year", "currency", "price_mode", "real_base_year", "project_version")
    if any(scenario[key] != context.scenario[key] for key in basis):
        return None, {"status": "failed", "annual": []}, "INCOMPATIBLE_BASELINE_BASIS"
    params = _params(context, scenario)
    try:
        rows = _shared(context, baseline=True)
        shared = checked_activity(scenario, rows) if rows is not None else None
        alloc = _build(context, params, actual_schedule(params), sources, shared)
        annual, phases = cashflows(alloc)
        financing(alloc, annual, phases)
    except FinanceInputError as error:
        return None, {"status": "failed", "annual": [], "message": str(error)}, error.reason
    return annual, {"status": "partial" if params.missing else "illustrative",
                    "scenario_version_id": scenario["scenario_version_id"],
                    "activity_source": _activity_source(shared), "missing_inputs": sorted(params.missing),
                    "annual": _annual_rows(annual)}, None


def _compare(annual, baseline):
    for year, line in annual.items():
        reference = baseline[year] if baseline is not None else {}
        for what in ("benefits", "costs"):
            key = f"economic_{what}_idr"
            line[f"economic_incremental_{what}_idr"] = difference(line[key], reference.get(key))
        line["economic_cashflow_idr"] = difference(
            line["economic_incremental_benefits_idr"], line["economic_incremental_costs_idr"])
        line["financial_cashflow_delta_idr"] = difference(
            line["project_cashflow_idr"], reference.get("project_cashflow_idr"))


def _flow(annual, key):
    return tuple(row[key] for row in annual.values())


def _valuation_reason(value, rate):
    if value is not None:
        return None
    if rate is None:
        return "DISCOUNT_RATE_MISSING"
    return "INVALID_DISCOUNT_RATE" if rate <= -ONE else "CASHFLOW_INPUT_MISSING"


def _report_irr(emit, name, flow, rate, *, reason=None, **keys):
    result = irr(flow) if reason is None else None
    code = reason if result is None else result.reason
    roots = [] if result is None else list(result.roots)
    emit(name, None if result is None else result.value, "%", reason=code, **keys)
    rates = set(PROFILE_RATES)
    if rate is not None and rate > -ONE:
        rates.add(rate)
    return {"reason": code, "roots_percent": roots,
            "points": [{"rate_percent": r * HUNDRED, "npv_idr": npv(flow, r)} for r in sorted(rates)]}


def _phase_report(emit, schedule, phases, rate):
    report = {}
    for phase in schedule:
        lines = {}
        for year, entries in phases.items():
            line = entries[phase].copy()
            if phase == "PH1":
                # The legacy transition carries no v1 phase ID of its own.
                line = {key: total((val, entries[None][key])) for key, val in line.items()}
            lines[year] = line
        contribution = npv(_flow(lines, "project_cashflow_idr"), rate)
        emit("phase_npv", contribution, "IDR", phase_id=phase, reason=_valuation_reason(contribution, rate))
        report[phase] = {"npv_idr": contribution, "annual": _annual_rows(lines)}
    return report


def _incremental(context, emit, params, schedule, shared, program, rate, sources):
    if len(schedule) < 2:
        return {}
    variants = {}
    activity_sources = {}
    predecessor_activity = context.upstream.get("predecessor_activity", {})
    for index, phase in enumerate(schedule, 1):
        if index == len(schedule):
            variants[phase] = program
            continue
        prefix = {p: schedule[p] for p in list(schedule)[:index]}
        if phase in predecessor_activity:
            rows = checked_activity(context.scenario, predecessor_activity[phase])
            activity_sources[phase] = "independent_predecessor"
            prior = _build(context, params, prefix, sources, rows)
        else:
            activity_sources[phase] = "shared_with_capacity_redispatch" if shared is not None else "local_fallback"
            prior = _build(context, params, prefix, sources, shared, predecessor=True)
        variants[phase], _ = cashflows(prior)

    report = {}
    for previous, phase in zip(schedule, list(schedule)[1:]):
        new_rows, prior_rows = variants[phase], variants[previous]
        flow = tuple(difference(new_rows[y]["project_cashflow_idr"], prior_rows[y]["project_cashflow_idr"])
                     for y in context.years)
        marginal = npv(flow, rate)
        emit("incremental_npv", marginal, "IDR", phase_id=phase, reason=_valuation_reason(marginal, rate))
        report[phase] = {
            "predecessor_phase_ids": list(schedule)[:list(schedule).index(phase)],
            "activity_source": activity_sources[previous],
            "npv_idr": marginal,
            "npv_profile": _report_irr(emit, "incremental_irr", flow, rate, phase_id=phase),
            "annual": [
                {"year": year, "project_cashflow_idr": new_rows[year]["project_cashflow_idr"],
                 "predecessor_cashflow_idr": prior_rows[year]["project_cashflow_idr"],
                 "incremental_cashflow_idr": delta}
                for year, delta in zip(context.years, flow)
            ],
        }
    return report


def _financing_report(emit, annual, tranches):
    dscrs = []
    dscr_missing = False
    for year, row in annual.items():
        service, dscr = row["debt_service_idr"], row["dscr"]
        if dscr is not None:
            dscrs.append(dscr)
            emit("dscr", dscr, "x", year=year)
        elif service == ZERO:
            emit("dscr", None, "x", year=year, reason="NO_DEBT_SERVICE")
        else:
            dscr_missing = True
            emit("dscr", None, "x", year=year, reason="DEBT_OR_CFADS_MISSING")
    minimum = min(dscrs) if dscrs and not dscr_missing else None
    emit("dscr", minimum, "x", reason=(
        "DEBT_OR_CFADS_MISSING" if dscr_missing else "NO_DEBT_SERVICE" if minimum is None else None))

    pre_cash = _flow(annual, "cash_before_commitments_idr")
    if any(value is None for value in pre_cash):
        peak = cumulative = None
    else:
        peak = max(ZERO, -min(pre_cash))
        cumulative = total(max(ZERO, -value) for value in _flow(annual, "project_cashflow_idr"))
    gap = _funding_gap(annual)
    gap_year = next(year for year, row in annual.items() if row["funding_gap_idr"] == gap) if gap else None
    emit("funding_peak", peak, "IDR", reason="CASHFLOW_INPUT_MISSING" if peak is None else None)
    emit("funding_cumulative", cumulative, "IDR", reason="CASHFLOW_INPUT_MISSING" if cumulative is None else None)
    emit("funding_gap", gap, "IDR", reason="FUNDING_INPUT_MISSING" if gap is None else None)
    emit("funding_gap_year", gap_year, "tahun", reason=(
        "FUNDING_INPUT_MISSING" if gap is None else "NO_FUNDING_GAP" if gap_year is None else None))
    return {"tranches": tranches, "funding_peak_idr": peak, "funding_cumulative_idr": cumulative,
            "funding_gap_idr": gap, "funding_gap_year": gap_year, "minimum_dscr": minimum}


def _funding_gap(annual):
    gaps = _flow(annual, "funding_gap_idr")
    return max(gaps) if all(value is not None for value in gaps) else None


def _annual_rows(annual):
    return [dict(line, year=year) for year, line in annual.items()]


def _serialized(value):
    if isinstance(value, Decimal):
        return decimal_text(value)
    if isinstance(value, dict):
        return {key: _serialized(val) for key, val in value.items()}
    if isinstance(value, list):
        return [_serialized(item) for item in value]
    return value


def _empty(context, reason, *, status="failed", message=None):
    def empty_point(name, unit, **keys):
        return metric(context, name, None, unit, METHOD, status=status, reason_codes=(reason,), **keys)

    metrics = [empty_point(name, unit) for name, unit in DECISIONS.items()]
    metrics.extend(empty_point(name, "IDR", year=year) for year in context.years for name in ANNUAL)
    metrics.extend(empty_point("dscr", "x", year=year) for year in context.years)
    for phase in context.scenario["phase_schedule"]:
        pid = phase["phase_id"]
        metrics.extend(empty_point(name, unit, phase_id=pid) for name, unit in CONTRIBUTION.items()
                       if name == "phase_npv" or pid != "PH1")
    return module_result(metrics, {"status": status, "reason": reason, "message": message,
                                   "annual": [], "phases": {}, "npv_profile": {}})
