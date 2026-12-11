"""Katalog sumber kolektor statistik dan wilayah (KS-11).

Catatan desain
--------------
Satu ``Sumber`` = satu ``FetchTask`` beserta bahan SourceRecord-nya. Dua jenis:

* ``lokal``: berkas warisan yang hanya dibaca (paket BPS Opini, atlas, kontrak). URL logis
  ``lokal:<alias>/<rel>``; ``public_url`` adalah alamat publik asalnya untuk SourceRecord.
* ``http``: pengambilan lewat klien KS-10 (``HttpClient``). Klien yang memutuskan boleh atau
  tidaknya (allowlist, robots, kontak User-Agent); kolektor tidak memotong dan tidak
  menghindari penolakan. ``kandidat=True`` berarti alamat belum diverifikasi (halaman induk
  portal) dan hanya dipakai untuk menemukan berkas; tidak ada alamat berkas yang dikarang.

``TanpaUrl`` mencatat sumber yang diminta rencana tetapi tidak punya alamat terverifikasi
(Podes desa, tabel SP2020 per kecamatan/desa, WebAPI BPS): kolektor tidak membuat tugas
untuknya, manifes mencatatnya sebagai kesenjangan eksplisit.

Semua alamat di bawah berasal dari berkas lokal (``sumber.csv`` paket BPS, ``penduduk.json``
atlas, ``allowlist.json``) atau halaman induk portal yang dikenal; tidak ada ID tabel karangan.
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone
from urllib.parse import urlsplit

from ..base import FetchTask, utc_iso

GROUP = "statistik"

LISENSI_BPS = ("tidak_diketahui: publikasi di kendalkab.bps.go.id; S&K www.bps.go.id (pasal 13) mensyaratkan "
               "kredit ke BPS tetapi belum terbukti berlaku untuk subdomain ini; diperlakukan referensi_saja")
LISENSI_BIG = "tidak_diketahui: izin publikasi tertulis BIG belum diverifikasi; hanya untuk pemakaian lokal"
LISENSI_PORTAL = "tidak_diketahui: halaman induk portal, syarat penggunaan belum dibaca"


@dataclass(frozen=True)
class Sumber:
    kunci: str
    normalizer: str
    url: str
    filename: str
    jenis: str  # "lokal" | "http"
    publisher: str
    title: str
    locator: str
    observed_period: str
    geography_id: str
    original_unit: str
    license: str
    description: str = ""
    requested_data: str = ""
    evidence_class: str = "observation"
    verification_status: str = "unverified"
    access: str = "public"
    release_date: str | None = None
    public_url: str | None = None
    accessed_at: str | None = None  # ISO UTC; tanggal akses asli untuk berkas lokal
    transformation: str | None = None
    kandidat: bool = False
    atribusi: dict = field(default_factory=dict)

    @property
    def host(self):
        return urlsplit(self.url).hostname if self.jenis == "http" else None

    def task(self):
        return FetchTask(url=self.url, group=GROUP, task_id=self.kunci, filename=self.filename,
                         description=self.description or self.title, requested_data=self.requested_data,
                         license=self.license, params={"kunci": self.kunci, "jenis": self.jenis})


@dataclass(frozen=True)
class TanpaUrl:
    kunci: str
    host: str | None
    kelompok_data: str
    alasan: str
    requested_data: str


def iso_utc(text):
    """ISO 8601 (boleh berzona) menjadi ``YYYY-MM-DDTHH:MM:SSZ`` UTC; ``None`` bila kosong/rusak."""
    if not text:
        return None
    try:
        value = datetime.fromisoformat(text)
    except ValueError:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return utc_iso(value.timestamp())


def katalog_bawaan(roots, paket=None):
    """Daftar ``Sumber`` untuk Kendal. ``paket`` = ``lokal.Paket`` terverifikasi atau ``None``."""
    job = paket.job if paket is not None else "tidak-ada"
    src = (lambda sid, key: paket.sumber.get(sid, {}).get(key) if paket is not None else None)
    atlas_proyeksi = _proyeksi_sumber(roots)
    bps_atribusi = {"penulis": "BPS Kabupaten Kendal", "tautan": None}
    kda_pub, exp_pub = src("dda", "url"), src("exp", "url")
    items = [
        Sumber(
            kunci="kda2026_pdf", normalizer="kda_pdf", jenis="lokal",
            url=f"lokal:paket-bps/{job}/raw/dda.pdf", filename="bps-kendal-dalam-angka-2026.pdf",
            publisher="BPS Kabupaten Kendal", title="Kabupaten Kendal Dalam Angka 2026",
            locator="tabel 1.1.3 (Podes), 3.1.1, 3.1.2, 3.1.5; sel kabupaten dari paket Opini",
            observed_period="2021-2025", geography_id="33.24",
            original_unit="jiwa; desa/kelurahan; persen; jiwa/km2", license=LISENSI_BPS,
            description="Kendal Dalam Angka 2026: penduduk, kelompok umur, kecamatan, desa menurut Podes",
            release_date=src("dda", "portal_release"), public_url=kda_pub,
            accessed_at=iso_utc(src("dda", "access_time")),
            transformation=(f"Salinan lokal paket Opini job {job}; sel kabupaten dibaca dari observasi.csv, "
                            "tabel per kecamatan dibaca dari koordinat kata PDF (pdftotext -bbox)"),
            atribusi=dict(bps_atribusi, tautan=kda_pub),
        ),
        Sumber(
            kunci="pdrb_pengeluaran_pdf", normalizer="pdrb_pengeluaran_pdf", jenis="lokal",
            url=f"lokal:paket-bps/{job}/raw/exp.pdf", filename="bps-kendal-pdrb-pengeluaran-2021-2025.pdf",
            publisher="BPS Kabupaten Kendal", title="PDRB Kabupaten Kendal Menurut Pengeluaran 2021-2025",
            locator="tabel 4.1 (penduduk dan laju pertumbuhan)", observed_period="2021-2025",
            geography_id="33.24", original_unit="ribu jiwa; persen", license=LISENSI_BPS,
            description="Penduduk pertengahan tahun 2021-2025 untuk pembagi per kapita PDRB",
            release_date=src("exp", "portal_release"), public_url=exp_pub,
            accessed_at=iso_utc(src("exp", "access_time")),
            transformation=f"Salinan lokal paket Opini job {job}; sel dibaca dari observasi.csv",
            atribusi=dict(bps_atribusi, tautan=exp_pub),
        ),
        atlas_proyeksi,
        Sumber(
            kunci="indeks_wilayah", normalizer="indeks_wilayah", jenis="lokal",
            url="lokal:kontrak/contracts/county/geography-index.json", filename="kendal-geography-index.json",
            publisher="BIG (batas) dan Kemendagri (kode), olahan Atlas Kendal",
            title="Indeks wilayah Kabupaten Kendal: 20 kecamatan dan 286 desa/kelurahan",
            locator="geography-index.json: kecamatan[20], desa[286]", observed_period="batas 2026-12-03",
            geography_id="33.24", original_unit="kode wilayah; derajat desimal", license=LISENSI_BIG,
            evidence_class="derived", access="restricted",
            description="Indeks kode wilayah proyek (kontrak county)", release_date=None,
            accessed_at="2026-12-03T00:00:00Z",
            transformation="Olahan Atlas Kendal dari batas BIG; kode belum diverifikasi ke Kepmendagri",
        ),
        _batas("kecamatan", roots),
        _batas("desa", roots),
        Sumber(
            kunci="kda2026_halaman", normalizer="halaman_tautan", jenis="http", kandidat=False,
            url=kda_pub or "https://kendalkab.bps.go.id/", filename="kendalkab-kda-2026-halaman.html",
            publisher="BPS Kabupaten Kendal", title="Halaman publikasi Kabupaten Kendal Dalam Angka 2026",
            locator="halaman publikasi", observed_period="2026-02-27", geography_id="33.24",
            original_unit="tautan berkas", license=LISENSI_BPS, evidence_class="observation",
            requested_data="Berkas PDF Kendal Dalam Angka edisi terbaru dari halaman publikasi BPS Kendal",
        ),
        Sumber(
            kunci="pdrb_pengeluaran_halaman", normalizer="halaman_tautan", jenis="http",
            url=exp_pub or "https://kendalkab.bps.go.id/", filename="kendalkab-pdrb-pengeluaran-halaman.html",
            publisher="BPS Kabupaten Kendal", title="Halaman publikasi PDRB Kendal menurut pengeluaran",
            locator="halaman publikasi", observed_period="2026-04-30", geography_id="33.24",
            original_unit="tautan berkas", license=LISENSI_BPS,
            requested_data="Berkas PDF PDRB menurut pengeluaran (penduduk pertengahan tahun)",
        ),
        Sumber(
            kunci="proyeksi_jateng_halaman", normalizer="halaman_tautan", jenis="http",
            url=atlas_proyeksi.public_url or "https://jateng.bps.go.id/", filename="jateng-proyeksi-sp2020-halaman.html",
            publisher="BPS Provinsi Jawa Tengah", title="Halaman publikasi proyeksi penduduk SP2020 Jawa Tengah",
            locator="halaman publikasi", observed_period="2020-2035", geography_id="33.24",
            original_unit="tautan berkas", license=LISENSI_BPS,
            requested_data="Proyeksi penduduk kabupaten/kota Jawa Tengah 2020-2035 hasil SP2020",
        ),
        Sumber(
            kunci="batas_tanahair_beranda", normalizer="halaman_tautan", jenis="http", kandidat=True,
            url="https://tanahair.indonesia.go.id/", filename="tanahair-beranda.html",
            publisher="Badan Informasi Geospasial (BIG)", title="Beranda Ina-Geoportal (kandidat batas administrasi)",
            locator="halaman induk", observed_period="-", geography_id="33.24",
            original_unit="tautan berkas", license=LISENSI_PORTAL,
            requested_data="Layer batas administrasi desa/kelurahan resmi BIG untuk Kabupaten Kendal "
                           "(layer desa belum terkonfirmasi, PRD 3.2)",
        ),
        Sumber(
            kunci="batas_big_beranda", normalizer="halaman_tautan", jenis="http", kandidat=True,
            url="https://big.go.id/", filename="big-beranda.html",
            publisher="Badan Informasi Geospasial (BIG)", title="Beranda BIG (kandidat batas administrasi)",
            locator="halaman induk", observed_period="-", geography_id="33.24",
            original_unit="tautan berkas", license=LISENSI_PORTAL,
            requested_data="Syarat penggunaan dan izin publikasi batas administrasi BIG",
        ),
        Sumber(
            kunci="grid_worldpop_beranda", normalizer="halaman_tautan", jenis="http", kandidat=True,
            url="https://data.worldpop.org/", filename="worldpop-beranda.html",
            publisher="WorldPop", title="Beranda data WorldPop (kandidat grid penduduk 2020)",
            locator="halaman induk", observed_period="2020", geography_id="33.24",
            original_unit="tautan berkas", license=LISENSI_PORTAL,
            requested_data="Berkas grid penduduk 100 m Indonesia 2020 (estimasi, CC BY 4.0 menurut PRD 3.2); "
                           "ketersediaan berkas diverifikasi saat ingest",
        ),
    ]
    return items


def tanpa_url():
    return [
        TanpaUrl("podes_desa_jarak_akses", None, "podes_per_desa",
                 "perlu_permohonan_resmi_bps_kendal_dan_perjanjian_penggunaan_data",
                 "Podes 2024 tingkat desa (jarak ke kantor camat/kabupaten dan kemudahan akses) lewat permohonan "
                 "resmi BPS Kendal (PRD 3.7)"),
        TanpaUrl("sp2020_kecamatan_desa", "www.bps.go.id", "sp2020_per_wilayah",
                 "url_tabel_belum_diverifikasi_kolektor_tidak_mengarang_alamat",
                 "Hasil SP2020 per kecamatan dan desa/kelurahan Kabupaten Kendal"),
        TanpaUrl("webapi_bps_tabel_dinamis", "webapi.bps.go.id", "tabel_dinamis_bps",
                 "perlu_token_api_milik_pemilik_dan_keputusan_mode_domain",
                 "Tabel dinamis BPS penduduk menurut kecamatan dan kelompok umur 2021-2024 lewat WebAPI"),
        TanpaUrl("kda_kecamatan_edisi_lama", "kendalkab.bps.go.id", "kecamatan_dalam_angka",
                 "tidak_ada_lokal_url_belum_diverifikasi_domain_ditahan",
                 "Kecamatan Dalam Angka (20 kecamatan) edisi 2021-2025 untuk penduduk per kecamatan runtut waktu"),
    ]


def _proyeksi_sumber(roots):
    import json

    path = roots.atlas / "data" / "turunan" / "seri-panjang" / "penduduk.json"
    public, license_, title = None, "tidak_diketahui", "Proyeksi Penduduk Kabupaten/Kota Provinsi Jawa Tengah 2020-2035"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        meta = next(iter(data["sumber"].values()))
        public = meta.get("url") or None
        license_ = "tidak_diketahui: " + (meta.get("lisensi") or "lisensi tidak dinyatakan").replace("\ufffd", "-")
    except (OSError, ValueError, KeyError, StopIteration):
        pass
    return Sumber(
        kunci="proyeksi_atlas", normalizer="proyeksi_atlas", jenis="lokal",
        url="lokal:atlas/data/turunan/seri-panjang/penduduk.json", filename="atlas-penduduk-proyeksi-sp2020.json",
        publisher="BPS Provinsi Jawa Tengah (olahan Atlas Kendal)", title=title,
        locator="Tabel 4.25.1.3 (PDF 294-295)", observed_period="2020-2035", geography_id="33.24",
        original_unit="ribu jiwa", license=license_, evidence_class="derived",
        description="Proyeksi penduduk Kendal berbasis SP2020 (tahun dasar 2020)",
        public_url=public, accessed_at=None,
        transformation="Seri titik olahan Atlas Kendal; nilai ribu jiwa dikalikan 1000",
        atribusi={"penulis": "BPS Provinsi Jawa Tengah", "tautan": public},
    )


def _batas(tingkat, roots):
    import json

    jalur = f"big/kendal-{tingkat}.geojson"
    accessed = None
    try:
        data = json.loads((roots.atlas / "dunia-mentah-kabupaten" / "manifest-sumber.json").read_text(encoding="utf-8"))
        for row in data.get("entri", []):
            if row.get("jalur") == jalur:
                accessed = iso_utc(row.get("tanggal"))
    except (OSError, ValueError):
        pass
    return Sumber(
        kunci=f"batas_big_{tingkat}", normalizer="batas_big", jenis="lokal",
        url=f"lokal:atlas/dunia-mentah-kabupaten/{jalur}", filename=f"big-batas-kendal-{tingkat}.geojson",
        publisher="Badan Informasi Geospasial (BIG)",
        title=f"Batas administrasi {tingkat} Kabupaten Kendal (arsip batas Atlas)",
        locator=f"kendal-{tingkat}.geojson", observed_period="arsip batas 2026-11-30", geography_id="33.24",
        original_unit="poligon WGS84", license=LISENSI_BIG, access="restricted",
        description=f"Poligon batas {tingkat} (nama dan tipadm, tanpa kode)", accessed_at=accessed,
        transformation="Arsip lokal Atlas Kendal; BIG menyediakan batas dan nama, kode berasal dari indeks wilayah",
    )
