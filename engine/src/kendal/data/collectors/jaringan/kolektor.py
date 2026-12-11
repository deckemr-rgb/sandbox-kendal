"""Kolektor kelompok ``jaringan`` (KS-13) di atas kerangka KS-10.

Satu ``JaringanCollector`` menggabungkan semua tugas kelompok (nama berkas unik per tugas):

* ``revc-roadgraph`` (jenis ``revc``): graf jalan Kendal dari indeks REV-C LOKAL. ``fetch`` ditimpa
  agar memverifikasi berkas lokal (hash terhadap manifes REV-C) tanpa permintaan jaringan. Ini
  satu-satunya bagian yang nyata hari ini.
* ``overpass-penyangga-<sel>`` (jenis ``overpass``): penyangga lintas batas 15 km, kueri kecil
  berbatas kotak. Pengambilan nyata TIDAK boleh: robots overpass-api.de melarang ``/api/`` (allowlist
  kendal-v2 cf42ffd). Diuji hanya terhadap rekaman sintetis.
* Tugas portal (jenis ``halaman``/``dem``/``geojson``): DEMNAS, RTRW/zonasi, InaRISK, DIBI, rob,
  jejak bangunan. Domain-domain ini ditahan atau belum ada di allowlist, jadi pada data nyata menjadi
  kesenjangan (``domain_ditahan``/``domain_tidak_diizinkan``/``perlu_akun``). Normalizer ``geojson``
  membaca FeatureCollection GeoJSON standar dan TIDAK mengarang versi atau tanggal: bila tidak ada,
  nilainya kosong dengan kode alasan ``versi_tidak_ada``.

Tidak ada kolom pribadi: rekaman hanya memuat geometri, kelas jalan dan atribut lapisan.
"""

from datetime import date
import json
from pathlib import Path
import time

from ..base import Collector, FetchTask, RawArtifact, Record, Status, build_source_record, utc_iso
from .analisis import analisis_revc
from .laporan import TARGET_PENYANGGA_KM, load_admin
from .overpass import build_url, expand_bbox, parse_overpass, plan_tiles
from .revc import BUFFER_REVC_DERAJAT, load_revc_manifest, payload_path, resolve_revc_dir, revc_source, sha256_file

GROUP = "jaringan"
NOTE_ROBOTS_OVERPASS = (
    "Penyangga lintas batas nyata tidak dapat diambil: robots.txt overpass-api.de melarang /api/ "
    "(allowlist kendal-v2 cf42ffd, 2026-12-11). Tidak ada jalan memutar; fasilitas lintas batas di luar "
    "penyangga REV-C (0,03 derajat) tidak terjangkau graf.")

PORTAL_TASKS = (
    {"task_id": "demnas-produk-big", "url": "https://big.go.id/content/produk/demnas", "jenis": "halaman",
     "lapisan": "kelerengan_demnas", "publisher": "Badan Informasi Geospasial (BIG)",
     "title": "Halaman produk DEMNAS", "requested": "Berkas DEMNAS (GeoTIFF) untuk kotak Kendal beserta versi, tanggal dan lisensi; halaman syarat penggunaan."},
    {"task_id": "demnas-unduh-tanahair", "url": "https://tanahair.indonesia.go.id/demnas/", "jenis": "dem",
     "lapisan": "kelerengan_demnas", "publisher": "Badan Informasi Geospasial (BIG)",
     "title": "DEMNAS (portal unduh)", "requested": "Ubin DEMNAS Kendal (memerlukan akun: pemilik mengunduh manual)."},
    {"task_id": "zonasi-gistaru-atrbpn", "url": "https://gistaru.atrbpn.go.id/", "jenis": "geojson",
     "lapisan": "zonasi_rtrw_rdtr", "publisher": "Kementerian ATR/BPN", "jenis_lapisan": "zonasi",
     "title": "Peta zonasi RTRW/RDTR Kendal", "requested": "Poligon RTRW/RDTR Kabupaten Kendal berikut versi, tanggal dan lisensi."},
    {"task_id": "bahaya-inarisk-bnpb", "url": "https://inarisk.bnpb.go.id/", "jenis": "geojson",
     "lapisan": "bahaya_banjir_rob", "publisher": "BNPB (InaRISK)", "jenis_lapisan": "bahaya",
     "title": "Indeks bahaya InaRISK Kendal", "requested": "Kelas bahaya banjir, banjir rob/gelombang ekstrem dan longsor untuk Kendal beserta versi dan tanggal."},
    {"task_id": "bahaya-dibi-bnpb", "url": "https://dibi.bnpb.go.id/", "jenis": "halaman",
     "lapisan": "bahaya_banjir_rob", "publisher": "BNPB (DIBI)", "title": "Data kejadian bencana DIBI Kendal",
     "requested": "Rekap kejadian bencana Kendal per tahun (agregat)."},
    {"task_id": "rob-tides-big", "url": "https://tides.big.go.id/", "jenis": "geojson",
     "lapisan": "rob_kenaikan_muka_laut", "publisher": "Badan Informasi Geospasial (BIG)", "jenis_lapisan": "bahaya",
     "title": "Data pasang surut, rob dan kenaikan muka laut", "requested": "Data rob dan kenaikan muka laut pesisir Kendal. Domain tides.big.go.id belum ada di allowlist."},
    {"task_id": "bangunan-microsoft-github", "url": "https://github.com/microsoft/GlobalMLBuildingFootprints",
     "jenis": "halaman", "lapisan": "bangunan_terbuka_tambahan", "publisher": "Microsoft",
     "title": "Microsoft GlobalMLBuildingFootprints", "requested": "Jejak bangunan Kendal dan lisensi per kumpulan data (robots GitHub melarang jalur raw/archive)."},
    {"task_id": "bangunan-overture", "url": "https://overturemaps.org/", "jenis": "halaman",
     "lapisan": "bangunan_terbuka_tambahan", "publisher": "Overture Maps Foundation",
     "title": "Overture Buildings", "requested": "Tema Buildings untuk Kendal beserta lisensi per tema."},
)


def _iso_date(value):
    try:
        return date.fromisoformat(str(value)[:10]).isoformat() if value else None
    except ValueError:
        return None


class JaringanCollector(Collector):
    group = GROUP
    personal_context = "fasilitas"

    def __init__(self, client=None, *, revc_dir=None, admin_dir=None, include_local=True,
                 include_overpass=True, include_portals=True, target_bbox=None, covered_bbox=None,
                 sel_derajat=0.1, clock=time.time):
        super().__init__(client)
        self.revc_dir = resolve_revc_dir(revc_dir)
        self.admin_dir = admin_dir
        self.include_local, self.include_overpass, self.include_portals = include_local, include_overpass, include_portals
        self._target, self._covered, self.sel_derajat = target_bbox, covered_bbox, sel_derajat
        self.clock = clock
        self._tasks = {}
        self._analysis = None
        self.penyangga_ways = []
        self.status_tugas = {}

    # -- perencanaan ---------------------------------------------------------------------------

    def _bboxes(self):
        target, covered = self._target, self._covered
        if target is None or covered is None:
            _, county = load_admin(self.admin_dir)
            target = target or expand_bbox(county, TARGET_PENYANGGA_KM)
            covered = covered or (county[0] - BUFFER_REVC_DERAJAT, county[1] - BUFFER_REVC_DERAJAT,
                                  county[2] + BUFFER_REVC_DERAJAT, county[3] + BUFFER_REVC_DERAJAT)
        return target, covered

    def plan(self):
        tasks = []
        if self.include_overpass:
            target, covered = self._bboxes()
            for tile in plan_tiles(target, covered, sel_derajat=self.sel_derajat):
                tasks.append(FetchTask(
                    url=build_url(tile), group=GROUP, task_id=f"overpass-penyangga-{tile.tile_id}",
                    filename=f"overpass-penyangga-{tile.tile_id}.json",
                    description=f"Penyangga lintas batas 15 km, sel {tile.tile_id} (kueri kecil berbatas kotak)",
                    requested_data=NOTE_ROBOTS_OVERPASS, license="ODbL 1.0",
                    params={"jenis": "overpass", "sel": tile.tile_id,
                            "bbox": [tile.south, tile.west, tile.north, tile.east]}))
        if self.include_portals:
            for row in PORTAL_TASKS:
                tasks.append(FetchTask(
                    url=row["url"], group=GROUP, task_id=row["task_id"], filename=f"{row['task_id']}.dat",
                    description=row["title"], requested_data=row["requested"], license=None,
                    params={key: row[key] for key in row if key not in ("task_id", "url", "requested")}))
        # Tugas lokal terakhir: analisisnya memuat status tugas lain dan ruas penyangga yang berhasil.
        if self.include_local:
            manifest = load_revc_manifest(self.revc_dir)
            source = revc_source(manifest, "osm-java-20261129") or {}
            tasks.append(FetchTask(
                url=source.get("url") or "https://download.geofabrik.de/asia/indonesia/java/java-261129.osm.pbf",
                group=GROUP, task_id="revc-roadgraph", filename=f"{manifest['payloadSha256']}.json",
                description="Graf jalan Kendal dari indeks REV-C LOKAL (diwarisi; tidak diunduh)",
                requested_data="", license=source.get("rights") or "ODbL 1.0",
                params={"jenis": "revc", "lokal": True}))
        self._tasks = {task.task_id: task for task in tasks}
        return tasks

    # -- pengambilan ---------------------------------------------------------------------------

    def fetch(self, task):
        if task.params.get("jenis") == "revc":
            return self._fetch_local(task)
        artifact = super().fetch(task)
        lapisan = task.params.get("lapisan")
        if lapisan:
            note = f"{task.task_id} {artifact.status.value}: {artifact.detail}"
            self.status_tugas[lapisan] = f"{self.status_tugas[lapisan]}; {note}" if lapisan in self.status_tugas else note
        return artifact

    def _fetch_local(self, task):
        manifest = load_revc_manifest(self.revc_dir)
        path = payload_path(self.revc_dir, manifest)
        now = utc_iso(self.clock())
        if not path.is_file():
            return RawArtifact(task_id=task.task_id, url=task.url, group=task.group, status=Status.GAGAL,
                               accessed_at=now, detail="berkas_revc_lokal_tidak_ada")
        sha = sha256_file(path)
        if sha != manifest["payloadSha256"]:
            return RawArtifact(task_id=task.task_id, url=task.url, group=task.group, status=Status.GAGAL,
                               accessed_at=now, sha256=sha, detail="hash_revc_tidak_cocok_manifes")
        return RawArtifact(task_id=task.task_id, url=task.url, group=task.group, status=Status.DIAMBIL,
                           accessed_at=now, final_url=task.url, sha256=sha, size_bytes=path.stat().st_size,
                           path=str(path), content_type="application/json", robots="tidak_berlaku",
                           detail="berkas_lokal_diwarisi_tanpa_permintaan_jaringan")

    # -- normalisasi -----------------------------------------------------------------------------

    def _task(self, artifact):
        if not self._tasks:
            self.plan()
        return self._tasks[artifact.task_id]

    def analisis(self):
        """Analisis REV-C (ditambah ruas penyangga hasil tugas Overpass yang berhasil; kosong bila tidak ada)."""
        if self._analysis is None:
            self._analysis = analisis_revc(self.revc_dir, admin_dir=self.admin_dir, extra_ways=self.penyangga_ways,
                                           verify_hash=False, status_tugas=self.status_tugas)
        return self._analysis

    def normalize(self, artifact):
        task = self._task(artifact)
        return getattr(self, f"_normalize_{task.params['jenis']}")(task, artifact)

    def _normalize_revc(self, task, artifact):
        hasil = self.analisis()
        lap = hasil.laporan
        records = [Record("ringkasan_graf", {
            "simpul": lap["simpul"], "segmen": lap["segmen"], "way": lap["way"], "busur_terarah": lap["busur_terarah"],
            "panjang_total_km": lap["panjang_total_km"], "komponen_lemah": lap["komponen_lemah"],
            "simpul_komponen_utama": lap["komponen_utama"]["simpul"], "way_ruas_terputus": lap["ruas_terputus"]["way"],
            "km_ruas_terputus": lap["ruas_terputus"]["panjang_km"], "profil_kecepatan": hasil.profil.profil_id,
            "status_kecepatan": hasil.profil.status}, task.task_id, "ringkasan")]
        for row in lap["ruas_terputus"]["terpanjang"]:
            records.append(Record("komponen_terputus", row, task.task_id, f"komponen:{row['komponen']}",
                                  ("ruas_terputus_batas_analisis",)))
        for row in lap["desa"]["baris"]:
            codes = () if row["status"] == "terhubung_komponen_utama" else (row["status"],)
            records.append(Record("konektivitas_desa", row, task.task_id, row["kode_desa"], codes))
        for row in hasil.lapisan:
            codes = () if row["status"] == "tersedia" else ("lapisan_kosong",)
            records.append(Record("lapisan", {k: v for k, v in row.items() if k != "sumber"} | {"sumber_ids": ",".join(row["sumber"])},
                                  task.task_id, row["lapisan"], codes))
        return records

    def _normalize_overpass(self, task, artifact):
        document = json.loads(Path(artifact.path).read_text(encoding="utf-8"))
        ways, summary = parse_overpass(document)
        records = []
        for way in ways:
            records.append(Record("ruas_penyangga", {
                "way_id": way.way_id, "kelas_jalan": way.kelas, "arah": way.arah, "maxspeed_kmj": way.maxspeed,
                "titik": [[ref, x, y] for ref, x, y in way.points], "sel": task.params.get("sel"),
                "timestamp_osm_base": summary["timestamp_osm_base"]}, task.task_id, way.way_id))
        self.penyangga_ways.extend(ways)
        if not records:
            records = [Record("sel_penyangga_kosong", {"sel": task.params.get("sel"), "dilewati": summary["dilewati"]},
                              task.task_id, task.params.get("sel") or "", ("tidak_ada_ruas_jalan_di_sel",))]
        return records

    def _normalize_halaman(self, task, artifact):
        return [Record("halaman_portal", {
            "lapisan": task.params["lapisan"], "content_type": artifact.content_type, "ukuran_byte": artifact.size_bytes},
            task.task_id, task.url, ("bukan_berkas_data_tidak_diurai",))]

    def _normalize_dem(self, task, artifact):
        return [Record("dem_diterima", {
            "lapisan": task.params["lapisan"], "content_type": artifact.content_type, "ukuran_byte": artifact.size_bytes,
            "sha256": artifact.sha256}, task.task_id, task.url, ("pembaca_raster_belum_ada",))]

    def _normalize_geojson(self, task, artifact):
        document = json.loads(Path(artifact.path).read_text(encoding="utf-8"))
        features = document.get("features") if isinstance(document, dict) else None
        if document.get("type") != "FeatureCollection" or not isinstance(features, list):
            raise ValueError("Bukan GeoJSON FeatureCollection")
        meta = document.get("metadata") or document.get("properties") or {}
        version = task.params.get("versi") or meta.get("versi") or meta.get("version") or document.get("versi")
        tanggal = _iso_date(task.params.get("tanggal_data") or meta.get("tanggal") or meta.get("date")
                            or document.get("tanggal"))
        class_property = task.params.get("class_property")
        records = []
        for number, feature in enumerate(features):
            geometry = feature.get("geometry") or {}
            props = feature.get("properties") or {}
            codes = []
            if version is None:
                codes.append("versi_tidak_ada")
            if tanggal is None:
                codes.append("tanggal_tidak_ada")
            if not class_property:
                codes.append("properti_kelas_tidak_ditentukan")
            elif class_property not in props:
                codes.append("properti_kelas_tidak_ada_di_fitur")
            records.append(Record(task.params.get("jenis_lapisan") or "lapisan", {
                "lapisan": task.params["lapisan"], "fitur": str(feature.get("id", number)),
                "kelas": props.get(class_property) if class_property else None, "versi": version,
                "tanggal_data": tanggal, "geometri": geometry}, task.task_id, str(feature.get("id", number)), tuple(codes)))
        return records

    # -- provenance ----------------------------------------------------------------------------

    def provenance(self, artifact):
        task = self._task(artifact)
        jenis = task.params["jenis"]
        if jenis == "revc":
            manifest = load_revc_manifest(self.revc_dir)
            source = revc_source(manifest, "osm-java-20261129") or {}
            return build_source_record(
                artifact, source_id=f"revc-roadgraph-{artifact.sha256[:12]}",
                publisher="OpenStreetMap contributors (ekstrak Geofabrik), diolah pipa REV-C Atlas",
                title="Graf jalan Kendal (roadGraph) dari indeks REV-C lokal",
                locator=f"{Path(artifact.path).name}#roadGraph ({manifest['audit']['routeWays']} way)",
                observed_period=source.get("observedPeriod") or "tidak_diketahui", geography_id="33.24",
                original_unit="way OSM: kelas jalan, arah, titik koordinat", license=source.get("rights") or "tidak_diketahui",
                evidence_class="derived", release_date=_iso_date(source.get("releasedAt")),
                transformation=source.get("derivativeMethod") or "Penyaringan oleh pipa REV-C; tidak dijelaskan.")
        if jenis == "overpass":
            return build_source_record(
                artifact, source_id=f"osm-overpass-{task.params['sel']}", publisher="OpenStreetMap contributors via Overpass API",
                title=f"Jaringan jalan penyangga lintas batas Kendal, sel {task.params['sel']}",
                locator=f"sel {task.params['sel']} bbox(s,w,n,e)={task.params['bbox']}", observed_period="tidak_diketahui",
                geography_id=f"penyangga-kendal-{task.params['sel']}", original_unit="way OSM", license="ODbL 1.0",
                evidence_class="observation")
        license_text = task.license or "tidak_diketahui"
        return build_source_record(
            artifact, source_id=f"{task.task_id}", publisher=task.params["publisher"], title=task.params.get("title") or task.description,
            locator=task.url, observed_period="tidak_diketahui", geography_id="33.24",
            original_unit="sesuai berkas sumber", license=license_text, evidence_class="observation")

    def attribution(self, artifact):
        task = self._task(artifact)
        jenis = task.params["jenis"]
        if jenis == "revc":
            manifest = load_revc_manifest(self.revc_dir)
            return {"atribusi": "© OpenStreetMap contributors · Geofabrik", "lisensi": "ODbL 1.0",
                    "asal": "berkas_lokal_diwarisi_REV-C", "geography_version": manifest.get("geographyVersion"),
                    "pengambilan_langsung": "belum_dijalankan",
                    "catatan": "Turunan ODbL mewarisi lisensi; ekspor lapisan mentah ditahan (keputusan K-4)."}
        if jenis == "overpass":
            return {"atribusi": "© OpenStreetMap contributors", "lisensi": "ODbL 1.0"}
        license_text = task.license
        return {"penerbit": task.params["publisher"],
                **({} if license_text else {"status_penggunaan": "referensi_saja", "alasan": "lisensi_tidak_diketahui"})}
