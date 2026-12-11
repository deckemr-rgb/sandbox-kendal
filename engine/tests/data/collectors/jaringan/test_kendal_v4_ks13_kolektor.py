import json

import httpx
import numpy as np
import pytest

from kendal.data.collectors import HttpClient, Status, dump_manifest, run_collector
from kendal.data.collectors.jaringan import JaringanCollector
from kendal.data.collectors.jaringan.kolektor import PORTAL_TASKS
from kendal_v4_ks13_support import (
    DESA, FakeClock, Site, TEST_CONTACT, geojson_recording, no_network, overpass_recording,  # noqa: F401
    write_admin, write_allowlist, write_revc)

pytestmark = pytest.mark.usefixtures("no_network")

OVERPASS = "overpass-api.de"
PORTAL_HOSTS = ["big.go.id", "tanahair.indonesia.go.id", "gistaru.atrbpn.go.id", "inarisk.bnpb.go.id",
                "dibi.bnpb.go.id", "tides.big.go.id", "github.com", "overturemaps.org"]
OPEN = "boleh_ambil_setelah_persetujuan"
# Dua sel kueri (kotak tercakup sengaja kosong) di sekitar simpul ref 5 sintetis.
TARGET = (110.0, -7.1, 110.2, -7.0)
COVERED = (0.0, 0.0, 0.001, 0.001)


@pytest.fixture
def env(tmp_path):
    geography, sha = write_revc(tmp_path / "revc")
    admin = write_admin(tmp_path / "admin")
    return {"tmp": tmp_path, "revc": geography, "admin": admin, "sha": sha, "data": tmp_path / "data",
            "clock": FakeClock()}


def collector(env, client, **kwargs):
    return JaringanCollector(client, revc_dir=env["revc"], admin_dir=env["admin"], target_bbox=TARGET,
                             covered_bbox=COVERED, clock=env["clock"].now, **kwargs)


def client_for(env, site, entries, **kwargs):
    allowlist = write_allowlist(env["tmp"] / "allowlist.json", entries)
    clock = env["clock"]
    return HttpClient(env["data"], transport=site.transport, clock=clock.now, sleep=clock.sleep,
                      allowlist_path=allowlist, **kwargs)


def open_site(env, *, with_geojson=True):
    """Situs sintetis: robots terbuka dan rekaman untuk Overpass serta portal."""
    site = Site(env["clock"])
    for host in [OVERPASS] + PORTAL_HOSTS:
        site.robots(host, "User-agent: *\nAllow: /\n")
    site.route(OVERPASS, "/api/interpreter", httpx.Response(200, json=overpass_recording(), headers={"content-type": "application/json"}))
    for row in PORTAL_TASKS:
        host, path = row["url"].split("//")[1].split("/", 1)
        path = "/" + path
        if row["jenis"] == "geojson" and with_geojson:
            body = httpx.Response(200, json=geojson_recording(), headers={"content-type": "application/geo+json"})
        elif row["jenis"] == "dem":
            body = httpx.Response(200, content=b"II*\x00sintetis", headers={"content-type": "image/tiff"})
        else:
            body = httpx.Response(200, text="<html>halaman sintetis</html>", headers={"content-type": "text/html"})
        site.route(host, path, body)
    return site


def all_hosts():
    return [(h, OPEN) for h in [OVERPASS] + PORTAL_HOSTS]


def test_rencana_nama_berkas_unik_dan_tugas_lokal_tidak_menyentuh_jaringan(env):
    col = collector(env, None)
    tasks = col.plan()
    assert len({t.filename for t in tasks}) == len(tasks) and len({t.task_id for t in tasks}) == len(tasks)
    assert [t.task_id for t in tasks][-1] == "revc-roadgraph"  # lokal terakhir agar katalog memuat status tugas lain
    assert sum(t.task_id.startswith("overpass-penyangga-") for t in tasks) == 2
    assert len(tasks) == 2 + len(PORTAL_TASKS) + 1


def test_rencana_nyata_15_km_menghasilkan_24_sel_dan_melewati_sel_tercakup(env):
    col = JaringanCollector(None, revc_dir=env["revc"], admin_dir=env["admin"])
    ids = [t.task_id for t in col.plan() if t.task_id.startswith("overpass-")]
    # kotak kabupaten sintetis 110,0-110,2 x -7,0 s.d. -6,8: diperluas 15 km -> 5 x 5 sel, sel tengah (002-002) tercakup REV-C
    assert len(ids) == 24 and "overpass-penyangga-002-002" not in ids


def test_semua_tugas_diambil_dari_rekaman_dan_graf_memuat_penyangga(env):
    site = open_site(env)
    with client_for(env, site, all_hosts()) as client:
        col = collector(env, client)
        result = run_collector(col, manifest_path=env["tmp"] / "m.json")
    assert result.manifest["ringkasan"]["jumlah_kesenjangan"] == 0
    assert result.manifest["ringkasan"]["jumlah_berkas"] == 2 + len(PORTAL_TASKS) + 1
    analysis = col.analisis()
    # way 7001 bersambung ke simpul REV-C ref 5 lewat koordinat; sel kedua mengembalikan way sama (dilewati)
    assert analysis.cek_silang["way_penyangga_ditambahkan"] == 1 and analysis.cek_silang["way_ganda_dilewati"] == 1
    net = analysis.network
    assert net.n_nodes == 10 and net.n_ways == 6
    ref5 = int(np.flatnonzero((net.node_ref == 5) & (net.node_source == 0))[0])
    dist = net.shortest_times([int(np.flatnonzero(net.node_ref == 1)[0])])[0]
    far = int(np.flatnonzero((net.node_ref == 9003))[0])
    assert np.isfinite(dist[far]) and dist[far] > dist[ref5]
    assert analysis.laporan["komponen_lemah"] == 2  # komponen terputus ref 10-11 tetap terputus


def test_semua_permintaan_lewat_klien_dengan_robots_dan_jeda(env):
    site = open_site(env)
    with client_for(env, site, all_hosts()) as client:
        run_collector(collector(env, client))
    assert not [r for r in site.requests if r[0] not in [OVERPASS] + PORTAL_HOSTS]
    log = [json.loads(x) for p in (env["data"] / "log").glob("*.jsonl") for x in p.read_text(encoding="utf-8").splitlines()]
    assert any(x["hasil"] == "robots" and x["domain"] == OVERPASS for x in log)
    assert all(x["kelompok"] == "jaringan" for x in log)


def test_overpass_dilarang_robots_tidak_ada_permintaan_data_dan_menjadi_kesenjangan(env):
    site = open_site(env)
    site.robots(OVERPASS, "User-agent: *\nDisallow: /api/\nDisallow: /munin/\n")
    with client_for(env, site, all_hosts()) as client:
        result = run_collector(collector(env, client))
    assert not [r for r in site.requests if r[0] == OVERPASS and r[1] != "/robots.txt"]
    gaps = [g for g in result.manifest["kesenjangan"] if g["tugas"].startswith("overpass-")]
    assert len(gaps) == 2 and {g["status"] for g in gaps} == {"dilarang_robots"}
    assert "robots.txt overpass-api.de melarang /api/" in gaps[0]["jenis_data_diminta"]
    assert collector(env, None).analisis().cek_silang["way_penyangga_ditambahkan"] == 0  # graf REV-C tetap berdiri


def test_domain_ditahan_dan_tidak_terdaftar_menjadi_kesenjangan_tanpa_permintaan(env):
    site = open_site(env)
    entries = [(OVERPASS, "ditahan_tos_belum_dibaca"), ("big.go.id", "perlu_keputusan_pemilik"),
               ("tanahair.indonesia.go.id", "ditahan_tos_belum_dibaca"), ("gistaru.atrbpn.go.id", "ditahan_tos_belum_dibaca"),
               ("inarisk.bnpb.go.id", "ditahan_tos_belum_dibaca"), ("dibi.bnpb.go.id", "ditahan_tos_belum_dibaca"),
               ("github.com", "ditahan_tos_belum_dibaca"), ("overturemaps.org", "ditahan_tos_belum_dibaca")]
    with client_for(env, site, entries) as client:
        col = collector(env, client)
        result = run_collector(col)
    assert site.requests == []  # tidak satu pun permintaan jaringan, bahkan robots.txt
    per_task = {g["tugas"]: g["status"] for g in result.manifest["kesenjangan"]}
    assert per_task["rob-tides-big"] == "domain_tidak_diizinkan"
    assert per_task["demnas-produk-big"] == "domain_ditahan" and per_task["bahaya-inarisk-bnpb"] == "domain_ditahan"
    assert {t for t in per_task if t.startswith("overpass-")} == {"overpass-penyangga-000-000", "overpass-penyangga-001-000"}
    assert [b["tugas"] for b in result.manifest["berkas"]] == ["revc-roadgraph"]
    rows = {r["lapisan"]: r for r in col.analisis().lapisan}
    assert rows["rob_kenaikan_muka_laut"]["status"] == "kosong" and "domain_tidak_diizinkan" in rows["rob_kenaikan_muka_laut"]["alasan"]
    assert "domain_ditahan" in rows["zonasi_rtrw_rdtr"]["alasan"] and rows["zonasi_rtrw_rdtr"]["versi"] is None


def test_pengambilan_langsung_ditolak_selama_kontak_belum_ditetapkan(env):
    allowlist = write_allowlist(env["tmp"] / "allowlist.json", all_hosts(), approved_by="pemilik (uji)", contact=None)
    client = HttpClient(env["data"], allowlist_path=allowlist)  # tanpa transport = langsung; no_network menjaga
    result = run_collector(collector(env, client))
    statuses = {g["status"] for g in result.manifest["kesenjangan"]}
    assert statuses == {"kontak_belum_ditetapkan"}
    assert [b["tugas"] for b in result.manifest["berkas"]] == ["revc-roadgraph"]  # graf lokal tetap nyata
    assert result.manifest["berkas"][0]["atribusi"]["pengambilan_langsung"] == "belum_dijalankan"
    client.close()


def test_pengambilan_langsung_ditolak_selama_allowlist_belum_disetujui(env):
    allowlist = write_allowlist(env["tmp"] / "allowlist.json", all_hosts(), approved_by=None)
    client = HttpClient(env["data"], allowlist_path=allowlist)
    result = run_collector(collector(env, client))
    assert {g["status"] for g in result.manifest["kesenjangan"]} == {"allowlist_belum_disetujui"}
    client.close()


def test_ulang_tanpa_perubahan_manifes_sama_dan_sumber_berubah_memberi_snapshot_baru(env):
    site = open_site(env)
    path = env["tmp"] / "m.json"
    with client_for(env, site, all_hosts()) as client:
        first = run_collector(collector(env, client), manifest_path=path)
        before = path.read_bytes()
        second = run_collector(collector(env, client), manifest_path=path)
    assert first.manifest_changed and not second.manifest_changed
    assert path.read_bytes() == before == dump_manifest(first.manifest)
    assert second.diff is not None and not second.diff.berbeda
    # sumber berubah: respons Overpass baru -> berkas sel berubah -> snapshot baru
    changed = overpass_recording()
    changed["elements"][3]["tags"]["highway"] = "primary"
    site.route(OVERPASS, "/api/interpreter", httpx.Response(200, json=changed, headers={"content-type": "application/json"}))
    with client_for(env, site, all_hosts()) as client:
        third = run_collector(collector(env, client), manifest_path=path)
    assert third.diff.snapshot_baru and third.manifest_changed


def test_hash_revc_tidak_cocok_menjadi_gagal_bukan_dipakai(env):
    write_revc(env["tmp"] / "revc")  # tulis ulang lalu rusak isinya tanpa mengubah manifes
    payload = next(p for p in env["revc"].glob("*.json") if p.name != "manifest.json")
    payload.write_bytes(payload.read_bytes() + b" ")
    result = run_collector(collector(env, None, include_overpass=False, include_portals=False))
    gap = result.manifest["kesenjangan"][0]
    assert gap["tugas"] == "revc-roadgraph" and gap["status"] == "gagal" and "hash_revc_tidak_cocok" in gap["alasan"]


def test_geojson_menyimpan_versi_dan_tanggal_dan_tidak_mengarangnya(env):
    site = open_site(env)
    with client_for(env, site, all_hosts()) as client:
        result = run_collector(collector(env, client, include_overpass=False))
    rows = [r for r in next(x for x in result.results if x.task.task_id == "zonasi-gistaru-atrbpn").records]
    assert rows[0].kind == "zonasi" and rows[0].values["versi"] == "2026.1" and rows[0].values["tanggal_data"] == "2026-11-30"
    assert "properti_kelas_tidak_ditentukan" in rows[0].reason_codes  # kelas tidak dipetakan tanpa class_property
    site.route("gistaru.atrbpn.go.id", "/", httpx.Response(200, json=geojson_recording(versi=None, tanggal=None), headers={"content-type": "application/geo+json"}))
    env["data"] = env["tmp"] / "data2"
    with client_for(env, site, all_hosts()) as client:
        result = run_collector(collector(env, client, include_overpass=False))
    row = next(x for x in result.results if x.task.task_id == "zonasi-gistaru-atrbpn").records[0]
    assert row.values["versi"] is None and row.values["tanggal_data"] is None
    assert {"versi_tidak_ada", "tanggal_tidak_ada"} <= set(row.reason_codes)
    source = next(x for x in result.results if x.task.task_id == "zonasi-gistaru-atrbpn").source_record
    assert source["license"] == "tidak_diketahui"
    atribusi = next(b for b in result.manifest["berkas"] if b["tugas"] == "zonasi-gistaru-atrbpn")["atribusi"]
    assert atribusi["status_penggunaan"] == "referensi_saja"


def test_rekaman_revc_memuat_ringkasan_komponen_desa_dan_lapisan_tanpa_kolom_pribadi(env):
    col = collector(env, None, include_overpass=False, include_portals=False)
    result = run_collector(col)
    rec = result.results[0]
    kinds = {}
    for r in rec.records:
        kinds.setdefault(r.kind, []).append(r)
    assert set(kinds) == {"ringkasan_graf", "komponen_terputus", "konektivitas_desa", "lapisan"}
    assert len(kinds["konektivitas_desa"]) == len(DESA) and rec.personal_dropped == ()
    assert kinds["ringkasan_graf"][0].values["simpul"] == 8
    kosong = [r for r in kinds["lapisan"] if r.reason_codes]
    assert {r.locator for r in kosong} == {"bahaya_banjir_rob", "zonasi_rtrw_rdtr", "kelerengan_demnas",
                                           "rob_kenaikan_muka_laut", "bangunan_terbuka_tambahan"}
    source = rec.source_record
    assert source["license"] == "ODbL 1.0" and source["evidence_class"] == "derived" and source["verification_status"] == "unverified"
    assert rec.attribution["asal"] == "berkas_lokal_diwarisi_REV-C"
