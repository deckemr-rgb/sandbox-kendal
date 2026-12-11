// Klien dan bentuk data bersama untuk layar Sistem 2 (lembar, aliran, versi, impor).
// Hanya membaca respons API /v4/kendal; tidak ada data bawaan.

export type Money = string;
export type Alternative = {
  alt_id: string; diagnosis_id: string; kind: string; site_candidate_id?: string | null; relocation: string;
  costs: Record<string, Money | null>; benefits: Record<string, number | null>; excluded_reasons: string[];
  affected?: Affected | null;
};
export type Affected = {
  scope_id: string; households: number; tenants: number; owners: number; businesses: number;
  local_services: number; livelihood_networks: number; as_of: string; source_ids: string[];
};
export type Sheet = {
  sheet_id: string; run_id: string; revision: number; requested_decision: string; status: string;
  status_basis: { rule: string; metric_id?: string | null; detail: string }[];
  mode: "keputusan" | "illustrative"; illustrative_reasons: string[]; safe_next_steps: string[]; blockers: string[];
  options: Alternative[]; affected_parties: string[]; reversal_evidence: string[]; authority: string;
  follow_ups: { owner: string; due: string }[]; objections: { by: string; text: string; at: string }[];
  realization_plan: string | null; policy_version: string;
};
export type Review = { review_id: string; sheet_id: string; revision: number; role: string; decision: string; reason: string; at: string };
export type Flow = {
  flow_id: string; parent_flow_id?: string | null; scenario_version_id: string; phase_id: string; channel: string;
  from_geo: string; to_geo: string; payer: string; payee: string; base_value: string; ratio: string; value: string;
  period: string; evidence_ids: string[];
};
export type Flows = {
  run_id: string; flows: Flow[]; cross_stage_sum_forbidden: boolean;
  reconciliation: { flow_id: string; parent_flow_id: string | null; child_base_equals_parent_value: boolean | null }[];
};
export type Field = {
  field: string; value: string | null; unit: string | null; page: number | null; quote: string | null;
  confidence: number; needs_confirmation: boolean; reason_codes: string[];
};
export type Metric = { metric_id: string; label: string; unit: string; method_id: string; formula: string; comparator: string; aggregation: string; display_decimals: number };

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields: Record<string, string> = {}) { super(message); }
}

export async function v4<T>(path: string, init: { method?: string; body?: unknown; role?: string; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.role) headers["X-Sandbox-Role"] = init.role;
  let res: Response;
  try {
    res = await fetch("/api/v4/kendal" + path, {
      method: init.method ?? "GET", headers, signal: init.signal,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "tidak_terhubung", "Layanan tidak dapat dihubungi. Periksa koneksi lalu coba lagi.");
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const e = (data ?? {}) as { code?: string; message?: string; fields?: Record<string, string> };
    throw new ApiError(res.status, e.code ?? "galat", e.message ?? "Permintaan gagal.", e.fields ?? {});
  }
  return data as T;
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "revision_conflict") return "Lembar ini sudah diubah sejak Anda membukanya. Kami memuat ulang versi terbaru. Periksa isinya, lalu kirim ulang tinjauan Anda.";
    if (error.code === "cross_stage_sum_forbidden") return "Angka dari tahap atau jalur yang berbeda tidak boleh dijumlahkan. Lihat tiap tahap secara terpisah.";
    if (error.code === "forbidden_role") return "Peran Anda tidak berwenang untuk bagian ini. " + error.message;
    if (error.code === "invalid_input") {
      const names = Object.keys(error.fields);
      return "Isian belum sah" + (names.length ? " pada: " + names.join(", ") : "") + ". " + error.message;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : "Permintaan gagal.";
}

const STATUS: Record<string, string> = {
  verifikasi_lapangan: "Perlu verifikasi lapangan",
  lanjut_studi_kelayakan: "Lanjutkan ke studi kelayakan",
  ubah_usulan: "Ubah usulan",
  pertimbangkan_penganggaran: "Pertimbangkan penganggaran",
  tunda: "Tunda",
};
const RULES: Record<string, string> = {
  baris_1_bukti_penentu_belum_terverifikasi: "Ada bukti penentu yang belum terverifikasi",
  aturan_tidak_mencakup: "Tidak ada aturan yang mencakup keadaan ini",
};
const BLOCKERS: Record<string, string> = {
  capacity: "Kapasitas efektif belum terverifikasi", budget_ceiling: "Pagu belum diketahui", budget: "Pagu belum diketahui", land_status: "Status lahan belum jelas",
  housing: "Hunian terdampak belum diverifikasi", opex: "Biaya operasi belum diketahui", vulnerable_route: "Rute kelompok rentan belum diverifikasi",
};
const KINDS: Record<string, string> = {
  tanpa_proyek: "Tanpa proyek", operasional: "Perbaikan operasional", aset_tersedia: "Pakai aset yang tersedia",
  jaringan: "Perbaikan jaringan", revitalisasi: "Revitalisasi", bangunan_baru: "Bangunan baru",
};
const FIELDS: Record<string, string> = {
  investasi: "Investasi", additional_people_served: "Tambahan warga terlayani (warga)", travel_time_saving_min: "Penghematan waktu per perjalanan (menit)",
  belanja_konstruksi: "Belanja konstruksi", kapasitas: "Kapasitas",
};
const CHANNELS: Record<string, string> = { procurement: "Pengadaan (belanja konstruksi)", user_saving: "Penggunaan layanan (penghematan pengguna)", operation: "Operasi tahunan" };
const REASONS: Record<string, string> = { keyakinan_di_bawah_ambang: "Keyakinan pembacaan di bawah ambang, jadi nilai tidak diisi otomatis" };

export const humanize = (code: string) => { const t = code.replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
export const statusLabel = (v: string) => STATUS[v] ?? humanize(v);
export const ruleLabel = (v: string) => RULES[v] ?? humanize(v);
export const blockerLabel = (v: string) => BLOCKERS[v] ?? humanize(v);
export const kindLabel = (v: string) => KINDS[v] ?? humanize(v);
export const fieldLabel = (v: string) => FIELDS[v] ?? humanize(v);
export const channelLabel = (v: string) => CHANNELS[v] ?? humanize(v);
export const reasonLabel = (v: string) => REASONS[v] ?? humanize(v);

export const ROLES = [
  ["penelaah", "Penelaah"], ["perencana", "Perencana"], ["verifikator", "Verifikator"], ["wali_data", "Wali data"],
  ["analis", "Analis"], ["fasilitator", "Fasilitator"], ["petugas_perumahan", "Petugas perumahan"], ["warga", "Warga"],
] as const;

/** Rupiah utuh dari string desimal; null -> tanda kosong yang jelas (bukan nol). */
export function rupiah(value: string | null | undefined): string {
  if (value === null || value === undefined) return "Belum ada data";
  const neg = value.startsWith("-");
  const [int, frac = ""] = value.replace("-", "").split(".");
  const rounded = BigInt(int) + (frac.length && Number(frac[0]) >= 5 ? 1n : 0n);
  return (neg ? "-" : "") + "Rp" + rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}
export function compactRupiah(value: string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  const a = Math.abs(n);
  const f = (x: number, unit: string) => "≈ Rp" + x.toLocaleString("id-ID", { maximumFractionDigits: 2 }) + " " + unit;
  if (a >= 1e12) return f(n / 1e12, "triliun");
  if (a >= 1e9) return f(n / 1e9, "miliar");
  if (a >= 1e6) return f(n / 1e6, "juta");
  return "";
}
/** Hitungan kecil (1-4) disamarkan pada tampilan umum; nol tetap nol. */
export const smallCell = (n: number) => (n >= 1 && n < 5 ? "kurang dari 5 (disamarkan)" : String(n));
export const dateId = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" }); };

export function download(name: string, mime: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function printHtml(html: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  document.body.append(frame);
  const doc = frame.contentDocument;
  if (!doc) { frame.remove(); return; }
  doc.open(); doc.write(html); doc.close();
  setTimeout(() => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 2000); }, 100);
}
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
