"""Validate the December proposal and the REV-C site editor's wire format."""

from datetime import date
from decimal import Decimal, InvalidOperation
import re

from .store import ApiError

ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,95}")
REF = re.compile(r"([A-Za-z0-9][A-Za-z0-9._-]{0,95})@([1-9][0-9]{0,9})")
FEATURE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/#-]{0,147}")
SHA256 = re.compile(r"[0-9a-f]{64}")
DECIMAL = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]{1,3})?")
MAX_PATCHES = 500
MAX_VERTICES = 500
MAX_PROPOSAL_VERTICES = 3000
MAX_VERSION = 2_147_483_647
PORT_PROJECT = "pelabuhan-kendal"
PORT_SECTORS = frozenset((
    "pelabuhan", "kepelabuhanan", "port", "transportasi", "transportasi laut", "angkutan laut",
    "maritim", "logistik", "infrastruktur pelabuhan", "transportation", "shipping",
    "transportasi dan pergudangan",
))
PHASE_IDS = ("PH1", "PH2", "PH3")
EPS = 1e-13
# REV-C countyExtent plus the editor's .03 degree margin.
WEST, SOUTH, EAST, NORTH = 109.883, -7.245, 110.407, -6.689
PATCH_FIELDS = frozenset((
    "featureId", "baseFeatureId", "operation", "name", "phaseId", "startYear",
    "endYear", "geometry", "heightM", "elevationM", "verticalDatum", "sourceIds", "uncertainty",
))
DRAFT_FIELDS = frozenset(("proposal_id", "parent_version", "case_id", "groups", "patches", "shocks"))
FRACTIONS = frozenset(("phase3_trigger", "capture_share", "discount_rate", "tax", "local_share"))
MONEY = frozenset(("capex", "opex", "revenue", "contingency", "exchange_rate", "tariff", "debt",
                   "residual_value", "wages", "alternative_public_spend", "mitigation_cost"))
QUANTITIES = frozenset(("height_m", "floors", "elevation_m", "capital_dredging_m3",
                        "maintenance_dredging_m3", "capacity", "teu", "tonnes", "ship_calls",
                        "travel_time", "truck_trips", "construction_fte_years", "operation_fte",
                        "local_hires", "water", "energy", "waste", "emissions", "vehicle_activity", "runoff"))
STRUCTURED = frozenset(("admin_ids", "site", "access", "buffers", "vessel", "construction_schedule",
                        "operation_schedule", "replacement_schedule", "financing_schedule",
                        "debt", "water", "energy", "waste", "emissions", "vehicle_activity", "runoff"))
SHOCKS = {
    "capex_multiplier": (0, 100), "operation_delay_years": (0, 100),
    "demand_multiplier": (0, 100), "fx_multiplier": (0, 100),
    "sedimentation_multiplier": (0, 100), "local_content": (0, 1),
    "coastal_risk_multiplier": (0, 100),
}


def invalid(path, message, code="invalid_proposal"):
    raise ApiError(422, code, "Isian Kendal tidak sesuai kontrak.", {path: message})


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def number(value, low, high):
    return type(value) in (int, float) and low <= value <= high


def decimal(value):
    if type(value) not in (str, int, float):
        return None
    text = str(value)
    if len(text) > 96 or not DECIMAL.fullmatch(text):
        return None
    try:
        parsed = Decimal(text)
    except InvalidOperation:
        return None
    return parsed if -100 <= parsed.adjusted() <= 100 else None


def ref(value):
    match = REF.fullmatch(value) if isinstance(value, str) else None
    return bool(match and int(match[2]) <= MAX_VERSION)


def identifier(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _bounded_text(value, maximum, *, multiline=False):
    return (isinstance(value, str) and len(value) <= maximum
            and all(ord(char) >= 32 or (multiline and char in "\t\r\n") for char in value))


def _cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def _within(a, b, p):
    return all(min(a[i], b[i]) <= p[i] <= max(a[i], b[i]) for i in (0, 1))


def _segments_meet(a, b, c, d):
    ac, ad = _cross(a, b, c), _cross(a, b, d)
    ca, cb = _cross(c, d, a), _cross(c, d, b)
    return (
        (ac > EPS and ad < -EPS or ad > EPS and ac < -EPS)
        and (ca > EPS and cb < -EPS or cb > EPS and ca < -EPS)
        or abs(ac) <= EPS and _within(a, b, c)
        or abs(ad) <= EPS and _within(a, b, d)
        or abs(ca) <= EPS and _within(c, d, a)
        or abs(cb) <= EPS and _within(c, d, b)
    )


def _inside(p, edges):
    inside = False
    for a, b in edges:
        if abs(_cross(a, b, p)) <= EPS and _within(a, b, p):
            return False
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            inside = not inside
    return inside


def _rings(measured, path):
    previous = []
    for points in measured:
        edges = list(zip(points, points[1:]))
        if points[0] != points[-1] or abs(sum(_cross(points[0], a, b) for a, b in edges)) < EPS:
            invalid(path, "Cincin harus tertutup dan memiliki luas.")
        for i, (a, b) in enumerate(edges):
            prior = edges[i - 1][0]
            if a == b or (abs(_cross(prior, a, b)) <= EPS
                          and (_within(prior, a, b) or _within(a, b, prior))):
                invalid(path, "Sisi poligon berulang atau bertumpuk.")
            last = len(edges) - 1 if i == 0 else len(edges)
            for j in range(i + 2, last):
                if _segments_meet(a, b, *edges[j]):
                    invalid(path, "Sisi poligon berpotongan.")
        if previous:
            if not _inside(points[0], previous[0]):
                invalid(path, "Lubang harus berada di dalam cincin luar.")
            for prior in previous:
                if any(_segments_meet(a, b, c, d) for a, b in prior for c, d in edges):
                    invalid(path, "Cincin luar dan lubang harus terpisah.")
            if any(_inside(points[0], prior) or _inside(prior[0][0], edges) for prior in previous[1:]):
                invalid(path, "Lubang poligon tidak boleh bersarang.")
        previous.append(edges)


def _polygon(value, path, budget):
    if not isinstance(value, dict) or value.keys() != {"type", "coordinates"} or value["type"] != "Polygon":
        invalid(path, "Gunakan satu geometri GeoJSON Polygon EPSG:4326.")
    rings = value["coordinates"]
    if not isinstance(rings, list) or not 1 <= len(rings) <= 12:
        invalid(path, "Poligon harus memiliki 1–12 cincin.")
    count = 0
    for ring in rings:
        if not isinstance(ring, list) or len(ring) < 4:
            invalid(path, "Cincin poligon memerlukan minimal empat koordinat.")
        count += len(ring)
        if count > MAX_VERTICES or budget[0] + count > MAX_PROPOSAL_VERTICES:
            invalid(path, "Jumlah koordinat usulan melampaui batas.")
        if not all(isinstance(p, list) and len(p) == 2 and number(p[0], WEST, EAST)
                   and number(p[1], SOUTH, NORTH) for p in ring):
            invalid(path, "Gunakan pasangan longitude dan latitude dalam area editor Kendal.")
    budget[0] += count
    _rings(rings, path)


def _patch(value, path, prior, budget):
    if not isinstance(value, dict) or value.keys() != PATCH_FIELDS:
        invalid(path, "Isi semua field patch camelCase REV-C.")
    feature = value["featureId"]
    operation = value["operation"]
    if not identifier(FEATURE_ID, feature) or operation not in ("add", "change", "remove"):
        invalid(path, "ID atau operasi patch tidak sah.")
    base = value["baseFeatureId"]
    if (operation == "add" and base is not None) or (operation != "add" and base != feature):
        invalid(path + ".baseFeatureId", "Isi ID asal sesuai operasi patch.")
    start, end, phase = value["startYear"], value["endYear"], value["phaseId"]
    if not integer(phase, 1, 3) or not integer(start, 1900, 2200) or (
        end is not None and not integer(end, start, 2200)
    ):
        invalid(path, "Fase atau rentang tahun patch tidak sah.")
    for key, maximum in (("name", 160), ("uncertainty", 300)):
        if not _bounded_text(value[key], maximum) or not value[key].strip():
            invalid(path + "." + key, "Teks patch kosong atau terlalu panjang.")
    source_ids = value["sourceIds"]
    if not isinstance(source_ids, list) or len(source_ids) > 30 or not all(
        identifier(FEATURE_ID, item) for item in source_ids
    ):
        invalid(path + ".sourceIds", "Gunakan hingga 30 ID sumber.")
    datum = value["verticalDatum"]
    if datum not in ("WGS84-ellipsoid", "terrain-relative", "LWS", "unverified"):
        invalid(path + ".verticalDatum", "Datum vertikal tidak dikenal.")
    height, elevation = value["heightM"], value["elevationM"]
    if height is not None and not number(height, 0, 1000):
        invalid(path + ".heightM", "Tinggi harus 0–1000 meter atau null.")
    if elevation is not None and (not number(elevation, -12000, 10000) or datum in ("LWS", "unverified")):
        invalid(path + ".elevationM", "Elevasi memerlukan datum peta dan angka dalam batas.")
    geometry = value["geometry"]
    if operation == "remove":
        if geometry is not None or height is not None or elevation is not None:
            invalid(path, "Penghapusan memakai geometri objek asal.")
    else:
        _polygon(geometry, path + ".geometry", budget)
    if operation == "add" and feature in prior:
        invalid(path + ".featureId", "ID objek sudah dipakai.")
    previous = prior.get(feature)
    if previous and (previous["phaseId"] > phase or previous["startYear"] > start
                     or previous["endYear"] is not None and previous["endYear"] < start):
        invalid(path, "Objek usulan belum aktif saat aksi.")
    if feature not in prior or operation == "add":
        prior[feature] = value if operation == "add" else None


def _limited_json(value, path, depth=0, *, exact=False):
    if depth > 3:
        invalid(path, "Struktur isian terlalu dalam.")
    if value is None or _bounded_text(value, 1024, multiline=True):
        return
    if type(value) in (int, float) and decimal(value) is not None and (not exact or type(value) is int):
        return
    if isinstance(value, list) and len(value) <= 100:
        for item in value:
            _limited_json(item, path, depth + 1, exact=exact)
        return
    if isinstance(value, dict) and len(value) <= 100 and all(
        _bounded_text(key, 120) and key.strip() for key in value
    ):
        for item in value.values():
            _limited_json(item, path, depth + 1, exact=exact)
        return
    invalid(path, "Gunakan isian terbatas dengan angka atau teks yang sah.")


def _field(key, value, path, budget, last_year):
    if value is None:
        return
    if key in ("polygon", "geometry") or (key == "site" and isinstance(value, dict) and "type" in value):
        _polygon(value, path, budget)
    elif key in ("effective_date", "observed_at", "released_at"):
        try:
            if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                raise ValueError
            date.fromisoformat(value)
        except ValueError:
            invalid(path, "Gunakan tanggal YYYY-MM-DD.")
    elif key == "depth_lws":
        if decimal(value) not in (-7, -12, -14):
            invalid(path, "Kedalaman LWS harus −7, −12 atau −14 meter.")
    elif key == "mitigation_year":
        parsed = decimal(value)
        if parsed is None or not 1900 <= parsed <= 2200 or parsed != int(parsed):
            invalid(path, "Gunakan tahun bulat 1900–2200.")
    elif key == "phase_id":
        if value not in ("PH1", "PH2", "PH3") and not integer(value, 1, 3):
            invalid(path, "Gunakan ID fase PH1–PH3.")
    elif key == "sediment_case":
        if value not in ("none", "breakwater", "combined"):
            invalid(path, "Pilih none, breakwater atau combined.")
    elif key == "institution":
        if value not in ("S-A", "S-B", "S-C", "S-D", "S-E"):
            invalid(path, "Pilih struktur kelembagaan S-A hingga S-E.")
    elif key == "financing_schedule":
        if not isinstance(value, dict) or not all(
            re.fullmatch(r"[0-9]{4}", year) and 2026 <= int(year) <= last_year
            and isinstance(amount, str) and (parsed := decimal(amount)) is not None and parsed >= 0
            for year, amount in value.items()
        ):
            invalid(path, "Kirim peta tahun kalender program ke komitmen IDR nonnegatif dalam string.")
    elif key in FRACTIONS:
        parsed = decimal(value)
        if parsed is None or not 0 <= parsed <= 1:
            invalid(path, "Gunakan fraksi antara 0 dan 1.")
    elif key in STRUCTURED and isinstance(value, (dict, list)):
        _limited_json(value, path, exact=key in MONEY)
    elif key in MONEY:
        if not isinstance(value, str) or decimal(value) is None:
            invalid(path, "Kirim nilai desimal tepat sebagai string.")
    elif key in QUANTITIES:
        parsed = decimal(value)
        if parsed is None or (key != "elevation_m" and parsed < 0):
            invalid(path, "Isian memerlukan nilai numerik dalam batas.")
    elif key in ("baseline_value", "lower", "upper"):
        if decimal(value) is None and not _bounded_text(value, 1024, multiline=True):
            invalid(path, "Gunakan nilai atau teks bukti.")
    elif not _bounded_text(value, 1024, multiline=True):
        invalid(path, "Isian memerlukan teks.")


def validate_scope(identity):
    project_id = identity.get("project_id")
    if project_id not in (None, "", PORT_PROJECT):
        invalid("groups.identity.project_id", "Model ini hanya melayani ID proyek pelabuhan-kendal.")
    sector = identity.get("sector")
    if sector not in (None, "") and (
        not isinstance(sector, str) or " ".join(sector.casefold().split()) not in PORT_SECTORS
    ):
        invalid("groups.identity.sector", "Model ini hanya melayani sektor pelabuhan dan transportasi terkait.")


def validate_capacity(value, phases):
    if value is None:
        return
    path = "groups.engineering.capacity"
    items = value if isinstance(value, dict) else {"PH1": value}
    if any(phase not in phases for phase in items):
        invalid(path, "Kapasitas hanya boleh ditetapkan untuk fase aktif.")
    for phase, amount in items.items():
        parsed = decimal(amount)
        if parsed is None or parsed < 0:
            unit = "ton/tahun" if phase == "PH1" else "TEU/tahun total"
            invalid(f"{path}.{phase}", f"Gunakan desimal nonnegatif dalam {unit}.")


def catalog_schedule(catalog, selection):
    """Project only the coordinator's exact phase IDs and calendar years."""
    schedules = catalog.get("schedules")
    calendar = schedules.get(selection["id"]) if isinstance(schedules, dict) else None
    phases = selection.get("phase_ids")
    if not isinstance(calendar, list) or not isinstance(phases, list) or len(calendar) != len(phases):
        return None
    result = []
    for phase, row in zip(phases, calendar):
        if phase not in PHASE_IDS or not isinstance(row, dict) or row.get("phase_id") != phase:
            return None
        start, operation = row.get("construction_start_year"), row.get("operation_year")
        if not integer(start, 1900, 2200) or not integer(operation, start + 1, 2200):
            return None
        result.append({"phase_id": phase, "construction_start_year": start, "operation_year": operation})
    return result if len({row["phase_id"] for row in result}) == len(result) else None


def patch_schedule(value, catalog):
    selection = next((case for case in catalog["scenario_matrix"] if case["id"] == value["case_id"]), None)
    if selection is None:
        invalid("case_id", "Pilih kasus dari scenario_matrix.")
    phases = selection["phase_ids"]
    for index, item in enumerate(value["patches"]):
        if PHASE_IDS[item["phaseId"] - 1] not in phases:
            invalid(f"patches.{index}.phaseId", "Fase patch tidak aktif dalam kasus program ini.")
    calendar = catalog_schedule(catalog, selection)
    if calendar is None:
        raise ApiError(503, "proposal_schedule_unavailable", "Kalender fase kasus belum tersedia.")
    delay = value["shocks"].get("operation_delay_years", 0)
    actual = [{
        "phase_id": row["phase_id"], "construction_start_year": row["construction_start_year"] + delay,
        "operation_year": row["operation_year"] + delay,
    } for row in calendar]
    by_phase = {row["phase_id"]: row for row in actual}
    last_year = catalog.get("end_year", 2061)
    for index, item in enumerate(value["patches"]):
        start = by_phase[PHASE_IDS[item["phaseId"] - 1]]["construction_start_year"]
        if not start <= item["startYear"] <= last_year:
            invalid(f"patches.{index}.startYear", f"Tahun mulai patch harus berada pada {start}–{last_year}.")
        if item["endYear"] is not None and item["endYear"] > last_year:
            invalid(f"patches.{index}.endYear", f"Tahun akhir patch tidak boleh melewati {last_year}.")
    return actual


def proposal(value, catalog):
    if not isinstance(value, dict) or not DRAFT_FIELDS <= value.keys() <= DRAFT_FIELDS | {"clone_from"}:
        invalid("$", "Kirim field proposal sesuai kontrak.")
    if not identifier(ID, value["proposal_id"]):
        invalid("proposal_id", "ID proposal tidak sah.")
    parent = value["parent_version"]
    if parent is not None and not integer(parent, 1, MAX_VERSION - 1):
        invalid("parent_version", "Gunakan nomor versi induk atau null.")
    if "clone_from" in value and (not ref(value["clone_from"]) or parent is not None):
        invalid("clone_from", "Klon memerlukan referensi versi asal dan induk null.")
    selection = next((case for case in catalog["scenario_matrix"] if case["id"] == value["case_id"]), None)
    if selection is None:
        invalid("case_id", "Pilih kasus dari scenario_matrix.")
    groups = value["groups"]
    group_fields = {group["id"]: set(group["fields"]) for group in catalog["groups"]}
    if not isinstance(groups, dict) or not groups.keys() <= group_fields.keys():
        invalid("groups", "Gunakan grup dari katalog program.")
    budget = [0]
    for group, fields in groups.items():
        if not isinstance(fields, dict) or not fields.keys() <= group_fields[group]:
            invalid("groups." + group, "Gunakan field dari katalog grup.")
        for key, item in fields.items():
            if group == "engineering" and key == "capacity":
                validate_capacity(item, selection["phase_ids"])
            else:
                _field(key, item, f"groups.{group}.{key}", budget, catalog.get("end_year", 2061))
    validate_scope(groups.get("identity", {}))
    patches = value["patches"]
    if not isinstance(patches, list) or len(patches) > MAX_PATCHES:
        invalid("patches", "Gunakan daftar maksimal 500 patch.")
    prior = {}
    for index, item in enumerate(patches):
        _patch(item, f"patches.{index}", prior, budget)
        if PHASE_IDS[item["phaseId"] - 1] not in selection["phase_ids"]:
            invalid(f"patches.{index}.phaseId", "Fase patch tidak aktif dalam kasus program ini.")
    shocks = value["shocks"]
    if not isinstance(shocks, dict) or not shocks.keys() <= SHOCKS.keys():
        invalid("shocks", "Gunakan faktor guncangan yang terdaftar.")
    for key, item in shocks.items():
        parsed = decimal(item)
        low, high = SHOCKS[key]
        if parsed is None or not low <= parsed <= high or (key == "operation_delay_years" and type(item) is not int):
            invalid(f"shocks.{key}", "Guncangan di luar rentang atau jenis yang didukung.")


def submission(value):
    if not isinstance(value, dict) or value.keys() != {"proposal_ref", "seed"}:
        invalid("$", "Kirim proposal_ref dan seed.", "invalid_run")
    if not ref(value["proposal_ref"]):
        invalid("proposal_ref", "Referensi versi usulan tidak sah.", "invalid_run")
    if not integer(value["seed"], 0, 2**53 - 1):
        invalid("seed", "Gunakan bilangan bulat 0–9007199254740991.", "invalid_run")
