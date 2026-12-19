import type { Family, Project, Status } from "./mesin/jenis.ts";

export const nf0 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
export const nf1 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
export const nf2 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
export const nf4 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 4, minimumFractionDigits: 4 });
export const nfPct = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
/** Angka umum (parameter): sampai 4 desimal tanpa nol di belakang, koma desimal id-ID. */
export const nfn = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 4 });
/**
 * Satu aturan rupiah di seluruh antarmuka (masukan dalam miliar rupiah): mulai 1 miliar ditulis "Rp7,00 miliar" (2 desimal);
 * di bawahnya "Rp700 juta" (bilangan bulat); nol "Rp0"; kurang dari setengah juta ditulis "kurang dari Rp1 juta". Tanpa singkatan "M" atau "jt".
 */
export const rp = (miliar: number) => {
  if (!Number.isFinite(miliar)) return "—";
  const tanda = miliar < 0 ? "−" : "", a = Math.abs(miliar);
  if (a === 0) return "Rp0";
  if (a >= 0.9995) return `${tanda}Rp${nf2.format(a)} miliar`;
  const juta = Math.round(a * 1000);
  return juta < 1 ? `${tanda}kurang dari Rp1 juta` : `${tanda}Rp${nf0.format(juta)} juta`;
};
/** Menit tempuh: satu desimal di mana pun (bukan "2 menit" di satu tempat dan "1,5 menit" di tempat lain). */
export const mnt = (v: number) => `${nf1.format(v)} menit`;
export const orang = (v: number) => `${nf0.format(v)} warga`;

export const FAMILY_COLOR: Record<Family, string> = {
  pendidikan: "#5aa9ff", kesehatan: "#ff6b6b", pasar_rakyat: "#ffb84d", pemerintahan: "#b69cff", pelayanan_sosial: "#ff8fc7",
  budaya: "#d9a066", olahraga: "#7ee081", keselamatan: "#ff9248", kebencanaan: "#f2e35b", transportasi: "#4fd8e0",
  utilitas: "#9fb0c4", rth: "#3fbf7f",
};

export const STATUS_LABEL: Record<Status, string> = {
  teramati: "teramati", diestimasi: "diestimasi", asumsi: "asumsi", belum_tersedia: "belum tersedia",
};

const RAMP: [number, [number, number, number]][] = [[0, [42, 157, 143]], [35, [233, 196, 106]], [100, [200, 55, 45]]];
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const hex = (c: number[]) => "#" + c.map(v => v.toString(16).padStart(2, "0")).join("");

/** Warna kesenjangan 0–100 pp: hijau-teal (terlayani) → kuning → merah (belum terlayani). */
export function gapColor(gap: number | null | undefined): string {
  if (gap === null || gap === undefined || !Number.isFinite(gap)) return "#4a5a62";
  const g = Math.max(0, Math.min(100, gap));
  for (let i = 1; i < RAMP.length; i++) {
    if (g <= RAMP[i][0]) { const [g0, c0] = RAMP[i - 1], [g1, c1] = RAMP[i]; return hex(mix(c0, c1, (g - g0) / (g1 - g0))); }
  }
  return hex(RAMP[RAMP.length - 1][1]);
}

/** Versi terang gapColor untuk TEKS pada panel gelap (kontras ≥ 4,5:1): campur 45% ke putih. */
export function gapTeks(gap: number | null | undefined): string {
  const c = gapColor(gap).slice(1).match(/../g)!.map(h => parseInt(h, 16));
  return hex(mix(c, [255, 255, 255], 0.45));
}

/** "−0,00" tidak boleh tampil: nilai yang dibulatkan ke nol ditulis tanpa tanda. */
export function selisihTeks(v: number, fmt: Intl.NumberFormat, satuan: string): string {
  const s = fmt.format(Math.abs(v));
  const nol = Number(s.replace(",", ".")) === 0;
  return `${nol ? "" : v >= 0 ? "−" : "+"}${s} ${satuan}`;
}

/** Warna perbaikan (pp penurunan kesenjangan): netral 0, hijau naik, merah turun. */
export function deltaColor(improve: number | null): string {
  if (improve === null || !Number.isFinite(improve)) return "#4a5a62";
  if (Math.abs(improve) < 0.05) return "#5b6b73";
  const t = Math.min(1, Math.abs(improve) / 30);
  return hex(mix([91, 107, 115], improve > 0 ? [60, 214, 150] : [226, 88, 76], 0.25 + 0.75 * t));
}

export const JENIS_LABEL: Record<Project["jenis"], string> = {
  bangun: "Bangun fasilitas baru", kapasitas: "Tambah kapasitas", jam: "Perpanjang jam buka", rute: "Perbaiki akses jalan", logistik: "Katalog infrastruktur",
};

export const CAUSE_LABEL: Record<string, string> = {
  jauh: "Terlalu jauh", jauh_dan_penuh: "Jauh sekaligus penuh", dekat_penuh: "Dekat tetapi penuh", jadwal: "Jam buka tidak cocok",
  kapasitas_kurang: "Kapasitas total kurang", tidak_ada_fasilitas: "Tidak ada fasilitas", tutup_sementara: "Fasilitas ditutup sementara",
};

/**
 * Mengganti istilah teknis/internal pada kalimat keluaran mesin dengan bahasa awam (tampilan saja; mesin tidak diubah).
 * Hanya kata yang terbukti muncul di keluaran mesin: kunci jenis efek ("biaya_satuan"), singkatan studi kelayakan (ENPV/BCR, FS), pp, serta kode status dan lambang statistik dalam teks aturan keputusan.
 */
export function awamkanIstilah(teks: string): string {
  return teks
    .replace(/Efek biaya_satuan/g, "Penurunan biaya per satuan layanan")
    .replace(/Efek kapasitas/g, "Tambahan kapasitas")
    .replace(/Efek kecepatan/g, "Peningkatan kecepatan")
    .replace(/biaya_satuan/g, "biaya per satuan layanan")
    .replace(/ENPV\/BCR/g, "nilai manfaat bersih dan rasio manfaat-biaya")
    .replace(/\bENPV\b/g, "nilai manfaat bersih")
    .replace(/\bBCR\b/g, "rasio manfaat-biaya")
    .replace(/\bFS (pelabuhan|Kendal)\b/g, "studi kelayakan $1")
    .replace(/\(FS\)/g, "(studi kelayakan)")
    // aturan keputusan mesin: kode status dan lambang statistik menjadi kata sehari-hari
    .replace(/\bbelum_layak\b/g, "belum layak").replace(/\blayak_bersyarat\b/g, "layak bersyarat").replace(/\bdata_kurang\b/g, "data kurang")
    .replace(/\(p90 < 1\)/g, "(batas atas rentang wajar di bawah 1)").replace(/\bp50 ≥ 1/g, "rasio tengah sedikitnya 1")
    .replace(/\bP = peluang rasio ≥ 1 di antara simulasi\./g, "Peluang = bagian simulasi yang memberi rasio sedikitnya 1.")
    .replace(/\bP ≥ (\d)/g, "peluang ≥ $1").replace(/\bP < (\d)/g, "peluang < $1")
    .replace(/p10[–-]p90/g, "rentang wajar (80% skenario)")
    // risiko utama (tornado): "rasio berayun dari A ke B (status S)" → arah pergeseran disebut jelas dan status data dipisahkan dari angka
    .replace(/rasio berayun dari ([\d.,]+) ke ([\d.,]+) \(status ([^)]+)\)/g, "rasio manfaat-biaya bergeser dari $1 ke $2 bila angka ini digeser dari batas bawah ke batas atas rentangnya; status data: $3")
    .replace(/(\d) pp\b/g, "$1 poin persentase")
    .replace(/keluarga layanan/gi, m => (m[0] === "K" ? "Jenis layanan" : "jenis layanan"))
    // lambang akses dari mesin: Φ = warga terlayani, ΔΦ = tambahan warga terlayani (sesuai glosarium Panduan); satuan internal "warga-layanan" = warga
    .replace(/ΔΦ mentah \(warga-layanan tambahan terlayani\)/g, "tambahan warga terlayani (angka mentah)")
    .replace(/\s*\(Φ\)/g, "").replace(/ΔΦ\s+(?=[\d-])/g, "Tambahan warga terlayani: ").replace(/ΔΦ/g, "tambahan warga terlayani").replace(/Φ/g, "warga terlayani")
    .replace(/(\d)\s+warga-layanan/g, "$1 warga").replace(/\bwarga-layanan\b/g, "warga")
    .replace(/\brasioTertimbangKesetaraan\b/g, "rasio manfaat-biaya berbobot kesetaraan")
    // kalimat mesin yang masih berbau teknis: "horizon N tahun" → jangka; "galat baku sekitar ±X" → kira-kira ±X; peluang ≥ 1 ditulis dengan kata
    .replace(/\bhorizon (\d+) tahun/g, "jangka $1 tahun")
    .replace(/galat baku sekitar (±)/g, "kira-kira $1")
    .replace(/peluang ≥ 1 sebesar/g, "peluang rasio 1 atau lebih sebesar");
}

/**
 * Menormalkan angka desimal bertitik ("0.7417", "1.59×", "39.8%", "80 %") dalam teks dari artefak atau mesin ke format id-ID (koma).
 * Hanya mengubah pola angka.angka yang berdiri sendiri; versi ("v1.2"), nama berkas, dan tanggal bertitik tidak disentuh.
 * Pola "12.345" (tiga angka di belakang titik, bilangan bulat bukan nol) dibiarkan karena bisa pemisah ribuan id-ID.
 */
export function idAngka(teks: string): string {
  return awamkanIstilah(teks).replace(/(?<![\w.])(\d+)\.(\d+)(?![\w.])/g, (semua, a: string, b: string) => b.length === 3 && a !== "0" ? semua : `${a},${b}`)
    // satu aturan presisi: bilangan ≥ 1 yang ditulis dengan 3 desimal atau lebih ("14,889") dibulatkan ke 2 desimal ("14,89"); bilangan kecil (0,0042) dibiarkan
    .replace(/(?<![\w.,])([1-9]\d{0,2}),(\d{3,})(?![\w,])/g, (_s, a: string, b: string) => Number(`${a}.${b}`).toFixed(2).replace(".", ","))
    .replace(/(\d) %/g, "$1%");
}

/**
 * Kalimat awam untuk teks isian angka yang di luar rentang (kosong, bukan angka, terlalu kecil atau besar).
 * `tahun`: kolom berisi tahun kalender, ditulis tanpa pemisah ribuan ("2026", bukan "2.026").
 */
export function pesanIsiAngka(min?: number, max?: number, bulat?: boolean, tahun?: boolean): string {
  const j = tahun ? "tahun" : bulat ? "bilangan bulat" : "angka";
  const f = (v: number) => (tahun ? String(v) : nfn.format(v));
  if (min !== undefined && max !== undefined) return `Isi ${j} antara ${f(min)} dan ${f(max)}.`;
  if (min !== undefined) return `Isi ${j} ${f(min)} atau lebih.`;
  if (max !== undefined) return `Isi ${j} paling besar ${f(max)}.`;
  return `Isi ${j}.`;
}
