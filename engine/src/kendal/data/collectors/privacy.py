"""Pemeriksa kolom pribadi untuk semua kolektor (KS-10).

Catatan desain
--------------
Protokol data (requirement.md, butir 6) melarang menyimpan nama orang, NIK, alamat rumah
tangga dan data siswa atau pasien perorangan. Modul ini bekerja pada NAMA KOLOM, bukan pada
isi sel, sehingga hasilnya dapat dijelaskan: setiap kolom yang dibuang memiliki kode aturan.

Normalisasi nama kolom: pemisah camelCase disisipi garis bawah, aksen dilipat ke ASCII,
huruf kecil, setiap rangkaian bukan huruf/angka menjadi satu ``_``. Contoh: ``No. KTP``,
``noKTP`` dan ``NO_KTP`` semuanya menjadi ``no_ktp``. Aturan dicocokkan pada nama
ternormalisasi dengan batas token (garis bawah, awal, akhir), jadi ``nik`` cocok dengan
``no_nik`` tetapi tidak dengan ``menik``.

Tiga jenis aturan:

* ``keras``: pengenal atau nama perorangan yang tidak pernah dibuka. Tidak dapat
  dikecualikan oleh ``allow`` dan tidak dikecualikan oleh kata lembaga. Contoh: NIK, no KTP,
  no KK, NISN, NIP, no rekam medis, ``nama_lengkap``-nya orang, ``nama_siswa``,
  ``nama_pasien``, ``nama_ibu``, tanggal lahir, alamat rumah/rumah tangga, no HP.
* ``lunak``: pola yang hampir selalu pribadi tetapi punya padanan lembaga yang sah. Dilewati
  bila nama kolom memuat kata lembaga (``email_kantor``, ``nama_lengkap_sekolah``) atau
  kolektor menaruh kolom itu di ``allow`` sesudah ditinjau. Contoh: ``email``,
  ``nama_lengkap``, ``telepon_pribadi``.
* ``ketat``: hanya berlaku pada konteks ``perorangan`` (berkas yang barisnya adalah orang
  atau rumah tangga): kolom polos ``nama``, ``alamat``, ``telepon``.

Yang TIDAK dianggap pribadi (diuji negatif): ``nama`` polos pada konteks ``fasilitas``,
``nama_fasilitas``, ``nama_sekolah``, ``alamat`` fasilitas, ``nama_kontak`` lembaga,
``nama_kepala_sekolah``, ``nama_pengelola``, telepon polos kantor, serta agregat seperti
``jumlah_siswa``, ``jumlah_pasien``, ``jumlah_kk``, ``angka_kelahiran``, ``kepemilikan_hp``.

Konteks: ``fasilitas`` (bawaan; baris adalah fasilitas atau agregat wilayah) dan
``perorangan`` (baris adalah orang, siswa, pasien atau rumah tangga). ``allow`` adalah daftar
putih per kelompok untuk aturan ``lunak`` dan ``ketat`` saja; meminta pengecualian pada kolom
berpola keras menimbulkan ``ValueError``. ``extra_patterns`` menambah aturan keras khusus
kelompok.

Kolom yang dibuang dikembalikan sebagai daftar nama asli (terurut) supaya masuk manifes.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
import re
import unicodedata

KONTEKS_FASILITAS = "fasilitas"
KONTEKS_PERORANGAN = "perorangan"
KONTEKS = (KONTEKS_FASILITAS, KONTEKS_PERORANGAN)

KERAS = "keras"
LUNAK = "lunak"
KETAT = "ketat"


class PersonalColumnError(ValueError):
    """Skema memuat kolom pribadi. ``columns`` memetakan nama kolom ke kode aturan."""

    def __init__(self, columns):
        self.columns = dict(columns)
        detail = ", ".join(f"{name} ({code})" for name, code in sorted(self.columns.items()))
        super().__init__(f"Skema memuat kolom pribadi: {detail}")


@dataclass(frozen=True)
class PersonalRule:
    code: str
    kind: str
    pattern: re.Pattern
    description: str


_CAMEL_1 = re.compile(r"([A-Z]+)([A-Z][a-z])")
_CAMEL_2 = re.compile(r"([a-z0-9])([A-Z])")
_NON_ALNUM = re.compile(r"[^a-z0-9]+")


def normalize_column(name):
    """Bentuk baku nama kolom: ascii, huruf kecil, token dipisah satu garis bawah."""
    text = unicodedata.normalize("NFKD", str(name))
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = _CAMEL_2.sub(r"\1_\2", _CAMEL_1.sub(r"\1_\2", text))
    return _NON_ALNUM.sub("_", text.lower()).strip("_")


def _tokens(*alternatives):
    """Gabungkan alternatif menjadi satu pola dengan batas token (``_`` atau tepi)."""
    body = "|".join(alternatives)
    return re.compile(rf"(?<![a-z0-9])(?:{body})(?![a-z0-9])")


# "parent"/"child" sengaja tidak dimasukkan (parent_id, parent_name adalah hierarki wilayah);
# "wali" tidak mencakup wali kota/nagari/kelas.
_PERSON_ROLES = (
    "siswa", "murid", "pasien", "peserta_didik", "penduduk", "warga", "responden", "guru",
    "dokter", "perawat", "pegawai", "karyawan", "ibu", "ayah", "wali(?!_kota|_nagari|_kelas)",
    "anak", "istri", "suami", "bayi", "balita", "kepala_keluarga", "kepala_rumah_tangga",
    "anggota_keluarga", "penerima", "pemohon", "pelapor", "korban", "individu", "orang",
    "perorangan", "patient", "student", "pupil", "resident", "respondent", "teacher",
    "employee", "mother", "father", "guardian", "household_head", "applicant", "beneficiary",
    "victim", "citizen", "individual",
)
_ROLES = "|".join(_PERSON_ROLES)
_ID_ROLES = "|".join((
    "pasien", "siswa", "murid", "peserta_didik", "penduduk", "warga", "responden",
    "patient", "student", "pupil", "resident", "respondent",
))
# "rumah sakit", "rumah ibadah" dst. adalah fasilitas, bukan rumah tinggal.
_RUMAH = r"rumah(?!_sakit|_ibadah|_makan|_potong|_singgah|_susun|_sewa|_dinas|_adat)"
_GEO_WORDS = "koordinat|titik|lat|lon|lng|latitude|longitude|lintang|bujur|coord|coordinate"
_HOME_WORDS = f"{_RUMAH}|ruta|rumah_tangga|rt|household|home|residence"

# Kata yang menandai kolom milik lembaga/fasilitas. Hanya membebaskan aturan lunak.
INSTITUTION_WORDS = frozenset((
    "lembaga", "kantor", "instansi", "resmi", "institusi", "sekolah", "puskesmas", "dinas",
    "fasilitas", "organisasi", "opd", "pasar", "masjid", "gereja", "rumah_sakit", "klinik",
    "desa", "kelurahan", "kecamatan", "kabupaten", "perusahaan", "usaha", "office",
    "institution", "official", "organization", "company", "facility", "school", "clinic",
))

PERSONAL_RULES = (
    # Pengenal kependudukan dan keuangan (keras).
    PersonalRule("nik", KERAS, _tokens(r"nik", r"nomor_induk_kependudukan"),
                 "Nomor Induk Kependudukan"),
    PersonalRule("ktp", KERAS, _tokens(r"(?:no|nomor|nmr|foto|scan|e|kartu)_ktp", r"^ktp$"),
                 "Nomor atau berkas KTP"),
    PersonalRule("kk", KERAS, _tokens(r"(?:no|nomor|nmr)_(?:kk|kartu_keluarga)"),
                 "Nomor Kartu Keluarga (bukan jumlah_kk)"),
    PersonalRule("id_pendidikan", KERAS, _tokens(r"nisn", r"nuptk", r"^nis$", r"^nip$", r"(?:no|nomor)_nip",
                                                 r"(?:no|nomor)_induk_siswa"),
                 "Nomor induk siswa atau pegawai"),
    PersonalRule("id_keuangan", KERAS, _tokens(r"npwp", r"(?:no|nomor)_rekening", r"^rekening$",
                                               r"(?:no|nomor)_bpjs", r"bpjs_id", r"^paspor$",
                                               r"passport(?:_no|_number)?", r"^ssn$"),
                 "NPWP, rekening, BPJS, paspor"),
    PersonalRule("rekam_medis", KERAS, _tokens(r"(?:no|nomor)_rekam_medis", r"rekam_medis",
                                               r"no_rm", r"medical_record(?:_no|_number)?"),
                 "Nomor rekam medis"),
    PersonalRule("id_perorangan", KERAS,
                 _tokens(rf"(?:id|no|nomor|kode)_(?:{_ID_ROLES})", rf"(?:{_ID_ROLES})_(?:id|no|nomor)"),
                 "Pengenal pasien, siswa, penduduk, responden"),
    # Nama orang (keras): nama + peran perorangan.
    PersonalRule("nama_peran", KERAS,
                 _tokens(rf"(?:nama|name)_(?:of_)?(?:{_ROLES})", rf"(?:{_ROLES})_(?:nama|name)"),
                 "Nama siswa, pasien, ibu, responden, dst."),
    PersonalRule("nama_bagian", KERAS,
                 _tokens(r"nama_(?:depan|belakang|tengah|panggilan|asli|orang|perorangan|individu)",
                         r"(?:first|last|middle|given|family|full_legal)_name", r"surname",
                         r"person_name"),
                 "Bagian nama orang"),
    # Tanggal dan tempat lahir (keras).
    PersonalRule("lahir", KERAS,
                 _tokens(r"(?:tanggal|tgl|tempat|tahun|thn|bulan|waktu)_lahir", r"ttl",
                         r"date_of_birth", r"birth_date", r"birthdate", r"dob",
                         r"place_of_birth", r"birth_place", r"year_of_birth", r"birth_year"),
                 "Tanggal, tempat atau tahun lahir perorangan"),
    # Alamat dan titik rumah tangga (keras). ``alamat`` fasilitas tidak cocok.
    PersonalRule("alamat_rumah", KERAS,
                 _tokens(rf"alamat_(?:lengkap_)?(?:{_RUMAH}|rt|ruta|rumah_tangga|tinggal|"
                         r"tempat_tinggal|domisili|ktp|keluarga|siswa|pasien|penduduk|warga|"
                         r"responden|pribadi)",
                         r"(?:home|residential|residence|household|personal|private)_address",
                         r"address_(?:home|residence|personal)"),
                 "Alamat rumah atau rumah tangga"),
    PersonalRule("titik_rumah", KERAS,
                 _tokens(rf"(?:{_GEO_WORDS})_(?:{_HOME_WORDS})", rf"(?:{_HOME_WORDS})_(?:{_GEO_WORDS})"),
                 "Koordinat rumah atau rumah tangga"),
    # Ponsel pribadi (keras).
    PersonalRule("ponsel", KERAS,
                 _tokens(r"(?:no|nomor|nmr)_(?:hp|ponsel|wa|whatsapp|handphone)", r"^hp$",
                         r"hp_(?:pribadi|no|nomor)", r"^handphone$", r"^hand_phone$", r"^ponsel$",
                         r"^whatsapp$", r"^cellphone$", r"mobile_(?:phone|number)",
                         r"(?:telepon|telp|tlp|phone)_(?:pribadi|genggam|personal)",
                         r"(?:personal|private)_phone"),
                 "Ponsel atau telepon pribadi"),
    # Lunak: email dan nama_lengkap, dengan padanan lembaga.
    PersonalRule("email", LUNAK, _tokens(r"e_?mail", r"surel", r"pos_el", r"email_address"),
                 "Surel (kecuali bertanda lembaga)"),
    PersonalRule("nama_lengkap", LUNAK, _tokens(r"nama_lengkap", r"full_name"),
                 "Nama lengkap (kecuali bertanda lembaga)"),
    # Ketat: kolom polos pada berkas perorangan.
    PersonalRule("nama_polos", KETAT, re.compile(r"(?:nama|name)"), "Nama polos pada berkas perorangan"),
    PersonalRule("alamat_polos", KETAT, re.compile(r"(?:alamat|address)"),
                 "Alamat polos pada berkas perorangan"),
    PersonalRule("telepon_polos", KETAT,
                 re.compile(r"(?:telepon|telp|tlp|phone|tel|no_telepon|no_telp|nomor_telepon|kontak)"),
                 "Telepon polos pada berkas perorangan"),
)


def _extra_rules(extra_patterns):
    rules = []
    for i, pattern in enumerate(extra_patterns or ()):
        compiled = re.compile(pattern) if isinstance(pattern, str) else pattern
        rules.append(PersonalRule(f"khusus_kelompok_{i}", KERAS, compiled, "Pola khusus kelompok"))
    return tuple(rules)


def _check_context(context):
    if context not in KONTEKS:
        raise ValueError(f"konteks harus salah satu dari {KONTEKS}")


def _allowed(allow):
    return {normalize_column(name) for name in (allow or ())}


def classify_column(name, *, context=KONTEKS_FASILITAS, allow=(), extra_patterns=()):
    """Kembalikan aturan yang membuat kolom pribadi, atau ``None`` bila kolom boleh."""
    _check_context(context)
    norm = normalize_column(name)
    allowed = _allowed(allow)
    words = set(norm.split("_"))
    institutional = bool(words & INSTITUTION_WORDS) or "rumah_sakit" in norm
    for rule in _extra_rules(extra_patterns) + PERSONAL_RULES:
        if rule.kind == KETAT:
            if context != KONTEKS_PERORANGAN or not rule.pattern.fullmatch(norm):
                continue
        elif not rule.pattern.search(norm):
            continue
        if norm in allowed:
            if rule.kind == KERAS:
                raise ValueError(f"Kolom {name!r} berpola keras ({rule.code}) dan tidak dapat diizinkan")
            return None
        if rule.kind == LUNAK and institutional:
            continue
        return rule
    return None


def personal_columns(columns, *, context=KONTEKS_FASILITAS, allow=(), extra_patterns=()):
    """Peta nama kolom pribadi ke kode aturan untuk daftar nama kolom."""
    found = {}
    for name in columns:
        rule = classify_column(name, context=context, allow=allow, extra_patterns=extra_patterns)
        if rule is not None:
            found[name] = rule.code
    return found


def strip_personal_columns(rows, *, context=KONTEKS_FASILITAS, allow=(), extra_patterns=()):
    """Buang kolom pribadi dari baris (daftar pemetaan).

    Mengembalikan ``(rows_bersih, kolom_dibuang)``. Baris masukan tidak diubah. Kolom
    dibuang berupa daftar nama asli terurut untuk dicatat di manifes.
    """
    rows = list(rows)
    columns = []
    seen = set()
    for row in rows:
        if not isinstance(row, Mapping):
            raise TypeError("Setiap baris harus berupa pemetaan")
        for key in row:
            if key not in seen:
                seen.add(key)
                columns.append(key)
    dropped = personal_columns(columns, context=context, allow=allow, extra_patterns=extra_patterns)
    clean = [{key: value for key, value in row.items() if key not in dropped} for row in rows]
    return clean, sorted(dropped, key=lambda key: (str(key), repr(key)))


def _schema_columns(schema):
    if isinstance(schema, Mapping):
        properties = schema.get("properties")
        if isinstance(properties, Mapping):
            names = list(properties)
            for sub in properties.values():
                if isinstance(sub, Mapping):
                    names.extend(_schema_columns(sub))
            items = schema.get("items")
            if isinstance(items, Mapping):
                names.extend(_schema_columns(items))
            return names
        items = schema.get("items")
        if isinstance(items, Mapping):
            return _schema_columns(items)
        if "type" in schema and isinstance(schema.get("type"), str):
            return []
        return list(schema)
    if isinstance(schema, Iterable) and not isinstance(schema, (str, bytes)):
        names = []
        for entry in schema:
            if isinstance(entry, Mapping):
                names.append(entry.get("name", entry.get("column", "")))
            else:
                names.append(entry)
        return [name for name in names if isinstance(name, str) and name]
    raise TypeError("Skema harus berupa JSON Schema, pemetaan kolom atau daftar kolom")


def assert_no_personal_columns(schema, *, context=KONTEKS_FASILITAS, allow=(), extra_patterns=()):
    """Tolak skema yang memuat kolom pribadi dengan ``PersonalColumnError``.

    ``schema`` boleh JSON Schema (``properties``), pemetaan kolom -> tipe, daftar nama kolom,
    atau daftar pemetaan dengan kunci ``name``. Dipakai pada skema normalisasi tiap kelompok.
    """
    found = personal_columns(_schema_columns(schema), context=context, allow=allow,
                             extra_patterns=extra_patterns)
    if found:
        raise PersonalColumnError(found)
