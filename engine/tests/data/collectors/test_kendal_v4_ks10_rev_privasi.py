"""Tes pemindai nilai pribadi bersama dan gerbang sebelum penyimpanan (perbaikan review KS-10)."""

import json
from types import SimpleNamespace

import httpx
import pytest

from kendal.data.collectors import Collector, FetchTask, HttpClient, Record, Status, run_collector
from kendal.data.collectors import build_source_record
from kendal.data.collectors.ekonomi.privasi import pindai_nilai_pribadi
from kendal.data.collectors.fasilitas import common as fasilitas_common
from kendal.data.collectors.privasi import (
    NIK_RE, PersonalScanner, is_text_like, scan_personal,
)
from kendal.data.collectors.statistik import kolektor as statistik_kolektor
from test_framework_support import (
    EndlessStream, FakeClock, Site, files_under, no_network, read_log, write_allowlist,  # noqa: F401
)

pytestmark = pytest.mark.usefixtures("no_network")

HOST = "https://data.example.go.id"

POSITIF = {
    "nik": [
        "3324010101900001", "NIK: 3324010101900001.", "3324 0101 0190 0001", "3324.0101.0190.0001",
        "3324-0101-0190-0001", "332401 010190 0001", "332401-010190-0001", "x,3324010101900001,y",
        '{"nik":"3324010101900001"}', "<td>3324010101900001</td>",
    ],
    "ponsel": [
        "081234567890", "0812-3456-7890", "0812 3456 7890", "+62 812-3456-7890", "+628123456789",
        "6281234567890", "HP 0856.1234.5678",
    ],
    "telepon": ["(0294) 381234", "0294-381234", "0294 381234", "021 5551234", "(021) 5551234"],
    "email": ["budi@example.invalid", "info.dinas+arsip@kendalkab.go.id", "x@sub.domain.example.org",
              '"email":"a_b@c-d.co.id"', "<a href='mailto:siti@example.invalid'>"],
}

NEGATIF = [
    "", "tahun 2024 jumlah 6246 orang", "0.1234567890123456", "-6.9876543210987654",
    "1234567890123456789", "123456789012345", "12345678901234567",
    "1.234.567.890.123.456", "lat -6.98765 lon 110.12345", "kode 33.24.01.2001",
    "ikon@2x.png", "logo@3x.jpg", "paket@1.2.3", "file@v2.css", "tanggal 2026-12-11 10:00:00",
    "luas 12345,67 ha", "Rp 12.345.678.901", "NIK kosong", "081", "08123",
]


@pytest.mark.parametrize("kind,sample", [(k, s) for k, rows in POSITIF.items() for s in rows])
def test_pemindai_bersama_menangkap_semua_pola(kind, sample):
    assert kind in scan_personal(sample), (kind, sample)
    assert kind in scan_personal(sample.encode("utf-8")), "bytes diperlakukan sama"


@pytest.mark.parametrize("sample", NEGATIF)
def test_pemindai_tidak_menandai_angka_atau_nama_berkas_biasa(sample):
    assert scan_personal(sample) == [], sample


def test_pemindai_hanya_mengembalikan_jenis_terurut_bukan_nilai():
    found = scan_personal("3324010101900001 budi@example.invalid 081234567890 (0294) 381234")
    assert found == ["email", "nik", "ponsel", "telepon"]
    assert scan_personal(12345) == [] and scan_personal(None) == []


@pytest.mark.parametrize("size", [1, 2, 3, 5, 7, 16, 31, 64, 127, 128, 129, 500])
def test_pemindai_bertahap_tidak_bergantung_pada_ukuran_potongan(size):
    for kind, rows in POSITIF.items():
        for sample in rows:
            text = ("isi biasa " * 40) + sample + (" sambungan" * 40)
            scanner = PersonalScanner()
            data = text.encode("utf-8")
            for i in range(0, len(data), size):
                scanner.feed(data[i:i + size])
            assert kind in scanner.finish(), (kind, sample, size)
    clean = ("data " * 30) + "12345678901234567890" + (" data" * 30)  # 20 digit berurutan, bukan NIK
    scanner = PersonalScanner()
    for i in range(0, len(clean), size):
        scanner.feed(clean[i:i + size].encode())
    assert scanner.finish() == [] and not scanner.found


def test_is_text_like():
    assert all(is_text_like(t) for t in ("text/csv; charset=utf-8", "application/json", "text/html",
                                         "application/geo+json", "application/vnd.api+json", "application/xml"))
    assert not is_text_like("application/pdf", "laporan.pdf") and not is_text_like("image/png")
    assert not is_text_like("application/octet-stream", "java.osm.pbf")
    assert is_text_like("application/octet-stream", "tabel.csv") and is_text_like(None, "a.JSON")
    assert is_text_like("application/zip", "ekspor.txt"), "akhiran teks tetap dipindai (lebih aman)"


def test_kolektor_lain_memakai_pemindai_bersama():
    assert fasilitas_common.NIK_LIKE is NIK_RE and statistik_kolektor._NIK is NIK_RE
    assert pindai_nilai_pribadi("hubungi 081234567890") == "ponsel"
    assert pindai_nilai_pribadi("3324 0101 0190 0001") == "nik"
    assert pindai_nilai_pribadi("a@example.invalid") == "email"
    assert pindai_nilai_pribadi("(0294) 381234") == "telepon"
    assert pindai_nilai_pribadi("angka 6246") is None and pindai_nilai_pribadi(None) is None
    assert fasilitas_common.scan_value("NIK 3324010101900001") == ["nik_16_digit"]


# -- gerbang pada klien -----------------------------------------------------------------


def make(tmp_path, **kwargs):
    clock = FakeClock()
    site = Site(clock)
    client = HttpClient(tmp_path / "data", transport=site.transport, clock=clock.now, sleep=clock.sleep,
                        allowlist_path=write_allowlist(tmp_path / "al.json"), **kwargs)
    return SimpleNamespace(site=site, client=client, data=tmp_path / "data", clock=clock)


def fetch(env, path, **kw):
    return env.client.get(FetchTask(url=HOST + path, group="uji", **kw))


def everything(data_dir):
    return b"".join(p.read_bytes() for p in data_dir.rglob("*") if p.is_file())


CASES = {
    "/p.csv": (b"nama,nik\nSiti,3324010101900001\n", "text/csv", "nik"),
    "/p.json": (b'{"rows":[{"kontak":"081234567890"}]}', "application/json", "ponsel"),
    "/p.html": (b"<html><p>Hubungi budi@example.invalid</p></html>", "text/html", "email"),
    "/p.txt": (b"Telp (0294) 381234", "text/plain", "telepon"),
    "/p.xml": (b"<r><nik>3324 0101 0190 0001</nik></r>", "application/xml", "nik"),
}


@pytest.mark.parametrize("path", sorted(CASES))
def test_berkas_berisi_pii_tidak_muncul_di_mentah_dan_dikarantina_tanpa_isi(tmp_path, path):
    body, ctype, kind = CASES[path]
    env = make(tmp_path)
    env.site.body(path, body, **{"content-type": ctype})
    artifact = fetch(env, path)
    assert artifact.status is Status.DITOLAK and artifact.path is None and artifact.sha256 is None
    assert artifact.detail == f"data_pribadi_terdeteksi:{kind}"
    assert not (env.data / "mentah").exists(), "tidak ada berkas atau direktori di mentah/"
    assert not (env.data / ".sementara").exists(), "area sementara dibersihkan"
    (meta,) = list((env.data / "karantina" / "uji").rglob("*.json"))
    record = json.loads(meta.read_text(encoding="utf-8"))
    assert record["alasan"] == "data_pribadi_terdeteksi" and record["jenis_terdeteksi"] == [kind]
    assert record["isi_disimpan"] is False and record["url"] == HOST + path
    assert record["content_type"] == ctype and record["byte_dibaca"] == len(body)
    blob = everything(env.data)
    for secret in (b"3324010101900001", b"081234567890", b"budi@example.invalid", b"381234",
                   b"3324 0101 0190 0001", b"Siti"):
        assert secret not in blob, "nilai pribadi tidak boleh ada di mana pun di direktori data"
    last = read_log(env.data)[-1]
    assert last["hasil"] == "ditolak" and last["keterangan"] == f"data_pribadi_terdeteksi:{kind}"


def test_pii_yang_terbelah_antar_potongan_aliran_tetap_tertangkap(tmp_path):
    env = make(tmp_path)
    secret = b"id,nik\n" + b"x," * 50 + b"3324010101900001\n"

    class Tiny(httpx.SyncByteStream):
        def __iter__(self):
            for i in range(0, len(secret), 5):
                yield secret[i:i + 5]

    env.site.route("/p.csv", lambda r: httpx.Response(200, stream=Tiny(), headers={"content-type": "text/csv"}))
    artifact = fetch(env, "/p.csv")
    assert artifact.status is Status.DITOLAK and not (env.data / "mentah").exists()
    assert b"3324010101900001" not in everything(env.data)


def test_pii_di_ujung_berkas_tertangkap_saat_aliran_selesai(tmp_path):
    env = make(tmp_path)
    env.site.body("/p.txt", b"baris biasa\n" * 100 + b"081234567890", **{"content-type": "text/plain"})
    assert fetch(env, "/p.txt").status is Status.DITOLAK


def test_berkas_bersih_tersimpan_normal(tmp_path):
    env = make(tmp_path)
    env.site.body("/b.csv", b"kode,nilai\n33.24.01.2001,6246\n", **{"content-type": "text/csv"})
    artifact = fetch(env, "/b.csv")
    assert artifact.status is Status.DIAMBIL and artifact.file_path.is_file()
    assert not (env.data / "karantina").exists() and not (env.data / ".sementara").exists()
    assert files_under(env.data / "mentah") != []


def test_berkas_biner_tidak_dipindai_oleh_klien(tmp_path):
    env = make(tmp_path)
    env.site.body("/b.pdf", b"%PDF-1.4 3324010101900001", **{"content-type": "application/pdf"})
    assert fetch(env, "/b.pdf").status is Status.DIAMBIL  # kolektor pengurai biner memakai scan_personal


def test_versi_baru_berisi_pii_ditolak_dan_berkas_lama_tetap(tmp_path):
    env = make(tmp_path)
    env.site.body("/b.csv", b"kode,nilai\n1,10\n", **{"content-type": "text/csv"})
    first = fetch(env, "/b.csv")
    env.site.body("/b.csv", b"kode,nilai\n1,10\n2,3324010101900001\n", **{"content-type": "text/csv"})
    env.clock.advance(86400)
    second = fetch(env, "/b.csv")
    assert first.status is Status.DIAMBIL and second.status is Status.DITOLAK
    assert first.file_path.read_bytes() == b"kode,nilai\n1,10\n"
    assert len(list((env.data / "mentah" / "uji").iterdir())) == 1


def test_halaman_login_dengan_surel_tetap_perlu_akun(tmp_path):
    env = make(tmp_path)
    page = b"<html>info@example.invalid<form><input type='password'></form></html>"
    env.site.body("/masuk-halaman", page, **{"content-type": "text/html"})
    artifact = fetch(env, "/masuk-halaman")
    assert artifact.status is Status.PERLU_AKUN and not (env.data / "mentah").exists()


def test_pii_gate_dapat_dimatikan_hanya_secara_eksplisit(tmp_path):
    env = make(tmp_path)
    assert env.client.pii_gate is True
    off = make(tmp_path / "off", pii_gate=False)
    off.site.body("/p.csv", CASES["/p.csv"][0], **{"content-type": "text/csv"})
    assert fetch(off, "/p.csv").status is Status.DIAMBIL


def test_unduhan_tanpa_content_length_berisi_pii_dibatalkan_dini(tmp_path):
    env = make(tmp_path)
    chunk = b"3324010101900001," + b"x" * 1000
    env.site.route("/p.csv", lambda r: httpx.Response(
        200, stream=EndlessStream(chunk=chunk, count=1000), headers={"content-type": "text/csv"}))
    artifact = fetch(env, "/p.csv")
    assert artifact.status is Status.DITOLAK
    meta = json.loads(next((env.data / "karantina").rglob("*.json")).read_text(encoding="utf-8"))
    assert meta["byte_dibaca"] < 1000 * len(chunk), "pengambilan dihentikan begitu PII ditemukan"


class CsvCollector(Collector):
    group = "uji"

    def plan(self):
        return [FetchTask(url=HOST + "/p.csv", group="uji", filename="p.csv",
                          requested_data="Daftar fasilitas tanpa kolom perorangan")]

    def normalize(self, artifact):
        return [Record("x", {"a": 1})]

    def provenance(self, artifact):
        return build_source_record(artifact, source_id="UJI-p", publisher="P", title="T", locator="L",
                                   observed_period="2025", geography_id="33.24", original_unit="u",
                                   license="CC-BY-4.0")


def test_run_collector_mencatat_penolakan_sebagai_kesenjangan_tanpa_rekaman(tmp_path):
    env = make(tmp_path)
    env.site.body("/p.csv", CASES["/p.csv"][0], **{"content-type": "text/csv"})
    result = run_collector(CsvCollector(env.client))
    (item,) = result.results
    assert item.artifact.status is Status.DITOLAK and item.records == () and item.source_record is None
    manifest = result.manifest
    assert manifest["berkas"] == []
    (gap,) = manifest["kesenjangan"]
    assert gap["status"] == "ditolak" and gap["alasan"] == "data_pribadi_terdeteksi:nik"
    assert gap["jenis_data_diminta"] == "Daftar fasilitas tanpa kolom perorangan"
    assert "3324010101900001" not in json.dumps(manifest)
