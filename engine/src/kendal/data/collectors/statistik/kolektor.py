"""Kolektor statistik dan wilayah Kendal di atas kerangka KS-10 (KS-11).

Catatan desain
--------------
``StatistikCollector`` mengisi ``plan``, ``fetch`` (berkas lokal disalin ke ``mentah/``, tugas
http lewat ``HttpClient`` apa adanya: kolektor tidak memotong penolakan allowlist, robots atau
kontak), ``normalize`` dan ``provenance``. Penormal (``normalizer`` pada ``Sumber``):

``kda_pdf`` (KDA 2026: sel kabupaten dari paket Opini + tabel kecamatan 1.1.3/3.1.1/3.1.5 dari
koordinat kata PDF), ``pdrb_pengeluaran_pdf`` (penduduk dan laju 2021-2025), ``proyeksi_atlas``
(proyeksi SP2020 2020-2035), ``indeks_wilayah`` (20 kecamatan / 286 desa + rekonsiliasi),
``batas_big`` (poligon BIG), ``halaman_tautan`` (menemukan tautan berkas pada halaman
publikasi/portal), ``tabel_bps_json`` (tabel BPS terstruktur, bentuk paket Opini) dan
``podes_desa_csv`` (variabel jarak/akses per desa bila Podes diperoleh dari permohonan resmi).

Aturan isi: nilai yang tidak ada TIDAK diisi; ``Record.values['nilai'] = None`` dengan
``reason_codes``. Nol terukur, sel kosong dan kegagalan baca berbeda arti. Tidak ada angka tanpa
asal: tiap rekaman membawa ``sumber_asal``, ``pointer`` (lokator di sumber) dan terhubung ke
SourceRecord artefaknya lewat ``task_id``.
"""

from collections import defaultdict
import csv
from decimal import Decimal, InvalidOperation
import io
import json
import os
import re
import time
from urllib.parse import urljoin

from ..base import Collector, RawArtifact, Record, Status, build_source_record, resolve_data_dir, utc_iso
from ..privacy import personal_columns
from . import pdf_kda, wilayah
from .lokal import LokalError, Paket, Roots, artifact_lokal, pilih_paket, sha256_file
from .pdf_kda import TabelKdaError, cari_halaman, kata_halaman
from .sumber import GROUP, katalog_bawaan, tanpa_url as tanpa_url_bawaan

KELOMPOK_UMUR = ("0-4", "5-9", "10-14", "15-19", "20-24", "25-29", "30-34", "35-39", "40-44", "45-49",
                 "50-54", "55-59", "60-64", "65-69", "70-74", "75+")
JENIS_KELAMIN = ("laki-laki", "perempuan", "total")
TAHUN_PODES = (2021, 2024, 2025)
_EXT = re.compile(r"\.(?:pdf|xlsx?|csv|zip|tiff?|geojson|json)(?:$|\?)", re.I)
_HREF = re.compile(r"""href\s*=\s*["']([^"'#>]+)["']""", re.I)
_NIK = re.compile(r"(?<!\d)\d{16}(?!\d)")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"(?<!\d)(?:\+62|62|0)8\d{8,11}(?!\d)")


def _angka(text):
    """Teks angka format Indonesia ke ``Decimal`` atau ``None``."""
    if text is None:
        return None
    value = str(text).strip()
    if not value or value in ("-", "–"):
        return None
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?", value):
        value = value.replace(".", "").replace(",", ".")
    elif "," in value and "." not in value:
        value = value.replace(",", ".")
    try:
        number = Decimal(value)
    except InvalidOperation:
        return None
    return number if number.is_finite() else None


def _jiwa(value, scale="1"):
    """``Decimal`` x skala menjadi bilangan bulat jiwa, atau ``None`` bila tidak bulat."""
    total = Decimal(value) * Decimal(scale)
    return int(total) if total == total.to_integral_value() else None


def _num(decimal):
    return None if decimal is None else (int(decimal) if decimal == decimal.to_integral_value() else float(decimal))


class StatistikCollector(Collector):
    group = GROUP
    personal_context = "fasilitas"

    def __init__(self, client=None, *, roots=None, data_dir=None, clock=time.time, sumber=None,
                 tanpa_url=None):
        super().__init__(client)
        self.roots = roots or Roots()
        self.data_dir = data_dir
        self.clock = clock
        self._sumber_arg = None if sumber is None else list(sumber)
        self._tanpa_url_arg = tanpa_url
        self.sumber = []
        self.tanpa_url = []
        self.paket = None
        self.paket_error = None
        self.tabel_kda = {}
        self._spec = {}
        self._indeks = None

    # -- rencana -------------------------------------------------------------------------

    def _muat_paket(self):
        try:
            job, summary, rejected = pilih_paket(self.roots.paket_bps)
            self.paket = Paket(job, summary)
            self.paket_ditolak = rejected
        except (LokalError, OSError, ValueError, KeyError) as exc:
            self.paket, self.paket_error, self.paket_ditolak = None, str(exc), {}

    def plan(self):
        self._muat_paket()
        if self._sumber_arg is None:
            self.sumber = katalog_bawaan(self.roots, self.paket)
            self.tanpa_url = tanpa_url_bawaan()
        else:
            self.sumber = self._sumber_arg
            self.tanpa_url = list(self._tanpa_url_arg or [])
        keys = [s.kunci for s in self.sumber]
        names = [s.filename for s in self.sumber]
        if len(keys) != len(set(keys)) or len(names) != len(set(names)):
            raise ValueError("kunci dan filename sumber harus unik per kelompok")
        self._spec = {s.kunci: s for s in self.sumber}
        return [s.task() for s in self.sumber]

    def spec(self, task_id):
        return self._spec[task_id]

    # -- pengambilan ---------------------------------------------------------------------

    def fetch(self, task):
        spec = self._spec[task.task_id]
        if spec.jenis == "lokal":
            if self.paket is None and spec.url.startswith("lokal:paket-bps/"):
                return RawArtifact(task_id=task.task_id, url=task.url, group=task.group, status=Status.GAGAL,
                                   accessed_at=utc_iso(self.clock()),
                                   detail=f"paket_bps_tidak_dapat_dipakai:{(self.paket_error or '')[:300]}")
            return artifact_lokal(task, self.roots, data_dir=self.data_dir, accessed_at=spec.accessed_at,
                                  clock=self.clock)
        return super().fetch(task)

    # -- normalisasi ---------------------------------------------------------------------

    def normalize(self, artifact):
        spec = self._spec[artifact.task_id]
        handler = getattr(self, f"_norm_{spec.normalizer}", None)
        if handler is None:
            raise ValueError(f"penormal tidak dikenal: {spec.normalizer}")
        return list(handler(artifact, spec))

    @staticmethod
    def _rec(kind, values, artifact, locator, reasons=()):
        return Record(kind, dict(values), artifact.task_id, locator, tuple(reasons))

    def _kosong(self, artifact, kelompok, reason, locator="-"):
        return self._rec("kosong", {"kelompok_data": kelompok, "nilai": None}, artifact, locator, (reason,))

    @property
    def indeks(self):
        if self._indeks is None:
            path = self.roots.kontrak / "contracts" / "county" / "geography-index.json"
            try:
                self._indeks = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                self._indeks = {"kecamatan": [], "desa": []}
        return self._indeks

    def _id_kecamatan(self):
        return {row["nama"]: row["id"] for row in self.indeks.get("kecamatan", [])}

    # paket BPS ------------------------------------------------------------------------

    def _paket_valid(self, artifact, sid):
        if self.paket is None:
            return None, "paket_bps_tidak_tersedia"
        row = self.paket.sumber.get(sid)
        if row is None:
            return None, "sumber_tidak_ada_di_paket"
        if row.get("sha256") != artifact.sha256:
            return None, "sha256_berkas_beda_dari_paket"
        return self.paket, None

    def _rekaman_penduduk(self, artifact, sid, indicators):
        paket, why = self._paket_valid(artifact, sid)
        if paket is None:
            return [self._kosong(artifact, "penduduk_paket_bps", why)]
        out = []
        for row in paket.observasi:
            if row["source_id"] != sid or row["indicator"] not in indicators:
                continue
            out += self._dari_baris(row, artifact)
        return out

    def _dari_baris(self, row, artifact):
        kind = row["indicator"]
        pointer = f"{row['source_id']}: {row['pointer']}"[:300]
        common = {"wilayah_id": "33.24", "tahun": int(row["year"]), "sumber_asal": row["source_id"],
                  "pointer": row["pointer"][:300], "tanggal_rilis": row["release_date"], "metode": row["method"]}
        try:
            value = Decimal(row["value"]) if row["value"] else None
        except InvalidOperation:
            value = None
        if kind == "penduduk":
            jiwa = _jiwa(value, row["scale"]) if value is not None else None
            return [self._rec("penduduk_kabupaten", dict(common, nilai=jiwa, satuan="jiwa", nilai_asal=row["raw_value"],
                                                          satuan_asal=row["unit"]), artifact, pointer,
                              () if jiwa is not None else ("nilai_tidak_bulat",))]
        if kind == "penduduk_laju":
            return [self._rec("penduduk_laju_kabupaten", dict(common, nilai=_num(value), satuan="persen",
                                                              nilai_asal=row["raw_value"]), artifact, pointer)]
        if kind == "kepadatan":
            return [self._rec("kepadatan_kabupaten", dict(common, nilai=_num(value), satuan="jiwa/km2",
                                                          nilai_asal=row["raw_value"]), artifact, pointer)]
        if kind == "ketergantungan":
            return [self._rec("rasio_ketergantungan_kabupaten",
                              dict(common, nilai=_num(value), satuan="per 100 penduduk 15-64",
                                   turunan_dari_16_kelompok_umur=True), artifact, pointer)]
        if kind == "umur_kelamin":
            group, _, sex = row["dimension"].partition(" | ")
            group = group.strip().replace("–", "-").replace("�", "-")
            jiwa = _jiwa(value, row["scale"]) if value is not None else None
            return [self._rec("penduduk_kelompok_umur",
                              dict(common, kelompok_umur=group, jenis_kelamin=sex.strip().lower(), nilai=jiwa,
                                   satuan="jiwa", nilai_asal=row["raw_value"]), artifact, pointer)]
        return []

    def _sel_umur_kosong(self, artifact, records):
        """Sel kelompok umur x jenis kelamin yang tidak ada di paket: kosong dengan alasan."""
        have = {(r.values["tahun"], r.values["kelompok_umur"], r.values["jenis_kelamin"])
                for r in records if r.kind == "penduduk_kelompok_umur"}
        years = sorted({r.values["tahun"] for r in records if r.kind == "penduduk_kelompok_umur"})
        ambigu = bool(self.paket and re.search(r"perempuan usia 35.39.*ambigu", self.paket.laporan, re.S))
        out = []
        for year in years:
            for group in KELOMPOK_UMUR:
                for sex in JENIS_KELAMIN:
                    if (year, group, sex) in have:
                        continue
                    reason = ("diabaikan_oleh_paket_format_ribuan_ambigu"
                              if ambigu and (group, sex) == ("35-39", "perempuan") else "sel_tidak_ada_di_paket_bps")
                    out.append(self._rec("penduduk_kelompok_umur", {
                        "wilayah_id": "33.24", "tahun": year, "sumber_asal": "dda", "kelompok_umur": group,
                        "jenis_kelamin": sex, "nilai": None, "satuan": "jiwa"}, artifact,
                        "dda: tabel 3.1.2", (reason,)))
        return out

    def _norm_pdrb_pengeluaran_pdf(self, artifact, spec):
        return self._rekaman_penduduk(artifact, "exp", {"penduduk", "penduduk_laju"})

    # KDA PDF --------------------------------------------------------------------------

    def _norm_kda_pdf(self, artifact, spec):
        out = self._rekaman_penduduk(artifact, "dda", {"kepadatan", "umur_kelamin", "ketergantungan"})
        out += self._sel_umur_kosong(artifact, out)
        out += self._tabel_kecamatan(artifact)
        return out

    def _halaman_tabel(self, path, sha, kebutuhan):
        """Peta tabel -> halaman PDF. Disimpan per sidik berkas supaya run ulang tidak mengekstrak ulang."""
        cache = resolve_data_dir(self.data_dir) / "standar" / GROUP / "_cache" / f"{sha}.halaman.json"
        cached = {}
        try:
            cached = json.loads(cache.read_text(encoding="utf-8")).get("halaman", {})
        except (OSError, ValueError):
            pass
        todo = {k: v for k, v in kebutuhan.items() if k not in cached}
        if todo:
            cached = dict(cached, **cari_halaman(path, todo))
            cache.parent.mkdir(parents=True, exist_ok=True)
            temp = cache.with_name(cache.name + ".part")
            temp.write_text(json.dumps({"versi": 1, "halaman": cached}, sort_keys=True), encoding="utf-8")
            os.replace(temp, cache)
        return cached

    def _tabel_kecamatan(self, artifact):
        path = artifact.file_path
        specs = (
            ("desa_kelurahan", ("1.1.3", "Letak Geografi", "Tepi Laut"), pdf_kda.tabel_desa_kelurahan, self._rec_desa),
            ("penduduk_kecamatan", ("3.1.1", "Rasio Jenis Kelamin Penduduk Menurut Kecamatan", "Penduduk (ribu)"),
             pdf_kda.tabel_penduduk_kecamatan, self._rec_penduduk_kec),
            ("umur_sekolah_kecamatan", ("3.1.5", "Penduduk Menurut Kelompok Umur per Kecamatan"),
             self._tabel_umur_sekolah, self._rec_umur_kec),
        )
        try:
            pages = self._halaman_tabel(path, artifact.sha256, {name: needles for name, needles, _, _ in specs})
        except LokalError as exc:
            return [self._kosong(artifact, "tabel_per_kecamatan_kda", str(exc))]
        out = []
        for name, needles, parser, maker in specs:
            try:
                if name not in pages:
                    raise TabelKdaError("halaman_tabel_tidak_ditemukan:" + "|".join(needles))
                table = parser(kata_halaman(path, pages[name]))
            except (TabelKdaError, LokalError) as exc:
                out.append(self._kosong(artifact, f"tabel_kda_{name}", f"tabel_tidak_terbaca:{exc}"))
                continue
            self.tabel_kda[name] = table
            out += maker(table, artifact, pages[name])
        return out

    @staticmethod
    def _tabel_umur_sekolah(words):
        return pdf_kda.baca_tabel(words, kolom=3, kolom_dijumlah=(0, 1, 2))

    def _rec_desa(self, table, artifact, page):
        ids = self._id_kecamatan()
        out = []
        for name, tokens in table.baris.items():
            for k, tahun in enumerate(TAHUN_PODES):
                tepi, bukan = pdf_kda.angka_id(tokens[k]), pdf_kda.angka_id(tokens[3 + k])
                strip = (name, k) in table.nol_dari_strip or (name, 3 + k) in table.nol_dari_strip
                out.append(self._rec("desa_kelurahan_per_kecamatan", {
                    "wilayah_id": ids.get(name), "nama_kecamatan": name, "tahun": tahun, "tepi_laut": int(tepi),
                    "bukan_tepi_laut": int(bukan), "jumlah": int(tepi + bukan), "nol_dari_strip_bps": strip,
                    "sumber_asal": "Podes (BPS) dalam KDA 2026", "pointer": f"PDF {page}; tabel 1.1.3"},
                    artifact, f"PDF {page}; tabel 1.1.3; {name}", () if ids.get(name) else ("kecamatan_tidak_ada_di_indeks",)))
        return out

    def _satuan_penduduk_terbukti(self, table):
        if self.paket is None:
            return False
        rows = self.paket.baris("penduduk", year="2025")
        if not rows:
            return False
        reference = Decimal(rows[0]["value"]) * Decimal(rows[0]["scale"])
        total = sum(pdf_kda.angka_id(t[0]) for t in table.baris.values())
        return abs(total - reference) <= Decimal(5)

    def _rec_penduduk_kec(self, table, artifact, page):
        ids = self._id_kecamatan()
        proven = self._satuan_penduduk_terbukti(table)
        out = []
        for name, tokens in table.baris.items():
            reasons = [] if ids.get(name) else ["kecamatan_tidak_ada_di_indeks"]
            if not proven:
                reasons.append("satuan_jiwa_belum_terbukti_terhadap_paket")
            out.append(self._rec("penduduk_kecamatan", {
                "wilayah_id": ids.get(name), "nama_kecamatan": name, "tahun": 2025,
                "nilai": int(pdf_kda.angka_id(tokens[0])), "satuan": "jiwa", "nilai_asal": tokens[0],
                "catatan_satuan": "kepala tabel menulis ribu; besaran angka adalah jiwa"
                                  + ("; jumlah 20 kecamatan cocok dengan penduduk kabupaten 2025 paket" if proven else ""),
                "laju_persen_2024_2025": float(pdf_kda.angka_id(tokens[1])),
                "sumber_asal": "Proyeksi Penduduk Interim 2020-2025 (BPS) dalam KDA 2026",
                "pointer": f"PDF {page}; tabel 3.1.1"}, artifact, f"PDF {page}; tabel 3.1.1; {name}", reasons))
        return out

    def _rec_umur_kec(self, table, artifact, page):
        ids = self._id_kecamatan()
        out = []
        for name, tokens in table.baris.items():
            for j, group in enumerate(("5-6", "7-12", "13-15")):
                out.append(self._rec("penduduk_kelompok_umur_kecamatan", {
                    "wilayah_id": ids.get(name), "nama_kecamatan": name, "tahun": 2025, "kelompok_umur": group,
                    "nilai": int(pdf_kda.angka_id(tokens[j])), "satuan": "jiwa", "nilai_asal": tokens[j],
                    "sumber_asal": "Dinas Kependudukan dan Pencatatan Sipil Kendal dalam KDA 2026",
                    "pointer": f"PDF {page}; tabel 3.1.5"}, artifact, f"PDF {page}; tabel 3.1.5; {name}",
                    () if ids.get(name) else ("kecamatan_tidak_ada_di_indeks",)))
        return out

    # proyeksi -------------------------------------------------------------------------

    def _norm_proyeksi_atlas(self, artifact, spec):
        data = json.loads(artifact.file_path.read_text(encoding="utf-8"))
        paket = {}
        if self.paket is not None:
            for row in self.paket.baris("penduduk"):
                paket[int(row["year"])] = _jiwa(Decimal(row["value"]), row["scale"])
        out = []
        for point in data["titik"]:
            year = int(point["periode"])
            same = (paket[year] == point["nilai"]) if year in paket else None
            out.append(self._rec("proyeksi_penduduk_kabupaten", {
                "wilayah_id": "33.24", "tahun": year, "nilai": int(point["nilai"]), "satuan": "jiwa",
                "satuan_asal": point.get("satuanAsal"), "label_sumber": point.get("label"),
                "basis": point.get("basis"), "cocok_dengan_paket_bps": same, "sumber_asal": point.get("sumberId"),
                "pointer": point.get("halaman")}, artifact, f"{point.get('halaman')}; {year}",
                () if same is not False else ("beda_dari_paket_bps",)))
        return out

    # wilayah --------------------------------------------------------------------------

    def _geojson_lokal(self, kunci):
        spec = self._spec.get(kunci)
        if spec is None:
            return None, None
        try:
            path = self.roots.resolve(spec.url)
            return json.loads(path.read_text(encoding="utf-8")), path
        except (LokalError, OSError, ValueError):
            return None, None

    def _norm_indeks_wilayah(self, artifact, spec):
        indeks = json.loads(artifact.file_path.read_text(encoding="utf-8"))
        kec, kec_path = self._geojson_lokal("batas_big_kecamatan")
        desa, desa_path = self._geojson_lokal("batas_big_desa")
        if kec is None or desa is None:
            selisih, ringkasan = wilayah.struktur_kode(indeks)[0], {"perbandingan_big": "tidak_diperiksa:batas_big_tidak_tersedia"}
            ringkasan.update({"kecamatan": len(indeks["kecamatan"]), "desa_kelurahan": len(indeks["desa"]),
                              "jumlah_selisih": len(selisih)})
        else:
            selisih, ringkasan = wilayah.rekonsiliasi(indeks, kec, desa, self.tabel_kda.get("desa_kelurahan"))
            selisih += self._periksa_sha_batas(indeks, kec_path, desa_path)
            ringkasan["jumlah_selisih"] = len(selisih)
        bad = defaultdict(list)
        for item in selisih:
            bad[item.id].append(item.jenis)
        out = []
        for row in indeks["kecamatan"]:
            out.append(self._rec("wilayah_kecamatan", {
                "wilayah_id": row["id"], "nama": row["nama"], "jenis": "Kecamatan", "centroid_lat": row["centroidLat"],
                "centroid_lon": row["centroidLon"], "status_padanan": "selisih" if bad.get(row["id"]) else "cocok"},
                artifact, f"kecamatan {row['id']}", tuple(bad.get(row["id"], ()))))
        for row in indeks["desa"]:
            out.append(self._rec("wilayah_desa", {
                "wilayah_id": row["id"], "nama": row["nama"], "jenis": row.get("kind"), "kecamatan_id": row["districtId"],
                "centroid_lat": row["centroidLat"], "centroid_lon": row["centroidLon"],
                "status_padanan": "selisih" if bad.get(row["id"]) else "cocok"},
                artifact, f"desa {row['id']}", tuple(bad.get(row["id"], ()))))
        for item in selisih:
            out.append(self._rec("selisih_wilayah", item.to_dict(), artifact, f"{item.tingkat} {item.id}", (item.jenis,)))
        out.append(self._rec("rekonsiliasi_wilayah", ringkasan, artifact, "ringkasan"))
        return out

    @staticmethod
    def _periksa_sha_batas(indeks, kec_path, desa_path):
        declared = ((indeks.get("source") or {}).get("boundaries") or {})
        out = []
        for level, path in (("kecamatan", kec_path), ("desa", desa_path)):
            want = (declared.get(level) or {}).get("sha256")
            if want and sha256_file(path) != want:
                out.append(wilayah.Selisih(level, "-", "-", "sha256_batas_big_beda_dari_indeks", f"deklarasi={want}"))
        return out

    def _norm_batas_big(self, artifact, spec):
        data = json.loads(artifact.file_path.read_text(encoding="utf-8"))
        tingkat = spec.kunci.rsplit("_", 1)[-1]
        out = []
        for index, feature in enumerate(data["features"]):
            props, geom = feature["properties"], feature["geometry"]
            tipadm = props.get("tipadm")
            out.append(self._rec("batas_big", {
                "tingkat": tingkat, "nama": props.get("nama"), "tipadm": tipadm,
                "jenis": wilayah.TIPADM.get(tipadm), "tipe_geometri": geom["type"],
                "jumlah_poligon": len(wilayah._polys(geom)), "bbox": wilayah.bbox(geom)},
                artifact, f"fitur {index}"))
        return out

    # halaman dan tabel dari internet (rekaman atau pengambilan langsung) ---------------

    def _norm_halaman_tautan(self, artifact, spec):
        html = artifact.file_path.read_bytes()[:5_000_000].decode("utf-8", errors="replace")
        base = artifact.final_url or artifact.url
        links = sorted({urljoin(base, h) for h in _HREF.findall(html) if _EXT.search(h)})
        if not links:
            return [self._kosong(artifact, "tautan_berkas", "tidak_ada_tautan_berkas_pada_halaman")]
        return [self._rec("tautan_berkas", {"url": link, "nama_berkas": link.split("?")[0].rsplit("/", 1)[-1],
                                            "ekstensi": link.split("?")[0].rsplit(".", 1)[-1].lower()},
                          artifact, link) for link in links]

    def _norm_tabel_bps_json(self, artifact, spec):
        data = json.loads(artifact.file_path.read_text(encoding="utf-8"))
        try:
            table = data["data"][1]
            rows = table["data"]
        except (KeyError, IndexError, TypeError):
            return [self._kosong(artifact, "tabel_bps", "bentuk_tabel_tidak_dikenal")]
        ids = self._id_kecamatan()
        out = []
        for row in rows:
            label = row.get("label_raw") or row.get("label") or ""
            wid = "33.24" if label.strip().lower() in ("kabupaten kendal", "jumlah", "total") else ids.get(label)
            reasons = [] if wid else ["label_wilayah_tidak_dikenal"]
            for var, cell in (row.get("variables") or {}).items():
                number = _angka(cell.get("value_raw") or cell.get("value"))
                out.append(self._rec("tabel_bps_baris", {
                    "wilayah_id": wid, "label": label, "kode_bps": row.get("kode_wilayah"), "variabel": var,
                    "tahun": int(table["tahun_data"]) if str(table.get("tahun_data", "")).isdigit() else None,
                    "judul_tabel": (table.get("judul_tabel") or "")[:300], "nilai": _num(number),
                    "nilai_asal": cell.get("value_raw"), "satuan": row.get("satuan")}, artifact,
                    f"{table.get('judul_tabel', '')[:80]}; {label}; {var}",
                    reasons + ([] if number is not None else ["sel_kosong_di_sumber"])))
        return out or [self._kosong(artifact, "tabel_bps", "tabel_tanpa_baris")]

    def _norm_podes_desa_csv(self, artifact, spec):
        text = artifact.file_path.read_bytes().decode("utf-8-sig")
        valid = {row["id"] for row in self.indeks.get("desa", [])}
        numeric = ("jarak_kantor_kecamatan_km", "jarak_kantor_kabupaten_km")
        out, dropped = [], 0
        reader = csv.DictReader(io.StringIO(text))
        # Kolom bernama pribadi dibuang kerangka; pemeriksa nilai hanya untuk kolom yang lolos itu.
        checked = [c for c in (reader.fieldnames or []) if c not in personal_columns(reader.fieldnames or [])]
        for number, row in enumerate(reader, start=2):
            if any(_NIK.search(str(row.get(c) or "")) or _EMAIL.search(str(row.get(c) or ""))
                   or _PHONE.search(str(row.get(c) or "")) for c in checked):
                dropped += 1
                continue
            values, reasons = dict(row), []
            code = (row.get("kode_desa") or "").strip()
            values["wilayah_id"] = code if code in valid else None
            if code not in valid:
                reasons.append("kode_desa_tidak_ada_di_indeks")
            for column in numeric:
                if column in row:
                    parsed = _angka(row[column])
                    values[column] = _num(parsed)
                    if parsed is None:
                        reasons.append(f"{column}:sel_kosong_di_sumber")
            values["sumber_asal"] = "Podes tingkat desa (permohonan resmi BPS Kendal)"
            out.append(self._rec("podes_desa", values, artifact, f"baris {number}", reasons))
        if dropped:
            out.append(self._rec("baris_dibuang_pii", {"jumlah": dropped, "alasan": "nilai_mirip_nik_telepon_atau_email"},
                                 artifact, "seluruh berkas", ("pii_berbasis_nilai",)))
        return out

    # -- provenance ----------------------------------------------------------------------

    def provenance(self, artifact):
        from kendal.contract import validate

        spec = self._spec[artifact.task_id]
        source = build_source_record(
            artifact, source_id=f"statistik:{spec.kunci}", publisher=spec.publisher, title=spec.title,
            locator=spec.locator, observed_period=spec.observed_period, geography_id=spec.geography_id,
            original_unit=spec.original_unit, license=spec.license, evidence_class=spec.evidence_class,
            verification_status=spec.verification_status, access=spec.access, release_date=spec.release_date,
            transformation=spec.transformation)
        if spec.jenis == "lokal":
            if spec.public_url:
                source = dict(source, source_uri=spec.public_url)
            source["transformation"] = (spec.transformation or "") + f" [salinan lokal: {artifact.url}]"
            source["transformation"] = source["transformation"].strip()
        return validate("SourceRecord", source)

    def attribution(self, artifact):
        spec = self._spec[artifact.task_id]
        return dict(spec.atribusi or {})
