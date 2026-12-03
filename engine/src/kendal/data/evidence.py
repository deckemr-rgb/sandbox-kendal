"""Evidence labels, reconciliation and candidate-source gaps."""

import re

from kendal.contract import decimal_text

from .snapshot import require_exportable, require_geography


# The project requirements supply the publisher leads and the two publication URLs.
_CANDIDATES = (
    ("BPS-KENDAL-PDRB", "BPS Kabupaten Kendal", "PDRB menurut pengeluaran dan indikator sosial",
     "https://kendalkab.bps.go.id/id/publication/2025/04/30/51e6031f75c7eade5e26bc32/"
     "produk-domestik-regional-bruto-kabupaten-kendal-menurut-pengeluaran-2020-2024.html",
     "Periksa seri, tahun dasar, revisi, izin pakai ulang, dan keterbandingan sosial."),
    ("BPS-JATENG-IRIO", "BPS Provinsi Jawa Tengah / BPS", "Tabel I-O regional dan IRIO 2016",
     "https://www.bps.go.id/id/publication/2021/12/29/3ea49c0d856eceaba836792d/"
     "tabelinterregional-input-output-indonesia-tahun-2016-tahun-anggaran-2021.html",
     "Periksa versi matriks, padanan sektor dan basis harga. Parameter Kendal perlu bukti lokal."),
    ("PEMKAB-FISKAL", "Pemerintah Kabupaten Kendal", "Realisasi fiskal dan penggunaan alternatif",
     None, "Identifikasi dokumen resmi, penerima arus fiskal, periode, dan izin pakai ulang."),
    ("KEMENHUB-OPERATOR", "Kementerian Perhubungan / operator", "Trafik, aset, tarif dan rute",
     None, "Minta seri menurut komoditas, unit ton atau TEU, asal/tujuan, kapasitas, dan izin akses."),
    ("BIG-BATAS", "Badan Informasi Geospasial", "Batas administrasi dan geometri",
     None, "Periksa edisi batas, kode, skala, tanggal, dan lisensi tiap layer."),
    ("BMKG-LINGKUNGAN", "BMKG / instansi lingkungan", "Bahaya pesisir dan kualitas lingkungan",
     None, "Verifikasi lokasi, datum, resolusi data, cakupan waktu, dan syarat pemakaian."),
    ("PENGELOLA-TEKNIS", "Pengelola proyek / instansi teknis", "Lingkup teknis dan batimetri LWS",
     None, "Butuh batimetri, posisi titik 2A, volume keruk masing-masing jalur, laju sedimentasi, "
     "dan dokumen izin pengerukan serta penempatan material."),
    ("PENGELOLA-INVESTASI", "Pengelola proyek / penyandang dana", "Biaya, jadwal dan pendanaan",
     None, "Butuh BOQ lokal, basis harga, OPEX, jadwal kontrak dan bukti komitmen pendanaan. "
     "Izin penggunaan dan distribusi harus dikonfirmasi."),
    ("SOSIAL-LOKAL", "Pemkab / penyelenggara survei", "Tenaga kerja, nelayan, akses dan UMKM",
     None, "Butuh data primer dan izin, termasuk ketentuan agregasi dan perlindungan sel kecil."),
)
_LABEL_ORDER = (
    "verified_observation", "unverified_observation", "derived",
    "draft_quote", "assumption", "synthetic",
)
_BASIS_FIELDS = ("variable_id", "geography_id", "period", "unit")
_CLAIM_FIELDS = frozenset((*_BASIS_FIELDS, "price_basis", "source_id", "value", "reason"))
_DECIMAL = re.compile(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?")
_YEAR_PERIOD = re.compile(r"([0-9]{4})(?:\s*[-–—]\s*([0-9]{4}))?")


def _covers_period(observed_period, claim_period):
    if observed_period == claim_period:
        return True
    observed = _YEAR_PERIOD.fullmatch(observed_period)
    claimed = _YEAR_PERIOD.fullmatch(claim_period)
    if not observed or not claimed:
        return False
    start, end = observed.groups()
    first, last = claimed.groups()
    return start <= first <= (last or first) <= (end or start)


def source_catalog():
    """Return metadata leads supplied by the specs, with explicit intake status."""
    return [
        {
            "candidate_id": candidate_id,
            "publisher": publisher,
            "title": title,
            "source_uri": uri,
            "status": "candidate",
            "verification_status": "unverified",
            "ingestion_status": "not_ingested",
            "license_status": "unconfirmed",
            "gap": gap,
        }
        for candidate_id, publisher, title, uri, gap in _CANDIDATES
    ]


def source_gaps():
    return [
        {
            "candidate_id": row["candidate_id"],
            "value": None,
            "status": "missing_input",
            "reason_codes": ["PRIMARY_EVIDENCE_NOT_INGESTED", "PERMISSION_UNCONFIRMED"],
            "reason": row["gap"],
        }
        for row in source_catalog()
    ]


def evidence_label(source):
    kind = source["evidence_class"]
    if kind == "observation":
        return "verified_observation" if source["verification_status"] == "verified" else "unverified_observation"
    return kind


def _claim_basis(claim):
    if not isinstance(claim, dict) or claim.keys() - _CLAIM_FIELDS:
        raise ValueError("Invalid claim fields")
    basis = {field: claim.get(field) for field in _BASIS_FIELDS}
    for field, value in basis.items():
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"Claim {field} is required")
    require_geography(basis["geography_id"])
    if "price_basis" in claim:
        price_basis = claim["price_basis"]
        if not isinstance(price_basis, str) or not price_basis.strip():
            raise ValueError("Claim price_basis is blank")
        basis["price_basis"] = price_basis
    elif basis["unit"].startswith("IDR"):
        raise ValueError("Claim price_basis is required for IDR")
    return basis


def reconcile_claims(snapshot, claims, *, selected_source_id=None, rationale=None):
    """Keep comparable claims and require an explicit, reasoned selection."""
    sources = {row["source_id"]: row for row in require_exportable(snapshot)}
    if not isinstance(claims, (list, tuple)) or not claims:
        raise ValueError("At least one claim is required")
    bases = [_claim_basis(claim) for claim in claims]
    basis = bases[0]
    if any(candidate != basis for candidate in bases[1:]):
        raise ValueError("Claims must be comparable by variable, geography, period, unit and price basis")

    linked = {}
    for claim in claims:
        source_id = claim.get("source_id")
        if not isinstance(source_id, str) or source_id not in sources or source_id in linked:
            raise ValueError("Claim source_id must be unique and present in the snapshot")
        source = sources[source_id]
        if source["geography_id"] != basis["geography_id"]:
            raise ValueError("Claim geography_id differs from SourceRecord")
        if not _covers_period(source["observed_period"], basis["period"]):
            raise ValueError("Claim period is outside SourceRecord observed_period")
        if (source["original_unit"] not in {basis["unit"], "campuran"}
                and not source.get("transformation")):
            raise ValueError("Claim unit differs from SourceRecord without documented transformation")
        if "value" not in claim:
            raise ValueError("Claim value field is required")
        value = claim["value"]
        if value is not None and (
            not isinstance(value, str) or len(value) > 80 or not _DECIMAL.fullmatch(value)
        ):
            raise ValueError("Claim value must be a decimal string or null")
        reason = claim.get("reason")
        if ("reason" in claim or value is None) and (not isinstance(reason, str) or not reason.strip()):
            raise ValueError("Claim reason must explain a missing value")
        linked[source_id] = {
            "source_id": source_id,
            "value": None if value is None else decimal_text(value),
            "reason": reason,
            "source_evidence_label": evidence_label(source),
            "source_verification_status": source["verification_status"],
            "verification_status": "synthetic" if source["evidence_class"] == "synthetic" else "unverified",
        }

    ordered = sorted(linked.values(), key=lambda row: (
        _LABEL_ORDER.index(row["source_evidence_label"]), row["source_id"],
    ))
    known_values = [row["value"] for row in ordered if row["value"] is not None]
    distinct = set(known_values)
    status, value, reasons = "missing_input", None, ["INPUT_MISSING"]
    if selected_source_id is not None:
        if not isinstance(selected_source_id, str) or selected_source_id not in linked:
            raise ValueError("Selected source_id is absent from the claims")
        if not isinstance(rationale, str) or not rationale.strip():
            raise ValueError("A selection requires a rationale")
        value = linked[selected_source_id]["value"]
        if value is None:
            raise ValueError("Selected claim has no value")
        status, reasons = "selected", []
        if len(distinct) > 1:
            status, reasons = "conflict_resolved", ["CONTRADICTION_RESOLVED"]
    elif rationale is not None:
        raise ValueError("Selection rationale requires a selected source_id")
    elif len(distinct) > 1:
        status, reasons = "conflict_unresolved", ["CONTRADICTION_UNRESOLVED"]
    elif known_values:
        status = "agreement" if len(known_values) > 1 else "single_value"
        value, reasons = known_values[0], []
    contributors = [linked[selected_source_id]] if selected_source_id is not None else ordered
    verification = None
    if value is not None:
        verification = "synthetic" if any(
            row["value"] == value and row["verification_status"] == "synthetic"
            for row in contributors
        ) else "unverified"
    return {
        **basis,
        "status": status,
        "verification_status": verification,
        "value": value,
        "reason_codes": reasons,
        "selected_source_id": selected_source_id,
        "rationale": rationale,
        "claims": ordered,
    }
