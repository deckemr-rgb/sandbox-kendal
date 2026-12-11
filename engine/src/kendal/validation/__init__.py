"""Validasi dan performa (KS-27): backtest historis, ablasi, protokol audit lapangan dan uji Pelabuhan Kendal.

Tanda tangan ``run(context=None)`` dibekukan. Hasil sintetis selalu berlabel ``illustrative``; tanpa LLM.
``context`` opsional: ``{"kandidat": [...]}`` menggantikan kandidat nyata KS-14 (dipakai tes).
"""
from kendal.contract import module_result

from . import ablation, audit, backtest, port


def run(context=None):
    context = context or {}
    kandidat = context.get("kandidat")
    if kandidat is None:
        kandidat = backtest.muat_kandidat_nyata()
    if kandidat is None:
        laporan = {"status": "missing_input", "reason_codes": ["kandidat_nyata_tidak_terbaca"], "jumlah_layak": 0,
                   "target": backtest.TARGET_PROYEK, "evidence_status": "bukti_tidak_cukup", "kesimpulan_akurasi": None}
    else:
        laporan = backtest.jalankan_backtest(kandidat)
    pelabuhan = port.jalankan_uji_pelabuhan()
    hasil_audit = audit.nilai_audit([])
    alasan = []
    if laporan.get("status") != "ok":
        alasan.append("backtest_" + (laporan.get("evidence_status") or "tidak_cukup"))
    if hasil_audit["status"] == "menunggu_audit_manusia":
        alasan.append("audit_lapangan_menunggu_manusia")
    for nama in ("baseline_kendal_kumai_nyata", "tiga_variabel_nyata", "kalibrasi_operasi"):
        if pelabuhan[nama]["status"] == "missing_input":
            alasan.append(f"pelabuhan_{nama}_missing_input")
    diagnostics = {
        # Status keseluruhan jujur: validasi nyata belum dapat disimpulkan selama ada bukti yang kurang.
        "status": "missing_input" if alasan else "ok", "reason_codes": alasan,
        "backtest": laporan,
        "ablasi": ablation.jalankan_ablasi(),
        "audit_lapangan": {"status": "menunggu_audit_manusia", "minimum_zona": audit.MINIMUM_ZONA,
                           "kolom_lembar": list(audit.LEMBAR_KOLOM), "hasil": hasil_audit},
        "pelabuhan": pelabuhan,
    }
    return module_result((), diagnostics, ())
