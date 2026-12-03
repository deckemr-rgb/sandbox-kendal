"""Read the BPS/Pelindo public Tanjung Emas appendix from a local text extract."""

from hashlib import sha256
from pathlib import Path
import re


TANJUNG_EMAS_CARGO_SCOPE = {
    "geography_id": "33.74", "facility_id": "tanjung-emas", "measure_id": "domestic_international_cargo",
}
EDITIONS = {
    2024: ("2025-12-01", 22, "https://www.bps.go.id/id/publication/2025/12/01/"
                             "fdc6de7c2b34aa9b109edcad/statistik-transportasi-laut-2024.html"),
    2025: ("2026-11-27", 22, "https://www.bps.go.id/id/publication/2026/11/27/"
                             "027c369292929b0db2cf9185/statistik-transportasi-laut-2025.html"),
}
_NUMBER = r"([0-9]{1,3}(?:\.[0-9]{3})+|[0-9]+)"
_TOTAL = re.compile(r"^[ \t]*Tanjung[ \t]+Emas" + (r"[ \t]+" + _NUMBER) * 4 + r"[ \t]*\r?$", re.MULTILINE)


def load_bps_tanjung_emas(path, *, edition_year, expected_sha256=None):
    """Return one public tonnage observation and its edition/extract provenance."""
    if type(edition_year) is not int or edition_year not in EDITIONS:
        raise ValueError("BPS_EDITION_UNSUPPORTED")
    released, appendix, uri = EDITIONS[edition_year]
    raw = Path(path).read_bytes()
    digest = sha256(raw).hexdigest()
    if expected_sha256 is not None and expected_sha256.lower() != digest:
        raise ValueError("BPS_EXTRACT_HASH_MISMATCH")
    matches = _TOTAL.findall(raw.decode("utf-8-sig"))
    if len(matches) != 1:
        raise ValueError("BPS_FACILITY_TOTAL_NOT_UNIQUE")
    target = sum(int(value.replace(".", "")) for value in matches[0])
    source_id = f"bps-stl-{edition_year}-te"
    return {
        "record": {"year": edition_year, "target": target, "unit": "ton", "evidence_class": "primary",
                   "source_id": source_id, "release_date": released, **TANJUNG_EMAS_CARGO_SCOPE},
        "source": {"source_id": source_id, "publisher": "BPS", "underlying_reporter": "PT Pelindo (Persero)",
                   "title": f"Statistik Transportasi Laut {edition_year}", "uri": uri,
                   "locator": f"Lampiran {appendix}, Tanjung Emas, total ton bongkar/muat domestik/internasional",
                   "released_at": released, "observed_year": edition_year, "access": "public",
                   "extract_sha256": digest},
    }
