"""Tes robots.txt sesuai RFC 9309 (perbaikan review KS-10)."""

from types import SimpleNamespace
from urllib import robotparser

import httpx
import pytest

from kendal.data.collectors import FetchTask, HttpClient, Status
from kendal.data.collectors.robots import RobotsParseError, parse_robots
from test_framework_support import FakeClock, Site, no_network, write_allowlist  # noqa: F401

pytestmark = pytest.mark.usefixtures("no_network")

AGENT = "SandboxKendalCollector/1.0 (+uji@example.invalid)"


def rules(text, agent=AGENT):
    return parse_robots(text, agent)


def test_wildcard_di_tengah_path():
    r = rules("User-agent: *\nDisallow: /dataset/*/history")
    assert not r.allowed("/dataset/abc/history")
    assert not r.allowed("/dataset/abc/history/2024"), "tanpa $ berarti awalan"
    assert not r.allowed("/dataset/a/b/c/history")
    assert r.allowed("/dataset/abc/data.csv")
    assert r.allowed("/dataset/history"), "* tidak menggantikan garis miring yang dibutuhkan pola"
    assert r.allowed("/lain/abc/history")


def test_urllib_robotparser_salah_pada_kasus_ini():
    parser = robotparser.RobotFileParser()
    parser.parse(["User-agent: *", "Disallow: /dataset/*/history", "Disallow: /*.pdf$"])
    parser.modified()
    assert parser.can_fetch("x", "https://h.id/dataset/abc/history") is True, "alasan penggantian"
    r = rules("User-agent: *\nDisallow: /dataset/*/history\nDisallow: /*.pdf$")
    assert not r.allowed("https://h.id/dataset/abc/history") and not r.allowed("https://h.id/a.pdf")


def test_jangkar_dolar_di_akhir_pola():
    r = rules("User-agent: *\nDisallow: /*.pdf$\nDisallow: /exact$")
    assert not r.allowed("/a/b.pdf")
    assert not r.allowed("/b.pdf")
    assert r.allowed("/a/b.pdf?unduh=1"), "query ikut dalam path yang dicocokkan"
    assert r.allowed("/a/b.pdfx") and r.allowed("/a/b.pdf/")
    assert not r.allowed("/exact") and r.allowed("/exact/") and r.allowed("/exactly")


def test_wildcard_tanpa_jangkar_dan_osm_pbf():
    r = rules("User-agent: *\nDisallow: /*.osm.pbf")
    assert not r.allowed("/asia/java.osm.pbf")
    assert not r.allowed("/asia/java.osm.pbf.md5")
    assert r.allowed("/asia/java.osm")


def test_wildcard_ganda_berurutan_dan_pola_bintang_saja():
    r = rules("User-agent: *\nDisallow: /a*b*c$\nDisallow: /z*")
    assert not r.allowed("/aXXbYYc") and not r.allowed("/abc")
    assert r.allowed("/aXXbYYcd") and r.allowed("/acb")
    assert not r.allowed("/z") and not r.allowed("/zzz")
    assert rules("User-agent: *\nDisallow: *").allowed("/robots.txt")
    assert not rules("User-agent: *\nDisallow: *").allowed("/apa-saja")


def test_allow_dan_disallow_sama_panjang_allow_menang():
    r = rules("User-agent: *\nDisallow: /a\nAllow: /a")
    assert r.allowed("/a") and r.allowed("/a/b")
    r = rules("User-agent: *\nAllow: /a\nDisallow: /a")
    assert r.allowed("/a/b"), "urutan baris tidak berpengaruh"
    r = rules("User-agent: *\nDisallow: /*/riwayat\nAllow: /x/riwayat")
    assert r.allowed("/x/riwayat"), "panjang sama (9 dan 9): Allow menang"


def test_kecocokan_terpanjang_menentukan():
    r = rules("User-agent: *\nDisallow: /a\nAllow: /a/publik\nDisallow: /a/publik/rahasia")
    assert not r.allowed("/a/lain")
    assert r.allowed("/a/publik/x")
    assert not r.allowed("/a/publik/rahasia/1")
    r = rules("User-agent: *\nAllow: /a\nDisallow: /a/privat")
    assert r.allowed("/a/x") and not r.allowed("/a/privat/x")


def test_kelompok_khusus_agen_mengalahkan_bintang():
    text = "User-agent: *\nDisallow: /\n\nuser-agent: SandboxKendalCollector\nDisallow: /privat/"
    r = rules(text)
    assert r.allowed("/publik/a") and not r.allowed("/privat/a"), "kelompok * diabaikan sepenuhnya"
    assert not rules(text, "AgenLain/2.0").allowed("/publik/a"), "agen lain jatuh ke *"


def test_agen_dicocokkan_pada_token_produk_tanpa_peka_huruf():
    for header in ("SANDBOXKENDALCOLLECTOR", "sandboxkendalcollector/9", "SandboxKendalCollector"):
        r = rules(f"User-agent: {header}\nDisallow: /x\n\nUser-agent: *\nAllow: /", AGENT)
        assert not r.allowed("/x"), header
    assert rules("User-agent: SandboxKendal\nDisallow: /x\n\nUser-agent: *\nAllow: /").allowed("/x"), \
        "bukan token yang sama"


def test_beberapa_agen_satu_kelompok_dan_penggabungan_kelompok_sama():
    text = ("User-agent: AgenA\nUser-agent: SandboxKendalCollector\nDisallow: /a\n\n"
            "User-agent: SandboxKendalCollector\nDisallow: /b\n")
    r = rules(text)
    assert not r.allowed("/a") and not r.allowed("/b") and r.allowed("/c")


def test_aturan_sebelum_user_agent_diabaikan_dan_baris_user_agent_baru_membuka_kelompok():
    r = rules("Disallow: /sebelum\nUser-agent: *\nDisallow: /a\nUser-agent: AgenLain\nDisallow: /b")
    assert r.allowed("/sebelum") and not r.allowed("/a") and r.allowed("/b")


def test_pola_peka_huruf_besar_kecil():
    r = rules("User-agent: *\nDisallow: /Privat\nDisallow: /*.PDF$")
    assert not r.allowed("/Privat/x") and r.allowed("/privat/x") and r.allowed("/PRIVAT")
    assert not r.allowed("/a.PDF") and r.allowed("/a.pdf")


def test_percent_encoding_dinormalkan():
    r = rules("User-agent: *\nDisallow: /a%20b\nDisallow: /c d")
    assert not r.allowed("/a b/x") and not r.allowed("/a%20b/x") and not r.allowed("/c%20d")


def test_disallow_kosong_komentar_dan_root():
    assert rules("User-agent: *\nDisallow:").allowed("/apa-saja")
    assert rules("User-agent: *\nDisallow: # kosong").allowed("/apa-saja")
    r = rules("# komentar\nUser-agent: * # semua\nDisallow: /x # privat\nAllow:")
    assert not r.allowed("/x/y") and r.allowed("/y")
    block_all = rules("User-agent: *\nDisallow: /")
    assert not block_all.allowed("https://h.id/data.csv") and block_all.allowed("https://h.id/robots.txt")
    assert rules("").allowed("/apa-saja") and rules("User-agent: *\nSitemap: https://h.id/s.xml").allowed("/x")


def test_crawl_delay_dari_kelompok_terpilih():
    r = rules("User-agent: *\nCrawl-delay: 10\n\nUser-agent: SandboxKendalCollector\nCrawl-delay: 3\nDisallow: /x")
    assert r.crawl_delay == 3.0
    assert rules("User-agent: *\nCrawl-delay: 10").crawl_delay == 10.0
    assert rules("User-agent: *\nCrawl-delay: abc\nCrawl-delay: 4").crawl_delay == 4.0
    assert rules("User-agent: *\nCrawl-delay: -5").crawl_delay is None
    assert rules("User-agent: AgenLain\nCrawl-delay: 9").crawl_delay is None


@pytest.mark.parametrize("body", [
    b"<!DOCTYPE html><html><body>maaf</body></html>", b"  <html><head></head></html>",
    b"User-agent: *\x00Disallow: /", b"\x00\x01\x02biner",
])
def test_gagal_urai_menimbulkan_galat(body):
    with pytest.raises(RobotsParseError):
        parse_robots(body, AGENT)


def test_bom_utf8_ditoleransi():
    assert not parse_robots(b"\xef\xbb\xbfUser-agent: *\nDisallow: /x", AGENT).allowed("/x")


# -- lewat klien ------------------------------------------------------------------------

HOST = "https://data.example.go.id"


def client_for(tmp_path, robots_body, status=200):
    clock = FakeClock()
    site = Site(clock)
    site.robots(robots_body, status=status)
    for path in ("/dataset/abc/history", "/laporan.pdf", "/dataset/abc/data.csv", "/x.csv"):
        site.body(path, b"kode,nilai\n1,10\n")
    client = HttpClient(tmp_path / "data", transport=site.transport, clock=clock.now, sleep=clock.sleep,
                        allowlist_path=write_allowlist(tmp_path / "al.json"))
    return SimpleNamespace(client=client, site=site, clock=clock)


def get(env, path):
    return env.client.get(FetchTask(url=HOST + path, group="uji"))


def test_klien_menegakkan_wildcard_dan_jangkar(tmp_path):
    env = client_for(tmp_path, "User-agent: *\nDisallow: /dataset/*/history\nDisallow: /*.pdf$\nCrawl-delay: 5")
    assert get(env, "/dataset/abc/history").status is Status.DILARANG_ROBOTS
    assert get(env, "/laporan.pdf").status is Status.DILARANG_ROBOTS
    assert get(env, "/dataset/abc/data.csv").status is Status.DIAMBIL
    assert [p for p in env.site.paths() if p != "/robots.txt"] == ["/dataset/abc/data.csv"]
    assert get(env, "/x.csv").delay_used == 5.0


def test_klien_menganggap_robots_html_sebagai_dilarang(tmp_path):
    env = client_for(tmp_path, "<!DOCTYPE html><html><body>Halaman galat</body></html>")
    artifact = get(env, "/x.csv")
    assert artifact.status is Status.DILARANG_ROBOTS and artifact.detail == "robots_tidak_dapat_diurai"
    assert env.site.data_requests() == []


def test_klien_robots_biner_dilarang(tmp_path):
    clock = FakeClock()
    site = Site(clock)
    site.route("/robots.txt", lambda r: httpx.Response(200, content=b"User-agent: *\x00\xff"))
    site.body("/x.csv", b"a\n1\n")
    client = HttpClient(tmp_path / "data", transport=site.transport, clock=clock.now, sleep=clock.sleep,
                        allowlist_path=write_allowlist(tmp_path / "al.json"))
    assert client.get(FetchTask(url=HOST + "/x.csv", group="uji")).status is Status.DILARANG_ROBOTS
    assert site.data_requests() == []
