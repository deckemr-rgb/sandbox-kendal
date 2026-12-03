"""Spatial attribution and exact reconciliation, with an explicit residual."""

from dataclasses import dataclass
from decimal import Decimal, ROUND_DOWN
from math import asin, cos, exp, radians, sin, sqrt

from kendal.contract import decimal_text
from kendal.finance.returns import ONE, ZERO

from .projection import (NIL, PROXY_METRICS, SITE_METRICS, SPLIT_QUANTUM, Point,
                         add, blank, input_points, subtract, with_sources)


def _index(rows):
    by_id = {row["id"]: row for row in rows}
    if len(by_id) != len(rows):
        raise ValueError("DUPLICATE_GEOGRAPHY_ID")
    return dict(sorted(by_id.items()))


def _distance(tapak, other):
    lat1, lon1 = (radians(float(tapak[key])) for key in ("centroidLat", "centroidLon"))
    lat2, lon2 = (radians(float(other[key])) for key in ("centroidLat", "centroidLon"))
    haversine = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * asin(min(1.0, sqrt(haversine)))


@dataclass(frozen=True)
class SpatialBasis:
    districts: dict
    villages: dict
    children: dict
    site: str

    @classmethod
    def from_geography(cls, geography, site):
        districts, villages = _index(geography["kecamatan"]), _index(geography["desa"])
        if site not in villages:
            raise ValueError(f"SITE_NOT_IN_GEOGRAPHY: {site}")
        children = {key: [] for key in districts}
        for key, village in villages.items():
            district = village["districtId"]
            if district not in children:
                raise ValueError(f"DISTRICT_NOT_IN_GEOGRAPHY: {district}")
            children[district].append(key)
        return cls(districts, villages, children, site)

    def weights(self, radius):
        if radius is None:
            return {}
        if radius == ZERO:
            return {self.site: ONE}
        site = self.villages[self.site]
        weights = {}
        for key, village in self.villages.items():
            km = _distance(site, village)
            if key == self.site or km <= float(radius):
                weights[key] = Decimal(str(exp(-2 * km / float(radius))))
        scale = sum(weights.values(), ZERO)
        return {key: weight / scale for key, weight in weights.items()}


def _split(point, weights):
    if not weights:
        return {}, Point(point.value, ("DISTRIBUTION_RADIUS_MISSING",)) if point.value else point
    if len(weights) == 1:
        return {next(iter(weights)): point}, NIL
    quantum = min(SPLIT_QUANTUM, Decimal(1).scaleb(point.value.as_tuple().exponent))
    shares = {key: Point((point.value * weight).quantize(quantum, rounding=ROUND_DOWN))
              for key, weight in weights.items()}
    remainder = subtract(point, add(*shares.values()))
    return shares, Point(remainder.value, ("ALLOCATION_ROUNDING_RESIDUAL",)) if remainder.value else NIL


def _place(row, key, site, weights):
    if key in SITE_METRICS:
        return {site: row[key]}, NIL
    if key == "net_va":
        shares, remainder = _split(row["supplier_va"], weights)
        shares[site] = add(shares.get(site, NIL), row["direct_va"])
        alternative = row["public_alternative_va"]
        if alternative.value:
            alternative = Point(alternative.value, ("PUBLIC_ALTERNATIVE_LOCATION_UNKNOWN",))
        return shares, add(remainder, alternative)
    return _split(row[key], weights)


def _year(before, after, delta, basis, before_weights, after_weights, sources):
    county, unallocated, unresolved = {}, {}, {}
    districts = {key: {} for key in basis.districts}
    villages = {key: {} for key in basis.villages}
    for key in (*SITE_METRICS, *PROXY_METRICS, "net_va"):
        point = delta[key]
        county[key] = point
        if point.value is None:
            unallocated[key] = point
            for layer in (villages, districts):
                for measures in layer.values():
                    measures[key] = point
            continue
        old, old_extra = _place(before, key, basis.site, before_weights)
        new, new_extra = _place(after, key, basis.site, after_weights)
        extra = subtract(new_extra, old_extra)
        by_village = {i: subtract(new.get(i, NIL), old.get(i, NIL)) for i in villages}
        by_district = {i: add(*(by_village[v] for v in ids)) for i, ids in basis.children.items()}
        if add(extra, *by_district.values()).value != point.value:
            raise ArithmeticError(f"SPATIAL_RECONCILIATION_FAILED: {key}")
        if "DISTRIBUTION_RADIUS_MISSING" in extra.reasons:
            unresolved[key] = with_sources({
                "known_allocated_delta": add(*by_district.values()),
                "baseline_unallocated": old_extra,
                "scenario_unallocated": new_extra,
            }, sources)
            unavailable = blank("DISTRIBUTION_RADIUS_MISSING")
            unallocated[key] = Point(point.value, unavailable.reasons)
            for layer in (villages, districts):
                for measures in layer.values():
                    measures[key] = unavailable
            continue
        unallocated[key] = extra
        for i, measure in by_village.items():
            villages[i][key] = measure
        for i, measure in by_district.items():
            districts[i][key] = measure
    return {
        "county": with_sources(county, sources),
        "districts": {i: _region_measures(row, sources) for i, row in districts.items()},
        "villages": {i: _region_measures(row, sources) for i, row in villages.items()},
        "unallocated": with_sources(unallocated, sources),
        "outside": with_sources({"leakage": delta["leakage"]}, sources),
    }, unresolved


def _region_measures(row, sources):
    return {
        **with_sources({m: p for m, p in row.items() if m in SITE_METRICS}, sources),
        **with_sources({m: p for m, p in row.items() if m not in SITE_METRICS}, sources,
                       illustrative=True),
    }


def spatial_projection(basis, baseline, before, scenario, after, deltas, sources):
    before_radius = input_points(baseline)["radius_km"].value
    after_radius = input_points(scenario)["radius_km"].value
    before_weights = basis.weights(before_radius)
    after_weights = basis.weights(after_radius)
    spatial, unresolved = {}, {}
    for year, row in after.items():
        spatial[str(year)], unknown = _year(before[year], row, deltas[year], basis,
                                            before_weights, after_weights, sources)
        if unknown:
            unresolved[str(year)] = unknown
    checked = sum(point.value is not None for delta in deltas.values()
                  for name, point in delta.items() if name in (*SITE_METRICS, *PROXY_METRICS, "net_va"))
    audit = {
        "site": {"village_id": basis.site, "district_id": basis.villages[basis.site]["districtId"],
                 "metrics": list(SITE_METRICS)},
        "benefits": {
            "method": "centroid_haversine_exponential_within_radius",
            "formula": "exp(-2 * distance_km / radius_km), normalized over available in-radius Kendal centroids",
            "earth_radius_km": 6371,
            "baseline_radius_km": None if before_radius is None else decimal_text(before_radius),
            "scenario_radius_km": None if after_radius is None else decimal_text(after_radius),
            "baseline_candidate_count": len(before_weights),
            "scenario_candidate_count": len(after_weights),
            "zero_radius_rule": "site_only",
            "missing_radius_rule": "unallocated",
            "metrics": [*PROXY_METRICS, "supplier_component_of_net_va"],
        },
        "exposure": {"status": "missing_input", "reason_codes": ["EXPOSURE_DATA_AND_MODEL_REQUIRED"]},
        "coverage": {"district_count": len(basis.districts), "village_count": len(basis.villages)},
        "unresolved_distribution": unresolved,
        "reconciliation": {
            "checked_county_metric_years": checked,
            "rule": "villages sum to districts; districts plus unallocated sum to county",
            "outside_only": ["leakage"],
            "temporal_stocks": ["operation_fte", "land"],
            "non_additive": ["firr", "funding_peak", "funding_gap", "funding_gap_year",
                             "water", "flood", "habitat", "beneficiary_profile"],
        },
    }
    return spatial, audit
