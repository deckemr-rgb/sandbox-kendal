from decimal import Decimal

import pytest

from kendal.data.collectors.ekonomi.nilai import NilaiDitolak, baca_angka, buat_nilai, normalkan_satuan


def ditolak(**kunci):
    with pytest.raises(NilaiDitolak) as info:
        buat_nilai(**kunci)
    return info.value.kode


def test_ribu_rupiah_dikonversi_eksak_ke_rupiah_penuh():
    nilai = buat_nilai("644927955", "ribu rupiah", tahun_harga=2024, dasar_harga="berlaku")
    assert nilai == {"nilai": "644927955000", "nilai_asal": "644927955", "satuan_asal": "ribu rupiah",
                     "satuan": "rupiah", "per": None, "tahun_harga": 2024, "dasar_harga": "berlaku"}


@pytest.mark.parametrize("satuan, faktor", [
    ("rupiah", 1), ("Rp", 1), ("IDR", 1), ("ribu rupiah", 10**3), ("juta rupiah", 10**6),
    ("miliar rupiah", 10**9), ("milyar rupiah", 10**9), ("triliun rupiah", 10**12), ("Rp  Miliar", 10**9),
])
def test_satuan_uang_dan_alias(satuan, faktor):
    hasil = buat_nilai("3", satuan, tahun_harga=2024, dasar_harga="berlaku")
    assert Decimal(hasil["nilai"]) == 3 * faktor
    assert hasil["satuan"] == "rupiah"


def test_bentuk_indonesia_dan_polos():
    assert buat_nilai("1.234.567,89", "rupiah", tahun_harga=2024, dasar_harga="berlaku")["nilai"] == "1234567.89"
    assert buat_nilai("400.000.000.000,00", "rupiah", tahun_harga=2024, dasar_harga="berlaku")["nilai"] == "400000000000"
    assert buat_nilai("2,5", "miliar rupiah", tahun_harga=2021, dasar_harga="berlaku")["nilai"] == "2500000000"
    assert buat_nilai("8.707.000.000", "rupiah", tahun_harga=2020, dasar_harga="berlaku")["nilai"] == "8707000000"
    assert buat_nilai(40192, "miliar rupiah", tahun_harga=2010, dasar_harga="konstan")["nilai"] == "40192000000000"


def test_nilai_tanpa_unit_ditolak():
    for satuan in (None, "", "   "):
        assert ditolak(nilai="1000", satuan=satuan, tahun_harga=2024, dasar_harga="berlaku") == "unit_hilang"


def test_unit_tidak_dikenal_ditolak():
    assert ditolak(nilai="1000", satuan="dolar", tahun_harga=2024, dasar_harga="berlaku") == "unit_tidak_dikenal"


def test_nilai_uang_tanpa_tahun_harga_ditolak():
    for tahun in (None, "", "  "):
        assert ditolak(nilai="1000", satuan="rupiah", tahun_harga=tahun, dasar_harga="berlaku") == "tahun_harga_hilang"
    assert ditolak(nilai="1000", satuan="rupiah", dasar_harga="berlaku") == "tahun_harga_hilang"
    assert ditolak(nilai="1000", satuan="rupiah", tahun_harga="dua ribu", dasar_harga="berlaku") == "tahun_harga_tidak_sah"
    assert ditolak(nilai="1000", satuan="rupiah", tahun_harga=1850, dasar_harga="berlaku") == "tahun_harga_tidak_sah"
    assert ditolak(nilai="1000", satuan="rupiah", tahun_harga=2500, dasar_harga="berlaku") == "tahun_harga_tidak_sah"


def test_dasar_harga_wajib_dan_sah():
    assert ditolak(nilai="1000", satuan="rupiah", tahun_harga=2024) == "dasar_harga_hilang"
    assert ditolak(nilai="1000", satuan="rupiah", tahun_harga=2024, dasar_harga="") == "dasar_harga_hilang"
    assert ditolak(nilai="1000", satuan="rupiah", tahun_harga=2024, dasar_harga="nominal") == "dasar_harga_tidak_sah"


def test_nilai_hilang_ditolak():
    for nilai in (None, "", "  "):
        assert ditolak(nilai=nilai, satuan="rupiah", tahun_harga=2024, dasar_harga="berlaku") == "nilai_hilang"


def test_float_ditolak_karena_presisi():
    assert ditolak(nilai=1.5, satuan="rupiah", tahun_harga=2024, dasar_harga="berlaku") == "nilai_float_ditolak"
    assert ditolak(nilai=True, satuan="rupiah", tahun_harga=2024, dasar_harga="berlaku") == "nilai_float_ditolak"


def test_angka_ambigu_tidak_ditebak():
    assert ditolak(nilai="8.707", satuan="rupiah", tahun_harga=2024, dasar_harga="berlaku") == "angka_ambigu"
    assert ditolak(nilai="abc", satuan="rupiah", tahun_harga=2024, dasar_harga="berlaku") == "angka_tidak_sah"
    assert ditolak(nilai="1,2,3", satuan="rupiah", tahun_harga=2024, dasar_harga="berlaku") == "angka_tidak_sah"
    assert ditolak(nilai="NaN", satuan="rupiah", tahun_harga=2024, dasar_harga="berlaku") == "angka_tidak_sah"


def test_bentuk_polos_menerima_tiga_desimal():
    assert baca_angka("0.125", "polos") == Decimal("0.125")
    with pytest.raises(NilaiDitolak) as info:
        baca_angka("0.125")
    assert info.value.kode == "angka_ambigu"
    with pytest.raises(NilaiDitolak):
        baca_angka("1,5", "polos")


def test_nilai_negatif_ditolak_kecuali_diizinkan():
    assert ditolak(nilai="-5", satuan="rupiah", tahun_harga=2024, dasar_harga="berlaku") == "nilai_negatif"
    hasil = buat_nilai("-5", "miliar rupiah", tahun_harga=2010, dasar_harga="konstan", boleh_negatif=True,
                       bentuk="polos")
    assert hasil["nilai"] == "-5000000000"


def test_harga_konstan_membawa_tahun_dasar():
    hasil = buat_nilai("40192.08", "miliar rupiah", tahun_harga=2010, dasar_harga="konstan", bentuk="polos")
    assert (hasil["dasar_harga"], hasil["tahun_harga"], hasil["nilai"]) == ("konstan", 2010, "40192080000000")


def test_satuan_bukan_uang_tidak_memerlukan_tahun_harga():
    hasil = buat_nilai("159616", "jiwa")
    assert (hasil["tahun_harga"], hasil["dasar_harga"], hasil["satuan"], hasil["nilai"]) == (None, None, "jiwa", "159616")
    assert buat_nilai("52.23", "persen", bentuk="polos")["nilai"] == "52.23"
    assert buat_nilai("101.27", "indeks", bentuk="polos")["satuan"] == "indeks"


def test_penyebut_uang_per_kapita_per_bulan():
    hasil = buat_nilai("1376240", "rupiah/kapita/bulan", tahun_harga=2025, dasar_harga="berlaku")
    assert (hasil["nilai"], hasil["per"], hasil["satuan"]) == ("1376240", "kapita/bulan", "rupiah")
    assert normalkan_satuan("Ribu Rupiah / kapita") == "ribu rupiah/kapita"


def test_nol_terukur_bukan_hilang():
    hasil = buat_nilai("0", "rupiah", tahun_harga=2024, dasar_harga="berlaku")
    assert hasil["nilai"] == "0"
