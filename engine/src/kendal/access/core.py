"""Inti hitung akses dua langkah, alokasi warga unik dan waktu tempuh terpendek (KS-21).

Aritmetika akses memakai ``Fraction`` (eksak untuk bobot yang diberikan, step dan linear); kernel
Gaussian dihitung dengan ``Decimal`` presisi 60 digit lalu dijadikan pecahan. Tanpa LLM, tanpa angka bawaan
yang dikarang: t0 kernel dan t_max wajib datang dari pemanggil, bila tidak hasilnya ``missing_input``.
"""
from decimal import Decimal, localcontext
from fractions import Fraction

import numpy as np
from scipy import sparse
from scipy.sparse import csgraph
from scipy.optimize import linprog

from kendal.data.collectors.jaringan.graf import RoadNetwork

KERNELS = {"step": "step", "linear": "linear", "gaussian": "gaussian", "gaussian_truncated": "gaussian"}
DIGITS = 18


def _frac(value):
    if isinstance(value, Fraction):
        return value
    if isinstance(value, float):
        return Fraction(repr(value))
    return Fraction(str(value))


def _decimal_text(value, digits=DIGITS):
    """Fraction -> teks desimal tanpa eksponen, dibulatkan ke ``digits`` desimal (setengah menjauhi nol)."""
    sign = "-" if value < 0 else ""
    scaled = abs(value) * 10 ** digits
    whole = scaled.numerator // scaled.denominator
    if (scaled - whole) * 2 >= 1:
        whole += 1
    text = str(whole).rjust(digits + 1, "0")
    return f"{sign}{text[:-digits]}.{text[-digits:]}"


def _amount(value):
    """(Fraction | None, galat | None). None atau teks kosong = tidak diketahui (BUKAN nol); negatif = galat."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return None, None
    try:
        number = _frac(value)
    except (ValueError, ZeroDivisionError):
        return None, "not_a_number"
    return (None, "negative") if number < 0 else (number, None)


def _invalid(entry, reasons, **extra):
    return dict({"status": "invalid_input", "reason_codes": list(reasons), "entry": entry}, **extra)


def _missing(entry, reasons, **extra):
    return dict({"status": "missing_input", "reason_codes": list(reasons), "entry": entry}, **extra)


# -- kernel --------------------------------------------------------------------------------------------

def kernel_weight(kind, t, t0):
    """Bobot w(t) sebagai Fraction. ``t`` dan ``t0`` menit; w = 0 bila t > t0."""
    t, t0 = _frac(t), _frac(t0)
    if t < 0 or t > t0:
        return Fraction(0)
    if kind == "step":
        return Fraction(1)
    if kind == "linear":
        return 1 - t / t0
    if kind == "gaussian":
        with localcontext() as ctx:
            ctx.prec = 60
            ratio = Decimal(t.numerator) / Decimal(t.denominator) / (Decimal(t0.numerator) / Decimal(t0.denominator))
            half = Decimal("-0.5")
            edge = (half).exp()
            value = ((half * ratio * ratio).exp() - edge) / (1 - edge)
        return Fraction(str(value))
    raise ValueError(f"Jenis kernel tidak dikenal: {kind}")


# -- jadwal ----------------------------------------------------------------------------------------------

def _minutes(text):
    hours, minutes = str(text).split(":")[:2]
    return int(hours) * 60 + int(minutes)


def _intervals(hours):
    if not hours:
        return None
    pairs = [hours] if isinstance(hours[0], str) else hours
    return [(_minutes(a), _minutes(b)) for a, b in pairs]


def hours_overlap(zone_hours, facility_hours):
    """True bila kedua jam beririsan (irisan harus berdurasi positif). Tanpa data jam pada salah satu sisi
    jadwal tidak membatasi (True): ketiadaan data bukan penutupan."""
    left, right = _intervals(zone_hours), _intervals(facility_hours)
    if left is None or right is None:
        return True
    return any(max(a, c) < min(b, d) for a, b in left for c, d in right)


# -- akses dua langkah ------------------------------------------------------------------------------------

def _weights(data, zones, facilities):
    """(matriks bobot Fraction, dikecualikan_jadwal, waktu_ada) dari ``weights`` langsung atau time_min + kernel."""
    excluded = {}
    known_time = {z["zone_id"]: False for z in zones}
    matrix = {}
    if "weights" in data:
        for zone in zones:
            row = data["weights"].get(zone["zone_id"], {})
            matrix[zone["zone_id"]] = {f["facility_id"]: _frac(row.get(f["facility_id"], 0)) for f in facilities}
        return matrix, excluded, known_time
    kernel = data["kernel"]
    kind = KERNELS[kernel["type"]]
    t0 = kernel["t0_min"]
    for zone in zones:
        zid = zone["zone_id"]
        row = data["time_min"].get(zid, {})
        matrix[zid] = {}
        for facility in facilities:
            fid = facility["facility_id"]
            t = row.get(fid)
            if t is None:
                matrix[zid][fid] = Fraction(0)
                continue
            known_time[zid] = True
            w = kernel_weight(kind, t, t0)
            if w > 0 and not hours_overlap(zone.get("hours"), facility.get("open_hours")):
                excluded.setdefault(zid, []).append(fid)
                w = Fraction(0)
            matrix[zid][fid] = w
    return matrix, excluded, known_time


def two_step(input):
    """R_j = C_j / sum_i(D_i w_ij); A_i = sum_j(R_j w_ij) (design.md bagian 5 langkah 3).

    Masukan: ``zones`` (zone_id, demand, hours?), ``facilities`` (facility_id, capacity, open_hours?, in_county?)
    dan salah satu dari ``weights`` {zona: {fasilitas: w}} atau ``time_min`` + ``kernel`` {type, t0_min}.
    Keluaran: R (null bila penyebut nol), A, status per fasilitas dan zona, jumlah D*A dan kapasitas,
    ``excluded_by_schedule`` (hanya pasangan yang bobotnya positif sebelum jadwal) dan ``cross_border_facilities``.
    """
    entry = "kendal.access.two_step"
    if "weights" not in input:
        kernel = input.get("kernel") or {}
        if kernel.get("type") not in KERNELS:
            return _missing(entry, ["kernel_tidak_diberikan_atau_tak_dikenal"])
        if kernel.get("t0_min") is None or not _frac(kernel["t0_min"]) > 0:
            return _missing(entry, ["kernel_t0_min_missing_input"])
        if "time_min" not in input:
            return _missing(entry, ["time_min_tidak_diberikan"])
    zones, facilities = input["zones"], input["facilities"]
    demand, capacity, bad = {}, {}, []
    for z in zones:
        demand[z["zone_id"]], error = _amount(z.get("demand"))
        if error:
            bad.append(f"demand_{error}:{z['zone_id']}")
    for f in facilities:
        capacity[f["facility_id"]], error = _amount(f.get("capacity"))
        if error:
            bad.append(f"capacity_{error}:{f['facility_id']}")
    if bad:
        return _invalid(entry, bad)
    matrix, excluded, known_time = _weights(input, zones, facilities)
    unknown_demand = [zid for zid, v in demand.items() if v is None]
    unknown_capacity = [fid for fid, v in capacity.items() if v is None]

    R, facility_status, facility_reason = {}, {}, {}
    for facility in facilities:
        fid = facility["facility_id"]
        if capacity[fid] is None:
            R[fid], facility_status[fid], facility_reason[fid] = None, "missing_input", "capacity_unknown"
            continue
        if any(demand[zid] is None and matrix[zid][fid] > 0 for zid in demand):
            R[fid], facility_status[fid], facility_reason[fid] = None, "missing_input", "demand_unknown"
            continue
        denominator = sum((demand[zid] * matrix[zid][fid] for zid in demand if demand[zid] is not None), Fraction(0))
        if denominator == 0:
            R[fid], facility_status[fid] = None, "di_luar_daerah_tangkapan"
        else:
            R[fid], facility_status[fid] = capacity[fid] / denominator, "computed"

    A, zone_status, zone_reason = {}, {}, {}
    for zone in zones:
        zid = zone["zone_id"]
        if demand[zid] is None:
            A[zid], zone_status[zid], zone_reason[zid] = None, "missing_input", "demand_unknown"
            continue
        A[zid] = sum((R[fid] * matrix[zid][fid] for fid in capacity if R[fid] is not None), Fraction(0))
        incomplete = [fid for fid in capacity if R[fid] is None and facility_status[fid] == "missing_input"
                      and matrix[zid][fid] > 0]
        if any(matrix[zid].values()):
            zone_status[zid] = "partial_missing_input" if incomplete else "computed"
            if incomplete:
                zone_reason[zid] = "supply_unknown:" + ",".join(incomplete)
        elif "weights" in input or not known_time[zid]:
            zone_status[zid] = "unreachable"
        else:
            zone_status[zid] = "di_luar_daerah_tangkapan"

    known_demand = [zid for zid in demand if demand[zid] is not None]
    total = sum((demand[zid] * A[zid] for zid in known_demand), Fraction(0))
    cross = [f["facility_id"] for f in facilities if f.get("in_county") is False]
    outside = [fid for fid, s in facility_status.items() if s == "di_luar_daerah_tangkapan"]
    reasons = (["capacity_unknown"] if unknown_capacity else []) + (["demand_unknown"] if unknown_demand else [])
    status = "missing_input" if reasons else ("di_luar_daerah_tangkapan" if outside else "computed")
    return {
        "status": status,
        "reason_codes": reasons,
        "R": {fid: None if v is None else _decimal_text(v) for fid, v in R.items()},
        "A": {zid: None if v is None else _decimal_text(v) for zid, v in A.items()},
        "R_exact": {fid: None if v is None else str(v) for fid, v in R.items()},
        "A_exact": {zid: None if v is None else str(v) for zid, v in A.items()},
        "facility_status": facility_status,
        "zone_status": zone_status,
        "facility_reason": facility_reason,
        "zone_reason": zone_reason,
        "unknown_capacity": unknown_capacity,
        "unknown_demand": unknown_demand,
        "sum_demand_times_access": _decimal_text(total),
        "total_capacity": _decimal_text(sum((v for v in capacity.values() if v is not None), Fraction(0))),
        "capacity_outside_catchment": _decimal_text(sum((capacity[f] for f in outside), Fraction(0))),
        "excluded_by_schedule": excluded,
        "cross_border_facilities": cross,
    }


# -- alokasi ------------------------------------------------------------------------------------------------

def _largest_remainder(values, rows, cols, demand, capacity):
    """Bulatkan x (dict (i,j)->float) dengan sisa terbesar: lantai dahulu, lalu tambah satu per sel menurut sisa
    terbesar selama masih ada sisa demand dan kapasitas. Jumlah total dibulatkan dari jumlah LP."""
    floors = {k: int(np.floor(v + 1e-7)) for k, v in values.items()}
    remainders = sorted(((values[k] - floors[k], k) for k in values if values[k] - floors[k] > 1e-7), reverse=True)
    target = int(round(sum(values.values())))
    left = target - sum(floors.values())
    used_row = {i: 0 for i in rows}
    used_col = {j: 0 for j in cols}
    for (i, j), v in floors.items():
        used_row[i] += v
        used_col[j] += v
    for _, (i, j) in remainders:
        if left <= 0:
            break
        if used_row[i] < demand[i] and used_col[j] < capacity[j]:
            floors[(i, j)] += 1
            used_row[i] += 1
            used_col[j] += 1
            left -= 1
    return floors


def allocate(input):
    """Alokasi dua tahap HiGHS (design.md bagian 5 langkah 4).

    Tahap 1 memaksimalkan sum x; tahap 2 meminimalkan sum t*x dengan sum x tetap. Batas: sum_j x_ij <= D_i,
    sum_i x_ij <= C_j, x_ij = 0 bila t_ij > t_max atau t_ij tak diketahui. Hasil dibulatkan dengan sisa terbesar
    lalu kapasitas dan demand dicek ulang (``capacity_exceeded``, ``demand_exceeded``).
    """
    entry = "kendal.access.allocate"
    unit = input.get("unit", "warga")
    if input.get("t_max_min") is None:
        return _missing(entry, ["t_max_min_missing_input"], unit=unit)
    t_max = _frac(input["t_max_min"])
    all_zones = [z["zone_id"] for z in input["zones"]]
    all_facilities = [f["facility_id"] for f in input["facilities"]]
    demand, capacity, bad = {}, {}, []
    for kind, items, key, target in (("demand", input["zones"], "zone_id", demand),
                                     ("capacity", input["facilities"], "facility_id", capacity)):
        for item in items:
            number, error = _amount(item.get(kind))
            if error is None and number is not None and number.denominator != 1:
                error = "not_integer"
            if error:
                bad.append(f"{kind}_{error}:{item[key]}")
            target[item[key]] = None if number is None else int(number)
    if bad:
        return _invalid(entry, bad, unit=unit)
    unknown_demand = [z for z in all_zones if demand[z] is None]
    unknown_capacity = [f for f in all_facilities if capacity[f] is None]
    zones = [z for z in all_zones if demand[z] is not None]
    facilities = [f for f in all_facilities if capacity[f] is not None]
    time = {}
    for zid in zones:
        for fid in facilities:
            t = input["time_min"].get(zid, {}).get(fid)
            time[(zid, fid)] = None if t is None else _frac(t)
    pairs = [(i, j) for i in zones for j in facilities if time[(i, j)] is not None and time[(i, j)] <= t_max
             and demand[i] > 0 and capacity[j] > 0]
    x = {i: {j: 0 for j in facilities} for i in zones}
    stage1 = 0
    total_time = 0
    if pairs:
        n = len(pairs)
        zi, fj = {z: k for k, z in enumerate(zones)}, {f: k for k, f in enumerate(facilities)}
        rows = [zi[i] for i, _ in pairs] + [len(zones) + fj[j] for _, j in pairs]
        a_ub = sparse.csr_matrix(([1.0] * (2 * n), (rows, list(range(n)) * 2)), shape=(len(zones) + len(facilities), n))
        b_ub = [demand[z] for z in zones] + [capacity[f] for f in facilities]
        first = linprog(-np.ones(n), A_ub=a_ub, b_ub=b_ub, bounds=(0, None), method="highs-ds")
        if first.status != 0:
            return _missing(entry, ["lp_tahap1_gagal"], unit=unit, solver_message=first.message)
        best = float(-first.fun)
        cost = np.array([float(time[p]) for p in pairs])
        a_eq = sparse.csr_matrix(np.ones((1, n)))
        second = linprog(cost, A_ub=a_ub, b_ub=b_ub, A_eq=a_eq, b_eq=[best], bounds=(0, None), method="highs-ds")
        if second.status != 0:
            return _missing(entry, ["lp_tahap2_gagal"], unit=unit, solver_message=second.message)
        values = {p: float(v) for p, v in zip(pairs, second.x)}
        integral = _largest_remainder(values, zones, facilities, demand, capacity)
        for (i, j), v in integral.items():
            x[i][j] = v
    served = sum(sum(row.values()) for row in x.values())
    x.update({i: {j: 0 for j in facilities} for i in unknown_demand})
    stage1 = int(round(best)) if pairs else 0
    total_time = sum(time[(i, j)] * x[i][j] for i in zones for j in facilities if x[i][j])
    unserved = {i: demand[i] - sum(x[i].values()) for i in zones}
    unserved.update({i: None for i in unknown_demand})
    over_cap = sum(max(0, sum(x[i][j] for i in zones) - capacity[j]) for j in facilities)
    over_dem = sum(max(0, sum(x[i].values()) - demand[i]) for i in zones)
    factor = input.get("slot_to_person_factor")
    reasons = (["demand_unknown"] if unknown_demand else []) + (["capacity_unknown"] if unknown_capacity else [])
    if unit == "slot":
        if factor is None:
            persons = None
            reasons.append("slot_to_person_factor_missing")
        else:
            persons = _decimal_text(_frac(served) * _frac(factor), 6)
    else:
        persons = served
    return {
        "unit": unit, "x": x, "served": served, "unserved_by_zone": unserved,
        "capacity_exceeded": over_cap, "demand_exceeded": over_dem, "stage1_objective": stage1,
        "stage2_total_time_min": int(total_time) if total_time == int(total_time) else float(total_time),
        "status": "missing_input" if unknown_demand or unknown_capacity else "computed",
        "unknown_demand": unknown_demand, "unknown_capacity": unknown_capacity,
        "persons": persons, "slot_to_person_factor": None if factor is None else str(factor),
        "reason_codes": reasons,
    }


# -- waktu tempuh -------------------------------------------------------------------------------------------

def _clean(value):
    if value is None or not np.isfinite(value):
        return None
    return int(value) if float(value).is_integer() else float(value)


def shortest_times(input):
    """Dijkstra pada graf sparse (design.md bagian 5 langkah 2). Masukan seperti bagian ``network`` f-acc-2.json.

    ``time_min[sumber][simpul]`` = menit terpendek dari sumber ke simpul (``direction="to_source"``: dari simpul ke
    sumber; arah penting pada graf searah) atau null (tak terhubung, BUKAN nol). ``unreachable`` =
    simpul yang tidak terjangkau dari sumber mana pun; ``unreachable_by_source`` per sumber.
    """
    nodes, sources = list(input["nodes"]), list(input["sources"])
    graph = RoadNetwork.from_edge_list(nodes, input["edges"])
    if input.get("direction", "from_source") == "to_source":
        # waktu simpul -> sumber: Dijkstra dari sumber pada graf transpose
        table = csgraph.dijkstra(graph.csr().T.tocsr(), directed=True, indices=graph.label_index(sources))
    else:
        table = graph.shortest_times(graph.label_index(sources))
    result = {s: {n: _clean(table[k][m]) for m, n in enumerate(nodes)} for k, s in enumerate(sources)}
    by_source = {s: [n for n in nodes if result[s][n] is None] for s in sources}
    unreachable = [n for n in nodes if all(result[s][n] is None for s in sources)]
    return {"time_min": result, "unreachable": unreachable, "unreachable_by_source": by_source,
            "status": "unreachable" if unreachable else "computed"}
