"""Daftar prioritas berbobot dan konsekuensi bila ditunda (KS-22, K05).

skor = kesenjangan (poin persen) x bobot kebijakan; urut turun. Seri skor diputus oleh konsekuensi
bila ditunda terbesar, lalu populasi sasaran terbesar, lalu kunci zona dan keluarga (deterministik).
Aritmetika ``Fraction``: 1,5 x 20 tepat 30 sehingga seri sungguh seri. Tanpa laju perubahan,
konsekuensi ``missing_input`` (tidak dikarang).
"""
from fractions import Fraction

from kendal.contract_v4 import default

UNIT = "poin persen"
REASON_NO_SERIES = "deret_waktu_tidak_ada"
REASON_ASSUMPTION = "laju_berlabel_asumsi"


def num(value):
    """``Fraction`` dari bilangan atau teks desimal; None/bool/NaN-like -> None."""
    if value is None or isinstance(value, bool):
        return None
    return Fraction(str(value))


def out(value):
    """Fraction -> int bila bulat, selain itu float (nilai JSON); None tetap None."""
    if value is None:
        return None
    return int(value) if value.denominator == 1 else float(value)


def horizon(value=None):
    return int(value if value is not None else default("diagnosis_horizon_years"))


REASON_UNLABELED = "laju_tidak_berlabel"
REASON_CLIPPED = "proyeksi_dipotong_pada_nol"
LABELS_OBSERVED = ("deret_waktu", "observasi")


def consequence(rate, horizon_years, label=None, gap=None, require_label=False):
    """``Consequence`` skema: perubahan kesenjangan (pp) bila ditunda H tahun = laju x H.

    ``label``: ``deret_waktu``/``observasi`` -> computed; ``asumsi`` -> illustrative. Tanpa label,
    ``require_label=True`` (dipakai ``diagnose``) -> missing_input ``laju_tidak_berlabel``; bila False
    (``prioritize`` murni, fixture sintetis F-PRIO) laju dihitung apa adanya sebagai computed.
    Kesenjangan proyeksi (gap + perubahan) tidak boleh negatif: perubahan dipotong ke -gap dengan
    alasan ``proyeksi_dipotong_pada_nol``.
    """
    rate = num(rate)
    if rate is None:
        return {"value": None, "unit": UNIT, "horizon_years": horizon_years, "status": "missing_input",
                "reason_codes": [REASON_NO_SERIES]}
    if label is None and require_label:
        return {"value": None, "unit": UNIT, "horizon_years": horizon_years, "status": "missing_input",
                "reason_codes": [REASON_UNLABELED]}
    value, reasons = rate * horizon_years, []
    gap = num(gap)
    if gap is not None and gap + value < 0:
        value, reasons = -gap, [REASON_CLIPPED]
    if label == "asumsi":
        reasons.insert(0, REASON_ASSUMPTION)
    return {"value": out(value), "unit": UNIT, "horizon_years": horizon_years,
            "status": "illustrative" if label == "asumsi" else "computed", "reason_codes": reasons}


def _ties(rows):
    """Kelompok entri bersekor sama (urut peringkat) dan kriteria pemutusnya."""
    groups, current = [], []
    for row in rows:
        if current and row["score"] is not None and row["score"] == current[0]["score"]:
            current.append(row)
        else:
            groups.append(current)
            current = [row]
    groups.append(current)
    groups = [g for g in groups if len(g) > 1]
    criteria = []
    for group in groups:
        for name, pick in (("consequence_if_delayed terbesar", lambda r: num(r["cons"]["value"])),
                           ("populasi sasaran terbesar", lambda r: r["pop"]),
                           ("kunci zona dan keluarga", lambda r: r["key"])):
            if len({pick(r) for r in group}) > 1 or name.startswith("kunci"):
                criteria.append(name)
                break
    return [[r["key"] for r in g] for g in groups], criteria


def prioritize(input):
    """Daftar prioritas. Masukan ``zones``: ``zone_id``, ``gap_pp``, ``rate_pp_per_year``, ``weight``;
    opsional ``family_id``, ``target_population``, ``rate_label``, dan ``horizon_years`` pada tingkat atas.

    Keluaran: ``order`` (kunci entri; ``zone_id`` bila tanpa ``family_id``), ``scores``,
    ``consequence_if_delayed`` dan ``entries`` (peringkat 1..n). Nilai ``score``/``consequence_if_delayed``
    pada masukan diabaikan: selalu dihitung ulang dari kesenjangan, bobot dan laju.
    """
    h = horizon(input.get("horizon_years"))
    rows = []
    for zone in input["zones"]:
        gap, weight = num(zone.get("gap_pp")), num(zone.get("weight"))
        score = None if gap is None or weight is None else gap * weight
        cons = consequence(zone.get("rate_pp_per_year"), h, zone.get("rate_label"), zone.get("gap_pp"),
                           input.get("require_rate_label", False))
        key = zone["zone_id"] if not zone.get("family_id") else f"{zone['zone_id']}|{zone['family_id']}"
        rows.append({"key": key, "zone": zone, "gap": gap, "weight": weight, "score": score, "cons": cons,
                     "pop": num(zone.get("target_population"))})

    def sort_key(row):
        cons = num(row["cons"]["value"])
        return (row["score"] is None, -(row["score"] or 0), cons is None, -(cons or 0),
                row["pop"] is None, -(row["pop"] or 0), row["key"])

    rows.sort(key=sort_key)
    entries = []
    for rank, row in enumerate(rows, 1):
        entries.append({"rank": rank, "key": row["key"], "zone_id": row["zone"]["zone_id"],
                        "family_id": row["zone"].get("family_id"), "gap_pp": out(row["gap"]),
                        "weight": out(row["weight"]), "score": out(row["score"]),
                        "target_population": out(row["pop"]), "consequence_if_delayed": row["cons"]})
    ties, criteria = _ties(rows)
    return {"order": [r["key"] for r in rows], "ties": ties, "tie": ties[0] if ties else [],
            "tie_broken_by": criteria[0] if criteria else None,
            "scores": {r["key"]: out(r["score"]) for r in rows},
            "consequence_if_delayed": {r["key"]: {"value": r["cons"]["value"], "status": r["cons"]["status"]}
                                       for r in rows},
            "entries": entries, "horizon_years": h}
