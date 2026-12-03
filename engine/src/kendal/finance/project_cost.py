"""SB-12 adaptor for the fixed, locally authorized December FS/Atlas package."""

from collections import defaultdict
from collections.abc import Mapping
from decimal import Decimal, localcontext
import re

from .returns import HUNDRED, ZERO, difference, npv, total
from .sb12_series import (
    ProjectCostInputError, _value_series, measure, number, return_measure, serialized,
)
from .sb12_sources import (
    ANNUAL_COLUMNS, FINANCIAL_CELLS, IDR_PER_BILLION, METHOD, ProjectCostSnapshot, load_project_cost_snapshot, update_check,
)


TOLERANCE = Decimal("0.000000001")
CURRENCY_FLOOR = Decimal("0.01")
DEMAND_KEYS = {
    "rencana": "base", "rendah": "low", "tinggi": "high", "tanpa-muatan-jangkar": "no_anchor",
}
ANNUAL_FIELDS = {
    "project_idr": "fcff", "equity_idr": "fcfe", "public_idr": "fiskal",
    "cfads_idr": "cfads", "debt_service_idr": "layanan_utang", "baseline_idr": "tanpa_program",
    "delta_idr": "selisih_program", "capex_nominal_idr": "capex", "capex_real_idr": "capex_riil",
    "opex_nominal_idr": "opex", "public_capex_idr": "capex_publik", "operator_capex_idr": "capex_operator",
    "revenue_idr": "pendapatan", "project_tax_idr": "pajak_proyek", "operator_tax_idr": "pajak_operator",
    "maintenance_idr": "pemeliharaan", "replacement_idr": "penggantian",
    "residual_value_idr": "nilai_sisa", "operator_residual_value_idr": "nilai_sisa_operator",
    "debt_draw_idr": "penarikan_utang", "principal_idr": "pokok", "interest_idr": "bunga",
    "equity_subscription_idr": "pendanaan_ekuitas", "public_receipt_idr": "penerimaan_publik",
    "public_spending_idr": "belanja_publik", "concession_fee_idr": "fee_konsesi",
    "availability_payment_idr": "ap", "project_cumulative_idr": "kumulatif", "teu": "teu", "ton": "ton",
}


def _financial_value(value, unit="IDR"):
    """Convert a financial-package number into the bundle denomination."""
    parsed = number(value, "financial_source")
    scale = {"IDR": IDR_PER_BILLION, "%": HUNDRED}.get(unit)
    return parsed * scale if parsed is not None and scale is not None else parsed


def _close(left, right, unit="IDR"):
    if left is None or right is None:
        return left is right
    floor = CURRENCY_FLOOR if unit == "IDR" else TOLERANCE
    return abs(left - right) <= max(floor, TOLERANCE * max(abs(left), abs(right)))


def _check(log, key, actual, expected, evidence, unit="IDR", *, difference_reason="VALUES_DIFFER"):
    matched = _close(actual, expected, unit)
    log.append(update_check(key, "matched" if matched else "variant",
                            "WITHIN_TOLERANCE" if matched else difference_reason, evidence,
                            actual=actual, reference=expected, unit=unit,
                            difference=difference(actual, expected)))
    return matched


def _imported(value, unit, basis, evidence, *, reason="SOURCE_VALUE_UNAVAILABLE", applicable=True):
    if value is not None:
        return measure(value, unit, basis, status="imported", evidence=evidence)
    return measure(None, unit, basis, status="missing_input" if applicable else "not_applicable",
                   reason=reason, evidence=evidence)


def _case_value(snapshot, index, field):
    return snapshot.evidence("fs_canonical", f"/kasus/{index}/{field}")


def _cases(snapshot, case_id):
    index = snapshot.case_ids.index(case_id)
    return index, snapshot._documents["fs_canonical"]["kasus"][index]


def _book_rows(snapshot, name):
    return ((row, values) for row, values in snapshot._workbook[name] if row > 3)


def _financial_refs(snapshot, case_id):
    cells = next((row for row, values in _book_rows(snapshot, "Inp_Kasus") if values.get("A") == case_id), None)
    workbook_row = next((values for row, values in _book_rows(snapshot, "Inp_Kasus") if row == cells), {})
    return cells, workbook_row


def _financial_measures(snapshot, case, index, metrics, log):
    cells, workbook_row = _financial_refs(snapshot, case["id"])
    targets = {}
    for name, (field, col, unit, basis) in FINANCIAL_CELLS.items():
        evidence = [_case_value(snapshot, index, f"metrik/{field}")]
        published = _financial_value(case["metrik"].get(field), unit)
        if cells is not None:
            evidence.append(snapshot.evidence("atlas_workbook", f"Inp_Kasus!{col}{cells}"))
            cached = _financial_value(workbook_row.get(col), unit)
            # FS represents a non-applicable workbook number as zero or blank.
            if published is None and cached == ZERO:
                cached = None
            _check(log, f"{name}.workbook", published, cached, evidence, unit,
                   difference_reason="CACHED_WORKBOOK_VARIANT")
        target = metrics.get(name)
        no_applicable_flow = (
            name in ("equity_npv", "equity_irr", "fs_equity_gap") and case["struktur"] == "S-A"
            or name == "dscr" and target is not None and target["reason_codes"] == ["NO_DEBT_SERVICE"]
        )
        source_reason = (
            "NO_EQUITY_CASHFLOW" if name.startswith("equity") or name == "fs_equity_gap" else "NO_DEBT_SERVICE"
        ) if no_applicable_flow else "SOURCE_VALUE_UNAVAILABLE"
        source = _imported(published, unit, basis, evidence, reason=source_reason, applicable=not no_applicable_flow)
        targets[name] = source
        if target is None or no_applicable_flow:
            metrics[name] = source
            continue
        target["evidence"] = evidence + target["evidence"]
        target["published_value"] = published
        _check(log, name + ".annual_series", target["value"], published, target["evidence"], unit,
               difference_reason="ANNUAL_RECALCULATION_DIFFERS_FROM_FS")
        if target["status"] == "missing_input" and published is not None:
            metrics[name] = {**source, "recalculation_reason_codes": target["reason_codes"]}
    return targets


def _workbook_audit(snapshot, index, case, annual, log):
    refs = {int(values["C"]): (row, values) for row, values in _book_rows(snapshot, "Inp_Seri")
            if values.get("B") == case["id"] and values.get("C") is not None}
    max_diffs = {}
    for field, col in ANNUAL_COLUMNS.items():
        differences = []
        for item in case["tahun"]:
            key = item["tahun"]
            cached = _financial_value(refs.get(key, (0, {}))[1].get(col))
            original = _financial_value(item.get(field))
            if original is None and cached == ZERO:
                cached = None
            if not _close(original, cached):
                differences.append(key)
        if differences:
            max_diffs[field] = differences
    rows = [row for row, _ in refs.values()]
    evidence = [_case_value(snapshot, index, "tahun")]
    if rows:
        evidence.append(snapshot.evidence("atlas_workbook", f"Inp_Seri!A{min(rows)}:BF{max(rows)}"))
    status = "matched" if not max_diffs and len(refs) == len(annual) else "variant"
    log.append(update_check("workbook_annual_series", status,
                            "CACHE_MATCH" if status == "matched" else "ANNUAL_WORKBOOK_VARIANT", evidence,
                            mismatched_years_by_field=max_diffs))
    return evidence


def _annual(snapshot, index, case, commitments, log):
    is_public_only = case["struktur"] == "S-A"
    rows = [
        {"year": row["tahun"], **{
            key: _financial_value(row.get(field)) if key.endswith("_idr") else row.get(field)
            for key, field in ANNUAL_FIELDS.items()
        }}
        for row in case["tahun"]
    ]
    if is_public_only:
        for row in rows:
            row["equity_idr"] = None
    rates = case["biaya_modal"]
    general = dict(snapshot._workbook["Inp_Umum"])
    fiscal_rate = general.get(10, {}).get("B")
    service_epsilon = _financial_value(general.get(14, {}).get("B"))
    calculated = _value_series(
        rows, snapshot.base_year, rates.get("wacc"), rates.get("ke") if not is_public_only else None,
        fiscal_rate, None, commitments, debt_service_epsilon=service_epsilon if service_epsilon is not None else ZERO,
    )
    annual = calculated["annual"]
    for item, source in zip(annual, rows):
        item.update({key: source[key] for key in ANNUAL_FIELDS if key not in item})
        calculated_delta = difference(item["project_idr"], item["baseline_idr"])
        if not _close(calculated_delta, item["delta_idr"]):
            log.append(update_check("baseline_comparison", "variant", "FS_COMPARISON_DELTA_DIFFERS",
                                    [_case_value(snapshot, index, "tahun")], year=item["year"]))
        source_year = case["tahun"][item["year"] - snapshot.base_year]
        item["phase_id"] = _phase(source_year.get("fase"))
        item["capex_real_idr_by_phase"] = {f"PH{i}": _financial_value(source_year.get(f"capex_t{i}_riil")) for i in (1, 2, 3)}
    annual_evidence = _workbook_audit(snapshot, index, case, annual, log)
    metrics = calculated["metrics"]
    for name in ("enpv", "eirr", "bcr"):
        metrics.pop(name)
    for metric in metrics.values():
        metric["evidence"] = annual_evidence
    metrics["public_npv"]["evidence"] = [
        *annual_evidence, snapshot.evidence("atlas_workbook", "Inp_Umum!B10")]
    metrics["dscr"]["evidence"] = [
        *annual_evidence, snapshot.evidence("atlas_workbook", "Inp_Umum!B14")]
    capex = [row["capex_nominal_idr"] for row in annual]
    peak = max(capex) if all(value is not None for value in capex) else None
    metrics["funding_peak"] = measure(peak, "IDR", "nominal", evidence=annual_evidence,
                                      reason="CAPEX_SCHEDULE_MISSING" if peak is None else None)
    if commitments is not None:
        for name in ("funding_cumulative", "funding_gap", "funding_gap_year"):
            metrics[name]["evidence"] = [*annual_evidence, {"source_id": "caller_disbursement_schedule"}]
    return annual, metrics, annual_evidence


def _phase(value):
    return {1: "PH1", 2: "PH2", 3: "PH3", "T1": "PH1", "T2": "PH2", "T3": "PH3"}.get(value)


def _phases(snapshot, case, index, log):
    phases = []
    for position, phase in enumerate(case["tahap"]):
        prefix = f"tahap/{position}"
        evidence = [_case_value(snapshot, index, prefix), snapshot.evidence("fs_finance_method", "prefix_program_cashflows")]
        contribution = _financial_value(phase.get("kontribusi_npv"))
        incremental_irr = _financial_value(phase.get("irr_inkremental"), "%")
        # The source computes each contribution from the difference of successive
        # prefix-program FCFF on the same discount/calendar basis.
        phases.append({
            "phase_id": _phase(phase["id"]), "construction_start_year": phase.get("mulai"),
            "operation_year": phase.get("operasi"), "trigger_year": phase.get("pemicu_tahun"),
            "budget_real_idr": _financial_value(phase.get("anggaran_riil")),
            "capex_real_idr": _financial_value(phase.get("capex_riil")),
            "capex_nominal_idr": _financial_value(phase.get("capex_nominal")),
            "evidence": evidence, "metrics": {
                "phase_npv": _imported(contribution, "IDR", "nominal", evidence),
                "incremental_npv": _imported(contribution, "IDR", "nominal", evidence),
                "incremental_irr": _imported(incremental_irr,
                                             "%", "nominal", evidence, reason="INCREMENTAL_RETURN_NOT_PUBLISHED"),
            },
        })
    _check(log, "phase_npv_sum", total(p["metrics"]["phase_npv"]["value"] for p in phases),
           _financial_value(case["metrik"].get("fnpv")), [_case_value(snapshot, index, "tahap"),
                                       _case_value(snapshot, index, "metrik/fnpv")],
           difference_reason="PHASE_CONTRIBUTIONS_DO_NOT_RECONCILE")
    return phases


def _asset_locations(technical, depth):
    stages = technical["financial_inputs"]["depth_paths"][depth]["asset_ids_by_stage"]
    seen = {}
    for stage, identifiers in stages.items():
        for asset_id in identifiers:
            if asset_id in seen:
                raise ProjectCostInputError("DUPLICATE_ASSET_ID", "capital_assets")
            seen[asset_id] = stage
    return seen


def _capital(snapshot, depth, case, index, log):
    technical = snapshot._documents["atlas_technical"]
    current = _asset_locations(technical, depth)
    shallow, deep = (_asset_locations(technical, depth) for depth in ("12", "14"))
    shifts = {asset for asset, stage in shallow.items() if stage == "T3" and deep.get(asset) == "T2"}
    source = technical["capital_ledger_bn"][depth]
    path = technical["financial_inputs"]["depth_paths"][depth]
    assets = []
    expected = {(asset, stage) for asset, stage in current.items()}
    actual = {(asset, stage) for stage, values in source.items() for asset in values}
    if actual != expected:
        raise ProjectCostInputError("ASSET_REGISTER_MISMATCH", "capital_assets")
    for stage, values in source.items():
        ev = snapshot.evidence("atlas_technical", f"/capital_ledger_bn/{depth}/{stage}")
        for asset in sorted(values):
            assets.append({"asset_id": asset, "phase_id": _phase(stage), "deepening_shift": asset in shifts,
                           "capex_real_idr": number(values[asset], "asset_capex") * IDR_PER_BILLION,
                           "evidence": [ev]})
        technical_capex = path["capex_rp_by_stage"][stage]
        technical_ref = snapshot.evidence(
            "atlas_technical", f"/financial_inputs/depth_paths/{depth}/capex_rp_by_stage/{stage}")
        phase_id = _phase(stage)
        _check(log, f"asset_register.{stage}", total(a["capex_real_idr"] for a in assets
                                                   if a["phase_id"] == phase_id),
               technical_capex, [ev, technical_ref])
        for phase_index, phase in enumerate(case["tahap"]):
            if _phase(phase["id"]) == phase_id:
                _check(log, f"technical_financial_capex.{phase_id}",
                       _financial_value(phase.get("anggaran_riil")), technical_capex,
                       [_case_value(snapshot, index, f"tahap/{phase_index}/anggaran_riil"), technical_ref],
                       difference_reason="CASE_BUDGET_DIFFERS_FROM_TECHNICAL_REFERENCE")
    transactions = []
    if case["id"] == snapshot.default_case_id:
        seen = set()
        for phase_index, phase in enumerate(snapshot._documents["fs_canonical"]["tahap"]):
            evidence = snapshot.evidence("fs_canonical", f"/tahap/{phase_index}/paket_capex")
            for allocation in phase["paket_capex"]:
                asset, year = allocation["id"], allocation["tahun"]
                key = (asset, year)
                if key in seen or _phase(current.get(asset)) != _phase(phase["id"]):
                    raise ProjectCostInputError("INVALID_ASSET_ALLOCATION", "capital_transactions")
                seen.add(key)
                transactions.append({"asset_id": asset, "phase_id": _phase(phase["id"]), "year": year,
                                     "capex_real_idr": _financial_value(allocation["nilai"]), "evidence": [evidence]})
        expected_year_phase = {(row["tahun"], _phase(p)): _financial_value(row[f"capex_t{p}_riil"])
                               for row in case["tahun"] for p in (1, 2, 3)}
        booked = defaultdict(lambda: ZERO)
        for row in transactions:
            booked[row["year"], row["phase_id"]] += row["capex_real_idr"]
        misses = [(y, phase) for (y, phase), value in expected_year_phase.items()
                  if not _close(booked[y, phase], value)]
        log.append(update_check("capital_transaction_schedule", "variant" if misses else "matched",
                                "TRANSACTION_AND_ANNUAL_CAPEX_DIFFER" if misses else "CAPEX_ALLOCATIONS_RECONCILE",
                                [snapshot.evidence("fs_canonical", "/tahap"),
                                 _case_value(snapshot, index, "tahun")], mismatched_year_phases=misses))
    return assets, transactions


def _cargo(snapshot, case, depth, demand, index, log):
    if demand not in DEMAND_KEYS:
        log.append(update_check("technical_cargo", "missing_input", "NO_MATCHING_TECHNICAL_DEMAND_PATH"))
        return []
    technical = snapshot._documents["atlas_technical"]
    key = f"{depth}-{DEMAND_KEYS[demand]}"
    evidence = [snapshot.evidence("atlas_technical", f"/annual/{key}"), _case_value(snapshot, index, "tahun")]
    table = {row["tahun"]: row for row in case["tahun"]}
    seen = set()
    result = []
    discrepancies = []
    for row in technical["annual"][key]:
        year = row["year"]
        for unit, group, field, total_field, financial_field in (
            ("ton", "activation_cargo", "tonnes", "activation_tonnes", "ton"),
            ("TEU", "teu_pools", "kendal_teu_allocated", "teu_total", "teu"),
        ):
            quantity = ZERO
            for source in row[group]:
                cargo_slice_id = source["cargo_id"]
                identity = (year, cargo_slice_id, unit)
                if identity in seen:
                    raise ProjectCostInputError("DUPLICATE_CARGO_SLICE", "cargo_slices")
                seen.add(identity)
                quantity += source[field]
                result.append({
                    "year": year, "cargo_slice_id": cargo_slice_id, "unit": unit, "kendal": source[field],
                    "phase_id": "PH1" if unit == "ton" else None,
                    **{k: source[k] for k in ("no_project_to_batang_teu", "no_project_to_tanjung_emas_teu",
                       "allocated_alternative_batang_teu", "allocated_alternative_tanjung_emas_teu") if k in source},
                    "evidence": evidence,
                })
            if not _close(quantity, row[total_field], unit) or not _close(quantity, table.get(year, {}).get(financial_field), unit):
                discrepancies.append({"year": year, "unit": unit})
    log.append(update_check("technical_cargo", "variant" if discrepancies else "matched",
                            "CARGO_SERIES_DIFFER" if discrepancies else "CARGO_COUNTED_ONCE", evidence,
                            mismatched_periods=discrepancies))
    return result


def _cba(snapshot, depth, discount, demand, annual, log):
    basis = "real"
    units = {"enpv": "IDR", "eirr": "%", "bcr": "x"}
    key = str(discount) + "%"
    evidence = [snapshot.evidence("atlas_economic", f"/ecba/{depth}")]
    complete = {name: measure(None, unit, basis, reason="FULL_ECONOMIC_COVERAGE_MISSING", evidence=evidence)
                for name, unit in units.items()}
    cba = snapshot._documents["atlas_economic"]["ecba"][depth]
    if demand != "rencana":
        return {name: measure(None, unit, basis, reason="NO_MATCHING_ECONOMIC_DEMAND_PATH", evidence=evidence)
                for name, unit in units.items()}, {}
    if cba["tahun_dasar"] != snapshot.base_year:
        log.append(update_check("cba_price_year", "variant", "ECONOMIC_BASE_YEAR_DIFFERS", evidence))
        return complete, {}
    grouped = defaultdict(list)
    cargo_keys = set()
    for row in cba["tahunan"]:
        grouped[row["tahun"]].append(row)
        for cargo in row["kargo"]:
            item = (row["tahun"], cargo["id"], cargo["unit"])
            if item in cargo_keys:
                raise ProjectCostInputError("DUPLICATE_CBA_CARGO_SLICE", "economics")
            cargo_keys.add(item)
    cost, benefit = [], []
    for row in annual:
        bucket = grouped[row["year"]]
        c = total(p.get("biaya") for p in bucket) if bucket else None
        b = total(p.get("manfaat") for p in bucket) if bucket else None
        cost.append(c)
        benefit.append(b)
        row.update(identified_economic_cost_idr=c, identified_economic_benefit_idr=b,
                   identified_economic_net_idr=difference(b, c))
    rate = Decimal(discount) / HUNDRED
    pv_cost, pv_benefit = npv(cost, rate), npv(benefit, rate)
    enpv = difference(pv_benefit, pv_cost)
    bcr = pv_benefit / pv_cost if pv_cost and pv_cost > ZERO and pv_benefit is not None else None
    workbook = {}
    for i, cells in _book_rows(snapshot, "Ekon_Hasil"):
        label = str(cells.get("A", ""))
        if re.search(rf"(?<!\d){depth}(?!\d)", label) and cells.get("B") == key:
            workbook = cells
            evidence.append(snapshot.evidence("atlas_workbook", f"Ekon_Hasil!C{i}:G{i}"))
            break
    reference = cba["metrik_teridentifikasi"].get(key, {})
    mapping = (("enpv", enpv, "C"), ("bcr", bcr, "F"), ("pv_biaya", pv_cost, "D"),
               ("pv_manfaat", pv_benefit, "E"))
    for name, value, col in mapping:
        unit = units.get(name, "IDR")
        ab = [snapshot.evidence("atlas_economic", f"/ecba/{depth}/metrik_teridentifikasi/{discount}%/{name}")]
        _check(log, f"identified_economics.{name}", value, reference.get(name), evidence + ab, unit)
        if workbook:
            cached = workbook.get(col)
            if cached is not None and unit == "IDR":
                cached *= IDR_PER_BILLION
            _check(log, f"identified_economics.{name}.workbook", reference.get(name), cached,
                   evidence + ab, unit, difference_reason="ECONOMIC_WORKBOOK_VARIANT")
    economic_irr = return_measure((difference(b, c) for b, c in zip(benefit, cost)), basis)
    economic_irr["evidence"] = evidence
    complete.update(
        identified_enpv=measure(enpv, "IDR", basis, evidence=evidence,
                                reason="ECONOMIC_SERIES_MISSING" if enpv is None else None),
        identified_bcr=measure(bcr, "x", basis, evidence=evidence,
                               reason="IDENTIFIED_COST_OR_BENEFIT_MISSING" if bcr is None else None),
        identified_eirr=economic_irr,
    )
    return complete, {
        "discount_percent": discount, "basis": "real", "scope": "identified_net_resources",
        "missing_components": cba.get("komponen_belum_terukur", ()),
        "evidence": evidence,
    }


def _assumptions(snapshot):
    f1, model = [], []
    for row, values in snapshot._assumptions["Asumsi_F1"]:
        if row <= 3 or not values.get("A"):
            continue
        lower, central, upper = (values.get(key) for key in ("B", "C", "D"))
        numeric_bounds = all(isinstance(a, Decimal) for a in (lower, central, upper))
        position = (central - lower) / (upper - lower) if numeric_bounds and upper > lower else None
        f1.append({
            "assumption_id": values["A"], "lower": lower, "value": central, "upper": upper,
            "unit": values.get("E"), "range_position": position, "range_label": values.get("F"),
            "verification": values.get("G"), "reported_source": values.get("H"), "reason": values.get("I"),
            "evidence_class": "as_reported_by_fs", "evidence": [
                snapshot.evidence("atlas_assumptions", f"Asumsi_F1!A{row}:I{row}")],
        })
    for row, values in snapshot._assumptions["Model_F4"]:
        if row <= 3 or not values.get("A"):
            continue
        model.append({"assumption_id": values["A"], "value": values.get("B"), "verification": values.get("C"),
                      "evidence_class": "model_assumption", "evidence": [
                          snapshot.evidence("atlas_assumptions", f"Model_F4!A{row}:C{row}")]})
    return {"f1": f1, "model": model}


def _fiscal(snapshot, case, imported, log):
    source = snapshot._documents["atlas_economic"]["fiskal"].get(case["id"])
    if source is None:
        return {}
    evidence = [snapshot.evidence("atlas_economic", f"/fiskal/{case['id']}")]
    # The fiscal publication uses billions for nominal NPV and IDR for
    # the real cash-flow series and its NPV.
    nominal = _financial_value(source.get("fiskal_npv_nominal_didiskonto_rp_miliar"))
    real = source.get("neraca_publik_PV_9persen_riil")
    real_npv = npv([row.get("neraca_publik_riil") for row in source["tahunan"]], Decimal("0.09"))
    original = imported["public_npv"]
    _check(log, "public_npv.atlas_variant", original["value"], nominal, original["evidence"] + evidence,
           difference_reason="FISCAL_PUBLICATION_VARIANT_UNRESOLVED")
    _check(log, "public_real_npv.atlas_series", real_npv, real, evidence)
    annual_financial = {row["tahun"]: row for row in case["tahun"]}
    real_fields = {
        "neraca_publik_riil": "fiskal", "belanja_publik_riil": "belanja_publik",
        "penerimaan_publik_riil": "penerimaan_publik",
    }
    mismatched = []
    for row in source["tahunan"]:
        financial = annual_financial.get(row["tahun"], {})
        for real_field, nominal_field in real_fields.items():
            amount = _financial_value(financial.get(nominal_field))
            escalation = financial.get("eskalasi")
            calculated = amount / escalation if amount is not None and escalation else None
            if not _close(calculated, row.get(real_field)):
                mismatched.append({"year": row["tahun"], "field": real_field})
    log.append(update_check("public_real_cashflow.atlas_vs_fs", "variant" if mismatched else "matched",
                            "FISCAL_REAL_ANNUAL_VARIANT" if mismatched else "FISCAL_REAL_ANNUAL_MATCH",
                            evidence + original["evidence"], mismatched_periods=mismatched))
    return {
        "normalization": "NOMINAL_NPV_BILLION_IDR_REAL_SERIES_IDR",
        "money_unit": "IDR",
        "annual_real": source["tahunan"], "evidence": evidence,
        "nominal_npv_variant": _imported(nominal, "IDR", "nominal", evidence),
        "real_npv_9_percent_variant": _imported(real, "IDR", "real", evidence),
        "institutional_evidence": [snapshot.evidence("atlas_economic", "/kelembagaan")],
    }


def _sensitivity(snapshot, depth):
    source = snapshot._documents["atlas_sensitivity"]
    options = {}
    for public, raw in (("matched_schedule", "banding_jadwal_sepadan"), ("hold_phase3", "penahanan_tahap3")):
        row = source[raw]["-" + depth]
        evidence = [snapshot.evidence("atlas_sensitivity", f"/{raw}/-{depth}")]
        options[public] = {
            "fnpv": _imported(_financial_value(row.get("fnpv")), "IDR", "nominal", evidence),
            "firr": _imported(_financial_value(row.get("firr"), "%"), "%", "nominal", evidence),
        }
    curves = {factor: [
        {**row, "fnpv": _financial_value(row.get("fnpv")), "firr": _financial_value(row.get("firr"), "%")}
        for row in series                       if str(row["kedalaman"]).strip().lstrip("-−") == depth]
              for factor, series in source["sensitivitas"].items()}
    tornado = [{**row, **{field: _financial_value(row.get(field)) for field in ("rendah", "tinggi", "span")}}
               for row in source["tornado"]]
    return {"scope": "independent_FS_published_stress_cases", "rate_unit_in_curves": "%",
            "money_unit": "IDR", "tornado_factor_basis": "source_parameter_units",
            **options, "curves": curves,
            "tornado": tornado, "evidence": [
                snapshot.evidence("atlas_sensitivity", "/tornado"),
                snapshot.evidence("atlas_sensitivity", "/sensitivitas")]}


def _horizons(annual, phases):
    anchor = next((p["operation_year"] for p in phases if p["phase_id"] == "PH1"), None)
    if anchor is None:
        return []
    fields = ("project_idr", "equity_idr", "public_idr", "delta_idr", "identified_economic_net_idr", "teu", "ton")
    result = []
    for count in (5, 10, 20, 30):
        rows = [r for r in annual if anchor <= r["year"] < anchor + count]
        result.append({"years": count, "from_year": anchor, "through_year": rows[-1]["year"] if rows else None,
                       "covered_years": len(rows), "status": "complete" if len(rows) == count else "partial",
                       "totals": {field: total(r.get(field) for r in rows) if rows else None for field in fields}})
    return result


def _run(snapshot, case_id, discount, commitments):
    index, case = _cases(snapshot, case_id)
    depth, _, _, demand = case_id.split("-", 3)
    log = list(snapshot._reconciliation)
    annual, metrics, annual_evidence = _annual(snapshot, index, case, commitments, log)
    imported = _financial_measures(snapshot, case, index, metrics, log)
    lowest_year = number(case["metrik"].get("tahun_kas_terendah"), "fs_lowest_cash_year")
    metrics["fs_lowest_cash_year"] = _imported(lowest_year, "tahun", "calendar", [
        _case_value(snapshot, index, "metrik/tahun_kas_terendah")])
    for measure_id in ("fs_program_gap", "fs_equity_gap"):
        target = "fnpv" if measure_id == "fs_program_gap" else "equity_npv"
        reference = imported[target]["value"]
        _check(log, f"{measure_id}.definition", imported[measure_id]["value"],
               None if reference is None else max(ZERO, -reference),
               imported[measure_id]["evidence"] + imported[target]["evidence"])
    phases = _phases(snapshot, case, index, log)
    capital, transactions = _capital(snapshot, depth, case, index, log)
    economics, cba = _cba(snapshot, depth, discount, demand, annual, log)
    metrics.update(economics)
    result = {
        "method_id": METHOD, "package_id": snapshot.package_id, "review_state": snapshot.review_state,
        "case_id": case_id, "phase2_depth_lws": -int(depth), "base_year": snapshot.base_year,
        "price_mode": snapshot.price_mode, "status": "partial", "metrics": metrics,
        "discount_rates_percent": {key: None if case["biaya_modal"].get(key) is None
                                   else case["biaya_modal"][key] * HUNDRED for key in ("wacc", "ke", "kd")},
        "annual": annual, "annual_evidence": annual_evidence, "phases": phases,
        "capital_assets": capital, "capital_transactions": transactions,
        "capital_transaction_status": "imported" if case_id == snapshot.default_case_id else "missing_input",
        "cargo_slices": _cargo(snapshot, case, depth, demand, index, log),
        "cba": cba, "fiscal": _fiscal(snapshot, case, imported, log),
        "assumptions": _assumptions(snapshot), "sensitivity": _sensitivity(snapshot, depth),
        "horizons": _horizons(annual, phases), "reconciliation": log,
        "published_reference": {"case_id": case_id, "metrics": imported},
    }
    return result


def _blocked_override(snapshot, case_id, overrides):
    index, case = _cases(snapshot, case_id)
    log = []
    published = _financial_measures(snapshot, case, index, {}, log)
    unavailable = {name: (metric["unit"], metric["basis"]) for name, metric in published.items()}
    unavailable.update({"funding_gap": ("IDR", "nominal"), "funding_gap_year": ("tahun", "calendar"),
                        "funding_cumulative": ("IDR", "nominal"), "enpv": ("IDR", "real"),
                        "eirr": ("%", "real"), "bcr": ("x", "real")})
    return {
        "method_id": METHOD, "package_id": snapshot.package_id, "case_id": case_id,
        "base_year": snapshot.base_year, "review_state": snapshot.review_state,
        "phase2_depth_lws": -int(case_id[:2]), "status": "partial",
        "requested_override_ids": sorted(overrides),
        "metrics": {name: measure(None, unit, basis, reason="OVERRIDE_MODEL_INPUTS_UNVERIFIED")
                    for name, (unit, basis) in unavailable.items()},
        "annual": [], "phases": [], "published_reference": {"case_id": case_id, "metrics": published},
        "reconciliation": [update_check("override_readiness", "missing_input",
                                        "OVERRIDE_MODEL_INPUTS_UNVERIFIED")],
    }


def run_project_finance(    snapshot: ProjectCostSnapshot, *, case_id: str | None = None, cba_discount_percent: int = 9,
    overrides: Mapping | None = None, commitments_by_year: Mapping[int, object] | None = None,
) -> dict:
    """Return the local SB-12 case bundle. Unknown source inputs stay null."""
    case_id = snapshot.default_case_id if case_id is None else case_id
    if case_id not in snapshot.case_ids:
        raise ProjectCostInputError("UNKNOWN_FS_CASE", "case_id")
    if type(cba_discount_percent) is not int or cba_discount_percent not in (6, 9, 12):
        raise ProjectCostInputError("UNSUPPORTED_ECONOMIC_DISCOUNT", "cba_discount_percent")
    if overrides is not None and (not isinstance(overrides, Mapping)
                                  or any(not isinstance(key, str) or not key for key in overrides)):
        raise ProjectCostInputError("INVALID_OVERRIDES", "overrides")
    with localcontext() as arithmetic:
        arithmetic.prec = 28
        try:
            result = (_blocked_override(snapshot, case_id, overrides) if overrides else
                      _run(snapshot, case_id, cba_discount_percent, commitments_by_year))
        except (KeyError, TypeError, IndexError, AttributeError):
            raise ProjectCostInputError("INVALID_SOURCE_SCHEMA", "project_cost_case") from None
        return serialized(result)
