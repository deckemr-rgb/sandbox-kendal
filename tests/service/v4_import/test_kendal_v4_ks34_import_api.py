"""KS-34: endpoint impor/konfirmasi proposal terhadap fixture API dan dokumen SINTETIS."""
import base64
import json
import sqlite3

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
import pytest

from kendal import contract_v4
from kendal.intake.readers import DOCX, JSON_FORM, MAX_FILE_BYTES, PDF
from kendal.intake.synthetic import LABEL, build_docx, build_pdf
from service.app import _json_body
from service.proposal_import_api import DB_NAME, MAX_BODY, proposal_import_router
from service.store import ApiError

PREFIXES = ("/v4/kendal", "/api/v4/kendal")


def make_client(tmp_path, **options):
    app = FastAPI()

    @app.exception_handler(ApiError)
    async def api_error(_request, error):
        return JSONResponse(error.body, status_code=error.status)

    for prefix in PREFIXES:
        app.include_router(proposal_import_router(_json_body, root=tmp_path, prefix=prefix, **options))
    return TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 34343))


def pdf14():
    filler = [[LABEL, f"Halaman {n} (sintetis)"] for n in range(1, 14)]
    return build_pdf(filler + [[LABEL, "Belanja konstruksi | Rp12,0 miliar (sintetis)",
                                "Kapasitas | sekitar 5 (belum pasti)", "Kecamatan : Kendal"]])


def upload(client, data, content_type=PDF, filename="proposal-sintetis.pdf", prefix=PREFIXES[0], **extra):
    body = {"filename": filename, "content_type": content_type, "size_bytes": len(data),
            "use_language_model": False, "content_base64": base64.b64encode(data).decode(), **extra}
    return client.post(f"{prefix}/proposals/import", json=body)


def test_import_matches_fixture_shape_and_both_prefixes(tmp_path):
    client = make_client(tmp_path)
    fixture = contract_v4.fixture("api/proposals-import")
    for prefix in PREFIXES:
        reply = upload(client, pdf14(), prefix=prefix)
        assert reply.status_code == fixture["http_status"] == 201
        body = reply.json()
        contract_v4.validate(fixture["response_schema"], body, api=True)
        cost = body["fields"][0]
        expected = fixture["response"]["fields"][0]
        assert {k: cost[k] for k in expected if k != "confidence"} == {k: expected[k] for k in expected
                                                                     if k != "confidence"}
        assert body["fields"][1]["field"] == "kapasitas" and body["fields"][1]["value"] is None
        assert body["unconfirmed"] == ["kapasitas"]
        assert reply.headers["cache-control"] == "no-store"
    assert upload(client, pdf14()).json() == reply.json()  # idempotent


def test_confirm_matches_fixture_and_only_confirmed_enter_draft(tmp_path):
    client = make_client(tmp_path)
    imported = upload(client, pdf14()).json()
    fixture = contract_v4.fixture("api/proposals-confirm")
    request = dict(fixture["request"], import_id=imported["import_id"])
    contract_v4.validate(fixture["request_schema"], request, api=True)
    reply = client.post(f"{PREFIXES[0]}/proposals/confirm", json=request)
    assert reply.status_code == fixture["http_status"] == 200
    contract_v4.validate(fixture["response_schema"], reply.json(), api=True)
    assert reply.json()["rejected"] == fixture["response"]["rejected"] == []
    assert reply.json()["draft_ref"].startswith("draf-")
    again = client.post(f"{PREFIXES[1]}/proposals/{imported['import_id']}/confirm", json=request)
    assert again.status_code == 200 and again.json() == reply.json()  # idempotent
    with sqlite3.connect(tmp_path / DB_NAME) as db:
        draft = json.loads(db.execute("SELECT draft FROM drafts").fetchone()[0])
    assert list(draft["fields"]) == ["belanja_konstruksi"]
    assert draft["fields"]["belanja_konstruksi"]["page"] == 14


def test_confirm_unmentioned_field_is_422_with_field_name(tmp_path):
    client = make_client(tmp_path)
    imported = upload(client, pdf14()).json()
    reply = client.post(f"{PREFIXES[0]}/proposals/confirm", json={
        "import_id": imported["import_id"],
        "confirmed": [{"field": "luas_lahan", "value": "3", "unit": "ha"}]})
    assert reply.status_code == 422
    contract_v4.validate("ErrorEnvelope", reply.json(), api=True)
    assert reply.json()["code"] == "invalid_input" and "luas_lahan" in reply.json()["fields"]


def test_confirm_missing_unit_and_bad_values_are_422_atomic(tmp_path):
    client = make_client(tmp_path)
    imported = upload(client, pdf14()).json()
    reply = client.post(f"{PREFIXES[0]}/proposals/confirm", json={
        "import_id": imported["import_id"],
        "confirmed": [{"field": "belanja_konstruksi", "value": "12000000000", "unit": "IDR"},
                      {"field": "kapasitas", "value": "5", "unit": None}]})
    assert reply.status_code == 422 and reply.json()["fields"] == {"kapasitas.unit": "satuan wajib"}
    assert not (tmp_path / DB_NAME).exists() or sqlite3.connect(tmp_path / DB_NAME).execute(
        "SELECT COUNT(*) FROM drafts").fetchone()[0] == 0


def test_confirm_errors_unknown_import_path_mismatch_empty_and_schema(tmp_path):
    client = make_client(tmp_path)
    imported = upload(client, pdf14()).json()
    item = {"field": "belanja_konstruksi", "value": "1", "unit": "IDR"}
    assert client.post(f"{PREFIXES[0]}/proposals/confirm",
                       json={"import_id": "impor-tidak-ada", "confirmed": [item]}).status_code == 404
    mismatch = client.post(f"{PREFIXES[0]}/proposals/impor-lain/confirm",
                           json={"import_id": imported["import_id"], "confirmed": [item]})
    assert mismatch.status_code == 422 and "import_id" in mismatch.json()["fields"]
    empty = client.post(f"{PREFIXES[0]}/proposals/confirm", json={"import_id": imported["import_id"], "confirmed": []})
    assert empty.status_code == 422 and "confirmed" in empty.json()["fields"]
    bad = client.post(f"{PREFIXES[0]}/proposals/confirm", json={"import_id": imported["import_id"], "confirmed": [],
                                                              "ekstra": 1})
    assert bad.status_code == 422


def test_confirm_rejects_pii_project_name_with_rejected_entry(tmp_path):
    client = make_client(tmp_path)
    imported = upload(client, build_docx(["Nama proyek: Dermaga uji (sintetis)", "Kapasitas: 3 ton"]), DOCX,
                      "a.docx").json()
    reply = client.post(f"{PREFIXES[0]}/proposals/confirm", json={
        "import_id": imported["import_id"],
        "confirmed": [{"field": "nama_proyek", "value": "Hubungi 081234567890", "unit": None},
                      {"field": "kapasitas", "value": "3", "unit": "ton"}]})
    assert reply.status_code == 200
    assert reply.json()["rejected"] == [{"field": "nama_proyek", "reason": "data_pribadi_ditolak"}]
    with sqlite3.connect(tmp_path / DB_NAME) as db:
        assert "081234567890" not in db.execute("SELECT draft FROM drafts").fetchone()[0]


def test_corrupt_wrong_type_and_empty_files_are_422(tmp_path):
    client = make_client(tmp_path)
    for data, content_type, field in ((b"%PDF-1.4 rusak", PDF, "content_base64"), (b"hello", PDF, "content_type"),
                                      (b"PK\x03\x04zzz", DOCX, "content_base64"), (b"{bad", JSON_FORM, "content_base64")):
        reply = upload(client, data, content_type)
        assert reply.status_code == 422, reply.text
        contract_v4.validate("ErrorEnvelope", reply.json(), api=True)
        assert reply.json()["code"] == "invalid_input" and field in reply.json()["fields"]


def test_request_validation_errors(tmp_path):
    client = make_client(tmp_path)
    data = pdf14()
    base = {"filename": "a.pdf", "content_type": PDF, "size_bytes": len(data), "use_language_model": False}
    url = f"{PREFIXES[0]}/proposals/import"
    cases = [
        ({**base}, "content_base64"),
        ({**base, "content_base64": "###"}, "content_base64"),
        ({**base, "content_base64": base64.b64encode(data).decode(), "size_bytes": len(data) + 1}, "size_bytes"),
        ({**base, "content_base64": "QQ==", "content_type": "text/plain"}, "content_type"),
        ({**base, "content_base64": "QQ==", "extra": 1}, "extra"),
    ]
    for body, field in cases:
        reply = client.post(url, json=body)
        assert reply.status_code == 422 and field in reply.json()["fields"], (body.keys(), reply.text)
    assert client.post(url, content=b"x", headers={"content-type": "text/plain"}).status_code == 415
    assert client.post(url, content=b"{bad", headers={"content-type": "application/json"}).status_code == 400


def test_oversized_upload_is_413(tmp_path):
    client = make_client(tmp_path)
    huge = base64.b64encode(b"%PDF-" + b"0" * MAX_FILE_BYTES).decode()
    declared = client.post(f"{PREFIXES[0]}/proposals/import", json={
        "filename": "besar.pdf", "content_type": PDF, "size_bytes": MAX_FILE_BYTES + 5,
        "use_language_model": False, "content_base64": huge})
    assert declared.status_code == 413 and declared.json()["code"] == "payload_too_large"
    over_body = client.post(f"{PREFIXES[0]}/proposals/import", content=b'{"x":"' + b"a" * (MAX_BODY + 10) + b'"}',
                            headers={"content-type": "application/json"})
    assert over_body.status_code == 413


def test_non_loopback_client_is_refused(tmp_path):
    app = make_client(tmp_path).app
    remote = TestClient(app, base_url="http://127.0.0.1", client=("203.0.113.9", 1))
    assert upload(remote, pdf14()).status_code == 403


def test_pii_never_reaches_storage_or_response(tmp_path):
    client = make_client(tmp_path)
    data = build_docx(["Belanja konstruksi: Rp 2 miliar (hubungi 081234567890, a@b.id)", "Catatan: 3324010101010001"])
    reply = upload(client, data, DOCX, filename="kontak-081234567890.docx")
    assert reply.status_code == 201
    stored = sqlite3.connect(tmp_path / DB_NAME).execute("SELECT record FROM imports").fetchone()[0]
    for text in (reply.text, stored):
        assert "081234567890" not in text and "a@b.id" not in text and "3324010101010001" not in text
    assert "[DISEMBUNYIKAN]" in stored


def test_store_is_append_only_and_separate_file(tmp_path):
    client = make_client(tmp_path)
    upload(client, pdf14())
    with sqlite3.connect(tmp_path / DB_NAME) as db:
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            db.execute("DELETE FROM imports")
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            db.execute("UPDATE imports SET record = '{}'")


def test_language_model_not_called_even_when_requested(tmp_path):
    calls = []
    client = make_client(tmp_path, language_model_fn=lambda lines, empty: calls.append(1) or [])
    reply = upload(client, build_docx(["Kapasitas: kira-kira 7 TEU"]), DOCX, "a.docx", use_language_model=True)
    assert reply.status_code == 201 and calls == []
    assert reply.json()["fields"][0]["value"] is None


def test_json_form_import_end_to_end(tmp_path):
    client = make_client(tmp_path)
    form = json.dumps({"belanja_konstruksi": "Rp 2 miliar", "kapasitas": {"nilai": "300", "satuan": "ton"}}).encode()
    reply = upload(client, form, JSON_FORM, "form.json")
    assert reply.status_code == 201 and reply.json()["unconfirmed"] == []
