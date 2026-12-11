"""Baris perintah KS-12: ``python -I -m kendal.facility build``.

Membangun inventaris fasilitas dari indeks REV-C lokal (baca-saja) dan kolektor resmi/OSM lewat klien KS-10.
Klien dijalankan TANPA transport suntikan (pengambilan langsung): selama kontak User-Agent belum ditetapkan,
semua tugas HTTP ditolak dan tercatat sebagai kesenjangan di manifes. Tidak ada upaya menghindari penolakan itu.
"""

import argparse
from pathlib import Path
import sys


def main(argv=None):
    parser = argparse.ArgumentParser(prog="kendal.facility", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    build = sub.add_parser("build", help="bangun inventaris dan tulis manifes")
    build.add_argument("--manifest", type=Path, help="jalur fasilitas.manifest.json yang ditulis")
    build.add_argument("--data-dir", type=Path, help="SANDBOX_DATA_DIR (bawaan dari lingkungan)")
    build.add_argument("--revc-dir", type=Path, help="direktori geography REV-C (bawaan REVC_RUNTIME_DIR)")
    build.add_argument("--no-snapshot", action="store_true", help="jangan tulis standar/<snapshot_id>/")
    build.add_argument("--markdown", type=Path, help="tulis tabel Markdown keluarga x subjenis ke berkas ini")
    args = parser.parse_args(argv)

    from kendal.data.collectors import HttpClient
    from kendal.data.collectors.fasilitas import (
        default_members, inventory_table, render_markdown, run_inventory, write_snapshot,
    )
    from kendal.facility.geo import Boundary

    boundary = Boundary.load_default()
    west, south, east, north = boundary.county.bounds
    client = HttpClient(args.data_dir)
    members = default_members(client, revc_dir=args.revc_dir, bbox=(south, west, north, east))
    inventory = run_inventory(members=members, manifest_path=args.manifest, boundary=boundary)
    table = inventory_table(inventory)
    print(f"snapshot_id: {table['snapshot_id']}")
    print(f"kandidat: {table['total_kandidat']}  aset: {table['aset_total']}  layanan: {table['layanan_total']}  "
          f"dikeluarkan: {len(table['dikeluarkan'])}  tanpa_koordinat: {table['tanpa_koordinat']}  "
          f"luar_katalog: {sum(table['luar_katalog'].values())}")
    for task, status in sorted(inventory.task_status().items()):
        print(f"sumber {task}: {status}")
    if not args.no_snapshot:
        print(f"snapshot ditulis: {write_snapshot(inventory, args.data_dir)}")
    if args.markdown:
        args.markdown.write_text(render_markdown(inventory), encoding="utf-8")
    client.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
