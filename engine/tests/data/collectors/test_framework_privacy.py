import pytest

from kendal.data.collectors import (
    PersonalColumnError, assert_no_personal_columns, classify_column, normalize_column,
    personal_columns, strip_personal_columns,
)
from test_framework_support import no_network  # noqa: F401

pytestmark = pytest.mark.usefixtures("no_network")

PERSONAL = [
    "nama_lengkap", "Nama Lengkap", "NAMA_LENGKAP", "namaLengkap", "full_name", "first_name",
    "nik", "NIK", "no_nik", "nomor_induk_kependudukan", "No. KTP", "no_ktp", "e-KTP", "KTP",
    "nomor_kk", "No KK", "nisn", "NIP", "no_rekening", "npwp", "no_bpjs", "no_rekam_medis",
    "id_pasien", "kode_siswa", "patient_id", "nik_pasien",
    "nama_siswa", "Nama Siswa", "nama_pasien", "NamaPasien", "nama_murid", "nama_ibu",
    "nama_ayah", "nama_kepala_keluarga", "nama_responden", "nama_guru", "nama_penduduk",
    "student_name", "patient_name", "nama_peserta_didik",
    "tanggal_lahir", "Tgl. Lahir", "tempat_lahir", "TTL", "date_of_birth", "dob", "birth_date",
    "alamat_rumah", "Alamat Rumah", "alamat_rt", "alamat_rumah_tangga", "alamat_domisili",
    "alamat_siswa", "home_address", "residential_address", "lat_rumah", "koordinat_rumah_tangga",
    "no_hp", "No HP", "nomor_hp", "hp", "ponsel", "whatsapp", "telepon_pribadi", "telp_pribadi",
    "personal_phone", "email", "Email", "E-mail", "alamat_email",
]

NOT_PERSONAL = [
    "nama", "nama_fasilitas", "nama_sekolah", "nama_puskesmas", "nama_desa", "nama_kecamatan",
    "alamat", "alamat_fasilitas", "alamat_sekolah", "alamat_lengkap", "alamat_rumah_sakit",
    "nama_kontak", "nama_pengelola", "nama_kepala_sekolah", "nama_operator", "nama_wali_kota",
    "telepon", "no_telepon", "telepon_kantor", "email_lembaga", "email_kantor", "email_dinas",
    "nama_lengkap_sekolah", "nama_lengkap_puskesmas",
    "jumlah_siswa", "jumlah_pasien", "jumlah_guru", "jumlah_penduduk", "jumlah_kk",
    "jumlah_kartu_keluarga", "jumlah_ktp", "kepemilikan_hp", "angka_kelahiran", "birth_rate",
    "parent_id", "parent_name", "child_id", "kode_desa", "kode_wilayah", "lat", "lon",
    "latitude", "longitude", "kapasitas", "rumah_sakit", "jam_buka", "kategori",
]


@pytest.mark.parametrize("name", PERSONAL)
def test_kolom_pribadi_terdeteksi(name):
    assert classify_column(name) is not None, name


@pytest.mark.parametrize("name", NOT_PERSONAL)
def test_kolom_fasilitas_dan_agregat_tidak_dibuang(name):
    assert classify_column(name) is None, name


def test_normalisasi_nama_kolom():
    assert normalize_column("No. KTP") == "no_ktp"
    assert normalize_column("namaLengkap") == "nama_lengkap"
    assert normalize_column("NIKPasien") == "nik_pasien"
    assert normalize_column("  Tanggal--Lahir ") == "tanggal_lahir"
    assert normalize_column("Alamát Rumah") == "alamat_rumah"


def test_strip_membuang_dan_mencatat_tanpa_mengubah_masukan():
    rows = [
        {"nama": "Puskesmas A", "alamat": "Jl. Raya 1", "NIK": "3324000000000001",
         "Nama Pasien": "Siti", "jumlah_pasien": 12},
        {"nama": "Puskesmas B", "alamat": "Jl. Raya 2", "NIK": "3324000000000002",
         "Nama Pasien": "Budi", "jumlah_pasien": 7, "email": "a@b.id"},
    ]
    before = [dict(r) for r in rows]
    clean, dropped = strip_personal_columns(rows)
    assert rows == before
    assert dropped == ["NIK", "Nama Pasien", "email"]
    assert clean == [
        {"nama": "Puskesmas A", "alamat": "Jl. Raya 1", "jumlah_pasien": 12},
        {"nama": "Puskesmas B", "alamat": "Jl. Raya 2", "jumlah_pasien": 7},
    ]


def test_strip_tanpa_kolom_pribadi_tidak_mencatat_apa_pun():
    clean, dropped = strip_personal_columns([{"nama": "SD 1", "kapasitas": 200}])
    assert dropped == []
    assert clean == [{"nama": "SD 1", "kapasitas": 200}]


def test_strip_menolak_baris_bukan_pemetaan():
    with pytest.raises(TypeError):
        strip_personal_columns([["nama", "nik"]])


def test_konteks_perorangan_memperketat_kolom_polos():
    row = {"nama": "Siti", "alamat": "Jl. A", "telepon": "0274", "umur": 30}
    clean, dropped = strip_personal_columns([row], context="perorangan")
    assert dropped == ["alamat", "nama", "telepon"]
    assert clean == [{"umur": 30}]
    clean, dropped = strip_personal_columns([row], context="fasilitas")
    assert dropped == [] and clean == [row]


def test_konteks_tidak_dikenal_ditolak():
    with pytest.raises(ValueError):
        classify_column("nama", context="lainnya")


def test_kata_lembaga_membebaskan_aturan_lunak_tetapi_tidak_aturan_keras():
    assert classify_column("email_lembaga") is None
    assert classify_column("nama_lengkap_sekolah") is None
    assert classify_column("nik_sekolah") is not None
    assert classify_column("nama_siswa_sekolah") is not None


def test_daftar_putih_hanya_untuk_aturan_lunak():
    assert classify_column("email") is not None
    assert classify_column("email", allow=["Email"]) is None
    assert classify_column("nama_lengkap", allow=["nama_lengkap"]) is None
    assert classify_column("nama", context="perorangan") is not None
    assert classify_column("nama", context="perorangan", allow=["nama"]) is None
    with pytest.raises(ValueError, match="tidak dapat diizinkan"):
        classify_column("nik", allow=["nik"])
    with pytest.raises(ValueError):
        strip_personal_columns([{"nama_pasien": "x"}], allow=["nama_pasien"])


def test_pola_khusus_kelompok():
    rows = [{"kode_pelanggan": "A1", "kapasitas": 3}]
    clean, dropped = strip_personal_columns(rows, extra_patterns=[r"pelanggan"])
    assert dropped == ["kode_pelanggan"] and clean == [{"kapasitas": 3}]


def test_personal_columns_memberi_kode_aturan():
    found = personal_columns(["nama", "NIK", "tgl_lahir", "alamat_rt"])
    assert found == {"NIK": "nik", "tgl_lahir": "lahir", "alamat_rt": "alamat_rumah"}


def test_assert_no_personal_columns_menolak_skema():
    json_schema = {"type": "object", "properties": {
        "nama": {"type": "string"}, "nik": {"type": "string"},
        "layanan": {"type": "array", "items": {"type": "object", "properties": {
            "tanggal_lahir": {"type": "string"}}}},
    }}
    with pytest.raises(PersonalColumnError) as caught:
        assert_no_personal_columns(json_schema)
    assert caught.value.columns == {"nik": "nik", "tanggal_lahir": "lahir"}
    with pytest.raises(PersonalColumnError):
        assert_no_personal_columns(["nama", "email"])
    with pytest.raises(PersonalColumnError):
        assert_no_personal_columns({"nama_pasien": "str", "kapasitas": "int"})
    with pytest.raises(PersonalColumnError):
        assert_no_personal_columns([{"name": "no_hp", "type": "str"}])


def test_assert_no_personal_columns_meloloskan_skema_fasilitas():
    assert_no_personal_columns({"type": "object", "properties": {
        "nama": {"type": "string"}, "alamat": {"type": "string"}, "nama_kontak": {"type": "string"},
        "jumlah_siswa": {"type": "integer"}, "kapasitas": {"type": "integer"},
    }})
    assert_no_personal_columns(["nama", "alamat", "telepon"])
    with pytest.raises(PersonalColumnError):
        assert_no_personal_columns(["nama", "alamat"], context="perorangan")
    with pytest.raises(TypeError):
        assert_no_personal_columns(42)
