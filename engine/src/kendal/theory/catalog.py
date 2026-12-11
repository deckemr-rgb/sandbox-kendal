"""Katalog teori dan aturan berversi (KS-15, K03).

Bentuk katalog (JSON deterministik, ``katalog/katalog-teori.json``)::

    {"format", "version", "page_basis",
     "sources":   [{"source_id", "title", "publisher", "source_uri", "sha256", "page_count",
                    "evidence_class", "accessed_date"}],
     "rules":     [TheoryRule v4, ...],
     "approvals": [{"rule_id", "approved_by", "approved_at", "note"}],
     "families":  {<12 keluarga>: {"alasan_kosong", "jenis_dokumen_dicari", "sumber_dibaca"}},
     "gaps":      [...]}

Aturan persetujuan (K03): ekstraksi otomatis hanya MENGUSULKAN. ``rules_for_mode("keputusan")``
hanya membaca ``disetujui``; ``demo`` membaca ``usulan`` dan ``disetujui`` dan menandai hasil
turunannya ``illustrative``; ``ditarik`` tidak pernah dibaca. Satu-satunya jalan ke ``disetujui``
adalah ``approve_rule`` yang menuntut identitas penyetuju dan konfirmasi manusia, dan
``validate_catalog`` menolak aturan ``disetujui`` yang tidak memiliki catatan persetujuan.
Katalog yang dikomit tidak memiliki aturan ``disetujui``; kode di repo tidak memanggil
``approve_rule`` selain di tes (pada katalog sintetis).

Sumber ``synthetic`` (rekaman uji) ditolak masuk katalog kecuali ``allow_synthetic=True``,
yang hanya dipakai tes, supaya data uji tidak bocor ke katalog nyata.
"""
from copy import deepcopy
import json
import os
from pathlib import Path

from .conflicts import REASON_NO_APPROVED, detect_conflicts, held_indicators, in_force
from .rules import APPROVALS, FAMILIES, MODES, PLACEHOLDER_OWNER, rule_problems

FORMAT = "kendal-katalog-teori/1"
CATALOG_PATH = Path(__file__).resolve().parent / "katalog" / "katalog-teori.json"
PAGE_BASIS = "indeks halaman berkas sumber, mulai dari 1 (bukan nomor cetak)"


def empty_catalog(version, family_notes):
    """Katalog kosong untuk 12 keluarga. ``family_notes``: keluarga -> (alasan_kosong, jenis_dokumen)."""
    missing = set(FAMILIES) - set(family_notes)
    if missing:
        raise ValueError(f"keluarga tanpa catatan: {sorted(missing)}")
    return {
        "format": FORMAT, "version": version, "page_basis": PAGE_BASIS,
        "sources": [], "rules": [], "approvals": [],
        "families": {f: {"alasan_kosong": family_notes[f][0],
                         "jenis_dokumen_dicari": list(family_notes[f][1]), "sumber_dibaca": []}
                     for f in FAMILIES},
        "gaps": [],
    }


def _sources(catalog):
    return {s["source_id"]: s for s in catalog["sources"]}


def catalog_problems(catalog, *, allow_synthetic=False):
    problems = []
    if catalog.get("format") != FORMAT:
        problems.append(f"format bukan {FORMAT}")
    if set(catalog.get("families", {})) != set(FAMILIES):
        problems.append("katalog harus memuat tepat 12 keluarga")
    sources = _sources(catalog)
    if len(sources) != len(catalog["sources"]):
        problems.append("source_id ganda")
    for source in catalog["sources"]:
        if source.get("evidence_class") == "synthetic" and not allow_synthetic:
            problems.append(f"sumber sintetis {source['source_id']} tidak boleh masuk katalog nyata")
    seen, approvals = set(), {}
    for item in catalog["approvals"]:
        if not item.get("approved_by", "").strip() or not item.get("approved_at"):
            problems.append(f"catatan persetujuan {item.get('rule_id')} tanpa penyetuju atau tanggal")
        if item["rule_id"] in approvals:
            problems.append(f"persetujuan ganda untuk {item['rule_id']}")
        approvals[item["rule_id"]] = item
    for rule in catalog["rules"]:
        rid = rule.get("rule_id")
        if rid in seen:
            problems.append(f"rule_id ganda: {rid}")
        seen.add(rid)
        problems += [f"{rid}: {p}" for p in rule_problems(rule, sources)]
        source = sources.get(rule.get("reference", {}).get("source_id"))
        if source and source.get("evidence_class") == "synthetic" and not allow_synthetic:
            problems.append(f"{rid}: merujuk sumber sintetis")
        if rule.get("approval") == "disetujui":
            if rid not in approvals:
                problems.append(f"{rid}: disetujui tanpa catatan persetujuan manusia")
            if rule.get("owner") == PLACEHOLDER_OWNER:
                problems.append(f"{rid}: disetujui tetapi penanggung jawab belum ditetapkan")
        elif rid in approvals:
            problems.append(f"{rid}: ada catatan persetujuan tetapi status {rule.get('approval')}")
    for family, note in catalog["families"].items():
        count = sum(1 for r in catalog["rules"] if r.get("family_id") == family)
        if count == 0 and not note.get("alasan_kosong"):
            problems.append(f"{family}: kosong tanpa alasan")
    return problems


def validate_catalog(catalog, *, allow_synthetic=False):
    problems = catalog_problems(catalog, allow_synthetic=allow_synthetic)
    if problems:
        raise ValueError("katalog tidak sah: " + "; ".join(problems))
    return catalog


def dump_catalog(catalog):
    return (json.dumps(catalog, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")


def write_catalog(catalog, path=CATALOG_PATH, *, allow_synthetic=False):
    validate_catalog(catalog, allow_synthetic=allow_synthetic)
    path = Path(path)
    data = dump_catalog(catalog)
    if path.exists() and path.read_bytes() == data:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".tmp")
    temp.write_bytes(data)
    os.replace(temp, path)
    return True


def load_catalog(path=CATALOG_PATH, *, allow_synthetic=False):
    catalog = json.loads(Path(path).read_text(encoding="utf-8"))
    return validate_catalog(catalog, allow_synthetic=allow_synthetic)


def add_proposals(catalog, source, rules, *, allow_synthetic=False):
    """Salinan katalog dengan ``source`` dan ``rules`` (berstatus usulan) ditambahkan."""
    if any(r["approval"] != "usulan" for r in rules):
        raise ValueError("ekstraksi hanya boleh menambah aturan berstatus usulan")
    new = deepcopy(catalog)
    if source["source_id"] not in _sources(new):
        new["sources"].append(source)
    new["rules"].extend(deepcopy(list(rules)))
    for family in {r["family_id"] for r in rules}:
        entry = new["families"][family]
        if source["source_id"] not in entry["sumber_dibaca"]:
            entry["sumber_dibaca"].append(source["source_id"])
        entry["alasan_kosong"] = None
    new["sources"].sort(key=lambda s: s["source_id"])
    new["rules"].sort(key=lambda r: r["rule_id"])
    return validate_catalog(new, allow_synthetic=allow_synthetic)


def approve_rule(catalog, rule_id, *, approved_by, approved_at, note="", human_confirmed=False,
                 allow_synthetic=False):
    """Salinan katalog dengan satu aturan ``disetujui``. Hanya untuk penelaah manusia.

    ``human_confirmed`` harus ``True`` secara eksplisit; penyetuju dan tanggal wajib. Aturan
    harus berstatus ``usulan``, dan penanggung jawab (``owner``) harus sudah ditetapkan.
    """
    if human_confirmed is not True:
        raise PermissionError("persetujuan aturan hanya oleh manusia (human_confirmed=True)")
    if not str(approved_by).strip() or not approved_at:
        raise ValueError("penyetuju dan tanggal persetujuan wajib")
    new = deepcopy(catalog)
    rule = next((r for r in new["rules"] if r["rule_id"] == rule_id), None)
    if rule is None:
        raise KeyError(rule_id)
    if rule["approval"] != "usulan":
        raise ValueError(f"{rule_id} berstatus {rule['approval']}, bukan usulan")
    rule["approval"] = "disetujui"
    new["approvals"].append({"rule_id": rule_id, "approved_by": str(approved_by).strip(),
                             "approved_at": approved_at, "note": note})
    return validate_catalog(new, allow_synthetic=allow_synthetic)


def withdraw_rule(catalog, rule_id, *, allow_synthetic=False):
    """Tandai aturan ``ditarik`` (tidak dibaca mode apa pun). Catatan persetujuan lama dihapus."""
    new = deepcopy(catalog)
    rule = next((r for r in new["rules"] if r["rule_id"] == rule_id), None)
    if rule is None:
        raise KeyError(rule_id)
    rule["approval"] = "ditarik"
    new["approvals"] = [a for a in new["approvals"] if a["rule_id"] != rule_id]
    return validate_catalog(new, allow_synthetic=allow_synthetic)


def rules_for_mode(catalog, mode, on_date=None):
    """Aturan yang boleh dibaca mesin pada ``mode`` (``keputusan`` atau ``demo``).

    Mengembalikan ``{"mode", "rules", "illustrative", "rule_version", "reason_codes"}``.
    Mode keputusan tanpa aturan disetujui memberi daftar kosong dan kode ``ATURAN_BELUM_DISETUJUI``.
    """
    if mode not in MODES:
        raise ValueError(f"mode harus salah satu dari {MODES}")
    allowed = {"keputusan": ("disetujui",), "demo": ("usulan", "disetujui")}[mode]
    rules = [r for r in catalog["rules"] if r["approval"] in allowed and in_force(r, on_date)]
    reasons = [REASON_NO_APPROVED] if mode == "keputusan" and not rules else []
    return {"mode": mode, "rules": rules, "illustrative": mode == "demo",
            "rule_version": catalog["version"], "reason_codes": reasons}


def conflict_report(catalog, mode="demo"):
    """Laporan konflik untuk aturan yang terbaca pada ``mode`` (bawaan demo: usulan ikut diperiksa)."""
    rules = rules_for_mode(catalog, mode)["rules"]
    return {"mode": mode, "jumlah_aturan_diperiksa": len(rules),
            "konflik": detect_conflicts(rules), "indikator_tertahan": held_indicators(rules)}


def family_summary(catalog):
    """Per keluarga: jumlah aturan menurut status, sumber, halaman dan alasan kosong."""
    out = {}
    for family in FAMILIES:
        rules = [r for r in catalog["rules"] if r["family_id"] == family]
        by_status = {s: sum(1 for r in rules if r["approval"] == s) for s in APPROVALS}
        out[family] = {
            "jumlah_aturan": len(rules), "per_status": by_status,
            "sumber": sorted({r["reference"]["source_id"] for r in rules}),
            "halaman": sorted({(r["reference"]["source_id"], str(r["reference"]["page"])) for r in rules}),
            "alasan_kosong": catalog["families"][family]["alasan_kosong"] if not rules else None,
            "jenis_dokumen_dicari": catalog["families"][family]["jenis_dokumen_dicari"],
        }
    return out


def render_markdown(catalog):
    """Tabel ringkas per keluarga dan laporan konflik (untuk docs/evidence/ks-15.md)."""
    lines = ["| Keluarga | Aturan | usulan | disetujui | ditarik | Sumber | Halaman | Alasan kosong |",
             "|---|---|---|---|---|---|---|---|"]
    for family, row in family_summary(catalog).items():
        pages = "; ".join(f"{s} hlm {p}" for s, p in row["halaman"]) or "-"
        lines.append(f"| {family} | {row['jumlah_aturan']} | {row['per_status']['usulan']} | "
                     f"{row['per_status']['disetujui']} | {row['per_status']['ditarik']} | "
                     f"{', '.join(row['sumber']) or '-'} | {pages} | {row['alasan_kosong'] or '-'} |")
    report = conflict_report(catalog)
    lines += ["", f"Konflik pada aturan terbaca (mode demo): {len(report['konflik'])} dari "
                  f"{report['jumlah_aturan_diperiksa']} aturan diperiksa."]
    lines += [f"- {c['message']}" for c in report["konflik"]]
    return "\n".join(lines) + "\n"
