"""Pembantu tes teori KS-15 (tanpa tes). Aturan di sini SINTETIS: nilai dan rujukan hanya untuk uji
mekanisme dan tidak boleh dibaca sebagai standar nyata."""
from copy import deepcopy

from kendal.theory import empty_catalog

SYNTH_SOURCE = {"source_id": "sintetis-dokumen-uji", "title": "Dokumen sintetis uji (bukan regulasi)",
                "publisher": "uji", "source_uri": "https://dokumen.example.invalid/uji.pdf",
                "sha256": "0" * 64, "page_count": 10, "evidence_class": "synthetic",
                "accessed_date": "2026-12-11"}
REAL_LOOKING_SOURCE = dict(SYNTH_SOURCE, source_id="dokumen-nyata-uji", evidence_class="observation")


def rule(rule_id="uji-1", **over):
    base = {
        "rule_id": rule_id, "family_id": "pendidikan", "level": "SD uji", "concept": "konsep sintetis",
        "reference": {"source_id": "sintetis-dokumen-uji", "page": 3}, "variable": "jarak_maks_uji",
        "unit": "km", "region_scope": "Wilayah Uji", "valid_from": "2020-01-01", "valid_to": None,
        "kind": "hard", "value": 3, "owner": "penelaah_uji", "version": "v1", "approval": "usulan",
    }
    base.update(deepcopy(over))
    return base


def synthetic_catalog(*rules, approvals=()):
    notes = {f: ("kosong uji", ["uji"]) for f in
             ("pendidikan", "kesehatan", "pasar_rakyat", "pemerintahan", "pelayanan_sosial", "budaya",
              "olahraga", "keselamatan", "kebencanaan", "transportasi", "utilitas", "rth")}
    catalog = empty_catalog("katalog-uji", notes)
    catalog["sources"].append(deepcopy(SYNTH_SOURCE))
    catalog["rules"].extend(deepcopy(list(rules)))
    catalog["approvals"].extend(deepcopy(list(approvals)))
    return catalog
