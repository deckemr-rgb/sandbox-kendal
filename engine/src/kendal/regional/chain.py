"""Jalur pengadaan dan penggunaan layanan dengan FlowLedger (KS-25). Stub KS-00: diganti pemilik task."""
from kendal.contract_v4 import not_implemented


def run_flows(input):
    """Aliran dampak berantai. Lihat contracts/fixtures/kendal-v4/f-flow.json.

    Masukan membawa `channel`: "procurement" (jalur pengadaan) atau "user_saving" (jalur penggunaan layanan).
    Hasil memuat `values` dan `flows` (daftar FlowLedger). Konvensi dibekukan oleh engine/tests_handcalc_v4.
    """
    return not_implemented("kendal.regional.chain.run_flows")
