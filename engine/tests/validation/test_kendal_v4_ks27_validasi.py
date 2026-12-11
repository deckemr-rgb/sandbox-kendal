"""KS-27: validasi dan performa. Nilai harapan dihitung tangan; data sintetis berlabel; tanpa skip/xfail."""
import hashlib
import inspect
from decimal import Decimal

from kendal import validation
from kendal.contract import CONTRACTS
from kendal.validation import ablation, audit, backtest, port


def kandidat_uji(i, **ubah):
    """Bentuk kandidat KS-14. Dibuat tes untuk menguji PEMILIH, bukan data historis nyata."""
    k = {"id_kandidat": f"uji-{i}", "kode": f"uji-{i}", "nama": f"proyek uji {i}", "jenis": "pembangunan", "fase": "selesai",
         "lokasi": "x", "lingkup": "x", "tahun_anggaran": 2020,
         "anggaran": {"nilai": "100"}, "realisasi": {"nilai": "100"}, "sumber_realisasi": "http://contoh.invalid/r",
         "data_pra_proyek": [{"periode": "2018", "nilai": "80"}]}
    k.update(ubah)
    return k


def test_tanda_tangan_run_dibekukan():
    assert str(inspect.signature(validation.run)) == "(context=None)"


def test_kandidat_nyata_ks14_nol_layak_dari_target_enam():
    nyata = backtest.muat_kandidat_nyata()
    assert nyata is not None and len(nyata) == 1
    laporan = backtest.jalankan_backtest(nyata, prediktor=lambda beku, ringkas: 0)
    assert (laporan["jumlah_kandidat"], laporan["jumlah_layak"], laporan["target"], laporan["kekurangan"]) == (1, 0, 6, 6)
    assert laporan["evidence_status"] == "bukti_tidak_cukup" and laporan["kesimpulan_akurasi"] is None
    assert laporan["status"] == "missing_input" and laporan["reason_codes"] == ["tidak_ada_proyek_layak"]
    alasan = next(iter(laporan["alasan_ditolak"].values()))
    assert set(alasan) == {"data_pra_proyek_tidak_ada", "kegiatan_rutin_bukan_intervensi"}


def test_sintetis_dan_realisasi_tanpa_sumber_ditolak():
    assert backtest.periksa_kelayakan(kandidat_uji(1, sintetis=True)) == (False, ["sintetis_bukan_bukti"])
    assert backtest.periksa_kelayakan(kandidat_uji(2, sumber_realisasi=None)) == (False, ["realisasi_tanpa_sumber"])
    assert backtest.periksa_kelayakan(kandidat_uji(3, data_pra_proyek=[])) == (False, ["data_pra_proyek_tidak_ada"])
    assert backtest.periksa_kelayakan(kandidat_uji(4, realisasi={"nilai": None}))[1] == ["realisasi_tanpa_nilai"]
    assert backtest.periksa_kelayakan(kandidat_uji(5)) == (True, [])


def test_lima_layak_menolak_kesimpulan_akurasi():
    daftar = [kandidat_uji(i) for i in range(5)] + [kandidat_uji(9, sintetis=True)]
    laporan = backtest.jalankan_backtest(daftar, prediktor=lambda beku, ringkas: "90")
    assert (laporan["jumlah_kandidat"], laporan["jumlah_layak"], laporan["kekurangan"]) == (6, 5, 1)
    assert laporan["evidence_status"] == "bukti_tidak_cukup" and laporan["status"] == "illustrative"
    assert laporan["kesimpulan_akurasi"] is None
    assert len(laporan["baris"]) == 5 and {b["label"] for b in laporan["baris"]} == {"illustrative"}
    assert laporan["alasan_ditolak"] == {"uji-9": ["sintetis_bukan_bukti"]}


def test_enam_layak_hitung_tangan_dan_prediktor_buta_realisasi():
    terlihat = []

    def prediktor(beku, ringkas):
        terlihat.append((beku, ringkas))
        beku.append("dirusak")  # salinan: tidak boleh mengubah kandidat
        return "90"

    daftar = [kandidat_uji(i) for i in range(5)] + [kandidat_uji(5, realisasi={"nilai": "200"})]
    laporan = backtest.jalankan_backtest(daftar, prediktor=prediktor)
    assert laporan["jumlah_layak"] == 6 and laporan["evidence_status"] == "terbatas" and laporan["status"] == "ok"
    # galat relatif: lima x |90-100|/100 = 0,1 dan satu x |90-200|/200 = 0,55; median = 0,1
    assert laporan["kesimpulan_akurasi"] == {"n": 6, "median_galat_relatif": "0.1000", "maks_galat_relatif": "0.5500"}
    assert all("realisasi" not in ringkas and "anggaran" not in ringkas for _, ringkas in terlihat)
    assert daftar[0]["data_pra_proyek"] == [{"periode": "2018", "nilai": "80"}]


def test_enam_layak_tanpa_prediktor_missing_input():
    laporan = backtest.jalankan_backtest([kandidat_uji(i) for i in range(6)])
    assert laporan["status"] == "missing_input" and laporan["reason_codes"] == ["prediktor_tidak_disediakan"]


def test_ablasi_deterministik_berlabel_dan_urutan_galat():
    a, b = ablation.jalankan_ablasi(), ablation.jalankan_ablasi()
    assert a == b and a["evidence_status"] == "illustrative" and a["tujuan"] == "uji_mekanisme_saja"
    assert a["n_latih"] + a["n_uji"] == 40
    mae = a["mae_uji"]
    assert mae["dengan_rute_kapasitas"] < mae["dengan_rute"] < mae["tanpa_rute_kapasitas"]
    assert a["hasil_negatif"] == []


def test_ablasi_melaporkan_hasil_negatif_bila_kapasitas_tak_mengikat():
    fixture = ablation.bangun_fixture()
    import math
    for z in fixture["zona"]:
        z["kapasitas"] = 10 ** 9
        z["terlayani"] = z["penduduk"] * 0.12 * math.exp(-z["menit"] / 18.0)
    hasil = ablation.jalankan_ablasi(fixture)
    assert "hasil_negatif:dengan_rute_kapasitas_tidak_lebih_baik_dari_dengan_rute" in hasil["hasil_negatif"]


def zona_kandidat():
    out = []
    for t in audit.TIPE:
        for d in audit.KEPADATAN:
            for j in range(2):
                out.append({"zona_id": f"{t}-{d}-{j}", "tipe": t, "kepadatan": d})
    return out  # 18 zona, 9 sel


def test_rencana_audit_15_zona_minimal_satu_per_sel():
    rencana = audit.rencana_zona(zona_kandidat())
    assert rencana["status"] == "ok" and len(rencana["zona"]) == 15 and len(set(rencana["zona"])) == 15
    assert rencana["sel_terisi"] == 9 and len(rencana["per_sel"]) == 9 and min(rencana["per_sel"].values()) >= 1
    assert rencana == audit.rencana_zona(list(reversed(zona_kandidat())))


def test_rencana_audit_kurang_dari_15_missing_input():
    rencana = audit.rencana_zona(zona_kandidat()[:14])
    assert rencana["status"] == "missing_input" and rencana["reason_codes"] == ["zona_kandidat_kurang_dari_minimum"]
    rusak = zona_kandidat()[:17] + [{"zona_id": "x", "tipe": "gunung", "kepadatan": "tinggi"}]
    assert audit.rencana_zona(rusak)["dikeluarkan"] == {"x": "tipe_atau_kepadatan_tidak_sah"}


def test_lembar_isian_kosong_dan_penilaian_tanpa_isian_belum_teruji():
    peta = {"a": ("pesisir", "tinggi"), "b": ("dataran", "rendah")}
    baris = audit.lembar_isian_csv(["a", "b"], peta).splitlines()
    assert baris[0].split(",") == list(audit.LEMBAR_KOLOM) and len(baris) == 3
    assert baris[1].startswith("a,pesisir,tinggi,") and baris[1].replace(",", "") == "apesisirtinggi"
    nilai = audit.nilai_audit([])
    assert nilai["status"] == "menunggu_audit_manusia" and len(nilai["kelompok"]) == 9
    assert {g["status"] for g in nilai["kelompok"].values()} == {"belum_teruji"}
    assert {g["rekomendasi"] for g in nilai["kelompok"].values()} == {"dibatasi"}


def test_penilaian_audit_hitung_tangan():
    def b(lo, hi, obs, model, nyata):
        return {"tipe": "pesisir", "kepadatan": "tinggi", "interval_bawah": lo, "interval_atas": hi, "nilai_teramati": obs,
                "menit_rute_model": model, "menit_rute_teramati": nyata}
    nilai = audit.nilai_audit([b(8, 12, 10, 10, 8), b(8, 12, 13, 5, 9), b(0, 5, 4, 6, 6)], target_nominal=0.9)
    grup = nilai["kelompok"]["pesisir|tinggi"]
    assert grup["status"] == "teruji" and grup["n"] == 3
    assert abs(grup["cakupan_empiris"] - 2 / 3) < 1e-12          # 2 dari 3 dalam interval
    assert abs(grup["galat_rute_mae_menit"] - 2.0) < 1e-12        # (2 + 4 + 0) / 3
    assert abs(grup["bias_rute_menit"] - (-2 / 3)) < 1e-12        # (+2 -4 +0) / 3
    assert nilai["kelompok"]["dataran|rendah"]["status"] == "belum_teruji" and nilai["status"] == "dinilai"


def test_baseline_kendal_kumai_dipisah_dan_satuan_tak_dijumlahkan():
    hasil = port.baseline_kendal_kumai([
        {"segmen": "penyeberangan_kendal_kumai", "satuan": "kendaraan", "nilai": "1200"},
        {"segmen": "penyeberangan_kendal_kumai", "satuan": "kendaraan", "nilai": "800"},
        {"segmen": "penyeberangan_kendal_kumai", "satuan": "ton", "nilai": "10"},
        {"segmen": "angkutan_niaga", "satuan": "ton", "nilai": "5000"},
        {"segmen": "lain", "satuan": "ton", "nilai": "1"}])
    assert hasil["per_segmen"] == {"penyeberangan_kendal_kumai": {"kendaraan": "2000", "ton": "10"}, "angkutan_niaga": {"ton": "5000"}}
    assert len(hasil["ditolak"]) == 1
    assert port.baseline_kendal_kumai([])["reason_codes"] == ["data_kendal_kumai_belum_dikumpulkan"]


def test_baseline_kendal_kumai_nyata_belum_ada():
    nyata = port.baseline_nyata()
    assert nyata["status"] == "missing_input" and nyata["reason_codes"] == ["data_kendal_kumai_belum_dikumpulkan"]


def test_tiga_variabel_hitung_tangan_dan_penolakan():
    ok = port.tiga_variabel("100", "150", "80", "ton/tahun")
    assert (ok["status"], ok["permintaan_tak_terlayani"], ok["utilisasi"]) == ("ok", "70", "0.8000")
    assert port.tiga_variabel("100", "150", "120", "t")["reason_codes"] == ["volume_dilayani_melebihi_kapasitas"]
    assert port.tiga_variabel("100", "70", "80", "t")["reason_codes"] == ["volume_dilayani_melebihi_permintaan"]
    kosong = port.tiga_variabel("100", None, None, "t")
    assert kosong["status"] == "missing_input" and kosong["reason_codes"] == ["permintaan_tidak_tersedia", "volume_dilayani_tidak_tersedia"]


def test_tiga_variabel_nyata_dilayani_tidak_dikarang():
    nyata = port.tiga_variabel_nyata()
    assert nyata["status"] == "missing_input" and nyata["reason_codes"] == ["volume_dilayani_tidak_tersedia"]
    assert nyata["tersedia"] == {"kapasitas_terpasang": "250000", "permintaan": "333040"}
    assert nyata["asal"]["volume_dilayani"] == "tidak_ada_data_aktual"


def test_kargo_pindahan_vs_baru():
    hasil = port.pisah_kargo("100", {"33.74": "30", "outside-33": "20"})
    assert (hasil["kargo_pindahan"], hasil["kargo_baru"]) == ("50", "50")
    assert port.pisah_kargo("100", {"a": "101"})["reason_codes"] == ["pindahan_melebihi_volume_proyek"]
    assert port.pisah_kargo("100", {})["kargo_baru"] == "100"
    assert port.pisah_kargo(None, {})["status"] == "missing_input"


def test_akurasi_ekstraksi_dokumen_sintetis_bukan_dokumen_nyata():
    hasil = port.akurasi_ekstraksi_sintetis()
    assert hasil["dokumen_nyata"] is False and hasil["evidence_status"] == "illustrative"
    # 11 medan x 2 dokumen lengkap + 3 medan (dokumen ragu) + 1 medan (tanpa satuan) = 26 kasus
    assert hasil["jumlah_kasus"] == 26 and hasil["nilai_salah"] == 0 and hasil["abstain_keliru"] == 0
    assert hasil["benar"] + hasil["abstain_benar"] == 26


def test_run_tidak_mengubah_hasil_pelabuhan_dan_melapor_jujur():
    berkas = [CONTRACTS / "kendal" / n for n in ("port-portfolio-ph1.json", "port-calibration-v1.json", "port-actuals-audit-2026-12-06.json")]
    sebelum = [hashlib.sha256(p.read_bytes()).hexdigest() for p in berkas]
    hasil = validation.run({"kandidat": []})
    assert [hashlib.sha256(p.read_bytes()).hexdigest() for p in berkas] == sebelum
    d = hasil["diagnostics"]
    assert d["backtest"]["jumlah_layak"] == 0 and d["backtest"]["target"] == 6 and d["backtest"]["kesimpulan_akurasi"] is None
    assert d["audit_lapangan"]["status"] == "menunggu_audit_manusia" and d["ablasi"]["evidence_status"] == "illustrative"
    assert d["pelabuhan"]["kalibrasi_operasi"]["status"] == "missing_input"
    assert hasil["metrics"] == []


def test_status_keseluruhan_missing_input_dengan_alasan_dan_tanpa_metrik():
    hasil = validation.run()
    d = hasil["diagnostics"]
    assert hasil["metrics"] == [] and d["status"] == "missing_input"
    assert d["backtest"]["jumlah_layak"] == 0
    assert {"audit_lapangan_menunggu_manusia", "pelabuhan_baseline_kendal_kumai_nyata_missing_input",
            "pelabuhan_tiga_variabel_nyata_missing_input", "pelabuhan_kalibrasi_operasi_missing_input"} <= set(d["reason_codes"])
