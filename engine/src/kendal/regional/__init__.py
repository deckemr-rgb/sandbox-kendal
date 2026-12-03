"""Annual regional and social comparisons for the synthetic Sandbox."""

from decimal import Decimal, DecimalException, localcontext

from kendal.contract import Context, decimal_text, metric, module_result

from .distribution import INDICATORS, Distribution
from .inputs import (
    BANDS, ZERO, Datum, Drivers, Evidence, derived, missing, nonnegative, same_basis, share,
    summed, unavailable,
)
from .type_i import TypeI, dot, inverse, vector, weighted


METHOD = "regional.v1"
BILLION = Decimal(10**9)
MONEY = (
    "regional_gross", "regional_net", "regional_direct", "regional_indirect",
    "regional_induced", "regional_ntb", "regional_wages", "regional_supply",
    "regional_leakage", "regional_displacement", "regional_public_alternative",
)
UNITS = dict.fromkeys(MONEY, "IDR") | {"construction_fte": "FTE-tahun", "operation_fte": "FTE"}


def _model(config):
    matrix_issue = None
    try:
        multiplier = inverse(config["matrix"])
    except KeyError:
        matrix_issue = missing("IO_MATRIX_MISSING")
    except (TypeError, ValueError, DecimalException):
        matrix_issue = missing("IO_MATRIX_INVALID")
    try:
        if matrix_issue:
            size = len(config["kendal_share"])
            multiplier = [[Decimal(i == j) for j in range(size)] for i in range(size)]
        return TypeI.from_config(config, multiplier), matrix_issue
    except (KeyError, TypeError, ValueError, AttributeError, DecimalException):
        return None, matrix_issue or missing("GEOGRAPHY_OR_SECTOR_MAPPING_INVALID")


def _scalar(config, evidence, key):
    if key not in config:
        return missing(f"{key.upper()}_MISSING")
    try:
        return evidence.datum(nonnegative(config[key]))
    except ValueError:
        return missing(f"{key.upper()}_INVALID")


def _local_purchase(cash, local):
    if cash.value == ZERO:
        return cash
    return unavailable(cash, local) or derived(cash.value * local.value, cash, local)


def _sector_effect(io, issue, model_trace, demands):
    trace = unavailable(*[amount for _, amount, _ in demands])
    if issue or trace:
        return issue or trace, None
    amounts = [(channel, amount.value, band) for channel, amount, band in demands]
    return derived(ZERO, model_trace, *[data for _, data, _ in demands]), io.impact(amounts)


def _aggregate(impact, branches, part=None, coefficients=None):
    if impact is None:
        return None
    return sum((dot(values, coefficients) if coefficients is not None else sum(values, ZERO)
                for index, partition in enumerate(impact) if part is None or index == part
                for band, values in partition.items() if band in branches), ZERO)


def _delta(project, baseline):
    return unavailable(project, baseline) or derived(project.value - baseline.value, project, baseline)


def _annual(driver, io, model_issue, model_trace, year, geographies, emit):
    config, public = driver.config, driver.public_alternative(year)
    evidence = driver.evidence
    actual, baseline = (driver.cash(side, year) for side in (0, 1))
    local_content, local_baseline = (
        evidence.assumption(s, "local_content", config.get("local_content"), converter=share)
        for s in driver.scenarios
    )
    main_capex = _local_purchase(actual["capex"], local_content)
    base_capex = _local_purchase(baseline["capex"], local_baseline)
    main_opex = _local_purchase(actual["opex"], local_content)
    displaced = driver.displacement(year, actual["revenue"], baseline["revenue"])
    displaced_total = summed(list(displaced.values()))

    effects = (
        [("capex", main_capex, None), ("revenue", actual["revenue"], "kendal")],
        [("capex", base_capex, None), ("revenue", baseline["revenue"], "kendal")],
        [("revenue", amount, band) for band, amount in displaced.items()],
        [("public", public, None)],
    )
    gross, minimum, diversion, alternative = (
        _sector_effect(io, model_issue, model_trace, demands) for demands in effects
    )
    impacts = gross, minimum, diversion, alternative

    def effect_values(branches, part=None, coefficients=None):
        return [derived(_aggregate(impact, branches, part, coefficients), trace)
                for trace, impact in impacts]

    def net_effect(branches, part=None, coefficients=None):
        main, reference, other, funds = effect_values(branches, part, coefficients)
        return _delta(main, summed([reference, other, funds]))

    def allocated(item, channel, branches):
        if item.value is None:
            return item
        if io is None:
            return missing("GEOGRAPHY_OR_SECTOR_MAPPING_INVALID")
        demand = weighted(io.mixes[channel], item.value)
        amount = sum((dot(demand, io.shares[band]) for band in branches), ZERO)
        return derived(amount, item, model_trace)

    def jobs(amount, coefficient):
        return unavailable(amount, coefficient) or derived(
            amount.value * coefficient.value / BILLION, amount, coefficient
        )

    def coefficients(key):
        if io is None:
            return model_issue
        try:
            return vector(config[key], len(io.multiplier))
        except KeyError:
            return missing(f"{key.upper()}_COEFFICIENTS_MISSING")
        except (TypeError, ValueError):
            return missing(f"{key.upper()}_COEFFICIENTS_INVALID")

    value_added, wages = coefficients("value_added"), coefficients("wages")
    if isinstance(value_added, tuple) and isinstance(wages, tuple) and any(
        wage > va for wage, va in zip(wages, value_added, strict=True)
    ):
        wages = missing("WAGES_EXCEED_VALUE_ADDED")
    construction_rate = _scalar(config, evidence, "fte_construction_per_billion")
    operation_rate = _scalar(config, evidence, "fte_operation_per_billion")
    capacity = _scalar(config, evidence, "local_recruitment_capacity")
    total_spend = summed([actual["capex"], actual["opex"]])
    eligible_spend = summed([main_capex, main_opex])
    excluded_spend = _delta(total_spend, eligible_spend)

    def procurement(branches):
        supply = summed([allocated(main_capex, "capex", branches),
                         allocated(main_opex, "opex", branches)])
        return summed([supply, excluded_spend]) if "outside_jateng" in branches else supply

    own_operation_change = _delta(actual["revenue"], baseline["revenue"])
    if own_operation_change.value is not None:
        hires = derived(max(ZERO, own_operation_change.value), own_operation_change)
        hires = jobs(hires, operation_rate)
        hires = unavailable(hires, capacity) or derived(min(hires.value, capacity.value), hires, capacity)
    else:
        hires = own_operation_change

    rows = []
    for geo, branches in geographies.items():
        g, _, d, p = effect_values(branches)
        supply = procurement(branches)
        if geo in (driver.context.geography_id, "33"):
            leakage = _delta(total_spend, supply)
        else:
            leakage = missing("LEAKAGE_BOUNDARY_UNAVAILABLE")
        capex_delta = _delta(allocated(main_capex, "capex", branches),
                             allocated(base_capex, "capex", branches))
        locally = own_operation_change if "kendal" in branches else model_trace
        loss = summed([amount for band, amount in displaced.items() if band in branches])
        if displaced_total.value is None:
            loss = displaced_total
        values = {
            "regional_gross": g,
            "regional_net": net_effect(branches),
            "regional_direct": net_effect(branches, 0),
            "regional_indirect": net_effect(branches, 1),
            "regional_induced": missing("HOUSEHOLD_CLOSURE_MISSING"),
            "regional_ntb": (value_added if isinstance(value_added, Datum)
                             else net_effect(branches, coefficients=value_added)),
            "regional_wages": (wages if isinstance(wages, Datum)
                               else net_effect(branches, coefficients=wages)),
            "regional_supply": supply,
            "regional_leakage": leakage,
            "regional_displacement": d,
            "regional_public_alternative": p,
            "construction_fte": jobs(capex_delta, construction_rate),
            "operation_fte": jobs(_delta(locally, loss), operation_rate),
        }
        rows.extend(emit(key, UNITS[key], data, geo) for key, data in values.items())
    rows.append(emit("local_hires", "FTE", hires))

    def text(value):
        return None if value is None else decimal_text(value)

    def value(data):
        return text(data.value)

    gross_sectors = None
    if gross[1] is not None:
        gross_sectors = [text(sum((row[i] for partition in gross[1] for row in partition.values()), ZERO))
                         for i in range(len(io.multiplier))]
    g, b, d, p = effect_values(BANDS)
    return rows, {
        "gross_output_by_sector": gross_sectors,
        "gross_output": value(g), "baseline_output": value(b), "displaced_output": value(d),
        "alternate_public_output": value(p), "net_output": value(net_effect(BANDS)),
        "gross_procurement_idr": value(total_spend), "io_eligible_procurement_idr": value(eligible_spend),
        "procurement_by_disjoint_geography": {
            geo: value(procurement(branches)) for geo, branches in geographies.items() if len(branches) == 1
        },
        "displaced_first_round_idr": value(displaced_total),
        "alternate_public_first_round_idr": value(public),
    }


def _run(context):
    config = context.inputs.get("regional", {})
    evidence = Evidence(context, config)
    geographies = {
        context.geography_id: ("kendal",),
        "33-rest": ("rest_jateng",),
        "outside-33": ("outside_jateng",),
        "33": BANDS[:2],
        "ID": BANDS,
    }
    blocked = (missing("NON_SYNTHETIC_EVIDENCE_UNSUPPORTED") if not evidence.allowed else
               missing("COMPARISON_BASIS_MISMATCH") if not same_basis(context) else
               missing("EVIDENCE_WITHHELD") if not evidence.check(evidence.model_ids) else None)
    if blocked is None:
        driver = Drivers(context, config, evidence)
        io, model_issue = _model(config)
        model_trace = evidence.datum(ZERO)
        distribution = Distribution(config, evidence, context.years, geographies,
                                    context.scenario["scenario_version_id"], context.baseline["scenario_version_id"])

    metrics, reconciliation = [], {}
    for year in context.years:
        def emit(key, unit, data, geo=None, group=None):
            return metric(context, key, data.value, unit, METHOD, year=year, geography_id=geo,
                          beneficiary_group_id=group, reason_codes=data.reasons,
                          source_ids=data.sources, assumption_ids=data.assumptions)

        if blocked is not None:
            metrics.extend(emit(key, unit, blocked, geo) for geo in geographies for key, unit in UNITS.items())
            metrics.append(emit("local_hires", "FTE", blocked))
            metrics.extend(emit(key, unit, blocked) for key, (unit, _) in INDICATORS.items())
        else:
            rows, reconciliation[str(year)] = _annual(
                driver, io, model_issue, model_trace, year, geographies, emit
            )
            metrics.extend(rows)
            metrics.extend(distribution.at(year, emit))

    reasons = sorted({reason for row in metrics if row["value"] is None for reason in row["reason_codes"]})
    return module_result(metrics, {
        "status": ("missing_input" if all(row["value"] is None for row in metrics) else
                   "partial" if reasons else "illustrative"),
        "geography_membership": {geo: list(branches) for geo, branches in geographies.items()},
        "reconciliation": reconciliation,
        "missing_evidence": reasons,
    })


def run(context: Context) -> dict:
    """Return annual v1 MetricPoints, reconciliation and no duplicate activity ledger."""
    with localcontext() as precision:
        precision.prec = 42
        return _run(context)
