import copy

import pytest

from kendal.theory import FAMILIES, rule_problems, validate_rule
from test_kendal_v4_ks15_support import SYNTH_SOURCE, rule

SOURCES = {SYNTH_SOURCE["source_id"]: SYNTH_SOURCE}


def test_aturan_sah_lolos():
    assert validate_rule(rule(), SOURCES)["rule_id"] == "uji-1"


def test_tanpa_rujukan_ditolak():
    broken = rule()
    del broken["reference"]
    with pytest.raises(ValueError, match="reference"):
        validate_rule(broken, SOURCES)


@pytest.mark.parametrize("reference", [
    {"source_id": "sintetis-dokumen-uji"},
    {"page": 3},
    {"source_id": "", "page": 3},
])
def test_rujukan_tanpa_sumber_atau_halaman_ditolak(reference):
    assert rule_problems(rule(reference=reference), SOURCES)


@pytest.mark.parametrize("page", [0, -1, "", "   ", True, None])
def test_halaman_tidak_nyata_ditolak(page):
    assert rule_problems(rule(reference={"source_id": "sintetis-dokumen-uji", "page": page}), SOURCES)


def test_halaman_melampaui_jumlah_halaman_sumber_ditolak():
    problems = rule_problems(rule(reference={"source_id": "sintetis-dokumen-uji", "page": 11}), SOURCES)
    assert any("melampaui 10" in p for p in problems)
    assert not rule_problems(rule(reference={"source_id": "sintetis-dokumen-uji", "page": 10}), SOURCES)


def test_sumber_tidak_terdaftar_ditolak():
    problems = rule_problems(rule(reference={"source_id": "tidak-ada", "page": 1}), SOURCES)
    assert any("tidak terdaftar" in p for p in problems)


def test_halaman_teks_diterima_untuk_lampiran():
    assert not rule_problems(rule(reference={"source_id": "sintetis-dokumen-uji", "page": "Lampiran II hlm 5"}), SOURCES)


@pytest.mark.parametrize("field,value", [
    ("family_id", "bukan_keluarga"), ("kind", "wajib"), ("approval", "setuju"), ("valid_from", "kemarin"),
    ("value", True), ("value", float("inf")), ("value", " "), ("owner", ""), ("unit", ""),
])
def test_field_tidak_sah_ditolak(field, value):
    assert rule_problems(rule(**{field: value}), SOURCES)


def test_rentang_tanggal_terbalik_ditolak():
    assert any("valid_to" in p for p in rule_problems(rule(valid_from="2024-01-01", valid_to="2023-01-01"), SOURCES))


def test_field_tambahan_ditolak_oleh_skema_beku():
    assert rule_problems(dict(rule(), approved_by="seseorang"), SOURCES)


def test_dua_belas_keluarga_sesuai_kontrak():
    from kendal.contract_v4 import _schema
    assert tuple(_schema(False)["$defs"]["Family"]["enum"]) == FAMILIES and len(FAMILIES) == 12


def test_validasi_tidak_mengubah_masukan():
    original = rule()
    snapshot = copy.deepcopy(original)
    validate_rule(original, SOURCES)
    assert original == snapshot
