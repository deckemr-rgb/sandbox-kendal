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


def scan_personal(text, field):
    """Tolak teks bebas yang memuat NIK 16 digit, telepon atau email."""
    for kind, pattern in PERSONAL:
        if pattern.search(text):
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {field: f"memuat data pribadi ({kind})"})


def request_hash(value):
    return sha256(canonical_json(value).encode("utf-8")).hexdigest()


def slug(prefix, digest):
    return f"{prefix}-{digest[:20]}"


def small_cell_threshold():
    return int(contract_v4.default("small_cell_threshold_households"))


def suppress_small(value, threshold=None):
    """Tekan sel kecil (0 < n < ambang) pada agregat dampak untuk ekspor umum. Mengembalikan salinan."""
    threshold = small_cell_threshold() if threshold is None else threshold
    if isinstance(value, list):
        return [suppress_small(item, threshold) for item in value]
    if not isinstance(value, dict):
        return value
    out = {}
    suppressed = []
    for key, item in value.items():
        if (key in AFFECTED_COUNTS and isinstance(item, int) and not isinstance(item, bool)
                and 0 < item < threshold):
            out[key] = None
            suppressed.append(key)
        else:
            out[key] = suppress_small(item, threshold)
    if suppressed:
        out["suppressed_cells"] = sorted(suppressed)
        out["suppression_threshold"] = threshold
    return out


def pretty(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2)
