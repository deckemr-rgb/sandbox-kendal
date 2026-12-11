"""Akses kontrak Sandbox Kendal v4 (milik koordinator; modul fitur hanya memakai, tidak mengubah).

Berkas normatif: `contracts/kendal/v4/schema.json` (entitas), `contracts/kendal/v4/api/schema.json`
(entitas ditambah permintaan dan respons API), `metrics.json`, `defaults.json`, `ml-panel-gate.json`.
Fixture hitung tangan di `contracts/fixtures/kendal-v4/`. Kontrak v1/v2/v3 tidak disentuh:
`kendal.contract` tetap satu-satunya pintu untuk skema v1.

Nilai moneter dan desimal adalah string desimal tanpa eksponen (konvensi v1). Fixture hitung tangan
boleh memakai pecahan eksak "a/b" (lihat `fraction`) dan menyatakan toleransinya sendiri.
"""
from fractions import Fraction
from functools import lru_cache

from jsonschema import Draft202012Validator, FormatChecker

from .contract import CONTRACTS, read_json

V4 = CONTRACTS / "kendal" / "v4"
FIXTURES = CONTRACTS / "fixtures" / "kendal-v4"


@lru_cache
def _schema(api):
    return read_json(V4 / ("api/schema.json" if api else "schema.json"))


@lru_cache
def validator(name, api=False):
    return Draft202012Validator(dict(_schema(api), **{"$ref": f"#/$defs/{name}"}), format_checker=FormatChecker())


def schema_errors(name, value, api=False):
    """Peta path -> pesan untuk semua pelanggaran; kosong bila sah."""
    return {".".join(str(key) for key in error.absolute_path) or "$": error.message
            for error in validator(name, api).iter_errors(value)}


def validate(name, value, api=False):
    errors = schema_errors(name, value, api)
    if errors:
        raise ValueError(f"{name} tidak sesuai kontrak v4: {errors}")


def fixture(name):
    """Baca contracts/fixtures/kendal-v4/<name>.json (atau api/<nama> dengan garis miring)."""
    return read_json(FIXTURES / f"{name}.json")


def metrics():
    return read_json(V4 / "metrics.json")


def defaults():
    return read_json(V4 / "defaults.json")


def default(parameter_id):
    """Nilai bawaan atau None bila berstatus missing_input. Tidak pernah mengarang nilai."""
    for item in defaults()["parameters"]:
        if item["parameter_id"] == parameter_id:
            return item["value"]
    raise KeyError(parameter_id)


def panel_gate():
    return read_json(V4 / "ml-panel-gate.json")


@lru_cache
def admin_codes():
    """286 kode desa/kelurahan Kendal dari indeks geografi (BIG-Atlas, kendal-big-atlas-2026-12-03)."""
    index = read_json(CONTRACTS / "county" / "geography-index.json")
    return frozenset(item["id"] for item in index["desa"])


@lru_cache
def district_codes():
    index = read_json(CONTRACTS / "county" / "geography-index.json")
    return frozenset(item["id"] for item in index["kecamatan"])


def fraction(text):
    """Pecahan eksak dari "2/5", "0.4" atau bilangan bulat, untuk pembandingan fixture tanpa galat float."""
    return Fraction(str(text))


def not_implemented(entry):
    """Hasil stub yang sah: missing_input dengan kode alasan. Bukan angka, jadi tes hitung tangan tetap merah.

    Pemilik task mengganti stub dengan implementasi; helper ini hanya dipakai KS-00 sampai modul masuk.
    """
    from .contract import module_result
    return module_result((), {"status": "missing_input", "reason_codes": ["BELUM_DIIMPLEMENTASIKAN"], "entry": entry}, ())
