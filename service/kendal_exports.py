"""Construct one local-report projection, then render it without rounding."""

from collections import Counter
from collections.abc import Mapping
import csv
from decimal import Decimal, localcontext
from html import escape
import io
import json
import re

from kendal.contract import canonical_json, decimal_text

from .kendal_validation import DECIMAL, FEATURE_ID, PHASE_IDS, SHA256, catalog_schedule, decimal, identifier

DENIED = frozenset(("restricted", "private", "sensitive", "confidential", "unverified",
                    "unknown", "rights_unknown", "unconfirmed", "not_disclosed", "withheld", "blocked", "none",
                    "prohibited", "no_export", "export_blocked", "not_exportable"))
AUTHORIZED = frozenset(("open", "synthetic", "public", "local_only", "local_authorized",
                        "open_metadata_only", "reference_only"))
ACCESS_FIELDS = ("access", "rights", "license_scope", "export_scope", "licence_scope", "visibility",
                 "publication_scope")
LINEAGE_FIELDS = ("source_id", "source_ids", "linked_source_ids", "source_ref", "source_refs",
                  "source", "sources", "evidence", "annual_evidence")
STRESS_FACTORS = frozenset(("capex", "opex", "kurs", "tarif", "permintaan", "sedimen", "wacc",
                          "diskonto", "keterlambatan", "kapasitas", "kontingensi"))
STRESS_SCENARIOS = frozenset(("rencana", "rendah", "tengah", "tinggi", "base", "low", "high",
                            "tanpa-muatan-jangkar"))
CURVE_FIELDS = ("kedalaman", "faktor", "fnpv", "firr")
TORNADO_FIELDS = ("faktor_rendah", "faktor_tinggi", "rendah", "tinggi", "span")
WORLDCOVER_CLASSES = frozenset(("10", "20", "30", "40", "50", "60", "70", "80", "90", "95", "100"))
SEDIMENT_MODELS = ("none", "breakwater", "combined")
SEDIMENT_STRESS_KINDS = ("deterministic_scenario_endpoints", "fs_engineering_quantile_endpoints")
WITHHELD_POINT = {"value": None, "status": "missing_input", "reason_codes": ["EVIDENCE_WITHHELD"]}
LOCAL_PATH = re.compile(
    r"(?i)(?:\bfile:|\b[A-Z]:[\\/]|\\\\|(?:^|[\s'\"(])(?:\.{1,2}[\\/]|/(?:home|mnt|tmp|var|users|etc|srv|opt|root|app|data|workspace|volumes|run)(?:[\\/]|$)))"
)
SHEET_CELL = re.compile(r"[A-Za-z0-9_ ]{1,31}![A-Z]{1,3}[0-9]{1,7}(?::[A-Z]{1,3}[0-9]{1,7})?")
# The model emits JSON document pointers alongside workbook cell coordinates.
DOCUMENT_POINTER = re.compile(r"/(?:kasus|ecba|fiskal|kelembagaan|sensitivitas|tornado|banding_jadwal_sepadan|penahanan_tahap3|annual)(?:/[A-Za-z0-9_.%+ -]{1,48}){0,8}")
GEO_ID = re.compile(r"(?:[0-9]{2}(?:\.[0-9]{2,4}){0,3}|[0-9]{4,14}|outside|unallocated|kendal|jateng|33-rest|outside-33|ID|luar[-_]kendal|luar[-_]jateng|outside[-_]kendal|outside[-_]jateng)")
POINT_FIELDS = frozenset((
    "metric_id", "scenario_ref", "scenario_version_id", "year", "period", "phase_id", "geography_id",
    "beneficiary_id", "beneficiary_group_id", "layer_id", "unit", "basis", "price_basis", "value",
    "status", "interval_kind", "method_id", "assumption_ids", "source_ids", "reason_codes",
    "reason_code", "interval", "evidence", "aggregation", "minimum_year", "year_of_minimum",
    "roots_percent", "root_count", "min_year", "peak_year", "gap_year",
    "remaining_funding_gap_year", "lower", "upper", "range_position", "range_label", "reason",
    "verification", "evidence_class", "source_id", "case_id", "assumption_id", "proposal_ref",
    "published_value", "recalculation_reason_codes",
    "baseline", "scenario", "delta", "baseline_status", "scenario_status", "delta_status",
    "baseline_reason_codes", "scenario_reason_codes", "delta_reason_codes", "baseline_ref", "recipient_id",
    "kind", "q10", "q50", "q90", "p10", "p50", "p90", "min", "max", "mean", "median", "sample_count",
    "price_basis", "lower_bound", "upper_bound",
))
DETAIL_FIELDS = POINT_FIELDS | frozenset((
    "status", "message", "check", "source", "sources", "scope", "package_hash", "package_id",
    "currency", "base_year", "effective_at", "as_of_model", "code_ref", "review_state",
    "commercial_year", "construction_start", "construction_start_year", "construction_years",
    "construction_end", "construction_end_year", "operation_year", "operation_start_year", "end_year",
    "start_year", "open_year", "year_start", "year_end", "scheduled_year", "trigger_year", "calendar_year",
    "from_year", "through_year", "years", "covered_years", "source_start_year", "source_end_year",
    "scenario_start_year", "scenario_end_year", "completion_year", "asset_life_years", "retirement_year",
    "phase_ids", "phase2_depth_lws", "comparison_depth_lws_m", "market_case", "status_code",
    "verified", "provided", "matched", "count", "matched_rows", "max_difference", "expected",
    "computed", "reference", "difference", "tolerance", "actual", "absolute_difference",
    "delta", "normalization", "discount_percent", "missing_components", "rate_unit_in_curves",
    "money_unit", "tornado_factor_basis",
    "model_id", "cutoff_at", "seed", "training_period", "backtest", "training_years", "holdout",
    "n_obs", "observations_count", "observation_count", "forecast", "benchmark", "selected_model",
    "test_count", "coverage", "missing_years", "program_horizon", "ph3_trigger", "schedule",
    "triggered", "eligible", "utilization", "threshold", "required_years", "status_reason", "horizons",
    "intervals", "fallback", "mae", "rmse", "bias", "mape", "smape", "size", "prediction",
    "financial", "social", "economic", "environmental", "dimension", "timing", "monitoring",
    "responsible_party", "beneficiary", "burden", "mitigation", "aggregation", "warnings", "gaps", "controls", "reason", "status_reason",
    "design_depth_lws", "depth_lws", "capital_dredging_m3", "maintenance_dredging_m3",
    "decision", "threshold", "rate_fraction", "capex_real_idr", "capex_nominal_idr",
    "method", "mismatched_years", "review_state", "facility", "publication_status",
    "geography_version", "revc_snapshot_id", "revc_manifest_hash", "publication_scope",
    "economic_scope", "finance_case_id", "fiscal_perspective", "provincial_subtotal", "district_level",
    "village_level", "county_proxy", "rest_of_province", "outside_province", "county_suballocation_residual",
    "procurement_denominator", "pdrb_reference", "period_numerator", "incidence", "excluded",
    "horizon", "depth_lws_m", "capital_m3", "residual_deepening_m3", "first_operation_year",
    "depths_lws_m", "vertical_datum", "engineering_stage_range", "p10", "p50", "p90", "q10", "q50", "q90",
    "booking_owner", "cost_metric_ref", "residual_risk_status", "residual_reason_codes",
    "ledger_controls", "other_shock_ids", "groups_requiring_recalculation", "patch_scope",
    "version", "forecast_origin", "training_through_year", "observations", "fallback_reason",
    "skill_benchmark_on_common_folds", "skill_benchmark_mae", "geographic_holdout", "drift_monitoring",
    "feature_names", "ridge_alpha", "facility_id", "measure_id", "interval_folds", "skill_n",
    "overlap", "accepted_draws", "requested_draws", "draws", "convergence", "event_probability",
    "valid_draws", "missing_draws", "half_sample_interval", "full_minus_half", "quantile_method",
    "p05", "p95", "q05", "q95",
    "available", "including_unallocated", "unallocated", "out_of_area", "outside", "threshold_source",
))
FINANCE_FIELDS = (
    "method_id", "package_id", "review_state", "case_id", "phase2_depth_lws", "base_year", "price_mode",
    "status", "phase_ids", "capital_transaction_status", "requested_override_ids",
)
ANNUAL_PROJECTIONS = frozenset((
    "project_idr", "equity_idr", "public_idr", "delta_idr", "teu", "ton", "tonnes",
    "discount_factor", "dscr", "discount_rate_percent", "throughput_teu", "throughput_ton",
    "public_net_idr", "economic_discount_rate", "funding_year", "fcff_nominal_idr",
    "cfads_idr", "debt_service_idr", "baseline_idr", "capex_nominal_idr", "capex_real_idr",
    "opex_nominal_idr", "public_capex_idr", "operator_capex_idr", "revenue_idr", "project_tax_idr",
    "operator_tax_idr", "maintenance_idr", "replacement_idr", "residual_value_idr",
    "operator_residual_value_idr", "debt_draw_idr", "principal_idr", "interest_idr",
    "equity_subscription_idr", "public_receipt_idr", "public_spending_idr", "concession_fee_idr",
    "availability_payment_idr", "project_cumulative_idr", "committed_funding_idr",
    "cash_after_commitments_idr", "funding_gap_idr", "economic_cost_idr", "economic_benefit_idr",
    "economic_net_idr", "identified_economic_cost_idr", "identified_economic_benefit_idr",
    "identified_economic_net_idr",
))
QUANTILES = frozenset(("p05", "p10", "p50", "p90", "p95", "q05", "q10", "q50", "q90", "q95"))
EXPORT_COLUMNS = (
    "run_id", "input_hash", "result_hash", "access", "path", "metric_id", "series", "year", "period",
    "phase_id", "geography_id", "beneficiary_id", "scenario_ref", "status", "unit", "basis", "value",
    "method_id", "source_ids", "reason_codes", "historical_status", "provenance_status", "original_result_hash",
    "view_result_hash",
)


def _blocked(record):
    return (any(key in record and (not isinstance(record[key], str) or record[key].lower() in DENIED)
                for key in ACCESS_FIELDS)
            or any(record.get(key) is True for key in (
                "restricted", "prohibited", "private", "sensitive", "withheld", "confidential",
            )))


def _clean_leaf(value):
    if isinstance(value, str) and LOCAL_PATH.search(value):
        return None
    return value


def _clean_known(value):
    if isinstance(value, Mapping):
        if _blocked(value):
            return {}
        return {key: _clean_known(item) for key, item in value.items()
                if key in DETAIL_FIELDS}
    if isinstance(value, (list, tuple)):
        return [_clean_known(item) for item in value]
    return _clean_leaf(value)


def json_safe(value):
    """Preserve decimal strings and read-only mappings before canonical JSON serialization."""
    if isinstance(value, Decimal):
        return decimal_text(value)
    if isinstance(value, Mapping):
        if any(not isinstance(key, str) for key in value):
            raise ValueError("Canonical object keys must be strings")
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, (tuple, list)):
        return [json_safe(item) for item in value]
    return value


def _exact(value):
    if value is None:
        return None
    if type(value) not in (str, int, float, Decimal):
        raise ValueError("Unsupported number")
    parsed = Decimal(str(value))
    if not parsed.is_finite():
        raise ValueError("Non-finite value")
    if isinstance(value, str):
        return value
    return decimal_text(parsed)


def _scrub_metadata(value):
    if isinstance(value, Mapping):
        return {key: _scrub_metadata(item) for key, item in value.items()
                if key not in {"path", "local_path", "raw", "raw_rows", "rows", "locator", "geometry",
                               "geometries", "features", "coordinates", "roadGraph"}
                and not LOCAL_PATH.search(key)}
    if isinstance(value, (tuple, list)):
        return [_scrub_metadata(item) for item in value]
    return _clean_leaf(value)


def _public_inventory(inventory):
    def fixed_fields(record, keys):
        return _scrub_metadata({key: record[key] for key in keys if key in record})

    exposed = fixed_fields(inventory, ("manifest_hash", "payload_hash", "site_index_hash", "geography_version"))
    sources = [row for row in inventory.get("sources", []) if not _blocked(row) and not (
        isinstance(row.get("rights"), str) and re.search(r"(?i)restricted|private|confiden|terbatas", row["rights"])
    )]
    source_ids = {row["id"] for row in sources if "id" in row}
    exposed["sources"] = [fixed_fields(row, (
        "id", "title", "publisher", "version", "observedPeriod", "releasedAt", "availableBy",
        "accessedAt", "availabilityEvidence", "url", "sha256", "resolution", "rights", "attribution",
    )) for row in sources]
    layers = [row for row in inventory.get("layers", []) if not _blocked(row)
              and set(row.get("sourceIds", [])) <= source_ids]
    exposed["layers"] = [fixed_fields(row, (
        "id", "title", "status", "count", "mappedVillages", "unnamed", "sourceIds", "reason",
    )) for row in layers]
    layer_ids = {row["id"] for row in layers}
    audit = inventory.get("audit") or {}
    exposed["audit"] = fixed_fields(audit, (
        "routeWays", "collapsedPoiWayAliases", "reconciledOvertureAliases", "crossBoundary",
        "unmappedAdmin", "buildingsWithHeight",
    )) if len(layers) == len(inventory.get("layers", [])) else {}
    if "featureCounts" in audit:
        exposed["audit"]["featureCounts"] = {
            key: count for key, count in audit["featureCounts"].items()
            if key in layer_ids and type(count) is int and count >= 0
        }
    admin = inventory.get("admin") or {}
    exposed["admin"] = {
        "counts": fixed_fields(admin.get("counts", {}), ("kecamatan", "desa")),
        "boundaryHashes": {key: digest for key, digest in admin.get("boundaryHashes", {}).items()
                           if key in ("kecamatan", "desa") and identifier(SHA256, digest)},
    }
    return exposed


def public_snapshot(snapshot, *, omit_restricted=False):
    # SB-11 owns the cutoff and layer projection. Reapply the restricted-source
    # boundary for adapters, keeping the opaquely identified gaps in the catalog.
    result = _scrub_metadata({key: snapshot[key] for key in (
        "snapshot_id", "manifest_hash", "source_manifest_hash", "cutoff_at", "time_policy",
        "geography_version", "geography_hash", "catalog_version", "source_availability_policy",
        "status", "layer_ids", "layers", "supplemental_source_ids", "gaps", "series",
    ) if key in snapshot})
    result["sources"] = [
        _scrub_metadata(row) if row.get("rights") in ("open", "reference_only") and not _blocked(row)
        else {key: _scrub_metadata(row[key]) for key in (
            "source_id", "rights", "access", "availability", "evidence_class", "purpose",
        ) if key in row}
        for row in snapshot["sources"]
    ]
    if "spatial_inventory" in snapshot:
        inventory = snapshot["spatial_inventory"]
        result["spatial_inventory"] = _public_inventory(inventory) if inventory else None
    _, denied = allowed_sources(snapshot, {})
    if omit_restricted:
        denied.update(row["source_id"] for row in snapshot["sources"] if row.get("rights") != "open")
        result["sources"] = [row for row in result["sources"] if row["source_id"] not in denied]
        result["supplemental_source_ids"] = [
            source_id for source_id in result.get("supplemental_source_ids", ()) if source_id not in denied
        ]
        for row in result["layers"]:
            if denied.intersection(row.get("source_ids", ())):
                row["source_ids"] = [source_id for source_id in row["source_ids"] if source_id not in denied]
                row["observed_period"] = [date_range for date_range in row.get("observed_period", ())
                                          if date_range.get("source_id") not in denied]
    if "series" in result:
        result["series"] = [_scrub_metadata(row) for row in snapshot["series"]
                            if not _withheld(row, denied)]
    return result


def allowed_sources(snapshot, catalog, extra=()):
    blocked = {row["source_id"] for row in snapshot["sources"] if _blocked(row)}
    records = {row["source_id"]: row for row in snapshot["sources"]}
    while children := {name for name, row in records.items() if name not in blocked
                       and blocked.intersection(row.get("parent_source_ids", ()))}:
        blocked.update(children)
    approved = {name for name, row in records.items() if row.get("rights") in AUTHORIZED}
    approved.update(catalog.get("model", {}).get("file_hashes", {}))
    approved.add("proposal_mitigation")
    approved.update(extra)
    return approved - blocked, blocked


def _ids(items, allowed):
    return list(dict.fromkeys(item for item in items if isinstance(item, str) and item in allowed))


def _evidence(items, allowed):
    result = []
    for row in items:
        if not isinstance(row, Mapping) or _withheld(row, ()) or row.get("source_id") not in allowed:
            continue
        clean = {"source_id": row["source_id"]}
        if identifier(SHA256, row.get("sha256")):
            clean["sha256"] = row["sha256"]
        locator = row.get("locator")
        if isinstance(locator, str) and (SHEET_CELL.fullmatch(locator) or DOCUMENT_POINTER.fullmatch(locator)):
            clean["locator"] = locator
        for key in ("status", "evidence_class", "method_id", "reason_codes"):
            if key in row:
                clean[key] = _clean_known(row[key])
        if clean not in result:
            result.append(clean)
    return result


def _restricted_ref(ref, blocked):
    if isinstance(ref, Mapping):
        return _blocked(ref) or any(_restricted_ref(item, blocked) for item in ref.values())
    if isinstance(ref, (list, tuple)):
        return any(_restricted_ref(item, blocked) for item in ref)
    return isinstance(ref, str) and ref in blocked


def _withheld(row, blocked):
    return _blocked(row) or any(_restricted_ref(row[key], blocked) for key in LINEAGE_FIELDS if key in row)


def _numeric(value):
    return (isinstance(value, Decimal) and value.is_finite()
            or decimal(value) is not None)


def _numeric_fields(row, keys):
    return {key: _exact(row[key]) for key in keys
            if key in row and (row[key] is None or _numeric(row[key]))}


def _point(row, allowed, blocked, fields=POINT_FIELDS):
    if _withheld(row, blocked):
        # Even the identity and disaggregation can be sensitive.
        return WITHHELD_POINT.copy()
    result = {}
    side_withheld = any(isinstance(row.get(key), Mapping) and _withheld(row[key], blocked)
                        for key in ("baseline", "scenario"))
    for key in fields.intersection(row):
        item = row[key]
        if key == "source_ids":
            result[key] = _ids(item, allowed)
        elif key == "source_id":
            if item in allowed:
                result[key] = item
        elif key == "evidence":
            result[key] = _evidence(item, allowed)
        elif key == "geography_id":
            if identifier(GEO_ID, item):
                result[key] = item
        elif key == "roots_percent":
            result[key] = [_exact(root) for root in item if _numeric(root)] if isinstance(item, (list, tuple)) else []
        elif key == "delta" and side_withheld:
            result[key] = WITHHELD_POINT.copy() if isinstance(item, Mapping) else None
            result["delta_status"] = "missing_input"
            result["delta_reason_codes"] = ["EVIDENCE_WITHHELD"]
        elif key in {"baseline", "scenario", "delta"} and isinstance(item, Mapping):
            result[key] = _point(item, allowed, blocked, DETAIL_FIELDS)
        elif key in {"value", "published_value", "baseline", "scenario", "delta", "capex_real_idr",
                     "capex_nominal_idr", "rate_fraction", "capital_m3", "residual_deepening_m3"}:
            result[key] = _exact(item)
        elif isinstance(item, Mapping):
            result[key] = _point(item, allowed, blocked, DETAIL_FIELDS)
        else:
            result[key] = _clean_known(item)
    if side_withheld and "delta" in result:
        result["delta_status"] = "missing_input"
        result["delta_reason_codes"] = ["EVIDENCE_WITHHELD"]
    return result


def _metrics(value, allowed, blocked):
    if isinstance(value, Mapping):
        return {key: _point(row, allowed, blocked) for key, row in value.items()
                if identifier(FEATURE_ID, key) and isinstance(row, Mapping) and not _withheld(row, blocked)}
    return [_point(row, allowed, blocked) for row in value if isinstance(row, Mapping)]


def _annual(rows, allowed, blocked):
    return [
        _point(row, allowed, blocked) | {
            key: _exact(value) for key, value in row.items()
            if key in ANNUAL_PROJECTIONS
        } | ({"capex_real_idr_by_phase": {phase: _exact(number) for phase, number in
                                         row["capex_real_idr_by_phase"].items() if phase in ("PH1", "PH2", "PH3")}}
             if "capex_real_idr_by_phase" in row else {})
        for row in rows if not _withheld(row, blocked)
    ]


def _windows(rows, allowed, blocked):
    return [_point(row, allowed, blocked, DETAIL_FIELDS)
            | ({"metrics": _metrics(row["metrics"], allowed, blocked)} if "metrics" in row else {})
            | ({"totals": _annual([row["totals"]], allowed, blocked)[0]} if "totals" in row else {})
            for row in rows if not _withheld(row, blocked)]


def _stress_rows(rows, blocked, numeric_keys, categories):
    projected = []
    for row in rows:
        if not isinstance(row, Mapping) or _withheld(row, blocked):
            continue
        clean = _numeric_fields(row, numeric_keys)
        if "kedalaman" in numeric_keys and row.get("kedalaman") in ("−12", "−14"):
            clean["kedalaman"] = "-" + row["kedalaman"][1:]
        if not clean:
            continue
        for key, choices in categories.items():
            if isinstance(row.get(key), str) and row[key] in choices:
                clean[key] = row[key]
        projected.append(clean)
    return projected


def _funding_and_market(value, allowed, blocked):
    result = _point(value, allowed, blocked, DETAIL_FIELDS)
    if _withheld(value, blocked):
        return result
    if isinstance(value.get("metrics"), Mapping):
        result["metrics"] = _metrics(value["metrics"], allowed, blocked)
    if isinstance(value.get("curves"), Mapping):
        result["curves"] = {
            factor: _stress_rows(rows, blocked, CURVE_FIELDS, {"skenario": STRESS_SCENARIOS})
            for factor, rows in value["curves"].items()
            if factor in STRESS_FACTORS and isinstance(rows, (tuple, list))
        }
    if isinstance(value.get("tornado"), (tuple, list)):
        result["tornado"] = _stress_rows(value["tornado"], blocked, TORNADO_FIELDS,
                                         {"parameter": STRESS_FACTORS, "id": STRESS_FACTORS})
    for key in ("matched_schedule", "hold_phase3", "published_reference"):
        if key in value and not _withheld(value[key], blocked):
            result[key] = _point(value[key], allowed, blocked, DETAIL_FIELDS)
            result[key].update(_metrics({name: v for name, v in value[key].items()
                                         if isinstance(v, Mapping) and "value" in v}, allowed, blocked))
            if "metrics" in value[key]:
                result[key]["metrics"] = _metrics(value[key]["metrics"], allowed, blocked)
    return result


def _private_register(record, keys):
    return {key: {"status": "withheld", "count": len(record[key])}
            for key in keys if isinstance(record.get(key), (list, tuple))}


def _finance(finance, allowed, blocked):
    register = _private_register(finance, ("capital_assets", "capital_transactions", "cargo_slices"))
    if _withheld(finance, blocked):
        return {"status": "partial", "metrics": {}, "annual": [], "phases": [], "reconciliation": [],
                "private_audit_register": register}
    result = {key: _scrub_metadata(finance[key]) for key in FINANCE_FIELDS if key in finance}
    result.update(
        metrics=_metrics(finance["metrics"], allowed, blocked),
        annual=_annual(finance.get("annual", ()), allowed, blocked),
        phases=_windows(finance.get("phases", ()), allowed, blocked),
        reconciliation=_windows(finance.get("reconciliation", ()), allowed, blocked),
    )
    if register:
        result["private_audit_register"] = register
    for key in ("annual_evidence", "evidence"):
        if isinstance(finance.get(key), (list, tuple)):
            result[key] = _evidence(finance[key], allowed)
    if "discount_rates_percent" in finance:
        result["discount_rates_percent"] = {
            key: _exact(value) for key, value in finance["discount_rates_percent"].items()
            if key in ("wacc", "ke", "kd")
        }
    if "horizons" in finance:
        result["horizons"] = _windows(finance["horizons"], allowed, blocked)
    for key in ("cba", "fiscal", "sensitivity", "published_reference"):
        if key in finance:
            result[key] = _funding_and_market(finance[key], allowed, blocked)
    return result


def _ledger(rows, allowed, blocked):
    # Only publish year/phase/channel/geography layer totals. Do not expose a
    # cargo cohort, asset ID, allocation key, route, or source row here.
    groups = {}
    for row in rows:
        year, unit = row.get("year"), row.get("unit")
        phase, channel, geo = row.get("phase_id"), row.get("channel_id"), row.get("geography_id")
        if (_withheld(row, blocked)
                or type(year) is not int or not identifier(FEATURE_ID, unit)
                or not identifier(FEATURE_ID, channel) or row.get("quantity") is None):
            continue
        key = (year, phase if phase in ("PH1", "PH2", "PH3") else "", channel,
               geo if identifier(GEO_ID, geo) else "", unit)
        with localcontext() as arithmetic:
            arithmetic.prec = 128
            total, sources = groups.get(key, (Decimal(0), set()))
            groups[key] = (total + Decimal(str(row["quantity"])),
                           sources | set(_ids(row.get("linked_source_ids", ()), allowed)))
    return [
        {"year": year, "phase_id": phase or None, "channel_id": channel, "geography_id": geo or None,
         "unit": unit, "quantity": decimal_text(total), "source_ids": sorted(sources),
         "status": "computed", "aggregation": "annual_channel_total"}
        for (year, phase, channel, geo, unit), (total, sources) in sorted(groups.items())
    ]


def _by_year(rows, project):
    return {year: ({"year": int(year)} | project(row)) for year, row in rows.items()
            if isinstance(year, str) and re.fullmatch(r"[0-9]{4}", year) and isinstance(row, Mapping)}


def _sensitivity(rows, allowed, blocked):
    return [_point(row, allowed, blocked) | {"values": {
        key: _exact(amount) for key, amount in row.get("values", {}).items()
        if key in ("rendah", "tengah", "tinggi", "low", "base", "high")
    }} for row in rows if not _withheld(row, blocked)]


def _project_sediment(row, allowed, blocked):
    point = _point(row, allowed, blocked, {
        "value", "status", "reason_codes", "source_ids", "phase_id", "interval_kind",
    })
    point.update(metric_id="project_sediment_m3", unit="m3")
    if _withheld(row, blocked):
        return point
    if point.get("phase_id") not in PHASE_IDS:
        point["phase_id"] = None
    if point.get("interval_kind") != "fs_engineering_quantiles":
        point["interval_kind"] = None
    point["model_case"] = row["model_case"] if row.get("model_case") in SEDIMENT_MODELS else None
    point["reason_codes"] = [reason for reason in point.get("reason_codes", ())
                             if isinstance(reason, str) and re.fullmatch(r"[A-Z][A-Z0-9_]{0,95}", reason)]
    volume = row.get("annual_volume_range")
    point["annual_volume_range"] = (
        _numeric_fields(volume, ("p10", "p50", "p90"))
        if isinstance(volume, Mapping) and not _withheld(volume, blocked) else None
    )
    stress = row.get("stress")
    point["stress"] = None
    if (isinstance(stress, Mapping) and not _withheld(stress, blocked)
            and stress.get("kind") in SEDIMENT_STRESS_KINDS):
        point["stress"] = _numeric_fields(stress, ("low", "reference", "high")) | {
            "kind": stress["kind"], "source_ids": _ids(stress.get("source_ids", ()), allowed),
        }
    return point


def _risk_report(risk, allowed, blocked):
    def decision(row):
        return _point(row, allowed, blocked, DETAIL_FIELDS)

    result = decision(risk)
    if _withheld(risk, blocked):
        return result
    if "dredging_by_phase" in risk:
        result["dredging_by_phase"] = {
            phase: decision(row) | {"phase_id": phase} for phase, row in risk["dredging_by_phase"].items()
            if phase in ("PH1", "PH2", "PH3") and not _withheld(row, blocked)
        }
    funding = risk.get("funding")
    if isinstance(funding, Mapping) and not _withheld(funding, blocked):
        result["funding"] = decision(funding) | {
            key: decision(funding[key]) for key in ("gap", "gap_year") if key in funding
        }
    sediment = risk.get("sediment")
    if isinstance(sediment, Mapping) and not _withheld(sediment, blocked):
        def sediment_year(row):
            result = decision(row)
            if _withheld(row, blocked):
                return result
            result.update({key: decision(row[key]) if row[key] is not None else None
                           for key in ("low", "high", "monte_carlo") if key in row})
            sample = row.get("monte_carlo")
            if isinstance(sample, Mapping) and not _withheld(sample, blocked):
                outcomes = sample.get("outcomes")
                result["monte_carlo"]["outcomes"] = (
                    {key: decision(point) for key, point in outcomes.items() if key == "delta_m3"}
                    if isinstance(outcomes, Mapping) else None
                )
            if isinstance(row.get("project_only"), Mapping):
                result["project_only"] = _project_sediment(row["project_only"], allowed, blocked)
            return result

        result["sediment"] = decision(sediment) | {
            "annual": _by_year(sediment.get("annual", {}), sediment_year)
        }
    return result


def _forecast_series(series, unit, allowed, blocked):
    result = _point(series, allowed, blocked, DETAIL_FIELDS)
    if _withheld(series, blocked):
        return result
    card = series.get("model_card", {})
    if not _withheld(card, blocked):
        result["model_card"] = _point(card, allowed, blocked, DETAIL_FIELDS)
        if isinstance(card.get("series_scope"), Mapping):
            result["model_card"]["series_scope"] = _point(card["series_scope"], allowed, blocked, DETAIL_FIELDS)
        if isinstance(card.get("scores"), Mapping):
            result["model_card"]["scores"] = {
                method: _point(row, allowed, blocked, DETAIL_FIELDS)
                for method, row in card["scores"].items() if identifier(FEATURE_ID, method)
            }
    result["annual"] = _by_year(series.get("annual", {}), lambda row: {
        "unit": unit, "metric_id": "forecast_" + unit.lower(),
        "status": "missing_input" if row.get("value") is None else "available",
    } | _point(row, allowed, blocked))
    return result


def _diagnostics(value, allowed, blocked):
    result = _point(value, allowed, blocked, DETAIL_FIELDS)
    if _withheld(value, blocked):
        return result
    for key in ("geography", "overrides", "mitigation"):
        if isinstance(value.get(key), Mapping):
            result[key] = _point(value[key], allowed, blocked, DETAIL_FIELDS)
    for key in ("comparison", "incidence", "cargo_reconciliation"):
        if isinstance(value.get(key), (tuple, list)):
            result[key] = _windows(value[key], allowed, blocked)
    if isinstance(value.get("risk"), Mapping):
        result["risk"] = _risk_report(value["risk"], allowed, blocked)
    for key in ("source", "sources"):
        if key in value:
            source = value[key]
            rows = _evidence(source if isinstance(source, (list, tuple)) else [source], allowed)
            result[key] = rows if key == "sources" else (rows[0] if rows else None)
    if isinstance(value.get("horizons"), (list, tuple)):
        result["horizons"] = _windows(value["horizons"], allowed, blocked)
    return result


def _worldcover(rows, patches, allowed, blocked):
    """Aggregate only authorized area by an ordinal that cannot disclose a feature ID."""
    grouped = {}
    for row in rows:
        if isinstance(row, Mapping) and isinstance(row.get("feature_id"), str):
            grouped.setdefault(row["feature_id"], []).append(row)
    signature_counts = Counter((patch["featureId"], patch["phaseId"], patch["startYear"], patch["endYear"])
                               for patch in patches)
    feature_counts = Counter(patch["featureId"] for patch in patches)
    output = []
    for number, patch in enumerate(patches, start=1):
        feature_id, phase_number, start, end = (
            patch["featureId"], patch["phaseId"], patch["startYear"], patch["endYear"]
        )
        phase = PHASE_IDS[phase_number - 1]
        feature_rows = [
            row for row in grouped.get(feature_id, ())
            if row.get("phase_id") == phase and row.get("from_year", start) == start
            and row.get("through_year", end) == end
        ]
        ambiguous = signature_counts[feature_id, phase_number, start, end] > 1
        totals = {}
        withheld = 0
        for row in feature_rows:
            if (ambiguous or _restricted_ref(patch.get("sourceIds"), blocked)
                    or (feature_counts[feature_id] > 1 and ("from_year" not in row or "through_year" not in row))):
                withheld += 1
                continue
            area, category = row.get("area_m2"), str(row.get("worldcover_class"))
            sources = _ids(row.get("source_ids", ()), allowed)
            if _withheld(row, blocked) or not sources or category not in WORLDCOVER_CLASSES or not _numeric(area):
                withheld += 1
                continue
            quantity = Decimal(str(area))
            if quantity < 0:
                withheld += 1
                continue
            with localcontext() as arithmetic:
                arithmetic.prec = 128
                total, refs = totals.get(category, (Decimal(0), set()))
                totals[category] = (total + quantity, refs | set(sources))
        status = "withheld" if withheld else "computed" if totals else "missing_input"
        classes = [
            {"metric_id": "worldcover_area_m2", "worldcover_class": int(category),
             "unit": "m2", "status": "computed", "value": decimal_text(total), "source_ids": sorted(refs)}
            for category, (total, refs) in sorted(totals.items(), key=lambda item: int(item[0]))
        ] if status == "computed" else []
        output.append({"patch_number": number, "phase_id": PHASE_IDS[patch["phaseId"] - 1],
                       "status": status, "count": len(classes), "withheld_count": withheld,
                       "coverage_complete": bool(feature_rows) and not withheld and
                                            all(row.get("coverage_complete") is True for row in feature_rows),
                       "classes": classes})
    return output


def report_result(result, allowed, blocked, *, patches=()):
    finance = result["finance"]
    withheld_metrics = {key for key, point in finance["metrics"].items()
                        if _withheld(finance, blocked) or _withheld(point, blocked)}
    cleaned = {
        "status": result["status"],
        "finance": _finance(finance, allowed, blocked),
        "policy": [WITHHELD_POINT.copy() if row.get("metric_id") in withheld_metrics
                   else _point(row, allowed, blocked, DETAIL_FIELDS) for row in result["policy"]],
        "evidence": _evidence(result.get("evidence", ()), allowed),
    }
    for name in ("activity", "baseline_activity", "regional", "environment"):
        if name not in result:
            continue
        module = result[name]
        clean_module = {"metrics": [], "diagnostics": {"status": "partial"}}
        if not _withheld(module, blocked):
            clean_module.update(metrics=_metrics(module.get("metrics", ()), allowed, blocked),
                                diagnostics=_diagnostics(module.get("diagnostics", {}), allowed, blocked))
        if name == "environment" and not _withheld(module, blocked):
            diagnostics = module.get("diagnostics", {})
            if not _withheld(diagnostics, blocked):
                clean_module["diagnostics"]["land_cover_by_patch"] = _worldcover(
                    diagnostics.get("land_cover_by_patch", ()), patches, allowed, blocked)
                register = _private_register(diagnostics, ("inventory",))
                if register:
                    clean_module["diagnostics"]["private_audit_register"] = register
        if name in ("activity", "baseline_activity"):
            clean_module["ledger"] = [] if _withheld(module, blocked) else _ledger(
                module.get("ledger", ()), allowed, blocked)
        if name == "regional" and not _withheld(module, blocked):
            clean_module["period_comparison"] = _windows(module.get("period_comparison", ()), allowed, blocked)
            clean_module["sensitivity"] = _sensitivity(module.get("sensitivity", ()), allowed, blocked)
            clean_module["horizons"] = _windows(module.get("horizons", ()), allowed, blocked)
        cleaned[name] = clean_module
    for key in ("annual_comparison", "phase_schedule", "horizons"):
        if key in result:
            cleaned[key] = _windows(result[key], allowed, blocked)
    if "forecast" in result:
        forecast = result["forecast"]
        cleaned["forecast"] = _diagnostics(forecast, allowed, blocked)
        if not _withheld(forecast, blocked):
            cleaned["forecast"]["series"] = {
                key: _forecast_series(value, key, allowed, blocked)
                for key, value in forecast.get("series", {}).items() if key in ("ton", "TEU", "teu")
            }
    if "end_year" in result:
        cleaned["end_year"] = result["end_year"]
    return json_safe(cleaned)


ARCHIVE_REASON = "HISTORICAL_LINEAGE_UNAVAILABLE"
ARCHIVE_METRIC = re.compile(r"[a-z][a-z0-9_]{0,95}")
ARCHIVE_TOKEN = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_. /%²³₂-]{0,60}")
ARCHIVE_STATUS = re.compile(r"[a-z][a-z0-9_]{0,40}")
ARCHIVE_REASON_CODE = re.compile(r"[A-Z][A-Z0-9_]{0,95}")
ARCHIVE_PERIOD = re.compile(r"[0-9]{4}(?:[–-][0-9]{4})?")
KNOWN_BAD_FINANCE_UNIT = "fc6145821969339b6d5f8cdd108daa4a910754ab"


def archive_lineage(record, digests):
    """Require at least one pinned source and reject unbound or denied references."""
    if not isinstance(record, Mapping):
        return None
    if _withheld(record, ()):
        return "HISTORICAL_EVIDENCE_WITHHELD"

    def matches(reference):
        if isinstance(reference, str):
            if reference not in digests:
                raise ValueError
            observed.add(reference)
        elif isinstance(reference, Mapping):
            source_id = reference.get("source_id")
            if source_id is not None:
                if not isinstance(source_id, str) or source_id not in digests:
                    raise ValueError
                if "sha256" in reference and reference["sha256"] != digests[source_id]:
                    raise ValueError
                observed.add(source_id)
            for key, value in reference.items():
                if key == "source_id":
                    continue
                if key in LINEAGE_FIELDS or isinstance(value, Mapping) or (
                    isinstance(value, (tuple, list)) and any(isinstance(item, Mapping) for item in value)
                ):
                    matches(value)
        elif isinstance(reference, (tuple, list)):
            for item in reference:
                matches(item)
        elif reference is not None:
            raise ValueError

    observed = set()
    try:
        # The enclosing metric links any inline SHA to its source_id too.
        matches({key: item for key, item in record.items() if key in (*LINEAGE_FIELDS, "sha256")})
    except ValueError:
        return None
    return sorted(observed) if observed else None


def _archive_signature(row):
    return tuple(row.get(key) if isinstance(row.get(key), (str, int)) else None for key in (
        "metric_id", "year", "period", "phase_id", "geography_id", "beneficiary_group_id", "method_id",
        "start_year", "end_year", "from_year", "through_year", "years",
    ))


def _archive_status(row):
    status = row.get("status")
    return status if identifier(ARCHIVE_STATUS, status) else "missing_input"


def _archive_dimensions(row):
    details = {}
    for key in ("year", "construction_start_year", "operation_year", "start_year", "end_year",
                "from_year", "through_year", "covered_years", "years"):
        amount = row.get(key)
        if type(amount) is int and 0 <= amount <= 2200:
            details[key] = amount
    if row.get("phase_id") in PHASE_IDS:
        details["phase_id"] = row["phase_id"]
    for key, pattern in (
        ("metric_id", ARCHIVE_METRIC), ("geography_id", GEO_ID), ("period", ARCHIVE_PERIOD),
        ("unit", ARCHIVE_TOKEN), ("basis", ARCHIVE_TOKEN), ("price_basis", ARCHIVE_TOKEN),
        ("method_id", ARCHIVE_TOKEN),
    ):
        if identifier(pattern, row.get(key)):
            details[key] = row[key]
    return details


def _archive_reasons(row):
    reasons = row.get("reason_codes") or ()
    candidates = [*reasons, row.get("reason_code")] if isinstance(reasons, (list, tuple)) else [row.get("reason_code")]
    return list(dict.fromkeys(item for item in candidates if identifier(ARCHIVE_REASON_CODE, item)))


def _archive_same_measure(old, candidate):
    return (
        isinstance(candidate, Mapping) and _numeric(old.get("value")) and _numeric(candidate.get("value"))
        and Decimal(str(old["value"])) == Decimal(str(candidate["value"]))
        and all(old.get(key) == candidate.get(key) for key in ("unit", "basis", "price_basis"))
    )


def _legacy_point(old, audit, independent, digests, unit_known):
    status = _archive_status(old)
    point = _archive_dimensions(old) | {
        "value": None, "status": status, "historical_status": status, "reason_codes": _archive_reasons(old),
    }
    if old.get("value") is None:
        return point
    reason = ARCHIVE_REASON
    if old.get("unit") == "IDR" and not unit_known:
        reason = "HISTORICAL_FINANCE_UNIT_UNVERIFIED"
    elif _withheld(old, ()):
        reason = "HISTORICAL_EVIDENCE_WITHHELD"
    else:
        for basis, candidate in (("verified_archive_audit", audit), ("verified_pinned_source", independent)):
            lineage = archive_lineage(candidate, digests)
            if lineage == "HISTORICAL_EVIDENCE_WITHHELD":
                reason = lineage
                break
            if _archive_same_measure(old, candidate) and isinstance(lineage, list):
                return point | {
                    "value": _exact(old["value"]), "source_ids": lineage,
                    "evidence": _evidence(candidate.get("evidence", ()), set(lineage)),
                    "provenance_status": basis,
                }
    return point | {"status": "withheld", "provenance_status": "withheld",
                    "reason_codes": list(dict.fromkeys((*point["reason_codes"], reason)))}


def _archive_index(rows):
    candidates = {}
    for item in rows if isinstance(rows, (tuple, list)) else ():
        if isinstance(item, Mapping):
            signature = _archive_signature(item)
            candidates[signature] = None if signature in candidates else item
    return candidates


def _legacy_metrics(original, audit, digests, unit_known, independent=None):
    if isinstance(original, Mapping):
        audited = audit if isinstance(audit, Mapping) else {}
        return {
            key: _legacy_point(point, audited.get(key), (independent or {}).get(key), digests, unit_known)
            for key, point in original.items() if identifier(ARCHIVE_METRIC, key) and isinstance(point, Mapping)
        }
    if not isinstance(original, (tuple, list)):
        return []
    candidates = _archive_index(audit)
    return [_legacy_point(point, candidates.get(_archive_signature(point)), None, digests, unit_known)
            for point in original if isinstance(point, Mapping) and identifier(ARCHIVE_METRIC, point.get("metric_id"))]


def _legacy_windows(original, audit, digests, unit_known, key):
    index = _archive_index(audit.get(key, ()))
    projected = []
    for window in original.get(key, ()):
        if not isinstance(window, Mapping):
            continue
        trusted = index.get(_archive_signature(window)) or {}
        projected.append(_archive_dimensions(window) | {
            "status": _archive_status(window), "reason_codes": _archive_reasons(window),
            "metrics": _legacy_metrics(window.get("metrics", ()), trusted.get("metrics", ()), digests, unit_known),
        })
    return projected


def _legacy_annual(rows):
    result = []
    for row in rows:
        measures = {key: None for key in row if key in ANNUAL_PROJECTIONS}
        if measures:
            historical_status = _archive_status(row)
            projected = _archive_dimensions(row) | measures | {
                "status": historical_status, "historical_status": historical_status,
                "reason_codes": _archive_reasons(row),
            }
            if any(row[key] is not None for key in measures):
                projected.update(status="withheld", provenance_status="withheld",
                                 reason_codes=list(dict.fromkeys((*projected["reason_codes"], ARCHIVE_REASON))))
            result.append(projected)
    return result


def historical_result(original, audit, digests, independent, code_ref):
    """Construct the v3.1 historical view, using only explicitly proven scalar values."""
    unit_known = code_ref not in (KNOWN_BAD_FINANCE_UNIT, KNOWN_BAD_FINANCE_UNIT[:7])
    finance = original["finance"]
    audit_finance = audit.get("finance") or {}
    result = {"status": _archive_status(original), "finance": {
        "status": _archive_status(finance),
        "metrics": _legacy_metrics(finance.get("metrics", {}), audit_finance.get("metrics", {}),
                                   digests, unit_known, independent),
        "annual": _legacy_annual(finance.get("annual", ())),
        "phases": _legacy_windows(finance, audit_finance, digests, unit_known, "phases"),
        "reconciliation": [],
    }}
    for key in ("activity", "baseline_activity", "regional", "environment"):
        if key in original:
            module = original[key]
            trusted = audit.get(key) or {}
            result[key] = {
                "metrics": _legacy_metrics(module.get("metrics", ()), trusted.get("metrics", ()), digests, unit_known),
                "diagnostics": {"status": _archive_status(module.get("diagnostics", {}))},
            }
            if key in ("activity", "baseline_activity"):
                result[key]["ledger"] = []
                if module.get("ledger"):
                    result[key]["diagnostics"].update(ledger_status="withheld", ledger_reason_codes=[ARCHIVE_REASON])
    result["policy"] = []
    for row in original.get("policy", ()):
        if not isinstance(row, Mapping):
            continue
        point = _legacy_point(row, None, None, digests, unit_known)
        if row.get("dimension") in (
            "Keuangan", "Ekonomi", "Sosial", "Lingkungan", "Tata ruang dan infrastruktur", "Kesiapan bukti",
        ):
            point["dimension"] = row["dimension"]
        result["policy"].append(point)
    result["annual_comparison"] = [
        _archive_dimensions(row) | {
            "baseline": None, "scenario": None, "delta": None,
            "status": "withheld" if any(row.get(key) is not None for key in ("baseline", "scenario", "delta"))
            else _archive_status(row),
            "historical_status": _archive_status(row),
            "reason_codes": list(dict.fromkeys((*_archive_reasons(row), ARCHIVE_REASON))),
        } for row in original.get("annual_comparison", ()) if isinstance(row, Mapping)
    ]
    result["phase_schedule"] = [_archive_dimensions(row) for row in original.get("phase_schedule", ())
                                if isinstance(row, Mapping)]
    result["horizons"] = _legacy_windows(original, audit, digests, unit_known, "horizons")
    if isinstance(original.get("forecast"), Mapping):
        forecast = original["forecast"]
        result["forecast"] = {"status": _archive_status(forecast), "series": {}}
        for unit, series in forecast.get("series", {}).items():
            if unit in ("TEU", "ton", "teu") and isinstance(series, Mapping):
                result["forecast"]["series"][unit] = {
                    "annual": _by_year(series.get("annual", {}), lambda point: _legacy_point(
                        point, None, None, digests, unit_known)),
                }
    if type(original.get("end_year")) is int and 1900 <= original["end_year"] <= 2200:
        result["end_year"] = original["end_year"]
    return result


def program_report(catalog, allowed, blocked):
    result = _scrub_metadata({key: catalog[key] for key in (
        "version", "package_id", "examples", "cutoff_at", "model_base_date", "scope_approved_at",
        "scope_source", "price_basis", "end_year", "scenario_matrix", "groups", "form", "usage",
    ) if key in catalog})
    model = catalog.get("model", {})
    result["model"] = {key: _scrub_metadata(model[key]) for key in (
        "package_id", "as_of_model", "effective_at", "review_state", "base_year", "currency", "price_mode", "code_ref",
    ) if key in model}
    result["model"]["file_hashes"] = {key: digest for key, digest in model.get("file_hashes", {}).items()
                                      if key in allowed and identifier(SHA256, digest)}
    result["prefill"] = {}
    for key, row in catalog.get("prefill", {}).items():
        if not identifier(FEATURE_ID, key) or _withheld(row, blocked):
            continue
        # Prefill can carry text, schedules, or an exact numeric decision value.
        edited = _point({k: v for k, v in row.items() if k != "value"}, allowed, blocked)
        item = row.get("value")
        edited["value"] = _scrub_metadata(item) if not isinstance(item, Mapping) else _clean_known(item)
        result["prefill"][key] = edited
    if "schedules" in catalog:
        result["schedules"] = {}
        for case in catalog["scenario_matrix"]:
            if (calendar := catalog_schedule(catalog, case)) is not None:
                result["schedules"][case["id"]] = calendar
    result["usage_limits"] = {"scope": "local_authorized", "redistribution": False}
    return json_safe(result)


def _descriptor(node, inherited, path):
    names = ("method_id", "unit", "basis", "status", "year", "phase_id", "period", "geography_id",
             "beneficiary_id", "source_ids", "reason_codes", "scenario_ref", "money_unit", "rate_unit_in_curves",
             "historical_status", "provenance_status")
    context = inherited | {name: node[name] for name in names if name in node}
    if node.get("price_basis") is not None:
        context["basis"] = node["price_basis"]
    if node.get("scenario_version_id") is not None:
        context["scenario_ref"] = node["scenario_version_id"]
    if node.get("beneficiary_group_id") is not None:
        context["beneficiary_id"] = node["beneficiary_group_id"]
    if node.get("reason_code"):
        context["reason_codes"] = sorted(set((context.get("reason_codes") or []) + [node["reason_code"]]))
    evidence = node.get("evidence") or node.get("annual_evidence")
    if evidence:
        context["source_ids"] = sorted(set(context.get("source_ids") or [])
                                       | {item["source_id"] for item in evidence})
    if node.get("years") and node.get("from_year", node.get("start_year")):
        context["period"] = f"{node.get('from_year', node.get('start_year'))}–{node.get('through_year', node.get('end_year'))}"
    return context | {"path": ".".join(map(str, path))}


def _rows(node, context, path):
    if isinstance(node, list):
        for index, item in enumerate(node):
            yield from _rows(item, context, (*path, index))
        return
    if not isinstance(node, dict):
        return
    context = _descriptor(node, context, path)
    metric_name = node.get("metric_id") or (path[-1] if path and isinstance(path[-1], str) else None)
    if "value" in node:
        yield context | {"metric_id": metric_name, "series": "value", "value": node["value"]}
    for series in ("baseline", "scenario", "delta"):
        if series not in node:
            continue
        side = node[series]
        if isinstance(side, dict):
            if "value" in side:
                yield _descriptor(side, context, (*path, series)) | {
                    "metric_id": metric_name, "series": series, "value": side["value"],
                    "scenario_ref": node.get(series + "_ref") or context.get("scenario_ref"),
                }
        else:
            yield context | {"metric_id": metric_name, "series": series, "value": side,
                             "status": node.get(series + "_status", context.get("status")),
                             "reason_codes": node.get(series + "_reason_codes", context.get("reason_codes"))}
    for interval_name in ("interval", "half_sample_interval", "full_minus_half", "engineering_stage_range",
                          "annual_volume_range"):
        interval = node.get(interval_name)
        if isinstance(interval, dict):
            for label, amount in interval.items():
                if label in QUANTILES:
                    yield context | {"metric_id": metric_name,
                                     "series": label if interval_name == "interval" else f"{interval_name}.{label}",
                                     "value": amount,
                                     "status": "missing_input" if amount is None else context.get("status")}
    stress = node.get("stress")
    if metric_name == "project_sediment_m3" and isinstance(stress, dict):
        for field in ("low", "reference", "high"):
            if field in stress:
                yield _descriptor(stress, context, (*path, "stress")) | {
                    "metric_id": metric_name, "series": "stress." + field, "value": stress[field],
                    "status": "missing_input" if stress[field] is None else context.get("status"),
                }
    for band, amount in node.get("values", {}).items():
        yield context | {"metric_id": metric_name, "series": band, "value": amount,
                         "status": "missing_input" if amount is None else context.get("status", "illustrative")}
    if "roots_percent" in node:
        for root in node["roots_percent"]:
            yield context | {"metric_id": metric_name, "series": "roots_percent", "unit": "%", "value": root}
    if "curves" in path or "tornado" in path:
        for key in (*CURVE_FIELDS, *TORNADO_FIELDS):
            if key in node:
                unit = context.get("money_unit") if key in ("fnpv", "rendah", "tinggi", "span") else {
                    "firr": context.get("rate_unit_in_curves"), "kedalaman": "m LWS",
                }.get(key)
                yield context | {"metric_id": key, "series": "sensitivity", "value": node[key], "unit": unit,
                                 "status": "missing_input" if node[key] is None else "imported"}
    if "quantity" in node and node.get("aggregation") == "annual_channel_total":
        yield context | {"metric_id": node["channel_id"], "series": "ledger", "value": node["quantity"]}
    for key, value in node.items():
        if key == "capex_real_idr_by_phase":
            for phase, amount in value.items():
                yield context | {"metric_id": "capex_real_idr", "series": "annual", "value": amount,
                                 "unit": "IDR", "basis": "real", "phase_id": phase,
                                 "status": "missing_input" if amount is None else "available"}
        elif key == "discount_rates_percent":
            for measure, rate in value.items():
                yield context | {"metric_id": measure, "series": "discount_rate", "value": rate, "unit": "%",
                                 "status": "missing_input" if rate is None else "available"}
        elif (any(part in ("annual", "totals", "phases", "dredging_by_phase") for part in path)
              and key in ANNUAL_PROJECTIONS | {"capital_m3", "residual_deepening_m3"}):
            yield context | {"metric_id": key, "series": "annual", "value": value,
                             "unit": "IDR" if key.endswith("_idr") else (
                                 {"teu": "TEU", "ton": "ton", "tonnes": "ton", "dscr": "x",
                                  "capital_m3": "m3", "residual_deepening_m3": "m3"}.get(key)),
                             "status": context.get("status") if context.get("status") == "withheld"
                             else "missing_input" if value is None else context.get("status", "available")}
        elif key not in ("evidence", "annual_evidence", "sources", "interval", "half_sample_interval",
                         "full_minus_half", "engineering_stage_range", "baseline", "scenario", "delta", "values"):
            yield from _rows(value, context, (*path, key))


def _report_rows(bundle):
    manifest = bundle["manifest"]
    return _rows(bundle["result"], {
        "run_id": bundle["run_id"], "input_hash": manifest["input_hash"], "result_hash": manifest["result_hash"],
        "access": manifest["export_policy"]["scope"], "scenario_ref": bundle["proposal_ref"],
        "original_result_hash": manifest.get("original_result_hash"),
        "view_result_hash": manifest.get("view_result_hash"),
    }, ("result",))


def _cell(value):
    if isinstance(value, (list, dict)):
        return canonical_json(value)
    return "" if value is None else str(value)


def _csv_cell(value):
    text = _cell(value)
    if text and (text[0] in "\t\r\n" or text.lstrip().startswith(("=", "+", "-", "@"))):
        if not DECIMAL.fullmatch(text) or text[0] in "\t\r\n":
            return "'" + text
    return text


def csv_export(bundle):
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(EXPORT_COLUMNS)
    for row in _report_rows(bundle):
        writer.writerow(_csv_cell(row.get(column)) for column in EXPORT_COLUMNS)
    return output.getvalue()


def html_export(bundle):
    manifest = escape(json.dumps(bundle["manifest"], ensure_ascii=False, indent=2))
    run_id = escape(bundle["run_id"])
    headers = "".join(f"<th scope='col'>{escape(column)}</th>" for column in EXPORT_COLUMNS[4:])
    rows = []
    for row in _report_rows(bundle):
        cells = "".join(f"<td>{escape(_cell(row.get(column)))}</td>" for column in EXPORT_COLUMNS[4:])
        rows.append(f"<tr>{cells}</tr>")
    notes = escape(json.dumps(bundle["result"].get("policy", []), ensure_ascii=False, indent=2))
    return ("<!doctype html>\n<html lang='id'><meta charset='utf-8'><meta name='viewport' "
            "content='width=device-width,initial-scale=1'><title>Laporan lokal Kendal</title>"
            "<style>body{font:14px system-ui;margin:2rem}table{border-collapse:collapse;width:100%}"
            "td,th{border:1px solid #bbb;padding:.35rem;text-align:left;overflow-wrap:anywhere}"
            "pre{white-space:pre-wrap}thead{display:table-header-group}"
            "@media print{body{margin:0;font-size:9pt}tr{break-inside:avoid}}</style>"
            f"<h1>Laporan lokal Kendal</h1><p>{run_id}</p>"
            "<p>Untuk penggunaan lokal yang berwenang. Izin redistribusi tidak diberikan.</p>"
            f"<h2>Manifest dan izin</h2><pre>{manifest}</pre>"
            f"<h2>Catatan kebijakan</h2><pre>{notes}</pre><h2>Metrik keputusan</h2>"
            f"<table><thead><tr>{headers}</tr></thead><tbody>{''.join(rows)}</tbody></table></html>")
