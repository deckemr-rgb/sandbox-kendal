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
    diagnostics = {
        "backtest": laporan,
        "ablasi": ablation.jalankan_ablasi(),
        "audit_lapangan": {"status": "menunggu_audit_manusia", "minimum_zona": audit.MINIMUM_ZONA,
                           "kolom_lembar": list(audit.LEMBAR_KOLOM), "hasil": audit.nilai_audit([])},
        "pelabuhan": port.jalankan_uji_pelabuhan(),
    }
    return module_result((), diagnostics, ())
