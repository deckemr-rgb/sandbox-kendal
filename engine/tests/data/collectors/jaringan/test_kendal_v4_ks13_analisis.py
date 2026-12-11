import json
import math

import numpy as np
import pytest

from kendal.data.collectors.jaringan import analisis_revc, tulis_hasil
from kendal.data.collectors.jaringan.laporan import margin_km
from kendal_v4_ks13_support import DESA, write_admin, write_revc

R = 6371008.8


@pytest.fixture
def hasil(tmp_path):
    geography, _ = write_revc(tmp_path / "revc")
    admin = write_admin(tmp_path / "admin")
    return analisis_revc(geography, admin_dir=admin)


def test_jumlah_simpul_segmen_komponen_dihitung_tangan(hasil):
    lap = hasil.laporan
    # simpul ref 1,2,3,4,5,6 (utama) + 10,11 (terpisah); segmen 2+1+1+1+1 = 6; busur 4+2+1+2+2 = 11
    assert (lap["simpul"], lap["segmen"], lap["way"], lap["busur_terarah"]) == (8, 6, 5, 11)
    assert lap["komponen_lemah"] == 2
    assert lap["komponen_utama"]["simpul"] == 6 and lap["komponen_utama"]["way"] == 4


def test_ruas_terputus_dilaporkan_sebagai_batas_analisis(hasil):
    cut = hasil.laporan["ruas_terputus"]
    assert cut["komponen"] == 1 and cut["way"] == 1
    assert cut["per_kelas_way"] == {"track": 1}
    # ruas osm:way/105: (110.10,-7.10) -> (110.11,-7.10); jarak haversine analitik
    phi = math.radians(-7.10)
    expected = 2 * R * math.asin(math.cos(phi) * math.sin(math.radians(0.01) / 2)) / 1000
    assert cut["panjang_km"] == pytest.approx(expected, abs=1e-3, rel=0)  # laporan membulatkan ke 3 desimal km
    assert cut["terpanjang"][0]["simpul"] == 2


def test_komponen_kuat_membedakan_ruas_searah(hasil):
    strong = hasil.laporan["komponen_kuat"]
    assert strong["jumlah"] == 3 and strong["terbesar_simpul"] == 5
    assert strong["simpul_komponen_utama_di_luar_kuat_terbesar"] == 1  # simpul ref 5, hanya dapat dimasuki


def test_status_desa_terhubung_terputus_dan_tanpa_ruas(hasil):
    status = {row["kode_desa"]: row["status"] for row in hasil.laporan["desa"]["baris"]}
    assert status == {DESA[0]: "terhubung_komponen_utama", DESA[1]: "terhubung_komponen_utama",
                      DESA[2]: "hanya_komponen_terputus", DESA[3]: "tanpa_ruas_di_graf"}
    assert hasil.laporan["desa"]["per_status"]["tanpa_ruas_di_graf"] == 1


def test_margin_penyangga_dibandingkan_target_15_km(hasil):
    pen = hasil.laporan["penyangga"]
    assert pen["target_km"] == 15.0
    assert pen["margin_km"]["barat"] == 0.0
    assert pen["margin_km"]["selatan"] == pytest.approx(R * math.radians(0.1) / 1000, abs=5e-3, rel=0)
    assert pen["margin_km"]["timur"] < 0 and pen["margin_km"]["utara"] < 0
    assert pen["kurang_dari_target"] == ["barat", "selatan", "timur", "utara"]


def test_margin_km_bertanda_negatif_bila_graf_tidak_menutup_kabupaten():
    margins = margin_km((110.0, -7.0, 110.2, -6.8), (109.9, -7.1, 110.3, -6.7))
    assert all(v > 0 for v in margins.values())
    margins = margin_km((110.0, -7.0, 110.2, -6.8), (110.05, -7.0, 110.2, -6.8))
    assert margins["barat"] < 0


def test_kecepatan_kelas_tak_terdaftar_dicatat_bukan_diam_diam(hasil):
    speed = hasil.laporan["kecepatan"]
    assert speed["kelas_memakai_bawaan"] == ["track"]
    assert speed["dasar_per_way"] == {"bawaan_kelas_tak_terdaftar": 1, "tabel_kelas": 3, "tag_maxspeed": 1}
    assert hasil.profil.status == "usulan"


def test_cek_silang_terhadap_manifes_revc_dan_hash(hasil, tmp_path):
    assert hasil.cek_silang["cocok_route_ways"] and hasil.cek_silang["cocok_fitur"]
    geography, _ = write_revc(tmp_path / "revc2", tamper=True)
    with pytest.raises(ValueError, match="Hash muatan REV-C"):
        analisis_revc(geography, admin_dir=write_admin(tmp_path / "admin2"))


def test_lapisan_tersedia_dan_kosong_memuat_versi_tanggal_dan_alasan(hasil):
    rows = {row["lapisan"]: row for row in hasil.lapisan}
    assert rows["jaringan_jalan"]["status"] == "tersedia" and rows["jaringan_jalan"]["versi"] == "2026-11-29"
    assert rows["jaringan_jalan"]["tanggal_data"] == "2026-11-29" and rows["jaringan_jalan"]["lisensi"] == "ODbL 1.0"
    assert rows["penutup_lahan"]["jumlah"] == 3 and rows["penutup_lahan"]["tanggal_data"] == "2022-11-03"
    assert rows["bangunan_osm"]["jumlah"] == 3 and "1 bangunan" in rows["bangunan_osm"]["catatan"]
    for name in ("bahaya_banjir_rob", "zonasi_rtrw_rdtr", "kelerengan_demnas", "rob_kenaikan_muka_laut"):
        assert rows[name]["status"] == "kosong" and rows[name]["jumlah"] is None and rows[name]["alasan"]
        assert rows[name]["versi"] is None and rows[name]["tanggal_data"] is None  # tidak dikarang


def test_ringkasan_lahan_dan_bangunan_dihitung_tangan(hasil):
    from kendal.data.collectors.jaringan.analisis import ringkasan_lapisan_lahan_bangunan
    ring = ringkasan_lapisan_lahan_bangunan(hasil)
    assert ring["penutup_lahan"]["kelas"] == [{"kode": "10", "nama": "Pepohonan", "sel": 2},
                                              {"kode": "50", "nama": "Lahan terbangun", "sel": 1}]
    assert ring["bangunan_osm"] == {"jumlah": 3, "dengan_tinggi": 1, "tanpa_desa": 1, "desa_dengan_bangunan": 1,
                                    "lisensi": ["ODbL 1.0"]}


def test_tulis_hasil_menyimpan_graf_yang_dapat_dimuat_dan_laporan(hasil, tmp_path):
    from kendal.data.collectors.jaringan import RoadNetwork
    graf, laporan = tulis_hasil(hasil, tmp_path / "out")
    net = RoadNetwork.load(tmp_path / "out")
    assert net.n_nodes == 8 and (net.csr() != hasil.network.csr()).nnz == 0
    document = json.loads(laporan.read_text(encoding="utf-8"))
    assert document["konektivitas"]["komponen_lemah"] == 2 and document["profil_kecepatan"]["status"] == "usulan"
    assert np.isfinite(net.shortest_times([0])[0]).sum() == 6  # simpul yang terjangkau dari ref 1
