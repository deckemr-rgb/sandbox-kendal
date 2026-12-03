"""Scope, schedule, and stable allocation of assets and cargo."""

from dataclasses import dataclass, field
from decimal import Decimal

from kendal.contract import decimal_text, validate_ledger

from .returns import ONE, ZERO, total


PHASES = ("PH1", "PH2", "PH3")
CARGO_UNITS = {"TEU": "throughput_teu", "ton": "throughput_ton"}
CONSTRUCTION_CHANNELS = {"construction", "capex"}


class FinanceInputError(ValueError):
    def __init__(self, reason, message):
        super().__init__(message)
        self.reason = reason


def number(value):
    if value is None:
        return None
    result = Decimal(str(value))
    if not result.is_finite():
        raise FinanceInputError("INVALID_FINANCE_INPUT", "Expected a finite decimal")
    return result


def product(*values):
    if any(value == 0 for value in values):
        return ZERO
    if any(value is None for value in values):
        return None
    result = ONE
    for value in values:
        result *= value
    return result


@dataclass
class Parameters:
    scenario: dict
    finance: dict
    activity: dict
    missing: set[str] = field(default_factory=set)

    def get(self, key, default=None, *, activity=False):
        inputs = self.activity if activity else self.finance
        value = next((a["value"] for a in self.scenario["assumptions"] if a["variable_id"] == key),
                     inputs.get(key, default))
        value = number(self.scenario["shocks"].get(key, value))
        if value is None:
            self.missing.add(key)
        return value


def effective_asset_register(project, finance_inputs):
    definitions = project.get("annual_cashflow_inputs", {}).get("assets")
    overrides = finance_inputs.get("assets")
    registry = {}
    for records in (definitions, overrides):
        if records is None:
            continue
        if len({asset["asset_id"] for asset in records}) != len(records):
            raise FinanceInputError("DUPLICATE_ASSET_ID", "Asset appears twice in a cost table")
        registry.update((asset["asset_id"], asset) for asset in records)
    return registry


def actual_schedule(params):
    delay = params.get("operation_delay_years", 0)
    if delay is None or delay < 0 or delay != delay.to_integral_value():
        raise FinanceInputError("INVALID_OPERATION_DELAY", "Delay must be a nonnegative whole year")
    proposed = params.scenario["phase_schedule"]
    phases = tuple(row["phase_id"] for row in proposed)
    if phases != PHASES[:len(phases)] or any(
        row["construction_start_year"] >= row["operation_year"] for row in proposed
    ):
        raise FinanceInputError("INVALID_PHASE_SCHEDULE", "Invalid phase order or construction window")
    return {
        row["phase_id"]: dict(row, construction_start_year=row["construction_start_year"] + int(delay),
                              operation_year=row["operation_year"] + int(delay))
        for row in proposed
    }


def allocation(project, scenario, sources, year, phase, identity, channel, quantity, unit, fraction):
    asset = channel == "construction"
    ledger_row = {
        "allocation_id": f"fin/{channel}/{identity}/{year}",
        "scenario_version_id": scenario["scenario_version_id"],
        "asset_id" if asset else "cargo_slice_id": identity,
        "year": year,
        "channel_id": channel,
        "geography_id": project["location_ids"][0],
        "quantity": decimal_text(quantity),
        "unit": unit,
        "fraction": decimal_text(fraction),
        "linked_source_ids": sources,
    }
    if phase is not None:
        ledger_row["phase_id"] = phase
    return ledger_row


def checked_activity(scenario, rows):
    try:
        validate_ledger(rows)
        if any(row["scenario_version_id"] != scenario["scenario_version_id"] for row in rows):
            raise ValueError("Activity scenario version mismatch")
        if any(row["unit"] not in CARGO_UNITS for row in rows
               if row["channel_id"] == "physical" and "cargo_slice_id" in row):
            raise ValueError("Physical cargo must use TEU or ton")
        units = {}
        for row in rows:
            if row["channel_id"] == "physical" and "cargo_slice_id" in row:
                previous = units.setdefault(row["cargo_slice_id"], row["unit"])
                if row["unit"] != previous:
                    raise ValueError(f"Physical cargo changed units: {row['cargo_slice_id']}")
    except ValueError as error:
        raise FinanceInputError("INVALID_ACTIVITY_LEDGER", str(error)) from error
    return rows


@dataclass
class InputsByYear:
    throughput_teu: Decimal | None = ZERO
    throughput_ton: Decimal | None = ZERO
    construction_capex_idr: Decimal | None = ZERO
    replacement_idr: Decimal | None = ZERO
    maintenance_idr: Decimal | None = ZERO
    depreciation_idr: Decimal | None = ZERO
    residual_idr: Decimal | None = ZERO

    def add(self, name, amount):
        setattr(self, name, total((getattr(self, name), amount)))


class Allocation:
    def __init__(self, project, params, years, schedule, sources):
        self.project = project
        self.params = params
        self.years = years
        self.schedule = schedule
        self.sources = sources
        self.depth = params.scenario["option_depth_lws_m"]
        self.ledger = []
        self.rows = {y: {phase: InputsByYear() for phase in (*schedule, None)} for y in years}
        self.active_assets = []

    def _add_cargo(self, row, phase):
        self.rows[row["year"]][phase].add(CARGO_UNITS[row["unit"]], Decimal(row["quantity"]))

    def cargo(self, shared, *, predecessor=False):
        if shared is None:
            self._local_cargo()
            return
        displaced = []
        for row in shared:
            if row["channel_id"] != "physical" or "cargo_slice_id" not in row or row["year"] not in self.rows:
                continue
            phase = row.get("phase_id")
            if phase is not None and phase not in self.schedule and predecessor:
                displaced.append(row)
                continue
            if phase is not None and (phase not in self.schedule
                                      or row["year"] < self.schedule[phase]["operation_year"]):
                raise FinanceInputError("INVALID_ACTIVITY_LEDGER", "Cargo allocated before phase operates")
            self._add_cargo(row, phase)
            self.ledger.append(row)
        for row in displaced:
            year, unit = row["year"], row["unit"]
            phase = self._operator(year, unit)
            if phase is None:
                continue
            capacity = product(self._capacity(unit, phase), self._ramp(year, phase))
            current = self.rows[year][phase]
            quantity = getattr(current, CARGO_UNITS[unit])
            available = None if capacity is None or quantity is None else max(ZERO, capacity - quantity)
            current.add(CARGO_UNITS[unit], None if available is None else min(available, Decimal(row["quantity"])))

    def _operator(self, year, unit):
        serving = ("PH1",) if unit == "ton" else ("PH3", "PH2")
        return next((p for p in serving if p in self.schedule and year >= self.schedule[p]["operation_year"]), None)

    def _capacity(self, unit, phase):
        if unit == "ton":
            return self.params.get("bulk_capacity", activity=True)
        index = 2 if phase == "PH3" else (1 if self.depth == -14 else 0)
        values = self.params.activity.get("teu_capacity") or ()
        value = number(values[index]) if len(values) > index else None
        if value is None:
            self.params.missing.add("teu_capacity")
        return value

    def _ramp(self, year, phase):
        duration = self.params.get("ramp_years", activity=True)
        if duration is None:
            return None
        if duration <= 0:
            raise FinanceInputError("INVALID_FINANCE_INPUT", "ramp_years must be positive")
        return min(ONE, Decimal(year - self.schedule[phase]["operation_year"] + 1) / duration)

    def _local_cargo(self):
        if not self.schedule:
            return
        growth = self.params.get("baseline_growth")
        capture = self.params.get("capture_share", activity=True)
        demand = self.params.get("demand_multiplier", 1)
        if (growth is not None and growth < -ONE
            or capture is not None and not ZERO <= capture <= ONE
            or demand is not None and demand < ZERO):
            raise FinanceInputError("INVALID_FINANCE_INPUT", "Invalid cargo model parameters")
        for year in self.years:
            for unit, key, cargo_type in (("ton", "bulk", "/CURAH/"), ("TEU", "teu", "/BOX/")):
                phase = self._operator(year, unit)
                if phase is None:
                    continue
                ids = [x for x in self.project.get("cargo_slice_ids", ()) if cargo_type in x]
                if len(ids) != 1:
                    self.params.missing.add(f"{key}_cargo_slice_id")
                    self.rows[year][phase].add(CARGO_UNITS[unit], None)
                    continue
                base = self.params.get(f"{key}_base", activity=True)
                capacity = self._capacity(unit, phase)
                elapsed = year - self.years.start
                factor = ONE if not elapsed else None if growth is None else (ONE + growth) ** elapsed
                ramp = self._ramp(year, phase)
                estimate = product(base, factor, demand, capture)
                quantity = None if capacity is None or estimate is None else product(min(capacity, estimate), ramp)
                self.rows[year][phase].add(CARGO_UNITS[unit], quantity)
                if quantity is not None and quantity > 0:
                    self.ledger.append(allocation(self.project, self.params.scenario, self.sources,
                                                  year, phase, ids[0], "physical", quantity, unit, ONE))

    def assets(self, shared):
        if not self.schedule:
            return
        # The finance table overrides the matching ProjectSpec asset, once per ID.
        registry = effective_asset_register(self.project, self.params.finance)
        if not registry:
            self.params.missing.add("assets")
            for phase, schedule in self.schedule.items():
                self._missing_assets(phase, schedule)
            return
        scheduled = {}
        for row in shared or ():
            if "asset_id" in row and row["channel_id"] in CONSTRUCTION_CHANNELS:
                identity = row["asset_id"]
                if identity not in registry:
                    raise FinanceInputError("INVALID_ACTIVITY_LEDGER", f"Unknown construction asset {identity}")
                scheduled.setdefault(identity, []).append(row)
        active = set()
        for asset in registry.values():
            phase = asset["phase_id"]
            if phase not in self.schedule or asset.get("depth_path") not in (None, self.depth):
                continue
            active.add(phase)
            self._asset(asset, self.schedule[phase], scheduled.get(asset["asset_id"], ()))
        for phase, schedule in self.schedule.items():
            if phase not in active:
                self.params.missing.add(f"assets_{phase}")
                self._missing_assets(phase, schedule)

    def _missing_assets(self, phase, schedule):
        start, operation = schedule["construction_start_year"], schedule["operation_year"]
        for year in self.years:
            row = self.rows[year][phase]
            if start <= year < operation:
                row.construction_capex_idr = None
            if year >= operation:
                row.maintenance_idr = row.depreciation_idr = row.replacement_idr = None
                if year == self.years.stop - 1:
                    row.residual_idr = None

    def _asset(self, asset, schedule, rows):
        identity, phase = asset["asset_id"], schedule["phase_id"]
        start, operation = schedule["construction_start_year"], schedule["operation_year"]
        annual = range(start, operation)
        cost = None if rows and all(row["unit"] == "IDR" for row in rows) else self._asset_cost(asset)
        if rows:
            cost = self._shared_asset(identity, phase, annual, rows, cost)
        else:
            weight = ONE / len(annual)
            for year in annual:
                if year not in self.rows:
                    continue
                fraction = ONE - weight * (len(annual) - 1) if year == operation - 1 else weight
                installment = _installment(cost, len(annual), year == operation - 1)
                self.rows[year][phase].add("construction_capex_idr", installment)
                if installment is not None:
                    self.ledger.append(allocation(self.project, self.params.scenario, self.sources,
                                                  year, phase, identity, "construction",
                                                  installment, "IDR", fraction))
        self.active_assets.append({"asset_id": identity, "phase_id": phase, "depth_path": asset.get("depth_path"),
                                   "operation_year": operation, "construction_source": "shared" if rows else "local",
                                   "installed_cost_idr": cost,
                                   **self._lifecycle(asset, phase, operation, cost)})

    def _asset_cost(self, asset):
        identity = asset["asset_id"]
        base = number(asset.get("capex_idr"))
        if base is None:
            self.params.missing.add(f"capex_idr:{identity}")
        capex_factor = self.params.get("capex_multiplier", 1)
        fx = self.params.get("fx_multiplier", 1)
        imported = number(asset.get("fx_exposed_share", 1))
        if imported is not None and not ZERO <= imported <= ONE:
            raise FinanceInputError("INVALID_FINANCE_INPUT", f"Invalid FX exposure: {identity}")
        if any(factor is not None and factor < ZERO for factor in (base, capex_factor, fx)):
            raise FinanceInputError("INVALID_FINANCE_INPUT", f"Negative asset cost input: {identity}")
        fx_factor = total((None if imported is None else ONE - imported, product(fx, imported)))
        return product(base, capex_factor, fx_factor)

    def _shared_asset(self, identity, phase, annual, rows, cost):
        rows = sorted(rows, key=lambda row: (row["year"], row["allocation_id"]))
        units = {row["unit"] for row in rows}
        channels = {row["channel_id"] for row in rows}
        if (len(units) != 1 or len(channels) != 1
            or any(row["phase_id"] != phase or row["year"] not in annual for row in rows)):
            raise FinanceInputError("INVALID_ACTIVITY_LEDGER", f"Inconsistent construction allocation: {identity}")
        cash = units == {"IDR"}
        quantities = [Decimal(row["quantity"]) for row in rows]
        allocated_quantity = sum(quantities, ZERO)
        clipped = annual.stop > self.years.stop and all(row["year"] in self.rows for row in rows)
        if not cash and (allocated_quantity == ZERO or clipped):
            # Nonmonetary construction must cover the whole package. A clipped
            # ledger cannot determine installments for an unfinished asset.
            self.params.missing.add(f"construction_quantity:{identity}")
            cost = None
        distributed = ZERO
        last_nonzero = max((i for i, qty in enumerate(quantities) if qty), default=-1)
        for i, (row, quantity) in enumerate(zip(rows, quantities)):
            if cash:
                amount = quantity
            elif cost is None:
                amount = None
            elif i == last_nonzero:
                amount = cost - distributed
            else:
                amount = cost * quantity / allocated_quantity
                distributed += amount
            if row["year"] in self.rows:
                self.rows[row["year"]][phase].add("construction_capex_idr", amount)
                self.ledger.append(row)
        return allocated_quantity if cash else cost

    def _lifecycle(self, asset, phase, operation, cost):
        if operation >= self.years.stop:
            return {"life_years": asset.get("life_years"), "annual_maintenance_idr": ZERO,
                    "replacement_years": [], "residual_at_horizon_idr": ZERO}
        identity = asset["asset_id"]
        life = number(asset.get("life_years"))
        if life is None and cost != 0:
            self.params.missing.add(f"life_years:{identity}")
        elif life is not None and (life <= 0 or life != life.to_integral_value()):
            raise FinanceInputError("INVALID_FINANCE_INPUT", f"Invalid life: {identity}")
        sediment = self.params.get("sedimentation_multiplier", 1) if asset.get("dredge_m3") else ONE
        rate = self.params.get("maintenance_capex_share") if cost != 0 else ZERO
        maintenance = product(cost, rate, sediment)
        if maintenance is not None and maintenance < 0:
            raise FinanceInputError("INVALID_FINANCE_INPUT", f"Negative maintenance: {identity}")
        replacements = (list(range(operation + int(life), self.years.stop, int(life)))
                        if life is not None and cost != ZERO else [] if cost == ZERO else None)
        residual = ZERO if cost == ZERO else None
        for year in range(operation, self.years.stop):
            row = self.rows[year][phase]
            row.add("maintenance_idr", maintenance)
            if cost == 0:
                continue
            if life is None or cost is None:
                row.depreciation_idr = row.replacement_idr = None
                if year == self.years.stop - 1:
                    row.residual_idr = None
                continue
            age = (year - operation) % int(life)
            if year != operation and age == 0:
                row.add("replacement_idr", cost)
            row.add("depreciation_idr", _installment(cost, int(life), age == life - 1))
            if year == self.years.stop - 1:
                residual = cost * (life - age - 1) / life
                row.add("residual_idr", residual)
        return {"life_years": life, "annual_maintenance_idr": maintenance,
                "replacement_years": replacements, "residual_at_horizon_idr": residual}


def _installment(amount, periods, final):
    if amount is None:
        return None
    share = amount / periods
    return amount - share * (periods - 1) if final else share
