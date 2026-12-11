"""Penyusun lembar pertimbangan, catatan keputusan, tinjauan, riwayat revisi append-only dan penelusuran angka.

Murni dan berbentuk data: penyimpanan dan penetapan id/waktu oleh pemanggil (KS-31/service). Hanya agregat
pihak terdampak; tidak ada identitas orang.
"""
from copy import deepcopy
from decimal import Decimal

from ..contract_v4 import schema_errors, validate
from .inputs import derive_input
from .rules import LABELS, PARAM_LABELS, STATUSES, decide_status

AUTHORITY_UNSET = "belum ditetapkan pemilik keputusan"
AGGREGATE_LABELS = (("households", "rumah tangga"), ("tenants", "penyewa"), ("owners", "pemilik"),
                    ("businesses", "usaha"), ("local_services", "layanan lokal"),
                    ("livelihood_networks", "jejaring penghidupan"))
REVERSAL = {
    "tunda": ["Perlu: dampak bagi kelompok rentan terverifikasi berada dalam batas",
              "Perlu: selisih manfaat terhadap kondisi tanpa proyek berada di luar toleransi indikator utama"],
    "lanjut_studi_kelayakan": ["Perlu: kelayakan finansial dihitung dari biaya, manfaat dan biaya operasi yang terverifikasi"],
    "ubah_usulan": ["Perlu: pagu terbukti mencukupi biaya, atau opsi operasional terbukti memberi manfaat di bawah ambang usulan pada biaya lebih rendah"],
    "pertimbangkan_penganggaran": ["Perlu ditinjau ulang bila salah satu bukti penentu ternyata berbeda saat diverifikasi",
                                   "Perlu ditinjau ulang bila pagu turun di bawah biaya atau dampak bagi kelompok rentan melampaui batas"],
}


class RevisionConflict(ValueError):
    """Revisi yang diharapkan tidak sama dengan revisi aktif (API: 409)."""


def _parties(options):
    out = []
    for alt in options:
        aggregate = alt.get("affected")
        if not aggregate:
            continue
        for key, label in AGGREGATE_LABELS:
            if aggregate.get(key):
                out.append(f"{label} terdampak pada {alt['alt_id']} — lihat agregat pada opsi (per {aggregate['as_of']})")
    return out or ["belum ada agregat pihak terdampak"]


def _reversal(decision):
    if decision["status"] == "verifikasi_lapangan":
        if decision.get("reason_code") == "aturan_tidak_mencakup":
            return ["Perlu: dampak bagi kelompok rentan diketahui dan terverifikasi"]
        if decision.get("reason_code") == "parameter_tidak_ada":
            return [f"Perlu: {PARAM_LABELS[name]} ditetapkan dan disetujui pemilik" for name in decision.get("missing_parameters", [])]
        return [f"Perlu: {LABELS[k]} terverifikasi dari observasi lapangan" for k in decision["blockers"]]
    return list(REVERSAL[decision["status"]])


def _realization(options, status, text):
    if text is not None:
        return text
    if status != "pertimbangkan_penganggaran":
        return None
    keys = sorted({k for alt in options for k in (alt.get("benefits") or {})})
    return ("Catat realisasi setelah intervensi pada metrik: " + ", ".join(keys or ["(belum ditentukan)"]) +
            "; bandingkan dengan target lembar ini pada tanggal tinjauan tindak lanjut.")


def compose_sheet(run, inputs, requested_decision, follow_ups, *, sheet_id=None, revision=1, authority=None,
                  objections=(), realization_plan=None, parameters=None):
    """DecisionSheet sah skema dari satu run tersimpan. Status dari `decide_status`; tak ada angka dikarang."""
    run_id = run["run_id"]
    decision = decide_status(derive_input(run, inputs, parameters))
    options = deepcopy(list(run.get("alternatives") or []))
    sheet = {
        "sheet_id": sheet_id or f"lembar-{run_id}",
        "run_id": run_id,
        "revision": revision,
        "requested_decision": requested_decision,
        "status": decision["status"],
        "status_basis": decision["status_basis"],
        "mode": decision["mode"],
        "illustrative_reasons": decision["illustrative_reasons"],
        "safe_next_steps": decision["safe_next_steps"],
        "blockers": decision["blockers"],
        "options": options,
        "affected_parties": list(run.get("affected_parties") or []) + _parties(options),
        "reversal_evidence": _reversal(decision),
        "authority": authority or run.get("authority") or AUTHORITY_UNSET,
        "follow_ups": deepcopy(list(follow_ups)),
        "objections": deepcopy(list(objections)),
        "realization_plan": _realization(options, decision["status"], realization_plan),
        "policy_version": decision["policy_version"],
    }
    validate("DecisionSheet", sheet)
    return sheet


def banner(sheet):
    """Spanduk ilustratif untuk UI dan ekspor; None bila mode keputusan."""
    return "ILUSTRATIF — bukti sintetis atau diestimasi" if sheet["mode"] == "illustrative" else None


# ---- tinjauan dan revisi (append-only) -------------------------------------------------------------

def make_review(sheet, role, decision, reason, at, review_id, expected_revision):
    if expected_revision != sheet["revision"]:
        raise RevisionConflict(f"revisi aktif {sheet['revision']}, diharapkan {expected_revision}")
    record = {"review_id": review_id, "sheet_id": sheet["sheet_id"], "revision": sheet["revision"],
              "role": role, "decision": decision, "reason": reason, "at": at}
    validate("ReviewRecord", record)
    return record


def apply_review(sheet, review, new_status=None):
    """Revisi baru dari tinjauan. Persetujuan satu revisi tidak diwariskan: ReviewRecord terikat pada revisi lama.

    Perubahan status dicatat di status_basis dengan rujukan review_id; lembar illustrative tidak boleh melampaui
    verifikasi_lapangan.
    """
    if review["sheet_id"] != sheet["sheet_id"] or review["revision"] != sheet["revision"]:
        raise RevisionConflict("tinjauan terikat pada revisi lain")
    new = deepcopy(sheet)
    new["revision"] = sheet["revision"] + 1
    if new_status is not None and new_status != sheet["status"]:
        if new_status not in STATUSES:
            raise ValueError(f"status tidak dikenal: {new_status}")
        if sheet["mode"] == "illustrative" and new_status != "verifikasi_lapangan":
            raise ValueError("lembar illustrative tidak boleh melampaui verifikasi_lapangan")
        new["status"] = new_status
        new["status_basis"].append({"rule": "tinjauan_penelaah", "metric_id": None,
                                    "detail": f"status diubah dari {sheet['status']} ke {new_status}: {review['reason']} ({review['review_id']})"})
    validate("DecisionSheet", new)
    return new


def append_revision(history, sheet):
    """Riwayat tuple-immutable: menambah satu revisi berurutan, tidak pernah mengubah yang lama."""
    if history:
        last = history[-1]
        if sheet["sheet_id"] != last["sheet_id"] or sheet["revision"] != last["revision"] + 1:
            raise RevisionConflict("revisi harus berurutan pada lembar yang sama")
    elif sheet["revision"] != 1:
        raise RevisionConflict("revisi pertama harus bernomor 1")
    validate("DecisionSheet", sheet)
    return tuple(history) + (deepcopy(sheet),)


def reopen(history, revision):
    """Salinan revisi yang dipakai rapat; mengubah salinan tidak memengaruhi riwayat."""
    for sheet in history:
        if sheet["revision"] == revision:
            return deepcopy(sheet)
    raise KeyError(f"revisi {revision} tidak ada")


def record_decision(sheet, *, decision_id, decided_at, decision, reason, checked_by, objections=(), owners=()):
    """SheetDecision: pilihan forum, apakah berbeda dari rekomendasi lembar, alasan, pemeriksa dan waktu."""
    differs = decision != sheet["status"]
    record = {"decision_id": decision_id, "sheet_id": sheet["sheet_id"], "revision": sheet["revision"],
              "decided_at": decided_at, "decision": decision, "differs_from_recommendation": differs,
              "reason": reason, "checked_by": checked_by, "objections": list(objections), "owners": deepcopy(list(owners))}
    validate("SheetDecision", record)
    return record


# ---- penelusuran angka -----------------------------------------------------------------------------

def trace_figure(run, figure_id):
    """Rantai dari satu angka ke akar: tiap simpul memuat nilai, sumber data dan asumsi asal.

    Simpul dari `run["figures"]` ({id: {value, parent, source_ids, assumptions}}) dan `run["flows"]`
    (FlowLedger: induk lewat parent_flow_id, sumber lewat evidence_ids, asumsi dari ratio).
    """
    nodes = {k: dict(v) for k, v in (run.get("figures") or {}).items()}
    for flow in run.get("flows") or []:
        nodes.setdefault(flow["flow_id"], {
            "value": flow.get("value"), "parent": flow.get("parent_flow_id"),
            "source_ids": list(flow.get("evidence_ids") or []),
            "assumptions": [f"ratio {flow['ratio']} pada {flow['phase_id']}/{flow['channel']}"] if flow.get("ratio") is not None else []})
    chain, seen, current = [], set(), figure_id
    while current is not None:
        if current in seen:
            raise ValueError(f"siklus pada penelusuran: {current}")
        if current not in nodes:
            raise KeyError(f"angka tidak ada pada run: {current}")
        seen.add(current)
        node = nodes[current]
        chain.append({"figure_id": current, "value": node.get("value"), "source_ids": list(node.get("source_ids") or []),
                      "assumptions": list(node.get("assumptions") or [])})
        current = node.get("parent")
    return chain


# ---- rencana pembandingan realisasi (K17: hanya bentuk catatan) -------------------------------------

def realization_record(sheet, metric_id, target, unit, *, realized=None, recorded_at=None):
    """Catatan realisasi berbentuk data; `realized` kosong sampai data nyata ada."""
    return {"sheet_id": sheet["sheet_id"], "revision": sheet["revision"], "metric_id": metric_id, "target": str(target),
            "unit": unit, "realized": None if realized is None else str(realized), "recorded_at": recorded_at}


def compare_realization(record):
    """Selisih realisasi terhadap target (Decimal, tanpa pembulatan); None bila realisasi belum ada."""
    if record.get("realized") is None:
        return None
    target, realized = Decimal(record["target"]), Decimal(record["realized"])
    return {"difference": format(realized - target, "f"),
            "ratio": None if target == 0 else format(realized / target, "f")}
