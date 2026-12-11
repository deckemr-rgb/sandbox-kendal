"""Sumber jarak jauh kolektor ekonomi (KS-14): rencana pengambilan dan pembaca rekaman.

Catatan desain
--------------
``TUGAS_JAUH`` adalah rencana pengambilan untuk DJPK, SIRUP, INAPROC, LPSE Kendal, IRIO dan I-O
BPS serta UMK. Alamat berbentuk beranda penerbit atau alamat yang sudah tercatat di repo; alamat
berkas data belum diverifikasi (``params["alamat_status"]``) karena pengambilan langsung belum
dijalankan (kontak User-Agent belum ditetapkan, lihat ``allowlist.json``). Semua pengambilan lewat
``HttpClient`` KS-10.

Pembaca di bawah ini membaca BENTUK NETRAL yang didokumentasikan di sini, bukan bentuk berkas asli
yang belum pernah dilihat. Tes memakai rekaman sintetis berlabel pada bentuk netral itu. Adaptor
bentuk asli (XLSX DJPK, JSON SIRUP, HTML LPSE, XLSX IRIO, PDF Kepgub) ditulis setelah satu berkas
asli terambil. Berkas yang tidak sesuai bentuk menghasilkan satu rekaman ``catatan_format`` bukan
galat:

* ``apbd_csv``: kolom ``kode_pemda|kode_wilayah``, ``tahun|tahun_anggaran``, ``jenis``,
  ``uraian|pos``, ``anggaran``, ``realisasi``, ``satuan``.
* ``paket_json`` / ``paket_html``: baris paket dengan kolom ``kode_rup|kode_paket``,
  ``nama_paket``, ``satuan_kerja``, ``pagu``, ``nilai_kontrak``, ``realisasi``, ``satuan``,
  ``tahun_anggaran``, ``lokasi``, ``jenis_pengadaan``, ``metode``, ``sumber_dana``, ``penyedia``,
  ``tahap`` dan opsional ``data_pra_proyek``. Nilai berawalan ``Rp`` berarti satuan rupiah.
* ``irio_csv``: kolom ``jenis`` (``sektor`` atau ``transaksi``), ``kode``, ``nama``, ``tingkat``,
  ``wilayah_asal``, ``sektor_asal``, ``wilayah_tujuan``, ``sektor_tujuan``, ``nilai``, ``satuan``,
  ``tahun_harga``, ``dasar_harga``. Semua rekaman IRIO tingkat provinsi atau nasional membawa kode
  ``irio_bukan_tingkat_kabupaten`` dan ``turunan_kendal_diestimasi``.
* ``umk_csv``: kolom ``wilayah``, ``tahun_berlaku``, ``upah_bulanan``, ``satuan``, ``dasar_hukum``;
  hanya baris Kendal dipakai.

Aturan umum: setiap nilai uang memerlukan satuan dan tahun harga (``nilai.py``); nilai tanpa
keduanya menjadi rekaman ``ditolak``. Baris yang kolom tekstnya memuat NIK, telepon atau email
dibuang (``ditolak``, kode ``pii_nilai_*``). Nama penyedia perorangan dikosongkan.
"""

import csv
from html.parser import HTMLParser
import io
import json
import re

from ..base import FetchTask, Record
from . import _umum
from .privasi import pindai_baris, tangani_penyedia
from .proyek import KandidatDitolak, susun_kandidat

KELOMPOK = "ekonomi"
_ALIAS = {
    "kode": ("kode_rup", "kode_paket", "kode_tender", "kode"),
    "nama_paket": ("nama_paket", "paket", "nama_pekerjaan", "uraian_paket"),
    "satuan_kerja": ("satuan_kerja", "skpd", "opd", "klpd"),
    "pagu": ("pagu", "pagu_anggaran"),
    "kontrak": ("nilai_kontrak", "nilai_pemenang", "harga_kontrak"),
    "realisasi": ("realisasi", "nilai_realisasi"),
    "satuan": ("satuan", "unit"),
    "tahun_anggaran": ("tahun_anggaran", "tahun"),
    "lokasi": ("lokasi", "lokasi_pekerjaan"),
    "jenis_pengadaan": ("jenis_pengadaan", "kategori"),
    "metode": ("metode", "metode_pemilihan"),
    "sumber_dana": ("sumber_dana",),
    "penyedia": ("penyedia", "pemenang", "nama_penyedia"),
    "fase": ("tahap", "status", "fase"),
    "pra_proyek": ("data_pra_proyek",),
}
_KOLOM_TEKS = ("nama_paket", "satuan_kerja", "lokasi", "jenis_pengadaan", "metode", "sumber_dana",
               "penyedia")
_FASE = (
    (("batal", "gagal"), "dibatalkan"),
    (("selesai", "serah terima", "pho", "fho", "tuntas"), "selesai"),
    (("operasi", "operasional"), "operasi"),
    (("kontrak", "pelaksanaan", "konstruksi", "berjalan", "dikerjakan"), "konstruksi"),
    (("rencana", "perencanaan", "pengumuman", "tender", "seleksi", "persiapan"), "perencanaan"),
)

TUGAS_JAUH = (
    FetchTask(
        url="https://djpk.kemenkeu.go.id/", group=KELOMPOK, filename="djpk-apbd-kendal.csv",
        description="APBD dan realisasi Kabupaten Kendal (DJPK)",
        requested_data=("APBD dan realisasi Kabupaten Kendal per tahun anggaran dengan satuan dan tahun harga. "
                        "Belum terkumpul: pengambilan langsung belum dijalankan."),
        license="Hak cipta DJPK; tanpa lisensi terbuka (allowlist.json)",
        params={"format": "apbd_csv", "publisher": "Direktorat Jenderal Perimbangan Keuangan, Kementerian Keuangan",
                "judul": "Data APBD dan realisasi Kabupaten Kendal", "locator": "berkas penuh",
                "geografi": "33.24", "alamat_status": "beranda_penerbit_alamat_berkas_belum_diverifikasi"}),
    FetchTask(
        url="https://sirup.inaproc.id/", group=KELOMPOK, filename="sirup-paket-kendal.json",
        description="Paket pengadaan Kabupaten Kendal (SIRUP)",
        requested_data=("Paket RUP Kendal dengan pagu, lokasi, lingkup, tahun anggaran, tahap dan realisasi; daftar "
                        "proyek historis berrealisasi belum terkumpul: pengambilan langsung belum dijalankan."),
        license=None,
        params={"format": "paket_json", "publisher": "LKPP (SIRUP, INAPROC)",
                "judul": "Paket pengadaan Kabupaten Kendal (SIRUP)", "locator": "berkas penuh",
                "geografi": "33.24", "alamat_status": "beranda_penerbit_alamat_berkas_belum_diverifikasi"}),
    FetchTask(
        url="https://inaproc.id/", group=KELOMPOK, filename="inaproc-paket-kendal.json",
        description="Paket pengadaan dan kontrak Kabupaten Kendal (INAPROC)",
        requested_data=("Paket dan kontrak Kendal berrealisasi dari INAPROC; belum terkumpul: pengambilan langsung "
                        "belum dijalankan."),
        license=None,
        params={"format": "paket_json", "publisher": "LKPP (INAPROC)",
                "judul": "Paket pengadaan Kabupaten Kendal (INAPROC)", "locator": "berkas penuh",
                "geografi": "33.24", "alamat_status": "beranda_penerbit_alamat_berkas_belum_diverifikasi"}),
    FetchTask(
        url="https://lpse.kendalkab.go.id/", group=KELOMPOK, filename="lpse-kendal-paket.html",
        description="Paket tender LPSE Kabupaten Kendal",
        requested_data=("Daftar tender LPSE Kendal dengan nilai, pemenang badan usaha dan status; domain ditahan "
                        "(galat TLS). Belum terkumpul: pengambilan langsung belum dijalankan."),
        license=None,
        params={"format": "paket_html", "publisher": "Pemerintah Kabupaten Kendal (LPSE)",
                "judul": "Paket tender LPSE Kabupaten Kendal", "locator": "tabel daftar paket",
                "geografi": "33.24", "alamat_status": "beranda_penerbit_alamat_berkas_belum_diverifikasi"}),
    FetchTask(
        url=("https://www.bps.go.id/id/publication/2021/12/29/3ea49c0d856eceaba836792d/"
             "tabelinterregional-input-output-indonesia-tahun-2016-tahun-anggaran-2021.html"),
        group=KELOMPOK, filename="bps-irio-2016.csv",
        description="Tabel Interregional Input-Output Indonesia 2016 (BPS)",
        requested_data=("Matriks transaksi domestik IRIO 2016 dan daftar sektor dengan dasar harga. Tidak tersedia "
                        "untuk tingkat Kabupaten Kendal. Belum terkumpul: pengambilan langsung belum dijalankan."),
        license=("BPS www.bps.go.id: gratis, non-eksklusif, kredit ke BPS wajib (pasal 13 syarat penggunaan); "
                 "aturan turunan tidak disebut"),
        params={"format": "irio_csv", "publisher": "Badan Pusat Statistik",
                "judul": "Tabel Interregional Input-Output Indonesia Tahun 2016", "locator": "tabel transaksi domestik",
                "geografi": "ID", "alamat_status": "halaman_publikasi_tercatat_di_repo"}),
    FetchTask(
        url=("https://jateng.bps.go.id/id/publication/2021/12/28/54a352f63ba4fb091b30ffb0/"
             "tabel-input-output-provinsi-jawa-tengah-2016-tahun-anggaran-2021.html"),
        group=KELOMPOK, filename="bps-io-jateng-2016.csv",
        description="Tabel Input-Output Provinsi Jawa Tengah 2016 (BPS Jateng)",
        requested_data=("Matriks transaksi domestik I-O Jawa Tengah 2016 (52 industri) dengan dasar harga. Belum "
                        "terkumpul: pengambilan langsung belum dijalankan."),
        license=None,
        params={"format": "irio_csv", "publisher": "BPS Provinsi Jawa Tengah",
                "judul": "Tabel Input Output Provinsi Jawa Tengah 2016", "locator": "tabel transaksi domestik",
                "geografi": "33", "alamat_status": "halaman_publikasi_tercatat_di_repo"}),
    FetchTask(
        url="https://jdih.jatengprov.go.id/produk_hukum/kepgub/SK%20100.3.3.1_452_th_2026.pdf", group=KELOMPOK,
        filename="kepgub-umk-2027.pdf", description="UMK Jawa Tengah 2027 (Kepgub 100.3.3.1/452 Tahun 2026)",
        requested_data=("Lampiran UMK Kabupaten Kendal 2027 dari Kepgub; domain di luar allowlist. Nilai kutipan "
                        "tersedia dari register repo (berstatus kutipan belum terverifikasi). Berkas asli belum "
                        "terkumpul: pengambilan langsung belum dijalankan."),
        license=None,
        params={"format": "umk_csv", "publisher": "Gubernur Jawa Tengah",
                "judul": "Kepgub Jawa Tengah 100.3.3.1/452 Tahun 2026", "locator": "lampiran Kendal",
                "geografi": "33.24", "alamat_status": "alamat_tercatat_di_repo"}),
)


# -- pembaca bentuk -----------------------------------------------------------------------------


class _Tabel(HTMLParser):
    """Tabel HTML pertama yang memuat ``<th>``: ``(judul_kolom, baris)``."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tabel, self._baris, self._sel, self._th = [], None, None, False

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self._baris = []
        elif tag in ("td", "th") and self._baris is not None:
            self._sel, self._th = [], tag == "th"

    def handle_data(self, data):
        if self._sel is not None:
            self._sel.append(data)

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self._sel is not None:
            self._baris.append((" ".join("".join(self._sel).split()), self._th))
            self._sel = None
        elif tag == "tr" and self._baris is not None:
            if self._baris:
                self.tabel.append(self._baris)
            self._baris = None


def _baris_html(teks):
    parser = _Tabel()
    parser.feed(teks)
    if not parser.tabel or not all(th for _, th in parser.tabel[0]):
        return None
    judul = [_kunci(sel) for sel, _ in parser.tabel[0]]
    return [dict(zip(judul, (sel for sel, _ in baris))) for baris in parser.tabel[1:]]


def _kunci(teks):
    return re.sub(r"[^a-z0-9]+", "_", str(teks).strip().lower()).strip("_")


def _baris_csv(teks):
    pembaca = csv.DictReader(io.StringIO(teks))
    if not pembaca.fieldnames:
        return None
    return [{_kunci(k): (v if v is None else v.strip()) for k, v in baris.items() if k is not None}
            for baris in pembaca]


def _baris_json(teks):
    from decimal import Decimal
    try:
        data = json.loads(teks, parse_float=Decimal)
    except ValueError:
        return None
    if isinstance(data, dict):
        data = next((data[k] for k in ("data", "paket", "rows", "baris") if isinstance(data.get(k), list)), None)
    if not isinstance(data, list) or not all(isinstance(b, dict) for b in data):
        return None
    return [{_kunci(k): v for k, v in baris.items()} for baris in data]


def _kanon(baris, alias=_ALIAS):
    hasil = {}
    for nama, kandidat in alias.items():
        hasil[nama] = next((baris[k] for k in kandidat if baris.get(k) not in (None, "")), None)
    return hasil


def _uang(nilai, satuan):
    """Pisahkan awalan ``Rp``: ``("Rp 1.000", None)`` menjadi ``("1.000", "rupiah")``."""
    if isinstance(nilai, str):
        cocok = re.match(r"^\s*(?:rp\.?|idr)\s*(.*)$", nilai, re.IGNORECASE)
        if cocok:
            return cocok.group(1), satuan or "rupiah"
    return nilai, satuan


def _tahun(nilai):
    try:
        return int(str(nilai).strip()) if nilai not in (None, "") else None
    except ValueError:
        return None


def _fase(teks):
    if not teks:
        return None
    bawah = str(teks).lower()
    for kata, fase in _FASE:
        if any(k in bawah for k in kata):
            return fase
    return None


# -- normalisasi per bentuk --------------------------------------------------------------------


def normalisasi_apbd(task_id, baris_mentah):
    hasil = []
    for nomor, baris in enumerate(baris_mentah, start=2):
        locator = f"baris {nomor}"
        kanon = _kanon(baris, {
            "wilayah": ("kode_pemda", "kode_wilayah", "wilayah"), "tahun": ("tahun_anggaran", "tahun"),
            "jenis": ("jenis",), "pos": ("uraian", "pos"), "anggaran": ("anggaran",),
            "realisasi": ("realisasi",), "satuan": ("satuan", "unit")})
        wilayah = re.sub(r"\D", "", str(kanon["wilayah"] or ""))
        if wilayah != "3324":
            hasil.append(_umum.ditolak(task_id, locator, "wilayah_bukan_kendal", jenis_data="apbd"))
            continue
        pii = pindai_baris(kanon, ("pos", "jenis"))
        if pii:
            hasil.append(_umum.ditolak(task_id, locator, f"pii_nilai_{pii}", jenis_data="apbd"))
            continue
        tahun = _tahun(kanon["tahun"])
        ada = False
        for status, jenis_rekaman in (("anggaran", "apbd_anggaran"), ("realisasi", "apbd_realisasi")):
            if kanon[status] in (None, ""):
                continue
            ada = True
            nilai, satuan = _uang(kanon[status], kanon["satuan"])
            hasil.append(_umum.rekam(
                jenis_rekaman, task_id, locator, (nilai, satuan),
                {"geografi": _umum.GEOGRAFI_KENDAL, "tahun_anggaran": tahun, "jenis": kanon["jenis"],
                 "pos": kanon["pos"], "status_anggaran": status},
                tahun_harga=tahun, dasar_harga="berlaku",
                alasan=("tahun_harga_diturunkan_dari_tahun_anggaran",)))
        if not ada:
            hasil.append(_umum.ditolak(task_id, locator, "nilai_hilang", jenis_data="apbd", tahun_anggaran=tahun))
    return hasil


def normalisasi_paket(task_id, url, baris_mentah):
    hasil = []
    for nomor, baris in enumerate(baris_mentah, start=1):
        locator = f"baris {nomor}"
        kanon = _kanon(baris)
        pii = pindai_baris(kanon, _KOLOM_TEKS)
        if pii:
            hasil.append(_umum.ditolak(task_id, locator, f"pii_nilai_{pii}", jenis_data="paket_pengadaan"))
            continue
        tahun = _tahun(kanon["tahun_anggaran"])
        penyedia, jenis_penyedia, kode_penyedia = tangani_penyedia(kanon["penyedia"])
        alasan = ("tahun_harga_diturunkan_dari_tahun_anggaran",) + ((kode_penyedia,) if kode_penyedia else ())
        dasar = {"geografi": _umum.GEOGRAFI_KENDAL, "kode": kanon["kode"], "tahun_anggaran": tahun,
                 "nama_paket": kanon["nama_paket"], "satuan_kerja": kanon["satuan_kerja"],
                 "lokasi": kanon["lokasi"], "jenis_pengadaan": kanon["jenis_pengadaan"],
                 "metode": kanon["metode"], "sumber_dana": kanon["sumber_dana"], "penyedia": penyedia,
                 "penyedia_jenis": jenis_penyedia, "fase": _fase(kanon["fase"])}
        nilai_rekaman = {}
        for kunci, jenis_rekaman in (("pagu", "paket_pengadaan"), ("kontrak", "kontrak_paket"),
                                     ("realisasi", "realisasi_paket")):
            if kunci != "pagu" and kanon[kunci] in (None, ""):
                continue
            nilai, satuan = _uang(kanon[kunci], kanon["satuan"])
            rekaman = _umum.rekam(jenis_rekaman, task_id, locator, (nilai, satuan), dasar, alasan=alasan,
                                  tahun_harga=tahun, dasar_harga="berlaku")
            hasil.append(rekaman)
            nilai_rekaman[kunci] = rekaman
        if "pagu" in nilai_rekaman and "realisasi" in nilai_rekaman:
            hasil.extend(_kandidat_paket(task_id, url, locator, kanon, dasar, nilai_rekaman))
    return hasil


_KUNCI_NILAI = ("nilai", "nilai_asal", "satuan_asal", "satuan", "per", "tahun_harga", "dasar_harga")


def _kandidat_paket(task_id, url, locator, kanon, dasar, rekaman):
    if rekaman["pagu"].kind == "ditolak" or rekaman["realisasi"].kind == "ditolak":
        return [Record("bukan_kandidat", {"kode": kanon["kode"], "kekurangan": ["nilai_tidak_sah"]},
                       task_id, locator, ("nilai_tidak_sah",))]
    try:
        kandidat = susun_kandidat(
            rujukan_sumber=url, kode=kanon["kode"], nama=kanon["nama_paket"], lokasi=kanon["lokasi"],
            lingkup=kanon["nama_paket"],
            anggaran={k: rekaman["pagu"].values[k] for k in _KUNCI_NILAI},
            realisasi={k: rekaman["realisasi"].values[k] for k in _KUNCI_NILAI},
            fase=dasar["fase"], tahun_anggaran=dasar["tahun_anggaran"], penyedia=dasar["penyedia"],
            penyedia_jenis=dasar["penyedia_jenis"], jenis="paket",
            data_pra_proyek=[x for x in _daftar(kanon["pra_proyek"])], sumber_realisasi=url)
    except KandidatDitolak as exc:
        return [Record("bukan_kandidat", {"kode": kanon["kode"], "kekurangan": list(exc.kode)},
                       task_id, locator, tuple(exc.kode))]
    return [Record("proyek_kandidat", kandidat, task_id, locator)]


def _daftar(nilai):
    if nilai in (None, ""):
        return []
    if isinstance(nilai, list):
        return [str(x) for x in nilai if str(x).strip()]
    return [bagian.strip() for bagian in str(nilai).split(";") if bagian.strip()]


def normalisasi_irio(task_id, baris_mentah):
    hasil = []
    alasan_tingkat = ("irio_bukan_tingkat_kabupaten", "turunan_kendal_diestimasi")
    for nomor, baris in enumerate(baris_mentah, start=2):
        locator = f"baris {nomor}"
        jenis = (baris.get("jenis") or "").lower()
        if jenis == "sektor":
            hasil.append(Record("irio_sektor", {
                "kode": baris.get("kode"), "nama": baris.get("nama"),
                "tingkat": baris.get("tingkat") or "provinsi", "status_data_kendal": "diestimasi",
            }, task_id, locator, alasan_tingkat))
        elif jenis == "transaksi":
            pii = pindai_baris(baris, ("wilayah_asal", "sektor_asal", "wilayah_tujuan", "sektor_tujuan"))
            if pii:
                hasil.append(_umum.ditolak(task_id, locator, f"pii_nilai_{pii}", jenis_data="irio_transaksi"))
                continue
            hasil.append(_umum.rekam(
                "irio_transaksi", task_id, locator, (baris.get("nilai"), baris.get("satuan")),
                {"wilayah_asal": baris.get("wilayah_asal"), "sektor_asal": baris.get("sektor_asal"),
                 "wilayah_tujuan": baris.get("wilayah_tujuan"), "sektor_tujuan": baris.get("sektor_tujuan"),
                 "tingkat": baris.get("tingkat") or "provinsi", "status_data_kendal": "diestimasi"},
                alasan=alasan_tingkat, tahun_harga=baris.get("tahun_harga"), dasar_harga=baris.get("dasar_harga")))
        else:
            hasil.append(_umum.ditolak(task_id, locator, "jenis_baris_tidak_dikenal", jenis_data="irio"))
    return hasil


def normalisasi_umk(task_id, baris_mentah):
    hasil = []
    for nomor, baris in enumerate(baris_mentah, start=2):
        wilayah = re.sub(r"\D", "", str(baris.get("wilayah") or ""))
        if wilayah != "3324":
            continue
        locator = f"baris {nomor}"
        tahun = _tahun(baris.get("tahun_berlaku"))
        nilai, satuan = _uang(baris.get("upah_bulanan"), baris.get("satuan"))
        hasil.append(_umum.rekam(
            "upah_minimum", task_id, locator, (nilai, satuan),
            {"geografi": _umum.GEOGRAFI_KENDAL, "tahun_berlaku": tahun, "tingkat": "kabupaten",
             "dasar_hukum": baris.get("dasar_hukum"), "periode_pembayaran": "bulan"},
            tahun_harga=tahun, dasar_harga="berlaku", alasan=("tahun_harga_diturunkan_dari_tahun_berlaku",)))
    return hasil


_WAJIB = {
    "apbd_csv": (("tahun", "tahun_anggaran"), ("anggaran", "realisasi")),
    "irio_csv": (("jenis",),),
    "umk_csv": (("wilayah",), ("upah_bulanan",)),
    "paket_json": (("pagu", "pagu_anggaran"),),
    "paket_html": (("pagu", "pagu_anggaran"),),
}


def _bentuk_sesuai(bentuk, judul):
    return all(any(kolom in judul for kolom in kelompok) for kelompok in _WAJIB[bentuk])


def normalisasi_berkas(task_id, url, bentuk, path):
    """Rekaman dari berkas mentah ``path`` menurut ``bentuk``. Bentuk tak cocok: ``catatan_format``."""
    if str(path).lower().endswith(".pdf"):
        return [_umum.catatan_format(task_id, "pdf_belum_didukung_perlu_pengekstrak")]
    if bentuk not in _WAJIB:
        return [_umum.catatan_format(task_id, f"bentuk_tidak_dikenal:{bentuk}")]
    try:
        teks = path.read_bytes().decode("utf-8-sig")
    except UnicodeDecodeError:
        return [_umum.catatan_format(task_id, "encoding_tidak_didukung")]
    if bentuk.endswith("_csv"):
        pembaca = csv.DictReader(io.StringIO(teks))
        judul = {_kunci(k) for k in (pembaca.fieldnames or [])}
        baris = _baris_csv(teks)
    else:
        baris = _baris_json(teks) if bentuk == "paket_json" else _baris_html(teks)
        judul = {k for b in baris or [] for k in b}
    if baris is None:
        return [_umum.catatan_format(task_id, "isi_tidak_sesuai_bentuk")]
    if baris and not _bentuk_sesuai(bentuk, judul):
        return [_umum.catatan_format(task_id, "kolom_wajib_tidak_ada")]
    if not baris:
        return [_umum.catatan_format(task_id, "tidak_ada_baris")]
    if bentuk == "apbd_csv":
        return normalisasi_apbd(task_id, baris)
    if bentuk == "irio_csv":
        return normalisasi_irio(task_id, baris)
    if bentuk == "umk_csv":
        return normalisasi_umk(task_id, baris)
    return normalisasi_paket(task_id, url, baris)


__all__ = ["TUGAS_JAUH", "normalisasi_berkas"]
