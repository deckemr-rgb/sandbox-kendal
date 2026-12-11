"""KS-34: parser deterministik impor proposal, terhadap dokumen SINTETIS yang dibangkitkan dalam tes."""
import io
import json
import zipfile

import pytest

from kendal import contract_v4
from kendal.intake import ExtractionError, ReadError, confirm, extract, extract_lines, language_model, run
from kendal.intake.readers import DOCX, JSON_FORM, MAX_FILE_BYTES, PDF, read_bytes
from kendal.intake.synthetic import LABEL, PAGEBREAK, build_docx, build_pdf


def by_field(response):
    return {entry["field"]: entry for entry in response["fields"]}


def synthetic_pdf():
    filler = [[LABEL, f"Halaman {n} (sintetis)"] for n in range(1, 14)]
    page14 = [LABEL, "Tabel anggaran (sintetis)", "Komponen | Nilai",
              "Belanja konstruksi | Rp12,0 miliar (sintetis)",
              "Kapasitas | sekitar 5 (belum pasti)",
              "Kecamatan : Kendal", "Koordinat: -6,9 ; 110,2",
              "Mulai konstruksi: 1 Januari 2027", "Selesai konstruksi: 31 Desember 2027",
              "Mulai operasi: 1 Maret 2028"]
    return build_pdf(filler + [page14])


def test_pdf_fixture_shape_page_quote_and_unfilled_capacity():
    response, internal = extract(synthetic_pdf(), PDF, "x.pdf")
    contract_v4.validate("ProposalImportResponse", response, api=True)
    fields = by_field(response)
    cost = fields["belanja_konstruksi"]
    fixture = contract_v4.fixture("api/proposals-import")["response"]["fields"][0]
    assert {key: cost[key] for key in ("field", "value", "unit", "page", "quote", "needs_confirmation",
                                       "reason_codes")} == {key: fixture[key] for key in (
        "field", "value", "unit", "page", "quote", "needs_confirmation", "reason_codes")}
    assert cost["confidence"] >= 0.8
    capacity = fields["kapasitas"]
    assert capacity["value"] is None and capacity["unit"] is None
    assert capacity["confidence"] < 0.8 and "keyakinan_di_bawah_ambang" in capacity["reason_codes"]
    assert "nilai_perkiraan" in capacity["reason_codes"]
    assert "kapasitas" in response["unconfirmed"] and "belanja_konstruksi" not in response["unconfirmed"]
    assert fields["lokasi_lintang"]["value"] == "-6.9" and fields["lokasi_bujur"]["value"] == "110.2"
    assert fields["kecamatan"]["value"] == "Kendal"
    assert all(entry["page"] == 14 for entry in response["fields"])
    assert internal["notes"]["language_model"] == "nonaktif"


def test_import_id_is_deterministic():
    one, _ = extract(synthetic_pdf(), PDF)
    two, _ = extract(synthetic_pdf(), PDF)
    assert one == two and one["import_id"].startswith("impor-")


def test_docx_table_mixed_units_pages_and_header_scaling():
    docx = build_docx([
        LABEL, "Nama proyek: Dermaga uji (sintetis)", PAGEBREAK,
        ("tabel", [["Komponen", "Biaya (juta Rp)"], ["Belanja konstruksi", "12.000"],
                   ["Belanja operasi tahunan", "Rp 1,5 miliar"]]),
        ("tabel", [["Kapasitas", "1.200", "TEU"], ["Luas lahan", "3,5", "hektar"]]),
        "Desa: Kebonharjo", "Kecamatan: Weleri",
    ])
    fields = by_field(extract(docx, DOCX)[0])
    assert fields["belanja_konstruksi"]["value"] == "12000000000" and fields["belanja_konstruksi"]["page"] == 2
    assert fields["belanja_operasi_tahunan"]["value"] == "1500000000"
    assert fields["kapasitas"]["value"] == "1200" and fields["kapasitas"]["unit"] == "TEU"
    assert fields["luas_lahan"]["value"] == "3.5" and fields["luas_lahan"]["unit"] == "ha"
    assert fields["nama_proyek"]["page"] == 1 and fields["nama_proyek"]["quote"] == "Dermaga uji (sintetis)"


def test_docx_without_page_markers_has_null_page_with_reason():
    fields = by_field(extract(build_docx(["Belanja konstruksi: Rp 5.000.000"]), DOCX)[0])
    cost = fields["belanja_konstruksi"]
    assert cost["value"] == "5000000" and cost["page"] is None and "halaman_tidak_tersedia" in cost["reason_codes"]


@pytest.mark.parametrize("line,field,reason", [
    ("Belanja konstruksi: 12 ton", "belanja_konstruksi", "satuan_tidak_cocok"),
    ("Belanja konstruksi: 12.000.000", "belanja_konstruksi", "satuan_hilang"),
    ("Kapasitas: 500 Rp", "kapasitas", "satuan_tidak_cocok"),
    ("Kapasitas: 500 ha", "kapasitas", "satuan_tidak_cocok"),
    ("Kapasitas: 500 gerobak", "kapasitas", "satuan_tidak_dikenal"),
    ("Kapasitas: 500", "kapasitas", "satuan_hilang"),
    ("Luas lahan: 5 TEU", "luas_lahan", "satuan_tidak_cocok"),
    ("Belanja konstruksi: Rp 12.500 miliar", "belanja_konstruksi", "angka_ambigu"),
    ("Belanja konstruksi: sekitar Rp 12 miliar", "belanja_konstruksi", "nilai_perkiraan"),
    ("Lintang: -6,95", "lokasi_lintang", None),
    ("Lintang: -1,2", "lokasi_lintang", "koordinat_di_luar_kendal"),
    ("Bujur: 106,8", "lokasi_bujur", "koordinat_di_luar_kendal"),
    ("Lintang: 190", "lokasi_lintang", "koordinat_tidak_sah"),
    ("Kecamatan: Atlantis", "kecamatan", "wilayah_tidak_dikenal"),
    ("Mulai konstruksi: 31 Februari 2027", "mulai_konstruksi", "tanggal_tidak_sah"),
    ("Mulai konstruksi: 2027", "mulai_konstruksi", "tanggal_tidak_lengkap"),
])
def test_uncertain_or_invalid_values_stay_empty_with_reason(line, field, reason):
    response, _ = extract(build_docx([line]), DOCX)
    entry = by_field(response)[field]
    if reason is None:
        assert entry["value"] is not None
        return
    assert entry["value"] is None and entry["unit"] is None, entry
    assert reason in entry["reason_codes"] and "keyakinan_di_bawah_ambang" in entry["reason_codes"]
    assert entry["confidence"] < 0.8 and field in response["unconfirmed"]


def test_coordinates_outside_kendal_in_pair_are_withheld():
    fields = by_field(extract(build_docx(["Koordinat: -6,2 ; 106,8"]), DOCX)[0])
    assert fields["lokasi_lintang"]["value"] is None and fields["lokasi_bujur"]["value"] is None
    assert "koordinat_di_luar_kendal" in fields["lokasi_bujur"]["reason_codes"]


def test_schedule_operation_before_construction_end_is_withheld():
    fields = by_field(extract(build_docx(["Mulai konstruksi: 1 Januari 2027", "Selesai konstruksi: 31 Desember 2027",
                                          "Mulai operasi: 1 Juli 2027"]), DOCX)[0])
    assert fields["mulai_operasi"]["value"] is None
    assert "operasi_sebelum_konstruksi_selesai" in fields["mulai_operasi"]["reason_codes"]
    assert fields["selesai_konstruksi"]["value"] == "2027-12-31"


def test_conflicting_values_are_not_filled():
    fields = by_field(extract(build_docx(["Belanja konstruksi: Rp 1 miliar", "Belanja konstruksi: Rp 2 miliar"]), DOCX)[0])
    assert fields["belanja_konstruksi"]["value"] is None
    assert "nilai_ganda_bertentangan" in fields["belanja_konstruksi"]["reason_codes"]


def test_repeated_identical_values_are_filled():
    fields = by_field(extract(build_docx(["Belanja konstruksi: Rp 1 miliar", "Belanja konstruksi: Rp 1.000 juta"]),
                              DOCX)[0])
    assert fields["belanja_konstruksi"]["value"] == "1000000000"


def test_village_disambiguated_by_district_and_unknown_not_filled():
    fields = by_field(extract(build_docx(["Kecamatan: Weleri", "Desa: Kebonharjo"]), DOCX)[0])
    assert fields["desa"]["value"] == "Kebonharjo"
    assert by_field(extract(build_docx(["Desa: Tidak Ada Desa"]), DOCX)[0])["desa"]["value"] is None


def test_absent_fields_are_not_emitted():
    response, _ = extract(build_docx(["Belanja konstruksi: Rp 1 miliar"]), DOCX)
    assert [entry["field"] for entry in response["fields"]] == ["belanja_konstruksi"]


def test_json_form_and_csv_form():
    form = json.dumps({"belanja_konstruksi": "Rp 2 miliar", "kapasitas": {"nilai": "300", "satuan": "ton"},
                       "mulai_operasi": "2028-03-01"}).encode()
    fields = by_field(extract(form, JSON_FORM, "f.json")[0])
    assert fields["belanja_konstruksi"]["value"] == "2000000000" and fields["belanja_konstruksi"]["page"] is None
    assert fields["kapasitas"]["value"] == "300" and fields["mulai_operasi"]["value"] == "2028-03-01"
    csv_form = "field,nilai,satuan\nbelanja_konstruksi,12000000000,IDR\nkapasitas,40,kVA\n".encode()
    fields = by_field(extract(csv_form, JSON_FORM, "f.csv")[0])
    assert fields["belanja_konstruksi"]["value"] == "12000000000" and fields["kapasitas"]["unit"] == "kVA"


def test_pii_is_masked_in_quotes_and_project_name_withheld():
    response, internal = extract(build_docx(["Nama proyek: Hubungi 081234567890 atau a@b.id",
                                            "Catatan: NIK 3324010101010001"]), DOCX)
    entry = by_field(response)["nama_proyek"]
    assert entry["value"] is None and "data_pribadi" in entry["reason_codes"]
    assert "081234567890" not in json.dumps(response) and "a@b.id" not in json.dumps(response)
    assert internal["notes"]["pii_terdeteksi"] == ["email", "nik", "telepon"]


@pytest.mark.parametrize("data,content_type,code", [
    (b"%PDF-1.4 rusak total", PDF, "berkas_rusak"),
    (b"bukan pdf", PDF, "tipe_tidak_cocok"),
    (b"PK\x03\x04rusak", DOCX, "berkas_rusak"),
    (b"bukan zip", DOCX, "tipe_tidak_cocok"),
    (b"{tidak json", JSON_FORM, "berkas_rusak"),
    (b"", PDF, "berkas_kosong"),
], ids=["pdf-rusak", "pdf-tipe", "docx-rusak", "docx-tipe", "json-rusak", "kosong"])
def test_corrupt_wrong_or_oversized_files_are_rejected(data, content_type, code):
    with pytest.raises(ReadError) as error:
        extract(data, content_type)
    assert error.value.code == code


def test_oversized_file_is_rejected():
    with pytest.raises(ReadError) as error:
        extract(b"%PDF-" + b"0" * MAX_FILE_BYTES, PDF)
    assert error.value.code == "terlalu_besar"


def test_pdf_without_text_and_docx_with_doctype_are_rejected():
    with pytest.raises(ReadError) as error:
        read_bytes(build_pdf([[]]), PDF)
    assert error.value.code == "tanpa_teks"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("word/document.xml", '<!DOCTYPE x [<!ENTITY a "b">]><w:document xmlns:w="u"/>')
    with pytest.raises(ReadError) as error:
        read_bytes(buffer.getvalue(), DOCX)
    assert error.value.code == "xml_berbahaya"


def test_confirm_only_confirmed_fields_enter_draft():
    response, internal = extract(synthetic_pdf(), PDF)
    record = {"response": response, "internal": internal}
    draft, rejected = confirm(record, [{"field": "belanja_konstruksi", "value": "12000000000", "unit": "IDR"}])
    assert list(draft) == ["belanja_konstruksi"] and rejected == []
    assert draft["belanja_konstruksi"]["page"] == 14 and draft["belanja_konstruksi"]["source"] == "ekstraksi_dikonfirmasi"


def test_confirm_human_supplied_value_for_empty_field_is_marked_manual():
    response, internal = extract(synthetic_pdf(), PDF)
    draft, _ = confirm({"response": response, "internal": internal},
                       [{"field": "kapasitas", "value": "5", "unit": "TEU"}])
    assert draft["kapasitas"] == {"value": "5", "unit": "TEU", "page": None, "quote": None, "source": "diisi_manusia"}


@pytest.mark.parametrize("item,key", [
    ({"field": "tidak_disebut", "value": "1", "unit": None}, "tidak_disebut"),
    ({"field": "luas_lahan", "value": "1", "unit": "ha"}, "luas_lahan"),  # tak disebut pada impor
    ({"field": "kapasitas", "value": "5", "unit": None}, "kapasitas.unit"),
    ({"field": "kapasitas", "value": "5", "unit": "Rp"}, "kapasitas.unit"),
    ({"field": "lokasi_lintang", "value": "-1.2", "unit": "derajat"}, "lokasi_lintang"),
    ({"field": "belanja_konstruksi", "value": "12", "unit": "ton"}, "belanja_konstruksi.unit"),
])
def test_confirm_rejects_unmentioned_or_invalid_with_field_name(item, key):
    response, internal = extract(synthetic_pdf(), PDF)
    with pytest.raises(ExtractionError) as error:
        confirm({"response": response, "internal": internal}, [item])
    assert key in error.value.fields


def test_confirm_is_atomic_and_rejects_duplicates_and_bad_schedule():
    response, internal = extract(synthetic_pdf(), PDF)
    record = {"response": response, "internal": internal}
    ok = {"field": "belanja_konstruksi", "value": "12000000000", "unit": "IDR"}
    with pytest.raises(ExtractionError) as error:
        confirm(record, [ok, ok])
    assert "belanja_konstruksi" in error.value.fields
    with pytest.raises(ExtractionError) as error:
        confirm(record, [ok, {"field": "kapasitas", "value": "5", "unit": None}])
    assert "kapasitas.unit" in error.value.fields
    with pytest.raises(ExtractionError) as error:
        confirm(record, [{"field": "selesai_konstruksi", "value": "2027-12-31", "unit": None},
                         {"field": "mulai_operasi", "value": "2027-06-01", "unit": None}])
    assert "mulai_operasi" in error.value.fields


def test_language_model_is_off_by_default_and_never_called(monkeypatch):
    calls = []

    def model(lines, empty):
        calls.append(1)
        return [{"field": "kapasitas", "text": "7 TEU", "quote": "7 TEU"}]

    monkeypatch.delenv(language_model.ENV_FLAG, raising=False)
    data = build_docx(["Kapasitas: kira-kira 7 TEU"])
    for flag in (False, True):
        response, internal = extract(data, DOCX, use_language_model=flag, language_model_fn=model)
        assert by_field(response)["kapasitas"]["value"] is None and internal["notes"]["language_model"] == "nonaktif"
    assert calls == []


def test_language_model_suggestions_need_flag_grounded_quote_and_stay_unconfirmed(monkeypatch):
    monkeypatch.setenv(language_model.ENV_FLAG, "1")
    data = build_docx(["Kapasitas: kira-kira 7 TEU"])

    def model(lines, empty):
        return [{"field": "kapasitas", "text": "7 TEU", "quote": "kira-kira 7 TEU"},
                {"field": "luas_lahan", "text": "9 ha", "quote": "tidak ada di dokumen"}]

    response, internal = extract(data, DOCX, use_language_model=True, language_model_fn=model)
    fields = by_field(response)
    assert fields["kapasitas"]["value"] == "7" and fields["kapasitas"]["needs_confirmation"] is True
    assert "saran_model_bahasa" in fields["kapasitas"]["reason_codes"] and "luas_lahan" not in fields
    assert internal["notes"]["language_model"] == "aktif:1"


def test_engine_run_signature_and_missing_input():
    assert run()["diagnostics"]["status"] == "missing_input"
    result = run({"content": synthetic_pdf(), "content_type": PDF})
    assert result["diagnostics"]["status"] == "ok" and result["metrics"] == []
    assert run({"content": b"zzz", "content_type": PDF})["diagnostics"]["reason_codes"] == ["tipe_tidak_cocok"]


def test_extract_lines_threshold_comes_from_defaults():
    from kendal.intake.extract import threshold
    assert threshold() == 0.8


def _docx_with_xml(xml_bytes):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("word/document.xml", xml_bytes)
    return buffer.getvalue()


_EVIL = ('<?xml version="1.0" encoding="%s"?><!DOCTYPE d [<!ENTITY a "INJECTED">]>'
         '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r>'
         '<w:t>Kapasitas: 5 &a;</w:t></w:r></w:p></w:body></w:document>')


@pytest.mark.parametrize("codec,bom", [("utf-16-le", b"\xff\xfe"), ("utf-16-be", b"\xfe\xff"),
                                        ("utf-32-le", b"\xff\xfe\x00\x00"), ("utf-32-be", b"\x00\x00\xfe\xff")])
def test_docx_with_utf16_or_utf32_entities_is_rejected(codec, bom):
    for with_bom in (True, False):
        xml = _EVIL % codec[:6].upper().replace("-LE", "").replace("-BE", "")
        data = _docx_with_xml((bom if with_bom else b"") + xml.encode(codec))
        with pytest.raises(ReadError) as error:
            extract(data, DOCX)
        assert error.value.code == "xml_berbahaya"


def test_docx_with_non_utf8_declaration_or_entity_is_rejected():
    with pytest.raises(ReadError) as error:
        extract(_docx_with_xml((_EVIL % "iso-8859-1").encode("latin-1")), DOCX)
    assert error.value.code == "xml_berbahaya"
    with pytest.raises(ReadError) as error:
        extract(_docx_with_xml((_EVIL % "UTF-8").encode()), DOCX)
    assert error.value.code == "xml_berbahaya"


def test_docx_billion_laughs_is_rejected():
    entities = '<!ENTITY l0 "ha">' + "".join(f'<!ENTITY l{i} "&l{i-1};&l{i-1};&l{i-1};&l{i-1};">' for i in range(1, 8))
    xml = (f'<?xml version="1.0"?><!DOCTYPE d [{entities}]><w:document xmlns:w="http://schemas.openxmlformats.org/'
           'wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>&l7;</w:t></w:r></w:p></w:body></w:document>')
    with pytest.raises(ReadError) as error:
        extract(_docx_with_xml(xml.encode()), DOCX)
    assert error.value.code == "xml_berbahaya"


def test_valid_docx_with_utf8_declaration_and_bom_still_reads():
    good = build_docx(["Belanja konstruksi: Rp 5.000.000"])
    with zipfile.ZipFile(io.BytesIO(good)) as archive:
        xml = archive.read("word/document.xml")
    assert b'encoding="UTF-8"' in xml
    fields = by_field(extract(_docx_with_xml(b"\xef\xbb\xbf" + xml), DOCX)[0])
    assert fields["belanja_konstruksi"]["value"] == "5000000"
