"""Annual financial and economic cash lines and financing schedule."""

from collections import defaultdict
from dataclasses import asdict

from .allocations import FinanceInputError, number, product
from .returns import ONE, ZERO, difference, npv, total


def _year_values(values, year):
    if values is None:
        return None
    return number(values.get(str(year), values.get(year, 0)))


def _commercial(params, rows, legacy, legacy_factor, tariff, year, last, previous):
    if legacy:
        revenue = product(legacy_factor, params.get("baseline_annual_revenue_idr"))
        operating = product(legacy_factor, params.get("baseline_annual_opex_idr"))
    else:
        teu_tariff = tariff if tariff is not None else (
            params.get("tariff_teu_idr") if rows.throughput_teu != 0 else ZERO)
        bulk_tariff = params.get("tariff_bulk_idr") if rows.throughput_ton != 0 else ZERO
        revenue = total((product(rows.throughput_teu, teu_tariff), product(rows.throughput_ton, bulk_tariff)))
        operating = product(revenue, _share(params, "opex_share")) if revenue != 0 else ZERO
    # Legacy activity is already running at the start; its baseline accounts
    # lack a supported working-capital stock.
    wc = product(revenue, _share(params, "working_capital_share")) if not legacy and revenue != 0 else ZERO
    if year == last:
        wc = ZERO
    return revenue, operating, wc, difference(wc, previous)


def _share(params, key):
    rate = params.get(key)
    if rate is not None and not ZERO <= rate <= ONE:
        raise FinanceInputError("INVALID_FINANCE_INPUT", f"{key} must be in [0, 1]")
    return rate


def cashflows(alloc, tariff=None):
    params = alloc.params
    start, last = alloc.years.start, alloc.years.stop - 1
    schedule = alloc.schedule
    first_construction = min((entry["construction_start_year"] for entry in schedule.values()), default=None)
    first_operation = min((entry["operation_year"] for entry in schedule.values()), default=last + 1)
    growth = params.get("baseline_growth") if first_operation > start else ZERO
    if growth is not None and growth < -ONE:
        raise FinanceInputError("INVALID_FINANCE_INPUT", "baseline_growth cannot be below -1")
    public_mitigation = params.get("public_mitigation_idr", 0) if first_construction in alloc.years else ZERO
    tax_rate = _share(params, "income_tax_rate")
    prefix = "" if schedule else "baseline_"
    additional_benefits = params.finance.get(f"{prefix}economic_benefit_idr_by_year", {})
    external_costs = params.finance.get(f"{prefix}external_cost_idr_by_year", {})

    previous_wc = defaultdict(lambda: ZERO)
    program = {}
    by_phase = {}
    for year, allocations in alloc.rows.items():
        lines = {}
        for phase, volumes in allocations.items():
            legacy = phase is None and year < first_operation
            factor = ONE if year == start else None if growth is None else (ONE + growth) ** (year - start)
            revenue, operations, wc, wc_change = _commercial(
                params, volumes, legacy, factor, tariff, year, last, previous_wc[phase])
            previous_wc[phase] = wc
            capex = total((volumes.construction_capex_idr, volumes.replacement_idr))
            opex = total((operations, volumes.maintenance_idr))
            benefits = _cargo_benefit(params, volumes)
            # Year-specific addenda are explicit real resource flows, not fiscal transfers.
            additional = _year_values(additional_benefits, year) if phase is None else ZERO
            external = _year_values(external_costs, year) if phase is None else ZERO
            if phase is None and year == first_construction:
                external = total((external, public_mitigation))
            economic_benefits = total((benefits, volumes.residual_idr, additional))
            resource_operations = operations if legacy else _resource_operations(params, volumes)
            economic_costs = total((capex, resource_operations, volumes.maintenance_idr, external))
            lines[phase] = dict(asdict(volumes), revenue_idr=revenue, capex_idr=capex, opex_idr=opex,
                                operating_opex_idr=operations, working_capital_idr=wc,
                                working_capital_change_idr=wc_change,
                                taxable_income_idr=difference(difference(revenue, opex), volumes.depreciation_idr),
                                economic_benefits_idr=economic_benefits, economic_costs_idr=economic_costs,
                                external_cost_idr=external, logistics_benefits_idr=benefits,
                                economic_gross_cashflow_idr=difference(economic_benefits, economic_costs))
        _assign_tax(lines, tax_rate)
        for line in lines.values():
            available = difference(line["revenue_idr"], total((
                line["opex_idr"], line["tax_idr"], line["working_capital_change_idr"], line["replacement_idr"],
            )))
            line["unlevered_cfads_idr"] = available
            line["project_cashflow_idr"] = total((
                available, _negative(line["construction_capex_idr"]), line["residual_idr"],
            ))
        program[year] = {key: total(line[key] for line in lines.values()) for key in next(iter(lines.values()))}
        by_phase[year] = lines
    return program, by_phase


def _negative(value):
    return None if value is None else -value


def _resource_operations(params, volumes):
    share = _share(params, "opex_share")
    if share == ZERO:
        return ZERO
    reference = total(product(quantity, params.get(rate)) if quantity != 0 else ZERO
                      for quantity, rate in (
                          (volumes.throughput_teu, "opex_reference_teu_idr"),
                          (volumes.throughput_ton, "opex_reference_bulk_idr"),
                      ))
    return product(reference, share) if reference != ZERO else ZERO


def _cargo_benefit(params, volumes):
    return total(product(quantity, params.get(rate)) if quantity != 0 else ZERO for quantity, rate in (
        (volumes.throughput_teu, "logistics_benefit_teu_idr"),
        (volumes.throughput_ton, "logistics_benefit_bulk_idr"),
    ))


def _assign_tax(lines, rate):
    taxable = total(line["taxable_income_idr"] for line in lines.values())
    tax = _tax(taxable, rate)
    positives = [(phase, line["taxable_income_idr"]) for phase, line in lines.items()
                 if line["taxable_income_idr"] is not None and line["taxable_income_idr"] > 0]
    positive_total = total(income for _, income in positives)
    for line in lines.values():
        line["tax_idr"] = None if tax is None else ZERO
    if tax:
        allocated = ZERO
        for i, (phase, income) in enumerate(positives):
            share = tax - allocated if i == len(positives) - 1 else tax * income / positive_total
            lines[phase]["tax_idr"] = share
            allocated += share


def _tax(taxable, rate):
    return product(None if taxable is None else max(ZERO, taxable), rate)


def financing(alloc, annual, phases):
    params = alloc.params
    outstanding = {phase: ZERO for phase in alloc.schedule}
    draws = outstanding.copy()
    before = after = ZERO
    first_year = min((entry["construction_start_year"] for entry in alloc.schedule.values()), default=None)
    last_year = alloc.years.stop - 1
    commitment_schedule = params.finance.get("commitments_idr_by_year")
    commitment = params.get("committed_funding_idr") if first_year in alloc.years and commitment_schedule is None else ZERO
    debt_share = params.get("debt_share", 0) if alloc.schedule else ZERO
    if debt_share is not None and not ZERO <= debt_share <= ONE:
        raise FinanceInputError("INVALID_FINANCE_INPUT", "debt_share must be in [0, 1]")
    debt_rate = params.get("debt_rate") if debt_share else ZERO
    tenor = params.get("debt_tenor") if debt_share else ONE
    if (tenor is not None and (tenor < 1 or tenor != tenor.to_integral_value())
        or debt_rate is not None and debt_rate < ZERO):
        raise FinanceInputError("INVALID_FINANCE_INPUT", "Invalid debt tenor or interest rate")
    tax_rate = params.get("income_tax_rate") if debt_share else ZERO
    debt_known = not any(value is None for value in (debt_share, debt_rate, tenor))
    tranches = []

    for year, line in annual.items():
        funding = (_year_values(commitment_schedule, year) if commitment_schedule is not None and alloc.schedule
                   else commitment if year == first_year else ZERO)
        if funding is not None and funding < ZERO:
            raise FinanceInputError("INVALID_FINANCE_INPUT", "Negative committed funding")
        year_tranches = []
        if debt_known and debt_share:
            for phase, entry in alloc.schedule.items():
                construction = phases[year][phase]["construction_capex_idr"]
                if construction is None:
                    debt_known = False
                    break
                draw = construction * debt_share
                interest = outstanding[phase] * debt_rate
                draws[phase] += draw
                due = (draws[phase] / tenor if year >= entry["operation_year"] else ZERO)
                balance = outstanding[phase] + draw
                # Repay the terminal liability alongside recognizing terminal asset value.
                principal = balance if year == last_year else min(balance, due)
                outstanding[phase] = balance - principal
                if draw or principal or interest or balance:
                    year_tranches.append({
                        "tranche_id": f"debt/{phase}", "phase_id": phase, "year": year,
                        "draw_idr": draw, "interest_idr": interest, "principal_idr": principal,
                        "balance_idr": outstanding[phase],
                    })
        if debt_known:
            tranches.extend(year_tranches)
        tx = _debt_totals(year_tranches, debt_known)
        service = total((tx["principal_idr"], tx["interest_idr"]))
        shield = difference(line["tax_idr"], _tax(
            difference(line["taxable_income_idr"], tx["interest_idr"]), tax_rate)) if debt_share else ZERO
        if debt_share and tx["interest_idr"] == ZERO:
            shield = ZERO
        cfads = total((line["unlevered_cfads_idr"], shield))
        equity = total((line["project_cashflow_idr"], tx["draw_idr"], _negative(service), shield))
        before = total((before, line["project_cashflow_idr"]))
        after = total((after, equity, funding))
        line.update(
            cfads_idr=cfads, equity_cashflow_idr=equity,
            debt_draw_idr=tx["draw_idr"], debt_interest_idr=tx["interest_idr"],
            debt_principal_idr=tx["principal_idr"], debt_balance_idr=tx["balance_idr"],
            debt_service_idr=service, debt_tax_shield_idr=shield,
            committed_funding_idr=funding, cash_before_commitments_idr=before,
            cash_after_commitments_idr=after, funding_gap_idr=None if after is None else max(ZERO, -after),
            dscr=None if not service or cfads is None else cfads / service,
        )
    return tranches


def _debt_totals(tranches, known):
    return {key: total(row[key] for row in tranches) if known else None
            for key in ("draw_idr", "interest_idr", "principal_idr", "balance_idr")}



def tariff_switch(alloc, rate):
    """Find the first nonnegative FNPV along the piecewise-linear tariff curve."""
    if not alloc.schedule:
        return None, "NO_TEU_CASHFLOW"
    if rate is None:
        return None, "DISCOUNT_RATE_MISSING"
    if rate <= -ONE:
        return None, "INVALID_DISCOUNT_RATE"
    first_operation = min(phase["operation_year"] for phase in alloc.schedule.values())
    volumes = {
        year: total(row.throughput_teu for phase, row in lines.items()
                    if phase is not None or year >= first_operation)
        for year, lines in alloc.rows.items()
    }
    volume = total(volumes.values())
    if volume is None:
        return None, "TEU_INPUT_MISSING"
    if volume == ZERO:
        return None, "NO_TEU_CASHFLOW"

    base, _ = cashflows(alloc, ZERO)
    value = npv((row["project_cashflow_idr"] for row in base.values()), rate)
    if value is None:
        return None, "CASHFLOW_INPUT_MISSING"
    if value >= ZERO:
        return ZERO, None
    opex_share = _share(alloc.params, "opex_share")
    wc_share = _share(alloc.params, "working_capital_share")
    tax_rate = _share(alloc.params, "income_tax_rate")
    if any(item is None for item in (opex_share, wc_share, tax_rate)):
        return None, "CASHFLOW_INPUT_MISSING"

    # EBIT grows linearly with tariff. Tax introduces a kink at the tariff
    # that turns a loss into a profit in each year. The NPV slope only falls.
    kinks = defaultdict(lambda: ZERO)
    slope = previous_wc = ZERO
    for t, (year, line) in enumerate(base.items()):
        divisor = (ONE + rate) ** t
        wc = volumes[year] * wc_share if year != alloc.years.stop - 1 else ZERO
        margin = volumes[year] * (ONE - opex_share)
        slope += (margin - wc + previous_wc) / divisor
        previous_wc = wc
        if not margin or not tax_rate:
            continue
        taxable = line["taxable_income_idr"]
        tax_slope = margin * tax_rate / divisor
        if taxable >= ZERO:
            slope -= tax_slope
        else:
            kinks[-taxable / margin] += tax_slope

    lower = ZERO
    for upper, tax_slope in sorted(kinks.items()):
        if slope <= ZERO:
            return None, "NO_TARIFF_SWITCH"
        if value + (upper - lower) * slope >= ZERO:
            return lower - value / slope, None
        value += (upper - lower) * slope
        lower = upper
        slope -= tax_slope
    return (lower - value / slope, None) if slope > ZERO else (None, "NO_TARIFF_SWITCH")
