"""Laporan konektivitas graf jalan dan ruang batas analisis (KS-13).

Laporan hanya mengukur graf yang ada. Ruas yang terputus dari komponen utama dan desa tanpa ruas
dilaporkan sebagai batas analisis, bukan diperbaiki atau diisi. Margin penyangga dibandingkan
dengan target 15 km (design.md bagian 5 butir 2); selisihnya adalah kesenjangan lintas batas.
"""

from collections import Counter
import json
from pathlib import Path

import numpy as np

from .graf import metres

TARGET_PENYANGGA_KM = 15.0
DEFAULT_BATAS_DIR = Path(__file__).resolve().parents[6] / "web" / "app" / "wilayah-data"


def load_admin(directory=None):
    """(kode desa terurut, kotak kabupaten (minx, miny, maxx, maxy)) dari batas-desa/kecamatan.json."""
    base = Path(directory) if directory is not None else DEFAULT_BATAS_DIR
    desa = json.loads((base / "batas-desa.json").read_text(encoding="utf-8"))
    kecamatan = json.loads((base / "batas-kecamatan.json").read_text(encoding="utf-8"))
    xs, ys = [], []
    for _, polygons in kecamatan:
        for polygon in polygons:
            for ring in polygon:
                for x, y in ring:
                    xs.append(x), ys.append(y)
    return sorted(row[0] for row in desa), (min(xs), min(ys), max(xs), max(ys))


def margin_km(county_bbox, extent):
    """Margin graf di luar kotak kabupaten per sisi (km). Negatif: graf tidak menutup kotak kabupaten."""
    cx0, cy0, cx1, cy1 = county_bbox
    gx0, gy0, gx1, gy1 = extent
    mid_x, mid_y = (cx0 + cx1) / 2, (cy0 + cy1) / 2
    return {
        "barat": (metres(gx0, mid_y, cx0, mid_y) / 1000) * (1 if gx0 <= cx0 else -1),
        "timur": (metres(cx1, mid_y, gx1, mid_y) / 1000) * (1 if gx1 >= cx1 else -1),
        "selatan": (metres(mid_x, gy0, mid_x, cy0) / 1000) * (1 if gy0 <= cy0 else -1),
        "utara": (metres(mid_x, cy1, mid_x, gy1) / 1000) * (1 if gy1 >= cy1 else -1),
    }


def laporan_konektivitas(net, scan, desa_ids, county_bbox, profil, *, top=15):
    weak, strong = net.components(profil)
    sizes = np.bincount(weak)
    main = int(np.argmax(sizes))
    strong_sizes = np.bincount(strong)
    main_strong = int(np.argmax(strong_sizes))

    # komponen tiap way (way tanpa segmen = -1) dan panjang way
    way_comp = np.full(net.n_ways, -1, dtype=np.int64)
    way_comp[net.seg_way] = weak[net.seg_a]
    way_len = np.bincount(net.seg_way, weights=net.seg_len_m, minlength=net.n_ways)
    in_main = way_comp == main
    detached = (way_comp >= 0) & ~in_main

    detached_by_class = Counter()
    detached_km_by_class = Counter()
    for i in np.flatnonzero(detached):
        detached_by_class[str(net.way_class[i])] += 1
        detached_km_by_class[str(net.way_class[i])] += way_len[i] / 1000

    # komponen non-utama: jumlah, sebaran ukuran dan yang terpanjang
    other = [c for c in range(len(sizes)) if c != main]
    comp_len = np.bincount(way_comp[detached], weights=way_len[detached], minlength=len(sizes))
    comp_ways = np.bincount(way_comp[detached], minlength=len(sizes))
    order = sorted(other, key=lambda c: (-comp_len[c], c))
    buckets = Counter()
    for c in other:
        s = int(sizes[c])
        buckets["1 simpul" if s == 1 else "2-9 simpul" if s < 10 else "10-99 simpul" if s < 100
                else "100-999 simpul" if s < 1000 else ">=1000 simpul"] += 1
    largest_detached = []
    for c in order[:top]:
        nodes = np.flatnonzero(weak == c)
        largest_detached.append({
            "komponen": int(c), "simpul": int(sizes[c]), "way": int(comp_ways[c]),
            "panjang_km": round(float(comp_len[c]) / 1000, 3),
            "pusat_lon": round(float(net.node_lon[nodes].mean()), 5),
            "pusat_lat": round(float(net.node_lat[nodes].mean()), 5)})

    # keterhubungan terarah: simpul di komponen utama yang tidak berada di komponen kuat terbesar
    main_nodes = weak == main
    trapped = int(np.count_nonzero(main_nodes & (strong != main_strong)))

    # keterhubungan per desa menurut fitur jalan REV-C
    index_of = {str(way): i for i, way in enumerate(net.way_ids)}
    per_desa = {desa: {"way_fitur": 0, "way_di_graf": 0, "km_utama": 0.0, "km_terputus": 0.0} for desa in desa_ids}
    for way_id, admins in scan.road_admin.items():
        i = index_of.get(way_id)
        for desa in admins:
            row = per_desa.get(desa)
            if row is None:
                continue
            row["way_fitur"] += 1
            if i is None or way_comp[i] < 0:
                continue
            row["way_di_graf"] += 1
            row["km_utama" if in_main[i] else "km_terputus"] += float(way_len[i]) / 1000
    desa_rows, status_count = [], Counter()
    for desa in desa_ids:
        row = per_desa[desa]
        status = ("tanpa_ruas_di_graf" if row["way_di_graf"] == 0
                  else "terhubung_komponen_utama" if row["km_utama"] > 0 else "hanya_komponen_terputus")
        status_count[status] += 1
        desa_rows.append({"kode_desa": desa, "status": status, "way_fitur": row["way_fitur"],
                          "way_di_graf": row["way_di_graf"], "km_utama": round(row["km_utama"], 3),
                          "km_terputus": round(row["km_terputus"], 3)})

    margins = margin_km(county_bbox, net.extent())
    coords = np.round(np.stack([net.node_lon, net.node_lat], axis=1), 7)
    unique_coords = len(np.unique(coords, axis=0))
    speed_basis = Counter()
    for i in range(net.n_ways):
        speed_basis[profil.speed(str(net.way_class[i]), net.way_maxspeed[i])[1]] += 1
    class_ways = Counter(str(c) for c in net.way_class)
    unlisted = sorted(k for k in class_ways
                      if profil.speed(k, None)[1] == "bawaan_kelas_tak_terdaftar")

    return {
        "simpul": net.n_nodes, "segmen": net.n_segments, "way": net.n_ways,
        "busur_terarah": int(net.csr(profil).nnz),
        "panjang_total_km": round(float(net.seg_len_m.sum()) / 1000, 3),
        "komponen_lemah": int(len(sizes)),
        "komponen_utama": {"simpul": int(sizes[main]), "porsi_simpul": round(float(sizes[main]) / net.n_nodes, 6),
                           "way": int(np.count_nonzero(in_main)),
                           "panjang_km": round(float(way_len[in_main].sum()) / 1000, 3)},
        "ruas_terputus": {
            "komponen": int(len(other)), "way": int(np.count_nonzero(detached)),
            "panjang_km": round(float(way_len[detached].sum()) / 1000, 3),
            "per_kelas_way": dict(sorted(detached_by_class.items(), key=lambda kv: (-kv[1], kv[0]))),
            "per_kelas_km": {k: round(v, 3) for k, v in sorted(detached_km_by_class.items(), key=lambda kv: (-kv[1], kv[0]))},
            "sebaran_ukuran_komponen": dict(sorted(buckets.items())),
            "terpanjang": largest_detached,
        },
        "komponen_kuat": {"jumlah": int(len(strong_sizes)), "terbesar_simpul": int(strong_sizes[main_strong]),
                          "simpul_komponen_utama_di_luar_kuat_terbesar": trapped,
                          "catatan": "Perbedaan lemah vs kuat berasal dari ruas searah."},
        "desa": {"jumlah": len(desa_ids), "per_status": dict(sorted(status_count.items())), "baris": desa_rows},
        "penyangga": {
            "target_km": TARGET_PENYANGGA_KM, "kotak_kabupaten": [round(v, 5) for v in county_bbox],
            "kotak_graf": [round(v, 5) for v in net.extent()],
            "margin_km": {k: round(v, 2) for k, v in margins.items()},
            "kurang_dari_target": sorted(k for k, v in margins.items() if v < TARGET_PENYANGGA_KM),
        },
        "simpul_koordinat_kembar": int(net.n_nodes - unique_coords),
        "kecepatan": {"dasar_per_way": dict(sorted(speed_basis.items())), "kelas_memakai_bawaan": unlisted,
                      "way_per_kelas": dict(sorted(class_ways.items(), key=lambda kv: (-kv[1], kv[0])))},
    }
