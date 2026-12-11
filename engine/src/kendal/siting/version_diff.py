"""Laporan selisih antarversi tapak (K10): penyebab waktu jaringan, kapasitas dan jam.

Masukan tiap versi (kunci opsional, yang hilang berarti belum diketahui dan tidak dikarang):
  version_id, site_candidate_id, network_time_min, capacity, hours (daftar [mulai, selesai] "HH:MM"),
  metrics (peta indikator -> angka).
Hasil menyebut penyebab yang berubah (nilai sebelum, sesudah, selisih) dan selisih metrik. Besaran kontribusi
tiap penyebab terhadap metrik TIDAK dikarang: bila lebih dari satu penyebab berubah, atribusi berstatus
`tidak_dipisahkan`. Metrik berubah tanpa penyebab terdeteksi diberi `penyebab_belum_dapat_ditentukan`.
"""
from fractions import Fraction


def _minutes(text):
    hour, minute = text.split(":")
    return int(hour) * 60 + int(minute)


def _hours(raw):
    if raw is None:
        return None
    spans = sorted((_minutes(a), _minutes(b)) for a, b in raw)
    return spans


def _open_minutes(spans):
    merged, total = [], 0
    for start, end in spans:
        if merged and start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    for start, end in merged:
        total += end - start
    return total


def _scalar(cause, before, after):
    if before is None or after is None:
        return {"cause": cause, "status": "tidak_dapat_dibandingkan", "before": before, "after": after,
                "delta": None, "missing": [k for k, v in (("before", before), ("after", after)) if v is None]}
    changed = Fraction(str(before)) != Fraction(str(after))
    return {"cause": cause, "status": "berubah" if changed else "sama", "before": before, "after": after,
            "delta": float(Fraction(str(after)) - Fraction(str(before))) if changed else 0}


def diff_versions(before, after):
    """Selisih dua versi tapak -> laporan penyebab."""
    causes = [_scalar("waktu_jaringan", before.get("network_time_min"), after.get("network_time_min")),
              _scalar("kapasitas", before.get("capacity"), after.get("capacity"))]
    h_before, h_after = _hours(before.get("hours")), _hours(after.get("hours"))
    if h_before is None or h_after is None:
        causes.append({"cause": "jam", "status": "tidak_dapat_dibandingkan", "before": before.get("hours"),
                       "after": after.get("hours"), "delta": None,
                       "missing": [k for k, v in (("before", h_before), ("after", h_after)) if v is None]})
    else:
        m_before, m_after = _open_minutes(h_before), _open_minutes(h_after)
        causes.append({"cause": "jam", "status": "berubah" if h_before != h_after else "sama",
                       "before": before.get("hours"), "after": after.get("hours"),
                       "delta": m_after - m_before, "unit": "menit_buka"})
    m_before, m_after = before.get("metrics") or {}, after.get("metrics") or {}
    metrics = []
    for key in sorted(set(m_before) | set(m_after)):
        b, a = m_before.get(key), m_after.get(key)
        delta = None if b is None or a is None else float(Fraction(str(a)) - Fraction(str(b)))
        metrics.append({"indicator_id": key, "before": b, "after": a, "delta": delta})
    changed = [c["cause"] for c in causes if c["status"] == "berubah"]
    moved = [m for m in metrics if m["delta"] not in (None, 0)]
    if not moved:
        attribution = "tidak_ada_selisih_metrik"
    elif not changed:
        attribution = "penyebab_belum_dapat_ditentukan"
    elif len(changed) == 1:
        attribution = changed[0]
    else:
        attribution = "tidak_dipisahkan"
    return {"from_version": before.get("version_id"), "to_version": after.get("version_id"),
            "site_changed": before.get("site_candidate_id") != after.get("site_candidate_id"),
            "causes": causes, "changed_causes": changed, "metrics": metrics, "attribution": attribution}
