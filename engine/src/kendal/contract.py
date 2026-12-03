"""Contract v1 primitives shared by the Sandbox modules."""

from collections import defaultdict
from dataclasses import dataclass, field
from decimal import Decimal
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import json

from jsonschema import Draft202012Validator, FormatChecker
from jsonschema_rs import Draft202012Validator as CompiledValidator

ROOT = Path(__file__).resolve().parents[3]
CONTRACTS = ROOT / "contracts"
SCHEMA_VERSION = "v1"
TOLERANCE = Decimal("0.000000001")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def fixture(name):
    return read_json(CONTRACTS / "fixtures" / f"{name}.json")


def canonical_json(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def canonical_hash(value):
    return sha256(canonical_json(value).encode("utf-8")).hexdigest()


def decimal_text(value):
    decimal = Decimal(str(value))
    if not decimal.is_finite():
        raise ValueError("Only finite decimals are supported")
    if not decimal:
        return "0"
    text = format(decimal, "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


@lru_cache
def validator(name):
    schema = read_json(CONTRACTS / "v1.schema.json")
    return Draft202012Validator(
        dict(schema, **{"$ref": f"#/$defs/{name}"}),
        format_checker=FormatChecker(),
    )


def schema_errors(name, value):
    return {
        ".".join(str(key) for key in error.absolute_path) or "$": error.message
        for error in validator(name).iter_errors(value)
    }


@lru_cache
def _compiled_result_validator(name):
    schema = read_json(CONTRACTS / "v1.schema.json")
    return CompiledValidator(dict(schema, **{"$ref": f"#/$defs/{name}"}), validate_formats=True, offline=True)


def validate(name, value):
    # Risk sampling validates many generated ledger rows against the same frozen schema.
    # Keep the existing path-aware error representation for invalid inputs.
    if name in ("AllocationLedger", "ComparisonBundle") and _compiled_result_validator(name).is_valid(value):
        return value
    errors = schema_errors(name, value)
    if errors:
        raise ValueError(errors)
    return value


def scenario_errors(scenario):
    errors = schema_errors("ScenarioSpec", scenario)
    if errors:
        return errors
    first, last = scenario["start_year"], scenario["end_year"]
    if first >= last or last - first > 75:
        errors["end_year"] = "Horizon harus 1–75 tahun sesudah tahun awal."
    if scenario["real_base_year"] > first:
        errors["real_base_year"] = "Tahun harga dasar tidak boleh melewati tahun awal."
    if scenario["scenario_version_id"] != f'{scenario["scenario_id"]}@{scenario["scenario_version"]}':
        errors["scenario_version_id"] = "ID versi harus mengikuti ID dan nomor versi."
    if lower_bound := scenario["phase_schedule"]:
        phases = [row["phase_id"] for row in lower_bound]
        if phases != ["PH1", "PH2", "PH3"][:len(phases)]:
            errors["phase_schedule"] = "Tahap aktif harus mengikuti urutan PH1, PH2, PH3."
        if scenario["baseline_ref"] is None:
            errors["baseline_ref"] = "Skenario proyek membutuhkan versi pembanding."
    if (len(scenario["phase_schedule"]) >= 2) != (scenario["option_depth_lws_m"] is not None):
        errors["option_depth_lws_m"] = "Pilih −12 atau −14 LWS saat Tahap 2 aktif."
    last_operation = first
    for i, row in enumerate(scenario["phase_schedule"]):
        start, operation = row["construction_start_year"], row["operation_year"]
        if not last_operation <= start < operation <= last:
            errors[f"phase_schedule.{i}.operation_year"] = (
                "Konstruksi dimulai setelah tahap sebelumnya beroperasi dan operasi berada di dalam horizon."
            )
        last_operation = operation
    seen_variables, seen_ids = set(), set()
    for i, row in enumerate(scenario["assumptions"]):
        if row["assumption_id"] in seen_ids or row["variable_id"] in seen_variables:
            errors[f"assumptions.{i}.variable_id"] = "Identitas asumsi atau variabel berulang."
        seen_ids.add(row["assumption_id"])
        seen_variables.add(row["variable_id"])
        lower, value, upper = (
            Decimal(str(row[key])) if row[key] is not None else None
            for key in ("lower", "value", "upper")
        )
        if lower is not None and upper is not None and lower > upper or (
            value is not None and (
                (lower is not None and value < lower) or (upper is not None and value > upper)
            )
        ):
            errors[f"assumptions.{i}.value"] = "Nilai dan batas asumsi harus berurutan."
        if row["unit"].startswith("IDR") and row.get("price_basis") != f'IDR real {scenario["real_base_year"]}':
            errors[f"assumptions.{i}.price_basis"] = "Basis harga harus sepadan dengan skenario."
    return errors


@dataclass(frozen=True)
class Context:
    project: dict
    scenario: dict
    baseline: dict
    snapshot: dict
    inputs: dict
    activity: tuple = ()
    baseline_activity: tuple = ()
    upstream: dict = field(default_factory=dict)

    @property
    def years(self):
        return range(self.scenario["start_year"], self.scenario["end_year"] + 1)

    @property
    def geography_id(self):
        return self.project["location_ids"][0]


def assumption(context, variable_id, default=None, *, baseline=False):
    scenario = context.baseline if baseline else context.scenario
    return next((a["value"] for a in scenario["assumptions"] if a["variable_id"] == variable_id), default)


def metric(context, metric_id, value, unit, method_id, *, year=None, period=None,
           geography_id=None, phase_id=None, beneficiary_group_id=None, status=None,
           reason_codes=(), source_ids=None, assumption_ids=(), interval=None):
    synthetic = context.snapshot["license_scope"] == "synthetic"
    status = status or ("missing_input" if value is None else "illustrative" if synthetic else "computed")
    if synthetic and status == "computed":
        status = "illustrative"
    reasons = list(reason_codes)
    if status == "illustrative" and synthetic and "SYNTHETIC_INPUT" not in reasons:
        reasons.append("SYNTHETIC_INPUT")
    if value is None and not reasons:
        reasons.append("INPUT_MISSING")
    row = {
        "metric_id": metric_id,
        "scenario_version_id": context.scenario["scenario_version_id"],
        "geography_id": geography_id or context.geography_id,
        "unit": unit,
        "value": None if value is None else decimal_text(value),
        "status": status,
        "source_ids": list(source_ids) if source_ids is not None else [
            source["source_id"] for source in context.snapshot["source_records"] if source["access"] != "restricted"
        ],
        "assumption_ids": list(assumption_ids),
        "method_id": method_id,
        "reason_codes": reasons,
    }
    if year is not None:
        row["year"] = year
    else:
        row["period"] = period or f'{context.scenario["start_year"]}–{context.scenario["end_year"]}'
    for key, val in {"phase_id": phase_id, "beneficiary_group_id": beneficiary_group_id, "interval": interval}.items():
        if val is not None:
            row[key] = val
    if unit.startswith("IDR"):
        row["price_basis"] = f'IDR real {context.scenario["real_base_year"]}'
    return row


def module_result(metrics=(), diagnostics=None, ledger=()):
    return {"metrics": list(metrics), "diagnostics": diagnostics or {}, "ledger": list(ledger)}


def validate_ledger(rows):
    keys = set()
    totals = defaultdict(Decimal)
    asset_owners = {}
    for row in rows:
        validate("AllocationLedger", row)
        identity = (row["scenario_version_id"], row["allocation_id"])
        if identity in keys:
            raise ValueError(f"duplicate allocation: {identity}")
        keys.add(identity)
        fraction = Decimal(row["fraction"])
        if not 0 <= fraction <= 1 or Decimal(row["quantity"]) < 0:
            raise ValueError(f"invalid allocation: {identity}")
        if "asset_id" in row:
            asset_key = (row["scenario_version_id"], row["asset_id"])
            if asset_owners.setdefault(asset_key, row["phase_id"]) != row["phase_id"]:
                raise ValueError(f"asset allocated to multiple phases: {asset_key}")
        basis = tuple(row.get(k) for k in ("scenario_version_id", "asset_id", "cargo_slice_id",
                                           "year", "channel_id", "unit"))
        totals[basis] += fraction
    if any(total > 1 + TOLERANCE for total in totals.values()):
        raise ValueError("allocation fraction exceeds one")
    return rows
