"""Snapshot, cakupan dan manifes lengkap kolektor statistik (KS-11).

Catatan desain
--------------
* Snapshot: seluruh ``Record`` hasil normalisasi (kolom pribadi sudah dibuang oleh kerangka)
  ditulis deterministik ke ``<SANDBOX_DATA_DIR>/standar/statistik/<snapshot_id>/``.
  ``snapshot_id`` = ``statistik-`` + 16 hex pertama SHA-256 atas rekaman terurut dan sidik berkas;
  tanggal tidak ikut, jadi run ulang tanpa perubahan menghasilkan id sama dan tidak menulis
  ulang; sumber berubah menghasilkan id baru (snapshot baru, bukan penimpaan).
* Cakupan: baris ``kelompok data x tahun x status x alasan kosong``; tahun beruntun dengan
  status, jumlah dan alasan sama digabung menjadi rentang. Status dihitung dari rekaman nyata.
* Manifes lengkap: manifes kerangka ditambah bidang (tambahan, kerangka tidak diubah)
  ``status_domain_allowlist``, ``pengambilan_langsung`` (kesenjangan eksplisit "pengambilan
  langsung belum dijalankan" per sumber), ``kesenjangan_tanpa_url``, ``wilayah``, ``paket_bps``,
  ``snapshot`` dan ``cakupan``. Tidak ada cap waktu di luar ``tanggal_akses`` kerangka.
"""

import copy
import hashlib
import json
import os

from ..base import USABLE_STATUSES, resolve_data_dir
from .sumber import GROUP

DOMAIN_WAJIB = ("www.bps.go.id", "webapi.bps.go.id", "kendalkab.bps.go.id", "jateng.bps.go.id", "big.go.id",
                "tanahair.indonesia.go.id", "data.worldpop.org")
CATATAN_LANGSUNG = "pengambilan langsung belum dijalankan"
CATATAN_SLOT = {
    "penduduk_per_kecamatan": "kepala tabel menulis ribu; besaran jiwa diuji ke penduduk kabupaten 2025 paket BPS",
    "kelompok_umur_x_jenis_kelamin": "proyeksi interim BPS 2020-2025; 16 kelompok umur x 3 (L, P, total)",
    "penduduk_usia_sekolah_5_6_7_12_13_15": "sumber Dukcapil (registrasi), bukan proyeksi BPS; tidak sebanding langsung dengan baris proyeksi",
    "desa_kelurahan_per_kecamatan_podes": "dari Podes; strip BPS dibaca nol (jumlah kolom diuji ke total)",
}


def _canon(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def rekaman(run_result):
    """Semua rekaman hasil normalisasi sebagai kamus terurut (deterministik)."""
    rows = []
    for result in run_result.results:
        for rec in result.records:
            rows.append({"kind": rec.kind, "task_id": rec.task_id, "locator": rec.locator,
                         "reason_codes": list(rec.reason_codes), "values": dict(rec.values)})
    return sorted(rows, key=lambda r: (r["kind"], r["task_id"], r["locator"], _canon(r["values"])))


def bangun_snapshot(run_result):
    rows = rekaman(run_result)
    hashes = sorted((r.task.task_id, r.artifact.sha256) for r in run_result.results
                    if r.artifact.status in USABLE_STATUSES)
    digest = hashlib.sha256(_canon({"rekaman": rows, "berkas": hashes}).encode("utf-8")).hexdigest()
    kinds = {}
    for row in rows:
        kinds[row["kind"]] = kinds.get(row["kind"], 0) + 1
    return {"id": f"statistik-{digest[:16]}", "sha256": digest, "jumlah_rekaman": len(rows),
            "per_jenis": dict(sorted(kinds.items())), "rekaman": rows}


def tulis_snapshot(snapshot, data_dir=None):
    """Tulis snapshot bila belum ada. Mengembalikan ``(path, dibuat)``."""
    folder = resolve_data_dir(data_dir) / "standar" / GROUP / snapshot["id"]
    if (folder / "meta.json").is_file():
        return folder, False
    folder.mkdir(parents=True, exist_ok=True)
    lines = "".join(_canon(row) + "\n" for row in snapshot["rekaman"])
    for name, text in (("rekaman.jsonl", lines),
                       ("meta.json", json.dumps({k: snapshot[k] for k in ("id", "sha256", "jumlah_rekaman", "per_jenis")},
                                                sort_keys=True, ensure_ascii=False, indent=2) + "\n")):
        temp = folder / (name + ".part")
        temp.write_bytes(text.encode("utf-8"))
        os.replace(temp, folder / name)
    return folder, True


# -- cakupan -----------------------------------------------------------------------------

_TAHUN = tuple(range(2021, 2026))
# kelompok, tingkat, jenis rekaman, tahun, harapan sel per tahun, kunci sumber, alasan bila kosong
SLOT = (
    ("penduduk_total", "kabupaten", "penduduk_kabupaten", _TAHUN, 1, "pdrb_pengeluaran_pdf",
     "tidak_ada_di_paket_bps_lokal"),
    ("laju_pertumbuhan_penduduk", "kabupaten", "penduduk_laju_kabupaten", _TAHUN, 1, "pdrb_pengeluaran_pdf",
     "tidak_ada_di_paket_bps_lokal"),
    ("kepadatan_penduduk", "kabupaten", "kepadatan_kabupaten", _TAHUN, 1, "kda2026_pdf",
     "tidak_ada_di_paket_bps_lokal: hanya KDA 2026 (data 2025) yang terbaca; KDA edisi lama belum diambil"),
    ("kelompok_umur_x_jenis_kelamin", "kabupaten", "penduduk_kelompok_umur", _TAHUN, 48, "kda2026_pdf",
     "tidak_ada_di_paket_bps_lokal: hanya KDA 2026 (data 2025) yang terbaca; KDA edisi lama belum diambil"),
    ("rasio_ketergantungan", "kabupaten", "rasio_ketergantungan_kabupaten", _TAHUN, 1, "kda2026_pdf",
     "tidak_ada_di_paket_bps_lokal: turunan 16 kelompok umur KDA 2026 (2025) saja"),
    ("penduduk_per_kecamatan", "kecamatan", "penduduk_kecamatan", _TAHUN, 20, "kda2026_pdf",
     "tabel_kecamatan_edisi_lama_tidak_ada_lokal: Kecamatan Dalam Angka belum diambil (kendalkab.bps.go.id ditahan)"),
    ("penduduk_usia_sekolah_5_6_7_12_13_15", "kecamatan", "penduduk_kelompok_umur_kecamatan", _TAHUN, 60, "kda2026_pdf",
     "tabel_edisi_lama_tidak_ada_lokal: hanya KDA 2026 (2025); kelompok umur lain per kecamatan tidak ada di tabel itu"),
    ("desa_kelurahan_per_kecamatan_podes", "kecamatan", "desa_kelurahan_per_kecamatan", _TAHUN, 20, "kda2026_pdf",
     "tabel_hanya_memuat_2021_2024_2025"),
    ("proyeksi_penduduk_sp2020", "kabupaten", "proyeksi_penduduk_kabupaten", tuple(range(2020, 2036)), 1,
     "proyeksi_atlas", "tidak_ada_di_seri_atlas"),
)


def _status(filled, expected):
    return "terisi" if filled >= expected else ("sebagian" if filled else "kosong")


def _gap_reason(run_result, key):
    for result in run_result.results:
        if result.task.task_id == key and result.artifact.status not in USABLE_STATUSES:
            return f"{result.artifact.status.value}: {result.artifact.detail}".strip()
    return None


def bangun_cakupan(run_result, tanpa_url=()):
    """Baris cakupan. ``tanpa_url`` = daftar ``TanpaUrl`` untuk alasan grup yang tidak punya tugas."""
    by_kind = {}
    for result in run_result.results:
        for rec in result.records:
            by_kind.setdefault(rec.kind, []).append(rec)
    rows = []
    for kelompok, tingkat, kind, years, expected, key, default in SLOT:
        gap = _gap_reason(run_result, key)
        per_year = []
        for year in years:
            recs = [r for r in by_kind.get(kind, []) if r.values.get("tahun") == year]
            filled = sum(1 for r in recs if r.values.get("nilai") is not None or kind == "desa_kelurahan_per_kecamatan")
            reasons = sorted({c for r in recs if r.values.get("nilai") is None and kind != "desa_kelurahan_per_kecamatan"
                              for c in r.reason_codes})
            status = _status(filled, expected)
            reason = "" if status == "terisi" else ("; ".join(reasons) if reasons else (gap or default))
            per_year.append((year, status, filled, expected, reason))
        rows += _gabung(kelompok, tingkat, key, per_year)
    rows += _baris_wilayah(by_kind)
    rows += _baris_tanpa_sumber(run_result, by_kind, tanpa_url)
    return rows


def _gabung(kelompok, tingkat, sumber, per_year):
    out, run = [], []
    for item in per_year + [None]:
        if run and (item is None or item[1:] != run[-1][1:]):
            first, last = run[0][0], run[-1][0]
            out.append({"kelompok_data": kelompok, "tingkat": tingkat,
                        "tahun": str(first) if first == last else f"{first}-{last}", "status": run[0][1],
                        "terisi": run[0][2], "harapan": run[0][3], "alasan_kosong": run[0][4], "sumber": sumber,
                        "catatan": CATATAN_SLOT.get(kelompok, "")})
            run = []
        if item is not None:
            run.append(item)
    return out


def _baris_wilayah(by_kind):
    rows = []
    for tingkat, kind, expected in (("kecamatan", "wilayah_kecamatan", 20), ("desa_kelurahan", "wilayah_desa", 286)):
        recs = by_kind.get(kind, [])
        ok = sum(1 for r in recs if r.values.get("status_padanan") == "cocok")
        status = _status(ok, expected) if recs else "kosong"
        reasons = sorted({c for r in recs if r.values.get("status_padanan") != "cocok" for c in r.reason_codes})
        rows.append({"kelompok_data": "padanan_indeks_wilayah_ke_big_dan_podes", "tingkat": tingkat,
                     "tahun": "batas 2026-12-03", "status": status, "terisi": ok, "harapan": expected,
                     "catatan": "kode Kemendagri belum diverifikasi ke Kepmendagri; padanan kode BPS-Kemendagri belum ada",
                     "alasan_kosong": "" if status == "terisi" else ("; ".join(reasons) or "indeks_wilayah_tidak_terbaca"),
                     "sumber": "indeks_wilayah"})
    for tingkat, expected in (("kecamatan", 20), ("desa", 286)):
        recs = [r for r in by_kind.get("batas_big", []) if r.values.get("tingkat") == tingkat]
        rows.append({"kelompok_data": "batas_administrasi_big", "tingkat": tingkat, "tahun": "arsip 2026-11-30",
                     "status": _status(len(recs), expected) if recs else "kosong", "terisi": len(recs),
                     "harapan": expected, "alasan_kosong": "" if len(recs) >= expected else "arsip_batas_tidak_terbaca",
                     "sumber": f"batas_big_{tingkat}", "catatan": "lisensi tidak_diketahui (izin publikasi BIG belum diverifikasi)"})
    return rows


def _baris_tanpa_sumber(run_result, by_kind, tanpa_url):
    reasons = {t.kunci: t for t in tanpa_url}
    podes = [r for r in by_kind.get("podes_desa", []) if r.values.get("wilayah_id")]
    jarak = [r for r in podes if r.values.get("jarak_kantor_kecamatan_km") is not None]
    def reason(key, fallback):
        item = reasons.get(key)
        return f"{item.alasan}" if item else fallback
    worldpop = _gap_reason(run_result, "grid_worldpop_beranda")
    rows = [
        {"kelompok_data": "podes_desa_jarak_kemudahan_akses", "tingkat": "desa_kelurahan", "tahun": "2024",
         "status": _status(len(jarak), 286), "terisi": len(jarak), "harapan": 286,
         "alasan_kosong": "" if len(jarak) >= 286 else reason("podes_desa_jarak_akses", "tidak_ada"),
         "sumber": "podes_desa_jarak_akses", "catatan": ""},
        {"kelompok_data": "penduduk_per_desa_kelurahan_sp2020", "tingkat": "desa_kelurahan", "tahun": "2020",
         "status": "kosong", "terisi": 0, "harapan": 286,
         "alasan_kosong": reason("sp2020_kecamatan_desa", "tidak_ada"), "sumber": "sp2020_kecamatan_desa",
         "catatan": ""},
        {"kelompok_data": "grid_penduduk_terbuka_worldpop", "tingkat": "grid_100m", "tahun": "2020",
         "status": "kosong", "terisi": 0, "harapan": 1,
         "alasan_kosong": worldpop or "tautan_berkas_belum_ditemukan", "sumber": "grid_worldpop_beranda",
         "catatan": "estimasi 2020 (label estimasi); " + CATATAN_LANGSUNG},
    ]
    return rows


def render_cakupan_md(rows):
    lines = ["| Kelompok data | Tingkat | Tahun | Status | Terisi/harapan | Alasan kosong |", "|---|---|---|---|---|---|"]
    for row in rows:
        lines.append(f"| {row['kelompok_data']} | {row['tingkat']} | {row['tahun']} | {row['status']} | "
                     f"{row['terisi']}/{row['harapan']} | {row['alasan_kosong'].replace('|', '/') or '-'} |")
    return "\n".join(lines)


# -- manifes lengkap ---------------------------------------------------------------------


def _mode(allowlist, host):
    entry = allowlist.match(host) if host else None
    return entry.get("proposed_mode") if entry else "tidak_terdaftar"


def lengkapi_manifes(run_result, collector, allowlist, snapshot, *, mode_klien, tanpa_url=None):
    """Manifes kerangka + bidang KS-11. ``mode_klien``: ``langsung`` atau ``rekaman``."""
    manifest = copy.deepcopy(run_result.manifest)
    tanpa = list(collector.tanpa_url if tanpa_url is None else tanpa_url)
    per_sumber, hosts = [], {}
    for spec in collector.sumber:
        if spec.jenis != "http":
            continue
        raw = next((r.artifact.status for r in run_result.results if r.task.task_id == spec.kunci), None)
        # Keadaan sumber, bukan hasil satu run: diambil dan tidak_berubah sama-sama "tersedia".
        status = "tersedia" if raw in USABLE_STATUSES else (raw.value if raw is not None else None)
        mode = _mode(allowlist, spec.host)
        hosts.setdefault(spec.host, []).append(spec.kunci)
        per_sumber.append({"kunci": spec.kunci, "url": spec.url, "domain": spec.host, "mode_allowlist": mode,
                           "status_klien": status, "url_kandidat_belum_diverifikasi": spec.kandidat,
                           "catatan": CATATAN_LANGSUNG if status != "tersedia" else "tersedia"})
    for item in tanpa:
        if item.host:
            hosts.setdefault(item.host, []).append(item.kunci)
    for host in DOMAIN_WAJIB:
        hosts.setdefault(host, [])
    manifest["status_domain_allowlist"] = {
        host: {"mode_allowlist": _mode(allowlist, host), "sumber": sorted(keys)}
        for host, keys in sorted(hosts.items())}
    manifest["status_domain_allowlist_dasar"] = {
        "disetujui_pemilik": allowlist.approved_by is not None,
        "kontak_user_agent_ditetapkan": allowlist.contact is not None,
    }
    for gap in manifest["kesenjangan"]:
        spec = collector.spec(gap["tugas"])
        gap["domain"] = spec.host
        gap["mode_allowlist"] = _mode(allowlist, spec.host) if spec.host else "lokal"
        gap["catatan"] = CATATAN_LANGSUNG if spec.jenis == "http" else "berkas lokal tidak dapat dipakai"
    dijalankan = any(row["status_klien"] == "tersedia" for row in per_sumber)
    manifest["pengambilan_langsung"] = {
        "mode_klien": mode_klien, "dijalankan": dijalankan and mode_klien == "langsung",
        "catatan": CATATAN_LANGSUNG if not (dijalankan and mode_klien == "langsung") else "sebagian sumber diambil",
        "per_sumber": sorted(per_sumber, key=lambda r: r["kunci"]),
    }
    manifest["kesenjangan_tanpa_url"] = sorted((
        {"kunci": t.kunci, "domain": t.host, "mode_allowlist": _mode(allowlist, t.host) if t.host else None,
         "kelompok_data": t.kelompok_data, "alasan": t.alasan, "jenis_data_diminta": t.requested_data,
         "catatan": CATATAN_LANGSUNG} for t in tanpa), key=lambda r: r["kunci"])
    summary = [r.values for result in run_result.results for r in result.records if r.kind == "rekonsiliasi_wilayah"]
    selisih = [r.values for result in run_result.results for r in result.records if r.kind == "selisih_wilayah"]
    manifest["wilayah"] = {"ringkasan": summary[0] if summary else None, "selisih": selisih}
    paket = collector.paket
    manifest["paket_bps"] = (
        {"job": paket.job, "snapshot_id": paket.summary["snapshot_id"], "status": paket.summary["status"],
         "job_ditolak": collector.paket_ditolak} if paket is not None else {"error": collector.paket_error})
    manifest["snapshot"] = {k: snapshot[k] for k in ("id", "sha256", "jumlah_rekaman", "per_jenis")}
    manifest["cakupan"] = bangun_cakupan(run_result, tanpa)
    return manifest
