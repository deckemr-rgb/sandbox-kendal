"""Diagnosis penuh (KS-22, K05, K06): kesenjangan, penyebab, opsi, saringan tapak, daftar prioritas.

``diagnose(request, data, ...)`` -> ``Diagnosis`` tervalidasi skema v4. Tanpa LLM, tanpa angka karangan:
target sektor hanya dari ``TheoryRule`` (mode keputusan: berstatus disetujui; mode demo: usulan atau
disetujui, hasil berlabel ``illustrative``). Data ``sintetis``/``diestimasi`` selalu ``illustrative``.
"""
from datetime import date
import hashlib
import json

from kendal.contract_v4 import validate
from kendal.theory import REASON_NO_APPROVED, held_indicators, indicator_id, load_catalog, resolve_indicator, rules_for_mode

from .causes import UNDETERMINED, classify_cause
from .priority import consequence, horizon, num, out, prioritize
from .sites import build_options

QUALITY_RANK = {"tidak_ada": 0, "sintetis": 1, "diestimasi": 2, "terverifikasi": 3}
PERCENT_UNITS = {"%", "persen", "poin persen", "pp"}
DEFAULT_TARGET = {"level": "layanan", "variable": "target_cakupan", "region_scope": "Kabupaten Kendal"}
R_STANDARD = {"level": "layanan", "variable": "standar_R_j", "region_scope": "Kabupaten Kendal"}
REASON_VERSION = "rule_version_tidak_cocok"
REASON_NO_POLICY = "bobot_kebijakan_tidak_ada"


def worst(qualities):
    qualities = list(qualities)
    return min(qualities, key=QUALITY_RANK.__getitem__) if qualities else "tidak_ada"


def compute_gap(zone_id, family_id, group, target, decision=True):
    """Satu ``Gap``. ``target``: hasil ``resolve_indicator`` (nilai persen cakupan) atau None.

    Kebutuhan wajib = need x target/100; ``gap_pp`` = bagian dari kebutuhan wajib yang belum terlayani
    (persen), jadi sektor dengan target berbeda dapat dibandingkan lewat proporsi terhadap targetnya.
    """
    need, access = num(group.get("need")), num(group.get("effective_access"))
    quality = group.get("data_quality", "tidak_ada")
    tgt = None if target is None or target["held"] else num(target["value"])
    unit_ok = target is not None and not target["held"] and str(target["unit"]).strip().casefold() in PERCENT_UNITS
    gap = {"zone_id": zone_id, "family_id": family_id, "group_id": group["group_id"], "need": out(need),
           "effective_access": out(access), "target": out(tgt) if unit_ok else None, "gap_pp": None,
           "unit": "poin persen", "data_quality": quality, "status": "missing_input"}
    if need is None or access is None or not unit_ok or tgt is None:
        return gap
    required = need * tgt / 100
    # kebutuhan (atau target) nol yang terukur = nol sah: tidak ada yang wajib dilayani, tanpa pembagian
    gap["gap_pp"] = 0 if required == 0 else out(max(required - access, 0) / required * 100)
    gap["status"] = "computed" if decision and quality == "terverifikasi" else "illustrative"
    return gap


def _diagnosis_id(request):
    body = {k: v for k, v in request.items() if k != "idempotency_key"}
    return "diag-" + hashlib.sha1(json.dumps(body, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]


def diagnose(request, data, *, catalog=None, policies=None, diagnosis_id=None, as_of=None):
    """Diagnosis wilayah.

    ``request``: ``DiagnosisRequest`` (snapshot_id, zone_ids, family_ids, access_mode, rule_version,
    policy_version, mode). ``data``: ``zones`` {zona: {keluarga: {groups [{group_id, need, effective_access,
    data_quality}], access, gap_change_rate {value, label}, sites, option_inputs, target_population}}},
    ``profiles`` {keluarga: AccessProfile}, ``target_indicators`` {keluarga: {level, variable, region_scope}},
    ``evidence`` [id]. ``policies``: {versi: {default_weight, group_weights {kelompok: bobot}}}; versi atau
    bobot tidak ada -> ``priority_list`` kosong dengan ``held_indicators`` (bobot tidak dikarang).
    """
    mode = request["mode"]
    catalog = catalog if catalog is not None else load_catalog()
    allowed = rules_for_mode(catalog, mode, as_of)
    version_ok = request["rule_version"] == allowed["rule_version"]
    rules = allowed["rules"] if version_ok else []
    held = {}

    def hold(indicator, reasons):
        held.setdefault(indicator, set()).update(reasons)

    diag_id = diagnosis_id or _diagnosis_id(request)
    policy = (policies or {}).get(request["policy_version"])
    h = horizon()
    gaps, causes, options, sites_out, entries_in, gap_lookup = [], [], [], [], [], {}
    for zone_id in request["zone_ids"]:
        for family_id in request["family_ids"]:
            cell = (data.get("zones", {}).get(zone_id) or {}).get(family_id) or {}
            ind = {**DEFAULT_TARGET, **((data.get("target_indicators") or {}).get(family_id) or {})}
            target = resolve_indicator(rules, family_id, ind["level"], ind["variable"], ind["region_scope"], as_of)
            if target["held"]:
                hold(target["indicator_id"], target["reason_codes"] + allowed["reason_codes"]
                     + ([] if version_ok else [REASON_VERSION]))
            groups = cell.get("groups") or []
            cell_gaps = [compute_gap(zone_id, family_id, g, target, mode == "keputusan") for g in groups]
            if not groups:
                cell_gaps = [compute_gap(zone_id, family_id, {"group_id": "semua"}, target, mode == "keputusan")]
            gaps += cell_gaps
            gap_lookup[(zone_id, family_id)] = cell_gaps
            known = [g for g in cell_gaps if g["gap_pp"] is not None]
            if known and all(g["gap_pp"] == 0 for g in known):
                continue  # tanpa kesenjangan: tidak ada penyebab, opsi, atau prioritas
            quality = worst(g["data_quality"] for g in cell_gaps)
            if known:
                r_std = resolve_indicator(rules, family_id, *(R_STANDARD[k] for k in ("level", "variable", "region_scope")), as_of)
                access = dict(cell.get("access") or {})
                if "r_standard" not in access and not r_std["held"]:
                    access["r_standard"] = r_std["value"]
                cause = classify_cause(zone_id, family_id, access, (data.get("profiles") or {}).get(family_id), quality)
            else:
                cause = {"zone_id": zone_id, "family_id": family_id, "cause_code": UNDETERMINED,
                         "missing_fields": ["target_sektor_atau_kebutuhan_atau_akses_efektif"],
                         "measured": None, "comparator": None, "data_quality": "tidak_ada"}
            causes.append(cause)
            alts, candidates = build_options(diag_id, zone_id, family_id, cause["cause_code"],
                                             cell.get("option_inputs"), cell.get("sites") or (), as_of)
            options += alts
            sites_out += candidates
            best = max(known, key=lambda g: (num(g["gap_pp"]) * num(_weight(policy, g["group_id"]) or 0)
                                             if policy else num(g["gap_pp"]), g["group_id"])) if known else None
            rate = cell.get("gap_change_rate") or {}
            entries_in.append({"zone_id": zone_id, "family_id": family_id, "cause": cause, "options": [a["alt_id"] for a in alts],
                               "gap_pp": best and best["gap_pp"], "group_id": best and best["group_id"],
                               "rate_pp_per_year": rate.get("value"), "rate_label": rate.get("label"),
                               "target_population": best and best["need"], "quality": quality,
                               "groups": [g["group_id"] for g in cell_gaps]})
    priority = []
    if policy is None:
        hold("kebijakan_prioritas", [REASON_NO_POLICY])
    else:
        zones_in = [{"zone_id": e["zone_id"], "family_id": e["family_id"], "gap_pp": e["gap_pp"],
                     "weight": _weight(policy, e["group_id"]) if e["group_id"] else policy.get("default_weight"),
                     "rate_pp_per_year": e["rate_pp_per_year"], "rate_label": e["rate_label"],
                     "target_population": e["target_population"]} for e in entries_in]
        if any(z["weight"] is None for z in zones_in):
            hold("kebijakan_prioritas", [REASON_NO_POLICY])
            entries_in = [e for e, z in zip(entries_in, zones_in) if z["weight"] is not None]
            zones_in = [z for z in zones_in if z["weight"] is not None]
        ranked = prioritize({"zones": zones_in, "horizon_years": h, "require_rate_label": True})
        by_key = {f"{e['zone_id']}|{e['family_id']}": e for e in entries_in}
        for item in ranked["entries"]:
            src = by_key[item["key"]]
            priority.append({"rank": item["rank"], "zone_id": item["zone_id"], "family_id": item["family_id"],
                             "target_population": item["target_population"], "gap_pp": item["gap_pp"],
                             "weight": item["weight"],
                             "score": item["score"], "consequence_if_delayed": item["consequence_if_delayed"],
                             "cause_code": src["cause"]["cause_code"],
                             "vulnerable_groups": [g for g in src["groups"] if (policy.get("group_weights") or {}).get(g) is not None],
                             "data_quality": src["quality"], "options": src["options"]})
    for item in held_indicators(rules, as_of):
        hold(item["indicator_id"], item["reason_codes"])
    statuses = [g["status"] for g in gaps]
    status = ("missing_input" if not gaps or all(s == "missing_input" for s in statuses)
              else "illustrative" if mode == "demo" or "illustrative" in statuses or "missing_input" in statuses
              else "computed")
    diagnosis = {"diagnosis_id": diag_id, "snapshot_id": request["snapshot_id"], "zone_ids": list(request["zone_ids"]),
                 "family_ids": list(request["family_ids"]), "rule_version": request["rule_version"],
                 "policy_version": request["policy_version"], "mode": mode, "status": status, "gaps": gaps,
                 "causes": causes, "options": options, "priority_list": priority,
                 "held_indicators": [{"indicator_id": k, "reason_codes": sorted(v)} for k, v in sorted(held.items())],
                 "evidence": sorted({*(data.get("evidence") or ()), *(r["rule_id"] for r in rules)}),
                 "data_quality": worst(g["data_quality"] for g in gaps)}
    validate("Diagnosis", diagnosis)
    return diagnosis


def _weight(policy, group_id):
    groups = policy.get("group_weights") or {}
    return groups.get(group_id, policy.get("default_weight"))
