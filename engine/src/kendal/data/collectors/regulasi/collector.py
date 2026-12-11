"""Kolektor regulasi (KS-15): mengikuti kerangka KS-10, tanpa jalur pengambilan sendiri.

``RegulasiCollector.plan`` mengubah daftar ``RegulasiSource`` menjadi ``FetchTask`` (satu nama berkas
unik per sumber, kelompok ``regulasi``). ``fetch`` bawaan kerangka memakai ``HttpClient`` KS-10,
jadi allowlist, robots, jeda, log dan penolakan pengambilan langsung (kontak User-Agent belum
ditetapkan) berlaku apa adanya. ``normalize`` membaca berkas per halaman (``pages.read_pages``) menjadi
``Record`` ``dokumen`` dan ``halaman_regulasi``; ``provenance`` menyusun SourceRecord v1.

Sumber bertanda ``synthetic=True`` (rekaman uji) mendapat ``evidence_class=synthetic``,
``verification_status=synthetic`` dan ``access=synthetic``, jadi tidak dapat tampil sebagai rujukan nyata.
Sumber nyata berstatus ``unverified`` sampai penelaah memeriksa isinya terhadap dokumen resmi.
"""
from pathlib import Path

from ..base import Collector, FetchTask, Record, build_source_record

GROUP = "regulasi"
MANIFEST_NAME = "regulasi.manifest.json"
LICENSE_UNKNOWN = "tidak_dinyatakan_pada_berkas; status hak penggunaan belum diputuskan pemilik"


class RegulasiCollector(Collector):
    group = GROUP
    personal_context = "fasilitas"

    def __init__(self, client=None, sources=()):
        super().__init__(client)
        self.sources = tuple(sources)
        names = [s.filename for s in self.sources]
        ids = [s.source_id for s in self.sources]
        if len(names) != len(set(names)) or len(ids) != len(set(ids)):
            raise ValueError("filename dan source_id sumber regulasi harus unik")

    def plan(self):
        return [FetchTask(url=s.url, group=GROUP, task_id=s.source_id, filename=s.filename,
                          description=s.title, requested_data=s.requested_data,
                          license=LICENSE_UNKNOWN) for s in self.sources]

    def source_for(self, artifact):
        for source in self.sources:
            if source.source_id == artifact.task_id:
                return source
        raise KeyError(artifact.task_id)

    def normalize(self, artifact):
        from .pages import read_pages

        source = self.source_for(artifact)
        document = read_pages(artifact.path, artifact.content_type)
        records = [Record("dokumen", {"source_id": source.source_id, "jenis": document.kind,
                                      "jumlah_halaman": document.page_count,
                                      "halaman_tanpa_teks": list(document.empty_pages)},
                          task_id=artifact.task_id, locator="dokumen")]
        for number, text in document.pages:
            records.append(Record("halaman_regulasi",
                                  {"source_id": source.source_id, "halaman": number, "teks": text},
                                  task_id=artifact.task_id, locator=f"halaman {number}"))
        return records

    def provenance(self, artifact):
        source = self.source_for(artifact)
        synthetic = source.synthetic
        return build_source_record(
            artifact, source_id=source.source_id, publisher=source.publisher, title=source.title,
            locator="seluruh dokumen; rujukan aturan memakai indeks halaman berkas mulai 1",
            observed_period=source.valid_from or "tidak_diketahui_belum_dibaca",
            geography_id=source.geography_id, original_unit="teks regulasi (tanpa satuan)",
            license=LICENSE_UNKNOWN,
            evidence_class="synthetic" if synthetic else "observation",
            verification_status="synthetic" if synthetic else "unverified",
            access="synthetic" if synthetic else "public")

    def attribution(self, artifact):
        source = self.source_for(artifact)
        return {"penerbit": source.publisher, "judul": source.title, "tanggal_akses": artifact.accessed_date,
                "tautan": source.url}


def pages_of(task_result):
    """``[(halaman, teks)]`` dari ``TaskResult`` hasil ``run_collector``."""
    return [(r.values["halaman"], r.values["teks"]) for r in task_result.records if r.kind == "halaman_regulasi"]


def build_gap_manifest(data_dir, manifest_path, sources, *, client=None):
    """Jalankan kolektor atas ``sources`` dan tulis manifes. Tanpa ``client``: klien langsung KS-10
    (ditolak selama kontak User-Agent kosong, tanpa permintaan jaringan)."""
    from ..base import run_collector
    from ..http import HttpClient

    own = client is None
    client = client or HttpClient(data_dir)
    try:
        return run_collector(RegulasiCollector(client, sources), manifest_path=Path(manifest_path))
    finally:
        if own:
            client.close()
