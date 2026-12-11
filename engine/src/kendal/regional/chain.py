"""Jalur pengadaan dan penggunaan layanan dengan FlowLedger (KS-25).

`run_flows({"channel": ..., **masukan})`:
- "procurement": belanja -> kontrak lokal -> pesanan pemasok -> upah -> belanja keluarga pekerja (konstruksi, satu kali).
- "operation": rantai empat langkah yang sama untuk belanja operasi tahunan (kanal `operation`, periode `tahunan`).
- "user_saving": kunjungan x hemat per kunjungan, lalu belanja lokal dari penghematan (jalur sendiri, tidak
  bergantung pada jalur pengadaan).

Kosong bukan nol: masukan yang tidak ada atau berupa teks kosong memberi `missing_input` dengan kode alasan dan
tanpa angka; "0" yang dinyatakan adalah nol terkonfirmasi dan memberi "0" pada seluruh aliran hilir.
Semua hitungan Decimal presisi penuh (lihat flow_ledger). Hasil memuat `values`, `flows`, `reconciliation`
dan `illustrative` (benar bila masukan berlabel sintetis/diestimasi/asumsi atau tanpa bukti).
"""
from decimal import Decimal

from . import flow_ledger
from .flow_ledger import FlowLedger, FlowLedgerError, multiply, to_decimal, to_text

CHAIN_STEPS = (
    ("local_share", "procurement_contract_local", "Pemda", "Kendal", "pemda", "penyedia-utama"),
    ("supplier_share", "supplier_orders_local", "Kendal", "Kendal", "pelaku-1", "pemasok-lokal"),
    ("wage_share", "supplier_wages_local", "Kendal", "Kendal", "pelaku-2", "pekerja-lokal"),
    ("local_spend_share", "worker_spending_local", "Kendal", "Kendal", "pelaku-3", "usaha-lokal"),
)
PHASES = {"procurement": ("konstruksi", "konstruksi"), "operation": ("operasi", "tahunan")}
ILLUSTRATIVE_LABELS = {"sintetis", "synthetic", "diestimasi", "estimated", "imputasi", "imputed", "asumsi_analis",
                       "usulan"}
MISSING_CODES = {
    "spend": "BELANJA_KOSONG",
    "local_share": "PORSI_LOKAL_KOSONG",
    "supplier_share": "PORSI_PEMASOK_KOSONG",
    "wage_share": "PORSI_UPAH_KOSONG",
    "local_spend_share": "PORSI_BELANJA_LOKAL_KOSONG",
}


def _blank(value):
    return value is None or (isinstance(value, str) and not value.strip())


def _missing(channel, codes, fields):
    return {"status": "missing_input", "channel": channel, "reason_codes": codes, "missing_fields": fields,
            "values": {}, "flows": [], "illustrative": True}


def _share(value, name):
    number = to_decimal(value, name)
    if not Decimal(0) <= number <= Decimal(1):
        raise FlowLedgerError(f"{name} harus di antara 0 dan 1: {value!r}", "share_out_of_range")
    return number


def _illustrative(data):
    labels = {str(data.get(key)).lower() for key in ("label", "price_year") if data.get(key) is not None}
    return bool(labels & ILLUSTRATIVE_LABELS) or not data.get("evidence_ids")


def run_flows(input):
    """Aliran dampak berantai. Lihat contracts/fixtures/kendal-v4/f-flow.json."""
    channel = input.get("channel")
    if channel in PHASES:
        return _chain(channel, input)
    if channel == "user_saving":
        return _service_use(input)
    raise FlowLedgerError(f"channel tidak dikenal: {channel!r}", "channel_unknown")


def _chain(channel, data):
    fields = ["spend"] + [step[0] for step in CHAIN_STEPS]
    absent = [name for name in fields if _blank(data.get(name))]
    if absent:
        return _missing(channel, [MISSING_CODES[name] for name in absent], absent)
    spend = to_decimal(data["spend"], "spend")
    if spend < 0:
        raise FlowLedgerError("spend tidak boleh negatif", "spend_negative")
    ratios = [_share(data[step[0]], step[0]) for step in CHAIN_STEPS]
    phase, period = PHASES[channel]
    scenario = data.get("scenario_version_id") or "skenario"
    evidence = data.get("evidence_ids") or []
    ledger, parent, values = FlowLedger(), None, {}
    for number, (ratio, step) in enumerate(zip(ratios, CHAIN_STEPS), start=1):
        _, key, origin, target, payer, payee = step
        entry = ledger.add(f"{scenario}-{number}", ratio=ratio, scenario_version_id=scenario, phase_id=phase,
                           channel=channel, from_geo=origin, to_geo=target, payer=payer, payee=payee,
                           period=period, parent_flow_id=parent, base_value=None if parent else spend,
                           evidence_ids=evidence)
        values[key] = entry["value"]
        parent = entry["flow_id"]
    return {
        "status": "ok", "channel": channel, "values": values, "flows": ledger.entries,
        "reconciliation": ledger.reconcile(), "illustrative": _illustrative(data),
        "confirmed_zero": spend == 0, "reason_codes": [],
        "stage": {"phase_id": phase, "period": period},
    }


def _service_inputs(data):
    """Kunjungan dan hemat per kunjungan: dari diagnosis bila lengkap, selain itu manual (asumsi_analis)."""
    derived_visits = data.get("additional_people_served"), data.get("visits_per_capita")
    derived_tariff = (data.get("travel_time_saving_min"), data.get("cost_per_minute"), data.get("direct_cost"))
    absent, derived = [], []
    if not _blank(data.get("visits_per_year")):
        visits = to_decimal(data["visits_per_year"], "visits_per_year")
    elif not any(_blank(item) for item in derived_visits):
        visits = multiply(to_decimal(derived_visits[0], "additional_people_served"),
                          to_decimal(derived_visits[1], "visits_per_capita"))
        derived.append(True)
    else:
        visits = None
        absent.append("visits_per_year")
    if not _blank(data.get("saving_per_visit")):
        tariff = to_decimal(data["saving_per_visit"], "saving_per_visit")
    elif not any(_blank(item) for item in derived_tariff):
        tariff = flow_ledger.CONTEXT.add(
            multiply(to_decimal(derived_tariff[0], "travel_time_saving_min"),
                     to_decimal(derived_tariff[1], "cost_per_minute")),
            to_decimal(derived_tariff[2], "direct_cost"))
        derived.append(True)
    else:
        tariff = None
        absent.append("saving_per_visit")
    origin = "diagnosis" if len(derived) == 2 else "asumsi_analis"
    return visits, tariff, absent, origin


def _service_use(data):
    visits, tariff, absent, origin = _service_inputs(data)
    if _blank(data.get("local_share")):
        absent.append("local_share")
    if absent:
        return _missing("user_saving", ["MASUKAN_PENGGUNAAN_LAYANAN_KOSONG"], absent)
    if visits < 0 or tariff < 0:
        raise FlowLedgerError("kunjungan dan hemat per kunjungan tidak boleh negatif", "service_input_negative")
    local = _share(data["local_share"], "local_share")
    scenario = data.get("scenario_version_id") or "skenario"
    evidence = data.get("evidence_ids") or []
    ledger = FlowLedger()
    saving = ledger.add(f"{scenario}-hemat", ratio=tariff, scenario_version_id=scenario, phase_id="operasi",
                        channel="user_saving", from_geo="Kendal", to_geo="Kendal", payer="pelaku-pengguna",
                        payee="rumah-tangga-pengguna", period="tahunan", base_value=visits,
                        evidence_ids=evidence)
    spend = ledger.add(f"{scenario}-belanja", ratio=local, scenario_version_id=scenario, phase_id="operasi",
                       channel="user_saving", from_geo="Kendal", to_geo="Kendal", payer="rumah-tangga-pengguna",
                       payee="usaha-lokal", period="tahunan", parent_flow_id=saving["flow_id"],
                       evidence_ids=evidence)
    values = {"saving_per_year": saving["value"], "local_spend_per_year": spend["value"],
              "range_kind": None, "independent_of_procurement_path": True}
    # Rentang volume hanyalah sensitivitas berlabel, bukan interval kepercayaan.
    bounds = data.get("volume_range")
    if bounds is not None:
        if not isinstance(bounds, (list, tuple)) or len(bounds) != 2:
            raise FlowLedgerError("volume_range harus [bawah, atas]", "volume_range_invalid")
        low, high = (to_decimal(item, "volume_range") for item in bounds)
        if not 0 <= low <= high:
            raise FlowLedgerError("volume_range harus 0 <= bawah <= atas", "volume_range_invalid")
        values["saving_range_low"] = to_text(multiply(multiply(visits, low), tariff))
        values["saving_range_high"] = to_text(multiply(multiply(visits, high), tariff))
        values["range_kind"] = "sensitivity"
        values["range_label"] = "sensitivitas volume, bukan interval kepercayaan"
    else:
        del values["range_kind"]
    if not _blank(data.get("alt_saving_per_visit")):
        alt = to_decimal(data["alt_saving_per_visit"], "alt_saving_per_visit")
        values[f"saving_per_year_at_tarif_{to_text(alt)}"] = to_text(multiply(visits, alt))
    return {
        "status": "ok", "channel": "user_saving", "values": values, "flows": ledger.entries,
        "reconciliation": ledger.reconcile(),
        "illustrative": _illustrative(data) or origin == "asumsi_analis",
        "input_origin": origin, "eligible_for_site_comparison": origin == "diagnosis",
        "reason_codes": [] if origin == "diagnosis" else ["INPUT_MANUAL_ASUMSI_ANALIS"],
        "stage": {"phase_id": "operasi", "period": "tahunan"},
    }


def type_i_demands(result):
    """Permintaan putaran pertama untuk `regional.type_i.TypeI.impact`: kontrak lokal Kendal (capex) atau
    belanja operasi lokal (opex). Tidak mengubah modul Tipe I dan tidak menyentuh hasil pelabuhan."""
    if result.get("status") != "ok" or result.get("channel") not in PHASES:
        return []
    mix = "capex" if result["channel"] == "procurement" else "opex"
    return [(mix, Decimal(result["values"]["procurement_contract_local"]), "kendal")]
