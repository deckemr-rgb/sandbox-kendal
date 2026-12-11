"""Menjalankan kolektor jaringan, menulis manifes, graf dan laporan konektivitas (KS-13).

Pemakaian (dari worktree, ``python -I`` dengan ``engine/src`` di ``sys.path``)::

    jalankan(manifest_path=..., out_dir=...)   # klien HttpClient bawaan = pengambilan langsung

Klien bawaan adalah pengambilan langsung: selama ``approved_by`` atau kontak User-Agent di
allowlist belum ditetapkan, klien KS-10 menolak SEMUA tugas jaringan (tidak ada permintaan) dan
hanya tugas REV-C lokal yang berjalan. Fungsi ini tidak menghindari penolakan itu.
"""

import argparse
import json
from pathlib import Path
import sys

from ..base import resolve_data_dir
from ..http import HttpClient
from ..base import run_collector
from ..manifest import write_manifest
from .analisis import tulis_hasil
from .kolektor import JaringanCollector, NOTE_ROBOTS_OVERPASS

CATATAN_MANIFES = {
    "pengambilan_langsung": ("belum dijalankan: klien KS-10 menolak pengambilan langsung selama allowlist "
                             "belum bersih (kontak User-Agent null); hanya graf REV-C lokal yang nyata."),
    "penyangga_lintas_batas": NOTE_ROBOTS_OVERPASS,
    "geofabrik_java": ("tidak direncanakan: ekstrak Java (~0,9 GB) hanya bila pemilik menyetujui pembaca PBF "
                       "(belum disetujui) dan robots download.geofabrik.de melarang *.osm.pbf."),
}


def jalankan(*, manifest_path, out_dir=None, data_dir=None, revc_dir=None, client=None, admin_dir=None):
    owns = client is None
    client = client or HttpClient(data_dir=data_dir)
    try:
        collector = JaringanCollector(client, revc_dir=revc_dir, admin_dir=admin_dir)
        result = run_collector(collector)
    finally:
        if owns:
            client.close()
    manifest = dict(result.manifest, catatan_ks13=CATATAN_MANIFES)
    changed = write_manifest(manifest, manifest_path)
    analysis = collector.analisis()
    out = Path(out_dir) if out_dir else resolve_data_dir(data_dir) / "standar" / "jaringan" / analysis.payload_sha256[:12]
    graf, laporan = tulis_hasil(analysis, out)
    return {"manifest": manifest, "manifest_berubah": changed, "graf": str(graf), "laporan": str(laporan),
            "analisis": analysis}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out-dir")
    args = parser.parse_args(argv)
    hasil = jalankan(manifest_path=args.manifest, out_dir=args.out_dir)
    print(json.dumps({k: hasil[k] for k in ("manifest_berubah", "graf", "laporan")}, ensure_ascii=False))
    print(json.dumps(hasil["manifest"]["ringkasan"], ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
