export type EvidenceQuality = "high" | "limited" | "low" | "missing";
export const qualityLabels: Record<EvidenceQuality, string> = {
  high: "Tinggi", limited: "Terbatas", low: "Rendah", missing: "Belum cukup",
};
export const qualityColors: Record<EvidenceQuality, string> = {
  high: "#50d9a4", limited: "#77b8f4", low: "#f2a453", missing: "#697481",
};
export type CalibrationSource = {
  id: string; title: string; publisher: string; period: string; scope: string; use: string; url?: string | null; sha256?: string | null;
};
export type PortCalibration = {
  id: string; profile_hash: string; as_of: string; sources: CalibrationSource[];
  benchmarks: Record<"construction" | "operation", {sector: string; activity: string; direct_va_share: number; supplier_va_share: number}>;
  context: {kendal_umkm_2024: number; formal_net_monthly_wage_2025_idr: number; umk_2027_idr: number};
  references?: {small_industries: Record<string, number>; population_districts: Record<string, number>; population_villages: Record<string, number>};
};
