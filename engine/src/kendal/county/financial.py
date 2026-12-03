"""Unlevered financial returns, dated funding and local sensitivity tests."""

from decimal import Decimal
from itertools import accumulate

from kendal.finance.returns import ONE, ZERO, irr, npv

from .projection import (NIL, Point, add, annual_projection, blank, input_points,
                         source_ids, subtract)


def variant(scenario, *, delay=0, **overrides):
    return {
        **scenario,
        "operation_year": scenario["operation_year"] + delay,
        "inputs": {**scenario["inputs"], **overrides},
    }


def valuation(baseline_rows, option_rows, scenario):
    flows = [subtract(row["cashflow"], baseline_rows[year]["cashflow"])
             for year, row in option_rows.items()]
    return flows, financial_npv(flows, scenario)


def financial_npv(flows, scenario):
    rate = input_points(scenario)["discount_rate"]
    cash = npv([point.value for point in flows], rate.value)
    if cash is None:
        return add(rate if rate.value is None else NIL, *flows)
    offset = scenario["start_year"] - scenario["real_base_year"]
    return Point(cash / (ONE + rate.value) ** offset)


def financing(scenario, rows):
    """Assess the option's own treasury, on equal annual time steps and zero opening cash."""
    start, end = scenario["start_year"], scenario["end_year"]
    commitment = input_points(scenario)["committed_idr"]
    receipt_year = scenario["inputs"]["funding_year"]
    applied = receipt_year is not None and receipt_year <= end
    undated = receipt_year is None and commitment.value != ZERO
    if undated:
        commitment = add(commitment, blank("FUNDING_YEAR_MISSING"))
    dates = ([receipt_year] if applied and receipt_year < start else []) + list(rows)
    gross = net = NIL
    ledger = []
    for year in dates:
        cash = rows[year]["cashflow"] if year in rows else NIL
        source = commitment if undated or year == receipt_year else NIL
        gross = add(gross, cash)
        net = add(net, cash, source)
        ledger.append({"year": year, "cashflow": cash, "committed": source,
                       "balance_before_funding": gross, "balance_after_funding": net})
    peak, _ = deficit(ledger, "balance_before_funding")
    gap, gap_year = deficit(ledger, "balance_after_funding")
    return peak, gap, gap_year, ledger


def deficit(ledger, key):
    incomplete = [row[key] for row in ledger if row[key].value is None]
    if incomplete:
        point = add(*incomplete)
        return point, point
    first_minimum = min(ledger, key=lambda row: row[key].value)
    amount = max(ZERO, -first_minimum[key].value)
    return Point(amount), Point(Decimal(first_minimum["year"])) if amount else blank("NO_FUNDING_GAP")


def confirmed_deficit(ledger):
    known = [(row["year"], -row["balance_after_funding"].value) for row in ledger
             if row["balance_after_funding"].value is not None and row["balance_after_funding"].value < ZERO]
    if not known:
        return {}
    return {"funding_gap_known_min": Point(max(amount for _, amount in known)),
            "funding_first_known_deficit_year": Point(Decimal(known[0][0]))}


def summarize(baseline, before, scenario, after):
    flows, fnpv = valuation(before, after, scenario)
    irr_result = irr([point.value for point in flows])
    firr = Point(irr_result.value) if irr_result.value is not None else blank(irr_result.reason)
    peak, gap, gap_year, ledger = financing(scenario, after)
    case_sources = source_ids(scenario)
    all_sources = source_ids(baseline, scenario)
    summary = {
        "fnpv": fnpv.json(all_sources, illustrative="county-synthetic-v1" in all_sources),
        "firr": firr.json(all_sources, illustrative="county-synthetic-v1" in all_sources,
                         unavailable="missing_input" if irr_result.reason == "CASHFLOW_MISSING"
                         else "not_applicable"),
        "funding_peak": peak.json(case_sources, illustrative="county-synthetic-v1" in case_sources),
        "funding_gap": gap.json(case_sources, illustrative="county-synthetic-v1" in case_sources),
        "funding_gap_year": gap_year.json(case_sources, illustrative="county-synthetic-v1" in case_sources,
                                         unavailable="not_applicable" if gap.value == ZERO
                                         else "missing_input"),
    }
    return summary, ledger


def sensitivity(baseline, before, scenario):
    inputs = input_points(scenario)
    capex = inputs["capex_idr"].value
    demand = inputs["demand_multiplier"].value
    shocks = (
        ("capex", "CAPEX +25%", variant(scenario, capex_idr=capex * Decimal("1.25")
                                       if capex is not None else None)),
        ("delay", "Operasi mundur 1 tahun", variant(scenario, delay=1)),
        ("demand", "Pengali permintaan turun 25%", variant(scenario, demand_multiplier=demand * Decimal("0.75")
                                                         if demand is not None else None)),
    )
    return [
        {"factor": factor, "label": label,
         "summary": summarize(baseline, before, option, annual_projection(option))[0]}
        for factor, label, option in shocks
    ]


def _linear_switch(valuation_at, maximum, current):
    if current is None:
        return blank("SWITCH_INPUT_MISSING")
    zero = valuation_at(ZERO)
    one = valuation_at(ONE)
    if zero.value is None or one.value is None:
        return blank("VALUATION_INPUT_MISSING")
    slope = one.value - zero.value
    if not slope:
        return blank("FLAT_NPV_RESPONSE")
    threshold = -zero.value / slope
    if not ZERO <= threshold <= maximum:
        return blank("NO_BREAK_EVEN_WITHIN_INPUT_RANGE")
    return Point(threshold)


def _delay_switch(valuation_at, scenario, current):
    if current.value is None:
        return blank("VALUATION_INPUT_MISSING")
    if current.value < ZERO:
        return blank("BASE_NPV_ALREADY_NEGATIVE")
    max_delay = max(0, scenario["end_year"] - scenario["operation_year"] + 1)
    for delay in range(1, max_delay + 1):
        tested = valuation_at(delay=delay)
        if tested.value is None:
            return blank("VALUATION_INPUT_MISSING")
        if tested.value < ZERO:
            return Point(Decimal(delay))
    return blank("NO_NEGATIVE_NPV_IN_TESTED_CALENDAR")


def _funding_switch(scenario, rows):
    first = scenario["inputs"]["funding_year"]
    if first is None:
        return blank("FUNDING_YEAR_MISSING")
    cash = [row["cashflow"].value for row in rows.values()]
    if any(value is None for value in cash):
        return blank("CASHFLOW_MISSING")
    balances = dict(zip(rows, accumulate(cash)))
    if any(balance < ZERO for year, balance in balances.items() if year < first):
        return blank("RECEIPT_TOO_LATE_TO_CLOSE_GAP")
    return Point(max(ZERO, -min((balance for year, balance in balances.items() if year >= first),
                                default=ZERO)))


def switches(baseline, before, scenario, after):
    inputs = input_points(scenario)
    _, fnpv = valuation(before, after, scenario)

    def test(**shocks):
        option = variant(scenario, **shocks)
        return valuation(before, annual_projection(option), option)[1]

    results = (
        ("capex", "IDR", "npv_zero", _linear_switch(
            lambda capex: test(capex_idr=capex), Decimal("1e15"), inputs["capex_idr"].value)),
        ("delay", "tahun", "first_negative_npv", _delay_switch(test, scenario, fnpv)),
        ("demand", "pengali", "npv_zero", _linear_switch(
            lambda demand: test(demand_multiplier=demand), Decimal(3), inputs["demand_multiplier"].value)),
        ("funding", "IDR", "gap_zero_on_input_receipt_year", _funding_switch(scenario, after)),
    )
    output = []
    for factor, unit, target, threshold in results:
        sources = source_ids(scenario) if factor == "funding" else source_ids(baseline, scenario)
        missing = any(reason.endswith("_MISSING") for reason in threshold.reasons)
        output.append({"factor": factor, "unit": unit, "criterion": target, "threshold": threshold.json(
            sources, illustrative="county-synthetic-v1" in sources,
            unavailable="missing_input" if missing else "not_applicable")})
    return output
