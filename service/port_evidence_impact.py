"""Replace a modeled channel only where the corresponding file covers the year."""

from collections import defaultdict
from math import fsum

from .kendal_macro_indirect import HOUSEHOLDS, SUPPLY
from .kendal_macro_spatial import geography
from .port_calibration import port_calibration
from .port_evidence import OUTSIDE, UNKNOWN

KEYS = (*SUPPLY, *HOUSEHOLDS)
NULLS = dict.fromkeys(KEYS)


def _year_index(file):
    years = defaultdict(list)
    for row in (file or {}).get("aggregates", []):
        years[row["group"][0]].append(row)
    return years


def _amount(row):
    return row["real_billion"]


def _sum(values):
    return round(fsum(values), 6)


def _quality(rows):
    return "missing" if not rows else "limited" if all(rows) else "low"


def _supplier(rows, registry, phase_factors):
    details = []
    for row in rows:
        year, _, phase, vendor, declared, documented = row["group"]
        status, registry_doc = registry.get((year, vendor), (UNKNOWN, False))
        conflict = declared != UNKNOWN and status != UNKNOWN and declared != status
        joined = UNKNOWN if conflict else status if status != UNKNOWN else declared
        details.append((_amount(row), joined, phase_factors[phase], documented,
                        documented and (registry_doc if status != UNKNOWN else True)))
    known = [amount for amount, status, *_ in details if status != UNKNOWN]
    values = {
        "supplier_sales": _sum(row[0] for row in details) if details else None,
        "sme_sales": _sum(amount for amount, status, *_ in details if status == "YA") if known else None,
        "supplier_va": _sum(amount * factor for amount, _, factor, *_ in details) if details else None,
    }
    quality = _quality([row[3] for row in details])
    return values, {"supplier_sales": quality, "supplier_va": quality,
                    "sme_sales": _quality([row[4] and row[1] != UNKNOWN for row in details]) if known else "missing"}, \
        _sum(amount for amount, status, *_ in details if status == UNKNOWN)


def _payroll(rows, propensity):
    supplier = [row for row in rows if row["group"][2] == "PEMASOK"]
    total = _sum(map(_amount, rows)) if rows else None
    values = {"household_supplier_income": _sum(map(_amount, supplier)) if supplier else None,
              "household_total_income": total,
              "household_local_spending": None if total is None or propensity is None else round(total * propensity, 6)}
    return values, {"household_supplier_income": _quality([row["group"][-1] for row in supplier]),
                    "household_total_income": _quality([row["group"][-1] for row in rows]),
                    "household_local_spending": "low" if values["household_local_spending"] is not None else "missing"}, 0


def _observed(rows, summarize, key):
    villages, _ = geography()
    groups = defaultdict(list)
    for row in rows:
        groups[row["group"][1]].append(row)
    local = {location: summarize(items) for location, items in groups.items() if location in villages}
    county, quality, unknown_sme = summarize([row for location in local for row in groups[location]])
    outside = _sum(map(_amount, groups[OUTSIDE]))
    unknown = _sum(map(_amount, groups[UNKNOWN]))
    if groups[UNKNOWN] and county[key] is not None:
        quality = {metric: "low" if rating != "missing" else rating for metric, rating in quality.items()}
    return local, county, quality, {"outside_kendal": outside, "unknown_location": unknown,
                                   "unknown_sme": unknown_sme, "records": sum(row["records"] for row in rows)}


def _blank_year(year):
    return {"year": year, "county": NULLS.copy(), "unallocated": NULLS.copy(), "villages": [], "districts": []}


def _merge(year, modeled, supplies, wages, suppliers, payroll):
    villages, districts = geography()
    result = modeled or _blank_year(year)
    local = {row["id"]: {**row, "values": row["values"].copy(), "quality_by_metric": {}} for row in result["villages"]}
    county = result["county"].copy()
    unallocated = result["unallocated"].copy()
    coverage, county_quality = {}, {}
    for name, keys, rows, calculate, primary in (("suppliers", SUPPLY, supplies, suppliers, "supplier_sales"),
                                                ("payroll", HOUSEHOLDS, wages, payroll, "household_total_income")):
        if not rows:
            continue
        observed, totals, quality, diagnostics = _observed(rows, calculate, primary)
        coverage[name] = diagnostics
        county.update(totals)
        county_quality.update(quality)
        # Unknown and outside geography have separate coverage tallies. County and mapped totals are known local amounts.
        unallocated.update({key: 0 if totals[key] is not None else None for key in keys})
        for location in sorted(local.keys() | observed.keys()):
            item = local.setdefault(location, {"id": location, "name": villages[location]["nama"],
                "district_id": villages[location]["districtId"], "values": NULLS.copy(), "quality_by_metric": {},
                "supplier_share": 0, "household_share": 0})
            values, grades, _ = observed.get(location, (dict.fromkeys(keys), dict.fromkeys(keys, "missing"), 0))
            item["values"].update(values)
            item["quality_by_metric"].update(grades)
            field = "supplier_share" if name == "suppliers" else "household_share"
            item[field] = round(values[primary] / totals[primary], 9) if values[primary] is not None and totals[primary] else 0
    grouped = defaultdict(list)
    for row in local.values():
        grouped[row["district_id"]].append(row)
    district_rows = []
    for district, members in sorted(grouped.items()):
        values, quality = {}, {}
        for key in KEYS:
            known = [row for row in members if row["values"][key] is not None]
            evidence = [row["quality_by_metric"][key] for row in known if key in row["quality_by_metric"]]
            values[key] = _sum(row["values"][key] for row in known) if known else None
            if evidence:
                quality[key] = "limited" if all(item == "limited" for item in evidence) else "low"
        if "sme_sales" in quality and any(row["values"]["supplier_sales"] is not None and
                                         row["values"]["sme_sales"] is None for row in members):
            quality["sme_sales"] = "low"
        district_rows.append({"id": district, "name": districts[district], "values": values, "quality_by_metric": quality,
                              **{key: _sum(row[key] for row in members) for key in ("supplier_share", "household_share")}})
    return {"year": year, "county": county, "unallocated": unallocated, "villages": list(local.values()),
            "districts": district_rows, "import_coverage": coverage, "county_quality": county_quality}


def apply_port_evidence(evidence, indirect, config, base_years):
    batches = {name: _year_index(evidence.get(name)) for name in ("suppliers", "payroll")}
    registry = {(year, vendor): (status, documented) for row in evidence.get("sme", {}).get("aggregates", [])
                for year, vendor, status, documented in [row["group"]]}
    benchmarks = port_calibration()["benchmarks"]
    factors = {"KONSTRUKSI": benchmarks["construction"]["supplier_va_share"],
               "OPERASI": benchmarks["operation"]["supplier_va_share"]}
    modeled = {row["year"]: row for row in indirect["years"]} if indirect else {}
    observed_years = set(batches["suppliers"]) | set(batches["payroll"])
    propensity = config.get("household_local_spend_share") if config else None
    years = sorted(set(base_years) | observed_years | set(modeled))
    return {"method": "observed_overlay", "years": [
        _merge(year, modeled.get(year), batches["suppliers"].get(year, []), batches["payroll"].get(year, []),
               lambda rows: _supplier(rows, registry, factors), lambda rows: _payroll(rows, propensity))
        if year in observed_years else modeled.get(year) or _blank_year(year)
        for year in years]}
