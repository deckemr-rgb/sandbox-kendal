"""Scope-checked inputs and aggregates from the local FS economics model."""

from hashlib import sha256
import json
import os
from pathlib import Path
import re

from kendal.contract import decimal_text
from kendal.finance.sb12_sources import METHOD as FINANCE_METHOD

from .inputs import ZERO, nonnegative, number
from .port_cargo import close


CASES = {"program-12": -12, "program-14": -14}
PHASES = ("PH1", "PH2", "PH3")
BILLION = number(10**9)
ECONOMIC_ID = "atlas_economic"
FS_ECONOMIC_ID = "fs_economic"
GROUPS = ("dengan", "tanpa", "selisih")
FS_AGGREGATE = "FS_BPS_IRIO_2016_MODEL_AGGREGATE"
OUTPUT_FIELDS = {
    "regional_direct": ("langsung", "output"),
    "regional_indirect": ("tidak_langsung", "output"),
    "regional_net": ("tipe_I", "output"),
    "regional_ntb": ("tipe_I", "ntb"),
    "regional_wages": ("tipe_I", "kompensasi_tenaga_kerja"),
    "regional_employment_years_proxy": ("tipe_I", "orang_tahun_jateng_proksi"),
}
PERIOD = re.compile(r"(20[0-9]{2})[–-](20[0-9]{2})")


def scope_reason(context, modeled, baseline, finance, proposal):
    """Return a reason to withhold FS program totals, or None for the exact model scope."""
    depth = CASES.get(proposal.get("case_id"))
    if depth is None:
        return "FS_PROGRAM_AGGREGATE_OUTSIDE_PHASE_SCOPE"
    if (any(proposal.get("groups", {}).values()) or proposal.get("patches") or proposal.get("shocks")
            or finance.get("requested_override_ids")
            or any(s.get("shocks") or s.get("assumptions") for s in (context.scenario, context.baseline))):
        return "FS_PROGRAM_AGGREGATE_OVERRIDE_UNVERIFIED"
    try:
        scenario, reference = context.scenario, context.baseline
        if ((context.project["project_id"], context.geography_id) != ("pelabuhan-kendal", "33.24")
                or scenario["scenario_version_id"] != proposal["proposal_ref"]
                or scenario["option_depth_lws_m"] != depth or reference["phase_schedule"]
                or reference["option_depth_lws_m"] is not None):
            return "FS_PROGRAM_COUNTERFACTUAL_MISMATCH"
        if (finance["method_id"] != FINANCE_METHOD or finance["case_id"] != f"{abs(depth)}-S-B-rencana"
                or finance["base_year"] != 2026 or not finance["package_id"]
                or any(s[key] != expected for s in (scenario, reference) for key, expected in
                       (("currency", "IDR"), ("price_mode", "real"), ("real_base_year", 2026)))):
            return "FS_PROGRAM_CASE_OR_BASIS_MISMATCH"
        if ([r["year"] for r in finance["annual"]] != list(context.years)
                or any(reference[key] != scenario[key] for key in ("start_year", "end_year"))):
            return "FS_PROGRAM_CALENDAR_MISMATCH"
        keys = ("phase_id", "construction_start_year", "operation_year")
        schedule = [{key: row[key] for key in keys} for row in finance["phases"]]
        after, before = modeled["diagnostics"], baseline["diagnostics"]
        activity_inputs = context.inputs["activity"]
        package = activity_inputs["port_package"]
        if activity_inputs.keys() - {"port_package", "market_case", "comparison_depth_lws_m",
                                     "dredging_asset_ids", "phase3_utilization_gate", "sediment_case"}:
            return "FS_PROGRAM_ACTIVITY_OVERRIDE_UNVERIFIED"
        if (tuple(row["phase_id"] for row in schedule) != PHASES
                or scenario["phase_schedule"] != schedule or after["schedule"] != schedule or before["schedule"]
                or any(r["market_case"] != "base" or r["comparison_depth_lws_m"] != depth
                       or r["package_hash"] != package["package_hash"] for r in (after, before))):
            return "FS_PROGRAM_ACTIVITY_OR_SCHEDULE_MISMATCH"
        for row in finance["annual"]:
            year = str(row["year"])
            for unit, field in (("TEU", "teu"), ("ton", "ton")):
                if not close(nonnegative(after["annual"][year][unit]["physical"]), nonnegative(row[field])):
                    return "FS_PROGRAM_CARGO_TOTAL_MISMATCH"
                if nonnegative(before["annual"][year][unit]["physical"]) != ZERO:
                    return "FS_PROGRAM_COUNTERFACTUAL_MISMATCH"
    except (KeyError, TypeError, ValueError):
        return "FS_PROGRAM_SCOPE_EVIDENCE_MISSING"
    return None


def economic_source(finance):
    expected = next((row.get("sha256") for row in finance.get("fiscal", {}).get("evidence", ())
                     if row.get("source_id") == ECONOMIC_ID), None)
    if not isinstance(expected, str) or not re.fullmatch(r"[0-9a-f]{64}", expected):
        return None, None, "ECONOMICS_PACKAGE_PIN_MISSING"
    return {"source_id": ECONOMIC_ID, "sha256": expected, "access": "local_only",
            "evidence_class": "project_model", "model_as_of": "2026-12-01"}, expected, None


def load_macro(finance, expected):
    """Read data from the allowlisted local file; require the SB-12 Atlas hash."""
    try:
        root = Path(os.getenv("SANDBOX_FS_ROOT", "E:/fs-pelabuhan-kendal")).resolve()
        path = (root / "keluaran/ekonomi-kelembagaan.json").resolve()
        if not path.is_relative_to(root):
            return None, "ECONOMICS_LOCAL_PATH_INVALID"
        raw = path.read_bytes()
    except OSError:
        return None, "ECONOMICS_LOCAL_SOURCE_UNAVAILABLE"
    if sha256(raw).hexdigest() != expected:
        return None, "ECONOMICS_HASH_MISMATCH"
    try:
        depth = finance["case_id"].split("-", 1)[0]
        variants = json.loads(raw.decode("utf-8-sig"), parse_float=number)["makro"]["kasus"][depth]
        if not isinstance(variants["tengah"], dict) or not variants["tengah"]:
            raise ValueError("no aggregate rows")
    except (KeyError, TypeError, ValueError):
        return None, "ECONOMICS_LOCAL_SCHEMA_INVALID"
    return variants, None


def _field(aggregate, *fields):
    try:
        for name in fields:
            aggregate = aggregate[name]
        return number(aggregate)
    except (KeyError, TypeError, ValueError):
        return None


def _sides(row, *path, factor=BILLION):
    after, before, published = (_field(row.get(group), *path) for group in GROUPS)
    if any(value is None for value in (after, before, published)):
        return None, None, None
    if not close(after - before, published, floor="0.0000001"):
        return before * factor, after * factor, None
    return before * factor, after * factor, (after - before) * factor


def _period(key, schedule, years):
    if match := PERIOD.fullmatch(key):
        start, end = map(int, match.groups())
        return (start, end, None) if start in years and end in years and start <= end else None
    phases = {f"konstruksi_T{i}": phase for i, phase in enumerate(schedule, 1)}
    phase = phases.get(key)
    if phase:
        start, end = phase["construction_start_year"], phase["operation_year"] - 1
        if start in years and end in years and start <= end:
            return start, end, phase["phase_id"]
    return None


def _overlaps_construction(start, end, schedule):
    return any(start < phase["operation_year"] and end >= phase["construction_start_year"] for phase in schedule)


def _output_adds_up(row):
    for group in GROUPS:
        side = row.get(group)
        direct, indirect, total = (_field(side, name, "output")
                                   for name in ("langsung", "tidak_langsung", "tipe_I"))
        if None in (direct, indirect, total):
            return False
        if not close((direct + indirect) * BILLION, total * BILLION, floor="0.01"):
            return False
    return True


def macro_points(context, variants, point):
    points, comparisons, sensitivity = [], [], []
    incomplete = False
    schedule = context.scenario["phase_schedule"]
    sources = (ECONOMIC_ID, FS_ECONOMIC_ID)
    for key, row in variants["tengah"].items():
        span = _period(key, schedule, context.years)
        if span is None or not isinstance(row, dict):
            incomplete = True
            continue
        start, end, phase = span
        dims = {"period": f"{start}–{end}", "phase": phase, "source_ids": sources}
        values = {}
        output_reconciles = _output_adds_up(row)
        for metric_id, path in OUTPUT_FIELDS.items():
            labor = metric_id.endswith("_proxy")
            unit = "FTE-tahun" if labor else "IDR"
            before, after, delta = _sides(row, *path, factor=1 if labor else BILLION)
            if metric_id == "regional_net" and not output_reconciles:
                before = after = delta = None
            values[metric_id] = delta
            reason = (("FS_OUTPUT_TO_EMPLOYMENT_PROXY" if labor else FS_AGGREGATE) if delta is not None
                      else "FS_AGGREGATE_COMPONENT_UNRECONCILED")
            points.append(point(metric_id, delta, unit, "33", reason=reason, **dims))
            incomplete |= delta is None
            comparisons.append({"metric_id": metric_id, "period": dims["period"], "phase_id": phase,
                                "geography_id": "33", "unit": unit, "baseline": _text(before),
                                "scenario": _text(after), "delta": _text(delta),
                                "price_basis": "IDR real 2026" if unit == "IDR" else None,
                                "source_ids": list(sources), "reason_codes": [reason],
                                "status": "illustrative" if delta is not None else "missing_input"})

        gross = _field(row.get("dengan"), "tipe_I", "output") if output_reconciles else None
        spill = _sides(row, "limpahan_output_luar_jateng_tipe_I")[2]
        alternate = _field(row, "belanja_publik_alternatif")
        points.extend((
            point("regional_gross", None if gross is None else gross * BILLION, "IDR", "33",
                  reason=FS_AGGREGATE, **dims),
            point("regional_spillover_output", spill, "IDR", "outside-33", reason=FS_AGGREGATE, **dims),
            point("regional_alternative_public_spend", None if alternate is None else alternate * BILLION, "IDR", "33",
                  reason="FS_MODELED_ALTERNATIVE_PUBLIC_SPEND", **dims),
        ))

        kendal = _sides(row, "tipe_I", "ntb_kendal_proksi")[2]
        jateng = values["regional_ntb"]
        remainder = None if kendal is None or jateng is None else jateng - kendal
        for geo, value, reason in (
            ("33.24", kendal, "FS_PDRB_SECTOR_SHARE_PROXY"),
            ("33-rest", remainder, "FS_JATENG_LESS_KENDAL_PROXY"),
            ("unallocated", kendal, "KENDAL_NTB_WITHOUT_SUBCOUNTY_WEIGHTS"),
        ):
            points.append(point("regional_ntb", value, "IDR", geo, reason=reason, **dims))
        ratio_fields = {"33": "ntb_jateng_persen_pdrb_2025", "33.24": "ntb_kendal_proksi_persen_pdrb_2025"}
        for geo, field in ratio_fields.items():
            pct = _sides(row, field, factor=1)[2]
            points.append(point("regional_ntb_reference_pdrb_share", pct, "%", geo,
                                reason="FS_PERIOD_NTB_OVER_2025_ADHB_PDRB", **dims))

        employment = values["regional_employment_years_proxy"]
        if phase:
            first_construction = phase == "PH1"
            points.append(point("construction_fte", employment if first_construction else None, "FTE-tahun", "33",
                                reason="FS_OUTPUT_TO_EMPLOYMENT_PROXY" if first_construction else
                                "CONSTRUCTION_AND_OPERATION_NOT_SEPARABLE", **dims))
        elif employment is not None and not _overlaps_construction(start, end, schedule):
            points.append(point("regional_employment_average_proxy", employment / (end - start + 1), "FTE", "33",
                                reason="FS_PERIOD_MEAN_REGIONAL_JOB_EQUIVALENTS", **dims))

        variants_by_id = {band: _text(_sides(variants.get(band, {}).get(key, {}),
                                            "tipe_I", "ntb")[2])
                          for band in ("rendah", "tengah", "tinggi")}
        sensitivity.append({"metric_id": "regional_ntb", "geography_id": "33", "phase_id": phase,
                            "period": dims["period"], "unit": "IDR", "price_basis": "IDR real 2026",
                            "kind": "fs_local_content_scenarios", "source_ids": list(sources),
                            "values": variants_by_id})
    return points, comparisons, sensitivity, incomplete


def _text(value):
    return None if value is None else decimal_text(value)


def fiscal_points(context, finance, point, reason):
    fiscal = finance.get("fiscal", {})
    index = {row["tahun"]: row for row in fiscal.get("annual_real", ())} if reason is None else {}
    if sorted(index) != list(context.years) or len(index) != len(fiscal.get("annual_real", ())):
        index = {}
        reason = reason or "FS_FISCAL_ANNUAL_COVERAGE_MISSING"
    points = []
    for year in context.years:
        row = index.get(year, {})
        receipts, tax, fee, public_spend, balance = (_field(row, field) for field in
            ("penerimaan_publik_riil", "pajak_pusat_model_riil", "fee_konsesi_model_riil",
             "belanja_publik_riil", "neraca_publik_riil"))
        residual = None
        if None not in (receipts, tax, fee) and min(receipts, tax, fee) >= ZERO:
            allocated = tax + fee
            if close(allocated, receipts, floor="0.01"):
                residual = ZERO
            elif allocated < receipts:
                residual = receipts - allocated
        if None in (receipts, public_spend, balance) or not close(receipts - public_spend, balance, floor="0.01"):
            balance = None
        refs = (ECONOMIC_ID,) if row else ()
        def output(metric_id, value, recipient=None, why="FS_FISCAL_MODEL_AGGREGATE"):
            return point(metric_id, value, "IDR", "ID", year=year, recipient=recipient,
                         reason=reason or why, source_ids=refs)
        points.extend((
            output("fiscal_revenue", receipts),
            output("fiscal_revenue", tax, "pemerintah-pusat", "FS_MODELED_OPERATOR_TAX"),
            output("fiscal_revenue", fee, "konsesi-penerima-belum-terkonfirmasi", "FS_MODELED_CONCESSION_FEE"),
            output("fiscal_revenue", residual, "penerima-belum-teralokasi",
                   "FS_FISCAL_RECEIPT_RESIDUAL" if residual is not None else "FS_FISCAL_RECIPIENT_SPLIT_UNRECONCILED"),
            output("fiscal_revenue", None, "pad-terkonfirmasi", "FS_PAD_NOT_CONFIRMED"),
            output("fiscal_revenue", None, "pnbp-terkonfirmasi", "FS_PNBP_NOT_CONFIRMED"),
            output("fiscal_public_spending", public_spend),
            output("fiscal_net_balance", balance,
                   why="FS_FISCAL_MODEL_AGGREGATE" if balance is not None else "FS_FISCAL_BALANCE_UNRECONCILED"),
        ))
    return points
