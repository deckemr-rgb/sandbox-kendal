import json
import math

import numpy as np
import pytest
from scipy.sparse import csgraph

from kendal.data.collectors.jaringan import NetworkBuilder, ProfilKecepatan, RoadNetwork, WaySpec
from kendal_v4_ks13_support import REPO

R = 6371008.8


def _fixture():
    return json.loads((REPO / "contracts" / "fixtures" / "kendal-v4" / "f-acc-2.json").read_text(encoding="utf-8"))["network"]


def _times(net, sources):
    rows = net.shortest_times(net.label_index(sources))
    return {s: {label: (None if math.isinf(v) else v) for label, v in zip(net.node_label, row)}
            for s, row in zip(sources, rows)}


def test_graf_menghasilkan_waktu_terpendek_fixture_f_acc_2_lima_simpul():
    network = _fixture()
    net = RoadNetwork.from_edge_list(network["input"]["nodes"], network["input"]["edges"])
    got = _times(net, network["input"]["sources"])
    for source, row in network["expected"]["time_min"].items():
        for label, minutes in row.items():
            assert got[source][label] == pytest.approx(minutes, abs=1e-9, rel=0)


def test_graf_simpul_tak_terhubung_fixture_menjadi_tak_terjangkau():
    case = _fixture()["edge_cases"][0]
    net = RoadNetwork.from_edge_list(case["input"]["nodes"], case["input"]["edges"])
    got = _times(net, case["input"]["sources"])["N1"]
    assert got["N5"] is None
    assert [label for label, v in got.items() if v is None] == case["expected"]["unreachable"]
    for label, minutes in case["expected"]["time_min"]["N1"].items():
        if minutes is not None:
            assert got[label] == pytest.approx(minutes, abs=1e-9, rel=0)


def test_busur_sejajar_diambil_yang_terkecil_bukan_dijumlahkan():
    net = RoadNetwork.from_edge_list(["A", "B"], [{"a": "A", "b": "B", "minutes": 5}, {"a": "A", "b": "B", "minutes": 3}])
    graph = net.csr()
    assert graph[0, 1] == 3 and graph[1, 0] == 3
    assert graph.nnz == 2


def test_ruas_berbobot_nol_atau_negatif_ditolak():
    with pytest.raises(ValueError):
        RoadNetwork.from_edge_list(["A", "B"], [{"a": "A", "b": "B", "minutes": 0}])
    with pytest.raises(ValueError):
        RoadNetwork.from_edge_list(["A"], [{"a": "A", "b": "Z", "minutes": 1}])


def _two_ways():
    b = NetworkBuilder()
    # Satu ruas utara-selatan (panjang tepat R * 0,01 derajat), satu searah, satu dengan maxspeed.
    b.add_way(WaySpec("w:1", "primary", "both", None, ((1, 110.0, -7.00), (2, 110.0, -7.01))))
    b.add_way(WaySpec("w:2", "tertiary_link", "forward", 50, ((2, 110.0, -7.01), (3, 110.0, -7.02))))
    return b.build()


def test_panjang_dan_menit_dihitung_tangan_dari_kecepatan_kelas():
    net = _two_ways()
    length = R * math.radians(0.01)  # Δlon = 0 sehingga haversine = busur lintang
    assert net.seg_len_m[0] == pytest.approx(length, abs=1e-6, rel=0)
    minutes = net.segment_minutes()
    assert minutes[0] == pytest.approx(length / (40_000 / 60), abs=1e-9, rel=0)  # primary 40 km/jam
    assert minutes[1] == pytest.approx(length / (50_000 / 60), abs=1e-9, rel=0)  # tag maxspeed 50 didahulukan


def test_kecepatan_kelas_tak_terdaftar_memakai_bawaan_berlabel_usulan():
    profil = ProfilKecepatan()
    assert profil.speed("motorway_link") == (70.0, "tabel_kelas")
    assert profil.speed("track") == (20.0, "bawaan_kelas_tak_terdaftar")
    assert profil.speed("residential", 33) == (33.0, "tag_maxspeed")
    assert profil.status == "usulan" and profil.agreed_by is None
    assert "bukan fakta" in profil.describe()["catatan"]
    lambat = ProfilKecepatan(kecepatan={"primary": 20})
    net = _two_ways()
    assert net.segment_minutes(lambat)[0] == pytest.approx(2 * net.segment_minutes()[0], abs=1e-9, rel=0)


def test_arah_searah_dan_penutupan_ruas_memengaruhi_keterjangkauan():
    net = _two_ways()
    refs = {int(r): i for i, r in enumerate(net.node_ref)}
    dist = net.shortest_times([refs[1], refs[3]])
    assert np.isfinite(dist[0][refs[3]])          # 1 -> 2 (dua arah) -> 3 (searah maju)
    assert np.isinf(dist[1][refs[2]])             # 3 -> 2 tidak boleh melawan arah
    assert np.isfinite(dist[1][refs[3]]) and dist[1][refs[3]] == 0
    closed = net.shortest_times([refs[1]], blocked_ways=["w:2"])
    assert np.isinf(closed[0][refs[3]]) and np.isfinite(closed[0][refs[2]])


def test_simpan_dan_muat_menghasilkan_graf_dan_matriks_identik(tmp_path):
    net = _two_ways()
    net.save(tmp_path / "graf", meta={"uji": True})
    loaded = RoadNetwork.load(tmp_path / "graf")
    for name in ("node_lon", "node_lat", "node_ref", "way_ids", "way_class", "way_dir", "seg_a", "seg_b", "seg_len_m"):
        assert np.array_equal(getattr(net, name), getattr(loaded, name)), name
    assert (net.csr() != loaded.csr()).nnz == 0
    meta = json.loads((tmp_path / "graf" / "graf.meta.json").read_text(encoding="utf-8"))
    assert meta["format"] == "kendal-jaringan-graf/1" and meta["meta"] == {"uji": True}


def test_matriks_dapat_dibaca_scipy_csgraph_langsung():
    net = _two_ways()
    graph = net.csr()
    assert graph.shape == (3, 3) and graph.nnz == 3  # 2 busur dua arah + 1 searah
    dist = csgraph.dijkstra(graph, directed=True, indices=0)
    assert dist[2] == pytest.approx(net.segment_minutes().sum(), abs=1e-9, rel=0)


def test_ruas_berkoordinat_sama_tidak_membuat_segmen_nol():
    b = NetworkBuilder()
    b.add_way(WaySpec("w:z", "residential", "both", None, ((1, 110.0, -7.0), (1, 110.0, -7.0), (2, 110.0, -7.001))))
    net = b.build()
    assert net.n_segments == 1 and net.seg_len_m[0] > 0
