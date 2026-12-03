"""Input validation and Gaussian-copula sampling for bounded scenario parameters."""

from decimal import Decimal
from math import erf, sqrt

import numpy as np

from kendal.contract import decimal_text

MAX_DRAWS = 4096
PSD_TOLERANCE = 1e-10
QUANTILES = (("q10", Decimal("0.1")), ("q50", Decimal("0.5")), ("q90", Decimal("0.9")))


def _number(value):
    if isinstance(value, bool):
        raise ValueError("Expected a finite number")
    result = float(value)
    if not np.isfinite(result):
        raise ValueError("Expected a finite number")
    return result


def _marginal(config, bound):
    kind = config["kind"]
    lower, upper = _number(config["lower"]), _number(config["upper"])
    if not bound.lower <= Decimal(str(lower)) < Decimal(str(upper)) <= bound.upper:
        raise ValueError("Distribution bounds must fit inside the scenario bounds")
    if bound.integral != (kind == "discrete_uniform"):
        raise ValueError("Delay requires discrete_uniform and other parameters are continuous")
    if kind == "discrete_uniform":
        if not (lower.is_integer() and upper.is_integer()):
            raise ValueError("Discrete distribution requires whole-number bounds")
        return kind, lower, upper, None
    if kind == "uniform":
        return kind, lower, upper, None
    if kind == "triangular":
        mode = _number(config["mode"])
        if not lower <= mode <= upper:
            raise ValueError("Triangular mode must be within its bounds")
        return kind, lower, upper, mode
    raise ValueError("Unknown distribution kind")


def _read_spec(config, bounds):
    specs = config["distributions"]
    if not isinstance(specs, dict) or not specs or set(specs) - bounds.keys():
        raise ValueError("Each distribution requires a usable factor with scenario bounds")
    order = config.get("correlation_order")
    if not isinstance(order, list) or len(order) != len(specs) or set(order) != set(specs):
        raise ValueError("correlation_order must list each modeled factor once")
    draws = config.get("draws")
    if type(draws) is not int or not 2 <= draws <= MAX_DRAWS:
        raise ValueError(f"draws must be an integer between 2 and {MAX_DRAWS}")
    marginals = [_marginal(specs[name], bounds[name]) for name in order]
    matrix = np.array([[_number(value) for value in row] for row in config["correlation"]])
    if (matrix.shape != (len(order), len(order))
            or not np.allclose(matrix, matrix.T, rtol=0, atol=PSD_TOLERANCE)
            or not np.allclose(matrix.diagonal(), 1, rtol=0, atol=PSD_TOLERANCE)
            or np.any(np.abs(matrix) > 1)):
        raise ValueError("Correlation must be square, symmetric, bounded and have unit diagonal")
    eigenvalues, eigenvectors = np.linalg.eigh(matrix)
    if eigenvalues.min() < -PSD_TOLERANCE:
        raise ValueError("Correlation must be positive semidefinite")
    transform = eigenvectors * np.sqrt(np.maximum(eigenvalues, 0))
    return draws, order, marginals, matrix, transform


def _inverse_cdf(p, marginal):
    kind, lower, upper, mode = marginal
    span = upper - lower
    if kind == "discrete_uniform":
        return min(int(upper), int(lower) + int(p * (span + 1)))
    if kind == "uniform":
        return lower + p * span
    if p < (mode - lower) / span:
        return lower + sqrt(p * span * (mode - lower))
    return upper - sqrt((1 - p) * span * (upper - mode))


def _quantiles(values):
    if not values:
        return None
    values = sorted(values)
    quantiles = {"kind": "parameter"}
    for label, quantile in QUANTILES:
        index = (len(values) - 1) * quantile
        lower = int(index)
        upper = min(lower + 1, len(values) - 1)
        quantiles[label] = decimal_text(values[lower] + (index - lower) * (values[upper] - values[lower]))
    return quantiles


def _correlation(sample):
    centered = sample - sample.mean(axis=0)
    norms = np.sqrt((centered ** 2).sum(axis=0))
    return [[None if left == 0 or right == 0 else float(np.clip(
        (centered[:, i] @ centered[:, j]) / (left * right), -1, 1
    )) for j, right in enumerate(norms)] for i, left in enumerate(norms)]


def simulate(config, bounds, seed, evaluate, outcomes):
    diagnostics = {"seed": seed, "validated_projection_horizon_years": None}
    if config.get("distributions") is None:
        return dict(diagnostics, status="missing_input", reason_codes=["DISTRIBUTIONS_MISSING"])
    try:
        draws, order, marginals, matrix, transform = _read_spec(config, bounds)
    except (KeyError, TypeError, ValueError, OverflowError, np.linalg.LinAlgError) as error:
        return dict(diagnostics, status="failed", reason_codes=["INVALID_SAMPLING_SPEC"],
                    detail=str(error))
    rng = np.random.default_rng(seed)
    latent = rng.standard_normal((draws, len(order))) @ transform.T
    sample = [[_inverse_cdf((1 + erf(float(z) / sqrt(2))) / 2, marginal)
               for z, marginal in zip(vector, marginals)] for vector in latent]
    results = [evaluate({name: Decimal(str(value)) for name, value in zip(order, vector)})
               for vector in sample]
    summaries = {}
    for name, event in outcomes.items():
        values = [result[name] for result in results if result[name] is not None]
        half = [result[name] for result in results[:draws // 2] if result[name] is not None]
        complete = len(values) == draws
        interval, half_interval = _quantiles(values), _quantiles(half)
        summaries[name] = {
            "status": "illustrative" if complete else "partial" if values else "missing_input",
            "valid_draws": len(values), "missing_draws": draws - len(values),
            "interval": interval, "half_sample_interval": half_interval,
            "full_minus_half": ({
                label: decimal_text(Decimal(interval[label]) - Decimal(half_interval[label]))
                for label, _ in QUANTILES
            } if interval and half_interval else None),
            "event_probability": (decimal_text(Decimal(sum(map(event, values))) / draws)
                                  if complete else None),
            "reason_codes": [] if complete else ["OUTCOME_INCOMPLETE_ACROSS_DRAWS"],
        }
    complete = all(summary["valid_draws"] == draws for summary in summaries.values())
    status = ("illustrative" if complete else "partial"
              if any(summary["valid_draws"] for summary in summaries.values()) else "missing_input")
    return dict(
        diagnostics, status=status, method="gaussian_copula_bounded_marginals", draws=draws,
        reason_codes=[] if complete else ["OUTCOME_INCOMPLETE_ACROSS_DRAWS"],
        correlation_order=order, target_latent_correlation=matrix.tolist(),
        latent_sampled_correlation=_correlation(latent), sampled_correlation=_correlation(np.array(sample)),
        distributions={name: config["distributions"][name] for name in order},
        fixed_factors=[name for name in bounds if name not in order],
        quantile_method="linear interpolation over sorted draws; valid draws only",
        outcomes=summaries,
    )
