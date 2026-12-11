import pytest

from kendal.data.collectors.ekonomi.privasi import pindai_baris, pindai_nilai_pribadi, tangani_penyedia
from kendal.data.collectors.ekonomi.proyek import (
    KandidatDitolak, kelayakan_k18, ringkas_kandidat, susun_kandidat,
)
from kendal.data.collectors.ekonomi.sektor import (
    KODE_PDRB, periksa_pemetaan, pisah_kode_nama, status_turunan,
)

# -- privasi -------------------------------------------------------------------------------------


@pytest.mark.parametrize("nama", ["PT Maju Uji", "CV. Karya Uji", "UD Sinar Uji", "Koperasi Tani Uji",
                                  "KSO Uji - Anu", "Perumda Air Uji", "PT. Beton Uji (Persero)", "Bank Uji"])
def test_badan_usaha_disimpan(nama):
    nilai, jenis, kode = tangani_penyedia(nama)
    assert (nilai, jenis, kode) == (nama, "badan_usaha", None)


@pytest.mark.parametrize("nama", ["Budi Santoso", "SITI AMINAH", "Ahmad", "H. Mulyono", "PTSantoso"])
def test_nama_perorangan_dikosongkan(nama):
    assert tangani_penyedia(nama) == (None, "perorangan_disamarkan", "penyedia_perorangan_disamarkan")


def test_penyedia_kosong_bukan_perorangan():
    assert tangani_penyedia(None) == (None, "tidak_ada", None)
    assert tangani_penyedia("   ") == (None, "tidak_ada", None)


@pytest.mark.parametrize("teks, jenis", [
    ("3324011234567890", "nik"), ("NIK 3324 0112 3456 7890", "nik"), ("3324-0112-3456-7890", "nik"),
    ("hubungi 081234567890", "ponsel"), ("WA +6281234567890", "ponsel"), ("telp (0294) 381234", "telepon"),
    ("surel budi@example.invalid", "email"),
])
def test_nilai_pribadi_terdeteksi(teks, jenis):
    assert pindai_nilai_pribadi(teks) == jenis


@pytest.mark.parametrize("teks", [
    "Pembangunan jalan 2024 sepanjang 1500 m", "Rp 8.707.000.000", "Kode 20240001", "Paket 12345678",
    "Jl. Raya Kendal No 45", None, 3324011234567890,
])
def test_teks_bukan_pribadi_tidak_ditandai(teks):
    assert pindai_nilai_pribadi(teks) is None


def test_pindai_baris_hanya_kolom_teks():
    baris = {"a": "bersih", "b": "kontak 081234567890"}
    assert pindai_baris(baris, ("a",)) is None
    assert pindai_baris(baris, ("a", "b")) == "ponsel"


# -- sektor --------------------------------------------------------------------------------------

NAMA_PDRB = ["Pertanian", "Pertambangan", "Industri", "Listrik Gas", "Air", "Konstruksi", "Perdagangan",
             "Transportasi", "Akomodasi", "Informasi", "Keuangan", "Real Estat", "Jasa Perusahaan",
             "Pemerintahan", "Pendidikan", "Kesehatan", "Jasa Lainnya"]
PDRB = list(zip(KODE_PDRB, NAMA_PDRB))
KONSTAN_2010 = ("konstan", 2010)
BERLAKU_2016 = ("berlaku", 2016)


def test_kode_pdrb_ada_17_lapangan_usaha():
    assert len(KODE_PDRB) == 17 and len(set(KODE_PDRB)) == 17


def test_pisah_kode_nama():
    assert pisah_kode_nama("A Pertanian, Kehutanan, dan Perikanan") == ("A", "Pertanian, Kehutanan, dan Perikanan")
    assert pisah_kode_nama("M,N Jasa Perusahaan") == ("M,N", "Jasa Perusahaan")
    assert pisah_kode_nama("R,S,T,U Jasa Lainnya") == ("R,S,T,U", "Jasa Lainnya")
    assert pisah_kode_nama("Industri Pengolahan") == (None, "Industri Pengolahan")


def test_pemetaan_cocok_tetap_diestimasi_untuk_kendal():
    irio = [(k, n + " IRIO") for k, n in PDRB]
    hasil = periksa_pemetaan(PDRB, irio, dasar_harga_pdrb=BERLAKU_2016, dasar_harga_irio=BERLAKU_2016,
                             tingkat_irio="provinsi")
    assert hasil["status"] == "cocok" and hasil["ketidakcocokan"] == []
    assert hasil["hasil_makro"] == "dapat_dilanjutkan"
    assert len(hasil["pemetaan"]) == 17 and {p["metode"] for p in hasil["pemetaan"]} == {"kode"}
    assert hasil["status_data_kendal"] == "diestimasi"


def test_irio_belum_terkumpul_menunda_hasil_makro():
    hasil = periksa_pemetaan(PDRB, [], dasar_harga_pdrb=KONSTAN_2010, dasar_harga_irio=None, tingkat_irio="provinsi")
    assert hasil["status"] == "tidak_dapat_diperiksa" and hasil["hasil_makro"] == "ditunda"
    assert "irio_belum_terkumpul" in hasil["ketidakcocokan"]
    assert len(hasil["tanpa_padanan_pdrb"]) == 17


def test_jumlah_sektor_berbeda_menunda_hasil_makro():
    irio = [(f"I-{i}", f"Industri {i}") for i in range(1, 53)]
    hasil = periksa_pemetaan(PDRB, irio, dasar_harga_pdrb=BERLAKU_2016, dasar_harga_irio=BERLAKU_2016,
                             tingkat_irio="provinsi")
    assert hasil["status"] == "tidak_cocok" and hasil["hasil_makro"] == "ditunda"
    assert {"jumlah_sektor_berbeda", "sektor_pdrb_tanpa_padanan", "sektor_irio_tanpa_padanan"} <= set(
        hasil["ketidakcocokan"])


def test_dasar_harga_berbeda_menunda_hasil_makro():
    irio = [(k, n) for k, n in PDRB]
    hasil = periksa_pemetaan(PDRB, irio, dasar_harga_pdrb=KONSTAN_2010, dasar_harga_irio=BERLAKU_2016,
                             tingkat_irio="provinsi")
    assert hasil["status"] == "tidak_cocok" and hasil["hasil_makro"] == "ditunda"
    assert {"dasar_harga_berbeda", "tahun_dasar_berbeda"} <= set(hasil["ketidakcocokan"])
    assert len(hasil["pemetaan"]) == 17


def test_dasar_harga_irio_tak_terverifikasi_menunda():
    irio = [(k, n) for k, n in PDRB]
    hasil = periksa_pemetaan(PDRB, irio, dasar_harga_pdrb=BERLAKU_2016, dasar_harga_irio=None, tingkat_irio="provinsi")
    assert hasil["ketidakcocokan"] == ["dasar_harga_irio_tidak_terverifikasi"] and hasil["hasil_makro"] == "ditunda"


def test_pemetaan_lewat_nama_bila_kode_irio_tidak_ada():
    irio = [(None, n) for _, n in PDRB]
    hasil = periksa_pemetaan(PDRB, irio, dasar_harga_pdrb=BERLAKU_2016, dasar_harga_irio=BERLAKU_2016,
                             tingkat_irio="provinsi")
    assert hasil["status"] == "cocok" and {p["metode"] for p in hasil["pemetaan"]} == {"nama"}


def test_kode_gabungan_dipetakan_lewat_himpunan_huruf():
    pdrb = [("M,N", "Jasa Perusahaan")]
    hasil = periksa_pemetaan(pdrb, [("N,M", "Jasa Usaha")], dasar_harga_pdrb=BERLAKU_2016,
                             dasar_harga_irio=BERLAKU_2016, tingkat_irio="provinsi")
    assert hasil["pemetaan"][0]["metode"] == "kode"
    split = periksa_pemetaan(pdrb, [("M", "Jasa Usaha"), ("N", "Jasa Lain")], dasar_harga_pdrb=BERLAKU_2016,
                             dasar_harga_irio=BERLAKU_2016, tingkat_irio="provinsi")
    assert split["status"] == "tidak_cocok" and "sektor_pdrb_tanpa_padanan" in split["ketidakcocokan"]


def test_status_turunan_menurut_tingkat():
    assert status_turunan("provinsi") == "diestimasi"
    assert status_turunan("nasional") == "diestimasi"
    assert status_turunan("kabupaten") == "observasi"
    with pytest.raises(ValueError):
        status_turunan("kabupaten", "provinsi")
    with pytest.raises(ValueError):
        status_turunan("desa")


def test_tingkat_tidak_dikenal_ditolak():
    with pytest.raises(ValueError):
        periksa_pemetaan(PDRB, [], dasar_harga_pdrb=None, dasar_harga_irio=None, tingkat_irio="desa")


# -- proyek --------------------------------------------------------------------------------------


def nilai(jumlah="1000000", tahun=2022):
    return {"nilai": jumlah, "nilai_asal": jumlah, "satuan_asal": "rupiah", "satuan": "rupiah", "per": None,
            "tahun_harga": tahun, "dasar_harga": "berlaku"}


def kandidat(**ubah):
    isi = dict(rujukan_sumber="https://sumber.example.invalid/a", kode="K1", nama="Jalan uji", lokasi="Desa Uji",
               lingkup="Peningkatan jalan", anggaran=nilai("1500000000"), realisasi=nilai("1450000000"),
               fase="selesai", tahun_anggaran=2022, data_pra_proyek=["Podes-uji-2021"])
    isi.update(ubah)
    return susun_kandidat(**isi)


def test_kandidat_lengkap_diterima_dan_id_stabil():
    satu, dua = kandidat(), kandidat()
    assert satu == dua and satu["id_kandidat"].startswith("ekon-")
    assert kandidat(kode="K2")["id_kandidat"] != satu["id_kandidat"]


def test_kandidat_tanpa_realisasi_ditolak():
    with pytest.raises(KandidatDitolak) as info:
        kandidat(realisasi=None)
    assert info.value.kode == ("realisasi_hilang",)


def test_kandidat_nilai_tanpa_tahun_harga_ditolak():
    rusak = dict(nilai(), tahun_harga=None)
    with pytest.raises(KandidatDitolak) as info:
        kandidat(anggaran=rusak, realisasi=rusak)
    assert set(info.value.kode) == {"anggaran_tidak_sah", "realisasi_tidak_sah"}


def test_kandidat_mendaftar_semua_kekurangan():
    with pytest.raises(KandidatDitolak) as info:
        kandidat(lokasi="", lingkup=None, fase="entah", tahun_anggaran=None, rujukan_sumber="")
    assert set(info.value.kode) == {"lokasi_hilang", "lingkup_hilang", "fase_tidak_dikenal",
                                    "tahun_anggaran_hilang", "rujukan_sumber_hilang"}


def test_kelayakan_k18_tidak_dilonggarkan():
    assert kelayakan_k18(kandidat()) == (True, [])
    assert kelayakan_k18(kandidat(data_pra_proyek=[]))[1] == ["data_pra_proyek_tidak_ada"]
    assert kelayakan_k18(kandidat(fase="konstruksi"))[1] == ["fase_belum_selesai"]
    assert kelayakan_k18(kandidat(jenis="subkegiatan_operasi_pemeliharaan"))[1] == ["kegiatan_rutin_bukan_intervensi"]


def test_ringkasan_menghitung_jumlah_sebenarnya_tanpa_padding():
    kosong = ringkas_kandidat([])
    assert (kosong["jumlah_kandidat"], kosong["memenuhi_k18"], kosong["kekurangan_k18"]) == (0, 0, 6)
    daftar = [kandidat(kode="A"), kandidat(kode="B"), kandidat(kode="C", data_pra_proyek=[])]
    ringkas = ringkas_kandidat(daftar)
    assert (ringkas["jumlah_kandidat"], ringkas["memenuhi_k18"], ringkas["kekurangan_k18"]) == (3, 2, 4)
    assert ringkas["alasan_tidak_memenuhi"] == {"data_pra_proyek_tidak_ada": 1}
    enam = ringkas_kandidat([kandidat(kode=str(i)) for i in range(6)])
    assert enam["memenuhi_k18"] == 6 and enam["kekurangan_k18"] == 0
