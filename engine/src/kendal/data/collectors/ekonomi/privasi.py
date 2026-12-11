"""Pemeriksa data pribadi tambahan untuk kolektor ekonomi (KS-14).

Catatan desain
--------------
Pemeriksa nama kolom ada di ``kendal.data.collectors.privacy`` (KS-10) dan dijalankan paksa oleh
``run_collector``. Modul ini menambah dua hal khusus pengadaan:

* ``pindai_nilai_pribadi``: pemeriksa berbasis NILAI (requirement.md, Data dan tata kelola butir 6)
  untuk 16 digit mirip NIK, telepon dan email pada kolom teks. Baris yang cocok dibuang oleh
  kolektor dan dicatat sebagai rekaman ``ditolak`` berkode ``pii_nilai_<jenis>`` tanpa isi sel.
* ``tangani_penyedia``: nama penyedia yang berbentuk badan usaha (PT, CV, UD, koperasi ...) boleh
  disimpan. Nama lain (perorangan atau tidak dapat dipastikan) dikosongkan dengan kode
  ``penyedia_perorangan_disamarkan``. Aturan ini konservatif: lebih baik mengosongkan nama badan
  usaha tanpa awalan daripada menyimpan nama orang.

Keterbatasan yang dilaporkan ke koordinator: pemeriksa nilai berjalan pada ``normalize``, yaitu
SESUDAH klien KS-10 menyimpan respons mentah ke ``mentah/``. Pemeriksaan sebelum penyimpanan
memerlukan kait di ``HttpClient`` (kerangka KS-10 tidak diubah di sini).
"""

import re

_NIK = re.compile(r"(?<!\d)(?:\d{16}|(?:\d{4}[\s.-]){3}\d{4})(?!\d)")
_PONSEL = re.compile(r"(?<![\d])(?:\+62|62|0)8\d{8,12}(?![\d])")
_TELEPON = re.compile(r"(?<![\d])\(?0\d{2,3}\)?[\s-]\d{6,8}(?![\d])")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")

_BADAN_USAHA = re.compile(
    r"^\s*(?:pt|cv|ud|pd|po|fa|firma|koperasi|kop|kud|kopkar|perum|perumda|perusahaan|yayasan|"
    r"bumdes|bumn|bumd|kso|jo|persero|pdam|bank|toko|apotek|lembaga|asosiasi|paguyuban|"
    r"badan|balai|dinas|pemerintah|pemkab|pemprov|kementerian)\b[\s.,(-]",
    re.IGNORECASE)
_BADAN_USAHA_AKHIR = re.compile(r"(?:\(persero\)|\btbk\b\.?|\bpersero\b)\s*$", re.IGNORECASE)


def pindai_nilai_pribadi(teks):
    """Kode jenis data pribadi pada ``teks`` (``nik``, ``ponsel``, ``telepon``, ``email``) atau None."""
    if not isinstance(teks, str):
        return None
    for kode, pola in (("email", _EMAIL), ("nik", _NIK), ("ponsel", _PONSEL), ("telepon", _TELEPON)):
        if pola.search(teks):
            return kode
    return None


def pindai_baris(baris, kolom_teks):
    """Kode jenis data pribadi pertama pada kolom teks ``baris`` atau None."""
    for kolom in kolom_teks:
        kode = pindai_nilai_pribadi(baris.get(kolom))
        if kode:
            return kode
    return None


def tangani_penyedia(nama):
    """``(nilai, jenis, kode_alasan)``.

    ``jenis``: ``badan_usaha`` (nama disimpan), ``perorangan_disamarkan`` (nama dikosongkan) atau
    ``tidak_ada`` (kosong dari sumber).
    """
    if nama is None or not str(nama).strip():
        return None, "tidak_ada", None
    teks = re.sub(r"\s+", " ", str(nama).strip())
    if _BADAN_USAHA.match(teks + " ") or _BADAN_USAHA_AKHIR.search(teks):
        return teks, "badan_usaha", None
    return None, "perorangan_disamarkan", "penyedia_perorangan_disamarkan"
