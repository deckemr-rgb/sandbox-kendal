"""Katalog 12 keluarga fasilitas publik dan klasifikasi subjenis (KS-12, K01).

Catatan desain
--------------
Sumber: PRD Sandbox Kendal bagian 2.1 (tabel 12 keluarga) dan design.md bagian 3 (FacilityAsset,
ServiceUnit). Seluruh isi katalog berstatus ``usulan`` (``CATALOG_STATUS``); katalog bertambah
lewat versi baru (``CATALOG_VERSION``). Nilai di sini bersifat deskriptif (nama subjenis, satuan
kapasitas yang LAZIM untuk subjenis itu, kelompok pengguna). Tidak ada angka kapasitas, jam
layanan atau jumlah di katalog: itu hanya boleh datang dari sumber.

Klasifikasi (``classify``) bersifat deterministik dan dapat dijelaskan. Urutan aturan:

1. kata kunci nama yang eksplisit (mis. "Puskesmas", "SDN", "Pasar") untuk keluarga yang
   kategorinya sering terlalu umum pada sumber terbuka. Dasarnya dicatat sebagai
   ``subtype_dari_nama``;
2. kategori sumber (kategori Overture, nilai tag OSM atau kolom jenis dari daftar resmi);
3. bila kategori tidak ada di tabel: ``None`` (di luar katalog). Pemanggil menghitungnya sebagai
   ``luar_katalog``; tidak dibuang diam-diam.

Tempat ibadah dipetakan ke keluarga ``pelayanan_sosial``. Kategori ``shelter`` pada sumber
terbuka berarti tempat berteduh umum, BUKAN tempat evakuasi: dipetakan ke subjenis
``shelter_belum_terverifikasi`` dengan alasan ``fungsi_evakuasi_belum_terverifikasi``. Subjenis
``tempat_evakuasi`` hanya dihasilkan dari penetapan eksplisit (kolom fungsi daftar resmi atau
``Candidate.functions``) atau kata kunci nama yang eksplisit.
"""

from dataclasses import dataclass, field
import re
import unicodedata

CATALOG_VERSION = "katalog-keluarga-v1.0"
CATALOG_STATUS = "usulan"

FAMILY_ORDER = (
    "pendidikan", "kesehatan", "pasar_rakyat", "pemerintahan", "pelayanan_sosial", "budaya",
    "olahraga", "keselamatan", "kebencanaan", "transportasi", "utilitas", "rth",
)


@dataclass(frozen=True)
class FamilyProfile:
    """Profil perhitungan tingkat keluarga (PRD 2.1). Deskriptif, bukan data."""

    family_id: str
    label: str
    examples: str
    demand_unit: str
    first_indicator: str
    multifunction: str
    population_time: str
    target_groups: tuple
    min_data: tuple


@dataclass(frozen=True)
class Subtype:
    subtype_id: str
    family_id: str
    label: str
    capacity_kind: str  # satuan kapasitas lazim (deskriptif); nilainya hanya dari sumber
    target_groups: tuple = ()


def _profile(family_id, label, examples, demand_unit, first_indicator, multifunction, population_time,
             target_groups, min_data):
    return FamilyProfile(family_id, label, examples, demand_unit, first_indicator, multifunction,
                         population_time, tuple(target_groups), tuple(min_data))


FAMILIES = {p.family_id: p for p in (
    _profile("pendidikan", "Pendidikan", "SD/MI, SMP/MTs, SMA/SMK, PAUD",
             "peserta didik dan kursi per jenjang dan tahun ajaran",
             "tambahan siswa yang memperoleh kursi terjangkau",
             "satu bangunan sekolah dapat juga menjadi tempat evakuasi (dua layanan)", "siang",
             ("peserta didik",), ("titik", "jenjang", "status")),
    _profile("kesehatan", "Kesehatan", "puskesmas, pustu, klinik, rumah sakit",
             "kunjungan dan slot per periode dan jenis layanan",
             "warga dengan akses ke tingkat layanan yang sesuai",
             "satu bangunan dapat memuat beberapa jenis layanan dengan jam berbeda", "siang",
             ("pasien rawat jalan", "pasien rawat inap"), ("titik", "jenis", "jam")),
    _profile("pasar_rakyat", "Pasar rakyat", "pasar, tempat pelelangan ikan, sentra perdagangan",
             "pedagang aktif dan lapak laik pakai, pengunjung per hari (terpisah)",
             "pedagang yang tetap berusaha selama dan setelah revitalisasi",
             "pasar dan tempat pelelangan ikan dapat berbagi lahan; hitung terpisah", "siang",
             ("pedagang", "pengunjung"), ("titik", "jumlah pedagang atau lapak", "hari pasar")),
    _profile("pemerintahan", "Pemerintahan", "kantor kecamatan/desa, mal pelayanan publik",
             "permohonan dan slot per hari", "waktu dan biaya mengurus layanan",
             "satu gedung kantor dapat memuat beberapa unit layanan", "siang",
             ("pemohon layanan",), ("titik", "jenis kantor", "jam layanan")),
    _profile("pelayanan_sosial", "Pelayanan sosial",
             "pusat layanan lansia, rumah singgah; tempat ibadah dipetakan ke keluarga ini",
             "pengguna sesuai kriteria dan tempat layanan",
             "permintaan tertampung dan akses pendamping",
             "tempat ibadah dan balai warga sering dipakai bersama untuk kegiatan sosial", "siang dan malam",
             ("lansia", "penyandang disabilitas", "jemaah"), ("titik", "jenis layanan")),
    _profile("budaya", "Budaya", "balai budaya, gedung pertunjukan",
             "peserta dan kursi atau sesi menurut jam", "akses komunitas dan waktu penggunaan",
             "gedung dapat disewa untuk acara lain; jadwal per sesi", "siang dan malam",
             ("pengunjung", "komunitas"), ("titik", "jenis", "jadwal")),
    _profile("olahraga", "Olahraga", "GOR, lapangan", "permintaan dan slot per jam",
             "warga yang dapat berolahraga pada waktu tersedia",
             "lapangan sekolah dapat dipakai umum di luar jam sekolah", "siang dan malam",
             ("warga umum", "atlet"), ("titik", "jenis", "jam buka")),
    _profile("keselamatan", "Keselamatan", "pos pemadam, pos penyelamatan, pos BPBD",
             "kejadian dan unit yang siap bersamaan",
             "persentil waktu respons dan cakupan saat unit sibuk",
             "satu pos dapat memuat beberapa unit siap", "siang dan malam",
             ("warga umum",), ("titik", "jenis", "jumlah unit siap")),
    _profile("kebencanaan", "Kebencanaan", "tempat evakuasi banjir, rob, longsor",
             "pengungsi per skenario dan tempat aman",
             "warga yang mencapai ruang aman melalui rute operasional",
             "tempat evakuasi sering bangunan lain (sekolah, balai); satu bangunan dua layanan",
             "malam", ("pengungsi",), ("titik", "skenario bahaya", "kapasitas pengungsi")),
    _profile("transportasi", "Transportasi", "terminal, halte, stasiun, simpul antarmoda",
             "penumpang dan kapasitas per jam", "pekerjaan atau layanan yang dapat dicapai dengan angkutan",
             "simpul antarmoda memuat beberapa moda dalam satu kompleks", "siang",
             ("penumpang",), ("titik", "moda", "jadwal")),
    _profile("utilitas", "Utilitas publik", "air minum, sanitasi, persampahan",
             "kebutuhan dan kapasitas jaringan per hari menurut subjenis",
             "sambungan terlayani atau volume tertangani",
             "satu lokasi dapat memuat beberapa subjenis utilitas", "siang dan malam",
             ("rumah tangga",), ("titik", "subjenis", "kapasitas jaringan")),
    _profile("rth", "RTH dan ruang publik", "taman, alun-alun, ruang terbuka pesisir",
             "penduduk sasaran, luas efektif, pintu masuk, jam buka",
             "warga yang mencapai ruang terbuka layak",
             "alun-alun dapat menjadi lokasi evakuasi atau kegiatan budaya", "siang dan malam",
             ("warga umum",), ("titik atau poligon", "luas efektif", "pintu masuk", "jam buka")),
)}
assert tuple(FAMILIES) == FAMILY_ORDER


def _subs(family_id, *rows):
    return tuple(Subtype(s, family_id, label, kind, tuple(groups)) for s, label, kind, groups in rows)


_SUBTYPES = (
    *_subs("pendidikan",
           ("paud_tk", "PAUD/TK/RA", "kursi", ("anak usia prasekolah",)),
           ("sd_mi", "SD/MI", "kursi", ("anak usia sekolah dasar",)),
           ("smp_mts", "SMP/MTs", "kursi", ("remaja usia SMP",)),
           ("sma_smk_ma", "SMA/SMK/MA", "kursi", ("remaja usia SMA",)),
           ("perguruan_tinggi", "Perguruan tinggi", "kursi", ("mahasiswa",)),
           ("satuan_pendidikan_jenjang_tidak_diketahui", "Satuan pendidikan (jenjang belum diketahui)", "kursi", ()),
           ("pendidikan_nonformal", "Kursus dan bimbingan belajar", "kursi", ())),
    *_subs("kesehatan",
           ("rumah_sakit", "Rumah sakit", "tempat_tidur", ("pasien",)),
           ("puskesmas", "Puskesmas", "slot_kunjungan", ("pasien",)),
           ("pustu", "Puskesmas pembantu", "slot_kunjungan", ("pasien",)),
           ("klinik", "Klinik dan praktik layanan primer", "slot_kunjungan", ("pasien",)),
           ("apotek", "Apotek", "slot_kunjungan", ("pasien",)),
           ("penunjang_kesehatan", "Laboratorium, pencitraan, bank darah", "slot_kunjungan", ("pasien",)),
           ("fasilitas_kesehatan_jenis_tidak_diketahui", "Fasilitas kesehatan (jenis belum diketahui)", "slot_kunjungan", ())),
    *_subs("pasar_rakyat",
           ("pasar", "Pasar rakyat", "lapak", ("pedagang", "pengunjung")),
           ("tempat_pelelangan_ikan", "Tempat pelelangan ikan", "lapak", ("nelayan", "pedagang"))),
    *_subs("pemerintahan",
           ("kantor_desa_kelurahan", "Kantor desa dan kelurahan", "slot_per_hari", ("pemohon layanan",)),
           ("kantor_kecamatan", "Kantor kecamatan", "slot_per_hari", ("pemohon layanan",)),
           ("mal_pelayanan_publik", "Mal pelayanan publik", "slot_per_hari", ("pemohon layanan",)),
           ("kantor_pemerintah_lainnya", "Kantor pemerintah lainnya", "slot_per_hari", ("pemohon layanan",)),
           ("pengadilan", "Pengadilan", "slot_per_hari", ("pemohon layanan",))),
    *_subs("pelayanan_sosial",
           ("masjid_musala", "Masjid dan musala", "jemaah", ("jemaah",)),
           ("gereja", "Gereja", "jemaah", ("jemaah",)),
           ("vihara_pura", "Vihara, pura dan klenteng", "jemaah", ("jemaah",)),
           ("tempat_ibadah_agama_tidak_diketahui", "Tempat ibadah (agama belum diketahui)", "jemaah", ("jemaah",)),
           ("lembaga_keagamaan", "Lembaga keagamaan", "pengguna", ()),
           ("layanan_sosial", "Pusat layanan sosial, lansia, rumah singgah", "tempat_layanan", ("lansia", "penyandang disabilitas")),
           ("balai_warga", "Balai warga dan pusat komunitas", "kursi", ("warga umum",))),
    *_subs("budaya",
           ("balai_budaya", "Balai budaya", "kursi", ("komunitas",)),
           ("gedung_pertunjukan", "Gedung pertunjukan", "kursi", ("pengunjung",)),
           ("museum", "Museum", "pengunjung_per_sesi", ("pengunjung",)),
           ("perpustakaan", "Perpustakaan", "kursi", ("pengunjung",)),
           ("situs_bersejarah", "Situs bersejarah", "pengunjung_per_sesi", ("pengunjung",))),
    *_subs("olahraga",
           ("stadion_gor", "Stadion dan GOR", "slot_per_jam", ("warga umum",)),
           ("lapangan_olahraga", "Lapangan olahraga", "slot_per_jam", ("warga umum",)),
           ("kolam_renang", "Kolam renang", "slot_per_jam", ("warga umum",)),
           ("fasilitas_kebugaran", "Fasilitas kebugaran", "slot_per_jam", ("warga umum",)),
           ("fasilitas_olahraga_lainnya", "Fasilitas olahraga lainnya", "slot_per_jam", ("warga umum",))),
    *_subs("keselamatan",
           ("pos_pemadam", "Pos pemadam kebakaran", "unit_siap", ("warga umum",)),
           ("pos_penyelamatan_bpbd", "Pos penyelamatan dan BPBD", "unit_siap", ("warga umum",)),
           ("kantor_polisi", "Kantor dan pos polisi", "unit_siap", ("warga umum",))),
    *_subs("kebencanaan",
           ("tempat_evakuasi", "Tempat evakuasi", "pengungsi", ("pengungsi",)),
           ("shelter_belum_terverifikasi", "Shelter (fungsi evakuasi belum terverifikasi)", "pengungsi", ())),
    *_subs("transportasi",
           ("terminal_bus", "Terminal bus", "penumpang_per_jam", ("penumpang",)),
           ("stasiun_kereta", "Stasiun kereta", "penumpang_per_jam", ("penumpang",)),
           ("terminal_penyeberangan", "Terminal penyeberangan dan pelabuhan penumpang", "penumpang_per_jam", ("penumpang",)),
           ("halte_simpul_transit", "Halte dan simpul transit", "penumpang_per_jam", ("penumpang",)),
           ("bandara_landasan", "Bandara dan landasan", "penumpang_per_jam", ("penumpang",))),
    *_subs("utilitas",
           ("air_minum", "Air minum (penyedia dan titik layanan)", "volume_per_hari", ("rumah tangga",)),
           ("sanitasi_toilet_umum", "Sanitasi dan toilet umum", "pengguna_per_hari", ("warga umum",)),
           ("persampahan", "Persampahan (TPS/TPA)", "volume_per_hari", ("rumah tangga",))),
    *_subs("rth",
           ("taman", "Taman", "luas_efektif", ("warga umum",)),
           ("taman_bermain", "Taman bermain", "luas_efektif", ("anak-anak",)),
           ("alun_alun_plaza", "Alun-alun dan plaza", "luas_efektif", ("warga umum",)),
           ("ruang_terbuka_pesisir", "Ruang terbuka pesisir", "luas_efektif", ("warga umum",))),
)

ALL_SUBTYPES = _SUBTYPES
SUBTYPES = {(s.family_id, s.subtype_id): s for s in _SUBTYPES}
assert len(SUBTYPES) == len(_SUBTYPES)
assert {s.family_id for s in _SUBTYPES} == set(FAMILY_ORDER)


def subtypes_of(family_id):
    return tuple(s for s in _SUBTYPES if s.family_id == family_id)


def family_label(family_id):
    return FAMILIES[family_id].label


# -- klasifikasi ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Classification:
    family_id: str
    subtype_id: str
    basis: str  # "kategori" | "nama" | "eksplisit"
    reason_codes: tuple = field(default=())


def fold(text):
    """Huruf kecil, aksen dilipat ke ASCII, bukan huruf/angka menjadi satu spasi."""
    text = unicodedata.normalize("NFKD", str(text or "")).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _words(pattern):
    return re.compile(r"(?<![a-z0-9])(?:" + pattern + r")(?![a-z0-9])")


# Kata kunci nama. Urutan penting: yang lebih spesifik lebih dahulu. Tiap entri:
# (keluarga yang boleh dikenai, pola, subjenis).
_NAME_RULES = (
    ("kesehatan", _words(r"puskesmas pembantu|pustu"), "pustu"),
    ("kesehatan", _words(r"puskesmas|pkm"), "puskesmas"),
    ("kesehatan", _words(r"rsud|rsu|rsia|rs|rumah sakit"), "rumah_sakit"),
    ("kesehatan", _words(r"klinik|poliklinik|balai pengobatan|praktik|praktek|bidan|dokter"), "klinik"),
    ("kesehatan", _words(r"apotek|apotik"), "apotek"),
    ("pendidikan", _words(r"paud|tk|ra|kb|kelompok bermain|taman kanak kanak|raudhatul athfal"), "paud_tk"),
    ("pendidikan", _words(r"sdn|sdi|sdit|sd|mi|min|mis|madrasah ibtidaiyah|sekolah dasar"), "sd_mi"),
    ("pendidikan", _words(r"smpn|smpi|smpit|smp|mtsn|mts|madrasah tsanawiyah|sekolah menengah pertama"), "smp_mts"),
    ("pendidikan", _words(r"sman|smai|sma|smkn|smk|man|ma|madrasah aliyah|sekolah menengah atas|sekolah menengah kejuruan"), "sma_smk_ma"),
    ("pendidikan", _words(r"universitas|institut|politeknik|akademi|stikes|stai|sekolah tinggi|uin|iain"), "perguruan_tinggi"),
    ("pasar_rakyat", _words(r"tempat pelelangan ikan|tpi"), "tempat_pelelangan_ikan"),
    ("pasar_rakyat", _words(r"pasar|psr"), "pasar"),
    ("pemerintahan", _words(r"mal pelayanan publik|mpp"), "mal_pelayanan_publik"),
    ("pemerintahan", _words(r"kantor kecamatan|kecamatan|camat"), "kantor_kecamatan"),
    ("pemerintahan", _words(r"kantor desa|kantor kelurahan|balai desa|kelurahan|kel|kades|kepala desa"), "kantor_desa_kelurahan"),
    ("pelayanan_sosial", _words(r"masjid|musala|mushola|musholla|langgar|surau"), "masjid_musala"),
    ("pelayanan_sosial", _words(r"gereja|gki|gpib|hkbp|katolik"), "gereja"),
    ("pelayanan_sosial", _words(r"vihara|klenteng|kelenteng|pura|wihara"), "vihara_pura"),
    ("kebencanaan", _words(r"tempat evakuasi sementara|tempat evakuasi|tes|titik kumpul|shelter tsunami|shelter banjir"), "tempat_evakuasi"),
    ("keselamatan", _words(r"pemadam kebakaran|pemadam|damkar"), "pos_pemadam"),
    ("keselamatan", _words(r"bpbd|basarnas|sar|pos penyelamatan"), "pos_penyelamatan_bpbd"),
)

# Kategori sumber (kategori Overture, nilai tag OSM, jenis daftar resmi yang sudah dibakukan).
# Nilai: (keluarga, subjenis). ``None`` pada subjenis tidak dipakai.
_CATEGORY_MAP = {
    # pendidikan
    "preschool": ("pendidikan", "paud_tk"), "kindergarten": ("pendidikan", "paud_tk"),
    "elementary_school": ("pendidikan", "sd_mi"), "middle_school": ("pendidikan", "smp_mts"),
    "high_school": ("pendidikan", "sma_smk_ma"), "college_university": ("pendidikan", "perguruan_tinggi"),
    "university": ("pendidikan", "perguruan_tinggi"), "college": ("pendidikan", "perguruan_tinggi"),
    "campus_building": ("pendidikan", "perguruan_tinggi"),
    "school": ("pendidikan", "satuan_pendidikan_jenjang_tidak_diketahui"),
    "place_of_learning": ("pendidikan", "satuan_pendidikan_jenjang_tidak_diketahui"),
    "education": ("pendidikan", "satuan_pendidikan_jenjang_tidak_diketahui"),
    "specialty_school": ("pendidikan", "satuan_pendidikan_jenjang_tidak_diketahui"),
    "tutoring_service": ("pendidikan", "pendidikan_nonformal"),
    "educational_service": ("pendidikan", "pendidikan_nonformal"),
    # kesehatan
    "hospital": ("kesehatan", "rumah_sakit"), "clinic": ("kesehatan", "klinik"),
    "doctors": ("kesehatan", "klinik"), "dentist": ("kesehatan", "klinik"),
    "outpatient_care_facility": ("kesehatan", "klinik"), "dental_clinic": ("kesehatan", "klinik"),
    "primary_care_or_general_clinic": ("kesehatan", "klinik"), "pediatric_clinic": ("kesehatan", "klinik"),
    "vision_or_eye_care_clinic": ("kesehatan", "klinik"), "behavioral_or_mental_health_clinic": ("kesehatan", "klinik"),
    "reproductive_perinatal_and_womens_care": ("kesehatan", "klinik"),
    "pharmacy": ("kesehatan", "apotek"), "pharmacy_and_drug_store": ("kesehatan", "apotek"),
    "diagnostics_imaging_or_lab_service": ("kesehatan", "penunjang_kesehatan"),
    "blood_bank": ("kesehatan", "penunjang_kesehatan"),
    "health_care": ("kesehatan", "fasilitas_kesehatan_jenis_tidak_diketahui"),
    "medical_service": ("kesehatan", "fasilitas_kesehatan_jenis_tidak_diketahui"),
    "specialized_medical_facility": ("kesehatan", "fasilitas_kesehatan_jenis_tidak_diketahui"),
    "specialized_health_care": ("kesehatan", "fasilitas_kesehatan_jenis_tidak_diketahui"),
    "puskesmas": ("kesehatan", "puskesmas"), "pustu": ("kesehatan", "pustu"),
    # pasar
    "marketplace": ("pasar_rakyat", "pasar"), "farmers_market": ("pasar_rakyat", "pasar"),
    "pasar": ("pasar_rakyat", "pasar"), "tpi": ("pasar_rakyat", "tempat_pelelangan_ikan"),
    "fish_auction": ("pasar_rakyat", "tempat_pelelangan_ikan"),
    # pemerintahan
    "government_office": ("pemerintahan", "kantor_pemerintah_lainnya"),
    "community_and_government": ("pemerintahan", "kantor_pemerintah_lainnya"),
    "townhall": ("pemerintahan", "kantor_pemerintah_lainnya"),
    "courthouse": ("pemerintahan", "pengadilan"), "courts": ("pemerintahan", "pengadilan"),
    # pelayanan sosial
    "muslim_place_of_worship": ("pelayanan_sosial", "masjid_musala"), "mosque": ("pelayanan_sosial", "masjid_musala"),
    "christian_place_of_worship": ("pelayanan_sosial", "gereja"), "church": ("pelayanan_sosial", "gereja"),
    "buddhist_place_of_worship": ("pelayanan_sosial", "vihara_pura"), "hindu_place_of_worship": ("pelayanan_sosial", "vihara_pura"),
    "place_of_worship": ("pelayanan_sosial", "tempat_ibadah_agama_tidak_diketahui"),
    "religious_organization": ("pelayanan_sosial", "lembaga_keagamaan"),
    "social_or_community_service": ("pelayanan_sosial", "layanan_sosial"),
    "social_facility": ("pelayanan_sosial", "layanan_sosial"), "family_service": ("pelayanan_sosial", "layanan_sosial"),
    "community_center": ("pelayanan_sosial", "balai_warga"), "community_centre": ("pelayanan_sosial", "balai_warga"),
    # budaya
    "museum": ("budaya", "museum"), "cultural_center": ("budaya", "balai_budaya"),
    "arts_centre": ("budaya", "balai_budaya"), "theatre": ("budaya", "gedung_pertunjukan"),
    "music_venue": ("budaya", "gedung_pertunjukan"), "library": ("budaya", "perpustakaan"),
    "historic_site": ("budaya", "situs_bersejarah"),
    # olahraga
    "stadium_arena": ("olahraga", "stadion_gor"), "stadium": ("olahraga", "stadion_gor"),
    "sports_centre": ("olahraga", "stadion_gor"),
    "sport_field": ("olahraga", "lapangan_olahraga"), "pitch": ("olahraga", "lapangan_olahraga"),
    "swimming_pool": ("olahraga", "kolam_renang"),
    "gym": ("olahraga", "fasilitas_kebugaran"), "sport_or_fitness_facility": ("olahraga", "fasilitas_kebugaran"),
    "fitness_centre": ("olahraga", "fasilitas_kebugaran"),
    "sports_and_recreation": ("olahraga", "fasilitas_olahraga_lainnya"),
    # keselamatan
    "fire_station": ("keselamatan", "pos_pemadam"),
    "police_station": ("keselamatan", "kantor_polisi"), "police": ("keselamatan", "kantor_polisi"),
    # kebencanaan
    "shelter": ("kebencanaan", "shelter_belum_terverifikasi"),
    "evacuation_center": ("kebencanaan", "tempat_evakuasi"), "assembly_point": ("kebencanaan", "tempat_evakuasi"),
    "tempat_evakuasi": ("kebencanaan", "tempat_evakuasi"),
    # transportasi
    "bus_station": ("transportasi", "terminal_bus"), "train_station": ("transportasi", "stasiun_kereta"),
    "railway_station": ("transportasi", "stasiun_kereta"),
    "ferry_terminal": ("transportasi", "terminal_penyeberangan"),
    "public_transit_facility_or_service": ("transportasi", "halte_simpul_transit"),
    "bus_stop": ("transportasi", "halte_simpul_transit"),
    "airport": ("transportasi", "bandara_landasan"), "aerodrome": ("transportasi", "bandara_landasan"),
    # utilitas
    "water_utility_provider": ("utilitas", "air_minum"), "drinking_water": ("utilitas", "air_minum"),
    "toilets": ("utilitas", "sanitasi_toilet_umum"),
    "waste_transfer_station": ("utilitas", "persampahan"), "recycling": ("utilitas", "persampahan"),
    # rth
    "park": ("rth", "taman"), "garden": ("rth", "taman"), "playground": ("rth", "taman_bermain"),
    "public_plaza": ("rth", "alun_alun_plaza"), "town_square": ("rth", "alun_alun_plaza"),
}

# Kategori yang SENGAJA di luar katalog (komersial atau bukan fasilitas layanan publik);
# dipakai dokumentasi, bukan perilaku: kategori tak dikenal juga diperlakukan luar katalog.
KATEGORI_LUAR_KATALOG_CONTOH = (
    "restaurant", "cafe", "bank_or_credit_union", "lodging", "gas_station", "grave_yard",
    "sport_league", "sport_team", "jail_or_prison", "military_site", "post_office",
)

# Aturan nama hanya boleh MENIMPA kategori bila kategori itu umum (tidak spesifik).
_GENERIC_CATEGORIES = {
    "pendidikan": {"school", "place_of_learning", "education", "specialty_school", "campus_building"},
    "kesehatan": {"hospital", "clinic", "health_care", "medical_service", "specialized_medical_facility",
                  "specialized_health_care", "outpatient_care_facility", "primary_care_or_general_clinic"},
    "pemerintahan": {"government_office", "community_and_government", "townhall"},
    "pelayanan_sosial": {"religious_organization", "place_of_worship"},
}
_NAME_FAMILIES = {"kesehatan", "pendidikan", "pasar_rakyat", "pemerintahan", "kebencanaan", "keselamatan",
                  "pelayanan_sosial"}


def _by_name(name, families):
    folded = fold(name)
    if not folded:
        return None
    for family_id, pattern, subtype in _NAME_RULES:
        if family_id in families and pattern.search(folded):
            return family_id, subtype
    return None


def classify(category=None, name=None):
    """``Classification`` untuk (kategori sumber, nama) atau ``None`` bila di luar katalog.

    Kategori spesifik menang atas nama. Nama menang atas kategori umum pada keluarga
    ``_GENERIC_CATEGORIES`` (mis. Overture memberi "hospital" pada puskesmas) dan mengisi kategori
    kosong untuk keluarga yang namanya bermakna jelas. Nama TIDAK pernah menarik fasilitas keluar dari
    keluarga lain (tempat ibadah bernama "Masjid SD" tetap tempat ibadah).
    """
    key = fold(category).replace(" ", "_") if category else ""
    mapped = _CATEGORY_MAP.get(key)
    if mapped is None:
        hit = _by_name(name, _NAME_FAMILIES) if not key else None
        if hit and key == "":
            return Classification(hit[0], hit[1], "nama", ("subtype_dari_nama",))
        return None
    family_id, subtype = mapped
    generic = _GENERIC_CATEGORIES.get(family_id, ())
    if key in generic:
        hit = _by_name(name, {family_id})
        if hit and hit[1] != subtype:
            return Classification(hit[0], hit[1], "nama", ("subtype_dari_nama",))
    reasons = []
    if subtype.endswith("jenjang_tidak_diketahui") or subtype.endswith("jenis_tidak_diketahui") \
            or subtype.endswith("agama_tidak_diketahui"):
        reasons.append("subtype_tidak_dirinci")
    if subtype == "shelter_belum_terverifikasi":
        reasons.append("fungsi_evakuasi_belum_terverifikasi")
    if subtype == "tempat_evakuasi" and key not in {"evacuation_center", "assembly_point", "tempat_evakuasi"}:
        reasons.append("fungsi_evakuasi_belum_terverifikasi")
    return Classification(family_id, subtype, "kategori", tuple(reasons))


def explicit(family_id, subtype_id):
    """Klasifikasi dari penetapan eksplisit sumber (mis. kolom fungsi). Menolak yang tidak ada di katalog."""
    if (family_id, subtype_id) not in SUBTYPES:
        raise ValueError(f"Subjenis tidak ada di katalog: {family_id}/{subtype_id}")
    return Classification(family_id, subtype_id, "eksplisit", ())


def catalog_summary():
    """Katalog sebagai kamus JSON (untuk berkas inventaris dan dokumentasi)."""
    return {
        "versi": CATALOG_VERSION, "status": CATALOG_STATUS,
        "keluarga": [
            {"family_id": f.family_id, "label": f.label, "contoh": f.examples, "satuan_permintaan": f.demand_unit,
             "indikator_pertama": f.first_indicator, "bangunan_multifungsi": f.multifunction,
             "populasi_waktu": f.population_time, "kelompok_pengguna": list(f.target_groups),
             "data_minimum": list(f.min_data),
             "subjenis": [{"subtype_id": s.subtype_id, "label": s.label, "satuan_kapasitas_lazim": s.capacity_kind}
                          for s in subtypes_of(f.family_id)]}
            for f in FAMILIES.values()],
    }


# Praktik perorangan: nama usaha adalah nama orang (dokter, bidan, perawat). Nama itu tidak disimpan
# (requirement.md butir 6); fasilitasnya tetap masuk inventaris. Heuristik awalan nama, bukan deteksi pasti.
_PRACTICE = re.compile(r"^(dr|drg|dokter|bidan|bd|ns|ners|praktik|praktek)(?![a-z0-9])")
# Pada subtipe praktik/klinik kecil, gelar atau sapaan orang di posisi mana pun menandai nama orang
# ("Klinik dr. Nur Rochim", "Klinik Dr Henry", "Miago pak joko", "Klinik Hj. Siti"). Rumah sakit, puskesmas dan
# apotek tidak diperiksa di posisi mana pun karena nama institusi sering memuat gelar tokoh (RS dr. Soeselo).
_PERSON_TITLE = re.compile(
    r"(?<![a-z0-9])(dr|drg|dokter|bidan|bd|ns|ners|praktik|praktek|pak|bu|bapak|ibu|h|hj|haji|hajjah)(?![a-z0-9])")
PRACTICE_SUBTYPES = frozenset({"klinik", "penunjang_kesehatan", "fasilitas_kesehatan_jenis_tidak_diketahui"})
# Di luar kesehatan, usaha perorangan sering salah dikategorikan (mis. "Miago pak joko" berkategori sekolah di
# Overture). Sapaan "pak/bapak" di posisi mana pun hampir selalu nama orang, bukan nama lembaga.
_ADDRESS_TERM = re.compile(r"(?<![a-z0-9])(pak|bapak)(?![a-z0-9])")

def is_personal_practice(name, subtype=None, health=True):
    """True bila ``name`` tampak nama orang pada praktik perorangan.

    Awalan gelar ("dr. Andi", "Bidan Siti", "Praktek Dokter X") dikenali untuk semua subjenis kesehatan; gelar/sapaan
    di posisi mana pun (dr, drg, bidan, pak, bu, H, Hj) dikenali untuk ``PRACTICE_SUBTYPES``. Heuristik, bukan
    deteksi pasti; yang diragukan disamarkan karena nama orang tidak disimpan.
    """
    text = fold(name)
    if not health:  # keluarga non-kesehatan: hanya sapaan "pak/bapak"
        return bool(_ADDRESS_TERM.search(text))
    if _PRACTICE.search(text):
        return True
    return subtype in PRACTICE_SUBTYPES and bool(_PERSON_TITLE.search(text))
