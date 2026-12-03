"""Vintage-aware synthetic demand forecasts for the port activity model."""

from datetime import date
import math

import numpy as np

from kendal.contract import Context, canonical_hash, decimal_text, module_result

from .bps_port import TANJUNG_EMAS_CARGO_SCOPE, load_bps_tanjung_emas

__all__ = ["TANJUNG_EMAS_CARGO_SCOPE", "basis", "load_bps_tanjung_emas", "run"]

UNITS = ("ton", "TEU")
MODELS = ("naive", "trend", "ridge")
MIN_OBSERVATIONS = 24
MIN_TRAIN = 12
MIN_FOLDS = 6
MIN_SKILL = 0.05
TARGET_COVERAGE = 0.80
MIN_COVERAGE = 0.65
RIDGE_ALPHA = 0.1
RIDGE_FEATURES = ("calendar_year", "target_lag_1", "target_lag_2")
METHOD = "forecast.synthetic.v1"
SITE_METHOD = "forecast.port.observed.v1"
SCOPE_FIELDS = ("geography_id", "facility_id", "measure_id")


def basis(context):
    """Scope a reusable result to the history, snapshot, geography and calendar."""
    try:
        input_hash = canonical_hash(context.inputs.get("forecast", {}))
    except (TypeError, ValueError):
        input_hash = None
    return {
        "snapshot_id": context.snapshot["snapshot_id"],
        "manifest_hash": context.snapshot["manifest_hash"],
        "geography_id": context.geography_id,
        "start_year": context.years.start,
        "end_year": context.years.stop - 1,
        "forecast_input_hash": input_hash,
    }


def _year_end(year):
    return date(year, 12, 31)


def _available(row):
    year = row["year"]
    coarse = row.get("available_year", year)
    if type(coarse) is not int or coarse < year:
        raise ValueError("INVALID_AVAILABILITY_YEAR")
    release = date.fromisoformat(row["release_date"]) if row.get("release_date") else None
    revision = date.fromisoformat(row["revision_date"]) if row.get("revision_date") else None
    if (release and release.year < year) or (revision and revision < (release or date(year, 1, 1))):
        raise ValueError("INVALID_VINTAGE_ORDER")
    if release or revision:
        latest = max(day for day in (release, revision) if day is not None)
        return latest if latest.year >= coarse else _year_end(coarse)
    if "available_year" not in row:
        raise ValueError("TARGET_AVAILABILITY_MISSING")
    return _year_end(coarse)


def _history(rows, geography, cutoff, scopes=None, withheld=()):
    tables = {unit: {} for unit in UNITS}
    audit = {unit: {"duplicates_collapsed": 0, "post_cutoff_vintages": 0,
                    "ignored_features": set(), "source_ids": set(),
                    "unknown_availability": 0} for unit in UNITS}
    if not isinstance(rows, (list, tuple)):
        raise ValueError("INVALID_HISTORY")
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("INVALID_HISTORY_ROW")
        unit = row.get("unit", "ton")
        if scopes is None:
            if row.get("geography_id", geography) != geography:
                continue
            if row.get("evidence_class") != "synthetic":
                raise ValueError("NON_SYNTHETIC_HISTORY_UNSUPPORTED")
        else:
            if unit not in scopes or any(row.get(key) != scopes[unit][key] for key in SCOPE_FIELDS):
                continue
            source = row.get("source_id")
            if (row.get("evidence_class") != "primary" or not isinstance(source, str)
                    or not source or source in withheld):
                continue
            if not row.get("release_date") and "available_year" not in row:
                audit[unit]["unknown_availability"] += 1
                continue
        year = row["year"]
        if unit not in UNITS or type(year) is not int or not 1900 <= year <= 2150:
            raise ValueError("INVALID_TARGET_BASIS")
        available = _available(row)
        if scopes is not None and available < _year_end(year):
            raise ValueError("PORT_ANNUAL_RELEASE_BEFORE_PERIOD_END")
        if available > cutoff:
            audit[unit]["post_cutoff_vintages"] += 1
            continue
        if scopes is not None:
            audit[unit]["source_ids"].add(source)
        for field in ("features", "feature_available_years"):
            if not isinstance(row.get(field, {}), dict):
                raise ValueError("INVALID_FEATURE_METADATA")
            audit[unit]["ignored_features"].update(row.get(field, {}))
        raw = row["target"]
        target = float(raw)
        if isinstance(raw, bool) or not math.isfinite(target) or not 0 <= target < 1e18:
            raise ValueError("INVALID_TARGET")
        vintages = tables[unit].setdefault(year, {})
        if available in vintages:
            if vintages[available] != target:
                raise ValueError("CONFLICTING_TARGET_VINTAGE")
            audit[unit]["duplicates_collapsed"] += 1
        vintages[available] = target
    return ({unit: {year: tuple(sorted(table[year].items())) for year in sorted(table)}
             for unit, table in tables.items()}, audit)


def _as_of(table, origin):
    visible = {}
    for year, versions in table.items():
        for available, value in reversed(versions):
            if available <= origin:
                visible[year] = (available, value)
                break
    return visible


def _features(year, known):
    # The calendar is deterministic. The two lags must be available at origin.
    if year - 1 in known and year - 2 in known:
        return (year, known[year - 1], known[year - 2])
    return None


def _fit(model, training, historical_features):
    if not training:
        return None
    last = max(training)
    if model == "naive":
        return {"last_year": last, "last_value": training[last]}
    if len(training) < MIN_TRAIN:
        return None
    if model == "trend":
        years = np.array(list(training), dtype=float) - last
        design = np.column_stack((np.ones(len(years)), years))
        intercept, slope = np.linalg.lstsq(design, list(training.values()), rcond=None)[0]
        return {"center_year": last, "intercept": float(intercept), "slope": float(slope)}

    years = [year for year in training if year in historical_features]
    if len(years) < MIN_TRAIN:
        return None
    features = np.array([historical_features[year] for year in years])
    targets = np.array([training[year] for year in years])
    means, scales = features.mean(axis=0), features.std(axis=0)
    scales[scales == 0] = 1
    normalized = (features - means) / scales
    coefficients = np.linalg.solve(
        normalized.T @ normalized + RIDGE_ALPHA * np.eye(len(RIDGE_FEATURES)),
        normalized.T @ (targets - targets.mean()),
    )
    return {"feature_means": means.tolist(), "feature_scales": scales.tolist(),
            "standardized_coefficients": coefficients.tolist(), "intercept": float(targets.mean()),
            "training_rows": len(years)}


def _predict(model, fit, year, known):
    if fit is None:
        return None
    if model == "naive":
        return fit["last_value"]
    if model == "trend":
        prediction = fit["intercept"] + fit["slope"] * (year - fit["center_year"])
    else:
        features = _features(year, known)
        if features is None:
            return None
        normalized = (np.array(features) - fit["feature_means"]) / fit["feature_scales"]
        prediction = float(fit["intercept"] + normalized @ fit["standardized_coefficients"])
    # Keep serialized forecasts representable under MetricPoint v1.
    return max(0.0, prediction) if math.isfinite(prediction) and prediction < 1e18 else None


def _values(vintages):
    return {year: value for year, (_, value) in vintages.items()}


def _interval_radius(residuals, origin):
    prior = [abs(error) for available, error in residuals if available <= origin]
    if len(prior) < MIN_FOLDS:
        return None
    # Finite-sample conformal rank, capped at the largest observed residual.
    rank = min(len(prior), math.ceil((len(prior) + 1) * TARGET_COVERAGE))
    return sorted(prior)[rank - 1]


def _bounds(point, radius):
    return max(0.0, point - radius), point + radius


def _backtest(table, historical_features):
    folds = []
    residuals = {model: [] for model in MODELS}
    for year, versions in table.items():
        origin = _year_end(year - 1)
        vintages = _as_of(table, origin)
        training = _values(vintages)
        if len(training) < MIN_TRAIN:
            continue
        release, actual = versions[0]
        fold = {
            "origin": origin.isoformat(), "target_year": year, "target_release": release.isoformat(),
            "actual": actual, "training_observations": len(training),
            "training_through_year": max(training),
            "training_revisions": sum(available != table[y][0][0]
                                      for y, (available, _) in vintages.items()),
            "models": {},
        }
        for model in MODELS:
            point = _predict(model, _fit(model, training, historical_features), year, training)
            if point is None:
                continue
            error = point - actual
            radius = _interval_radius(residuals[model], origin)
            lower, upper = _bounds(point, radius) if radius is not None else (None, None)
            fold["models"][model] = {
                "prediction": point, "error": error, "q10": lower, "q90": upper,
                "covered": None if lower is None else lower <= actual <= upper,
            }
            residuals[model].append((release, error))
        folds.append(fold)
    return folds, residuals


def _score(folds, model):
    predictions = [fold["models"][model] for fold in folds if model in fold["models"]]
    count = len(predictions)
    hits = [row["covered"] for row in predictions if row["covered"] is not None]
    return {"folds": count, "mae": sum(abs(row["error"]) for row in predictions) / count if count else None,
            "bias": sum(row["error"] for row in predictions) / count if count else None,
            "interval_folds": len(hits), "coverage": sum(hits) / len(hits) if hits else None}


def _benchmark(scores):
    scored = [model for model in MODELS[:2] if scores[model]["mae"] is not None]
    return min(scored, key=lambda model: scores[model]["mae"]) if scored else "naive"


def _select(training, scores, benchmark_mae, fit, first_prediction):
    ridge = scores["ridge"]
    if len(training) < MIN_OBSERVATIONS:
        return "INSUFFICIENT_OBSERVATIONS"
    if ridge["folds"] < MIN_FOLDS:
        return "INSUFFICIENT_ROLLING_FOLDS"
    if benchmark_mae == 0:
        return "ZERO_BENCHMARK_MAE"
    if ridge["skill"] is None or ridge["skill"] < MIN_SKILL:
        return "BENCHMARK_SKILL_BELOW_GATE"
    if ridge["interval_folds"] < MIN_FOLDS or ridge["coverage"] < MIN_COVERAGE:
        return "INTERVAL_COVERAGE_BELOW_GATE"
    if _predict("ridge", fit, first_prediction, training) is None:
        return "LATEST_LAGS_UNAVAILABLE"
    return None


def _series(table, audit, cutoff, years, scope=None, *, observed=False):
    historical_features = {}
    for year in table:
        features = _features(year, _values(_as_of(table, _year_end(year - 1))))
        if features is not None:
            historical_features[year] = features
    training = _values(_as_of(table, cutoff))
    folds, residuals = _backtest(table, historical_features)
    scores = {model: _score(folds, model) for model in MODELS}
    benchmark = _benchmark(scores)
    common = [fold for fold in folds if all(model in fold["models"] for model in MODELS)]
    paired_scores = {model: _score(common, model) for model in MODELS[:2]}
    paired_benchmark = _benchmark(paired_scores)
    paired_mae = paired_scores[paired_benchmark]["mae"]
    scores["ridge"]["skill"] = 1 - scores["ridge"]["mae"] / paired_mae if paired_mae else None
    ridge_fit = _fit("ridge", training, historical_features)
    first_prediction = cutoff.year + 1
    fallback = _select(training, scores, paired_mae, ridge_fit, first_prediction)
    selected = "ridge" if fallback is None else benchmark if training else None
    if selected is None:
        fallback = "FORECAST_HISTORY_MISSING"
    fit = (ridge_fit if selected == "ridge" else
           _fit(selected, training, historical_features) if selected else None)
    annual = {}
    known = dict(training)
    # A snapshot predating the requested horizon needs recursive warm-up.
    for year in range(first_prediction, years.stop):
        point = _predict(selected, fit, year, known)
        if point is not None:
            known[year] = point
        if year < years.start:
            continue
        interval = None
        if (point is not None and year == first_prediction and cutoff == _year_end(cutoff.year)
                and scores[selected]["interval_folds"] >= MIN_FOLDS
                and scores[selected]["coverage"] >= MIN_COVERAGE):
            radius = _interval_radius(residuals[selected], cutoff)
            if radius is not None:
                low, high = _bounds(point, radius)
                interval = {"kind": "projection", "q10": decimal_text(low),
                            "q50": decimal_text(point), "q90": decimal_text(high)}
        annual[str(year)] = {
            "value": None if point is None else decimal_text(point), "interval": interval,
            "reason_code": (fallback or "FORECAST_UNAVAILABLE") if point is None else None,
        }
    card = {
        "version": SITE_METHOD if observed else METHOD,
        "evidence_class": "primary" if scope is not None else None if observed else "synthetic",
        "series_scope": scope, "forecast_origin": cutoff.isoformat(),
        "observations": len(training), "training_through_year": max(training, default=None),
        "selected_model": selected, "benchmark": benchmark, "fallback_reason": fallback,
        "feature_names": list(RIDGE_FEATURES), "ridge_alpha": RIDGE_ALPHA, "fit": fit,
        "ridge_candidate_fit": ridge_fit if selected != "ridge" else None,
        "scores": scores, "folds": folds, "skill_benchmark_on_common_folds": paired_benchmark,
        "skill_benchmark_mae": paired_mae, "geographic_holdout": "unavailable",
        "drift_monitoring": "not_assessed",
        "audit": {**audit, "ignored_features": sorted(audit["ignored_features"]),
                  "source_ids": sorted(audit["source_ids"])},
    }
    return {"model_card": card, "annual": annual}


def _scopes(namespace):
    scopes = namespace.get("series_scope", {})
    if not isinstance(scopes, dict) or scopes.keys() - set(UNITS):
        raise ValueError("INVALID_FORECAST_SERIES_SCOPE")
    for scope in scopes.values():
        if (not isinstance(scope, dict) or set(scope) != set(SCOPE_FIELDS)
                or any(not isinstance(value, str) or not value.strip() for value in scope.values())):
            raise ValueError("INVALID_FORECAST_SERIES_SCOPE")
    return scopes


def run(context: Context) -> dict:
    """Return forecasts within one named geographic, facility and measurement basis per unit."""
    result_basis = basis(context)
    synthetic = context.snapshot["license_scope"] == "synthetic"
    try:
        # publication_cutoff in v1 is a local civil date. Newer inputs may carry a WIB timestamp.
        cutoff = min(_year_end(context.years.start - 1),
                     date.fromisoformat(context.snapshot["publication_cutoff"].split("T")[0]))
        namespace = context.inputs.get("forecast", {})
        if not isinstance(namespace, dict):
            raise ValueError("INVALID_FORECAST_INPUTS")
        scopes = None if synthetic else _scopes(namespace)
        sources = context.snapshot["source_records"]
        withheld = {row["source_id"] for row in sources if row["access"] == "restricted"}
        tables, audit = _history(namespace.get("history", []), context.geography_id,
                                 cutoff, scopes, withheld)
        series = {unit: _series(tables[unit], audit[unit], cutoff, context.years,
                                (scopes or {}).get(unit), observed=not synthetic) for unit in UNITS}
    except (KeyError, TypeError, ValueError, OverflowError, np.linalg.LinAlgError) as error:
        reason = str(error)
        return module_result(diagnostics={
            "status": "failed", "basis": result_basis,
            "reason": reason if reason.isupper() and reason.isidentifier() else "INVALID_FORECAST_HISTORY",
        })
    present = any(point["value"] is not None for item in series.values() for point in item["annual"].values())
    source_ids = ({row["source_id"] for row in sources
                   if row["access"] != "restricted" and row["evidence_class"] == "synthetic"} if synthetic
                  else set().union(*(item["source_ids"] for item in audit.values())))
    return module_result(diagnostics={
        "status": "illustrative" if present else "missing_input", "basis": result_basis,
        "reason": ("SYNTHETIC_INPUT" if synthetic else "OBSERVED_SERIES_PROJECTION")
        if present else "FORECAST_HISTORY_MISSING",
        "series": series,
        "gates": {"min_observations": MIN_OBSERVATIONS, "min_training_periods": MIN_TRAIN,
                  "min_folds": MIN_FOLDS, "min_skill": MIN_SKILL,
                  "target_coverage": TARGET_COVERAGE, "min_coverage": MIN_COVERAGE},
        "source_ids": sorted(source_ids),
    })
