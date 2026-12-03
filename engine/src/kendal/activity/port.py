"""Run the locally supplied FS activity package through the shared v1 entrypoint."""

from decimal import Decimal, DecimalException, ROUND_DOWN

from kendal.contract import decimal_text, metric, module_result, validate_ledger
from kendal.data import require_geography
from kendal.finance.allocations import Parameters, actual_schedule
from kendal.horizons import horizon_summary

from . import _roots, _routes
from .port_balances import ONE, ZERO, bulk_balances, partition, phase_loads, quantity, rounded, terminal_balances
from .port_package import METHOD, PHASES, SOURCE_ID, branch_key, package_hash, port_schedule


def _text(value):
    return None if value is None else decimal_text(value)


def _calendar(rows):
    index = {}
    for row in rows:
        year = row["year"]
        if type(year) is not int or not 1900 <= year <= 2150 or year in index:
            raise ValueError("INVALID_PORT_ANNUAL_CALENDAR")
        index[year] = row
    if not index or sorted(index) != list(range(min(index), max(index) + 1)):
        raise ValueError("INVALID_PORT_ANNUAL_CALENDAR")
    return index


def _lives(config):
    lives = config.get("asset_life_years", {})
    if (not isinstance(lives, dict) or lives.keys() - set(PHASES)
            or any(type(value) is not int or value <= 0 for value in lives.values())):
        raise ValueError("INVALID_PORT_ASSET_LIFE")
    return lives


def _cargo_roots(context, config):
    roots = config.get("cargo_root_ids")
    if roots is None:
        return _roots(context.project)
    if (not isinstance(roots, dict) or set(roots) != {"ton", "TEU"}
            or any(not isinstance(root, str) or root not in context.project["cargo_slice_ids"]
                   for root in roots.values()) or len(set(roots.values())) != len(roots)):
        raise ValueError("INVALID_PORT_CARGO_ROOTS")
    return roots


def _in_service(phase, year, schedule, lives):
    if phase not in schedule:
        return False
    age = year - schedule[phase]["operation_year"]
    return age >= 0 and (phase not in lives or age < lives[phase])


def _capacity_overrides(config):
    overrides = config.get("capacity_overrides", {})
    if not isinstance(overrides, dict) or overrides.keys() - set(PHASES):
        raise ValueError("INVALID_PORT_CAPACITY_OVERRIDES")
    try:
        return {phase: quantity(value) for phase, value in overrides.items()}
    except (ValueError, DecimalException) as error:
        raise ValueError("INVALID_PORT_CAPACITY_OVERRIDES") from error


def _ramped_capacity(base, source_nameplate, limit):
    if limit == ZERO:
        return ZERO
    if base is None or source_nameplate in (ZERO, limit):
        return base
    return rounded(base * limit / source_nameplate)


def _capacity(year, delay, schedule, lives, index, nameplate, overrides):
    active = {phase for phase in PHASES if _in_service(phase, year, schedule, lives)}
    bulk, t2, t3 = (nameplate[phase] for phase in PHASES)
    incremental = t3 - t2
    source = index.get(year - delay)
    if source is None:
        base = {phase: None if phase in active else ZERO for phase in PHASES}
    else:
        annual = quantity(source["teu_capacity"])
        if annual > t3:
            raise ValueError("PORT_ANNUAL_CAPACITY_EXCEEDS_NAMEPLATE")
        source_cap = dict(zip(PHASES, (bulk, min(annual, t2), max(ZERO, annual - t2))))
        base = {phase: rounded(source_cap[phase]) if phase in active else ZERO for phase in PHASES}

    applied = sorted(overrides.keys() & active)
    effective = base
    reasons = ["FS_MODEL_CAPACITY"]
    if applied:
        limits = nameplate | overrides
        phase2 = limits["PH2"]
        phase3_increment = incremental
        if "PH3" in active:
            phase2 = min(phase2, limits["PH3"])
            available_increment = limits["PH3"] - phase2
            # A PH2-only edit keeps the source expansion's installed increment.
            phase3_increment = (available_increment if "PH3" in overrides else
                                min(incremental, available_increment))
        source_plate = (bulk, t2, incremental)
        plate_limits = (limits["PH1"], phase2, phase3_increment)
        effective = {
            phase: _ramped_capacity(base[phase], original, limit)
            for phase, original, limit in zip(PHASES, source_plate, plate_limits)
        }
        reasons = ["CAPACITY_OVERRIDE_APPLIED"]
        if any(overrides[phase] == ZERO for phase in applied):
            reasons.append("CAPACITY_OVERRIDE_ZERO")
        if any(base[phase] is not None and effective[phase] is not None and
               effective[phase] < base[phase] for phase in PHASES):
            reasons.append("CAPACITY_OVERRIDE_REDUCED")
        if any(phase in active and limit > ZERO and (base[phase] is None or original == ZERO)
               for phase, original, limit in zip(PHASES, source_plate, plate_limits)):
            reasons.append("CAPACITY_OVERRIDE_RAMP_UNVERIFIED")
    elif overrides:
        reasons.append("CAPACITY_OVERRIDE_OUTSIDE_ACTIVE_PHASE")
    return tuple(effective.values()), {
        "scope": "override" if applied else "base",
        "applied_phases": applied,
        "base_by_phase": {phase: _text(value) for phase, value in base.items()},
        "effective_by_phase": {phase: _text(value) for phase, value in effective.items()},
        "reason_codes": reasons,
    }


def _rows(context, year, root, unit, balances, routes, refs):
    scope = context.scenario["scenario_version_id"]
    if root is None:
        if any(available for _, available, _, _ in balances):
            raise ValueError("PORT_CARGO_ROOT_MISSING")
        return []
    ledger = []
    for identity, available, handled, routed in balances:
        cargo_id = f"{root}/{year}/{identity}"
        parts = []
        for phase, part in handled.items():
            if part:
                parts.append(("physical", context.geography_id, part, phase))
        for route in routes:
            channel = route["channel_id"]
            if channel in routed:
                parts.append((channel, route["geography_id"], routed[channel], None))
        remainder = available - sum((part[2] for part in parts), ZERO)
        if remainder < ZERO:
            raise ValueError("PORT_ALLOCATION_EXCEEDS_POOL")
        parts.append(("unallocated", context.geography_id, remainder, None))
        fraction_used = ZERO
        for i, (channel, geography, amount, phase) in enumerate(parts):
            fraction = ZERO
            if available:
                fraction = (ONE - fraction_used if i == len(parts) - 1 else
                            (amount / available).quantize(Decimal("1e-18"), rounding=ROUND_DOWN))
                fraction_used += fraction
            allocation_id = f"port/{channel}/{cargo_id}" + (f"/{phase}" if phase else "")
            row = {"allocation_id": allocation_id, "cargo_slice_id": cargo_id,
                   "scenario_version_id": scope, "channel_id": channel, "geography_id": geography,
                   "year": year, "quantity": decimal_text(amount), "unit": unit,
                   "fraction": decimal_text(fraction), "linked_source_ids": refs}
            if phase is not None:
                row["phase_id"] = phase
            ledger.append(row)
    return ledger


def _activity_row(context, year, kind, value, unit, source, *, phase=None, reason=None, **fields):
    return {
        "scenario_ref": context.scenario["scenario_version_id"], "phase_id": phase, "year": year,
        "activity_type": kind, "site_id": context.geography_id, "amount": _text(value), "unit": unit,
        "status": "missing_input" if value is None else "illustrative", "source_ids": [source],
        "reason_codes": [reason] if reason else [], **fields,
    }


def _cargo_activity(context, ledger, source, routes):
    route_index = {route["channel_id"]: route for route in routes}
    for row in ledger:
        channel = row["channel_id"]
        route = route_index.get(channel)
        yield _activity_row(
            context, row["year"], "cargo_" + channel, quantity(row["quantity"]), row["unit"], source,
            phase=row.get("phase_id"), cargo_slice_id=row["cargo_slice_id"],
            route_id=route["route_id"] if route else None,
            origin=None, destination=(row["geography_id"] if channel != "unallocated" else None),
            allocation_ref=row["allocation_id"],
            reason="UNATTRIBUTED_CARGO" if channel == "unallocated" else "FS_MODEL_PROJECTION",
        )


def _construction(context, package, schedule, depth, config, source):
    assets = config.get("dredging_asset_ids", {})
    if (not isinstance(assets, dict) or assets.keys() - set(PHASES)
            or any(not isinstance(asset, str) or asset not in context.project["asset_ids"]
                   for asset in assets.values()) or len(set(assets.values())) != len(assets)):
        raise ValueError("INVALID_PORT_DREDGING_ASSET")
    keys = {"PH1": "T1", "PH2": f"T2-{abs(depth)}", "PH3": f"T3-after-{abs(depth)}"}
    dredging = package["dredging"]
    for phase, dates in schedule.items():
        key = keys[phase]
        years = range(dates["construction_start_year"], dates["operation_year"])
        distribution = dredging.get(key, {})
        median = distribution.get("p50")
        total_m3 = rounded(quantity(median)) if median is not None else None
        reference = dredging.get("T3-after-14", {}).get("p50")
        residual = None
        if phase == "PH3":
            if depth == -14:
                residual = ZERO
            elif reference is not None and total_m3 is not None and quantity(reference) <= total_m3:
                residual = rounded(total_m3 - quantity(reference))
        weights = [ONE] * len(years)
        volumes = partition(total_m3, weights) if total_m3 is not None else [None] * len(years)
        # Split constituent quantities first so the annual and stage totals agree.
        if residual is not None and total_m3 is not None:
            deepen = partition(residual, weights)
            other = partition(total_m3 - residual, weights)
            volumes = [a + b for a, b in zip(deepen, other)]
        else:
            deepen = [None] * len(years)
        for year, volume, add_depth in zip(years, volumes, deepen):
            if year not in context.years:
                continue
            asset = assets.get(phase, f"port-dredge/{phase}")
            yield _activity_row(
                context, year, "capital_dredging", volume, "m3", source, phase=phase,
                asset_id=asset, asset_is_project_registered=phase in assets,
                allocation_ref=f"port/dredge/{asset}/{year}", package_variant=key,
                reason="FS_CONCEPT_P50_EQUAL_TIMING" if volume is not None else "DREDGE_QUANTITY_MISSING",
                vertical_datum="LWS", depth_lws_m=-7 if phase == "PH1" else depth if phase == "PH2" else -14,
                stage_volume_range={name: decimal_text(quantity(val)) for name, val in distribution.items()},
                interval_kind="fs_engineering_quantiles" if distribution else None,
                components=({"residual_deepening_m3": _text(add_depth),
                             "basis": "depth_branch_median_difference_proxy" if depth == -12 else
                             "no_further_depth_change",
                             "included_in_amount": True} if phase == "PH3" else {}),
            )


def _maintenance(context, package, schedule, lives, year, depth, config, source, multiplier):
    selected = config.get("sediment_case")
    if selected is not None and selected not in ("none", "breakwater", "combined"):
        raise ValueError("INVALID_PORT_SEDIMENT_CASE")
    phase = next((p for p in reversed(PHASES) if _in_service(p, year, schedule, lives)), None)
    key = {"PH1": "T1", "PH2": f"T2-{abs(depth)}", "PH3": "T3"}.get(phase)
    distribution = package["sediment"].get(key, {}).get(selected, {})
    range_m3 = {name: rounded(quantity(value) * multiplier)
                for name, value in distribution.items() if name in ("p10", "p50", "p90")}
    value = range_m3.get("p50")
    return _activity_row(
        context, year, "maintenance_dredging_annualized", None if value is None else quantity(value),
        "m3", source, phase=phase, asset_id=f"port-dredge/{phase}" if phase else None,
        allocation_ref=f"port/maintenance_dredge/{year}",
        reason=("FS_SEDIMENT_SCREEN_ANNUALIZED" if value is not None else
                "EXISTING_MAINTENANCE_NOT_ESTABLISHED" if phase is None else "SEDIMENT_CASE_UNVERIFIED"),
        model_case=selected, vertical_datum="LWS",
        annual_volume_range={name: _text(q) for name, q in range_m3.items()},
        interval_kind="fs_engineering_quantiles" if range_m3 else None,
    )


def _trips(context, year, unit, volume, factors, source):
    assumptions = factors.get(unit)
    value, reason, sources = None, "TRUCK_CONVERSION_UNVERIFIED", [source]
    if volume is not None and assumptions is not None:
        ref = assumptions["source_id"]
        if not isinstance(ref, str) or not SOURCE_ID.fullmatch(ref):
            raise ValueError("INVALID_TRUCK_FACTOR_SOURCE")
        road, load, empty = (quantity(assumptions[k]) for k in
                             ("road_share", "units_per_loaded_trip", "empty_trips_per_loaded"))
        if road > ONE or load <= ZERO:
            raise ValueError("INVALID_TRUCK_CONVERSION")
        value, reason = rounded(volume * road / load * (ONE + empty)), "SCENARIO_TRUCK_CONVERSION"
        sources = sorted({source, ref})
    elif volume == ZERO:
        value, reason = ZERO, "NO_MODELED_PROJECT_CARGO"
    result = _activity_row(context, year, "truck_trips", value, "trip", source, reason=reason,
                           cargo_unit=unit, origin=None, destination=context.geography_id,
                           allocation_ref=f"port/truck/{unit}/{year}")
    result["source_ids"] = sources
    return result


def _vessel_calls(context, year, unit, amount, row, source):
    value, reason = None, "VESSEL_CALL_RATE_UNAVAILABLE"
    if amount is not None:
        actual = quantity(amount)
        calls_key, volume_key = (("activation_calls", "activation_tonnes") if unit == "ton" else
                                 ("terminal_calls_equivalent", "teu_total"))
        if actual == ZERO:
            value, reason = ZERO, "NO_MODELED_PROJECT_CARGO"
        elif row is not None and row[calls_key] is not None and quantity(row[volume_key]) > ZERO:
            expected = quantity(row[volume_key])
            calls = quantity(row[calls_key])
            value = calls if actual == expected else rounded(calls * actual / expected)
            reason = "FS_IMPORTED_VESSEL_CALLS" if actual == expected else "FS_SCALED_VESSEL_CALLS"
    return _activity_row(context, year, "vessel_calls_equivalent", value, "call", source, reason=reason,
                         cargo_unit=unit, allocation_ref=f"port/vessel/{unit}/{year}")


def _gate(params, source_timing, schedule, annual, nameplate):
    if "PH2" not in schedule:
        return {"status": "not_applicable", "reason_code": "PH2_INACTIVE"}
    threshold = params.get("phase3_utilization_gate", activity=True)
    if threshold is not None and not ZERO < threshold <= ONE:
        raise ValueError("INVALID_PH3_UTILIZATION_GATE")
    qualifying = []
    if threshold is not None and nameplate > ZERO:
        for year, entries in annual.items():
            potential = entries["TEU"]["kendal_potential"]
            if (int(year) >= schedule["PH2"]["operation_year"] and potential is not None
                    and quantity(potential) >= threshold * nameplate):
                qualifying.append(int(year))
    return {
        "status": "computed", "source_trigger_year": source_timing["utilization_trigger_year"],
        "source_first_operation": source_timing["first_operation"],
        "scheduled_operation": schedule.get("PH3", {}).get("operation_year"),
        "scheduled_case_policy": "imported_fs_gate_and_fixed_schedule_under_shocks",
        "threshold": _text(threshold), "first_year_meeting_override_screen": next(iter(qualifying), None),
        "screen_reason_code": "THRESHOLD_NOT_CONFIGURED" if threshold is None else None,
    }


def _series_row(context, year, row, capacities, controls, refs, routes, other):
    multiplier, roots = controls
    bulk_cap, ph2_cap, ph3_cap = capacities
    terminal_cap = None if ph2_cap is None or ph3_cap is None else ph2_cap + ph3_cap
    empty = {"ton": None, "TEU": None}
    if row is None:
        amounts = {"ton": ZERO if bulk_cap == ZERO else None, "TEU": ZERO if terminal_cap == ZERO else None}
        reasons, balances, pools, potential = ["OUTSIDE_SOURCE_HORIZON"], empty, empty, None
    else:
        loads = phase_loads(row, (ph2_cap, ph3_cap), multiplier)
        container = None if loads is None else terminal_balances(row, other, loads, multiplier)
        bulk = None if bulk_cap is None else bulk_balances(row, bulk_cap, multiplier)
        balances = {"ton": bulk, "TEU": container}
        amounts = {unit: None if rows is None else sum((sum(r[2].values()) for r in rows), ZERO)
                   for unit, rows in balances.items()}
        pools = {"ton": rounded(quantity(row["activation_tonnes"]) * multiplier),
                 "TEU": None if not row["teu_pools"] else
                 sum((rounded(quantity(r["pool_teu"]) * multiplier) for r in row["teu_pools"]), ZERO)}
        potential = (rounded(quantity(row["teu_potential"]) * multiplier)
                     if row["teu_pools"] else None)
        reasons = []
    ledger, diagnostics = [], {}
    for unit, capacity in (("ton", bulk_cap), ("TEU", terminal_cap)):
        balance = balances[unit]
        ledger.extend(_rows(context, year, roots.get(unit), unit, balance or (), routes, refs))
        phase_amounts = {p: sum((part.get(p, ZERO) for _, _, part, _ in (balance or ())), ZERO)
                         for p in (("PH1",) if unit == "ton" else ("PH2", "PH3"))}
        diagnostics[unit] = {
            "market_demand": _text(pools[unit]), "physical": _text(amounts[unit]),
            "effective_capacity": _text(capacity), "capacity_by_phase":
            ({"PH1": _text(bulk_cap)} if unit == "ton" else {"PH2": _text(ph2_cap), "PH3": _text(ph3_cap)}),
            "handled_by_phase": {p: _text(x) if amounts[unit] is not None else None
                                 for p, x in phase_amounts.items()},
            "kendal_potential": _text(potential) if unit == "TEU" else None,
            "unroutable_cohorts": (sum(1 for _, size, _, routed in balance if size and not routed)
                                  if balance is not None else None),
            "reason_codes": reasons + (["TEU_POOL_UNOBSERVED_IN_SOURCE"] if row is not None and
                                      unit == "TEU" and pools[unit] is None else []),
        }
    return diagnostics, ledger


def _source_envelope(indices, year):
    if len(indices) != 3 or any(year not in index for index in indices.values()):
        return None
    rows = {name: index[year] for name, index in indices.items()}
    return {
        "kind": "fs_market_cases",
        "throughput_teu": {name: _text(quantity(row["teu_total"])) for name, row in rows.items()},
        "throughput_bulk_ton": {name: _text(quantity(row["activation_tonnes"])) for name, row in rows.items()},
    }


def _point(context, key, value, unit, refs, *, year=None, phase=None, reason=None):
    return metric(context, key, value, unit, METHOD, year=year, phase_id=phase, source_ids=refs,
                  status="illustrative" if value is not None else "missing_input",
                  reason_codes=[reason] if reason else ["FS_MODEL_PROJECTION"])


def run_port(context, config):
    package = config["port_package"]
    if package["method_id"] != METHOD or package["source"]["access"] != "local_only":
        raise ValueError("INVALID_PORT_PACKAGE")
    market = config.get("market_case", "base")
    if package.get("package_hash") != package_hash(package):
        raise ValueError("PORT_NORMALIZED_HASH_MISMATCH")
    depth = context.scenario["option_depth_lws_m"]
    if depth is None:
        depth = config.get("comparison_depth_lws_m")
    branch = branch_key(depth, market)
    selected = _calendar(package["annual"][branch])
    other_branch = branch_key(-14 if depth == -12 else -12, market)
    other = _calendar(package["annual"][other_branch]) if other_branch in package["annual"] else {}
    bands = {label: _calendar(package["annual"][key]) for label in ("low", "base", "high")
             if (key := branch_key(depth, label)) in package["annual"]}
    definition = package["depths"][str(-depth)]
    t2, t3 = (quantity(definition[k]) for k in ("t2_effective_teu", "t3_effective_teu"))
    if t3 < t2:
        raise ValueError("PORT_PHASE_CAPACITY_REGRESSION")
    unshifted = context.scenario["phase_schedule"]
    expected = port_schedule(package, depth, market, len(unshifted))
    if unshifted != expected:
        raise ValueError("PORT_SCHEDULE_DIFFERS_FROM_SOURCE")
    params = Parameters(context.scenario, context.inputs.get("finance", {}), config)
    schedule = actual_schedule(params)
    delay = int(params.get("operation_delay_years", 0))
    multiplier = quantity(params.get("demand_multiplier", 1))
    sediment_multiplier = quantity(params.get("sediment_multiplier", 1))
    bulk = quantity(package["timing"]["t1_max_tonnes_year"])
    nameplate = dict(zip(PHASES, (bulk, t2, t3)))
    overrides = _capacity_overrides(config)
    lives, roots = _lives(config), _cargo_roots(context, config)
    truck_factors = config.get("truck_factors", {})
    if (not isinstance(truck_factors, dict) or truck_factors.keys() - {"ton", "TEU"}
            or any(not isinstance(factors, dict) for factors in truck_factors.values())):
        raise ValueError("INVALID_TRUCK_FACTORS")
    require_geography(context.geography_id)
    routes = [{**route, "route_id": identifier} for route, identifier in
              zip(_routes(config), ("tanjung-emas", "batang"))]
    if len({r["geography_id"] for r in routes} | {context.geography_id}) != 3:
        raise ValueError("PORT_ROUTES_REQUIRE_DISTINCT_GEOGRAPHY")
    source = package["source"]["source_id"]
    # The project package is versioned separately from the November baseline.
    refs = [source] if any(row["source_id"] == source for row in context.snapshot["source_records"]) else []

    metrics, ledger, annual, missing, activities = [], [], {}, [], []
    for year in context.years:
        capacities, capacity_evidence = _capacity(year, delay, schedule, lives, selected, nameplate,
                                                  overrides)
        entry, rows = _series_row(context, year, selected.get(year), capacities,
                                  (multiplier, roots), refs, routes, other.get(year))
        entry["capacity_evidence"] = capacity_evidence
        entry["source_scenario_range"] = _source_envelope(bands, year)
        annual[str(year)] = entry
        ledger.extend(rows)
        if any(entry[unit]["physical"] is None for unit in ("ton", "TEU")):
            missing.append(year)
        applied = set(capacity_evidence["applied_phases"])
        for measure, unit, field in (("market_demand", "TEU", "market_demand"),
                                     ("throughput", "TEU", "physical"),
                                     ("throughput_bulk", "ton", "physical"),
                                     ("capacity", "TEU", "effective_capacity")):
            value = entry[unit][field]
            reason = None if value is not None else (
                next(iter(entry[unit]["reason_codes"]), "OPERATING_CAPACITY_UNAVAILABLE")
            )
            relevant = {"PH1"} if unit == "ton" else {"PH2", "PH3"}
            if value is not None and field != "market_demand" and applied & relevant:
                reason = "CAPACITY_OVERRIDE_APPLIED"
            metrics.append(_point(context, measure, value, unit, refs, year=year, reason=reason))
        for unit in ("ton", "TEU"):
            physical = entry[unit]["physical"]
            amount = None if physical is None else quantity(physical)
            activities.append(_trips(context, year, unit, amount, truck_factors, source))
            activities.append(_vessel_calls(context, year, unit, physical, selected.get(year), source))
        activities.append(_maintenance(context, package, schedule, lives, year, depth, config, source,
                                       sediment_multiplier))

    activities.extend(_construction(context, package, schedule, depth, config, source))
    activities.extend(_cargo_activity(context, ledger, source, routes))
    first = next(iter(schedule.values()), {}).get("operation_year")
    if first is not None:
        metrics.append(_point(context, "operation_year", first, "tahun", refs))
    else:
        metrics.append(metric(context, "operation_year", None, "tahun", METHOD, source_ids=refs,
                              status="not_applicable", reason_codes=["NO_PROJECT_PHASES"]))
    for phase, dates in schedule.items():
        metrics.append(_point(context, "operation_year", dates["operation_year"], "tahun", refs, phase=phase))
    reasons = {"FS_IMPORTED_MODEL", "EXISTING_KENDAL_OPERATIONS_NOT_IN_PACKAGE"}
    if any(entry["TEU"]["unroutable_cohorts"] for entry in annual.values()):
        reasons.add("PORT_ROUTE_BALANCE_UNVERIFIED")
    if any(entry["TEU"]["market_demand"] is None for entry in annual.values()):
        reasons.add("MARKET_COVERAGE_INCOMPLETE")
    if set(schedule) - set(lives):
        reasons.add("ASSET_LIFE_UNVERIFIED")
    if missing:
        reasons.add("OPERATING_YEARS_INCOMPLETE")
    return module_result(metrics, {
        "status": "partial", "reason_codes": sorted(reasons),
        "schedule": list(schedule.values()), "annual": annual, "routes": routes,
        "activity_rows": activities, "coverage": {"missing_years": missing,
                                                 "covered_years": [y for y in context.years if y not in missing]},
        "source": package["source"], "package_hash": package["package_hash"],
        "capacity_overrides": {
            "scope": "override" if overrides else "base",
            "values": {phase: _text(value) for phase, value in overrides.items()},
            "base_nameplate": {phase: _text(value) for phase, value in nameplate.items()},
            "units": {"PH1": "ton/year", "PH2": "TEU/year", "PH3": "TEU/year"},
            "ph3_basis": "total_post_phase3",
        },
        "market_case": market, "comparison_depth_lws_m": depth,
        "program_horizon": {"source_start_year": min(selected), "source_end_year": max(selected),
                            "scenario_start_year": context.years.start,
                            "scenario_end_year": context.years.stop - 1},
        "horizons": horizon_summary(metrics, first, context.years.stop - 1, context.geography_id),
        "ph3_trigger": _gate(params, definition["t3_timing_by_market"][market], schedule, annual, t2),
    }, validate_ledger(ledger) if not missing else ())
