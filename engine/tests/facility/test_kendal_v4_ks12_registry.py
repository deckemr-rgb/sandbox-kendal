"""Tes registri fasilitas: K01 (satu bangunan banyak layanan), kapasitas kosong, batas, konflasi, ID stabil."""
import json
import random

import pytest

from kendal import contract_v4 as v4
from kendal import facility
from kendal.facility import build_registry
from kendal.facility import registry as registry_module
from kendal_v4_ks12_support import A, B, SOURCES, boundary, cand, capacity, offset_lat


def build(candidates, **kw):
    kw.setdefault("snapshot_id", "snap-uji-1")
    kw.setdefault("sources", SOURCES)
    kw.setdefault("boundary", boundary())
    return build_registry(candidates, **kw)


# -- K01: satu bangunan, dua layanan ----------------------------------------------------------

def test_k01_sekolah_sekaligus_tempat_evakuasi_satu_aset_dua_layanan_penetapan_eksplisit():
    reg = build([cand("kemdikbud:20300001", "SDN 1 Ngabean", "elementary_school", source="src-resmi", rank=0,
                      functions=(("kebencanaan", "tempat_evakuasi"),), capacity=capacity())])
    assert len(reg.entries) == 1
    entry = reg.entries[0]
    assert [(s["family_id"], s["subtype"]) for s in entry.services] == [
        ("kebencanaan", "tempat_evakuasi"), ("pendidikan", "sd_mi")]
    assert len({s["service_id"] for s in entry.services}) == 2
    assert {s["asset_id"] for s in entry.services} == {entry.asset["asset_id"]}
    school = next(s for s in entry.services if s["family_id"] == "pendidikan")
    evac = next(s for s in entry.services if s["family_id"] == "kebencanaan")
    assert school["capacity"]["value"] == "240" and "capacity_unknown" not in school["reason_codes"]
    assert evac["capacity"] is None and "capacity_unknown" in evac["reason_codes"]  # kapasitas evakuasi tidak diwariskan
    detail = reg.facility_detail(entry.asset["asset_id"])
    v4.validate("FacilityDetail", detail, api=True)


def test_k01_dua_catatan_sumber_satu_bangunan_digabung_lewat_building_ref():
    reg = build([
        cand("kemdikbud:1", "SDN 1 Ngabean", "elementary_school", source="src-resmi", rank=0, building_ref="bld-9"),
        cand("bpbd:7", "Titik Kumpul Gedung SDN 1", "assembly_point", source="src-osm", rank=1,
             lon=110.0502, lat=-7.0503, building_ref="bld-9")])
    assert len(reg.entries) == 1
    entry = reg.entries[0]
    assert {s["family_id"] for s in entry.services} == {"pendidikan", "kebencanaan"}
    assert entry.asset["building_id"] == "bld-9"
    assert {m["object_ref"] for m in entry.merged_from} == {"kemdikbud:1", "bpbd:7"}
    assert [m["dasar"] for m in entry.merged_from] == ["utama", "building_ref"]
    assert entry.asset["source_ids"] == ["src-resmi", "src-osm"]  # sumber utama dahulu
    assert {s["source_ids"][0] for s in entry.services} == {"src-resmi", "src-osm"}  # tiap layanan menelusur sumbernya


def test_rincian_fungsi_tambahan_hanya_dari_function_details():
    detail = {("kebencanaan", "tempat_evakuasi"): {"capacity": capacity("300", "pengungsi", "orang", "per_kejadian"),
                                                   "status": "aktif"}}
    reg = build([cand("kemdikbud:1", "SDN 1", "elementary_school", source="src-resmi", rank=0,
                      functions=(("kebencanaan", "tempat_evakuasi"),), capacity=capacity("240"),
                      function_details=detail)])
    services = {s["family_id"]: s for s in reg.services()}
    assert services["pendidikan"]["capacity"]["value"] == "240" and services["pendidikan"]["status"] == "tidak_diketahui"
    assert services["kebencanaan"]["capacity"]["value"] == "300" and services["kebencanaan"]["status"] == "aktif"


def test_dua_bangunan_berbeda_jenis_berdekatan_tanpa_building_ref_tidak_digabung():
    reg = build([cand("a:1", "SDN 1", "elementary_school"), cand("a:2", "Pos Damkar", "fire_station",
                                                                   lon=110.0501)])
    assert len(reg.entries) == 2


# -- kapasitas dan nilai kosong ---------------------------------------------------------------

def test_fasilitas_tanpa_kapasitas_tetap_masuk_dengan_capacity_null_dan_alasan():
    reg = build([cand("a:1", "SDN 1 Ngabean", "elementary_school")])
    (service,) = reg.services()
    assert service["capacity"] is None and "capacity_unknown" in service["reason_codes"]
    assert service["schedule"] is None and "schedule_unknown" in service["reason_codes"]
    assert service["status"] == "tidak_diketahui" and "status_operasi_tidak_diketahui" in service["reason_codes"]
    assert service["verified_at"] is None
    v4.validate("ServiceUnit", service)


def test_skema_menolak_capacity_null_tanpa_capacity_unknown():
    reg = build([cand("a:1", "SDN 1 Ngabean", "elementary_school")])
    (service,) = reg.services()
    bad = {**service, "reason_codes": [c for c in service["reason_codes"] if c != "capacity_unknown"]}
    assert bad["capacity"] is None
    assert v4.schema_errors("ServiceUnit", bad)
    with pytest.raises(ValueError):
        v4.validate("ServiceUnit", bad)
    # dan skema menerima kapasitas terisi tanpa kode itu
    good = {**service, "capacity": capacity(), "reason_codes": []}
    assert v4.schema_errors("ServiceUnit", good) == {}


def test_kapasitas_tidak_pernah_diisi_atau_dikarang():
    for partial in (capacity(start=None), {**capacity(), "value": "-5"}, {**capacity(), "value": "banyak"},
                    {"kind": "kursi", "value": "10"}):
        (service,) = build([cand("a:1", "SDN 1", "elementary_school", capacity=partial)]).services()
        assert service["capacity"] is None
        assert {"capacity_unknown", "kapasitas_sumber_tidak_lengkap"} <= set(service["reason_codes"])


def test_kapasitas_lengkap_dari_sumber_dipertahankan_apa_adanya():
    (service,) = build([cand("a:1", "SDN 1", "elementary_school", capacity=capacity("12.5", "ruang", "ruang", "stok"))]).services()
    assert service["capacity"] == capacity("12.5", "ruang", "ruang", "stok")
    assert service["reason_codes"].count("capacity_unknown") == 0


def test_jadwal_hanya_dari_sumber_dan_divalidasi():
    jam = ({"day": "sen", "open": "07:00", "close": "13:00"},)
    (ok,) = build([cand("a:1", "SDN 1", "elementary_school", schedule=jam)]).services()
    assert ok["schedule"] == list(jam) and "schedule_unknown" not in ok["reason_codes"]
    rusak = ({"day": "senin", "open": "7", "close": "13:00"},)
    (bad,) = build([cand("a:2", "SDN 2", "elementary_school", schedule=rusak)]).services()
    assert bad["schedule"] is None and "schedule_unknown" in bad["reason_codes"]


def test_status_operasi_hanya_nilai_sah_dari_sumber():
    (a,) = build([cand("a:1", "SDN 1", "elementary_school", status="aktif", verified_at="2026-12-01")]).services()
    assert a["status"] == "aktif" and a["verified_at"] == "2026-12-01"
    (b,) = build([cand("a:2", "SDN 2", "elementary_school", status="mungkin_buka")]).services()
    assert b["status"] == "tidak_diketahui"


# -- batas, koordinat, katalog ----------------------------------------------------------------

def test_titik_di_luar_batas_ditandai_dan_dikeluarkan_bukan_dibuang_diam_diam():
    reg = build([cand("a:in", "SDN 1", "elementary_school"),
                 cand("a:out", "SDN 2", "elementary_school", lon=110.50, lat=-7.05),
                 cand("a:north", "SDN 3", "elementary_school", lon=110.05, lat=-6.90)])
    assert [e.asset["name"] for e in reg.entries] == ["SDN 1"]
    assert {d["object_ref"] for d in reg.dikeluarkan} == {"a:out", "a:north"}
    assert all(d["geo_status"] == "di_luar_batas" and d["dikeluarkan_dari_akses"] for d in reg.dikeluarkan)
    assert reg.counts()[("pendidikan", "sd_mi")]["dikeluarkan"] == 2


def test_kode_desa_tak_ditemukan_juga_dikeluarkan_dengan_alasan():
    reg = build([cand("a:1", "SDN 1", "elementary_school")], admin_codes={"33.24.99.9999"})
    assert not reg.entries and reg.dikeluarkan[0]["reason_codes"] == ["admin_code_tidak_ditemukan"]


def test_tanpa_koordinat_tidak_digeokode_dan_tercatat():
    reg = build([cand("a:1", "SDN 1", "elementary_school", lon=None, lat=None)])
    assert not reg.entries and reg.tanpa_koordinat[0]["reason_codes"] == ["koordinat_tidak_tersedia"]


def test_kode_desa_dari_sumber_diutamakan_bila_sah_dan_kode_tak_sah_diabaikan():
    reg = build([cand("a:1", "SDN 1", "elementary_school", admin_codes=(B,)),
                 cand("a:2", "SDN 2", "elementary_school", admin_codes=("99.99.99.9999",)),
                 cand("a:3", "SDN 3", "elementary_school", admin_codes=(B, A))])
    codes = {e.asset["name"]: e.asset["admin_code"] for e in reg.entries}
    assert codes == {"SDN 1": B, "SDN 2": A, "SDN 3": A}  # SDN 3: dua kode, titik di desa A


def test_luar_katalog_dihitung_per_kategori_tidak_hilang():
    reg = build([cand("a:1", "Warung X", "restaurant"), cand("a:2", "Warung Y", "restaurant"),
                 cand("a:3", "Bank Z", "bank_or_credit_union"), cand("a:4", "SDN 1", "elementary_school")])
    assert reg.luar_katalog == {"restaurant": 2, "bank_or_credit_union": 1}
    n = len(reg.entries) + len(reg.dikeluarkan) + len(reg.tanpa_koordinat) + sum(reg.luar_katalog.values())
    assert n + len(reg.duplikat_object_ref) == reg.total_kandidat == 4


def test_object_ref_ganda_dicatat_bukan_dihapus_diam_diam():
    reg = build([cand("osm:node/1", "Masjid A", "muslim_place_of_worship", source="src-osm", rank=1),
                 cand("osm:node/1", "Masjid A", "muslim_place_of_worship", source="src-ov", rank=2)])
    assert len(reg.entries) == 1 and reg.duplikat_object_ref == [{"object_ref": "osm:node/1", "source_id": "src-ov"}]


def test_sumber_tak_terdaftar_ditolak():
    with pytest.raises(ValueError, match="Sumber tidak terdaftar"):
        build([cand("a:1", "SDN 1", "elementary_school", source="src-tidak-ada")])


# -- konflasi di dalam registri ---------------------------------------------------------------

def test_konflasi_dua_sumber_menyimpan_semua_sumber_dan_konflik_nama_tidak_ditimpa():
    near = -7.05 + offset_lat(100)
    reg = build([
        cand("kemdikbud:1", "SD Negeri 1 Ngabean", "elementary_school", source="src-resmi", rank=0),
        cand("osm:node/5", "SDN 1 Ngabean", "elementary_school", source="src-osm", rank=1, lat=near),
        cand("overture:place/x", "sdn 1 ngabean", "elementary_school", source="src-ov", rank=2, lat=near)])
    assert len(reg.entries) == 1
    entry = reg.entries[0]
    assert entry.asset["name"] == "SD Negeri 1 Ngabean"
    assert entry.asset["source_ids"] == ["src-resmi", "src-osm", "src-ov"]
    assert {m["object_ref"] for m in entry.merged_from} == {"kemdikbud:1", "osm:node/5", "overture:place/x"}
    (conflict,) = entry.asset["conflicts"]
    assert conflict["attribute"] == "name" and set(conflict["values"]) == {"SD Negeri 1 Ngabean", "SDN 1 Ngabean", "sdn 1 ngabean"}
    assert set(conflict["source_ids"]) == {"src-resmi", "src-osm", "src-ov"}
    assert len(reg.services()) == 1 and reg.services()[0]["source_ids"] == ["src-osm", "src-ov", "src-resmi"]


def test_konflik_kapasitas_antarsumber_disimpan_dan_sumber_utama_dipakai():
    near = -7.05 + offset_lat(50)
    reg = build([
        cand("kemdikbud:1", "SDN 1", "elementary_school", source="src-resmi", rank=0, capacity=capacity("240")),
        cand("osm:node/5", "SDN 1", "elementary_school", source="src-osm", rank=1, lat=near, capacity=capacity("200"))])
    (service,) = reg.services()
    assert service["capacity"]["value"] == "240"
    (conflict,) = [c for c in reg.entries[0].asset["conflicts"] if c["attribute"].startswith("capacity")]
    assert set(conflict["values"]) == {"240|kursi", "200|kursi"}


def test_dua_sekolah_bernama_sama_lebih_dari_150_m_tetap_dua_aset():
    reg = build([cand("a:1", "SDN 1", "elementary_school"),
                 cand("a:2", "SDN 1", "elementary_school", lat=-7.05 + offset_lat(400))])
    assert len(reg.entries) == 2


# -- ID stabil dan determinisme ---------------------------------------------------------------

def test_asset_id_berasal_dari_id_sumber_utama_bukan_dari_koordinat():
    a = build([cand("kemdikbud:1", "SDN 1", "elementary_school", lon=110.05, lat=-7.05)])
    b = build([cand("kemdikbud:1", "SDN 1", "elementary_school", lon=110.0512, lat=-7.0488)])
    assert a.entries[0].asset["asset_id"] == b.entries[0].asset["asset_id"]
    assert a.entries[0].asset["asset_id"].startswith("fas-") and len(a.entries[0].asset["asset_id"]) == 24
    other = build([cand("kemdikbud:2", "SDN 1", "elementary_school")])
    assert other.entries[0].asset["asset_id"] != a.entries[0].asset["asset_id"]


def test_konflasi_menambah_merged_from_tanpa_mengubah_id_dengan_prior_ids():
    first = build([cand("osm:node/5", "SDN 1", "elementary_school", source="src-osm", rank=1)])
    old_id = first.entries[0].asset["asset_id"]
    second = build([cand("osm:node/5", "SDN 1", "elementary_school", source="src-osm", rank=1),
                    cand("kemdikbud:1", "SDN 1", "elementary_school", source="src-resmi", rank=0)],
                   prior_ids={"osm:node/5": old_id})
    assert second.entries[0].asset["asset_id"] == old_id
    assert {m["object_ref"] for m in second.entries[0].merged_from} == {"osm:node/5", "kemdikbud:1"}
    # tanpa prior_ids, sumber utama baru (rank 0) menentukan ID baru: itulah alasan prior_ids ada
    third = build([cand("osm:node/5", "SDN 1", "elementary_school", source="src-osm", rank=1),
                   cand("kemdikbud:1", "SDN 1", "elementary_school", source="src-resmi", rank=0)])
    assert third.entries[0].asset["asset_id"] != old_id


def test_id_prior_tidak_dipakai_dua_kelompok():
    reg = build([cand("a:1", "SDN 1", "elementary_school"), cand("a:2", "SDN 2", "elementary_school", lon=110.07)],
                prior_ids={"a:1": "fas-lama", "a:2": "fas-lama"})
    ids = [e.asset["asset_id"] for e in reg.entries]
    assert len(set(ids)) == 2 and "fas-lama" in ids


def test_urutan_masukan_tidak_mengubah_keluaran_byte_identik():
    items = [cand(f"a:{i}", f"SDN {i}", "elementary_school", lon=110.01 + i * 0.005) for i in range(12)]
    items += [cand("m:1", "Masjid A", "muslim_place_of_worship"), cand("p:1", "Puskesmas B", "clinic", lon=110.15)]
    baseline = build(items).dump()
    for seed in range(3):
        shuffled = list(items)
        random.Random(seed).shuffle(shuffled)
        assert build(shuffled).dump() == baseline


def test_nama_praktik_perorangan_tidak_disimpan_tetapi_fasilitas_tetap_terdaftar():
    reg = build([cand("a:1", "dr. Andrew Nugroho", "outpatient_care_facility"),
                 cand("a:2", "dr. Budi Santoso", "outpatient_care_facility", lon=110.0502)])
    assert len(reg.entries) == 2  # dua praktik berdekatan tidak digabung lewat nama yang dihapus
    for entry in reg.entries:
        assert entry.asset["name"] == registry_module.PRIVATE_NAME
        assert "nama_perorangan_dihapus" in entry.services[0]["reason_codes"]
    assert "Andrew" not in reg.dump().decode() and "Budi" not in reg.dump().decode()


# -- bentuk respons API v4 -----------------------------------------------------------------

def test_respons_katalog_cakupan_fasilitas_dan_detail_lolos_skema_api():
    reg = build([cand("kemdikbud:1", "SDN 1 Ngabean", "elementary_school", source="src-resmi", rank=0,
                      functions=(("kebencanaan", "tempat_evakuasi"),)),
                 cand("a:2", "Puskesmas Weleri", "clinic"), cand("a:3", "Pasar Baru", "marketplace")])
    catalog_resp = reg.catalog_response()
    v4.validate("CatalogResponse", catalog_resp, api=True)
    assert len(catalog_resp["families"]) == 12
    coverage = reg.coverage_response()
    v4.validate("CoverageResponse", coverage, api=True)
    assert {r["family_id"] for r in coverage["rows"]} == set(facility.FAMILY_ORDER)
    row = next(r for r in coverage["rows"] if r["subtype"] == "sd_mi")
    assert row["inventory"] == {"status": "tersedia", "count": 1, "reason_codes": []}
    assert row["capacity"] == {"status": "belum_tersedia", "count": 0, "reason_codes": ["capacity_unknown"]}
    assert row["support_level"] == 1 and "inventaris_tak_lengkap" in row["blockers"]
    empty = next(r for r in coverage["rows"] if r["subtype"] == "pos_pemadam")
    assert empty["inventory"]["status"] == "belum_tersedia" and empty["inventory"]["count"] == 0
    assert empty["inventory"]["reason_codes"] == ["tidak_ada_objek_di_sumber_yang_dibaca"] and empty["support_level"] == 0
    facilities = reg.facilities_response(family_id="kebencanaan")
    v4.validate("FacilitiesResponse", facilities, api=True)
    assert facilities["total"] == 1 and facilities["items"][0]["name"] == "SDN 1 Ngabean"
    assert reg.facilities_response(subtype="pasar")["total"] == 1


def test_cakupan_tingkat_dukungan_nol_bila_banyak_titik_dikeluarkan():
    items = [cand("a:1", "SDN 1", "elementary_school")] + [
        cand(f"o:{i}", f"SDN {i + 2}", "elementary_school", lon=110.6) for i in range(3)]
    row = next(r for r in build(items).coverage_response()["rows"] if r["subtype"] == "sd_mi")
    assert row["support_level"] == 0 and row["inventory"]["status"] == "sebagian"


def test_kelas_bukti_cakupan_mengikuti_kelas_terendah_sumber():
    reg = build([cand("a:1", "SDN 1", "elementary_school", source="src-resmi", rank=0)])
    row = next(r for r in reg.coverage_response()["rows"] if r["subtype"] == "sd_mi")
    assert row["evidence_class"] == "synthetic" and row["source_ids"] == ["src-resmi"]


def test_run_missing_input_tanpa_registri_dan_computed_dengan_registri():
    empty = facility.run()
    assert empty["metrics"] == [] and empty["diagnostics"]["status"] == "missing_input"
    assert empty["diagnostics"]["reason_codes"] == ["registri_belum_dibangun"]
    reg = build([cand("a:1", "SDN 1", "elementary_school")])
    done = facility.run({"registry": reg})
    assert done["diagnostics"]["status"] == "computed" and done["diagnostics"]["aset"] == 1
    assert done["diagnostics"]["per_subjenis"]["pendidikan/sd_mi"] == 1
    built = facility.run({"candidates": [cand("a:1", "SDN 1", "elementary_school")], "sources": SOURCES,
                          "boundary": boundary(), "snapshot_id": "snap-uji-2"})
    assert built["diagnostics"]["snapshot_id"] == "snap-uji-2"


def test_jarak_konflasi_default_dibaca_dari_defaults_dan_missing_input_menolak(monkeypatch):
    reg = build([cand("a:1", "SDN 1", "elementary_school")])
    assert reg.conflation_distance_m == 150
    monkeypatch.setattr(registry_module, "_default", lambda parameter_id: None)
    with pytest.raises(ValueError, match="missing_input"):
        build([cand("a:1", "SDN 1", "elementary_school")])


def test_dump_dapat_dibaca_balik_sebagai_json_dan_aset_lolos_skema():
    reg = build([cand("a:1", "SDN 1", "elementary_school")])
    data = json.loads(reg.dump())
    assert data["snapshot_id"] == "snap-uji-1" and data["katalog_versi"].startswith("katalog-keluarga-")
    v4.validate("FacilityAsset", data["aset"][0]["asset"])


# -- perbaikan tinjauan data/hukum -----------------------------------------------------------

@pytest.mark.parametrize("nama", ["Klinik dr. Nur Rochim", "Klinik Dr Henry", "Miago pak joko", "Klinik Hj. Siti",
                                  "Klinik Bidan Ani", "Praktik bu Ratna", "Klinik drg. Wawan"])
def test_nama_orang_di_posisi_mana_pun_pada_klinik_tidak_disimpan(nama):
    reg = build([cand("a:1", nama, "clinic"), cand("a:2", "Klinik Sehat Sentosa", "clinic", lon=110.07)])
    names = sorted(e.asset["name"] for e in reg.entries)
    assert names == sorted([registry_module.PRIVATE_NAME, "Klinik Sehat Sentosa"]), nama
    dump = reg.dump().decode()
    for kata in ("Rochim", "Henry", "joko", "Siti", "Ani", "Ratna", "Wawan"):
        assert kata not in dump


def test_nama_institusi_bergelar_tokoh_dan_nama_usaha_biasa_tidak_disamarkan():
    reg = build([cand("a:1", "RSUD dr. Soeselo", "hospital"), cand("a:2", "Klinik Mitra Husada", "clinic", lon=110.07),
                 cand("a:3", "Apotek Kimia Farma", "pharmacy", lon=110.08)])
    assert sorted(e.asset["name"] for e in reg.entries) == ["Apotek Kimia Farma", "Klinik Mitra Husada",
                                                            "RSUD dr. Soeselo"]


def test_observed_status_bawaan_asumsi_dan_teramati_hanya_dengan_bukti():
    from kendal.data.collectors.fasilitas.common import candidate_from_values, make_record
    plain = candidate_from_values(make_record("t", "l", object_ref="x:1", source_id="src-osm", name="SDN 1",
                                              category="elementary_school", lon=110.05, lat=-7.05).values)
    seen = candidate_from_values(make_record("t", "l", object_ref="x:2", source_id="src-resmi", name="SDN 2 Lain",
                                             category="elementary_school", lon=110.07, lat=-7.05,
                                             verified_at="2026-12-01").values)
    assert (plain.observed_status, seen.observed_status) == ("asumsi", "teramati")
    reg = build([plain])
    assert [e.asset["observed_status"] for e in reg.entries] == ["asumsi"]
    assert all(s["status"] == "tidak_diketahui" for s in reg.services())


def test_detail_membawa_penerbit_atribusi_dan_penanda_lisensi_campuran_tanpa_kesimpulan_hukum():
    reg = build([cand("o:1", "SDN 1 Ngabean", "elementary_school", source="src-osm", rank=1),
                 cand("o:2", "SDN 1 Ngabean", "elementary_school", source="src-ov", rank=2, lon=110.0501)])
    entry = reg.entries[0]
    detail = reg.facility_detail(entry.asset["asset_id"], with_attribution=True)
    by_id = {s["source_id"]: s for s in detail["sources"]}
    assert by_id["src-osm"]["attribution"] == "© OpenStreetMap contributors (ODbL 1.0)"
    assert by_id["src-osm"]["publisher"] == "OpenStreetMap / Geofabrik"
    assert "Overture Maps Foundation" in by_id["src-ov"]["attribution"]
    assert detail["license_review"]["status"] == "perlu_ditinjau_pemilik"
    assert detail["license_review"]["licenses"] == ["CDLA-Permissive-2.0", "ODbL 1.0"]
    assert "boleh" not in json.dumps(detail["license_review"], ensure_ascii=False)
    v4.validate("FacilityDetail", reg.facility_detail(entry.asset["asset_id"]), api=True)  # bentuk API tetap sah
    dumped = json.loads(reg.dump())
    assert dumped["tinjauan_lisensi"]["status"] == "perlu_ditinjau_pemilik"
    assert dumped["atribusi_sumber"]["src-osm"]["atribusi"].startswith("© OpenStreetMap")


def test_lisensi_seragam_tidak_ditandai_perlu_tinjauan():
    reg = build([cand("o:1", "SDN 1 Ngabean", "elementary_school", source="src-osm", rank=1)])
    assert json.loads(reg.dump())["tinjauan_lisensi"]["status"] == "seragam"


def test_ambang_support_level_dibaca_dari_defaults_dengan_status_usulan(monkeypatch):
    rule = registry_module.support_rule()
    assert rule["parameter_id"] == "support_inventory_geocoded_share"
    assert rule["value"] == v4.default("support_inventory_geocoded_share") == 0.9 and rule["status"] == "usulan"
    assert json.loads(build([cand("a:1", "SDN 1", "elementary_school")]).dump())["aturan_support_level"] == rule
    # 9 dari 10 di dalam batas (0.9) naik; 8 dari 10 tidak. Ambang diubah lewat defaults, bukan konstanta.
    inside = [cand(f"s:{i}", f"SD Negeri {i}", "elementary_school", lon=110.01 + i * 0.005) for i in range(9)]
    outside = lambda n: [cand(f"x:{i}", f"SD Luar {i}", "elementary_school", lon=111.0) for i in range(n)]
    def level(reg):
        return next(f["support_level"] for f in reg.catalog_response()["families"] if f["family_id"] == "pendidikan")
    assert level(build(inside + outside(1))) == 1
    assert level(build(inside + outside(5))) == 0
    changed = {"parameters": [{**p, "value": 0.5} if p["parameter_id"] == "support_inventory_geocoded_share" else p
                              for p in v4.defaults()["parameters"]]}
    monkeypatch.setattr(registry_module, "_defaults", lambda: changed)
    assert registry_module.support_rule()["value"] == 0.5
    assert level(build(inside + outside(5))) == 1


def test_sapaan_pak_pada_usaha_salah_kategori_non_kesehatan_juga_disamarkan_tetapi_nama_lembaga_tidak():
    reg = build([cand("a:1", "Miago pak joko", "middle_school"),
                 cand("a:2", "SDN 1 Ngabean", "elementary_school", lon=110.07),
                 cand("a:3", "TK Ibu Pertiwi", "preschool", lon=110.08)])
    assert sorted(e.asset["name"] for e in reg.entries) == sorted(
        [registry_module.PRIVATE_NAME, "SDN 1 Ngabean", "TK Ibu Pertiwi"])
    assert "joko" not in reg.dump().decode()
