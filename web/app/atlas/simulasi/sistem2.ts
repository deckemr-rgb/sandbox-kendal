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
  const role = init.role ?? ((init.method ?? "GET") !== "GET" ? readPeran() : undefined);
  if (role) headers["X-Sandbox-Role"] = role;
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

/** Peran sesi lokal (label MVP, bukan kontrol akses). Disimpan per tab; bawaan perencana. */
const PERAN_KEY = "sandbox-kendal:peran";
export const DEFAULT_PERAN = "perencana";
export function readPeran(): string {
  try { return sessionStorage.getItem(PERAN_KEY) ?? DEFAULT_PERAN; } catch { return DEFAULT_PERAN; }
}
export function writePeran(role: string) { try { sessionStorage.setItem(PERAN_KEY, role); } catch { /* sesi tanpa penyimpanan */ } }

/** Peran yang boleh untuk tiap aksi (mengikuti service/v4_schema.py). */
export const PERAN_BOLEH = {
  lembar: ["perencana", "analis", "penelaah", "wali_data", "fasilitator"],
  tinjau: ["penelaah", "wali_data"],
  tulis: ["perencana", "analis", "verifikator", "wali_data", "penelaah", "fasilitator"],
} as const;
const roleName = (r: string) => ROLES.find(x => x[0] === r)?.[1] ?? r;

export function errorText(error: unknown, boleh?: readonly string[]): string {
  if (error instanceof ApiError) {
    const fieldText = Object.values(error.fields).join(" ");
    if (error.code === "revision_conflict") return "Lembar ini sudah diubah sejak Anda membukanya. Kami memuat ulang versi terbaru. Periksa isinya, lalu kirim ulang tinjauan Anda.";
    if (error.code === "cross_stage_sum_forbidden") return "Tahap berbeda tidak boleh dijumlahkan: pilih satu tahap atau satu jalur untuk dilihat.";
    if (error.code === "forbidden_role") return "Peran yang Anda pilih tidak berwenang untuk aksi ini." + (boleh?.length ? " Peran yang boleh: " + boleh.map(roleName).join(", ") + ". Ganti peran lalu coba lagi." : " Ganti peran lalu coba lagi.");
    if (/data pribadi/i.test(fieldText)) return "Teks memuat data pribadi (telepon, email, atau NIK). Hapus bagian itu lalu kirim lagi.";
    if (error.code === "invalid_input") {
      const names = Object.keys(error.fields).map(n => fieldLabel(n));
      return "Isian belum sah" + (names.length ? " pada: " + names.join(", ") : "") + ". Periksa isian itu lalu coba lagi.";
    }
    if (error.code === "version_not_found") return "Versi tapak tidak ditemukan. Periksa ID versi sebelum dan sesudah pada run ini.";
    if (error.code === "payload_too_large") return "Berkas terlalu besar. Batasnya 5 MiB.";
    if (error.code === "tidak_terhubung") return error.message;
    if (error.status === 404) return "Data yang diminta tidak ditemukan. Periksa ID yang Anda masukkan.";
    if (error.status === 409) return "Terjadi konflik data. Muat ulang halaman lalu coba lagi.";
    if (error.status >= 500) return "Layanan sedang bermasalah. Coba lagi sebentar lagi.";
    return "Permintaan tidak dapat diproses. Periksa isian Anda lalu coba lagi.";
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
  capacity: "Kapasitas efektif belum terverifikasi", budget_ceiling: "Pagu anggaran belum cukup kuat sebagai bukti", budget: "Pagu anggaran belum cukup kuat sebagai bukti", land_status: "Status lahan belum jelas",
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
export const KEY_NAMES: Record<string, string> = {
  capacity: "Kapasitas efektif", land_status: "Status lahan", housing: "Hunian relokasi", opex: "Biaya operasi",
  budget: "Pagu anggaran", budget_ceiling: "Pagu anggaran", vulnerable_route: "Rute kelompok rentan",
};
const STATE: Record<string, string> = { tidak_ada: "belum ada datanya", belum_terverifikasi: "belum diverifikasi di lapangan", terverifikasi: "sudah terverifikasi" };
const KLASS: Record<string, string> = { synthetic: "baru data sintetis atau perkiraan", estimated: "baru perkiraan", diestimasi: "baru perkiraan", observation: "berasal dari pengamatan", None: "" };
export type BasisItem = { key: string; name: string; status: string; state: string; klass: string; consequence: string };
/** Urai "kunci (nama): status=..., kelas=...; akibat" menjadi bahasa awam. Teks lain dikembalikan null. */
export function parseBasis(detail: string): BasisItem | null {
  const m = /^(\w+) \(([^)]+)\): status=(\w+), kelas=(\w+)(?:; (.*))?$/.exec(detail);
  if (!m) return null;
  const [, key, label, status, klass, consequence = ""] = m;
  return { key, name: KEY_NAMES[key] ?? humanize(label), status, state: STATE[status] ?? humanize(status), klass: KLASS[klass] ?? "", consequence };
}
/** Kalimat awam satu baris untuk sebuah butir dasar; tidak pernah menampilkan "status=" atau "None". */
export function basisSentence(item: BasisItem): string {
  const weak = item.klass.startsWith("baru");
  const concern = item.status === "terverifikasi" ? (weak ? "tercatat, tetapi " + item.klass : "sudah terverifikasi") : item.state + (weak ? "; " + item.klass : "");
  return `${item.name}: ${concern}${item.consequence ? ". " + item.consequence.charAt(0).toUpperCase() + item.consequence.slice(1) : ""}`;
}
/** Judul pendek untuk daftar penghambat, konsisten dengan dasar status (tanpa pagu "terverifikasi" sekaligus "belum diketahui"). */
export function blockerSentence(key: string, basis: BasisItem[]): string {
  const item = basis.find(b => b.key === key);
  if (!item) return blockerLabel(key);
  if (item.status === "terverifikasi") return `${item.name}: ${item.klass || "belum cukup kuat sebagai bukti"}`;
  return `${item.name} ${item.state}`;
}
/** "capacity (kapasitas efektif) terverifikasi dari observasi" -> "Kapasitas efektif terverifikasi dari pengamatan". */
export function plainEvidence(text: string): string {
  const m = /^(\w+) \(([^)]+)\) (.*)$/.exec(text);
  const out = m ? `${KEY_NAMES[m[1]] ?? humanize(m[2])} ${m[3]}` : text;
  return out.replace(/\bobservasi\b/g, "pengamatan");
}
/** "budget: bukti berkelas 'synthetic' bukan observasi" -> kalimat awam. */
export function plainReason(text: string): string {
  text = text.replace(/;\s*[a-z]+(?:_[a-z]+)+\s*$/, "");  // buang kode mesin di ujung kalimat
  const m = /^(\w+): bukti berkelas '?(\w+)'? bukan observasi$/.exec(text);
  if (!m) return text;
  return `${KEY_NAMES[m[1]] ?? humanize(m[1])}: ${KLASS[m[2]] || "bukan hasil pengamatan"}, bukan hasil pengamatan lapangan`;
}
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
/** Tidak diketahui (kosong) berbeda dari nol yang dilaporkan; hitungan kecil 1-4 disamarkan. */
export const smallCell = (n: number | null | undefined) => n === null || n === undefined ? "Tidak diketahui" : n === 0 ? "0 (dilaporkan)" : n < 5 ? "kurang dari 5 (disamarkan)" : String(n);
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
