"""Validasi permintaan API v4 terhadap skema beku, peran sesi lokal, pemindai data pribadi dan ambang sel kecil."""

from hashlib import sha256
import json
import re

from kendal.contract import canonical_json
from kendal import contract_v4

from .store import ApiError

ROLES = ("warga", "perencana", "verifikator", "wali_data", "penelaah", "fasilitator", "petugas_perumahan", "analis")
ROLE_HEADER = "x-sandbox-role"
HOUSING_ROLES = frozenset({"fasilitator", "petugas_perumahan", "verifikator"})
SHEET_ROLES = frozenset({"perencana", "analis", "penelaah", "wali_data", "fasilitator"})
REVIEW_ROLES = frozenset({"penelaah", "wali_data"})
CORRECTION_ROLES = frozenset({"fasilitator"})
WRITE_ROLES = frozenset({"perencana", "analis", "verifikator", "wali_data", "penelaah", "fasilitator"})
PUBLIC_ROLES = frozenset({"warga"})
AFFECTED_COUNTS = ("households", "tenants", "owners", "businesses", "local_services", "livelihood_networks")

PERSONAL = (
    ("nik", re.compile(r"(?<!\d)\d{16}(?!\d)")),
    ("telepon", re.compile(r"(?<!\d)(?:\+62|62|0)8\d{8,12}(?!\d)")),
    ("email", re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")),
)


def role_of(request):
    """Peran dari header X-Sandbox-Role (label sesi lokal MVP, bukan kontrol akses). Kosong berarti warga."""
    value = (request.headers.get(ROLE_HEADER) or "warga").strip().lower()
    if value not in ROLES:
        raise ApiError(422, "invalid_input", "Isian tidak sah.", {"X-Sandbox-Role": "peran tidak dikenal"})
    return value


def require_role(request, allowed, what):
    role = role_of(request)
    if role not in allowed:
        raise ApiError(403, "forbidden_role", f"Peran tidak berwenang untuk {what}.")
    return role


def validate(name, value, *, label=None):
    """422 invalid_input dengan nama field bila tidak sesuai skema API v4."""
    if not isinstance(value, dict) and name not in ("ToleranceSet",):
        raise ApiError(422, "invalid_input", "Isian tidak sah.", {label or "$": "objek JSON diperlukan"})
    errors = contract_v4.schema_errors(name, value, api=True)
    if errors:
        fields = {(path if path != "$" else (label or "$")): str(message)[:240] for path, message in errors.items()}
        raise ApiError(422, "invalid_input", "Isian tidak sah.", dict(sorted(fields.items())[:20]))
    return value


def _digits_joined(text):
    """Gabungkan digit yang dipisah spasi, titik atau strip supaya NIK/telepon berformat tetap terdeteksi."""
    previous = None
    while previous != text:
        previous, text = text, re.sub(r"(?<=\d)[\s.\-]+(?=\d)", "", text)
    return text


def scan_personal(text, field):
    """Tolak teks bebas yang memuat NIK 16 digit, telepon atau email (pola; email tersamar seperti "a at b dot
    com" dan nama orang tidak terdeteksi: batas pemindai, lihat docs/service/kendal-v2.md)."""
    for candidate in (text, _digits_joined(text)):
        for kind, pattern in PERSONAL:
            if pattern.search(candidate):
                raise ApiError(422, "invalid_input", "Isian tidak sah.", {field: f"memuat data pribadi ({kind})"})


def request_hash(value):
    return sha256(canonical_json(value).encode("utf-8")).hexdigest()


def slug(prefix, digest):
    return f"{prefix}-{digest[:20]}"


def small_cell_threshold():
    return int(contract_v4.default("small_cell_threshold_households"))


def _count(value):
    """Nilai hitungan bulat dari int, float bulat (4.0) atau string angka ("3"); selain itu None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value) if value.is_integer() else None
    if isinstance(value, str) and re.fullmatch(r"\d{1,12}(\.0+)?", value.strip()):
        return int(value.strip().split(".")[0])
    return None


def suppress_small(value, threshold=None):
    """Tekan sel kecil (0 < n < ambang) pada agregat dampak untuk ekspor umum. Mengembalikan salinan.

    Berlaku untuk int, float bulat dan string angka pada kunci agregat. Penekanan komplementer: bila total
    (`total_households`/`total`) diketahui dan tepat satu sel kategori tertekan sehingga dapat dihitung ulang
    dari total dikurangi sel lain, sel terkecil berikutnya ikut ditekan.
    """
    threshold = small_cell_threshold() if threshold is None else threshold
    if isinstance(value, list):
        return [suppress_small(item, threshold) for item in value]
    if not isinstance(value, dict):
        return value
    out, suppressed = {}, []
    for key, item in value.items():
        n = _count(item) if key in AFFECTED_COUNTS else None
        if n is not None and 0 < n < threshold:
            out[key] = None
            suppressed.append(key)
        else:
            out[key] = suppress_small(item, threshold)
    total = next((value[k] for k in ("total_households", "total") if _count(value.get(k)) is not None), None)
    if len(suppressed) == 1 and total is not None:
        rest = [(k, _count(value[k])) for k in AFFECTED_COUNTS
                if k in value and k not in suppressed and _count(value[k]) is not None and out[k] is not None]
        if rest:
            second = min(rest, key=lambda kv: (kv[1], kv[0]))[0]
            out[second] = None
            suppressed.append(second)
    if suppressed:
        out["suppressed_cells"] = sorted(suppressed)
        out["suppression_threshold"] = threshold
    return out


_COUNT_TEXT = re.compile(r"(terdampak pada [^:]+: )(\d+)(?= \(agregat)")


def suppress_text(text, threshold=None):
    """Samarkan hitungan kecil pada kalimat agregat ("... terdampak pada alt-x: 3 (agregat per ...)")."""
    threshold = small_cell_threshold() if threshold is None else threshold
    return _COUNT_TEXT.sub(lambda m: m.group(1) + ("<disamarkan>" if 0 < int(m.group(2)) < threshold
                                                   else m.group(2)), text)


def suppress_public(value, threshold=None):
    """suppress_small ditambah penyamaran hitungan pada string agregat, rekursif."""
    threshold = small_cell_threshold() if threshold is None else threshold
    value = suppress_small(value, threshold)

    def walk(item):
        if isinstance(item, str):
            return suppress_text(item, threshold)
        if isinstance(item, list):
            return [walk(x) for x in item]
        if isinstance(item, dict):
            return {k: walk(v) for k, v in item.items()}
        return item
    return walk(value)


def pretty(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2)
