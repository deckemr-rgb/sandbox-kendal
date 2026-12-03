"""Physical diversion between the two SB-21 projected activity ledgers."""

from collections import defaultdict

from kendal.contract import decimal_text

from .inputs import ZERO, nonnegative


UNITS = ("ton", "TEU")
BANDS = ("33-rest", "outside-33")
ROUTE_BANDS = {"33.74": "33-rest", "33.25": "33-rest", **{band: band for band in BANDS}}
ROUTE_CHANNELS = {"competitor", "alternate_route"}


def close(actual, expected, *, floor="0.000001"):
    return abs(actual - expected) <= max(nonnegative(floor), abs(expected) * nonnegative("1e-9"))


def _index(activity, version, site):
    indexed = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: ZERO)))
    ids, route_channels = set(), {}
    declared = {(row["channel_id"], row["geography_id"])
                for row in activity["diagnostics"]["routes"]}
    for row in activity["ledger"]:
        if row["scenario_version_id"] != version or row["allocation_id"] in ids:
            raise ValueError("ACTIVITY_LEDGER_SCOPE_OR_DUPLICATE")
        ids.add(row["allocation_id"])
        channel, geo = row["channel_id"], row["geography_id"]
        unit, year, cargo = row["unit"], row["year"], row["cargo_slice_id"]
        if unit not in UNITS or not cargo or type(year) is not int:
            raise ValueError("ACTIVITY_LEDGER_INVALID")
        if channel in ("physical", "unallocated") and geo == site:
            key = channel
        elif (channel, geo) in declared and channel in ROUTE_CHANNELS and geo != site:
            key = geo
            if route_channels.setdefault((year, unit, cargo, geo), channel) != channel:
                raise ValueError("ACTIVITY_LEDGER_DUPLICATE_ROUTE")
        else:
            raise ValueError("ACTIVITY_LEDGER_INVALID")
        # PH2 and PH3 may share a cohort. The posted quantities already carry
        # the allocation and must not be weighted again.
        indexed[year, unit][cargo][key] += nonnegative(row["quantity"])
    return indexed


def _year(result, indexed, year, unit):
    info = result["diagnostics"]["annual"][str(year)][unit]
    physical = nonnegative(info["physical"])
    cohorts = indexed.get((year, unit), {})
    if (physical and not cohorts) or not close(
        sum((p.get("physical", ZERO) for p in cohorts.values()), ZERO), physical
    ):
        raise ValueError("ACTIVITY_PHYSICAL_LEDGER_MISMATCH")
    if cohorts:
        return physical, cohorts
    # Explicit zero physical on both sides is sufficient for a zero linked
    # diversion, including years when an inactive unit has no market model.
    return physical, {}


def _paired(before, after):
    moved = ZERO
    matched = dict.fromkeys(BANDS, ZERO)
    residual, residual_volume = ZERO, ZERO
    unpaired, route_totals = 0, defaultdict(lambda: ZERO)
    for cargo in sorted(before.keys() | after.keys()):
        old, new = before.get(cargo, {}), after.get(cargo, {})
        shift = new.get("physical", ZERO) - old.get("physical", ZERO)
        moved += shift
        if not shift:
            continue
        if not old or not new:
            unpaired += 1
            residual += shift
            residual_volume += abs(shift)
            continue
        losing, winning = (old, new) if shift > ZERO else (new, old)
        routes = (losing.keys() | winning.keys()) - {"physical", "unallocated"}
        declines = {geo: max(ZERO, losing.get(geo, ZERO) - winning.get(geo, ZERO))
                    for geo in sorted(routes)}
        total = sum(declines.values(), ZERO)
        cap = min(abs(shift), total)
        attributed, cumulative = ZERO, ZERO
        for geo, decline in declines.items():
            if not decline or geo not in ROUTE_BANDS:
                continue
            cumulative += decline
            target = cap * cumulative / total
            signed = (target - attributed) if shift > ZERO else -(target - attributed)
            matched[ROUTE_BANDS[geo]] += signed
            route_totals[geo] += signed
            attributed = target
        unmatched = shift - (attributed if shift > ZERO else -attributed)
        residual += unmatched
        residual_volume += abs(unmatched)
    return moved, matched, residual, residual_volume, unpaired, route_totals


def cargo_points(context, modeled, baseline, point, source_ids, scope_reason):
    try:
        after = _index(modeled, context.scenario["scenario_version_id"], context.geography_id)
        before = _index(baseline, context.baseline["scenario_version_id"], context.geography_id)
        package = context.inputs["activity"]["port_package"]["package_hash"]
        if any(r["diagnostics"]["package_hash"] != package for r in (modeled, baseline)):
            raise ValueError("ACTIVITY_PACKAGE_MISMATCH")
        indexed = scope_reason is None
    except (KeyError, TypeError, ValueError):
        indexed = False

    points, coverage = [], []
    for year in context.years:
        for unit in UNITS:
            reason = scope_reason or "PAIRED_ACTIVITY_LEDGER_MISSING_OR_INVALID"
            moved = residual = residual_volume = unpaired = route_totals = None
            matched = dict.fromkeys(BANDS)
            if indexed:
                try:
                    prior, old = _year(baseline, before, year, unit)
                    following, new = _year(modeled, after, year, unit)
                    paired = _paired(old, new)
                    if not close(paired[0], following - prior):
                        raise ValueError("ACTIVITY_DELTA_RECONCILIATION")
                    moved, matched, residual, residual_volume, unpaired, route_totals = paired
                    reason = "PAIRED_FS_ROUTE_MODEL_PARTIAL" if residual_volume else "PAIRED_FS_ROUTE_MODEL"
                except (KeyError, TypeError, ValueError):
                    reason = "ACTIVITY_COHORT_COVERAGE_MISSING"
            dims = {"year": year, "source_ids": source_ids}
            points.extend(point("cargo_diverted", matched[geo], unit, geo, reason=reason, **dims)
                          for geo in BANDS)
            points.append(point("cargo_diversion_unattributed", residual, unit, "unallocated",
                                reason="UNATTRIBUTED_PHYSICAL_CHANGE" if residual_volume else reason, **dims))
            coverage.append({"year": year, "unit": unit, "physical_delta": _text(moved),
                             "matched": {geo: _text(value) for geo, value in matched.items()},
                             "by_route_geography": None if route_totals is None else {
                                 geo: _text(val) for geo, val in sorted(route_totals.items())},
                             "unattributed": _text(residual), "unattributed_absolute": _text(residual_volume),
                             "unpaired_cohorts": unpaired,
                             "status": "missing_input" if moved is None else "partial" if residual_volume else "illustrative",
                             "reason_codes": [reason]})
    return points, coverage


def _text(value):
    return None if value is None else decimal_text(value)
