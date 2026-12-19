#!/usr/bin/env python3
"""Bangun angka kunci Ikhtisar Kendal dari paket nilai arsip lokal (`data-arsip-kendal/standar/arsip-nilai-*`).

Aturan (jujur pada angka):
- hanya Kabupaten Kendal (33.24) dan dimensi PERSIS yang diminta; baris lain (per kecamatan, per jenis kelamin, dst.) tidak dicampur;
- satuan dinormalkan lewat tabel konversi tetap; satuan yang tidak dikenal DILEWATI dan dicatat, tidak ditebak;
- bila beberapa sumber memberi nilai berbeda (> 0,5 %) untuk periode yang sama, angka ditandai `konflik` dan semua pembandingnya ikut dicatat;
  angka utama dipilih menurut urutan label (Resmi, Resmi-sementara, Data-OPD, Olahan-Atlas, Lainnya), lalu cara baca (langsung dulu);
- selisih pembulatan kecil (<= 0,5 %) tidak disebut konflik, tetapi pembandingnya tetap dicatat;
- tiap angka membawa label asal, penerbit, status mesin, cara baca, dan `locator` sel asal;
- keluaran deterministik (tanpa cap waktu).

Pemakaian:
  python -I scripts/bangun-ikhtisar-arsip.py [--paket data-arsip-kendal/standar/arsip-nilai-XXXX] [--keluar web/public/data/ikhtisar/ikhtisar-arsip.v1.json]
"""
import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

WILAYAH = "33.24"
TOLERANSI_KONFLIK = 0.005
PRIORITAS_LABEL = {"Resmi": 0, "Resmi-sementara": 1, "Data-OPD": 2, "Olahan-Atlas": 3, "Lainnya": 4}
PRIORITAS_CARA = {"langsung": 0, "teks_id": 1, "teks_en": 2}
POLA_PERIODE = {
    "tahunan": re.compile(r"^\d{4}$"),
    "kuartal": re.compile(r"^\d{4}-T[1-4]$"),
    "bulanan": re.compile(r"^\d{4}-(?:0[1-9]|1[0-2])$"),
}
# (satuan asal, satuan tujuan) -> pengali. Pasangan lain tidak dikenal dan dilewati.
KONVERSI = {
    ("Rp", "miliar Rp"): 1e-9,
    ("juta Rp", "miliar Rp"): 1e-3,
    ("miliar Rp", "miliar Rp"): 1.0,
    ("orang", "jiwa"): 1.0,
    ("jiwa", "jiwa"): 1.0,
}

K_SOSIAL, K_EKONOMI, K_KEUANGAN, K_INVESTASI = "Kependudukan dan sosial", "Ekonomi daerah", "Keuangan daerah", "Investasi dan kawasan"
SPEC = [
    {"id": "jumlah-penduduk", "kelompok": K_SOSIAL, "judul": "Jumlah penduduk", "satuan": "jiwa", "dimensi": {}, "periode": "tahunan"},
    {"id": "indeks-pembangunan-manusia", "kelompok": K_SOSIAL, "judul": "Indeks Pembangunan Manusia (IPM)", "satuan": "indeks", "dimensi": {}, "periode": "tahunan"},
    {"id": "angka-harapan-hidup", "kelompok": K_SOSIAL, "judul": "Angka harapan hidup", "satuan": "tahun", "dimensi": {}, "periode": "tahunan"},
    {"id": "rata-rata-lama-sekolah", "kelompok": K_SOSIAL, "judul": "Rata-rata lama sekolah", "satuan": "tahun", "dimensi": {}, "periode": "tahunan"},
    {"id": "pengangguran-terbuka", "kelompok": K_SOSIAL, "judul": "Jumlah pengangguran", "satuan": "orang", "dimensi": {}, "periode": "tahunan"},
    {"id": "angka-kematian-bayi", "kelompok": K_SOSIAL, "judul": "Angka kematian bayi", "satuan": "per 1.000 kelahiran hidup", "dimensi": {}, "periode": "tahunan"},
    {"id": "pdrb-adhk", "kelompok": K_EKONOMI, "judul": "PDRB harga konstan (ADHK)", "satuan": "miliar Rp", "dimensi": {}, "periode": "tahunan"},
    {"id": "pdrb-adhb", "kelompok": K_EKONOMI, "judul": "PDRB harga berlaku (ADHB)", "satuan": "miliar Rp", "dimensi": {}, "periode": "tahunan"},
    {"id": "anggaran-pendapatan-daerah", "kelompok": K_KEUANGAN, "judul": "Anggaran pendapatan daerah (APBD murni)", "satuan": "miliar Rp", "dimensi": {"tahap": "murni"}, "periode": "tahunan"},
    {"id": "anggaran-belanja-daerah", "kelompok": K_KEUANGAN, "judul": "Anggaran belanja daerah (APBD murni)", "satuan": "miliar Rp", "dimensi": {"tahap": "murni"}, "periode": "tahunan"},
    {"id": "anggaran-pad", "kelompok": K_KEUANGAN, "judul": "Anggaran PAD (APBD murni)", "satuan": "miliar Rp", "dimensi": {"tahap": "murni"}, "periode": "tahunan"},
    {"id": "realisasi-pad", "kelompok": K_KEUANGAN, "judul": "Realisasi PAD", "satuan": "miliar Rp", "dimensi": {}, "periode": "tahunan"},
    {"id": "realisasi-investasi", "kelompok": K_INVESTASI, "judul": "Realisasi investasi (PMA + PMDN)", "satuan": "miliar Rp", "dimensi": {}, "periode": "tahunan"},
    {"id": "jumlah-proyek-investasi", "kelompok": K_INVESTASI, "judul": "Jumlah proyek investasi", "satuan": "proyek", "dimensi": {}, "periode": "tahunan"},
    {"id": "tenaga-kerja-terserap-kek", "kelompok": K_INVESTASI, "judul": "Tenaga kerja terserap di KEK/KIK Kendal", "satuan": "orang", "dimensi_dasar": {}, "varian": "versi", "periode": "kuartal",
     "catatan": "Dua penyedia data memakai definisi berbeda; keduanya ditampilkan terpisah."},
    {"id": "dpk-perbankan", "kelompok": K_INVESTASI, "judul": "Dana pihak ketiga perbankan (menurut lokasi kantor)", "satuan": "miliar Rp", "dimensi": {}, "periode": "bulanan"},
    {"id": "kredit-perbankan", "kelompok": K_INVESTASI, "judul": "Kredit perbankan (menurut lokasi proyek)", "satuan": "miliar Rp", "dimensi": {}, "periode": "bulanan"},
]


def konversi(nilai, satuan_asal, satuan_tujuan):
    pengali = KONVERSI.get((satuan_asal, satuan_tujuan))
    if pengali is None and satuan_asal == satuan_tujuan:
        pengali = 1.0
    return None if pengali is None else round(float(nilai) * pengali, 4)


def _angka(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def _urut(rek):
    return (PRIORITAS_LABEL.get(rek["label"], 9), PRIORITAS_CARA.get(rek["cara"], 9), rek["locator"])


def _selisih_relatif(a, b):
    penyebut = max(abs(a), abs(b))
    return 0.0 if penyebut == 0 else abs(a - b) / penyebut


def _ringkas_periode(entri):
    entri = sorted(entri, key=_urut)
    utama, lainnya = entri[0], entri[1:]
    pembanding, konflik = [], False
    for r in lainnya:
        sama = _selisih_relatif(utama["nilai"], r["nilai"]) <= 1e-6
        if sama:
            continue
        if _selisih_relatif(utama["nilai"], r["nilai"]) > TOLERANSI_KONFLIK:
            konflik = True
        pembanding.append({"nilai": r["nilai"], "label": r["label"], "penerbit": r["penerbit"], "locator": r["locator"]})
    return {**utama, "konflik": konflik, "pembanding": pembanding}


def _kumpul(rekaman, spec, varian):
    """Kembalikan (per_periode, ada_data, ada_satuan_tak_dikenal) untuk satu spesifikasi (dan satu varian bila ada)."""
    pola = POLA_PERIODE[spec["periode"]]
    per_periode = defaultdict(list)
    ada_data = False
    satuan_asing = set()
    for r in rekaman.get(spec["id"], []):
        dim = r["dimensi"]
        if "varian" in spec:
            if spec["varian"] not in dim or dim[spec["varian"]] != varian:
                continue
            if {k: v for k, v in dim.items() if k != spec["varian"]} != spec["dimensi_dasar"]:
                continue
        elif dim != spec["dimensi"]:
            continue
        if not pola.match(r["periode"]) or not _angka(r["nilai"]):
            continue
        ada_data = True
        nilai = konversi(r["nilai"], r["satuan"], spec["satuan"])
        if nilai is None:
            satuan_asing.add(r["satuan"])
            continue
        per_periode[r["periode"]].append({"nilai": nilai, "label": r["label_asal"], "penerbit": r["penerbit"], "locator": r["locator"],
                                          "status_mesin": r["status_mesin"], "cara": r["cara"]})
    return per_periode, ada_data, satuan_asing


def _susun(spec, varian, per_periode):
    ringkas = {p: _ringkas_periode(e) for p, e in per_periode.items()}
    periode = sorted(ringkas)
    titik = [{"periode": p, "nilai": ringkas[p]["nilai"], "label": ringkas[p]["label"], "konflik": ringkas[p]["konflik"]} for p in periode[-5:]]
    t = ringkas[periode[-1]]
    judul = spec["judul"] if varian is None else f"{spec['judul']} ({varian})"
    return {"id": spec["id"], "kelompok": spec["kelompok"], "judul": judul, "satuan": spec["satuan"], "varian": varian, "catatan": spec.get("catatan"),
            "titik": titik, "terbaru": {"periode": periode[-1], **{k: t[k] for k in ("nilai", "label", "penerbit", "locator", "status_mesin", "cara", "konflik", "pembanding")}}}


def bangun(paket_dir, spec=None):
    paket_dir = Path(paket_dir)
    spec = SPEC if spec is None else spec
    meta = json.loads((paket_dir / "meta.json").read_text(encoding="utf-8"))
    rekaman = defaultdict(list)
    with (paket_dir / "rekaman.jsonl").open(encoding="utf-8") as f:
        for baris in f:
            baris = baris.strip()
            if not baris:
                continue
            v = json.loads(baris)["values"]
            if v.get("wilayah_id") != WILAYAH:
                continue
            rekaman[v["indikator_id"]].append({"dimensi": v.get("dimensi") or {}, "periode": v["periode"], "nilai": v["nilai"], "satuan": v["satuan"], "label_asal": v.get("label_asal") or "Lainnya",
                                               "penerbit": v.get("penerbit") or "tidak tercatat", "status_mesin": v.get("status_mesin") or "teramati", "cara": v.get("cara") or "langsung",
                                               "locator": json.loads(baris)["locator"]})
    indikator, dilewati = [], []
    for s in spec:
        if "varian" in s:
            varian_ada = sorted({r["dimensi"][s["varian"]] for r in rekaman.get(s["id"], []) if s["varian"] in r["dimensi"] and {k: v for k, v in r["dimensi"].items() if k != s["varian"]} == s["dimensi_dasar"]})
        else:
            varian_ada = [None]
        if not varian_ada:
            dilewati.append({"id": s["id"], "alasan": "tidak ada data pada dimensi dan periode yang diminta"})
            continue
        for varian in varian_ada:
            per_periode, ada_data, asing = _kumpul(rekaman, s, varian)
            if per_periode:
                indikator.append(_susun(s, varian, per_periode))
            elif asing:
                dilewati.append({"id": s["id"], "alasan": f"satuan {', '.join(sorted(asing))} tidak dapat dinormalkan ke {s['satuan']}"})
            else:
                dilewati.append({"id": s["id"], "alasan": "tidak ada data pada dimensi dan periode yang diminta"})
    return {
        "skema": "ikhtisar-arsip/1",
        "paket": {"id": meta["id"], "sha256": meta["sha256"], "jumlah_rekaman": meta["jumlah_rekaman"], "jumlah_indikator": meta["jumlah_indikator"],
                  "kelompok_bertentangan": meta["kelompok_bertentangan"], "per_label": meta.get("per_label", {})},
        "wilayah": {"id": WILAYAH, "nama": "Kabupaten Kendal"},
        "kebijakan": "Hanya Kabupaten Kendal pada dimensi total. Nilai berbeda antar sumber ditandai, tidak dipilih diam-diam. Satuan yang tidak dikenal dilewati.",
        "dibuat_dengan": "scripts/bangun-ikhtisar-arsip.py",
        "indikator": indikator,
        "dilewati": dilewati,
    }


def main(argv=None):
    akar = Path(__file__).resolve().parents[1]
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--paket", type=Path, default=None)
    ap.add_argument("--keluar", type=Path, default=akar / "web" / "public" / "data" / "ikhtisar" / "ikhtisar-arsip.v1.json")
    a = ap.parse_args(argv)
    paket = a.paket
    if paket is None:
        kandidat = sorted((akar / "data-arsip-kendal" / "standar").glob("arsip-nilai-*"))
        if not kandidat:
            print("Paket arsip-nilai tidak ditemukan.", file=sys.stderr)
            return 1
        paket = kandidat[-1]
    hasil = bangun(paket)
    a.keluar.parent.mkdir(parents=True, exist_ok=True)
    a.keluar.write_text(json.dumps(hasil, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(hasil['indikator'])} angka kunci, {len(hasil['dilewati'])} dilewati -> {a.keluar}")
    for d in hasil["dilewati"]:
        print(f"  dilewati: {d['id']}: {d['alasan']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
