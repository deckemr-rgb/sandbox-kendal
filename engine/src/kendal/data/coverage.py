"""Coverage audit and exact conversions for the December evidence loader."""

from decimal import Decimal, localcontext
import re

from kendal.contract import canonical_json, decimal_text

_DECIMAL = re.compile(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?")
_UNITS = {
    "mm": ("length", -3), "cm": ("length", -2), "m": ("length", 0), "km": ("length", 3),
    "m2": ("area", 0), "ha": ("area", 4), "km2": ("area", 6),
    "m3": ("volume", 0), "L": ("volume", -3),
    "kg": ("mass", 0), "t": ("mass", 3),
}


def _decimal(value):
    if not isinstance(value, str) or len(value) > 100 or not _DECIMAL.fullmatch(value):
        raise ValueError("Expected a finite decimal string")
    return Decimal(value)


def positive_decimal(value):
    result = _decimal(value)
    if result <= 0:
        raise ValueError("Resolution must be positive")
    return result


def normalize_quantity(value, source_unit, target_unit):
    """Normalize compatible declared units, preserving a missing value as null."""
    source, target = _UNITS.get(source_unit), _UNITS.get(target_unit)
    if source is None or target is None or source[0] != target[0]:
        raise ValueError("Units must be compatible and supported")
    if value is None:
        return None
    exact = _decimal(value)
    with localcontext() as context:
        context.prec = len(exact.as_tuple().digits)
        return decimal_text(exact.scaleb(source[1] - target[1]))


def audit_feature_coverage(rows, *, expected_ids=None, required_attributes=()):
    """Audit stable IDs and attributes without merging conflicting records."""
    expected = None if expected_ids is None else set(expected_ids)
    seen = {}
    conflicts = set()
    missing_ids, duplicates, count = 0, 0, 0
    for row in rows:
        count += 1
        key = row.get("id")
        if not isinstance(key, str) or not key.strip():
            missing_ids += 1
            continue
        payload = canonical_json(row)
        if key in seen:
            duplicates += 1
            if seen[key][0] != payload:
                conflicts.add(key)
        else:
            seen[key] = (payload, row.get("attributes", {}))
    keys = seen.keys()
    covered = set(keys) if expected is None else keys & expected
    # Count conflicts separately from missing attributes.
    missing = {
        field: sum(key not in conflicts and seen[key][1].get(field) in (None, "") for key in covered)
        for field in required_attributes
    }
    return {
        "row_count": count,
        "unique_id_count": len(keys),
        "duplicate_row_count": duplicates,
        "conflicting_ids": sorted(conflicts),
        "rows_without_id": missing_ids,
        "coverage_count": len(covered),
        "coverage_denominator": None if expected is None else len(expected),
        "missing_expected_ids": None if expected is None else sorted(expected - keys),
        "unexpected_ids": None if expected is None else sorted(keys - expected),
        "missing_attributes": missing,
    }
