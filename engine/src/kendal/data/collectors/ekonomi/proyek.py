"""Daftar proyek kandidat uji validasi (KS-14, bahan K18).

Catatan desain
--------------
PRD 3.2: "Proyek tanpa realisasi tidak dipakai untuk uji historis." K18 membutuhkan sedikitnya 6
proyek berrealisasi dengan data dibekukan sebelum proyek. "Berdata layak" berarti ada data
pra-proyek dan realisasi terdokumentasi dengan sumber; kriteria ini tidak dilonggarkan demi
mencapai 6. Karena itu ada dua tingkat:

* ``susun_kandidat``: syarat KANDIDAT. Wajib lokasi, lingkup, anggaran dan realisasi bernilai
  sah (satuan dan tahun harga, lihat ``nilai.py``), fase, tahun anggaran, dan rujukan sumber.
  Tanpa itu ``KandidatDitolak`` (kodenya mendaftar semua kekurangan).
* ``kelayakan_k18``: syarat uji K18. Realisasi bersumber, ``data_pra_proyek`` tidak kosong,
  fase ``selesai`` atau ``operasi``, dan jenis bukan kegiatan rutin. Mengembalikan
  ``(memenuhi, alasan)``.

``ringkas_kandidat`` menghitung jumlah sebenarnya (kandidat, memenuhi K18, kekurangan terhadap 6)
dari daftar; tidak ada pengisian jumlah. Nama penyedia perorangan tidak disimpan (lihat
``privasi.tangani_penyedia``).
"""

from collections import Counter
import hashlib

TARGET_K18 = 6
FASE = ("perencanaan", "konstruksi", "operasi", "selesai", "dibatalkan")
JENIS_RUTIN = frozenset({"subkegiatan_operasi_pemeliharaan", "belanja_rutin"})


class KandidatDitolak(ValueError):
    def __init__(self, kode):
        self.kode = tuple(kode)
        super().__init__(", ".join(self.kode))


def _nilai_sah(nilai):
    return (isinstance(nilai, dict) and nilai.get("nilai") is not None and nilai.get("satuan") == "rupiah"
            and nilai.get("tahun_harga") is not None and nilai.get("dasar_harga") is not None)


def susun_kandidat(*, rujukan_sumber, kode, nama, lokasi, lingkup, anggaran, realisasi, fase,
                   tahun_anggaran, penyedia=None, penyedia_jenis="tidak_ada", jenis="paket",
                   data_pra_proyek=(), sumber_realisasi=None, catatan=()):
    """Kamus kandidat atau ``KandidatDitolak``."""
    kurang = []
    if not (lokasi and str(lokasi).strip()):
        kurang.append("lokasi_hilang")
    if not (lingkup and str(lingkup).strip()):
        kurang.append("lingkup_hilang")
    if not _nilai_sah(anggaran):
        kurang.append("anggaran_tidak_sah")
    if realisasi is None:
        kurang.append("realisasi_hilang")
    elif not _nilai_sah(realisasi):
        kurang.append("realisasi_tidak_sah")
    if fase not in FASE:
        kurang.append("fase_tidak_dikenal")
    if tahun_anggaran is None:
        kurang.append("tahun_anggaran_hilang")
    if not rujukan_sumber:
        kurang.append("rujukan_sumber_hilang")
    if kurang:
        raise KandidatDitolak(kurang)
    identitas = hashlib.sha256(f"{rujukan_sumber}|{kode}".encode("utf-8")).hexdigest()[:12]
    return {
        "id_kandidat": f"ekon-{identitas}", "kode": kode, "nama": nama, "jenis": jenis,
        "lokasi": str(lokasi).strip(), "lingkup": str(lingkup).strip(), "anggaran": anggaran,
        "realisasi": realisasi, "fase": fase, "tahun_anggaran": int(tahun_anggaran),
        "penyedia": penyedia, "penyedia_jenis": penyedia_jenis,
        "rujukan_sumber": rujukan_sumber, "sumber_realisasi": sumber_realisasi or rujukan_sumber,
        "data_pra_proyek": list(data_pra_proyek), "catatan": list(catatan),
    }


def kelayakan_k18(kandidat):
    """``(memenuhi, alasan)``. Kriteria tidak dilonggarkan."""
    alasan = []
    if not kandidat.get("sumber_realisasi"):
        alasan.append("realisasi_tanpa_sumber")
    if not kandidat.get("data_pra_proyek"):
        alasan.append("data_pra_proyek_tidak_ada")
    if kandidat.get("fase") not in ("selesai", "operasi"):
        alasan.append("fase_belum_selesai")
    if kandidat.get("jenis") in JENIS_RUTIN:
        alasan.append("kegiatan_rutin_bukan_intervensi")
    return not alasan, alasan


def ringkas_kandidat(daftar):
    """Jumlah sebenarnya: kandidat, memenuhi K18, kekurangan terhadap ``TARGET_K18``, alasan."""
    daftar = list(daftar)
    alasan = Counter()
    memenuhi = 0
    for kandidat in daftar:
        ok, sebab = kelayakan_k18(kandidat)
        memenuhi += ok
        alasan.update(sebab)
    return {
        "jumlah_kandidat": len(daftar), "memenuhi_k18": memenuhi, "target_k18": TARGET_K18,
        "kekurangan_k18": max(0, TARGET_K18 - memenuhi),
        "alasan_tidak_memenuhi": dict(sorted(alasan.items())),
    }
