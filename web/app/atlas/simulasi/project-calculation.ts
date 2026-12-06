import geography from "../../../../contracts/county/geography-index.json";
import type { IndirectYear } from "../../komponen/IndirectImpact";
import { indirectInput, portIndirectTest } from "../../komponen/IndirectInputs";
import type { EvidenceQuality } from "../../komponen/port-calibration";
import { rememberLiveImpact, type LiveImpact } from "../../komponen/LiveMacroImpact";
import { portExample } from "../../katalog/model";
import { indexBoundaries, pointDistribution, type Boundaries } from "../../katalog/spatial";
import { countyExtent, geographyVersion, type LonLat } from "../../wilayah-data/map-revc-contract";
import { portIllustrationActivity, portIllustrationName } from "./port-illustration";
import { buildPortPresentation, portPresentationName } from "./port-presentation";

const endpoint = "/api/v3/kendal/macro";
const districtNames = new Map(geography.kecamatan.map(row => [row.id, row.nama]));
const villageNames = new Map(geography.desa.map(row => [row.id, row.nama]));
const activePriceGap = "Studi PH1 memakai harga 2026. Nilai tambah setara harga konstan 2010 belum tersedia.";
const portJobsGap = "Studi PH1 belum menyediakan ekuivalen pekerjaan penuh waktu yang terverifikasi.";
const portTrickleGap = "Belum ada data transaksi pemasok, status UMKM, atau upah yang cukup untuk tahun ini.";
const amountsGap = "Lengkapi porsi belanja Kendal dan porsi nilai tambah langsung.";
const simpleOperationsGap = "Simulasi sederhana mencakup konstruksi pada tahun yang diisi.";

export type ProjectInput = {
  name: string; investment: string; workers: string; year: string;
  localShare: string; valueAddedShare: string; smeShare: string;
  supplierValueAddedShare?: string; supplierWageShare?: string; projectWageShare?: string;
  householdLocalSpendShare?: string;
  latitude?: number; longitude?: number;
};

export const defaultProjectInput: ProjectInput = {
  name: "", investment: "", workers: "", year: "2027", localShare: "60", valueAddedShare: "50", smeShare: "50",
};

export type ProjectMetric = {
  id: string; label: string; value: number | null; unit: string; status: "projected" | "recorded" | "unknown"; note?: string;
  quality?: EvidenceQuality;
};
export type ProjectLocalEffect = {
  id: string; name: string; districtName?: string; allocationShare?: number; metrics: ProjectMetric[];
};
export type ProjectYear = {
  year: number; macro: ProjectMetric[]; trickleDown: ProjectMetric[]; localEffects: ProjectLocalEffect[];
  districtEffects?: ProjectLocalEffect[]; unallocatedMetrics?: ProjectMetric[];
};
export type ProjectPort = {
  phaseId: string; constructionStartYear: number; operationYear: number; capacityTonnesPerYear: number;
  packageId: string; sourceTitle: string; sourcePublisher: string; sourceCoverage: string;
  capexBaseYear?: number; capexRealIdrBillion?: number; capexNominalIdrBillion?: number; costSourceId?: string;
};
export type ProjectSnapshot = {
  name: string; runId: string; snapshotId: string; priceBaseYear: number; geographyVersion?: string;
  defaultYear: number; years: ProjectYear[]; limitations: string[]; port?: ProjectPort; allocationNote?: string;
};

type Numeric = number | string | null;
type Annual = {
  year: number; pdrb_without_real_idr_billion: Numeric; pdrb_with_real_idr_billion: Numeric;
  pdrb_delta_real_idr_billion: Numeric; growth_delta_pp: Numeric;
  construction_net_fte_years: Numeric; operation_net_fte: Numeric;
  leakage_real_idr_billion: Numeric; local_hires: Numeric;
};
type AnnualInput = {
  year: number; spend_real_idr_billion: Numeric;
  local_share?: Numeric; value_added_share?: Numeric;
};
export type ProjectSimulationResult = Omit<LiveImpact, "years"> & {
  run_id: string; snapshot_id: string; years: Annual[]; limitations: string[];
  assumptions?: { construction: AnnualInput[]; operation: AnnualInput[] };
  micro?: { year: number };
};
type PortPreset = {
  example?: {
    id: string; name: string; package_id: string; capacity_tonnes_per_year: number;
    schedule: { phase_id: string; construction_start_year: number; operation_year: number };
    source: { title: string; publisher: string; coverage: string };
  };
};
type PortCostReference = {
  package_id: string; phase_id: string; base_year: number; source_id: string;
  capex_real_idr: Numeric; capex_nominal_idr: Numeric;
};
type IndirectKey = keyof IndirectYear["county"];
type RegionValues = NonNullable<ProjectSimulationResult["spatial"]>["years"][number]["county"];
type IndirectShares = Record<"sme_share" | "supplier_va_share" | "supplier_wage_share" |
  "project_wage_share" | "household_local_spend_share", number | undefined>;
type QuickAssumptions = { year: number; shares: IndirectShares };

const localFlowDefinitions = [
  ["supplier_sales", "supplierSales", "Penjualan pemasok Kendal", "suppliers"],
  ["sme_sales", "smeSales", "Penjualan UMKM pemasok Kendal", "suppliers"],
  ["supplier_va", "supplierValueAdded", "Nilai tambah pemasok Kendal", "suppliers"],
  ["household_total_income", "householdIncome", "Pendapatan rumah tangga", "payroll"],
  ["household_local_spending", "householdSpending", "Potensi belanja kembali di Kendal", "payroll"],
] as const satisfies readonly [IndirectKey, string, string, "suppliers" | "payroll"][];

function amount(value: Numeric | undefined): number | null {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function measure(id: string, label: string, raw: Numeric | undefined, unit: string, missing?: string, recorded = false, note?: string): ProjectMetric {
  const value = amount(raw);
  return { id, label, value, unit, status: value === null ? "unknown" : recorded ? "recorded" : "projected", note: value === null ? missing : note };
}

function enteredNumber(raw: string, label: string, min: number, max: number, optional = false) {
  const text = raw.trim();
  if (!text && optional) return undefined;
  const value = /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : NaN;
  if (!Number.isFinite(value) || value < min || value > max) {
    const format = new Intl.NumberFormat("id-ID");
    throw new Error(`${label} harus antara ${format.format(min)} dan ${format.format(max)}.`);
  }
  return value;
}

function enteredShare(raw: string | undefined, label: string) {
  const value = enteredNumber(raw ?? "", label, 0, 100, true);
  return value === undefined ? undefined : value / 100;
}

async function readJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...options });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    throw new Error(payload?.message ?? payload?.detail?.message ?? "Layanan simulasi belum tersedia. Coba lagi.");
  }
  return payload as T;
}

function simulate(body: object, signal?: AbortSignal, mode: "simulate" | "preview" = "simulate") {
  return readJson<ProjectSimulationResult>(endpoint + "/" + mode, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
}

function sitePoint(longitude?: number, latitude?: number): LonLat | undefined {
  if (longitude === undefined && latitude === undefined) return undefined;
  const [west, south, east, north] = countyExtent;
  if (longitude === undefined || latitude === undefined || !Number.isFinite(longitude) || !Number.isFinite(latitude)
      || longitude < west || longitude > east || latitude < south || latitude > north) {
    throw new Error("Pilih lokasi dalam area peta Kendal.");
  }
  return [longitude, latitude];
}

async function locate(point: LonLat | undefined, year: number, signal?: AbortSignal) {
  const boundaries = point ? await readJson<Boundaries>("/wilayah-data/desa.geojson", { signal }).catch(error => {
    if (signal?.aborted) throw error;
    return undefined;
  }) : undefined;
  const spatial = pointDistribution(point, boundaries ? indexBoundaries(boundaries) : []);
  if (point && spatial.method !== "point") {
    const districts = await readJson<Boundaries>("/wilayah-data/kecamatan.geojson", { signal });
    if (pointDistribution(point, indexBoundaries(districts)).method !== "point") {
      throw new Error("Koordinat berada di luar batas kecamatan Kendal. Pilih ulang lokasi pada peta.");
    }
  }
  const villageId = spatial.villages[0]?.id;
  const context = point ? { longitude: point[0], latitude: point[1], start_year: year,
    geography_version: boundaries ? geographyVersion : undefined,
    village_id: villageId, village_name: villageId ? villageNames.get(villageId) : undefined } : undefined;
  return { context, spatial };
}

function multiply(value: number | null, share: number | undefined) {
  if (value === 0 || share === 0) return 0;
  return value === null || share === undefined ? null : value * share;
}

function rounded(value: number | null) {
  return value === null ? null : Number(value.toFixed(6));
}

function firstRound(row: AnnualInput | undefined, shares: IndirectShares) {
  const spend = row ? amount(row.spend_real_idr_billion) : 0;
  const local = amount(row?.local_share);
  const valueAdded = amount(row?.value_added_share);
  const localSpending = multiply(spend, local ?? undefined);
  const supplier = multiply(localSpending, valueAdded === null ? undefined : 1 - valueAdded);
  const directVa = multiply(localSpending, valueAdded ?? undefined);
  const supplierVa = multiply(supplier, shares.supplier_va_share);
  const supplierIncome = multiply(supplierVa, shares.supplier_wage_share);
  const directIncome = multiply(directVa, shares.project_wage_share);
  const income = supplierIncome === null || directIncome === null ? null : supplierIncome + directIncome;
  return {
    supplier_sales: rounded(supplier), sme_sales: rounded(multiply(supplier, shares.sme_share)),
    supplier_va: rounded(supplierVa), household_total_income: rounded(income),
    household_local_spending: rounded(multiply(income, shares.household_local_spend_share)),
  };
}

function localFlows(values: Partial<IndirectYear["county"]> | undefined, unit: string, missing: string,
  coverage?: IndirectYear["import_coverage"], quality?: IndirectYear["county_quality"]) {
  return localFlowDefinitions.map(([key, id, label, importKind]) => {
    const imported = Boolean(coverage?.[importKind]);
    const recorded = imported && (key === "supplier_sales" || key === "sme_sales" || key === "household_total_income");
    const note = recorded ? "Jumlah tercatat dalam cakupan impor."
      : imported && key === "supplier_va" ? "Estimasi dari transaksi impor dan rasio BPS."
        : imported && key === "household_local_spending" ? "Estimasi dari upah impor dan asumsi porsi belanja." : undefined;
    return {...measure(id, label, values?.[key], unit, missing, recorded, note), quality:quality?.[key]};
  });
}

function directLocal(values: RegionValues, unit: string, portfolioGap?: string, jobGap?: string) {
  return [
    measure("pdrbDelta", "Nilai tambah langsung", values.pdrb_delta, unit, portfolioGap),
    measure("constructionJobs", "Pekerjaan konstruksi langsung", values.construction_fte_years, "FTE-tahun", jobGap),
    measure("operationJobs", "Pekerjaan operasi langsung", values.operation_fte, "FTE", jobGap),
  ];
}

export function snapshotFromResult(result: ProjectSimulationResult, fallbackName = "Usulan proyek", quick?: QuickAssumptions): ProjectSnapshot {
  const byMacro = new Map(result.years.map(row => [row.year, row]));
  const bySpatial = new Map(result.spatial?.years.map(row => [row.year, row]));
  const byIndirect = new Map(result.indirect?.years.map(row => [row.year, row]));
  const byConstruction = new Map(result.assumptions?.construction.map(row => [row.year, row]));
  const constructionYears = [...byConstruction.keys()];
  const operationYears = result.assumptions?.operation.map(row => row.year) ?? [];
  const activeYears = [...constructionYears, ...operationYears, ...(result.micro ? [result.micro.year] : [])];
  const importYears = result.indirect?.years.filter(row => row.import_coverage?.suppliers || row.import_coverage?.payroll).map(row => row.year) ?? [];
  const years = [...new Set([...byMacro.keys(), ...byIndirect.keys()])].sort((a, b) => a - b);
  const port = result.scenario_origin === "built_in_example";
  const unit = `Rp miliar ADHK ${result.price_base_year}`;
  const limitations = [...result.limitations];
  if (quick) {
    limitations.push(simpleOperationsGap);
    limitations.push("Penjualan pemasok diproyeksikan dari belanja Kendal setelah nilai tambah langsung. Penjualan UMKM termasuk dalam penjualan pemasok. Lokasi penerima perlu data transaksi.");
    limitations.push("Asumsi awal porsi belanja Kendal, nilai tambah, dan UMKM bersifat ilustratif.");
  }

  return {
    name: result.input.scenario_name ?? fallbackName,
    runId: result.run_id, snapshotId: result.snapshot_id, priceBaseYear: result.price_base_year,
    geographyVersion: (result.input.context as { geography_version?: string } | undefined)?.geography_version,
    defaultYear: quick?.year ?? Math.min(...(importYears.length ? importYears : activeYears.length ? activeYears : years)),
    limitations, allocationNote:result.input.indirect?.evidence_note,
    years: years.map(year => {
      const row = byMacro.get(year);
      const regional = bySpatial.get(year);
      const indirect = byIndirect.get(year);
      const sourceFlows = indirect?.county ?? (quick ? firstRound(byConstruction.get(year), quick.shares) : undefined);
      const pdrbGap = row ? port ? activePriceGap : amountsGap : "Tahun ini berada di luar periode simulasi makro.";
      const workGap = port ? portJobsGap : "Isi ekuivalen pekerjaan konstruksi pada tahun yang dipilih.";
      const flowGap = port ? portTrickleGap : "Data transaksi, upah, atau asumsi yang diperlukan belum tersedia.";
      const trickleDown = localFlows(sourceFlows, unit, flowGap, indirect?.import_coverage, indirect?.county_quality);
      function regionResults(level: "villages" | "districts") {
        const rows = new Map<string, ProjectLocalEffect>();
        for (const item of regional?.[level] ?? []) {
          const metrics = directLocal(item, unit, pdrbGap, workGap);
          rows.set(item.id, {id:item.id, name:item.name, allocationShare:item.weight,
            districtName:item.district_id ? districtNames.get(item.district_id) : undefined, metrics:quick ? metrics.slice(0, 2) : metrics});
        }
        for (const item of indirect?.[level] ?? []) {
          const existing = rows.get(item.id);
          const flows = localFlows(item.values, unit, flowGap, indirect?.import_coverage, item.quality_by_metric);
          rows.set(item.id, {id:item.id, name:item.name, allocationShare:existing?.allocationShare,
            districtName:item.district_id ? districtNames.get(item.district_id) : undefined, metrics:[...existing?.metrics ?? [], ...flows]});
        }
        return [...rows.values()];
      }
      const localEffects = regionResults("villages");
      const residual = [
        ...(regional ? directLocal(regional.unallocated, unit, pdrbGap, workGap).slice(0, quick ? 2 : 3) : []),
        ...((indirect || quick) ? localFlows(indirect?.unallocated ?? sourceFlows, unit, flowGap) : []),
      ];
      if (residual.some(metric => metric.value !== null && metric.value !== 0)) {
        localEffects.push({ id: "unallocated", name: "Belum teralokasi", metrics: residual });
      }

      return {
        year, localEffects, districtEffects:regionResults("districts"), unallocatedMetrics:residual,
        macro: [
          measure("pdrbWithout", "PDRB tanpa proyek", row?.pdrb_without_real_idr_billion, unit, pdrbGap),
          measure("pdrbWith", "PDRB dengan proyek", row?.pdrb_with_real_idr_billion, unit, pdrbGap),
          measure("pdrbDelta", "Selisih PDRB", row?.pdrb_delta_real_idr_billion, unit, pdrbGap),
          measure("growthDelta", "Selisih pertumbuhan ekonomi", row?.growth_delta_pp, "poin persentase", pdrbGap),
          measure("constructionJobs", "Pekerjaan konstruksi neto", row?.construction_net_fte_years, "FTE-tahun", workGap),
          measure("operationJobs", "Pekerjaan operasi neto", quick ? null : row?.operation_net_fte, "FTE", quick ? simpleOperationsGap : workGap),
        ],
        trickleDown: [
          ...trickleDown,
          measure("leakage", "Belanja ke luar Kendal", row?.leakage_real_idr_billion, unit, port ? portTrickleGap : amountsGap),
          measure("localHires", "Rekrutmen warga Kendal", row?.local_hires, "orang", "Perlu data rekrutmen dan domisili pekerja."),
        ],
      };
    }),
  };
}

export async function calculateProject(input: ProjectInput, signal?: AbortSignal): Promise<ProjectSnapshot> {
  const name = input.name.trim();
  if (!name || name.length > 120 || /[\x00-\x1f\x7f]/.test(name)) {
    throw new Error("Isi nama proyek, maksimal 120 karakter.");
  }
  const investment = enteredNumber(input.investment, "Investasi", 0, 1_000_000);
  if (!investment) throw new Error("Investasi harus lebih dari nol.");
  const year = enteredNumber(input.year, "Tahun", 2026, 2070);
  if (year === undefined || !Number.isInteger(year)) throw new Error("Isi tahun dengan angka bulat.");
  const workers = enteredNumber(input.workers, "Pekerjaan konstruksi", 0, 1_000_000, true);
  const local = enteredShare(input.localShare, "Porsi belanja Kendal");
  const valueAdded = enteredShare(input.valueAddedShare, "Porsi nilai tambah");
  const shares = {
    sme_share: enteredShare(input.smeShare, "Porsi UMKM"),
    supplier_va_share: enteredShare(input.supplierValueAddedShare, "Porsi nilai tambah pemasok"),
    supplier_wage_share: enteredShare(input.supplierWageShare, "Porsi upah pemasok"),
    project_wage_share: enteredShare(input.projectWageShare, "Porsi upah proyek"),
    household_local_spend_share: enteredShare(input.householdLocalSpendShare, "Porsi belanja rumah tangga di Kendal"),
  };
  const completeIndirect = Object.values(shares).every(value => value !== undefined);
  const percent = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 8, style: "percent" });
  const evidence = ([
    ["UMKM", shares.sme_share], ["NTB pemasok", shares.supplier_va_share], ["upah pemasok", shares.supplier_wage_share],
    ["upah proyek", shares.project_wage_share], ["belanja rumah tangga", shares.household_local_spend_share],
  ] as const).flatMap(([label, share]) => share === undefined ? [] : [label + " " + percent.format(share)]);
  const point = sitePoint(input.longitude, input.latitude);
  const location = await locate(point, year, signal);
  const construction = [{
    year, spend_real_idr_billion: investment, direct_fte_years: workers,
    local_share: local, value_added_share: valueAdded,
    evidence_note: !completeIndirect && evidence.length ? evidence.join(", ") : undefined,
  }];
  const indirect = completeIndirect ? { ...shares, distribution: [] } : undefined;
  const result = await simulate({ project_type: "investasi", scenario_kind: "project", scenario_name: name,
    growth_scenario: "base", end_year: year, construction, ...location, indirect }, signal);
  if (!signal?.aborted) rememberLiveImpact({
    ...result, years: result.years.map(row => ({year:row.year, growth_delta_pp:amount(row.growth_delta_pp)})),
  });
  return snapshotFromResult(result, name, { year, shares });
}

export async function calculatePort(signal?: AbortSignal, onStudyReady?: (snapshot: ProjectSnapshot) => void): Promise<ProjectSnapshot> {
  const preset = await readJson<PortPreset>(endpoint + "/snapshot", { signal });
  const example = preset.example;
  if (!example) throw new Error("Contoh Pelabuhan Kendal belum tersedia.");
  const schedule = example.schedule;
  const result = await simulate({ example_id: example.id, growth_scenario: "base", end_year: schedule.operation_year }, signal, "preview");
  const study = {
    ...snapshotFromResult(result, example.name), port: {
      phaseId: schedule.phase_id, constructionStartYear: schedule.construction_start_year, operationYear: schedule.operation_year,
      capacityTonnesPerYear: example.capacity_tonnes_per_year, packageId: example.package_id,
      sourceTitle: example.source.title, sourcePublisher: example.source.publisher, sourceCoverage: example.source.coverage,
    },
  };
  if (!signal?.aborted) onStudyReady?.(study);
  const cost = await readJson<PortCostReference>(endpoint + "/port-cost-reference", { signal }).catch(error => {
    if (signal?.aborted) throw error;
    return undefined;
  });
  if (!cost || cost.package_id !== example.package_id || cost.phase_id !== schedule.phase_id) return study;
  const real = amount(cost.capex_real_idr), nominal = amount(cost.capex_nominal_idr);
  return {...study, port:{...study.port, capexBaseYear:cost.base_year, costSourceId:cost.source_id,
    capexRealIdrBillion:real === null ? undefined : real / 1e9, capexNominalIdrBillion:nominal === null ? undefined : nominal / 1e9}};
}

export async function calculatePortIllustration(signal?: AbortSignal): Promise<ProjectSnapshot> {
  const { example } = await readJson<PortPreset>(endpoint + "/snapshot", { signal });
  if (!example) throw new Error("Kalender Pelabuhan Kendal belum tersedia.");
  const { construction_start_year: constructionYear, operation_year: operationYear } = example.schedule;
  const location = await locate(portExample.coordinate, constructionYear, signal);
  const schedule = (phase: keyof typeof portIllustrationActivity, year: number) => {
    const { spend, localShare, valueAddedShare, workers } = portIllustrationActivity[phase];
    return { year, spend_real_idr_billion: spend, local_share: localShare / 100, value_added_share: valueAddedShare / 100,
      [phase === "construction" ? "direct_fte_years" : "direct_fte"]: workers };
  };
  const result = await simulate({
    project_type: example.id === "pelabuhan-kendal" ? "pelabuhan" : example.id,
    scenario_kind: "project", scenario_name: portIllustrationName, growth_scenario: "base", end_year: operationYear,
    construction: [schedule("construction", constructionYear)], operation: [schedule("operation", operationYear)],
    indirect: indirectInput(portIndirectTest), ...location,
  }, signal, "preview");
  return snapshotFromResult(result, portIllustrationName);
}

let fixedPortLocation: Awaited<ReturnType<typeof locate>> | undefined;

export async function previewPortPresentation(signal?: AbortSignal) {
  const {payload} = buildPortPresentation();
  const location = fixedPortLocation ?? await locate(portExample.coordinate, portExample.startYear, signal);
  if (location.spatial.method === "point") fixedPortLocation = location;
  const result = await simulate({...payload, ...location}, signal, "preview");
  return {...result, years:result.years.map(row => ({...row, growth_delta_pp:amount(row.growth_delta_pp)}))};
}

export async function calculatePortPresentation(signal?: AbortSignal): Promise<ProjectSnapshot> {
  const result = await previewPortPresentation(signal);
  if (!signal?.aborted) rememberLiveImpact(result);
  return snapshotFromResult(result, portPresentationName);
}
