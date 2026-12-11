"""Tes kontrak v4 (hijau pada G0): skema, fixture, metrik, nilai bawaan, kode wilayah."""
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from kendal import contract_v4 as v4
from kendal.contract import CONTRACTS, read_json

FIXTURE_FILES = sorted(v4.FIXTURES.glob("f-*.json"))
API_FILES = sorted((v4.FIXTURES / "api").glob("*.json"))
PERSONAL_NAMES = {"nik", "email", "phone", "telepon", "nama_warga", "alamat_rumah", "no_hp", "ktp", "kk"}


def test_schemas_are_valid_draft_2020_12():
    for api in (False, True):
        Draft202012Validator.check_schema(v4._schema(api))


def test_api_schema_contains_every_entity():
    entities = set(v4._schema(False)["$defs"])
    assert entities <= set(v4._schema(True)["$defs"])


def test_twelve_families_defined():
    families = v4._schema(False)["$defs"]["Family"]["enum"]
    assert len(families) == 12 and len(set(families)) == 12


def test_every_handcalc_fixture_is_labeled_and_present():
    names = {path.stem for path in FIXTURE_FILES}
    assert names == {"f-acc", "f-acc-2", "f-alloc", "f-pref", "f-tol", "f-house", "f-flow", "f-sheet", "f-prio", "f-port"}
    for path in FIXTURE_FILES:
        data = read_json(path)
        assert data["label"] == "sintetis", path.name
        assert data["provenance"].startswith("dibuat_agen"), path.name


def test_api_examples_exist_for_every_route_group():
    assert len(API_FILES) == 24
    for path in API_FILES:
        assert isinstance(read_json(path), (dict, list)), path.name


def test_entity_fixtures_validate_against_schema():
    pref = read_json(v4.FIXTURES / "f-pref.json")
    tolerance = read_json(v4.FIXTURES / "f-tol.json")
    for case in tolerance["cases"]:
        tolerance_set = case["input"]["tolerance_set"]
        if tolerance_set is None:
            continue  # kasus "tanpa_tolerance_set": ketiadaan itu sendiri yang diuji
        errors = v4.schema_errors("ToleranceSet", tolerance_set)
        assert errors == {}, (case["case"], errors)
    for case in pref["cases"]:
        tolerance_set = case["input"].get("tolerance_set")
        if tolerance_set:
            assert v4.schema_errors("ToleranceSet", tolerance_set) == {}, case["case"]


def test_flow_expected_entries_validate_as_flow_ledger():
    flow = read_json(v4.FIXTURES / "f-flow.json")
    for name, case in flow["procurement_cases"].items():
        for entry in case["expected"]["flows"]:
            assert v4.schema_errors("FlowLedger", entry) == {}, (name, entry["flow_id"])


def test_metrics_catalog_is_nineteen_and_disjoint_from_older_catalogs():
    items = v4.metrics()
    ids = [item["metric_id"] for item in items]
    assert len(ids) == 19 and len(set(ids)) == 19
    for item in items:
        assert v4.schema_errors("MetricDefinition", item) == {}, item["metric_id"]
    older = set()
    for path, size in ((CONTRACTS / "metrics.json", 53), (CONTRACTS / "county" / "metrics.json", 24)):
        entries = read_json(path)
        assert len(entries) == size  # katalog v1 dan county tetap utuh
        older |= {entry["metric_id"] for entry in entries}
    assert not (set(ids) & older)


def test_defaults_never_invent_values():
    params = v4.defaults()["parameters"]
    assert params
    for item in params:
        if item["status"] == "missing_input":
            assert item["value"] is None and item["reason_code"] == "nilai_belum_ditetapkan_pemilik"
        else:
            assert item["status"] == "usulan" and item["source"] and item["value"] is not None, item["parameter_id"]
    for parameter in ("theta", "tau", "t_max", "tolerance"):
        matches = [p for p in params if p["parameter_id"].startswith(parameter)]
        assert matches and all(p["value"] is None for p in matches), parameter
    assert v4.default("theta_operational_vs_investment") is None
    with pytest.raises(KeyError):
        v4.default("tidak-ada")


def test_panel_gate_thresholds():
    gate = v4.panel_gate()
    text = json.dumps(gate)
    for needle in ("24", "30", "6"):
        assert needle in text


def test_admin_codes_come_from_big_atlas_index():
    assert len(v4.admin_codes()) == 286
    assert len(v4.district_codes()) == 20


def test_invalid_admin_code_is_rejected():
    assert v4.schema_errors("AdminCode", "bukan-kode")
    code = sorted(v4.admin_codes())[0]
    assert v4.schema_errors("AdminCode", code) == {}


def test_service_unit_capacity_null_requires_capacity_unknown():
    unit = {"unit_id": "u1", "facility_id": "f1", "kind": "kelas", "capacity": None}
    assert v4.schema_errors("ServiceUnit", unit)


def test_schema_has_no_personal_data_property_names():
    found = set()

    def walk(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if key == "properties" and isinstance(value, dict):
                    found.update(name.lower() for name in value)
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(v4._schema(True))
    assert not (found & PERSONAL_NAMES)


def test_fixture_admin_codes_are_valid():
    codes = v4.admin_codes()
    for path in FIXTURE_FILES + API_FILES:
        text = Path(path).read_text(encoding="utf-8")
        for token in ("admin_code",):
            if token not in text:
                continue
        data = read_json(path)

        def walk(node):
            if isinstance(node, dict):
                for key, value in node.items():
                    if key == "admin_code" and isinstance(value, str):
                        assert value in codes, (path.name, value)
                    walk(value)
            elif isinstance(node, list):
                for value in node:
                    walk(value)

        walk(data)


def test_stubs_return_missing_input_not_numbers():
    from kendal import validation  # KS-27 dimundurkan: tetap stub sampai diimplementasikan
    result = validation.run()
    assert result["metrics"] == [] and result["diagnostics"]["status"] == "missing_input"
