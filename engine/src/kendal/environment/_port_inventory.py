"""Read auditable, already allocated SB-21 quantities for one comparison side."""

from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
import re

from kendal.contract import decimal_text

ZERO = Decimal(0)
PHASES = ("PH1", "PH2", "PH3")
CAPITAL = "capital_dredging"
MAINTENANCE = "maintenance_dredging_annualized"
HANDLING = "cargo_physical"
TRUCK = "truck_trips"
VESSEL = "vessel_calls_equivalent"
CORE = {CAPITAL: ("m3",), MAINTENANCE: ("m3",), HANDLING: ("TEU", "ton"),
        TRUCK: ("trip",), VESSEL: ("call",)}
ADDITIONAL = {"equipment_hours": ("h",), "electricity_use": ("kWh",),
              "water_use": ("m3",), "waste_generated": ("ton",)}
ROUTES = {"tanjung-emas": "competitor", "batang": "alternate_route"}
QUANTITY_TYPES = CORE | ADDITIONAL
KNOWN_STATUSES = {"computed", "illustrative", "imported", "recalculated"}
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._@/#:-]{0,299}\Z")
HASH = re.compile(r"[0-9a-f]{64}\Z")


def identifier(value):
    return (value if isinstance(value, str) and ID.fullmatch(value)
            and ":/" not in value and ".." not in value else None)


def ids(values):
    return sorted({ref for value in values if (ref := identifier(value))}) if isinstance(
        values, (list, tuple, set)) else []


def number(raw):
    if isinstance(raw, bool):
        return None
    try:
        value = Decimal(str(raw))
    except InvalidOperation:
        return None
    return value if value.is_finite() and 0 <= value <= Decimal("1e30") else None


def obj(value):
    return value if isinstance(value, dict) else {}


def text(value):
    return None if value is None else decimal_text(value)


@dataclass(frozen=True)
class Measure:
    amount: Decimal | None = None
    reasons: tuple = ()
    sources: tuple = ()
    refs: tuple = ()
    status: str = "missing_input"

    def json(self):
        return {"value": text(self.amount), "status": self.status, "source_ids": list(self.sources),
                "reason_codes": list(self.reasons), "activity_refs": list(self.refs)}


def difference(scenario, baseline):
    amount = None if None in (scenario.amount, baseline.amount) else scenario.amount - baseline.amount
    statuses = {scenario.status, baseline.status}
    status = ("failed" if "failed" in statuses else "missing_input") if amount is None else (
        "illustrative" if "illustrative" in statuses else "computed")
    return Measure(amount, tuple(sorted(set(scenario.reasons + baseline.reasons))),
                   tuple(sorted(set(scenario.sources + baseline.sources))),
                   tuple(sorted(set(scenario.refs + baseline.refs))), status)


def _quantity_status(amount, status):
    return (("illustrative" if status == "illustrative" else "computed") if amount is not None
            else "failed" if status == "failed" else "missing_input")


class Inventory:
    def __init__(self, context, scenario, result, config):
        self.ref = scenario["scenario_version_id"]
        self.scenario = scenario
        self.diagnostics = obj(obj(result).get("diagnostics"))
        self.blocked = {row["source_id"] for row in context.snapshot.get("source_records", ())
                        if row.get("access") in {"restricted", "prohibited"}}
        self.site = context.geography_id
        self.package = obj(obj(context.inputs.get("activity")).get("port_package"))
        self.source = identifier(obj(self.package.get("source")).get("source_id"))
        if self.source in self.blocked:
            self.source = None
        self.factors = obj(config.get("factors"))
        self.schedule = {}
        self.rows = defaultdict(list)
        self.errors = defaultdict(set)
        self.emissions = defaultdict(list)
        self.status = self.diagnostics.get("status")
        self.unavailable = None
        supplied = self.diagnostics.get("activity_rows")
        if self.status == "failed":
            self.unavailable = "UPSTREAM_ACTIVITY_FAILED"
        elif self.status == "missing_input" or not isinstance(supplied, (list, tuple)):
            self.unavailable = "ACTIVITY_ROWS_UNAVAILABLE"
        elif (self.package.get("package_hash") and self.diagnostics.get("package_hash")
              and self.package["package_hash"] != self.diagnostics["package_hash"]):
            self.unavailable = "ACTIVITY_PACKAGE_MISMATCH"
            self.status = "failed"
        if self.unavailable:
            return

        for entry in self.diagnostics.get("schedule") or ():
            phase = entry.get("phase_id")
            start, operation = entry.get("construction_start_year"), entry.get("operation_year")
            if phase in PHASES and type(start) is int and type(operation) is int and start < operation:
                self.schedule[phase] = (start, operation)
        self.schedule_known = isinstance(self.diagnostics.get("schedule"), list) and (
            set(self.schedule) == {row["phase_id"] for row in scenario["phase_schedule"]})

        grouped = defaultdict(list)
        kinds = QUANTITY_TYPES.keys() | {"cargo_unallocated"} | {
            f"cargo_{route}" for route in ROUTES.values()}
        for row in supplied:
            if not isinstance(row, dict) or row.get("activity_type") not in kinds:
                continue
            year, kind = row.get("year"), row["activity_type"]
            if type(year) is not int or year not in context.years:
                continue
            ref = identifier(row.get("allocation_ref"))
            if not ref:
                self.errors[year, kind].add("ACTIVITY_REF_MISSING")
                continue
            grouped[ref].append(row)

        for ref, rows in grouped.items():
            if len(rows) != 1:
                for row in rows:
                    self.errors[row["year"], row["activity_type"]].add("DUPLICATE_ACTIVITY_REF")
                continue
            row = rows[0]
            year, kind = row["year"], row["activity_type"]
            if row.get("scenario_ref") != self.ref or row.get("site_id") != self.site:
                self.errors[year, kind].add("ACTIVITY_SCOPE_MISMATCH")
                continue
            self.rows[year, kind].append(self._read_row(row, ref))
        for key in self.rows:
            self.rows[key].sort(key=lambda row: row["activity_ref"])

    def _read_row(self, row, ref):
        kind, unit = row["activity_type"], row.get("unit")
        allowed_units = QUANTITY_TYPES.get(kind, ("TEU", "ton"))
        reasons = ids(row.get("reason_codes"))
        sources = set(ids(row.get("source_ids")))
        restricted = bool(sources & self.blocked)
        sources -= self.blocked
        amount = number(row.get("amount")) if row.get("status") in KNOWN_STATUSES else None
        if restricted:
            amount = None
            reasons.append("ACTIVITY_SOURCE_RESTRICTED")
        if unit not in allowed_units:
            amount = None
            reasons.append("ACTIVITY_UNIT_MISMATCH")
        if kind in (CAPITAL, MAINTENANCE) and row.get("vertical_datum") != "LWS":
            amount = None
            reasons.append("DREDGING_DATUM_UNVERIFIED")
        if amount is None and not reasons:
            reasons.append("ACTIVITY_QUANTITY_UNAVAILABLE")
        components = obj(row.get("components"))
        entry = {
            "scenario_ref": self.ref, "year": row["year"], "geography_id": self.site,
            "phase_id": row.get("phase_id") if row.get("phase_id") in PHASES else None,
            "activity_type": kind, "activity_ref": ref, "unit": unit if unit in allowed_units else None,
            "amount": text(amount), "status": _quantity_status(amount, row.get("status")),
            "source_ids": sorted(sources), "reason_codes": sorted(set(reasons)),
            "asset_id": identifier(row.get("asset_id")), "cargo_slice_id": identifier(row.get("cargo_slice_id")),
            "cargo_unit": row.get("cargo_unit") if row.get("cargo_unit") in ("TEU", "ton") else None,
            "route_id": row.get("route_id") if row.get("route_id") in ROUTES else None,
            "destination": identifier(row.get("destination")),
        }
        if kind in (CAPITAL, MAINTENANCE):
            depth = row.get("depth_lws_m")
            entry.update(
                vertical_datum="LWS" if row.get("vertical_datum") == "LWS" else None,
                depth_lws_m=depth if depth in (-7, -12, -14) else None,
                package_variant=identifier(row.get("package_variant")),
                residual_deepening_m3=(text(number(components.get("residual_deepening_m3")))
                                       if components.get("included_in_amount") is True else None),
                stage_volume_range=self._range(row.get("stage_volume_range")),
                annual_volume_range=self._range(row.get("annual_volume_range")) if amount is not None else None,
            )
        if kind == MAINTENANCE:
            entry["model_case"] = row["model_case"] if row.get("model_case") in ("none", "breakwater", "combined") else None
            entry["interval_kind"] = ("fs_engineering_quantiles" if
                                      row.get("interval_kind") == "fs_engineering_quantiles" else None)
        return entry

    @staticmethod
    def _range(raw):
        bounds = [number(obj(raw).get(label)) for label in ("p10", "p50", "p90")]
        if None in bounds or bounds != sorted(bounds):
            return None
        return dict(zip(("p10", "p50", "p90"), map(text, bounds)))

    def _annual(self, year, unit):
        return obj(obj(obj(self.diagnostics.get("annual")).get(str(year))).get(unit))

    def _amount_from_rows(self, rows, reasons, field="amount"):
        values = [number(row[field]) for row in rows]
        failed = any(row["status"] == "failed" for row in rows)
        sources = {ref for row in rows for ref in row["source_ids"]}
        if not rows and self.source and self.diagnostics.get("package_hash") == self.package.get("package_hash"):
            sources.add(self.source)
        refs = tuple(sorted({row["activity_ref"] for row in rows}))
        reasons = set(reasons) | {reason for row in rows for reason in row["reason_codes"]}
        amount = None if None in values else sum(values, ZERO)
        if failed or amount is None:
            return Measure(None, tuple(sorted(reasons)), tuple(sorted(sources)), refs,
                           "failed" if failed else "missing_input")
        computed = "illustrative" if self.status == "partial" or any(
            row["status"] == "illustrative" for row in rows) else "computed"
        return Measure(amount, tuple(sorted(reasons)), tuple(sorted(sources)), refs, computed)

    def quantity(self, year, kind, *, unit=None, phase=None):
        if self.unavailable:
            return Measure(reasons=(self.unavailable,), status="failed" if self.status == "failed" else "missing_input")
        errors = self.errors[year, kind]
        if errors:
            return Measure(reasons=tuple(sorted(errors)), status="failed")
        rows = [row for row in self.rows[year, kind]
                if (phase is None or row["phase_id"] == phase) and (unit is None or row["unit"] == unit)]
        all_rows = self.rows[year, kind]
        if unit is not None and any(row["unit"] is None for row in all_rows):
            return Measure(reasons=("ACTIVITY_UNIT_MISMATCH",), status="failed")
        if kind == CAPITAL:
            if not self.schedule_known:
                return Measure(reasons=("DREDGING_SCHEDULE_UNVERIFIED",))
            expected = {p for p, (start, operation) in self.schedule.items()
                        if start <= year < operation and (phase is None or p == phase)}
            if {row["phase_id"] for row in rows} != expected:
                return Measure(reasons=("CAPITAL_DREDGING_COVERAGE_MISMATCH",))
        elif kind == HANDLING:
            units = (unit,) if unit else CORE[HANDLING]
            for cargo_unit in units:
                annual = self._annual(year, cargo_unit)
                declared = annual.get("physical") if phase is None else obj(
                    annual.get("handled_by_phase")).get(phase)
                scoped = [row for row in rows if row["unit"] == cargo_unit]
                amounts = [number(row["amount"]) for row in scoped]
                expected = number(declared)
                if phase is not None and expected is None:
                    # A phase outside this package has no modeled project handling.
                    if phase not in self.schedule and not scoped:
                        continue
                if expected is None or None in amounts or expected != sum(amounts, ZERO):
                    return Measure(reasons=("HANDLING_COVERAGE_MISMATCH",))
        elif kind.startswith("cargo_"):
            annual = self._annual(year, unit)
            if annual.get("market_demand") is None:
                return Measure(reasons=("ROUTING_MARKET_COVERAGE_MISSING",))
            if kind != "cargo_unallocated" and annual.get("unroutable_cohorts") != 0:
                return Measure(reasons=("ROUTING_BALANCE_UNVERIFIED",))
            if not rows and kind == "cargo_unallocated" and number(annual["market_demand"]) != ZERO:
                return Measure(reasons=("UNALLOCATED_CARGO_ROWS_MISSING",))
        elif not rows:
            return Measure(reasons=("ACTIVITY_COMPONENT_UNAVAILABLE",))
        return self._amount_from_rows(rows, ())

    def _entry(self, row):
        kind, unit = row["activity_type"], row["unit"]
        amount = number(row["amount"])
        factor = obj(obj(self.factors.get(kind)).get(unit))
        factor_id = identifier(factor.get("factor_id"))
        factor_sources = set(ids(factor.get("source_ids"))) - self.blocked
        coefficient = (number(factor.get("value")) if factor_id and factor_sources
                       and len(factor_sources) == len(ids(factor.get("source_ids")))
                       and factor.get("access") not in {"restricted", "prohibited"}
                       and factor.get("unit") == f"tCO2e/{unit}" else None)
        emission = (ZERO if amount == ZERO else amount * coefficient
                    if amount is not None and coefficient is not None else None)
        reasons = set(row["reason_codes"])
        if amount and coefficient is None:
            reasons.add("EMISSION_FACTOR_UNAVAILABLE")
        return dict(row, emissions_tco2e=text(emission), status=_quantity_status(emission, row["status"]),
                    reason_codes=sorted(reasons), factor_id=factor_id if coefficient is not None else None,
                    factor=text(coefficient), activity_source_ids=row["source_ids"],
                    factor_source_ids=sorted(factor_sources) if coefficient is not None else [],
                    source_ids=sorted(set(row["source_ids"]) | (factor_sources if coefficient is not None else set())))

    def emission_total(self, year, phase=None):
        required = CORE | {kind: units for kind, units in ADDITIONAL.items() if self.rows[year, kind]}
        quantities, entries = [], []
        for kind in required:
            rows = self.rows[year, kind]
            if phase is not None and kind not in (CAPITAL, HANDLING):
                if any(row["phase_id"] is None and number(row["amount"]) != ZERO for row in rows):
                    quantities.append(Measure(reasons=("PHASE_ACTIVITY_UNALLOCATED",)))
                if not any(row["phase_id"] == phase for row in rows):
                    continue
            quantities.append(self.quantity(year, kind, phase=phase))
            entries.extend(self._entry(row) for row in rows if phase is None or row["phase_id"] == phase)

        emissions = self._amount_from_rows(entries, (), "emissions_tco2e")
        measures = [*quantities, emissions]
        amount = emissions.amount if all(m.amount is not None for m in quantities) else None
        status = ("failed" if any(m.status == "failed" for m in measures) else "missing_input") if amount is None else (
            "illustrative" if any(m.status == "illustrative" for m in measures) else "computed")
        output = Measure(
            amount, tuple(sorted({reason for m in measures for reason in m.reasons})),
            tuple(sorted({source for m in measures for source in m.sources})),
            tuple(sorted({ref for m in measures for ref in m.refs})), status,
        )
        if phase is None:
            self.emissions[year] = entries
        return output

    def coverage(self, year):
        rows = self.emissions[year]
        known = [number(row["emissions_tco2e"]) for row in rows if row["emissions_tco2e"] is not None]
        return {
            "rows_with_emissions": len(known), "inventory_rows": len(rows),
            "known_emissions_tco2e": text(sum(known, ZERO)) if known else None,
            "components_without_rows": sorted(kind for kind in QUANTITY_TYPES if not self.rows[year, kind]),
        }
