# -*- coding: utf-8 -*-
"""Mencocokkan data dari klon GitHub Atlas Kendal (lewat paket hasil bangun-data-github-kendal.py) dengan data yang dipakai simulasi.

HANYA BACA. Tidak ada kode dari klon yang dijalankan. Keluaran: laporan/pencocokan.json (angka dan temuan), tanpa narasi.
Pakai (dari akar repo sandbox):
  python -I scripts/cocokkan-data-github-kendal.py --klon <klon> --paket data-github-kendal --keluar data-github-kendal/laporan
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

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def jmuat(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def jsonl(p):
    return [json.loads(l) for l in Path(p).read_text(encoding="utf-8").splitlines() if l.strip()]


def haversine(lat1, lon1, lat2, lon2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def norm(s):
    return re.sub(r"[^a-z0-9 ]+", " ", (s or "").lower()).split()


def mirip(a, b):
    ta, tb = set(norm(a)), set(norm(b))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--klon", required=True)
    ap.add_argument("--paket", required=True)
    ap.add_argument("--keluar", required=True)
    ap.add_argument("--akar", default=".")
    a = ap.parse_args()
    klon, paket, keluar, akar = Path(a.klon), Path(a.paket), Path(a.keluar), Path(a.akar).resolve()
    keluar.mkdir(parents=True, exist_ok=True)

    lokal_stat = jsonl(akar / "data-kendal/standar/statistik/statistik-ecf8536551f68fd5/rekaman.jsonl")
    mentah = akar / "data-kendal/mentah/statistik/2026-12-11"
    dunia = jmuat(akar / "web/public/data/permainan/dunia-kendal.v1.json")
    param_ts = (akar / "web/app/atlas/simulasi/permainan/mesin/parameter-ekonomi-daerah.ts").read_text(encoding="utf-8")
    pdesa = jmuat(glob.glob(str(akar / "data-kendal/standar/penduduk/penduduk-desa-*/penduduk-desa.json"))[0])
    R = jsonl(glob.glob(str(paket / "standar/statistik-github-*/rekaman.jsonl"))[0])
    by = defaultdict(list)
    for r in R:
        by[r["kind"]].append(r["values"])
    out = {"temuan": []}

    # ── C1 berkas identik ──
    pasang = [
        ("big-batas-kendal-desa.geojson", "public/data/kendal-desa.geojson"),
        ("big-batas-kendal-kecamatan.geojson", "public/data/kendal-kecamatan.geojson"),
        ("atlas-penduduk-proyeksi-sp2020.json", "data/turunan/seri-panjang/penduduk.json"),
    ]
    out["berkas_identik"] = [
        {"lokal": f"data-kendal/mentah/statistik/2026-12-11/{l}", "repo": r, "ukuran": (mentah / l).stat().st_size, "identik_sha256": sha(mentah / l) == sha(klon / r), "sha256": sha(klon / r)}
        for l, r in pasang
    ]

    # ── C2 wilayah ──
    lok_desa = [r["values"] for r in lokal_stat if r["kind"] == "wilayah_desa"]
    lok_kec = [r["values"] for r in lokal_stat if r["kind"] == "wilayah_kecamatan"]
    gd = jmuat(klon / "public/data/kendal-desa.geojson")["features"]
    gk = jmuat(klon / "public/data/kendal-kecamatan.geojson")["features"]
    c_repo = Counter((f["properties"]["nama"], "Desa" if f["properties"]["tipadm"] == 1 else "Kelurahan") for f in gd)
    c_lok = Counter((v["nama"], v["jenis"]) for v in lok_desa)
    titik = jmuat(klon / "src/data/kurasi/titik-desa.json")
    rekap = jmuat(klon / "src/data/kurasi/dunia-rekap.json")
    kab_stat = jmuat(klon / "data/turunan/tapak/kabupaten-statistik.json")
    out["wilayah"] = {
        "desa_repo": len(gd), "desa_lokal": len(lok_desa),
        "desa_nama_jenis_sama_sebagai_himpunan_ganda": c_repo == c_lok,
        "desa_hanya_di_repo": sorted(set(c_repo) - set(c_lok)), "desa_hanya_di_lokal": sorted(set(c_lok) - set(c_repo)),
        "desa_per_jenis_repo": dict(Counter(j for _, j in c_repo.elements())), "desa_per_jenis_lokal": dict(Counter(j for _, j in c_lok.elements())),
        "nama_desa_ganda_repo": sorted(n for (n, j), c in c_repo.items() if c > 1),
        "kecamatan_repo": len(gk), "kecamatan_lokal": len(lok_kec),
        "kecamatan_nama_sama": sorted(f["properties"]["nama"] for f in gk) == sorted(v["nama"] for v in lok_kec),
        "kode_desa_titik_repo": len(titik), "kode_desa_lokal": len(lok_desa),
        "kode_desa_himpunan_sama": set(titik) == set(v["wilayah_id"] for v in lok_desa),
        "kecamatan_rekap_repo_sama_kode_nama": sorted((k["kode"], k["nama"]) for k in rekap["kecamatan"]) == sorted((v["wilayah_id"], v["nama"]) for v in lok_kec),
        "kecamatan_nama_di_kabupaten_statistik_repo": sorted(k for k in kab_stat["kecamatan"] if k != "belum terpetakan"),
        "bangunan_osm_ms_kabupaten_repo": {k: kab_stat[k] for k in ("bangunan", "osm", "ms", "duplikat")},
        "bangunan_total_di_dunia_rekap_repo": sum(k["bangunan"]["jumlah"] for k in rekap["kecamatan"]),
    }

    # ── C3 penduduk ──
    prj_repo = {int(v["periode"]): v["nilai"] for v in by["seri_bps"] if v["indikator_id"] == "penduduk-proyeksi-bps"}
    prj_lok = {r["values"]["tahun"]: r["values"]["nilai"] for r in lokal_stat if r["kind"] == "proyeksi_penduduk_kabupaten"}
    pdrb_pdf = {r["values"]["tahun"]: r["values"]["nilai"] for r in lokal_stat if r["kind"] == "penduduk_kabupaten"}
    kec_2025 = {r["values"]["nama_kecamatan"]: r["values"]["nilai"] for r in lokal_stat if r["kind"] == "penduduk_kecamatan"}
    kur = {(v["indikator_id"], v["periode"], v["wilayah_id"]): v for v in by["observasi_kurasi"]}
    duk = kur[("penduduk", "2026-S1", "33.24")]["nilai"]
    out["penduduk"] = {
        "proyeksi_sp2020_2020_2035_sama": prj_repo == prj_lok,
        "proyeksi_tahun_berbeda": {t: [prj_repo.get(t), prj_lok.get(t)] for t in sorted(set(prj_repo) | set(prj_lok)) if prj_repo.get(t) != prj_lok.get(t)},
        "penduduk_pdrb_pdf_vs_proyeksi_repo": {t: {"paket_lokal_dari_pdf_pdrb": pdrb_pdf.get(t), "repo_proyeksi_sp2020": prj_repo.get(t), "selisih": (pdrb_pdf.get(t) or 0) - (prj_repo.get(t) or 0)} for t in sorted(pdrb_pdf)},
        "kda2026_jumlah_20_kecamatan_2025": sum(kec_2025.values()),
        "dukcapil_2026_s1_repo": duk,
        "proyeksi_bps_2026_repo": prj_repo[2026],
        "selisih_dukcapil_vs_proyeksi_2026": duk - prj_repo[2026],
        "selisih_dukcapil_vs_proyeksi_2026_persen": round((duk / prj_repo[2026] - 1) * 100, 2),
        "penduduk_desa_lokal_status": pdesa["status"], "penduduk_desa_lokal_total": pdesa["jumlah_estimasi_desa"],
        "catatan_desa": "penduduk per desa di simulasi adalah ALOKASI dari proksi bangunan OSM (status illustrative); repo GitHub tidak memuat penduduk per desa resmi (berkas mentah sosial-desa tidak ada di GitHub).",
    }

    # ── C4 parameter ekonomi mesin vs repo ──
    def par(nama):
        m = re.search(r"export const " + nama + r": ParamDaerah = \{\s*nilai: ([\d.]+),", param_ts)
        return float(m.group(1)) if m else None

    def obs(ind, per, w="33.24"):
        v = kur.get((ind, per, w))
        return v["nilai"] if v else None

    pad25, pad24 = obs("pendapatan-asli-daerah", "2025"), obs("pendapatan-asli-daerah", "2024")
    rows = [
        ("PDRB ADHB 2025 (Rp miliar)", par("PDRB_KENDAL"), obs("pdrb-adhb", "2025") / 1e9, "teliti sampai 0,01 miliar; BPS sangat sementara"),
        ("PAD 2025 (Rp miliar)", par("PAD_KENDAL"), pad25 / 1e9, "mesin: KDA 2026 (701.763.982 ribu rupiah); repo: LKPD auditan (701.763.507.059 rupiah)"),
        ("PAD 2024 (Rp miliar)", 517.108168, pad24 / 1e9, "mesin: KDA 2026 (517.108.168 ribu rupiah, dari catatan parameter)"),
        ("Penduduk 2025 (jiwa)", par("PENDUDUK_KENDAL"), prj_repo[2025], "mesin: KDA 2026 proyeksi interim; repo: proyeksi SP2020 yang dibulatkan ke 10 jiwa"),
        ("Pelaku usaha KEK (entitas)", par("JUMLAH_PERUSAHAAN_KEK_KENDAL"), obs("pelaku-usaha-kek", "2026-T3"), "sama: 144 (Investortrust/BUPP)"),
        ("Tenant KEK beroperasi (entitas)", par("JUMLAH_PERUSAHAAN_KEK_BEROPERASI"), obs("tenant-beroperasi-kek", "2026-08"), "sama: 69 (KIJA slide 17)"),
    ]
    out["parameter_mesin_vs_repo"] = [
        {"parameter": n, "nilai_mesin": m, "nilai_repo": r, "selisih": (None if m is None or r is None else round(r - m, 6)), "keterangan": k,
         "cocok": (m is not None and r is not None and abs(r - m) <= max(0.0055, abs(m) * 1e-6))}
        for n, m, r, k in rows
    ]
    out["parameter_mesin_tanpa_pembanding_di_repo"] = [
        "PAJAK_DAERAH_KENDAL (368,06 miliar) dan RETRIBUSI_DAERAH_KENDAL (30,77 miliar): repo hanya memuat PAD total, bukan komponennya",
        "RASIO_PAJAK_DAERAH_PDRB dan RASIO_RETRIBUSI_PDRB (turunan dari dua angka di atas)",
        "PENGGANDA_OUTPUT_* dan RASIO_NILAI_TAMBAH_OUTPUT_* (tabel I-O Jawa Tengah 2016): tidak ada di repo",
        "BELANJA_PER_KAPITA_TAHUN dan PANGSA_BELANJA_RITEL (Susenas): tidak ada di repo",
        "KONTRIBUSI_KEK_PDRB_KENDAL (24,33 persen, berita): tidak ada di repo",
        "PDRB_PER_PEKERJA: pekerja Sakernas Agustus 2025 (617.731) tidak ada di repo; repo hanya memuat pekerja 2026 (619.043, sementara)",
        "MARJIN_PERDAGANGAN_RITEL: asumsi ilustratif, tidak ada di repo",
    ]

    # ── C5 fasilitas ──
    fas = dunia["facilities"]
    fam = Counter(f["family"] for f in fas)
    cocok_fas = []
    for tema in ("kesehatan", "talenta", "primer"):
        for f in jmuat(klon / f"public/data/kendal-tema-{tema}.geojson")["features"]:
            g = f["geometry"]
            if g["type"] != "Point":
                continue
            lon, lat = g["coordinates"][:2]
            best = None
            for x in fas:
                d = haversine(lat, lon, x["lat"], x["lon"])
                s = mirip(f["properties"]["nama"], x["nama"])
                if d <= 600 and (best is None or (s, -d) > (best[0], -best[1])):
                    best = (s, d, x)
            cocok_fas.append({"tema": tema, "nama_repo": f["properties"]["nama"], "terdekat_lokal": None if best is None else {"nama": best[2]["nama"], "family": best[2]["family"], "jarak_m": round(best[1]), "kemiripan_nama": round(best[0], 2)}})
    out["fasilitas"] = {"lokal_jumlah": len(fas), "lokal_per_family": dict(fam), "tema_repo_titik": cocok_fas}

    # ── C6 uji internal repo ──
    pemb = jmuat(klon / "data/turunan/pdrb-pembanding.json")
    thn = pemb["tahun"]
    uji = []
    for s in pemb["seri"]:
        nil = s["nilai"]
        for i, t in enumerate(thn):
            jumlah = sum(v[i] for k, v in nil.items() if k != "total")
            uji.append({"uji": "jumlah 17 lapangan usaha = total", "wilayah": s["wilayahId"], "tahun": t, "jumlah": round(jumlah, 2), "total": nil["total"][i], "selisih": round(jumlah - nil["total"][i], 2)})
    tri = [v for v in by["seri_bps"] if v["indikator_id"] == "pdrb-adhk-pengeluaran-total"]
    tot_k = dict(zip(thn, next(s for s in pemb["seri"] if s["wilayahId"] == "33.24")["nilai"]["total"]))
    for t in (2022, 2023, 2024, 2025):
        j = sum(v["nilai"] for v in tri if v["periode"].startswith(str(t))) / 1e9
        uji.append({"uji": "jumlah 4 triwulan ADHK pengeluaran = total tahunan (lapangan usaha)", "tahun": t, "jumlah": round(j, 2), "total": tot_k[t], "selisih": round(j - tot_k[t], 2)})
    for t in (2021, 2022, 2023, 2024, 2025):
        g = (tot_k[t] / tot_k[t - 1] - 1) * 100
        uji.append({"uji": "pertumbuhan ADHK turunan dari total (persen)", "tahun": t, "nilai": round(g, 2)})
    uji.append({"uji": "kurasi pertumbuhan-ekonomi 2025 vs turunan", "kurasi": obs("pertumbuhan-ekonomi", "2025"), "turunan": round((tot_k[2025] / tot_k[2024] - 1) * 100, 2)})
    uji.append({"uji": "kurasi pdrb-adhk 2025 vs pembanding total 2025 (miliar)", "kurasi": obs("pdrb-adhk", "2025") / 1e9, "pembanding": tot_k[2025]})
    ump = {v["periode"]: v["nilai"] for v in by["seri_bps"] if v["indikator_id"] == "umk-regional"}
    uji.append({"uji": "kurasi umk 2026 vs seri umk-regional 2026", "kurasi": obs("umk", "2026"), "seri": ump["2026"]})
    uji.append({"uji": "Indeks Desa 2025: jumlah empat status = desa dinilai", "jumlah": sum(obs(k, "2025") for k in ("desa-mandiri", "desa-maju", "desa-berkembang", "desa-tertinggal")), "desa_dinilai_menurut_catatan": 266})
    for per, jml in (("2026-03", obs("penduduk-miskin", "2026-03")), ("2025-03", obs("penduduk-miskin", "2025-03"))):
        pers = obs("kemiskinan", per)
        implied = jml / (pers / 100)
        th = int(per[:4])
        uji.append({"uji": "penduduk miskin ÷ persentase = penduduk dasar Susenas (bandingkan proyeksi SP2020)", "periode": per, "penduduk_miskin": jml, "persen": pers, "penduduk_dasar_tersirat": round(implied), "proyeksi_sp2020": prj_repo[th], "selisih_persen": round((implied / prj_repo[th] - 1) * 100, 1)})
    for kode in ("H", "I", "C", "A"):
        for s in pemb["seri"]:
            n = s["nilai"][kode]
            uji.append({"uji": "lompatan tahunan sektor (persen) menandai patahan seri", "wilayah": s["wilayahId"], "sektor": kode, "pertumbuhan_persen": {thn[i]: round((n[i] / n[i - 1] - 1) * 100, 1) for i in range(1, 6)}})
    out["uji_internal_repo"] = uji

    # ── C7 label dan cakupan ──
    out["cakupan"] = {
        "observasi_kurasi_per_label": dict(Counter(v["label_asal"] for v in by["observasi_kurasi"])),
        "seri_bps_per_indikator": dict(Counter(v["indikator_id"] for v in by["seri_bps"] if not v["indikator_id"].startswith("pdrb-adhk-sektor-"))),
        "seri_bps_rentang": {k: [min(x["periode"] for x in by["seri_bps"] if x["indikator_id"] == k), max(x["periode"] for x in by["seri_bps"] if x["indikator_id"] == k)] for k in sorted(set(v["indikator_id"] for v in by["seri_bps"] if not v["indikator_id"].startswith("pdrb-adhk-sektor-")))},
        "observasi_kurasi_per_periode_kendal": sorted(set((v["indikator_id"], v["periode"]) for v in by["observasi_kurasi"] if v["wilayah_id"] == "33.24"))[:0],
    }
    (keluar / "pencocokan.json").write_text(json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    print("ditulis:", keluar / "pencocokan.json")
    print(json.dumps(out["berkas_identik"], ensure_ascii=False)[:600])
    print(json.dumps({k: v for k, v in out["wilayah"].items() if k not in ("desa_hanya_di_repo", "desa_hanya_di_lokal")}, ensure_ascii=False)[:1800])
    print("hanya_repo:", out["wilayah"]["desa_hanya_di_repo"][:10], "hanya_lokal:", out["wilayah"]["desa_hanya_di_lokal"][:10])
    print(json.dumps(out["penduduk"], ensure_ascii=False)[:1800])
    for r in out["parameter_mesin_vs_repo"]:
        print(r)
    for f in cocok_fas:
        print(f)
    print("fasilitas lokal:", len(fas), dict(fam))


if __name__ == "__main__":
    main()
