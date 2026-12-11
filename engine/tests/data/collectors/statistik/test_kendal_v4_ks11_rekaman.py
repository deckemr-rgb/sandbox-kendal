"""KS-11: kolektor statistik terhadap rekaman respons (httpx.MockTransport), tanpa jaringan.

Allowlist uji sintetis (kontak ``uji@example.invalid``); rekaman halaman, tabel dan CSV Podes
adalah fixture sintetis berlabel. Semua data tulis memakai ``tmp_path``.
"""

from hashlib import sha256
import json
from types import SimpleNamespace

import pytest

from kendal.contract import validate
from kendal.data.collectors import HttpClient, Status
from kendal.data.collectors.statistik import Roots, StatistikCollector, Sumber, katalog_bawaan, tanpa_url
from kendal.data.collectors.statistik.jalankan import jalankan
from kendal_v4_ks11_support import (
    FakeClock, Site, baca_log, baca_rekaman, files_under, no_network, write_allowlist,  # noqa: F401
)

pytestmark = pytest.mark.usefixtures("no_network")

MODES = {"www.bps.go.id": "boleh_ambil_setelah_persetujuan", "kendalkab.bps.go.id": "ditahan_tos_belum_dibaca",
         "webapi.bps.go.id": "perlu_keputusan_pemilik"}


def sumber(kunci, host, path, normalizer, filename, **kw):
    return Sumber(
        kunci=kunci, normalizer=normalizer, jenis="http", url=f"https://{host}{path}", filename=filename,
        publisher="Penerbit Uji (fixture sintetis)", title=f"[FIXTURE SINTETIS] {kunci}", locator="uji",
        observed_period="2099", geography_id="33.24", original_unit="uji", license="CC-BY-4.0 (uji)",
        evidence_class="synthetic", verification_status="synthetic", access="synthetic", **kw)


@pytest.fixture
def env(tmp_path):
    clock = FakeClock()
    site = Site(clock)
    site.body("/files/halaman.html", baca_rekaman("halaman-publikasi-uji.html"), **{"content-type": "text/html"})
    site.body("/files/tabel.json", baca_rekaman("tabel-bps-uji.json"), **{"content-type": "application/json"})
    site.body("/files/podes.csv", baca_rekaman("podes-desa-uji.csv"), **{"content-type": "text/csv"})
    return SimpleNamespace(
        tmp=tmp_path, clock=clock, site=site, data=tmp_path / "data", manifest=tmp_path / "keluaran" / "statistik.json",
        roots=Roots(paket_bps=tmp_path / "paket-kosong", atlas=tmp_path / "atlas-kosong"),
        allowlist=write_allowlist(tmp_path / "allowlist.json", MODES))


def run(env, items, **kw):
    return jalankan(manifest_path=env.manifest, data_dir=env.data, transport=env.site.transport,
                    allowlist_path=env.allowlist, roots=env.roots, sumber=items, tanpa_url=[],
                    clock=env.clock.now, sleep=env.clock.sleep,
                    **{"pii_gate": False, **kw})  # fixture memuat PII: uji lapis kedua


def semua(result):
    return [r for task in result.run.results for r in task.records]


HALAMAN = lambda: sumber("halaman_uji", "www.bps.go.id", "/files/halaman.html", "halaman_tautan", "uji-halaman.html")
TABEL = lambda: sumber("tabel_uji", "www.bps.go.id", "/files/tabel.json", "tabel_bps_json", "uji-tabel.json")
PODES = lambda: sumber("podes_uji", "www.bps.go.id", "/files/podes.csv", "podes_desa_csv", "uji-podes.csv")


# -- alur penuh terhadap rekaman -----------------------------------------------------------


def test_halaman_rekaman_menemukan_tautan_dan_manifes_memuat_sourcerecord_valid(env):
    result = run(env, [HALAMAN()])
    (task,) = result.run.results
    assert task.artifact.status is Status.DIAMBIL
    links = sorted(r.values["url"] for r in task.records)
    assert links == ["https://www.bps.go.id/files/uji-publikasi-a.pdf", "https://www.bps.go.id/files/uji-publikasi-b.xlsx?versi=1"]
    (entry,) = result.manifest["berkas"]
    assert entry["sha256"] == sha256(baca_rekaman("halaman-publikasi-uji.html")).hexdigest()
    assert validate("SourceRecord", entry["source_record"]) == entry["source_record"]
    assert entry["source_record"]["source_id"] == "statistik:halaman_uji" and entry["jumlah_baris"] == 2
    assert result.manifest["pengambilan_langsung"]["mode_klien"] == "rekaman"
    assert env.site.agents and all("SandboxKendalCollector/1.0 (+uji@example.invalid)" == a for a in env.site.agents)
    lines = baca_log(env.data)
    assert lines and all(line["kelompok"] == "statistik" for line in lines if line["url"].endswith(".html"))


def test_ulang_tanpa_perubahan_manifes_dan_snapshot_sama_tanpa_menulis_ulang(env):
    first = run(env, [HALAMAN(), TABEL()])
    before = env.manifest.read_bytes()
    files_before = files_under(env.data)
    second = run(env, [HALAMAN(), TABEL()])
    assert [t.artifact.status for t in second.run.results] == [Status.TIDAK_BERUBAH] * 2
    assert env.manifest.read_bytes() == before and not second.manifest_berubah
    assert second.diff is not None and not second.diff.berbeda
    assert second.snapshot["id"] == first.snapshot["id"] and not second.snapshot_baru
    assert [f for f in files_under(env.data) if not f.startswith("log")] == [f for f in files_before if not f.startswith("log")]


def test_tabel_sumber_berubah_menghasilkan_snapshot_baru_dan_diff_terbaca(env):
    first = run(env, [TABEL()])
    changed = baca_rekaman("tabel-bps-uji.json").replace(b'"1.111"', b'"1.234"').replace(b'"value":"1.111"', b'"value":"1.234"')
    env.site.body("/files/tabel.json", changed, **{"content-type": "application/json"})
    second = run(env, [TABEL()])
    assert second.diff.snapshot_baru and second.manifest_berubah
    assert any(c["kolom"] == "sha256" for c in second.diff.berubah)
    assert "Isi data berubah: terbitkan snapshot baru." in second.diff.ringkas()
    assert second.snapshot["id"] != first.snapshot["id"] and second.snapshot_baru
    assert first.snapshot_path.is_dir() and second.snapshot_path.is_dir(), "snapshot lama tidak ditimpa"
    values = {r.values["variabel"]: r.values["nilai"] for r in semua(second) if r.values["label"] == "Plantungan"}
    assert values["v1"] == 1234


def test_tabel_bps_json_nilai_kode_dan_alasan_kosong(env):
    result = run(env, [TABEL()])
    rows = {(r.values["label"], r.values["variabel"]): r for r in semua(result)}
    plantungan = rows[("Plantungan", "v1")]
    assert plantungan.values["wilayah_id"] == "33.24.01" and plantungan.values["nilai"] == 1111
    assert rows[("Plantungan", "v2")].values["nilai"] == 2.5 and plantungan.values["tahun"] == 2099
    assert rows[("Sukorejo", "v2")].values["nilai"] is None
    assert rows[("Sukorejo", "v2")].reason_codes == ("sel_kosong_di_sumber",)
    assert rows[("Kecamatan Tidak Ada", "v1")].values["wilayah_id"] is None
    assert rows[("Kecamatan Tidak Ada", "v1")].reason_codes == ("label_wilayah_tidak_dikenal",)
    assert rows[("Kabupaten Kendal", "v1")].values["wilayah_id"] == "33.24"


def test_podes_desa_kolom_pribadi_dan_nilai_pribadi_dibuang_nilai_kosong_tetap_kosong(env):
    result = run(env, [PODES()])
    (task,) = result.run.results
    assert task.personal_dropped == ("nama_kepala_keluarga", "nik_kepala_keluarga", "no_hp")
    assert result.manifest["kolom_pribadi_dibuang"] == [
        {"berkas": "uji-podes.csv", "kolom": ["nama_kepala_keluarga", "nik_kepala_keluarga", "no_hp"]}]
    podes = {r.values["kode_desa"]: r for r in task.records if r.kind == "podes_desa"}
    assert set(podes) == {"33.24.01.2001", "33.24.01.2002", "33.24.99.9999"}
    assert all("nik_kepala_keluarga" not in r.values and "no_hp" not in r.values for r in task.records)
    assert podes["33.24.01.2001"].values["jarak_kantor_kecamatan_km"] == 2.5
    assert podes["33.24.01.2001"].values["wilayah_id"] == "33.24.01.2001"
    assert podes["33.24.01.2002"].values["jarak_kantor_kabupaten_km"] is None
    assert "jarak_kantor_kabupaten_km:sel_kosong_di_sumber" in podes["33.24.01.2002"].reason_codes
    assert podes["33.24.99.9999"].values["wilayah_id"] is None
    assert "kode_desa_tidak_ada_di_indeks" in podes["33.24.99.9999"].reason_codes
    (dropped,) = [r for r in task.records if r.kind == "baris_dibuang_pii"]
    assert dropped.values["jumlah"] == 2, "baris bernilai mirip NIK dan email dibuang walau kolomnya tidak bernama pribadi"
    blob = json.dumps([r.values for r in task.records])
    assert "0000000000000004" not in blob and "uji@example.invalid" not in blob and "Nama Fiktif" not in blob


def test_snapshot_tidak_memuat_data_pribadi(env):
    result = run(env, [PODES()])
    text = (result.snapshot_path / "rekaman.jsonl").read_text(encoding="utf-8")
    for needle in ("0000000000000001", "080000000001", "Nama Fiktif", "nik_kepala_keluarga", "uji@example.invalid"):
        assert needle not in text


# -- kepatuhan klien: kolektor mengikuti penolakan, bukan memotong ---------------------------


def test_penolakan_klien_diikuti_dan_dicatat_per_domain_tanpa_permintaan(env):
    items = [
        HALAMAN(),
        sumber("ditahan_uji", "kendalkab.bps.go.id", "/files/halaman.html", "halaman_tautan", "kendalkab.html"),
        sumber("tak_terdaftar_uji", "jateng.bps.go.id", "/files/halaman.html", "halaman_tautan", "jateng.html"),
        sumber("webapi_uji", "webapi.bps.go.id", "/files/halaman.html", "halaman_tautan", "webapi.html"),
        sumber("robots_uji", "www.bps.go.id", "/privat/x.html", "halaman_tautan", "robots.html"),
    ]
    env.site.robots("User-agent: *\nDisallow: /privat/\n")
    env.site.body("/privat/x.html", b"<html></html>")
    result = run(env, items)
    status = {t.task.task_id: t.artifact.status for t in result.run.results}
    assert status == {"halaman_uji": Status.DIAMBIL, "ditahan_uji": Status.DOMAIN_DITAHAN,
                      "tak_terdaftar_uji": Status.DOMAIN_TIDAK_DIIZINKAN, "webapi_uji": Status.DOMAIN_DITAHAN,
                      "robots_uji": Status.DILARANG_ROBOTS}
    assert env.site.hosts() == {"www.bps.go.id"}, "domain ditahan/tak terdaftar tidak diminta sama sekali"
    assert "/privat/x.html" not in [r[1] for r in env.site.requests]
    per = {row["kunci"]: row for row in result.manifest["pengambilan_langsung"]["per_sumber"]}
    assert per["ditahan_uji"]["mode_allowlist"] == "ditahan_tos_belum_dibaca"
    assert per["webapi_uji"]["mode_allowlist"] == "perlu_keputusan_pemilik"
    assert per["tak_terdaftar_uji"]["mode_allowlist"] == "tidak_terdaftar"
    assert per["halaman_uji"]["mode_allowlist"] == "boleh_ambil_setelah_persetujuan"
    gaps = {g["tugas"]: g for g in result.manifest["kesenjangan"]}
    assert set(gaps) == {"ditahan_uji", "tak_terdaftar_uji", "webapi_uji", "robots_uji"}
    assert all(g["catatan"] == "pengambilan langsung belum dijalankan" and g["tindakan_pemilik"] for g in gaps.values())
    assert gaps["ditahan_uji"]["domain"] == "kendalkab.bps.go.id" and gaps["ditahan_uji"]["jenis_data_diminta"]


def test_pengambilan_langsung_ditolak_klien_tanpa_jaringan_dan_dicatat_sebagai_kesenjangan(tmp_path):
    allow = write_allowlist(tmp_path / "al.json", MODES, approved_by="pemilik-uji", contact=None)
    result = jalankan(manifest_path=tmp_path / "m.json", data_dir=tmp_path / "data", allowlist_path=allow,
                      roots=Roots(paket_bps=tmp_path / "x", atlas=tmp_path / "y"),
                      sumber=[HALAMAN()], tanpa_url=[])
    (task,) = result.run.results
    assert task.artifact.status is Status.KONTAK_BELUM_DITETAPKAN and task.artifact.path is None
    langsung = result.manifest["pengambilan_langsung"]
    assert langsung["mode_klien"] == "langsung" and langsung["dijalankan"] is False
    assert langsung["catatan"] == "pengambilan langsung belum dijalankan"
    assert result.manifest["status_domain_allowlist_dasar"] == {"disetujui_pemilik": True,
                                                                "kontak_user_agent_ditetapkan": False}
    assert not (tmp_path / "data" / "mentah").exists()
    allow2 = write_allowlist(tmp_path / "al2.json", MODES, approved_by=None, contact="uji@example.invalid")
    again = jalankan(manifest_path=tmp_path / "m2.json", data_dir=tmp_path / "data2", allowlist_path=allow2,
                     roots=Roots(paket_bps=tmp_path / "x", atlas=tmp_path / "y"), sumber=[HALAMAN()], tanpa_url=[])
    assert again.run.results[0].artifact.status is Status.ALLOWLIST_BELUM_DISETUJUI


# -- data yang tidak ada tetap kosong, tanpa angka karangan ------------------------------------


def test_tanpa_paket_dan_atlas_semua_kosong_dengan_alasan_dan_tidak_ada_angka(env):
    result = jalankan(manifest_path=env.manifest, data_dir=env.data, transport=env.site.transport,
                      allowlist_path=env.allowlist, roots=env.roots, clock=env.clock.now, sleep=env.clock.sleep)
    status = {t.task.task_id: t.artifact.status for t in result.run.results}
    for key in ("kda2026_pdf", "pdrb_pengeluaran_pdf", "proyeksi_atlas", "batas_big_kecamatan", "batas_big_desa"):
        assert status[key] is Status.GAGAL, key
    paket_gap = next(t for t in result.run.results if t.task.task_id == "kda2026_pdf").artifact.detail
    assert paket_gap.startswith("paket_bps_tidak_dapat_dipakai:")
    kinds = {r.kind for r in semua(result)}
    assert not kinds & {"penduduk_kabupaten", "penduduk_kecamatan", "proyeksi_penduduk_kabupaten", "penduduk_kelompok_umur"}
    ringkasan = result.manifest["wilayah"]["ringkasan"]
    assert ringkasan["perbandingan_big"] == "tidak_diperiksa:batas_big_tidak_tersedia"
    rows = {(r["kelompok_data"], r["tahun"]): r for r in result.manifest["cakupan"]}
    assert rows[("penduduk_total", "2021-2025")]["status"] == "kosong"
    assert rows[("penduduk_total", "2021-2025")]["alasan_kosong"].startswith("gagal: paket_bps_tidak_dapat_dipakai")
    assert rows[("podes_desa_jarak_kemudahan_akses", "2024")]["terisi"] == 0
    assert result.manifest["wilayah"]["selisih"] == []


# -- katalog dan kerangka --------------------------------------------------------------------


def test_katalog_bawaan_kunci_dan_nama_berkas_unik_url_lokal_dan_http_jelas(tmp_path):
    items = katalog_bawaan(Roots(paket_bps=tmp_path / "a", atlas=tmp_path / "b"), None)
    assert len({s.kunci for s in items}) == len(items) and len({s.filename for s in items}) == len(items)
    assert all(s.url.startswith("lokal:") for s in items if s.jenis == "lokal")
    assert all(s.url.startswith("https://") for s in items if s.jenis == "http")
    hosts = {s.host for s in items if s.jenis == "http"}
    assert {"kendalkab.bps.go.id", "jateng.bps.go.id", "tanahair.indonesia.go.id", "big.go.id", "data.worldpop.org"} <= hosts
    assert all(s.kandidat for s in items if s.host in ("tanahair.indonesia.go.id", "big.go.id", "data.worldpop.org"))
    keys = {t.kunci for t in tanpa_url()}
    assert {"podes_desa_jarak_akses", "sp2020_kecamatan_desa", "webapi_bps_tabel_dinamis"} <= keys


def test_plan_menolak_nama_berkas_atau_kunci_ganda(env):
    a, b = HALAMAN(), sumber("lain", "www.bps.go.id", "/files/halaman.html", "halaman_tautan", "uji-halaman.html")
    collector = StatistikCollector(None, roots=env.roots, sumber=[a, b], tanpa_url=[])
    with pytest.raises(ValueError, match="unik"):
        collector.plan()


def test_url_lokal_tidak_boleh_keluar_dari_akar_atau_alias_tak_dikenal(tmp_path):
    roots = Roots(paket_bps=tmp_path / "paket", atlas=tmp_path / "atlas")
    from kendal.data.collectors.statistik.lokal import LokalError
    with pytest.raises(LokalError, match="keluar_dari_akar"):
        roots.resolve("lokal:atlas/../rahasia.txt")
    with pytest.raises(LokalError, match="alias_lokal_tidak_dikenal"):
        roots.resolve("lokal:rahasia/x.txt")
    with pytest.raises(LokalError):
        roots.resolve("https://www.bps.go.id/x")


def test_klien_ks10_tidak_diubah_kolektor_memakai_httpclient_bersama(env):
    collector = StatistikCollector(HttpClient(env.data, transport=env.site.transport,
                                              allowlist_path=env.allowlist, clock=env.clock.now,
                                              sleep=env.clock.sleep), roots=env.roots, sumber=[HALAMAN()], tanpa_url=[])
    (task,) = collector.plan()
    artifact = collector.fetch(task)
    assert artifact.status is Status.DIAMBIL and artifact.robots in ("robots_tidak_ada", "diizinkan")
    collector.client.close()
