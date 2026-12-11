"""Adaptor data nyata KS-21: permintaan per desa, simpul graf terdekat, waktu garis lurus, AccessMatrix.

Aturan: parameter berstatus ``missing_input`` di defaults.json (kecepatan, t0, t_max, theta, tau) TIDAK diisi di sini.
Bila profil tidak membawa nilainya, barisnya berstatus ``missing_input`` dengan alasan. Penduduk di snapshot BPS
hanya tingkat kabupaten; distribusi ke desa butuh kunci pembagi dari pemanggil dan hasilnya berlabel ``diestimasi``.
"""
import csv
import math
import os
import re
from pathlib import Path

import numpy as np
from scipy.sparse import csgraph
from scipy.spatial import cKDTree

from kendal.contract import read_json
from kendal.contract_v4 import CONTRACTS, validate
from kendal.data.collectors.jaringan.graf import ProfilKecepatan, RoadNetwork, metres

_AGE = re.compile(r"^(\d+)[–-](\d+) \| Total$|^(\d+)\+ \| Total$")


def network_dir():
    base = Path(os.environ.get("SANDBOX_DATA_DIR", "E:/sandbox-kendal/data-kendal")) / "standar" / "jaringan"
    found = sorted(p for p in base.iterdir() if (p / "graf.npz").is_file()) if base.is_dir() else []
    if not found:
        raise FileNotFoundError(f"Graf REV-C hasil KS-13 tidak ada di {base}")
    return found[-1]


def zones_from_geography():
    """286 desa/kelurahan dengan centroid dari indeks geografi kontrak (zone_id = kode BIG)."""
    index = read_json(CONTRACTS / "county" / "geography-index.json")
    return [{"zone_id": d["id"], "name": d["nama"], "lon": d["centroidLon"], "lat": d["centroidLat"]}
            for d in index["desa"]]


# -- permintaan ---------------------------------------------------------------------------------------------

def _package_dir():
    root = Path(os.environ.get("SANDBOX_BPS_PACKAGES", "E:/sandbox-kendal/hasil-bps/kendal/2021-2025"))
    jobs = sorted((p for p in root.iterdir() if (p / "observasi.csv").is_file()),
                  key=lambda p: (len(p.name), p.name))
    if not jobs:
        raise FileNotFoundError(f"Tidak ada paket BPS dengan observasi.csv di {root}")
    return jobs[-1]


def county_target_population(age_from, age_to, year=None, package=None):
    """Penduduk kabupaten (jiwa) pada kelompok umur lima tahunan yang seluruhnya berada di [age_from, age_to].

    Sumber: indikator ``umur_kelamin`` (BPS, dimensi "a-b | Total") di paket BPS lokal. Mengembalikan
    {status, value, year, groups, source} atau missing_input bila kelompok umur tidak ada.
    """
    package = Path(package) if package else _package_dir()
    rows = [r for r in csv.DictReader((package / "observasi.csv").open(encoding="utf-8"))
            if r["indicator"] == "umur_kelamin" and r["dimension"].endswith("| Total")]
    years = sorted({int(r["year"]) for r in rows})
    if not years:
        return {"status": "missing_input", "reason_codes": ["umur_kelamin_tidak_ada_di_paket"], "value": None}
    year = year or years[-1]
    picked, total = [], 0
    for row in rows:
        match = _AGE.match(row["dimension"])
        if not match or int(row["year"]) != year:
            continue
        low = int(match.group(1) or match.group(3))
        high = int(match.group(2)) if match.group(2) else 200
        if low >= age_from and high <= age_to:
            picked.append(row["dimension"].split(" |")[0])
            total += int(float(row["value"]))
    if not picked:
        return {"status": "missing_input", "reason_codes": ["kelompok_umur_tidak_ada"], "value": None}
    return {"status": "computed", "value": total, "year": year, "groups": picked, "unit": "jiwa",
            "level": "kabupaten", "source": f"BPS umur_kelamin ({package.name}/observasi.csv)"}


def zone_demand(zones, county_total, distribution=None):
    """D_i per desa. ``county_total`` = hasil ``county_target_population``. Tanpa ``distribution`` ({zone_id: bobot}
    dari data nyata, mis. jumlah bangunan) setiap desa missing_input: penduduk per desa tidak ada di snapshot.
    Dengan ``distribution``: D_i = total x bobot_i / jumlah bobot, status ``diestimasi`` (bukan data terukur)."""
    if county_total.get("status") != "computed":
        return {z["zone_id"]: {"demand": None, "status": "missing_input",
                               "reason_codes": county_total.get("reason_codes", ["penduduk_sasaran_tidak_ada"])}
                for z in zones}
    if not distribution:
        return {z["zone_id"]: {"demand": None, "status": "missing_input",
                               "reason_codes": ["penduduk_per_desa_tidak_tersedia_di_snapshot"]} for z in zones}
    weight = sum(distribution.get(z["zone_id"], 0) for z in zones)
    if weight <= 0:
        return {z["zone_id"]: {"demand": None, "status": "missing_input",
                               "reason_codes": ["kunci_distribusi_nol"]} for z in zones}
    return {z["zone_id"]: {"demand": county_total["value"] * distribution.get(z["zone_id"], 0) / weight,
                           "status": "diestimasi", "reason_codes": ["distribusi_dari_kunci_proksi"]} for z in zones}


# -- simpul dan waktu ------------------------------------------------------------------------------------------

def snap_to_nodes(network, points, component="main"):
    """Simpul graf terdekat tiap titik (lon, lat). ``component="main"`` membatasi ke komponen terhubung terbesar
    (default); ``"any"`` ke semua simpul. Mengembalikan (indeks simpul, jarak meter garis lurus)."""
    lon, lat = network.node_lon, network.node_lat
    candidates = np.arange(network.n_nodes)
    if component == "main":
        weak = network.components()[0]
        candidates = np.flatnonzero(weak == np.bincount(weak).argmax())
    lat0 = float(np.mean(lat[candidates]))
    scale = math.cos(math.radians(lat0))
    tree = cKDTree(np.column_stack([lon[candidates] * scale, lat[candidates]]))
    query = np.array([[p["lon"] * scale, p["lat"]] for p in points])
    _, found = tree.query(query)
    nodes = candidates[found]
    dist = [metres(p["lon"], p["lat"], float(lon[n]), float(lat[n])) for p, n in zip(points, nodes)]
    return nodes, dist


def straight_line_minutes(a, b, speed_kmh):
    """Waktu garis lurus pembanding (menit) pada kecepatan tertentu; kecepatan tak sah = None (missing_input)."""
    if speed_kmh is None or not speed_kmh > 0:
        return None
    return metres(a["lon"], a["lat"], b["lon"], b["lat"]) / 1000.0 / speed_kmh * 60.0


def _speed_profile(profile, network):
    """(ProfilKecepatan | None, alasan[]). Setiap kelas jalan di graf harus bernilai; kunci ``default`` dipakai
    untuk kelas tak terdaftar. Tidak ada nilai yang dikarang."""
    speeds = profile.get("speed_by_road_class") or {}
    values = {k: v["value"] for k, v in speeds.items() if isinstance(v, dict) and v.get("value") is not None}
    reasons = []
    if not values:
        return None, ["speed_by_road_class_missing_input"]
    default = values.pop("default", None)
    classes = {re.sub(r"_link$", "", str(c)) for c in np.unique(network.way_class)}
    absent = sorted(c for c in classes if c not in values)
    if absent and default is None:
        reasons.append("kecepatan_kelas_tidak_lengkap:" + ",".join(absent))
        return None, reasons
    return ProfilKecepatan(profil_id=profile["profile_id"], kecepatan=values,
                           bawaan=default if default is not None else 0.0, status="usulan"), reasons


def build_access_matrix(snapshot_id, profile, zones, entrances, network=None, network_version=None):
    """AccessMatrix (zone -> titik pintu) sesuai skema v4, ditambah diagnostik.

    ``profile`` = AccessProfile; tanpa kecepatan per kelas jalan semua baris ``missing_input``. Simpul yang tak
    terhubung ke titik pintu manapun berstatus ``unreachable`` (time_min null). Garis lurus hanya pembanding
    (``diagnostics.straight_line_min``) dan tidak masuk matriks.
    """
    network = network or RoadNetwork.load(network_dir())
    version = network_version or "revc-kendal-ks13"
    rows, diag = [], {"computed": 0, "unreachable": 0, "missing_input": 0}
    prof, reasons = _speed_profile(profile, network)
    zone_status = {}
    if prof is None:
        for z in zones:
            for e in entrances:
                rows.append({"zone_id": z["zone_id"], "entrance_id": e["entrance_id"], "time_min": None,
                             "status": "missing_input"})
            zone_status[z["zone_id"]] = "missing_input"
        diag["missing_input"] = len(rows)
    else:
        z_nodes, z_dist = snap_to_nodes(network, zones)
        e_nodes, e_dist = snap_to_nodes(network, entrances)
        # waktu zona -> titik pintu: Dijkstra dari titik pintu pada graf TRANSPOSE (graf searah tidak simetris)
        table = csgraph.dijkstra(network.csr(prof).T.tocsr(), directed=True, indices=list(e_nodes))
        for zi, z in enumerate(zones):
            reachable = False
            for ei, e in enumerate(entrances):
                t = table[ei][z_nodes[zi]]
                if np.isfinite(t):
                    reachable = True
                    rows.append({"zone_id": z["zone_id"], "entrance_id": e["entrance_id"], "time_min": float(t),
                                 "status": "computed"})
                    diag["computed"] += 1
                else:
                    rows.append({"zone_id": z["zone_id"], "entrance_id": e["entrance_id"], "time_min": None,
                                 "status": "unreachable"})
                    diag["unreachable"] += 1
            zone_status[z["zone_id"]] = "computed" if reachable else "unreachable"
        diag["max_snap_zone_m"] = max(z_dist)
        diag["median_snap_zone_m"] = float(np.median(z_dist))
        diag["median_snap_entrance_m"] = float(np.median(e_dist))
        diag["max_snap_entrance_m"] = max(e_dist)
    matrix = {"snapshot_id": snapshot_id, "profile_id": profile["profile_id"], "network_version": version,
              "rows": rows}
    validate("AccessMatrix", matrix)
    diag.update({"zone_status": zone_status, "reason_codes": reasons,
                 "zones_computed": sum(s == "computed" for s in zone_status.values()),
                 "zones_unreachable": sum(s == "unreachable" for s in zone_status.values()),
                 "zones_missing_input": sum(s == "missing_input" for s in zone_status.values())})
    return {"access_matrix": matrix, "diagnostics": diag}


def to_allocation_matrix(snapshot_id, profile_id, result):
    """Ubah keluaran ``allocate`` menjadi AllocationMatrix sesuai skema (sel x > 0 saja)."""
    unserved = {i: v for i, v in result["unserved_by_zone"].items() if v is not None}  # zona tak diketahui dihilangkan
    cells = [{"zone_id": i, "service_id": j, "x": v} for i, row in result["x"].items() for j, v in row.items() if v > 0]
    served = {i: sum(row.values()) for i, row in result["x"].items()}
    matrix = {"snapshot_id": snapshot_id, "profile_id": profile_id, "unit": result["unit"],
              "slot_to_person_factor": result.get("slot_to_person_factor"), "cells": cells,
              "served_by_zone": served, "unserved_by_zone": unserved}
    validate("AllocationMatrix", matrix)
    return matrix


def integerize(values):
    """Bulatkan {id: angka} ke bilangan bulat dengan sisa terbesar sehingga jumlah total tetap (dibulatkan).
    Dipakai eksplisit oleh pemanggil sebelum ``allocate``; ``allocate`` menolak demand/kapasitas non-bulat."""
    known = {k: v for k, v in values.items() if v is not None}
    floors = {k: int(math.floor(v)) for k, v in known.items()}
    left = int(round(sum(known.values()))) - sum(floors.values())
    for k in sorted(known, key=lambda k: known[k] - floors[k], reverse=True)[:max(left, 0)]:
        floors[k] += 1
    return {k: floors.get(k) for k in values}
