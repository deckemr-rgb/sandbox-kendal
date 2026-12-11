"""Validasi nilai kolektor ekonomi (KS-14): satuan dan tahun harga wajib.

Catatan desain
--------------
PRD 3.2 (baris "Proyek, pengadaan, fiskal"): "Nilai tanpa unit atau tahun harga ditolak." Modul ini
satu-satunya pintu angka untuk kolektor ekonomi. ``buat_nilai`` mengembalikan kamus nilai atau
melempar ``NilaiDitolak`` dengan kode yang tetap dan dapat diuji:

* ``nilai_hilang``, ``angka_tidak_sah``, ``angka_ambigu``, ``nilai_float_ditolak``,
  ``nilai_negatif``;
* ``unit_hilang``, ``unit_tidak_dikenal``;
* ``tahun_harga_hilang``, ``tahun_harga_tidak_sah``, ``dasar_harga_hilang``,
  ``dasar_harga_tidak_sah`` (hanya untuk satuan uang).

Satuan uang: ``rupiah``, ``ribu rupiah``, ``juta rupiah``, ``miliar rupiah``, ``triliun rupiah``,
dengan penyebut opsional (``rupiah/kapita/bulan``). Nilai uang dinormalkan ke rupiah penuh
(``Decimal``, string tanpa eksponen) dan membawa ``nilai_asal`` serta ``satuan_asal``. Tahun harga
untuk nilai berlaku (nominal) adalah tahun nilai itu dinyatakan. Untuk harga konstan adalah tahun
dasar (mis. 2010 pada ADHK 2010). Satuan bukan uang (jiwa, persen, indeks ...) tidak memerlukan tahun
harga. Tidak ada angka ``float``: pembaca JSON harus memakai ``parse_float=Decimal``.

Angka teks: bentuk polos (``123.45``) atau bentuk Indonesia (``1.234.567,89``). Satu titik diikuti
tepat tiga angka (``8.707``) ambigu dan ditolak, bukan ditebak.
"""

from decimal import Decimal, InvalidOperation
import re

TAHUN_MIN, TAHUN_MAX = 1990, 2100
DASAR_HARGA = ("berlaku", "konstan")

_UANG = {
    "rupiah": Decimal(1),
    "ribu rupiah": Decimal(10) ** 3,
    "juta rupiah": Decimal(10) ** 6,
    "miliar rupiah": Decimal(10) ** 9,
    "triliun rupiah": Decimal(10) ** 12,
}
_ALIAS = {
    "rp": "rupiah", "idr": "rupiah", "rp ribu": "ribu rupiah", "rp juta": "juta rupiah",
    "rp miliar": "miliar rupiah", "rp milyar": "miliar rupiah", "milyar rupiah": "miliar rupiah",
    "rp triliun": "triliun rupiah", "ribu": "ribu rupiah", "juta": "juta rupiah",
    "miliar": "miliar rupiah", "triliun": "triliun rupiah",
}
_BUKAN_UANG = frozenset({
    "jiwa", "orang", "persen", "indeks", "unit", "paket", "kunjungan", "ha", "ton", "kuintal",
    "teu", "tahun", "ribu jiwa",
})
_POLOS = re.compile(r"[+-]?\d+(?:\.\d+)?")
_RIBUAN = re.compile(r"[+-]?\d{1,3}(?:\.\d{3})+")
_INDONESIA = re.compile(r"[+-]?\d{1,3}(?:\.\d{3})*(?:,\d+)?|[+-]?\d+(?:,\d+)?")


class NilaiDitolak(ValueError):
    """Nilai tidak memenuhi syarat satuan atau tahun harga. ``kode`` stabil, ``detail`` bebas."""

    def __init__(self, kode, detail=""):
        self.kode, self.detail = kode, detail
        super().__init__(f"{kode}: {detail}" if detail else kode)


def baca_angka(teks, bentuk="otomatis"):
    """Teks angka menjadi ``Decimal``. Tidak menebak bentuk ambigu.

    ``bentuk="polos"`` hanya menerima desimal bertitik (``0.125``), untuk berkas mesin yang sudah
    dinormalkan. ``"otomatis"`` menerima bentuk polos dan bentuk Indonesia.
    """
    if isinstance(teks, bool) or isinstance(teks, float):
        raise NilaiDitolak("nilai_float_ditolak", "float tidak dipakai untuk uang")
    if isinstance(teks, (int, Decimal)):
        angka = Decimal(teks)
    else:
        if teks is None or not str(teks).strip():
            raise NilaiDitolak("nilai_hilang")
        bersih = re.sub(r"\s+", "", str(teks).strip())
        if bentuk == "polos":
            if not _POLOS.fullmatch(bersih):
                raise NilaiDitolak("angka_tidak_sah", str(teks))
        elif "," in bersih:
            if not _INDONESIA.fullmatch(bersih):
                raise NilaiDitolak("angka_tidak_sah", str(teks))
            bersih = bersih.replace(".", "").replace(",", ".")
        elif _RIBUAN.fullmatch(bersih):
            if bersih.count(".") == 1 and len(bersih.rsplit(".", 1)[1]) == 3:
                raise NilaiDitolak("angka_ambigu", str(teks))
            bersih = bersih.replace(".", "")
        elif not _POLOS.fullmatch(bersih):
            raise NilaiDitolak("angka_tidak_sah", str(teks))
        try:
            angka = Decimal(bersih)
        except InvalidOperation:
            raise NilaiDitolak("angka_tidak_sah", str(teks)) from None
    if not angka.is_finite():
        raise NilaiDitolak("angka_tidak_sah", str(teks))
    return angka


def _tampil(angka):
    teks = format(angka, "f")
    if "." in teks:
        teks = teks.rstrip("0").rstrip(".")
    return "0" if teks in ("", "-0") else teks


def normalkan_satuan(satuan):
    """Satuan baku: huruf kecil, spasi tunggal, alias uang dipetakan."""
    if satuan is None or not str(satuan).strip():
        raise NilaiDitolak("unit_hilang")
    teks = re.sub(r"\s+", " ", str(satuan).strip().lower())
    dasar, _, penyebut = teks.partition("/")
    dasar = _ALIAS.get(dasar.strip(), dasar.strip())
    return f"{dasar}/{penyebut.strip()}" if penyebut.strip() else dasar


def _tahun(tahun):
    if tahun is None or (isinstance(tahun, str) and not tahun.strip()):
        raise NilaiDitolak("tahun_harga_hilang")
    try:
        nilai = int(str(tahun).strip())
    except ValueError:
        raise NilaiDitolak("tahun_harga_tidak_sah", str(tahun)) from None
    if not TAHUN_MIN <= nilai <= TAHUN_MAX:
        raise NilaiDitolak("tahun_harga_tidak_sah", str(tahun))
    return nilai


def buat_nilai(nilai, satuan, *, tahun_harga=None, dasar_harga=None, boleh_negatif=False,
               bentuk="otomatis"):
    """Kamus nilai tervalidasi atau ``NilaiDitolak``.

    Hasil: ``nilai`` (rupiah penuh untuk uang, satuan asal untuk lainnya, string desimal),
    ``nilai_asal``, ``satuan_asal`` (baku), ``satuan``, ``per`` (penyebut atau None),
    ``tahun_harga`` dan ``dasar_harga`` (None untuk satuan bukan uang).
    """
    if nilai is None or (isinstance(nilai, str) and not nilai.strip()):
        raise NilaiDitolak("nilai_hilang")
    asal = baca_angka(nilai, bentuk)
    baku = normalkan_satuan(satuan)
    dasar, _, penyebut = baku.partition("/")
    if dasar in _UANG:
        faktor, uang = _UANG[dasar], True
    elif dasar in _BUKAN_UANG:
        faktor, uang = Decimal(1), False
    else:
        raise NilaiDitolak("unit_tidak_dikenal", baku)
    if asal < 0 and not boleh_negatif:
        raise NilaiDitolak("nilai_negatif", _tampil(asal))
    hasil = {
        "nilai": _tampil(asal * faktor), "nilai_asal": _tampil(asal), "satuan_asal": baku,
        "satuan": "rupiah" if uang else dasar, "per": penyebut or None,
        "tahun_harga": None, "dasar_harga": None,
    }
    if uang:
        hasil["tahun_harga"] = _tahun(tahun_harga)
        if dasar_harga is None or not str(dasar_harga).strip():
            raise NilaiDitolak("dasar_harga_hilang")
        if dasar_harga not in DASAR_HARGA:
            raise NilaiDitolak("dasar_harga_tidak_sah", str(dasar_harga))
        hasil["dasar_harga"] = dasar_harga
    return hasil
