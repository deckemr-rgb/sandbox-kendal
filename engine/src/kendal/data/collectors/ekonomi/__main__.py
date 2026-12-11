"""Jalankan kolektor ekonomi: ``python -m kendal.data.collectors.ekonomi --manifest <jalur> [--data-dir D]``.

Memakai ``HttpClient`` KS-10 tanpa transport suntikan, sehingga pengambilan langsung ditolak selama
``allowlist.json`` belum disetujui atau kontak User-Agent belum ditetapkan; tugas jarak jauh lalu
menjadi kesenjangan di manifes. Sumber lokal (paket BPS, register repo) tetap dibaca. Keluaran:
ringkasan JSON ke stdout.
"""

import argparse
import json

from ..base import run_collector
from ..http import HttpClient
from .kolektor import EkonomiCollector
from .laporan import ringkas_hasil


def main(argumen=None):
    parser = argparse.ArgumentParser(prog="kendal.data.collectors.ekonomi")
    parser.add_argument("--manifest", required=True, help="jalur ekonomi.manifest.json")
    parser.add_argument("--data-dir", default=None, help="SANDBOX_DATA_DIR (log permintaan)")
    parser.add_argument("--paket-bps", default=None, help="folder paket BPS (bawaan SANDBOX_BPS_PACKAGES)")
    parsed = parser.parse_args(argumen)
    with HttpClient(parsed.data_dir) as klien:
        hasil = run_collector(EkonomiCollector(klien, paket_bps=parsed.paket_bps), manifest_path=parsed.manifest)
    ringkasan = ringkas_hasil(hasil)
    ringkasan["manifes_berubah"] = hasil.manifest_changed
    print(json.dumps(ringkasan, ensure_ascii=False, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
