"""Uji Pelabuhan Kendal (K19). Hanya data yang ADA di repositori; data tak ada -> ``missing_input`` beralasan.

Tidak mengubah hasil pelabuhan yang ada. Dokumen ekstraksi uji bersifat SINTETIS (KS-34), bukan proposal nyata.
"""
import json
from decimal import Decimal, InvalidOperation

from kendal.contract import CONTRACTS

SEGMEN = ("penyeberangan_kendal_kumai", "angkutan_niaga")
SATUAN = ("kendaraan", "ton", "TEU")


def _dec(v):
    if v is None or isinstance(v, bool):
        return None
    try:
        return Decimal(str(v))
    except InvalidOperation:
        return None


def baseline_kendal_kumai(baris):
    """Pisahkan penyeberangan Kendal-Kumai dari angkutan niaga; satuan berbeda tidak pernah dijumlahkan."""
    baris = list(baris or [])
    if not baris:
        return {"status": "missing_input", "reason_codes": ["data_kendal_kumai_belum_dikumpulkan"]}
    total, ditolak = {s: {} for s in SEGMEN}, []
    for b in baris:
        nilai = _dec(b.get("nilai"))
        if b.get("segmen") not in SEGMEN or b.get("satuan") not in SATUAN or nilai is None or nilai < 0:
            ditolak.append({"baris": b, "alasan": "segmen_satuan_atau_nilai_tidak_sah"})
            continue
        seg = total[b["segmen"]]
        seg[b["satuan"]] = seg.get(b["satuan"], Decimal(0)) + nilai
    return {"status": "ok", "per_segmen": {s: {u: str(v) for u, v in sorted(d.items())} for s, d in total.items()},
            "ditolak": ditolak}


def baseline_nyata():
    """Apakah data Kendal-Kumai nyata sudah tercatat di manifes sumber repo? Jawaban jujur, tanpa angka karangan."""
    ada = []
    for berkas in sorted((CONTRACTS / "kendal" / "sumber").glob("*.manifest.json")):
        teks = berkas.read_text(encoding="utf-8").lower()
        if "kumai" in teks:
            ada.append(berkas.name)
    if not ada:
        return {"status": "missing_input", "reason_codes": ["data_kendal_kumai_belum_dikumpulkan"],
                "catatan": "Hanya rujukan katalog (data.go.id) di riset; belum ada berkas data terkumpul."}
    return {"status": "ada_di_manifes", "berkas": ada}


def tiga_variabel(kapasitas, permintaan, dilayani, satuan):
    """Kapasitas terpasang, permintaan dan volume dilayani adalah tiga variabel berbeda; tidak saling mengisi."""
    nilai = {"kapasitas_terpasang": _dec(kapasitas), "permintaan": _dec(permintaan), "volume_dilayani": _dec(dilayani)}
    hilang = [k for k, v in nilai.items() if v is None]
    if hilang:
        return {"status": "missing_input", "reason_codes": [f"{k}_tidak_tersedia" for k in hilang],
                "tersedia": {k: str(v) for k, v in nilai.items() if v is not None}, "satuan": satuan}
    alasan = []
    if any(v < 0 for v in nilai.values()):
        alasan.append("nilai_negatif")
    if nilai["volume_dilayani"] > nilai["kapasitas_terpasang"]:
        alasan.append("volume_dilayani_melebihi_kapasitas")
    if nilai["volume_dilayani"] > nilai["permintaan"]:
        alasan.append("volume_dilayani_melebihi_permintaan")
    if alasan:
        return {"status": "ditolak", "reason_codes": alasan, "satuan": satuan}
    utilisasi = nilai["volume_dilayani"] / nilai["kapasitas_terpasang"] if nilai["kapasitas_terpasang"] else None
    return {"status": "ok", "satuan": satuan, **{k: str(v) for k, v in nilai.items()},
            "permintaan_tak_terlayani": str(nilai["permintaan"] - nilai["volume_dilayani"]),
            "utilisasi": None if utilisasi is None else str(utilisasi.quantize(Decimal("0.0001")))}


def tiga_variabel_nyata():
    """Tiga variabel dari berkas portofolio PH1 yang ada. Kapasitas 250.000 ton/tahun adalah ASUMSI UJI; dilayani tidak terukur."""
    data = json.loads((CONTRACTS / "kendal" / "port-portfolio-ph1.json").read_text(encoding="utf-8"))
    servis = data["project"]["service"]
    tahun = str(max(int(y) for y in servis["demand_by_year"]))
    hasil = tiga_variabel(servis.get("existing_capacity"), servis["demand_by_year"][tahun], None, servis["unit"])
    hasil["tahun_permintaan"] = tahun
    hasil["asal"] = {"kapasitas_terpasang": "asumsi_uji_studi_kelayakan_perlu_survei",
                     "permintaan": "rencana_pasar_studi_kelayakan_bukan_observasi", "volume_dilayani": "tidak_ada_data_aktual"}
    return hasil


def pisah_kargo(volume_proyek, pindahan_per_rute):
    """Kargo baru = volume proyek - kargo pindahan dari rute lain. Pindahan tidak boleh melebihi volume proyek."""
    proyek = _dec(volume_proyek)
    if proyek is None or proyek < 0 or not isinstance(pindahan_per_rute, dict):
        return {"status": "missing_input", "reason_codes": ["volume_proyek_atau_rute_pindahan_tidak_tersedia"]}
    pindah = {r: _dec(v) for r, v in pindahan_per_rute.items()}
    if any(v is None or v < 0 for v in pindah.values()):
        return {"status": "ditolak", "reason_codes": ["nilai_pindahan_tidak_sah"]}
    total = sum(pindah.values(), Decimal(0))
    if total > proyek:
        return {"status": "ditolak", "reason_codes": ["pindahan_melebihi_volume_proyek"]}
    return {"status": "ok", "volume_proyek": str(proyek), "kargo_pindahan": str(total), "kargo_baru": str(proyek - total),
            "pindahan_per_rute": {r: str(v) for r, v in sorted(pindah.items())}}


def _dokumen_uji():
    """Dokumen SINTETIS berlabel dengan nilai kebenaran. ``None`` pada kebenaran berarti harus abstain."""
    from kendal.intake.synthetic import LABEL, build_docx, build_pdf

    penuh = [LABEL, "Nama proyek: Terminal sintetis A", "Belanja konstruksi: Rp12,0 miliar", "Belanja operasi tahunan: Rp 750 juta",
             "Kapasitas: 250.000 ton/tahun", "Luas lahan: 12,5 ha", "Kecamatan: Kaliwungu", "Lintang: -6,9182", "Bujur: 110,2874",
             "Mulai konstruksi: 1 Januari 2027", "Selesai konstruksi: 31 Desember 2027", "Mulai operasi: 1 Maret 2028"]
    benar = {"nama_proyek": "Terminal sintetis A", "belanja_konstruksi": "12000000000", "belanja_operasi_tahunan": "750000000",
             "kapasitas": "250000", "luas_lahan": "12.5", "kecamatan": "Kaliwungu", "lokasi_lintang": "-6.9182",
             "lokasi_bujur": "110.2874", "mulai_konstruksi": "2027-01-01", "selesai_konstruksi": "2027-12-31",
             "mulai_operasi": "2028-03-01"}
    ragu = [LABEL, "Belanja konstruksi | Rp12,0 miliar (sintetis)", "Kapasitas | sekitar 5 (belum pasti)", "Kecamatan : Kendal"]
    ragu_benar = {"belanja_konstruksi": "12000000000", "kapasitas": None, "kecamatan": "Kendal"}
    tanpa_satuan = [LABEL, "Kapasitas: 5000", "Belanja konstruksi: 12.000.000.000"]
    tanpa_satuan_benar = {"kapasitas": None}
    return [
        ("docx_lengkap", build_docx(penuh), "docx", benar),
        ("pdf_lengkap", build_pdf([penuh]), "pdf", benar),
        ("pdf_ragu", build_pdf([ragu]), "pdf", ragu_benar),
        ("docx_tanpa_satuan", build_docx(tanpa_satuan), "docx", tanpa_satuan_benar),
    ]


def akurasi_ekstraksi_sintetis():
    """Akurasi ekstraksi KS-34 pada dokumen SINTETIS: benar, salah (nilai keliru) dan abstain (kosong, menunggu manusia)."""
    from kendal.intake import extract
    from kendal.intake.readers import DOCX, PDF

    tipe = {"docx": DOCX, "pdf": PDF}
    benar = salah = abstain_benar = abstain_keliru = 0
    kasus = []
    for nama, isi, jenis, kebenaran in _dokumen_uji():
        respons, _ = extract(isi, tipe[jenis], f"{nama}.{jenis}")
        diperoleh = {f["field"]: f["value"] for f in respons["fields"]}
        for medan, harapan in kebenaran.items():
            nilai = diperoleh.get(medan)
            if harapan is None:
                ok = nilai is None
                abstain_benar += ok
                salah += not ok
            elif nilai is None:
                abstain_keliru += 1
                ok = False
            else:
                ok = str(nilai) == harapan
                benar += ok
                salah += not ok
            kasus.append({"dokumen": nama, "medan": medan, "harapan": harapan, "hasil": nilai, "lulus": ok})
    total = len(kasus)
    return {"label": "sintetis", "evidence_status": "illustrative", "dokumen_nyata": False, "jumlah_kasus": total,
            "benar": benar, "abstain_benar": abstain_benar, "abstain_keliru": abstain_keliru, "nilai_salah": salah,
            "akurasi_kasus": round((benar + abstain_benar) / total, 4) if total else None, "kasus": kasus}


def jalankan_uji_pelabuhan():
    """Semua uji K19 dengan kasus, nilai harapan dan hasil."""
    sintetis_baseline = baseline_kendal_kumai([
        {"segmen": "penyeberangan_kendal_kumai", "satuan": "kendaraan", "nilai": "1200"},
        {"segmen": "penyeberangan_kendal_kumai", "satuan": "kendaraan", "nilai": "800"},
        {"segmen": "angkutan_niaga", "satuan": "ton", "nilai": "5000"}])
    return {
        "baseline_kendal_kumai_nyata": baseline_nyata(),
        "baseline_kendal_kumai_mekanisme": {"label": "sintetis", "harapan": {"penyeberangan_kendal_kumai": {"kendaraan": "2000"},
                                                                         "angkutan_niaga": {"ton": "5000"}},
                                            "hasil": sintetis_baseline,
                                            "lulus": sintetis_baseline["per_segmen"] == {"penyeberangan_kendal_kumai": {"kendaraan": "2000"},
                                                                                        "angkutan_niaga": {"ton": "5000"}}},
        "tiga_variabel_nyata": tiga_variabel_nyata(),
        "tiga_variabel_mekanisme": {"label": "sintetis", "hasil": tiga_variabel("100", "150", "80", "ton/tahun")},
        "kargo_pindahan_vs_baru_mekanisme": {"label": "sintetis", "hasil": pisah_kargo("100", {"33.74": "30", "outside-33": "20"})},
        "akurasi_ekstraksi": akurasi_ekstraksi_sintetis(),
        "kalibrasi_operasi": {"status": "missing_input", "reason_codes": ["realisasi_operasi_pelabuhan_tidak_tersedia"],
                              "catatan": "Realisasi operasi 2023 hanya anggaran (Rp), bukan volume; kalibrasi tidak dapat diuji."},
    }
