"""Kerangka kolektor data Sandbox Kendal v2 (KS-10): kelas dasar dan ``run_collector``.

Catatan desain (antarmuka)
--------------------------
Alur satu kolektor: ``plan() -> list[FetchTask]``, lalu untuk tiap tugas
``fetch(task) -> RawArtifact``, ``normalize(artifact) -> list[Record]`` dan
``provenance(artifact) -> SourceRecord`` (kamus yang lolos ``kendal.contract.validate
("SourceRecord", ...)``, bentuk v1 beku). Lima kolektor kelompok (statistik, fasilitas,
jaringan, ekonomi, regulasi) hanya mengisi ``plan``, ``normalize`` dan ``provenance``;
``fetch`` bawaan memakai klien bersama ``kendal.data.collectors.http.HttpClient``.

``run_collector`` menjalankan alur itu, memaksa pemeriksa kolom pribadi pada setiap
``Record`` (kolektor tidak dapat lupa), mengumpulkan kesenjangan, dan membangun manifes
ringkas (lihat ``manifest.py``). Kerangka TIDAK menulis ke ``contracts/kendal/sumber``;
pemanggil memberi ``manifest_path``.

Status hasil per tugas (``Status``): ``diambil``, ``tidak_berubah`` (304 atau ETag/isi sama),
``dilarang_robots``, ``perlu_akun`` (401/403, halaman login atau CAPTCHA), ``gagal`` dan
``dilewati_lisensi`` (tugas bertanda ``license_allows_fetch=False``, tidak ada permintaan).
Penegakan allowlist menambah ``domain_tidak_diizinkan``, ``domain_ditahan``,
``allowlist_belum_disetujui`` dan ``kontak_belum_ditetapkan`` (lihat ``http.py``); semuanya
menjadi kesenjangan di manifes.
Hanya ``diambil`` dan ``tidak_berubah`` diteruskan ke ``normalize`` dan ``provenance``.
Tugas lain menjadi kesenjangan di manifes beserta jenis data yang diminta dari pemilik
(``FetchTask.requested_data``).

Tata letak data: ``SANDBOX_DATA_DIR`` (bawaan ``E:\\sandbox-kendal\\data-kendal``, dibaca saat
dipanggil, bukan saat impor) berisi ``mentah/<kelompok>/<YYYY-MM-DD>/``, ``log/`` dan
``.kunci/``. Unduhan tak tepercaya: kerangka tidak pernah mengeksekusi atau meng-import isinya.
"""

from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from enum import StrEnum
import os
from pathlib import Path
import time

DEFAULT_DATA_DIR = Path(r"E:\sandbox-kendal\data-kendal")


def resolve_data_dir(override=None):
    """``override`` bila ada, lalu ``SANDBOX_DATA_DIR``, lalu direktori bawaan proyek."""
    if override is not None:
        return Path(override)
    env = os.environ.get("SANDBOX_DATA_DIR")
    return Path(env) if env else DEFAULT_DATA_DIR


class Status(StrEnum):
    DIAMBIL = "diambil"
    TIDAK_BERUBAH = "tidak_berubah"
    DILARANG_ROBOTS = "dilarang_robots"
    PERLU_AKUN = "perlu_akun"
    GAGAL = "gagal"
    DILEWATI_LISENSI = "dilewati_lisensi"
    # Penegakan allowlist (contracts/kendal/sumber/allowlist.json); tidak ada permintaan jaringan.
    DOMAIN_TIDAK_DIIZINKAN = "domain_tidak_diizinkan"
    DOMAIN_DITAHAN = "domain_ditahan"
    ALLOWLIST_BELUM_DISETUJUI = "allowlist_belum_disetujui"
    KONTAK_BELUM_DITETAPKAN = "kontak_belum_ditetapkan"
    # Isi memuat data pribadi: tidak disimpan di mentah/, hanya metadata di karantina/.
    DITOLAK = "ditolak"


USABLE_STATUSES = frozenset({Status.DIAMBIL, Status.TIDAK_BERUBAH})


def utc_iso(epoch):
    """Detik epoch menjadi ``YYYY-MM-DDTHH:MM:SSZ`` (UTC)."""
    return datetime.fromtimestamp(epoch, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@dataclass(frozen=True)
class FetchTask:
    """Satu unduhan yang direncanakan kolektor."""

    url: str
    group: str
    task_id: str = ""
    filename: str | None = None
    description: str = ""
    requested_data: str = ""
    license: str | None = None
    license_allows_fetch: bool = True
    params: Mapping = field(default_factory=dict)

    def __post_init__(self):
        if not self.task_id:
            object.__setattr__(self, "task_id", self.filename or self.url)


@dataclass(frozen=True)
class RawArtifact:
    """Hasil satu tugas pengambilan. ``path`` menunjuk berkas mentah bila ada."""

    task_id: str
    url: str
    group: str
    status: Status
    accessed_at: str
    http_status: int | None = None
    final_url: str | None = None
    sha256: str | None = None
    size_bytes: int | None = None
    path: str | None = None
    etag: str | None = None
    last_modified: str | None = None
    content_type: str | None = None
    robots: str = "tidak_diperiksa"
    detail: str = ""
    delay_used: float | None = None

    def to_dict(self):
        data = {key: getattr(self, key) for key in self.__dataclass_fields__}
        data["status"] = self.status.value
        return data

    @property
    def accessed_date(self):
        return self.accessed_at[:10]

    @property
    def file_path(self):
        return Path(self.path) if self.path else None


@dataclass(frozen=True)
class Record:
    """Satu rekaman ternormalisasi. ``values`` tidak boleh memuat kolom pribadi."""

    kind: str
    values: Mapping
    task_id: str = ""
    locator: str = ""
    reason_codes: tuple = ()


@dataclass(frozen=True)
class TaskResult:
    task: FetchTask
    artifact: RawArtifact
    records: tuple = ()
    source_record: dict | None = None
    personal_dropped: tuple = ()
    attribution: dict = field(default_factory=dict)


@dataclass(frozen=True)
class RunResult:
    group: str
    results: tuple
    manifest: dict
    manifest_changed: bool = False
    diff: object = None

    def by_status(self, status):
        return [r for r in self.results if r.artifact.status == status]


def build_source_record(artifact, *, source_id, publisher, title, locator, observed_period,
                        geography_id, original_unit, license, evidence_class="observation",
                        verification_status="unverified", access="public", release_date=None,
                        transformation=None):
    """Susun SourceRecord v1 dari artefak dan validasi terhadap skema beku.

    ``source_uri`` = URL yang diminta, ``accessed_date`` = tanggal akses UTC artefak,
    ``sha256`` = hash berkas mentah. Default konservatif: ``unverified``.
    """
    from kendal.contract import validate

    record = {
        "source_id": source_id,
        "publisher": publisher,
        "title": title,
        "source_uri": artifact.url,
        "locator": locator,
        "observed_period": observed_period,
        "accessed_date": artifact.accessed_date,
        "geography_id": geography_id,
        "original_unit": original_unit,
        "evidence_class": evidence_class,
        "verification_status": verification_status,
        "license": license,
        "access": access,
    }
    if release_date is not None:
        record["release_date"] = release_date
    if artifact.sha256 is not None:
        record["sha256"] = artifact.sha256
    if transformation is not None:
        record["transformation"] = transformation
    return validate("SourceRecord", record)


class Collector(ABC):
    """Kelas dasar kolektor. Subkelas menetapkan ``group`` dan mengisi tiga metode abstrak."""

    group: str = ""
    personal_context: str = "fasilitas"
    personal_allow: tuple = ()
    personal_extra_patterns: tuple = ()

    def __init__(self, client=None):
        self.client = client

    @abstractmethod
    def plan(self):
        """Daftar ``FetchTask`` yang diperlukan kolektor ini."""

    def fetch(self, task):
        """Ambil satu tugas lewat klien bersama. Boleh ditimpa subkelas bila perlu."""
        if self.client is None:
            raise RuntimeError("Kolektor membutuhkan klien HTTP untuk fetch")
        return self.client.get(task)

    @abstractmethod
    def normalize(self, artifact):
        """Baca berkas mentah ``artifact`` (sebagai data) menjadi daftar ``Record``."""

    @abstractmethod
    def provenance(self, artifact):
        """SourceRecord v1 untuk artefak (lihat ``build_source_record``)."""

    def attribution(self, artifact):
        """Atribusi tambahan sesuai syarat sumber (mis. penulis BPS). Bawaan kosong."""
        return {}


def _skipped(task, status, detail, clock):
    return RawArtifact(
        task_id=task.task_id, url=task.url, group=task.group, status=status,
        accessed_at=utc_iso(clock()), detail=detail,
    )


def run_collector(collector, *, manifest_path=None, clock=time.time):
    """Jalankan plan -> fetch -> normalize -> provenance dan bangun manifes.

    Bila ``manifest_path`` diberikan dan sudah ada, ``RunResult.diff`` berisi
    ``diff_manifest(lama, baru)`` dan manifes baru ditulis (hanya bila isinya berbeda).
    Pengecualian dari ``normalize``/``provenance`` tidak ditelan: itu cacat kolektor.
    """
    from .manifest import build_manifest, diff_manifest, load_manifest, write_manifest
    from .privacy import strip_personal_columns

    results = []
    for task in collector.plan():
        if not task.license_allows_fetch:
            artifact = _skipped(task, Status.DILEWATI_LISENSI,
                                "lisensi tidak mengizinkan pengambilan otomatis", clock)
        else:
            artifact = collector.fetch(task)
        records, source, dropped, attribution = (), None, (), {}
        if artifact.status in USABLE_STATUSES and artifact.path:
            raw_records = list(collector.normalize(artifact))
            rows, dropped = strip_personal_columns(
                [r.values for r in raw_records], context=collector.personal_context,
                allow=collector.personal_allow, extra_patterns=collector.personal_extra_patterns,
            )
            records = tuple(replace(r, values=row) for r, row in zip(raw_records, rows))
            source = collector.provenance(artifact)
            attribution = dict(collector.attribution(artifact) or {})
        results.append(TaskResult(task, artifact, records, source, tuple(dropped), attribution))

    group = collector.group
    manifest = build_manifest(group, results)
    diff, changed = None, False
    if manifest_path is not None:
        previous = load_manifest(manifest_path)
        if previous is not None:
            diff = diff_manifest(previous, manifest)
        changed = write_manifest(manifest, manifest_path)
    return RunResult(group, tuple(results), manifest, changed, diff)
