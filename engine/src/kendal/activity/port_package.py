"""Read an explicitly selected, local FS technical/market package."""

from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re

from kendal.contract import canonical_hash


METHOD = "activity.port.fs.v1"
PHASES = ("PH1", "PH2", "PH3")
SOURCE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,179}$")
ANNUAL_FIELDS = (
    "year", "activation_tonnes", "activation_calls", "terminal_calls_equivalent", "teu_potential",
    "teu_capacity", "teu_total", "teu_t2", "teu_t3",
)
POOL_FIELDS = (
    "pool_teu", "kendal_teu_potential", "kendal_teu_allocated", "no_project_to_tanjung_emas_teu",
    "no_project_to_batang_teu", "allocated_alternative_tanjung_emas_teu",
    "allocated_alternative_batang_teu",
)


def load_port_package(path, *, source_id, model_as_of, expected_sha256=None, release_date=None):
    """Extract JSON-ready model inputs and provenance. The result is local-only."""
    if not isinstance(source_id, str) or not SOURCE_ID.fullmatch(source_id):
        raise ValueError("INVALID_PORT_SOURCE_ID")
    as_of = date.fromisoformat(model_as_of)
    released = date.fromisoformat(release_date) if release_date is not None else None
    if released is not None and released < as_of:
        raise ValueError("PORT_RELEASE_PRECEDES_MODEL")
    raw = Path(path).read_bytes()
    digest = sha256(raw).hexdigest()
    if expected_sha256 is not None and expected_sha256.lower() != digest:
        raise ValueError("PORT_PACKAGE_HASH_MISMATCH")

    document = json.loads(raw.decode("utf-8-sig"))
    finance = document["financial_inputs"]
    depths = {}
    for depth in ("12", "14"):
        row = finance["depth_paths"][depth]
        depths[depth] = {k: row[k] for k in ("t2_effective_teu", "t3_effective_teu")}
        depths[depth]["t3_timing_by_market"] = {
            market: {k: timing[k] for k in ("utilization_trigger_year", "construction", "first_operation")}
            for market, timing in row["t3_timing_by_market"].items()
        }
    timing = {k: finance[k] for k in ("t1_construction_years", "t1_operation", "t1_max_tonnes_year",
                                     "t2_construction_years", "t2_operation")}
    annual = {}
    for branch, rows in document["annual"].items():
        depth, _, market = branch.partition("-")
        if depth not in depths or market not in depths[depth]["t3_timing_by_market"]:
            continue
        annual[branch] = []
        for row in rows:
            output = {key: row.get(key) for key in ANNUAL_FIELDS}
            output["teu_pools"] = [
                {"id": _pool_id(c["cargo_id"]), **{key: c[key] for key in POOL_FIELDS}}
                for c in row["teu_pools"]
            ]
            output["activation_cargo"] = [
                {"id": _pool_id(c["cargo_id"]), "tonnes": c["tonnes"]} for c in row["activation_cargo"]
            ]
            annual[branch].append(output)
    simulation = document["simulation"]
    dredging = {k: {p: v[p] for p in ("p10", "p50", "p90") if p in v}
                for k, v in simulation["in_situ_m3"].items()}
    sediment = {k: v["empirical_m3_per_year"] for k, v in simulation.get("sediment", {}).items()}
    package = {
        "method_id": METHOD,
        "source": {"source_id": source_id, "sha256": digest, "model_as_of": as_of.isoformat(),
                   "release_date": released.isoformat() if released else None,
                   "locator": "financial_inputs, annual, simulation.in_situ_m3, simulation.sediment",
                   "evidence_class": "project_model", "access": "local_only"},
        "timing": timing, "depths": depths, "annual": annual, "dredging": dredging, "sediment": sediment,
    }
    return {**package, "package_hash": package_hash(package)}


def package_hash(package):
    return canonical_hash({key: value for key, value in package.items() if key != "package_hash"})


def _pool_id(raw):
    if not isinstance(raw, str) or not raw.strip():
        raise ValueError("INVALID_PORT_CARGO_ID")
    return sha256(raw.strip().encode("utf-8")).hexdigest()[:32]


def branch_key(depth_lws_m, market):
    if depth_lws_m not in (-12, -14):
        raise ValueError("INVALID_PORT_DEPTH")
    if market not in ("low", "base", "high", "no_anchor"):
        raise ValueError("INVALID_PORT_MARKET_CASE")
    return f"{-depth_lws_m}-{market}"


def port_schedule(package, depth_lws_m, market_case="base", phase_count=3):
    """Build unshifted v1 PhaseSchedule rows for the selected source case."""
    if type(phase_count) is not int or not 0 <= phase_count <= len(PHASES):
        raise ValueError("INVALID_PORT_PHASE_COUNT")
    branch = branch_key(depth_lws_m, market_case)
    depth = str(-depth_lws_m)
    if branch not in package["annual"]:
        raise ValueError("PORT_MARKET_CASE_MISSING")
    financial = package["timing"]
    ph3 = package["depths"][depth]["t3_timing_by_market"][market_case]
    configs = ((financial["t1_construction_years"], financial["t1_operation"]),
               (financial["t2_construction_years"], financial["t2_operation"]),
               (ph3["construction"], ph3["first_operation"]))
    schedule = []
    for phase, (construction, operation) in zip(PHASES[:phase_count], configs):
        if phase == "PH3" and operation is None and not construction:
            break
        if (type(operation) is not int or not 1901 <= operation <= 2150 or not construction
                or any(type(y) is not int for y in construction)
                or construction != list(range(construction[0], operation))
                or construction[0] < 1900
                or (schedule and operation <= schedule[-1]["operation_year"])):
            raise ValueError("INVALID_PORT_SOURCE_SCHEDULE")
        schedule.append({"phase_id": phase, "construction_start_year": construction[0],
                         "operation_year": operation})
    return schedule
