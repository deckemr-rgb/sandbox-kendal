"""Bagian bersama kolektor fasilitas (KS-12): pembaca tabel, pemeriksa nilai pribadi, pemetaan Record.

Catatan desain
--------------
* Skema ``Record`` kolektor fasilitas (``kind = "fasilitas_kandidat"``) HANYA memuat kolom whitelist
  ``RECORD_KEYS``; tidak ada kolom untuk nama orang, NIK, alamat rumah atau kontak. Kolom sumber lain dibuang
  pada saat normalisasi dan namanya dicatat di ``atribusi`` manifes (``kolom_sumber_dibuang``), selain
  pemeriksa nama kolom milik kerangka (``run_collector``) yang tetap berjalan pada Record.
* Pemeriksa NILAI (``scan_value``): 16 digit yang tampak NIK, surel dan nomor telepon. Kerangka KS-10 belum
  memiliki pemindai nilai (requirement.md butir 6), sehingga kolektor fasilitas memindai setiap sel teks yang
  diambilnya (nama, kategori, kode). Baris yang cocok dibuang dan dihitung di ``atribusi``; nilai tidak disalin.
* Rekaman diterima dalam CSV atau JSON (daftar objek, atau objek dengan kunci ``data``/``rows``/``items``).
  Bentuk HTML portal sumber nyata belum diverifikasi dan tidak diurai (lihat docs/evidence/ks-12.md).
"""

import csv
import io
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import urlsplit

from kendal.data.collectors.base import Collector, FetchTask, Record, build_source_record
from kendal.facility.registry import Candidate

GROUP = "fasilitas"
KIND = "fasilitas_kandidat"

RECORD_KEYS = (
    "object_ref", "source_id", "source_rank", "name", "category", "lon", "lat", "admin_codes",
    "building_ref", "functions", "capacity", "schedule", "status", "verified_at", "target_groups",
    "observed_status",
)

NIK_LIKE = re.compile(r"(?<!\d)\d{16}(?!\d)")
EMAIL_LIKE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE_LIKE = re.compile(r"(?<![\w.])(?:\+62|62|0)[\s.-]?8\d{1,3}[\s.-]?\d{3,4}[\s.-]?\d{2,5}(?![\w])"
                        r"|(?<![\w.])\(?0\d{2,3}\)?[\s.-]\d{5,8}(?![\w])")


def scan_value(text):
    """Daftar jenis nilai pribadi pada ``text`` (kosong bila bersih)."""
    if not isinstance(text, str):
        return []
    found = []
    if NIK_LIKE.search(text):
        found.append("nik_16_digit")
    if EMAIL_LIKE.search(text):
        found.append("surel")
    if PHONE_LIKE.search(text):
        found.append("telepon")
    return found


def fold_key(name):
    text = unicodedata.normalize("NFKD", str(name)).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def read_rows(path):
    """Baca CSV atau JSON (dikenali dari isi) menjadi daftar kamus. Berkas diperlakukan sebagai data."""
    raw = path.read_bytes()
    text = raw.decode("utf-8-sig")
    if text.lstrip().startswith(("{", "[")):  # isi menentukan, bukan akhiran nama berkas
        data = json.loads(text)
        if isinstance(data, dict):
            for key in ("data", "rows", "items", "elements", "features"):
                if isinstance(data.get(key), list):
                    data = data[key]
                    break
        if not isinstance(data, list) or not all(isinstance(r, dict) for r in data):
            raise ValueError("JSON rekaman harus berupa daftar objek")
        return data
    return list(csv.DictReader(io.StringIO(text)))


def pick(row, aliases):
    """Nilai pertama yang tidak kosong dari kolom ``aliases`` (dicocokkan pada nama terlipat)."""
    folded = {fold_key(k): v for k, v in row.items()}
    for alias in aliases:
        value = folded.get(alias)
        if value is not None and str(value).strip() != "":
            return value
    return None


def to_float(value):
    try:
        number = float(str(value).strip().replace(",", "."))
    except (TypeError, ValueError):
        return None
    return number if number == number and abs(number) != float("inf") else None


def admin_code(value):
    """Kode desa Kemendagri ``33.24.kk.dddd`` dari bentuk bertitik atau 10 digit; selain itu ``None``."""
    if value is None:
        return None
    text = str(value).strip()
    if re.fullmatch(r"33\.24\.\d{2}\.\d{4}", text):
        return text
    digits = re.sub(r"\D", "", text)
    if len(digits) == 10 and digits.startswith("3324"):
        return f"{digits[:2]}.{digits[2:4]}.{digits[4:6]}.{digits[6:]}"
    return None


def operating_status(value):
    folded = fold_key(value or "")
    if folded in ("aktif", "buka", "beroperasi", "operasional"):
        return "aktif"
    if folded in ("tutup_sementara", "libur"):
        return "tutup_sementara"
    if folded in ("tidak_aktif", "tutup", "tidak_beroperasi", "nonaktif"):
        return "tidak_beroperasi"
    return "tidak_diketahui"


def columns_of(rows):
    seen = []
    for row in rows:
        for key in row:
            if key not in seen:
                seen.append(key)
    return seen


def personal_source_columns(rows):
    """Kolom sumber yang dikenali pemeriksa nama kolom milik kerangka sebagai pribadi (untuk dicatat)."""
    from kendal.data.collectors.privacy import personal_columns

    return sorted(personal_columns(columns_of(rows), context="fasilitas"))


def default_observed_status(verified_at):
    """``teramati`` hanya bila sumber memuat tanggal verifikasi; selain itu ``asumsi``.

    Titik POI dari OSM/Overture dan daftar sumber berstatus ``unverified``: tidak ada pengamatan lapangan oleh
    proyek ini. Enum ObservedStatus v4 (teramati/diestimasi/asumsi) tidak punya nilai "belum diverifikasi", jadi
    nilai paling hati-hati yang sah dipakai.
    """
    return "teramati" if verified_at else "asumsi"


def make_record(task_id, locator, **values):
    unknown = set(values) - set(RECORD_KEYS)
    if unknown:
        raise ValueError(f"Kolom Record fasilitas tidak dikenal: {sorted(unknown)}")
    full = {key: values.get(key) for key in RECORD_KEYS}
    full["admin_codes"] = list(full["admin_codes"] or [])
    full["functions"] = [list(f) for f in (full["functions"] or [])]
    full["target_groups"] = list(full["target_groups"] or [])
    full["status"] = full["status"] or "tidak_diketahui"
    full["observed_status"] = full["observed_status"] or default_observed_status(full.get("verified_at"))
    return Record(KIND, full, task_id, locator)


def candidate_from_values(values):
    """``Candidate`` dari ``Record.values`` (hasil ``make_record``)."""
    schedule = values.get("schedule")
    return Candidate(
        object_ref=values["object_ref"], source_id=values["source_id"], name=values.get("name"),
        category=values.get("category"), lon=values.get("lon"), lat=values.get("lat"),
        source_rank=values.get("source_rank", 9), admin_codes=tuple(values.get("admin_codes") or ()),
        building_ref=values.get("building_ref"),
        functions=tuple(tuple(f) for f in (values.get("functions") or ())),
        capacity=values.get("capacity"), schedule=tuple(schedule) if schedule else None,
        status=values.get("status") or "tidak_diketahui", verified_at=values.get("verified_at"),
        target_groups=tuple(values.get("target_groups") or ()),
        observed_status=values.get("observed_status") or default_observed_status(values.get("verified_at")))


# -- kelas dasar kolektor sumber HTTP ------------------------------------------------------

LICENSE_UNKNOWN = "tidak_diketahui; diperlakukan referensi_saja"
LICENSE_SYNTHETIC = "sintetis (rekaman uji, bukan data sumber)"


class FasilitasSourceCollector(Collector):
    """Dasar kolektor daftar resmi dan OSM. Subkelas mengisi atribut kelas dan ``normalize``.

    ``synthetic=True`` melabeli SourceRecord ``synthetic`` (rekaman uji). ``observed_period`` dan ``data_date``
    (tanggal rujukan data untuk kapasitas) berasal dari pemanggil; tanpa itu nilainya ``tidak_diketahui`` dan
    kapasitas tetap kosong.
    """

    group = GROUP
    personal_context = "fasilitas"
    key = ""
    publisher = ""
    title = ""
    default_url = ""
    filename = ""
    requested_data = ""
    source_rank = 0
    unverified_address = True
    license_text = None  # lisensi sumber bila diketahui dan terdokumentasi

    def __init__(self, client=None, *, url=None, synthetic=False, observed_period=None, data_date=None):
        super().__init__(client)
        self.url = url or self.default_url
        self.synthetic = synthetic
        self.observed_period = observed_period or "tidak_diketahui"
        self.data_date = data_date
        self.stats = {}

    # -- rencana ---------------------------------------------------------------------------

    def _status_note(self):
        host = urlsplit(self.url).hostname or ""
        client = self.client
        direct = client is None or getattr(client, "direct", True)
        parts = ["pengambilan langsung belum dijalankan" if direct else "diuji terhadap rekaman sintetis"]
        allowlist = getattr(client, "allowlist", None)
        if allowlist is not None:
            entry = allowlist.match(host)
            parts.append(f"allowlist: {entry.get('proposed_mode')}" if entry else f"allowlist: host {host} tidak terdaftar")
        if self.unverified_address:
            parts.append("alamat berkas belum terverifikasi")
        return "; ".join(parts)

    def plan(self):
        return [FetchTask(
            url=self.url, group=GROUP, task_id=self.key, filename=self.filename,
            description=f"{self.title} ({self.publisher})",
            requested_data=f"{self.requested_data} [{self._status_note()}]")]

    # -- bantu normalisasi -----------------------------------------------------------------

    def source_id(self, artifact):
        return f"fas-{self.key}-{(artifact.sha256 or 'tanpa-hash')[:12]}"

    def _stat(self, artifact):
        return self.stats.setdefault(artifact.task_id, {
            "baris_dibaca": 0, "baris_dilewati_nilai_pribadi": {}, "baris_dilewati_perorangan": 0,
            "baris_tanpa_koordinat": 0, "kolom_sumber_dibuang": []})

    def pii_gate(self, artifact, texts):
        """True bila baris aman. Jenis nilai pribadi yang ditemukan dihitung; nilainya tidak disalin."""
        found = sorted({kind for text in texts for kind in scan_value(text)})
        if not found:
            return True
        counter = self._stat(artifact)["baris_dilewati_nilai_pribadi"]
        for kind in found:
            counter[kind] = counter.get(kind, 0) + 1
        return False

    def provenance(self, artifact):
        return build_source_record(
            artifact, source_id=self.source_id(artifact), publisher=self.publisher, title=self.title,
            locator=f"berkas {Path(artifact.path).name}, seluruh baris",
            observed_period=self.observed_period, geography_id="33.24",
            original_unit="satu baris per fasilitas",
            license=LICENSE_SYNTHETIC if self.synthetic else (self.license_text or LICENSE_UNKNOWN),
            evidence_class="synthetic" if self.synthetic else "observation",
            verification_status="synthetic" if self.synthetic else "unverified",
            access="synthetic" if self.synthetic else "public",
            transformation=("Diurai ke kolom whitelist kolektor fasilitas; kolom pribadi dan nilai pribadi dibuang "
                            "(kendal.data.collectors.fasilitas.common)."))

    def attribution(self, artifact):
        stats = self.stats.get(artifact.task_id, {})
        return {"penerbit": self.publisher, "judul": self.title, "catatan_normalisasi": stats}
