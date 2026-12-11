"""Tes validasi titik terhadap batas Kendal dan jarak (KS-12)."""
import json
import math

import pytest
from shapely.geometry import box

from kendal import contract_v4 as v4
from kendal.facility import Boundary, haversine_m
from kendal.facility.geo import DESA_PATH, DI_DALAM, DI_LAUT, DI_LUAR, PENYANGGA
from kendal_v4_ks12_support import A, B, boundary


def test_haversine_satu_derajat_lintang_dan_titik_sama():
    assert haversine_m(110.0, -7.0, 110.0, -7.0) == 0
    assert haversine_m(110.0, -7.0, 110.0, -6.0) == pytest.approx(111_195, abs=50)


def test_titik_dalam_batas_mendapat_kode_desa():
    result = boundary().classify(110.05, -7.05)
    assert (result.status, result.admin_code) == (DI_DALAM, A)
    assert boundary().classify(110.15, -7.05).admin_code == B


def test_titik_pada_garis_batas_dua_desa_memakai_kode_terkecil():
    assert boundary().classify(110.10, -7.05).admin_code == min(A, B)


def test_titik_di_luar_batas_ditolak_dan_tidak_punya_kode():
    for lon, lat in ((110.30, -7.05), (110.05, -6.90), (0.0, 0.0)):
        result = boundary().classify(lon, lat)
        assert result.status == DI_LUAR and result.admin_code is None


def test_titik_di_laut_hanya_bila_topeng_laut_diberikan():
    sea = box(110.0, -6.99, 110.2, -6.5)
    assert boundary().classify(110.05, -6.9).status == DI_LUAR
    assert boundary(sea=sea).classify(110.05, -6.9).status == DI_LAUT


def test_penyangga_lintas_batas_ditandai_bukan_dalam_batas():
    near = boundary(buffer_m=5000).classify(110.05, -6.98)
    assert near.status == PENYANGGA and near.admin_code is None
    assert boundary(buffer_m=5000).classify(110.05, -6.5).status == DI_LUAR


@pytest.mark.parametrize("lon,lat", [(float("nan"), -7.0), (float("inf"), -7.0), (200.0, -7.0), (110.0, 95.0),
                                     ("x", -7.0), (None, None)])
def test_koordinat_tidak_sah_ditolak(lon, lat):
    assert boundary().classify(lon, lat).status == DI_LUAR


def test_kode_desa_celah_pembulatan_memakai_desa_terdekat_dalam_toleransi():
    villages = [(A, box(110.00, -7.10, 110.0999, -7.00))]  # celah 0,0001 derajat (~11 m) di tepi timur
    gap = Boundary.from_villages(villages, county=box(110.0, -7.1, 110.2, -7.0))
    assert gap.classify(110.10, -7.05).admin_code == A
    assert gap.classify(110.15, -7.05).admin_code is None  # terlalu jauh dari desa mana pun


def test_batas_default_repo_memuat_286_desa_dengan_kode_sah():
    data = json.loads(DESA_PATH.read_text(encoding="utf-8"))
    assert len(data) == 286 and {code for code, _ in data} == set(v4.admin_codes())


def test_batas_default_pusat_desa_jatuh_di_desanya_sendiri_dan_luar_kendal_ditolak():
    default = Boundary.load_default()
    index = json.loads((v4.CONTRACTS / "county" / "geography-index.json").read_text(encoding="utf-8"))
    hits = sum(default.classify(d["centroidLon"], d["centroidLat"]).admin_code == d["id"] for d in index["desa"])
    inside = sum(default.classify(d["centroidLon"], d["centroidLat"]).status == DI_DALAM for d in index["desa"])
    assert inside == 286
    assert hits >= 270  # pusat BIG berada di dalam poligonnya; sisanya terdekat pada desa bersebelahan
    for lon, lat in ((110.42, -6.99), (110.30, -6.55), (109.5, -7.0)):  # Semarang, Laut Jawa, Pekalongan-Batang
        assert default.classify(lon, lat).status == DI_LUAR
    assert not math.isnan(default.county.area)
