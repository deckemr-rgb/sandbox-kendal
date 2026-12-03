"""Allocate port activity on the same operating calendar as finance."""

from decimal import Decimal, DecimalException, ROUND_DOWN, localcontext

from kendal import forecast
from kendal.contract import Context, decimal_text, metric, module_result, validate_ledger
from kendal.data import require_geography
from kendal.finance.allocations import FinanceInputError, Parameters, actual_schedule, number

from .port_package import load_port_package, port_schedule

__all__ = ["load_port_package", "port_schedule", "run"]

METHOD = "activity.v1"
ZERO, ONE = Decimal(0), Decimal(1)
QUANTITY_STEP = Decimal("0.000000001")
CARGO = (("ton", "bulk", "/CURAH/", "throughput_bulk"), ("TEU", "teu", "/BOX/", "throughput"))
# Codes for the candidate localities are used only if SB-11 registers them.
ROUTES = (
    ("1", "competitor", "Tanjung Emas", "33.74"),
    ("2", "alternate_route", "Batang", "33.25"),
)


def _routes(config):
    configured = config.get("route_geography_ids", {})
    if not isinstance(configured, dict) or configured.keys() - {route[1] for route in ROUTES}:
        raise ValueError("INVALID_ROUTE_GEOGRAPHIES")
    routes = []
    for suffix, channel, label, locality in ROUTES:
        if channel in configured:
            geography = configured[channel]
            require_geography(geography)
        else:
            geography = locality
            try:
                require_geography(geography)
            except ValueError:
                geography = "33"
                require_geography(geography)
        routes.append({"suffix": suffix, "channel_id": channel, "route": label,
                       "geography_id": geography, "geography_proxy": geography != locality})
    return routes


def _roots(project):
    roots = {}
    for unit, _, tag, _ in CARGO:
        candidates = [root for root in project["cargo_slice_ids"] if tag in root]
        if len(candidates) == 1:
            roots[unit] = candidates[0]
    if len(set(roots.values())) != len(roots):
        raise ValueError("AMBIGUOUS_CARGO_ROOT")
    return roots


def _bounded(value, reason, *, upper=None, lower=ZERO, strict=False):
    if value is not None and (value < lower or strict and value == lower or
                              upper is not None and value > upper):
        raise ValueError(reason)
    return value


def _rounded(value):
    return value.quantize(QUANTITY_STEP, rounding=ROUND_DOWN)


def _operator(unit, year, schedule):
    phases = ("PH1",) if unit == "ton" else ("PH3", "PH2")
    return next((phase for phase in phases if phase in schedule
                 and schedule[phase]["operation_year"] <= year), None)


def _capacity(params, unit, phase):
    if unit == "ton":
        value = params.get("bulk_capacity", activity=True)
    else:
        index = 2 if phase == "PH3" else int(params.scenario["option_depth_lws_m"] == -14)
        capacities = params.activity.get("teu_capacity") or ()
        if not isinstance(capacities, (list, tuple)):
            raise ValueError("INVALID_TEU_CAPACITY")
        value = number(capacities[index]) if len(capacities) > index else None
    return _bounded(value, "INVALID_CAPACITY")


def _prediction(context):
    upstream = context.upstream.get("forecast", {}).get("diagnostics", {})
    basis = forecast.basis(context)
    if basis["forecast_input_hash"] is not None and upstream.get("basis") == basis and "series" in upstream:
        return upstream
    return forecast.run(context)["diagnostics"]


def _demand(params, prediction, unit, key, year, start_year):
    model = prediction.get("series", {}).get(unit, {})
    point = model.get("annual", {}).get(str(year), {})
    multiplier = _bounded(params.get("demand_multiplier", 1), "INVALID_DEMAND_MULTIPLIER")
    if multiplier is None:
        return None, None, None, "DEMAND_MULTIPLIER_MISSING"
    if point.get("value") is not None:
        source, pool, interval = "forecast", number(point["value"]), point["interval"]
    else:
        source, interval = "synthetic_growth", None
        anchor = _bounded(params.get(f"{key}_base", activity=True), "INVALID_DEMAND_ANCHOR")
        growth = _bounded(params.get("competitor_growth", activity=True), "INVALID_COMPETITOR_GROWTH",
                          lower=-ONE)
        if anchor is None or (growth is None and year > start_year and anchor != ZERO):
            return None, source, None, "MARKET_DEMAND_MISSING"
        pool = anchor if year == start_year or anchor == ZERO else anchor * (ONE + growth) ** (year - start_year)
    if interval:
        original = interval
        interval = {name: decimal_text(_rounded(number(original[name]) * multiplier))
                    for name in ("q10", "q50", "q90")}
        interval["kind"] = original["kind"]
    return _rounded(pool * multiplier), source, interval, None


def _activity_quantities(params, schedule, unit, year, pool, phase):
    if phase is None:
        return ZERO, ZERO, None, None
    nameplate = _capacity(params, unit, phase)
    ramp_years = _bounded(params.get("ramp_years", activity=True), "INVALID_RAMP_YEARS", strict=True)
    ramp = None if ramp_years is None else min(ONE, Decimal(year - schedule[phase]["operation_year"] + 1)
                                               / ramp_years)
    effective = None if nameplate is None or ramp is None else _rounded(nameplate * ramp)
    capture = _bounded(params.get("capture_share", activity=True), "INVALID_CAPTURE_SHARE", upper=ONE)
    if effective is None:
        return None, None, ramp, "EFFECTIVE_CAPACITY_MISSING"
    if effective == ZERO or pool == ZERO or capture == ZERO:
        return ZERO, effective, ramp, None
    if pool is None or capture is None:
        return None, effective, ramp, "CAPTURE_INPUT_MISSING"
    return _rounded(min(nameplate, pool * capture) * ramp), effective, ramp, None


def _ledger_row(scenario, year, unit, slice_id, channel, geography, quantity, fraction, sources, phase=None):
    row = {
        "allocation_id": f"act/{channel}/{slice_id}",
        "cargo_slice_id": slice_id,
        "scenario_version_id": scenario["scenario_version_id"], "year": year,
        "channel_id": channel, "geography_id": geography, "unit": unit,
        "quantity": decimal_text(quantity), "fraction": decimal_text(fraction),
        "linked_source_ids": sources,
    }
    if phase is not None:
        row["phase_id"] = phase
    return row


def _allocate(context, year, unit, root, phase, pool, captured, alternate_share, routes, sources):
    primary_route, alternate_route = routes
    alternate_pool = _rounded(pool * alternate_share)
    alternate_kendal = _rounded(captured * alternate_pool / pool) if pool else ZERO
    for route, cohort, kendal in ((primary_route, pool - alternate_pool, captured - alternate_kendal),
                                 (alternate_route, alternate_pool, alternate_kendal)):
        slice_id = f"{root}/{year}/{route['suffix']}"
        fraction = (kendal / cohort).quantize(Decimal("1e-18"), rounding=ROUND_DOWN) if cohort else ZERO
        if phase is not None:
            yield _ledger_row(context.scenario, year, unit, slice_id, "physical", context.geography_id,
                              kendal, fraction, sources, phase)
        yield _ledger_row(context.scenario, year, unit, slice_id, route["channel_id"], route["geography_id"],
                          cohort - kendal, ONE - fraction if cohort else ZERO, sources)


def _phase_three_gate(params, schedule, annual):
    if "PH2" not in schedule:
        return {"status": "not_applicable", "reason_code": "PH2_INACTIVE"}
    threshold = _bounded(params.get("phase3_utilization_gate", Decimal("0.75"), activity=True),
                         "INVALID_PH3_UTILIZATION_GATE", upper=ONE, strict=True)
    if threshold is None:
        return {"status": "missing_input", "reason_code": "PH3_UTILIZATION_GATE_MISSING"}
    phase_two_schedule = {"PH2": schedule["PH2"]}
    utilization = {}
    for year, entries in annual.items():
        if int(year) < schedule["PH2"]["operation_year"]:
            continue
        pool = number(entries["TEU"]["market_demand"])
        captured, capacity, _, _ = _activity_quantities(
            params, phase_two_schedule, "TEU", int(year), pool, "PH2",
        )
        utilization[int(year)] = captured / capacity if captured is not None and capacity else None
    observed = {year: value for year, value in utilization.items() if value is not None}
    staged = schedule.get("PH3", {}).get("construction_start_year")
    met_year = next((year for year, value in observed.items() if value >= threshold), None)
    return {
        "status": "illustrative" if observed else "missing_input",
        "threshold": decimal_text(threshold), "first_year_met": met_year,
        "planned_construction_year": staged,
        "gate_met_in_planned_year": (observed[staged] >= threshold if staged in observed else None),
        "peak_held_phase2_utilization": _text(max(observed.values(), default=None)),
        "scheduled_case_policy": "show_plan_and_utilization_screen",
        "unobserved_years": [year for year, value in utilization.items() if value is None],
    }


def _run(context):
    config = context.inputs.get("activity", {})
    if not isinstance(config, dict):
        raise ValueError("INVALID_ACTIVITY_INPUTS")
    params = Parameters(context.scenario, context.inputs.get("finance", {}), config)
    schedule = actual_schedule(params)
    roots = _roots(context.project)
    require_geography(context.geography_id)
    routes = _routes(config)
    if any(route["geography_id"] == context.geography_id for route in routes):
        raise ValueError("COMPETING_ROUTE_AT_PROJECT_LOCATION")
    alternate_share = _bounded(params.get("alternate_route_share", activity=True),
                               "INVALID_ALTERNATE_SHARE", upper=ONE)
    prediction = _prediction(context)
    sources = sorted({row["source_id"] for row in context.snapshot["source_records"]
                      if row["access"] != "restricted" and row["evidence_class"] == "synthetic"})
    inputs_used = {"operation_delay_years", "bulk_base", "teu_base", "competitor_growth",
                   "demand_multiplier", "bulk_capacity", "capture_share", "ramp_years",
                   "alternate_route_share", "phase3_utilization_gate"}
    assumptions = sorted(row["assumption_id"] for row in context.scenario["assumptions"]
                         if row["variable_id"] in inputs_used)
    metrics, ledger, annual, covered = [], [], {}, []
    for year in context.years:
        entries = annual[str(year)] = {}
        for unit, key, _, measure in CARGO:
            root = roots.get(unit)
            phase = _operator(unit, year, schedule)
            pool, demand_source, interval, demand_reason = _demand(
                params, prediction, unit, key, year, context.years.start,
            )
            captured, capacity, ramp, capture_reason = _activity_quantities(
                params, schedule, unit, year, pool, phase,
            )
            if root is None and captured != ZERO:
                captured, capture_reason = None, "CARGO_ROOT_MISSING"
            reasons = [reason for reason in (demand_reason, capture_reason,
                       "CARGO_ROOT_MISSING" if root is None else None,
                       "ALTERNATE_ROUTE_SHARE_MISSING" if alternate_share is None else None) if reason]
            entries[unit] = {
                "phase_id": phase, "market_demand": _text(pool), "demand_source": demand_source,
                "effective_capacity": _text(capacity), "ramp": _text(ramp), "physical": _text(captured),
                "reason_codes": sorted(set(reasons)),
            }
            if not reasons:
                ledger.extend(_allocate(context, year, unit, root, phase, pool, captured,
                                        alternate_share, routes, sources))
            metrics.append(metric(context, measure, captured, unit, METHOD, year=year, source_ids=sources,
                                  assumption_ids=assumptions,
                                  reason_codes=[capture_reason] if capture_reason else []))
            if unit == "TEU":
                metrics.extend([
                    metric(context, "market_demand", pool, unit, METHOD, year=year, source_ids=sources,
                           assumption_ids=assumptions, interval=interval,
                           reason_codes=[demand_reason] if demand_reason else
                           ["SYNTHETIC_GROWTH_FALLBACK"] if demand_source == "synthetic_growth" else []),
                    metric(context, "capacity", capacity, unit, METHOD, year=year, source_ids=sources,
                           assumption_ids=assumptions,
                           reason_codes=["EFFECTIVE_CAPACITY_MISSING"] if capacity is None else []),
                ])
        if not any(item["reason_codes"] for item in entries.values()):
            covered.append(year)

    first = min((row["operation_year"] for row in schedule.values()), default=None)
    metrics.append(metric(context, "operation_year", first, "tahun", METHOD, source_ids=sources,
                          assumption_ids=assumptions, status="not_applicable" if first is None else None,
                          reason_codes=["NO_PROJECT_PHASES"] if first is None else []))
    for phase, dates in schedule.items():
        year = dates["operation_year"]
        in_calendar = 1900 <= year <= 2150
        metrics.append(metric(context, "operation_year", year if in_calendar else None, "tahun",
                              METHOD, phase_id=phase, source_ids=sources, assumption_ids=assumptions,
                              reason_codes=[] if in_calendar else ["OPERATION_OUTSIDE_CONTRACT_CALENDAR"]))
    missing = sorted(set(context.years) - set(covered))
    return module_result(metrics, {
        "status": "missing_input" if missing else "illustrative",
        "reason_codes": ["ANNUAL_ALLOCATION_INCOMPLETE"] if missing else ["SYNTHETIC_INPUT"],
        "coverage": {"covered_years": covered, "missing_years": missing},
        "schedule": list(schedule.values()), "annual": annual, "routes": routes,
        "forecast_status": prediction.get("status"), "forecast_reason": prediction.get("reason"),
        "ph3_trigger": _phase_three_gate(params, schedule, annual),
    }, validate_ledger(ledger) if not missing else ())


def _text(value):
    return None if value is None else decimal_text(value)


def run(context: Context) -> dict:
    """Return one scenario's annual activity, reusing or running its forecast."""
    with localcontext() as precision:
        precision.prec = 42
        try:
            config = context.inputs.get("activity", {})
            if isinstance(config, dict) and "port_package" in config:
                from .port import run_port

                return run_port(context, config)
            if context.snapshot["license_scope"] != "synthetic":
                return module_result(diagnostics={"status": "missing_input",
                                                  "reason_codes": ["PORT_PACKAGE_MISSING"]})
            return _run(context)
        except FinanceInputError as error:
            return module_result(diagnostics={"status": "failed", "reason_codes": [error.reason]})
        except (ValueError, DecimalException, TypeError, KeyError) as error:
            detail = str(error)
            reason = detail if detail.isidentifier() and detail.isupper() else "INVALID_ACTIVITY_INPUT"
            return module_result(diagnostics={"status": "failed", "reason_codes": [reason]})
