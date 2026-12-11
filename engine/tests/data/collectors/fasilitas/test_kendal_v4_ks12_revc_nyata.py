"""Uji data nyata lokal KS-12: indeks REV-C yang dipatok (baca-saja), tanpa jaringan.

Uji ini sengaja terikat pada muatan REV-C ``ed6584a1...`` di ``$REVC_RUNTIME_DIR/geography``. Bila indeks dibangun
ulang, angka yang dipatok di sini harus ditinjau dan diperbarui bersama catatan perubahan, bukan dilonggarkan.
"""
import json
import os
from pathlib import Path

import pytest

from kendal import contract_v4 as v4
from kendal.data.collectors.fasilitas import RevcCollector, inventory_table, run_inventory
from kendal.data.collectors.fasilitas.revc import geography_dir
from kendal.facility import FAMILY_ORDER, Boundary
from kendal_v4_ks12_collector_support import no_network  # noqa: F401

pytestmark = pytest.mark.usefixtures("no_network")

PAYLOAD = "ed6584a15104351ce033cf007c15361fd743c24af9360a875a74bb91b70e3d0a"
PER_FAMILY = {
    "pendidikan": 304, "kesehatan": 97, "pasar_rakyat": 6, "pemerintahan": 133, "pelayanan_sosial": 178,
    "budaya": 30, "olahraga": 36, "keselamatan": 11, "kebencanaan": 4, "transportasi": 13, "utilitas": 8, "rth": 20,
}


@pytest.fixture(scope="module")
def inventory():
    return run_inventory(members=[RevcCollector()], boundary=Boundary.load_default())


def test_indeks_revc_yang_dipatok_ada_dan_hash_cocok_manifest():
    directory = geography_dir()
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["payloadSha256"] == PAYLOAD and (directory / f"{PAYLOAD}.json").is_file()
    layers = {row["id"]: row["count"] for row in manifest["layers"]}
    assert (layers["poi"], layers["school"], layers["health"], layers["market"], layers["shop"]) == (1496, 310, 44, 6, 423)


def test_semua_poi_dibaca_toko_dilewati_dan_artefak_diambil(inventory):
    (item,) = inventory.run.results
    assert item.artifact.status.value == "diambil" and item.artifact.sha256 == PAYLOAD
    assert item.attribution["lapisan_dibaca"] == {"poi": 1496, "school": 310, "health": 44, "market": 6}
    assert item.attribution["lapisan_dilewati"] == {"shop": 423}
    assert inventory.candidate_count == 1856 == inventory.registry.total_kandidat


def test_inventaris_nyata_jumlah_per_keluarga_dan_akuntansi_lengkap(inventory):
    registry = inventory.registry
    assert (len(registry.entries), len(registry.services())) == (840, 840)
    per_family = {f: sum(1 for s in registry.services() if s["family_id"] == f) for f in FAMILY_ORDER}
    assert per_family == PER_FAMILY
    assert sum(registry.luar_katalog.values()) == 1008 and not registry.dikeluarkan and not registry.tanpa_koordinat
    merged = sum(len(e.merged_from) for e in registry.entries)
    assert merged + sum(registry.luar_katalog.values()) + len(registry.duplikat_object_ref) == 1856
    assert merged - len(registry.entries) == 8  # delapan objek digabung sebagai duplikat


def test_koordinat_tervalidasi_di_batas_kendal_kode_desa_sah_dan_id_stabil(inventory):
    registry = inventory.registry
    boundary = Boundary.load_default()
    codes, ids = v4.admin_codes(), set()
    for entry in registry.entries:
        asset = entry.asset
        point = asset["entrance_points"][0]
        assert boundary.classify(point["lon"], point["lat"]).status == "di_dalam_batas"
        assert asset["admin_code"] in codes and asset["geo_status"] == "di_dalam_batas"
        assert asset["asset_id"] not in ids
        ids.add(asset["asset_id"])
    again = run_inventory(members=[RevcCollector()], boundary=boundary).registry
    assert {e.asset["asset_id"] for e in again.entries} == ids and again.snapshot_id == registry.snapshot_id


def test_status_teramati_tidak_dipakai_tanpa_bukti_dan_ambang_support_dari_defaults(inventory):
    assert {e.asset["observed_status"] for e in inventory.registry.entries} == {"asumsi"}
    assert inventory.registry.to_dict()["aturan_support_level"]["status"] == "usulan"
    assert inventory.registry.to_dict()["tinjauan_lisensi"]["status"] == "perlu_ditinjau_pemilik"
    assert inventory.registry.snapshot_id == "fasilitas-f0a52b0b1245"


def test_tidak_ada_kapasitas_jadwal_atau_status_karangan_semua_kosong_beralasan(inventory):
    for service in inventory.registry.services():
        assert service["capacity"] is None and "capacity_unknown" in service["reason_codes"]
        assert service["schedule"] is None and "schedule_unknown" in service["reason_codes"]
        assert service["status"] == "tidak_diketahui" and service["verified_at"] is None


def test_tak_ada_nama_perorangan_praktik_dan_kolom_pribadi(inventory):
    text = inventory.registry.dump().decode("utf-8")
    assert not any(e.asset["name"].lower().startswith(("dr.", "dr ", "drg", "bidan ")) for e in inventory.registry.entries)
    assert not any(kata in text for kata in ("Rochim", "Henry", "pak joko", "Nugroho"))
    assert sum(1 for e in inventory.registry.entries if e.asset["name"].startswith("(praktik perorangan")) == 6
    for key in ("nik", "no_hp", "email", "telepon", "alamat_rumah"):
        assert f'"{key}"' not in text


def test_cakupan_nyata_lolos_skema_api_dan_semua_dua_belas_keluarga_ada_di_katalog(inventory):
    registry = inventory.registry
    v4.validate("CoverageResponse", registry.coverage_response(), api=True)
    catalog_response = registry.catalog_response()
    v4.validate("CatalogResponse", catalog_response, api=True)
    assert [f["family_id"] for f in catalog_response["families"]] == list(FAMILY_ORDER)
    assert all(f["support_level"] == 1 for f in catalog_response["families"])  # semuanya punya inventaris REV-C
    table = inventory_table(inventory)
    assert sum(r["aset"] for r in table["baris"]) == 840
    kosong = {(r["family_id"], r["subtype"]) for r in table["baris"] if r["aset"] == 0}
    assert ("kesehatan", "pustu") in kosong and ("kebencanaan", "tempat_evakuasi") in kosong
    assert all(r["alasan_kosong"] for r in table["baris"] if r["aset"] == 0)
    assert all(r["alasan_kapasitas_kosong"] == "capacity_unknown" for r in table["baris"] if r["aset"])


def test_manifest_yang_dikomit_mencatat_pengambilan_langsung_belum_dijalankan_per_sumber():
    path = Path(__file__).resolve().parents[5] / "contracts" / "kendal" / "sumber" / "fasilitas.manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    assert manifest["format"] == "kendal-sumber-manifest/1" and manifest["kelompok"] == "fasilitas"
    (revc,) = manifest["berkas"]
    assert revc["sha256"] == PAYLOAD and revc["jumlah_baris"] == 1856
    assert sorted(g["tugas"] for g in manifest["kesenjangan"]) == [
        "bpjs", "kemdikbud", "kemenag", "kemenkes", "osm-overpass", "pasar"]
    for gap in manifest["kesenjangan"]:
        assert gap["status"] == "kontak_belum_ditetapkan" and gap["alasan"] == "user_agent_contact_null"
        assert "pengambilan langsung belum dijalankan" in gap["jenis_data_diminta"]
    assert manifest["kolom_pribadi_dibuang"] == []
    assert "file:" not in path.read_text(encoding="utf-8") and revc["url"] == f"revc-index:sha256/{PAYLOAD}"
