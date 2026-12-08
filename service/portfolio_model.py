"""Annual, incremental county accounts in billions of constant 2010 rupiah."""
from collections import defaultdict
from decimal import Decimal, localcontext
from functools import lru_cache
from hashlib import sha256
from itertools import groupby
import json
from typing import Annotated, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator
from shapely import make_valid, union_all
from shapely.geometry import Point, shape
from shapely.ops import transform

from kendal.contract import ROOT, decimal_text
from .kendal_macro import Sector
from .kendal_macro_spatial import geography
from .kendal_spatial import PROJECT as PROJECT_UTM


METHOD_VERSION = MODEL_VERSION = "county-portfolio-first-round-v1"
UNIT = "miliar rupiah ADHK 2010"
ZERO = Decimal(0)
ONE = Decimal(1)
Amount = Annotated[Decimal, Field(max_digits=30, decimal_places=15)]
Quantity = Annotated[Amount, Field(ge=0)]
Share = Annotated[Quantity, Field(le=1)]
Year = Annotated[int, Field(ge=1900, le=2200)]
Label = Annotated[str, Field(min_length=1, max_length=256)]
Evidence = Annotated[str, Field(min_length=1, max_length=3000)]
Dimension = Literal["production", "supplier", "workers", "household", "service"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class Location(Input):
    area_id: Label | None = None
    longitude: Annotated[float, Field(ge=-180, le=180)] | None = None
    latitude: Annotated[float, Field(ge=-90, le=90)] | None = None
    geometry: dict | None = None

    @model_validator(mode="after")
    def check_position(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("location membutuhkan longitude dan latitude berpasangan.")
        if self.geometry and self.longitude is not None:
            raise ValueError("location hanya menerima satu bentuk tapak.")
        if not (self.area_id or self.geometry or self.longitude is not None):
            raise ValueError("location membutuhkan kode wilayah atau koordinat tapak.")
        return self


class Construction(Input):
    year: Year
    capex: Quantity
    local_share: Share | None = None
    va_share: Share | None = None
    source: Evidence | None = None


class RankingWeights(Input):
    coverage: Share
    capex: Share
    operating_cost: Share

    @model_validator(mode="after")
    def normalised(self):
        if self.coverage + self.capex + self.operating_cost != ONE:
            raise ValueError("Jumlah bobot penilaian fasilitas harus satu.")
        return self


class Service(Input):
    id: Label
    unit: Label
    existing_capacity: Quantity
    demand: Quantity | None = None
    production_area_id: Label | None = None
    demand_by_year: dict[Year, Quantity] | None = Field(default=None, min_length=1, max_length=301)
    units_per_activity: Quantity | None = None
    source: Evidence | None = None
    catchment_id: Label | None = None
    ranking_weights: RankingWeights | None = None
    priority: Annotated[int, Field(ge=0)] = 1
    reference_served: Quantity = ZERO
    va_per_extra_unit: Amount | None = None

    @model_validator(mode="after")
    def check_reference(self):
        if self.production_area_id:
            _check_area(self.production_area_id)
        if self.catchment_id:
            _check_area(self.catchment_id)
        if sum(value is not None for value in (self.demand, self.units_per_activity, self.demand_by_year)) != 1:
            raise ValueError("Pilih satu basis permintaan: demand, demand_by_year, atau units_per_activity.")
        if self.demand_by_year is not None and self.reference_served != ZERO:
            raise ValueError("Permintaan tahunan dihitung relatif terhadap volume acuan nol.")
        if self.demand is not None and self.reference_served > self.demand:
            raise ValueError("reference_served melebihi permintaan proyek.")
        return self


class ConsumptionGroup(Input):
    name: Label
    sector: Label | None = None
    spending_share: Share
    local_share: Share
    va_share: Share | None = None
    source: Evidence | None = None


class SupplierOrder(Input):
    sector: Label
    local_purchases: Amount
    va_share: Share | None = None
    source: Evidence | None = None


class Member(Input):
    id: Label
    name: Label
    location: Location
    start_year: Year
    end_year: Year
    source: Evidence | None = None
    sector: Label | None = None
    revision_id: Label | None = None
    construction: list[Construction] = Field(default_factory=list, max_length=301)
    allocations: dict[Dimension, dict[Label, Share]] = Field(default_factory=dict)
    local_production_share: Share | None = None
    supplier_sector: Label | None = None
    household_sector: Label | None = None
    local_purchases: Amount | None = None
    supplier_va_share: Share | None = None
    supplier_orders: list[SupplierOrder] = Field(default_factory=list, max_length=100)
    local_wages: Amount | None = None
    household_spend_share: Share | None = None
    household_local_share: Share | None = None
    household_va_share: Share | None = None
    household_basket: list[ConsumptionGroup] = Field(default_factory=list, max_length=100)
    operating_cost: Quantity | None = None
    financing: dict[Year, Quantity] = Field(default_factory=dict)
    labor_hours: Quantity | None = None

    @model_validator(mode="after")
    def check_calendar_and_allocation(self):
        if self.start_year > self.end_year:
            raise ValueError("end_year mendahului start_year.")
        years = [row.year for row in self.construction]
        if len(set(years)) != len(years):
            raise ValueError("Gabungkan termin investasi pada tahun yang sama.")
        for dimension, weights in self.allocations.items():
            if sum(weights.values(), ZERO) > ONE:
                raise ValueError(f"allocations.{dimension} melebihi 100%.")
            for area in weights:
                _check_area(area)
        if self.household_basket:
            if self.household_local_share is not None or self.household_va_share is not None:
                raise ValueError("Gunakan keranjang konsumsi atau pangsa agregat rumah tangga.")
            groups = [g.name for g in self.household_basket]
            if len(set(groups)) != len(groups) or sum((g.spending_share for g in self.household_basket), ZERO) != ONE:
                raise ValueError("Nama kelompok belanja harus unik dan total pangsa keranjang konsumsi tepat 1.")
        if self.supplier_orders:
            sectors = [o.sector for o in self.supplier_orders]
            if len(sectors) != len(set(sectors)):
                raise ValueError("Gabungkan pesanan pemasok untuk sektor yang sama.")
            if self.supplier_va_share is not None or self.supplier_sector is not None:
                raise ValueError("Gunakan rasio NTB pemasok per sektor atau rasio gabungan.")
            total = sum((o.local_purchases for o in self.supplier_orders), ZERO)
            if self.local_purchases is not None and self.local_purchases != total:
                raise ValueError("Jumlah pesanan per sektor berbeda dari total local_purchases.")
        return self

    def check_purchases(self, before, after):
        local = (sum((o.local_purchases for o in self.supplier_orders), ZERO) if self.supplier_orders else self.local_purchases)
        if local is not None and ((before is not None and local < -before) or (after is not None and local > after)):
            raise ValueError("Perubahan pembelian lokal di luar rentang yang dimungkinkan oleh input antara.")


class SimulationSelection(Input):
    valuation: Literal["imported_delta", "portfolio_inputs"] = "imported_delta"
    run_id: Label
    snapshot_id: Label
    basis: Label
    assumptions: dict | None = None
    selected_year: Year
    price_base_year: Year
    annual_delta: dict[Year, Amount | None] = Field(min_length=1, max_length=301)


class Project(Member):
    simulation: SimulationSelection | None = None
    kind: Label
    activity_unit: Label | None = None
    activity_before: Quantity | None = None
    activity_after: Quantity | None = None
    unit_price: Quantity | None = None
    output_before: Quantity | None = None
    output_after: Quantity | None = None
    inputs_before: Quantity | None = None
    inputs_after: Quantity | None = None
    displacement_va: Quantity | None = None
    service: Service | None = None

    @model_validator(mode="after")
    def check_valuation(self):
        if self.simulation:
            years = self.simulation.annual_delta
            if self.simulation.selected_year not in years or (min(years), max(years)) != (self.start_year, self.end_year):
                raise ValueError("Periode proyek harus sesuai dengan hasil simulasi.")
        self.check_purchases(self.inputs_before, self.inputs_after)
        if any(x is not None for x in (self.activity_before, self.activity_after, self.unit_price)) and not self.activity_unit:
            raise ValueError("activity_unit diperlukan untuk volume atau harga satuan.")
        for side in ("before", "after"):
            volume, output = getattr(self, f"activity_{side}"), getattr(self, f"output_{side}")
            if None not in (volume, output, self.unit_price) and volume * self.unit_price != output:
                raise ValueError(f"output_{side} berbeda dari volume × unit_price.")
        service = self.service
        if service and service.units_per_activity is not None:
            if None in (self.activity_before, self.activity_after, self.activity_unit):
                raise ValueError("units_per_activity memerlukan activity_before, activity_after dan activity_unit.")
            demand = max(ZERO, self.activity_after - self.activity_before) * service.units_per_activity
            if service.reference_served > demand:
                raise ValueError("reference_served melebihi permintaan turunan dari aktivitas tambahan.")
            self.service = service.model_copy(update={"demand": demand})
        return self


class Facility(Member):
    service_id: Label
    unit: Label
    existing_capacity: Quantity | None = None
    catchment_id: Label | None = None
    added_capacity: Quantity
    selected: bool = False
    external_output: Quantity | None = None
    external_inputs: Quantity | None = None
    external_source: Evidence | None = None

    @model_validator(mode="after")
    def check_catchment(self):
        self.check_purchases(ZERO, self.external_inputs)
        if self.catchment_id:
            _check_area(self.catchment_id)
        return self


def _check_area(area):
    villages, districts = geography()
    if area not in villages and area not in districts and area != "33.24":
        raise ValueError(f"location.area_id {area} di luar indeks wilayah Kendal.")


@lru_cache(maxsize=2)
def _boundaries(level):
    path = ROOT / "web" / "app" / "wilayah-data" / f"batas-{level}.json"
    blob = path.read_bytes()
    geometries = [(code, make_valid(shape({"type": "MultiPolygon", "coordinates": coords})))
                  for code, coords in sorted(json.loads(blob))]
    return geometries, sha256(blob).hexdigest()


@lru_cache(maxsize=1)
def _county_polygon():
    return union_all([geometry for _, geometry in _boundaries("kecamatan")[0]])


@lru_cache(maxsize=1)
def _index_version():
    return sha256((ROOT / "contracts" / "county" / "geography-index.json").read_bytes()).hexdigest()


def _site(location):
    requested = location.area_id
    if requested:
        _check_area(requested)
    if location.longitude is None and location.geometry is None:
        return {"area_id": requested, "precision": {2: "county", 3: "district", 4: "village"}[len(requested.split("."))],
                "geography_version": _index_version(), "local_area_share": "1"}
    if location.geometry is None:
        point = Point(location.longitude, location.latitude)
        # Inclusive covers; stable code order resolves a point shared by adjacent areas.
        for level in ("desa", "kecamatan"):
            polygons, version = _boundaries(level)
            matches = [code for code, poly in polygons if poly.covers(point)]
            if matches:
                allowed = [code for code in matches if not requested or code == requested or code.startswith(requested + ".")]
                if not allowed:
                    raise ValueError("location.area_id berbeda dari koordinat pada batas yang dipakai.")
                return {"area_id": allowed[0], "precision": "point", "geography_version": version,
                        "boundary_matches": matches, "boundary_rule": "covers; kode terkecil di dalam wilayah pilihan",
                        "longitude": location.longitude, "latitude": location.latitude, "local_area_share": "1"}
        raise ValueError("location: koordinat berada di luar batas Kendal.")
    if location.geometry.get("type") not in {"Polygon", "MultiPolygon"}:
        raise ValueError("location.geometry harus Polygon atau MultiPolygon WGS84.")
    try:
        polygon = shape(location.geometry)
    except (TypeError, KeyError, ValueError, IndexError) as exc:
        raise ValueError("location.geometry: koordinat poligon tidak sah.") from exc
    if not polygon.is_valid or polygon.is_empty or not polygon.area:
        raise ValueError("location.geometry: tapak kosong atau topologi tidak sah.")
    inside = polygon.intersection(_county_polygon())
    if inside.area <= 0:
        raise ValueError("location.geometry tidak memuat luasan Kendal.")
    areas, version = _boundaries("kecamatan")
    districts = [code for code, boundary in areas if boundary.intersection(polygon).area > 0]
    if requested and requested != "33.24":
        items = areas if len(requested.split(".")) == 3 else _boundaries("desa")[0]
        if not any(code == requested and boundary.intersection(polygon).area > 0 for code, boundary in items):
            raise ValueError("location.area_id tidak beririsan dengan poligon.")
    local = transform(PROJECT_UTM, inside).area / transform(PROJECT_UTM, polygon).area
    return {"area_id": requested, "precision": "polygon", "geography_version": version,
            "districts": districts, "local_area_share": decimal_text(min(1.0, local)),
            "cross_boundary": polygon.difference(_county_polygon()).area > 1e-15}


def _text(value):
    return None if value is None else decimal_text(value)


def _times(*values):
    if ZERO in values:
        return ZERO
    if None in values:
        return None
    result = ONE
    for value in values:
        result *= value
    return result


def _difference(after, before):
    return None if after is None or before is None else after - before


def _active(member, year):
    return member.start_year <= year <= member.end_year


def _serve_by_priority(group, capacity):
    served = {}
    remaining = capacity
    for _, tie in groupby(sorted(group, key=lambda p: (p.service.priority, p.id)), key=lambda p: p.service.priority):
        tier = list(tie)
        total = sum((p.service.demand for p in tier), ZERO)
        quota = min(total, remaining)
        if quota == total:
            served.update({p.id: p.service.demand for p in tier})
            remaining -= quota
            continue
        last_demand = next(p.id for p in reversed(tier) if p.service.demand > ZERO)
        allocated = ZERO
        for p in tier:
            if allocated == quota or p.service.demand == ZERO:
                received = ZERO
            elif p.id == last_demand:
                received = quota - allocated
            else:
                received = min(p.service.demand, quota - allocated, quota * p.service.demand / total)
            allocated += received
            served[p.id] = received
        remaining -= quota
    return served, remaining


def _rank_options(options, service):
    weights = service.ranking_weights if service else None
    basis = "Kebutuhan terlayani, CAPEX lalu biaya operasi terendah yang diketahui."
    if weights:
        basis = ("Skor tertimbang menurut cakupan kebutuhan maksimum dan keterjangkauan biaya relatif "
                 "terhadap opsi termahal dalam tiap kelompok layanan dan tahun. Skor perlu seluruh input berbobot positif.")
        maxima = {key: max((Decimal(o[key]) for o in options if o[key] is not None), default=ZERO)
                  for key in ("covered", "capex", "operating_cost")}
        for option in options:
            score = ZERO
            for key, weight in (("covered", weights.coverage), ("capex", weights.capex), ("operating_cost", weights.operating_cost)):
                if not weight:
                    continue
                if option[key] is None:
                    score = None
                    break
                relative = Decimal(option[key]) / maxima[key] if maxima[key] else ZERO
                score += weight * (relative if key == "covered" else ONE - relative)
            option["score"] = _text(score)
            option["weights"] = weights.model_dump(mode="json")
    options.sort(key=lambda o: (weights is not None and o.get("score") is None, -Decimal(o.get("score") or 0),
                                -Decimal(o["covered"]), o["capex"] is None, Decimal(o["capex"] or 0),
                                o["operating_cost"] is None, Decimal(o["operating_cost"] or 0), o["facility_id"]))
    return [{**o, "rank": i, "rank_basis": basis} for i, o in enumerate(options, 1)]


def _allocate(members, facilities, year):
    groups = defaultdict(list)
    for project in members:
        if project.service and _active(project, year):
            if project.service.demand_by_year is not None:
                annual_service = project.service.model_copy(update={"demand": project.service.demand_by_year.get(year, ZERO)})
                project = project.model_copy(update={"service": annual_service})
            groups[project.service.id].append(project)
    for facility in facilities:
        if _active(facility, year):
            groups.setdefault(facility.service_id, [])
    served, summaries, choices = {}, [], []
    for service_id, group in sorted(groups.items()):
        candidates = [f for f in facilities if f.service_id == service_id]
        # Physical inventory is shared, even in a year with facilities but no active beneficiary.
        service = next((p.service for p in members if p.service and p.service.id == service_id), None)
        declared = service.existing_capacity if service else next(
            (f.existing_capacity for f in candidates if f.existing_capacity is not None), None)
        existing = declared if declared is not None else ZERO
        unit = service.unit if service else candidates[0].unit
        selected = [f for f in candidates if f.selected and _active(f, year)]
        addition = sum((f.added_capacity for f in selected), ZERO)
        available = existing + addition
        group_served, remaining = _serve_by_priority(group, available)
        without_facility, _ = _serve_by_priority(group, existing)
        served.update(group_served)
        allocations = []
        for p in sorted(group, key=lambda p: (p.service.priority, p.id)):
            inputs = p.service
            alone = min(inputs.demand, existing)
            pooled = without_facility[p.id]
            received = group_served[p.id]
            basis = "Demand tetap yang ditetapkan analis." if inputs.units_per_activity is None else (
                "Permintaan turunan = max(0, aktivitas usulan − aktivitas dasar) × kebutuhan layanan per unit aktivitas.")
            if inputs.demand_by_year is not None:
                basis = "Permintaan tahunan sesuai jadwal volume skenario."
            allocations.append({"project_id": p.id, "priority": inputs.priority, "demand": _text(inputs.demand),
                                "demand_basis": basis, "basis_unit": p.activity_unit, "unit": inputs.unit,
                                "units_per_activity": _text(inputs.units_per_activity),
                                "source": inputs.source or p.source or "Asumsi analis",
                                "served": _text(received), "unmet": _text(inputs.demand - received),
                                "standalone_served": _text(alone), "served_without_facilities": _text(pooled),
                                "interaction_va": _text(_times(received - alone, inputs.va_per_extra_unit)),
                                "capacity_enabled_va": _text(_times(received - pooled, inputs.va_per_extra_unit)),
                                "contention_va": _text(_times(pooled - alone, inputs.va_per_extra_unit))})
        demand = sum((p.service.demand for p in group), ZERO)
        short = max(ZERO, demand - available)
        summaries.append({"service_id": service_id, "unit": unit, "existing_capacity": _text(declared),
                          "catchment_id": service.catchment_id if service else candidates[0].catchment_id,
                          "added_capacity": _text(addition), "available": _text(available) if declared is not None else None,
                          "demand": _text(demand), "served": _text(demand - short), "unmet": _text(short),
                          "remaining": _text(remaining) if declared is not None else None,
                          "decision_reason": (f"Kekurangan {_text(short)} {unit} setelah memasukkan semua aset terpilih."
                                              if short else "Permintaan yang dimodelkan sudah terlayani."),
                          "selected_facilities": [f.id for f in selected], "allocations": allocations})
        options = []
        for f in candidates:
            ready = _active(f, year)
            included = f in selected
            gap_without = max(ZERO, demand - (available - (f.added_capacity if included else ZERO)))
            covered = min(gap_without, f.added_capacity) if ready else ZERO
            no_option = available - (f.added_capacity if included else ZERO)
            base_served = _serve_by_priority(group, no_option)[0]
            with_option = _serve_by_priority(group, no_option + (f.added_capacity if ready else ZERO))[0]
            gains = {key: with_option[key] - value for key, value in base_served.items() if with_option[key] > value}
            rates = {p.id: p.service.va_per_extra_unit for p in group}
            incremental_va = (None if any(rates[k] is None for k in gains) else
                              sum((v * rates[k] for k, v in gains.items()), ZERO))
            capex = sum((c.capex for c in f.construction), ZERO) if f.construction else None
            options.append({"facility_id": f.id, "name": f.name, "service_id": service_id, "unit": unit, "selected": f.selected,
                            "ready": ready, "covered": _text(covered), "remaining_gap": _text(gap_without - covered),
                            "added_capacity": _text(f.added_capacity), "capex": _text(capex), "operating_cost": _text(f.operating_cost),
                            "start_year": f.start_year, "year": year, "source": f.source or "Asumsi analis",
                            "reason": (f"Menutup {_text(covered)} dari {_text(gap_without)} {unit} pada {year}."
                                       if ready else f"Aset di luar masa operasi pada {year}."),
                            **({"capacity_enabled_va": _text(incremental_va)} if service and service.demand_by_year is not None else {}),
                            "beneficiaries": list(gains), "beneficiary_allocations": {k: _text(v) for k, v in gains.items()},
                            "location": f.location.model_dump(exclude_none=True),
                            "status": "dipilih" if f.selected else "usulan"})
        if not candidates and short:
            options.append({"facility_id": f"usulan-{service_id}", "name": f"Tambahan kapasitas {service_id}",
                            "service_id": service_id, "unit": unit, "selected": False, "ready": None, "covered": _text(short),
                            "remaining_gap": "0", "added_capacity": _text(short), "capex": None, "operating_cost": None,
                            "start_year": year, "year": year, "source": "Ukuran minimum dari kekurangan. Biaya, lokasi dan jadwal perlu dikaji.",
                            "reason": f"Kekurangan layanan sebesar {_text(short)} {unit} pada {year}.",
                            "beneficiaries": [r["project_id"] for r in allocations if Decimal(r["unmet"]) > 0],
                            "location": None, "status": "indikatif"})
        choices.extend(_rank_options(options, service))
    return served, summaries, choices


CHANNELS = ("direct_va", "facility_va", "supplier_va", "household_va", "construction_va", "displacement_va")


class AnnualAccounts:
    def __init__(self, year, sites, sectors):
        self.year = year
        self.sites = sites
        self.sectors = sectors
        self.ledger = []
        self.gaps = []
        self.incomplete_primary = False

    def gap(self, member, reason, *, primary=False):
        self.gaps.append(f"{member.name} ({member.id}) — {reason}")
        self.incomplete_primary |= primary

    def post(self, member, mechanism, recipient, before, after, assumption, *, dimension="production",
             phase="operasi", unit=UNIT, channel=None, sector=None, source=None, transaction=None, allocation=None):
        change = _difference(after, before)
        if dimension == "external":
            distribution = {"external": change}
        else:
            weights = allocation if allocation is not None else member.allocations.get(dimension, {})
            distribution = {area: _times(change, weight) for area, weight in sorted(weights.items())}
            distribution["unallocated"] = _times(change, ONE - sum(weights.values(), ZERO))
        sector = member.sector if sector is None and dimension == "production" else sector
        self.ledger.append({
            "project_id": member.id, "project_name": member.name, "phase": phase, "year": self.year,
            "transaction_id": f"{member.id}/{self.year}/{phase}/{transaction or mechanism}",
            "mechanism": mechanism, "recipient": recipient, "sector": sector if sector in self.sectors else "unallocated",
            "declared_sector": sector, "origin": member.name, "destination": recipient, "dimension": dimension,
            "asset_area_id": self.sites[member.id]["area_id"],
            "before": _text(before), "after": _text(after), "delta": _text(change), "unit": unit,
            "allocation": {key: _text(value) for key, value in distribution.items()},
            "contribution": channel is not None, "channel": channel, "assumption": assumption,
            "source": source or member.source or "Masukan analis tanpa referensi terlampir",
            "evidence_status": "asumsi_skenario", "status": "missing_input" if change is None else "projected",
        })

    def operations(self, member, output_before, output_after, inputs_before, inputs_after, *, external_source=None):
        facility = isinstance(member, Facility)
        channel = "facility_va" if facility else "direct_va"
        direct_before = _difference(output_before, inputs_before)
        direct_after = _difference(output_after, inputs_after)
        share = member.local_production_share
        if share is None and not self.sites[member.id].get("cross_boundary"):
            share = ONE
        if share is None:
            self.gap(member, "Tapak lintas batas memerlukan pangsa produksi lokal tersendiri.", primary=True)
        self.post(member, "output", member.name, _times(output_before, share), _times(output_after, share),
                  "Nilai output pada tingkat layanan acuan; dapat berasal dari volume × harga per unit.",
                  source=external_source)
        self.post(member, "intermediate_inputs", member.name, _times(inputs_before, share), _times(inputs_after, share),
                  "Konsumsi antara yang dipakai untuk menghasilkan output pada tingkat layanan acuan.")
        if facility and external_source is None:
            direct_after = None
            self.gap(member, "Perlu bukti permintaan akhir fasilitas yang terpisah dari transaksi proyek pengguna.", primary=True)
        if direct_before is None or direct_after is None:
            self.gap(member, "Lengkapi output dan input antara pada kedua kondisi untuk NTB operasi.", primary=True)
        self.post(member, channel, member.name, _times(direct_before, share), _times(direct_after, share),
                  "NTB produksi lokal = (output − input antara) × pangsa produksi lokal."
                  + (" Hanya penjualan tambahan kepada pembeli akhir eksternal terhadap proyek portofolio." if facility else ""),
                  channel=channel, source=external_source)

        intermediate_change = _difference(inputs_after, inputs_before)
        purchases = member.local_purchases
        if facility and not external_source:
            # Supplier orders and payroll connected to an unproven external coproduct
            # may already be in the main projects' purchase accounts.
            return
        if member.supplier_orders:
            purchases = sum((order.local_purchases for order in member.supplier_orders), ZERO)
            for order in member.supplier_orders:
                transaction = f"local_purchases/{order.sector}"
                supplier_va = _times(order.local_purchases, order.va_share)
                self.post(member, "local_purchases", "Pemasok " + order.sector, ZERO, order.local_purchases,
                          "Perubahan pesanan lokal menurut sektor penerima.", dimension="supplier",
                          sector=order.sector, source=order.source, transaction=transaction)
                self.post(member, "supplier_va", "Pemasok " + order.sector, ZERO, supplier_va,
                          "Putaran pertama: perubahan pesanan lokal sektor × rasio NTB sektor.", dimension="supplier",
                          channel="supplier_va", sector=order.sector, source=order.source, transaction=transaction)
                if supplier_va is None:
                    self.gap(member, f"Rasio NTB pemasok sektor {order.sector} diperlukan.", primary=True)
        elif purchases is not None:
            self.post(member, "local_purchases", "Pemasok dalam kabupaten", ZERO, purchases,
                      "Perubahan total pembelian lokal dalam konsumsi antara.", dimension="supplier", sector=member.supplier_sector)
            supplier_va = _times(purchases, member.supplier_va_share)
            self.post(member, "supplier_va", "Pemasok dalam kabupaten", ZERO, supplier_va,
                      "Putaran pertama: perubahan pembelian lokal × rasio NTB pemasok.", channel="supplier_va",
                      dimension="supplier", sector=member.supplier_sector, transaction="local_purchases")
            if supplier_va is None:
                self.gap(member, "Rasio NTB pemasok diperlukan untuk menilai pesanan lokal.", primary=True)
        if purchases is not None:
            leakage = _difference(intermediate_change, purchases)
            self.post(member, "procurement_leakage", "Pemasok luar kabupaten", ZERO, leakage,
                      "Perubahan input antara dikurangi perubahan total pembelian dari pemasok lokal.", dimension="external")
        elif intermediate_change not in (None, ZERO):
            self.gap(member, "Pembelian lokal dan rasio NTB pemasok belum diisi.")

        wages = member.local_wages
        if wages is not None:
            self.post(member, "local_wages", "Pekerja berdomisili lokal", ZERO, wages,
                      "Perubahan upah yang diterima penduduk; distribusi pendapatan faktor dari NTB.", dimension="workers")
            spending = _times(wages, member.household_spend_share)
            local = _times(spending, member.household_local_share)
            induced = _times(local, member.household_va_share)
            if spending is not None:
                self.post(member, "savings", "Rumah tangga", ZERO, wages - spending,
                          "Bagian tambahan pendapatan lokal yang disimpan.", dimension="workers")
            if member.household_basket:
                for group in member.household_basket:
                    group_spend = _times(spending, group.spending_share)
                    local_order = _times(group_spend, group.local_share)
                    created = _times(local_order, group.va_share)
                    receipt = f"household_local_spending/{group.name}"
                    self.post(member, "household_local_spending", group.name, ZERO, local_order,
                              "Pengeluaran rumah tangga × pangsa kelompok barang × pangsa pasokan lokal.",
                              dimension="household", sector=group.sector, source=group.source, transaction=receipt)
                    self.post(member, "consumption_leakage", group.name, ZERO, _difference(group_spend, local_order),
                              "Pembelian dari luar daerah pada kelompok konsumsi ini.", dimension="external",
                              sector=group.sector, source=group.source, transaction=f"consumption_leakage/{group.name}")
                    self.post(member, "household_va", group.name, ZERO, created, "Tambahan pesanan lokal × rasio NTB penjual.",
                              channel="household_va", dimension="household", sector=group.sector,
                              source=group.source, transaction=receipt)
                    if created is None:
                        self.gap(member, f"Belanja atau rasio NTB konsumsi {group.name} belum lengkap.", primary=True)
                return
            if local is not None:
                self.post(member, "household_local_spending", "Pemasok konsumsi lokal", ZERO, local,
                          "Upah lokal × pangsa dibelanjakan × pangsa pasokan lokal.",
                          dimension="household", sector=member.household_sector)
                self.post(member, "consumption_leakage", "Pemasok konsumsi luar kabupaten", ZERO,
                          _difference(spending, local), "Pengeluaran konsumsi untuk pasokan luar wilayah.", dimension="external")
            if induced is not None:
                self.post(member, "household_va", "Pemasok konsumsi lokal", ZERO, induced,
                          "Satu putaran konsumsi dari tambahan upah lokal × rasio NTB penjual.",
                          channel="household_va", dimension="household", sector=member.household_sector,
                          transaction="household_local_spending")
            else:
                closure_started = any(v is not None for v in (member.household_spend_share, member.household_local_share,
                                                               member.household_va_share))
                self.gap(member, "Perambatan upah memerlukan pangsa belanja, pasokan lokal serta rasio NTB penjual.",
                         primary=closure_started)

    def construct(self, member, installment):
        amount = installment.capex
        local = _times(amount, installment.local_share)
        va = _times(local, installment.va_share)
        self.post(member, "capex", "Pelaksana konstruksi", ZERO, amount, "Belanja investasi sesuai termin tahunan.",
                  phase="konstruksi", source=installment.source)
        self.post(member, "construction_leakage", "Pelaksana luar kabupaten", ZERO, _difference(amount, local),
                  "Investasi dikurangi pengadaan konstruksi lokal.", phase="konstruksi", source=installment.source,
                  dimension="external")
        self.post(member, "construction_va", "Pelaksana konstruksi lokal", ZERO, va,
                  "Investasi × pangsa pengadaan konstruksi lokal × rasio NTB pelaksana.", phase="konstruksi",
                  channel="construction_va", sector="F", source=installment.source, transaction="capex")
        if va is None:
            self.gap(member, "Lengkapi pangsa pengadaan lokal dan rasio NTB konstruksi.", primary=True)

    def project(self, p, received):
        if p.activity_before is not None or p.activity_after is not None:
            self.post(p, "activity", "Penerima layanan", p.activity_before, p.activity_after,
                      "Aktivitas dasar dan usulan pada tingkat layanan referensi.", unit=p.activity_unit, dimension="service")
        before = p.output_before if p.output_before is not None else _times(p.activity_before, p.unit_price)
        after = p.output_after if p.output_after is not None else _times(p.activity_after, p.unit_price)
        self.operations(p, before, after, p.inputs_before, p.inputs_after)
        if p.service:
            self.service_effect(p, received)
        if p.displacement_va is not None:
            self.post(p, "displacement_va", "Kegiatan lokal yang tergeser", p.displacement_va, ZERO,
                      "NTB kegiatan lokal yang hilang di luar pembanding yang sudah dimasukkan.", channel="displacement_va")

    def service_effect(self, p, received):
        service = p.service
        self.post(p, "service_served", "Pengguna " + service.id, service.reference_served, received,
                  "Hak prioritas diurutkan menaik, seri dibagi menurut permintaan. Acuan adalah volume yang telah tercakup di input operasi.",
                  unit=service.unit, dimension="service", source=service.source)
        extra = _times(received - service.reference_served, service.va_per_extra_unit)
        self.post(p, "capacity_va", p.name, ZERO, extra,
                  "Selisih volume terlayani dari acuan × NTB lokal marginal per unit; input dasar sudah mencakup volume acuan.",
                  channel="direct_va", transaction="service_served", source=service.source,
                  allocation={service.production_area_id: ONE} if service.production_area_id else None)
        if extra is None:
            self.gap(p, "Perubahan kapasitas terlayani memerlukan NTB lokal marginal per unit.", primary=True)

    def subtotal(self, rows, *, empty=ZERO):
        known = [Decimal(r["delta"]) for r in rows if r["delta"] is not None]
        return sum(known, ZERO) if known else None if rows else empty

    def totals(self):
        contributions = [r for r in self.ledger if r["contribution"]]
        amounts = {}
        for channel in CHANNELS:
            rows = [r for r in contributions if r["channel"] == channel]
            empty = None if channel in {"supplier_va", "household_va", "displacement_va"} else ZERO
            amounts[channel] = _text(self.subtotal(rows, empty=empty))
        total = self.subtotal(contributions)
        leakage = [r for r in self.ledger if r["mechanism"].endswith("_leakage")]
        unallocated = sum((Decimal(r["allocation"]["unallocated"]) for r in contributions if r["delta"] is not None), ZERO)
        known_by_sector = defaultdict(Decimal)
        known_by_area = defaultdict(Decimal)
        known_by_member = defaultdict(Decimal)
        for r in contributions:
            if r["delta"] is not None:
                known_by_sector[r["sector"]] += Decimal(r["delta"])
                known_by_member[r["project_id"]] += Decimal(r["delta"])
                for area, value in r["allocation"].items():
                    known_by_area[area] += Decimal(value)
        return total, {**amounts, "delta": _text(total), "leakage": _text(self.subtotal(leakage, empty=None)),
                       "local_wages": _text(self.subtotal([r for r in self.ledger if r["mechanism"] == "local_wages"], empty=None)),
                       "unallocated_va": _text(unallocated) if total is not None else None,
                       "va_by_sector": {k: _text(v) for k, v in sorted(known_by_sector.items())},
                       "va_by_member": {k: _text(v) for k, v in sorted(known_by_member.items())},
                       "va_by_area": {k: _text(v) for k, v in sorted(known_by_area.items())}}


def _baseline(snapshot, year):
    reference = int(snapshot["year"])
    published = snapshot.get("baseline")
    if year == reference:
        raw, method = published, "Level PDRB ADHK 2010 pada tahun observasi snapshot."
    elif str(year) in snapshot.get("baselines", {}):
        raw, method = snapshot["baselines"][str(year)], "Seri pembanding tahunan yang dipatok pada snapshot."
    elif year > reference and snapshot.get("baseline_policy") == "constant_real":
        raw, method = published, f"Asumsi skenario: level riil tahun {reference} dipertahankan konstan."
    else:
        raw, method = None, f"Tidak tersedia level pembanding untuk {year}."
    value = None if raw is None else TypeAdapter(Quantity).validate_python(raw)
    return value, method


def calculate(snapshot: dict, projects: list[dict], facilities: list[dict]) -> dict:
    """Rebuild every year from the pinned baseline, with every active asset booked once."""
    with localcontext() as context:
        context.prec = 80
        return _calculate(snapshot, projects, facilities)


def _calculate(snapshot, project_inputs, facility_inputs):
    reference = TypeAdapter(Year).validate_python(snapshot.get("year"))
    projects = sorted((Project.model_validate(p) for p in project_inputs), key=lambda p: p.id)
    facilities = sorted((Facility.model_validate(f) for f in facility_inputs), key=lambda f: f.id)
    members = [*projects, *facilities]
    if len({m.id for m in members}) != len(members):
        raise ValueError("ID proyek dan aset fasilitas harus unik.")
    services = {}
    for p in projects:
        if p.service:
            key = (p.service.unit, p.service.existing_capacity, p.service.ranking_weights, p.service.catchment_id)
            if services.setdefault(p.service.id, key) != key:
                raise ValueError(f"{p.service.id}: unit, kapasitas eksisting atau aturan prioritas berbeda antarproyek.")
    for f in facilities:
        unit, existing, _, area = services.setdefault(f.service_id, (f.unit, f.existing_capacity, None, f.catchment_id))
        if unit != f.unit:
            raise ValueError(f"{f.id}: unit kapasitas fasilitas berbeda dari layanan {f.service_id}.")
        if existing is not None and f.existing_capacity is not None and existing != f.existing_capacity:
            raise ValueError(f"{f.id}: kapasitas eksisting harus konsisten pada layanan bersama.")
        if area and f.catchment_id and area != f.catchment_id:
            raise ValueError(f"{f.id}: wilayah layanan berbeda. Gunakan ID layanan terpisah.")
        if existing is None or area is None:
            services[f.service_id] = (unit, existing if existing is not None else f.existing_capacity,
                                       services[f.service_id][2], area or f.catchment_id)
    sites = {m.id: _site(m.location) for m in members}
    years = [reference]
    for m in members:
        years.extend([m.start_year, m.end_year, *m.financing, *(r.year for r in m.construction)])
    sectors = set(snapshot.get("sector_codes", get_args(Sector)))
    active_members = [*projects, *(f for f in facilities if f.selected)]
    annual = []
    for year in range(min(years), max(years) + 1):
        served, capacity, options = _allocate(projects, facilities, year)
        accounts = AnnualAccounts(year, sites, sectors)
        for m in active_members:
            for c in m.construction:
                if c.year == year:
                    accounts.construct(m, c)
            if year in m.financing:
                accounts.post(m, "financing", m.name, ZERO, m.financing[year],
                              "Komitmen pembiayaan tahun ini.", phase="pembiayaan")
            if not _active(m, year):
                continue
            if isinstance(m, Project) and m.simulation and m.simulation.valuation == "imported_delta":
                run = m.simulation
                delta = run.annual_delta.get(year) if run.price_base_year == 2010 else None
                if delta is None:
                    accounts.gap(m, "Dampak simulasi dalam ADHK 2010 belum tersedia untuk tahun ini.", primary=True)
                accounts.post(m, "simulation_delta", m.name, ZERO, delta,
                              "Selisih PDRB langsung dari skenario terpilih.", phase="simulasi",
                              channel="direct_va", source=f"{run.basis} · {run.run_id}")
                if m.service:
                    accounts.service_effect(m, served[m.id])
            elif isinstance(m, Project):
                accounts.project(m, served.get(m.id))
            else:
                accounts.operations(m, ZERO, m.external_output, ZERO, m.external_inputs, external_source=m.external_source)
            if m.operating_cost is not None:
                accounts.post(m, "operating_cost", m.name, ZERO, m.operating_cost,
                              "Biaya operasi tahunan; input antara yang sudah dibukukan tetap satu transaksi.")
            if m.labor_hours is not None:
                accounts.post(m, "labor_hours", "Pekerja", ZERO, m.labor_hours,
                              "Tambahan waktu kerja tahunan yang dilaporkan pengusul.", dimension="workers", unit="jam")
            if m.sector not in sectors:
                accounts.gap(m, "Petakan sektor ke kategori PDRB. NTB yang terukur masuk akun sektor belum teralokasi.")
        total, amounts = accounts.totals()
        allocations = [a for service in capacity for a in service["allocations"]]
        interactions = {key: None if any(a[key] is None for a in allocations) else
                        _text(sum((Decimal(a[key]) for a in allocations), ZERO))
                        for key in ("interaction_va", "capacity_enabled_va", "contention_va")}
        base, method = _baseline(snapshot, year)
        if base is None:
            accounts.gaps.append("Pembanding PDRB ADHK 2010 tahun ini belum tersedia.")
        level = None if None in (base, total) or accounts.incomplete_primary else base + total
        annual.append({"year": year, "baseline": _text(base), "scenario": _text(level), "baseline_method": method,
                       **amounts, **interactions, "delta_status": "partial" if accounts.incomplete_primary else "modelled_channels",
                       "capacity": capacity, "recommendations": options, "ledger": accounts.ledger, "gaps": accounts.gaps})
    return {"method_version": METHOD_VERSION, "unit": UNIT, "annual": annual, "locations": sites,
            "allocation_rule": "Prioritas kontraktual menaik; prioritas sama dibagi proporsional menurut permintaan.",
            "interaction_method": "NTB interaksi kapasitas adalah tambahan akibat fasilitas pada himpunan proyek yang sama ditambah perubahan akibat persaingan proyek untuk kapasitas eksisting. Kedua komponen sudah tercakup dalam NTB langsung.",
            "scope": "Perubahan NTB pada kanal yang dinilai. Upah, belanja, pembiayaan dan kapasitas fisik ditampilkan tersendiri.",
            "limitations": ["Hanya satu putaran pemasok dan konsumsi yang dilengkapi parameter.",
                            "Pengangguran, kemiskinan, ketimpangan dan IPM merupakan konteks statistik.",
                            "Kapasitas eksisting adalah kapasitas bebas dalam cakupan layanan dan satuan yang disepakati analis."]}
