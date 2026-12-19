#!/usr/bin/env python3
"""Bangun paket "arsip lokal Atlas Kendal" dari folder data/sumber milik pemilik (BACA-SAJA).

Tahap 1 (skrip ini, deterministik, tanpa menjalankan apa pun dari arsip):
  - mendaftar SEMUA berkas (jalur relatif, ukuran, sha256, jenis);
  - membaca isi berkas tabel (xlsx, csv) secara apa adanya ke rekaman `tabel` (nilai sel, nomor baris asli);
  - menyalin berkas tabel byte-persis ke `mentah/` (+ SHA256SUMS.txt) agar paket dapat diperiksa tanpa arsip asli;
  - berkas PDF, GeoJSON, zip, JSON katalog hanya didaftar (tidak dibaca isinya di tahap ini).
Tahap 2 (terpisah): ekstraksi bertipe per indikator dari rekaman `tabel`, dengan asal berkas/lembar/baris.

Pemakaian:
  python -I scripts/bangun-data-arsip-lokal.py --arsip C:/Users/LENOVO/atlas-ekonomi-kendal/data/sumber \
      --keluar E:/sandbox-kendal/data-arsip-kendal --tanggal 2026-12-13
Keluaran: <keluar>/standar/arsip-<sha16>/{meta.json,rekaman.jsonl}, <keluar>/mentah/<jalur>, <keluar>/mentah/SHA256SUMS.txt
"""
import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import shutil
import sys
import zipfile
from pathlib import Path

csv.field_size_limit(1 << 24)
BATAS_BARIS = 20000
BATAS_KOLOM = 200
JENIS = {
    ".xlsx": "tabel", ".csv": "tabel", ".pdf": "dokumen_pdf", ".json": "json", ".geojson": "geo",
    ".zip": "arsip", ".gz": "arsip", ".md": "teks",
}


def sha256_berkas(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for blok in iter(lambda: f.read(1 << 20), b""):
            h.update(blok)
    return h.hexdigest()


def sel(v):
    if v is None:
        return None
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return v
    if isinstance(v, (dt.datetime, dt.date, dt.time)):
        return v.isoformat()
    if isinstance(v, dt.timedelta):
        return str(v)
    s = str(v).replace("\r\n", "\n").replace("\r", "\n").strip()
    return s if s != "" else None


def rapikan(baris_iter):
    """-> [[nomor_baris_asli, [sel...]], ...] tanpa baris kosong dan tanpa sel kosong di ekor."""
    hasil = []
    for n, baris in enumerate(baris_iter, start=1):
        if n > BATAS_BARIS:
            break
        cells = [sel(c) for c in list(baris)[:BATAS_KOLOM]]
        while cells and cells[-1] is None:
            cells.pop()
        if cells:
            hasil.append([n, cells])
    return hasil


def baca_xlsx(p: Path):
    from openpyxl import load_workbook  # hanya dibaca; makro tidak dijalankan
    wb = load_workbook(p, read_only=True, data_only=True)
    try:
        for ws in wb.worksheets:
            baris = rapikan(ws.iter_rows(values_only=True))
            yield ws.title, (ws.sheet_state != "visible"), baris
    finally:
        wb.close()


NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
NSR = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
NSP = "{http://schemas.openxmlformats.org/package/2006/relationships}"


def _kolom(ref: str) -> int:
    n = 0
    for ch in ref:
        if not ch.isalpha():
            break
        n = n * 26 + (ord(ch.upper()) - 64)
    return n - 1


def baca_xlsx_mentah(p: Path):
    """Pembaca XML minimal (tanpa gaya) untuk xlsx yang gayanya rusak dan gagal dibuka openpyxl. Tanggal tetap berupa angka seri."""
    import xml.etree.ElementTree as ET
    with zipfile.ZipFile(p) as z:
        ada = set(z.namelist())
        ss = []
        if "xl/sharedStrings.xml" in ada:
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(NS + "si"):
                bagian = [t.text or "" for t in si.findall(NS + "t")]
                for r in si.findall(NS + "r"):
                    bagian += [t.text or "" for t in r.findall(NS + "t")]
                ss.append("".join(bagian))
        rel = {}
        if "xl/_rels/workbook.xml.rels" in ada:
            for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels")).iter(NSP + "Relationship"):
                rel[r.get("Id")] = r.get("Target")
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        for sh in wb.iter(NS + "sheet"):
            tujuan = rel.get(sh.get(NSR + "id"), "")
            jalur = tujuan.lstrip("/") if tujuan.startswith("/") else "xl/" + tujuan
            if jalur not in ada:
                continue
            baris = []
            for row in ET.fromstring(z.read(jalur)).iter(NS + "row"):
                n = int(row.get("r") or (baris[-1][0] + 1 if baris else 1))
                if n > BATAS_BARIS:
                    break
                cells = []
                for c in row.findall(NS + "c"):
                    k = _kolom(c.get("r") or "")
                    if k < 0 or k >= BATAS_KOLOM:
                        continue
                    t = c.get("t")
                    v = c.find(NS + "v")
                    if t == "inlineStr":
                        nilai = "".join((x.text or "") for x in c.iter(NS + "t"))
                    elif v is None or v.text is None:
                        nilai = None
                    elif t == "s":
                        nilai = ss[int(v.text)]
                    elif t == "b":
                        nilai = v.text == "1"
                    elif t == "e":
                        nilai = None
                    elif t == "str":
                        nilai = v.text
                    else:
                        try:
                            f = float(v.text)
                            nilai = int(f) if f.is_integer() and "." not in v.text and "E" not in v.text.upper() else f
                        except ValueError:
                            nilai = v.text
                    while len(cells) <= k:
                        cells.append(None)
                    cells[k] = sel(nilai)
                while cells and cells[-1] is None:
                    cells.pop()
                if cells:
                    baris.append([n, cells])
            yield sh.get("name"), sh.get("state") in ("hidden", "veryHidden"), baris


def baca_tabel(p: Path):
    """-> (daftar_lembar, kode_alasan). Isi dikenali dari byte awal, bukan ekstensi (ada .csv yang sebenarnya xlsx)."""
    with p.open("rb") as f:
        kepala = f.read(4)
    if kepala == b"PK\x03\x04":
        try:
            return list(baca_xlsx(p)), (["berkas_csv_ternyata_xlsx"] if p.suffix.lower() == ".csv" else [])
        except Exception:  # noqa: BLE001
            return list(baca_xlsx_mentah(p)), ["dibaca_tanpa_gaya_tanggal_berupa_angka_seri"] + (["berkas_csv_ternyata_xlsx"] if p.suffix.lower() == ".csv" else [])
    return baca_csv(p), []


def baca_csv(p: Path):
    mentah = p.read_bytes()
    for enc in ("utf-8-sig", "cp1252"):
        try:
            teks = mentah.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        teks = mentah.decode("latin-1")
    barisan = teks.splitlines()
    pemisah = ","
    if barisan:
        kepala = barisan[0]
        if kepala.count(";") > kepala.count(","):
            pemisah = ";"
    rd = csv.reader(io.StringIO(teks), delimiter=pemisah)
    baris = rapikan(rd)
    return [(p.name, False, baris)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--arsip", required=True)
    ap.add_argument("--keluar", required=True)
    ap.add_argument("--tanggal", required=True)
    a = ap.parse_args()
    akar = Path(a.arsip).resolve()
    keluar = Path(a.keluar).resolve()
    assert akar.is_dir(), akar
    assert keluar not in akar.parents and akar not in keluar.parents, "keluaran tidak boleh di dalam arsip"

    berkas = sorted((p for p in akar.rglob("*") if p.is_file()), key=lambda p: p.relative_to(akar).as_posix())
    rekaman, sums, gagal = [], [], []
    for p in berkas:
        rel = p.relative_to(akar).as_posix()
        ext = p.suffix.lower()
        jenis = JENIS.get(ext, "lain")
        h = sha256_berkas(p)
        info = {"jalur": rel, "ekstensi": ext, "ukuran": p.stat().st_size, "sha256": h, "jenis": jenis,
                "folder_utama": "/".join(rel.split("/")[:2]) if rel.count("/") >= 1 else "."}
        alasan = []
        status = "hanya_daftar"
        if jenis == "arsip" and ext == ".zip":
            try:
                with zipfile.ZipFile(p) as z:
                    info["isi_zip"] = sorted(n for n in z.namelist())
            except Exception as e:  # noqa: BLE001
                alasan.append("zip_gagal_dibaca")
        if jenis == "tabel":
            try:
                lembar, alasan = baca_tabel(p)
                status = "dibaca"
                info["jumlah_lembar"] = len(lembar)
                dest = keluar / "mentah" / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(p, dest)
                sums.append(f"{h}  {rel}")
                rekaman.append({"kind": "berkas", "locator": rel, "reason_codes": sorted(alasan), "task_id": "arsip_daftar_berkas", "values": {**info, "status_baca": status}})
                for i, (nama, tersembunyi, baris) in enumerate(lembar):
                    kode = ["lembar_tersembunyi"] if tersembunyi else []
                    if len(baris) and baris[-1][0] >= BATAS_BARIS:
                        kode.append("dipotong_batas_baris")
                    rekaman.append({"kind": "tabel", "locator": f"{rel}#{nama}", "reason_codes": sorted(kode), "task_id": "arsip_tabel_mentah",
                                    "values": {"jalur": rel, "lembar": nama, "urutan_lembar": i, "jumlah_baris": len(baris), "jumlah_kolom": max((len(c) for _, c in baris), default=0), "baris": baris}})
                continue
            except Exception as e:  # noqa: BLE001
                status = "gagal_dibaca"
                alasan.append("tabel_gagal_dibaca")
                gagal.append((rel, type(e).__name__))
        rekaman.append({"kind": "berkas", "locator": rel, "reason_codes": sorted(alasan), "task_id": "arsip_daftar_berkas", "values": {**info, "status_baca": status}})

    teks = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in rekaman).encode("utf-8")
    sha = hashlib.sha256(teks).hexdigest()
    pid = "arsip-" + sha[:16]
    pk = keluar / "standar" / pid
    pk.mkdir(parents=True, exist_ok=True)
    (pk / "rekaman.jsonl").write_bytes(teks)
    (keluar / "mentah").mkdir(parents=True, exist_ok=True)
    (keluar / "mentah" / "SHA256SUMS.txt").write_text("\n".join(sorted(sums, key=lambda s: s.split("  ", 1)[1])) + "\n", encoding="utf-8", newline="\n")
    head = ""
    gh = akar
    for _ in range(4):
        if (gh / ".git" / "HEAD").exists():
            break
        gh = gh.parent
    try:
        ref = (gh / ".git" / "HEAD").read_text().strip()
        if ref.startswith("ref: "):
            head = (gh / ".git" / ref[5:]).read_text().strip()
        else:
            head = ref
    except Exception:  # noqa: BLE001
        head = ""
    per_jenis, per_folder = {}, {}
    for r in rekaman:
        if r["kind"] == "berkas":
            v = r["values"]
            per_jenis[v["jenis"]] = per_jenis.get(v["jenis"], 0) + 1
            per_folder[v["folder_utama"]] = per_folder.get(v["folder_utama"], 0) + 1
    meta = {"id": pid, "sha256": sha, "jumlah_rekaman": len(rekaman),
            "per_kind": {k: sum(1 for r in rekaman if r["kind"] == k) for k in ("berkas", "tabel")},
            "berkas_per_jenis": dict(sorted(per_jenis.items())), "berkas_per_folder": dict(sorted(per_folder.items())),
            "tabel_gagal": sorted(gagal), "tanggal_baca": a.tanggal,
            "sumber": {"jenis": "arsip lokal milik pemilik (baca-saja)", "akar_relatif": "data/sumber", "komit_klon_lokal": head,
                       "catatan": "Berkas tabel disalin ke mentah/; PDF, GeoJSON, zip, dan JSON hanya didaftar. Isi tidak dijalankan."},
            "pembuat": "scripts/bangun-data-arsip-lokal.py"}
    (pk / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    print(f"paket {pid}: {len(rekaman)} rekaman | berkas {len(berkas)} | per jenis {meta['berkas_per_jenis']} | tabel gagal {len(gagal)}")
    for g in gagal:
        print("  gagal:", g)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
