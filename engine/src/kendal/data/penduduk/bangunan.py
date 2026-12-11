"""Proksi: jumlah bangunan OSM per desa dari indeks REV-C lokal (hanya dibaca).

Setiap fitur lapisan ``building`` membawa ``adminIds`` (desa yang berpotongan; ``containment`` =
``intersects-no-allocation``). Bangunan yang menyentuh n desa menyumbang 1/n ke tiap desa sehingga jumlah bobot sama
dengan jumlah bangunan beralamat desa. Bangunan tanpa ``adminIds`` tidak dihitung dan dilaporkan.
"""

from fractions import Fraction
from pathlib import Path

import ijson

from kendal.data.collectors.jaringan.revc import (load_revc_manifest, payload_path, resolve_revc_dir, revc_source,
                                                  sha256_file)

LAPISAN = "building"
SUMBER_OSM = "osm-java-20261129"


def hitung_bangunan_per_desa(revc_dir=None, kode_desa=None, verifikasi_hash=True):
    """Hitung proksi. ``kode_desa``: himpunan kode desa sah (indeks geografi); kode lain dicatat, tidak dihitung.

    Mengembalikan dict: bobot {desa: Fraction}, bangunan_terkait {desa: int}, ringkasan dan sumber (manifes REV-C).
    """
    direktori = resolve_revc_dir(revc_dir)
    manifest = load_revc_manifest(direktori)
    berkas = payload_path(direktori, manifest)
    if verifikasi_hash and sha256_file(berkas) != manifest["payloadSha256"]:
        raise ValueError("hash_muatan_revc_tidak_cocok")
    bobot, terkait = {}, {}
    total = tanpa_admin = lintas = tak_dikenal = 0
    with open(berkas, "rb") as handle:
        for fitur in ijson.items(handle, "features.item", use_float=True):
            props = fitur["properties"]
            if props["layer"] != LAPISAN:
                continue
            total += 1
            admin = sorted(set(props.get("adminIds") or ()))
            if not admin:
                tanpa_admin += 1
                continue
            if len(admin) > 1:
                lintas += 1
            bagian = Fraction(1, len(admin))
            for kode in admin:
                if kode_desa is not None and kode not in kode_desa:
                    tak_dikenal += 1
                    continue
                bobot[kode] = bobot.get(kode, Fraction(0)) + bagian
                terkait[kode] = terkait.get(kode, 0) + 1
    osm = revc_source(manifest, SUMBER_OSM) or {}
    return {
        "bobot": bobot, "bangunan_terkait": terkait,
        "ringkasan": {"bangunan_total": total, "bangunan_tanpa_adminIds": tanpa_admin,
                      "bangunan_lintas_desa": lintas, "rujukan_admin_tak_dikenal": tak_dikenal},
        "sumber": {"geographyVersion": manifest.get("geographyVersion"), "payloadSha256": manifest["payloadSha256"],
                   "lapisan": LAPISAN, "sumber_id": SUMBER_OSM, "versi_osm": osm.get("version"),
                   "lisensi": osm.get("rights"), "atribusi": osm.get("attribution")},
    }
