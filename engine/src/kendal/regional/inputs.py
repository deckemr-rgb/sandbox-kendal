"""Read the common scenarios, cash flows and activity without rebuilding SB-12 or SB-21."""

from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

from kendal.contract import TOLERANCE, validate, validate_ledger


ZERO, ONE = Decimal(0), Decimal(1)
CASH_KEYS = ("capex", "opex", "revenue")
TARIFFS = {"TEU": "tariff_teu_idr", "ton": "tariff_bulk_idr"}
BANDS = ("kendal", "rest_jateng", "outside_jateng")


def number(value):
    if isinstance(value, bool):
        raise ValueError("Expected a decimal")
    try:
        value = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError("Expected a decimal") from exc
    if not value.is_finite():
        raise ValueError("Expected a finite decimal")
    return value


def nonnegative(value):
    value = number(value)
    if value < ZERO:
        raise ValueError("Expected a nonnegative decimal")
    return value


def share(value):
    value = nonnegative(value)
    if value > ONE:
        raise ValueError("Expected a share between zero and one")
    return value


@dataclass(frozen=True)
class Datum:
    value: Decimal | None
    reasons: tuple = ()
    sources: tuple = ()
    assumptions: tuple = ()


def derived(value, *inputs, reason=None):
    return Datum(
        value,
        tuple(sorted({r for item in inputs for r in item.reasons} | ({reason} if reason else set()))),
        tuple(sorted({ref for item in inputs for ref in item.sources})),
        tuple(sorted({ref for item in inputs for ref in item.assumptions})),
    )


def missing(reason):
    return Datum(None, (reason,))


def unavailable(*inputs):
    missing_inputs = [item for item in inputs if item.value is None]
    return derived(None, *missing_inputs) if missing_inputs else None


def summed(inputs):
    return unavailable(*inputs) or derived(sum((a.value for a in inputs), ZERO), *inputs)


class Evidence:
    def __init__(self, context, config):
        records = context.snapshot["source_records"]
        self.synthetic_ids = {r["source_id"] for r in records
                              if r["access"] == "synthetic" and r["evidence_class"] == "synthetic"}
        self.allowed = (
            context.snapshot["license_scope"] == "synthetic"
            and context.project["data_status"] == "synthetic"
        )
        # The frozen demo has one source for all namespace defaults.
        default_ids = sorted(self.synthetic_ids) if len(self.synthetic_ids) == 1 else []
        self.model_ids = config.get("source_ids", default_ids)

    def check(self, source_ids):
        return (self.allowed and isinstance(source_ids, (list, tuple)) and bool(source_ids)
                and all(isinstance(ref, str) and ref in self.synthetic_ids for ref in source_ids))

    def datum(self, value, reason=None):
        if not self.check(self.model_ids):
            return missing("EVIDENCE_WITHHELD")
        return Datum(value, (reason,) if reason else (), tuple(sorted(set(self.model_ids))))

    def assumption(self, scenario, key, default=None, *, converter=nonnegative):
        row = next((row for row in scenario["assumptions"] if row["variable_id"] == key), None)
        if row is None:
            if default is None:
                return missing(f"{key.upper()}_MISSING")
            try:
                return self.datum(converter(default))
            except ValueError:
                return missing(f"{key.upper()}_INVALID")
        if not self.check(row["source_ids"]) or row["verification_status"] != "synthetic":
            return missing("EVIDENCE_WITHHELD")
        if row["unit"].startswith("IDR") and row.get("price_basis") != f'IDR real {scenario["real_base_year"]}':
            return missing("ASSUMPTION_PRICE_BASIS_MISMATCH")
        try:
            value = converter(row["value"]) if row["value"] is not None else None
        except ValueError:
            return missing(f"{key.upper()}_INVALID")
        return Datum(value, (f"{key.upper()}_MISSING",) if value is None else (),
                     tuple(sorted(set(row["source_ids"]))), (row["assumption_id"],))


class Drivers:
    def __init__(self, context, config, evidence):
        self.context, self.config, self.evidence = context, config, evidence
        self.finance = context.inputs.get("finance", {})
        self.scenarios = (context.scenario, context.baseline)
        self.financial_rows = defaultdict(list)
        for row in context.upstream.get("finance", {}).get("metrics", ()):
            if (row.get("metric_id") in CASH_KEYS and row.get("year") in context.years
                    and row.get("geography_id") == context.geography_id
                    and row.get("beneficiary_group_id") is None):
                self.financial_rows[row.get("scenario_version_id"), row["year"], row["metric_id"]].append(row)
        self.ledgers = (
            self._activity(context.activity, context.scenario),
            self._activity(context.baseline_activity, context.baseline),
        )
        self.timings = tuple(self._timing(scenario) for scenario in self.scenarios)
        self.capex_fallbacks = tuple(self._construction(scenario, timing)
                                     for scenario, timing in zip(self.scenarios, self.timings, strict=True))

    def _activity(self, rows, scenario):
        try:
            validate_ledger(rows)
            if any(row["scenario_version_id"] != scenario["scenario_version_id"] for row in rows):
                raise ValueError("Different scenario")
            annual = defaultdict(list)
            for row in rows:
                if "cargo_slice_id" in row and row["channel_id"] in {"physical", "competitor", "alternate_route"}:
                    annual[row["year"]].append(row)
            return annual
        except ValueError:
            return None

    def _timing(self, scenario):
        delay = self.evidence.assumption(scenario, "operation_delay_years", ZERO)
        if delay.value is None:
            return delay, {}
        if delay.value != delay.value.to_integral_value():
            return missing("OPERATION_DELAY_YEARS_INVALID"), {}
        shift = int(delay.value)
        return delay, {
            row["phase_id"]: (row["construction_start_year"] + shift, row["operation_year"] + shift)
            for row in scenario["phase_schedule"]
        }

    def _construction(self, scenario, timing):
        delay, schedule = timing
        if delay.value is None:
            return delay, {}
        if not schedule:
            return self.evidence.datum(ZERO, "NO_CONSTRUCTION_PHASE"), {}
        assets = self.finance.get("assets", self.context.project["annual_cashflow_inputs"].get("assets"))
        if not assets:
            return missing("CAPEX_ASSETS_MISSING"), {}
        scale = self.evidence.assumption(scenario, "capex_multiplier", ONE)
        fx = self.evidence.assumption(scenario, "fx_multiplier", ONE)
        if absent := unavailable(scale, fx):
            return absent, {}
        annual = defaultdict(lambda: ZERO)
        seen, covered = set(), set()
        try:
            for asset in assets:
                phase = asset["phase_id"]
                if phase not in schedule or asset.get("depth_path") not in (None, scenario["option_depth_lws_m"]):
                    continue
                if asset["asset_id"] in seen or asset["asset_id"] not in self.context.project["asset_ids"]:
                    raise ValueError("Invalid asset identity")
                seen.add(asset["asset_id"])
                covered.add(phase)
                start, operation = schedule[phase]
                cost = nonnegative(asset["capex_idr"]) * scale.value * fx.value
                for year in range(start, operation):
                    annual[year] += cost / (operation - start)
        except (KeyError, TypeError, ValueError):
            return missing("CAPEX_ASSETS_INVALID"), {}
        if covered != set(schedule):
            return missing("CAPEX_ASSETS_MISSING"), {}
        return derived(ZERO, self.evidence.datum(ZERO), delay, scale, fx, reason="CAPEX_ASSET_PROXY"), annual

    def _finance(self, scenario, year, key):
        rows = self.financial_rows[scenario["scenario_version_id"], year, key]
        if not rows:
            return None
        program = [row for row in rows if row.get("phase_id") is None]
        rows = program or rows
        if len({row.get("phase_id") for row in rows}) != len(rows):
            return missing("FINANCE_POINT_DUPLICATE")
        parts, signs = [], set()
        known = {a["assumption_id"]: a for a in scenario["assumptions"]}
        for row in rows:
            try:
                validate("MetricPoint", row)
            except ValueError:
                return missing("FINANCE_POINT_INVALID")
            if row["unit"] != "IDR" or row.get("price_basis") != f'IDR real {scenario["real_base_year"]}':
                return missing("FINANCE_BASIS_MISMATCH")
            refs = row["source_ids"]
            used = set(row["assumption_ids"])
            if ((refs and not self.evidence.check(refs)) or not used <= known.keys()
                    or any(not self.evidence.check(known[a]["source_ids"])
                           or known[a]["verification_status"] != "synthetic" for a in used)):
                return missing("EVIDENCE_WITHHELD")
            if row["value"] is None:
                reason = {"failed": "FINANCE_POINT_FAILED", "not_applicable": "FINANCE_POINT_NOT_APPLICABLE"}
                return derived(None, Datum(None, sources=tuple(refs), assumptions=tuple(used)),
                               reason=reason.get(row["status"], "INPUT_MISSING"))
            if row["status"] != "illustrative" or not self.evidence.check(refs):
                return missing("EVIDENCE_WITHHELD")
            try:
                amount = number(row["value"])
                if key == "revenue" and amount < ZERO:
                    return missing("FINANCE_SIGN_INVALID")
            except ValueError:
                return missing("FINANCE_POINT_INVALID")
            # Financial expense series may be signed cash outflows.
            parts.append(Datum(abs(amount), sources=tuple(refs), assumptions=tuple(used)))
            if amount:
                signs.add(amount < ZERO)
        if len(signs) > 1:
            return missing("FINANCE_SIGN_INVALID")
        return summed(parts)

    def _tariff_value(self, scenario, row, quantity):
        tariff_key = TARIFFS.get(row["unit"])
        if tariff_key is None:
            return missing("ACTIVITY_UNIT_UNSUPPORTED")
        if not self.evidence.check(row["linked_source_ids"]):
            return missing("EVIDENCE_WITHHELD")
        tariff = self.evidence.assumption(scenario, tariff_key)
        if tariff.value is None:
            return tariff
        trace = Datum(ZERO, sources=tuple(row["linked_source_ids"]))
        return derived(quantity * tariff.value, tariff, trace)

    def _minimum_operation(self, scenario, year, key):
        try:
            amount = nonnegative(self.finance[f"baseline_annual_{key}_idr"])
            growth = self.evidence.assumption(scenario, "baseline_growth", ZERO, converter=number)
            if growth.value is None:
                return growth
            if growth.value < -ONE:
                return missing("BASELINE_GROWTH_INVALID")
            return derived(amount * (ONE + growth.value) ** (year - scenario["start_year"]),
                           self.evidence.datum(ZERO), growth, reason="MINIMUM_OPERATION_PROXY")
        except (KeyError, ValueError, InvalidOperation):
            return missing(f"{key.upper()}_INPUT_MISSING")

    def cash(self, side, year):
        scenario = self.scenarios[side]
        points = {key: self._finance(scenario, year, key) for key in CASH_KEYS}
        delay, schedule = self.timings[side]
        if points["capex"] is None:
            trace, annual = self.capex_fallbacks[side]
            points["capex"] = trace if trace.value is None else derived(annual.get(year, ZERO), trace)
        ledger = self.ledgers[side]
        physical = [row for row in (ledger or {}).get(year, ()) if row["channel_id"] == "physical"
                    and row["geography_id"] == self.context.geography_id]
        minimum = not schedule or year < min(op for _, op in schedule.values())
        if points["revenue"] is None:
            if ledger is None:
                points["revenue"] = missing("ACTIVITY_LEDGER_INVALID")
            elif physical:
                revenue = summed([self._tariff_value(scenario, row, number(row["quantity"]))
                                  for row in physical])
                points["revenue"] = derived(revenue.value, revenue, reason="REVENUE_FROM_ACTIVITY")
            elif delay.value is None:
                points["revenue"] = delay
            elif minimum:
                points["revenue"] = self._minimum_operation(scenario, year, "revenue")
            else:
                points["revenue"] = missing("PHYSICAL_ACTIVITY_MISSING")
        if points["opex"] is None:
            if minimum and not physical and delay.value is not None:
                points["opex"] = self._minimum_operation(scenario, year, "opex")
            else:
                revenue = points["revenue"]
                cost_share = self.evidence.assumption(scenario, "opex_share", self.finance.get("opex_share"),
                                                      converter=share)
                points["opex"] = unavailable(revenue, cost_share) or derived(
                    revenue.value * cost_share.value, revenue, cost_share, reason="OPEX_REVENUE_PROXY")
        return points

    def public_alternative(self, year):
        specified = self.config.get("alternate_public_spending")
        if specified is not None:
            sides = tuple(s["scenario_version_id"] for s in self.scenarios)
            try:
                if specified and any(key not in specified for key in sides):
                    return missing("PUBLIC_COUNTERFACTUAL_MISSING")
                project, baseline = (nonnegative(specified.get(key, {}).get(str(year), ZERO)) for key in sides)
                return self.evidence.datum(baseline - project, "PUBLIC_SPEND_SCHEDULE")
            except (AttributeError, ValueError):
                return missing("PUBLIC_SPEND_SCHEDULE_INVALID")
        (delay, schedule), (baseline_delay, baseline_schedule) = self.timings
        if absent := unavailable(delay, baseline_delay):
            return absent
        starts = [(min(start for start, _ in phases.values()) if phases else None)
                  for phases in (schedule, baseline_schedule)]
        if starts[0] == starts[1] or year not in starts:
            return self.evidence.datum(ZERO)
        if schedule and baseline_schedule:
            return missing("PUBLIC_COUNTERFACTUAL_MISSING")
        no_project = self.context.baseline if schedule else self.context.scenario
        alternative = self.evidence.assumption(no_project, "alternate_public_spend_idr")
        if alternative.value is None:
            return alternative
        return derived(alternative.value if schedule else -alternative.value, alternative, delay,
                       baseline_delay, reason="PUBLIC_SPEND_ONE_OFF_PROXY")

    def _unchanged_activity(self, year):
        if all(delay.value is not None and all(year < op for _, op in schedule.values())
               for delay, schedule in self.timings):
            return True
        project, baseline = self.scenarios
        keys = ("phase_schedule", "option_depth_lws_m", "shocks", "seed")
        return all(project[k] == baseline[k] for k in keys) and (
            {a["variable_id"]: a["value"] for a in project["assumptions"]} ==
            {a["variable_id"]: a["value"] for a in baseline["assumptions"]}
        )

    def displacement(self, year, revenue, baseline_revenue):
        project, baseline = self.ledgers
        if project is None or baseline is None:
            return {"kendal": missing("ACTIVITY_LEDGER_INVALID")}
        new_rows, old_rows = project.get(year, []), baseline.get(year, [])
        all_rows = new_rows + old_rows
        if any(not self.evidence.check(row["linked_source_ids"]) for row in all_rows):
            return {"kendal": missing("EVIDENCE_WITHHELD")}
        if not new_rows or not old_rows:
            if self._unchanged_activity(year) and revenue.value is not None and revenue.value == baseline_revenue.value:
                return {"kendal": derived(ZERO, revenue, baseline_revenue, reason="NO_MODELED_ACTIVITY_CHANGE")}
            return {"kendal": missing("DISPLACEMENT_ACTIVITY_PAIR_MISSING")}

        def tally(rows):
            physical, competitors, channels = defaultdict(list), defaultdict(list), {}
            for row in rows:
                cargo = (row["cargo_slice_id"], row["unit"])
                if row["channel_id"] == "physical":
                    if row["geography_id"] == self.context.geography_id:
                        physical[cargo].append(row)
                else:
                    key = cargo + (row["geography_id"],)
                    channel = row["channel_id"]
                    if number(row["quantity"]) and channels.setdefault(key, channel) != channel:
                        raise ValueError("Duplicate competing route across channels")
                    competitors[key].append(row)
            return physical, competitors

        def quantity(rows):
            return sum((number(row["quantity"]) for row in rows), ZERO)

        try:
            new, new_routes = tally(new_rows)
            old, old_routes = tally(old_rows)
        except ValueError:
            return {"kendal": missing("ACTIVITY_LEDGER_INVALID")}
        routes = self.config.get("route_geographies", {})
        if not isinstance(routes, dict):
            return {"kendal": missing("DISPLACEMENT_GEOGRAPHY_MISSING")}
        aliases = {self.context.geography_id: "kendal", "33-rest": "rest_jateng",
                   "outside-33": "outside_jateng"}
        by_band = defaultdict(list)
        for cargo in sorted(new.keys() | old.keys()):
            new_physical, old_physical = new[cargo], old[cargo]
            moved = quantity(new_physical) - quantity(old_physical)
            if not moved:
                continue
            # The reverse direction credits evidenced route gains when Kendal loses cargo.
            losing, other, receiving = (old_routes, new_routes, self.context.baseline) if moved > ZERO else (
                new_routes, old_routes, self.context.scenario)
            declines = [(key, quantity(rows) - quantity(other[key]))
                        for key, rows in sorted(losing.items()) if key[:2] == cargo]
            declines = [(key, loss) for key, loss in declines if loss > ZERO]
            total = sum((loss for _, loss in declines), ZERO)
            for key, loss in declines:
                geo = routes.get(key[2], key[2])
                band = aliases.get(geo) if isinstance(geo, str) else None
                if band is None or (key[2] in aliases and geo != key[2]):
                    return {"kendal": missing("DISPLACEMENT_GEOGRAPHY_MISSING")}
                evidence_rows = new_physical + old_physical + losing[key] + other[key]
                # Spread a binding matched-volume cap proportionally across losing routes.
                attributed = (ONE if moved > ZERO else -ONE) * loss * min(abs(moved), total) / total
                amount = self._tariff_value(receiving, losing[key][0], attributed)
                refs = tuple(ref for row in evidence_rows for ref in row["linked_source_ids"])
                by_band[band].append(derived(amount.value, amount, Datum(ZERO, sources=refs),
                                             reason="DISPLACEMENT_MATCHED_ACTIVITY_PROXY"))
        compared = derived(ZERO, Datum(ZERO, sources=tuple(
            ref for row in all_rows for ref in row["linked_source_ids"]
        )), reason="DISPLACEMENT_MATCHED_ACTIVITY_PROXY")
        return {band: summed(by_band[band]) if by_band[band] else compared for band in BANDS}


def same_basis(context):
    return (context.scenario["currency"] == "IDR" and context.scenario["price_mode"] == "real"
            and context.scenario["snapshot_id"] == context.snapshot["snapshot_id"]
            and context.scenario["project_version"] == context.project["project_version"]
            and all(context.scenario[key] == context.baseline[key]
                    for key in ("currency", "price_mode", "real_base_year", "start_year", "end_year",
                                "snapshot_id", "project_version")))
