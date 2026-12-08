export const api = "/api/v3/kendal/portfolio";
export type Amount = number | string;
export type Policy = "observed_only" | "constant_real";
export type Location = { area_id?: string; longitude?: number; latitude?: number; geometry?:Record<string,unknown> };
export type Build = { year: number; capex: Amount; local_share?: Amount; va_share?: Amount; source?: string };
export type GeographyShares = Record<string, Record<string, Amount>>;
export type Asset = {
  id: string; name: string; location: Location; start_year: number; end_year: number;
  sector?: string; source?: string; construction?: Build[]; allocations?: GeographyShares;
  financing?: Record<string, Amount>; labor_hours?: Amount; operating_cost?: Amount; local_production_share?: Amount;
  supplier_sector?:string; household_sector?:string;
};
export type Service = {
  id: string; unit: string; existing_capacity: Amount; demand?: Amount; demand_by_year?: Record<string, Amount>; production_area_id?:string; units_per_activity?: Amount; priority: number;
  reference_served: Amount; va_per_extra_unit?: Amount; source?: string;
  ranking_weights?: {coverage:Amount;capex:Amount;operating_cost:Amount}; catchment_id?:string;
};
export type Project = Asset & {
  simulation?: {valuation?:"imported_delta"|"portfolio_inputs"; run_id:string; snapshot_id:string; basis:string; assumptions?:Record<string,unknown>; selected_year:number; price_base_year:number; annual_delta:Record<string,Amount|null>};
  kind: string; service?: Service; activity_unit?: string; activity_before?: Amount; activity_after?: Amount; unit_price?: Amount;
  output_before?: Amount; output_after?: Amount; inputs_before?: Amount; inputs_after?: Amount;
  local_purchases?: Amount; supplier_va_share?: Amount; local_wages?: Amount; household_spend_share?: Amount;
  household_local_share?: Amount; household_va_share?: Amount; displacement_va?: Amount;
};
export type Facility = Asset & {
  service_id: string; unit: string; added_capacity: Amount; selected: boolean;
  operating_cost?: Amount; external_output?: Amount; external_inputs?: Amount; external_source?: string;
};
export type Snapshot = {
  snapshot_id: string; year: number; baseline: Amount; source_url: string; region_code: string;
  job_id: string; published_at: string; observations: number; manifest_sha256: string;
  coverage: { filled?: number; partial?: number; missing?: number; total?: number; groups?: unknown; reason?: string };
  source_title?:string; pointer?:string; revision?:string; status?:string; years?:number[]; cutoff?:string|null; package_observations?:number;
  revisions?:{year:number;previous:Amount;current:Amount;delta:Amount;previous_release:string;current_release:string}[];
  issues?:{source:string;status:string;detail:string}[];
};
export type Job = { id: string; status: string; snapshot_id?: string; message?: string };
export type Ledger = {
  project_id: string; recipient: string; mechanism: string; phase?: string; before: Amount | null; after: Amount | null;
  delta: Amount | null; unit: string; year: number; source?: string; assumption?: string;
  origin?: string; destination?: string; allocation?: Record<string, Amount>;
};
export type Capacity = {
  service_id: string; unit: string; demand: Amount; available: Amount; served: Amount; unmet: Amount; remaining: Amount;
  allocations: {project_id: string; demand: Amount; served: Amount; unmet: Amount; demand_basis?:string; interaction_va?:Amount|null}[];
};
export type Recommendation = {
  facility_id: string; name: string; service_id: string; unit: string; selected: boolean;
  covered: Amount; capacity_enabled_va?: Amount|null; remaining_gap: Amount; capex?: Amount | null; operating_cost?: Amount | null; rank?: number;
  added_capacity?: Amount; rank_basis?: string; source?: string; reason?:string;
};
export type Annual = {
  year: number; baseline: Amount | null; baseline_method?: string; scenario: Amount | null; delta: Amount | null;
  direct_va: Amount | null; supplier_va: Amount | null; household_va: Amount | null; facility_va: Amount | null;
  displacement_va: Amount | null; construction_va: Amount | null; ledger: Ledger[]; capacity: Capacity[];
  delta_status?:string; leakage?: Amount | null; unallocated_va?: Amount | null; local_wages?: Amount | null;
  interaction_va?: Amount | null; capacity_enabled_va?:Amount|null; contention_va?:Amount|null; va_by_area?: Record<string,Amount>;
  recommendations: Recommendation[]; gaps: string[];
};
export type Result = {annual: Annual[]; method_version?: string};
export type Draft = {snapshot_id: string; projects: Project[]; facilities: Facility[]; baseline_policy: Policy};
export type Summary = {
  id: string; parent_id: string | null; snapshot_id: string; created_at: string;
  marginal_delta: Amount | null; marginal_year?: number;
};
export type Computed = {result: Result; parent_id?: string | null; marginal_by_year?: Record<string, Amount | null>;
  facility_comparison?: Record<string, {projects_only: Amount | null; with_facilities: Amount | null; difference: Amount | null}>};
export type Version = Summary & Draft & Computed;
export type State = { snapshots: Snapshot[]; versions: Summary[]; head: Version | null; collection?: Job | null };
export class PortfolioError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(api + path, { cache: "no-store", ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || data == null) {
    const detail = data?.detail ?? data?.message;
    const reason = typeof detail === "string" ? detail : Array.isArray(detail)
      ? detail.map(row => [row.loc?.slice(1).join("."), row.msg].filter(Boolean).join(" · ")).join(", ")
      : detail?.message ?? detail?.code;
    throw new PortfolioError(reason ?? `Layanan portofolio mengembalikan HTTP ${response.status}.`, response.status);
  }
  return data;
}
export const post = (body?: unknown): RequestInit => ({ method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body ?? {}) });
const numbers = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 4});
export function number(value?: Amount | null) {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
  return numbers.format(Number(value));
}
export function vintageDate(value?: string) {
  if (!value) return "Tanggal belum tersedia";
  const date = new Date(value.length === 10 ? value + "T12:00:00+07:00" : value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString("id-ID",{day:"numeric", month:"short",year:"numeric",timeZone:"Asia/Jakarta"});
}
export function short(id: string | null | undefined) { return id ? id.slice(0,15) : "Awal"; }
export function draftFrom(head: Version | null, snapshot?: string): Draft {
  return { snapshot_id:head?.snapshot_id ?? snapshot ?? "", projects:head?.projects ?? [], facilities:head?.facilities ?? [], baseline_policy:head?.baseline_policy ?? "observed_only" };
}
