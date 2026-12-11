"""Manifes ringkas per kelompok kolektor (KS-10).

Catatan desain (format)
-----------------------
Manifes adalah JSON deterministik (kunci terurut, indentasi 2, ``ensure_ascii=False``, LF,
akhir berkas satu newline) yang dikomit oleh pemilik kelompok di
``contracts/kendal/sumber/<kelompok>.manifest.json``. Kerangka hanya menulis ke ``path`` yang
diberikan pemanggil.

::

    {
      "format": "kendal-sumber-manifest/1",
      "kelompok": "<kelompok>",
      "berkas": [                      # terurut (nama, url, tugas)
        {"nama", "url", "url_akhir", "sha256", "ukuran_byte", "tanggal_akses",
         "content_type", "etag", "last_modified", "lisensi", "status_verifikasi",
         "kelas_bukti", "jumlah_baris", "kolom_pribadi_dibuang", "tugas",
         "source_record": {...SourceRecord v1...}, "atribusi": {...}}
      ],
      "kolom_pribadi_dibuang": [{"berkas", "kolom": [...]}],
      "kesenjangan": [                 # dilarang_robots, perlu_akun, gagal, dilewati_lisensi
        {"tugas", "url", "status", "alasan", "http_status", "jenis_data_diminta",
         "tindakan_pemilik"}
      ],
      "ringkasan": {"jumlah_berkas", "jumlah_kesenjangan", "jumlah_baris", "per_status"}
    }

Idempotensi: manifes mendeskripsikan KEADAAN sumber, bukan hasil satu run, sehingga status
per run (``diambil`` vs ``tidak_berubah``) dan path direktori bertanggal tidak ikut. Satu-satunya
nilai bertanggal adalah ``tanggal_akses`` (dan ``source_record.accessed_date``). Run ulang
tanpa perubahan pada hari yang sama menghasilkan berkas byte-identik; pada hari lain hanya
tanggal akses yang berubah, dan ``diff_manifest`` mengabaikannya.

``diff_manifest(lama, baru)`` mengembalikan ``ManifestDiff``: berkas ditambah, dihapus,
berubah (per kolom: lama -> baru), kesenjangan baru/hilang/berubah. ``snapshot_baru`` benar
bila isi data berubah (berkas ditambah, dihapus, sha256 atau ukuran berubah) dan menjadi
penanda snapshot baru. ``ringkas()`` menghasilkan teks Indonesia yang terbaca.
"""

from dataclasses import dataclass, field
import json
import os
from pathlib import Path

from .base import Status

FORMAT = "kendal-sumber-manifest/1"
GAP_STATUSES = (
    Status.DILARANG_ROBOTS, Status.PERLU_AKUN, Status.GAGAL, Status.DILEWATI_LISENSI,
    Status.DOMAIN_TIDAK_DIIZINKAN, Status.DOMAIN_DITAHAN, Status.ALLOWLIST_BELUM_DISETUJUI,
    Status.KONTAK_BELUM_DITETAPKAN, Status.DITOLAK,
)
IGNORED_KEYS = frozenset({"tanggal_akses", "accessed_date"})
CONTENT_KEYS = ("sha256", "ukuran_byte")
_OWNER_ACTION = {
    Status.DILARANG_ROBOTS: "Minta unduhan manual atau izin tertulis dari pemilik data.",
    Status.PERLU_AKUN: "Pemilik akun mengunduh manual; manifes mencatat bahwa unduhan itu manual.",
    Status.GAGAL: "Periksa alamat sumber, ulangi nanti, atau minta unduhan manual dari pemilik.",
    Status.DILEWATI_LISENSI: "Minta izin tertulis penggunaan dari pemilik; berstatus referensi_saja.",
    Status.DOMAIN_TIDAK_DIIZINKAN: "Pemilik memutuskan apakah domain masuk allowlist; sementara minta unduhan manual.",
    Status.DOMAIN_DITAHAN: "Pemilik memutuskan mode domain di allowlist (syarat penggunaan belum diputuskan).",
    Status.ALLOWLIST_BELUM_DISETUJUI: "Pemilik menyetujui allowlist (approved_by) sebelum pengambilan langsung.",
    Status.DITOLAK: "Isi memuat data pribadi dan tidak disimpan; minta sumber teragregasi tanpa data pribadi dari pemilik.",
    Status.KONTAK_BELUM_DITETAPKAN: "Pemilik menetapkan kontak User-Agent di allowlist sebelum pengambilan langsung.",
}


def _entry(result):
    artifact, source = result.artifact, result.source_record
    return {
        "nama": Path(artifact.path).name,
        "url": artifact.url,
        "url_akhir": artifact.final_url or artifact.url,
        "sha256": artifact.sha256,
        "ukuran_byte": artifact.size_bytes,
        "tanggal_akses": artifact.accessed_date,
        "content_type": artifact.content_type,
        "etag": artifact.etag,
        "last_modified": artifact.last_modified,
        "lisensi": source["license"],
        "status_verifikasi": source["verification_status"],
        "kelas_bukti": source["evidence_class"],
        "jumlah_baris": len(result.records),
        "kolom_pribadi_dibuang": sorted(result.personal_dropped),
        "tugas": result.task.task_id,
        "source_record": source,
        "atribusi": result.attribution,
    }


def _gap(result):
    artifact, task = result.artifact, result.task
    return {
        "tugas": task.task_id,
        "url": task.url,
        "status": artifact.status.value,
        "alasan": artifact.detail,
        "http_status": artifact.http_status,
        "jenis_data_diminta": task.requested_data or task.description,
        "tindakan_pemilik": _OWNER_ACTION[artifact.status],
    }


def build_manifest(group, results):
    """Bangun kamus manifes dari daftar ``TaskResult``. Tidak menyentuh disk."""
    files, gaps = [], []
    for result in results:
        status = result.artifact.status
        if status in (Status.DIAMBIL, Status.TIDAK_BERUBAH) and result.source_record is not None:
            files.append(_entry(result))
        elif status in GAP_STATUSES:
            gaps.append(_gap(result))
        else:
            raise ValueError(f"Tugas {result.task.task_id} berstatus {status} tanpa SourceRecord")
    names = [row["nama"] for row in files]
    if len(names) != len(set(names)):
        raise ValueError("Dua tugas menghasilkan nama berkas yang sama; beri filename berbeda")
    files.sort(key=lambda row: (row["nama"], row["url"], row["tugas"]))
    gaps.sort(key=lambda row: (row["tugas"], row["url"]))
    per_status = {}
    for row in gaps:
        per_status[row["status"]] = per_status.get(row["status"], 0) + 1
    dropped = [{"berkas": row["nama"], "kolom": row["kolom_pribadi_dibuang"]}
               for row in files if row["kolom_pribadi_dibuang"]]
    return {
        "format": FORMAT,
        "kelompok": group,
        "berkas": files,
        "kolom_pribadi_dibuang": dropped,
        "kesenjangan": gaps,
        "ringkasan": {
            "jumlah_berkas": len(files),
            "jumlah_kesenjangan": len(gaps),
            "jumlah_baris": sum(row["jumlah_baris"] for row in files),
            "per_status": per_status,
        },
    }


def dump_manifest(manifest):
    """Bytes kanonis manifes (UTF-8, LF, kunci terurut)."""
    return (json.dumps(manifest, sort_keys=True, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def load_manifest(path):
    path = Path(path)
    if not path.exists():
        return None
    return json.loads(path.read_bytes().decode("utf-8"))


def write_manifest(manifest, path):
    """Tulis manifes ke ``path`` secara atomik. Mengembalikan True bila isi berubah."""
    path = Path(path)
    data = dump_manifest(manifest)
    if path.exists() and path.read_bytes() == data:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".tmp")
    temp.write_bytes(data)
    os.replace(temp, path)
    return True


def _flatten(value, prefix=""):
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if key in IGNORED_KEYS:
                continue
            out.update(_flatten(item, f"{prefix}{key}."))
        return out or {prefix.rstrip("."): {}}
    return {prefix.rstrip("."): value}


@dataclass
class ManifestDiff:
    ditambah: list = field(default_factory=list)
    dihapus: list = field(default_factory=list)
    berubah: list = field(default_factory=list)
    kesenjangan_baru: list = field(default_factory=list)
    kesenjangan_hilang: list = field(default_factory=list)
    kesenjangan_berubah: list = field(default_factory=list)

    @property
    def berbeda(self):
        return bool(self.ditambah or self.dihapus or self.berubah or self.kesenjangan_baru
                    or self.kesenjangan_hilang or self.kesenjangan_berubah)

    @property
    def snapshot_baru(self):
        """Isi data berubah: berkas ditambah/dihapus atau sha256/ukuran berubah."""
        return bool(self.ditambah or self.dihapus or any(
            change["kolom"] in CONTENT_KEYS for change in self.berubah
        ))

    def ringkas(self):
        if not self.berbeda:
            return "Tidak ada perubahan sumber (tanggal akses diabaikan)."
        lines = []
        for name in self.ditambah:
            lines.append(f"Berkas baru: {name}")
        for name in self.dihapus:
            lines.append(f"Berkas hilang: {name}")
        for change in self.berubah:
            lines.append(f"Berkas berubah: {change['nama']} - {change['kolom']}: "
                         f"{change['lama']!r} -> {change['baru']!r}")
        for gap in self.kesenjangan_baru:
            lines.append(f"Kesenjangan baru: {gap['tugas']} ({gap['status']})")
        for gap in self.kesenjangan_hilang:
            lines.append(f"Kesenjangan tertutup: {gap['tugas']} ({gap['status']})")
        for change in self.kesenjangan_berubah:
            lines.append(f"Kesenjangan berubah: {change['tugas']} - {change['kolom']}: "
                         f"{change['lama']!r} -> {change['baru']!r}")
        if self.snapshot_baru:
            lines.append("Isi data berubah: terbitkan snapshot baru.")
        return "\n".join(lines)


def _compare(old_rows, new_rows, key):
    old = {row[key]: row for row in old_rows}
    new = {row[key]: row for row in new_rows}
    changes = []
    for name in sorted(old.keys() & new.keys()):
        left, right = _flatten(old[name]), _flatten(new[name])
        for column in sorted(left.keys() | right.keys()):
            if left.get(column) != right.get(column):
                changes.append({key: name, "kolom": column,
                                "lama": left.get(column), "baru": right.get(column)})
    return sorted(new.keys() - old.keys()), sorted(old.keys() - new.keys()), changes, old, new


def diff_manifest(old, new):
    """Perbedaan terbaca antara dua manifes. ``tanggal_akses`` tidak dihitung."""
    if old.get("kelompok") != new.get("kelompok"):
        raise ValueError("Manifes berasal dari kelompok berbeda")
    added, removed, changes, _, _ = _compare(old["berkas"], new["berkas"], "nama")
    g_added, g_removed, g_changes, old_gaps, new_gaps = _compare(
        old["kesenjangan"], new["kesenjangan"], "tugas")
    return ManifestDiff(
        ditambah=added, dihapus=removed, berubah=changes,
        kesenjangan_baru=[new_gaps[name] for name in g_added],
        kesenjangan_hilang=[old_gaps[name] for name in g_removed],
        kesenjangan_berubah=g_changes,
    )
