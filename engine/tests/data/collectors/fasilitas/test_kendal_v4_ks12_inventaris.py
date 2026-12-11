"""Tes inventaris terpadu KS-12: REV-C sintetis + semua kolektor sintetis, tanpa jaringan (K01, K02)."""
import json
from types import SimpleNamespace

import pytest

from kendal import contract_v4 as v4
from kendal.contract import validate
from kendal.data.collectors import HttpClient, load_manifest
from kendal.data.collectors.fasilitas import (
    default_members, inventory_table, render_markdown, run_inventory, write_snapshot,
)
from kendal.facility import catalog
from kendal_v4_ks12_collector_support import (
    URLS, FakeClock, Site, boundary, make_revc, no_network, serve_all, write_allowlist,  # noqa: F401
)

pytestmark = pytest.mark.usefixtures("no_network")


@pytest.fixture
def env(tmp_path):
    clock = FakeClock()
    site = serve_all(Site(clock))
    # pii_gate=False: fixture berisi data pribadi untuk menguji lapis kedua (normalize); gerbang klien diuji di test_kendal_v4_ks10_rev_privasi.py
    client = HttpClient(tmp_path / "data", transport=site.transport, clock=clock.now, sleep=clock.sleep,
                        allowlist_path=write_allowlist(tmp_path / "allowlist.json"), pii_gate=False)
    geo = make_revc(tmp_path / "geo")
    manifest = tmp_path / "out" / "fasilitas.manifest.json"

    def build(**kw):
        members = default_members(client, revc_dir=geo, bbox=(-7.1, 110.0, -7.0, 110.2), synthetic=True, urls=URLS)
        return run_inventory(members=members, manifest_path=manifest, boundary=boundary(), clock=clock.now, **kw)

    return SimpleNamespace(build=build, manifest=manifest, tmp=tmp_path, site=site, clock=clock)


def test_semua_sumber_diambil_satu_manifes_tujuh_berkas_tanpa_kesenjangan(env):
    inventory = env.build()
    assert set(inventory.task_status().values()) == {"diambil"}
    manifest = load_manifest(env.manifest)
    assert manifest["kelompok"] == "fasilitas" and manifest["ringkasan"]["jumlah_berkas"] == 7
    assert manifest["ringkasan"]["jumlah_kesenjangan"] == 0 and manifest["ringkasan"]["jumlah_baris"] == 36
    assert len({b["nama"] for b in manifest["berkas"]}) == 7
    for entry in manifest["berkas"]:
        validate("SourceRecord", entry["source_record"])
        assert entry["lisensi"] and entry["status_verifikasi"] and entry["sha256"]


def test_k01_satu_sekolah_juga_tempat_evakuasi_satu_aset_dua_layanan_tiga_sumber(env):
    registry = env.build().registry
    school = next(e for e in registry.entries if e.asset["name"] == "SDN 1 Ngabean")
    assert [(s["family_id"], s["subtype"]) for s in school.services] == [
        ("kebencanaan", "tempat_evakuasi"), ("pendidikan", "sd_mi")]
    assert len(school.merged_from) == 3 and school.merged_from[0]["object_ref"] == "kemdikbud:20300001"
    assert school.asset["source_ids"][0].startswith("fas-kemdikbud-")  # sumber resmi menjadi sumber utama
    sd = next(s for s in school.services if s["family_id"] == "pendidikan")
    evac = next(s for s in school.services if s["family_id"] == "kebencanaan")
    assert sd["capacity"] == {"kind": "ruang_kelas", "value": "6", "unit": "ruang", "period": "stok",
                              "effective_from": "2026-07-01", "effective_to": None}
    assert evac["capacity"] is None and "capacity_unknown" in evac["reason_codes"]
    v4.validate("FacilityDetail", registry.facility_detail(school.asset["asset_id"]), api=True)
    detail = registry.facility_detail(school.asset["asset_id"])
    assert {s["source_id"] for s in detail["sources"]} == set(school.asset["source_ids"])
    assert all(s["license"] and s["accessed_date"] for s in detail["sources"])  # menelusur ke sumber, tanggal, lisensi


def test_puskesmas_tiga_sumber_dikonflasi_dan_kapasitas_tempat_tidur_tetap_milik_sumber_resmi(env):
    registry = env.build().registry
    puskesmas = next(e for e in registry.entries if e.asset["name"] == "Puskesmas Uji Utara")
    assert {m["object_ref"].split(":")[0] for m in puskesmas.merged_from} == {"kemenkes", "bpjs", "overture"}
    (service,) = puskesmas.services
    assert service["capacity"]["value"] == "10" and service["capacity"]["kind"] == "tempat_tidur"
    assert service["status"] == "aktif"
    pustu = next(e for e in registry.entries if e.asset["name"] == "Pustu Uji Selatan")
    assert pustu.services[0]["capacity"] is None


def test_akuntansi_kandidat_lengkap_dan_titik_luar_batas_serta_tanpa_koordinat_tercatat(env):
    registry = env.build().registry
    assert (len(registry.entries), len(registry.services()), registry.total_kandidat) == (25, 26, 36)
    assert {d["object_ref"] for d in registry.dikeluarkan} == {"kemdikbud:20300006", "overture:place/ggg"}
    assert {d["object_ref"] for d in registry.tanpa_koordinat} == {"kemdikbud:20300004", "osm:relation/9007"}
    assert registry.luar_katalog == {"restaurant": 1}
    merged = sum(len(e.merged_from) for e in registry.entries)
    assert merged + 2 + 2 + 1 + len(registry.duplikat_object_ref) == 36
    for entry in registry.entries:
        v4.validate("FacilityAsset", entry.asset)
        assert entry.asset["admin_code"] in v4.admin_codes() and entry.asset["geo_status"] == "di_dalam_batas"
        assert set(entry.asset["source_ids"]) <= set(registry.sources)
        for service in entry.services:
            v4.validate("ServiceUnit", service)
            assert service["capacity"] is not None or "capacity_unknown" in service["reason_codes"]


def test_tidak_ada_angka_tanpa_sourcerecord_dan_semua_sumber_sah_v1(env):
    registry = env.build().registry
    used = {s for e in registry.entries for s in e.asset["source_ids"]}
    assert used and used <= set(registry.sources)
    for source in registry.sources.values():
        validate("SourceRecord", source)
        assert source["license"] and source["accessed_date"]


def test_sumber_sintetis_menjadikan_kelas_bukti_cakupan_sintetis_bukan_observasi(env):
    coverage = env.build().registry.coverage_response()
    v4.validate("CoverageResponse", coverage, api=True)
    rows = {r["subtype"]: r for r in coverage["rows"]}
    assert rows["puskesmas"]["evidence_class"] == "synthetic" and rows["sd_mi"]["evidence_class"] == "synthetic"
    assert rows["puskesmas"]["capacity"]["status"] == "tersedia" and rows["puskesmas"]["capacity"]["count"] == 1
    assert rows["pustu"]["capacity"]["status"] == "belum_tersedia" and rows["pustu"]["capacity"]["reason_codes"] == ["capacity_unknown"]
    assert rows["tempat_evakuasi"]["inventory"]["count"] == 2  # penetapan eksplisit sumber resmi + titik kumpul OSM
    assert rows["pos_pemadam"]["inventory"]["count"] == 0


def test_tabel_inventaris_memuat_semua_keluarga_subjenis_dengan_status_dan_alasan_kosong(env):
    inventory = env.build()
    table = inventory_table(inventory)
    assert len(table["baris"]) == len(catalog.ALL_SUBTYPES)
    assert {r["family_id"] for r in table["baris"]} == set(catalog.FAMILY_ORDER)
    assert sum(r["aset"] for r in table["baris"]) == 26  # aset-per-subjenis = jumlah layanan
    empty = next(r for r in table["baris"] if r["subtype"] == "pos_pemadam")
    assert empty["status"] == "belum_tersedia" and "tidak ada objek berkategori ini" in empty["alasan_kosong"]
    assert "osm-overpass: diambil" in empty["alasan_kosong"]
    filled = next(r for r in table["baris"] if r["subtype"] == "puskesmas")
    assert filled["alasan_kosong"] == "" and filled["alasan_kapasitas_kosong"] == "" and filled["kapasitas_diketahui"] == 1
    markdown = render_markdown(inventory)
    assert markdown.count("\n") == len(catalog.ALL_SUBTYPES) + 2 and "| kesehatan | puskesmas | 1 |" in markdown


def test_snapshot_ditulis_ke_standar_dan_dapat_dibaca_balik(env):
    inventory = env.build()
    base = write_snapshot(inventory, env.tmp / "data")
    assert base == env.tmp / "data" / "standar" / inventory.registry.snapshot_id
    dumped = json.loads((base / "fasilitas.json").read_text(encoding="utf-8"))
    assert len(dumped["aset"]) == 25 and dumped["snapshot_id"] == inventory.registry.snapshot_id
    table = json.loads((base / "inventaris.json").read_text(encoding="utf-8"))
    assert table["aset_total"] == 25 and table["layanan_total"] == 26
    assert not list(base.glob("*.tmp"))


def test_ulang_tanpa_perubahan_snapshot_id_registri_dan_manifes_identik(env):
    first = env.build()
    manifest = env.manifest.read_bytes()
    second = env.build()
    assert second.registry.snapshot_id == first.registry.snapshot_id and second.registry.dump() == first.registry.dump()
    assert env.manifest.read_bytes() == manifest and second.run.diff is not None and not second.run.diff.berbeda


def test_sumber_berubah_memberi_snapshot_id_baru_dan_aset_lama_mempertahankan_id(env):
    first = env.build()
    before = {e.merged_from[0]["object_ref"]: e.asset["asset_id"] for e in first.registry.entries}
    serve_all(env.site, keys=["kemenkes"], overrides={"kemenkes": json.dumps({"data": [
        {"kode_fasyankes": "P3324010009", "nama_fasyankes": "Puskesmas Baru", "jenis_faskes": "Puskesmas",
         "lintang": -7.0301, "bujur": 110.0301, "kode_desa": "33.24.01.2001"}]}).encode()})
    second = env.build(prior_ids={ref: asset_id for ref, asset_id in before.items()})
    assert second.registry.snapshot_id != first.registry.snapshot_id
    assert second.run.diff.snapshot_baru
    kept = {e.merged_from[0]["object_ref"]: e.asset["asset_id"] for e in second.registry.entries}
    assert kept["kemdikbud:20300001"] == before["kemdikbud:20300001"]


def test_cli_build_menulis_manifes_snapshot_dan_markdown_dengan_pengambilan_langsung_ditolak(env, monkeypatch, capsys):
    from kendal import facility as _  # noqa: F401
    from kendal.facility.__main__ import main

    allow = write_allowlist(env.tmp / "belum-kontak.json", contact=None)
    import kendal.data.collectors as collectors

    real = collectors.HttpClient
    monkeypatch.setattr(collectors, "HttpClient", lambda data_dir=None: real(data_dir, allowlist_path=allow))
    geo = make_revc(env.tmp / "geo-cli")
    out = env.tmp / "cli"
    code = main(["build", "--manifest", str(out / "fasilitas.manifest.json"), "--data-dir", str(out / "data"),
                 "--revc-dir", str(geo), "--markdown", str(out / "tabel.md")])
    printed = capsys.readouterr().out
    assert code == 0 and "snapshot_id: fasilitas-" in printed and "sumber kemdikbud: kontak_belum_ditetapkan" in printed
    manifest = load_manifest(out / "fasilitas.manifest.json")
    assert manifest["ringkasan"]["jumlah_berkas"] == 1 and manifest["ringkasan"]["jumlah_kesenjangan"] == 6
    assert (out / "tabel.md").read_text(encoding="utf-8").startswith("| Keluarga |")
    assert list((out / "data" / "standar").glob("fasilitas-*/fasilitas.json"))
