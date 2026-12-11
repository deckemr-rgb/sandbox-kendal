"""Kolektor POI dari indeks geografi REV-C lokal (KS-12): sumber POI utama.

Berkas ``<REVC_RUNTIME_DIR>/geography/<payloadSha256>.json`` dan ``manifest.json`` dibaca SAJA (tidak pernah
ditulis atau disalin). Muatan 188 MB dialirkan dengan ``ijson`` (``features.item``), tidak dimuat utuh. Tidak ada
permintaan jaringan: ``fetch`` memeriksa SHA-256 muatan terhadap ``manifest.json`` (tidak cocok = ``gagal``).

Lapisan yang dibaca: ``poi``, ``school``, ``health``, ``market``. Lapisan ``shop`` (toko ritel, Overture) dilewati
dan jumlahnya dicatat di ``atribusi`` karena ritel bukan keluarga katalog. Lapisan bangunan, jalan, drainase dan
tutupan lahan bukan POI.

Tiap fitur membawa ID objek sumber (``osm:node/..`` atau ``overture:place/..``), kategori sumber, nama, kode
desa BIG hasil irisan saat ingest (``adminIds``) dan sumber asal (``sourceIds``). Sumber asal dipetakan ke
SourceRecord per sumber hulu (``revc_upstream_sources``) dengan penerbit, versi, lisensi dan SHA-256 aslinya
(requirement.md butir 13); berkas indeks REV-C sendiri dicatat sebagai SourceRecord tingkat berkas di manifes.
Lisensi per objek (mis. Overture dari Foursquare atau AllThePlaces) tidak dipisah: SourceRecord hulu menuliskan
gabungannya dan semuanya permisif; ODbL OSM mengikat turunan (atribusi wajib, keputusan K-4 menahan ekspor
lapisan mentah).
"""

from hashlib import sha256
import json
import os
from pathlib import Path
import time

import ijson

from kendal.contract import validate
from kendal.data.collectors.base import Collector, FetchTask, RawArtifact, Status, build_source_record, utc_iso

from .common import GROUP, make_record

DEFAULT_RUNTIME_DIR = Path(r"E:\sandbox-kendal\.runtime\dec-revc")
POI_LAYERS = ("poi", "school", "health", "market")
SKIPPED_LAYERS = ("shop",)
HUB = "big-kendal-archive"
RANKS = {"osm": 1, "overture": 2}
ATTRIBUTION = ("© OpenStreetMap contributors (ODbL 1.0); Overture Maps Foundation (CDLA-Permissive-2.0 dan "
               "lisensi per sumber); batas administrasi BIG/Atlas")


def geography_dir(override=None):
    if override is not None:
        return Path(override)
    return Path(os.environ.get("REVC_RUNTIME_DIR") or DEFAULT_RUNTIME_DIR) / "geography"


def read_manifest(directory):
    return json.loads((Path(directory) / "manifest.json").read_text(encoding="utf-8"))


def upstream_id(source_id):
    return f"revc-{source_id}"


def source_rank(source_id):
    return next((rank for prefix, rank in RANKS.items() if source_id.startswith(prefix)), 9)


def revc_upstream_sources(directory):
    """SourceRecord v1 per sumber hulu (OSM, Overture) yang dipakai POI, dari ``manifest.json``."""
    manifest = read_manifest(directory)
    digest = manifest["payloadSha256"]
    out = {}
    for item in manifest["sources"]:
        if item["id"] == HUB or not (item["id"].startswith("osm") or item["id"].startswith("overture")):
            continue
        accessed = (item.get("accessedAt") or "")[:10]
        released = (item.get("releasedAt") or "")[:10] or None
        record = {
            "source_id": upstream_id(item["id"]), "publisher": item["publisher"], "title": item["title"],
            "source_uri": item.get("url") or f"revc-index:sha256/{digest}",
            "locator": (f"indeks REV-C {manifest['geographyVersion']}, lapisan poi/school/health/market; "
                        f"muatan sha256 {digest[:12]}"),
            "observed_period": item.get("observedPeriod") or item.get("version") or "tidak_diketahui",
            "accessed_date": accessed, "geography_id": "33.24", "original_unit": "titik POI (satu objek per fitur)",
            "evidence_class": "derived", "verification_status": "unverified",
            "license": item.get("rights") or "tidak_diketahui; diperlakukan referensi_saja", "access": "public",
            "transformation": ("Diindeks ulang oleh REV-C (irisan ke desa BIG, kategori dipertahankan); klasifikasi "
                               "keluarga dan subjenis oleh kendal.facility.catalog."),
        }
        if released:
            record["release_date"] = released
        if item.get("sha256"):
            record["sha256"] = item["sha256"]
        out[record["source_id"]] = validate("SourceRecord", record)
    return out


def file_sha256(path):
    h = sha256()
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class RevcCollector(Collector):
    group = GROUP
    personal_context = "fasilitas"
    key = "revc"

    def __init__(self, directory=None, *, clock=time.time):
        super().__init__(None)
        self.directory = geography_dir(directory)
        self.clock = clock
        self.stats = {}
        self._manifest = None

    def manifest(self):
        if self._manifest is None:
            self._manifest = read_manifest(self.directory)
        return self._manifest

    def _payload(self):
        return self.directory / f"{self.manifest()['payloadSha256']}.json"

    def plan(self):
        try:
            payload = self._payload()
        except (OSError, ValueError, KeyError):
            payload = self.directory / "manifest.json"
        # Pengenal logis, bukan path berkas lokal: jalur absolut mesin tidak boleh masuk keluaran.
        logical = f"revc-index:sha256/{payload.stem}" if payload.stem != "manifest" else "revc-index:manifest"
        return [FetchTask(
            url=logical,
            group=GROUP, task_id=self.key, filename=payload.name,
            description="Indeks geografi REV-C (POI OSM dan Overture), berkas lokal baca-saja",
            requested_data="POI fasilitas Kendal dari indeks REV-C")]

    def _gap(self, task, detail):
        return RawArtifact(task_id=task.task_id, url=task.url, group=task.group, status=Status.GAGAL,
                           accessed_at=utc_iso(self.clock()), detail=detail)

    def fetch(self, task):
        try:
            expected = self.manifest()["payloadSha256"]
            path = self._payload()
        except (OSError, ValueError, KeyError) as exc:
            return self._gap(task, f"manifest_revc_tidak_terbaca:{type(exc).__name__}")
        if not path.is_file():
            return self._gap(task, "muatan_revc_tidak_ada")
        digest = file_sha256(path)
        if digest != expected:
            return self._gap(task, "sha256_muatan_tidak_cocok_manifest")
        return RawArtifact(
            task_id=task.task_id, url=task.url, group=task.group, status=Status.DIAMBIL,
            accessed_at=utc_iso(self.clock()), final_url=task.url, sha256=digest, size_bytes=path.stat().st_size,
            path=str(path), content_type="application/json", robots="tidak_berlaku",
            detail="berkas_lokal_baca_saja")

    def normalize(self, artifact):
        stat = self.stats.setdefault(artifact.task_id, {"dibaca": {}, "dilewati_lapisan": {},
                                                          "bukan_titik": 0, "tanpa_sumber_hulu": 0})
        records = []
        with open(artifact.file_path, "rb") as stream:
            for feature in ijson.items(stream, "features.item", use_float=True):
                props = feature["properties"]
                layer = props["layer"]
                if layer in SKIPPED_LAYERS:
                    stat["dilewati_lapisan"][layer] = stat["dilewati_lapisan"].get(layer, 0) + 1
                    continue
                if layer not in POI_LAYERS:
                    continue
                geometry = feature["geometry"]
                if geometry["type"] != "Point":
                    stat["bukan_titik"] += 1
                    continue
                hulu = [s for s in props.get("sourceIds", []) if s != HUB]
                if not hulu:
                    stat["tanpa_sumber_hulu"] += 1
                    continue
                stat["dibaca"][layer] = stat["dibaca"].get(layer, 0) + 1
                lon, lat = geometry["coordinates"][:2]
                records.append(make_record(
                    artifact.task_id, f"features[{feature['id']}]", object_ref=str(feature["id"]),
                    source_id=upstream_id(hulu[0]), source_rank=source_rank(hulu[0]),
                    name=(props.get("name") or None), category=props.get("category"), lon=lon, lat=lat,
                    admin_codes=list(props.get("adminIds") or [])))
        return records

    def provenance(self, artifact):
        manifest = self.manifest()
        rights = sorted({s["rights"] for s in manifest["sources"] if s["id"] != HUB and s.get("rights")
                         and (s["id"].startswith("osm") or s["id"].startswith("overture"))})
        return build_source_record(
            artifact, source_id=f"revc-geografi-{artifact.sha256[:12]}",
            publisher="Sandbox Kendal REV-C (olahan dari OpenStreetMap/Geofabrik, Overture Maps dan BIG)",
            title=f"Indeks geografi REV-C {manifest['geographyVersion']}",
            locator="features[].properties.layer dalam poi, school, health, market",
            observed_period=f"dipotong {manifest['cutoffAt'][:10]} (cutoff REV-C)", geography_id="33.24",
            original_unit="fitur titik per objek", license="; ".join(rights) or "tidak_diketahui",
            evidence_class="derived", verification_status="unverified", access="public",
            transformation=("Indeks lokal REV-C dibaca saja dengan ijson; titik dipetakan ke Candidate fasilitas. "
                            "Atribusi dan lisensi per sumber hulu ada di SourceRecord revc-<id sumber>."))

    def attribution(self, artifact):
        stat = self.stats.get(artifact.task_id, {})
        return {"atribusi": ATTRIBUTION, "lapisan_dibaca": stat.get("dibaca", {}),
                "lapisan_dilewati": stat.get("dilewati_lapisan", {}),
                "geometri_bukan_titik_dilewati": stat.get("bukan_titik", 0),
                "sumber_hulu": sorted(revc_upstream_sources(self.directory))}
