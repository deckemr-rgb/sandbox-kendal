"""First-round supplier purchases and household income under explicit scenario assumptions."""

from collections import defaultdict
from math import fsum

from .kendal_macro_spatial import geography
from .store import ApiError


SUPPLY = ("supplier_sales", "sme_sales", "supplier_va")
HOUSEHOLDS = ("household_supplier_income", "household_total_income", "household_local_spending")


def validate_indirect_distribution(rows):
    villages, _ = geography()
    ids = [row.id for row in rows]
    if (len(set(ids)) != len(ids) or any(key not in villages for key in ids)
            or fsum(row.supplier_share for row in rows) > 1.000000001
            or fsum(row.household_share for row in rows) > 1.000000001):
        raise ApiError(422, "invalid_indirect_distribution",
                       "Gunakan desa Kendal yang berbeda dan total bobot maksimum 100% untuk masing-masing jalur.")


def _total(*values):
    return None if None in values else fsum(values)


def _multiply(value, share):
    return 0.0 if share == 0 else None if value is None else value * share


def _round(value):
    return None if value is None else round(value, 6)


def _activity_inputs(activity):
    if activity is None or activity["spend_real_idr_billion"] == 0 or activity.get("local_share") == 0:
        return 0.0, 0.0
    spend = activity["spend_real_idr_billion"]
    local = activity.get("local_share")
    va = activity.get("value_added_share")
    if spend is None or local is None or va is None:
        return None, None
    local_spend = spend * local
    return local_spend * (1 - va), local_spend * va


def _annual_values(config, construction, operation, micro, benchmarks=None):
    construction_purchases, construction_va = _activity_inputs(construction)
    direct_income = _multiply(construction_va, config["project_wage_share"])
    if micro is None:
        operation_purchases, operation_va = _activity_inputs(operation)
        operation_income = _multiply(operation_va, config["project_wage_share"])
    else:
        operation_purchases = micro["local_supplier_receipts_real_idr_billion"]
        operation_income = micro["worker_wages_real_idr_billion"]
    purchases = _total(construction_purchases, operation_purchases)
    if benchmarks:
        supplier_va = _total(_multiply(construction_purchases, benchmarks["construction"]["supplier_va_share"]),
                             _multiply(operation_purchases, benchmarks["operation"]["supplier_va_share"]))
    else:
        supplier_va = _multiply(purchases, config["supplier_va_share"])
    supplier_income = _multiply(supplier_va, config["supplier_wage_share"])
    income = _total(direct_income, operation_income, supplier_income)
    return {"supplier_sales": purchases, "sme_sales": _multiply(purchases, config["sme_share"]),
            "supplier_va": supplier_va, "household_supplier_income": supplier_income,
            "household_total_income": income, "household_local_spending": _multiply(income, config["household_local_spend_share"])}


def _spread(county, weights):
    villages, districts = geography()
    by_district = defaultdict(list)
    local = []
    for weight in weights:
        key = weight["id"]
        supplier = weight["supplier_share"]
        household = weight["household_share"]
        if not supplier and not household:
            continue
        district = villages[key]["districtId"]
        values = {key: _round(_multiply(value, supplier if key in SUPPLY else household))
                  for key, value in county.items()}
        row = {"id": key, "name": villages[key]["nama"], "district_id": district, "values": values,
               "supplier_share": supplier, "household_share": household}
        local.append(row)
        by_district[district].append(row)

    def total_by_metric(rows, key):
        return _total(*(row["values"][key] for row in rows))

    grouped = [{"id": key, "name": districts[key], "values": {metric: _round(total_by_metric(rows, metric))
                                                              for metric in county},
                "supplier_share": _round(fsum(row["supplier_share"] for row in rows)),
                "household_share": _round(fsum(row["household_share"] for row in rows))}
               for key, rows in sorted(by_district.items())]
    remaining = {}
    for metric, value in county.items():
        allocated = total_by_metric(local, metric)
        remaining[metric] = _round(value - allocated) if value is not None and allocated is not None else None
    return {"county": county, "districts": grouped, "villages": local, "unallocated": remaining}


def calculate_indirect(config, years, schedule, micro, profile=None):
    construction, operation = ({row["year"]: row for row in schedule[phase]} for phase in ("construction", "operation"))
    annual = []
    for year in years:
        delta = micro["delta"] if micro and micro["year"] == year else None
        amounts = _annual_values(config, construction.get(year), operation.get(year), delta, profile["benchmarks"] if profile else None)
        county = {key: _round(value) for key, value in amounts.items()}
        row = {"year": year, **_spread(county, config["distribution"])}
        if profile:
            for item in [*row["villages"], *row["districts"]]:
                item["quality"] = "low" if any(value is not None for value in item["values"].values()) else "missing"
        annual.append(row)
    return {"method": "first_round", "years": annual}
