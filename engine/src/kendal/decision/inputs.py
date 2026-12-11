"""Turunkan masukan `decide_status` dari kamus hasil run. Tidak bergantung pada paket service.

Bentuk kamus run yang dibaca (semua kunci opsional; yang tidak ada dianggap tidak diketahui, bukan ditebak):
  run_id, relocation (bool), proposed_alt_id, alternatives[] (bentuk Alternative),
  evidence {capacity|land_status|housing|opex|vulnerable_route|budget: {status, class}},
  vulnerable_impact in {within_limit, exceeds_verified, unknown}, benefit_beyond_tolerance (bool),
  inventory_cross_validated (bool), mode ("demo" bila memakai aturan teori usulan).
`inputs` ialah DecisionInputs kontrak v4 (budget_ceiling, financial_feasibility, vulnerable_route_verified).
"""
from decimal import Decimal, InvalidOperation
from fractions import Fraction

from ..contract_v4 import default
from .rules import OBSERVED

THETA_ID = "theta_operational_vs_investment"
SYNTHETIC_SOURCE_WORDS = ("sintetis", "synthetic", "estimat", "diestimasi")
OPERATIONAL_KINDS = ("operasional", "aset_tersedia")


def _decimal(value):
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None


def _proposed(run):
    alternatives = [a for a in run.get("alternatives") or [] if a.get("kind") != "tanpa_proyek"]
    wanted = run.get("proposed_alt_id")
    for alt in alternatives:
        if alt.get("alt_id") == wanted:
            return alt
    investments = [a for a in alternatives if a.get("kind") not in OPERATIONAL_KINDS]
    return (investments or alternatives or [None])[0]


def _cost(alt, run):
    if alt:
        costs = alt.get("costs") or {}
        for name in ("investasi", "total", "capex"):
            if costs.get(name) is not None:
                return costs[name]
    return run.get("cost")


def _operational_option(run, proposed, theta):
    """Opsi operasional/aset tersedia terbaik terhadap investasi: rasio manfaat dan apakah biayanya lebih rendah."""
    if not proposed:
        return None
    base = (proposed.get("benefits") or {}).get("additional_people_served")
    base_cost = _decimal(_cost(proposed, run))
    best = None
    for alt in run.get("alternatives") or []:
        if alt is proposed or alt.get("kind") not in OPERATIONAL_KINDS:
            continue
        benefit = (alt.get("benefits") or {}).get("additional_people_served")
        cost = _decimal(_cost(alt, run))
        if not base or benefit is None or cost is None or base_cost is None:
            continue
        ratio = float(Fraction(str(benefit)) / Fraction(str(base)))
        candidate = {"benefit_ratio": ratio, "cost_lower": cost < base_cost, "alt_id": alt.get("alt_id")}
        if best is None or ratio > best["benefit_ratio"]:
            best = candidate
    return best


def derive_input(run, inputs, parameters=None):
    """-> kamus masukan untuk `decide_status`.

    `parameters` menimpa nilai bawaan: {"theta": ...}. Tanpa itu `theta` dibaca dari defaults.json,
    yang bernilai None (missing_input) sampai pemilik menetapkannya; tidak diisi di sini.
    """
    parameters = parameters or {}
    theta = parameters["theta"] if "theta" in parameters else default(THETA_ID)
    evidence = {key: dict(value) for key, value in (run.get("evidence") or {}).items()}
    ceiling = inputs.get("budget_ceiling")
    if ceiling is None:
        evidence["budget"] = {"status": "tidak_ada", "class": (evidence.get("budget") or {}).get("class", "observation")}
    else:
        source = str(ceiling.get("source", "")).lower()
        kelas = "synthetic" if any(word in source for word in SYNTHETIC_SOURCE_WORDS) else "observation"
        evidence["budget"] = {"status": "terverifikasi", "class": kelas}
    route = evidence.get("vulnerable_route") or {}
    evidence["vulnerable_route"] = {
        "status": "terverifikasi" if inputs.get("vulnerable_route_verified") else "belum_terverifikasi",
        "class": route.get("class", "observation"),
    }
    proposed = _proposed(run)
    relocation = run.get("relocation")
    if relocation is None:
        relocation = bool(proposed and proposed.get("relocation") == "berpotensi")
    result = {
        "relocation": bool(relocation),
        "evidence": evidence,
        "cost": _cost(proposed, run),
        "budget_ceiling": None if ceiling is None else ceiling.get("value"),
        "financial_feasibility": inputs.get("financial_feasibility"),
        "vulnerable_impact": run.get("vulnerable_impact", "unknown"),
        "benefit_beyond_tolerance": run.get("benefit_beyond_tolerance"),
        "operational_option": _operational_option(run, proposed, theta),
        "theta": theta,
        "inventory_cross_validated": run.get("inventory_cross_validated"),
        "mode": run.get("mode"),
    }
    return result


def observed(kelas):
    return kelas in OBSERVED
