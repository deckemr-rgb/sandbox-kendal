"""Uji KS-16: penduduk per desa (estimasi berlabel). Fixture sintetis hanya untuk logika; uji data nyata memakai
snapshot lokal KS-11 dan REV-C."""

import hashlib
import json
from fractions import Fraction

import pytest

from kendal.access.adapter import zone_demand
from kendal.contract import read_json
from kendal.contract_v4 import CONTRACTS
from kendal.data.penduduk import (METHOD, QUALITY, STATUS, alokasikan, bangun_dan_tulis, bangun_dokumen,
                                  hitung_bangunan_per_desa, load_desa_population, zones_demand_dari_penduduk)
from kendal.data.penduduk.snapshot import load_total_kecamatan

INDEKS = {"kecamatan": [{"id": "K1", "nama": "Satu"}, {"id": "K2", "nama": "Dua"}, {"id": "K3", "nama": "Tiga"}],
          "desa": [{"id": "D1", "nama": "a", "districtId": "K1"}, {"id": "D2", "nama": "b", "districtId": "K1"},
                   {"id": "D3", "nama": "c", "districtId": "K1"}, {"id": "D4", "nama": "d", "districtId": "K2"},
                   {"id": "D5", "nama": "e", "districtId": "K2"}, {"id": "D6", "nama": "f", "districtId": "K3"}]}
DESA_KEC = {d["id"]: d["districtId"] for d in INDEKS["desa"]}


def test_jumlah_per_kecamatan_persis_dan_sisa_terbesar():
    hasil, info = alokasikan({"K1": 100}, {"D1": "K1", "D2": "K1", "D3": "K1"},
                             {"D1": Fraction(1), "D2": Fraction(1), "D3": Fraction(1)})
    assert sorted(h["estimasi"] for h in hasil.values()) == [33, 33, 34]
    assert sum(h["estimasi"] for h in hasil.values()) == 100 == info["K1"]["teralokasi"]
    assert hasil["D1"]["estimasi"] == 34  # seri sisa: kode desa terkecil


def test_proksi_nol_atau_tidak_ada_kosong_bukan_nol_dan_total_utuh():
    hasil, info = alokasikan({"K1": 1000}, {"D1": "K1", "D2": "K1", "D3": "K1"}, {"D1": 3, "D2": 0, "D3": None})
    assert hasil["D1"]["estimasi"] == 1000
    assert hasil["D2"] == {"estimasi": None, "reason_codes": ["proksi_nol"]}
    assert hasil["D3"] == {"estimasi": None, "reason_codes": ["proksi_tidak_ada"]}
    assert info["K1"]["desa_kosong"] == 2 and info["K1"]["teralokasi"] == 1000
    assert "2_desa_tanpa_proksi_total_kecamatan_dibagi_ke_desa_lain" in info["K1"]["catatan"]


def test_kecamatan_tanpa_proksi_tidak_dikarang():
    hasil, info = alokasikan({"K1": 500}, {"D1": "K1", "D2": "K1"}, {"D1": 0, "D2": None})
    assert all(h["estimasi"] is None and "kecamatan_tanpa_proksi" in h["reason_codes"] for h in hasil.values())
    assert info["K1"]["tidak_teralokasi"] == 500 and info["K1"]["teralokasi"] == 0


def test_proporsi_eksak_dan_tidak_negatif():
    hasil, _ = alokasikan({"K1": 1000}, {"D1": "K1", "D2": "K1"}, {"D1": Fraction(1, 2), "D2": Fraction(3, 2)})
    assert (hasil["D1"]["estimasi"], hasil["D2"]["estimasi"]) == (250, 750)


def _revc(tmp_path, fitur):
    payload = json.dumps({"features": fitur, "roadGraph": {}}).encode()
    sha = hashlib.sha256(payload).hexdigest()
    (tmp_path / f"{sha}.json").write_bytes(payload)
    (tmp_path / "manifest.json").write_text(json.dumps({"payloadSha256": sha, "geographyVersion": "uji", "sources": [
        {"id": "osm-java-20261129", "version": "uji", "rights": "ODbL 1.0", "attribution": "OSM"}]}), encoding="utf-8")
    return tmp_path


def _bangunan(i, admin, layer="building"):
    return {"type": "Feature", "id": f"osm:way/{i}", "properties": {"layer": layer, "adminIds": admin}, "geometry": None}


def test_hitung_bangunan_bobot_lintas_desa_dan_tanpa_admin(tmp_path):
    revc = _revc(tmp_path, [_bangunan(1, ["D1"]), _bangunan(2, ["D1", "D2"]), _bangunan(3, []), _bangunan(4, ["ZZ"]),
                            _bangunan(5, ["D2"], layer="road")])
    hasil = hitung_bangunan_per_desa(revc, {"D1", "D2"})
    assert hasil["bobot"] == {"D1": Fraction(3, 2), "D2": Fraction(1, 2)}
    assert hasil["bangunan_terkait"] == {"D1": 2, "D2": 1}
    assert hasil["ringkasan"] == {"bangunan_total": 4, "bangunan_tanpa_adminIds": 1, "bangunan_lintas_desa": 1,
                                  "rujukan_admin_tak_dikenal": 1}
    assert hasil["sumber"]["lisensi"] == "ODbL 1.0"


def test_hash_muatan_revc_salah_ditolak(tmp_path):
    revc = _revc(tmp_path, [_bangunan(1, ["D1"])])
    manifest = json.loads((revc / "manifest.json").read_text())
    (revc / f"{manifest['payloadSha256']}.json").write_bytes(b'{"features": [], "roadGraph": {}}')
    with pytest.raises(ValueError, match="hash_muatan_revc_tidak_cocok"):
        hitung_bangunan_per_desa(revc, {"D1"})


PROKSI = {"bobot": {"D1": Fraction(2), "D2": Fraction(2), "D4": Fraction(1), "D5": Fraction(4)},
          "bangunan_terkait": {"D1": 2, "D2": 2, "D4": 1, "D5": 4},
          "ringkasan": {}, "sumber": {"payloadSha256": "x"}}
TOTAL = {"K1": 101, "K2": 50, "K3": 70}


def test_dokumen_label_total_dan_kosong_berlasan():
    dok = bangun_dokumen(TOTAL, {"snapshot_id": "s"}, INDEKS, PROKSI)
    assert (dok["quality"], dok["method"], dok["status"]) == (QUALITY, METHOD, STATUS) == (
        "diestimasi", "alokasi_proporsional_proksi", "illustrative")
    assert all((d["quality"], d["method"], d["status"]) == (QUALITY, METHOD, STATUS) for d in dok["desa"])
    per = {}
    for d in dok["desa"]:
        per[d["kecamatan_id"]] = per.get(d["kecamatan_id"], 0) + (d["estimasi_jiwa"] or 0)
    assert per == {"K1": 101, "K2": 50, "K3": 0}  # K3 tanpa proksi: tidak dikarang
    k3 = next(d for d in dok["desa"] if d["desa_id"] == "D6")
    assert k3["estimasi_jiwa"] is None and k3["reason_codes"]
    d3 = next(d for d in dok["desa"] if d["desa_id"] == "D3")
    assert d3["estimasi_jiwa"] is None and d3["reason_codes"] == ["proksi_tidak_ada"]
    assert dok["desa_terisi"] == 4 and dok["desa_kosong"] == 2 and dok["jumlah_estimasi_desa"] == 151
    assert "bukan data resmi" in dok["batas_validitas"].lower()


def test_tulis_baca_sha256_dan_deterministik(tmp_path):
    from kendal.data.penduduk.snapshot import tulis
    dok = bangun_dokumen(TOTAL, {"snapshot_id": "s"}, INDEKS, PROKSI)
    a, b = tulis(dok, tmp_path / "a"), tulis(dok, tmp_path / "b")
    assert a.name == b.name
    meta = json.loads((a / "meta.json").read_text())
    assert hashlib.sha256((a / "penduduk-desa.json").read_bytes()).hexdigest() == meta["sha256"]
    assert a.name == f"penduduk-desa-{meta['sha256'][:16]}"
    assert load_desa_population(a) == dok
    (a / "penduduk-desa.json").write_text(json.dumps(dok) + " ", encoding="utf-8")
    with pytest.raises(ValueError, match="sha256_snapshot_penduduk_tidak_cocok"):
        load_desa_population(a)


def test_adaptor_access_desa_kosong_none_bukan_nol_dan_label():
    dok = bangun_dokumen(TOTAL, {"snapshot_id": "s"}, INDEKS, PROKSI)
    zones = [{"zone_id": d["id"]} for d in INDEKS["desa"]]
    county = {"status": "computed", "value": 1500, "unit": "jiwa"}
    demand = zones_demand_dari_penduduk(zones, county, dok)
    assert demand["D3"]["demand"] is None and demand["D3"]["status"] == "missing_input"
    assert demand["D6"]["demand"] is None
    terisi = {k: v for k, v in demand.items() if v["demand"] is not None}
    assert sum(v["demand"] for v in terisi.values()) == pytest.approx(1500)
    assert all(v["status"] == STATUS and v["quality"] == QUALITY for v in terisi.values())
    assert demand["D1"]["demand"] == pytest.approx(1500 * dok["desa"][0]["estimasi_jiwa"] / 151)
    # bentuk sama dengan zone_demand KS-21 bila kunci distribusi diberikan (bandingkan kunci demand)
    lama = zone_demand(zones, county, {d["desa_id"]: d["estimasi_jiwa"] or 0 for d in dok["desa"]})
    assert lama["D1"]["demand"] == pytest.approx(demand["D1"]["demand"])
    assert zones_demand_dari_penduduk(zones, {"status": "missing_input", "reason_codes": ["x"]}, dok)["D1"][
        "status"] == "missing_input"


def test_data_nyata_snapshot_statistik_dan_revc(tmp_path):
    """Jalankan alur penuh pada data lokal: 286 desa, jumlah per kecamatan = KDA 2025, jumlah akhir 1.076.483."""
    out = bangun_dan_tulis(tmp_path)
    dok = load_desa_population(out)
    total, _ = load_total_kecamatan()
    indeks = read_json(CONTRACTS / "county" / "geography-index.json")
    assert len(dok["desa"]) == 286 == len(indeks["desa"]) and len(dok["kecamatan"]) == 20
    assert sum(total.values()) == 1_076_483 == dok["total_kabupaten"]
    per = {}
    for d in dok["desa"]:
        assert d["quality"] == QUALITY and d["method"] == METHOD and d["status"] == STATUS
        if d["estimasi_jiwa"] is None:
            assert d["reason_codes"]
        else:
            per[d["kecamatan_id"]] = per.get(d["kecamatan_id"], 0) + d["estimasi_jiwa"]
    for kec, jumlah in total.items():
        assert per.get(kec, 0) + next(k for k in dok["kecamatan"] if k["kecamatan_id"] == kec)["tidak_teralokasi"] == jumlah
    assert dok["jumlah_estimasi_desa"] + sum(k["tidak_teralokasi"] for k in dok["kecamatan"]) == 1_076_483
    assert dok["proksi"]["sumber"]["lapisan"] == "building"
