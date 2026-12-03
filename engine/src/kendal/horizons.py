"""Summarize program activity on the operation-anchored calendar."""

from decimal import Decimal

from .contract import decimal_text

CUMULATIVE = (
    "throughput", "throughput_bulk", "regional_ntb", "emissions_net",
    "dredging_volume", "project_cashflow", "economic_cashflow",
)
POINT_IN_TIME = ("operation_fte",)


def horizon_summary(series, operation_year, end_year, geography_id):
    """Use explicit annual observations; return missing when a window cannot be covered."""
    if operation_year is None:
        return []
    eligible = CUMULATIVE + POINT_IN_TIME
    by_metric = {}
    for row in series:
        if (row.get("metric_id") in eligible and row.get("geography_id") == geography_id
                and "year" in row and not row.get("phase_id") and not row.get("beneficiary_group_id")):
            index = by_metric.setdefault(row["metric_id"], {})
            year = row["year"]
            index[year] = row if year not in index else None
    windows = []
    for length in (5, 10, 20, 30):
        last = operation_year + length - 1
        covered = max(0, min(end_year, last) - operation_year + 1)
        window = {"years": length, "start_year": operation_year, "end_year": last,
                  "covered_years": covered, "reason_code": "HORIZON_TRUNCATED" if covered < length else None,
                  "metrics": []}
        for key in eligible:
            index = by_metric.get(key)
            if not index:
                continue
            example = next((item for item in index.values() if item is not None), None)
            if example is None:
                continue
            years = (last,) if key in POINT_IN_TIME else range(operation_year, last + 1)
            observed = [index.get(year) for year in years]
            comparable = all(
                row is not None and row["value"] is not None
                and (row["unit"], row.get("price_basis"), row["method_id"])
                == (example["unit"], example.get("price_basis"), example["method_id"])
                for row in observed
            )
            value = None
            if covered == length and comparable:
                value = decimal_text(sum((Decimal(row["value"]) for row in observed), Decimal(0)))
            provenance = [row for row in observed if row is not None]
            status = "missing_input" if value is None else (
                "illustrative" if any(row["status"] == "illustrative" for row in provenance) else "computed"
            )
            window["metrics"].append({
                "metric_id": key, "geography_id": geography_id, "unit": example["unit"],
                "price_basis": example.get("price_basis"), "value": value, "status": status,
                "aggregation": "end_of_window" if key in POINT_IN_TIME else "annual_sum",
                "source_ids": sorted({sid for row in provenance for sid in row["source_ids"]}),
                "assumption_ids": sorted({sid for row in provenance for sid in row["assumption_ids"]}),
                "method_id": example["method_id"],
                "reason_code": (window["reason_code"] or "ANNUAL_COVERAGE_MISSING") if value is None else None,
            })
        windows.append(window)
    return windows
