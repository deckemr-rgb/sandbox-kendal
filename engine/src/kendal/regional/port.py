"""December SB-13 entry point for the regional and social assessment."""

from decimal import localcontext

from kendal.contract import metric, module_result
from kendal.horizons import horizon_summary

from .inputs import ZERO, nonnegative
from .port_cargo import cargo_points
from .port_evidence import economic_source, fiscal_points, load_macro, macro_points, scope_reason


METHOD = "regional.port.fs.v1"
ANNUAL_GAPS = {
    "regional_ntb": ("IDR", "FS_PERIOD_TOTALS_CANNOT_BE_ANNUALIZED"),
    "regional_direct": ("IDR", "FS_PERIOD_TOTALS_CANNOT_BE_ANNUALIZED"),
    "regional_indirect": ("IDR", "FS_PERIOD_TOTALS_CANNOT_BE_ANNUALIZED"),
    "regional_wages": ("IDR", "FS_PERIOD_TOTALS_CANNOT_BE_ANNUALIZED"),
    "regional_supply": ("IDR", "LOCAL_SUPPLIER_LEDGER_AND_DENOMINATOR_MISSING"),
    "regional_leakage": ("IDR", "ORIGIN_AND_IMPORT_PURCHASE_SHARES_MISSING"),
    "regional_displacement": ("IDR", "ROUTE_SPECIFIC_ECONOMIC_CONVERSION_MISSING"),
    "regional_public_alternative": ("IDR", "ANNUAL_ALTERNATIVE_SPEND_SCHEDULE_MISSING"),
    "regional_induced": ("IDR", "HOUSEHOLD_CLOSURE_NOT_VALIDATED"),
    "construction_fte": ("FTE-tahun", "ANNUAL_CONSTRUCTION_EMPLOYMENT_MISSING"),
    "operation_fte": ("FTE", "OPERATION_STAFFING_STOCK_MISSING"),
    "local_hires": ("FTE", "RECRUITMENT_AND_RESIDENCE_EVIDENCE_MISSING"),
    "fishers_access": ("rumah tangga", "FISHER_ACCESS_SURVEY_MISSING"),
    "coastal_resident_impact": ("rumah tangga", "COASTAL_RESIDENT_IMPACT_SURVEY_MISSING"),
    "traffic_burden": ("perjalanan", "ROAD_USER_EXPOSURE_MISSING"),
    "sme_income": ("IDR", "SME_PAIRED_INCOME_SURVEY_MISSING"),
}
INCIDENCE = {
    "pekerja-konstruksi": ("construction_fte", "Disnaker dan kontraktor"),
    "pekerja-operasi": ("operation_fte", "Operator pelabuhan dan Disnaker"),
    "pekerja-lokal": ("local_hires", "Disnaker"),
    "pemasok-lokal": ("regional_supply", "Operator pelabuhan dan pemasok"),
    "pelanggan-jasa-pelabuhan": ("cargo_diverted", "Operator pelabuhan dan pengguna jasa"),
    "warga-pesisir": ("coastal_resident_impact", "Pemkab dan masyarakat pesisir"),
    "nelayan": ("fishers_access", "Dinas perikanan"),
    "pengguna-jalan": ("traffic_burden", "Dinas perhubungan"),
    "umkm": ("sme_income", "Dinas koperasi dan UMKM"),
    "penerima-fiskal": ("fiscal_revenue", "Pengelola anggaran dan operator"),
}


def assess_port(context, modeled, baseline, financial, proposal):
    """Consume the paired SB-21 ledgers and SB-12 case bundle. Derived values are local-only."""
    with localcontext() as arithmetic:
        arithmetic.prec = 42
        return _assess(context, modeled, baseline, financial, proposal)


def _assess(context, modeled, baseline, financial, proposal):
    kendal = context.geography_id

    def point(name, value, unit, geography, *, year=None, period=None, phase=None,
              recipient=None, reason, source_ids=()):
        return metric(context, name, value, unit, METHOD, year=year, period=period,
                      geography_id=geography, phase_id=phase, beneficiary_group_id=recipient,
                      source_ids=source_ids, reason_codes=[reason],
                      status="missing_input" if value is None else "illustrative")

    scope = scope_reason(context, modeled, baseline, financial, proposal)
    technical = context.inputs.get("activity", {}).get("port_package", {}).get("source", {})
    source_ids = ("atlas_technical",) if technical.get("source_id") == "atlas_technical" else ()
    edits_not_carried = (proposal.get("patches") or any(proposal.get("groups", {}).values())
                         or proposal.get("shocks", {}) != context.scenario.get("shocks", {}))
    cargo_reason = "PROPOSAL_EDITS_NOT_CARRIED_BY_ACTIVITY_LEDGER" if edits_not_carried else None
    points, cargo = cargo_points(context, modeled, baseline, point, source_ids, cargo_reason)
    sources = [{"source_id": "atlas_technical", "access": "local_only", "evidence_class": "project_model",
                "sha256": technical["sha256"], "model_as_of": technical.get("model_as_of")}
               ] if source_ids and "sha256" in technical else []
    comparison, sensitivity, macro_reason = [], [], scope
    pinned = None
    if scope is None:
        source, pinned, macro_reason = economic_source(financial)
        if source:
            sources.append(source)
            variants, macro_reason = load_macro(financial, pinned)
            if variants is not None:
                sources.append({**source, "source_id": "fs_economic", "matches_source_id": "atlas_economic"})
                aggregate, comparison, sensitivity, incomplete = macro_points(context, variants, point)
                points.extend(aggregate)
                if incomplete:
                    macro_reason = "FS_MACRO_AGGREGATES_PARTIAL"

    fiscal_reason = scope or ("ECONOMICS_PACKAGE_PIN_MISSING" if not pinned else None)
    points.extend(fiscal_points(context, financial, point, fiscal_reason))
    program_period = f"{context.years.start}–{context.years.stop - 1}"
    if not comparison:
        for geography in ("33", "33.24", "33-rest", "unallocated"):
            points.append(point("regional_ntb", None, "IDR", geography, period=program_period,
                                reason=macro_reason or "FS_PDRB_SECTOR_SHARE_PROXY_MISSING"))

    annual = {r["year"]: r for r in financial["annual"]} if scope is None else {}
    same_no_program = (proposal.get("case_id") == "tanpa-program" and not proposal.get("shocks")
                       and not proposal.get("patches") and not any(proposal.get("groups", {}).values())
                       and all(not s.get("phase_schedule") and not s.get("shocks") and not s.get("assumptions")
                               for s in (context.scenario, context.baseline)))
    for year in context.years:
        for name, (unit, reason) in ANNUAL_GAPS.items():
            if same_no_program and name in ("construction_fte", "operation_fte"):
                # The proposed project has no positions in a world without it.
                value, reason = ZERO, "NO_INCREMENTAL_PROGRAM_EMPLOYMENT"
            else:
                value = None
                if scope and reason.endswith(("ANNUALIZED", "SCHEDULE_MISSING")):
                    reason = scope
            points.append(point(name, value, unit, kendal, year=year, reason=reason))

        row = annual.get(year, {})
        refs = ("fs_canonical", "atlas_workbook") if row else ()
        values = [(None, row.get("capex_real_idr")), *row.get("capex_real_idr_by_phase", {}).items()]
        for phase, capex in values:
            try:
                capex = nonnegative(capex)
            except ValueError:
                capex = None
            points.append(point("regional_capital_budget", capex, "IDR", "unallocated", year=year, phase=phase,
                                reason="FS_CAPEX_BUDGET_WITHOUT_SUPPLIER_LOCATION" if capex is not None else
                                scope or "FS_CAPITAL_BUDGET_MISSING", source_ids=refs))

    available = {p["metric_id"] for p in points if p["value"] is not None}
    incidence = [{"beneficiary_group_id": group, "metric_id": name, "responsible_party": owner,
                  "status": ("partial" if name in available else "missing_input")}
                 for group, (name, owner) in INCIDENCE.items()]
    operation = next((r["operation_year"] for r in modeled.get("diagnostics", {}).get("schedule", ())
                      if r["phase_id"] == "PH1"), None)
    reasons = {reason for _, reason in ANNUAL_GAPS.values()} | {"SUBCOUNTY_BENEFICIARY_WEIGHTS_MISSING"}
    reasons.update(r for r in (scope, macro_reason, fiscal_reason) if r)
    if any(row["status"] != "illustrative" for row in cargo):
        reasons.add("CARGO_ATTRIBUTION_PARTIAL")
    if not any(p["value"] is not None and p["metric_id"] == "fiscal_revenue" for p in points):
        reasons.add("FISCAL_RECEIPT_EVIDENCE_MISSING")
    diagnostics = {
        "status": "partial", "access": "local_only", "method_id": METHOD, "reason_codes": sorted(reasons),
        "price_basis": "IDR real 2026" if scope is None else None,
        "sources": sources, "source_locators": {
            "fs_economic": ["/makro/kasus/{depth}/{local_content_case}/{period}"],
            "atlas_economic": ["/fiskal/{finance_case}/tahunan"],
        } if pinned else {},
        "economic_scope": "matched_full_program" if scope is None else "withheld",
        "finance_case_id": financial["case_id"] if scope is None else None,
        "package_id": financial["package_id"] if scope is None else None,
        "fiscal_perspective": "published_project_receipts_and_spending",
        "macro_comparator": "fs_without_program_including_alternative_public_spend",
        "geography": {
            "status": "partial", "provincial_subtotal": "33", "district_level": "missing_input",
            "village_level": "missing_input", "county_proxy": "33.24", "rest_of_province": "33-rest",
            "outside_province": "outside-33", "county_suballocation_residual": "unallocated",
            "pdrb_reference": {"year": 2025, "basis": "ADHB", "scope": "Kendal and Jawa Tengah",
                               "period_numerator": "FS model period NTB converted to 2025 prices"},
            "procurement_denominator": {"status": "missing_input",
                                        "reason_code": "LOCAL_SUPPLIER_LEDGER_AND_DENOMINATOR_MISSING"},
        },
        "cargo_reconciliation": cargo,
        "incidence": incidence,
    }
    return {**module_result(points, diagnostics), "period_comparison": comparison, "sensitivity": sensitivity,
            "horizons": horizon_summary(points, operation, context.years.stop - 1, kendal)}
