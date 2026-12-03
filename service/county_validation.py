"""Validation for the frozen County contract and its local reference data."""

from datetime import date
from decimal import Decimal, InvalidOperation
import math
import re
from urllib.parse import urlsplit

from jsonschema import Draft202012Validator

from kendal.contract import CONTRACTS, canonical_hash, decimal_text, read_json

from .compute import PARTIAL_STATUSES
from .store import ApiError

COUNTY = CONTRACTS / "county"
CONTRACT_VERSION = "v2"
REAL_BASE_YEAR = 2026
DEFAULT_MODEL_VERSION = "county.v1"
COUNTY_ID = "33.24"
SLUG = re.compile(r"[a-z0-9][a-z0-9.-]{0,63}")
SCENARIO_REF = re.compile(r"[a-z0-9][a-z0-9.-]{0,63}@([1-9][0-9]{0,18})")
DISTRICT_ID = re.compile(r"33\.24\.[0-9]{2}")
VILLAGE_ID = re.compile(r"33\.24\.[0-9]{2}\.[0-9]{4}")
RUN_ID = re.compile(r"county-[0-9a-f]{64}")
DECIMAL = re.compile(r"-?[0-9]+(?:\.[0-9]+)?")
SOURCE_FIELDS = ("source_id", "title", "evidence_class", "verification_status", "date", "license", "uri")
EXPORT_LICENSES = {"CC0-1.0", "CC-BY-4.0"}
BASIS = ("project_id", "sector", "village_id", "start_year", "end_year",
         "real_base_year", "currency", "price_mode")
COMPARISON_KEYS = {"scenario_ref", "annual", "spatial", "summary", "horizons", "policy",
                   "forecast", "reconciliation"}
ANNUAL_FIELDS = ("values", "baseline_values", "scenario_values")
AREA_FIELDS = ("county", "districts", "villages", "unallocated", "outside")
FINANCIAL_SUMMARY = {"fnpv", "firr", "funding_peak", "funding_gap", "funding_gap_year"}
HORIZON_YEARS = {5, 10, 20, 30}
HORIZON_FIELDS = ("years", "from_year", "through_year", "covered_years", "values")
POLICY_FIELDS = ("dimension", "status", "reason", "conditions", "responsible_party", "monitoring")
FORECAST_FIELDS = ("status", "method", "reason", "lower_multiplier", "upper_multiplier")
SENSITIVITY_FIELDS = ("factor", "label", "summary")
MEASURE_FIELDS = {"value", "status", "reason_codes", "source_ids"}
MEASURE_STATUSES = {"computed", "illustrative", "missing_input", "not_applicable"}


def exact_float(text):
    """Reject a JSON number that would silently round or underflow on storage."""
    value = float(text)
    try:
        if math.isfinite(value) and Decimal(str(value)) == Decimal(text):
            return value
    except InvalidOperation:
        pass
    raise ValueError("Number cannot round-trip")


def valid_ref(ref):
    match = SCENARIO_REF.fullmatch(ref)
    return bool(match and int(match[1]) <= 2**63 - 1)


def invalid_scenario(fields):
    return ApiError(422, "invalid_scenario", "Periksa isian skenario.", fields)


def invalid_run(fields):
    return ApiError(422, "invalid_run", "Periksa versi yang dibandingkan.", fields)


def unavailable_geography():
    return ApiError(503, "geography_unavailable", "Indeks wilayah Kendal belum tersedia atau tidak sah.",
                    {"village_id": "Diperlukan indeks wilayah Kabupaten Kendal."})


def _schema_errors(schema, name, document):
    validator = Draft202012Validator(dict(schema, **{"$ref": f"#/$defs/{name}"}))
    fields = {}
    for error in validator.iter_errors(document):
        path = ".".join(map(str, error.absolute_path))
        if error.validator == "required":
            fields.update({f"{path}.{key}" if path else key: "Isian wajib tersedia."
                           for key in error.validator_value if key not in error.instance})
        else:
            fields[path or "$"] = "Isian tidak sesuai kontrak Kabupaten Kendal."
        if len(fields) >= 50:
            break
    return fields


def validate_scenario(schema, document, *, seed=False):
    fields = _schema_errors(schema, "Scenario" if seed else "ScenarioDraft", document)
    if fields:
        raise invalid_scenario(fields)

    fields = {}
    for key in ("scenario_ref", "baseline_ref", "clone_from"):
        if document.get(key) is not None and not valid_ref(document[key]):
            fields[key] = "Gunakan ID dan versi skenario yang sah."
    # fullmatch also rejects an escaped trailing newline accepted by JSON Schema's $.
    for key, pattern in (("scenario_id", SLUG), ("project_id", SLUG), ("village_id", VILLAGE_ID)):
        if not pattern.fullmatch(document[key]):
            fields[key] = "Kode tidak sah."
    ids = document["source_ids"]
    for i, source_id in enumerate(ids[:64]):
        if not SLUG.fullmatch(source_id):
            fields[f"source_ids.{i}"] = "Kode sumber tidak sah."
    if len(ids) > 64:
        fields["source_ids"] = "Maksimal 64 sumber untuk satu skenario."
    if not document["label"].strip() or any(ord(char) < 32 for char in document["label"]):
        fields["label"] = "Isi nama skenario tanpa karakter kendali."
    first, last = document["start_year"], document["end_year"]
    if document["real_base_year"] != REAL_BASE_YEAR:
        fields["real_base_year"] = "Gunakan harga riil IDR 2026."
    if not first <= document["operation_year"] <= last:
        fields["operation_year"] = "Tahun operasi harus berada dalam kalender skenario."
    baseline = document["kind"] == "baseline"
    if (document["baseline_ref"] is None) != baseline:
        fields["baseline_ref"] = "Pembanding kosong untuk baseline dan wajib diisi untuk opsi."
    inputs = document["inputs"]
    funding_year = inputs["funding_year"]
    if funding_year is None and inputs["committed_idr"] is not None:
        fields["inputs.funding_year"] = "Tentukan tahun dana terikat."
    alternative_start = inputs.get("public_alternative_start_year")
    alternative_end = inputs.get("public_alternative_end_year")
    if alternative_start is not None or alternative_end is not None:
        if alternative_start is None or not first <= alternative_start <= last:
            fields["inputs.public_alternative_start_year"] = "Isi awal manfaat dalam kalender skenario."
        if alternative_end is None or not (alternative_start or first) <= alternative_end <= last:
            fields["inputs.public_alternative_end_year"] = "Isi akhir manfaat dalam kalender dan sesudah awal manfaat."
    if seed and document["scenario_ref"] != f'{document["scenario_id"]}@{int(document["version"])}':
        fields["scenario_ref"] = "ID versi harus sesuai dengan ID dan versi skenario."
    if fields:
        raise invalid_scenario(fields)

    for key, evidence in document.get("input_evidence", {}).items():
        path = f"input_evidence.{key}"
        if evidence["source_id"] not in ids:
            fields[f"{path}.source_id"] = "Pilih salah satu sumber skenario yang terdaftar."
        if inputs.get(key) is None:
            fields[path] = "Tautkan sumber pada isian angka yang tersedia."
        elif "value" in evidence and evidence["value"] != inputs[key]:
            fields[path] = "Konfirmasi ulang sumber karena angka sudah berubah."
        try:
            date.fromisoformat(evidence["date"])
        except ValueError:
            fields[f"{path}.date"] = "Isi tanggal bukti yang sah."
    if fields:
        raise invalid_scenario(fields)

    # Normalize equivalent integral JSON numbers while preserving null and zero.
    normalized_inputs = {
        key: int(value) if type(value) is float and value.is_integer() else value
        for key, value in inputs.items()
    }
    normalized = {key: int(value) if type(value) is float else value for key, value in document.items()}
    if "input_evidence" in normalized:
        normalized["input_evidence"] = {
            key: dict(evidence, value=normalized_inputs[key]) for key, evidence in normalized["input_evidence"].items()
        }
    return dict(normalized, inputs=normalized_inputs, source_ids=sorted(ids))


def validate_run(schema, request):
    fields = _schema_errors(schema, "RunRequest", request)
    if fields:
        raise invalid_run(fields)
    baseline = request["baseline_ref"]
    if not valid_ref(baseline):
        fields["baseline_ref"] = "Gunakan ID dan versi skenario yang sah."
    for i, ref in enumerate(request["scenario_refs"]):
        if not valid_ref(ref) or ref == baseline:
            fields[f"scenario_refs.{i}"] = "Gunakan versi alternatif selain baseline."
    if fields:
        raise invalid_run(fields)


def basis_errors(baseline, alternative):
    return {key: "Isian harus sepadan dengan baseline." for key in BASIS if baseline[key] != alternative[key]}


def exportable_source(source):
    """Allow attributed records and the declared input method for local proposals."""
    access = source.get("access", "public")
    if access not in {"public", "synthetic"} or source.get("evidence_class") == "restricted":
        return False
    try:
        if not all(isinstance(source.get(key), str) and 0 < len(source[key]) <= 512
                   and source[key].strip() == source[key] and not any(ord(c) < 32 for c in source[key])
                   for key in SOURCE_FIELDS):
            return False
        if date.fromisoformat(source["date"]).isoformat() != source["date"]:
            return False
        uri = source["uri"]
        if source["source_id"] == "county-submitted-assumptions-v1":
            return (uri == "sandbox:county/submitted-assumptions" and
                    source["license"] == "LicenseRef-LocalSimulation" and
                    source["evidence_class"] == "simulation_input" and
                    source["verification_status"] == "unverified")
        if source["license"] not in EXPORT_LICENSES:
            return False
        if re.fullmatch(r"fixture:contracts/county/(?:fixtures/)?[a-z0-9_-]+\.json", uri):
            return source["evidence_class"] == source["verification_status"] == "synthetic"
        parsed = urlsplit(uri)
        return bool(parsed.scheme in {"https", "http"} and parsed.hostname and not parsed.username
                    and not parsed.password and not parsed.query and not parsed.fragment and "\\" not in uri)
    except ValueError:
        return False


def require_exportable_sources(source_ids, sources):
    if not source_ids or any(not exportable_source(sources.get(source_id, {})) for source_id in source_ids):
        raise ApiError(403, "evidence_export_blocked", "Izin ekspor bukti belum tersedia.")
    return [{key: sources[source_id][key] for key in SOURCE_FIELDS} for source_id in source_ids]


def geography_snapshot(injected):
    """Load the canonical C snapshot only, or an explicitly injected test subset."""
    runtime = injected is ...
    try:
        geography = read_json(COUNTY / "geography-index.json") if runtime else injected
        if not isinstance(geography, dict):
            return None
        districts = _geographies(geography["kecamatan"], DISTRICT_ID)
        villages = _geographies(geography["desa"], VILLAGE_ID)
        parents = set()
        for village in geography["desa"]:
            parent = village["districtId"]
            if (parent not in districts or parent != village["id"].rsplit(".", 1)[0] or
                    village["kind"] not in ("Desa", "Kelurahan")):
                return None
            parents.add(parent)
        if parents != districts or (runtime and (len(districts), len(villages)) != (20, 286)):
            return None
        source = geography.get("source", {})
        if not isinstance(source, dict):
            return None
        digest = canonical_hash(geography)
        version = (geography.get("geography_version") or geography.get("version") or
                   source.get("version") or f"kendal-{digest[:16]}")
        if not isinstance(version, str) or not 0 < len(version) <= 120 or not version.isprintable():
            return None
        return geography, version, digest, districts, villages
    except (OSError, KeyError, TypeError, ValueError, OverflowError):
        return None


def _geographies(rows, pattern):
    if not isinstance(rows, list) or not rows:
        raise ValueError("Empty geography")
    ids = set()
    for row in rows:
        code = row["id"]
        name = row["nama"]
        if not pattern.fullmatch(code) or code in ids or not isinstance(name, str) or not name.strip():
            raise ValueError("Invalid geography")
        ids.add(code)
        for key, bound in (("centroidLat", 90), ("centroidLon", 180)):
            value = row[key]
            if type(value) not in (int, float) or not -bound <= value <= bound:
                raise ValueError("Invalid geography coordinates")
    return ids


def measure_maps(comparison):
    """Visit every contracted measure container, including sensitivity summaries."""
    yield comparison["summary"]
    for row in comparison["annual"]:
        for field in ANNUAL_FIELDS:
            yield row[field]
    for areas in comparison["spatial"].values():
        for field in ("county", "unallocated", "outside"):
            yield areas[field]
        for field in ("districts", "villages"):
            yield from areas[field].values()
    for row in comparison["horizons"]:
        yield row["values"]
    for row in comparison["reconciliation"].get("sensitivity", []):
        yield row["summary"]


def validate_result(comparisons, pinned):
    # Do not rewrite the engine's precision, order, or evidence before hashing.
    try:
        if not isinstance(comparisons, list) or [row["scenario_ref"] for row in comparisons] != [
            row["scenario_ref"] for row in pinned["scenarios"][1:]
        ]:
            raise ValueError("Comparison identities differ")
        metrics = pinned["metrics"]
        sources = set(pinned["source_ids"])
        districts = {row["id"] for row in pinned["geography"]["kecamatan"]}
        villages = {row["id"] for row in pinned["geography"]["desa"]}
        first, last = (pinned["scenarios"][0][key] for key in ("start_year", "end_year"))
        partial = False
        for row, option in zip(comparisons, pinned["scenarios"][1:], strict=True):
            if set(row) != COMPARISON_KEYS or not isinstance(row["annual"], list) or not isinstance(
                row["spatial"], dict
            ) or not isinstance(row["policy"], list) or not isinstance(row["horizons"], list) or not isinstance(
                row["forecast"], dict
            ) or not isinstance(row["reconciliation"], dict):
                raise ValueError("Invalid comparison shape")
            _validate_horizons(row["horizons"], option)
            if not isinstance(row["summary"], dict) or not FINANCIAL_SUMMARY <= row["summary"].keys():
                raise ValueError("Incomplete financial summary")
            _require_rows(row["policy"], POLICY_FIELDS)
            _require_rows([row["forecast"]], FORECAST_FIELDS)
            _require_rows(row["reconciliation"].get("sensitivity", []), SENSITIVITY_FIELDS)
            years = [point["year"] for point in row["annual"]]
            if any(type(year) is not int for year in years) or years != list(range(first, last + 1)):
                raise ValueError("Invalid annual calendar")
            if row["spatial"].keys() != {str(year) for year in years}:
                raise ValueError("Invalid spatial calendar")
            for areas in row["spatial"].values():
                if set(areas) != set(AREA_FIELDS) or (areas["districts"].keys() - districts or
                                                     areas["villages"].keys() - villages):
                    raise ValueError("Invalid spatial geography")
            for measures in measure_maps(row):
                if not isinstance(measures, dict):
                    raise ValueError("Invalid measure map")
                for metric_id, measure in measures.items():
                    if metric_id not in metrics or not _valid_measure(measure, sources):
                        raise ValueError("Invalid measure")
                    partial |= measure["status"] in PARTIAL_STATUSES
            partial |= any(policy["status"] in PARTIAL_STATUSES for policy in row["policy"])
            partial |= row["forecast"]["status"] in PARTIAL_STATUSES
        # Check all other data (e.g. forecast diagnostics) for finite, UTF-8 JSON.
        digest = canonical_hash(comparisons)
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError, RecursionError):
        raise ApiError(502, "invalid_engine_result", "Hasil model tidak sesuai kontrak Kabupaten Kendal.") from None
    return digest, "partial" if partial else "succeeded"


def _require_rows(rows, fields):
    required = set(fields)
    if not isinstance(rows, list) or any(not isinstance(row, dict) or not required <= row.keys() for row in rows):
        raise ValueError("Invalid result rows")


def _validate_horizons(horizons, option):
    _require_rows(horizons, HORIZON_FIELDS)
    if len(horizons) != len(HORIZON_YEARS) or {row["years"] for row in horizons} != HORIZON_YEARS:
        raise ValueError("Incomplete operation horizons")
    start = option["operation_year"]
    life = option["life_years"]
    for row in horizons:
        end = min(option["end_year"], start + life - 1, start + row["years"] - 1)
        if (row["from_year"], row["through_year"], row["covered_years"]) != (start, end, end - start + 1):
            raise ValueError("Operation horizon differs from the option calendar")


def _valid_measure(measure, sources):
    if not isinstance(measure, dict) or not {"value", "status", "reason_codes"} <= measure.keys() <= MEASURE_FIELDS:
        return False
    value, status, reasons = (measure[key] for key in ("value", "status", "reason_codes"))
    lineage = measure.get("source_ids", [])
    if (status not in MEASURE_STATUSES or not isinstance(reasons, list) or
            any(not isinstance(reason, str) or not 0 < len(reason) <= 120 for reason in reasons) or
            not isinstance(lineage, list) or any(source not in sources for source in lineage)):
        return False
    if status in ("missing_input", "not_applicable"):
        return value is None and bool(reasons)
    if not isinstance(value, str) or len(value) > 100 or not DECIMAL.fullmatch(value):
        return False
    decimal_text(value)  # Share the finite Decimal check with v1.
    return True
