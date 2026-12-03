export type Assumption = {
  assumption_id: string; variable_id: string; value: number | string | null;
  lower: number | string | null; upper: number | string | null; unit: string; price_basis?: string;
  range_position: string; rationale: string; source_ids: string[]; verification_status: string; valid_period: string;
};
export type Phase = { phase_id: string; construction_start_year: number; operation_year: number };
export type Scenario = {
  scenario_id: string; scenario_version: number; scenario_version_id: string; label: string;
  project_version: string; baseline_ref: string | null; snapshot_id: string; start_year: number;
  end_year: number; real_base_year: number; currency: string; price_mode: string;
  phase_schedule: Phase[]; option_depth_lws_m: number | null; assumptions: Assumption[];
  shocks: Record<string, number>; seed: number; cloned_from?: string | null;
};
export type Project = {
  project_id: string; project_version: string; label: string; location_ids: string[]; asset_ids: string[];
  cargo_slice_ids: string[]; phase_ids: string[]; annual_cashflow_inputs: Record<string, unknown>;
  permit_constraints: string[]; demo_scenarios?: Scenario[]; data_status?: string;
};
export type Source = {
  source_id: string; publisher: string; title: string; source_uri: string; locator: string; observed_period: string;
  release_date?: string; accessed_date: string; geography_id: string; original_unit: string; evidence_class: string;
  verification_status: string; license: string; access: string; sha256?: string; transformation?: string; version?: string;
};
export type Snapshot = {
  snapshot_id: string; source_records: Source[]; manifest_hash: string; license_scope: string;
  geography_version: string; acquired_at: string; publication_cutoff: string;
};
export type Metric = {
  metric_id: string; label: string; unit: string; domain: string; method_id: string;
  comparison_basis: string; aggregation: string; display_decimals: number; formula?: string;
};
export type Point = {
  metric_id: string; scenario_version_id?: string; geography_id: string; year?: number; period?: string;
  phase_id?: string; beneficiary_group_id?: string; unit: string; price_basis?: string | null;
  value: string | null; status: string; interval?: { kind: string; q10: string; q50: string; q90: string };
  source_ids: string[]; assumption_ids: string[]; method_id: string; reason_codes?: string[]; reason_code?: string | null;
};
export type Decision = {
  dimension: string; status: string; reason: string; conditions: string[]; responsible_party: string; monitoring: string[];
};
export type Comparison = {
  run_id: string; baseline_ref: string; scenario_ref: string; series: Point[]; decision_metrics: Point[];
  financing: Record<string, unknown>; distribution: Record<string, unknown>; risks: Record<string, unknown>;
  missing_evidence: string[]; reconciliation: Record<string, unknown>; provenance: Record<string, unknown>; decisions: Decision[];
};
export type Bundle = {
  run_id: string; status: "partial" | "succeeded"; baseline_ref: string; scenarios: Scenario[];
  comparisons: Comparison[]; provenance: Record<string, unknown>;
};
export type RunInput = { baseline_ref: string; scenario_version_ids: string[]; retry_of?: string };
export type Run = { run_id: string; status: "queued" | "running" | "partial" | "succeeded" | "failed"; attempt: number;
  input_hash: string; error?: Envelope | null; };
export type Envelope = { code: string; message: string; fields: Record<string, string>; run_id?: string };

export class ApiError extends Error {
  constructor(readonly details: Envelope, readonly status: number) { super(details.message); }
}

export async function api<T>(path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/v1/" + path, {
    cache: "no-store", signal,
    ...(data === undefined ? {} : { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    throw new ApiError({
      code: payload?.code ?? "response_error",
      message: payload?.message ?? `Layanan belum dapat dibaca (HTTP ${response.status}).`,
      fields: payload?.fields ?? {},
    }, response.status);
  }
  return payload as T;
}

export const id = encodeURIComponent;
export const runPath = (runId: string) => "runs/" + id(runId);
export const versionPath = (ref: string) => {
  const marker = ref.lastIndexOf("@");
  return "scenarios/" + id(ref.slice(0, marker)) + "/versions/" + id(ref.slice(marker + 1));
};
export const indexMetrics = (catalog: Metric[]) => Object.fromEntries(catalog.map(row => [row.metric_id, row]));
export type Catalog = ReturnType<typeof indexMetrics>;
export const scenarioLabel = (scenarios: Scenario[], ref: string) =>
  scenarios.find(row => row.scenario_version_id === ref)?.label ?? ref;
export const phases = ["PH1", "PH2", "PH3"];
export const phaseNames: Record<string, string> = { PH1: "Aktivasi", PH2: "Terminal peti kemas tahap I", PH3: "Terminal peti kemas tahap II" };
export const phaseLabel = (phase?: string) => phase ? "Tahap " + phase.slice(2) : "Agregat";
export const geographies: Record<string, string> = {
  "33.24": "Kabupaten Kendal", "33.25": "Kabupaten Batang", "33.74": "Kota Semarang",
  "33": "Jawa Tengah", "33-rest": "Jawa Tengah di luar Kendal", "outside-33": "Luar Jawa Tengah",
  "ID-rest": "Luar Jawa Tengah", ID: "Indonesia",
};
export const geoLabel = (geo: string) => geographies[geo] ?? geo;

export const assumptionNames: Record<string, string> = {
  discount_rate: "Tingkat diskonto finansial", economic_discount_rate: "Tingkat diskonto ekonomi",
  demand_multiplier: "Pengali permintaan", capex_multiplier: "Pengali belanja modal", fx_multiplier: "Pengali kurs",
  sedimentation_multiplier: "Pengali sedimentasi", local_content: "Kandungan lokal",
  coastal_risk_multiplier: "Pengali risiko pesisir", tariff_teu_idr: "Tarif peti kemas",
  tariff_bulk_idr: "Tarif muatan curah", committed_funding_idr: "Dana berkomitmen", debt_share: "Porsi utang",
  baseline_growth: "Pertumbuhan pembanding", alternate_public_spend_idr: "Belanja publik alternatif",
  operation_delay_years: "Keterlambatan operasi", public_mitigation_idr: "Biaya mitigasi publik",
};
export const statuses: Record<string, string> = {
  queued: "Dalam antrean", running: "Sedang dihitung", partial: "Hasil parsial", failed: "Komputasi gagal",
  succeeded: "Hasil tersedia", illustrative: "Ilustratif", missing_input: "Data belum cukup",
  not_applicable: "Tidak berlaku", computed: "Terhitung", conditional: "Bersyarat", constrained: "Ada kendala", synthetic: "Sintetis",
  verified: "Terverifikasi", unverified: "Belum terverifikasi", observation: "Observasi primer", needs_review: "Perlu ditinjau",
  derived: "Data olahan", draft_quote: "Kutipan draf", assumption: "Asumsi analis",
};
export const statusLabel = (status: string) => statuses[status] ?? status.replaceAll("_", " ");
export const reasons: Record<string, string> = {
  SYNTHETIC_INPUT: "Input sintetis", INPUT_MISSING: "Input belum tersedia", LAYER_UNAVAILABLE: "Layer spasial belum tersedia",
  PARTIAL_INVENTORY_SCOPE: "Cakupan emisi parsial",
  HORIZON_TRUNCATED: "Horizon terpotong", ANNUAL_COVERAGE_MISSING: "Seri tahunan belum lengkap",
  NO_DEBT_SERVICE: "Skenario tanpa layanan utang", NO_EQUITY_CASHFLOW: "Arus kas ekuitas belum tersedia",
  IRR_NON_UNIQUE: "Ada beberapa akar IRR", IRR_NO_ROOT: "IRR tidak terdefinisi",
  STRESS_FACTORS_UNAVAILABLE: "Faktor untuk skenario stres belum tersedia",
  OUTCOME_INCOMPLETE_ACROSS_DRAWS: "Sebagian penarikan tidak menghasilkan nilai ini",
  HABITAT_BASELINE_MISSING: "Data pembanding habitat belum tersedia",
};
export const reasonLabel = (reason: string) => reasons[reason] ?? reason;
export const priceLabel = (basis?: string | null) => basis ? basis.replace("IDR real ", "IDR riil ") : "—";
export const errorText = (error: unknown) => error instanceof ApiError ? error.message : "Sambungan layanan terputus. Coba lagi.";
const formatters = new Map<string, Intl.NumberFormat>();
export function amount(value: string | number | null | undefined, decimals = 0, useGrouping = true) {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
  const key = String(decimals) + (useGrouping ? ':grouped' : ':plain');
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("id-ID", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, roundingMode: "halfExpand", useGrouping });
    formatters.set(key, formatter);
  }
  // Intl accepts decimal strings without a lossy conversion to IEEE-754.
  return (formatter.format as (input: string | number) => string)(value);
}
export const scenarioPrice = (s: Scenario) => `${s.currency} ${s.price_mode === "real" ? "riil" : s.price_mode} ${s.real_base_year}`;
export const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const display = (value: unknown): string =>
  value == null ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);
type ActualPhase = Omit<Phase, "construction_start_year"> & { construction_start_year?: number };
export function actualSchedule(c: Comparison): ActualPhase[] {
  const raw = c.reconciliation.actual_schedule ?? c.financing.actual_schedule ?? c.provenance.actual_schedule ?? c.financing.schedule;
  const rows = Array.isArray(raw) ? raw : Object.entries(object(raw)).map(([phase, row]) => ({ phase_id: phase, ...object(row) }));
  return rows.filter(row => row && typeof row === "object" && typeof row.phase_id === "string" && Number.isInteger(row.operation_year))
    .map(row => ({ phase_id: row.phase_id, operation_year: row.operation_year,
      construction_start_year: Number.isInteger(row.construction_start_year) ? row.construction_start_year : undefined }));
}
export type Horizon = { years: number; start_year: number; end_year: number; covered_years: number;
  reason_code?: string | null; metrics: Point[]; };
export function horizonsFor(c: Comparison): Horizon[] {
  const windows = c.reconciliation.horizons;
  return Array.isArray(windows) ? windows.filter(row =>
    row && [5, 10, 20, 30].includes(row.years) && Number.isInteger(row.covered_years) && Array.isArray(row.metrics)) : [];
}
export function commonBasis(s: Scenario, baseline: Scenario) {
  return s.baseline_ref === baseline.scenario_version_id && ["project_version", "snapshot_id", "start_year", "end_year", "real_base_year", "currency", "price_mode", "seed"]
    .every(key => s[key as keyof Scenario] === baseline[key as keyof Scenario]);
}
export function publicWebLink(value: string) {
  try { return ["http:", "https:"].includes(new URL(value).protocol) ? value : null; }
  catch { return null; }
}
