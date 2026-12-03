"""Annual structural accounting for the generic county scenario contract."""

from dataclasses import dataclass
from decimal import Decimal, ROUND_DOWN

from kendal.contract import decimal_text
from kendal.finance.allocations import number, product
from kendal.finance.returns import ONE, ZERO, difference, total


MISSING_INDICATORS = {
    "beneficiary_profile": "CONSENT_AND_SAFE_BENEFICIARY_AGGREGATES_REQUIRED",
    "water": "SITE_WATER_BALANCE_AND_DISCHARGE_EVIDENCE_REQUIRED",
    "flood": "HAZARD_INUNDATION_AND_POPULATION_OVERLAY_REQUIRED",
    "habitat": "HABITAT_BASELINE_AND_FOOTPRINT_OVERLAY_REQUIRED",
    "induced_va": "VALIDATED_HOUSEHOLD_CLOSURE_REQUIRED",
}
STOCKS = ("operation_fte", "land", "beneficiary_profile", "water", "flood", "habitat")
PROXY_METRICS = ("construction_fte_years", "operation_fte", "local_procurement", "supplier_va")
SITE_METRICS = ("direct_va", "emissions", "land")
RANGE_METRICS = ("revenue", "cashflow", "direct_va", "net_va", "emissions", "local_procurement",
                 "supplier_va", "leakage", *MISSING_INDICATORS)
OUTPUT_QUANTUM = Decimal("1e-40")
SPLIT_QUANTUM = Decimal("1e-12")


@dataclass(frozen=True)
class Point:
    value: Decimal | None
    reasons: tuple[str, ...] = ()

    def json(self, sources=(), *, illustrative=False, unavailable="missing_input"):
        if self.value is None:
            return {"value": None, "status": unavailable, "reason_codes": list(self.reasons),
                    "source_ids": list(sources)}
        return {
            "value": decimal_text(bounded(self.value)),
            "status": "illustrative" if illustrative else "computed",
            "reason_codes": list(self.reasons),
            "source_ids": list(sources),
        }


def bounded(quantity):
    return quantity.quantize(OUTPUT_QUANTUM) if quantity.as_tuple().exponent < -40 else quantity


def blank(reason):
    return Point(None, (reason,))


def add(*points):
    return Point(total(p.value for p in points), reasons(points))


def subtract(left, right):
    return Point(difference(left.value, right.value), reasons((left, right)))


def times(*points):
    quantity = product(*(p.value for p in points))
    if quantity is None:
        return Point(None, reasons(points))
    return Point(bounded(quantity))


def reasons(points):
    return tuple(sorted({reason for p in points for reason in p.reasons}))


def source_ids(*scenarios):
    return tuple(sorted({source for s in scenarios for source in s["source_ids"]}))


def with_sources(points, sources, *, illustrative=False):
    illustrative |= "county-synthetic-v1" in sources
    return {key: point.json(sources, illustrative=illustrative) for key, point in points.items()}


NIL = Point(ZERO)
UNITY = Point(ONE)


def input_points(scenario):
    return {
        key: Point(bounded(number(raw))) if raw is not None else blank(f"{key.upper()}_MISSING")
        for key, raw in scenario["inputs"].items() if key != "funding_year"
    }


def operation_end(scenario):
    return min(scenario["operation_year"] + scenario["life_years"] - 1, scenario["end_year"])


def annual_projection(scenario):
    start = scenario["start_year"]
    operation = scenario["operation_year"]
    last = operation_end(scenario)
    inputs = input_points(scenario)
    alternative_start = scenario["inputs"].get("public_alternative_start_year") or operation
    alternative_end = scenario["inputs"].get("public_alternative_end_year") or last
    construction_years = max(1, operation - start)
    construction = inputs["construction_fte_years"]
    tranche = construction
    if construction.value is not None:
        quantum = min(SPLIT_QUANTUM, Decimal(1).scaleb(construction.value.as_tuple().exponent))
        tranche = Point((construction.value / construction_years).quantize(quantum, rounding=ROUND_DOWN))

    demand = inputs["demand_multiplier"]
    revenue = times(inputs["revenue_idr"], demand)
    direct = times(inputs["direct_va_idr"], demand)
    procurement = times(inputs["procurement_idr"], demand)
    local = times(procurement, inputs["local_share"])
    leakage = subtract(procurement, local)
    supplier = times(local, inputs["supplier_va_share"])
    emissions = times(inputs["activity_units"], demand, inputs["emission_factor"],
                      subtract(UNITY, inputs["mitigation_share"]))
    permanent = {key: blank(reason) for key, reason in MISSING_INDICATORS.items()}
    rows = {}
    for year in range(start, scenario["end_year"] + 1):
        active = operation <= year <= last
        capex = inputs["capex_idr"] if year == start else NIL
        opex = inputs["opex_idr"] if active else NIL
        mitigation_cost = inputs["mitigation_cost_idr"] if active else NIL
        sales = revenue if active else NIL
        elapsed = year - start
        jobs = (
            tranche if elapsed < construction_years - 1 else
            subtract(construction, times(tranche, Point(Decimal(construction_years - 1))))
            if elapsed == construction_years - 1 else NIL
        )
        # The public alternative is a separately stated use of funds in each counterfactual.
        alternative_active = alternative_start <= year <= alternative_end
        public_alternative = inputs["public_alternative_va_idr"] if alternative_active else NIL
        direct_va = direct if active else NIL
        supplier_va = supplier if active else NIL
        rows[year] = {
            "capex": capex,
            "opex": opex,
            "revenue": sales,
            "cashflow": subtract(sales, add(capex, opex, mitigation_cost)),
            "construction_fte_years": jobs,
            "operation_fte": inputs["operation_fte"] if active else NIL,
            "direct_va": direct_va,
            "net_va": add(direct_va, supplier_va, public_alternative),
            "public_alternative_va": public_alternative,
            "emissions": emissions if active else NIL,
            "land": inputs["land_ha"] if year <= last else NIL,
            "local_procurement": local if active else NIL,
            "supplier_va": supplier_va,
            "leakage": leakage if active else NIL,
            **permanent,
        }
    return rows


def delta_projection(before, after):
    return {year: {key: subtract(point, before[year][key]) for key, point in row.items()}
            for year, row in after.items()}


def operation_windows(scenario, deltas, sources):
    windows = []
    first = scenario["operation_year"]
    for length in (5, 10, 20, 30):
        last = min(operation_end(scenario), first + length - 1)
        years = range(first, last + 1)
        points = {}
        for key in next(iter(deltas.values())):
            if not years:
                points[key] = blank("NO_OPERATION_IN_CALENDAR")
            elif key in STOCKS:
                points[key] = deltas[last][key]
            else:
                points[key] = add(*(deltas[year][key] for year in years))
        windows.append({
            "years": length, "from_year": first, "through_year": last if years else None,
            "covered_years": len(years), "values": with_sources(points, sources),
        })
    return windows
