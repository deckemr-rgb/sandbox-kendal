"""Penjalan kolektor fasilitas dan pembangun inventaris (KS-12).

``FasilitasCollector`` menggabungkan kolektor anggota (REV-C, daftar resmi, Overpass) menjadi satu kelompok
``fasilitas`` supaya ``run_collector`` menghasilkan SATU manifes (``contracts/kendal/sumber/fasilitas.manifest.json``).
``run_inventory`` menjalankannya, mengumpulkan ``Candidate`` dari ``Record`` yang lolos pemeriksa pribadi
kerangka, lalu membangun ``Registry`` (``kendal.facility.build_registry``).

Pengambilan langsung (``HttpClient`` tanpa transport) saat ini menolak semua tugas HTTP
(``kontak_belum_ditetapkan``): manifes mencatat tiap sumber sebagai kesenjangan dengan keterangan "pengambilan
langsung belum dijalankan". Itu perilaku yang dimaksud, bukan galat.

``snapshot_id`` = ``fasilitas-`` + 12 heksa SHA-256 dari identitas kandidat terurut (objek, sumber, nama, titik,
kategori). Isi sama menghasilkan ID sama; isi berubah menghasilkan snapshot baru.
"""

from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import time

from kendal.data.collectors.base import Collector, Status, resolve_data_dir, run_collector
from kendal.facility import catalog
from kendal.facility.registry import Registry, build_registry

from .common import GROUP, KIND, candidate_from_values
from .osm import OverpassCollector
from .resmi import OFFICIAL_COLLECTORS
from .revc import RevcCollector, revc_upstream_sources

FAMILY_SOURCES = {
    "pendidikan": ("kemdikbud", "kemenag"), "kesehatan": ("kemenkes", "bpjs"), "pasar_rakyat": ("pasar",),
    **{f: ("osm-overpass",) for f in ("pemerintahan", "pelayanan_sosial", "budaya", "olahraga", "keselamatan",
                                      "kebencanaan", "transportasi", "utilitas", "rth")},
}


class FasilitasCollector(Collector):
    group = GROUP
    personal_context = "fasilitas"

    def __init__(self, members):
        super().__init__(None)
        self.members = list(members)
        self._owner = {}

    def plan(self):
        tasks = []
        for member in self.members:
            for task in member.plan():
                if task.task_id in self._owner:
                    raise ValueError(f"task_id ganda: {task.task_id}")
                if any(t.filename == task.filename for t in tasks):
                    raise ValueError(f"filename ganda: {task.filename}")
                self._owner[task.task_id] = member
                tasks.append(task)
        return tasks

    def fetch(self, task):
        return self._owner[task.task_id].fetch(task)

    def normalize(self, artifact):
        return self._owner[artifact.task_id].normalize(artifact)

    def provenance(self, artifact):
        return self._owner[artifact.task_id].provenance(artifact)

    def attribution(self, artifact):
        return self._owner[artifact.task_id].attribution(artifact)


def default_members(client, *, revc_dir=None, bbox=None, synthetic=False, official=True, urls=None, data_date=None,
                    observed_period=None):
    """REV-C, lima daftar resmi dan (bila ``bbox`` diberikan) Overpass.

    ``urls`` memetakan ``key`` kolektor ke URL pengganti (rekaman uji). ``bbox`` = (selatan, barat, utara, timur).
    """
    urls = urls or {}
    members = [RevcCollector(revc_dir)]
    if official:
        for cls in OFFICIAL_COLLECTORS:
            members.append(cls(client, url=urls.get(cls.key), synthetic=synthetic, data_date=data_date,
                               observed_period=observed_period))
    if bbox is not None:
        members.append(OverpassCollector(client, bbox=bbox, synthetic=synthetic, data_date=data_date,
                                         observed_period=observed_period,
                                         **({"base_url": urls["osm-overpass"]} if "osm-overpass" in urls else {})))
    return members


@dataclass
class Inventory:
    run: object
    registry: Registry
    sources: dict
    candidate_count: int

    def task_status(self):
        return {r.task.task_id: r.artifact.status.value for r in self.run.results}

    def task_detail(self):
        return {r.task.task_id: r.artifact.detail for r in self.run.results}


def _candidate_key(c):
    return (c.object_ref, c.source_id, c.name or "", c.lon, c.lat, c.category or "", tuple(c.admin_codes))


# Naik bila aturan pengolahan (klasifikasi, penyamaran nama, status bawaan, ambang) berubah agar ID snapshot
# tidak sama untuk isi yang berbeda. v2: observed_status bawaan asumsi, penapis nama orang di posisi mana pun.
PROCESSING_VERSION = "pengolahan-v2"


def snapshot_id_for(candidates):
    digest = sha256(json.dumps([PROCESSING_VERSION, sorted(map(_candidate_key, candidates))], ensure_ascii=False,
                               default=str).encode("utf-8")).hexdigest()[:12]
    return f"fasilitas-{digest}"


def run_inventory(*, members, manifest_path=None, boundary=None, snapshot_id=None, prior_ids=None,
                  distance_m=None, revc_dir=None, clock=time.time):
    collector = FasilitasCollector(members)
    run = run_collector(collector, manifest_path=manifest_path, clock=clock)
    candidates, sources = [], {}
    for result in run.results:
        if result.source_record is not None:
            sources[result.source_record["source_id"]] = dict(result.source_record)
        for record in result.records:
            if record.kind == KIND:
                candidates.append(candidate_from_values(record.values))
    if any(isinstance(m, RevcCollector) for m in members):
        revc = next(m for m in members if isinstance(m, RevcCollector))
        if any(r.task.task_id == revc.key and r.source_record is not None for r in run.results):
            sources.update(revc_upstream_sources(revc.directory))
    registry = build_registry(
        candidates, snapshot_id=snapshot_id or snapshot_id_for(candidates), sources=sources, boundary=boundary,
        distance_m=distance_m, prior_ids=prior_ids)
    return Inventory(run, registry, sources, len(candidates))


# -- keluaran -------------------------------------------------------------------------------

def _atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".tmp")
    temp.write_bytes(data)
    os.replace(temp, path)


def write_snapshot(inventory, data_dir=None):
    """Tulis ``standar/<snapshot_id>/fasilitas.json`` dan ``inventaris.json`` (di luar Git)."""
    base = resolve_data_dir(data_dir) / "standar" / inventory.registry.snapshot_id
    _atomic(base / "fasilitas.json", inventory.registry.dump())
    table = json.dumps(inventory_table(inventory), sort_keys=True, ensure_ascii=False, indent=2) + "\n"
    _atomic(base / "inventaris.json", table.encode("utf-8"))
    return base


def empty_reason(inventory, family_id):
    """Alasan baris kosong: POI REV-C tidak memuat objeknya, plus status dan sebab tiap sumber tambahan."""
    status, detail = inventory.task_status(), inventory.task_detail()
    parts = []
    for key in FAMILY_SOURCES[family_id]:
        text = status.get(key, "tidak_direncanakan")
        if detail.get(key):
            text += f" ({detail[key]})"
        parts.append(f"{key}: {text}")
    return "tidak ada objek berkategori ini di POI REV-C; sumber tambahan belum menghasilkan data -> " + "; ".join(parts)


def inventory_table(inventory):
    """Tabel keluarga x subjenis: jumlah, kapasitas, jadwal dan alasan kosong (JSON)."""
    registry = inventory.registry
    counts = registry.counts()
    rows = []
    for sub in catalog.ALL_SUBTYPES:
        row = counts[(sub.family_id, sub.subtype_id)]
        n = row["assets"]
        rows.append({
            "family_id": sub.family_id, "subtype": sub.subtype_id, "label": sub.label, "aset": n,
            "koordinat_tervalidasi": n, "dikeluarkan_dari_akses": row["dikeluarkan"],
            "tanpa_koordinat": row["tanpa_koordinat"], "kapasitas_diketahui": row["capacity_known"],
            "kapasitas_kosong": n - row["capacity_known"], "jadwal_diketahui": row["schedule_known"],
            "status_operasi_diketahui": row["status_known"],
            "status": "inventaris_tersedia_tak_lengkap" if n else "belum_tersedia",
            "alasan_kosong": ("" if n else empty_reason(inventory, sub.family_id)),
            "alasan_kapasitas_kosong": ("capacity_unknown" if n - row["capacity_known"] else ""),
            "sumber": sorted(row["sources"]),
        })
    return {"snapshot_id": registry.snapshot_id, "baris": rows,
            "luar_katalog": dict(sorted(registry.luar_katalog.items(), key=lambda kv: (-kv[1], kv[0]))),
            "dikeluarkan": [{k: d[k] for k in ("object_ref", "name", "geo_status", "reason_codes")}
                            for d in registry.dikeluarkan],
            "tanpa_koordinat": len(registry.tanpa_koordinat), "total_kandidat": registry.total_kandidat,
            "aset_total": len(registry.entries), "layanan_total": len(registry.services())}


def render_markdown(inventory):
    """Tabel Markdown keluarga x subjenis (untuk docs/evidence/ks-12.md); keluaran apa adanya dari ``inventory_table``."""
    table = inventory_table(inventory)
    lines = ["| Keluarga | Subjenis | Aset | Koordinat sah | Kapasitas diketahui | Kapasitas kosong (alasan) | "
             "Jadwal diketahui | Status | Alasan kosong |",
             "|---|---|---:|---:|---:|---|---:|---|---|"]
    for row in table["baris"]:
        cap_empty = f"{row['kapasitas_kosong']} (capacity_unknown)" if row["kapasitas_kosong"] else "0"
        lines.append(
            f"| {row['family_id']} | {row['subtype']} | {row['aset']} | {row['koordinat_tervalidasi']} | "
            f"{row['kapasitas_diketahui']} | {cap_empty} | {row['jadwal_diketahui']} | {row['status']} | "
            f"{row['alasan_kosong'] or '-'} |")
    return "\n".join(lines) + "\n"
