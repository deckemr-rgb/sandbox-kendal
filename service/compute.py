"""Assemble comparison bundles from the engine's v1 module boundaries."""

from dataclasses import replace
from decimal import Decimal
import logging

from kendal import activity, data, environment, finance, forecast, regional, risk
from kendal.contract import Context, canonical_hash, decimal_text, metric, module_result, validate, validate_ledger
from kendal.horizons import horizon_summary

from .store import SHARED_FACTORS, check_exportable

LOG = logging.getLogger(__name__)
PARTIAL_STATUSES = {"partial", "missing_input", "failed"}


def _paired_context(payload, case):
    baseline = payload["scenarios"][0]
    case_shocks, baseline_shocks = dict(case["shocks"]), dict(baseline["shocks"])
    assumptions = {row["variable_id"]: row["value"] for row in case["assumptions"]}
    baseline_assumptions = {row["variable_id"]: row["value"] for row in baseline["assumptions"]}
    common = {}
    for name in SHARED_FACTORS:
        explicit = case_shocks.get(name, baseline_shocks.get(name))
        if explicit is not None:
            case_shocks[name] = baseline_shocks[name] = explicit
            common[name] = {"rule": "absolute", "case": explicit, "baseline": explicit}
            continue
        if assumptions.get(name) is None or baseline_assumptions.get(name) is None:
            continue
        case_value, base_value = (Decimal(str(values[name])) for values in (assumptions, baseline_assumptions))
        if case_value in (1, base_value):
            continue
        # Multipliers in demo stress assumptions are changes against neutral 1.
        # Apply the same relative change to the authored baseline level.
        applied_baseline = float(base_value * case_value)
        baseline_shocks[name] = applied_baseline
        if not isinstance(assumptions[name], str):
            case_shocks[name] = assumptions[name]
        common[name] = {"rule": "relative_to_neutral_one", "multiplier": decimal_text(case_value),
                        "case": assumptions[name], "baseline": applied_baseline}
    return Context(
        project=payload["project"], scenario=dict(case, shocks=case_shocks),
        baseline=dict(baseline, shocks=baseline_shocks),
        snapshot=payload["snapshot"], inputs=payload["inputs"],
    ), common


def _call(module, context):
    try:
        result = module.run(context)
        if (not isinstance(result, dict) or not isinstance(result["diagnostics"], dict)
                or not isinstance(result["metrics"], list) or not isinstance(result["ledger"], list)):
            raise ValueError("Invalid module_result")
        for point in result["metrics"]:
            validate("MetricPoint", point)
        return result
    except Exception:
        # Public messages carry a code only. An engine error may contain input data.
        LOG.error("Module failed: %s", module.__name__)
        return module_result(diagnostics={"status": "failed", "reason": "MODULE_FAILED"})


def _diagnostics(result, *fields):
    found = result["diagnostics"]
    return {key: found[key] for key in fields if key in found}


def _safe_points(results, allowed_sources):
    for result in results:
        for point in result["metrics"]:
            if not allowed_sources.issuperset(point["source_ids"]):
                raise PermissionError("EVIDENCE_EXPORT_BLOCKED")
            point = dict(point)
            if point["value"] is not None and point["status"] != "illustrative":
                point["status"] = "illustrative"
                point["reason_codes"] = sorted(set(point["reason_codes"]) | {"SYNTHETIC_INPUT"})
            yield point


def _model_cards(result):
    diagnostics = result["diagnostics"]
    if diagnostics.get("model_card"):
        return diagnostics["model_card"]
    return {unit: series["model_card"] for unit, series in diagnostics.get("series", {}).items()
            if "model_card" in series}


def _predecessor_activity(context, forecast_result):
    schedule = context.scenario["phase_schedule"]
    cases = {}
    for count, last_phase in enumerate(schedule[:-1], start=1):
        predecessor = dict(context.scenario, phase_schedule=schedule[:count])
        if count == 1:
            predecessor["option_depth_lws_m"] = None
        modeled = _call(activity, replace(
            context, scenario=predecessor, upstream={"forecast": forecast_result}))
        if modeled["diagnostics"].get("status") == "illustrative":
            cases[last_phase["phase_id"]] = modeled["ledger"]
    return cases


def _allocation_ledger(*results):
    rows = {}
    for result in results:
        for row in result["ledger"]:
            saved = rows.setdefault(row["allocation_id"], row)
            if saved != row:
                raise ValueError("Inconsistent shared allocation")
    return validate_ledger(list(rows.values()))


def _decision_rows(context, decisions, annual, delivery_gate, mitigation):
    index = {row["metric_id"]: row["value"] for row in decisions}
    fnpv, gap, enpv = (None if index.get(key) is None else Decimal(index[key])
                       for key in ("fnpv", "funding_gap", "enpv"))
    constraints = []
    if fnpv is not None and fnpv < 0:
        constraints.append("FNPV sintetis negatif.")
    if gap is not None and gap > 0:
        constraints.append("Komitmen model menyisakan kesenjangan pendanaan.")
    missing_finance = fnpv is None or gap is None
    if missing_finance:
        constraints.append("Arus kas atau kesenjangan pendanaan belum terukur.")
    if constraints:
        finance_status = "missing_input" if missing_finance and len(constraints) == 1 else "constrained"
        finance_reason = " ".join(constraints)
    else:
        finance_status, finance_reason = "illustrative", "FNPV sintetis nonnegatif dan gap model nol."
    if enpv is None:
        economic_status, economic_reason = "missing_input", "Manfaat dan biaya inkremental belum lengkap."
    elif enpv < 0:
        economic_status, economic_reason = "constrained", "ENPV sintetis terhadap baseline negatif."
    else:
        economic_status, economic_reason = "illustrative", "ENPV sintetis terhadap baseline nonnegatif."

    observed = {row["metric_id"] for row in annual if row["value"] is not None}
    social_reason = ("Model memperkirakan pekerjaan, dengan bukti distribusi dampak masih terbatas."
                     if "operation_fte" in observed else "Data pekerjaan dan distribusi dampak belum tersedia.")
    environmental_reason = ("Inventaris sintetis mencakup sebagian kegiatan. Bukti dampak lokal dan izin masih terbuka."
                            if "emissions_net" in observed else "Inventaris dan bukti geospasial belum tersedia.")
    evidence_reason = ("Bukti model sintetis dan memerlukan verifikasi sumber primer."
                       if context.snapshot["license_scope"] == "synthetic"
                       else "Masukan kajian terverifikasi belum tersedia untuk perhitungan layanan.")
    finance_conditions = ["Verifikasi CAPEX, OPEX dan tarif.",
                          "Tutup gap kas dengan komitmen yang dapat diverifikasi."]
    if delivery_gate.get("gate_met_in_planned_year") is False:
        finance_conditions.append("Tinjau ulang jadwal Tahap 3 karena ambang utilisasi Tahap 2 belum tercapai.")
        finance_status = "constrained"
    permits = context.project.get("permit_constraints", ())
    environmental_conditions = ["Verifikasi batimetri, habitat, izin, dan ambang dampak."]
    environmental_conditions.extend(f"Kendala terbuka: {constraint}." for constraint in permits)
    amount = mitigation.get("amount_idr")
    if amount is None:
        environmental_conditions.append("Anggaran mitigasi belum tersedia.")
    elif Decimal(amount) > 0:
        environmental_conditions.append(f"Alokasi mitigasi dalam model: {amount} IDR riil. Verifikasi komitmen pendanaan.")
    else:
        environmental_conditions.append("Model belum mengalokasikan biaya mitigasi.")
    if mitigation.get("description"):
        environmental_conditions.append(mitigation["description"])
    rows = (
        ("finance", finance_status, finance_reason, finance_conditions,
         "Pengelola proyek dan penyandang dana", ["Saldo kas, gap pendanaan dan DSCR jika ada utang"]),
        ("economic", economic_status, economic_reason,
         ["Verifikasi arus sumber daya, pengalihan kargo, dan biaya eksternal.",
          "Uji ENPV terhadap perubahan baseline dan permintaan."],
         "Pemkab dan penelaah ekonomi", ["Biaya logistik, arus kargo dan manfaat inkremental"]),
        ("social", "missing_input", social_reason,
         ["Verifikasi distribusi manfaat dan beban.", "Anggarkan mitigasi akses mata pencaharian."],
         "Pemkab dan pengelola proyek", ["FTE lokal, akses nelayan, beban lalu lintas"]),
        ("environment", "missing_input", environmental_reason,
         environmental_conditions, mitigation.get("responsible_party") or "Pengelola proyek dan instansi lingkungan",
         ["Emisi, kekeruhan, sedimen dan risiko rob"]),
        ("evidence", "missing_input", evidence_reason,
         ["Verifikasi data primer, lisensi, metode dan persetujuan yang berlaku."],
         "Pemilik data dan penelaah", ["Versi dan tanggal sumber, kelengkapan izin, status verifikasi"]),
    )
    return [{"dimension": dimension, "status": status, "reason": reason, "conditions": conditions,
             "responsible_party": party, "monitoring": monitoring}
            for dimension, status, reason, conditions, party, monitoring in rows]


def _comparison(payload, case, provenance):
    context, common = _paired_context(payload, case)
    baseline_ref = context.baseline["scenario_version_id"]
    baseline_context = replace(context, scenario=context.baseline)
    diagnostic_modules = {}
    results, gaps = [], set()
    financing, distribution, risks, reconciliation = {}, {}, {}, {}
    prov = dict(provenance, shared_exogenous_shocks=common)

    def record(name, result):
        diagnostic_modules[name] = _diagnostics(result, "status", "reason", "reason_codes")
        status = result["diagnostics"].get("status")
        if status in PARTIAL_STATUSES:
            reason = result["diagnostics"].get("reason", status)
            gaps.add(f"{name}: {reason}")
        return result

    if provenance["mode"] == "synthetic":
        case_forecast = record("forecast", _call(forecast, context))
        base_forecast = record("baseline_forecast", _call(forecast, baseline_context))
        case_activity = record("activity", _call(
            activity, replace(context, upstream={"forecast": case_forecast})))
        base_activity = record("baseline_activity", _call(
            activity, replace(baseline_context, upstream={"forecast": base_forecast})))
        cards = {side: card for side, output in (("case", case_forecast), ("baseline", base_forecast))
                 if (card := _model_cards(output))}
        if cards:
            prov["forecast_model_card"] = cards

        upstream = {"forecast": case_forecast, "baseline_forecast": base_forecast,
                    "activity": case_activity, "baseline_activity": base_activity}
        own_ledger, base_ledger = tuple(case_activity["ledger"]), tuple(base_activity["ledger"])
        context = replace(context, activity=own_ledger, baseline_activity=base_ledger, upstream=upstream)
        intake = record("data", _call(data, context))
        for gap in intake["diagnostics"].get("missing_evidence", ()):
            gaps.add(gap["reason"] if isinstance(gap, dict) else gap)
        if intake["diagnostics"].get("status") in PARTIAL_STATUSES:
            # A rejected ledger cannot become the basis of fallback calculations.
            gaps.add("LEDGER_OR_EVIDENCE_NOT_VALIDATED")
        elif any(item["diagnostics"].get("status") not in {"illustrative", "computed"}
                 for item in (case_activity, base_activity)):
            gap = "SHARED_ACTIVITY_UNAVAILABLE"
            gaps.add(gap)
            # Asset volumes and missing layer indicators survive the activity failure.
            independent = _call(environment, context)
            series = [point for point in independent["metrics"]
                      if not point["metric_id"].startswith("emissions_")]
            series.extend(
                metric(context, name, None, unit, method, reason_codes=[gap])
                for name, unit, method in (("fnpv", "IDR", "finance.v1"), ("enpv", "IDR", "finance.v1"),
                                           ("funding_gap", "IDR", "finance.v1"))
            )
            series.extend(
                metric(context, name, None, "tCO₂e", "environment.v1", year=year, reason_codes=[gap])
                for name in ("emissions_project", "emissions_baseline", "emissions_net")
                for year in context.years
            )
            results = [module_result(series)]
            reconciliation["activity_status"] = "missing_input"
        else:
            base_upstream = dict(upstream, forecast=base_forecast, activity=base_activity, data=intake)
            base_context = replace(baseline_context, activity=base_ledger, baseline_activity=base_ledger,
                                   upstream=base_upstream)
            base_finance = record("baseline_finance", _call(finance, base_context))
            predecessor_activity = _predecessor_activity(context, case_forecast)
            case_finance_inputs = dict(upstream, data=intake, predecessor_activity=predecessor_activity)
            case_finance = record("finance", _call(finance, replace(context, upstream=case_finance_inputs)))
            finance_upstream = module_result([*case_finance["metrics"], *base_finance["metrics"]],
                                             case_finance["diagnostics"], case_finance["ledger"])
            paired_upstream = dict(upstream, data=intake, finance=finance_upstream, baseline_finance=base_finance)
            regional_result = record("regional", _call(regional, replace(context, upstream=paired_upstream)))
            environment_result = record("environment", _call(
                environment, replace(context, upstream=dict(paired_upstream, regional=regional_result))))
            risk_result = record("risk", _call(risk, replace(
                context, upstream=dict(paired_upstream, regional=regional_result, environment=environment_result))))
            results = [case_forecast, case_activity, case_finance, regional_result, environment_result,
                       risk_result]
            financing = dict(case_finance["diagnostics"].get("financing", {}), **_diagnostics(
                case_finance, "status", "reason", "annual", "npv_profile", "switch_case"))
            mitigation = environment_result["diagnostics"].get("mitigation", {})
            if mitigation:
                financing["mitigation"] = {key: mitigation[key] for key in (
                    "booking_owner", "booking_key", "amount_idr", "assumption_ids", "price_basis",
                    "description", "responsible_party", "residual_risk", "residual_reason_codes",
                ) if key in mitigation}
            distribution = _diagnostics(regional_result, "status", "geography_membership", "missing_evidence")
            risks = risk_result["diagnostics"]
            schedule = case_finance["diagnostics"].get("schedule", [])
            reconciliation = {
                "actual_schedule": schedule,
                "allocation_ledger": _allocation_ledger(case_activity, case_finance),
                "baseline_allocation_ledger": _allocation_ledger(base_activity, base_finance),
                "phase_three_gate": case_activity["diagnostics"].get("ph3_trigger", {}),
                "activity_routes": case_activity["diagnostics"].get("routes", []),
                "finance": _diagnostics(case_finance, "activity_source", "comparison", "phases", "incremental"),
                "regional": regional_result["diagnostics"].get("reconciliation", {}),
                "environment": _diagnostics(environment_result, "coverage", "layers"),
            }
    else:
        gaps.add("VERIFIED_MODEL_INPUTS_UNAVAILABLE")

    allowed_sources = {row["source_id"] for row in provenance["sources"]}
    points = list(_safe_points(results, allowed_sources))
    activity_state = diagnostic_modules.get("activity", {})
    if activity_state.get("status") in PARTIAL_STATUSES:
        published = {point["metric_id"] for point in points}
        for metric_id, unit in (("throughput", "TEU"), ("throughput_bulk", "ton"), ("capacity", "TEU")):
            if metric_id not in published:
                points.extend(metric(context, metric_id, None, unit, "activity.v1", year=year,
                                     reason_codes=[activity_state.get("reason", "ACTIVITY_INPUT_MISSING")])
                              for year in context.years)
    if not points or not results:
        points.append(metric(context, "fnpv", None, "IDR", "finance.v1",
                             reason_codes=["COMPUTATION_INPUTS_UNAVAILABLE"]))
    series = [point for point in points if "year" in point]
    decisions = [point for point in points if "year" not in point]
    for point in points:
        if point["status"] in {"missing_input", "failed"}:
            gaps.update(point["reason_codes"])
    schedule = reconciliation.setdefault("actual_schedule", [])
    operation_year = min((row["operation_year"] for row in schedule), default=None)
    reconciliation["horizons"] = horizon_summary(
        series, operation_year, context.scenario["end_year"], context.geography_id)
    if any(window["reason_code"] for window in reconciliation["horizons"]):
        gaps.add("HORIZON_TRUNCATED")
    prov["modules"] = diagnostic_modules
    return {
        "run_id": provenance["run_id"], "baseline_ref": baseline_ref,
        "scenario_ref": case["scenario_version_id"], "series": series, "decision_metrics": decisions,
        "financing": financing, "distribution": distribution, "risks": risks,
        "reconciliation": reconciliation, "missing_evidence": sorted(gaps), "provenance": prov,
        "decisions": _decision_rows(context, decisions, series, reconciliation.get("phase_three_gate", {}),
                                    financing.get("mitigation", {})),
    }, any(row["status"] in {"missing_input", "failed"} for row in points) or any(
        row.get("status") in PARTIAL_STATUSES for row in diagnostic_modules.values()) or not results


def build_result(job):
    payload = job["payload"]
    snapshot = payload["snapshot"]
    records = check_exportable(snapshot)
    if canonical_hash(payload) != job["input_hash"]:
        raise ValueError("Pinned run payload hash mismatch")
    scenario_ids = [case["scenario_version_id"] for case in payload["scenarios"]]
    spec = validate("RunSpec", {
        "run_id": job["run_id"], "input_hash": job["input_hash"],
        "comparison_set_id": f"set-{job['input_hash']}", "scenario_version_ids": scenario_ids,
        "seed": payload["seed"], "model_versions": payload["model_versions"],
        "method_version": payload["method_version"], "snapshot_id": snapshot["snapshot_id"],
        "code_ref": payload["code_ref"],
    })
    provenance = dict(
        spec, attempt=job["attempt"], mode=snapshot["license_scope"], fixture_hash=payload["fixture_hash"],
        manifest_hash=snapshot["manifest_hash"], inputs_hash=payload["inputs_hash"],
        sources=[dict(row, license_url={
            "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
            "CC-BY-4.0": "https://creativecommons.org/licenses/by/4.0/",
        }[row["license"]]) for row in records],
        transformations="Perhitungan dan agregasi oleh Sandbox sesuai metode setiap metrik.",
    )
    if job["retry_of"] is not None:
        provenance["retry_of"] = job["retry_of"]
    comparisons, partial = [], False
    for case in payload["scenarios"][1:]:
        result, case_partial = _comparison(payload, case, provenance)
        comparisons.append(result)
        partial |= case_partial
    cards = {item["scenario_ref"]: item["provenance"]["forecast_model_card"]
             for item in comparisons if "forecast_model_card" in item["provenance"]}
    if cards:
        provenance["forecast_model_card"] = cards
    return validate("ComparisonBundle", {
        "run_id": job["run_id"], "status": "partial" if partial else "succeeded",
        "baseline_ref": payload["baseline_ref"], "scenarios": payload["scenarios"],
        "provenance": provenance, "comparisons": comparisons,
    })
