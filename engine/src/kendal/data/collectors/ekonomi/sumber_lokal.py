"""Sumber lokal kolektor ekonomi (KS-14): paket BPS hasil-bps dan register repo (hanya dibaca).

Catatan desain
--------------
Dua sumber lokal, tanpa jaringan dan tanpa menyalin berkas:

* ``PaketBps``: paket ``opini.bps.v1`` di ``hasil-bps/kendal/2021-2025/<job>`` (``SANDBOX_BPS_PACKAGES``).
  Dimuat dengan pemeriksaan yang sama dengan ``service/bps_source.py`` (format, wilayah 3324, hash
  ``observasi.csv``, ``sumber.csv`` dan ``cakupan.csv`` terhadap ``manifest.json``) dan hash berkas
  mentah terhadap ``sumber.csv``. Paket yang rusak ditolak. ``cari_paket`` memilih job bernomor
  tertinggi yang lolos.
* Register repo ``contracts/kendal/port-actuals-audit-2026-12-06.json`` dan ``port-calibration-v1.json``:
  kutipan agen atas dokumen Dishub/Gubernur, bukan dokumen asli. Berstatus ``draft_quote`` dan
  ``unverified``; ``sha256`` pada manifes menunjuk berkas register, bukan dokumen sumber asli.

Aturan tahun harga: baris bernilai rupiah tanpa ``price_basis`` pada paket BPS (realisasi APBD,
Susenas) berupa nilai nominal tahun observasi; tahun harga diturunkan dari tahun observasi dan
diberi kode ``tahun_harga_diturunkan_dari_tahun_observasi``. ``ADHK 2010`` berarti harga konstan,
tahun dasar 2010; ``ADHB`` berarti harga berlaku tahun observasi.
"""

import csv
import hashlib
from datetime import datetime, timezone
import io
import json
from pathlib import Path
import re

from ..base import Record
from . import _umum
from .proyek import KandidatDitolak, susun_kandidat
from .sektor import pisah_kode_nama

FORMAT_PAKET = "opini.bps.v1"
KODE_WILAYAH = "3324"
BERKAS_PAKET = ("observasi.csv", "sumber.csv", "cakupan.csv")
LISENSI_BPS_SUBDOMAIN = (
    "tidak_diketahui: syarat penggunaan bps.go.id (kredit ke BPS) belum terbukti berlaku untuk "
    "subdomain ini (allowlist.json, 2026-12-11); perlakukan referensi_saja sampai pemilik memutuskan")

# indikator observasi.csv -> (jenis rekaman, argumen); daftar putih per sumber di ``INDIKATOR_SUMBER``.
_INDIKATOR = {
    "belanja": "apbd_realisasi", "pendapatan": "apbd_realisasi",
    "sektor_adhb": "pdrb_sektor", "sektor_adhk": "pdrb_sektor",
    "pdrb_adhb": "pdrb_total", "pdrb_adhk": "pdrb_total",
    "komponen_adhk": "pdrb_pengeluaran",
    "pekerja_sektor": "pekerja_sektor",
    "pengeluaran": "pola_belanja_rumah_tangga", "pangsa_makanan": "pola_belanja_rumah_tangga",
    "ikk": "indeks_kemahalan_konstruksi",
}


def sumber_dipakai(source_id):
    """Sumber paket BPS yang masuk kelompok ekonomi."""
    return source_id in ("dda", "exp", "ikk") or bool(re.fullmatch(r"sektor_ad(?:hb|hk)-\d{4}", source_id))


def _indikator_sumber(source_id):
    if source_id == "dda":
        return {"belanja", "pendapatan", "pekerja_sektor", "pengeluaran", "pangsa_makanan"}
    if source_id == "exp":
        return {"komponen_adhk"}
    if source_id == "ikk":
        return {"ikk"}
    kode = "adhb" if "adhb" in source_id else "adhk"
    return {f"sektor_{kode}", f"pdrb_{kode}"}


class PaketBpsTidakSah(ValueError):
    pass


class PaketBps:
    """Paket BPS yang sudah diverifikasi hash dan bentuknya."""

    def __init__(self, direktori):
        self.direktori = Path(direktori).resolve()
        try:
            self.manifest = json.loads((self.direktori / "manifest.json").read_bytes())
        except (OSError, ValueError) as exc:
            raise PaketBpsTidakSah(f"manifest tidak terbaca: {type(exc).__name__}") from None
        if (self.manifest.get("format") != FORMAT_PAKET or self.manifest.get("region_code") != KODE_WILAYAH):
            raise PaketBpsTidakSah("format atau wilayah paket berbeda")
        berkas = self.manifest.get("files") or {}
        tabel = {}
        for nama in BERKAS_PAKET:
            lokal = (self.direktori / nama)
            try:
                data = lokal.read_bytes()
            except OSError:
                raise PaketBpsTidakSah(f"berkas hilang: {nama}") from None
            if hashlib.sha256(data).hexdigest() != berkas.get(nama):
                raise PaketBpsTidakSah(f"checksum berubah: {nama}")
            tabel[nama] = list(csv.DictReader(io.StringIO(data.decode("utf-8"))))
        self.observasi, self.sumber = tabel["observasi.csv"], {r["source_id"]: r for r in tabel["sumber.csv"]}
        self.job_id = str(self.manifest.get("job_id", self.direktori.name))
        self.berkas_manifest = berkas

    def berkas_mentah(self, source_id):
        """Path berkas mentah ``source_id`` yang hash-nya cocok dengan ``sumber.csv`` dan manifes."""
        baris = self.sumber.get(source_id)
        if baris is None:
            raise PaketBpsTidakSah(f"sumber tidak ada: {source_id}")
        path = (self.direktori / baris["raw_file"]).resolve()
        if not path.is_relative_to(self.direktori):
            raise PaketBpsTidakSah("jalur bukti tidak sah")
        if not path.is_file():
            raise PaketBpsTidakSah(f"berkas mentah hilang: {baris['raw_file']}")
        if not (_umum.sha256_berkas(path) == baris["sha256"] == self.berkas_manifest.get(baris["raw_file"])):
            raise PaketBpsTidakSah(f"checksum berkas mentah berubah: {baris['raw_file']}")
        return path

    def waktu_akses_utc(self, source_id):
        stempel = datetime.fromisoformat(self.sumber[source_id]["access_time"])
        return stempel.astimezone(timezone.utc).timestamp()

    def baris(self, source_id):
        dipakai = _indikator_sumber(source_id)
        return [r for r in self.observasi if r["source_id"] == source_id and r["indicator"] in dipakai]


def cari_paket(akar):
    """``PaketBps`` job bernomor tertinggi yang lolos verifikasi pada ``akar`` (atau ``akar`` sendiri)."""
    akar = Path(akar)
    if (akar / "manifest.json").is_file():
        return PaketBps(akar)
    kandidat = sorted((p for p in akar.iterdir() if (p / "manifest.json").is_file()),
                      key=lambda p: (not p.name.isdigit(), -int(p.name) if p.name.isdigit() else 0, p.name))
    galat = None
    for direktori in kandidat:
        try:
            return PaketBps(direktori)
        except PaketBpsTidakSah as exc:
            galat = exc
    raise PaketBpsTidakSah(str(galat) if galat else "tidak ada paket bermanifest")


def _dasar_harga(baris):
    """``(dasar, tahun, alasan)`` dari kolom ``price_basis`` dan tahun observasi."""
    basis, tahun = (baris["price_basis"] or "").strip(), int(baris["year"])
    if basis.upper().startswith("ADHK"):
        dasar = _umum.tahun_dari_teks(basis)
        return "konstan", dasar, ()
    if basis.upper() == "ADHB":
        return "berlaku", tahun, ()
    return "berlaku", tahun, ("tahun_harga_diturunkan_dari_tahun_observasi",)


def _rekaman_baris(task_id, baris):
    indikator = baris["indicator"]
    jenis = _INDIKATOR[indikator]
    locator = baris["pointer"]
    tahun = int(baris["year"])
    dasar = {"geografi": _umum.GEOGRAFI_KENDAL, "tahun": tahun, "periode": baris["period"],
             "indikator": indikator, "revisi": baris["revision"] or None, "diterbitkan": baris["release_date"]}
    dimensi = baris["dimension"]
    satuan = baris["unit"]
    kunci = {"bentuk": "polos"}
    if satuan.split("/")[0].strip().lower() in ("ribu rupiah", "juta rupiah", "miliar rupiah", "triliun rupiah",
                                               "rupiah"):
        dasar_harga, tahun_harga, alasan = _dasar_harga(baris)
        kunci.update(tahun_harga=tahun_harga, dasar_harga=dasar_harga)
    else:
        alasan = ()
    if jenis == "apbd_realisasi":
        tambahan = {**dasar, "jenis": indikator, "pos": dimensi, "agregat": dimensi == "Total",
                    "status_anggaran": "realisasi", "tahun_anggaran": tahun}
    elif jenis == "pdrb_sektor":
        kode, nama = pisah_kode_nama(dimensi)
        tambahan = {**dasar, "sektor_kode": kode, "sektor_nama": nama}
        if kode is None:
            return _umum.ditolak(task_id, locator, "sektor_tanpa_kode", jenis_data=jenis, tahun=tahun)
    elif jenis == "pdrb_total":
        tambahan = {**dasar, "agregat": dimensi == "Total", "ukuran": "pdrb"}
    elif jenis == "pdrb_pengeluaran":
        tambahan = {**dasar, "komponen": dimensi}
        kunci["boleh_negatif"] = True
    elif jenis == "pekerja_sektor":
        tambahan = {**dasar, "sektor_kode": dimensi, "metode": baris["method"]}
    elif jenis == "pola_belanja_rumah_tangga":
        tambahan = {**dasar, "ukuran": "pangsa_makanan" if indikator == "pangsa_makanan" else "pengeluaran",
                    "komponen": dimensi, "metode": baris["method"]}
    else:  # indeks_kemahalan_konstruksi
        acuan = re.search(r"acuan\s+(.+?)\s*=\s*100", dimensi)
        tambahan = {**dasar, "acuan": acuan.group(1) if acuan else dimensi, "metode": baris["method"]}
        alasan = ("acuan_berbeda_antartahun",)
    return _umum.rekam(jenis, task_id, locator, (baris["value"], satuan), tambahan, alasan=alasan, **kunci)


def normalisasi_paket_bps(task_id, paket, source_id):
    """Rekaman dari baris observasi paket untuk ``source_id``."""
    return [_rekaman_baris(task_id, baris) for baris in paket.baris(source_id)]


def locator_paket(paket, source_id):
    baris = paket.baris(source_id)
    tabel = sorted({m for r in baris for m in re.findall(r"tabel ([\w.]+)", r["pointer"])})
    judul = paket.sumber[source_id]["table"]
    return ("tabel " + ", ".join(tabel)) if tabel else f"tabel {judul}"


def periode_paket(paket, source_id):
    tahun = sorted({int(r["year"]) for r in paket.baris(source_id)})
    return str(tahun[0]) if len(tahun) == 1 else f"{tahun[0]}-{tahun[-1]}" if tahun else "tidak_diketahui"


def satuan_paket(paket, source_id):
    bagian = sorted({f"{r['unit']} [{r['price_basis'] or 'nominal tahun observasi'}]"
                     for r in paket.baris(source_id)})
    return "; ".join(bagian) or "tidak_diketahui"


# -- register repo ---------------------------------------------------------------------------------

_LISENSI_REGISTER = ("tidak_diketahui: kutipan agen dari dokumen pemerintah daerah; lisensi dokumen asli "
                     "belum diperiksa; perlakukan referensi_saja")


def _tahun_dari_periode(periode):
    return _umum.tahun_dari_teks(periode)


def normalisasi_audit_pelabuhan(task_id, dokumen):
    """Rekaman dari ``port-actuals-audit-2026-12-06.json``.

    Anggaran program 2018-2022 menjadi ``anggaran_program`` (anggaran, bukan realisasi). Realisasi
    operasi 2023 menjadi kandidat. Pagu SiRUP tanpa tahun anggaran ditolak (``tahun_harga_hilang``).
    """
    hasil = []
    anggaran = dokumen.get("budget", {})
    lokasi_audit = anggaran.get("locator", "")
    for baris in anggaran.get("rows", []):
        tahun = baris["year"]
        komponen = {"staff_idr": "pegawai", "operations_idr": "operasi", "procurement_idr": "pengadaan",
                    "total_idr": "total"}
        for kolom, nama in komponen.items():
            tambahan = {"geografi": _umum.GEOGRAFI_KENDAL, "tahun_anggaran": tahun, "komponen": nama,
                        "status_anggaran": "anggaran", "program": "Pelabuhan Kendal (Dishub)",
                        "agregat": nama == "total"}
            hasil.append(_umum.rekam("anggaran_program", task_id, f"{lokasi_audit}; tahun {tahun}",
                                     (baris.get(kolom), "rupiah"), tambahan, tahun_harga=tahun,
                                     dasar_harga="berlaku"))
        bagian = [baris[k] for k in ("staff_idr", "operations_idr", "procurement_idr")]
        if sum(bagian) != baris["total_idr"]:
            hasil.append(_umum.ditolak(task_id, lokasi_audit, "total_tidak_sama_jumlah_komponen",
                                       jenis_data="anggaran_program", tahun_anggaran=tahun))

    lapor = dokumen.get("reported", {}).get("operations")
    if lapor:
        hasil.extend(_kandidat_operasi(task_id, dokumen, lapor))

    for sumber in dokumen.get("sources", []):
        if sumber.get("id") != "rup":
            continue
        cocok = re.search(r"Rp\s*(\d[\d.]*\d)", sumber.get("finding", ""))
        tahun = _umum.tahun_dari_teks(" ".join(str(sumber.get(k, "")) for k in ("title", "url", "finding")))
        lokasi = sumber.get("url") or sumber.get("id")
        if cocok is None:
            continue
        hasil.append(_umum.rekam(
            "pagu_pengadaan", task_id, lokasi, (cocok.group(1), "rupiah"),
            {"geografi": _umum.GEOGRAFI_KENDAL, "tahun_anggaran": tahun, "paket": sumber.get("title"),
             "status_anggaran": "pagu"}, tahun_harga=tahun, dasar_harga="berlaku"))
    return hasil


def _kandidat_operasi(task_id, dokumen, lapor):
    tahun, locator = lapor["year"], lapor["locator"]
    kunci = {"tahun_harga": tahun, "dasar_harga": "berlaku"}
    rencana = _umum.rekam("anggaran_program", task_id, locator, (lapor["planned_idr"], "rupiah"),
                          {"geografi": _umum.GEOGRAFI_KENDAL, "tahun_anggaran": tahun, "komponen": "operasi",
                           "status_anggaran": "anggaran", "program": "Pelabuhan Kendal (Dishub)",
                           "agregat": False}, **kunci)
    nyata = _umum.rekam("realisasi_program", task_id, locator, (lapor["realized_idr"], "rupiah"),
                        {"geografi": _umum.GEOGRAFI_KENDAL, "tahun_anggaran": tahun, "komponen": "operasi",
                         "status_anggaran": "realisasi", "program": "Pelabuhan Kendal (Dishub)",
                         "agregat": False}, **kunci)
    hasil = [rencana, nyata]
    if rencana.kind == "ditolak" or nyata.kind == "ditolak":
        return hasil
    kecamatan = dokumen.get("site_district")
    try:
        kandidat = susun_kandidat(
            rujukan_sumber=lapor["url"], kode=f"renja-dishub-ta{tahun}-operasi",
            nama=f"Operasi dan pemeliharaan Pelabuhan Kendal TA {tahun}",
            lokasi=f"Pelabuhan Kendal, Kecamatan {kecamatan}" if kecamatan else None,
            lingkup="Operasi dan pemeliharaan pelabuhan (subkegiatan Dishub Kendal)",
            anggaran={k: rencana.values[k] for k in _KUNCI_NILAI},
            realisasi={k: nyata.values[k] for k in _KUNCI_NILAI}, fase="operasi", tahun_anggaran=tahun,
            jenis="subkegiatan_operasi_pemeliharaan", sumber_realisasi=lapor["url"],
            data_pra_proyek=(), catatan=("sumber:" + lapor["locator"],))
    except KandidatDitolak as exc:
        hasil.append(_umum.ditolak(task_id, locator, "kandidat_tidak_lengkap", jenis_data="proyek_kandidat",
                                   kekurangan=list(exc.kode)))
        return hasil
    hasil.append(Record("proyek_kandidat", kandidat, task_id, locator))
    return hasil


_KUNCI_NILAI = ("nilai", "nilai_asal", "satuan_asal", "satuan", "per", "tahun_harga", "dasar_harga")


def normalisasi_kalibrasi_pelabuhan(task_id, dokumen):
    """Rekaman ``upah_minimum`` dari ``port-calibration-v1.json`` (UMK Kendal, nominal)."""
    hasil = []
    umk = dokumen.get("context", {}).get("umk_2027_idr")
    acuan = next((r for r in dokumen.get("sources", []) if isinstance(r, dict) and r.get("id") == "umk-2027"),
                 None)
    if umk is None or acuan is None:
        return [_umum.ditolak(task_id, "context.umk_2027_idr", "nilai_hilang", jenis_data="upah_minimum")]
    tahun = _tahun_dari_periode(acuan.get("period"))
    tambahan = {"geografi": _umum.GEOGRAFI_KENDAL, "tahun_berlaku": tahun, "tingkat": "kabupaten",
                "dasar_hukum": acuan.get("title"), "periode_pembayaran": "bulan"}
    hasil.append(_umum.rekam("upah_minimum", task_id, acuan.get("url") or "context.umk_2027_idr",
                             (umk, "rupiah/bulan"), tambahan, tahun_harga=tahun, dasar_harga="berlaku",
                             alasan=("tahun_harga_diturunkan_dari_tahun_berlaku",)))
    return hasil
