"""Forecast gate and structural range while licensed local history is unavailable."""

from decimal import Decimal

from kendal.contract import decimal_text

from .financial import variant
from .projection import Point, RANGE_METRICS, annual_projection, delta_projection, input_points, reasons


def forecast(scenario, before, central, sources):
    demand = input_points(scenario)["demand_multiplier"].value
    lower = None if demand is None else demand * Decimal("0.75")
    upper = None if demand is None else min(Decimal(3), demand * Decimal("1.25"))
    bounds = []
    if demand is not None:
        for multiplier in (lower, upper):
            alternative = variant(scenario, demand_multiplier=multiplier)
            bounds.append(delta_projection(before, annual_projection(alternative)))

    intervals = {}
    for year, row in central.items():
        ranges = {}
        for metric in RANGE_METRICS:
            points = [row[metric], *(bound[year][metric] for bound in bounds)]
            unavailable = [point for point in points if point.value is None]
            if unavailable:
                status = "missing_input"
                minimum = maximum = Point(None, reasons(unavailable))
            else:
                status = "illustrative"
                minimum = min(points, key=lambda point: point.value)
                maximum = max(points, key=lambda point: point.value)
            ranges[metric] = {
                "status": status,
                "lower": minimum.json(sources, illustrative=True),
                "upper": maximum.json(sources, illustrative=True),
            }
        intervals[str(year)] = ranges
    card = {
        "status": "gated",
        "target": {"name": "permintaan fisik tahunan sektor di wilayah yang relevan",
                   "basis": "sector, geography, activity unit and vintage must match",
                   "sector": scenario["sector"]},
        "data_gate": {"status": "missing_input", "minimum_observations": 24,
                      "required": ["permitted reuse license", "source URL and provenance", "release and revision dates",
                                   "same physical unit, sector and comparable geography"]},
        "backtest": {
            "status": "not_run", "minimum_train_years": 12, "minimum_test_origins": 6,
            "horizons_years": [1, 3, 5],
            "benchmarks": ["last_observation", "linear_trend"],
            "candidate": "ridge with calendar and two released annual lags",
            "errors": ["MAE", "mean signed error", "skill versus strongest benchmark", "empirical interval coverage"],
            "minimum_mae_skill_by_horizon": "0.05", "interval_target": "0.80", "minimum_coverage": "0.65",
            "leakage_guard": [
                "Use rolling origins and the vintage available at each origin.",
                "Use only predictors released by the origin and refit transforms inside each training fold.",
                "Select tuning and interval calibration on earlier folds, then score untouched test origins.",
                "Use held-out geographies if borrowing a panel. Abstain for unsupported horizons.",
                "If benchmark MAE is zero, keep the benchmark. A candidate must meet all preregistered gates.",
            ],
        },
        "fallback": {
            "assumption": "75% and 125% of the option demand multiplier, capped at 3",
            "scope": "annual scenario-minus-baseline range; baseline and all other inputs held fixed",
            "interval_type": "deterministic_scenario_range",
            "coverage": "partial_demand_only",
            "data_limitation": "No licensed, relevant county sector history is in the pinned inputs.",
        },
    }
    return {
        "status": "fallback",
        "method": "structural_scenario_range_v1",
        "reason": "LICENSED_RELEVANT_LOCAL_HISTORY_UNAVAILABLE",
        "lower_multiplier": None if lower is None else decimal_text(lower),
        "upper_multiplier": None if upper is None else decimal_text(upper),
        "model_card": card,
    }, intervals
