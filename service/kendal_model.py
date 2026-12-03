"""Read the authorized Kendal packages on the local host and assemble program comparisons."""

from dataclasses import replace
from decimal import Decimal, localcontext
from functools import lru_cache
from hashlib import file_digest, sha256
import json
import os
import re
from pathlib import Path

from kendal import activity, data, finance, forecast
from kendal.contract import CONTRACTS, Context, canonical_hash

CATALOG = CONTRACTS / "kendal" / "program.json"
ATLAS = Path(os.getenv("SANDBOX_ATLAS_ROOT", "E:/atlas-kendal-runtime"))
FS = Path(os.getenv("SANDBOX_FS_ROOT", "E:/fs-pelabuhan-kendal"))
ARCHIVE = ATLAS / "arsip-bab-kelayakan-2026-12-03/public/financial-feasibility"


def spatial_inventory():
    root = Path(os.getenv("REVC_RUNTIME_DIR", str(CONTRACTS.parent / ".runtime/dec-revc"))) / "geography"
    try:
        raw = (root / "manifest.json").read_bytes()
        manifest = json.loads(raw)
        digest = manifest["payloadSha256"]
        if (manifest["schema"] != 1 or manifest["cutoffAt"] != "2026-11-30T23:59:59+07:00"
                or not re.fullmatch(r"[a-f0-9]{64}", digest)):
            return None
        with (root / (digest + ".json")).open("rb") as stream:
            if file_digest(stream, "sha256").hexdigest() != digest:
                return None
        from .kendal_spatial import site_digest
        return {"manifest_hash": sha256(raw).hexdigest(), "payload_hash": digest,
                "site_index_hash": site_digest(root / (digest + "-site-v2.sqlite3")),
                "geography_version": manifest["geographyVersion"], "layers": manifest["layers"],
                "audit": manifest["audit"], "sources": manifest["sources"], "admin": manifest["admin"]}
    except (OSError, ValueError, KeyError, TypeError):
        return None


@lru_cache(maxsize=1)
def baseline_snapshot():
    snapshot = data.load_baseline(ATLAS, fs_root=FS).as_dict()
    source = ATLAS / "dunia-mentah/statistik/pdrb/pdrb-2020-2024.pdf"
    digest = "6d80c2a4cf79d5f932f3c9ceed7656b93c6e91ff731f814258e37fcdabc43338"
    try:
        with source.open("rb") as stream:
            available = file_digest(stream, "sha256").hexdigest() == digest
    except OSError:
        available = False
    # Independently transcribed from the total row, not inferred from the graph.
    values = ["30449.02", "31632.28", "33428.96", "35287.70", "37201.45"]
    series = {
        "metric_id": "pdrb_adhk_2010", "label": "PDRB Kendal atas dasar harga konstan 2010",
        "unit": "miliar IDR", "geography_id": "33.24", "status": "available" if available else "missing_input",
        "source_id": "bps-kendal-pdrb-2020-2024", "sha256": digest, "released_at": "2025-04-11",
        "publisher": "BPS Kabupaten Kendal", "locator": "Tabel 2, hlm. 134 (PDF 152), baris total",
        "url": "https://kendalkab.bps.go.id/id/publication/2025/04/11/738cc397e20d83533a3321ff/lapor.go.id",
        "coverage": "Kabupaten Kendal, 2020–2024", "rights": "Agregat statistik untuk rujukan lokal",
        "points": [{"year": 2020 + i, "value": value,
                    "status": ("sangat sementara" if i == 4 else "sementara" if i == 3 else "resmi")}
                   for i, value in enumerate(values)] if available else [],
    }
    snapshot["series"] = [series]
    snapshot["spatial_inventory"] = spatial_inventory()
    from .kendal_inventory import reconcile_map_inventory
    reconcile_map_inventory(snapshot, snapshot["spatial_inventory"])
    snapshot["source_manifest_hash"] = snapshot["manifest_hash"]
    snapshot["manifest_schema"] = "kendal.catalog.full.v1"
    snapshot["manifest_hash"] = canonical_hash({
        key: value for key, value in snapshot.items() if key not in ("snapshot_id", "manifest_hash")
    })
    snapshot["snapshot_id"] = "kendal-status-quo:" + snapshot["manifest_hash"]
    return snapshot


@lru_cache(maxsize=1)
def project_cost():
    return finance.load_project_cost_snapshot(FS, ARCHIVE)


@lru_cache(maxsize=1)
def port_package():
    return activity.load_port_package(
        ARCHIVE / "teknis-pasar.json", source_id="atlas_technical", model_as_of="2026-12-01",
        expected_sha256=project_cost().file_hashes["atlas_technical"],
    )


@lru_cache(maxsize=1)
def program_catalog():
    catalog = json.loads(CATALOG.read_text(encoding="utf-8-sig"))
    cost = project_cost()
    package = port_package()
    catalog["schedules"] = {
        row["id"]: activity.port_schedule(package, row["depth_lws"] or -12, "base", len(row["phase_ids"]))
        for row in catalog["scenario_matrix"]
    }
    catalog["package_id"] = cost.package_id
    catalog["model"] = cost.public_metadata()
    catalog["prefill"] = {
        "project_id": {"value": "pelabuhan-kendal", "source_id": "fs-f1-model-context"},
        "vertical_datum": {"value": "LWS", "source_id": "fs-f1-model-context"},
        "construction_schedule": {"value": package["timing"]["t1_construction_years"],
                                  "source_id": "atlas_technical", "unit": "tahun", "phase_id": "PH1"},
        "operation_schedule": {"value": package["timing"]["t1_operation"],
                               "source_id": "atlas_technical", "unit": "tahun", "phase_id": "PH1"},
        "capacity": {"value": package["timing"]["t1_max_tonnes_year"], "unit": "ton/tahun",
                     "source_id": "atlas_technical", "phase_id": "PH1"},
        "sediment_case": {"value": "none", "source_id": "atlas_technical",
                          "reason": "Skrining awal memakai distribusi tanpa mitigasi teknis. Pilihan lain adalah breakwater dan combined."},
        "institution": {"value": "S-B", "source_id": "fs-f1-model-context"},
    }
    published = finance.run_project_finance(cost)
    catalog["assumptions"] = published["assumptions"]
    bindings = {"exchange_rate": "kurs_jisdor_usd", "tax": "pph_badan_umum",
                "phase3_trigger": "pemicu_utilisasi_tahap_3", "tariff": "tarif_realisasi_terminal_kendal",
                }
    assumptions = {row["assumption_id"]: row for row in published["assumptions"]["f1"]}
    for field, identifier in bindings.items():
        item = assumptions[identifier]
        field_item = dict(item)
        if field in ("tax", "phase3_trigger"):
            if not str(item["unit"]).startswith("persen"):
                raise ValueError("SOURCE_PERCENTAGE_UNIT_UNEXPECTED")
            for key in ("lower", "upper", "value"):
                if item.get(key) is not None:
                    field_item[key] = str(Decimal(str(item[key])) / 100)
            field_item["unit"] = "fraksi"
        catalog["prefill"][field] = {**field_item, "source_id": item["evidence"][0]["source_id"]}
    sediment = assumptions["sedimentasi_kolam_tahunan_indikatif"]
    catalog["prefill"]["maintenance_dredging_m3"] = {
        "value": None, "unit": "m³/tahun", "source_id": sediment["evidence"][0]["source_id"],
        "reason": "Konversi laju sedimentasi (m/tahun) ke volume memerlukan luas efektif kolam.",
    }
    catalog["prefill"]["capex"] = {**published["metrics"]["capex_nominal"],
                                    "source_id": "atlas_workbook", "case_id": published["case_id"]}
    catalog["prefill"]["price_basis"] = {"value": "CAPEX nominal dan riil, FCFF nominal pada WACC nominal",
                                          "source_id": "atlas_workbook"}
    return catalog


def port_context(proposal, seed):
    catalog = program_catalog()
    selected = next((row for row in catalog["scenario_matrix"] if row["id"] == proposal["case_id"]), None)
    if selected is None:
        raise ValueError("UNKNOWN_PORT_CASE")
    phases = selected["phase_ids"]
    depth = selected["depth_lws"] or -12
    schedule = activity.port_schedule(port_package(), depth, "base", len(phases))
    geography = baseline_snapshot()
    shocks = dict(proposal.get("shocks", {}))
    if "sedimentation_multiplier" in shocks:
        shocks["sediment_multiplier"] = shocks.pop("sedimentation_multiplier")
    scenario = {
        "scenario_version_id": proposal["proposal_ref"], "project_version": catalog["version"],
        "start_year": 2026, "end_year": catalog["end_year"], "real_base_year": 2026,
        "currency": "IDR", "price_mode": "real", "phase_schedule": schedule,
        "option_depth_lws_m": selected["depth_lws"], "seed": seed, "assumptions": [], "shocks": shocks,
    }
    baseline = dict(scenario, scenario_version_id="tanpa-program@1", phase_schedule=[], option_depth_lws_m=None,
                    shocks={k: v for k, v in shocks.items() if k in ("demand_multiplier", "sediment_multiplier")})
    assets = {"PH1": "KDL-ALUR-01/T1/-7", "PH2": f"KDL-ALUR-01/T2/-7-{depth}",
              "PH3": "KDL-ALUR-01/T3/-12--14" if depth == -12 else "KDL-KOLAM-01/T3/EXT"}
    project = {"project_id": "pelabuhan-kendal", "location_ids": ["33.24"], "asset_ids": list(assets.values()),
               "phase_ids": ["PH1", "PH2", "PH3"], "cargo_slice_ids": ["KDL/CURAH/KENDAL", "KDL/BOX/KENDAL"]}
    snapshot = {"snapshot_id": geography["snapshot_id"], "geography_version": geography["geography_version"],
                "manifest_hash": geography["manifest_hash"], "license_scope": "local_only", "publication_cutoff": "2026-11-30",
                "source_records": [{"source_id": "atlas_technical", "access": "local_only"}]}
    config = {"port_package": port_package(), "market_case": "base", "dredging_asset_ids": assets,
              "comparison_depth_lws_m": depth}
    engineering = proposal.get("groups", {}).get("engineering", {})
    config["sediment_case"] = engineering.get("sediment_case") or "none"
    capacity = engineering.get("capacity")
    if capacity is not None:
        config["capacity_overrides"] = capacity if isinstance(capacity, dict) else {"PH1": capacity}
    gate = engineering.get("phase3_trigger")
    if gate is None:
        gate = catalog["prefill"]["phase3_trigger"].get("value")
    if gate is not None and 0 < Decimal(str(gate)) <= 1:
        config["phase3_utilization_gate"] = gate
    from .kendal_spatial import site_inputs
    inventory = geography.get("spatial_inventory")
    directory = Path(os.getenv("REVC_RUNTIME_DIR", str(CONTRACTS.parent / ".runtime/dec-revc"))) / "geography"
    spatial, cover = site_inputs(directory, inventory, proposal.get("patches", []))
    if inventory:
        snapshot["revc_manifest_hash"] = inventory["manifest_hash"]
        snapshot["revc_snapshot_id"] = spatial["snapshot"]["id"]
    inputs = {"activity": config, "environment": {"spatial": spatial}, "worldcover_intersections": cover}
    return Context(project, scenario, baseline, snapshot, inputs), selected


def paired_activity(context):
    modeled = activity.run(context)
    baseline = activity.run(replace(context, scenario=context.baseline))
    return modeled, baseline

def finance_for_scope(proposal, selection):
    depth = selection["depth_lws"] or -12
    groups = proposal.get("groups", {})
    inputs = dict(groups.get("finance", {}))
    institution = inputs.get("institution", "S-B")
    if institution in ("S-A", "S-B", "S-C", "S-D", "S-E"):
        inputs.pop("institution", None)
    else:
        institution = "S-B"
    case = f"{abs(depth)}-{institution}-rencana"
    rate = inputs.pop("discount_rate", None)
    schedule = inputs.pop("financing_schedule", None)
    funding = None
    if schedule is not None:
        try:
            if not isinstance(schedule, dict):
                raise ValueError
            funding = {int(y): str(v) for y, v in schedule.items()}
            if any(not 2026 <= y <= 2061 or not Decimal(v).is_finite() or Decimal(v) < 0 for y, v in funding.items()):
                raise ValueError
        except (ArithmeticError, ValueError, TypeError):
            inputs["financing_schedule"] = schedule
            funding = None
    edits = {group: fields for group, fields in groups.items() if fields and group in ("design", "engineering", "market", "environment")}
    if inputs:
        edits["finance"] = inputs
    shocks = proposal.get("shocks", {})
    overrides = {**edits, **{key: value for key, value in shocks.items() if key not in ("local_content", "coastal_risk_multiplier")}}
    if proposal.get("patches"):
        overrides["geometry_patch"] = True
    result = finance.run_project_finance(project_cost(), case_id=case, overrides=overrides or None,
                                        commitments_by_year=funding)
    if rate is not None and not overrides:
        # A discount-rate change preserves annual physical and nominal cashflows.
        # Published phase contributions depend on the original rate.
        new_rate = Decimal(str(rate))
        if not new_rate.is_finite() or not 0 <= new_rate <= 1:
            raise ValueError("INVALID_PROJECT_DISCOUNT_RATE")
        original = result["metrics"]["fnpv"]
        recalculated = finance.value_finance_series(result["annual"], base_year=result["base_year"], wacc=new_rate)
        result["metrics"]["fnpv"] = {
            **recalculated["metrics"]["fnpv"], "evidence": original["evidence"],
            "reason_codes": ["PROPOSAL_DISCOUNT_RATE"], "proposal_ref": proposal["proposal_ref"]}
        result["discount_rates_percent"]["wacc"] = str(new_rate * 100)
        for phase in result["phases"]:
            for name in ("phase_npv", "incremental_npv"):
                phase["metrics"][name] = {**phase["metrics"][name], "status": "missing_input", "value": None,
                                          "reason_codes": ["PREFIX_CASHFLOW_SERIES_REQUIRED_AT_NEW_RATE"]}
        result["reconciliation"] = [row for row in result["reconciliation"] if row.get("check") != "phase_npv_sum"]
        result["reconciliation"].append({"check": "proposal_discount_rate", "status": "recalculated",
                                         "proposal_ref": proposal["proposal_ref"], "rate_fraction": str(new_rate)})
    if len(selection["phase_ids"]) == 3:
        return result
    # A phase's capital allocation is known, but its standalone tax, operating and
    # financing schedules cannot be inferred by truncating program cashflows.
    phases = [row for row in result.get("phases", []) if row["phase_id"] in selection["phase_ids"]]
    metrics = {key: {"value": None, "unit": point["unit"], "status": "missing_input",
                     "reason_codes": ["STANDALONE_PHASE_CASHFLOWS_MISSING"]}
               for key, point in result["metrics"].items()}
    if not overrides and phases and all(row["metrics"]["phase_npv"]["value"] is not None for row in phases):
        with localcontext() as arithmetic:
            arithmetic.prec = 42
            npv = sum(Decimal(row["metrics"]["phase_npv"]["value"]) for row in phases)
        evidence = [ref for row in phases for ref in row["evidence"]]
        metrics["fnpv"] = {"value": str(npv), "unit": "IDR", "basis": "nominal",
                           "status": "recalculated", "evidence": evidence,
                           "reason_codes": ["SUM_OF_INCREMENTAL_PHASE_NPVS"]}
        if len(phases) == 1:
            metrics["firr"] = phases[0]["metrics"]["incremental_irr"]
    return {"case_id": case, "phase_ids": selection["phase_ids"], "package_id": result["package_id"],
            "status": "partial", "metrics": metrics, "annual": [], "phases": phases,
            "reconciliation": [{"status": "partial", "reason_code": "STANDALONE_PHASE_CASHFLOWS_MISSING"}]}


def _policies(financial, area, ecology):
    rules = [
        ("Keuangan", "fnpv", "Pemilik program dan calon pemberi dana", "Sebelum penutupan pembiayaan",
         "Rekonsiliasi arus proyek, NPV pada diskonto program dan jadwal dana terikat."),
        ("Ekonomi", "enpv", "Bappeda dan pengguna jasa", "Sebelum keputusan investasi",
         "Tinjau biaya sumber daya dan manfaat pengguna terhadap rute pembanding."),
        ("Sosial", "operation_fte", "Disnaker, pemasok, pekerja dan nelayan", "Pada desain dan tiap tahun operasi",
         "Verifikasi asal pekerja, akses mata pencaharian dan porsi yang belum teralokasi."),
        ("Lingkungan", "emissions_net", "DLH dan masyarakat pesisir", "Sebelum konstruksi dan saat operasi",
         "Ukur aktivitas sumber, faktor emisi dan kondisi penerima."),
        ("Tata ruang dan infrastruktur", "zoning", "Dinas tata ruang dan perhubungan", "Saat penetapan tapak",
         "Cocokkan poligon dengan RDTR, jaringan akses dan datum survei."),
        ("Kesiapan bukti", "funding_gap", "Pemilik program", "Sebelum komitmen dana",
         "Lengkapi bukti komitmen bertanggal, batimetri LWS dan register aset."),
    ]
    distribution = {
        "fnpv": ("Operator dan pengguna jasa", "Penyandang modal dan pemberi pinjaman", "Tahapkan belanja sesuai komitmen bertanggal."),
        "enpv": ("Pengguna jasa pada rute yang dapat dibandingkan", "Pembayar biaya sumber daya dan pengguna rute asal", "Verifikasi biaya peluang dan pengalihan muatan."),
        "operation_fte": ("Calon pekerja dan pemasok lokal", "Pekerja serta nelayan yang aksesnya dapat berubah", "Catat asal pekerja dan keluhan akses sebelum konstruksi."),
        "emissions_net": ("Warga dan pekerja di sekitar sumber emisi", "Operator alat, kapal dan truk", "Ukur emisi dasar dan efektivitas kendali sumber."),
        "zoning": ("Pengguna akses darat dan pesisir", "Pengguna lahan pada tapak perubahan", "Verifikasi RDTR dan penguasaan lahan bersama instansi."),
        "funding_gap": ("Pengguna layanan dan pemilik aset", "Pihak yang menandatangani komitmen pendanaan", "Sandingkan jadwal pencairan dengan kebutuhan tahunan."),
    }
    rows = []
    for dimension, key, owner, timing, action in rules:
        point = financial["metrics"].get(key, {})
        matches = [r for module in (area, ecology) for r in module.get("metrics", [])
                   if r["metric_id"] == key]
        source_ids = {ref["source_id"] for ref in point.get("evidence", []) if "source_id" in ref}
        if not point and matches:
            source_ids.update(source for row in matches for source in row.get("source_ids", []))
            reasons = {reason for row in matches for reason in row.get("reason_codes", [])}
            if len(matches) == 1:
                point = matches[0]
            else:
                reasons.add("SEE_ANNUAL_PHASE_DETAIL")
                point = {"unit": matches[0]["unit"], "reason_codes": sorted(reasons),
                         "status": "partial" if any(row["value"] is not None for row in matches) else "missing_input"}
        status = point.get("status", "missing_input")
        threshold = None
        decision = "perlu_verifikasi"
        if key in ("fnpv", "enpv", "funding_gap"):
            threshold = {"value": "0", "unit": "IDR", "method": "nilai kini" if key != "funding_gap" else "saldo pendanaan"}
            if point.get("value") is not None:
                amount = Decimal(point["value"])
                met = amount <= 0 if key == "funding_gap" else amount >= 0
                decision = "memenuhi_ambang_model" if met else "kendala_model"
        rows.append({"dimension": dimension, "metric_id": key, "status": status, "value": point.get("value"),
                     "unit": point.get("unit"), "source_ids": sorted(source_ids),
                     "responsible_party": owner, "timing": timing, "monitoring": action, "threshold": threshold,
                     "beneficiary": distribution[key][0], "burden": distribution[key][1], "mitigation": distribution[key][2],
                     "decision": decision, "reason_codes": point.get("reason_codes", []),
                     "review_state": "F1_SCOPE_APPROVED_MODEL_UNVERIFIED"})
    return rows

def comparison_forecast(context):
    directory = FS / "data/jateng/teks"
    docs = []
    for year in (2024, 2025):
        try:
            docs.append(forecast.load_bps_tanjung_emas(
                directory / f"STL_{year}_TanjungEmas.txt", edition_year=year))
        except (FileNotFoundError, ValueError):
            continue
    config = {"history": [doc["record"] for doc in docs],
              "series_scope": {"ton": forecast.TANJUNG_EMAS_CARGO_SCOPE}}
    revised = replace(context, scenario=context.scenario | {"start_year": 2027},
                      inputs=context.inputs | {"forecast": config})
    result = forecast.run(revised)["diagnostics"]
    return {"facility": "Tanjung Emas", "sources": [doc["source"] for doc in docs],
            "status": result.get("status"), "series": result.get("series", {})}


def annual_comparison(modeled, baseline):
    """Compare equal physical measures on the same time, unit, phase and geography."""
    def key(row):
        return (row["metric_id"], row["year"], row.get("phase_id"), row.get("geography_id"),
                row["unit"], row.get("price_basis"))
    before = {key(row): row for row in baseline["metrics"] if "year" in row}
    points = []
    for row in modeled["metrics"]:
        if "year" not in row:
            continue
        base = before.get(key(row), {})
        reference, value = base.get("value"), row["value"]
        delta = None if reference is None or value is None else str(Decimal(value) - Decimal(reference))
        points.append({"metric_id": row["metric_id"], "year": row["year"], "unit": row["unit"],
                       "phase_id": row.get("phase_id"), "geography_id": row.get("geography_id"),
                       "baseline": reference, "scenario": value, "delta": delta,
                       "status": row["status"] if delta is not None else "missing_input",
                       "source_ids": sorted(set(row["source_ids"]) | set(base.get("source_ids", []))),
                       "method_id": row["method_id"],
                       "reason_codes": sorted(set(row["reason_codes"]) | set(base.get("reason_codes", [])))})
    return points


def compare(proposal, seed):
    """Return the deterministic result consumed by the v3 store and its exports."""
    from kendal.regional.port import assess_port as assess_regional
    from kendal.environment.port import assess_port as assess_environment
    from kendal.horizons import horizon_summary

    context, selection = port_context(proposal, seed)
    modeled, baseline = paired_activity(context)
    financial = finance_for_scope(proposal, selection)
    environment_edits = proposal.get("groups", {}).get("environment", {})
    amount = environment_edits.get("mitigation_cost")
    year = environment_edits.get("mitigation_year")
    if amount is not None:
        valid_year = year is not None and context.scenario["start_year"] <= int(year) <= context.scenario["end_year"]
        evidence = [{"source_id": "proposal_mitigation", "sha256": canonical_hash(environment_edits)}]
        details = {"status": "illustrative" if valid_year else "missing_input",
                   "reason_codes": ["PROPOSAL_COST_PAYER_UNALLOCATED"] if valid_year else ["MITIGATION_YEAR_REQUIRED"],
                   "evidence": evidence, "proposal_ref": proposal["proposal_ref"]}
        financial["metrics"]["mitigation_cost_idr"] = {
            **details, "unit": "IDR", "basis": "nominal", "value": str(amount) if valid_year else None}
        financial["metrics"]["mitigation_cost_year"] = {
            **details, "unit": "tahun", "basis": "calendar", "value": str(year) if valid_year else None}
        if valid_year:
            financial["mitigation_transactions"] = [{
                "allocation_id": "mitigation/" + proposal["proposal_ref"], "year": int(year), "unit": "IDR",
                "value": str(amount), "payer": "unallocated", "evidence": evidence,
                "status": "illustrative", "in_source_cashflows": False,
            }]
    regional = assess_regional(context, modeled, baseline, financial, proposal)
    environment = assess_environment(context, modeled, baseline, financial, proposal)
    environment["diagnostics"]["land_cover_by_patch"] = context.inputs["worldcover_intersections"]
    schedule = modeled["diagnostics"]["schedule"]
    series = modeled["metrics"] + regional["metrics"] + environment["metrics"]
    operation = schedule[0]["operation_year"] if schedule else port_package()["timing"]["t1_operation"]
    return {
        "finance": financial, "activity": modeled, "baseline_activity": baseline, "regional": regional,
        "environment": environment, "policy": _policies(financial, regional, environment),
        "annual_comparison": annual_comparison(modeled, baseline),
        "phase_schedule": schedule, "horizons": horizon_summary(series, operation, context.scenario["end_year"], "33.24"),
        "end_year": context.scenario["end_year"], "status": "partial", "forecast": comparison_forecast(context),
    }
