"""SB-12 valuation of dated, already assembled cash flows."""

from collections.abc import Mapping, Sequence
from decimal import Decimal, InvalidOperation, localcontext

from kendal.contract import decimal_text

from .returns import HUNDRED, ONE, ZERO, difference, irr, npv, total


class ProjectCostInputError(ValueError):
    """Reason-coded input error that excludes private source values and paths."""

    def __init__(self, reason: str, subject: str):
        self.reason = reason
        self.subject = subject
        super().__init__(f"{reason}: {subject}")


def number(value, subject):
    if value is None:
        return None
    try:
        parsed = Decimal(str(value))
    except (InvalidOperation, ValueError):
        raise ProjectCostInputError("INVALID_NUMBER", subject) from None
    if not parsed.is_finite():
        raise ProjectCostInputError("INVALID_NUMBER", subject)
    return parsed


def serialized(value):
    if isinstance(value, Decimal):
        return decimal_text(value)
    if isinstance(value, Mapping):
        return {key: serialized(item) for key, item in value.items()}
    if isinstance(value, (tuple, list)):
        return [serialized(item) for item in value]
    return value


def measure(value, unit, basis, *, status=None, reason=None, evidence=(), **details):
    return {
        "value": value, "unit": unit, "basis": basis,
        "status": status or ("recalculated" if value is not None else "missing_input"),
        "reason_codes": [reason] if reason else [], "evidence": list(evidence), **details,
    }


def return_measure(flows, basis):
    result = irr(tuple(flows))
    status = None if result.reason in (None, "CASHFLOW_MISSING") else "not_applicable"
    return measure(result.value, "%", basis, status=status, reason=result.reason, roots_percent=result.roots)


def _npv_measure(flows, rate, basis):
    return measure(npv(flows, rate), "IDR", basis,
                   reason="DISCOUNT_RATE_MISSING" if rate is None else
                   "CASHFLOW_MISSING" if any(v is None for v in flows) else None)


def _rate(value, name):
    rate = number(value, name)
    if rate is not None and rate <= -ONE:
        raise ProjectCostInputError("INVALID_DISCOUNT_RATE", name)
    return rate


def _validated_years(rows, base_year):
    if type(base_year) is not int or not rows or any(not isinstance(row, Mapping) for row in rows):
        raise ProjectCostInputError("INVALID_CALENDAR", "annual")
    years = tuple(row.get("year") for row in rows)
    if any(type(year) is not int for year in years) or years != tuple(range(base_year, base_year + len(years))):
        raise ProjectCostInputError("INVALID_CALENDAR", "annual")
    return years


def _commitments(years, values):
    if values is None:
        return (None,) * len(years)
    if not isinstance(values, Mapping) or any(type(year) is not int or year not in years for year in values):
        raise ProjectCostInputError("INVALID_DISBURSEMENT_YEAR", "commitments_by_year")
    funding = tuple(number(values.get(year, ZERO), "commitments_by_year") for year in years)
    if any(amount is None or amount < ZERO for amount in funding):
        raise ProjectCostInputError("INVALID_DISBURSEMENT_AMOUNT", "commitments_by_year")
    return funding


def _funding(annual, project, funding):
    known_funding = all(value is not None for value in funding)
    balance = ZERO
    gap = ZERO
    for row, cash, draw in zip(annual, project, funding):
        balance = total((balance, cash, draw))
        row.update(committed_funding_idr=draw, cash_after_commitments_idr=balance,
                   funding_gap_idr=None if balance is None else max(ZERO, -balance))
        if balance is not None:
            gap = max(gap, -balance)
    gap_year = next((r["year"] for r in annual if r["funding_gap_idr"] == gap), None) if gap else None
    reason = None if balance is not None else "CASHFLOW_MISSING" if known_funding else "DISBURSEMENT_SCHEDULE_MISSING"
    return {
        "funding_cumulative": measure(total(funding), "IDR", "nominal", reason=None if known_funding else
                                      "DISBURSEMENT_SCHEDULE_MISSING"),
        "funding_gap": measure(gap if balance is not None else None, "IDR", "nominal", reason=reason),
        "funding_gap_year": measure(Decimal(gap_year) if balance is not None and gap_year is not None else None,
                                    "tahun", "calendar", reason=reason or ("NO_FUNDING_GAP" if not gap else None),
                                    status="not_applicable" if balance is not None and not gap else None),
    }


def _coverage(annual, epsilon):
    if epsilon is None or epsilon < ZERO:
        raise ProjectCostInputError("INVALID_DEBT_SERVICE_EPSILON", "annual")
    ratios = []
    complete = True
    for row in annual:
        service = row["debt_service_idr"]
        cfads = row["cfads_idr"]
        if service is not None and service < ZERO:
            raise ProjectCostInputError("NEGATIVE_DEBT_SERVICE", "annual")
        is_due = service is not None and service > epsilon
        complete &= service is not None and (not is_due or cfads is not None)
        row["dscr"] = cfads / service if is_due and cfads is not None else None
        if row["dscr"] is not None:
            ratios.append(row["dscr"])
    if not complete:
        return measure(None, "x", "ratio", reason="CFADS_OR_DEBT_SERVICE_MISSING")
    return measure(min(ratios), "x", "ratio") if ratios else measure(
        None, "x", "ratio", status="not_applicable", reason="NO_DEBT_SERVICE")


def value_finance_series(
    rows: Sequence[Mapping], *, base_year: int, wacc, equity_rate=None, public_rate=None,
    economic_rate=None, commitments_by_year: Mapping[int, object] | None = None,
) -> dict:
    """Value annual nominal project/equity/public IDR and real incremental economic IDR.

    Rate inputs are fractions. Commitments are a complete calendar of incremental cash
    available to fund FCFF deficits, with omitted years set to zero. None is unknown.
    """
    with localcontext() as arithmetic:
        arithmetic.prec = 28
        return serialized(_value_series(rows, base_year, wacc, equity_rate, public_rate,
                                        economic_rate, commitments_by_year))


def _value_series(rows, base_year, wacc, equity_rate, public_rate, economic_rate, commitments_by_year,
                  *, debt_service_epsilon=ZERO):
    years = _validated_years(rows, base_year)
    fields = ("project_idr", "equity_idr", "public_idr", "cfads_idr", "debt_service_idr",
              "economic_cost_idr", "economic_benefit_idr")
    annual = [{"year": year, **{field: number(row.get(field), field) for field in fields}}
              for year, row in zip(years, rows)]
    series = {key: tuple(row[key] for row in annual) for key in fields}
    project, equity, public = (series[key] for key in fields[:3])
    cost, benefit = (series[key] for key in fields[-2:])
    economic = tuple(difference(b, c) for b, c in zip(benefit, cost))
    economic_rate = _rate(economic_rate, "economic_rate")
    pv_cost = npv(cost, economic_rate)
    pv_benefit = npv(benefit, economic_rate)
    bcr = pv_benefit / pv_cost if pv_cost is not None and pv_cost > ZERO and pv_benefit is not None else None
    cost_absent = pv_cost is not None and pv_cost <= ZERO
    metrics = {
        "fnpv": _npv_measure(project, _rate(wacc, "wacc"), "nominal"),
        "firr": return_measure(project, "nominal"),
        "equity_npv": _npv_measure(equity, _rate(equity_rate, "equity_rate"), "nominal"),
        "equity_irr": return_measure(equity, "nominal"),
        "public_npv": _npv_measure(public, _rate(public_rate, "public_rate"), "nominal"),
        "enpv": _npv_measure(economic, economic_rate, "real"),
        "eirr": return_measure(economic, "real"),
        "bcr": measure(bcr, "x", "real", status="not_applicable" if cost_absent else None,
                       reason="NO_POSITIVE_ECONOMIC_COST" if cost_absent else
                       "DISCOUNT_RATE_MISSING" if economic_rate is None else "CASHFLOW_MISSING" if bcr is None else None),
        "dscr": _coverage(annual, debt_service_epsilon),
    }
    metrics.update(_funding(annual, project, _commitments(years, commitments_by_year)))
    return {"metrics": metrics, "annual": annual}
