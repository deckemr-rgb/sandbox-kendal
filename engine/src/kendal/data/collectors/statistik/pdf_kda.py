"""Ekstraksi tabel per kecamatan dari PDF "Kabupaten Kendal Dalam Angka" (KS-11).

Catatan desain
--------------
PDF BPS bertanda air ``kendalkab.bps.go.id`` yang serpihan hurufnya menyelip di tengah baris
teks tata letak dan kadang memisahkan angka dari namanya, sehingga pembacaan teks tata letak
tidak aman (diuji: tabel 1.1.3 menukar urutan baris). Pembaca ini memakai koordinat kata
(``pdftotext -bbox``): tiap kata angka dipasangkan ke baris kecamatan menurut sumbu y dan ke
kolom menurut sumbu x kepala kolom ``(2)``, ``(3)``, ... Serpihan tanda air bukan angka sehingga
tidak ikut. Hasil hanya diterima bila SEMUA pemeriksaan lolos (gagal tertutup,
``TabelKdaError`` dengan kode alasan):

* tepat 20 baris kecamatan dikenal, tidak ganda;
* tiap sel (kecamatan x kolom) berisi tepat satu kata angka;
* baris total ada dan jumlah 20 baris = angka total di sumber untuk kolom yang dapat dijumlahkan.

Strip ``-`` (en dash) di tabel BPS berarti nihil dan dibaca 0 (``nol_dari_strip``); sah karena
jumlah kolom diuji terhadap total. Fungsi murni menerima kata (``Kata``); pemanggil memperoleh
kata lewat ``kata_halaman`` (``pdftotext``) atau dari rekaman uji.
"""

from dataclasses import dataclass
from decimal import Decimal
import html
import re

from pathlib import Path
import tempfile

from .lokal import LokalError, jalankan_pdftotext

NAMA_KECAMATAN = (
    "Plantungan", "Pageruyung", "Sukorejo", "Patean", "Singorojo", "Limbangan", "Boja",
    "Kaliwungu", "Kaliwungu Selatan", "Brangsong", "Pegandon", "Ngampel", "Gemuh",
    "Ringinarum", "Weleri", "Rowosari", "Kangkung", "Cepiring", "Patebon", "Kendal",
)
STRIP = ("–", "—", "-")
_ANGKA = re.compile(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?")
_WORD = re.compile(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>')
_HEADER = re.compile(r"\((\d+)\)")
ROW_TOLERANCE = 4.5  # titik PDF; jarak baris tabel >= 12


class TabelKdaError(Exception):
    """Tabel tidak dapat dibaca dengan aman; ``args[0]`` adalah kode alasan."""


@dataclass(frozen=True)
class Kata:
    teks: str
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def xc(self):
        return (self.x0 + self.x1) / 2

    @property
    def yc(self):
        return (self.y0 + self.y1) / 2


@dataclass(frozen=True)
class TabelKecamatan:
    kolom: int
    baris: dict  # nama kecamatan -> tuple token mentah (str)
    total: tuple  # token mentah baris total
    nol_dari_strip: frozenset  # (nama, indeks_kolom) yang berupa strip


def angka_id(token):
    """``'1.076.483'`` -> Decimal(1076483); ``'1,09'`` -> Decimal('1.09'); strip -> Decimal(0)."""
    if token in STRIP:
        return Decimal(0)
    return Decimal(token.replace(".", "").replace(",", "."))


def _is_value(text):
    return text in STRIP or _ANGKA.fullmatch(text) is not None


def parse_bbox(xhtml):
    """Kata-kata dari keluaran ``pdftotext -bbox`` (satu halaman atau lebih; teks di-unescape)."""
    return [Kata(html.unescape(m.group(5)), float(m.group(1)), float(m.group(2)),
                 float(m.group(3)), float(m.group(4))) for m in _WORD.finditer(xhtml)]


def halaman_tabel(text, *needles):
    """Nomor halaman PDF (1-berbasis) pertama yang memuat semua ``needles`` pada teks ``-layout``."""
    for number, page in enumerate(text.split("\f"), start=1):
        if all(n in page for n in needles):
            return number
    raise TabelKdaError("halaman_tabel_tidak_ditemukan:" + "|".join(needles))


def cari_halaman(pdf_path, kebutuhan, *, chunk=40, max_halaman=600, timeout=180):
    """Cari halaman tabel tanpa mengekstrak seluruh PDF (ekstraksi penuh KDA ~40 detik).

    ``kebutuhan`` memetakan nama tabel ke tuple penanda. Teks diekstrak per ``chunk`` halaman dan
    pencarian berhenti begitu semua tabel ditemukan atau halaman habis. Mengembalikan peta
    nama -> nomor halaman (nama yang tidak ditemukan tidak ada di hasil).
    """
    found = {}
    start = 1
    while start <= max_halaman and len(found) < len(kebutuhan):
        end = start + chunk - 1
        try:
            raw = jalankan_pdftotext(
                lambda tool: ["-f", str(start), "-l", str(end), "-layout", "-enc", "UTF-8", str(pdf_path), "-"],
                timeout=timeout)
        except LokalError:
            break  # rentang di luar halaman terakhir
        for offset, page in enumerate(raw.decode("utf-8", errors="replace").split("\f")):
            for name, needles in kebutuhan.items():
                if name not in found and all(n in page for n in needles):
                    found[name] = start + offset
        start = end + 1
    return found


def kata_halaman(pdf_path, page, *, timeout=60):
    """Kata beserta koordinatnya untuk satu halaman PDF lewat ``pdftotext -bbox`` (berkas sementara)."""
    with tempfile.TemporaryDirectory(prefix="kendal-ks11-") as folder:
        target = Path(folder) / "halaman.html"
        jalankan_pdftotext(lambda tool: ["-bbox", "-f", str(page), "-l", str(page), str(pdf_path), str(target)],
                           timeout=timeout)
        if not target.is_file():
            raise LokalError("pdftotext_tanpa_keluaran")
        return parse_bbox(target.read_bytes().decode("utf-8", errors="replace"))


def _total_label(w, words):
    """``Kendal`` pada label total ("Kabupaten Kendal" / "Kendal Regency") bukan kecamatan."""
    return any(abs(o.yc - w.yc) < 2 and ((o.teks == "Kabupaten" and 0 <= w.x0 - o.x1 < 12) or
                                         (o.teks == "Regency" and 0 <= o.x0 - w.x1 < 12)) for o in words)


def _name_rows(words, head_y):
    """Nama kecamatan -> y tengah. ``Kaliwungu`` + ``Selatan`` di baris sama = Kaliwungu Selatan."""
    selatan = [w for w in words if w.teks == "Selatan"]
    rows = {}
    for w in words:
        if w.teks not in NAMA_KECAMATAN or w.x0 > 120 or w.y0 < head_y or _total_label(w, words):
            continue
        name = w.teks
        if name == "Kaliwungu" and any(abs(s.yc - w.yc) < 2 and 0 <= s.x0 - w.x1 < 12 for s in selatan):
            name = "Kaliwungu Selatan"
        if name in rows:
            raise TabelKdaError(f"nama_kecamatan_ganda:{name}")
        rows[name] = w.yc
    if set(rows) != set(NAMA_KECAMATAN):
        raise TabelKdaError(f"nama_kecamatan_tidak_lengkap:{len(rows)}")
    return rows


def _columns(words, kolom):
    """Pusat x kolom data dari kepala ``(2)`` .. ``(kolom+1)``."""
    heads = {}
    for w in words:
        m = _HEADER.fullmatch(w.teks)
        if m:
            heads.setdefault(int(m.group(1)), []).append(w)
    xs = []
    for number in range(2, kolom + 2):
        found = heads.get(number, [])
        if len(found) != 1:
            raise TabelKdaError(f"kepala_kolom_({number})_tidak_tunggal:{len(found)}")
        xs.append(found[0])
    ys = {round(w.yc) for w in xs}
    if max(ys) - min(ys) > 3:
        raise TabelKdaError("kepala_kolom_tidak_sebaris")
    return [w.xc for w in xs], min(w.y1 for w in xs)


def baca_tabel(words, *, kolom, kolom_dijumlah=()):
    """Susun ``TabelKecamatan`` dari kata-kata halaman. Gagal tertutup (lihat docstring modul)."""
    centers, head_y = _columns(words, kolom)
    rows = _name_rows(words, head_y)
    spacing = min(abs(a - b) for a in rows.values() for b in rows.values() if a != b)
    tol = min(ROW_TOLERANCE, spacing / 2.5)
    cells = {name: [[] for _ in range(kolom)] for name in rows}
    for w in words:
        if not _is_value(w.teks) or w.y0 < head_y:
            continue
        col = min(range(kolom), key=lambda j: abs(centers[j] - w.xc))
        if abs(centers[col] - w.xc) > 25:
            continue
        for name, y in rows.items():
            if abs(w.yc - y) <= tol:
                cells[name][col].append(w.teks)
                break
    data = {}
    for name, row in cells.items():
        if any(len(c) != 1 for c in row):
            raise TabelKdaError(f"sel_tidak_tunggal:{name}")
        data[name] = tuple(c[0] for c in row)
    total = _total(words, centers, kolom, tol, max(rows.values()))
    strips = frozenset((name, j) for name, row in data.items() for j, tok in enumerate(row) if tok in STRIP)
    for j in kolom_dijumlah:
        if sum(angka_id(row[j]) for row in data.values()) != angka_id(total[j]):
            raise TabelKdaError(f"jumlah_kolom_{j}_tidak_sama_dengan_total_sumber")
    return TabelKecamatan(kolom, data, total, strips)


def _total(words, centers, kolom, tol, last_y):
    """Baris total: nilai di antara kata ``Kabupaten`` (baris total) dan ``Regency`` di bawah data."""
    marks = [w for w in words if w.teks == "Kabupaten" and w.x0 < 120 and w.yc > last_y]
    ends = [w for w in words if w.teks == "Regency" and w.x0 < 120 and w.yc > last_y and any(
        k.teks == "Kendal" and abs(k.yc - w.yc) < 2 and 0 <= w.x0 - k.x1 < 12 for k in words)]
    if len(marks) != 1 or len(ends) != 1:
        raise TabelKdaError("baris_total_tidak_ditemukan")
    lo, hi = marks[0].yc - tol, ends[0].yc + tol
    cells = [[] for _ in range(kolom)]
    for w in words:
        if _is_value(w.teks) and lo <= w.yc <= hi:
            col = min(range(kolom), key=lambda j: abs(centers[j] - w.xc))
            if abs(centers[col] - w.xc) <= 25:
                cells[col].append(w.teks)
    if any(len(c) != 1 for c in cells):
        raise TabelKdaError("sel_total_tidak_tunggal")
    return tuple(c[0] for c in cells)


def tabel_desa_kelurahan(words):
    """Tabel 1.1.3 (Podes): desa/kelurahan per kecamatan menurut letak geografi.

    Kolom: tepi laut 2021, 2024, 2025; bukan tepi laut 2021, 2024, 2025. Keenam kolom diuji
    terhadap baris total kabupaten.
    """
    return baca_tabel(words, kolom=6, kolom_dijumlah=range(6))


def tabel_penduduk_kecamatan(words):
    """Tabel 3.1.1: penduduk 2025 (kolom 0) dan laju pertumbuhan 2024-2025 dalam persen (kolom 1).

    Kepala tabel berkata "ribu" tetapi besaran angka adalah jiwa; pemanggil menguji satuan itu
    terhadap paket (jumlah kecamatan vs penduduk kabupaten). Hanya kolom 0 diuji terhadap total.
    """
    return baca_tabel(words, kolom=2, kolom_dijumlah=(0,))
