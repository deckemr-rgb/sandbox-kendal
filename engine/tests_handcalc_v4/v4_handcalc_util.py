"""Pembanding hasil hitung tangan v4. Dipakai hanya oleh tes di direktori ini (milik koordinator).

Aturan: nilai yang dapat dibaca sebagai bilangan dibandingkan sebagai Fraction dengan toleransi mutlak 1e-9
(toleransi ini TIDAK boleh dilonggarkan); string dan boolean dibandingkan persis; daftar dibandingkan berurutan
dan sama panjang; kamus: setiap kunci yang diharapkan harus ada dan cocok (kunci tambahan pada hasil boleh).
Kunci berakhiran `_nonempty` memeriksa bahwa daftar/teks dasarnya tidak kosong.
"""
from fractions import Fraction

TOLERANCE = Fraction(1, 10 ** 9)
IGNORED = {"note", "case", "human_readable_6dp", "comment"}


def _number(value):
    if isinstance(value, bool) or value is None:
        return None
    try:
        return Fraction(str(value))
    except (ValueError, ZeroDivisionError):
        return None


def mismatches(expected, actual, path="$"):
    if isinstance(expected, dict):
        if not isinstance(actual, dict):
            return [f"{path}: diharapkan objek, dapat {type(actual).__name__}"]
        found = []
        for key, value in expected.items():
            if key in IGNORED:
                continue
            if key.endswith("_nonempty"):
                base = key[: -len("_nonempty")]
                if bool(actual.get(base)) is not bool(value):
                    found.append(f"{path}.{base}: tak-kosong diharapkan {value}")
                continue
            if key not in actual:
                found.append(f"{path}.{key}: tidak ada pada hasil")
                continue
            found += mismatches(value, actual[key], f"{path}.{key}")
        return found
    if isinstance(expected, list):
        if not isinstance(actual, list) or len(actual) != len(expected):
            return [f"{path}: daftar diharapkan {expected!r}, dapat {actual!r}"]
        return [item for pair, (e, a) in enumerate(zip(expected, actual)) for item in mismatches(e, a, f"{path}[{pair}]")]
    if isinstance(expected, bool) or expected is None or isinstance(actual, bool) or actual is None:
        return [] if expected is actual else [f"{path}: diharapkan {expected!r}, dapat {actual!r}"]
    left, right = _number(expected), _number(actual)
    if left is not None and right is not None:
        return [] if abs(left - right) <= TOLERANCE else [f"{path}: diharapkan {expected}, dapat {actual}"]
    return [] if expected == actual else [f"{path}: diharapkan {expected!r}, dapat {actual!r}"]


def assert_matches(expected, actual):
    problems = mismatches(expected, actual)
    assert not problems, "\n".join(problems[:20])
