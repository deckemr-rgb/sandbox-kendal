"""Kolektor daftar resmi fasilitas (KS-12): Kemdikbud, Kemenag, Kemenkes, BPJS dan pasar.

Keadaan sumber (11 Desember 2026)
---------------------------------
* ``referensi.data.kemdikbud.go.id`` dan ``fasyankes.kemkes.go.id`` tidak resolve (ENOTFOUND), dan
  keduanya ditahan di allowlist. ``emis.kemenag.go.id`` bermode ``perlu_keputusan_pemilik``. Host BPJS Kesehatan
  dan Kemendag (pasar) belum ada di allowlist. Kontak User-Agent juga belum ditetapkan, sehingga pengambilan
  langsung ditolak klien KS-10. Kolektor ini TIDAK menghindarinya: tugasnya tercatat sebagai kesenjangan di manifes.
* Alamat berkas pada ``default_url`` adalah usulan yang BELUM diverifikasi (``unverified_address``); pemilik
  atau koordinator mengonfirmasinya sebelum pengambilan langsung dibuka.
* Penguraian dikerjakan terhadap rekaman CSV/JSON sintetis berlabel (``synthetic=True``). Nama kolom
  mengikuti daftar alias di tiap kelas; bentuk keluaran portal nyata belum dicocokkan.

Aturan data
-----------
Hanya kolom whitelist yang masuk ``Record``. Kapasitas HANYA dari kolom eksplisit ``CAPACITY_COLUMNS`` dan
memerlukan tanggal rujukan (kolom ``tanggal_data`` atau ``data_date`` pemanggil); tanpa tanggal kapasitas dibiarkan
kosong dan registri mencatat ``kapasitas_sumber_tidak_lengkap``. Jumlah siswa atau pasien tidak dibaca (agregat
penggunaan bukan kapasitas, dan bukan bagian skema fasilitas). Baris perorangan (praktik dokter atau bidan
perorangan, yang namanya adalah nama orang) dilewati dan dihitung di ``atribusi``.
"""

from hashlib import sha256

from .common import (
    FasilitasSourceCollector, admin_code, columns_of, fold_key, make_record, personal_source_columns, pick,
    read_rows, to_float, operating_status,
)

NAME_ALIASES = ("nama", "nama_fasilitas", "nama_sekolah", "nama_satuan_pendidikan", "nama_madrasah",
                "nama_faskes", "nama_fasyankes", "nama_puskesmas", "nama_rs", "nama_pasar", "nama_lokasi")
ID_ALIASES = ("npsn", "nsm", "kode_faskes", "kode_fasyankes", "kode_sarana", "kode_pasar", "kode", "id")
LAT_ALIASES = ("lintang", "latitude", "lat")
LON_ALIASES = ("bujur", "longitude", "lon", "lng")
ADMIN_ALIASES = ("kode_desa", "kode_wilayah_desa", "kode_desa_kemendagri", "kode_kelurahan")
STATUS_ALIASES = ("status_operasional", "status_aktif")
DATE_ALIASES = ("tanggal_data", "periode_data", "tanggal_pembaruan")
VERIFIED_ALIASES = ("tanggal_verifikasi",)
FUNCTION_ALIASES = ("fungsi_tambahan", "fungsi_evakuasi")


class OfficialListCollector(FasilitasSourceCollector):
    """Dasar daftar resmi. Subkelas menetapkan tabel kategori dan kolom kapasitas."""

    category_aliases = ("jenis", "jenjang", "bentuk_pendidikan", "bentuk", "jenis_faskes", "jenis_fasilitas", "tipe")
    category_map = {}
    skip_categories = frozenset()  # kategori terlipat yang barisnya perorangan
    capacity_columns = ()  # ((kolom, jenis, satuan, periode), ...)
    source_rank = 0

    def normalize(self, artifact):
        rows = read_rows(artifact.file_path)
        stat = self._stat(artifact)
        stat["kolom_sumber_dibuang"] = personal_source_columns(rows)
        stat["kolom_sumber"] = [str(c) for c in columns_of(rows)]
        source_id = self.source_id(artifact)
        records = []
        for index, row in enumerate(rows, start=2):
            stat["baris_dibaca"] += 1
            name = pick(row, NAME_ALIASES)
            raw_category = pick(row, self.category_aliases)
            ident = pick(row, ID_ALIASES)
            texts = [str(v) for v in (name, raw_category, ident, pick(row, ADMIN_ALIASES)) if v is not None]
            if not self.pii_gate(artifact, texts):
                continue
            folded = fold_key(raw_category) if raw_category is not None else ""
            if folded in self.skip_categories:
                stat["baris_dilewati_perorangan"] += 1
                continue
            lon, lat = to_float(pick(row, LON_ALIASES)), to_float(pick(row, LAT_ALIASES))
            if lon is None or lat is None:
                stat["baris_tanpa_koordinat"] += 1
                lon = lat = None
            category = self.category_map.get(folded, folded or None)
            name = str(name).strip() if name is not None else None
            if ident is not None:
                ref = f"{self.key}:{str(ident).strip()}"
            else:
                digest = sha256(f"{name}|{lon}|{lat}|{folded}".encode("utf-8")).hexdigest()[:12]
                ref = f"{self.key}:h-{digest}"
            code = admin_code(pick(row, ADMIN_ALIASES))
            verified = pick(row, VERIFIED_ALIASES)
            functions = []
            for raw in str(pick(row, FUNCTION_ALIASES) or "").replace(";", ",").split(","):
                token = raw.strip().lower()
                if token in ("tempat_evakuasi", "evakuasi"):
                    functions.append(("kebencanaan", "tempat_evakuasi"))
            records.append(make_record(
                artifact.task_id, f"baris {index}", object_ref=ref, source_id=source_id,
                source_rank=self.source_rank, name=name, category=category, lon=lon, lat=lat,
                admin_codes=[code] if code else [], capacity=self._capacity(row),
                status=operating_status(pick(row, STATUS_ALIASES)),
                verified_at=str(verified).strip() if verified else None, functions=functions))
        return records

    def _capacity(self, row):
        """Kapasitas dari kolom eksplisit; ``None`` bila tidak ada kolomnya. Tidak pernah dihitung atau diisi."""
        when = pick(row, DATE_ALIASES) or self.data_date
        for column, kind, unit, period in self.capacity_columns:
            value = pick(row, (column,))
            if value is None:
                continue
            number = str(value).strip().replace(",", ".")
            return {"kind": kind, "value": number, "unit": unit, "period": period,
                    "effective_from": str(when).strip() if when else None, "effective_to": None}
        return None


class KemdikbudCollector(OfficialListCollector):
    key = "kemdikbud"
    publisher = "Kemendikdasmen (Data Referensi Satuan Pendidikan)"
    title = "Daftar satuan pendidikan Kabupaten Kendal (dikdasmen)"
    default_url = "https://referensi.data.kemdikbud.go.id/pendidikan/dikdas/032400/3"
    filename = "kemdikbud-satuan-pendidikan-kendal.csv"
    requested_data = "Daftar satuan pendidikan Kendal: NPSN, nama, jenjang, titik, kode desa, jumlah ruang kelas"
    category_map = {
        "tk": "preschool", "paud": "preschool", "kb": "preschool", "kelompok_bermain": "preschool",
        "tpa": "preschool", "sps": "preschool", "sd": "elementary_school", "sdlb": "elementary_school",
        "sekolah_dasar": "elementary_school", "smp": "middle_school", "smplb": "middle_school",
        "sma": "high_school", "smk": "high_school", "smalb": "high_school", "slb": "specialty_school",
        "pkbm": "tutoring_service", "skb": "tutoring_service", "lkp": "tutoring_service",
        "kursus": "tutoring_service", "pt": "college_university", "perguruan_tinggi": "college_university",
    }
    capacity_columns = (("jumlah_ruang_kelas", "ruang_kelas", "ruang", "stok"),)


class KemenagCollector(OfficialListCollector):
    key = "kemenag"
    publisher = "Kementerian Agama (EMIS)"
    title = "Daftar madrasah dan satuan pendidikan keagamaan Kabupaten Kendal"
    default_url = "https://emis.kemenag.go.id/"
    filename = "kemenag-madrasah-kendal.csv"
    requested_data = "Daftar madrasah Kendal: NSM, nama, jenjang (RA/MI/MTs/MA), titik, kode desa"
    category_map = {
        "ra": "preschool", "mi": "elementary_school", "mts": "middle_school", "ma": "high_school",
        "mak": "high_school", "pondok_pesantren": "school", "ponpes": "school", "pesantren": "school",
        "pt_keagamaan": "college_university",
    }
    capacity_columns = (("jumlah_ruang_kelas", "ruang_kelas", "ruang", "stok"),)


class KemenkesCollector(OfficialListCollector):
    key = "kemenkes"
    publisher = "Kementerian Kesehatan (registri fasilitas pelayanan kesehatan)"
    title = "Daftar fasilitas pelayanan kesehatan Kabupaten Kendal"
    default_url = "https://fasyankes.kemkes.go.id/"
    filename = "kemenkes-fasyankes-kendal.csv"
    requested_data = "Daftar fasyankes Kendal: kode, nama, jenis, titik, kode desa, jumlah tempat tidur"
    category_map = {
        "puskesmas": "puskesmas", "puskesmas_pembantu": "pustu", "pustu": "pustu", "rumah_sakit": "hospital",
        "rs": "hospital", "rsud": "hospital", "rsu": "hospital", "klinik": "clinic", "klinik_pratama": "clinic",
        "klinik_utama": "clinic", "balai_pengobatan": "clinic", "apotek": "pharmacy",
        "laboratorium": "diagnostics_imaging_or_lab_service",
        "laboratorium_kesehatan": "diagnostics_imaging_or_lab_service",
    }
    skip_categories = frozenset({"dokter_praktik_perorangan", "dokter_gigi_praktik_perorangan",
                                 "praktik_mandiri_bidan", "praktik_mandiri_perawat"})
    capacity_columns = (("jumlah_tempat_tidur", "tempat_tidur", "tempat_tidur", "stok"),)


class BpjsCollector(OfficialListCollector):
    key = "bpjs"
    publisher = "BPJS Kesehatan (daftar fasilitas kesehatan)"
    title = "Daftar fasilitas kesehatan mitra BPJS Kesehatan Kabupaten Kendal"
    default_url = "https://www.bpjs-kesehatan.go.id/"
    filename = "bpjs-faskes-kendal.csv"
    requested_data = "Daftar FKTP dan FKRTL mitra BPJS Kendal: nama, jenis, titik"
    source_rank = 1  # di bawah Kemenkes: BPJS adalah daftar mitra, bukan registri
    category_map = {
        "puskesmas": "puskesmas", "klinik_pratama": "clinic", "klinik": "clinic", "rumah_sakit": "hospital",
        "rs": "hospital", "apotek": "pharmacy",
    }
    skip_categories = frozenset({"dokter_praktik_perorangan", "dokter_gigi", "dokter_gigi_praktik_perorangan",
                                 "dokter_keluarga", "praktik_mandiri_bidan"})


class PasarCollector(OfficialListCollector):
    key = "pasar"
    publisher = "Kemendag dan Dinas Perdagangan Kabupaten Kendal (daftar pasar rakyat)"
    title = "Daftar pasar rakyat dan tempat pelelangan ikan Kabupaten Kendal"
    default_url = "https://www.kemendag.go.id/"
    filename = "pasar-rakyat-kendal.csv"
    requested_data = "Daftar pasar rakyat dan TPI Kendal: nama, jenis, titik, jumlah kios atau lapak, hari pasar"
    category_map = {
        "pasar_rakyat": "marketplace", "pasar_tradisional": "marketplace", "pasar": "marketplace",
        "pasar_hewan": "marketplace", "tpi": "tpi", "tempat_pelelangan_ikan": "tpi",
    }
    capacity_columns = (("jumlah_lapak", "lapak", "lapak", "stok"), ("jumlah_kios", "kios", "kios", "stok"))


OFFICIAL_COLLECTORS = (KemdikbudCollector, KemenagCollector, KemenkesCollector, BpjsCollector, PasarCollector)
