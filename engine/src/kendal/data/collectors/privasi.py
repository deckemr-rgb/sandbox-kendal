"""Pemindai NILAI data pribadi bersama untuk kerangka dan semua kolektor (KS-10).

Catatan desain
--------------
Melengkapi ``privacy.py`` (yang memeriksa NAMA kolom). Modul ini memeriksa ISI: NIK 16 digit
(juga berpemisah spasi/titik/strip, 4-4-4-4 atau 6-6-4), nomor ponsel dan telepon Indonesia
(``+62``/``62``/``0`` dengan atau tanpa pemisah, kode area berkurung) dan surel.

* ``scan_personal(teks_atau_bytes) -> list[str]``: jenis yang ditemukan, terurut dari
  ``email``, ``nik``, ``ponsel``, ``telepon`` (daftar kosong = bersih). Tidak pernah mengembalikan
  nilai yang ditemukan, hanya jenisnya, supaya log dan manifes tidak membocorkan isi.
* ``PersonalScanner``: pemindai bertahap untuk aliran byte (dengan ekor tumpang tindih sehingga
  nilai yang terbelah antar potongan tetap tertangkap). Dipakai ``HttpClient`` SEBELUM berkas
  final ditulis ke ``mentah/``.
* ``is_text_like(content_type, filename)``: berkas yang dipindai (json, csv, html, txt, xml,
  geojson). Berkas biner (pdf, xlsx, pbf, tif, zip) tidak dapat dipindai isinya di sini; kolektor
  yang mengurainya wajib memakai ``scan_personal`` pada nilai hasil uraian.
* Pola ``NIK_RE``, ``EMAIL_RE``, ``PONSEL_RE``, ``TELEPON_RE`` dan ``PHONE_RE`` diekspor agar
  kolektor lain tidak menyalin regex sendiri.

Kompromi: pemindai ini sengaja mengutamakan keamanan. 16 digit apa pun (bukan bagian dari angka
lebih panjang atau pecahan desimal) dianggap mirip NIK; berkas yang terkena dikarantina dan
menjadi kesenjangan untuk ditinjau pemilik, bukan disimpan.
"""

import re

KINDS = ("email", "nik", "ponsel", "telepon")

NIK_RE = re.compile(
    r"(?<![\d.])(?:\d{16}|(?:\d{4}[\s.-]){3}\d{4}|\d{6}[\s.-]\d{6}[\s.-]\d{4})(?!\d)")
# Panjang dibatasi agar pemindaian tetap linear pada blob panjang tanpa pemisah (mis. base64).
EMAIL_RE = re.compile(r"[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,6}\.[A-Za-z]{2,}")
PONSEL_RE = re.compile(
    r"(?<![\w.])(?:\+62|62|0)[\s.-]?8\d{1,3}[\s.-]?\d{3,4}[\s.-]?\d{2,5}(?![\w])")
TELEPON_RE = re.compile(r"(?<![\w.])\(?0\d{2,3}\)?[\s.-]\d{5,8}(?![\w])")
PHONE_RE = re.compile(PONSEL_RE.pattern + "|" + TELEPON_RE.pattern)

# Nama berkas aset seperti ``ikon@2x.png`` tampak seperti surel tetapi bukan.
_ASSET_SUFFIX = frozenset((
    "png", "jpg", "jpeg", "gif", "svg", "webp", "ico", "css", "js", "map", "woff", "woff2",
    "ttf", "eot", "bmp", "avif",
))
_TEXT_TYPES = ("text/", "application/json", "application/xml", "application/csv",
               "application/geo+json", "application/javascript", "application/xhtml")
_TEXT_SUFFIXES = (".json", ".geojson", ".csv", ".tsv", ".txt", ".html", ".htm", ".xml", ".md")
_PATTERNS = (("email", EMAIL_RE), ("nik", NIK_RE), ("ponsel", PONSEL_RE), ("telepon", TELEPON_RE))
OVERLAP = 128  # lebih panjang dari pola terpanjang (surel maksimum ~ 64+1+63+6*64)


def _kinds(text, *, left_open=False, right_open=False):
    """Himpunan jenis pada ``text``. ``*_open``: abaikan kecocokan yang menempel pada tepi potongan
    karena konteks sebelah-menyebelahnya belum diketahui (dipakai pemindai bertahap)."""
    found, size = set(), len(text)
    for kind, pattern in _PATTERNS:
        for match in pattern.finditer(text):
            if (left_open and match.start() == 0) or (right_open and match.end() == size):
                continue
            if kind == "email" and match.group().rsplit(".", 1)[-1].lower() in _ASSET_SUFFIX:
                continue
            found.add(kind)
            break
    return found


def _as_text(value):
    if isinstance(value, (bytes, bytearray)):
        return bytes(value).decode("latin-1")  # digit dan tanda baca sama pada UTF-8 dan latin-1
    return value if isinstance(value, str) else None


def scan_personal(text):
    """Jenis data pribadi pada ``text`` (str atau bytes); ``[]`` bila bersih."""
    text = _as_text(text)
    if text is None:
        return []
    found = _kinds(text)
    return [kind for kind in KINDS if kind in found]


class PersonalScanner:
    """Pemindai bertahap: ``feed(potongan)`` berulang, ``finish()``, lalu baca ``kinds``.

    Hasil tidak bergantung pada ukuran potongan: kecocokan yang menempel pada tepi jendela
    ditunda sampai potongan berikutnya (atau ``finish``) memberi konteksnya.
    """

    def __init__(self):
        self._tail = ""
        self._first = True
        self._found = set()

    def feed(self, chunk):
        window = self._tail + (_as_text(chunk) or "")
        self._found |= _kinds(window, left_open=not self._first, right_open=True)
        self._first = False
        self._tail = window[-OVERLAP:]

    def finish(self):
        self._found |= _kinds(self._tail, left_open=not self._first, right_open=False)
        self._tail = ""
        return self.kinds

    @property
    def kinds(self):
        return [kind for kind in KINDS if kind in self._found]

    @property
    def found(self):
        return bool(self._found)


def is_text_like(content_type, filename=""):
    """Benar bila isi berkas berupa teks yang layak dipindai (dari jenis isi atau akhiran nama)."""
    ctype = (content_type or "").split(";")[0].strip().lower()
    by_type = ctype.startswith(_TEXT_TYPES) or ctype.endswith(("+json", "+xml"))
    return by_type or str(filename).lower().endswith(_TEXT_SUFFIXES)