"""Publish only annual synthetic distribution cells that satisfy their release conditions."""

from collections import defaultdict

from kendal.contract import schema_errors

from .inputs import Datum, missing, nonnegative


INDICATORS = {
    "fiscal_revenue": ("IDR", "FISCAL_RECIPIENT_DATA_MISSING"),
    "fishers_access": ("rumah tangga", "FISHERS_ACCESS_EVIDENCE_MISSING"),
    "traffic_burden": ("perjalanan", "TRAFFIC_EVIDENCE_MISSING"),
    "sme_income": ("IDR", "SME_INCOME_EVIDENCE_MISSING"),
}


class Distribution:
    def __init__(self, config, evidence, years, geographies, scenario_ref, baseline_ref):
        self.evidence = evidence
        self.geographies = geographies
        self.cells = defaultdict(list)
        self.invalid = not isinstance(config.get("distribution", []), list)
        if self.invalid:
            return
        for cell in config.get("distribution", []):
            if (not isinstance(cell, dict) or cell.get("metric_id") not in INDICATORS
                    or cell.get("year") not in years):
                self.invalid = True
                break
            if (cell.get("scenario_version_id"), cell.get("baseline_version_id")) == (scenario_ref, baseline_ref):
                self.cells[cell["year"], cell["metric_id"]].append(cell)

    def at(self, year, emit):
        for indicator, (unit, gap) in INDICATORS.items():
            cells = self.cells[year, indicator]
            if self.invalid or not cells:
                yield emit(indicator, unit, missing("DISTRIBUTION_INVALID" if self.invalid else gap))
                continue
            fiscal = indicator == "fiscal_revenue"
            # A companion cell or subtotal can reveal a withheld value by subtraction.
            if any(not self._can_release(cell, fiscal) for cell in cells):
                yield emit(indicator, unit, missing("DISTRIBUTION_SUPPRESSED"))
                continue
            rows, seen = [], set()
            for cell in cells:
                group, geography = cell.get("beneficiary_group_id"), cell.get("geography_id")
                if (not isinstance(group, str) or group in seen or not isinstance(geography, str)
                        or geography not in self.geographies):
                    break
                seen.add(group)
                try:
                    value = nonnegative(cell["project_value"]) - nonnegative(cell["baseline_value"])
                except (KeyError, ValueError):
                    break
                result = emit(indicator, unit, Datum(value, sources=tuple(sorted(set(cell["source_ids"])))),
                              geography, group)
                if schema_errors("MetricPoint", result):
                    break
                rows.append(result)
            if len(rows) == len(cells) and (fiscal or len(rows) == 1):
                yield from rows
            else:
                yield emit(indicator, unit, missing("DISTRIBUTION_UNPAIRED_OR_OVERLAPPING"))

    def _can_release(self, cell, fiscal):
        if not self.evidence.check(cell.get("source_ids")):
            return False
        if fiscal and "min_sample" not in cell and "release_allowed" not in cell:
            return True
        threshold = cell.get("min_sample")
        counts = (cell.get("project_count"), cell.get("baseline_count"))
        return (cell.get("release_allowed") is True and type(threshold) is int and threshold > 0
                and all(type(count) is int and count >= threshold for count in counts))
