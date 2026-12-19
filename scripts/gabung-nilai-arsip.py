#!/usr/bin/env python3
"""Periksa dan gabungkan nilai bertipe hasil ekstraksi agen terhadap paket tabel arsip lokal.

Setiap nilai WAJIB menunjuk sel asal (jalur, lembar, baris, kolom). Skrip ini membaca sel itu dari paket tabel
(`standar/arsip-*/rekaman.jsonl`), lalu menolak nilai yang: sel tidak ada, `nilai_sel` tidak identik dengan sel,
hasil urai berbeda dari `nilai`, kode wilayah tidak dikenal, atau skema/kosakata salah. Yang lolos digabung,
dideduplikasi (identik) atau ditandai bertentangan, lalu ditulis sebagai paket `standar/arsip-nilai-<sha16>/`.

Pemakaian:
  python -I scripts/gabung-nilai-arsip.py --paket data-arsip-kendal --ekstraksi <folder berisi agen-*/nilai.jsonl> \
      --keluar data-arsip-kendal --tanggal 2026-12-13
Salinan masukan agen disimpan di <keluar>/ekstraksi/<agen>.jsonl agar paket dapat dibangun ulang tanpa folder sementara.
"""
import argparse
import glob
import hashlib
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

LABEL = {"Resmi", "Resmi-sementara", "Data-OPD", "Olahan-Atlas", "Lainnya"}
STATUS = {"teramati", "diestimasi"}
CARA = {"langsung", "teks_id", "teks_en"}
RE_ID = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
RE_PERIODE = re.compile(r"^\d{4}(?:-(?:S[12]|T[1-4]|0[1-9]|1[0-2]|0[1-9]_(?:0[1-9]|1[0-2])|\d{2}-\d{2}))?$")
RE_WIL = re.compile(r"^33(?:\.\d{2}(?:\.\d{2}(?:\.\d{4})?)?)?$")
KUNCI_VALUES = {"indikator_id", "indikator_nama", "wilayah_id", "wilayah_nama", "periode", "nilai", "satuan", "dimensi", "sumber",
                "nilai_sel", "cara", "faktor", "penerbit", "label_asal", "status_mesin", "catatan"}


def urai(sel, cara):
    """Urai sel menjadi bilangan menurut `cara`; None bila tidak sah."""
    if cara == "langsung":
        return float(sel) if isinstance(sel, (int, float)) and not isinstance(sel, bool) else None
    if not isinstance(sel, str):
        return None
    t = sel.replace(" ", " ").strip()
    if t.endswith("%"):
        t = t[:-1].strip()
    if not re.fullmatch(r"-?[\d.,]+", t):
        return None
    try:
        if cara == "teks_id":
            if t.count(",") > 1:
                return None
            return float(t.replace(".", "").replace(",", "."))
        if "," in t:
            return None
        return float(t)
    except ValueError:
        return None


def muat_tabel(paket):
    f = sorted(glob.glob(str(Path(paket) / "standar" / "arsip-[0-9a-f]*" / "rekaman.jsonl")))
    assert len(f) == 1, f"harus tepat satu paket tabel di {paket}, ada {len(f)}"
    tab = {}
    for l in open(f[0], encoding="utf-8"):
        r = json.loads(l)
        if r["kind"] == "tabel":
            v = r["values"]
            tab[(v["jalur"], v["lembar"])] = {n: c for n, c in v["baris"]}
    return tab


def kode_wilayah_sah(tab):
    baris = tab[("data-2026/sosial-desa/master-desa-kelurahan-kendal.csv", "master-desa-kelurahan-kendal.csv")]
    desa, kec = set(), set()
    for n, c in baris.items():
        if n == 1 or not c or not re.fullmatch(r"\d{10}", str(c[0])):
            continue
        k = str(c[0])
        desa.add(f"{k[:2]}.{k[2:4]}.{k[4:6]}.{k[6:]}")
        kec.add(f"{k[:2]}.{k[2:4]}.{k[4:6]}")
    return desa, kec


def periksa(r, tab, desa, kec):
    """-> daftar alasan penolakan (kosong bila sah)."""
    gal = []
    if not isinstance(r, dict) or r.get("kind") != "nilai" or set(r) != {"kind", "locator", "reason_codes", "task_id", "values"}:
        return ["bentuk_rekaman"]
    v = r["values"]
    if not isinstance(v, dict) or set(v) != KUNCI_VALUES:
        return ["kunci_values"]
    rc = r["reason_codes"]
    if not isinstance(rc, list) or rc != sorted(set(rc)) or not all(isinstance(x, str) for x in rc):
        gal.append("reason_codes_tidak_urut_unik")
    if not isinstance(v["indikator_id"], str) or not RE_ID.match(v["indikator_id"]):
        gal.append("indikator_id")
    if not isinstance(v["indikator_nama"], str) or not v["indikator_nama"].strip():
        gal.append("indikator_nama")
    if not isinstance(v["periode"], str) or not RE_PERIODE.match(v["periode"]):
        gal.append("periode")
    w = v["wilayah_id"]
    if w is not None:
        if not isinstance(w, str) or not RE_WIL.match(w):
            gal.append("wilayah_id_bentuk")
        elif w.startswith("33.24.") and w.count(".") == 3 and w not in desa:
            gal.append("kode_desa_tidak_dikenal")
        elif w.startswith("33.24.") and w.count(".") == 2 and w not in kec:
            gal.append("kode_kecamatan_tidak_dikenal")
    elif "nama_wilayah_tidak_terpetakan" not in rc:
        gal.append("wilayah_null_tanpa_reason_code")
    if not isinstance(v["wilayah_nama"], str):
        gal.append("wilayah_nama")
    for k, s in (("label_asal", LABEL), ("status_mesin", STATUS), ("cara", CARA)):
        if v[k] not in s:
            gal.append(k)
    if not isinstance(v["satuan"], str) or not v["satuan"].strip():
        gal.append("satuan")
    if not isinstance(v["penerbit"], str) or not v["penerbit"].strip():
        gal.append("penerbit")
    if not isinstance(v["dimensi"], dict) or not all(isinstance(a, str) and isinstance(b, (str, int, float)) for a, b in v["dimensi"].items()):
        gal.append("dimensi")
    if v["catatan"] is not None and not isinstance(v["catatan"], str):
        gal.append("catatan")
    n, fk = v["nilai"], v["faktor"]
    if isinstance(n, bool) or not isinstance(n, (int, float)) or not math.isfinite(n):
        gal.append("nilai_bukan_bilangan")
    if isinstance(fk, bool) or not isinstance(fk, (int, float)) or not math.isfinite(fk) or fk == 0:
        gal.append("faktor")
    s = v["sumber"]
    if not isinstance(s, dict) or set(s) != {"jalur", "lembar", "baris", "kolom"} or not isinstance(s["baris"], int) or not isinstance(s["kolom"], int):
        gal.append("sumber_bentuk")
        return gal
    if r["locator"] != f'{s["jalur"]}#{s["lembar"]}!R{s["baris"]}C{s["kolom"]}':
        gal.append("locator_tidak_sama_dengan_sumber")
    t = tab.get((s["jalur"], s["lembar"]))
    if t is None:
        gal.append("tabel_tidak_ada")
        return gal
    c = t.get(s["baris"])
    if c is None or not (0 <= s["kolom"] < len(c)):
        gal.append("sel_tidak_ada")
        return gal
    sel = c[s["kolom"]]
    if sel != v["nilai_sel"] or type(sel) is not type(v["nilai_sel"]) and not (isinstance(sel, (int, float)) and isinstance(v["nilai_sel"], (int, float))):
        gal.append("nilai_sel_tidak_identik_dengan_sel")
        return gal
    if "nilai_bukan_bilangan" not in gal and "faktor" not in gal and v["cara"] in CARA:
        p = urai(sel, v["cara"])
        if p is None:
            gal.append("sel_tidak_dapat_diurai_menurut_cara")
        elif not math.isclose(p * fk, n, rel_tol=1e-9, abs_tol=1e-9):
            gal.append("nilai_tidak_sama_dengan_hasil_urai")
    return gal


def kunci_nilai(v):
    return (v["indikator_id"], v["wilayah_id"] or ("nama:" + v["wilayah_nama"]), v["periode"], json.dumps(v["dimensi"], sort_keys=True, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--paket", required=True)
    ap.add_argument("--ekstraksi", required=True, help="folder berisi agen-*/nilai.jsonl (atau, bila --dari-salinan, folder <paket>/ekstraksi)")
    ap.add_argument("--keluar", required=True)
    ap.add_argument("--tanggal", required=True)
    ap.add_argument("--dari-salinan", action="store_true")
    a = ap.parse_args()
    keluar = Path(a.keluar)
    tab = muat_tabel(a.paket)
    desa, kec = kode_wilayah_sah(tab)
    berkas = sorted(glob.glob(str(Path(a.ekstraksi) / ("*.jsonl" if a.dari_salinan else "agen-*/nilai.jsonl"))))
    assert berkas, "tidak ada nilai.jsonl"
    (keluar / "ekstraksi").mkdir(parents=True, exist_ok=True)
    diterima, ditolak, per_agen = [], [], {}
    for f in berkas:
        nama = Path(f).stem if a.dari_salinan else Path(f).parent.name
        isi = Path(f).read_bytes()
        if not a.dari_salinan:
            (keluar / "ekstraksi" / f"{nama}.jsonl").write_bytes(isi)
        n_ok = n_tolak = 0
        for i, l in enumerate(isi.decode("utf-8").splitlines(), start=1):
            if not l.strip():
                continue
            try:
                r = json.loads(l)
            except json.JSONDecodeError:
                ditolak.append({"agen": nama, "baris_berkas": i, "alasan": ["json_rusak"]}); n_tolak += 1
                continue
            gal = periksa(r, tab, desa, kec)
            if gal:
                ditolak.append({"agen": nama, "baris_berkas": i, "alasan": gal, "locator": r.get("locator") if isinstance(r, dict) else None}); n_tolak += 1
            else:
                r["task_id"] = r["task_id"] or nama
                diterima.append(r); n_ok += 1
        per_agen[nama] = {"diterima": n_ok, "ditolak": n_tolak}
    # deduplikasi
    kel = defaultdict(list)
    for r in diterima:
        kel[kunci_nilai(r["values"])].append(r)
    akhir, konflik, identik = [], [], 0
    for k in sorted(kel, key=lambda x: json.dumps(x, ensure_ascii=False)):
        g = sorted(kel[k], key=lambda r: (r["values"]["sumber"]["jalur"], r["values"]["sumber"]["lembar"], r["values"]["sumber"]["baris"], r["values"]["sumber"]["kolom"]))
        nilai = {round(r["values"]["nilai"], 9) for r in g}
        if len(g) == 1:
            akhir.append(g[0]); continue
        if len(nilai) == 1:
            utama = g[0]
            utama["values"] = {**utama["values"], "salinan_sumber": [r["locator"] for r in g[1:]]}
            utama["reason_codes"] = sorted(set(utama["reason_codes"]) | {"duplikat_identik_digabung"})
            akhir.append(utama); identik += len(g) - 1
        else:
            konflik.append({"kunci": list(k), "nilai": [{"nilai": r["values"]["nilai"], "locator": r["locator"], "penerbit": r["values"]["penerbit"], "label_asal": r["values"]["label_asal"]} for r in g]})
            for r in g:
                r["reason_codes"] = sorted(set(r["reason_codes"]) | {"nilai_bertentangan_antar_sumber"})
                akhir.append(r)
    akhir.sort(key=lambda r: (kunci_nilai(r["values"]), r["locator"]))
    teks = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in akhir).encode("utf-8")
    sha = hashlib.sha256(teks).hexdigest()
    pid = "arsip-nilai-" + sha[:16]
    for d in glob.glob(str(keluar / "standar" / "arsip-nilai-*")):
        for q in Path(d).glob("*"):
            q.unlink()
        Path(d).rmdir()
    pk = keluar / "standar" / pid
    pk.mkdir(parents=True, exist_ok=True)
    (pk / "rekaman.jsonl").write_bytes(teks)
    ind = Counter(r["values"]["indikator_id"] for r in akhir)
    meta = {"id": pid, "sha256": sha, "jumlah_rekaman": len(akhir), "per_agen": per_agen, "ditolak_total": len(ditolak),
            "ditolak_per_alasan": dict(Counter(x for d in ditolak for x in d["alasan"]).most_common()),
            "duplikat_identik_digabung": identik, "kelompok_bertentangan": len(konflik),
            "per_label": dict(Counter(r["values"]["label_asal"] for r in akhir).most_common()),
            "per_status": dict(Counter(r["values"]["status_mesin"] for r in akhir).most_common()),
            "jumlah_indikator": len(ind), "tabel_paket_sumber": Path(glob.glob(str(Path(a.paket) / "standar" / "arsip-[0-9a-f]*"))[0]).name,
            "tanggal": a.tanggal, "pembuat": "scripts/gabung-nilai-arsip.py"}
    (pk / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    lap = keluar / "laporan"
    lap.mkdir(parents=True, exist_ok=True)
    (lap / "validasi-nilai.json").write_text(json.dumps({"meta": meta, "indikator": dict(sorted(ind.items())), "konflik": konflik, "ditolak_contoh": ditolak[:400]}, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    print(f"paket {pid}: {len(akhir)} nilai | ditolak {len(ditolak)} | identik digabung {identik} | konflik {len(konflik)} | indikator {len(ind)}")
    for k, v in per_agen.items():
        print(f"  {k}: {v}")
    print("  alasan tolak:", meta["ditolak_per_alasan"])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
