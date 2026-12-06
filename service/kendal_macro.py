"""PDRB Kabupaten Kendal and direct project employment scenarios with pinned evidence."""

from functools import lru_cache
from math import fsum
from statistics import median
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from kendal.activity import port_schedule
from kendal.contract import CONTRACTS, canonical_hash, read_json
from kendal.finance import run_project_finance
from .kendal_macro_spatial import allocate_impact, validate_distribution
from .kendal_macro_indirect import calculate_indirect, validate_indirect_distribution
from .port_calibration import PORT_CALIBRATION_ID, port_calibration
from .port_evidence import summary as evidence_summary
from .port_evidence_impact import apply_port_evidence

from .kendal_model import port_package, project_cost
from .store import ApiError

MODEL_VERSION = "kendal.macro.direct.v1"
SIMULATOR_MODEL_VERSION = "kendal.macro.direct.micro.v1"
EXAMPLE_ID = "pelabuhan-kendal"
FIRST_YEAR = 2026
LAST_YEAR = 2070
GROWTH_METHOD = (
    "Pertahankan komposisi 17 lapangan usaha ADHK 2010 Kendal pada 2025. "
    "Majemukkan laju tahunan rendah, dasar, atau tinggi dari nilai minimum, median, "
    "atau maksimum laju historis Kendal 2022–2025. Rentang ini merupakan skenario simulasi."
)
OPERATION_SECTOR = {"pelabuhan": "H", "sekolah": "P", "puskesmas": "Q", "pasar": "G",
                    "kantor-publik": "O"}
BASE_CAPABILITIES = {
    "supplier": {"status": "unavailable", "reason": "Regionalisasi IRIO 2016 dan FTE pemasok Kendal belum terverifikasi."},
    "induced": {"status": "unavailable", "reason": "Data pengeluaran rumah tangga dan model induced belum teruji."},
    "local_hires": {"status": "unavailable", "reason": "Kediaman dan rekrutmen pekerja membutuhkan data proyek."},
    "village_allocation": {"status": "unallocated", "reason": "Koordinat tapak tidak mengalokasikan manfaat ekonomi ke desa."},
    "price_conversion": {"status": "input_required", "reason": "Masukkan nilai dalam rupiah ADHK 2010; tidak ada konversi dari IHK."},
}
BASE_LIMITATIONS = [
    "Proyeksi baseline adalah skenario dari riwayat BPS. Angka 2025 berstatus sangat sementara.",
    "Dampak yang terhitung mencakup perubahan nilai tambah langsung dan pengurangan sesuai asumsi yang diisi.",
    "Jalur tanpa proyek diasumsikan sudah mencakup kegiatan eksisting dan alternatif anggaran yang diisi pengusul.",
    "Efek pemasok, induced, jumlah pekerja unik, rekrutmen penduduk lokal, dan alokasi per desa belum dapat diestimasi.",
]

Year = Annotated[int, Field(ge=FIRST_YEAR, le=LAST_YEAR)]
Money = Annotated[float, Field(ge=0, le=1_000_000, allow_inf_nan=False)]
Work = Annotated[float, Field(ge=0, le=1_000_000, allow_inf_nan=False)]
Fraction = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Identifier = Annotated[str, Field(min_length=1, max_length=96, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:/-]*$")]
ProposalRef = Annotated[str, Field(max_length=107, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}(?:@[1-9][0-9]{0,9})?$")]
ProjectType = Annotated[str, Field(min_length=1, max_length=48, pattern=r"^[a-z][a-z0-9-]*$")]
Version = Annotated[int, Field(ge=1, le=2**31 - 1)] | Identifier
Digest = Annotated[str, Field(pattern=r"^(?:sha256:)?[0-9a-fA-F]{64}$")]
Text = Annotated[str, Field(min_length=1, max_length=120, pattern=r"^[^\x00-\x1f\x7f]+$")]
Sector = Literal["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "MN", "O", "P", "Q", "RSTU"]
Quantity = Annotated[float, Field(ge=0, le=1_000_000_000, allow_inf_nan=False)]


class StrictInput(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class Placement(StrictInput):
    template_id: Identifier | None = None
    template_version: Version | None = None
    template_hash: Digest | None = None
    asset_hash: Digest | None = None
    latitude: Annotated[float, Field(ge=-90, le=90)] | None = None
    longitude: Annotated[float, Field(ge=-180, le=180)] | None = None
    area_m2: Annotated[float, Field(gt=0, le=100_000_000)] | None = None
    village_name: Text | None = None
    village_id: Identifier | None = None
    geography_version: Identifier | None = None
    placement_id: Identifier | None = None
    proposal_ref: ProposalRef | None = None
    phase: Identifier | Literal[1, 2, 3] | None = None
    start_year: Annotated[int, Field(ge=2026, le=2100)] | None = None
    length_m: Annotated[float, Field(gt=0, le=10_000)] | None = None
    width_m: Annotated[float, Field(gt=0, le=10_000)] | None = None
    height_m: Annotated[float, Field(gt=0, le=10_000)] | None = None
    rotation_deg: Annotated[float, Field(ge=0, lt=360)] | None = None


class Activity(StrictInput):
    year: Year
    spend_real_idr_billion: Money
    local_share: Fraction | None = None
    value_added_share: Fraction | None = None
    evidence_note: Text | None = None


class Construction(Activity):
    direct_fte_years: Work | None = None


class Operation(Activity):
    direct_fte: Work | None = None


class Counterfactual(StrictInput):
    year: Year
    displaced_pdrb_real_idr_billion: Money = 0
    alternative_pdrb_real_idr_billion: Money = 0
    displaced_operation_fte: Work = 0
    alternative_operation_fte: Work = 0
    alternative_construction_fte_years: Work = 0


class MicroActivity(StrictInput):
    volume_units: Quantity
    unit_price_real_idr: Quantity
    user_unit_price_real_idr: Quantity | None = None
    inputs_real_idr_billion: Money
    wages_real_idr_billion: Money
    local_input_share: Fraction | None = None
    direct_fte: Work | None = None


class MicroComparison(StrictInput):
    year: Year
    unit: Text
    evidence_note: Text | None = None
    without: MicroActivity
    with_scenario: MicroActivity


class VillageWeight(StrictInput):
    id: Identifier
    weight: Annotated[float, Field(gt=0, le=1, allow_inf_nan=False)]


class RegionalDistribution(StrictInput):
    method: Literal["footprint", "point", "countywide", "unlocated"]
    villages: Annotated[list[VillageWeight], Field(max_length=64)]


class IndirectWeight(StrictInput):
    id: Identifier
    supplier_share: Fraction
    household_share: Fraction


class IndirectScenario(StrictInput):
    sme_share: Fraction
    supplier_va_share: Fraction
    supplier_wage_share: Fraction
    project_wage_share: Fraction
    household_local_spend_share: Fraction
    distribution: Annotated[list[IndirectWeight], Field(max_length=286)]
    evidence_note: Text | None = None


ImportedId = Annotated[str, Field(pattern=r"^port-evidence-[0-9a-f]{64}$")]


class PortEvidenceReferences(StrictInput):
    suppliers: ImportedId | None = None
    sme: ImportedId | None = None
    payroll: ImportedId | None = None


class MacroInput(StrictInput):
    example_id: Literal["pelabuhan-kendal"] | None = None
    project_type: ProjectType | None = None
    growth_scenario: Literal["low", "base", "high"] = "base"
    price_base_year: Literal[2010] = 2010
    end_year: Year | None = None
    construction: Annotated[list[Construction], Field(max_length=45)] = Field(default_factory=list)
    operation: Annotated[list[Operation], Field(max_length=45)] = Field(default_factory=list)
    counterfactual: Annotated[list[Counterfactual], Field(max_length=45)] = Field(default_factory=list)
    counterfactual_mode: Literal["require_explicit"] | None = None
    context: Placement | None = None
    scenario_kind: Literal["project", "policy"] | None = None
    scenario_name: Text | None = None
    sector_id: Sector | None = None
    micro: MicroComparison | None = None
    spatial: RegionalDistribution | None = None
    indirect: IndirectScenario | None = None
    calibration_profile: Literal[PORT_CALIBRATION_ID] | None = None
    port_evidence: PortEvidenceReferences | None = None


def parse_input(value):
    try:
        request = MacroInput.model_validate(value)
    except ValidationError as error:
        fields = {".".join(map(str, item["loc"])) or "$": "Isian tidak sesuai kontrak simulasi."
                  for item in error.errors(include_input=False, include_context=False, include_url=False)[:40]}
        raise ApiError(422, "invalid_macro_input", "Periksa isian simulasi ekonomi.", fields) from None
    if request.example_id and (request.project_type or request.construction or request.operation or request.counterfactual
                               or request.scenario_kind or request.scenario_name or request.sector_id or request.micro
                               or request.indirect or request.counterfactual_mode):
        raise ApiError(422, "example_input_conflict", "Pilih contoh aktif atau isi asumsi proyek sendiri.")
    if not request.example_id and request.project_type is None:
        raise ApiError(422, "missing_macro_project_type", "Isi jenis proyek untuk simulasi usulan.")
    for field in ("construction", "operation", "counterfactual"):
        years = [row.year for row in getattr(request, field)]
        if len(set(years)) != len(years) or any(request.end_year is not None and yr > request.end_year for yr in years):
            raise ApiError(422, "invalid_macro_calendar", "Gunakan satu baris per tahun untuk setiap kegiatan.",
                           {field: "Tahun ganda atau di luar horizon simulasi."})
    if request.context and ((request.context.latitude is None) != (request.context.longitude is None)):
        raise ApiError(422, "invalid_macro_context", "Isi lintang dan bujur secara berpasangan.")
    if request.spatial:
        validate_distribution(request.spatial.method, request.spatial.villages,
                              request.context is not None and request.context.latitude is not None)
    if request.indirect:
        validate_indirect_distribution(request.indirect.distribution)
    if request.calibration_profile and (request.project_type != "pelabuhan" or not request.indirect or request.scenario_kind == "policy"):
        raise ApiError(422, "invalid_port_calibration", "Profil BPS ini digunakan pada skenario dampak tidak langsung Pelabuhan Kendal.")
    if request.port_evidence and (not (request.example_id or request.project_type == "pelabuhan") or request.scenario_kind == "policy"
                                  or not (request.port_evidence.suppliers or request.port_evidence.payroll)):
        raise ApiError(422, "invalid_port_evidence_scope", "Gunakan berkas transaksi atau upah pada skenario proyek Pelabuhan Kendal. Register UMKM melengkapi transaksi.")
    if request.micro:
        if request.end_year is not None and request.micro.year > request.end_year:
            raise ApiError(422, "invalid_macro_calendar", "Tahun dampak mikro berada di luar horizon simulasi.")
        if any(row.year == request.micro.year for row in request.operation):
            raise ApiError(422, "macro_operation_overlap", "Pilih satu metode operasi untuk tahun yang sama.")
    result = request.model_dump(exclude_none=True)
    if request.counterfactual_mode == "require_explicit":
        result["counterfactual"] = [row.model_dump(exclude_unset=True) for row in request.counterfactual]
    for key in ("construction", "operation", "counterfactual"):
        result[key].sort(key=lambda row: row["year"])
    if request.spatial:
        result["spatial"]["villages"].sort(key=lambda row: row["id"])
    if request.indirect:
        result["indirect"]["distribution"].sort(key=lambda row: row["id"])
    return result


def _growth(level, previous):
    return None if previous is None or previous <= 0 or level is None else 100 * (level / previous - 1)


@lru_cache(maxsize=1)
def official_snapshot():
    dataset = read_json(CONTRACTS / "kendal" / "macro-2026-11-30.json")
    cutoff = dataset["cutoff"][:10]
    for source in dataset["sources"]:
        dates = [source[key] for key in ("released_at", "revision_at") if source[key]]
        if dates and max(dates) > cutoff:
            source["status"] = "after_cutoff"
        elif not dates:
            source["status"] = "unavailable"
    eligible = {s["id"] for s in dataset["sources"] if s["status"] in {"available", "context"}}
    if any(dataset[key]["source_id"] not in eligible for key in ("baseline", "employment")):
        raise ApiError(503, "macro_snapshot_unavailable", "Sumber baseline resmi belum tersedia pada cutoff.")
    dataset["indicators"] = [row for row in dataset["indicators"] if row["source_id"] in eligible]
    baseline = dataset["baseline"]
    levels = [row["pdrb_real_idr_billion"] for row in baseline["history"]]
    rates = [_growth(current, previous) for previous, current in zip(levels[:-1], levels[1:], strict=True)]
    baseline["growth_rate_pct"] = {key: round(value, 6)
                                   for key, value in zip(("low", "base", "high"), (min(rates), median(rates), max(rates)))}
    baseline["method"] = GROWTH_METHOD
    dataset["employment_benchmark"] = _employment_benchmark(dataset["employment"], baseline)
    dataset["capabilities"] = BASE_CAPABILITIES
    digest = canonical_hash(dataset)
    return dataset | {"snapshot_id": "kendal-macro-" + digest, "manifest_hash": digest}


@lru_cache(maxsize=1)
def port_example():
    # This snapshot of the verified public calendar also works without a local FS mount.
    schedule = {"phase_id": "PH1", "construction_start_year": 2027, "operation_year": 2029}
    capacity = 750_000
    digest = "fea4009d021c98b08bfb987b51c065b089a7a008a04d83bf97d4892168b964f6"
    package_id = "kendal-fs-17f3ed577b60857368be3ff03bff51698962c51e8178360ee9c024ff0e057249"
    model_as_of = "2026-12-01"
    approved_at = "2026-12-03"
    try:
        costs = project_cost()
        package = port_package()
    except (OSError, ValueError, KeyError):
        pass
    else:
        schedule = port_schedule(package, -12, "base", 1)[0]
        capacity = package["timing"]["t1_max_tonnes_year"]
        digest = costs.file_hashes["atlas_technical"]
        package_id = costs.package_id
        metadata = costs.public_metadata()
        model_as_of = metadata["as_of_model"]
        approved_at = metadata["effective_at"]
    return {
        "id": EXAMPLE_ID, "name": "Pelabuhan Kendal", "project_type": "pelabuhan", "project_case": "aktivasi",
        "request": {"example_id": EXAMPLE_ID, "growth_scenario": "base"},
        "schedule": schedule, "capacity_tonnes_per_year": capacity, "package_id": package_id,
        "source": {
            "id": "fs-port-technical", "title": "Kalender aktivasi Pelabuhan Kendal (PH1)",
            "publisher": "Kajian FS Pelabuhan Kendal", "url": None, "released_at": approved_at,
            "observation_period": model_as_of, "revision_at": None, "geography": "Pelabuhan Kendal",
            "status": "project_scenario", "sha256": digest,
            "coverage": "Kalender dan kapasitas rencana. Lingkup kajian tahap F1.",
            "licence": "Metadata lokal. Izin penerbitan materi sumber belum tersedia.",
        },
    }


def snapshot_response():
    return official_snapshot() | {"example": port_example()}


@lru_cache(maxsize=1)
def port_cost_reference():
    try:
        costs = project_cost()
        example = port_example()
        if costs.package_id != example["package_id"]:
            return None
        reference = run_project_finance(costs)
        phase = next((item for item in reference["phases"] if item["phase_id"] == example["schedule"]["phase_id"]), None)
    except (OSError, ValueError, KeyError):
        return None
    if phase is None:
        return None
    return {"package_id": costs.package_id, "phase_id": phase["phase_id"], "base_year": reference["base_year"],
            "capex_real_idr": phase["capex_real_idr"], "capex_nominal_idr": phase["capex_nominal_idr"],
            "source_id": "fs_canonical"}


def _schedule(request, example):
    if example is None:
        field_names = ("construction", "operation", "counterfactual")
        micro_year = request["micro"]["year"] if "micro" in request else FIRST_YEAR
        horizon = max(micro_year, max((row["year"] for key in field_names for row in request[key]), default=FIRST_YEAR))
        return {key: request[key] for key in field_names} | {"end_year": request.get("end_year", horizon)}
    dates = example["schedule"]
    operation_year = dates["operation_year"]
    end = request.get("end_year", operation_year + 5)
    return {
        "construction": [{"year": year, "spend_real_idr_billion": None, "local_share": None}
                         for year in range(dates["construction_start_year"], min(operation_year, end + 1))],
        "operation": [{"year": year, "spend_real_idr_billion": None, "local_share": None}
                      for year in range(operation_year, end + 1)],
        "counterfactual": [],
        "end_year": end,
    }


def _activity(row, fte_key):
    if row is None:
        return 0.0, 0.0, 0.0
    spend, local = row["spend_real_idr_billion"], row.get("local_share")
    if spend == 0:
        return 0.0, row.get(fte_key), 0.0
    if spend is None or local is None:
        return None, row.get(fte_key), None
    locally_purchased = spend * local
    share = row.get("value_added_share")
    value_added = 0.0 if not locally_purchased else None if share is None else locally_purchased * share
    return value_added, row.get(fte_key), spend - locally_purchased


def _combined(left, right):
    return None if left is None or right is None else left + right


def _minus(value, subtract):
    return None if value is None or subtract is None else value - subtract


def _rounded(value):
    return None if value is None else round(value, 6)


def macro_model_version(request):
    if "counterfactual_mode" in request:
        return "kendal.macro.direct.explicit-counterfactual.v1"
    if "port_evidence" in request:
        return "kendal.macro.indirect.port-import.v1"
    if "calibration_profile" in request:
        return "kendal.macro.indirect.port-calibrated.v1"
    if "indirect" in request:
        return "kendal.macro.indirect.v1"
    if "spatial" in request:
        return "kendal.macro.direct.spatial.v1"
    fields = ("scenario_kind", "scenario_name", "sector_id", "micro")
    return SIMULATOR_MODEL_VERSION if any(key in request for key in fields) else MODEL_VERSION


def _user_price(row):
    return row.get("user_unit_price_real_idr", row["unit_price_real_idr"])


def _micro_activity(row):
    output = row["volume_units"] * row["unit_price_real_idr"] / 1_000_000_000
    inputs = row["inputs_real_idr_billion"]
    wages = row["wages_real_idr_billion"]
    share = row.get("local_input_share")
    local = 0.0 if not inputs else None if share is None else inputs * share
    value_added = output - inputs
    return {
        "output_real_idr_billion": output, "intermediate_inputs_real_idr_billion": inputs,
        "operator_residual_real_idr_billion": value_added - wages, "worker_wages_real_idr_billion": wages,
        "worker_fte": row.get("direct_fte"), "local_supplier_receipts_real_idr_billion": local,
        "inputs_outside_kendal_real_idr_billion": _minus(inputs, local) if local is not None else None,
        "consumer_spend_real_idr_billion": row["volume_units"] * _user_price(row) / 1_000_000_000,
        "direct_value_added_real_idr_billion": value_added,
    }


def _micro_comparison(row):
    without, with_scenario = (_micro_activity(row[key]) for key in ("without", "with_scenario"))
    delta = {key: _minus(value, without[key]) if without[key] is not None else None
             for key, value in with_scenario.items()}
    common_volume = min(row[key]["volume_units"] for key in ("without", "with_scenario"))
    price_change = _user_price(row["without"]) - _user_price(row["with_scenario"])
    return {
        "year": row["year"], "unit": row["unit"], "evidence_note": row.get("evidence_note"),
        "without": {key: _rounded(value) for key, value in without.items()},
        "with_scenario": {key: _rounded(value) for key, value in with_scenario.items()},
        "delta": {key: _rounded(value) for key, value in delta.items()},
        "common_volume_units": common_volume,
        "common_volume_user_saving_real_idr_billion": _rounded(common_volume * price_change / 1_000_000_000),
    }


def _employment_benchmark(employment, baseline):
    value_added = {row["id"]: row["history"][-1]["pdrb_real_idr_billion"] for row in baseline["sectors"]}
    return {
        "unit": "ekuivalen orang menurut intensitas historis",
        "source_ids": [employment["source_id"], baseline["source_id"]],
        "numerator": "Penduduk Kendal usia 15+ yang bekerja menurut lapangan pekerjaan utama, Sakernas Agustus 2025.",
        "denominator": "NTB tahunan di wilayah Kabupaten Kendal menurut sektor (miliar rupiah ADHK 2010), 2025.",
        "method": "NTB langsung bruto fase dikali rasio penduduk bekerja terhadap NTB sektor pada 2025.",
        "limits": (
            "Sakernas berbasis domisili dan minggu referensi survei Agustus. NTB berbasis lokasi produksi "
            "dan satu tahun kalender. Kelompok 35+ jam merupakan rentang terbuka. Indikator ini berdiri "
            "sendiri. FTE, rekrutmen, orang unik, efek pemasok, dan pekerjaan akibat proyek memerlukan "
            "pengukuran tersendiri."
        ),
        "non_additive": True,
        "rates": {row["sector_id"]: row["employed"] / value_added[row["sector_id"]]
                  for row in employment["by_sector"] if value_added.get(row["sector_id"], 0) > 0},
    }


def _workers_benchmark(value_added, rate):
    if value_added == 0:
        return 0.0
    return None if value_added is None or rate is None else _rounded(value_added * rate)


def _sector_projection(baseline, scale, sector, construction_va, operation_va, deductions):
    changes = {"F": construction_va}
    changes[sector] = _combined(changes.get(sector, 0.0), operation_va)
    rows = []
    for item in baseline["sectors"]:
        previous = item["history"][-1]["pdrb_real_idr_billion"]
        level = previous * scale
        delta = changes.get(item["id"], 0.0)
        rows.append({"sector_id": item["id"], "without_real_idr_billion": _rounded(level),
                     "with_real_idr_billion": _rounded(_combined(level, delta))})
    # Keep published county totals despite rounding in source detail and group unallocated effects explicitly.
    last = baseline["history"][-1]["pdrb_real_idr_billion"]
    residual = last * scale - fsum(row["without_real_idr_billion"] for row in rows)
    other = _minus(_combined(residual, changes.get("unallocated", 0.0)), deductions)
    return rows + [{"sector_id": "unallocated", "without_real_idr_billion": _rounded(residual),
                    "with_real_idr_billion": _rounded(other)}]


def compare_macro(request, snapshot, example=None, evidence=None):
    scenario = request["growth_scenario"]
    version = macro_model_version(request)
    schedule = _schedule(request, example)
    construction, operation, reference = (
        {row["year"]: row for row in schedule[key]} for key in ("construction", "operation", "counterfactual")
    )
    baseline = snapshot["baseline"]
    anchor = baseline["history"][-1]
    start = anchor["year"]
    anchor_level = previous_with = previous_without = anchor["pdrb_real_idr_billion"]
    project_type = example["project_type"] if example else request["project_type"]
    operation_sector = request.get("sector_id", OPERATION_SECTOR.get(project_type, "unallocated"))
    micro = _micro_comparison(request["micro"]) if "micro" in request else None
    benchmark = snapshot["employment_benchmark"]
    growth = 1 + baseline["growth_rate_pct"][scenario] / 100
    status = "computed"
    limitations = BASE_LIMITATIONS.copy()
    explicit_counterfactual = request.get("counterfactual_mode") == "require_explicit"
    if example:
        limitations.append("Kajian PH1 memakai tahun harga 2026. Nilai tambah ADHK 2010 dan FTE proyek belum terverifikasi.")
    elif explicit_counterfactual:
        limitations.append("Dampak neto pada tahun kegiatan memerlukan isian pengalihan dan alternatif anggaran. "
                           "Gunakan nol bila nilainya diketahui nol.")
    elif set(construction).union(operation, [micro["year"]] if micro else []) - reference.keys():
        limitations.append("Pengalihan kegiatan dan alternatif anggaran diasumsikan nol pada tahun tanpa isian pembanding.")
    if micro:
        limitations.append("Tahun dampak mikro memakai perubahan NTB langsung kegiatan Kendal dari dua kondisi. "
                           "Pengadaan pemasok, pengeluaran pengguna, dan upah tidak ditambahkan sebagai dampak PDRB terpisah.")
    years = []
    for year in range(start + 1, schedule["end_year"] + 1):
        alternative = reference.get(year, {})
        c_va, c_fte, c_leakage = _activity(construction.get(year), "direct_fte_years")
        o_va, o_fte, o_leakage = _activity(operation.get(year), "direct_fte")
        micro_year = micro is not None and year == micro["year"]
        construction_active = year in construction
        operation_active = year in operation or micro_year
        strict_year = explicit_counterfactual and (construction_active or operation_active or year in reference)
        unconfirmed = None if strict_year else 0
        displaced_va = alternative.get("displaced_pdrb_real_idr_billion", unconfirmed)
        alternative_va = alternative.get("alternative_pdrb_real_idr_billion", unconfirmed)
        deductions = _combined(displaced_va, alternative_va)
        alternative_construction = alternative.get("alternative_construction_fte_years",
                                                   unconfirmed if construction_active else 0)
        operation_default = unconfirmed if operation_active else 0
        operation_deductions = _combined(alternative.get("displaced_operation_fte", operation_default),
                                         alternative.get("alternative_operation_fte", operation_default))
        o_fte_delta = o_fte
        if micro_year:
            o_va = micro["delta"]["direct_value_added_real_idr_billion"]
            o_fte = micro["with_scenario"]["worker_fte"]
            o_fte_delta = micro["delta"]["worker_fte"]
            o_leakage = micro["delta"]["inputs_outside_kendal_real_idr_billion"]
        delta = _minus(_combined(c_va, o_va), deductions)
        scale = growth ** (year - start)
        without_project = anchor_level * scale
        with_project = _combined(without_project, delta)
        growth_without = _growth(without_project, previous_without)
        growth_with = _growth(with_project, previous_with)
        reasons = []
        if with_project is None:
            if c_va is None or o_va is None:
                reasons.append("missing_real_value_added")
            if deductions is None:
                reasons.append("missing_counterfactual")
        if with_project is not None and with_project <= 0:
            reasons.append("nonpositive_pdrb_from_assumptions")
            with_project = None
            growth_with = None
        if c_fte is None or o_fte_delta is None:
            reasons.append("missing_direct_fte")
        if strict_year and (alternative_construction is None or operation_deductions is None) and "missing_counterfactual" not in reasons:
            reasons.append("missing_counterfactual")
        if reasons:
            status = "partial"
        years.append({
            "year": year,
            "pdrb_without_real_idr_billion": _rounded(without_project),
            "pdrb_with_real_idr_billion": _rounded(with_project),
            "pdrb_delta_real_idr_billion": _rounded(delta) if with_project is not None else None,
            "growth_without_pct": _rounded(growth_without),
            "growth_with_pct": _rounded(growth_with),
            "growth_delta_pp": _rounded(_minus(growth_with, growth_without)),
            "construction_direct_fte_years": c_fte,
            "construction_net_fte_years": _minus(c_fte, alternative_construction),
            "operation_direct_fte": o_fte,
            "operation_net_fte": _minus(o_fte_delta, operation_deductions),
            "construction_workers_benchmark": _workers_benchmark(c_va, benchmark["rates"].get("F")),
            "operation_workers_benchmark": None if micro_year else _workers_benchmark(o_va, benchmark["rates"].get(operation_sector)),
            "supplier_fte": None, "supplier_value_added_real_idr_billion": None, "induced_fte": None, "local_hires": None,
            "leakage_real_idr_billion": _rounded(_combined(c_leakage, o_leakage)),
            "channels": {"construction_direct_value_added_real_idr_billion": _rounded(c_va),
                         "operation_direct_value_added_real_idr_billion": _rounded(o_va),
                         "displaced_value_added_real_idr_billion": displaced_va,
                         "alternative_value_added_real_idr_billion": alternative_va},
            "sectors": _sector_projection(baseline, scale, operation_sector, c_va, o_va, deductions),
            "reason_codes": reasons,
        })
        previous_without, previous_with = without_project, with_project
    sources = snapshot["sources"] + ([example["source"]] if example else [])
    distributed = allocate_impact(request["spatial"], years, schedule) if "spatial" in request else None
    capabilities = snapshot["capabilities"]
    if distributed:
        capabilities = capabilities | {"village_allocation": {
            "status": "illustrative" if distributed["method"] in {"point", "footprint"} else "unallocated",
            "reason": "Sebaran langsung memakai bobot spasial skenario dan dapat menyisakan dampak tanpa lokasi.",
        }}
        limitations = [text for text in limitations if "alokasi per desa" not in text]
        limitations.append("Sebaran desa adalah estimasi langsung berdasarkan pangsa luas tapak atau titik intervensi. "
                           "Kegiatan yang tergeser, alternatif anggaran, dan lokasi yang belum teridentifikasi tetap belum teralokasi. "
                           "Efek pemasok, belanja rumah tangga terinduksi, dan asal pekerja memerlukan data tersendiri.")
    if status == "partial":
        limitations.append("Sel kosong menunjukkan input belum cukup atau hasil di luar batas model.")
    profile = port_calibration() if "calibration_profile" in request else None
    indirect = calculate_indirect(request["indirect"], (row["year"] for row in years), schedule, micro, profile) if "indirect" in request else None
    if indirect:
        limitations.append("Dampak tidak langsung memakai satu putaran transaksi dan bobot penerima. Omzet UMKM termasuk omzet pemasok. "
                           "Pendapatan rumah tangga diukur dari upah terkait skenario. Belanja lanjutan menunjukkan potensi pengeluaran. "
                           "Semua hasil jalur ini disajikan terpisah dari PDRB langsung dan tidak mengestimasi pekerjaan pemasok.")
    if profile:
        limitations.append("Rasio NTB pemasok memakai proksi komposisi input BPS Jawa Tengah 2016 per fase. Bobot desa, "
                           "pangsa UMKM, upah dan belanja lanjutan mengikuti asumsi skenario selama bukti proyek belum tersedia.")
    if evidence:
        indirect = apply_port_evidence(evidence, indirect, request.get("indirect"), (row["year"] for row in years))
        profile = profile or port_calibration()
        limitations.append("Transaksi dan upah impor disajikan sebagai jumlah tercatat dalam cakupan berkas pada tahun dan jalur terkait. "
                           "Nilai lokasi tidak diketahui dan di luar Kendal tampil terpisah. NTB pemasok memakai rasio BPS, sementara PDRB langsung tetap mengikuti asumsi kegiatan.")
    return {
        "run_id": "macro-" + canonical_hash({"snapshot_id": snapshot["snapshot_id"], "model_version": version,
                                             "input": request, "example": example}),
        "snapshot_id": snapshot["snapshot_id"], "cutoff": snapshot["cutoff"], "model_version": version,
        "price_base_year": snapshot["price_base_year"], "currency": snapshot["currency"],
        "status": status, "scenario_origin": "built_in_example" if example else "user_input",
        "effect_scope": "direct_net", "project_type": project_type, "growth_scenario": scenario,
        "input": request, "assumptions": schedule, "sources": sources, "limitations": limitations,
        "capabilities": capabilities, "years": years, "observed_baseline": anchor,
        "employment_benchmark": benchmark,
    } | ({"micro": micro} if micro else {}) | ({"spatial": distributed} if distributed else {}) | ({"indirect": indirect} if indirect else {}) | (
        {"port_calibration": {key: value for key, value in profile.items() if key != "references"}} if profile else {}
    ) | ({"port_import": [evidence_summary(request["port_evidence"][kind], item) for kind, item in evidence.items()]} if evidence else {})
