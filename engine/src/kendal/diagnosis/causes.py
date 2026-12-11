"""Klasifikasi penyebab berurutan (KS-22, K05): jauh -> terhalang -> jadwal -> penuh.

Aturan berurutan: langkah berikutnya hanya dinilai bila langkah sebelumnya TERUKUR negatif. Bila datanya
tidak ada, hasilnya ``penyebab_belum_dapat_ditentukan`` beserta ``missing_fields`` (bukan tebakan), karena
langkah yang belum dinilai bisa saja benar.

``access`` (per zona dan keluarga): ``inventory_complete`` (bool), ``facilities`` (daftar: ``facility_id``,
``capacity`` atau ``has_capacity``, ``time_min`` [null = tidak terhubung, kunci tidak ada = belum diukur],
``straight_line_min``, ``hours_overlap`` [bool|null], ``R_j``, ``utilization`` [fraksi, 1 = 100%]) dan
``r_standard``. ``profile``: ``t_max_min`` dan ``tau_ratio`` dari ``AccessProfile``.
"""
from .priority import num, out

UNDETERMINED = "penyebab_belum_dapat_ditentukan"


def _undetermined(zone_id, family_id, missing, quality, measured=None, comparator=None):
    return {"zone_id": zone_id, "family_id": family_id, "cause_code": UNDETERMINED,
            "missing_fields": sorted(set(missing)), "measured": measured, "comparator": comparator,
            "data_quality": "tidak_ada" if missing else quality}


def _cause(zone_id, family_id, code, measured, comparator, quality):
    return {"zone_id": zone_id, "family_id": family_id, "cause_code": code,
            "missing_fields": [], "measured": measured, "comparator": comparator, "data_quality": quality}


def _has_capacity(facility):
    if "has_capacity" in facility:
        return facility["has_capacity"]
    cap = num(facility.get("capacity"))
    return None if cap is None else cap > 0


def classify_cause(zone_id, family_id, access, profile, quality="diestimasi"):
    """Satu ``Cause`` (tervalidasi skema) untuk zona dan keluarga yang punya kesenjangan."""
    access = access or {}
    profile = profile or {}
    facilities = access.get("facilities")
    t_max = num(profile.get("t_max_min"))
    missing = []
    if facilities is None:
        missing.append("fasilitas")
    if t_max is None:
        missing.append("t_max_min")
    if missing:
        return _undetermined(zone_id, family_id, missing, quality)
    if not facilities:
        if access.get("inventory_complete") is True:
            return _cause(zone_id, family_id, "jauh", {"fasilitas_berkapasitas_dalam_t_max": 0},
                          "tidak_ada_fasilitas_dalam_inventaris_lengkap", quality)
        return _undetermined(zone_id, family_id, ["inventaris_lengkap"], quality)

    # 1. jauh: tidak ada fasilitas berkapasitas dalam t_max
    for f in facilities:
        if "time_min" not in f:
            missing.append("waktu_tempuh")
        if _has_capacity(f) is None:
            missing.append("kapasitas")
    if missing:
        return _undetermined(zone_id, family_id, missing, quality)
    near = [f for f in facilities if _has_capacity(f) and f["time_min"] is not None and num(f["time_min"]) <= t_max]
    if not near:
        times = [num(f["time_min"]) for f in facilities if _has_capacity(f) and f["time_min"] is not None]
        measured = {"fasilitas_berkapasitas_dalam_t_max": 0}
        if times:
            measured["waktu_terdekat_min"] = out(min(times))
        return _cause(zone_id, family_id, "jauh", measured, f"t_max_min={out(t_max)}", quality)

    # 2. terhalang: waktu jaringan fasilitas terdekat > tau x waktu jarak lurus sebanding
    tau = num(profile.get("tau_ratio"))
    nearest = min(near, key=lambda f: (num(f["time_min"]), str(f.get("facility_id"))))
    straight = num(nearest.get("straight_line_min"))
    missing = (["tau_ratio"] if tau is None else []) + (["waktu_jarak_lurus"] if straight is None else [])
    if missing:
        return _undetermined(zone_id, family_id, missing, quality)
    ratio = num(nearest["time_min"]) / straight if straight > 0 else None
    if ratio is not None and ratio > tau:
        return _cause(zone_id, family_id, "terhalang",
                      {"waktu_jaringan_min": out(num(nearest["time_min"])), "waktu_lurus_min": out(straight),
                       "rasio": float(ratio)}, f"rasio > tau_ratio={out(tau)}", quality)

    # 3. jadwal: fasilitas terjangkau, tetapi jamnya tidak beririsan dengan jam kelompok sasaran
    if any(f.get("hours_overlap") is None for f in near):
        return _undetermined(zone_id, family_id, ["jam_buka_atau_jam_kelompok"], quality)
    open_now = [f for f in near if f["hours_overlap"] is True]
    if not open_now:
        return _cause(zone_id, family_id, "jadwal",
                      {"fasilitas_terjangkau": len(near), "fasilitas_jam_beririsan": 0},
                      "jam_buka_tidak_beririsan_dengan_jam_kelompok", quality)

    # 4. penuh: terjangkau dan buka, tetapi R_j di bawah standar atau utilisasi > 100%
    standard = num(access.get("r_standard"))
    verdicts, missing = [], []
    for f in open_now:
        util, r_j = num(f.get("utilization")), num(f.get("R_j"))
        if util is not None and util > 1:
            verdicts.append(True)
        elif r_j is not None and standard is not None:
            verdicts.append(r_j < standard)
        elif util is not None:
            verdicts.append(False)
        else:
            missing += ["utilisasi_atau_R_j"] + ([] if standard is not None else ["standar_R_j"])
    if missing:
        return _undetermined(zone_id, family_id, missing, quality)
    if all(verdicts):
        return _cause(zone_id, family_id, "penuh", {"fasilitas_buka_terjangkau": len(open_now)},
                      "R_j di bawah standar atau utilisasi > 100%", quality)
    return _undetermined(zone_id, family_id, [], quality,
                         {"fasilitas_terjangkau": len(near), "fasilitas_buka": len(open_now)},
                         "kesenjangan_ada_tetapi_tidak_satu_pun_dari_jauh_terhalang_jadwal_penuh_terbukti")
