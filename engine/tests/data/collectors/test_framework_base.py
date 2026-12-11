import csv
from hashlib import sha256
import io
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from kendal.contract import canonical_hash, validate
from kendal.data import import_snapshot, require_exportable
from kendal.data.collectors import (
    Collector, FetchTask, HttpClient, Record, Status, build_source_record, dump_manifest,
    run_collector,
)
from test_framework_support import FakeClock, Site, no_network, write_allowlist  # noqa: F401

pytestmark = pytest.mark.usefixtures("no_network")

HOST = "https://data.example.go.id"
SD = b"nama,alamat,kapasitas\nSD 1,Jl. A,200\nSD 2,Jl. B,150\n"


class CsvCollector(Collector):
    group = "uji"

    def __init__(self, client, tasks):
        super().__init__(client)
        self.tasks = tasks

    def plan(self):
        return list(self.tasks)

    def normalize(self, artifact):
        text = artifact.file_path.read_text(encoding="utf-8")
        return [Record("fasilitas", row, artifact.task_id, f"baris {i}")
                for i, row in enumerate(csv.DictReader(io.StringIO(text)), start=2)]

    def provenance(self, artifact):
        return build_source_record(
            artifact, source_id=f"UJI-{Path(artifact.path).stem}", publisher="Penerbit Uji",
            title=f"Dataset {Path(artifact.path).name}", locator="berkas penuh",
            observed_period="2025", geography_id="33.24", original_unit="campuran",
            license="CC-BY-4.0",
        )

    def attribution(self, artifact):
        return {"penulis": "Tim Uji"}


@pytest.fixture
def env(tmp_path):
    clock = FakeClock()
    site = Site(clock)
    data = tmp_path / "data"
    client = HttpClient(data, transport=site.transport, clock=clock.now, sleep=clock.sleep,
                        allowlist_path=write_allowlist(tmp_path / "allowlist.json"))
    return SimpleNamespace(clock=clock, site=site, data=data, client=client,
                           manifest=tmp_path / "keluaran" / "uji.manifest.json")


def fetch_task(path, **kwargs):
    return FetchTask(url=HOST + path, group="uji", filename=path.strip("/"), **kwargs)


def test_collector_abstrak_tidak_dapat_dibuat_langsung():
    with pytest.raises(TypeError):
        Collector()  # noqa
    with pytest.raises(RuntimeError):
        CsvCollector(None, [fetch_task("/sd.csv")]).fetch(fetch_task("/sd.csv"))


def test_task_id_bawaan_dan_artefak_dapat_diserialkan():
    task = FetchTask(url=HOST + "/x.csv", group="uji")
    assert task.task_id == HOST + "/x.csv"
    assert FetchTask(url="u", group="uji", filename="f.csv").task_id == "f.csv"


def test_provenance_sesuai_sourcerecord_v1_dan_snapshot_v1(env):
    env.site.body("/sd.csv", SD)
    result = run_collector(CsvCollector(env.client, [fetch_task("/sd.csv")]))
    (item,) = result.results
    record = item.source_record
    validate("SourceRecord", record)
    assert record["source_uri"] == HOST + "/sd.csv"
    assert record["sha256"] == sha256(SD).hexdigest() == item.artifact.sha256
    assert record["accessed_date"] == item.artifact.accessed_at[:10]
    assert record["verification_status"] == "unverified"
    snapshot = {
        "snapshot_id": "uji-snapshot", "source_records": [record],
        "acquired_at": item.artifact.accessed_at, "publication_cutoff": record["accessed_date"],
        "license_scope": "public", "geography_version": "kendal-demo-v1",
    }
    snapshot["manifest_hash"] = canonical_hash(snapshot)
    imported = import_snapshot(snapshot, artifacts={"UJI-sd": item.artifact.file_path.read_bytes()})
    assert require_exportable(imported.as_dict())[0]["source_id"] == "UJI-sd"


def test_build_source_record_menolak_nilai_di_luar_kontrak(env):
    env.site.body("/sd.csv", SD)
    artifact = env.client.get(fetch_task("/sd.csv"))
    with pytest.raises(ValueError):
        build_source_record(
            artifact, source_id="UJI-1", publisher="P", title="T", locator="L", observed_period="2025",
            geography_id="33.24", original_unit="u", license="CC0-1.0", evidence_class="karangan")
    with pytest.raises(ValueError):
        build_source_record(
            artifact, source_id="tidak sah!", publisher="P", title="T", locator="L",
            observed_period="2025", geography_id="33.24", original_unit="u", license="CC0-1.0")


def test_kolom_pribadi_dibuang_dan_tercatat_di_manifes(env):
    pribadi = (b"nama_siswa,NIK,nama,alamat,kapasitas\nSiti,3324000000000001,SD 1,Jl. A,200\n"
               b"Budi,3324000000000002,SD 2,Jl. B,150\n")
    env.site.body("/siswa.csv", pribadi)
    env.client.pii_gate = False  # lapis kedua: gerbang klien diuji di test_kendal_v4_ks10_rev_privasi.py
    result = run_collector(CsvCollector(env.client, [fetch_task("/siswa.csv")]), manifest_path=env.manifest)
    rows = [dict(r.values) for r in result.results[0].records]
    assert rows == [
        {"nama": "SD 1", "alamat": "Jl. A", "kapasitas": "200"},
        {"nama": "SD 2", "alamat": "Jl. B", "kapasitas": "150"},
    ]
    manifest = json.loads(env.manifest.read_text(encoding="utf-8"))
    assert manifest["kolom_pribadi_dibuang"] == [{"berkas": "siswa.csv", "kolom": ["NIK", "nama_siswa"]}]
    assert manifest["berkas"][0]["jumlah_baris"] == 2
    assert "3324000000000001" not in env.manifest.read_text(encoding="utf-8")


def test_status_campuran_menjadi_berkas_dan_kesenjangan(env):
    env.site.robots("User-agent: *\nDisallow: /api/")
    env.site.body("/sd.csv", SD)
    env.site.body("/api/data.json", b"{}")
    env.site.route("/dem.tif", lambda r: httpx.Response(403))
    env.site.route("/hilang.csv", lambda r: httpx.Response(404))
    tasks = [
        fetch_task("/sd.csv"),
        fetch_task("/api/data.json", requested_data="Daftar fasilitas dari portal"),
        fetch_task("/dem.tif", requested_data="DEMNAS 8 m lembar Kendal"),
        fetch_task("/hilang.csv"),
        fetch_task("/opd.csv", license="referensi_saja", license_allows_fetch=False,
                   requested_data="Dataset OPD tanpa lisensi"),
    ]
    result = run_collector(CsvCollector(env.client, tasks), manifest_path=env.manifest)
    statuses = {r.task.filename: r.artifact.status for r in result.results}
    assert statuses == {
        "sd.csv": Status.DIAMBIL, "api/data.json": Status.DILARANG_ROBOTS,
        "dem.tif": Status.PERLU_AKUN, "hilang.csv": Status.GAGAL, "opd.csv": Status.DILEWATI_LISENSI,
    }
    assert "/opd.csv" not in env.site.paths() and "/api/data.json" not in env.site.paths()
    manifest = result.manifest
    assert [row["nama"] for row in manifest["berkas"]] == ["sd.csv"]
    gaps = {row["tugas"]: row for row in manifest["kesenjangan"]}
    assert gaps["dem.tif"]["status"] == "perlu_akun"
    assert gaps["dem.tif"]["jenis_data_diminta"] == "DEMNAS 8 m lembar Kendal"
    assert gaps["api/data.json"]["status"] == "dilarang_robots"
    assert gaps["opd.csv"]["status"] == "dilewati_lisensi"
    assert gaps["hilang.csv"]["status"] == "gagal" and gaps["hilang.csv"]["alasan"] == "http_404"
    assert manifest["ringkasan"]["per_status"] == {
        "dilarang_robots": 1, "dilewati_lisensi": 1, "gagal": 1, "perlu_akun": 1}
    assert result.by_status(Status.DIAMBIL)[0].records[0].values["nama"] == "SD 1"


@pytest.mark.parametrize("mode", ["304", "etag", "hash"])
def test_run_ulang_tanpa_perubahan_manifes_byte_identik(env, mode):
    def handler(request):
        headers = {} if mode == "hash" else {"etag": '"v1"'}
        if mode == "304" and request.headers.get("if-none-match") == '"v1"':
            return httpx.Response(304)
        return httpx.Response(200, content=SD, headers=headers)

    env.site.route("/sd.csv", handler)
    collector = CsvCollector(env.client, [fetch_task("/sd.csv")])
    first = run_collector(collector, manifest_path=env.manifest)
    first_bytes = env.manifest.read_bytes()
    raw = Path(first.results[0].artifact.path)
    stat = raw.stat().st_mtime_ns
    second = run_collector(collector, manifest_path=env.manifest)
    assert second.results[0].artifact.status is Status.TIDAK_BERUBAH
    assert env.manifest.read_bytes() == first_bytes == dump_manifest(first.manifest)
    assert second.manifest_changed is False and second.diff.berbeda is False
    assert raw.stat().st_mtime_ns == stat
    assert [r.values for r in second.results[0].records] == [r.values for r in first.results[0].records]


def test_hari_berikutnya_hanya_tanggal_akses_yang_berubah(env):
    env.site.body("/sd.csv", SD, etag='"v1"')
    collector = CsvCollector(env.client, [fetch_task("/sd.csv")])
    run_collector(collector, manifest_path=env.manifest)
    env.clock.advance(86400)
    second = run_collector(collector, manifest_path=env.manifest)
    assert second.results[0].artifact.status is Status.TIDAK_BERUBAH
    assert second.diff.berbeda is False and second.diff.snapshot_baru is False
    assert second.manifest_changed is True
    assert second.manifest["berkas"][0]["tanggal_akses"] == "2026-12-12"


def test_sumber_berubah_memberi_diff_terbaca_dan_snapshot_baru(env):
    env.site.body("/sd.csv", SD, etag='"v1"')
    collector = CsvCollector(env.client, [fetch_task("/sd.csv")])
    first = run_collector(collector, manifest_path=env.manifest)
    env.site.body("/sd.csv", SD + b"SD 3,Jl. C,100\n", etag='"v2"')
    env.clock.advance(86400)
    second = run_collector(collector, manifest_path=env.manifest)
    assert second.results[0].artifact.status is Status.DIAMBIL
    diff = second.diff
    assert diff.berbeda and diff.snapshot_baru
    columns = {change["kolom"] for change in diff.berubah}
    assert {"sha256", "ukuran_byte", "etag", "jumlah_baris"} <= columns
    assert "tanggal_akses" not in columns
    text = diff.ringkas()
    assert "Berkas berubah: sd.csv - sha256:" in text
    assert first.results[0].artifact.sha256 in text and second.results[0].artifact.sha256 in text
    assert "terbitkan snapshot baru" in text
    assert second.manifest["berkas"][0]["jumlah_baris"] == 3


def test_manifes_tidak_ditulis_tanpa_manifest_path(env, tmp_path):
    env.site.body("/sd.csv", SD)
    before = sorted(p for p in tmp_path.rglob("*.manifest.json"))
    result = run_collector(CsvCollector(env.client, [fetch_task("/sd.csv")]))
    assert result.manifest_changed is False and result.diff is None
    assert sorted(p for p in tmp_path.rglob("*.manifest.json")) == before


def test_atribusi_kolektor_masuk_manifes(env):
    env.site.body("/sd.csv", SD)
    result = run_collector(CsvCollector(env.client, [fetch_task("/sd.csv")]))
    assert result.manifest["berkas"][0]["atribusi"] == {"penulis": "Tim Uji"}
