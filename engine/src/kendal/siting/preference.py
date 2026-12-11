"""Preferensi tanpa relokasi (design.md bagian 5 langkah 7).

A = tanpa relokasi, B = berpotensi relokasi, delta_k = B_k - A_k (positif menguntungkan B).
Perbandingan memakai Fraction dari representasi string, jadi selisih tepat di batas dinilai dalam toleransi.
"""
from fractions import Fraction

from ..contract_v4 import schema_errors

LABEL_USULAN = "usulan—belum disepakati"
LOOSER_THAN_TELAAH = ("DAHULUKAN_A", "TAMPILKAN_KEDUANYA")


def _num(value, where):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ValueError(f"{where}: bukan bilangan")
    return Fraction(str(value))


def _interval(raw, where):
    if isinstance(raw, dict):
        lo, hi = _num(raw["lo"], where + ".lo"), _num(raw["hi"], where + ".hi")
    else:
        lo = hi = _num(raw, where)
    if lo > hi:
        raise ValueError(f"{where}: lo lebih besar dari hi")
    return lo, hi


def _out(result, *, shown=True, label=None, uncapped=None, reasons=(), burden=None, deltas=()):
    return {"result": result, "a_shown": shown, "b_shown": shown, "label": label, "uncapped_result": uncapped,
            "reason_codes": list(reasons), "social_burden": burden, "deltas": list(deltas)}


def _group_limit_review(data, tolerance_set):
    """Evaluasi batas dampak kelompok -> (alasan TELAAH, memakai_bendera_pemanggil).

    Bila `group_impacts` ({"a": {group_id: dampak}, "b": {...}}) diberikan, mesin sendiri membandingkan dampak
    tiap alternatif dengan `group_limits` (dampak > batas = pelanggaran; dampak hilang = tidak diketahui) dan
    bendera pemanggil diabaikan. Bendera hanya dipakai bila dampak per kelompok tidak diberikan."""
    impacts = data.get("group_impacts")
    if impacts is None:
        if data.get("group_impact_known") is not True:
            return ["dampak_kelompok_tidak_diketahui"], True
        if data.get("a_violates_group_limit") is not False or data.get("b_violates_group_limit") is not False:
            return ["batas_kelompok_rentan_dilanggar_atau_tidak_diketahui"], True
        return [], True
    reasons = []
    for limit in tolerance_set.get("group_limits") or []:
        cap = _num(limit["limit"], "group_limits.limit")
        for alt in ("a", "b"):
            value = (impacts.get(alt) or {}).get(limit["group_id"])
            if value is None:
                reasons.append(f"dampak_kelompok_tidak_diketahui:{alt}:{limit['group_id']}")
            elif _num(value, f"group_impacts.{alt}.{limit['group_id']}") > cap:
                reasons.append(f"batas_kelompok_dilanggar:{alt}:{limit['group_id']}")
    return reasons, False


def _decide(data, tolerance_set):
    """Aturan berurutan sesudah pemeriksaan ToleranceSet. Mengembalikan (hasil, reason_codes, deltas)."""
    if data.get("b_candidates_empty"):
        return "A_TUNGGAL", ["b_tanpa_kandidat"], []
    if data.get("a_feasible") is not True or data.get("b_feasible") is not True:
        return "TELAAH", ["opsi_tidak_layak_atau_tidak_diketahui"], []
    group_reasons, from_caller = _group_limit_review(data, tolerance_set)
    if group_reasons:
        return "TELAAH", group_reasons, []
    note = ["batas_kelompok_dari_pemanggil"] if from_caller and tolerance_set.get("group_limits") else []
    tolerances = {item["indicator_id"]: _num(item["tolerance"], "tolerance") for item in tolerance_set["items"]}
    raw_delta = data.get("delta") or {}
    deltas, reasons = [], []
    for indicator in sorted(set(tolerances) | set(raw_delta)):
        if indicator not in raw_delta:
            reasons.append(f"selisih_tidak_ada:{indicator}")
        elif indicator not in tolerances:
            reasons.append(f"toleransi_tidak_ada:{indicator}")
        if indicator in raw_delta:
            lo, hi = _interval(raw_delta[indicator], f"delta.{indicator}")
            deltas.append({"indicator_id": indicator, "lo": _out_num(lo), "hi": _out_num(hi),
                           "_lo": lo, "_hi": hi})
    shown = [{"indicator_id": d["indicator_id"], "lo": d["lo"], "hi": d["hi"]} for d in deltas]
    if reasons:
        return "TELAAH", reasons + note, shown
    if all(d["_hi"] <= tolerances[d["indicator_id"]] for d in deltas):
        return "DAHULUKAN_A", note, shown
    if any(d["_lo"] > tolerances[d["indicator_id"]] for d in deltas):
        return "TAMPILKAN_KEDUANYA", note, shown
    return "TELAAH", ["rentang_melintasi_batas"] + note, shown


def _out_num(value):
    return int(value) if value.denominator == 1 else float(value)


def prefer(input):
    """Preferensi tanpa relokasi -> PreferenceResult (lihat f-pref.json dan f-tol.json)."""
    tolerance_set = input.get("tolerance_set")
    if tolerance_set is None:
        return _out("DITOLAK", shown=False, reasons=["butuh_toleransi"])
    problems = schema_errors("ToleranceSet", tolerance_set)
    if problems:
        raise ValueError(f"ToleranceSet tidak sah: {problems}")
    result, reasons, deltas = _decide(input, tolerance_set)
    label = uncapped = None
    if not tolerance_set.get("agreed_by"):
        label, uncapped = LABEL_USULAN, result
        if result in LOOSER_THAN_TELAAH:
            result, reasons = "TELAAH", reasons + ["toleransi_belum_disepakati"]
    households = input.get("relocation_households_b")
    burden = None
    if result != "A_TUNGGAL" and isinstance(households, int) and not isinstance(households, bool) and households > 0:
        burden = {"households": households}
    return _out(result, label=label, uncapped=uncapped, reasons=reasons, burden=burden, deltas=deltas)
