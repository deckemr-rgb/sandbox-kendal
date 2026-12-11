"""Bangun, tulis (bersha256, di luar Git) dan baca snapshot penduduk per desa."""

import hashlib
import json
import os
from pathlib import Path

from kendal.contract import read_json
from kendal.contract_v4 import CONTRACTS

from .alokasi import METHOD, QUALITY, STATUS, alokasikan
from .bangunan import hitung_bangunan_per_desa

SCHEMA = "kendal.penduduk_desa/1"
TAHUN = 2025
NAMA_BERKAS = "penduduk-desa.json"
PROKSI_NAMA = "jumlah_bangunan_osm_berbobot_per_desa"
BATAS = ("Estimasi alokasi proporsional terhadap proksi bangunan OSM, BUKAN data resmi BPS/Dukcapil. "
         "Jumlah per kecamatan sama dengan angka KDA BPS 2025; sebaran di dalam kecamatan mengikuti kerapatan bangunan "
         "(tidak membedakan hunian dan bukan hunian, bergantung kelengkapan pemetaan OSM). Pengganti: Kecamatan Dalam "
         "Angka BPS setelah kontak User-Agent ditetapkan pemilik.")


def data_dir():
    return Path(os.environ.get("SANDBOX_DATA_DIR", "E:/sandbox-kendal/data-kendal"))


def _json_text(document):
    return json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def load_total_kecamatan(statistik_dir=None, tahun=TAHUN):
    """({kecamatan_id: jiwa}, sumber) dari snapshot statistik KS-11 (rekaman ``penduduk_kecamatan``)."""
    base = Path(statistik_dir) if statistik_dir else data_dir() / "standar" / "statistik"
    if (base / "rekaman.jsonl").is_file():
        pilih = base
    else:
        calon = sorted(p for p in base.glob("statistik-*") if (p / "rekaman.jsonl").is_file()) if base.is_dir() else []
        if not calon:
            raise FileNotFoundError(f"Snapshot statistik KS-11 tidak ada di {base}")
        pilih = calon[-1]
    total, nama = {}, {}
    for baris in (pilih / "rekaman.jsonl").read_text(encoding="utf-8").splitlines():
        rekaman = json.loads(baris)
        if rekaman["kind"] != "penduduk_kecamatan":
            continue
        nilai = rekaman["values"]
        if nilai["tahun"] == tahun:
            total[nilai["wilayah_id"]] = int(nilai["nilai"])
            nama[nilai["wilayah_id"]] = nilai.get("nama_kecamatan")
    if not total:
        raise ValueError(f"penduduk_kecamatan_{tahun}_tidak_ada")
    meta = json.loads((pilih / "meta.json").read_text(encoding="utf-8"))
    return total, {"snapshot_id": meta["id"], "sha256": meta["sha256"], "jenis": "penduduk_kecamatan", "tahun": tahun,
                   "asal": "BPS Kecamatan/Kabupaten Kendal Dalam Angka 2026 tabel 3.1.1 (via KS-11)"}


def bangun_dokumen(total_kecamatan, sumber_total, indeks, proksi_hasil):
    """Dokumen snapshot dari masukan yang sudah dibaca (murni, deterministik)."""
    desa_kec = {d["id"]: d["districtId"] for d in indeks["desa"]}
    nama_desa = {d["id"]: d["nama"] for d in indeks["desa"]}
    nama_kec = {k["id"]: k["nama"] for k in indeks["kecamatan"]}
    bobot = proksi_hasil["bobot"]
    hasil, info = alokasikan(total_kecamatan, desa_kec, {d: bobot.get(d) for d in desa_kec})
    desa = []
    for kode in sorted(desa_kec):
        item = hasil[kode]
        w = bobot.get(kode)
        desa.append({
            "desa_id": kode, "nama": nama_desa[kode], "kecamatan_id": desa_kec[kode],
            "estimasi_jiwa": item["estimasi"], "reason_codes": item["reason_codes"],
            "proksi": None if w is None else round(float(w), 6),
            "bangunan_terkait": proksi_hasil["bangunan_terkait"].get(kode, 0),
            "quality": QUALITY, "method": METHOD, "status": STATUS})
    kecamatan = [dict(info[k], kecamatan_id=k, nama=nama_kec.get(k), quality=QUALITY, method=METHOD, status=STATUS,
                      jumlah_desa=sum(1 for v in desa_kec.values() if v == k)) for k in sorted(info)]
    return {
        "schema": SCHEMA, "tahun": TAHUN, "quality": QUALITY, "method": METHOD, "status": STATUS,
        "proksi": {"nama": PROKSI_NAMA, "aturan": "bangunan yang menyentuh n desa menyumbang 1/n ke tiap desa; "
                   "bangunan tanpa adminIds tidak dihitung", "sumber": proksi_hasil["sumber"],
                   "ringkasan": proksi_hasil["ringkasan"]},
        "sumber_total_kecamatan": sumber_total,
        "total_kabupaten": sum(total_kecamatan.values()),
        "jumlah_estimasi_desa": sum(d["estimasi_jiwa"] or 0 for d in desa),
        "desa_terisi": sum(d["estimasi_jiwa"] is not None for d in desa),
        "desa_kosong": sum(d["estimasi_jiwa"] is None for d in desa),
        "batas_validitas": BATAS, "kecamatan": kecamatan, "desa": desa}


def tulis(dokumen, out_dir=None):
    """Tulis ``penduduk-desa-<sha16>/penduduk-desa.json`` + ``meta.json``; kembalikan direktori."""
    teks = _json_text(dokumen)
    sha = hashlib.sha256(teks.encode("utf-8")).hexdigest()
    root = Path(out_dir) if out_dir else data_dir() / "standar" / "penduduk"
    tujuan = root / f"penduduk-desa-{sha[:16]}"
    tujuan.mkdir(parents=True, exist_ok=True)
    (tujuan / NAMA_BERKAS).write_text(teks, encoding="utf-8", newline="\n")
    (tujuan / "meta.json").write_text(_json_text({"id": tujuan.name, "sha256": sha, "berkas": NAMA_BERKAS}),
                                      encoding="utf-8", newline="\n")
    return tujuan


def bangun_dan_tulis(out_dir=None, revc_dir=None, statistik_dir=None, indeks=None):
    """Alur penuh dari data lokal: REV-C + snapshot statistik -> snapshot penduduk desa."""
    indeks = indeks or read_json(CONTRACTS / "county" / "geography-index.json")
    total, sumber = load_total_kecamatan(statistik_dir)
    proksi = hitung_bangunan_per_desa(revc_dir, {d["id"] for d in indeks["desa"]})
    return tulis(bangun_dokumen(total, sumber, indeks, proksi), out_dir)


def load_desa_population(path=None):
    """Baca snapshot (versi terakhir bila ``path`` kosong); verifikasi sha256. Mengembalikan dokumen (dict)."""
    p = Path(path) if path else None
    if p is None:
        root = data_dir() / "standar" / "penduduk"
        calon = sorted(x for x in root.glob("penduduk-desa-*") if (x / NAMA_BERKAS).is_file()) if root.is_dir() else []
        if not calon:
            raise FileNotFoundError(f"Snapshot penduduk desa (KS-16) tidak ada di {root}")
        p = calon[-1]
    if p.is_dir():
        berkas, meta = p / NAMA_BERKAS, p / "meta.json"
    else:
        berkas, meta = p, p.with_name("meta.json")
    isi = berkas.read_bytes()
    if meta.is_file() and json.loads(meta.read_text(encoding="utf-8"))["sha256"] != hashlib.sha256(isi).hexdigest():
        raise ValueError("sha256_snapshot_penduduk_tidak_cocok")
    dokumen = json.loads(isi.decode("utf-8"))
    if dokumen.get("schema") != SCHEMA:
        raise ValueError("skema_snapshot_penduduk_tidak_dikenal")
    return dokumen
