from copy import deepcopy
from io import BytesIO
import sqlite3

from fastapi.testclient import TestClient
from openpyxl import Workbook
import pytest

from service.app import create_app
from service.kendal_macro import compare_macro, official_snapshot, parse_input


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app(root=tmp_path, county_engine=None), base_url="http://localhost",
                    client=("127.0.0.1", 34343)) as active:
        yield active


URL = "/v3/kendal/macro"


def test_port_study_comparison_requires_explicit_counterfactual(client):
    payload = {
        "project_type": "pelabuhan", "scenario_kind": "project", "end_year": 2027,
        "counterfactual_mode": "require_explicit",
        "construction": [{"year": 2027, "spend_real_idr_billion": 100, "local_share": 0.6,
                          "value_added_share": 0.5, "direct_fte_years": 40}],
    }
    response = client.post(f"{URL}/simulate", json=payload)
    assert response.status_code == 200, response.text
    run = response.json()
    year = run["years"][-1]
    assert year["pdrb_without_real_idr_billion"] > 0
    assert year["pdrb_with_real_idr_billion"] is year["pdrb_delta_real_idr_billion"] is None
    assert year["channels"]["construction_direct_value_added_real_idr_billion"] == 30
    assert year["channels"]["alternative_value_added_real_idr_billion"] is None
    assert year["construction_direct_fte_years"] == 40
    assert year["construction_net_fte_years"] is None
    assert client.post(f"{URL}/runs/{run['run_id']}/replay").status_code == 200

    payload["counterfactual"] = [{"year": 2027, "displaced_pdrb_real_idr_billion": 0,
                                  "alternative_pdrb_real_idr_billion": 5,
                                  "alternative_construction_fte_years": 10}]
    response = client.post(f"{URL}/preview", json=payload)
    assert response.status_code == 200, response.text
    year = response.json()["years"][-1]
    assert year["pdrb_delta_real_idr_billion"] == 25
    assert year["construction_net_fte_years"] == 30


def test_imported_supplier_payroll_and_registry_reconcile_by_village_and_replay(client):
    def upload(kind, text):
        response = client.post(f"{URL}/port-import/{kind}/csv", content=text.encode(), headers={"Content-Type": "text/csv"})
        assert response.status_code == 200, response.text
        assert "DOC-1" not in response.text
        return response.json()

    suppliers = upload("suppliers", "id_baris,tahun,fase,kode_pemasok,kode_desa,status_umkm,nilai_rp,basis_harga,deflator_2010,rujukan_bukti\n"
        "INV-1,2027,KONSTRUKSI,SUP-A,33.24.08.2014,TIDAK_DIKETAHUI,15000000000,NOMINAL,150,DOC-1\n"
        "INV-2,2027,KONSTRUKSI,SUP-B,33.24.09.2010,TIDAK,3000000000,ADHK2010,,DOC-2\n"
        "INV-3,2027,KONSTRUKSI,SUP-C,TIDAK_DIKETAHUI,YA,4000000000,ADHK2010,,DOC-3\n")
    sme = upload("sme", "kode_pemasok,tahun,status_umkm,rujukan_bukti\nSUP-A,2027,YA,DOC-1\n")
    payroll = upload("payroll", "id_baris,tahun,jenis_pemberi_upah,kode_desa,nilai_rp,basis_harga,deflator_2010,rujukan_bukti\n"
        "PAY-1,2027,PROYEK,33.24.08.2015,2500000000,ADHK2010,,DOC-1\n"
        "PAY-2,2027,PEMASOK,33.24.09.2010,1500000000,ADHK2010,,DOC-2\n")
    req = {"project_type": "pelabuhan", "scenario_kind": "project", "port_evidence": {
        "suppliers": suppliers["id"], "sme": sme["id"], "payroll": payroll["id"],
    }}
    response = client.post(URL + "/preview", json=req)
    assert response.status_code == 200, response.text
    view = response.json()
    y = next(row for row in view["indirect"]["years"] if row["year"] == 2027)
    assert y["county"]["supplier_sales"] == 13
    assert y["county"]["sme_sales"] == 10
    assert y["county"]["household_total_income"] == 4
    wonorejo = next(row for row in y["villages"] if row["id"] == "33.24.08.2014")
    assert wonorejo["values"]["supplier_sales"] == 10
    assert wonorejo["quality_by_metric"]["sme_sales"] == "limited"
    assert y["import_coverage"]["suppliers"]["unknown_location"] == 4
    archived = client.post(URL + "/simulate", json=req)
    assert archived.status_code == 200
    assert client.post(URL + "/runs/" + archived.json()["run_id"] + "/replay").json() == view
    example = {"example_id": "pelabuhan-kendal"}
    before = client.post(URL + "/preview", json=example).json()
    after = client.post(URL + "/preview", json=example | {"port_evidence": req["port_evidence"]}).json()
    assert after["years"] == before["years"]
    assert after["scenario_origin"] == "built_in_example"
    assert after["indirect"]["years"][1]["county"]["sme_sales"] == 10


def test_payroll_xlsx_template_validation_and_historical_coverage(client):
    mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    template = client.get(URL + "/port-import/payroll/template")
    assert "attachment" in template.headers["Content-Disposition"]
    header = template.content.decode("utf-8-sig").strip().split(",")
    workbook = Workbook()
    workbook.active.title = "Catatan"
    sheet = workbook.create_sheet("Upah")
    sheet.append(header)
    sheet.append(["PAY-1", 2025, "PROYEK", "33.24.08.2014", 3000000000, "ADHK2010", 100, "PRIVATE-REFERENCE"])
    sheet.append(["PAY-2", 2025, "PROYEK", "LUAR_KENDAL", 2000000000, "ADHK2010", None, None])

    def upload():
        data = BytesIO()
        workbook.save(data)
        return client.post(URL + "/port-import/payroll/xlsx", content=data.getvalue(), headers={"Content-Type": mime})

    response = upload()
    assert response.status_code == 200, response.text
    batch = response.json()
    assert batch["documented"] == 1 and batch["years"] == [2025]
    result = client.post(URL + "/preview", json={"example_id": "pelabuhan-kendal", "port_evidence": {"payroll": batch["id"]}})
    assert result.status_code == 200, result.text
    assert "PRIVATE-REFERENCE" not in result.text
    row = result.json()["indirect"]["years"][0]
    assert row["year"] == 2025 and row["county"]["household_total_income"] == 3
    assert row["import_coverage"]["payroll"]["outside_kendal"] == 2
    assert row["county"]["household_local_spending"] is None
    sheet["E2"] = "=300*10000000"
    invalid = upload()
    assert invalid.status_code == 422 and "Salin hasil rumus" in invalid.json()["message"]
    sheet["E2"] = 3000000000
    sheet["A3"] = "PAY-1"
    duplicate = upload()
    assert duplicate.status_code == 422 and "baris 3" in duplicate.json()["fields"]

    remote = TestClient(client.app, base_url="http://localhost", client=("203.0.113.10", 39483))
    assert remote.post(URL + "/port-import/payroll/xlsx", content=b"x", headers={"Content-Type": mime}).status_code == 403


def test_port_calibration_pins_sources_and_uses_provincial_supplier_ratios(client):
    evidence = client.get(URL + "/port-calibration")
    assert evidence.status_code == 200
    profile = evidence.json()
    assert len(profile["references"]["small_industries"]) == 20
    assert profile["references"]["small_industries"]["33.24.08"] == 196
    assert profile["references"]["population_villages"]["33.24.08.2014"] == 4730
    req = request(project_type="pelabuhan", construction=[{"year": 2027, "spend_real_idr_billion": 100,
        "local_share": .6, "value_added_share": .5, "direct_fte_years": 40}], operation=[], counterfactual=[],
        calibration_profile=profile["id"], indirect={"sme_share": .5, "supplier_va_share": .4,
            "supplier_wage_share": .5, "project_wage_share": .4, "household_local_spend_share": .6,
            "distribution": [{"id": "33.24.08.2014", "supplier_share": 1, "household_share": .5}]})
    response = client.post(URL + "/preview", json=req)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["port_calibration"]["profile_hash"] == profile["profile_hash"]
    assert data["indirect"]["years"][1]["county"]["supplier_va"] == 14.475981
    assert data["indirect"]["years"][1]["villages"][0]["quality"] == "low"
    assert data["indirect"]["years"][1]["districts"][0]["quality"] == "low"
    saved = client.post(URL + "/simulate", json=req).json()
    assert client.post(URL + "/runs/" + saved["run_id"] + "/replay").json() == saved == data
    assert client.post(URL + "/preview", json=req | {"project_type": "pasar"}).status_code == 422


def test_indirect_port_scenario_reconciles_independent_supply_and_residence_weights(client):
    req = request(project_type="pelabuhan", construction=[{"year": 2027, "spend_real_idr_billion": 100,
        "local_share": .6, "value_added_share": .5, "direct_fte_years": 40}], operation=[], counterfactual=[],
        indirect={"sme_share": .5, "supplier_va_share": .4, "supplier_wage_share": .5,
                  "project_wage_share": .4, "household_local_spend_share": .6,
                  "distribution": [{"id": "33.24.08.2014", "supplier_share": .6, "household_share": 0},
                                   {"id": "33.24.09.2010", "supplier_share": 0, "household_share": .8}]})
    res = client.post(URL + "/preview", json=req)
    assert res.status_code == 200, res.text
    result = res.json()
    y = result["indirect"]["years"][1]
    assert result["years"][1]["pdrb_delta_real_idr_billion"] == 30
    assert y["county"] == {"supplier_sales": 30, "sme_sales": 15, "supplier_va": 12,
                            "household_supplier_income": 6, "household_total_income": 18,
                            "household_local_spending": 10.8}
    assert y["villages"][0]["values"]["supplier_sales"] == 18
    assert y["districts"][1]["values"]["household_total_income"] == 14.4
    assert y["unallocated"]["household_total_income"] == 3.6
    saved = client.post(URL + "/simulate", json=req).json()
    assert saved == result
    assert client.post(URL + "/runs/" + saved["run_id"] + "/replay").json() == saved

    invalid = deepcopy(req)
    invalid["indirect"]["distribution"][1]["supplier_share"] = .5
    assert client.post(URL + "/preview", json=invalid).json()["code"] == "invalid_indirect_distribution"


def test_indirect_policy_micro_keeps_signed_losses_and_missing_supplier_data(client):
    before = {"volume_units": 100_000, "unit_price_real_idr": 20_000, "inputs_real_idr_billion": 1,
              "wages_real_idr_billion": .6, "local_input_share": .7}
    after = before | {"inputs_real_idr_billion": .5, "wages_real_idr_billion": .4}
    req = request(project_type="kebijakan", scenario_kind="policy", sector_id="P", construction=[], operation=[], counterfactual=[],
        micro={"year": 2027, "unit": "layanan", "without": before, "with_scenario": after},
        indirect={"sme_share": .5, "supplier_va_share": .4, "supplier_wage_share": .5,
                  "project_wage_share": .4, "household_local_spend_share": .6, "distribution": []})
    result = client.post(URL + "/preview", json=req).json()["indirect"]["years"][1]
    assert result["county"]["supplier_sales"] == -.35
    assert result["county"]["household_total_income"] == -.27
    assert result["unallocated"] == result["county"]
    del after["local_input_share"]
    result = client.post(URL + "/preview", json=req).json()["indirect"]["years"][1]
    assert result["county"]["supplier_sales"] is None
    assert result["county"]["household_total_income"] is None


def test_preview_reallocates_direct_effects_without_archiving_or_changing_county_total(client):
    spatial = {"method": "footprint", "villages": [{"id": "33.24.04.2009", "weight": .75}]}
    body = request(spatial=spatial, context={"longitude": 110.061, "latitude": -7.0683})
    preview = client.post(URL + "/preview", json=body)
    assert preview.status_code == 200, preview.text
    first = preview.json()
    year = next(item for item in first["spatial"]["years"] if item["year"] == 2027)
    assert year["county"]["pdrb_delta"] == -1
    assert year["villages"][0]["pdrb_delta"] == 1.5
    assert year["villages"][0]["construction_fte_years"] == 6
    assert year["districts"][0]["pdrb_delta"] == 1.5
    assert year["unallocated"]["pdrb_delta"] == -2.5
    assert client.get(URL + "/runs/" + first["run_id"]).status_code == 404

    moved = body | {"spatial": {"method": "footprint", "villages": [{"id": "33.24.01.2001", "weight": 1.0}]}}
    next_result = client.post(URL + "/preview", json=moved).json()
    assert first["years"] == next_result["years"]
    assert first["spatial"]["years"][1]["districts"][0]["id"] != next_result["spatial"]["years"][1]["districts"][0]["id"]
    saved = client.post(URL + "/simulate", json=body).json()
    assert saved == first
    assert client.post(URL + "/runs/" + first["run_id"] + "/replay").json() == first


@pytest.mark.parametrize("village", ["99.00.99.9999", "33.24.04.2009"])
def test_preview_rejects_unknown_villages_and_overallocated_shares(client, village):
    data = request(spatial={"method": "footprint", "villages": [
        {"id": village, "weight": 0.75}, {"id": "33.24.01.2001", "weight": 0.5}]},
        context={"longitude": 110.061, "latitude": -7.0683})
    assert client.post(URL + "/preview", json=data).status_code == 422


def request(**overrides):
    return {
        "project_type": "puskesmas",
        "end_year": 2028,
        "construction": [{"year": 2027, "spend_real_idr_billion": 10, "local_share": 0.5,
                          "value_added_share": 0.4, "direct_fte_years": 8}],
        "operation": [{"year": 2028, "spend_real_idr_billion": 2, "local_share": 1,
                       "value_added_share": 0.5, "direct_fte": 5}],
        "counterfactual": [{"year": 2027, "alternative_pdrb_real_idr_billion": 3,
                            "alternative_construction_fte_years": 9}],
    } | overrides


def test_official_snapshot_pins_observations_and_port_example(client):
    response = client.get(URL + "/snapshot")
    assert response.status_code == 200
    body = response.json()
    assert body["cutoff"] == "2026-11-30T23:59:59+07:00"
    assert body["baseline"]["history"][-1]["year"] == 2025
    assert body["baseline"]["history"][-1]["pdrb_real_idr_billion"] > 40_000
    assert body["employment"]["employed"] + body["employment"]["unemployed"] == body["employment"]["labor_force"]
    by_sector = body["employment"]["by_sector"]
    assert len(by_sector) == 17
    assert sum(row["employed"] for row in by_sector) == body["employment"]["employed"]
    assert sum(row["worked_35_plus"] for row in by_sector) == 369441
    assert len(body["baseline"]["sectors"]) == 17
    assert body["example"]["id"] == "pelabuhan-kendal"
    assert any(source["status"] == "after_cutoff" for source in body["sources"])
    assert all(source["released_at"] <= "2026-11-30" for source in body["sources"]
               if source["status"] == "available")


def test_atlas_series_serves_regional_open_observations_only(client, tmp_path, monkeypatch):
    path = tmp_path / "atlas.db"
    monkeypatch.setenv("SANDBOX_ATLAS_ECONOMY_DB", str(path))
    with sqlite3.connect(path) as db:
        db.executescript("""
            CREATE TABLE indikator (id, nama, satuan, modul);
            CREATE TABLE snapshot (id, aktif, dibuat_pada);
            CREATE TABLE nilai (indikator_id, snapshot_id, periode, nilai, label, sumber_id, wilayah_id);
            CREATE TABLE sumber (id, judul, penerbit, url, tanggal_rilis, status_izin);
            INSERT INTO indikator VALUES ('investasi','Investasi','Rp miliar','M3');
            INSERT INTO snapshot VALUES ('active',1,'2026-11-30'),('inactive',0,'2026-11-30');
            INSERT INTO sumber VALUES ('open','Rilis','Publik','https://example.test/1','2026-11-30','terbuka'),
                ('closed','Internal','Publik',NULL,'2026-11-30','internal'),
                ('late','Terlambat','Publik',NULL,'2026-12-01','terbuka');
            INSERT INTO nilai VALUES ('investasi','active','2025',120,'Resmi','open','33.24'),
                ('investasi','active','2025',111,'Olahan','open','33.24'),
                ('investasi','active','2026',200,'Resmi','late','33.24'),
                ('investasi','active','2024',90,'Resmi','closed','33.24'),
                ('investasi','active','2023',90,'Resmi','open','33.25'),
                ('investasi','inactive','2022',80,'Resmi','open','33.24');
        """)
    response = client.get(URL + "/atlas-series")
    assert response.status_code == 200
    assert response.json()["series"][0]["observations"] == [
        {"period": "2025", "value": 120, "label": "Resmi", "source": "Rilis", "publisher": "Publik",
         "url": "https://example.test/1", "release": "2026-11-30", "snapshot": "active"},
    ]


def test_signed_pdrb_and_employment_keep_separate_calendar_and_denominators(client):
    response = client.post(URL + "/simulate", json=request())
    assert response.status_code == 200
    body = response.json()
    assert body["scenario_origin"] == "user_input"
    years = {row["year"]: row for row in body["years"]}
    y26, y27, y28 = (years[year] for year in range(2026, 2029))
    assert y27["pdrb_delta_real_idr_billion"] == -1
    assert y27["pdrb_with_real_idr_billion"] - y27["pdrb_without_real_idr_billion"] == pytest.approx(-1)
    assert y27["construction_direct_fte_years"] == 8
    assert y27["construction_net_fte_years"] == -1
    assert y27["operation_direct_fte"] == 0
    assert y28["construction_direct_fte_years"] == 0
    assert y28["operation_net_fte"] == 5
    assert y27["construction_workers_benchmark"] == pytest.approx(2 * 37807 / 3058.89)
    assert y28["construction_workers_benchmark"] == 0
    assert y28["operation_workers_benchmark"] == pytest.approx(6230 / 289.53)
    assert y28["pdrb_delta_real_idr_billion"] == 1
    assert y27["leakage_real_idr_billion"] == 5
    assert y27["supplier_fte"] is y28["local_hires"] is None
    with_growth = (y28["pdrb_with_real_idr_billion"] / y27["pdrb_with_real_idr_billion"] - 1) * 100
    without_growth = (y28["pdrb_without_real_idr_billion"] / y27["pdrb_without_real_idr_billion"] - 1) * 100
    assert y28["growth_delta_pp"] == pytest.approx(with_growth - without_growth, abs=1e-6)
    assert y26["growth_delta_pp"] == 0


def test_identical_and_missing_inputs_are_distinguished(client):
    same = client.post(URL + "/simulate", json=request(construction=[], operation=[], counterfactual=[])).json()
    assert all(row["pdrb_delta_real_idr_billion"] == row["growth_delta_pp"] == 0 for row in same["years"])
    incomplete = request(construction=[{"year": 2027, "spend_real_idr_billion": 10, "local_share": 0.5}])
    response = client.post(URL + "/simulate", json=incomplete)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "partial"
    years = {row["year"]: row for row in body["years"]}
    assert years[2027]["pdrb_without_real_idr_billion"] > 0
    assert years[2027]["pdrb_with_real_idr_billion"] is None
    assert years[2027]["construction_direct_fte_years"] is None
    assert years[2027]["construction_workers_benchmark"] is None
    assert years[2028]["growth_with_pct"] is None


def micro_row():
    return {
        "year": 2028, "unit": "perjalanan", "evidence_note": "Asumsi pengusul untuk pengujian.",
        "without": {"volume_units": 100_000, "unit_price_real_idr": 20_000,
                    "inputs_real_idr_billion": 1.1, "wages_real_idr_billion": 0.4,
                    "local_input_share": 0.5, "direct_fte": 8},
        "with_scenario": {"volume_units": 150_000, "unit_price_real_idr": 18_000,
                          "inputs_real_idr_billion": 1.4, "wages_real_idr_billion": 0.6,
                          "local_input_share": 0.75, "direct_fte": 12},
    }


def test_micro_policy_shock_feeds_direct_value_added_once_and_replays(client):
    response = client.post(URL + "/simulate", json={
        "project_type": "kebijakan", "sector_id": "H", "scenario_kind": "policy", "scenario_name": "Tarif angkutan",
        "micro": micro_row(),
        "counterfactual": [{"year": 2028, "alternative_pdrb_real_idr_billion": 0.1,
                            "alternative_operation_fte": 2}],
    })
    assert response.status_code == 200, response.text
    body = response.json()
    micro = body["micro"]
    assert body["scenario_origin"] == "user_input"
    assert body["input"].get("context") is None
    assert micro["without"]["output_real_idr_billion"] == 2
    assert micro["with_scenario"]["operator_residual_real_idr_billion"] == 0.7
    assert micro["delta"]["worker_wages_real_idr_billion"] == 0.2
    assert micro["delta"]["local_supplier_receipts_real_idr_billion"] == 0.5
    assert micro["delta"]["consumer_spend_real_idr_billion"] == 0.7
    assert micro["common_volume_user_saving_real_idr_billion"] == 0.2
    year = body["years"][-1]
    assert year["year"] == 2028
    assert year["channels"]["operation_direct_value_added_real_idr_billion"] == 0.4
    assert year["pdrb_delta_real_idr_billion"] == 0.3
    assert year["operation_direct_fte"] == 12 and year["operation_net_fte"] == 2
    assert year["leakage_real_idr_billion"] == -0.2
    assert client.post(URL + f"/runs/{body['run_id']}/replay").json() == body
    placed = client.post(URL + "/simulate", json=body["input"] | {
        "context": {"longitude": 110.061, "latitude": -7.0683},
    }).json()
    assert placed["input"]["context"] == {"longitude": 110.061, "latitude": -7.0683}
    assert placed["run_id"] != body["run_id"]
    assert placed["years"] == body["years"]


def test_micro_signed_shock_and_unknowns_are_preserved_without_operation_overlap(client):
    micro = micro_row()
    micro["with_scenario"].update(volume_units=50_000, inputs_real_idr_billion=2)
    micro["with_scenario"].pop("local_input_share")
    micro["with_scenario"].pop("direct_fte")
    submission = {"project_type": "pasar", "scenario_kind": "project", "micro": micro}
    result = client.post(URL + "/simulate", json=submission).json()
    assert result["status"] == "partial"
    assert result["years"][-1]["pdrb_delta_real_idr_billion"] == -2
    assert result["years"][-1]["leakage_real_idr_billion"] is None
    assert result["micro"]["delta"]["local_supplier_receipts_real_idr_billion"] is None
    assert result["micro"]["delta"]["worker_fte"] is None
    conflict = client.post(URL + "/simulate", json=submission | {
        "operation": [{"year": 2028, "spend_real_idr_billion": 4}],
    })
    assert conflict.status_code == 422
    assert conflict.json()["code"] == "macro_operation_overlap"


def test_micro_public_service_distinguishes_operator_output_and_user_fee(client):
    micro = micro_row()
    micro["without"]["user_unit_price_real_idr"] = 2_000
    micro["with_scenario"]["user_unit_price_real_idr"] = 0
    result = client.post(URL + "/simulate", json={"project_type": "puskesmas", "micro": micro}).json()
    assert result["micro"]["with_scenario"]["output_real_idr_billion"] == 2.7
    assert result["micro"]["with_scenario"]["consumer_spend_real_idr_billion"] == 0
    assert result["micro"]["delta"]["consumer_spend_real_idr_billion"] == -0.2
    assert result["micro"]["common_volume_user_saving_real_idr_billion"] == 0.2


def test_hold_hand_check_of_growth_delta():
    snapshot = deepcopy(official_snapshot())
    snapshot["baseline"]["history"][-1]["pdrb_real_idr_billion"] = 100
    snapshot["baseline"]["growth_rate_pct"]["base"] = 5
    input_data = parse_input(request(end_year=2026, operation=[], counterfactual=[], construction=[
        {"year": 2026, "spend_real_idr_billion": 10, "local_share": 0.5,
         "value_added_share": 0.4, "direct_fte_years": 1},
    ]))
    year = compare_macro(input_data, snapshot)["years"][0]
    assert year["pdrb_without_real_idr_billion"] == 105
    assert year["pdrb_with_real_idr_billion"] == 107
    assert year["pdrb_delta_real_idr_billion"] == year["growth_delta_pp"] == 2


def test_port_uses_study_calendar_but_does_not_promote_fs_prices_to_adhk(client):
    response = client.post(URL + "/simulate", json={"example_id": "pelabuhan-kendal"})
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "partial"
    assert body["scenario_origin"] == "built_in_example"
    years = {row["year"]: row for row in body["years"]}
    assert years[2027]["construction_direct_fte_years"] is None
    assert years[2027]["pdrb_delta_real_idr_billion"] is None
    assert years[2029]["construction_direct_fte_years"] == 0
    assert years[2029]["operation_direct_fte"] is None
    assert years[2029]["operation_workers_benchmark"] is None


def test_missing_geography_of_procurement_keeps_value_added_and_benchmark_unknown(client):
    incomplete = request(construction=[{"year": 2027, "spend_real_idr_billion": 10, "direct_fte_years": 8}])
    response = client.post(URL + "/simulate", json=incomplete)
    assert response.status_code == 200
    year = response.json()["years"][1]
    assert year["construction_direct_fte_years"] == 8
    assert year["pdrb_delta_real_idr_billion"] is year["leakage_real_idr_billion"] is None
    assert year["construction_workers_benchmark"] is None


def test_pinned_context_replay_and_export(client):
    context = {"template_id": "puskesmas", "template_version": "1", "placement_id": "asset-1",
               "latitude": -6.9, "longitude": 110.2, "area_m2": 360, "village_name": "Kaliwungu",
               "phase": 1, "start_year": 2027, "proposal_ref": "3ebd2ad9-5dd0-4d6b-9cf8-24c3f19411ea@2"}
    body = client.post(URL + "/simulate", json=request(context=context)).json()
    key = body["run_id"]
    assert body["input"]["context"] == context
    assert client.post(URL + "/simulate", json=request(context=context)).json() == body
    assert client.get(f"{URL}/runs/{key}").json() == body
    assert client.post(f"{URL}/runs/{key}/replay").json() == body
    export = client.get(f"{URL}/runs/{key}/export/json")
    assert export.json() == body
    assert "attachment" in export.headers["Content-Disposition"]
    moved = client.post(URL + "/simulate", json=request(context=context | {"latitude": -6.95})).json()
    assert moved["run_id"] != key
    assert moved["years"] == body["years"]


@pytest.mark.parametrize("override", [
    {"price_base_year": 2026},
    {"construction": [{"year": 2027, "spend_real_idr_billion": 1, "local_share": 2}]},
    {"construction": [{"year": 2027, "spend_real_idr_billion": 1, "local_share": 0.5}] * 2},
    {"context": {"latitude": True}},
    {"operation": [{"year": 2029, "spend_real_idr_billion": 1, "local_share": 0.5}]},
])
def test_invalid_period_prices_ratios_and_context_are_rejected(client, override):
    assert client.post(URL + "/simulate", json=request(**override)).status_code == 422


def test_public_snapshot_and_local_only_macro_runs(client):
    result = client.post(URL + "/simulate", json=request(), headers={
        "X-Forwarded-For": "127.0.0.1", "X-Forwarded-Host": "localhost:3040",
        "Origin": "http://localhost:3040",
    })
    run_id = result.json()["run_id"]
    remote = TestClient(client.app, base_url="http://localhost", client=("203.0.113.10", 39483))
    assert remote.get(URL + "/snapshot").status_code == 200
    for method, suffix in [("post", "/simulate"), ("get", f"/runs/{run_id}"),
                           ("post", f"/runs/{run_id}/replay"), ("get", f"/runs/{run_id}/export/json")]:
        response = remote.request(method, URL + suffix, json=request())
        assert response.status_code == 403
        assert response.json()["code"] == "local_access_required"
