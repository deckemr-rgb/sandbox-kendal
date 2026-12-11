"""Pembantu bersama modul kolektor ekonomi (KS-14): rekaman penolakan dan nilai."""

import hashlib
import json
import re

from ..base import Record
from .nilai import NilaiDitolak, buat_nilai

GEOGRAFI_KENDAL = "33.24"
GEOGRAFI_JATENG = "33"
GEOGRAFI_INDONESIA = "ID"


def sha256_berkas(path, potong=1024 * 1024):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        while chunk := handle.read(potong):
            digest.update(chunk)
    return digest.hexdigest()


def baca_json(path):
    """JSON tanpa float: angka desimal menjadi ``Decimal``."""
    from decimal import Decimal
    with open(path, "rb") as handle:
        return json.loads(handle.read().decode("utf-8-sig"), parse_float=Decimal)


def ditolak(task_id, locator, kode, **konteks):
    """Rekaman ``ditolak``: kode alasan dan konteks non-pribadi, tanpa isi sel mentah."""
    return Record("ditolak", {"kode": kode, **konteks}, task_id, locator, (kode,))


def catatan_format(task_id, alasan, locator=""):
    return Record("catatan_format", {"alasan": alasan}, task_id, locator, (alasan,))


def rekam(kind, task_id, locator, nilai_args, tambahan, *, alasan=(), **kunci_nilai):
    """``Record`` dengan nilai tervalidasi, atau rekaman ``ditolak`` berkode.

    ``nilai_args`` = ``(nilai, satuan)``; ``kunci_nilai`` diteruskan ke ``buat_nilai``.
    """
    try:
        nilai = buat_nilai(nilai_args[0], nilai_args[1], **kunci_nilai)
    except NilaiDitolak as exc:
        return ditolak(task_id, locator, exc.kode, jenis_data=kind, **{
            k: v for k, v in tambahan.items() if k in ("tahun", "tahun_anggaran", "pos", "komponen", "sektor_kode", "jenis")})
    return Record(kind, {**tambahan, **nilai}, task_id, locator, tuple(alasan))


def tahun_dari_teks(teks):
    """Tahun empat angka pertama (1990-2100) pada teks, atau None."""
    for cocok in re.finditer(r"(?<!\d)(\d{4})(?!\d)", str(teks or "")):
        tahun = int(cocok.group(1))
        if 1990 <= tahun <= 2100:
            return tahun
    return None
