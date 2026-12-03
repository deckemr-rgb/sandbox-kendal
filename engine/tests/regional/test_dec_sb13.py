"""K08 coverage for the December port regional adapter."""

from copy import deepcopy
from dataclasses import replace
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
import json
import os

import pytest

from kendal import contract
from kendal.contract import Context
from kendal.regional import type_i
from kendal.regional import port


YEARS = range(2026, 2033)
PHASES = [
    {"phase_id": "PH1", "construction_start_year": 2026, "operation_year": 2028},
    {"phase_id": "PH2", "construction_start_year": 2029, "operation_year": 2030},
    {"phase_id": "PH3", "construction_start_year": 2031, "operation_year": 2032},
]


def world(direct, indirect, va, employment, kendal, rest):
    def block(output, ntb, labor, local):
        return {"output": output, "ntb": ntb, "kompensasi_tenaga_kerja": ntb / 2,
                "orang_tahun_jateng_proksi": labor, "ntb_kendal_proksi": local}
    return {"langsung": block(direct, va / 2, employment / 2, kendal / 2),
            "tidak_langsung": block(indirect, va / 2, employment / 2, kendal / 2),
            "tipe_I": block(direct + indirect, va, employment, kendal),
            "limpahan_output_luar_jateng_tipe_I": rest,
            "ntb_jateng_persen_pdrb_2025": va / 100,
            "ntb_kendal_proksi_persen_pdrb_2025": kendal / 10}


def cohort(scope, cargo, unit, channel, geo, quantity, phase=None):
    row = {"allocation_id": f"test/{cargo}/{channel}/{phase}", "cargo_slice_id": cargo,
           "scenario_version_id": scope, "channel_id": channel, "geography_id": geo,
           "year": 2030, "quantity": str(quantity), "fraction": "0.1",
           "unit": unit, "linked_source_ids": ["atlas_technical"]}
    return row | ({"phase_id": phase} if phase else {})


@pytest.fixture
def case(tmp_path, monkeypatch):
    monkeypatch.setenv("SANDBOX_FS_ROOT", str(tmp_path))
    source = tmp_path / "keluaran" / "ekonomi-kelembagaan.json"
    source.parent.mkdir()
    period = {"dengan": world(120, 80, 70, 100, 28, 50), "tanpa": world(20, 10, 10, 20, 4, 9),
              "selisih": world(100, 70, 60, 80, 24, 41), "belanja_publik_alternatif": 4}
    source.write_text(json.dumps({"makro": {"kasus": {"12": {band: {
        "2026–2032": period, "konstruksi_T1": period, "konstruksi_T2": period, "konstruksi_T3": period}
        for band in ("rendah", "tengah", "tinggi")}}},
        "private_payload": {"secret": "never-serialize-this"}}), encoding="utf-8")
    package = {"package_hash": "technical-hash", "source": {"source_id": "atlas_technical",
               "access": "local_only", "sha256": "a" * 64, "model_as_of": "2026-12-01"}}
    scenario = {"scenario_version_id": "scenario@1", "start_year": YEARS.start, "end_year": YEARS.stop - 1,
                "currency": "IDR", "price_mode": "real", "real_base_year": 2026, "option_depth_lws_m": -12,
                "phase_schedule": PHASES, "shocks": {}, "assumptions": [], "seed": 5}
    baseline = dict(scenario, scenario_version_id="baseline@1", phase_schedule=[], option_depth_lws_m=None)
    context = Context({"project_id": "pelabuhan-kendal", "location_ids": ["33.24"]}, scenario, baseline,
                      {"license_scope": "local_only"}, {"activity": {"port_package": package}})
    fiscal = [{"tahun": year, "penerimaan_publik_riil": "14", "pajak_pusat_model_riil": "10",
               "fee_konsesi_model_riil": "3", "neraca_publik_riil": "8", "belanja_publik_riil": "6",
               "penerimaan_PAD_terkonfirmasi": None, "penerimaan_PNBP_terkonfirmasi": None} for year in YEARS]
    finance = {"case_id": "12-S-B-rencana", "package_id": "finance-test", "base_year": 2026,
               "method_id": "finance.project_cost.v1", "phases": PHASES,
               "annual": [{"year": year, "capex_real_idr": "10", "ton": "0", "teu": str(7 if year == 2030 else 0)}
                          for year in YEARS],
               "fiscal": {"annual_real": fiscal, "evidence": [{"source_id": "atlas_economic",
                           "sha256": sha256(source.read_bytes()).hexdigest(), "locator": "private-locator"}]}}
    routes = [{"channel_id": "competitor", "geography_id": "33.74"},
              {"channel_id": "alternate_route", "geography_id": "33.25"}]
    def activity(scope, project):
        rows = [cohort(scope, "A", "TEU", "unallocated", "33.24", 3)]
        if project:
            rows += [cohort(scope, "A", "TEU", "physical", "33.24", 5, "PH2"),
                     cohort(scope, "A", "TEU", "physical", "33.24", 2, "PH3"),
                     cohort(scope, "A", "TEU", "competitor", "33.74", 2)]
        else:
            rows += [cohort(scope, "A", "TEU", "competitor", "33.74", 5),
                     cohort(scope, "A", "TEU", "alternate_route", "33.25", 4)]
        annual = {str(y): {"ton": {"physical": "0", "market_demand": "0"},
                            "TEU": {"physical": str(7 if project and y == 2030 else 0),
                                    "market_demand": str(12 if y == 2030 else 0)}} for y in YEARS}
        return {"metrics": [], "ledger": rows, "diagnostics": {"annual": annual, "routes": routes,
                "market_case": "base", "package_hash": package["package_hash"], "comparison_depth_lws_m": -12,
                "schedule": PHASES if project else []}}
    modeled = activity("scenario@1", True)
    baseline_run = activity("baseline@1", False)
    proposal = {"proposal_ref": "scenario@1", "case_id": "program-12", "groups": {}, "shocks": {}, "patches": []}
    return context, modeled, baseline_run, finance, proposal


def point(result, name, geo="33", *, year=None, period=None, phase=None, recipient=None, unit=None):
    matched = [p for p in result["metrics"] if p["metric_id"] == name and p["geography_id"] == geo
               and p.get("year") == year and p.get("period") == period and p.get("phase_id") == phase
               and p.get("beneficiary_group_id") == recipient and (unit is None or p["unit"] == unit)]
    assert len(matched) == 1, (name, geo, year, period, phase, recipient)
    return matched[0]


def test_k08_type_i_independent_fixture():
    inverse = type_i.inverse([["0.2", "0.1"], ["0", "0.5"]])
    output = [type_i.dot(row, [Decimal(70), Decimal(50)]) for row in inverse]
    assert output == [100, 100]
    assert sum(output) - 120 == 80
    assert type_i.dot(output, [Decimal("0.4"), Decimal("0.3")]) == 70


def test_k08_import_reconciles_type_i_geo_and_keeps_local_scope(case):
    result = port.assess_port(*case)
    for row in result["metrics"]:
        contract.validate("MetricPoint", row)
    period = "2026–2032"
    ntb = lambda geo: Decimal(point(result, "regional_ntb", geo, period=period)["value"])
    assert ntb("33") == ntb("33.24") + ntb("33-rest") == Decimal(60_000_000_000)
    assert ntb("33.24") == ntb("unallocated") == Decimal(24_000_000_000)
    direct = point(result, "regional_direct", period=period)
    indirect = point(result, "regional_indirect", period=period)
    assert Decimal(direct["value"]) + Decimal(indirect["value"]) == Decimal("170e9")
    assert point(result, "regional_spillover_output", "outside-33", period=period)["value"] == "41000000000"
    assert point(result, "regional_alternative_public_spend", period=period)["value"] == "4000000000"
    assert point(result, "regional_induced", "33.24", year=2030)["value"] is None
    assert point(result, "regional_supply", "33.24", year=2030)["value"] is None
    assert point(result, "construction_fte", period="2026–2027", phase="PH1")["value"] == "80"
    assert point(result, "construction_fte", period="2029–2029", phase="PH2")["value"] is None
    assert point(result, "operation_fte", "33.24", year=2030)["value"] is None
    exported = json.dumps(result)
    assert "never-serialize-this" not in exported
    assert "private-locator" not in exported
    assert result["diagnostics"]["access"] == "local_only"


@pytest.mark.parametrize("change", ["prefix", "shocks", "groups", "patches", "branch", "calendar",
                                     "baseline", "activity", "activity_inputs", "cargo", "price_basis", "override"])
def test_k08_published_program_is_held_outside_matching_scope(case, change):
    context, modeled, baseline, finance, proposal = deepcopy(case)
    if change == "prefix":
        proposal["case_id"] = "terminal-i-12"
        context.scenario["phase_schedule"] = PHASES[:2]
    elif change == "shocks":
        proposal["shocks"]["demand_multiplier"] = "0.9"
    elif change == "groups":
        proposal["groups"]["identity"] = {"site": "changed"}
    elif change == "patches":
        proposal["patches"].append({"operation": "add"})
    elif change == "branch":
        finance["case_id"] = "14-S-B-rencana"
    elif change == "calendar":
        finance["annual"].pop()
    elif change == "baseline":
        context.baseline["phase_schedule"] = PHASES[:1]
    elif change == "activity":
        modeled["diagnostics"]["market_case"] = "high"
    elif change == "activity_inputs":
        context.inputs["activity"]["asset_life_years"] = {"PH1": 5}
    elif change == "cargo":
        modeled["diagnostics"]["annual"]["2030"]["TEU"]["physical"] = "6"
    elif change == "price_basis":
        context.scenario["real_base_year"] = 2025
    elif change == "override":
        finance["requested_override_ids"] = ["changed"]
    result = port.assess_port(context, modeled, baseline, finance, proposal)
    assert point(result, "fiscal_revenue", "ID", year=2030)["value"] is None
    assert point(result, "regional_ntb", "33.24", year=2030)["value"] is None
    assert not any(p["value"] is not None and p["metric_id"] == "regional_ntb" for p in result["metrics"])


def test_k08_fiscal_receipts_leave_unassigned_recipient_explicit(case):
    result = port.assess_port(*case)
    def receipt(group):
        return point(result, "fiscal_revenue", "ID", year=2030, recipient=group)["value"]
    assert receipt(None) == "14"
    assert receipt("pemerintah-pusat") == "10"
    assert receipt("konsesi-penerima-belum-terkonfirmasi") == "3"
    assert receipt("penerima-belum-teralokasi") == "1"
    assert receipt("pad-terkonfirmasi") is None
    assert receipt("pnbp-terkonfirmasi") is None


def test_k08_cargo_uses_quantity_once_and_preserves_unmatched(case):
    result = port.assess_port(*case)
    assert point(result, "cargo_diverted", "33-rest", year=2030, unit="TEU")["value"] == "7"
    assert point(result, "cargo_diversion_unattributed", "unallocated", year=2030,
                 unit="TEU")["value"] == "0"
    context, modeled, baseline, finance, proposal = deepcopy(case)
    baseline["ledger"] = [r for r in baseline["ledger"] if r["channel_id"] != "alternate_route"]
    result = port.assess_port(context, modeled, baseline, finance, proposal)
    assert point(result, "cargo_diverted", "33-rest", year=2030, unit="TEU")["value"] == "3"
    assert point(result, "cargo_diversion_unattributed", "unallocated", year=2030,
                 unit="TEU")["value"] == "4"


def test_k08_identical_activity_is_zero_but_missing_ledger_stays_null(case):
    context, modeled, _, finance, proposal = deepcopy(case)
    same = replace(context, baseline=context.scenario)
    result = port.assess_port(same, modeled, modeled, finance, proposal)
    assert point(result, "cargo_diverted", "33-rest", year=2030, unit="TEU")["value"] == "0"
    assert point(result, "regional_induced", "33.24", year=2030)["value"] is None
    modeled["ledger"] = []
    result = port.assess_port(same, modeled, modeled, finance, proposal)
    assert point(result, "cargo_diverted", "33-rest", year=2030, unit="TEU")["value"] is None


def test_k08_hash_mismatch_withholds_macro_only(case):
    context, modeled, baseline, finance, proposal = case
    finance["fiscal"]["evidence"][0]["sha256"] = "0" * 64
    result = port.assess_port(context, modeled, baseline, finance, proposal)
    assert "ECONOMICS_HASH_MISMATCH" in result["diagnostics"]["reason_codes"]
    assert point(result, "fiscal_revenue", "ID", year=2030)["value"] == "14"
    assert point(result, "regional_ntb", "33", period="2026–2032")["value"] is None



def test_k08_duplicate_ledger_allocation_withholds_cargo_comparison(case):
    context, modeled, baseline, finance, proposal = case
    modeled["ledger"].append(modeled["ledger"][0])
    result = port.assess_port(context, modeled, baseline, finance, proposal)
    assert point(result, "cargo_diverted", "33-rest", year=2030, unit="TEU")["value"] is None
    assert point(result, "fiscal_revenue", "ID", year=2030)["value"] == "14"


def test_k08_reverse_diversion_and_distinct_outside_province(case):
    context, modeled, baseline, finance, proposal = case
    for world in (modeled, baseline):
        world["diagnostics"]["routes"][1]["geography_id"] = "outside-33"
    next(r for r in baseline["ledger"] if r["channel_id"] == "alternate_route")["geography_id"] = "outside-33"
    comparison = replace(context, scenario=context.baseline, baseline=context.scenario)
    result = port.assess_port(comparison, baseline, modeled, finance, proposal)
    assert point(result, "cargo_diverted", "33-rest", year=2030, unit="TEU")["value"] == "-3"
    assert point(result, "cargo_diverted", "outside-33", year=2030, unit="TEU")["value"] == "-4"


def test_k08_unreconciled_type_i_total_is_held(case):
    context, modeled, baseline, finance, proposal = case
    source = Path(os.environ["SANDBOX_FS_ROOT"]) / "keluaran/ekonomi-kelembagaan.json"
    data = json.loads(source.read_bytes())
    period = data["makro"]["kasus"]["12"]["tengah"]["2026–2032"]
    period["dengan"]["tipe_I"]["output"] += 10
    period["selisih"]["tipe_I"]["output"] += 10
    updated = json.dumps(data).encode()
    source.write_bytes(updated)
    finance["fiscal"]["evidence"][0]["sha256"] = sha256(updated).hexdigest()
    result = port.assess_port(context, modeled, baseline, finance, proposal)
    assert point(result, "regional_net", period="2026–2032")["value"] is None
    assert point(result, "regional_direct", period="2026–2032")["value"] == "100000000000"


@pytest.mark.skipif(os.getenv("SB13_VERIFY_LOCAL") != "1", reason="Local FS/Atlas verification is opt-in")
@pytest.mark.parametrize("case_id", ["program-12", "program-14", "terminal-i-12", "program-12-edited"])
def test_k08_authorized_local_case(case_id):
    from service.kendal_model import finance_for_scope, paired_activity, port_context

    picked = case_id.removesuffix("-edited")
    proposal = {"proposal_ref": f"{picked}@1", "case_id": picked, "groups": {}, "patches": [],
                "shocks": {"demand_multiplier": "0.9"} if case_id.endswith("-edited") else {}}
    context, selection = port_context(proposal, 5)
    modeled, baseline = paired_activity(context)
    finance = finance_for_scope(proposal, selection)
    result = port.assess_port(context, modeled, baseline, finance, proposal)

    def require(condition, check):
        # The local acceptance log carries verification identifiers only.
        if not condition:
            pytest.fail(check, pytrace=False)

    diagnostics = result["diagnostics"]
    active = case_id in {"program-12", "program-14"}
    require((diagnostics["economic_scope"] == "matched_full_program") == active, "FS_CASE_SCOPE")
    require(any(p["value"] is not None for p in result["metrics"] if p["metric_id"] == "cargo_diverted"),
            "CARGO_PAIRING")
    if not active:
        require(not any(p["value"] is not None for p in result["metrics"]
                        if p["metric_id"] in {"regional_ntb", "fiscal_revenue"}), "SCOPE_LEAK")
        return

    by_source = {ref["source_id"]: ref["sha256"] for ref in diagnostics["sources"]}
    source = Path(os.getenv("SANDBOX_FS_ROOT", "E:/fs-pelabuhan-kendal")) / "keluaran/ekonomi-kelembagaan.json"
    raw = source.read_bytes()
    require(by_source["atlas_economic"] == by_source["fs_economic"] == sha256(raw).hexdigest(),
            "PINNED_ECONOMIC_MIRROR")
    doc = json.loads(raw.decode("utf-8-sig"), parse_float=Decimal)
    depth = case_id[-2:]
    macro = doc["makro"]["kasus"][depth]["tengah"]
    periods = [span for span in macro if span[:2].isdigit()]
    require(len(result["period_comparison"]) == len(macro) * 6, "MACRO_PERIOD_COVERAGE")
    for period in periods:
        effects = {geo: Decimal(point(result, "regional_ntb", geo, period=period)["value"])
                   for geo in ("33", "33.24", "33-rest", "unallocated")}
        source_ntb = Decimal(macro[period]["selisih"]["tipe_I"]["ntb"]) * Decimal(1_000_000_000)
        require(abs(effects["33"] - source_ntb) <= max(Decimal("0.01"), abs(source_ntb) * Decimal("1e-9")),
                "INDEPENDENT_FS_NTB_RECONCILIATION")
        require(abs(effects["33"] - effects["33.24"] - effects["33-rest"]) <= Decimal("0.01")
                and effects["33.24"] == effects["unallocated"], "NESTED_GEOGRAPHY_RECONCILIATION")

    numeric_net = [row for row in result["metrics"] if row["metric_id"] == "regional_net"
                   and row.get("geography_id") == "33" and row["value"] is not None]
    require(len(numeric_net) == len(macro), "TYPE_I_OUTPUT_RECONCILIATION")
    for row in doc["fiskal"][finance["case_id"]]["tahunan"]:
        v = point(result, "fiscal_revenue", "ID", year=row["tahun"])["value"]
        require(v is not None and Decimal(v) == Decimal(row["penerimaan_publik_riil"]),
                "ANNUAL_FISCAL_RECONCILIATION")
    require(any(r["unattributed"] not in {None, "0"} for r in diagnostics["cargo_reconciliation"]),
            "EXPLICIT_UNASSIGNED_CARGO")
    require(not any(p["value"] is not None for p in result["metrics"] if p["metric_id"] == "operation_fte"),
            "OPERATING_EMPLOYMENT_STOCK_UNVERIFIED")
