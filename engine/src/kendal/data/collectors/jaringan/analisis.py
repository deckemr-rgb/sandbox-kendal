"""Analisis REV-C lokal: graf, laporan konektivitas dan katalog lapisan (KS-13).

``analisis_revc`` membaca indeks REV-C (baca-saja), memverifikasi hash muatan terhadap manifes,
membangun ``RoadNetwork`` (ditambah ruas penyangga opsional dari kolektor Overpass), menghitung
laporan konektivitas dan merangkum lapisan tematik (penutup lahan, bangunan) beserta lapisan yang
KOSONG dan alasannya (bahaya, zonasi, kelerengan, rob). Tidak ada penulisan; ``tulis_hasil``
menyimpan graf dan laporan ke direktori yang diberikan pemanggil.
"""

from dataclasses import dataclass, field
import json
from pathlib import Path

from .graf import NetworkBuilder, ProfilKecepatan
from .laporan import laporan_konektivitas, load_admin
from .revc import (iter_road_ways, load_revc_manifest, payload_path, resolve_revc_dir, revc_source,
                   scan_features, sha256_file)

FORMAT_LAPORAN = "kendal-jaringan-laporan/1"

# Lapisan yang diminta KS-13 dan tidak ada di REV-C: alasan dasar (ditambah status tugas nyata).
LAPISAN_KOSONG = {
    "bahaya_banjir_rob": ("Peta bahaya banjir/rob tervalidasi pada skala tapak tidak ada di REV-C "
                          "(layer hazard: missing); InaRISK dan DIBI BNPB berstatus ditahan di allowlist."),
    "zonasi_rtrw_rdtr": ("Poligon RTRW/RDTR resmi berizin dan versi terkunci tidak ada di REV-C "
                         "(layer zoning: missing); gistaru.atrbpn.go.id berstatus ditahan di allowlist."),
    "kelerengan_demnas": ("DEMNAS memerlukan akun dan portalnya berstatus ditahan/perlu keputusan "
                          "pemilik; pembaca GeoTIFF juga belum ada."),
    "rob_kenaikan_muka_laut": ("tides.big.go.id tidak ada di allowlist; data rob dan kenaikan muka laut "
                               "belum tersedia."),
    "bangunan_terbuka_tambahan": ("Microsoft GlobalMLBuildingFootprints (github.com) dan Overture "
                                  "(overturemaps.org) berstatus ditahan; hanya bangunan OSM dari REV-C yang ada."),
}


@dataclass
class AnalisisRevC:
    revc_dir: Path
    manifest: dict
    payload: Path
    payload_sha256: str
    network: object
    laporan: dict
    scan: object
    profil: ProfilKecepatan
    cek_silang: dict
    lapisan: list = field(default_factory=list)


def _source_date(row):
    """Tanggal data dari ``availableBy``/``releasedAt`` (YYYY-MM-DD) atau None."""
    for key in ("releasedAt", "availableBy"):
        value = row.get(key)
        if value:
            return value[:10]
    return None


def katalog_lapisan(manifest, scan, n_ways, status_tugas=None):
    status_tugas = status_tugas or {}
    osm = revc_source(manifest, "osm-java-20261129") or {}
    esa = revc_source(manifest, "esa-worldcover-2021-v200") or {}
    manifest_layers = {row["id"]: row for row in manifest.get("layers", [])}
    version = manifest.get("geographyVersion")
    rows = [
        {"lapisan": "jaringan_jalan", "status": "tersedia", "jumlah": n_ways, "satuan": "way",
         "versi": osm.get("version"), "tanggal_data": _source_date(osm), "tanggal_akses": (osm.get("accessedAt") or "")[:10] or None,
         "lisensi": osm.get("rights"), "sumber": ["osm-java-20261129"], "versi_geografi": version,
         "alasan": None},
        {"lapisan": "penutup_lahan", "status": "tersedia", "jumlah": scan.counts.get("land-cover", 0),
         "satuan": "sel grid 100 m (poligon)", "versi": esa.get("version"), "tanggal_data": _source_date(esa),
         "tanggal_akses": (esa.get("accessedAt") or "")[:10] or None, "lisensi": esa.get("rights"),
         "sumber": ["esa-worldcover-2021-v200"], "versi_geografi": version, "alasan": None,
         "catatan": "Kelas ESA WorldCover disalurkan per sel; tidak dialokasikan ke desa (containment: intersects-no-allocation)."},
        {"lapisan": "bangunan_osm", "status": "tersedia", "jumlah": scan.counts.get("building", 0),
         "satuan": "poligon bangunan", "versi": osm.get("version"), "tanggal_data": _source_date(osm),
         "tanggal_akses": (osm.get("accessedAt") or "")[:10] or None, "lisensi": osm.get("rights"),
         "sumber": ["osm-java-20261129"], "versi_geografi": version, "alasan": None,
         "catatan": f"Tinggi tercatat pada {scan.building_with_height} bangunan; selebihnya tinggi tidak tersedia (tinggi asumsi)."},
    ]
    for lapisan, alasan in LAPISAN_KOSONG.items():
        extra = status_tugas.get(lapisan)
        rows.append({"lapisan": lapisan, "status": "kosong", "jumlah": None, "satuan": None, "versi": None,
                     "tanggal_data": None, "tanggal_akses": None, "lisensi": None, "sumber": [],
                     "versi_geografi": version, "alasan": alasan if not extra else f"{alasan} Status pengambilan: {extra}"})
    # keselarasan dengan label REV-C: bila REV-C menyatakan lapisan hazard/zoning tersedia, jangan menutupinya
    for key, lapisan in (("hazard", "bahaya_banjir_rob"), ("zoning", "zonasi_rtrw_rdtr")):
        layer = manifest_layers.get(key)
        if layer and layer.get("status") != "missing":
            for row in rows:
                if row["lapisan"] == lapisan:
                    row["alasan"] = f"REV-C melaporkan status {layer['status']}; belum diadopsi KS-13."
    return rows


def analisis_revc(revc_dir=None, *, admin_dir=None, extra_ways=(), profil=None, verify_hash=True, status_tugas=None):
    directory = resolve_revc_dir(revc_dir)
    manifest = load_revc_manifest(directory)
    payload = payload_path(directory, manifest)
    sha = sha256_file(payload) if verify_hash else manifest["payloadSha256"]
    if sha != manifest["payloadSha256"]:
        raise ValueError(f"Hash muatan REV-C tidak cocok manifes: {sha} != {manifest['payloadSha256']}")
    profil = profil or ProfilKecepatan()
    builder = NetworkBuilder()
    for way in iter_road_ways(payload):
        builder.add_way(way)
    n_revc_ways = len(builder.way_ids)
    for way in extra_ways:
        builder.add_way(way)
    network = builder.build()
    scan = scan_features(payload)
    desa_ids, county_bbox = load_admin(admin_dir)
    laporan = laporan_konektivitas(network, scan, desa_ids, county_bbox, profil)
    audit = manifest.get("audit", {})
    cek = {
        "route_ways_manifes": audit.get("routeWays"), "route_ways_dibaca": n_revc_ways,
        "cocok_route_ways": audit.get("routeWays") == n_revc_ways,
        "fitur_manifes": audit.get("featureCounts"), "fitur_dibaca": dict(sorted(scan.counts.items())),
        "cocok_fitur": all(scan.counts.get(k, 0) == v for k, v in (audit.get("featureCounts") or {}).items()),
        "way_penyangga_ditambahkan": len(builder.way_ids) - n_revc_ways,
        "way_ganda_dilewati": builder.duplicate_ways,
    }
    hasil = AnalisisRevC(directory, manifest, payload, sha, network, laporan, scan, profil, cek)
    hasil.lapisan = katalog_lapisan(manifest, scan, n_revc_ways, status_tugas)
    return hasil


def ringkasan_lapisan_lahan_bangunan(hasil):
    scan = hasil.scan
    classes = [{"kode": code, "nama": scan.landcover_names.get(code), "sel": count}
               for code, count in sorted(scan.landcover_classes.items(), key=lambda kv: (-kv[1], kv[0]))]
    per_desa = scan.building_per_desa
    return {
        "penutup_lahan": {"kelas": classes, "desa_tersentuh": len(scan.landcover_admin)},
        "bangunan_osm": {"jumlah": scan.counts.get("building", 0), "dengan_tinggi": scan.building_with_height,
                         "tanpa_desa": scan.building_unassigned, "desa_dengan_bangunan": len(per_desa),
                         "lisensi": sorted(x for x in scan.building_rights if x)},
    }


def tulis_hasil(hasil, out_dir):
    """Simpan graf (``graf.npz`` + ``graf.meta.json``) dan ``laporan-konektivitas.json`` ke ``out_dir``."""
    out_dir = Path(out_dir)
    meta = {"payload_sha256": hasil.payload_sha256, "geography_version": hasil.manifest.get("geographyVersion"),
            "profil_kecepatan": hasil.profil.describe(), "sumber": "REV-C roadGraph (OSM Java 2026-11-29)",
            "lisensi": "ODbL 1.0; © OpenStreetMap contributors · Geofabrik",
            "hambatan": "tidak tercatat di REV-C: hanya kelas, arah dan maxspeed (semua null)"}
    graf_path = hasil.network.save(out_dir, meta=meta)
    laporan = {"format": FORMAT_LAPORAN, "payload_sha256": hasil.payload_sha256,
               "geography_version": hasil.manifest.get("geographyVersion"), "profil_kecepatan": hasil.profil.describe(),
               "cek_silang": hasil.cek_silang, "konektivitas": hasil.laporan, "lapisan": hasil.lapisan,
               "lahan_bangunan": ringkasan_lapisan_lahan_bangunan(hasil)}
    path = out_dir / "laporan-konektivitas.json"
    path.write_text(json.dumps(laporan, sort_keys=True, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8", newline="\n")
    return graf_path, path
