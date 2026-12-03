
import type { Dimension, Geography, sectors } from "./projection";

export const countyApi = "/api/v2/county";
export const kinds = { baseline: "Tanpa proyek", plan: "Kasus rencana", stress: "Uji tekanan" };
export type Kind = keyof typeof kinds;

export const inputGroups = {
  finance: {
    capex_idr: ["CAPEX · Rp", 1e15],
    opex_idr: ["OPEX per tahun · Rp", 1e15],
    revenue_idr: ["Pendapatan per tahun · Rp", 1e15],
    committed_idr: ["Dana terkomitmen · Rp", 1e15],
    funding_year: ["Tahun dana tersedia", 2150, 1900],
    discount_rate: ["Diskonto riil · fraksi 0–1", 1],
    mitigation_cost_idr: ["Biaya mitigasi per tahun · Rp", 1e15],
  },
  drivers: {
    construction_fte_years: ["Pekerjaan konstruksi · FTE-tahun", 1e15],
    operation_fte: ["Pekerjaan operasi · FTE", 1e15],
    direct_va_idr: ["Nilai tambah langsung per tahun · Rp", 1e15],
    public_alternative_va_idr: ["Nilai tambah alternatif publik per tahun · Rp", 1e15],
    public_alternative_start_year: ["Awal manfaat alternatif publik", 2150, 1900],
    public_alternative_end_year: ["Akhir manfaat alternatif publik", 2150, 1900],
    procurement_idr: ["Belanja pemasok per tahun · Rp", 1e15],
    local_share: ["Porsi belanja lokal · fraksi 0–1", 1],
    supplier_va_share: ["Porsi nilai tambah pemasok · fraksi 0–1", 1],
    activity_units: ["Volume kegiatan per tahun", 1e15],
    emission_factor: ["Faktor emisi · tCO₂e per unit", 1e15],
    mitigation_share: ["Pengurangan emisi · fraksi 0–1", 1],
    land_ha: ["Luas lahan · ha", 1e15],
    radius_km: ["Radius distribusi · km", 100],
    demand_multiplier: ["Pengali permintaan", 3],
  },
} as const;
type InputKey = keyof typeof inputGroups.finance | keyof typeof inputGroups.drivers;
type AlternativeCalendar = "public_alternative_start_year" | "public_alternative_end_year";
export type Inputs = Record<Exclude<InputKey, AlternativeCalendar>, number | null>
  & Partial<Record<AlternativeCalendar, number | null>>;

export type ScenarioDraft = {
  scenario_id: string;
  project_id: string;
  label: string;
  sector: keyof typeof sectors;
  village_id: string;
  kind: Kind;
  baseline_ref: string | null;
  start_year: number;
  operation_year: number;
  end_year: number;
  life_years: number;
  real_base_year: number;
  currency: "IDR";
  price_mode: "real";
  inputs: Inputs;
  source_ids: string[];
  input_evidence?: Partial<Record<keyof Inputs, { source_id: string; date: string; value?: number }>>;
  clone_from?: string;
};
export type Scenario = ScenarioDraft & { version: number; scenario_ref: string };
export type RunRequest = { baseline_ref: string; scenario_refs: string[] };
export type Measure = {
  value: string | null;
  status: "illustrative" | "computed" | "missing_input" | "not_applicable";
  reason_codes: string[];
  source_ids?: string[];
};
export type Measures = Record<string, Measure>;
export type Source = {
  source_id: string;
  title: string;
  evidence_class: string;
  verification_status: string;
  date?: string;
  license?: string;
  uri?: string;
};
export type Metric = {
  metric_id: string;
  category: Dimension | "financial";
  label: string;
  unit: string;
  spatial: boolean;
  horizon_rule: string;
  method_id: string;
  input_keys?: (keyof Inputs)[];
};
export type Metadata = { contract_version: string; metrics: Metric[]; sources: Source[]; geography_version: string | null };
export type RunContext = { run_id: string; metrics: Metric[]; geography: Geography; geography_hash: string; geography_version: string };
export type Spatial = {
  county: Measures;
  districts: Record<string, Measures>;
  villages: Record<string, Measures>;
  unallocated: Measures;
  outside: Measures;
};
export type Comparison = {
  scenario_ref: string;
  annual: { year: number; values: Measures; baseline_values: Measures; scenario_values: Measures }[];
  spatial: Record<string, Spatial>;
  summary: Measures;
  horizons: { years: number; from_year: number; through_year: number | null; covered_years: number; values: Measures }[];
  policy: { dimension: string; status: string; reason: string; conditions: string[] | string; responsible_party: string; monitoring: string[] | string }[];
  forecast: { status: string; method: string; reason: string; lower_multiplier: string | number | null; upper_multiplier: string | number | null; model_card?: unknown };
  reconciliation: {
    sensitivity?: { factor: string; label: string; summary: Measures }[];
    switches?: { factor: string; unit: string; criterion: string; threshold: Measure }[];
    funding_evidence?: Measures;
    financing?: { year: number; cashflow: Measure; committed: Measure; balance_before_funding: Measure; balance_after_funding: Measure }[];
    intervals?: Record<string, Record<string, { status: string; lower: Measure; upper: Measure }>>;
    financial_basis?: { funding_year: number | null; funding_beyond_calendar: boolean };
    [key: string]: unknown;
  };
};
export type RunBundle = {
  run_id: string;
  status: string;
  scenarios: Scenario[];
  baseline_ref: string;
  comparisons: Comparison[];
  manifest: {
    input_hash: string;
    result_hash: string;
    contract_version: string;
    model_version: string;
    code_ref: string;
    geography_version: string;
    geography_hash: string;
    source_ids: string[];
    sources: Source[];
  };
};
export type Replay = { run_id: string; input_hash: string; result_hash: string; matches: boolean };
export type ExportFormat = "json" | "csv" | "html";

export class CountyError extends Error {
  constructor(message: string, readonly fields: Record<string, unknown> = {}) {
    super(message);
  }
}

export const requestBody = (body?: object): RequestInit => ({
  method: "POST",
  ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
});
export const runPath = (id: string) => "/runs/" + encodeURIComponent(id);

async function countyResponse(path: string, options?: RequestInit) {
  const res = await fetch(countyApi + path, { cache: "no-store", ...options });
  if (res.ok) return res;
  const error = await res.json().catch(() => null) as { message?: string; fields?: Record<string, unknown> } | null;
  throw new CountyError(error?.message ?? "Layanan Kabupaten tidak dapat memproses permintaan (HTTP " + res.status + ").", error?.fields);
}

export async function countyGet<T>(path: string, options?: RequestInit): Promise<T> {
  return (await countyResponse(path, options)).json();
}

export async function downloadRun(id: string, format: ExportFormat) {
  const res = await countyResponse(runPath(id) + "/export/" + format);
  const url = URL.createObjectURL(await res.blob());
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = id + "." + format;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function compatible(base: Scenario, option: Scenario) {
  return option.kind !== "baseline" && option.baseline_ref === base.scenario_ref &&
    option.project_id === base.project_id && option.sector === base.sector &&
    option.village_id === base.village_id && option.start_year === base.start_year && option.end_year === base.end_year &&
    option.real_base_year === base.real_base_year && option.currency === base.currency && option.price_mode === base.price_mode;
}

export function latestVersions(scenarios: Scenario[]) {
  return [...new Map(scenarios.slice().sort((a, b) => a.version - b.version).map(s => [s.scenario_id, s])).values()];
}

export function placeName(id: string, geo?: Geography) {
  const place = geo?.desa.find(row => row.id === id);
  return place ? place.kind + " " + place.nama : id;
}

export function errorText(error: unknown) {
  return error instanceof CountyError ? error.message : "Koneksi gagal. Coba lagi.";
}

export const resultStatus: Record<string, string> = {
  partial: "Hasil parsial", succeeded: "Selesai", completed: "Selesai",
  computed: "Terhitung", illustrative: "Ilustratif", missing_input: "Data kurang", not_applicable: "Tidak berlaku",
  synthetic: "Sintetis", observation: "Observasi", observed: "Observasi", estimate: "Estimasi", estimated: "Estimasi",
  simulation: "Simulasi", simulation_input: "Asumsi pengusul", assumption: "Asumsi", fallback: "Fallback", conditional: "Bersyarat",
  verified: "Terverifikasi", unverified: "Belum terverifikasi", pass: "Memenuhi", fail: "Belum memenuhi",
};

const displayFormats = {
  compact: new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }),
  exact: new Intl.NumberFormat("id-ID", { maximumFractionDigits: 20 }),
};

export function formatNumber(value: number | string, exact = false) {
  const formatter = exact ? displayFormats.exact : displayFormats.compact;
  // Intl's decimal-string overload retains the stored precision without binary conversion.
  const rendered = (formatter.format as (decimal: number | string) => string)(value);
  if (!exact && (rendered === "0" || rendered === "-0") && /[1-9]/.test(String(value))) {
    return String(value).startsWith("-") ? ">−0,01" : "<0,01";
  }
  return rendered;
}
