"""Tes perbaikan review KS-31: sel kecil, CSV, klaim atomik, realisasi, hash, HTML, recover_all, trigger, PII."""

from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import datetime, timedelta
import json
import re
import sqlite3
from types import SimpleNamespace

import pytest

from kendal import contract_v4
from service import facility_api
from service.diagnosis_api import process_diagnosis
from service.facility_api import process_collection, recover_all
from service.store import ApiError
from service.v4_schema import scan_personal, suppress_public, suppress_small
from service.v4_store import V4Store, WIB
from test_kendal_v4_ks31_api import H, P, build_app, fx, registry_json, seed

pytestmark = pytest.mark.filterwarnings("ignore::DeprecationWarning")


def make_env(tmp_path, monkeypatch, name="a", license_="ODbL-1.0", title="OpenStreetMap"):
    data = tmp_path / f"data-{name}"
    snap = registry_json()
    for source in snap["sumber"].values():
        source["license"], source["title"] = license_, title
    folder = data / "standar" / "fasilitas-uji"
    folder.mkdir(parents=True)
    (folder / "fasilitas.json").write_text(json.dumps(snap), encoding="utf-8")
    monkeypatch.setenv("SANDBOX_DATA_DIR", str(data))
    root = tmp_path / f"rt-{name}"
    root.mkdir()
    return SimpleNamespace(root=root, client=build_app(root), store=V4Store(root).initialize())


def small_sheet(env, households=3, authority=None, run="run-kecil", snapshot="fasilitas-uji", decision=None):
    seed(env)
    option = deepcopy(fx("decision-sheets-post.json")["response"]["options"][1])
    option["alt_id"] = "alt-kecil"
    option["affected"]["households"] = households
    env.store.append("run", run, {"snapshot_id": snapshot, "rule_version": "aturan-sintetis-1",
                                  "authority": authority})
    env.store.append("diagnosis", run, {"job_status": "done", "request": {}, "result": {
        "options": [option], "policy_version": "policy-sintetis-1", "snapshot_id": snapshot, "rule_version": "r"}})
    req = dict(fx("decision-sheets-post.json")["request"], run_id=run)
    if decision:
        req["requested_decision"] = decision
    response = env.client.post(f"{P}/decision-sheets", json=req, headers=H("perencana"))
    assert response.status_code == 201, response.text
    return response.json()


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from strings(v)
    elif isinstance(value, list):
        for v in value:
            yield from strings(v)


# 1. sel kecil pada GET
def test_rev_get_sheet_public_equals_suppressed_package(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    sheet = small_sheet(env)
    sid = sheet["sheet_id"]
    public = env.client.get(f"{P}/decision-sheets/{sid}").json()
    exported = env.client.get(f"{P}/decision-sheets/{sid}/export/json", params={"raw": "true"}).json()["sheet"]
    assert public == exported and public["options"][0]["affected"]["households"] is None
    by_revision = env.client.get(f"{P}/decision-sheets/{sid}", params={"revision": 1}).json()
    assert by_revision == exported
    internal = env.client.get(f"{P}/decision-sheets/{sid}", headers=H("perencana")).json()
    assert internal["options"][0]["affected"]["households"] == 3


def test_rev_public_strings_never_contain_small_counts(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    sid = small_sheet(env)["sheet_id"]
    public = env.client.get(f"{P}/decision-sheets/{sid}").json()
    package = env.client.get(f"{P}/decision-sheets/{sid}/export/json", params={"raw": "true"}).json()
    csv_text = env.client.get(f"{P}/decision-sheets/{sid}/export/csv").text
    html = env.client.get(f"{P}/decision-sheets/{sid}/export/html", params={"raw": "true"}).text
    pattern = re.compile(r'terdampak[^<\n;"]*?(?<![\d-])[1-4](?![\d-])')
    for text in [*strings(public), *strings(package), csv_text, html]:
        assert not pattern.search(text), text
    assert any("disamarkan" in s for s in strings(public)) or not any("terdampak" in s for s in strings(public))


def test_rev_get_diagnosis_public_suppressed(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    option = deepcopy(fx("decision-sheets-post.json")["response"]["options"][1])
    option["affected"]["households"] = 2
    env.store.append("diagnosis", "diag-kecil", {"job_status": "done", "request": {}, "result": {
        "diagnosis_id": "diag-kecil", "options": [option]}})
    public = env.client.get(f"{P}/diagnoses/diag-kecil").json()
    assert public["options"][0]["affected"]["households"] is None
    assert env.client.get(f"{P}/diagnoses/diag-kecil", headers=H("analis")).json()["options"][0][
        "affected"]["households"] == 2


def test_rev_suppress_small_types_and_complementary():
    for raw in (4.0, "3", 3, "2.0"):
        assert suppress_small({"households": raw})["households"] is None
    assert suppress_small({"households": 5.0})["households"] == 5.0
    assert suppress_small({"households": 4.5})["households"] == 4.5
    out = suppress_small({"total_households": 20, "tenants": 3, "owners": 7, "businesses": 10})
    assert out["tenants"] is None and out["owners"] is None and out["businesses"] == 10
    assert out["suppressed_cells"] == ["owners", "tenants"]
    assert suppress_small({"tenants": 3, "owners": 7})["owners"] == 7  # tanpa total: tidak dapat dihitung ulang
    text = suppress_public(["keluarga terdampak pada alt-x: 3 (agregat per 2026-12-11)",
                            "keluarga terdampak pada alt-x: 18 (agregat per 2026-12-11)"])
    assert "<disamarkan>" in text[0] and ": 18 (" in text[1]


# 2. injeksi rumus CSV
def test_rev_csv_formula_injection(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    sid = small_sheet(env, authority="=1+1", decision="@SUM(A1)")["sheet_id"]
    text = env.client.get(f"{P}/decision-sheets/{sid}/export/csv", headers=H("perencana")).text
    rows = [line for line in text.lstrip("\ufeff").splitlines()]
    assert any(l.startswith("authority,'=1+1") for l in rows)
    assert any("requested_decision,'@SUM" in l for l in rows)
    for line in rows:
        for cell in next(__import__("csv").reader([line])):
            assert cell[:1] not in ("=", "+", "-", "@", "\t", "\r"), line
    from service.decision_api import _cell
    assert [_cell(v) for v in ("\tx", "\rx", "+1", "-1", "ok", 5)] == ["'\tx", "'\rx", "'+1", "'-1", "ok", 5]


# 3. klaim atomik
def test_rev_polling_running_collection_does_not_rerun(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    calls = []

    def collector(group, period=None):
        calls.append(group)
        return {"status": "succeeded", "manifest": {"files": 0}, "gaps": []}

    env.store.append("collection", "k1", {"group": "fasilitas", "period": None, "status": "running",
                                          "job_status": "running", "manifest": None, "gaps": [],
                                          "claimed_at": datetime.now(WIB).isoformat()})
    client = build_app(env.root, collector)
    for _ in range(4):
        assert client.get(f"{P}/collections/k1").json()["status"] == "running"
    assert calls == []
    old = (datetime.now(WIB) - timedelta(seconds=999)).isoformat()
    env.store.append("collection", "k2", {"group": "fasilitas", "period": None, "status": "running",
                                          "job_status": "running", "manifest": None, "gaps": [], "claimed_at": old})
    for _ in range(4):
        client.get(f"{P}/collections/k2")
    assert calls == ["fasilitas"]


def test_rev_concurrent_claims_run_exactly_once(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    calls = []

    def collector(group, period=None):
        calls.append(1)
        return {"status": "succeeded", "manifest": {"files": 0}, "gaps": []}

    env.store.append("collection", "k3", {"group": "fasilitas", "period": None, "status": "queued",
                                          "job_status": "queued", "manifest": None, "gaps": []})
    stores = [V4Store(env.root) for _ in range(6)]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda s: process_collection(s, "k3", collector), stores))
    assert len(calls) == 1
    body = fx("diagnoses-post.json")["request"]
    core = {k: v for k, v in body.items() if k != "idempotency_key"}
    env.store.append("diagnosis", "d3", {"request": core, "job_status": "queued", "result": None})
    seen = []
    import service.diagnosis_api as dx
    original = dx.compute_diagnosis
    monkeypatch.setattr(dx, "compute_diagnosis", lambda run_id, request: seen.append(1) or original(run_id, request))
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda s: process_diagnosis(s, "d3"), stores))
    assert len(seen) == 1
    for _ in range(4):
        assert env.client.get(f"{P}/diagnoses/d3").status_code == 200
    assert len(seen) == 1


def test_rev_collector_exception_marks_failed(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    env.store.append("collection", "k4", {"group": "fasilitas", "period": None, "status": "queued",
                                          "job_status": "queued", "manifest": None, "gaps": []})

    def boom(group, period=None):
        raise RuntimeError("x")

    row = process_collection(env.store, "k4", boom)
    assert row["payload"]["status"] == "failed" and row["payload"]["gaps"][0]["status"] == "gagal"


# 4. realisasi
@pytest.mark.parametrize("field,value", [
    ("target", "NaN"), ("target", "sNaN"), ("target", "Infinity"), ("target", "-Infinity"), ("target", "1e400"),
    ("target", "1E5"), ("target", "1_000"), ("target", " 5"), ("target", "5 "), ("target", "1" * 31),
    ("target", "1" * 16), ("target", 1.5), ("target", True), ("target", None), ("target", ["1"]),
    ("realized", "NaN"), ("realized", {"a": 1}), ("realized", "0x10"), ("realized", "١٢٣"),
    ("unit", "x" * 33), ("unit", 5), ("unit", "a\nb"), ("unit", ""), ("recorded_at", 5), ("recorded_at", "kemarin"),
    ("recorded_at", "2026-12-11" + "0" * 40), ("metric_id", ["x"]), ("sheet_id", 7)])
def test_rev_realization_rejects_bad_numbers(tmp_path, monkeypatch, field, value):
    env = make_env(tmp_path, monkeypatch)
    sid = small_sheet(env, households=9)["sheet_id"]
    body = {"sheet_id": sid, "metric_id": "additional_people_served", "target": "280", "unit": "warga",
            "realized": "250"}
    body[field] = value
    response = env.client.post(f"{P}/realizations", json=body, headers=H("analis"))
    assert response.status_code == 422, response.text
    assert field in response.json()["fields"] and response.json()["code"] == "invalid_input"


def test_rev_realization_valid_and_non_object(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    sid = small_sheet(env, households=9)["sheet_id"]
    body = {"sheet_id": sid, "metric_id": "additional_people_served", "target": "-12.5", "unit": "warga",
            "realized": 250, "recorded_at": "2026-12-11T10:00:00+07:00"}
    ok = env.client.post(f"{P}/realizations", json=body, headers=H("analis"))
    assert ok.status_code == 201 and ok.json()["comparison"]["difference"] == "262.5"
    assert env.client.post(f"{P}/realizations", json=[1], headers=H("analis")).status_code == 422


# 5. hash dua runtime
def test_rev_package_hash_equal_across_runtimes(tmp_path, monkeypatch):
    hashes = []
    for name in ("a", "b"):
        env = make_env(tmp_path, monkeypatch, name)
        sid = small_sheet(env)["sheet_id"]
        package = env.client.get(f"{P}/decision-sheets/{sid}/export/json", params={"raw": "true"}).json()
        hashes.append((sid, package["package_hash"]))
        assert "generated_at" in package
    assert hashes[0] == hashes[1]


# 6. HTML cetak dan lineage (K15)
def test_rev_html_has_all_sections_and_lineage(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    sid = small_sheet(env, authority="Bappeda uji")["sheet_id"]
    html = env.client.get(f"{P}/decision-sheets/{sid}/export/html", params={"raw": "true"}).text
    for part in ("Tanggal data: 2026-12-11", "snapshot: fasilitas-uji", "status_basis", "affected_parties",
                 "reversal_evidence", "follow_ups", "Bappeda uji", "alt-kecil", "blockers",
                 "Sumber data", "OpenStreetMap contributors", "Bappeda (sintetis)"):
        assert part in html, part
    package = env.client.get(f"{P}/decision-sheets/{sid}/export/json", params={"raw": "true"}).json()
    assert package["sources"] and package["sources"][0]["license"] == "ODbL-1.0"
    assert package["data_version"]["snapshot_id"] == "fasilitas-uji"


def test_rev_attribution_follows_actual_licenses(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch, "c", license_="CC-BY-4.0", title="Daftar resmi uji")
    sid = small_sheet(env)["sheet_id"]
    package = env.client.get(f"{P}/decision-sheets/{sid}/export/json", params={"raw": "true"}).json()
    assert package["attribution"] == ["Daftar resmi uji - lisensi CC-BY-4.0"]
    unclear = make_env(tmp_path, monkeypatch, "d", license_="tidak_jelas")
    sid = small_sheet(unclear)["sheet_id"]
    package = unclear.client.get(f"{P}/decision-sheets/{sid}/export/json", params={"raw": "true"}).json()
    assert package["sources"] == [] and package["attribution"] == [] and package["sources_reason"]


# 7. recover_all
def test_rev_recover_all(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    body = fx("diagnoses-post.json")["request"]
    core = {k: v for k, v in body.items() if k != "idempotency_key"}
    env.store.append("diagnosis", "d9", {"request": core, "job_status": "running", "result": None,
                                         "claimed_at": datetime.now(WIB).isoformat()})
    env.store.append("collection", "k9", {"group": "fasilitas", "period": None, "status": "queued",
                                          "job_status": "queued", "manifest": None, "gaps": []})
    counts = recover_all(env.root, collector=lambda g, p=None: {"status": "succeeded", "manifest": None, "gaps": []})
    assert counts == {"collections": 1, "diagnoses": 1}
    assert env.store.latest("diagnosis", "d9")["payload"]["job_status"] == "done"
    assert recover_all(env.root) == {"collections": 0, "diagnoses": 0}


# 8. trigger REPLACE
def test_rev_insert_or_replace_rejected(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    env.store.append("model_card", "r1", {"a": 1})
    db = sqlite3.connect(env.store.path)
    with pytest.raises(sqlite3.DatabaseError):
        db.execute("INSERT OR REPLACE INTO records(kind,key,revision,request_hash,payload,at) "
                   "VALUES('model_card','r1',1,NULL,'{}','x')")
    db.close()
    assert env.store.latest("model_card", "r1")["payload"] == {"a": 1}


# 9. PII
@pytest.mark.parametrize("text", ["NIK 3324 0101 0101 0001", "nik 3324.0101.0101.0001", "3324-0101-0101-0001",
                                  "telp 0812 3456 7890", "telp 0812-3456-7890", "+62 812 3456 7890",
                                  "wa 0812.3456.7890", "a@b.com"])
def test_rev_pii_detected_with_separators(text):
    with pytest.raises(ApiError) as error:
        scan_personal(text, "text")
    assert error.value.status == 422 and "text" in error.value.body["fields"]


def test_rev_pii_scanner_limits_and_clean_text():
    scan_personal("Jalan rusak di RT 3 sejak 2026-12-11", "text")
    scan_personal("a at b dot com", "text")  # batas terdokumentasi: tidak terdeteksi


# versi tapak: batas kunci
def test_rev_versions_body_limits(tmp_path, monkeypatch):
    env = make_env(tmp_path, monkeypatch)
    many = {"version_id": "v1", **{f"k{i}": i for i in range(250)}}
    r = env.client.post(f"{P}/runs/r/versions", json=many, headers=H("analis"))
    assert r.status_code == 422 and "$" in r.json()["fields"]
    deep = {"version_id": "v2", "a": {"b": {"c": {"d": {"e": {"f": {"g": 1}}}}}}}
    assert env.client.post(f"{P}/runs/r/versions", json=deep, headers=H("analis")).status_code == 422
    ok = {"version_id": "v3", "network_time_min": 5}
    assert env.client.post(f"{P}/runs/r/versions", json=ok, headers=H("analis")).status_code == 201
