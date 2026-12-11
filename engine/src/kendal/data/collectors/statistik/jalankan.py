"""Menjalankan kolektor statistik dan menulis manifes, snapshot dan cakupan (KS-11).

Catatan desain
--------------
``jalankan`` membangun klien (``HttpClient``; ``transport`` suntikan = mode rekaman, tanpa
``transport`` = pengambilan langsung yang tetap dikenai gerbang persetujuan allowlist dan kontak
User-Agent KS-10), menjalankan ``run_collector`` tanpa menulis manifes, melengkapi manifes
(``laporan.lengkapi_manifes``), menulis snapshot dan menulis manifes hanya bila isinya berubah.

Skrip yang mengimpor paket ini dengan ``python -I`` perlu ``sys.path`` ke ``engine/src`` dan akar
repo (``service.bps_source`` dipakai untuk memverifikasi paket BPS).
"""

from dataclasses import dataclass
import sys
import time

from ..base import run_collector
from ..http import HttpClient
from ..manifest import diff_manifest, load_manifest, write_manifest
from .kolektor import StatistikCollector
from .laporan import bangun_snapshot, lengkapi_manifes, render_cakupan_md, tulis_snapshot


@dataclass
class HasilStatistik:
    run: object
    manifest: dict
    diff: object
    manifest_berubah: bool
    snapshot: dict
    snapshot_path: object
    snapshot_baru: bool


def jalankan(*, manifest_path, data_dir=None, transport=None, allowlist_path=None, roots=None, sumber=None,
             tanpa_url=None, clock=time.time, sleep=time.sleep, tulis_manifest=True, pii_gate=True):
    with HttpClient(data_dir, transport=transport, allowlist_path=allowlist_path, clock=clock, sleep=sleep,
                    pii_gate=pii_gate) as client:
        collector = StatistikCollector(client, roots=roots, data_dir=data_dir, clock=clock, sumber=sumber,
                                       tanpa_url=tanpa_url)
        run = run_collector(collector, clock=clock)
        snapshot = bangun_snapshot(run)
        manifest = lengkapi_manifes(run, collector, client.allowlist, snapshot,
                                    mode_klien="langsung" if client.direct else "rekaman")
    previous = load_manifest(manifest_path) if manifest_path else None
    diff = diff_manifest(previous, manifest) if previous is not None else None
    changed = write_manifest(manifest, manifest_path) if (manifest_path and tulis_manifest) else False
    path, created = tulis_snapshot(snapshot, data_dir)
    return HasilStatistik(run, manifest, diff, changed, snapshot, path, created)


def main(argv=None):
    import argparse
    from pathlib import Path

    parser = argparse.ArgumentParser(description="Kolektor statistik dan wilayah Kendal (KS-11)")
    parser.add_argument("--manifest", default=str(Path(__file__).resolve().parents[6] / "contracts" / "kendal" /
                                                  "sumber" / "statistik.manifest.json"))
    parser.add_argument("--data-dir", default=None)
    args = parser.parse_args(argv)
    result = jalankan(manifest_path=args.manifest, data_dir=args.data_dir)
    print(f"snapshot {result.snapshot['id']} ({'baru' if result.snapshot_baru else 'tetap'}), "
          f"{result.snapshot['jumlah_rekaman']} rekaman; manifes {'berubah' if result.manifest_berubah else 'tidak berubah'}")
    print(result.diff.ringkas() if result.diff is not None else "manifes pertama")
    print(render_cakupan_md(result.manifest["cakupan"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
