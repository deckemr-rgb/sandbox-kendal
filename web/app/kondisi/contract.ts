
import type { SitePatch } from "../kabupaten/site-editor-model";

export const endpoint = "/api/v3/kendal";
export const cutoffLabel = "30 November 2026";
export const number = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 2});

type Scalar = string | number | boolean | null;
export type Json = Scalar | Json[] | {[key: string]: Json};
type Evidence = {source_id: string; label?: string; locator?: string; evidence_class?: string; rights?: string; access?: string; url?: string};
type Status = {status?: string; reason_codes?: string[]; reason_code?: string | null};

export type SnapshotSeries = Status & {
  metric_id: string; label: string; unit: string; publisher?: string; source_id?: string; locator?: string;
  url?: string; sha256?: string; released_at?: string; coverage?: string; rights?: string;
  points: {year: number; value: string | number | null; status: string}[];
};
type SnapshotSource = {
  source_id: string; title?: string; publisher?: string; uri?: string; observed_from?: string; observed_to?: string;
  released_at?: string; accessed_at?: string; resolution_or_scale?: string; availability?: string;
  spatial_scope?: string; evidence_class?: string; rights?: string; license?: string;
};
type SnapshotLayer = Status & {
  layer_id: string; title?: string; thematic_group?: string; geography_scope?: string; attribution?: string;
  coverage_count_or_status?: number | string | null; coverage_denominator?: number | null; coverage_unit?: string;
  observed_period?: {source_id: string; observed_from?: string; observed_to?: string}[];
  precision?: {resolution_m?: string | null}; service_health?: string; missing_reason?: string;
  source_ids?: string[];
};
export type Snapshot = Status & {
  snapshot_id: string; cutoff_at: string; manifest_hash: string; geography_version?: string;
  layer_ids: string[]; layers: SnapshotLayer[]; sources: SnapshotSource[]; series?: SnapshotSeries[];
};

export type Assumption = Status & {
  value?: Json; lower?: Json; upper?: Json; reason?: string; rationale?: string; unit?: string;
  source_id?: string; evidence?: Evidence[]; source_ids?: string[]; evidence_class?: string;
  verification?: string; method?: string; owner?: string; pic?: string; phase_id?: string;
  range_position?: string | number | null; range_label?: string; case_id?: string; reported_source?: string;
};
export type ProgramCase = {id: string; phase_ids: string[]; depth_lws: -12 | -14 | null};
export type ScheduledPhase = {phase_id: string; construction_start_year: number; operation_year: number};
export type Program = {
  version: string; examples: {title: string; project_id: string}[]; model_base_date: string; scope_approved_at: string;
  price_basis: string; end_year: number; package_id: string; scenario_matrix: ProgramCase[];
  groups: {id: string; title: string; fields: string[]}[];
  prefill?: Record<string, Assumption>;
  schedules?: Record<string, ScheduledPhase[]>;
  assumptions?: {f1?: (Assumption & {assumption_id: string})[]; model?: (Assumption & {assumption_id: string})[]};
};
export type Groups = Record<string, Record<string, Json>>;
export type ProposalInput = {
  proposal_id: string; parent_version: number | null; case_id: string; groups: Groups;
  patches: SitePatch[]; shocks: Record<string, string | number>; clone_from?: string;
};
export type Proposal = ProposalInput & {version: number; proposal_ref: string};

type Quantity = string | number | null;
type Quantiles = {kind?: string; p10?: Quantity; p50?: Quantity; p90?: Quantity; q10?: Quantity; q50?: Quantity; q90?: Quantity};
export type Measure = Status & Quantiles & {
  metric_id?: string; unit?: string; value?: string | number | null; basis?: string; price_basis?: string;
  year?: number; phase_id?: string | null; geography_id?: string; beneficiary_group_id?: string;
  method_id?: string; source_ids?: string[]; assumption_ids?: string[]; evidence?: Evidence[];
  aggregation?: string; interval_kind?: string; interval?: Quantiles; roots_percent?: Quantity[];
};
export type Comparison = Omit<Measure, "value"> & {
  year: number; metric_id: string; baseline: Scalar; scenario: Scalar; delta: Scalar;
};
export type Annual = {year: number; [key: string]: Json};
export type Phase = {phase_id: string; construction_start_year?: number; operation_year?: number; end_year?: number};
type Risk = {
  dredging_by_phase?: Record<string, Measure & {engineering_stage_range?: Quantiles}>;
  sediment?: {annual?: Record<string, {monte_carlo?: {outcomes?: {delta_m3?: Measure}}}>};
};
type AuditRegister = Record<string, {status: string; count?: number}>;
type Impact = {
  metrics?: Measure[];
  diagnostics?: Record<string, Json> & {risk?: Risk; private_audit_register?: AuditRegister};
  ledger?: Record<string, Json>[];
  sensitivity?: (Measure & {values?: Partial<Record<"rendah" | "tengah" | "tinggi" | "low" | "base" | "high", Quantity>>})[];
};
type Policy = Measure & {dimension: string; responsible_party?: string; timing?: string; monitoring?: string;
  mitigation?: string; threshold?: Json; beneficiary?: string; burden?: string};
export type Result = Status & {
  finance?: {
    status?: string; case_id?: string; base_year?: number; price_mode?: string; method_id?: string; package_id?: string;
    metrics?: Record<string, Measure>; annual?: Annual[]; annual_evidence?: Evidence[];
    phases?: (Phase & {metrics?: Record<string, Measure>; evidence?: Evidence[]})[];
    published_reference?: {case_id?: string; metrics?: Record<string, Measure>};
    reconciliation?: (Status & {check_id?: string; item?: string; check?: string; evidence?: Evidence[]})[];
    sensitivity?: {scope: string; rate_unit_in_curves?: string; matched_schedule?: Record<string, Measure>;
      hold_phase3?: Record<string, Measure>; curves?: Record<string, Record<string, Json>[]>; tornado?: Record<string, Json>[]; evidence?: Evidence[]};
    capital_assets?: Record<string, Json>[]; capital_transactions?: Record<string, Json>[]; cargo_slices?: Record<string, Json>[];
    capital_transaction_status?: string;
    private_audit_register?: AuditRegister;
  };
  activity?: Impact; baseline_activity?: Impact; regional?: Impact; environment?: Impact;
  annual_comparison?: Comparison[]; phase_schedule?: Phase[]; end_year?: number;
  horizons?: (Status & {years: number; start_year: number; end_year: number; covered_years: number; metrics: Measure[]})[];
  policy?: Policy[]; forecast?: {status?: string; facility?: string; series?: Record<string, Json>; sources?: Record<string, Json>[]};
  evidence?: Evidence[];
};
export type Run = {run_id: string; proposal_ref: string; status: string; result?: Result | null; manifest?: Record<string, Json>};

export function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.map(formatValue).join(" · ");
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  return String(value).replace(/^(-?)(\d+)(\.\d+)?$/, (_, sign: string, whole: string, fraction?: string) =>
    (sign ? "−" : "") + new Intl.NumberFormat("id-ID").format(BigInt(whole)) + (fraction ? "," + fraction.slice(1) : ""));
}

export function formatMeasure(value: unknown, unit?: string) {
  const formatted = formatValue(value);
  if (formatted === "—" || !unit) return formatted;
  if (unit === "IDR") return "Rp" + formatted;
  return formatted + (unit === "%" ? "%" : " " + unit);
}

const statuses: Record<string, string> = {
  partial: "Sebagian tersedia", available: "Tersedia", missing_input: "Data belum tersedia", failed: "Gagal",
  not_applicable: "Tidak berlaku", computed: "Terhitung", recalculated: "Hitung ulang", imported: "Impor sumber",
  matched: "Cocok", variant: "Varian sumber", illustrative: "Ilustratif", historical: "Dalam cutoff",
  as_reported_by_fs: "Dilaporkan dalam FS", model_assumption: "Asumsi model", synthetic: "Sintetis",
  primary: "Bukti primer", derived: "Olahan", local_only: "Penggunaan lokal", open: "Terbuka",
  complete: "Lengkap", completed: "Selesai", queued: "Dalam antrean", running: "Sedang diproses",
  withheld: "Ditahan", restricted: "Terbatas", not_disclosed: "Ditahan", blocked: "Ditahan",
};
export const statusLabel = (status?: string) => status ? statuses[status] ?? status : "Belum diketahui";
export const codes = (point: Status) => [...new Set([...(point.reason_codes ?? []), ...(point.reason_code ? [point.reason_code] : [])])];

const cases: Record<string, string> = {
  "tanpa-program": "Tanpa program", aktivasi: "Tahap 1 · Aktivasi",
  "terminal-i-12": "Tahap 1–2 · −12 LWS", "terminal-i-14": "Tahap 1–2 · −14 LWS",
  "program-12": "Program 1–3 · −12 LWS di Tahap 2", "program-14": "Program 1–3 · −14 LWS di Tahap 2",
};
export const caseLabel = (id: string) => cases[id] ?? id;

export class RequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function read<T>(path: string, {body, signal}: {body?: unknown; signal?: AbortSignal} = {}): Promise<T> {
  const response = await fetch(endpoint + path, {cache: "no-store", signal, ...(body === undefined ? {} :
    {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)})});
  if (!response.ok) {
    if (response.status === 409) {
      const detail = await response.json().catch(() => ({})) as {code?: string};
      throw new RequestError(detail.code === "run_pending"
        ? "Run belum memiliki hasil tersimpan. Kirim lagi simulasi dengan versi dan seed yang sama."
        : "Versi berubah atau replay tidak tersedia. Buka versi yang dimaksud dan coba lagi.", 409);
    }
    if (response.status === 404) throw new RequestError("Endpoint atau versi yang diminta belum tersedia.", 404);
    if (response.status === 422 || response.status === 400 || response.status === 413) {
      const detail = await response.json().catch(() => ({})) as {fields?: Record<string, unknown>};
      const fields = Object.entries(detail.fields ?? {}).filter(([key, value]) =>
        /^[a-z0-9_$.]{1,110}$/i.test(key) && typeof value === "string" && value.length <= 180).slice(0, 3);
      const message = fields.length ? fields.map(([key, value]) => key + " · " + value).join(" ") :
        "Layanan menolak masukan. Periksa kasus, isian, dan ukuran perubahan tapak.";
      throw new RequestError(message, response.status);
    }
    throw new RequestError("Layanan Kendal sedang tidak tersedia. Coba lagi.", response.status);
  }
  return response.json() as Promise<T>;
}
export const checkedUrl = (url?: string) => url && /^https:\/\//i.test(url) ? url : undefined;
