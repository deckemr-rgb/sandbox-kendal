"""Deteksi konflik aturan dan penghentian indikator (KS-15, K03).

Definisi (design.md, entitas ``TheoryRule`` dan ``RuleConflict``): dua aturan ``hard`` yang
berlaku bersamaan pada indikator, wilayah dan periode yang sama tetapi bernilai atau bersatuan
berbeda saling bertentangan. Indikator yang sama = keluarga, tingkat layanan dan variabel yang
sama (``rules.indicator_id``). Wilayah yang sama = ``region_scope`` sama setelah huruf dilipat
dan spasi dirapikan; hubungan wilayah bertingkat (nasional membawahi kabupaten, asas lex
specialis) tidak ditebak oleh kode, itu keputusan penelaah manusia. Periode bertumpang tindih
bila rentang ``[valid_from, valid_to]`` (``valid_to`` null = terbuka) beririsan, ujung
inklusif. Aturan ``preference`` tidak pernah menjadi konflik. Nilai sama dua kali = duplikat,
bukan konflik.

Pesan konflik menyebut kedua ``rule_id`` beserta rujukan dan nilainya. ``resolve_indicator``
mengembalikan indikator yang ditahan (``held``, status ``missing_input``, kode
``ATURAN_BERTENTANGAN``) bila ada konflik yang berlaku pada tanggal yang diminta; tidak ada
nilai yang dipilih diam-diam.
"""
from datetime import date
from itertools import combinations

from kendal.contract_v4 import validate

from .rules import indicator_id, parse_date

REASON_CONFLICT = "ATURAN_BERTENTANGAN"
REASON_NO_RULE = "ATURAN_TIDAK_ADA"
REASON_NO_APPROVED = "ATURAN_BELUM_DISETUJUI"


class RuleConflictError(RuntimeError):
    """Indikator dihentikan karena aturan bertentangan; ``conflicts`` memuat ``RuleConflict``."""

    def __init__(self, conflicts):
        self.conflicts = list(conflicts)
        super().__init__("; ".join(c["message"] for c in self.conflicts))


def region_key(rule):
    return " ".join(rule["region_scope"].casefold().split())


def _end(rule):
    return parse_date(rule["valid_to"]) if rule["valid_to"] else date.max


def _overlap(a, b):
    start = max(parse_date(a["valid_from"]), parse_date(b["valid_from"]))
    end = min(_end(a), _end(b))
    return (start, end) if start <= end else None


def _fmt(rule):
    ref = rule["reference"]
    return (f"{rule['rule_id']} (nilai {rule['value']!r} {rule['unit']}, "
            f"{ref['source_id']} hlm {ref['page']})")


def detect_conflicts(rules):
    """Daftar ``RuleConflict`` (tervalidasi skema, terurut) di antara aturan ``hard`` yang diberikan.

    Pemanggil menyaring dulu aturan yang dipakai pada mode tertentu (``catalog.rules_for_mode``);
    fungsi ini tidak memeriksa ``approval``.
    """
    groups = {}
    for rule in rules:
        if rule["kind"] == "hard":
            groups.setdefault((indicator_id(rule), region_key(rule)), []).append(rule)
    conflicts = []
    for (indicator, _region), members in sorted(groups.items()):
        for a, b in combinations(sorted(members, key=lambda r: r["rule_id"]), 2):
            window = _overlap(a, b)
            if window is None:
                continue
            if a["unit"] == b["unit"] and a["value"] == b["value"]:
                continue
            why = "satuan berbeda" if a["unit"] != b["unit"] else "nilai berbeda"
            start, end = window
            conflict = {
                "rule_ids": [a["rule_id"], b["rule_id"]],
                "variable": a["variable"],
                "region_scope": a["region_scope"],
                "period": {"from": start.isoformat(), "to": None if end == date.max else end.isoformat()},
                "message": (f"Aturan {a['rule_id']} dan {b['rule_id']} bertentangan pada indikator "
                            f"{indicator} ({why}): {_fmt(a)} versus {_fmt(b)}. Indikator dihentikan "
                            "sampai penelaah manusia menyelesaikan konflik."),
            }
            validate("RuleConflict", conflict)
            conflicts.append(conflict)
    return conflicts


def in_force(rule, on_date):
    """Aturan berlaku pada ``on_date`` (objek date atau teks ISO); None = tanpa penyaringan tanggal."""
    if on_date is None:
        return True
    day = on_date if isinstance(on_date, date) else parse_date(on_date)
    return parse_date(rule["valid_from"]) <= day <= _end(rule)


def _conflict_active(conflict, on_date):
    if on_date is None:
        return True
    day = on_date if isinstance(on_date, date) else parse_date(on_date)
    period = conflict["period"]
    end = parse_date(period["to"]) if period["to"] else date.max
    return parse_date(period["from"]) <= day <= end


def resolve_indicator(rules, family_id, level, variable, region_scope, on_date=None):
    """Nilai normatif satu indikator dari ``rules`` (sudah disaring menurut mode), atau alasan ditahan.

    Hasil: ``{"indicator_id", "status", "held", "value", "unit", "rule_ids", "preferences",
    "reason_codes", "conflicts"}``. ``status`` ``computed`` bila tepat satu nilai ``hard``
    berlaku, ``missing_input`` bila tidak ada aturan ``hard`` atau ada konflik.
    """
    probe = {"family_id": family_id, "level": level, "variable": variable}
    target = indicator_id(probe)
    wanted_region = " ".join(region_scope.casefold().split())
    scoped = [r for r in rules if indicator_id(r) == target and region_key(r) == wanted_region]
    conflicts = [c for c in detect_conflicts(scoped) if _conflict_active(c, on_date)]
    active = [r for r in scoped if in_force(r, on_date)]
    hard = [r for r in active if r["kind"] == "hard"]
    prefs = sorted(r["rule_id"] for r in active if r["kind"] == "preference")
    result = {"indicator_id": target, "status": "missing_input", "held": True, "value": None,
              "unit": None, "rule_ids": [], "preferences": prefs, "reason_codes": [],
              "conflicts": conflicts}
    if conflicts:
        result["reason_codes"] = [REASON_CONFLICT]
        result["rule_ids"] = sorted({i for c in conflicts for i in c["rule_ids"]})
        return result
    if not hard:
        result["reason_codes"] = [REASON_NO_RULE]
        return result
    first = sorted(hard, key=lambda r: r["rule_id"])[0]
    result.update(status="computed", held=False, value=first["value"], unit=first["unit"],
                  rule_ids=sorted(r["rule_id"] for r in hard))
    return result


def value_or_raise(rules, family_id, level, variable, region_scope, on_date=None):
    """Seperti ``resolve_indicator`` tetapi melempar ``RuleConflictError`` bila ada konflik."""
    result = resolve_indicator(rules, family_id, level, variable, region_scope, on_date)
    if result["conflicts"]:
        raise RuleConflictError(result["conflicts"])
    return result


def held_indicators(rules, on_date=None):
    """Entri ``held_indicators`` (bentuk ``Diagnosis``) untuk semua indikator berkonflik pada ``rules``."""
    held = {}
    for conflict in detect_conflicts(rules):
        if not _conflict_active(conflict, on_date):
            continue
        first = next(r for r in rules if r["rule_id"] == conflict["rule_ids"][0])
        held[indicator_id(first)] = {"indicator_id": indicator_id(first), "reason_codes": [REASON_CONFLICT]}
    return [held[key] for key in sorted(held)]
