"""Allocate modeled direct activity by the supplied share of the site footprint."""

from collections import defaultdict
from functools import lru_cache
from math import fsum

from kendal.contract import CONTRACTS, read_json

from .store import ApiError


@lru_cache(maxsize=1)
def geography():
    data = read_json(CONTRACTS / "county" / "geography-index.json")
    return ({row["id"]: row for row in data["desa"]}, {row["id"]: row["nama"] for row in data["kecamatan"]})


def validate_distribution(method, rows, located):
    ids = [row.id for row in rows]
    villages, _ = geography()
    if (len(set(ids)) != len(ids) or any(i not in villages for i in ids)
            or fsum(row.weight for row in rows) > 1.000000001
            or (method == "point" and (len(rows) != 1 or rows[0].weight != 1))
            or (method == "footprint" and not rows)
            or (method in {"countywide", "unlocated"} and rows)
            or (method in {"point", "footprint"} and not located)):
        raise ApiError(422, "invalid_macro_distribution", "Periksa kode desa, lokasi, dan porsi sebaran dampak.")


def _round(value):
    return None if value is None else round(value, 6)


def _sum(values):
    if any(value is None for value in values):
        return None
    return _round(fsum(values))


def allocate_impact(distribution, years, schedule):
    villages, districts = geography()
    alternatives = {row["year"]: row for row in schedule["counterfactual"]}
    by_district = defaultdict(list)
    for item in distribution["villages"]:
        by_district[villages[item["id"]]["districtId"]].append(item)
    annual = []
    for row in years:
        adjustment = alternatives.get(row["year"], {})
        county = {"pdrb_delta": row["pdrb_delta_real_idr_billion"],
                  "construction_fte_years": row["construction_net_fte_years"],
                  "operation_fte": row["operation_net_fte"]}
        channels = row["channels"]
        operation = county["operation_fte"]
        direct = {"pdrb_delta": _sum([channels["construction_direct_value_added_real_idr_billion"],
                                      channels["operation_direct_value_added_real_idr_billion"]]),
                  "construction_fte_years": row["construction_direct_fte_years"],
                  "operation_fte": None if operation is None else operation + adjustment.get("displaced_operation_fte", 0)
                  + adjustment.get("alternative_operation_fte", 0)}
        local, aggregates = [], []
        for district, items in by_district.items():
            bucket = [{"id": item["id"], "name": villages[item["id"]]["nama"], "district_id": district,
                       "weight": item["weight"], **{key: _round(value * item["weight"]) if value is not None else None
                                                    for key, value in direct.items()}} for item in items]
            local.extend(bucket)
            aggregates.append({"id": district, "name": districts[district], "weight": _sum([item["weight"] for item in bucket]),
                               **{key: _sum([item[key] for item in bucket]) for key in direct}})
        allocated = {key: _sum([item[key] for item in local]) for key in county}
        remaining = {key: None if value is None or allocated[key] is None else _round(value - allocated[key])
                     for key, value in county.items()}
        annual.append({"year": row["year"], "county": county, "districts": aggregates, "villages": local, "unallocated": remaining})
    return {"method": distribution["method"], "years": annual}
