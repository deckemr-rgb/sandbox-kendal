"""Akses data lokal yang diwarisi untuk kolektor statistik (KS-11): paket BPS, atlas, kontrak.

Catatan desain
--------------
Protokol kolektor butir 1 dan 13: data mentah lokal diperiksa lebih dahulu (hanya dibaca) dan
dicatat sebagai SourceRecord dengan penerbit asli. Berkas lokal diberi URL logis
``lokal:<alias>/<jalur relatif>`` (bukan jalur absolut mesin) sehingga manifes yang dikomit
portabel. Tiga alias:

* ``paket-bps``  : ``SANDBOX_BPS_PACKAGES`` (bawaan ``hasil-bps/kendal/2021-2025``), isinya
  direktori job bernomor. Job dipilih dari yang terbesar dan WAJIB lolos
  ``service.bps_source.import_package`` (checksum berkas, identitas snapshot, wilayah 3324).
* ``atlas``      : ``ATLAS_KENDAL_RUNTIME`` (bawaan ``E:/atlas-kendal-runtime``), hanya dibaca.
* ``kontrak``    : akar repo (``contracts/county/geography-index.json``).

Berkas lokal disalin (staging) ke ``<SANDBOX_DATA_DIR>/mentah/<kelompok>/<tanggal>/<nama>``
seperti unduhan, dengan hash; salinan dengan isi sama yang sudah ada menghasilkan
``tidak_berubah`` dan tidak menulis ulang. Tanggal akses artefak lokal adalah tanggal akses asli
sumbernya (bukan hari ini) supaya manifes tidak berubah antarhari.
"""

import csv
from datetime import datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from ..base import RawArtifact, Status, resolve_data_dir, utc_iso

REPO_ROOT = Path(__file__).resolve().parents[6]
DEFAULT_ATLAS = Path(r"E:\atlas-kendal-runtime")
DEFAULT_PDFTOTEXT = Path(r"E:\atlas-kendal-runtime\alat\gis\Library\bin\pdftotext.exe")
ALIAS = ("paket-bps", "atlas", "kontrak")
_JOB = re.compile(r"[0-9]+")
_SAFE = re.compile(r"[A-Za-z0-9._-]+")


class LokalError(Exception):
    """Berkas atau paket lokal tidak dapat dipakai; ``args[0]`` adalah kode alasan."""


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


class Roots:
    """Akar tiga alias lokal. Dapat disuntik (tes memakai ``tmp_path``)."""

    def __init__(self, paket_bps=None, atlas=None, kontrak=None):
        self.paket_bps = Path(paket_bps) if paket_bps else self._paket_dari_lingkungan()
        self.atlas = Path(atlas) if atlas else Path(os.environ.get("ATLAS_KENDAL_RUNTIME") or DEFAULT_ATLAS)
        self.kontrak = Path(kontrak) if kontrak else REPO_ROOT

    @staticmethod
    def _paket_dari_lingkungan():
        env = os.environ.get("SANDBOX_BPS_PACKAGES")
        return Path(env) if env else REPO_ROOT / "hasil-bps" / "kendal" / "2021-2025"

    def base(self, alias):
        if alias not in ALIAS:
            raise LokalError(f"alias_lokal_tidak_dikenal:{alias}")
        return {"paket-bps": self.paket_bps, "atlas": self.atlas, "kontrak": self.kontrak}[alias]

    def resolve(self, logical_url):
        """``lokal:<alias>/<rel>`` menjadi jalur nyata; menolak keluar dari akar."""
        if not logical_url.startswith("lokal:"):
            raise LokalError("bukan_url_lokal")
        alias, _, rel = logical_url[len("lokal:"):].partition("/")
        base = self.base(alias).resolve()
        target = (base / rel).resolve()
        if not rel or not target.is_relative_to(base):
            raise LokalError("jalur_lokal_keluar_dari_akar")
        return target


def logical_url(alias, *parts):
    return "lokal:" + "/".join((alias, *parts))


# -- paket BPS ---------------------------------------------------------------------------


def _bps_source():
    try:
        from service import bps_source
    except ImportError as exc:  # service/ ada di akar repo; pythonpath proyek memuatnya
        raise LokalError("service.bps_source_tidak_dapat_diimpor") from exc
    return bps_source


def pilih_paket(root):
    """Job terbesar yang lolos ``import_package``. Mengembalikan ``(job_dir, ringkasan, ditolak)``.

    ``ditolak`` memetakan nama job ke pesan galat (dilaporkan, tidak disembunyikan).
    """
    root = Path(root)
    bps = _bps_source()
    rejected = {}
    jobs = sorted((p for p in root.iterdir() if p.is_dir() and _JOB.fullmatch(p.name)),
                  key=lambda p: int(p.name), reverse=True) if root.is_dir() else []
    for job in jobs:
        manifest = job / "manifest.json"
        if not manifest.is_file():
            rejected[job.name] = "manifest_tidak_ada"
            continue
        try:
            summary = bps.import_package(manifest)
        except Exception as exc:  # noqa: BLE001 - alasan dicatat apa adanya
            rejected[job.name] = f"{type(exc).__name__}: {exc}"[:300]
            continue
        return job, summary, rejected
    raise LokalError("paket_bps_tidak_ada_yang_lolos_verifikasi:" + json.dumps(rejected, sort_keys=True))


def baca_csv(path):
    return list(csv.DictReader(io.StringIO(Path(path).read_bytes().decode("utf-8"))))


class Paket:
    """Paket BPS terverifikasi: tabel observasi, sumber dan cakupan."""

    def __init__(self, job_dir, summary):
        self.dir = Path(job_dir)
        self.job = self.dir.name
        self.summary = summary
        self.observasi = baca_csv(self.dir / "observasi.csv")
        self.sumber = {row["source_id"]: row for row in baca_csv(self.dir / "sumber.csv")}
        self.cakupan = baca_csv(self.dir / "cakupan.csv")
        self.manifest = json.loads((self.dir / "manifest.json").read_text(encoding="utf-8"))
        laporan = self.dir / "laporan.md"
        self.laporan = laporan.read_text(encoding="utf-8") if laporan.is_file() else ""

    def baris(self, indicator, **filters):
        return [r for r in self.observasi if r["indicator"] == indicator
                and all(r.get(k) == v for k, v in filters.items())]


# -- staging -----------------------------------------------------------------------------

GROUP = "statistik"


def _latest_staged(data_dir, group, filename, sha):
    base = Path(data_dir) / "mentah" / group
    if not base.is_dir():
        return None
    for day in sorted((p for p in base.iterdir() if p.is_dir()), reverse=True):
        candidate = day / filename
        if candidate.is_file() and sha256_file(candidate) == sha:
            return candidate
    return None


def stage_file(source, *, filename, data_dir, group=GROUP, today):
    """Salin ``source`` ke direktori mentah. Mengembalikan ``(path, diambil_baru)``."""
    sha = sha256_file(source)
    existing = _latest_staged(data_dir, group, filename, sha)
    if existing is not None:
        return existing, False, sha
    folder = Path(data_dir) / "mentah" / group / today
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / filename
    temp = folder / (filename + ".part")
    shutil.copyfile(source, temp)
    os.replace(temp, target)
    return target, True, sha


def artifact_lokal(task, roots, *, data_dir=None, accessed_at, clock, group=GROUP):
    """Ambil berkas lokal sebagai ``RawArtifact`` (tidak melempar; alasan di ``detail``)."""
    data_dir = resolve_data_dir(data_dir)

    def failed(detail):
        return RawArtifact(task_id=task.task_id, url=task.url, group=task.group, status=Status.GAGAL,
                           accessed_at=utc_iso(clock()), detail=detail)

    try:
        source = roots.resolve(task.url)
    except LokalError as exc:
        return failed(str(exc))
    if not source.is_file():
        return failed("berkas_lokal_tidak_ada")
    filename = task.filename or source.name
    if not _SAFE.fullmatch(filename):
        return failed("nama_berkas_tidak_aman")
    today = utc_iso(clock())[:10]
    path, fresh, sha = stage_file(source, filename=filename, data_dir=data_dir, group=group, today=today)
    return RawArtifact(
        task_id=task.task_id, url=task.url, group=task.group,
        status=Status.DIAMBIL if fresh else Status.TIDAK_BERUBAH,
        accessed_at=accessed_at or utc_iso(source.stat().st_mtime), final_url=task.url, sha256=sha,
        size_bytes=path.stat().st_size, path=str(path), robots="tidak_berlaku_lokal",
        detail="berkas lokal diwarisi (hanya dibaca)",
    )


# -- pdftotext ---------------------------------------------------------------------------


def pdftotext_candidates():
    """Alat ``pdftotext`` yang mungkin: ``BPS_PDFTOTEXT``, alat atlas, lalu PATH (tanpa duplikat)."""
    found = []
    for item in (os.environ.get("BPS_PDFTOTEXT"), DEFAULT_PDFTOTEXT, shutil.which("pdftotext")):
        if item and Path(item).is_file() and Path(item) not in found:
            found.append(Path(item))
    return found


def pdftotext_path():
    candidates = pdftotext_candidates()
    return candidates[0] if candidates else None


def jalankan_pdftotext(build_args, *, timeout=120):
    """Jalankan kandidat ``pdftotext`` satu per satu sampai ada yang berhasil (kode 0).

    ``build_args(tool)`` mengembalikan argumen setelah nama alat. Mengembalikan ``stdout`` bytes.
    Versi alat berbeda mendukung opsi berbeda (``-bbox`` gagal pada sebagian), jadi kegagalan
    satu alat tidak menghentikan kandidat berikutnya.
    """
    candidates = pdftotext_candidates()
    if not candidates:
        raise LokalError("pdftotext_tidak_ada")
    last = "pdftotext_gagal"
    for tool in candidates:
        try:
            result = subprocess.run([str(tool), *build_args(tool)], capture_output=True, timeout=timeout, check=False)
        except subprocess.TimeoutExpired:
            last = "pdftotext_melewati_batas_waktu"
            continue
        if result.returncode == 0:
            return result.stdout
        last = f"pdftotext_gagal:{result.returncode}"
    raise LokalError(last)


def pdf_ke_teks(path, *, timeout=120):
    """Teks tata letak sebuah PDF lewat ``pdftotext`` (alat lokal; PDF diperlakukan sebagai data)."""
    out = jalankan_pdftotext(lambda tool: ["-layout", "-enc", "UTF-8", str(path), "-"], timeout=timeout)
    return out.decode("utf-8", errors="replace")


def tanggal_mtime(path):
    return datetime.fromtimestamp(Path(path).stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
