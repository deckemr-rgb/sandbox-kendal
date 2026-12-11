"""Kelayakan hunian: sepuluh syarat, urutan calon layak, kombinasi unit tanpa ganda (langkah 8).

Prinsip: layak hanya bila SEMUA syarat berstatus lolos DAN tiap syarat membawa bukti, reviewer dan tanggal
periksa DAN ada unit terverifikasi. Selain itu paling jauh `perlu_verifikasi`. Status yang dinyatakan oleh
pemanggil pada `overall` tidak dipercaya: dihitung ulang dari `checks`.
"""
from ..contract_v4 import schema_errors

CHECKS = ("hak_penggunaan", "penggunaan_nyata", "ketersediaan_waktu_pindah", "kapasitas_tipe_rumah_tangga",
          "keterjangkauan", "bahaya", "air_sanitasi", "disabilitas", "akses_penghidupan", "pilihan_warga")
HEADLINE = "Belum ada hunian layak terverifikasi"


def _check_status(check):
    status = check.get("status") if isinstance(check, dict) else None
    if status == "gagal":
        return "gagal"
    verified = status == "lolos" and check.get("evidence") and check.get("reviewer") and check.get("checked_at")
    return "lolos" if verified else "perlu_verifikasi"


def candidate_overall(candidate):
    statuses = [_check_status(candidate["checks"].get(name)) for name in CHECKS]
    if "gagal" in statuses:
        return "gagal"
    if any(s != "lolos" for s in statuses) or not candidate.get("verified_unit_ids"):
        return "perlu_verifikasi"
    return "lolos"


def _rank(feasible, tolerance):
    """Terdekat dulu menurut time_min (None terakhir). Calon yang selisih waktunya terhadap anggota pertama
    kelompok <= toleransi dipisahkan oleh kedekatan warga (True, tak diketahui, False), lalu waktu, jarak, id."""
    def base(c):
        t = c.get("time_min")
        d = c.get("distance_km")
        return (t is None, t if t is not None else 0, d is None, d if d is not None else 0, c["candidate_id"])
    ordered = sorted(feasible, key=base)
    ranked, i = [], 0
    while i < len(ordered):
        head = ordered[i]
        group = [head]
        j = i + 1
        while j < len(ordered) and head.get("time_min") is not None and ordered[j].get("time_min") is not None \
                and ordered[j]["time_min"] - head["time_min"] <= tolerance:
            group.append(ordered[j])
            j += 1
        prox = {True: 0, None: 1, False: 2}
        ranked += sorted(group, key=lambda c: (prox[c.get("keeps_community_proximity")],) + base(c))
        i = j
    return ranked


def _combination(ranked, need):
    """Unit disjoin: himpunan unit_id terverifikasi digabung menurut urutan peringkat sampai kebutuhan terpenuhi.
    Unit yang sama pada dua calon dihitung sekali."""
    used = set()
    for candidate in ranked:
        if len(used) >= need:
            break
        used |= set(candidate["verified_unit_ids"])
    count = len(used)
    return {"unit_count": count, "remaining_need": max(need - count, 0), "need_met": need > 0 and count >= need}


def check_housing(input):
    """Kelayakan hunian -> HousingCheckResult (lihat f-house.json)."""
    problems = schema_errors("HousingCheckRequest", input, api=True)
    if problems:
        raise ValueError(f"HousingCheckRequest tidak sah: {problems}")
    need = input["need_households"]
    candidates = input["candidates"]
    overall = {c["candidate_id"]: candidate_overall(c) for c in candidates}
    if len(overall) != len(candidates):
        raise ValueError("candidate_id ganda")
    feasible = [c for c in candidates if overall[c["candidate_id"]] == "lolos"]
    ranked = _rank(feasible, input["tolerance_min"])
    ids = [c["candidate_id"] for c in ranked]
    combination = _combination(ranked, need) if ranked else {"unit_count": 0, "remaining_need": need,
                                                              "need_met": False}
    return {"need_households": need, "overall": overall, "ranking": ids, "feasible_ids": list(ids),
            "combination": combination, "headline": None if ids else HEADLINE}
