from email.utils import formatdate
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from kendal.data.collectors import (
    FetchTask, HttpClient, Status, derive_filename, resolve_data_dir, safe_filename,
)
from kendal.data.collectors.base import DEFAULT_DATA_DIR
from test_framework_support import (
    START, EndlessStream, FailingStream, FakeClock, Site, files_under, no_network,  # noqa: F401
    read_log, write_allowlist,
)

pytestmark = pytest.mark.usefixtures("no_network")

HOST = "https://data.example.go.id"
CSV = b"kode,nilai\n1,10\n2,20\n"


def task(path, **kwargs):
    return FetchTask(url=HOST + path, group="uji", **kwargs)


@pytest.fixture
def env(tmp_path):
    clock = FakeClock()
    site = Site(clock)
    data = tmp_path / "data"
    allow = write_allowlist(tmp_path / "allowlist.json")

    def make(**kwargs):
        return HttpClient(data, transport=site.transport, clock=clock.now, sleep=clock.sleep,
                          allowlist_path=allow, **kwargs)

    return SimpleNamespace(clock=clock, site=site, data=data, make=make, client=make())


def day(clock):
    from kendal.data.collectors.base import utc_iso
    return utc_iso(clock.now())[:10]


# -- robots -----------------------------------------------------------------------------


def test_robots_melarang_semua_tidak_ada_permintaan_data(env):
    env.site.robots("User-agent: *\nDisallow: /")
    env.site.body("/data.csv", CSV)
    artifact = env.client.get(task("/data.csv"))
    assert artifact.status is Status.DILARANG_ROBOTS
    assert artifact.detail == "robots_disallow" and artifact.robots == "dilarang"
    assert env.site.paths() == ["/robots.txt"]
    assert not (env.data / "mentah").exists()
    line = read_log(env.data)[-1]
    assert line["url"] == HOST + "/data.csv" and line["status"] is None
    assert line["robots"] == "dilarang" and line["hasil"] == "dilarang_robots"


def test_disallow_api_dihormati_tetapi_halaman_dataset_boleh(env):
    env.site.robots("User-agent: *\nDisallow: /api/\nCrawl-delay: 10")
    env.site.body("/api/v1/dataset.json", b"{}")
    env.site.body("/dataset/fasilitas.csv", CSV)
    blocked = env.client.get(task("/api/v1/dataset.json"))
    allowed = env.client.get(task("/dataset/fasilitas.csv"))
    assert blocked.status is Status.DILARANG_ROBOTS
    assert allowed.status is Status.DIAMBIL
    assert "/api/v1/dataset.json" not in env.site.paths()


def test_robots_untuk_agen_kita_secara_khusus(env):
    env.site.robots("User-agent: SandboxKendalCollector\nDisallow: /privat/\n\nUser-agent: *\nDisallow:")
    env.site.body("/privat/a.csv", CSV)
    env.site.body("/publik/a.csv", CSV)
    assert env.client.get(task("/privat/a.csv")).status is Status.DILARANG_ROBOTS
    assert env.client.get(task("/publik/a.csv")).status is Status.DIAMBIL


def test_crawl_delay_lebih_besar_dari_bawaan_dipakai(env):
    env.site.robots("User-agent: *\nCrawl-delay: 10")
    env.site.body("/a.csv", CSV)
    env.site.body("/b.csv", CSV + b"3,30\n")
    first, second = env.client.get(task("/a.csv")), env.client.get(task("/b.csv"))
    assert first.delay_used == second.delay_used == 10.0
    stamps = [r[3] for r in env.site.requests]
    assert stamps[1] - stamps[0] >= 10 and stamps[2] - stamps[1] >= 10
    assert 10.0 in env.clock.sleeps
    data_lines = [l for l in read_log(env.data) if l["hasil"] == "diambil"]
    assert [l["jeda_detik"] for l in data_lines] == [10.0, 10.0]


def test_crawl_delay_lebih_kecil_tidak_menurunkan_jeda_bawaan(env):
    env.site.robots("User-agent: *\nCrawl-delay: 1")
    env.site.body("/a.csv", CSV)
    assert env.client.get(task("/a.csv")).delay_used == 2.0


def test_jeda_bawaan_dua_detik_antarpermintaan(env):
    env.site.body("/a.csv", CSV)
    env.site.body("/b.csv", CSV + b"3,30\n")
    env.client.get(task("/a.csv"))
    env.client.get(task("/b.csv"))
    stamps = [r[3] for r in env.site.requests]
    assert [round(b - a, 6) for a, b in zip(stamps, stamps[1:])] == [2.0, 2.0]


def test_robots_404_diizinkan(env):
    env.site.body("/a.csv", CSV)
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.DIAMBIL and artifact.robots == "robots_tidak_ada"


def test_robots_5xx_dilarang_sementara_lalu_pulih(env):
    env.site.robots("gangguan", status=503)
    env.site.body("/a.csv", CSV)
    blocked = env.client.get(task("/a.csv"))
    assert blocked.status is Status.DILARANG_ROBOTS
    assert blocked.detail == "robots_503_sementara" and blocked.robots == "ditunda_sementara"
    assert env.site.paths() == ["/robots.txt"]
    env.client.get(task("/a.csv"))
    assert env.site.paths() == ["/robots.txt"], "robots tidak diambil ulang di dalam jendela tunggu"
    env.site.robots("User-agent: *\nDisallow:")
    env.clock.advance(301)
    assert env.client.get(task("/a.csv")).status is Status.DIAMBIL


def test_robots_tidak_dapat_diambil_karena_jaringan_dilarang_sementara(env):
    def boom(request):
        raise httpx.ConnectError("tidak tersambung")

    env.site.route("/robots.txt", boom)
    env.site.body("/a.csv", CSV)
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.DILARANG_ROBOTS
    assert artifact.detail.startswith("robots_tidak_dapat_diambil")
    assert env.site.data_requests() == []


def test_robots_403_dilarang(env):
    env.site.robots("", status=403)
    env.site.body("/a.csv", CSV)
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.DILARANG_ROBOTS and artifact.detail == "robots_403_ditolak"
    assert env.site.data_requests() == []


def test_pengalihan_ke_host_lain_memeriksa_robots_host_itu(env):
    env.site.route("/pindah.csv", lambda r: httpx.Response(302, headers={"location": "https://lain.example.org/x.csv"}))
    seen = []

    def other(request):
        seen.append(request.url.path)
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /x.csv")
        return httpx.Response(200, content=CSV)

    class Router(Site):
        def __call__(self, request):
            if request.url.host == "lain.example.org":
                return other(request)
            return super().__call__(request)

    router = Router(env.clock)
    router.routes = env.site.routes
    both = write_allowlist(env.data.parent / "dua.json", ("data.example.go.id", "lain.example.org"))
    client = HttpClient(env.data, transport=router.transport, clock=env.clock.now, sleep=env.clock.sleep,
                        allowlist_path=both)
    artifact = client.get(task("/pindah.csv"))
    assert artifact.status is Status.DILARANG_ROBOTS
    assert seen == ["/robots.txt"]


# -- backoff ----------------------------------------------------------------------------


def sequence(*responses):
    items = list(responses)

    def handler(request):
        return items.pop(0)() if len(items) > 1 else items[0]()

    return handler


def test_429_menghormati_retry_after_lalu_berhasil(env):
    env.site.route("/a.csv", sequence(
        lambda: httpx.Response(429, headers={"retry-after": "7"}),
        lambda: httpx.Response(200, content=CSV)))
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.DIAMBIL
    assert 7.0 in env.clock.sleeps
    stamps = [r[3] for r in env.site.data_requests()]
    assert stamps[1] - stamps[0] >= 7
    hasil = [l["hasil"] for l in read_log(env.data) if l["url"].endswith("/a.csv")]
    assert hasil == ["backoff", "diambil"]


def test_retry_after_tanggal_http(env):
    when = formatdate(env.clock.now() + 30, usegmt=True)
    env.site.route("/a.csv", sequence(
        lambda: httpx.Response(503, headers={"retry-after": when}),
        lambda: httpx.Response(200, content=CSV)))
    assert env.client.get(task("/a.csv")).status is Status.DIAMBIL
    stamps = [r[3] for r in env.site.data_requests()]
    assert stamps == [START + 2.0, START + 30.0], "ditunggu sampai tanggal Retry-After"


def test_503_tanpa_retry_after_backoff_bertahap(env):
    env.site.route("/a.csv", sequence(
        lambda: httpx.Response(503), lambda: httpx.Response(503), lambda: httpx.Response(200, content=CSV)))
    assert env.client.get(task("/a.csv")).status is Status.DIAMBIL
    waits = [s for s in env.clock.sleeps if s >= 5]
    assert waits == [5.0, 10.0]


def test_backoff_menyerah_setelah_percobaan_habis(env):
    env.site.route("/a.csv", lambda r: httpx.Response(429))
    client = env.make(max_retries=2)
    artifact = client.get(task("/a.csv"))
    assert artifact.status is Status.GAGAL
    assert artifact.detail == "http_429_setelah_3_percobaan" and artifact.http_status == 429
    assert len(env.site.data_requests()) == 3


def test_retry_after_terlalu_besar_tidak_ditunggu(env):
    env.site.route("/a.csv", lambda r: httpx.Response(503, headers={"retry-after": "86400"}))
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.GAGAL and "retry_after_melebihi_batas" in artifact.detail
    assert len(env.site.data_requests()) == 1
    assert max(env.clock.sleeps, default=0) < 300


# -- idempotensi ------------------------------------------------------------------------


def fingerprint(path):
    stat = path.stat()
    return stat.st_mtime_ns, stat.st_size


def test_penyimpanan_tata_letak_hash_dan_sidecar(env):
    env.site.body("/dataset/fasilitas.csv", CSV, etag='"v1"', **{"content-type": "text/csv"})
    artifact = env.client.get(task("/dataset/fasilitas.csv", filename="fasilitas.csv"))
    expected = env.data / "mentah" / "uji" / day(env.clock) / "fasilitas.csv"
    assert Path(artifact.path) == expected and expected.read_bytes() == CSV
    assert artifact.sha256 == sha256(CSV).hexdigest() and artifact.size_bytes == len(CSV)
    assert artifact.etag == '"v1"' and artifact.content_type == "text/csv"
    assert artifact.http_status == 200 and artifact.accessed_at.endswith("Z")
    meta = expected.with_name("fasilitas.csv.meta.json")
    assert '"etag": "\\"v1\\""' in meta.read_text(encoding="utf-8")
    assert sorted(p.name for p in expected.parent.iterdir()) == ["fasilitas.csv", "fasilitas.csv.meta.json"]


def test_etag_dan_304_tidak_berubah_tanpa_menulis_ulang(env):
    def handler(request):
        if request.headers.get("if-none-match") == '"v1"':
            return httpx.Response(304)
        return httpx.Response(200, content=CSV, headers={"etag": '"v1"', "last-modified": "Mon, 01 Jan 2026 00:00:00 GMT"})

    env.site.route("/a.csv", handler)
    first = env.client.get(task("/a.csv"))
    raw = Path(first.path)
    before = fingerprint(raw)
    files = files_under(env.data / "mentah")
    env.clock.advance(86400 * 3)
    second = env.client.get(task("/a.csv"))
    assert second.status is Status.TIDAK_BERUBAH and second.http_status == 304
    assert second.path == first.path and second.sha256 == first.sha256
    assert fingerprint(raw) == before and files_under(env.data / "mentah") == files
    sent = env.site.data_requests()[-1][2]
    assert sent["if-none-match"] == '"v1"'
    assert sent["if-modified-since"] == "Mon, 01 Jan 2026 00:00:00 GMT"


def test_etag_sama_pada_respons_200_tidak_diunduh_ulang(env):
    env.site.body("/a.csv", CSV, etag='"v1"')
    first = env.client.get(task("/a.csv"))
    before = fingerprint(Path(first.path))
    env.clock.advance(86400)
    second = env.client.get(task("/a.csv"))
    assert second.status is Status.TIDAK_BERUBAH and second.detail == "etag_sama"
    assert fingerprint(Path(first.path)) == before
    assert len(list((env.data / "mentah" / "uji").iterdir())) == 1


def test_isi_sama_tanpa_etag_tidak_menulis_ulang_dan_tidak_meninggalkan_sisa(env):
    env.site.body("/a.csv", CSV)
    first = env.client.get(task("/a.csv"))
    files = files_under(env.data / "mentah")
    env.clock.advance(86400)
    second = env.client.get(task("/a.csv"))
    assert second.status is Status.TIDAK_BERUBAH and second.detail == "isi_sama"
    assert second.path == first.path
    assert files_under(env.data / "mentah") == files
    assert len(list((env.data / "mentah" / "uji").iterdir())) == 1


def test_isi_berubah_menghasilkan_berkas_baru_hari_baru(env):
    env.site.body("/a.csv", CSV, etag='"v1"')
    first = env.client.get(task("/a.csv"))
    env.site.body("/a.csv", CSV + b"3,30\n", etag='"v2"')
    env.clock.advance(86400)
    second = env.client.get(task("/a.csv"))
    assert second.status is Status.DIAMBIL and second.sha256 != first.sha256
    assert Path(first.path).read_bytes() == CSV, "berkas lama tidak ditimpa"
    assert Path(second.path).parent != Path(first.path).parent
    assert Path(second.path).read_bytes() == CSV + b"3,30\n"


def test_isi_berubah_pada_hari_sama_mencatat_hash_yang_digantikan(env):
    env.site.body("/a.csv", CSV)
    first = env.client.get(task("/a.csv"))
    env.site.body("/a.csv", CSV + b"3,30\n")
    second = env.client.get(task("/a.csv"))
    assert second.status is Status.DIAMBIL and second.path == first.path
    meta = Path(second.path).with_name("a.csv.meta.json").read_text(encoding="utf-8")
    assert first.sha256 in meta and second.sha256 in meta


def test_url_berbeda_tidak_memakai_validator_berkas_lain(env):
    env.site.body("/a.csv", CSV, etag='"v1"')
    env.client.get(task("/a.csv", filename="x.csv"))
    env.site.body("/b.csv", CSV + b"9\n", etag='"v9"')
    other = env.client.get(task("/b.csv", filename="x.csv"))
    assert other.status is Status.GAGAL and other.detail == "nama_berkas_bentrok"
    assert "if-none-match" not in env.site.data_requests()[-1][2]


# -- akun, login, galat -----------------------------------------------------------------


@pytest.mark.parametrize("code", [401, 403])
def test_401_403_perlu_akun_tanpa_percobaan_alternatif(env, code):
    env.site.route("/a.csv", lambda r: httpx.Response(code, text="dilarang"))
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.PERLU_AKUN and artifact.detail == f"http_{code}"
    assert len(env.site.data_requests()) == 1
    assert not (env.data / "mentah").exists()
    agents = {r[2]["user-agent"] for r in env.site.requests}
    assert agents == {"SandboxKendalCollector/1.0 (+uji@example.invalid)"}


def test_pengalihan_ke_halaman_login_perlu_akun_tanpa_membuka_halaman_login(env):
    env.site.route("/a.csv", lambda r: httpx.Response(302, headers={"location": "/login?next=/a.csv"}))
    env.site.body("/login", b"<html><input type='password'></html>")
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.PERLU_AKUN and artifact.detail == "dialihkan_ke_halaman_login"
    assert "/login" not in env.site.paths()


def test_halaman_login_200_terdeteksi_dan_tidak_disimpan(env):
    page = b"<html><form><input type=\"text\" name=u><input TYPE='password' name=p></form></html>"
    env.site.body("/dataset/a", page, **{"content-type": "text/html; charset=utf-8"})
    artifact = env.client.get(task("/dataset/a"))
    assert artifact.status is Status.PERLU_AKUN and artifact.detail == "halaman_login_terdeteksi"
    assert artifact.path is None
    assert files_under(env.data / "mentah") == []
    assert len(env.site.data_requests()) == 1


def test_captcha_perlu_akun(env):
    page = b"<html><div class='g-recaptcha' data-sitekey='k'></div></html>"
    env.site.body("/dataset/a", page, **{"content-type": "text/html"})
    artifact = env.client.get(task("/dataset/a"))
    assert artifact.status is Status.PERLU_AKUN and artifact.detail == "captcha_terdeteksi"
    assert files_under(env.data / "mentah") == []


def test_halaman_html_biasa_tersimpan(env):
    env.site.body("/dataset/a", b"<html><h1>Dataset</h1></html>", **{"content-type": "text/html"})
    assert env.client.get(task("/dataset/a")).status is Status.DIAMBIL


def test_404_gagal_tanpa_berkas(env):
    artifact = env.client.get(task("/tidak-ada.csv"))
    assert artifact.status is Status.GAGAL and artifact.detail == "http_404"
    assert not (env.data / "mentah").exists()


def test_respons_terpotong_di_tengah_aliran(env):
    env.site.route("/a.csv", lambda r: httpx.Response(200, stream=FailingStream()))
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.GAGAL and artifact.detail == "respons_terpotong"
    assert files_under(env.data / "mentah") == []


def test_respons_lebih_pendek_dari_content_length(env):
    env.site.route("/a.csv", lambda r: httpx.Response(200, content=b"pendek", headers={"content-length": "500"}))
    artifact = env.client.get(task("/a.csv"))
    assert artifact.status is Status.GAGAL and artifact.detail == "respons_terpotong"
    assert files_under(env.data / "mentah") == []


def test_kesalahan_jaringan_dan_timeout_menjadi_gagal(env):
    env.site.route("/a.csv", lambda r: (_ for _ in ()).throw(httpx.ConnectTimeout("lambat")))
    env.site.route("/b.csv", lambda r: (_ for _ in ()).throw(httpx.ConnectError("putus")))
    assert env.client.get(task("/a.csv")).detail == "timeout"
    assert env.client.get(task("/b.csv")).detail == "kesalahan_jaringan:ConnectError"


def test_batas_ukuran_dari_content_length(env):
    env.site.body("/besar.bin", b"x" * 2048)
    client = env.make(max_bytes=1024)
    artifact = client.get(task("/besar.bin"))
    assert artifact.status is Status.GAGAL and artifact.detail == "ukuran_melebihi_batas"
    assert files_under(env.data / "mentah") == []


def test_batas_ukuran_saat_streaming_tanpa_content_length(env):
    env.site.route("/besar.bin", lambda r: httpx.Response(200, stream=EndlessStream()))
    client = env.make(max_bytes=10 * 1024)
    artifact = client.get(task("/besar.bin"))
    assert artifact.status is Status.GAGAL and artifact.detail == "ukuran_melebihi_batas"
    assert files_under(env.data / "mentah") == []


def test_ukuran_tepat_di_batas_diterima(env):
    env.site.body("/pas.bin", b"x" * 1024)
    assert env.make(max_bytes=1024).get(task("/pas.bin")).status is Status.DIAMBIL


def test_pengalihan_berantai_terlalu_banyak(env):
    env.site.route("/a", lambda r: httpx.Response(302, headers={"location": "/a"}))
    artifact = env.client.get(task("/a"))
    assert artifact.status is Status.GAGAL and artifact.detail == "terlalu_banyak_pengalihan"


def test_pengalihan_sah_diikuti(env):
    env.site.route("/lama.csv", lambda r: httpx.Response(301, headers={"location": "/baru.csv"}))
    env.site.body("/baru.csv", CSV)
    artifact = env.client.get(task("/lama.csv", filename="data.csv"))
    assert artifact.status is Status.DIAMBIL and artifact.final_url == HOST + "/baru.csv"
    assert artifact.url == HOST + "/lama.csv"


# -- identitas dan kredensial -----------------------------------------------------------


def test_identitas_generik_tanpa_kredensial_dan_cookie_dibuang(env):
    env.site.route("/a.csv", lambda r: httpx.Response(200, content=CSV, headers={"set-cookie": "sesi=rahasia"}))
    env.site.body("/b.csv", CSV + b"3,30\n")
    env.client.get(task("/a.csv"))
    env.client.get(task("/b.csv"))
    for _, _, headers, _ in env.site.requests:
        assert headers["user-agent"] == "SandboxKendalCollector/1.0 (+uji@example.invalid)"
        assert not {"authorization", "cookie", "proxy-authorization"} & headers.keys()


def test_url_berisi_kredensial_ditolak_tanpa_permintaan(env):
    artifact = env.client.get(FetchTask(url="https://pengguna:sandi@data.example.go.id/a.csv", group="uji"))
    assert artifact.status is Status.GAGAL and artifact.detail == "url_berisi_kredensial"
    assert env.site.requests == []
    assert "sandi" not in "".join(str(l) for l in read_log(env.data))


@pytest.mark.parametrize("url", ["ftp://data.example.go.id/a.csv", "file:///etc/passwd", "https:///a.csv"])
def test_skema_dan_host_tidak_sah_ditolak(env, url):
    artifact = env.client.get(FetchTask(url=url, group="uji"))
    assert artifact.status is Status.GAGAL and env.site.requests == []


def test_nama_kelompok_tidak_sah_ditolak(env):
    with pytest.raises(ValueError):
        env.client.get(FetchTask(url=HOST + "/a.csv", group="../luar"))


def test_nama_berkas_aman_dan_unik_per_query():
    assert derive_filename("https://x.id/a/b/data.csv") == "data.csv"
    assert derive_filename("https://x.id/") == "index.html"
    one, two = derive_filename("https://x.id/q.csv?th=2024"), derive_filename("https://x.id/q.csv?th=2025")
    assert one != two and one.endswith(".csv")
    cleaned = safe_filename("../../CON.meta.json")
    assert cleaned == "_CON.meta.json.dat"
    assert safe_filename("a b/c\\d?.csv") == "a_b_c_d_.csv"
    assert len(safe_filename("x" * 300 + ".csv")) <= 120


def test_nama_berkas_dari_tugas_dibersihkan_klien(env):
    env.site.body("/a.csv", CSV)
    artifact = env.client.get(task("/a.csv", filename="../../luar.csv"))
    assert Path(artifact.path).parent == env.data / "mentah" / "uji" / day(env.clock)
    assert Path(artifact.path).name == "luar.csv"


# -- log --------------------------------------------------------------------------------


def test_log_jsonl_memuat_url_waktu_status_robots_dan_jeda(env):
    env.site.robots("User-agent: *\nDisallow: /api/\nCrawl-delay: 3")
    env.site.body("/a.csv", CSV)
    env.client.get(task("/a.csv"))
    env.client.get(task("/api/x"))
    lines = read_log(env.data)
    assert (env.data / "log" / f"permintaan-{day(env.clock)}.jsonl").is_file()
    assert all({"url", "waktu_utc", "status", "robots", "jeda_detik", "menunggu_detik", "domain"} <= l.keys()
               for l in lines)
    robots_line, data_line, blocked = lines
    assert robots_line["url"] == HOST + "/robots.txt" and robots_line["robots"] == "tidak_berlaku"
    assert robots_line["status"] == 200
    assert data_line["url"] == HOST + "/a.csv" and data_line["status"] == 200
    assert data_line["robots"] == "diizinkan" and data_line["jeda_detik"] == 3.0
    assert data_line["waktu_utc"].startswith(day(env.clock)) and data_line["waktu_utc"].endswith("Z")
    assert data_line["menunggu_detik"] == 3.0
    assert blocked["status"] is None and blocked["robots"] == "dilarang"


# -- direktori data ---------------------------------------------------------------------


def test_sandbox_data_dir_bawaan_dan_override(monkeypatch, tmp_path):
    monkeypatch.delenv("SANDBOX_DATA_DIR", raising=False)
    assert resolve_data_dir() == DEFAULT_DATA_DIR == Path(r"E:\sandbox-kendal\data-kendal")
    monkeypatch.setenv("SANDBOX_DATA_DIR", str(tmp_path / "dari-env"))
    assert resolve_data_dir() == tmp_path / "dari-env"
    assert resolve_data_dir(tmp_path / "eksplisit") == tmp_path / "eksplisit"


def test_klien_memakai_variabel_lingkungan_untuk_penyimpanan_dan_log(monkeypatch, tmp_path):
    clock, site = FakeClock(), None
    site = Site(clock)
    site.body("/a.csv", CSV)
    monkeypatch.setenv("SANDBOX_DATA_DIR", str(tmp_path / "dari-env"))
    allow = write_allowlist(tmp_path / "allowlist.json")
    with HttpClient(transport=site.transport, clock=clock.now, sleep=clock.sleep,
                    allowlist_path=allow) as client:
        artifact = client.get(task("/a.csv"))
    assert Path(artifact.path).is_relative_to(tmp_path / "dari-env" / "mentah")
    assert (tmp_path / "dari-env" / "log").is_dir()
    assert (tmp_path / "dari-env" / ".kunci" / "data.example.go.id.lock").is_file()


def test_penjaga_menggagalkan_socket_sungguhan():
    import socket

    with pytest.raises(AssertionError):
        socket.socket().connect(("203.0.113.1", 80))
    with pytest.raises(AssertionError):
        socket.getaddrinfo("example.com", 80)
