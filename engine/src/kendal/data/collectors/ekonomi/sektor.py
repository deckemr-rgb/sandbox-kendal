"""Pemeriksaan pemetaan sektor PDRB ke sektor IRIO dan status turunan Kendal (KS-14).

Catatan desain
--------------
PRD 3.2 (baris "Ekonomi regional"): "Pemetaan sektor atau dasar harga tidak cocok: hasil makro
ditunda. IRIO 2016 tersedia untuk nasional dan provinsi, tidak untuk Kabupaten Kendal, sehingga
hasil tingkat Kendal diturunkan dengan asumsi dan berstatus ``diestimasi``."

``periksa_pemetaan`` membandingkan daftar sektor PDRB Kendal (17 lapangan usaha BPS, kode huruf
dan gabungan seperti ``M,N``) dengan daftar sektor tabel IRIO yang dikumpulkan. Hasilnya kamus:

* ``status``: ``cocok``, ``tidak_cocok`` atau ``tidak_dapat_diperiksa`` (daftar IRIO kosong).
* ``pemetaan``: pasangan yang ditemukan (metode ``kode`` atau ``nama``), ``tanpa_padanan_pdrb``,
  ``tanpa_padanan_irio``.
* ``ketidakcocokan``: kode tetap ``irio_belum_terkumpul``, ``jumlah_sektor_berbeda``,
  ``sektor_pdrb_tanpa_padanan``, ``sektor_irio_tanpa_padanan``, ``dasar_harga_berbeda``,
  ``dasar_harga_irio_tidak_terverifikasi``, ``tahun_dasar_berbeda``.
* ``hasil_makro``: ``ditunda`` bila ada ketidakcocokan, selain itu ``dapat_dilanjutkan``.
* ``status_data_kendal``: ``diestimasi`` bila tabel IRIO bukan tingkat kabupaten.

Dasar harga dinyatakan sebagai ``(dasar, tahun)``: ``("konstan", 2010)`` untuk ADHK 2010,
``("berlaku", 2016)`` untuk IRIO harga berlaku 2016, atau ``None`` bila belum terverifikasi.
Perbedaan dasar atau tahun dasar berarti diperlukan deflator yang sah sebelum angka PDRB dan
koefisien IRIO dipakai bersama. Modul ini tidak membuat deflator.
"""

import re
import unicodedata

KODE_PDRB = ("A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M,N", "O", "P", "Q", "R,S,T,U")
TINGKAT = ("nasional", "provinsi", "kabupaten")
_KODE = re.compile(r"^((?:[A-U])(?:\s*[,/]\s*[A-U])*)\b\s*(.*)$")


def _nama(teks):
    teks = unicodedata.normalize("NFKD", str(teks)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", teks).strip()


def pisah_kode_nama(label):
    """``"M,N Jasa Perusahaan"`` menjadi ``("M,N", "Jasa Perusahaan")``; tanpa kode huruf ``(None, label)``."""
    cocok = _KODE.match(str(label).strip())
    if cocok and cocok.group(2):
        return re.sub(r"\s+", "", cocok.group(1)).replace("/", ","), cocok.group(2).strip()
    return None, str(label).strip()


_DAFTAR_HURUF = re.compile(r"^[A-U](?:\s*[,/]\s*[A-U])*$")


def _huruf(kode):
    """Himpunan huruf kode lapangan usaha. Kode bernomor (``I-31``) bukan huruf KBLI: himpunan kosong."""
    if kode is None or not _DAFTAR_HURUF.fullmatch(str(kode).strip().upper()):
        return frozenset()
    return frozenset(re.findall(r"[A-U]", str(kode).upper()))


def periksa_pemetaan(sektor_pdrb, sektor_irio, *, dasar_harga_pdrb, dasar_harga_irio,
                     tingkat_irio, tingkat_target="kabupaten"):
    """Periksa pemetaan sektor dan dasar harga. Lihat docstring modul."""
    if tingkat_irio not in TINGKAT or tingkat_target not in TINGKAT:
        raise ValueError(f"tingkat harus salah satu dari {TINGKAT}")
    pdrb = [{"kode": str(k), "nama": str(n)} for k, n in sektor_pdrb]
    irio = [{"kode": None if k is None else str(k), "nama": str(n)} for k, n in sektor_irio]
    laporan = {
        "status": "tidak_dapat_diperiksa", "pemetaan": [], "tanpa_padanan_pdrb": [],
        "tanpa_padanan_irio": [], "ketidakcocokan": [], "hasil_makro": "ditunda",
        "jumlah_sektor_pdrb": len(pdrb), "jumlah_sektor_irio": len(irio),
        "dasar_harga_pdrb": dasar_harga_pdrb, "dasar_harga_irio": dasar_harga_irio,
        "tingkat_irio": tingkat_irio, "tingkat_target": tingkat_target,
        "status_data_kendal": ("diestimasi" if TINGKAT.index(tingkat_irio) < TINGKAT.index(tingkat_target)
                               else "observasi"),
    }
    masalah = laporan["ketidakcocokan"]
    if not irio:
        masalah.append("irio_belum_terkumpul")
        _periksa_dasar_harga(masalah, dasar_harga_pdrb, dasar_harga_irio)
        laporan["tanpa_padanan_pdrb"] = pdrb
        return laporan

    terpakai = set()
    for sektor in pdrb:
        huruf = _huruf(sektor["kode"])
        ketemu, metode = None, None
        for i, kandidat in enumerate(irio):
            if i in terpakai:
                continue
            if kandidat["kode"] is not None and huruf and _huruf(kandidat["kode"]) == huruf:
                ketemu, metode = i, "kode"
                break
        if ketemu is None:
            for i, kandidat in enumerate(irio):
                if i not in terpakai and _nama(kandidat["nama"]) == _nama(sektor["nama"]):
                    ketemu, metode = i, "nama"
                    break
        if ketemu is None:
            laporan["tanpa_padanan_pdrb"].append(sektor)
        else:
            terpakai.add(ketemu)
            laporan["pemetaan"].append({"pdrb": sektor, "irio": irio[ketemu], "metode": metode})
    laporan["tanpa_padanan_irio"] = [s for i, s in enumerate(irio) if i not in terpakai]

    if len(pdrb) != len(irio):
        masalah.append("jumlah_sektor_berbeda")
    if laporan["tanpa_padanan_pdrb"]:
        masalah.append("sektor_pdrb_tanpa_padanan")
    if laporan["tanpa_padanan_irio"]:
        masalah.append("sektor_irio_tanpa_padanan")
    _periksa_dasar_harga(masalah, dasar_harga_pdrb, dasar_harga_irio)
    laporan["status"] = "cocok" if not masalah else "tidak_cocok"
    laporan["hasil_makro"] = "dapat_dilanjutkan" if not masalah else "ditunda"
    return laporan


def _periksa_dasar_harga(masalah, pdrb, irio):
    if irio is None:
        masalah.append("dasar_harga_irio_tidak_terverifikasi")
        return
    if pdrb is None:
        masalah.append("dasar_harga_pdrb_tidak_terverifikasi")
        return
    if tuple(pdrb)[0] != tuple(irio)[0]:
        masalah.append("dasar_harga_berbeda")
    if tuple(pdrb)[1] != tuple(irio)[1]:
        masalah.append("tahun_dasar_berbeda")


def status_turunan(tingkat_sumber, tingkat_target="kabupaten"):
    """``observasi`` bila tingkat sumber sama dengan target, selain itu ``diestimasi``.

    Tingkat sumber yang lebih kasar (nasional, provinsi) dari target (kabupaten) menghasilkan
    ``diestimasi``. Tingkat sumber yang lebih halus dari target ditolak: itu agregasi, bukan turunan.
    """
    if tingkat_sumber not in TINGKAT or tingkat_target not in TINGKAT:
        raise ValueError(f"tingkat harus salah satu dari {TINGKAT}")
    jarak = TINGKAT.index(tingkat_target) - TINGKAT.index(tingkat_sumber)
    if jarak < 0:
        raise ValueError("tingkat sumber lebih halus dari target: itu agregasi, bukan turunan")
    return "diestimasi" if jarak else "observasi"
