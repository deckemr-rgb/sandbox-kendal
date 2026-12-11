from urllib.parse import parse_qs, urlsplit

import pytest

from kendal.data.collectors.jaringan.overpass import build_query, build_url, expand_bbox, parse_overpass, plan_tiles
from kendal_v4_ks13_support import overpass_recording


def test_rencana_sel_menutup_target_dan_melewati_yang_sudah_tercakup():
    tiles = plan_tiles((0.0, 0.0, 0.25, 0.15), (0.0, 0.0, 0.2, 0.1), sel_derajat=0.1)
    # 3 x 2 sel; dua sel baris pertama berada seluruhnya di dalam kotak tercakup
    assert [t.tile_id for t in tiles] == ["002-000", "000-001", "001-001", "002-001"]
    last = tiles[-1]
    assert (last.south, last.west, last.north, last.east) == (0.1, 0.2, 0.15, 0.25)


def test_tanpa_kotak_tercakup_semua_sel_direncanakan():
    assert len(plan_tiles((0.0, 0.0, 0.25, 0.15), None, sel_derajat=0.1)) == 6


def test_perluasan_15_km_dihitung_tangan():
    minx, miny, maxx, maxy = expand_bbox((110.0, -7.0, 110.2, -6.8), 15)
    assert miny == pytest.approx(-7.0 - 15 / 111.32, abs=1e-9, rel=0)
    assert maxy == pytest.approx(-6.8 + 15 / 111.32, abs=1e-9, rel=0)
    # lintang tengah -6,9: lebar bujur 15 km = 15 / (111,32 cos 6,9 derajat)
    assert 110.0 - minx == pytest.approx(0.13573, abs=2e-5, rel=0)


def test_kueri_berbatas_kotak_dan_url_dapat_dibaca_balik():
    tile = plan_tiles((0.0, 0.0, 0.25, 0.15), None)[3]
    query = build_query(tile)
    assert "[bbox:0.1,0.0,0.15,0.1]" in query and "out body qt" in query and "footway" in query
    url = build_url(tile)
    assert url.startswith("https://overpass-api.de/api/interpreter?data=")
    assert parse_qs(urlsplit(url).query)["data"] == [query]


def test_parse_menyaring_jalan_kendaraan_arah_dan_maxspeed():
    ways, summary = parse_overpass(overpass_recording())
    assert [w.way_id for w in ways] == ["osm:way/7001"]
    way = ways[0]
    assert (way.kelas, way.arah, way.maxspeed, way.sumber) == ("secondary", "both", 60.0, "overpass")
    assert [p[0] for p in way.points] == [9001, 9002, 9003]
    assert summary["dilewati"] == {"bukan_jalan_kendaraan": 1, "simpul_hilang_atau_kurang_dari_dua": 1}
    assert summary["timestamp_osm_base"] == "2026-12-10T00:00:00Z"


def test_parse_oneway_kebalikan_roundabout_dan_akses_pribadi():
    doc = {"elements": [
        {"type": "node", "id": 1, "lat": 0, "lon": 0}, {"type": "node", "id": 2, "lat": 0, "lon": 0.001},
        {"type": "way", "id": 1, "nodes": [1, 2], "tags": {"highway": "primary", "oneway": "-1"}},
        {"type": "way", "id": 2, "nodes": [1, 2], "tags": {"highway": "primary", "junction": "roundabout"}},
        {"type": "way", "id": 3, "nodes": [1, 2], "tags": {"highway": "primary", "access": "private"}},
        {"type": "way", "id": 4, "nodes": [1, 2], "tags": {"highway": "service", "service": "driveway"}},
        {"type": "way", "id": 5, "nodes": [1, 2], "tags": {"highway": "residential", "maxspeed": "3"}}]}
    ways, _ = parse_overpass(doc)
    assert {w.way_id: (w.arah, w.maxspeed) for w in ways} == {
        "osm:way/1": ("reverse", None), "osm:way/2": ("forward", None), "osm:way/5": ("both", None)}
