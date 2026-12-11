"""Peringkat satuan vs seluruh kombinasi paket (KS-25).

Rasio manfaat/biaya dihitung sebagai pecahan eksak (`fractions.Fraction`), tanpa float. Pembanding paket
menghitung SEMUA himpunan bagian proyek dalam pagu (2^n; dibatasi MAX_PROJECTS), sehingga hasil optimal pasti,
bukan heuristik. Pengisian berurutan (greedy) mengikuti urutan rasio dan melewati proyek yang tidak muat.
"""
from fractions import Fraction
from itertools import combinations as subsets

from .chain import _blank, _illustrative

MAX_PROJECTS = 20


def _number(value, name):
    if isinstance(value, bool) or value is None or isinstance(value, float):
        raise ValueError(f"{name} harus string desimal atau bilangan bulat")
    try:
        return Fraction(str(value).strip())
    except (ValueError, ZeroDivisionError):
        raise ValueError(f"{name} bukan bilangan: {value!r}") from None


def _text(number):
    return str(number)


def _parse(projects):
    parsed, seen = [], set()
    for position, item in enumerate(projects):
        pid = item.get("id")
        if not isinstance(pid, str) or not pid or pid in seen:
            raise ValueError(f"id proyek kosong atau ganda pada posisi {position}")
        seen.add(pid)
        cost, benefit = _number(item.get("cost"), f"{pid}.cost"), _number(item.get("benefit"), f"{pid}.benefit")
        if cost <= 0 or benefit < 0:
            raise ValueError(f"{pid}: biaya harus > 0 dan manfaat >= 0")
        parsed.append((pid, cost, benefit, position))
    return parsed


def _unit_order(parsed):
    """Rasio turun; seri mengikuti urutan masukan (stabil dan deterministik)."""
    return sorted(parsed, key=lambda row: (-(row[2] / row[1]), row[3]))


def _greedy(order, ceiling):
    chosen, spent = [], Fraction(0)
    for pid, cost, benefit, position in order:
        if spent + cost <= ceiling:
            chosen.append((pid, cost, benefit, position))
            spent += cost
    return chosen


def _optimal(parsed, ceiling):
    best, best_key, ties = (), None, 0
    for size in range(len(parsed) + 1):
        for group in subsets(parsed, size):
            cost = sum((row[1] for row in group), Fraction(0))
            if cost > ceiling:
                continue
            benefit = sum((row[2] for row in group), Fraction(0))
            key = (benefit, -cost, -size)
            if best_key is None or key > best_key:
                best, best_key, ties = group, key, 1
            elif key == best_key:
                ties += 1  # kunci sama: pilihan pertama menurut urutan masukan dipertahankan
    return list(best), ties


def _summary(group):
    ordered = sorted(group, key=lambda row: row[3])
    return ([row[0] for row in ordered], _text(sum((row[1] for row in ordered), Fraction(0))),
            _text(sum((row[2] for row in ordered), Fraction(0))))


def rank_package(input):
    """Peringkat rasio, pengisian berurutan dan kombinasi optimal. Lihat f-port.json.

    Masukan: `ceiling`, `projects` [{id, cost, benefit}], opsional `baseline_projects` atau `baseline_unit_order`
    sebagai acuan perubahan urutan. Tanpa keduanya acuan adalah urutan daftar masukan (diberi label di hasil).
    """
    if _blank(input.get("ceiling")):
        return {"status": "missing_input", "reason_codes": ["PAGU_KOSONG"], "illustrative": True}
    if not input.get("projects"):
        return {"status": "missing_input", "reason_codes": ["PROYEK_KOSONG"], "illustrative": True}
    ceiling = _number(input["ceiling"], "ceiling")
    parsed = _parse(input["projects"])
    if len(parsed) > MAX_PROJECTS:
        return {"status": "missing_input", "reason_codes": ["PROYEK_TERLALU_BANYAK_UNTUK_ENUMERASI"],
                "illustrative": True}
    order = _unit_order(parsed)
    unit_order = [row[0] for row in order]
    greedy, (optimal, ties) = _greedy(order, ceiling), _optimal(parsed, ceiling)
    g_ids, g_cost, g_benefit = _summary(greedy)
    o_ids, o_cost, o_benefit = _summary(optimal)
    if input.get("baseline_projects"):
        reference, source = [row[0] for row in _unit_order(_parse(input["baseline_projects"]))], "baseline_projects"
    elif input.get("baseline_unit_order"):
        reference, source = list(input["baseline_unit_order"]), "baseline_unit_order"
    else:
        reference, source = [row[0] for row in parsed], "urutan_masukan"
    return {
        "status": "ok",
        "unit_ratio": {row[0]: _text(row[2] / row[1]) for row in parsed},
        "unit_order": unit_order,
        "order_changed_vs_dasar": unit_order != reference,
        "reference_order": reference,
        "reference_order_source": source,
        "greedy_chosen": g_ids, "greedy_cost": g_cost, "greedy_benefit": g_benefit,
        "optimal_chosen": o_ids, "optimal_cost": o_cost, "optimal_benefit": o_benefit,
        "optimal_tie_count": ties,
        "combinations_evaluated": 2 ** len(parsed),
        "unit_ranking_suboptimal_for_package": Fraction(g_benefit) < Fraction(o_benefit),
        "illustrative": _illustrative(input),
        "reason_codes": [],
    }
