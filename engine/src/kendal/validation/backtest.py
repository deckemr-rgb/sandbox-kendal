"""Backtest proyek historis berrealisasi (K18) - kerangka dan pemilih proyek yang jujur.

Aturan: kelayakan tidak dilonggarkan demi mencapai target. Jumlah yang layak dilaporkan apa adanya.
Bila kurang dari ``TARGET_PROYEK`` laporan berstatus ``bukti_tidak_cukup`` dan tidak menarik kesimpulan akurasi.
Prediktor hanya menerima salinan data pra-proyek yang dibekukan; realisasi tidak pernah diteruskan kepadanya.
Tanpa LLM dan tanpa angka karangan.
"""
from copy import deepcopy
from decimal import Decimal, InvalidOperation
from statistics import median

from kendal.data.collectors.ekonomi import proyek as _proyek

TARGET_PROYEK = _proyek.TARGET_K18


def _sintetis(kandidat):
    return bool(kandidat.get("sintetis")) or str(kandidat.get("label", "")).lower() == "sintetis"


def periksa_kelayakan(kandidat):
    """``(layak, alasan)``: kriteria KS-14 (``kelayakan_k18``) ditambah penolakan data sintetis dan realisasi tanpa nilai."""
    _, alasan = _proyek.kelayakan_k18(kandidat)
    alasan = list(alasan)
    if _sintetis(kandidat):
        alasan.append("sintetis_bukan_bukti")
    realisasi = (kandidat.get("realisasi") or {}).get("nilai")
    try:
        Decimal(str(realisasi))
    except (InvalidOperation, ValueError):
        alasan.append("realisasi_tanpa_nilai")
    return not alasan, alasan


def pilih_proyek(kandidat, target=TARGET_PROYEK):
    """Jumlah kandidat, jumlah layak, kekurangan terhadap target dan alasan tiap penolakan."""
    layak, ditolak = [], {}
    for item in kandidat:
        ok, alasan = periksa_kelayakan(item)
        if ok:
            layak.append(item)
        else:
            ditolak[str(item.get("id_kandidat", item.get("kode", "?")))] = alasan
    return {"jumlah_kandidat": len(list(kandidat)), "jumlah_layak": len(layak), "target": target,
            "kekurangan": max(0, target - len(layak)), "layak": layak, "ditolak": ditolak}


def _galat(prediksi, realisasi):
    nyata = Decimal(str(realisasi))
    if nyata == 0:
        return None
    return abs(Decimal(str(prediksi)) - nyata) / abs(nyata)


def jalankan_backtest(kandidat, prediktor=None, target=TARGET_PROYEK):
    """Laporan backtest. ``prediktor(data_beku, ringkasan_proyek) -> nilai`` tanpa akses ke realisasi."""
    kandidat = list(kandidat)
    pilihan = pilih_proyek(kandidat, target)
    jumlah = pilihan["jumlah_layak"]
    laporan = {
        "jumlah_kandidat": pilihan["jumlah_kandidat"], "jumlah_layak": jumlah, "target": target,
        "kekurangan": pilihan["kekurangan"], "alasan_ditolak": pilihan["ditolak"], "baris": [],
        "kesimpulan_akurasi": None,
    }
    cukup = jumlah >= target
    laporan["evidence_status"] = "terbatas" if cukup else "bukti_tidak_cukup"
    laporan["pernyataan"] = (
        f"{jumlah} dari {pilihan['jumlah_kandidat']} kandidat memenuhi kriteria kelayakan; target {target}. "
        + ("" if cukup else "Jumlah kurang dari target: tidak ada kesimpulan akurasi yang ditarik"
           + ("; baris yang ada illustrative." if jumlah else ".")))
    if jumlah == 0:
        laporan["status"] = "missing_input"
        laporan["reason_codes"] = ["tidak_ada_proyek_layak"]
        return laporan
    if prediktor is None:
        laporan["status"] = "missing_input"
        laporan["reason_codes"] = ["prediktor_tidak_disediakan"]
        return laporan
    galat = []
    for item in pilihan["layak"]:
        beku = deepcopy(list(item["data_pra_proyek"]))
        ringkasan = {k: deepcopy(item[k]) for k in ("kode", "nama", "lokasi", "lingkup", "fase", "tahun_anggaran") if k in item}
        prediksi = prediktor(beku, ringkasan)
        nilai = _galat(prediksi, item["realisasi"]["nilai"])
        laporan["baris"].append({"kode": item.get("kode"), "prediksi": str(prediksi), "realisasi": item["realisasi"]["nilai"],
                                 "galat_relatif": None if nilai is None else str(nilai.quantize(Decimal("0.0001"))),
                                 "label": "illustrative" if not cukup else "terbatas"})
        if nilai is not None:
            galat.append(nilai)
    laporan["status"] = "ok" if cukup else "illustrative"
    if cukup and galat:
        laporan["kesimpulan_akurasi"] = {"n": len(galat), "median_galat_relatif": str(median(galat).quantize(Decimal("0.0001"))),
                                         "maks_galat_relatif": str(max(galat).quantize(Decimal("0.0001")))}
    return laporan


def muat_kandidat_nyata():
    """Kandidat nyata dari kolektor KS-14 yang dijalankan luring (tanpa tugas jauh). Gagal dibaca -> ``None``."""
    import tempfile
    from pathlib import Path

    from kendal.data.collectors import HttpClient, run_collector
    from kendal.data.collectors.ekonomi import EkonomiCollector
    from kendal.data.collectors.ekonomi.laporan import semua_kandidat
    try:
        with tempfile.TemporaryDirectory() as tmp:
            klien = HttpClient(Path(tmp) / "data")
            with klien:
                hasil = run_collector(EkonomiCollector(klien, tugas_jauh=[]))
            return semua_kandidat(hasil)
    except Exception:  # noqa: BLE001 - kegagalan baca menjadi missing_input, bukan angka
        return None
