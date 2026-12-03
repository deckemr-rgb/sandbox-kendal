"""Balance imported cohorts and expose missing route attribution."""

from decimal import Decimal, ROUND_DOWN

from kendal.finance.allocations import number


ZERO, ONE = Decimal(0), Decimal(1)
STEP = Decimal("1e-9")
CHANNELS = ("competitor", "alternate_route")
ROUTE_FIELDS = (
    ("no_project_to_tanjung_emas_teu", "allocated_alternative_tanjung_emas_teu"),
    ("no_project_to_batang_teu", "allocated_alternative_batang_teu"),
)


def quantity(value):
    if value is None or isinstance(value, bool):
        raise ValueError("PORT_QUANTITY_MISSING")
    parsed = number(value)
    if not ZERO <= parsed < Decimal("1e18"):
        raise ValueError("INVALID_PORT_QUANTITY")
    return parsed


def rounded(value):
    return value.quantize(STEP, rounding=ROUND_DOWN)


def partition(total, weights):
    """Allocate to quantized weights while preserving the exact total."""
    sum_weights = sum(weights, ZERO)
    if not sum_weights:
        if total:
            raise ValueError("PORT_ACTIVITY_WEIGHTS_MISSING")
        return [ZERO] * len(weights)
    distributed, cumulative = ZERO, ZERO
    parts = []
    for weight in weights:
        cumulative += weight
        target = rounded(total * cumulative / sum_weights)
        parts.append(target - distributed)
        distributed = target
    return parts


def phase_loads(annual, capacities, multiplier):
    planned = [quantity(annual["teu_t2"]), quantity(annual["teu_t3"])]
    if sum(planned) != quantity(annual["teu_total"]):
        raise ValueError("PORT_TEU_PHASE_BALANCE")
    if any(capacity is None for capacity in capacities):
        return None
    desired = [rounded(value * multiplier) for value in planned]
    first, second = (min(demand, capacity) for demand, capacity in zip(desired, capacities))
    remainder = sum(desired) - first - second
    # Stage II is incremental. Keep the imported split and reassign only constrained volume.
    shifted = min(remainder, capacities[0] - first)
    return first + shifted, second + min(remainder - shifted, capacities[1] - second)


def cohorts(annual, alternate):
    selected = annual["teu_pools"]
    other = {row["id"]: row for row in (alternate or {}).get("teu_pools", [])}
    keys = {row["id"] for row in selected}
    if len(keys) != len(selected):
        raise ValueError("DUPLICATE_PORT_CARGO_ID")
    if alternate is not None and keys != set(other):
        raise ValueError("PORT_DEPTH_CARGO_BASIS_MISMATCH")
    if sum((quantity(r["kendal_teu_allocated"]) for r in selected), ZERO) != quantity(annual["teu_total"]):
        raise ValueError("PORT_TEU_COHORT_BALANCE")
    return [_cohort(row, other.get(row["id"], row)) for row in sorted(selected, key=lambda r: r["id"])]


def _cohort(row, peer):
    market = quantity(row["pool_teu"])
    handled = quantity(row["kendal_teu_allocated"])
    before = [quantity(row[first]) for first, _ in ROUTE_FIELDS]
    after = [quantity(row[second]) for _, second in ROUTE_FIELDS]
    if market != quantity(peer["pool_teu"]) or any(
        value != quantity(peer[first]) for value, (first, _) in zip(before, ROUTE_FIELDS)
    ):
        raise ValueError("PORT_DEPTH_CARGO_BASIS_MISMATCH")
    if handled > market or quantity(peer["kendal_teu_allocated"]) > market:
        raise ValueError("PORT_CAPTURE_EXCEEDS_MARKET")
    # A cohort with incompatible published routes retains its physical amount and an
    # unattributed balance in both worlds. It cannot imply a competing-port loss.
    conflicts = (sum(before) > market or
                 not _routable(handled, market, before, after) or
                 not _routable(quantity(peer["kendal_teu_allocated"]), market, before,
                               [quantity(peer[second]) for _, second in ROUTE_FIELDS]))
    return row["id"], market, handled, before if not conflicts else None, after


def _routable(handled, market, before, after):
    if any(right > left for left, right in zip(before, after)):
        return False
    return sum(after) + handled <= market and sum(before) - sum(after) <= handled


def terminal_balances(annual, alternate, loads, multiplier):
    pool = cohorts(annual, alternate)
    captured = sum(loads)
    markets = [rounded(candidate * multiplier) for _, candidate, *_ in pool]
    # Each cohort has a bound. Scale its modeled handled volume first so rounding
    # cannot create a positive load for a cohort that has rounded to zero.
    planned = [rounded(handled * multiplier) for _, _, handled, *_ in pool]
    actual = partition(min(captured, sum(planned, ZERO)), planned)
    stage2 = partition(min(loads[0], sum(actual, ZERO)), actual)
    result = []
    for cohort, market, expected, volume, ph2 in zip(pool, markets, planned, actual, stage2):
        identity, _, handled, before, after = cohort
        routes = {}
        if before is not None:
            scale = volume / expected if expected else ZERO
            routes = {channel: rounded(old * multiplier - (old - new) * multiplier * scale)
                      for channel, old, new in zip(CHANNELS, before, after)}
            if sum(routes.values()) + volume > market:
                # At most quantization residue for a source-balanced cohort.
                overflow = sum(routes.values()) + volume - market
                for key in reversed(routes):
                    removed = min(routes[key], overflow)
                    routes[key] -= removed
                    overflow -= removed
        result.append((identity, market, {"PH2": ph2, "PH3": volume - ph2}, routes))
    return result


def bulk_balances(annual, capacity, multiplier):
    volume = quantity(annual["activation_tonnes"])
    market = rounded(volume * multiplier)
    handled = min(market, capacity)
    cargo = sorted(annual["activation_cargo"], key=lambda row: row["id"])
    if len({row["id"] for row in cargo}) != len(cargo):
        raise ValueError("DUPLICATE_PORT_CARGO_ID")
    weights = [quantity(row["tonnes"]) for row in cargo]
    if abs(sum(weights) - volume) > Decimal("0.5") * (len(cargo) + 1):
        raise ValueError("PORT_BULK_COHORT_BALANCE")
    opportunities = partition(market, weights)
    volumes = partition(handled, opportunities)
    return [(row["id"], offered, {"PH1": captured}, {})
            for row, offered, captured in zip(cargo, opportunities, volumes)]
