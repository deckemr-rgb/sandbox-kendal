import json
from types import SimpleNamespace

import httpx
import pytest

from kendal.data.collectors import (
    Allowlist, FetchTask, HttpClient, RawArtifact, Status, TaskResult, build_manifest,
)
from kendal.data.collectors.http import DEFAULT_ALLOWLIST
from test_framework_support import (
    TEST_CONTACT, FakeClock, Site, no_network, read_log, write_allowlist,  # noqa: F401
)

pytestmark = pytest.mark.usefixtures("no_network")

HOST = "data.example.go.id"
CSV = b"kode,nilai\n1,10\n"


def make(tmp_path, allowlist, *, injected=True):
    clock = FakeClock()
    site = Site(clock)
    site.body("/a.csv", CSV)
    kwargs = {"transport": site.transport} if injected else {}
    client = HttpClient(tmp_path / "data", clock=clock.now, sleep=clock.sleep,
                        allowlist_path=allowlist, **kwargs)
    return SimpleNamespace(clock=clock, site=site, client=client, data=tmp_path / "data")


def task(url):
    return FetchTask(url=url, group="uji")


def test_host_tidak_terdaftar_ditolak_tanpa_permintaan_jaringan(tmp_path):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json"))
    artifact = env.client.get(task("https://lain.example.org/a.csv"))
    assert artifact.status is Status.DOMAIN_TIDAK_DIIZINKAN
    assert artifact.detail == "domain_tidak_terdaftar" and artifact.path is None
    assert env.site.requests == [], "tidak ada robots.txt maupun data yang diminta"
    (line,) = read_log(env.data)
    assert line["url"] == "https://lain.example.org/a.csv" and line["status"] is None
    assert line["hasil"] == "domain_tidak_diizinkan" and line["robots"] == "tidak_diperiksa"
    assert line["proposed_mode"] is None and line["waktu_utc"].endswith("Z")


def test_host_terdaftar_diambil_dan_pencocokan_tidak_peka_huruf(tmp_path):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json"))
    assert env.client.get(task(f"https://{HOST.upper()}/a.csv")).status is Status.DIAMBIL


@pytest.mark.parametrize("sub,include,diizinkan", [
    ("sub." + HOST, True, True), ("a.b." + HOST, True, True), (HOST, True, True),
    ("sub." + HOST, False, False), ("evil" + HOST, True, False),
    ("example.go.id", True, False), (HOST + ".evil.org", True, False),
])
def test_subdomain_mengikuti_include_subdomains(tmp_path, sub, include, diizinkan):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json", include_subdomains=include))
    artifact = env.client.get(task(f"https://{sub}/a.csv"))
    if diizinkan:
        assert artifact.status is Status.DIAMBIL
    else:
        assert artifact.status is Status.DOMAIN_TIDAK_DIIZINKAN and env.site.requests == []


@pytest.mark.parametrize("mode", [
    "ditahan_tos_belum_dibaca", "perlu_keputusan_pemilik", "referensi_saja", "tidak_dikenal", None,
])
def test_domain_ditahan_dicatat_dengan_proposed_mode(tmp_path, mode):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json", mode=mode))
    artifact = env.client.get(task(f"https://{HOST}/a.csv"))
    assert artifact.status is Status.DOMAIN_DITAHAN
    assert artifact.detail == f"domain_ditahan:{mode}"
    assert env.site.requests == []
    (line,) = read_log(env.data)
    assert line["hasil"] == "domain_ditahan" and line["proposed_mode"] == mode


@pytest.mark.parametrize("mode", ["boleh_ambil", "boleh_ambil_setelah_persetujuan"])
def test_mode_boleh_ambil_diizinkan(tmp_path, mode):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json", mode=mode))
    assert env.client.get(task(f"https://{HOST}/a.csv")).status is Status.DIAMBIL


def test_pengalihan_ke_host_tidak_terdaftar_diperiksa_ulang(tmp_path):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json"))
    env.site.route("/pindah.csv", lambda r: httpx.Response(302, headers={"location": "https://lain.example.org/x.csv"}))
    artifact = env.client.get(task(f"https://{HOST}/pindah.csv"))
    assert artifact.status is Status.DOMAIN_TIDAK_DIIZINKAN
    assert artifact.final_url == "https://lain.example.org/x.csv"
    assert {r[0] for r in env.site.requests} == {HOST}, "host tujuan tidak pernah dihubungi"
    last = read_log(env.data)[-1]
    assert last["url"] == "https://lain.example.org/x.csv" and last["hasil"] == "domain_tidak_diizinkan"


def test_pengalihan_ke_host_ditahan_ditolak_dengan_mode(tmp_path):
    allow = write_allowlist(tmp_path / "al.json", extra=[
        {"host": "tahan.example.org", "include_subdomains": False, "proposed_mode": "referensi_saja"}])
    env = make(tmp_path, allow)
    env.site.route("/pindah.csv", lambda r: httpx.Response(301, headers={"location": "https://tahan.example.org/x"}))
    artifact = env.client.get(task(f"https://{HOST}/pindah.csv"))
    assert artifact.status is Status.DOMAIN_DITAHAN
    assert read_log(env.data)[-1]["proposed_mode"] == "referensi_saja"
    assert {r[0] for r in env.site.requests} == {HOST}


def test_pengalihan_ke_host_terdaftar_tetap_diikuti(tmp_path):
    allow = write_allowlist(tmp_path / "al.json", ("data.example.go.id", "lain.example.org"))
    env = make(tmp_path, allow)
    env.site.route("/pindah.csv", lambda r: httpx.Response(302, headers={"location": "https://lain.example.org/a.csv"}))
    assert env.client.get(task(f"https://{HOST}/pindah.csv")).status is Status.DIAMBIL


def test_pengalihan_robots_txt_ke_host_tidak_terdaftar_ditolak(tmp_path):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json"))
    env.site.route("/robots.txt", lambda r: httpx.Response(301, headers={"location": "https://lain.example.org/robots.txt"}))
    artifact = env.client.get(task(f"https://{HOST}/a.csv"))
    assert artifact.status is Status.DILARANG_ROBOTS
    assert artifact.detail == "robots_pengalihan_host_tidak_diizinkan"
    assert {r[0] for r in env.site.requests} == {HOST} and env.site.data_requests() == []


def test_draf_belum_disetujui_menolak_pengambilan_langsung(tmp_path):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json", approved_by=None), injected=False)
    artifact = env.client.get(task(f"https://{HOST}/a.csv"))
    assert artifact.status is Status.ALLOWLIST_BELUM_DISETUJUI
    assert artifact.path is None
    (line,) = read_log(env.data)
    assert line["hasil"] == "allowlist_belum_disetujui" and line["status"] is None
    assert not (env.data / "mentah").exists()


def test_allowlist_repo_bawaan_dimuat_relatif_ke_akar_repo_bukan_cwd(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert DEFAULT_ALLOWLIST.is_file() and DEFAULT_ALLOWLIST.parts[-4:] == (
        "contracts", "kendal", "sumber", "allowlist.json")
    client = HttpClient(tmp_path / "data")
    assert client.allowlist.error is None and client.allowlist.project == "SandboxKendalCollector/1.0"
    artifact = client.get(task("https://www.bps.go.id/id/statistics-table"))
    # Gerbang pengambilan langsung pada repo: tertutup oleh persetujuan yang belum ada atau kontak yang belum ditetapkan.
    assert artifact.status in (Status.ALLOWLIST_BELUM_DISETUJUI, Status.KONTAK_BELUM_DITETAPKAN), "repo + pengambilan langsung"
    assert artifact.robots == "tidak_diperiksa", "ditolak sebelum permintaan jaringan apa pun"
    client.close()


def test_kontak_null_menolak_pengambilan_langsung(tmp_path):
    allow = write_allowlist(tmp_path / "al.json", approved_by="pemilik-uji", contact=None)
    env = make(tmp_path, allow, injected=False)
    artifact = env.client.get(task(f"https://{HOST}/a.csv"))
    assert artifact.status is Status.KONTAK_BELUM_DITETAPKAN
    assert read_log(env.data)[-1]["hasil"] == "kontak_belum_ditetapkan"
    assert env.client.user_agent == "SandboxKendalCollector/1.0"


def test_kontak_kosong_dianggap_tidak_sah(tmp_path):
    env = make(tmp_path, write_allowlist(tmp_path / "al.json", contact="  "))
    assert env.client.allowlist.error is not None
    assert env.client.get(task(f"https://{HOST}/a.csv")).status is Status.DOMAIN_TIDAK_DIIZINKAN


def _write(path, text):
    path.write_text(text, encoding="utf-8")
    return path


@pytest.mark.parametrize("builder", [
    lambda p: p / "tidak-ada.json",
    lambda p: _write(p / "rusak.json", "{ bukan json"),
    lambda p: _write(p / "daftar.json", "[]"),
    lambda p: _write(p / "tanpa-domains.json", json.dumps({"user_agent": {"project": "X/1"}})),
    lambda p: _write(p / "tanpa-ua.json", json.dumps({"domains": []})),
    lambda p: _write(p / "domains-bukan-daftar.json", json.dumps(
        {"user_agent": {"project": "X/1"}, "domains": "data.example.go.id"})),
    lambda p: _write(p / "host-bukan-teks.json", json.dumps(
        {"user_agent": {"project": "X/1"}, "domains": [{"host": 5}]})),
    lambda p: _write(p / "kosong.json", ""),
])
def test_allowlist_rusak_menolak_semua_gagal_tertutup(tmp_path, builder):
    path = builder(tmp_path)
    env = make(tmp_path, path)
    artifact = env.client.get(task(f"https://{HOST}/a.csv"))
    assert artifact.status is Status.DOMAIN_TIDAK_DIIZINKAN
    assert artifact.detail.startswith("allowlist_tidak_terbaca")
    assert env.site.requests == []
    direct = make(tmp_path / "langsung", path, injected=False)
    assert direct.client.get(task(f"https://{HOST}/a.csv")).status is Status.DOMAIN_TIDAK_DIIZINKAN


def test_disetujui_dan_kontak_ada_lulus_dengan_user_agent_berformat(tmp_path):
    allow = write_allowlist(tmp_path / "al.json", approved_by="pemilik-uji")
    env = make(tmp_path, allow)
    artifact = env.client.get(task(f"https://{HOST}/a.csv"))
    assert artifact.status is Status.DIAMBIL
    assert {r[2]["user-agent"] for r in env.site.requests} == {
        f"SandboxKendalCollector/1.0 (+{TEST_CONTACT})"}
    assert env.client.preflight() is None
    direct = make(tmp_path / "langsung", allow, injected=False)
    assert direct.client.preflight() is None, "gerbang persetujuan dan kontak terbuka"
    assert direct.client.user_agent == f"SandboxKendalCollector/1.0 (+{TEST_CONTACT})"


def test_nama_proyek_dan_kontak_diambil_dari_allowlist(tmp_path):
    allow = write_allowlist(tmp_path / "al.json", project="ProyekUji/9.9", approved_by="pemilik-uji")
    env = make(tmp_path, allow)
    env.site.robots("User-agent: ProyekUji\nDisallow: /a.csv")
    assert env.client.get(task(f"https://{HOST}/a.csv")).status is Status.DILARANG_ROBOTS
    assert env.site.requests[0][2]["user-agent"] == f"ProyekUji/9.9 (+{TEST_CONTACT})"


def test_kelas_allowlist_pencocokan_langsung(tmp_path):
    al = Allowlist.load(write_allowlist(tmp_path / "al.json", ("a.example", "b.example"), include_subdomains=True))
    assert al.match("X.A.example")["host"] == "a.example"
    assert al.match("a.example.")["host"] == "a.example"
    assert al.match("example") is None and al.match(None) is None and al.match("") is None
    assert al.approved_by is None and al.contact == TEST_CONTACT


def test_status_baru_menjadi_kesenjangan_di_manifes():
    results = []
    for status in (Status.DOMAIN_TIDAK_DIIZINKAN, Status.DOMAIN_DITAHAN,
                   Status.ALLOWLIST_BELUM_DISETUJUI, Status.KONTAK_BELUM_DITETAPKAN):
        t = FetchTask(url=f"https://x.id/{status.value}", group="uji", requested_data="data uji")
        results.append(TaskResult(t, RawArtifact(t.task_id, t.url, "uji", status, "2026-12-11T10:00:00Z",
                                                 detail="alasan")))
    manifest = build_manifest("uji", results)
    assert {g["status"] for g in manifest["kesenjangan"]} == {s.value for s in (
        Status.DOMAIN_TIDAK_DIIZINKAN, Status.DOMAIN_DITAHAN, Status.ALLOWLIST_BELUM_DISETUJUI,
        Status.KONTAK_BELUM_DITETAPKAN)}
    assert all(g["tindakan_pemilik"] and g["jenis_data_diminta"] == "data uji"
               for g in manifest["kesenjangan"])
