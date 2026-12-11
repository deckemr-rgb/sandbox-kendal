"use client";
// Klien API v4 Kendal dan label bahasa Indonesia untuk UI Sistem 1 (KS-32).
// UI hanya memanggil /api/v4/kendal/* (rewrite di next.config.ts): mock/fixture sekarang, layanan nyata nanti.
import { useCallback, useEffect, useRef, useState } from "react";

export const API_V4 = "/api/v4/kendal";
export const DEFAULT_SNAPSHOT = "snap-sintetis-0001";
export const DEFAULT_ZONE = "33.24.01.2001";
export const DEFAULT_RULE_VERSION = "aturan-sintetis-1";
export const DEFAULT_POLICY_VERSION = "policy-sintetis-1";

export type Family = "pendidikan" | "kesehatan" | "pasar_rakyat" | "pemerintahan" | "pelayanan_sosial" | "budaya" | "olahraga" | "keselamatan" | "kebencanaan" | "transportasi" | "utilitas" | "rth";
export type DataQuality = "terverifikasi" | "diestimasi" | "sintetis" | "tidak_ada";
export type ResultStatus = "computed" | "illustrative" | "missing_input" | "not_applicable" | "failed";
export type ObservedStatus = "teramati" | "diestimasi" | "asumsi";
export type CauseCode = "jauh" | "terhalang" | "jadwal" | "penuh" | "penyebab_belum_dapat_ditentukan";
export type CheckStatus = "lolos" | "gagal" | "perlu_verifikasi";

export interface CatalogFamily { family_id: Family; label: string; support_level: number; subtypes: string[]; source_ids: string[] }
export interface CatalogResponse { families: CatalogFamily[] }
export interface CoverageCell { status: "tersedia" | "sebagian" | "belum_tersedia"; count: number | null; reason_codes: string[] }
export const COVERAGE_COLUMNS = ["inventory", "coordinates", "capacity", "schedule", "usage", "network", "hazard", "cost"] as const;
export type CoverageColumn = (typeof COVERAGE_COLUMNS)[number];
export type CoverageRow = {
  family_id: Family; subtype: string; support_level: number;
  evidence_class: "observation" | "derived" | "draft_quote" | "assumption" | "synthetic";
  blockers: string[]; alt_sources: string[]; source_ids: string[];
} & Record<CoverageColumn, CoverageCell>;
export interface CoverageResponse { snapshot_id: string; rows: CoverageRow[] }
export interface EntrancePoint { lon: number; lat: number; geocode_confidence: number | null }
export interface FacilityAsset {
  asset_id: string; snapshot_id: string; name: string; entrance_points: EntrancePoint[]; admin_code: string;
  observed_status: ObservedStatus; geo_status: string; source_ids: string[]; building_id?: string | null;
  conflicts?: { attribute: string; values: string[]; source_ids: string[] }[];
}
export interface FacilitiesResponse { items: FacilityAsset[]; total: number }
export interface ServiceUnit {
  service_id: string; asset_id: string; family_id: Family; subtype: string;
  capacity: { kind: string; value: string; unit: string; period: string; effective_from: string; effective_to: string | null } | null;
  schedule: { day: string; open: string; close: string }[] | null;
  target_groups: string[]; verified_at: string | null; status: "aktif" | "tutup_sementara" | "tidak_beroperasi" | "tidak_diketahui";
  reason_codes: string[]; source_ids: string[];
}
export interface SourceRecord { source_id: string; title: string; accessed_date: string; license: string }
export interface FacilityDetail { asset: FacilityAsset; services: ServiceUnit[]; sources: SourceRecord[] }
export interface Gap {
  zone_id: string; family_id: Family; group_id: string; need: number | null; effective_access: number | null; target: number | null;
  gap_pp: number | null; unit: string; data_quality: DataQuality; status: ResultStatus;
}
export interface Cause { zone_id: string; family_id: Family; cause_code: CauseCode; missing_fields: string[]; measured: Record<string, number> | null; comparator: string | null; data_quality: DataQuality }
export interface Affected { scope_id: string; households: number; tenants: number; owners: number; businesses: number; local_services: number; livelihood_networks: number; as_of: string; source_ids: string[] }
export interface Alternative {
  alt_id: string; diagnosis_id: string; kind: "tanpa_proyek" | "operasional" | "aset_tersedia" | "jaringan" | "revitalisasi" | "bangunan_baru";
  site_candidate_id?: string | null; relocation: "tanpa" | "berpotensi"; costs: Record<string, string | null>; benefits: Record<string, number | null>;
  excluded_reasons: string[]; affected?: Affected | null;
}
export interface PriorityEntry {
  rank: number; zone_id: string; family_id: Family; target_population: number | null; gap_pp: number | null; weight: number; score: number | null;
  consequence_if_delayed: { value: number | null; unit: string; horizon_years: number; status: ResultStatus; reason_codes: string[] };
  cause_code: CauseCode; vulnerable_groups: string[]; data_quality: DataQuality; options: string[];
}
export interface Diagnosis {
  diagnosis_id: string; snapshot_id: string; zone_ids: string[]; family_ids: Family[]; rule_version: string; policy_version: string;
  mode: "keputusan" | "demo"; status: ResultStatus; gaps: Gap[]; causes: Cause[]; options: Alternative[]; priority_list: PriorityEntry[];
  held_indicators: { indicator_id: string; reason_codes: string[] }[]; evidence: string[]; data_quality: DataQuality;
}
export interface RunAccepted { run_id: string; status: "queued" | "running"; idempotent_replay: boolean }
export interface ToleranceSet {
  set_id: string; version: string; items: { indicator_id: string; tolerance: number; unit: string }[];
  group_limits: { group_id: string; limit: number; unit: string }[]; agreed_by: string | null; agreed_at: string | null; label: "usulan" | "disepakati";
}
export type PreferenceName = "DAHULUKAN_A" | "TAMPILKAN_KEDUANYA" | "TELAAH" | "A_TUNGGAL" | "DITOLAK";
export interface PreferenceResult {
  result: PreferenceName; a_shown: boolean; b_shown: boolean; label: string | null; uncapped_result: string | null; reason_codes: string[];
  social_burden: { households: number } | null; deltas: { indicator_id: string; lo: number; hi: number }[];
}
export interface SiteComparisonResponse { a_group: Alternative[]; b_group: Alternative[]; preference: PreferenceResult; panel_b_reason: string | null }
export interface HousingCheck { status: CheckStatus; evidence: string[]; reviewer: string | null; checked_at: string | null }
export const HOUSING_CHECKS = ["hak_penggunaan", "penggunaan_nyata", "ketersediaan_waktu_pindah", "kapasitas_tipe_rumah_tangga", "keterjangkauan", "bahaya", "air_sanitasi", "disabilitas", "akses_penghidupan", "pilihan_warga"] as const;
export type HousingCheckKey = (typeof HOUSING_CHECKS)[number];
export interface HousingCandidate {
  candidate_id: string; potential_units: number; verified_units: number; unit_ids: string[]; verified_unit_ids: string[];
  distance_km: number | null; time_min: number | null; keeps_community_proximity: boolean | null;
  checks: Record<HousingCheckKey, HousingCheck>; overall: CheckStatus; label: string;
}
export interface HousingCheckResult {
  need_households: number; overall: Record<string, CheckStatus>; ranking: string[]; feasible_ids: string[];
  combination: { unit_count: number; remaining_need: number; need_met: boolean }; headline: string | null;
}

// Peran sesi lokal MVP: label yang dikirim lewat header X-Sandbox-Role, bukan kontrol akses sungguhan.
export type Role = "warga" | "perencana" | "verifikator" | "wali_data" | "penelaah" | "fasilitator" | "petugas_perumahan" | "analis";
export const ROLE_LABEL: Record<Role, string> = {
  warga: "Warga", perencana: "Perencana", verifikator: "Verifikator", wali_data: "Wali data", penelaah: "Penelaah", fasilitator: "Fasilitator", petugas_perumahan: "Petugas perumahan", analis: "Analis",
};
export const WRITE_ROLES: Role[] = ["analis", "perencana", "verifikator", "wali_data", "penelaah", "fasilitator"];
export const HOUSING_ROLES: Role[] = ["petugas_perumahan", "verifikator", "fasilitator"];

export class ApiError extends Error {
  code: string; fields: Record<string, string>; httpStatus: number; runId: string | null;
  constructor(message: string, code: string, httpStatus: number, fields: Record<string, string> = {}, runId: string | null = null) {
    super(message); this.code = code; this.httpStatus = httpStatus; this.fields = fields; this.runId = runId;
  }
}

// Pesan galat dari layanan: satu baris, tanpa jejak tumpukan, dibatasi panjangnya.
const clean = (message: unknown) => (typeof message === "string" && message.trim() ? message.split(/\r?\n/)[0].replace(/[A-Za-z]:[\\/][^\s]*/g, "").trim().slice(0, 240) || null : null);

async function request<T>(method: "GET" | "POST", path: string, body: unknown, signal?: AbortSignal, role?: Role): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API_V4 + path, {
      method, signal, cache: "no-store",
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(role ? { "X-Sandbox-Role": role } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Layanan tidak dapat dihubungi. Periksa koneksi lalu coba lagi.", "jaringan", 0);
  }
  const text = await response.text();
  let payload: unknown = null;
  try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
  if (!response.ok) {
    const envelope = (payload ?? {}) as { code?: string; message?: string; fields?: Record<string, string>; run_id?: string | null };
    throw new ApiError(clean(envelope.message) ?? (response.status >= 500 ? "Layanan sedang mengalami gangguan (HTTP " + response.status + "). Coba lagi beberapa saat lagi." : "Permintaan gagal (HTTP " + response.status + ")."), envelope.code ?? "http_" + response.status, response.status, envelope.fields ?? {}, envelope.run_id ?? null);
  }
  if (payload === null) throw new ApiError("Respons layanan kosong atau bukan JSON.", "respons_tidak_sah", response.status);
  return payload as T;
}
export const apiGet = <T,>(path: string, signal?: AbortSignal) => request<T>("GET", path, undefined, signal);
export const apiPost = <T,>(path: string, body: unknown, signal?: AbortSignal, role?: Role) => request<T>("POST", path, body, signal, role);

export type Resource<T> = { phase: "loading" } | { phase: "ok"; data: T } | { phase: "error"; error: ApiError };

// Muat sumber daya; ulangi bila kunci berubah atau reload() dipanggil. load === null berarti belum dijalankan.
export function useResource<T>(load: ((signal: AbortSignal) => Promise<T>) | null, key: string): { state: Resource<T>; reload: () => void } {
  const [state, setState] = useState<Resource<T>>({ phase: "loading" });
  const [tick, setTick] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  const enabled = load !== null;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({ phase: "loading" });
    loader.current!(controller.signal).then(
      data => { if (!controller.signal.aborted) setState({ phase: "ok", data }); },
      error => {
        if (controller.signal.aborted) return;
        setState({ phase: "error", error: error instanceof ApiError ? error : new ApiError(String(error?.message ?? error), "tak_terduga", 0) });
      },
    );
    return () => controller.abort();
  }, [key, tick, enabled]);
  return { state, reload: useCallback(() => setTick(value => value + 1), []) };
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("abort", "AbortError")); }, { once: true });
});

// Snapshot terbaru ditentukan server: panggil coverage tanpa parameter dan pakai snapshot_id dari responsnya.
export const resolveSnapshot = (signal: AbortSignal) => apiGet<CoverageResponse>("/coverage", signal).then(r => r.snapshot_id);
export const withSnapshot = (path: string, snapshot: string | null | undefined) => (snapshot ? path + (path.includes("?") ? "&" : "?") + "snapshot_id=" + encodeURIComponent(snapshot) : path);

// POST /diagnoses menghasilkan 202 + run_id; GET /diagnoses/{id} sampai hasil lengkap tersedia.
export async function runDiagnosis(request_: Record<string, unknown>, signal: AbortSignal, role?: Role): Promise<Diagnosis> {
  const accepted = await apiPost<RunAccepted>("/diagnoses", request_, signal, role);
  for (let attempt = 0; attempt < 25; attempt++) {
    const result = await apiGet<Diagnosis | { status: string; error?: { message?: string } }>("/diagnoses/" + encodeURIComponent(accepted.run_id), signal);
    if ("gaps" in result) return result;
    if (result.status === "failed") throw new ApiError(result.error?.message ?? "Diagnosis gagal dijalankan.", "diagnosis_gagal", 200, {}, accepted.run_id);
    await sleep(700, signal);
  }
  throw new ApiError("Diagnosis belum selesai setelah menunggu. Coba muat ulang.", "diagnosis_belum_selesai", 202, {}, accepted.run_id);
}

// ---- Label dan format ----
const humanize = (code: string) => code.replace(/_/g, " ");
export const FAMILY_LABEL: Record<Family, string> = {
  pendidikan: "Pendidikan", kesehatan: "Kesehatan", pasar_rakyat: "Pasar rakyat", pemerintahan: "Pemerintahan", pelayanan_sosial: "Pelayanan sosial",
  budaya: "Budaya", olahraga: "Olahraga", keselamatan: "Keselamatan", kebencanaan: "Kebencanaan", transportasi: "Transportasi", utilitas: "Utilitas", rth: "Ruang terbuka hijau (RTH)",
};
export const familyLabel = (id: string) => FAMILY_LABEL[id as Family] ?? humanize(id);
export const SUPPORT_LEVEL = ["Belum tersedia", "Inventaris tersedia", "Perhitungan berbasis aturan", "Prediksi lolos uji"] as const;
export const supportLabel = (level: number) => SUPPORT_LEVEL[level] ?? "Tingkat " + level;
export const COLUMN_LABEL: Record<CoverageColumn, string> = {
  inventory: "Inventaris", coordinates: "Koordinat", capacity: "Kapasitas", schedule: "Jadwal", usage: "Penggunaan", network: "Jaringan", hazard: "Bahaya", cost: "Biaya",
};
export const EVIDENCE_CLASS: Record<string, string> = {
  observation: "Pengamatan", derived: "Turunan", draft_quote: "Kutipan draf", assumption: "Asumsi", synthetic: "Sintetis (ilustratif)",
};
export const OBSERVED_LABEL: Record<ObservedStatus, string> = { teramati: "Teramati", diestimasi: "Diestimasi", asumsi: "Asumsi" };
export const QUALITY_LABEL: Record<DataQuality, string> = { terverifikasi: "Terverifikasi", diestimasi: "Diestimasi", sintetis: "Sintetis (ilustratif)", tidak_ada: "Belum tersedia" };
export const RESULT_LABEL: Record<ResultStatus, string> = { computed: "Dihitung", illustrative: "Ilustratif", missing_input: "Belum tersedia (masukan kurang)", not_applicable: "Tidak berlaku", failed: "Gagal dihitung" };
export const CAUSE_LABEL: Record<CauseCode, string> = { jauh: "Jauh", terhalang: "Terhalang", jadwal: "Jadwal", penuh: "Penuh", penyebab_belum_dapat_ditentukan: "Penyebab belum dapat ditentukan" };
export const KIND_LABEL: Record<Alternative["kind"], string> = {
  tanpa_proyek: "Tanpa proyek (pembanding)", operasional: "Perbaikan operasional", aset_tersedia: "Pakai aset tersedia", jaringan: "Perbaikan jaringan", revitalisasi: "Revitalisasi", bangunan_baru: "Bangunan baru",
};
export const SERVICE_STATUS: Record<ServiceUnit["status"], string> = { aktif: "Aktif", tutup_sementara: "Tutup sementara", tidak_beroperasi: "Tidak beroperasi", tidak_diketahui: "Status belum diketahui" };
export const GEO_LABEL: Record<string, string> = {
  di_dalam_batas: "Di dalam batas Kendal", penyangga_lintas_batas: "Penyangga lintas batas", di_luar_batas: "Di luar batas", di_laut: "Di laut", belum_diperiksa: "Belum diperiksa",
};
export const CHECK_LABEL: Record<HousingCheckKey, string> = {
  hak_penggunaan: "Hak penggunaan", penggunaan_nyata: "Penggunaan nyata", ketersediaan_waktu_pindah: "Ketersediaan dan waktu pindah", kapasitas_tipe_rumah_tangga: "Kapasitas per tipe rumah tangga",
  keterjangkauan: "Keterjangkauan", bahaya: "Bahaya", air_sanitasi: "Air dan sanitasi", disabilitas: "Disabilitas", akses_penghidupan: "Akses penghidupan", pilihan_warga: "Pilihan warga",
};
export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = { lolos: "Lolos", gagal: "Gagal", perlu_verifikasi: "Perlu verifikasi" };
export const DAY_LABEL: Record<string, string> = { sen: "Sen", sel: "Sel", rab: "Rab", kam: "Kam", jum: "Jum", sab: "Sab", min: "Min" };
export const INDICATOR_LABEL: Record<string, string> = {
  additional_people_served: "Warga tambahan terlayani", travel_time_saving_min: "Penghematan waktu tempuh", investasi: "Investasi",
};
export const reasonLabel = (raw: string) => {
  const code = raw.toLowerCase();
  const plain = raw === raw.toUpperCase() ? humanize(code) : humanize(raw);
  const known: Record<string, string> = {
    sumber_belum_dikumpulkan: "sumber belum dikumpulkan", capacity_unknown: "kapasitas belum diketahui", deret_waktu_tidak_ada: "deret waktu tidak ada",
    aturan_belum_disetujui: "aturan belum disetujui", aturan_tidak_ada: "aturan teori tidak ada", rule_version_tidak_cocok: "versi aturan tidak cocok", bobot_kebijakan_tidak_ada: "bobot kebijakan belum ada", belum_diimplementasikan: "modul diagnosis belum diimplementasikan atau belum ada aturan teori yang disetujui", modul_diagnosis: "modul diagnosis", kapasitas_tidak_tersedia_terbuka: "kapasitas tidak tersedia di data terbuka", butuh_toleransi: "butuh toleransi yang disepakati",
  };
  return known[code] ?? plain;
};
const nf = (digits = 0) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: digits });
export const num = (value: number | null | undefined, digits = 1) => (value === null || value === undefined ? null : nf(digits).format(value));
export function rupiah(value: string | null | undefined) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  if (Math.abs(n) >= 1e9) return "Rp" + nf(2).format(n / 1e9) + " miliar";
  if (Math.abs(n) >= 1e6) return "Rp" + nf(1).format(n / 1e6) + " juta";
  return "Rp" + nf(0).format(n);
}
// Hitungan kosong bukan nol: tanpa sumber tercatat, angka 0 dibaca "tidak diketahui".
export function affectedText(a: Affected) {
  const known = a.source_ids.length > 0;
  const count = (value: number, label: string) => (value === 0 && !known ? label + " tidak diketahui" : value + " " + label);
  return [a.households + " rumah tangga" + (known ? "" : " (perkiraan, sumber belum tercatat)"), count(a.tenants, "penyewa"), count(a.businesses, "usaha")].join(" · ") + " (per " + a.as_of + ")";
}
export const indicatorLabel = (id: string) => INDICATOR_LABEL[id] ?? humanize(id);
