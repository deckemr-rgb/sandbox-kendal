from copy import deepcopy
import json

import pytest

from kendal.data.collectors import (
    FetchTask, RawArtifact, Record, Status, TaskResult, build_manifest, diff_manifest,
    dump_manifest, load_manifest, write_manifest,
)
from test_framework_support import no_network  # noqa: F401

pytestmark = pytest.mark.usefixtures("no_network")


def source(name, license="CC-BY-4.0"):
    return {
        "source_id": f"UJI-{name}", "publisher": "Penerbit", "title": name, "source_uri": f"https://x.id/{name}",
        "locator": "tabel 1", "observed_period": "2025", "accessed_date": "2026-12-11",
        "geography_id": "33.24", "original_unit": "orang", "evidence_class": "observation",
        "verification_status": "unverified", "license": license, "access": "public",
        "sha256": "a" * 64,
    }


def fetched(name, *, sha="a" * 64, rows=2, dropped=(), accessed="2026-12-11T10:00:00Z",
            status=Status.TIDAK_BERUBAH):
    task = FetchTask(url=f"https://x.id/{name}", group="uji", filename=name)
    artifact = RawArtifact(
        task_id=task.task_id, url=task.url, group="uji", status=status, accessed_at=accessed,
        http_status=200, sha256=sha, size_bytes=100, path=f"D:/data/mentah/uji/2026-12-11/{name}",
        etag='"e"', content_type="text/csv",
    )
    records = tuple(Record("fasilitas", {"k": i}) for i in range(rows))
    return TaskResult(task, artifact, records, source(name), tuple(dropped), {"penulis": "Tim"})


def blocked(name, status, detail="alasan", requested="jenis data"):
    task = FetchTask(url=f"https://x.id/{name}", group="uji", filename=name, requested_data=requested)
    artifact = RawArtifact(task_id=task.task_id, url=task.url, group="uji", status=status,
                           accessed_at="2026-12-11T10:00:00Z", detail=detail, http_status=403)
    return TaskResult(task, artifact)


def test_urutan_hasil_tidak_mempengaruhi_manifes():
    results = [fetched("b.csv"), fetched("a.csv"), blocked("z.tif", Status.PERLU_AKUN),
               blocked("y.tif", Status.DILARANG_ROBOTS)]
    one = dump_manifest(build_manifest("uji", results))
    two = dump_manifest(build_manifest("uji", list(reversed(results))))
    assert one == two
    manifest = json.loads(one)
    assert [row["nama"] for row in manifest["berkas"]] == ["a.csv", "b.csv"]
    assert [row["tugas"] for row in manifest["kesenjangan"]] == ["y.tif", "z.tif"]


def test_bytes_kanonis_lf_utf8_kunci_terurut_dan_tanpa_waktu_run():
    data = dump_manifest(build_manifest("uji", [fetched("a.csv")]))
    assert data.endswith(b"}\n") and b"\r" not in data
    manifest = json.loads(data)
    assert list(manifest) == sorted(manifest)
    assert json.dumps(manifest, sort_keys=True, ensure_ascii=False, indent=2).encode() + b"\n" == data
    assert "T10:00:00" not in data.decode("utf-8"), "hanya tanggal akses, bukan jam"


def test_isi_entri_berkas_lengkap():
    entry = build_manifest("uji", [fetched("a.csv", dropped=["nik", "nama_siswa"])])["berkas"][0]
    assert entry["nama"] == "a.csv" and entry["url"] == "https://x.id/a.csv"
    assert entry["sha256"] == "a" * 64 and entry["ukuran_byte"] == 100
    assert entry["tanggal_akses"] == "2026-12-11" and entry["lisensi"] == "CC-BY-4.0"
    assert entry["status_verifikasi"] == "unverified" and entry["kelas_bukti"] == "observation"
    assert entry["jumlah_baris"] == 2 and entry["kolom_pribadi_dibuang"] == ["nama_siswa", "nik"]
    assert entry["atribusi"] == {"penulis": "Tim"} and entry["source_record"]["source_id"] == "UJI-a.csv"


def test_kesenjangan_memuat_jenis_data_dan_tindakan_pemilik():
    manifest = build_manifest("uji", [blocked("dem.tif", Status.PERLU_AKUN, "http_403", "DEMNAS lembar Kendal")])
    (gap,) = manifest["kesenjangan"]
    assert gap["jenis_data_diminta"] == "DEMNAS lembar Kendal" and gap["status"] == "perlu_akun"
    assert gap["alasan"] == "http_403" and "manual" in gap["tindakan_pemilik"]
    assert manifest["berkas"] == []
    assert manifest["ringkasan"] == {"jumlah_berkas": 0, "jumlah_kesenjangan": 1, "jumlah_baris": 0,
                                     "per_status": {"perlu_akun": 1}}


def test_nama_berkas_ganda_dan_status_tanpa_sourcerecord_ditolak():
    with pytest.raises(ValueError, match="nama berkas yang sama"):
        build_manifest("uji", [fetched("a.csv"), fetched("a.csv")])
    broken = fetched("a.csv")
    with pytest.raises(ValueError):
        build_manifest("uji", [TaskResult(broken.task, broken.artifact, (), None)])


def test_write_manifest_atomik_dan_idempoten(tmp_path):
    path = tmp_path / "dalam" / "uji.manifest.json"
    manifest = build_manifest("uji", [fetched("a.csv")])
    assert write_manifest(manifest, path) is True
    stamp = path.stat().st_mtime_ns
    assert write_manifest(deepcopy(manifest), path) is False
    assert path.stat().st_mtime_ns == stamp
    assert load_manifest(path) == manifest
    assert not list(path.parent.glob("*.tmp"))
    assert load_manifest(tmp_path / "tidak-ada.json") is None


def test_diff_tanpa_perubahan_mengabaikan_tanggal_akses():
    old = build_manifest("uji", [fetched("a.csv", accessed="2026-12-11T10:00:00Z")])
    new = build_manifest("uji", [fetched("a.csv", accessed="2027-01-05T08:00:00Z")])
    assert old != new
    diff = diff_manifest(old, new)
    assert not diff.berbeda and not diff.snapshot_baru
    assert diff.ringkas() == "Tidak ada perubahan sumber (tanggal akses diabaikan)."


def test_diff_berkas_baru_hilang_dan_berubah_terbaca():
    old = build_manifest("uji", [fetched("a.csv"), fetched("lama.csv")])
    new = build_manifest("uji", [fetched("a.csv", sha="b" * 64, rows=5), fetched("baru.csv")])
    diff = diff_manifest(old, new)
    assert diff.ditambah == ["baru.csv"] and diff.dihapus == ["lama.csv"]
    assert diff.snapshot_baru
    assert {(c["nama"], c["kolom"]) for c in diff.berubah} == {
        ("a.csv", "sha256"), ("a.csv", "jumlah_baris")}
    text = diff.ringkas()
    assert "Berkas baru: baru.csv" in text and "Berkas hilang: lama.csv" in text
    assert f"sha256: {'a' * 64!r} -> {'b' * 64!r}" in text
    assert "terbitkan snapshot baru" in text


def test_perubahan_metadata_saja_bukan_snapshot_baru():
    old = build_manifest("uji", [fetched("a.csv")])
    changed = fetched("a.csv")
    changed = TaskResult(changed.task, changed.artifact, changed.records,
                         {**changed.source_record, "license": "CC0-1.0"}, (), changed.attribution)
    diff = diff_manifest(old, build_manifest("uji", [changed]))
    assert diff.berbeda and not diff.snapshot_baru
    assert {c["kolom"] for c in diff.berubah} == {"lisensi", "source_record.license"}


def test_diff_kesenjangan_baru_hilang_dan_berubah():
    old = build_manifest("uji", [blocked("a", Status.PERLU_AKUN), blocked("b", Status.GAGAL)])
    new = build_manifest("uji", [blocked("a", Status.DILARANG_ROBOTS), blocked("c", Status.GAGAL)])
    diff = diff_manifest(old, new)
    assert [g["tugas"] for g in diff.kesenjangan_baru] == ["c"]
    assert [g["tugas"] for g in diff.kesenjangan_hilang] == ["b"]
    assert {(c["tugas"], c["kolom"], c["lama"], c["baru"]) for c in diff.kesenjangan_berubah} >= {
        ("a", "status", "perlu_akun", "dilarang_robots")}
    assert not diff.snapshot_baru
    text = diff.ringkas()
    assert "Kesenjangan baru: c (gagal)" in text and "Kesenjangan tertutup: b (gagal)" in text


def test_diff_kelompok_berbeda_ditolak():
    with pytest.raises(ValueError):
        diff_manifest(build_manifest("a", []), build_manifest("b", []))
