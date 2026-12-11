"""Buku besar aliran: ID induk dan rekonsiliasi (KS-25).

Entitas: FlowLedger di contracts/kendal/v4/schema.json. Aturan: child.base_value == parent.value;
value == base_value x ratio; agregat lintas kanal atau tahap ditolak (cross_stage_sum_forbidden, 422).
Hitung memakai Decimal presisi penuh: bila hasil tidak eksak dalam presisi kerja, hitungan gagal
(Inexact), tidak dibulatkan diam-diam. Pembulatan hanya untuk tampilan, di luar modul ini.
"""
from decimal import Context, Decimal, Inexact, InvalidOperation

from kendal.contract_v4 import schema_errors

PRECISION = 80
CONTEXT = Context(prec=PRECISION, traps=[InvalidOperation, Inexact])
CROSS_STAGE_CODE = "cross_stage_sum_forbidden"


class FlowLedgerError(ValueError):
    """Pelanggaran aturan buku besar; `code` stabil untuk lapisan API, `status` HTTP yang disarankan."""

    code = "flow_ledger_invalid"
    status = 422

    def __init__(self, message, code=None):
        super().__init__(message)
        if code:
            self.code = code


class CrossStageSumForbidden(FlowLedgerError):
    code = CROSS_STAGE_CODE


def to_decimal(value, name="nilai"):
    """Decimal dari string/bilangan bulat/Decimal. Float, bool dan None ditolak (kosong bukan nol)."""
    if isinstance(value, bool) or value is None or isinstance(value, float):
        raise FlowLedgerError(f"{name} harus string desimal, bukan {type(value).__name__}")
    try:
        number = Decimal(str(value).strip())
    except InvalidOperation:
        raise FlowLedgerError(f"{name} bukan bilangan desimal: {value!r}") from None
    if not number.is_finite():
        raise FlowLedgerError(f"{name} harus berhingga: {value!r}")
    return number


def to_text(number):
    """String desimal tanpa eksponen dan tanpa nol di belakang koma, sesuai pola kontrak."""
    if number == 0:
        return "0"
    text = format(number, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def multiply(left, right):
    return CONTEXT.multiply(left, right)


class FlowLedger:
    """Daftar entri aliran berurutan dengan indeks ID dan aturan induk-anak."""

    def __init__(self):
        self._entries = []
        self._index = {}

    @property
    def entries(self):
        return [dict(entry) for entry in self._entries]

    def add(self, flow_id, *, ratio, scenario_version_id, phase_id, channel, from_geo, to_geo, payer, payee,
            period, parent_flow_id=None, base_value=None, evidence_ids=()):
        """Tambah satu entri. Entri akar wajib membawa `base_value`; anak memakai nilai induk.

        Anak yang menyebut `base_value` berbeda dari nilai induk ditolak.
        """
        if flow_id in self._index:
            raise FlowLedgerError(f"flow_id ganda: {flow_id}")
        if parent_flow_id is not None:
            parent = self._index.get(parent_flow_id)
            if parent is None:
                raise FlowLedgerError(f"induk {parent_flow_id} belum ada untuk {flow_id}")
            parent_value = Decimal(parent["value"])
            if base_value is not None and to_decimal(base_value, "base_value") != parent_value:
                raise FlowLedgerError(f"{flow_id}: base_value harus sama dengan value induk {parent_flow_id}")
            base = parent_value
        elif base_value is None:
            raise FlowLedgerError(f"{flow_id}: entri akar memerlukan base_value")
        else:
            base = to_decimal(base_value, "base_value")
        rate = to_decimal(ratio, "ratio")
        entry = {
            "flow_id": flow_id,
            "scenario_version_id": scenario_version_id,
            "phase_id": phase_id,
            "channel": channel,
            "from_geo": from_geo,
            "to_geo": to_geo,
            "payer": payer,
            "payee": payee,
            "base_value": to_text(base),
            "ratio": to_text(rate),
            "value": to_text(multiply(base, rate)),
            "period": period,
            "evidence_ids": list(evidence_ids),
        }
        if parent_flow_id is not None:
            entry["parent_flow_id"] = parent_flow_id
        errors = schema_errors("FlowLedger", entry)
        if errors:
            raise FlowLedgerError(f"{flow_id} tidak sesuai kontrak FlowLedger: {errors}")
        self._entries.append(entry)
        self._index[flow_id] = entry
        return dict(entry)

    def reconcile(self):
        return reconcile(self._entries)


def reconcile(flows):
    """Periksa rantai: induk ada, base_value anak == value induk, value == base_value x ratio, tanpa ID ganda.

    Mengembalikan {"ok": bool, "problems": [..], "roots": n, "entries": n}. Tidak menjumlahkan apa pun.
    """
    by_id, problems = {}, []
    for flow in flows:
        if flow["flow_id"] in by_id:
            problems.append({"flow_id": flow["flow_id"], "problem": "duplicate_flow_id"})
        by_id[flow["flow_id"]] = flow
    roots = 0
    for flow in flows:
        parent_id = flow.get("parent_flow_id")
        try:
            base, rate, value = (Decimal(flow[key]) for key in ("base_value", "ratio", "value"))
            if multiply(base, rate) != value:
                problems.append({"flow_id": flow["flow_id"], "problem": "value_not_base_times_ratio"})
        except (InvalidOperation, ArithmeticError, KeyError):
            problems.append({"flow_id": flow.get("flow_id"), "problem": "not_decimal"})
            continue
        if parent_id is None:
            roots += 1
        elif parent_id not in by_id:
            problems.append({"flow_id": flow["flow_id"], "problem": "parent_missing"})
        elif Decimal(by_id[parent_id]["value"]) != base:
            problems.append({"flow_id": flow["flow_id"], "problem": "base_value_not_parent_value"})
    return {"ok": not problems, "problems": problems, "roots": roots, "entries": len(by_id)}


def sum_flows(flows):
    """Jumlah nilai aliran SATU kanal, SATU fase dan SATU periode; selain itu ditolak.

    Menjumlahkan antarkanal (pengadaan + penghematan pengguna + operasi) atau antartahap (konstruksi satu kali +
    operasi tahunan) menyesatkan, jadi dilarang dengan `cross_stage_sum_forbidden` (HTTP 422).
    """
    flows = list(flows)
    if not flows:
        raise FlowLedgerError("tidak ada aliran untuk dijumlahkan", "flow_sum_empty")
    for key in ("channel", "phase_id", "period"):
        if len({flow[key] for flow in flows}) > 1:
            raise CrossStageSumForbidden(f"penjumlahan lintas {key} dilarang")
    total = Decimal(0)
    for flow in flows:
        total = CONTEXT.add(total, Decimal(flow["value"]))
    return to_text(total)
