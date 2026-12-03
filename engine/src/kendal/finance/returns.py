"""Decimal valuation of evenly spaced annual flows (year zero undiscounted)."""

from dataclasses import dataclass
from decimal import Decimal, localcontext


ZERO = Decimal(0)
ONE = Decimal(1)
HUNDRED = Decimal(100)
PROFILE_RATES = tuple(Decimal(rate) / HUNDRED
                      for rate in (-75, -50, -25, 0, 5, 10, 15, 20, 30, 50, 100))


def total(values):
    amount = ZERO
    for value in values:
        if value is None:
            return None
        amount += value
    return amount


def difference(left, right):
    return None if left is None or right is None else left - right


def npv(flows, rate):
    if rate is None or rate <= -ONE:
        return None
    return total(None if flow is None else flow / (ONE + rate) ** t
                 for t, flow in enumerate(flows))


@dataclass(frozen=True)
class Irr:
    roots: tuple[Decimal, ...] = ()
    reason: str | None = None

    @property
    def value(self):
        return self.roots[0] if self.reason is None else None


def irr(flows):
    if any(flow is None for flow in flows):
        return Irr(reason="CASHFLOW_MISSING")
    if not any(flows):
        return Irr(reason="IRR_INDETERMINATE")
    with localcontext() as arithmetic:
        arithmetic.prec = 55
        discounts = _positive_roots(flows)
        roots = tuple(sorted((ONE / x - ONE) * HUNDRED for x in discounts))
    if not roots:
        return Irr(reason="IRR_NO_ROOT")
    return Irr(tuple(+root for root in roots), "IRR_NON_UNIQUE" if len(roots) > 1 else None)


def _positive_roots(coefficients):
    # Discount-factor polynomial. Factors of x are roots at infinite IRR.
    coefficients = tuple(coefficients)
    start = next((i for i, c in enumerate(coefficients) if c), len(coefficients))
    stop = next((i for i in range(len(coefficients), start, -1) if coefficients[i - 1]), start)
    coefficients = coefficients[start:stop]
    signs = [c > 0 for c in coefficients if c]
    changes = sum(a != b for a, b in zip(signs, signs[1:]))
    if not changes:
        return ()
    degree = len(coefficients) - 1
    if degree == 1:
        return (-coefficients[0] / coefficients[1],)
    lead = coefficients[-1]
    bound = 2 * max((abs(c / lead) ** (ONE / (degree - i)))
                    for i, c in enumerate(coefficients[:-1]))
    critical = _positive_roots(i * c for i, c in enumerate(coefficients) if i) if changes > 1 else ()
    endpoints = (ZERO, *(x for x in critical if x < bound), bound)
    roots = []
    previous_x = ZERO
    previous_y = coefficients[0]
    for x in endpoints[1:]:
        y = _polynomial(coefficients, x)
        if x != bound:
            scale = _polynomial(tuple(abs(c) for c in coefficients), x)
            if abs(y) <= scale * Decimal("1e-45"):
                y = ZERO
                roots.append(x)
        if previous_y and y and (previous_y > 0) != (y > 0):
            roots.append(_bisect(coefficients, previous_x, x, previous_y))
        previous_x, previous_y = x, y
    return tuple(sorted(roots))


def _polynomial(coefficients, x):
    value = ZERO
    for coefficient in reversed(coefficients):
        value = value * x + coefficient
    return value


def _bisect(coefficients, left, right, left_value):
    while True:
        center = (left + right) / 2
        if right - left <= abs(center) * Decimal("1e-48"):
            return center
        value = _polynomial(coefficients, center)
        if not value:
            return center
        if (value > 0) == (left_value > 0):
            left = center
        else:
            right = center


def payback_year(years, flows):
    if any(flow is None for flow in flows):
        return None, "CASHFLOW_MISSING"
    balance = ZERO
    saw_deficit = False
    for year, flow in zip(years, flows):
        new_balance = balance + flow
        if balance < 0 <= new_balance:
            return Decimal(year - 1) - balance / flow, None
        saw_deficit |= new_balance < 0
        balance = new_balance
    return None, "PAYBACK_OUTSIDE_HORIZON" if saw_deficit else "NO_CUMULATIVE_DEFICIT"
