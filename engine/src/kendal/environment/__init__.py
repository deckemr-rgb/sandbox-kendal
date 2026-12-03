"""Annual synthetic emissions inventory and dredging reconciliation."""

from collections import defaultdict
from decimal import Decimal, InvalidOperation
from hashlib import sha256

from kendal.finance.allocations import effective_asset_register
from kendal.contract import Context, assumption, decimal_text, metric, module_result, validate_ledger

METHOD = "environment.v1"
ZERO = Decimal(0)
ONE = Decimal(1)
FACTOR_KEYS = {"TEU": "teu_factor", "ton": "bulk_factor", "m³": "dredge_factor"}
LAYER_GAPS = {
    "turbidity": ("NTU", "TURBIDITY_MODEL_OR_OBSERVATIONS_MISSING"),
    "habitat": ("ha", "HABITAT_MAP_OR_SURVEY_MISSING"),
    "water_quality": ("indeks", "WATER_QUALITY_OBSERVATIONS_MISSING"),
    "coastal_risk": ("ha", "COASTAL_HAZARD_AND_EXPOSURE_LAYERS_MISSING"),
}


def _number(value):
    if isinstance(value, bool):
        return None
    try:
        result = Decimal(str(value))
    except InvalidOperation:
        return None
    return result if result.is_finite() and result >= 0 else None


def _text(value):
    return None if value is None else decimal_text(value)


def _case_value(context, scenario, name, default=None):
    return scenario["shocks"].get(
        name, assumption(context, name, default, baseline=scenario is context.baseline)
    )


def _schedule(context, scenario, upstream_key):
    raw = scenario["phase_schedule"]
    if not raw:
        return {}
    delay = _number(_case_value(context, scenario, "operation_delay_years", 0))
    if delay is None or delay != delay.to_integral_value():
        raise ValueError("operation_delay_years must be a non-negative whole year")
    actual = {}
    for row in context.upstream.get(upstream_key, {}).get("metrics", ()):
        if (row.get("metric_id") == "operation_year" and row.get("phase_id")
                and row.get("geography_id") == context.geography_id
                and row.get("scenario_version_id") == scenario["scenario_version_id"]
                and row.get("status") in {"computed", "illustrative"} and row.get("unit") == "tahun"):
            operation = _number(row.get("value"))
            if (operation is None or operation != operation.to_integral_value()
                    or not 1900 <= operation <= 2150):
                raise ValueError("shared operation_year must be a valid calendar year")
            phase = row["phase_id"]
            if actual.setdefault(phase, int(operation)) != operation:
                raise ValueError(f"conflicting shared operation_year for {phase}")
    schedule = {}
    previous_operation = scenario["start_year"]
    for row in raw:
        phase = row["phase_id"]
        duration = row["operation_year"] - row["construction_start_year"]
        if phase in actual:
            operation = actual[phase]
            start = operation - duration
        else:
            start = max(previous_operation, row["construction_start_year"] + int(delay))
            operation = start + duration
        if start < previous_operation:
            raise ValueError(f"shared operation_year implies overlapping construction for {phase}")
        schedule[phase] = (start, operation)
        previous_operation = operation
    return schedule


def _depth(scenario, phase):
    if phase == "PH1":
        return -7
    if phase == "PH2":
        return scenario["option_depth_lws_m"]
    return -14


def _active_phase(schedule, year):
    return next((phase for phase, (_, operation) in reversed(schedule.items())
                 if operation <= year), None)


class _Inventory:
    def __init__(self, context, scenario):
        self.context = context
        self.scenario = scenario
        self.sources = {source["source_id"] for source in context.snapshot["source_records"]
                        if source["access"] != "restricted"}
        self.factors = context.inputs.get("environment", {})
        self.by_year = defaultdict(list)
        self.ledger = []

    def add(self, year, component, quantity, unit, *, phase=None, activity_id=None,
            allocation=None, reason=None, assumption_rows=(), count_emissions=True):
        if component == "existing_port_proxy":
            factor = ONE
            factor_reason = ""
        else:
            key = FACTOR_KEYS.get(unit)
            factor = _number(self.factors.get(key))
            factor_reason = f"{key.upper()}_MISSING" if key else "ACTIVITY_UNIT_UNSUPPORTED"
        emission = None if quantity is None or factor is None else quantity * factor
        if quantity == 0:
            emission = ZERO
        activity_sources = (self.sources if allocation is None or component == "capital_dredging"
                            else set(allocation["linked_source_ids"]) & self.sources)
        reason_codes = ([reason] if quantity is None else [factor_reason] if emission is None else [])
        if not count_emissions:
            reason_codes.append("INCLUDED_IN_EXISTING_PORT_PROXY")
            emission = None
        entry = {
            "scenario_version_id": self.scenario["scenario_version_id"],
            "geography_id": self.context.geography_id, "year": year, "phase_id": phase,
            "component": component, "activity_id": activity_id, "quantity": _text(quantity),
            "unit": unit, "factor": _text(factor), "emissions_tco2e": _text(emission),
            "activity_source_ids": sorted(activity_sources), "factor_source_ids": sorted(self.sources),
            "source_ids": sorted(activity_sources | self.sources), "reason_codes": reason_codes,
            "included_in_emissions": count_emissions,
            "quantity_reason": reason if quantity is None else None,
            "assumption_ids": sorted(a["assumption_id"] for a in assumption_rows),
        }
        self.by_year[year].append(entry)
        if allocation is not None and quantity is not None:
            self.ledger.append(dict(allocation, linked_source_ids=sorted(activity_sources)))

    def totals(self, year, phase=None, component=None):
        field = "emissions_tco2e" if component is None else "quantity"
        rows = [row for row in self.by_year[year]
                if (phase is None or row["phase_id"] == phase)
                and (row["included_in_emissions"] if component is None
                     else row["component"] == component)]
        missing = set()
        total = ZERO
        for row in rows:
            if row[field] is not None:
                total += Decimal(row[field])
            elif component is None:
                missing.update(row["reason_codes"])
            else:
                missing.add(row["quantity_reason"])
        assumptions = sorted({item for row in rows for item in row["assumption_ids"]})
        return (None if missing else total), sorted(missing), assumptions


def _capital_dredging(inventory, schedule):
    assets = effective_asset_register(
        inventory.context.project, inventory.context.inputs.get("finance", {})).values()
    scenario = inventory.scenario
    depth = scenario["option_depth_lws_m"]
    seen = set()
    matching_depth_phases = set()
    if not assets:
        for phase, (start, operation) in schedule.items():
            for year in inventory.context.years:
                if start <= year < operation:
                    inventory.add(year, "capital_dredging", None, "m³", phase=phase,
                                  reason="DREDGING_ASSET_REGISTER_MISSING")
        return
    for asset in assets:
        phase = asset["phase_id"]
        if phase not in schedule or asset.get("depth_path") not in (None, depth):
            continue
        if asset.get("depth_path") is not None:
            matching_depth_phases.add(phase)
        asset_id = asset["asset_id"]
        if asset_id in seen:
            raise ValueError(f"duplicate environment asset: {asset_id}")
        seen.add(asset_id)
        volume = _number(asset.get("dredge_m3"))
        if volume == 0:
            continue
        start, operation = schedule[phase]
        duration = operation - start
        for year in inventory.context.years:
            if not start <= year < operation:
                continue
            installment = None if volume is None else volume / duration
            last = year == operation - 1
            quantity = (None if installment is None else volume - installment * (duration - 1)
                        if last else installment)
            share = ONE / duration
            fraction = ONE - share * (duration - 1) if last else share
            allocation = {
                "allocation_id": f"env/dredge/{year}/{sha256(asset_id.encode()).hexdigest()}",
                "scenario_version_id": scenario["scenario_version_id"], "asset_id": asset_id,
                "geography_id": inventory.context.geography_id, "phase_id": phase,
                "year": year, "channel_id": "environment.capital_dredging",
                "quantity": _text(quantity), "unit": "m³",
                "fraction": decimal_text(fraction), "linked_source_ids": [],
            }
            inventory.add(year, "capital_dredging", quantity, "m³", phase=phase,
                          activity_id=asset_id, allocation=allocation, reason="DREDGE_VOLUME_MISSING")


    required = {"PH2", "PH3"} if depth == -12 else {"PH2"}
    for phase, (start, operation) in schedule.items():
        if phase in required - matching_depth_phases:
            for year in inventory.context.years:
                if start <= year < operation:
                    inventory.add(year, "capital_dredging", None, "m³", phase=phase,
                                  reason="DEPTH_DREDGING_PACKAGE_MISSING")


def _maintenance(inventory, schedule, year, phase, *, count_emissions=True):
    if not schedule:
        annual = _number(inventory.factors.get("baseline_annual_sediment_m3"))
        depth_factor = ONE
    elif phase is None:
        return
    else:
        annual = _number(inventory.factors.get("annual_sediment_m3"))
        factors = inventory.factors.get("maintenance_depth_multipliers")
        depth_factor = (ONE if factors is None else
                        _number(factors.get(str(_depth(inventory.scenario, phase)))))
    name = "sedimentation_multiplier"
    stress = _number(_case_value(inventory.context, inventory.scenario, name, 1))
    quantity = (annual * depth_factor * stress
                if None not in (annual, depth_factor, stress) else None)
    inventory.add(year, "maintenance_dredging", quantity, "m³", phase=phase,
                  reason=("MAINTENANCE_SEDIMENT_INPUT_MISSING" if schedule
                          else "BASELINE_SEDIMENT_INPUT_MISSING"),
                  count_emissions=count_emissions,
                  assumption_rows=[a for a in inventory.scenario["assumptions"]
                                   if a["variable_id"] == name])


def _shared_rows(context, scenario, rows, upstream_key):
    upstream = context.upstream.get(upstream_key, {})
    status = upstream.get("diagnostics", {}).get("status")
    if not rows:
        if status in {"failed", "missing_input"} or not upstream:
            return None
        rows = upstream.get("ledger", ())
        if not rows and status not in {"computed", "illustrative"}:
            return None
    validate_ledger(rows)
    if any(row["scenario_version_id"] != scenario["scenario_version_id"] for row in rows):
        raise ValueError("environment activity belongs to a different scenario")
    return rows


def _fallback_handling(inventory, phase, year, operation):
    inputs = inventory.context.inputs.get("activity", {})
    scenario = inventory.scenario
    names = {"baseline_growth", "demand_multiplier"}
    growth = _case_value(inventory.context, scenario, "baseline_growth")
    try:
        growth_factor = _number(ONE + Decimal(str(growth)))
    except InvalidOperation:
        growth_factor = None
    demand = _number(_case_value(inventory.context, scenario, "demand_multiplier"))
    capture = _number(inputs.get("capture_share"))
    ramp_years = _number(inputs.get("ramp_years"))
    capacities = inputs.get("teu_capacity", [])
    index = ("PH1", "PH2", "PH3").index(phase)
    for unit, base, cap in (
        ("ton", inputs.get("bulk_base"), inputs.get("bulk_capacity")),
        ("TEU", inputs.get("teu_base"), capacities[index] if index < len(capacities) else None),
    ):
        base, cap = _number(base), _number(cap)
        quantity = None
        if None not in (base, cap, growth_factor, demand, capture, ramp_years) and ramp_years > 0:
            ramp = min(ONE, Decimal(year - operation + 1) / ramp_years)
            market = base * growth_factor ** (year - scenario["start_year"])
            quantity = min(cap, market * demand * capture) * ramp
        inventory.add(year, "port_handling", quantity, unit, phase=phase,
                      activity_id=f"fallback/{phase}/{unit}/{year}", reason="ACTIVITY_INPUT_MISSING",
                      assumption_rows=[a for a in scenario["assumptions"] if a["variable_id"] in names])


def _input_signature(scenario):
    fields = ("project_version", "snapshot_id", "start_year", "end_year", "phase_schedule",
              "option_depth_lws_m", "shocks", "seed")
    return ([scenario[key] for key in fields],
            {row["variable_id"]: row["value"] for row in scenario["assumptions"]})


def _match_identical_activity(scenario, baseline, shared, baseline_shared):
    if shared is None and baseline_shared is not None:
        shared = [dict(row, scenario_version_id=scenario["scenario_version_id"])
                  for row in baseline_shared]
    if baseline_shared is None and shared is not None:
        baseline_shared = [dict(row, scenario_version_id=baseline["scenario_version_id"])
                           for row in shared]
    return shared, baseline_shared


def _build_inventory(context, scenario, schedule, shared):
    inventory = _Inventory(context, scenario)
    _capital_dredging(inventory, schedule)
    handling_years = {
        row["year"] for row in shared or ()
        if row["channel_id"] == "physical" and row["geography_id"] == context.geography_id
        and "cargo_slice_id" in row and Decimal(row["quantity"]) > 0
    }
    for year in context.years:
        phase = _active_phase(schedule, year)
        existing_port_proxy = phase is None and year not in handling_years
        if existing_port_proxy:
            existing = _number(inventory.factors.get("baseline_emissions"))
            inventory.add(year, "existing_port_proxy", existing, "tCO₂e",
                          reason="BASELINE_EMISSIONS_MISSING")
        if shared is None and phase is not None:
            _fallback_handling(inventory, phase, year, schedule[phase][1])
        _maintenance(inventory, schedule, year, phase, count_emissions=not existing_port_proxy)
    for row in shared or ():
        if (row["year"] in context.years and row["geography_id"] == context.geography_id
                and row["channel_id"] == "physical" and "cargo_slice_id" in row):
            activity_id = row["allocation_id"]
            allocation = dict(row, channel_id="environment.handling",
                              allocation_id=f"env/handling/{sha256(activity_id.encode()).hexdigest()}")
            inventory.add(row["year"], "port_handling", Decimal(row["quantity"]), row["unit"],
                          phase=row.get("phase_id"), activity_id=activity_id, allocation=allocation)
    return inventory


def _append_totals(context, metrics, project, baseline, year, phase=None):
    project_value, reasons_project, assumptions_project = project.totals(year, phase)
    baseline_value, reasons_baseline, assumptions_baseline = baseline.totals(year, phase)
    if phase is not None:
        unphased = [row["emissions_tco2e"] for row in baseline.by_year[year]
                    if row["phase_id"] is None and row["included_in_emissions"]]
        if any(value != "0" for value in unphased):
            baseline_value = None
            reasons_baseline = sorted(set(reasons_baseline) | {"PHASE_BASELINE_UNAVAILABLE"})
        unphased_project = [row["emissions_tco2e"] for row in project.by_year[year]
                            if row["phase_id"] is None and row["component"] == "port_handling"]
        if any(value != "0" for value in unphased_project):
            project_value = None
            reasons_project = sorted(set(reasons_project) | {"PHASE_PROJECT_ACTIVITY_UNALLOCATED"})
    net = (project_value - baseline_value
           if project_value is not None and baseline_value is not None else None)
    for key, value, reasons, assumptions in (
        ("emissions_project", project_value, reasons_project, assumptions_project),
        ("emissions_baseline", baseline_value, reasons_baseline, assumptions_baseline),
        ("emissions_net", net, sorted(set(reasons_project + reasons_baseline)),
         sorted(set(assumptions_project + assumptions_baseline))),
    ):
        if value is not None:
            reasons = sorted(set(reasons) | {"PARTIAL_INVENTORY_SCOPE"})
        metrics.append(metric(context, key, value, "tCO₂e", METHOD, year=year, phase_id=phase,
                              reason_codes=reasons, assumption_ids=assumptions))
    for key, component in (("dredging_volume", "capital_dredging"),
                           ("sedimentation", "maintenance_dredging")):
        value, reasons, assumptions = project.totals(year, phase, component)
        metrics.append(metric(context, key, value, "m³", METHOD, year=year, phase_id=phase,
                              reason_codes=reasons, assumption_ids=assumptions))


def _layers(context):
    entries = {}
    points = []
    for name, (unit, reason) in LAYER_GAPS.items():
        points.append(metric(context, name, None, unit, METHOD, reason_codes=[reason],
                             source_ids=[]))
        entries[name] = {
            "status": "missing_input", "reason_codes": [reason], "geography_id": context.geography_id,
            "value": None, "unit": unit, "date": None, "resolution": None, "method": None,
            "certainty": None, "project_value": None, "baseline_value": None,
        }
    entries["coastal_risk"]["hazards"] = ["rob", "kenaikan_muka_laut"]
    return points, entries


def _mitigation(context):
    rows = {a["variable_id"]: a for a in context.scenario["assumptions"]}
    cost = rows.get("public_mitigation_idr", {})
    details = context.inputs.get("environment", {}).get("mitigation", {})
    amount = _number(context.scenario["shocks"].get("public_mitigation_idr", cost.get("value")))
    return {
        "booking_owner": "finance", "booking_key": "public_mitigation_idr",
        "amount_idr": _text(amount), "assumption_ids": [cost["assumption_id"]] if cost else [],
        "price_basis": f'IDR real {context.scenario["real_base_year"]}',
        "description": details.get("description"), "responsible_party": details.get("responsible_party"),
        "residual_risk": None, "residual_reason_codes": ["MITIGATION_EFFECTIVENESS_UNVERIFIED"],
    }


def run(context: Context) -> dict:
    """Return v1 metrics and traceable inventory at the modeled geography."""
    layer_points, layers = _layers(context)
    if context.snapshot["license_scope"] != "synthetic":
        reason = "VERIFIED_ENVIRONMENT_INPUTS_UNAVAILABLE"
        points = [metric(context, name, None, unit, METHOD, year=year,
                         reason_codes=[reason], source_ids=[])
                  for year in context.years
                  for name, unit in (("emissions_project", "tCO₂e"), ("emissions_baseline", "tCO₂e"),
                                     ("emissions_net", "tCO₂e"), ("dredging_volume", "m³"),
                                     ("sedimentation", "m³"))]
        return module_result(points + layer_points, diagnostics={
            "status": "missing_input", "reason_codes": [reason], "layers": layers,
        })
    if (context.scenario["start_year"], context.scenario["end_year"]) != (
        context.baseline["start_year"], context.baseline["end_year"]
    ):
        raise ValueError("environment comparisons require a common calendar")
    scenario, comparator = context.scenario, context.baseline
    schedule = _schedule(context, scenario, "activity")
    baseline_schedule = _schedule(context, comparator, "baseline_activity")
    shared = _shared_rows(context, scenario, context.activity, "activity")
    baseline_shared = _shared_rows(context, comparator, context.baseline_activity, "baseline_activity")
    if _input_signature(scenario) == _input_signature(comparator):
        if shared is None and baseline_shared is not None:
            schedule = baseline_schedule
        elif baseline_shared is None and shared is not None:
            baseline_schedule = schedule
        shared, baseline_shared = _match_identical_activity(scenario, comparator, shared, baseline_shared)
    project = _build_inventory(context, scenario, schedule, shared)
    baseline = _build_inventory(context, comparator, baseline_schedule, baseline_shared)
    if scenario["scenario_version_id"] == comparator["scenario_version_id"]:
        if project.by_year != baseline.by_year:
            raise ValueError("one scenario version has conflicting environment inventories")
        ledger = project.ledger
    else:
        ledger = project.ledger + baseline.ledger
    points = []
    for year in context.years:
        _append_totals(context, points, project, baseline, year)
        for phase, (start, _) in schedule.items():
            if year >= start:
                _append_totals(context, points, project, baseline, year, phase)
    diagnostics = {
        "status": "partial", "evidence_class": "synthetic", "method_id": METHOD, "layers": layers,
        "coverage": {
            "geography_id": context.geography_id, "geography_version": context.snapshot["geography_version"],
            "project_activity": "shared" if shared is not None else "synthetic_fallback",
            "baseline_activity": "shared" if baseline_shared is not None else "synthetic_fallback",
            "included_components": ["capital_dredging", "maintenance_dredging", "port_handling"],
            "missing_components": ["NON_DREDGING_CONSTRUCTION_INVENTORY_MISSING",
                                   "OTHER_PORT_OPERATIONS_INVENTORY_MISSING",
                                   "AFFECTED_TRANSPORT_ROUTE_INVENTORY_MISSING",
                                   "DREDGED_MATERIAL_DISPOSAL_EVIDENCE_MISSING"],
        },
        "inventory": [row for inv in (project, baseline) for year in context.years
                      for row in inv.by_year[year]],
        "project_operation_years": {phase: val[1] for phase, val in schedule.items()},
        "baseline_operation_years": {phase: val[1] for phase, val in baseline_schedule.items()},
        "mitigation": _mitigation(context),
    }
    return module_result(points + layer_points, diagnostics, ledger)
