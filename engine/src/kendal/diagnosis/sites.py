"""Saringan tapak status tiga nilai dan opsi intervensi (KS-22, K06).

Tiap kriteria: ``lolos`` / ``gagal`` / ``perlu_verifikasi`` (data tidak ada). Calon tanpa data penguasaan
berstatus perlu verifikasi dan tidak pernah diperingkat layak. Alasan disimpan di ``SiteScreen.evidence``
dan ``SiteCandidate.exclusion_reason`` serta ``Alternative.excluded_reasons`` supaya dapat dibuka kembali.
"""
import hashlib
import json

from kendal.contract_v4 import validate

from .priority import num

CRITERIA = ("daya_tampung", "rtrw", "bahaya_rob", "bahaya_banjir", "bahaya_longsor", "penguasaan", "biaya")

# keluarga opsi per penyebab; tanpa_proyek selalu ada (ditambahkan terpisah)
OPTIONS_BY_CAUSE = {
    "jauh": ("aset_tersedia", "bangunan_baru"),
    "terhalang": ("jaringan",),
    "jadwal": ("operasional",),
    "penuh": ("aset_tersedia", "revitalisasi", "bangunan_baru"),
    "penyebab_belum_dapat_ditentukan": (),
}


def _verdict(passed, evidence_ok, evidence_bad):
    if passed is None:
        return "perlu_verifikasi", ["data_tidak_ada"]
    return ("lolos", evidence_ok) if passed else ("gagal", evidence_bad)


def _check(criterion, data):
    d = data or {}
    if criterion == "daya_tampung":
        cap, req = num(d.get("site_capacity")), num(d.get("required_capacity"))
        ok = None if cap is None or req is None else cap >= req
        return _verdict(ok, [f"kapasitas {d.get('site_capacity')} >= kebutuhan {d.get('required_capacity')}"],
                        [f"kapasitas {d.get('site_capacity')} < kebutuhan {d.get('required_capacity')}"])
    if criterion == "rtrw":
        return _verdict(d.get("rtrw_allowed"), ["peruntukan RTRW mengizinkan"], ["peruntukan RTRW tidak mengizinkan"])
    if criterion.startswith("bahaya_"):
        exposed = d.get("hazard_exposed")
        return _verdict(None if exposed is None else not exposed, ["di luar kawasan rawan"], ["di dalam kawasan rawan"])
    if criterion == "penguasaan":
        return _verdict(d.get("tenure_clear"), ["penguasaan lahan jelas"], ["penguasaan lahan bermasalah"])
    cost, ceiling = num(d.get("cost")), num(d.get("budget_ceiling"))
    ok = None if cost is None or ceiling is None else cost <= ceiling
    return _verdict(ok, [f"biaya {d.get('cost')} <= pagu {d.get('budget_ceiling')}"],
                    [f"biaya {d.get('cost')} > pagu {d.get('budget_ceiling')}"])


def screen_site(site, as_of=None):
    """Saring satu calon. ``site``: ``site_id``, ``geometry``, ``checks`` {kriteria: data}.

    Hasil: ``{"candidate": SiteCandidate, "verdict": layak|gugur|perlu_verifikasi, "reasons": [...]}``.
    """
    checks = site.get("checks") or {}
    screens, failed, unknown = [], [], []
    for criterion in CRITERIA:
        status, evidence = _check(criterion, checks.get(criterion))
        screens.append({"criterion": criterion, "status": status, "evidence": evidence,
                        "checked_at": as_of if status != "perlu_verifikasi" else None})
        (failed if status == "gagal" else unknown if status == "perlu_verifikasi" else []).append(criterion)
    verdict = "gugur" if failed else "perlu_verifikasi" if unknown else "layak"
    reasons = [f"gagal:{c}" for c in failed] + [f"perlu_verifikasi:{c}" for c in unknown]
    candidate = {"site_id": site["site_id"], "geometry": site.get("geometry") or {}, "screens": screens,
                 "exclusion_reason": "; ".join(reasons) if reasons else None}
    validate("SiteCandidate", candidate)
    return {"candidate": candidate, "verdict": verdict, "reasons": reasons}


def _alt_id(diagnosis_id, zone_id, family_id, kind, site_id=None):
    base = f"{diagnosis_id}.{zone_id}.{family_id}.{kind}" + (f".{site_id}" if site_id else "")
    return base if len(base) <= 180 else "alt-" + hashlib.sha1(base.encode()).hexdigest()


def build_options(diagnosis_id, zone_id, family_id, cause_code, option_inputs=None, sites=(), as_of=None):
    """Alternatif per zona dan keluarga. ``tanpa_proyek`` selalu hadir; tanpa penyebab pasti hanya
    keluarga yang diberikan eksplisit di ``option_inputs`` yang ditambahkan. Biaya dan manfaat dari
    ``option_inputs[kind]`` ({costs, benefits}); tanpa itu nilainya null (tidak dikarang).

    Hasil: ``(alternatif, calon_tapak)``.
    """
    option_inputs = option_inputs or {}
    out_alts = [{"alt_id": _alt_id(diagnosis_id, zone_id, family_id, "tanpa_proyek"), "diagnosis_id": diagnosis_id,
                 "kind": "tanpa_proyek", "site_candidate_id": None, "relocation": "tanpa",
                 "costs": {"investasi": "0"}, "benefits": {"additional_people_served": 0, "travel_time_saving_min": 0},
                 "excluded_reasons": []}]
    kinds = list(OPTIONS_BY_CAUSE.get(cause_code, ())) + [k for k in option_inputs
                                                          if k != "tanpa_proyek" and k in
                                                          ("operasional", "aset_tersedia", "jaringan", "revitalisasi", "bangunan_baru")]
    kinds = list(dict.fromkeys(kinds))
    candidates = []
    for kind in kinds:
        info = option_inputs.get(kind) or {}
        base = {"diagnosis_id": diagnosis_id, "kind": kind,
                "costs": dict(info.get("costs") or {"investasi": None}),
                "benefits": dict(info.get("benefits") or {"additional_people_served": None,
                                                           "travel_time_saving_min": None})}
        if kind != "bangunan_baru":
            out_alts.append(dict(base, alt_id=_alt_id(diagnosis_id, zone_id, family_id, kind),
                                 site_candidate_id=None, relocation=info.get("relocation", "tanpa"),
                                 excluded_reasons=[]))
            continue
        for site in sites:
            screened = screen_site(site, as_of)
            candidates.append(screened["candidate"])
            reasons = screened["reasons"] if screened["verdict"] != "layak" else []
            out_alts.append(dict(base, alt_id=_alt_id(diagnosis_id, zone_id, family_id, kind, site["site_id"]),
                                 site_candidate_id=site["site_id"], relocation=site.get("relocation", "berpotensi"),
                                 excluded_reasons=reasons))
        if not sites:
            out_alts.append(dict(base, alt_id=_alt_id(diagnosis_id, zone_id, family_id, kind),
                                 site_candidate_id=None, relocation=info.get("relocation", "berpotensi"),
                                 excluded_reasons=["calon_tapak_tidak_ada"]))
    for alt in out_alts:
        validate("Alternative", alt)
    return out_alts, candidates
