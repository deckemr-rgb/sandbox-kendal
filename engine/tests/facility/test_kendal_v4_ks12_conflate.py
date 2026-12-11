"""Tes konflasi duplikat fasilitas (KS-12): jenis sama, nama ternormalisasi sama, jarak <= 150 m."""
import pytest

from kendal import contract_v4 as v4
from kendal.facility import group_items, haversine_m, normalize_name
from kendal_v4_ks12_support import cand
from kendal.facility.registry import _Work
from kendal.facility import catalog


def work(name, category="elementary_school", lon=110.05, lat=-7.05, ref=None, building=None):
    c = cand(ref or f"x:{name}:{lat}", name, category, lon=lon, lat=lat, building_ref=building)
    return _Work(c, [catalog.classify(category, name)])


def lat_at(meters):
    """Lintang yang jaraknya persis ``meters`` dari -7.05 (dicari dengan haversine, bukan tebakan)."""
    lo, hi = 0.0, 0.01
    for _ in range(80):
        mid = (lo + hi) / 2
        if haversine_m(110.05, -7.05, 110.05, -7.05 + mid) < meters:
            lo = mid
        else:
            hi = mid
    return -7.05 + lo


def test_jarak_konflasi_bawaan_150_m_dari_defaults_usulan():
    assert v4.default("conflation_distance_m") == 150
    item = next(i for i in v4.defaults()["parameters"] if i["parameter_id"] == "conflation_distance_m")
    assert item["status"] == "usulan"


def test_normalisasi_nama_memperluas_singkatan_dan_membuang_tanda_baca():
    assert normalize_name("SDN 1 Ngabean") == normalize_name("SD Negeri 1 Ngabean") == "sd negeri 1 ngabean"
    assert normalize_name("Rs. Suwondo  Kendal") == "rumah sakit suwondo kendal"
    assert normalize_name("PUSKESMAS Weleri-2") == "puskesmas weleri 2"
    assert normalize_name(None) == "" and normalize_name("") == ""


@pytest.mark.parametrize("meters,merged", [(149.0, True), (150.0, True), (151.0, False)])
def test_ambang_jarak_150_m_termasuk_sama_dengan_batas(meters, merged):
    items = [work("SD Negeri 1 Ngabean"), work("SDN 1 Ngabean", lat=lat_at(meters), ref="x:b")]
    assert haversine_m(110.05, -7.05, 110.05, items[1].lat) == pytest.approx(meters, abs=0.01)
    groups = group_items(items, distance_m=150)
    assert (len(groups) == 1) is merged


def test_jenis_berbeda_atau_nama_berbeda_tidak_digabung():
    a = work("Pusat Belajar 1", "elementary_school")
    assert len(group_items([a, work("Pusat Belajar 1", "kindergarten", ref="x:2")], distance_m=150)) == 2
    assert len(group_items([work("SD 1"), work("SD 2", ref="x:2")], distance_m=150)) == 2


def test_objek_tanpa_nama_tidak_digabung_berdasarkan_nama():
    assert len(group_items([work(None), work(None, ref="x:2")], distance_m=150)) == 2


def test_building_ref_sama_menggabung_walau_nama_dan_jenis_berbeda_dan_jauh():
    school = work("SDN 1 Ngabean", building="bld-1")
    shelter = work("Titik Kumpul Utama", "assembly_point", lat=lat_at(900.0), ref="x:2", building="bld-1")
    assert group_items([school, shelter], distance_m=150) == [[0, 1]]


def test_tautan_tunggal_merantai_pasangan_terdekat():
    items = [work("SD 1", lat=-7.05, ref="x:a"), work("SD 1", lat=lat_at(120.0), ref="x:b"),
             work("SD 1", lat=lat_at(240.0), ref="x:c")]
    assert group_items(items, distance_m=150) == [[0, 1, 2]]  # a-b dan b-c masing-masing <= 150 m


def test_jarak_missing_input_atau_negatif_ditolak():
    with pytest.raises(ValueError, match="missing_input"):
        group_items([work("SD 1")], distance_m=None)
    with pytest.raises(ValueError):
        group_items([work("SD 1")], distance_m=-1)
