"""Pembantu bersama tes kolektor ekonomi KS-14 (tanpa tes di berkas ini).

Semua data di sini sintetis dan berlabel. Rekaman respons ada di ``rekaman/``. Paket BPS sintetis
dibangun di ``tmp_path`` oleh ``buat_paket_bps``. Tes tidak menyentuh jaringan.
"""

import csv
from dataclasses import replace
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import socket
import time

import httpx
import pytest

from kendal.data.collectors.ekonomi.sumber_jauh import TUGAS_JAUH

START = datetime(2026, 12, 11, 10, 0, tzinfo=timezone.utc).timestamp()
REKAMAN = Path(__file__).resolve().parent / "rekaman"
LABEL = "REKAMAN SINTETIS UJI (bukan data nyata)"
TEST_CONTACT = "uji@example.invalid"


class FakeClock:
    def __init__(self, start=START):
        self.t = float(start)
        self.sleeps = []

    def now(self):
        return self.t

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.t += seconds

    def advance(self, seconds):
        self.t += seconds


@pytest.fixture
def no_network(monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("tes tidak boleh menyentuh jaringan")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket.socket, "connect_ex", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)


class Site:
    """Situs palsu berdasarkan jalur; ``route(path, fn_atau_respons)``."""

    def __init__(self, clock=None):
        self.clock = clock
        self.routes, self.requests = {}, []

    def route(self, path, fn):
        self.routes[path] = fn if callable(fn) else (lambda request, _r=fn: _r)
        return self

    def body(self, path, content, status=200, **headers):
        return self.route(path, lambda request: httpx.Response(status, content=content, headers=headers))

    def robots(self, text, status=200):
        return self.route("/robots.txt", lambda request: httpx.Response(status, text=text))

    def __call__(self, request):
        stamp = self.clock.now() if self.clock else time.time()
        self.requests.append((request.url.host, request.url.path, dict(request.headers), stamp))
        handler = self.routes.get(request.url.path)
        if handler is None:
            return httpx.Response(404, text="tidak ada")
        return handler(request)

    @property
    def transport(self):
        return httpx.MockTransport(self)

    def data_requests(self):
        return [r for r in self.requests if r[1] != "/robots.txt"]


def write_allowlist(path, hosts, *, mode="boleh_ambil_setelah_persetujuan", contact=TEST_CONTACT, approved_by=None):
    """Allowlist sintetis: semua ``hosts`` boleh diambil, kontak uji."""
    dokumen = {"version": "uji", "approved_by": approved_by, "approved_at": None,
               "user_agent": {"project": "SandboxKendalCollector/1.0", "contact": contact},
               "domains": [{"host": h, "include_subdomains": False, "proposed_mode": mode} for h in hosts]}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(dokumen), encoding="utf-8")
    return path


# -- rencana tugas uji --------------------------------------------------------------------------

URL_UJI = {
    "djpk-apbd-kendal.csv": ("https://djpk.kemenkeu.go.id/uji/apbd.csv", "djpk-apbd-kendal.csv", "apbd-kendal.csv"),
    "sirup-paket-kendal.json": ("https://sirup.inaproc.id/uji/sirup.json", "sirup-paket-kendal.json", "sirup-paket.json"),
    "inaproc-paket-kendal.json": ("https://inaproc.id/uji/inaproc.json", "inaproc-paket-kendal.json", "inaproc-paket.json"),
    "lpse-kendal-paket.html": ("https://lpse.kendalkab.go.id/uji/lpse.html", "lpse-kendal-paket.html", "lpse-paket.html"),
    "bps-irio-2016.csv": ("https://www.bps.go.id/uji/irio.csv", "bps-irio-2016.csv", "irio-2016.csv"),
    "bps-io-jateng-2016.csv": ("https://jateng.bps.go.id/uji/io-jateng.csv", "bps-io-jateng-2016.csv", "io-jateng-2016.csv"),
    "kepgub-umk-2027.pdf": ("https://jdih.jatengprov.go.id/uji/umk.csv", "umk-kendal.csv", "umk.csv"),
}


def tugas_uji():
    """``TUGAS_JAUH`` dengan alamat uji yang diarahkan ke rekaman."""
    hasil = []
    for tugas in TUGAS_JAUH:
        url, nama, _ = URL_UJI[tugas.filename]
        hasil.append(replace(tugas, url=url, filename=nama, task_id=nama))
    return hasil


def hosts_uji():
    return sorted({url.split("/")[2] for url, _, _ in URL_UJI.values()})


def pasang_rekaman(site):
    """Pasang semua rekaman sintetis pada ``site``."""
    for url, _, berkas in URL_UJI.values():
        site.body("/" + url.split("/", 3)[3], (REKAMAN / berkas).read_bytes())
    return site


# -- paket BPS sintetis ------------------------------------------------------------------------

KOLOM_OBSERVASI = ["region_code", "region_name", "indicator", "indicator_name", "dimension", "year", "period",
                   "frequency", "raw_value", "value", "unit", "scale", "price_basis", "method", "origin",
                   "revision", "source_id", "pointer", "release_date", "observation_id"]
KOLOM_SUMBER = ["source_id", "title", "publisher", "producer", "url", "table", "edition", "release_date",
                "access_time", "raw_file", "sha256", "status", "portal_release", "portal_revision",
                "vintage_rule", "retrieval", "archive_job", "live_error"]


def _obs(no, indikator, dimensi, tahun, nilai, satuan, sumber, pointer, *, basis="", metode="", periode=None):
    return {"region_code": "3324", "region_name": "Kabupaten Kendal", "indicator": indikator,
            "indicator_name": indikator, "dimension": dimensi, "year": str(tahun), "period": periode or str(tahun),
            "frequency": "tahunan", "raw_value": nilai, "value": nilai, "unit": satuan, "scale": "1",
            "price_basis": basis, "method": metode, "origin": "BPS", "revision": "", "source_id": sumber,
            "pointer": pointer, "release_date": "2026-04-23", "observation_id": f"uji-{no}"}


def _csv_bytes(kolom, baris):
    keluaran = io.StringIO()
    penulis = csv.DictWriter(keluaran, fieldnames=kolom, lineterminator="\n")
    penulis.writeheader()
    penulis.writerows(baris)
    return keluaran.getvalue().encode("utf-8")


def buat_paket_bps(akar, *, job="9001"):
    """Paket ``opini.bps.v1`` sintetis di ``akar/<job>``. Mengembalikan direktori job.

    Berisi: APBD belanja modal 2024, satu baris tanpa satuan (harus ditolak), pekerja per sektor,
    pengeluaran per kapita, IKK, dan PDRB ADHK 2025 untuk sektor A dan ``M,N``.
    """
    direktori = Path(akar) / job
    (direktori / "raw").mkdir(parents=True)
    raw = {"raw/dda.pdf": b"BUKAN PDF SUNGGUHAN: berkas sintetis uji",
           "raw/sektor_adhk-2025.json": json.dumps({"label": LABEL, "data": []}).encode("utf-8"),
           "raw/ikk.pdf": b"BUKAN PDF SUNGGUHAN: ikk sintetis uji"}
    for nama, isi in raw.items():
        (direktori / nama).write_bytes(isi)
    observasi = [
        _obs(1, "belanja", "Belanja modal", 2024, "305971196", "ribu rupiah", "dda", "PDF 94; tabel 2.4.2; y=226",
             metode="realisasi APBD"),
        _obs(2, "belanja", "Total", 2024, "3000000000", "ribu rupiah", "dda", "PDF 94; tabel 2.4.2; y=999",
             metode="realisasi APBD"),
        _obs(3, "belanja", "Belanja hibah", 2024, "165600", "", "dda", "PDF 94; tabel 2.4.2; y=212",
             metode="realisasi APBD"),
        _obs(4, "pekerja_sektor", "M,N", 2025, "1234", "jiwa", "dda", "PDF 126; tabel 3.2.7; y=1", periode="2025-08",
             metode="Sakernas Agustus; usia 15+"),
        _obs(5, "pengeluaran", "Total", 2025, "1376240", "rupiah/kapita/bulan", "dda", "PDF 422; tabel 10.1; y=497",
             metode="Susenas Maret"),
        _obs(6, "pangsa_makanan", "Total", 2025, "52.23", "persen", "dda", "PDF 423; tabel 10.2; y=373"),
        _obs(7, "ikk", "acuan Surabaya=100", 2025, "101.27", "indeks", "ikk", "PDF 33; baris 3324"),
        _obs(8, "sektor_adhk", "A Pertanian, Kehutanan, dan Perikanan", 2025, "6841.05", "miliar rupiah",
             "sektor_adhk-2025", "data[1].data[0]", basis="ADHK 2010"),
        _obs(9, "sektor_adhk", "M,N Jasa Perusahaan", 2025, "122.96", "miliar rupiah", "sektor_adhk-2025",
             "data[1].data[12]", basis="ADHK 2010"),
        _obs(10, "pdrb_adhk", "Total", 2025, "40192.08", "miliar rupiah", "sektor_adhk-2025", "data[1].data[17]",
             basis="ADHK 2010"),
    ]
    sumber = []
    for sid, judul, penerbit, berkas, url in (
            ("dda", "Kabupaten Kendal Dalam Angka (sintetis uji)", "BPS Kabupaten Kendal", "raw/dda.pdf",
             "https://kendalkab.bps.go.id/id/publication/uji/dda.html"),
            ("ikk", "Indeks Kemahalan Konstruksi (sintetis uji)", "BPS Provinsi Jawa Tengah", "raw/ikk.pdf",
             "https://jateng.bps.go.id/id/publication/uji/ikk.html"),
            ("sektor_adhk-2025", "PDRB ADHK menurut lapangan usaha (sintetis uji)", "BPS Kabupaten Kendal",
             "raw/sektor_adhk-2025.json", "https://kendalkab.bps.go.id/id/statistics-table/uji/sektor.html")):
        sumber.append({"source_id": sid, "title": judul, "publisher": penerbit, "producer": "BPS", "url": url,
                       "table": sid, "edition": "2026-04-23", "release_date": "2026-12-08",
                       "access_time": "2026-12-08T04:29:16+07:00", "raw_file": berkas,
                       "sha256": hashlib.sha256(raw[berkas]).hexdigest(), "status": "terisi",
                       "portal_release": "2026-02-27", "portal_revision": "", "vintage_rule": "", "retrieval": "langsung",
                       "archive_job": "", "live_error": ""})
    cakupan = [{"group": "uji", "indicator": "belanja", "year": "2024", "count": "3", "status": "terisi", "reason": ""}]
    isi = {"observasi.csv": _csv_bytes(KOLOM_OBSERVASI, observasi), "sumber.csv": _csv_bytes(KOLOM_SUMBER, sumber),
           "cakupan.csv": _csv_bytes(["group", "indicator", "year", "count", "status", "reason"], cakupan)}
    for nama, data in isi.items():
        (direktori / nama).write_bytes(data)
    berkas = {nama: hashlib.sha256(data).hexdigest() for nama, data in isi.items()}
    berkas.update({nama: hashlib.sha256(data).hexdigest() for nama, data in raw.items()})
    manifest = {"format": "opini.bps.v1", "region_code": "3324", "region_name": "Kabupaten Kendal",
                "period": [2021, 2025], "job_id": job, "snapshot_id": "bps-sintetis-uji", "status": "parsial",
                "observations": len(observasi), "files": berkas, "issues": [], "archived_sources": []}
    (direktori / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return direktori
