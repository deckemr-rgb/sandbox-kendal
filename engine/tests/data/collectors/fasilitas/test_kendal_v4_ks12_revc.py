"""Tes kolektor REV-C (KS-12): POI dari indeks lokal baca-saja, tanpa jaringan."""
import hashlib
import json

import pytest

from kendal.contract import validate
from kendal.data.collectors import Status, run_collector
from kendal.data.collectors.fasilitas import (
    RevcCollector, candidate_from_values, run_inventory, revc_upstream_sources,
)
from kendal_v4_ks12_collector_support import A, B, boundary, make_revc, no_network  # noqa: F401

pytestmark = pytest.mark.usefixtures("no_network")


@pytest.fixture
def geo(tmp_path):
    return make_revc(tmp_path / "revc" / "geography")


def snapshot_dir(directory):
    return sorted((p.name, p.stat().st_size, p.stat().st_mtime_ns) for p in directory.iterdir())


def test_fetch_memeriksa_sha_dan_normalize_hanya_lapisan_poi(geo, tmp_path):
    result = run_collector(RevcCollector(geo), manifest_path=tmp_path / "m.json")
    (item,) = result.results
    assert item.artifact.status == Status.DIAMBIL and item.artifact.detail == "berkas_lokal_baca_saja"
    assert item.artifact.sha256 == json.loads((geo / "manifest.json").read_text())["payloadSha256"]
    assert len(item.records) == 10  # school 3 + health 2 + market 1 + poi 4; toko dan bangunan tidak dibaca
    refs = {r.values["object_ref"] for r in item.records}
    assert "overture:place/hhh" not in refs and "building/1" not in refs
    assert item.attribution["lapisan_dilewati"] == {"shop": 1}
    assert item.attribution["lapisan_dibaca"] == {"school": 3, "health": 2, "market": 1, "poi": 4}
    assert item.attribution["sumber_hulu"] == ["revc-osm-java-20261129", "revc-overture-places-20261118"]


def test_record_membawa_sumber_hulu_dan_peringkat_tanpa_kolom_pribadi(geo):
    (item,) = run_collector(RevcCollector(geo)).results
    first = next(r for r in item.records if r.values["object_ref"] == "osm:node/101")
    assert first.values["source_id"] == "revc-osm-java-20261129" and first.values["source_rank"] == 1
    assert first.values["admin_codes"] == [A] and first.values["category"] == "school"
    overture = next(r for r in item.records if r.values["object_ref"] == "overture:place/aaa")
    assert overture.values["source_id"] == "revc-overture-places-20261118" and overture.values["source_rank"] == 2
    assert item.personal_dropped == ()  # skema Record tidak punya kolom pribadi
    for record in item.records:
        assert set(record.values) <= {"object_ref", "source_id", "source_rank", "name", "category", "lon", "lat",
                                      "admin_codes", "building_ref", "functions", "capacity", "schedule", "status",
                                      "verified_at", "target_groups", "observed_status"}
        assert record.values["capacity"] is None  # REV-C tidak memuat kapasitas


def test_provenance_berkas_dan_sumber_hulu_lolos_sourcerecord_v1(geo):
    (item,) = run_collector(RevcCollector(geo)).results
    validate("SourceRecord", item.source_record)
    assert item.source_record["evidence_class"] == "derived" and item.source_record["verification_status"] == "unverified"
    assert "ODbL 1.0" in item.source_record["license"] and "CDLA-Permissive-2.0" in item.source_record["license"]
    assert item.source_record["sha256"] == item.artifact.sha256
    upstream = revc_upstream_sources(geo)
    assert set(upstream) == {"revc-osm-java-20261129", "revc-overture-places-20261118"}
    osm, ov = upstream["revc-osm-java-20261129"], upstream["revc-overture-places-20261118"]
    assert osm["publisher"] == "OpenStreetMap / Geofabrik" and osm["license"] == "ODbL 1.0"
    assert osm["source_uri"].startswith("https://download.geofabrik.de/") and osm["sha256"] == "b" * 64
    assert osm["accessed_date"] == "2026-11-30" and ov["accessed_date"] == "2026-12-01"
    assert ov["publisher"] == "Overture Maps Foundation" and ov["source_uri"].startswith("revc-index:sha256/")
    assert "Apache-2.0" in ov["license"] and ov["verification_status"] == "unverified"
    for record in upstream.values():
        validate("SourceRecord", record)


def test_berkas_revc_dibaca_saja_tidak_ada_berkas_baru_atau_perubahan(geo, tmp_path):
    before = snapshot_dir(geo)
    run_collector(RevcCollector(geo), manifest_path=tmp_path / "m.json")
    run_inventory(members=[RevcCollector(geo)], boundary=boundary())
    assert snapshot_dir(geo) == before


def test_muatan_diubah_sha_tidak_cocok_menjadi_kesenjangan_bukan_data(tmp_path):
    geo = make_revc(tmp_path / "t", tamper=True)
    result = run_collector(RevcCollector(geo), manifest_path=tmp_path / "m.json")
    (item,) = result.results
    assert item.artifact.status == Status.GAGAL and item.artifact.detail == "sha256_muatan_tidak_cocok_manifest"
    assert item.records == () and result.manifest["ringkasan"]["jumlah_berkas"] == 0
    assert result.manifest["kesenjangan"][0]["alasan"] == "sha256_muatan_tidak_cocok_manifest"


def test_manifest_atau_muatan_hilang_menjadi_kesenjangan(tmp_path):
    (item,) = run_collector(RevcCollector(tmp_path / "tidak-ada")).results
    assert item.artifact.status == Status.GAGAL and item.artifact.detail.startswith("manifest_revc_tidak_terbaca")
    geo = make_revc(tmp_path / "g")
    payload = next(p for p in geo.iterdir() if p.name != "manifest.json")
    payload.unlink()
    (item,) = run_collector(RevcCollector(geo)).results
    assert item.artifact.detail == "muatan_revc_tidak_ada"


def test_ulang_tanpa_perubahan_memberi_manifes_sama_dan_perubahan_memberi_snapshot_baru(geo, tmp_path):
    manifest = tmp_path / "keluaran" / "fasilitas.manifest.json"
    first = run_collector(RevcCollector(geo), manifest_path=manifest)
    saved = manifest.read_bytes()
    second = run_collector(RevcCollector(geo), manifest_path=manifest)
    assert manifest.read_bytes() == saved and not second.manifest_changed and not second.diff.berbeda
    assert first.manifest["berkas"][0]["jumlah_baris"] == 10
    changed = make_revc(tmp_path / "geo2", features=[])
    third = run_collector(RevcCollector(changed), manifest_path=manifest)
    assert third.diff.snapshot_baru and third.manifest_changed


def test_inventaris_dari_revc_konflasi_osm_overture_dan_akuntansi_lengkap(geo):
    inventory = run_inventory(members=[RevcCollector(geo)], boundary=boundary())
    reg = inventory.registry
    assert reg.total_kandidat == 10
    names = sorted(e.asset["name"] for e in reg.entries)
    assert names == sorted(["SD Negeri 1 Ngabean", "TK Melati Indah", "Puskesmas Uji Utara",
                            "(praktik perorangan; nama tidak disimpan)", "Pasar Uji Baru", "Masjid Uji", "(tanpa nama)"])
    school = next(e for e in reg.entries if e.asset["name"] == "SD Negeri 1 Ngabean")
    assert school.asset["source_ids"] == ["revc-osm-java-20261129", "revc-overture-places-20261118"]
    assert {m["object_ref"] for m in school.merged_from} == {"osm:node/101", "overture:place/aaa"}
    assert [c["attribute"] for c in school.asset["conflicts"]] == ["name"]
    assert reg.luar_katalog == {"restaurant": 1}
    assert [d["object_ref"] for d in reg.dikeluarkan] == ["overture:place/ggg"]
    assert reg.dikeluarkan[0]["geo_status"] == "di_luar_batas"
    accounted = (sum(len(e.merged_from) for e in reg.entries) + len(reg.dikeluarkan) + len(reg.tanpa_koordinat)
                 + sum(reg.luar_katalog.values()) + len(reg.duplikat_object_ref))
    assert accounted == reg.total_kandidat
    assert {s["subtype"] for s in reg.services()} == {"sd_mi", "paud_tk", "puskesmas", "klinik", "pasar", "masjid_musala", "taman"}
    for entry in reg.entries:
        assert set(entry.asset["source_ids"]) <= set(reg.sources)
        for service in entry.services:
            assert set(service["source_ids"]) <= set(reg.sources)
            assert service["capacity"] is None and "capacity_unknown" in service["reason_codes"]
    admin = {e.asset["name"]: e.asset["admin_code"] for e in reg.entries}
    assert admin["Pasar Uji Baru"] == B and admin["Masjid Uji"] == A


def test_kandidat_dari_record_dapat_dibentuk_ulang(geo):
    (item,) = run_collector(RevcCollector(geo)).results
    candidates = [candidate_from_values(r.values) for r in item.records]
    assert len(candidates) == 10 and all(c.capacity is None and c.schedule is None for c in candidates)
    assert hashlib.sha256(json.dumps(sorted(c.object_ref for c in candidates)).encode()).hexdigest()


def test_tugas_dan_sumber_memakai_pengenal_logis_bukan_path_absolut_mesin(geo, tmp_path):
    collector = RevcCollector(geo)
    digest = json.loads((geo / "manifest.json").read_text())["payloadSha256"]
    (task,) = collector.plan()
    assert task.url == f"revc-index:sha256/{digest}"
    (item,) = run_collector(collector, manifest_path=tmp_path / "m.json").results
    assert item.source_record["source_uri"] == f"revc-index:sha256/{digest}"
    validate("SourceRecord", item.source_record)
    blob = json.dumps(item.source_record) + (tmp_path / "m.json").read_text(encoding="utf-8")
    assert "file:" not in blob and str(tmp_path) not in blob
