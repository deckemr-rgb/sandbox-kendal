"""Deterministic stress tests and optional seedable parameter-risk analysis."""

from collections.abc import Mapping
from dataclasses import dataclass, replace
from decimal import Decimal, InvalidOperation

from kendal import activity, finance, forecast
from kendal.contract import Context, decimal_text, module_result

from .sampling import simulate

FACTORS = {
    "capex_multiplier": "upper",
    "operation_delay_years": "upper",
    "demand_multiplier": "lower",
    "fx_multiplier": "upper",
    "sedimentation_multiplier": "upper",
    "local_content": "lower",
    "coastal_risk_multiplier": "upper",
}
SHARED_FACTORS = frozenset(("demand_multiplier", "fx_multiplier", "sedimentation_multiplier",
                          "coastal_risk_multiplier"))
ACTIVITY_FACTORS = frozenset(("demand_multiplier", "operation_delay_years"))
EVENTS = {
    "fnpv": lambda v: v < 0,
    "enpv": lambda v: v < 0,
    "funding_gap": lambda v: v > 0,
}
STRESSES = {
    "project_delayed": ("operation_delay_years",),
    "low_demand": ("demand_multiplier",),
    "cost_pressure": ("capex_multiplier", "fx_multiplier", "sedimentation_multiplier"),
    "combined_adverse": tuple(FACTORS),
}
SWITCH_STEPS = 8


@dataclass(frozen=True)
class _Bound:
    lower: Decimal
    reference: Decimal
    upper: Decimal
    integral: bool
    assumption_id: str
    source_ids: tuple


def _number(raw):
    if isinstance(raw, bool):
        return None
    try:
        value = Decimal(str(raw))
    except InvalidOperation:
        return None
    return value if value.is_finite() else None


def _text(value):
    return None if value is None else decimal_text(value)


def _bounds(scenario, allowed_sources):
    rows = {row["variable_id"]: row for row in scenario["assumptions"]}
    bounds, missing = {}, {}
    for name in FACTORS:
        row = rows.get(name, {})
        low = _number(row.get("lower"))
        reference = _number(scenario["shocks"].get(name, row.get("value")))
        high = _number(row.get("upper"))
        integral = name == "operation_delay_years"
        if None in (low, reference, high):
            missing[name] = "RISK_FACTOR_BOUNDS_MISSING"
        elif (not 0 <= low <= reference <= high or name == "local_content" and high > 1
              or integral and any(value != value.to_integral_value()
                                  for value in (low, reference, high))):
            missing[name] = "RISK_FACTOR_BOUNDS_INVALID"
        else:
            source_ids = tuple(sorted(set(row["source_ids"]) & allowed_sources))
            bounds[name] = _Bound(low, reference, high, integral, row["assumption_id"], source_ids)
    return bounds, missing


def _scenario_with_values(scenario, values):
    if not values:
        return scenario
    numbers = {name: int(value) if name == "operation_delay_years" else float(value)
               for name, value in values.items()}
    rows = []
    shocks = dict(scenario["shocks"])
    for row in scenario["assumptions"]:
        name = row["variable_id"]
        if name in numbers:
            value = numbers[name]
            row = dict(row, value=value)
            if name in shocks:
                shocks[name] = value
        rows.append(row)
    # A baseline without a corresponding assumption still receives the common shock.
    for name in numbers.keys() - {row["variable_id"] for row in rows}:
        shocks[name] = numbers[name]
    return dict(scenario, assumptions=rows, shocks=shocks)


def _paired_values(baseline, changed, bounds):
    rows = {row["variable_id"]: row for row in baseline["assumptions"]}
    paired = {}
    for name, value in changed.items():
        if name not in SHARED_FACTORS:
            continue
        row = rows.get(name, {})
        original = _number(baseline["shocks"].get(name, row.get("value")))
        reference = bounds[name].reference
        if original is None:
            common = value
        elif reference == 0:
            common = original + value
        else:
            common = original * value / reference
        lower = _number(row.get("lower"))
        upper = _number(row.get("upper"))
        if common < 0 or (lower is not None and common < lower) or (upper is not None and common > upper):
            return None
        paired[name] = common
    return paired


def _activity_context(context):
    upstream = {key: context.upstream[key] for key in ("activity", "baseline_activity")
                if key in context.upstream}
    return replace(
        context,
        activity=context.activity or tuple(upstream.get("activity", {}).get("ledger", ())),
        baseline_activity=(context.baseline_activity
                           or tuple(upstream.get("baseline_activity", {}).get("ledger", ()))),
        upstream=upstream,
    )


def _regenerate(case):
    """Return new activity for both versions, or an explicit stale-activity failure."""
    def invoke(scenario, forecast_key):
        isolated = replace(case, scenario=scenario, activity=(), baseline_activity=(), upstream={})
        cached = case.upstream.get(forecast_key, {})
        prediction = cached if cached.get("diagnostics", {}).get("basis") == forecast.basis(isolated) else forecast.run(isolated)
        return activity.run(replace(isolated, upstream={"forecast": prediction}))

    project = invoke(case.scenario, "forecast")
    baseline = invoke(case.baseline, "baseline_forecast")
    existing = (case.activity, case.baseline_activity)
    upstream = {}
    for key, result, original in zip(("activity", "baseline_activity"), (project, baseline), existing):
        status = result.get("diagnostics", {}).get("status")
        if status == "failed":
            return None
        if not result.get("ledger") and status not in {"illustrative", "computed"} and original:
            return None
        upstream[key] = result
    return replace(case, activity=tuple(project["ledger"]), baseline_activity=tuple(baseline["ledger"]),
                   upstream=upstream)


def _finance_values(case, result):
    values, reasons = {}, {}
    period = f'{case.scenario["start_year"]}–{case.scenario["end_year"]}'
    for name in EVENTS:
        rows = [row for row in result.get("metrics", ())
                if row.get("metric_id") == name and row.get("period") == period
                and row.get("phase_id") is None and "year" not in row
                and row.get("scenario_version_id") == case.scenario["scenario_version_id"]
                and row.get("geography_id") == case.geography_id and row.get("unit") == "IDR"
                and row.get("price_basis") == f'IDR real {case.scenario["real_base_year"]}']
        values[name] = rows[0]["value"] if len(rows) == 1 else None
        if values[name] is None:
            reasons[name] = (rows[0].get("reason_codes") or ["FINANCE_OUTPUT_UNAVAILABLE"]
                             if len(rows) == 1 else ["FINANCE_OUTPUT_UNAVAILABLE"])
    return values, reasons


class _Evaluation:
    def __init__(self, context, bounds, evaluator):
        self.context = context
        self.bounds = bounds
        self.evaluator = evaluator
        self.cache = {}

    def __call__(self, values):
        changed = {name: value for name, value in values.items()
                   if value != self.bounds[name].reference}
        key = tuple(sorted(changed.items()))
        if key not in self.cache:
            try:
                self.cache[key] = self._evaluate(changed)
            except (ArithmeticError, ValueError):
                self.cache[key] = (
                    dict.fromkeys(EVENTS), {name: ["MODEL_REJECTED_CASE"] for name in EVENTS}
                )
        return self.cache[key]

    def _evaluate(self, changed):
        context = self.context
        if changed:
            common = _paired_values(context.baseline, changed, self.bounds)
            if common is None:
                return dict.fromkeys(EVENTS), {
                    name: ["BASELINE_SHOCK_OUTSIDE_ASSUMPTION_BOUNDS"] for name in EVENTS
                }
            case = replace(_activity_context(context),
                           scenario=_scenario_with_values(context.scenario, changed),
                           baseline=_scenario_with_values(context.baseline, common))
        else:
            case = context
        if changed.keys() & ACTIVITY_FACTORS:
            if self.evaluator is not None:
                case = replace(case, activity=(), baseline_activity=(), upstream={})
            else:
                case = _regenerate(case)
                if case is None:
                    return dict.fromkeys(EVENTS), {
                        name: ["ACTIVITY_RECOMPUTE_UNAVAILABLE"] for name in EVENTS
                    }

        if self.evaluator is None:
            result = case.upstream.get("finance") if not changed else None
            if result is None:
                result = finance.run(case, outcomes_only=True)
            raw, reasons = _finance_values(case, result)
        else:
            raw, reasons = self.evaluator(case), {}
            if not isinstance(raw, Mapping):
                raise TypeError("risk evaluator must return a mapping of outcome names to values")
        values = {name: _number(raw.get(name)) for name in EVENTS}
        if values["funding_gap"] is not None and values["funding_gap"] < 0:
            values["funding_gap"] = None
            reasons["funding_gap"] = ["INVALID_NEGATIVE_FUNDING_GAP"]
        for name, value in values.items():
            if value is None:
                reasons.setdefault(name, ["EVALUATOR_OUTCOME_MISSING"])
        return values, reasons


def _case(case_id, changed, evaluate, required_missing=()):
    inputs = {name: _text(value) for name, value in changed.items()}
    if required_missing:
        values = dict.fromkeys(EVENTS)
        reasons = {name: ["STRESS_FACTORS_UNAVAILABLE"] for name in EVENTS}
    else:
        values, reasons = evaluate(changed)
    return {
        "case_id": case_id, "parameters": inputs, "missing_factors": list(required_missing),
        "status": ("illustrative" if all(value is not None for value in values.values())
                   else "partial" if any(value is not None for value in values.values())
                   else "missing_input"),
        "outcomes": {name: _text(value) for name, value in values.items()}, "reason_codes": reasons,
    }


def _switch(name, bound, outcome, left, right, left_value, right_value, evaluate):
    if None in (left_value, right_value) or EVENTS[outcome](left_value) == EVENTS[outcome](right_value):
        return None
    for _ in range(SWITCH_STEPS):
        middle = (left + right) // 2 if bound.integral else (left + right) / 2
        if middle in (left, right):
            break
        value = evaluate({name: middle})[0][outcome]
        if value is None:
            break
        if EVENTS[outcome](value) == EVENTS[outcome](left_value):
            left, left_value = middle, value
        else:
            right, right_value = middle, value
    return {
        "lower": _text(left), "upper": _text(right),
        "lower_outcome": _text(left_value), "upper_outcome": _text(right_value),
    }


def _sensitivity(name, bound, reference, evaluate):
    low = _case(f"{name}:low", {name: bound.lower}, evaluate)
    high = _case(f"{name}:high", {name: bound.upper}, evaluate)
    switches, spans, coverage = {}, {}, {}
    for outcome in EVENTS:
        values = [_number(case["outcomes"][outcome]) for case in (low, reference, high)]
        switches[outcome] = []
        spans[outcome] = None
        coverage[outcome] = "missing_outcome"
        if None not in values:
            spans[outcome] = _text(max(values) - min(values))
            coverage[outcome] = "response_observed" if max(values) != min(values) else "no_response_observed"
        positions = (bound.lower, bound.reference, bound.upper)
        for index in range(2):
            switch = _switch(name, bound, outcome, *positions[index:index + 2],
                             *values[index:index + 2], evaluate)
            if switch:
                switches[outcome].append(switch)
    return {
        "status": "illustrative" if all(value is not None for value in spans.values()) else "partial",
        "scope": "shared" if name in SHARED_FACTORS else "project",
        "assumption_id": bound.assumption_id, "source_ids": list(bound.source_ids),
        "reference_parameter": _text(bound.reference), "low": low, "high": high,
        "spans": spans, "coverage": coverage, "switches": switches,
    }


def _ranking(sensitivities):
    ranks = {}
    for metric_id in EVENTS:
        candidates = [(name, _number(result.get("spans", {}).get(metric_id)))
                      for name, result in sensitivities.items()]
        ranks[metric_id] = [{"factor": name, "span": _text(span)}
                            for name, span in sorted(((n, v) for n, v in candidates if v is not None),
                                                     key=lambda item: (-item[1], item[0]))]
    return ranks


def _worst(cases):
    worst = {}
    for name in EVENTS:
        valid = [case for case in cases if case["outcomes"][name] is not None]
        selector = max if name == "funding_gap" else min
        case = selector(valid, key=lambda case: Decimal(case["outcomes"][name]), default=None)
        worst[name] = ({"case_id": case["case_id"], "value": case["outcomes"][name]} if case else None)
    return worst


def run(context: Context, *, evaluator=None, evaluator_proxies=None) -> dict:
    """Run synthetic risk analysis. An explicit evaluator receives the perturbed v1 Context."""
    if context.snapshot["license_scope"] != "synthetic":
        return module_result(diagnostics={
            "status": "missing_input", "reason_codes": ["VERIFIED_RISK_INPUTS_UNAVAILABLE"],
        })
    comparable = ("project_version", "snapshot_id", "start_year", "end_year", "currency",
                  "price_mode", "real_base_year")
    if any(context.scenario[key] != context.baseline[key] for key in comparable):
        raise ValueError("risk comparisons require the same project, snapshot, calendar and price basis")
    sources = {source["source_id"] for source in context.snapshot["source_records"]
               if source["access"] != "restricted"}
    bounds, missing = _bounds(context.scenario, sources)
    evaluate = _Evaluation(context, bounds, evaluator)
    reference = _case("reference", {}, evaluate)
    unmodeled = {"local_content", "coastal_risk_multiplier"} if evaluator is None else set()
    sensitivities = {}
    for name in FACTORS:
        if name in unmodeled:
            sensitivities[name] = {"status": "not_modeled", "reason_codes": ["DOMAIN_PATH_NOT_MODELED"]}
        elif name in bounds:
            sensitivities[name] = _sensitivity(name, bounds[name], reference, evaluate)
        else:
            sensitivities[name] = {"status": "missing_input", "reason_codes": [missing[name]]}
    named_cases = {
        case_id: _case(case_id, {name: getattr(bounds[name], FACTORS[name]) for name in names
                                 if name in bounds}, evaluate,
                       required_missing=[name for name in names if name in missing])
        for case_id, names in STRESSES.items()
    }
    tested = [*named_cases.values(), reference]
    tested.extend(result[side] for result in sensitivities.values() if "low" in result
                  for side in ("low", "high"))
    sampling_config = context.inputs.get("risk", {})
    distributions = sampling_config.get("distributions")
    if isinstance(distributions, dict) and distributions.keys() & unmodeled:
        sampling = {"status": "missing_input", "seed": context.scenario["seed"],
                    "reason_codes": ["DOMAIN_PATH_NOT_MODELED"]}
    else:
        sampling = simulate(sampling_config, bounds, context.scenario["seed"],
                            lambda values: evaluate(values)[0], EVENTS)
    funding_basis = f'IDR real {context.scenario["real_base_year"]}'
    full = (not missing and not unmodeled and sampling["status"] == "illustrative"
            and all(value is not None for case in tested for value in case["outcomes"].values()))
    result = {
        "status": "illustrative" if full else "partial",
        "evidence_class": "synthetic", "seed": context.scenario["seed"],
        "horizon": [context.scenario["start_year"], context.scenario["end_year"]],
        "unit": "IDR", "price_basis": funding_basis, "reference": reference,
        "sensitivities": sensitivities, "ranking": _ranking(sensitivities),
        "unmodeled_factors": sorted(unmodeled),
        "stress_tests": named_cases, "worst_tested": _worst(tested), "monte_carlo": sampling,
        "worst_tested_scope": "reference_and_deterministic_endpoints",
        "shared_shock_rule": "same relative change; same additive change when project reference is zero",
        "decision_events": {"fnpv": "value < 0", "enpv": "value < 0", "funding_gap": "value > 0"},
        "evaluator": {
            "name": "explicit" if evaluator is not None else "kendal.finance.run",
            "financial_proxy": evaluator_proxies if evaluator is not None else None,
            "mitigation_booking_owner": "finance", "mitigation_booking_key": "public_mitigation_idr",
        },
    }
    return module_result(diagnostics=result)
