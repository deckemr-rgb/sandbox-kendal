"""Kolektor ekonomi dan proyek (KS-14): APBD, pengadaan, IRIO, upah minimum, pola belanja.

Catatan desain
--------------
Satu ``EkonomiCollector`` (kelompok ``ekonomi``) memakai kerangka KS-10 apa adanya:
``plan() -> list[FetchTask]``, ``fetch``, ``normalize``, ``provenance``; ``run_collector`` menulis
manifes ``contracts/kendal/sumber/ekonomi.manifest.json``.

Tiga jenis tugas, dibedakan oleh ``FetchTask.params["jenis"]``:

* ``paket_bps``: berkas mentah paket BPS lokal (``hasil-bps``), dibaca tanpa jaringan dan tanpa
  menyalin. Hash diverifikasi (``sumber_lokal.PaketBps``). Statusnya ``diambil`` dengan rincian
  ``paket_lokal_hasil_bps:<job>``; tanggal akses = waktu akses BPS pada ``sumber.csv`` (UTC).
* ``register_repo``: register kutipan di repo (``port-actuals-audit``, ``port-calibration``);
  ``draft_quote`` dan ``unverified``.
* tugas jarak jauh (``sumber_jauh.TUGAS_JAUH``): lewat ``self.client`` (``HttpClient`` KS-10), yang
  menegakkan allowlist, robots, jeda dan gerbang kontak User-Agent. Selama kontak belum ditetapkan
  semua tugas ini menjadi kesenjangan ``kontak_belum_ditetapkan`` di manifes.

Rekaman keluaran (``Record.kind``): ``apbd_realisasi``, ``apbd_anggaran``, ``anggaran_program``,
``realisasi_program``, ``pagu_pengadaan``, ``paket_pengadaan``, ``kontrak_paket``,
``realisasi_paket``, ``proyek_kandidat``, ``bukan_kandidat``, ``pdrb_sektor``, ``pdrb_total``,
``pdrb_pengeluaran``, ``pekerja_sektor``, ``pola_belanja_rumah_tangga``,
``indeks_kemahalan_konstruksi``, ``irio_sektor``, ``irio_transaksi``, ``upah_minimum``,
``ditolak`` (kode alasan, tanpa isi sel) dan ``catatan_format``. Kolom pribadi tidak pernah masuk
rekaman: pembaca memakai daftar putih kolom, pemeriksa nama kolom KS-10 tetap dijalankan paksa oleh
``run_collector``, dan pemeriksa nilai (``privasi.py``) membuang baris yang memuat NIK/telepon/email.
"""

from datetime import datetime, timezone
import os
from pathlib import Path

from ..base import (
    Collector, FetchTask, RawArtifact, Status, build_source_record, utc_iso,
)
from . import _umum, sumber_jauh, sumber_lokal
from .sumber_lokal import (
    LISENSI_BPS_SUBDOMAIN, PaketBps, PaketBpsTidakSah, cari_paket, locator_paket, normalisasi_paket_bps,
    periode_paket, satuan_paket, sumber_dipakai,
)

AKAR_REPO = Path(__file__).resolve().parents[6]
KELOMPOK = "ekonomi"
REGISTER = {
    "audit_pelabuhan": {
        "berkas": "contracts/kendal/port-actuals-audit-2026-12-06.json",
        "judul": "Audit bukti aktual anggaran dan realisasi Pelabuhan Kendal (register repo)",
        "locator": "budget.rows; reported.operations; sources[rup]",
        "diminta": ("Proyek historis Kendal berrealisasi dengan data pra-proyek (SIRUP, INAPROC, LPSE, DJPK). "
                    "Belum terkumpul: pengambilan langsung belum dijalankan."),
    },
    "kalibrasi_pelabuhan": {
        "berkas": "contracts/kendal/port-calibration-v1.json",
        "judul": "Kalibrasi Pelabuhan Kendal PH1: konteks upah dan UMK (register repo)",
        "locator": "context.umk_2027_idr; sources[umk-2027]",
        "diminta": "Kepgub UMK asli dari jdih.jatengprov.go.id (domain di luar allowlist).",
    },
}
_CONTENT_TYPE = {".pdf": "application/pdf", ".json": "application/json", ".csv": "text/csv"}


def _bersihkan(teks):
    return " ".join(str(teks).replace("�", "-").replace("\xa0", " ").split())


class EkonomiCollector(Collector):
    group = KELOMPOK
    personal_context = "fasilitas"

    def __init__(self, client=None, *, paket_bps=None, akar_repo=None, tugas_jauh=None):
        super().__init__(client)
        self.paket_bps = paket_bps if paket_bps is not None else os.environ.get("SANDBOX_BPS_PACKAGES")
        self.akar_repo = Path(akar_repo) if akar_repo is not None else AKAR_REPO
        self.tugas_jauh = sumber_jauh.TUGAS_JAUH if tugas_jauh is None else tuple(tugas_jauh)
        self._tugas = {}
        self._paket = None
        self._galat_paket = None
        self._info = {}

    # -- rencana ------------------------------------------------------------------------------

    def _muat_paket(self):
        if self._paket is None and self._galat_paket is None:
            if not self.paket_bps:
                self._galat_paket = "SANDBOX_BPS_PACKAGES tidak diatur"
            else:
                try:
                    self._paket = cari_paket(self.paket_bps)
                except (PaketBpsTidakSah, OSError) as exc:
                    self._galat_paket = str(exc) or type(exc).__name__
        return self._paket

    def _tugas_bps(self):
        paket = self._muat_paket()
        if paket is None:
            return [FetchTask(
                url="hasil-bps/kendal/2021-2025", group=KELOMPOK, task_id="lokal-paket-bps",
                filename="paket-bps-kendal", description="Paket BPS lokal hasil-bps tidak dapat dibaca",
                requested_data="Paket opini.bps.v1 Kendal 2021-2025 yang lolos verifikasi hash.",
                params={"jenis": "paket_bps_hilang", "alasan": self._galat_paket})]
        tugas = []
        for source_id in sorted(paket.sumber):
            if not sumber_dipakai(source_id):
                continue
            baris = paket.sumber[source_id]
            tugas.append(FetchTask(
                url=baris["url"], group=KELOMPOK, task_id=f"lokal-bps-{source_id}",
                filename=Path(baris["raw_file"]).name,
                description=f"{_bersihkan(baris['title'])} (paket lokal hasil-bps job {paket.job_id})",
                requested_data="Ekonomi Kendal dari paket BPS lokal.", license=LISENSI_BPS_SUBDOMAIN,
                params={"jenis": "paket_bps", "source_id": source_id}))
        return tugas

    def _tugas_register(self):
        return [FetchTask(
            url=info["berkas"], group=KELOMPOK, task_id=f"lokal-repo-{nama}",
            filename=Path(info["berkas"]).name, description=info["judul"], requested_data=info["diminta"],
            license=sumber_lokal._LISENSI_REGISTER,
            params={"jenis": "register_repo", "register": nama}) for nama, info in REGISTER.items()]

    def plan(self):
        tugas = [*self._tugas_bps(), *self._tugas_register(), *self.tugas_jauh]
        nama = [t.filename for t in tugas]
        if len(nama) != len(set(nama)):
            raise ValueError("FetchTask.filename harus unik per kelompok")
        self._tugas = {t.task_id: t for t in tugas}
        return tugas

    def _tugas_dari(self, task_id):
        if task_id not in self._tugas:
            self.plan()
        return self._tugas[task_id]

    # -- pengambilan --------------------------------------------------------------------------

    def _artifact(self, task, status, **isi):
        isi.setdefault("accessed_at", utc_iso(datetime.now(timezone.utc).timestamp()))
        return RawArtifact(task_id=task.task_id, url=task.url, group=task.group, status=status, **isi)

    def fetch(self, task):
        jenis = task.params.get("jenis")
        if jenis == "paket_bps_hilang":
            return self._artifact(task, Status.GAGAL, accessed_at="1970-01-01T00:00:00Z",
                                  detail=f"paket_bps_tidak_ditemukan:{task.params.get('alasan')}")
        if jenis == "paket_bps":
            return self._ambil_paket(task)
        if jenis == "register_repo":
            return self._ambil_register(task)
        return super().fetch(task)

    def _ambil_paket(self, task):
        paket, source_id = self._muat_paket(), task.params["source_id"]
        try:
            path = paket.berkas_mentah(source_id)
        except PaketBpsTidakSah as exc:
            return self._artifact(task, Status.GAGAL, accessed_at="1970-01-01T00:00:00Z",
                                  detail=f"paket_bps_tidak_sah:{exc}")
        return self._artifact(
            task, Status.DIAMBIL, accessed_at=utc_iso(paket.waktu_akses_utc(source_id)), final_url=task.url,
            sha256=paket.sumber[source_id]["sha256"], size_bytes=path.stat().st_size, path=str(path),
            content_type=_CONTENT_TYPE.get(path.suffix.lower()), robots="tidak_berlaku_paket_lokal",
            detail=f"paket_lokal_hasil_bps:{paket.job_id}")

    def _ambil_register(self, task):
        info = REGISTER[task.params["register"]]
        path = self.akar_repo / info["berkas"]
        try:
            dokumen = _umum.baca_json(path)
            sha = _umum.sha256_berkas(path)
        except (OSError, ValueError):
            return self._artifact(task, Status.GAGAL, accessed_at="1970-01-01T00:00:00Z",
                                  detail="register_repo_tidak_terbaca")
        sebagai = str(dokumen.get("as_of") or "")[:10] or "1970-01-01"
        return self._artifact(
            task, Status.DIAMBIL, accessed_at=f"{sebagai}T00:00:00Z", final_url=task.url, sha256=sha,
            size_bytes=path.stat().st_size, path=str(path), content_type="application/json",
            robots="tidak_berlaku_register_repo", detail="register_repo")

    # -- normalisasi --------------------------------------------------------------------------

    def normalize(self, artifact):
        tugas = self._tugas_dari(artifact.task_id)
        jenis = tugas.params.get("jenis")
        if jenis == "paket_bps":
            rekaman = normalisasi_paket_bps(tugas.task_id, self._muat_paket(), tugas.params["source_id"])
        elif jenis == "register_repo":
            dokumen = _umum.baca_json(artifact.file_path)
            if tugas.params["register"] == "audit_pelabuhan":
                rekaman = sumber_lokal.normalisasi_audit_pelabuhan(tugas.task_id, dokumen)
            else:
                rekaman = sumber_lokal.normalisasi_kalibrasi_pelabuhan(tugas.task_id, dokumen)
        else:
            rekaman = sumber_jauh.normalisasi_berkas(
                tugas.task_id, artifact.url, tugas.params.get("format", ""), artifact.file_path)
        self._catat(tugas.task_id, rekaman)
        return rekaman

    def _catat(self, task_id, rekaman):
        tahun, satuan = set(), set()
        for r in rekaman:
            for kunci in ("tahun", "tahun_anggaran", "tahun_berlaku"):
                if isinstance(r.values.get(kunci), int):
                    tahun.add(r.values[kunci])
            if r.values.get("satuan_asal"):
                satuan.add(r.values["satuan_asal"])
        self._info[task_id] = {"tahun": sorted(tahun), "satuan": sorted(satuan)}

    # -- asal-usul ----------------------------------------------------------------------------

    def _periode(self, task_id):
        tahun = self._info.get(task_id, {}).get("tahun") or []
        if not tahun:
            return "tidak_diketahui"
        return str(tahun[0]) if len(tahun) == 1 else f"{tahun[0]}-{tahun[-1]}"

    def _satuan(self, task_id):
        satuan = self._info.get(task_id, {}).get("satuan") or []
        return "; ".join(satuan) if satuan else "tidak_diketahui"

    def provenance(self, artifact):
        tugas = self._tugas_dari(artifact.task_id)
        jenis = tugas.params.get("jenis")
        if jenis == "paket_bps":
            return self._provenance_paket(artifact, tugas)
        if jenis == "register_repo":
            info = REGISTER[tugas.params["register"]]
            return build_source_record(
                artifact, source_id=f"REPO-{tugas.params['register']}", publisher=(
                    "Register Sandbox Kendal (kutipan agen atas dokumen Dishub Kendal, Pemkab Kendal "
                    "dan Gubernur Jawa Tengah)"),
                title=info["judul"], locator=info["locator"], observed_period=self._periode(tugas.task_id),
                geography_id=_umum.GEOGRAFI_KENDAL, original_unit=self._satuan(tugas.task_id),
                license=sumber_lokal._LISENSI_REGISTER, evidence_class="draft_quote",
                verification_status="unverified", release_date=artifact.accessed_date,
                transformation=("Kutipan agen dari dokumen asli; sha256 menunjuk berkas register repo "
                                f"{info['berkas']}, bukan dokumen sumber asli."))
        params = tugas.params
        return build_source_record(
            artifact, source_id=f"EKON-{Path(artifact.path).stem}", publisher=params["publisher"],
            title=params["judul"], locator=params["locator"], observed_period=self._periode(tugas.task_id),
            geography_id=params["geografi"], original_unit=self._satuan(tugas.task_id),
            license=tugas.license or "tidak_diketahui: syarat penggunaan belum ditemukan; referensi_saja",
            evidence_class="observation", verification_status="unverified",
            transformation=f"Dinormalkan menurut bentuk {params.get('format')}; nilai uang ke rupiah penuh.")

    def _provenance_paket(self, artifact, tugas):
        paket, source_id = self._muat_paket(), tugas.params["source_id"]
        baris = paket.sumber[source_id]
        rilis = baris.get("portal_release") or baris["release_date"]
        return build_source_record(
            artifact, source_id=f"BPS-KENDAL-{source_id}-JOB{paket.job_id}", publisher=baris["publisher"],
            title=_bersihkan(baris["title"]), locator=locator_paket(paket, source_id),
            observed_period=periode_paket(paket, source_id), geography_id=_umum.GEOGRAFI_KENDAL,
            original_unit=satuan_paket(paket, source_id), license=LISENSI_BPS_SUBDOMAIN,
            evidence_class="observation", verification_status="unverified", release_date=rilis,
            transformation=(f"Dibaca dari observasi.csv paket opini.bps.v1 job {paket.job_id} "
                            f"({paket.manifest.get('snapshot_id')}); nilai uang dikonversi ke rupiah penuh "
                            "dengan tahun harga."))

    def attribution(self, artifact):
        tugas = self._tugas_dari(artifact.task_id)
        if tugas.params.get("jenis") == "paket_bps":
            baris = self._muat_paket().sumber[tugas.params["source_id"]]
            return {"judul": _bersihkan(baris["title"]), "tanggal_akses": artifact.accessed_date,
                    "penulis": f"{baris['publisher']} ({_bersihkan(baris['producer'])})",
                    "tautan": baris["url"], "perlakuan_lisensi": "referensi_saja",
                    "catatan": "paket lokal hasil-bps; pengambilan langsung belum dijalankan"}
        if tugas.params.get("jenis") == "register_repo":
            return {"perlakuan_lisensi": "referensi_saja", "catatan": "kutipan belum terverifikasi"}
        return {"perlakuan_lisensi": "referensi_saja"}


__all__ = ["AKAR_REPO", "EkonomiCollector", "PaketBps", "REGISTER"]
