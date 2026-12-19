// UJI KONTRAK LINTAS MODUL kartu "Ringkasan keputusan" proyek (agen Q, 13 Des 2026): ringkasanProyek + saranAgarLayak (saran-layak.ts) + dampakDaerah (dampak-daerah*.ts) + kesimpulanAwam (kesimpulan-awam.ts).
// Kontrak tipe: saran-dampak-tipe.ts. Menyapu SEMUA templat katalog (daftarTemplat) × SEMUA aksi pada dunia nyata Kendal, lalu memeriksa invarian:
//  (a) tak ada galat; (b) saran: ≤ 4 langkah, kalimat awam, dihitung ulang konsisten (langkah biaya/kapasitas dipasang pada salinan skenario), deterministik, tak memutasi masukan;
//  (c) dampak daerah: ≥ 4 baris, p10 ≤ p50 ≤ p90, status dan cara terisi, sebabKosong bila tanpa angka, teks cocok dengan angka, ≤ 60 ms;
//  (d) kesimpulan awam: 2–3 kalimat, vonis cocok dengan kartu, blok awam, memakai dampak dan saran; (e) tanpa istilah teknis terlarang di teks awam; (f) tanpa NaN/Infinity/"undefined"/"null", format Rupiah dan desimal Indonesia.
//  (g) POIN KESIMPULAN (KesimpulanAwam.poin, permintaan pengguna 13 Des 2026): wajib ada (2–9 butir), id stabil dan unik, tepat satu poin vonis ("penilaian-vonis"), ringkas satu kalimat 4–26 kata,
//      baris hitung terisi, angka poin "didapat-<baris dampak>" hanya yang ada pada baris dampaknya (tak ada angka karangan), murni (dua panggilan sama), id tetap ada saat saran tiba. Rincian: periksaPoin().
// Tiap kasus MENGUMPULKAN semua pelanggaran berlabel [modul] lalu gagal sekali dengan daftar lengkap, jadi penyebab per modul terlihat sekaligus.
// Penyaring cepat (lingkungan): KONTRAK_TEMPLAT=pelabuhan,pasar_rakyat  KONTRAK_AKSI=pengerukan_alur  KONTRAK_MODUL=dampak,saran,kesimpulan  KONTRAK_DETERMINISME=0  KONTRAK_TEPI=0  KONTRAK_POIN=0 (lewati aturan poin)  KONTRAK_SEMUA=1 (cetak semua pelanggaran, bukan 70 pertama)  KONTRAK_RINCI=1 (cetak ringkasan tiap kasus)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { isDeepStrictEqual } from "node:util";
import type { Project, Scenario } from "./jenis.ts";
import type { AksiTemplat, TemplatProyek } from "./dampak-tipe.ts";
import type { DampakDaerah, KesimpulanAwam, LangkahSaran, MasukanKesimpulan, PoinKesimpulan, SaranLayak } from "./saran-dampak-tipe.ts";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks } from "./simulasi.ts";
import { skenarioKosong } from "./fixture.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { ringkasanProyek, type RingkasanProyek } from "./ringkasan-proyek.ts";
import { cariTemplat, daftarTemplat } from "./templat-proyek.ts";
import { saranAgarLayak } from "./saran-layak.ts";
import { dampakDaerah } from "./dampak-daerah.ts";
import { kesimpulanAwam } from "./kesimpulan-awam.ts";

// ───────────────────────── penyaring lingkungan ─────────────────────────
const daftarEnv = (k: string): string[] => (process.env[k] ?? "").split(",").map(s => s.trim()).filter(Boolean);
const SARING_TEMPLAT = daftarEnv("KONTRAK_TEMPLAT"), SARING_AKSI = daftarEnv("KONTRAK_AKSI"), SARING_MODUL = daftarEnv("KONTRAK_MODUL");
const pakai = (m: "ringkasan" | "saran" | "dampak" | "kesimpulan"): boolean => SARING_MODUL.length === 0 || SARING_MODUL.includes(m);
const DETERMINISME = process.env.KONTRAK_DETERMINISME !== "0";
const TEPI = process.env.KONTRAK_TEPI !== "0";
const POIN = process.env.KONTRAK_POIN !== "0";
const ANGKA_KETAT = process.env.KONTRAK_ANGKA_KETAT === "1";
const RINCI = process.env.KONTRAK_RINCI === "1";
const BATAS_DAMPAK_MS = 60, BATAS_SARAN_MS = 10_000;

// ───────────────────────── dunia nyata Kendal ─────────────────────────
const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(dunia);
const ZONA = [...dunia.zones].sort((a, b) => b.penduduk - a.penduduk);
const WAJIB_DAMPAK = new Set(["pelabuhan", "pasar_rakyat", "pusat_perbelanjaan"]);
const JENIS_DAMPAK_HARUS: Record<string, string> = { pelabuhan: "pelabuhan", pasar_rakyat: "komersial", pusat_perbelanjaan: "komersial" };

// ───────────────────────── himpunan nilai sah ─────────────────────────
const STATUS = new Set(["teramati", "diestimasi", "asumsi", "belum_tersedia"]);
const KELOMPOK = new Set(["permintaan", "ekonomi", "fiskal", "sosial"]);
const TUAS = new Set(["biaya", "permintaan", "kapasitas", "aksi_pendamping", "kombinasi"]);
const HASIL = new Set(["layak", "layak_bersyarat", "belum_cukup", "tak_diketahui"]);
const VONIS = new Set(["layak", "layak_bersyarat", "belum_layak", "data_kurang"]);
const JENIS = new Set(["pelabuhan", "komersial", "umum"]);
/** tingkat vonis: untuk membandingkan "naik"; belum_cukup (hasil langkah) setara belum_layak */
const URUT: Record<string, number> = { data_kurang: -1, tak_diketahui: -1, belum_layak: 0, belum_cukup: 0, layak_bersyarat: 1, layak: 2 };
const AMBANG_LAYAK = 0.8, AMBANG_BELUM = 0.2;
/** aturan keputusan v2: peluang ≥ 0,8 ⇒ layak; 0,2 ≤ peluang < 0,8 ⇒ layak bersyarat; di bawah 0,2 ⇒ belum layak (p50 dan p90 mengikuti peluang) */
const hasilDariPeluang = (p: number): string => (p >= AMBANG_LAYAK ? "layak" : p >= AMBANG_BELUM ? "layak_bersyarat" : "belum_cukup");
const dekatAmbang = (p: number, eps: number): boolean => Math.abs(p - AMBANG_LAYAK) <= eps || Math.abs(p - AMBANG_BELUM) <= eps;

// ───────────────────────── pemeriksa teks ─────────────────────────
/** ISTILAH TERLARANG pada teks awam (rincianTeknis dikecualikan). */
const TERLARANG: ReadonlyArray<readonly [string, RegExp]> = [
  ["Φ / ΔΦ / Δ", /[ΦφΔ]/],
  ["p10", /(?<![A-Za-z0-9])p10(?![0-9])/i], ["p50", /(?<![A-Za-z0-9])p50(?![0-9])/i], ["p90", /(?<![A-Za-z0-9])p90(?![0-9])/i],
  ["ENPV", /ENPV/i], ["BCR", /(?<![A-Za-z])BCR(?![A-Za-z])/], ["B/C", /(?<![A-Za-z])B\/C(?![A-Za-z])/],
  ["rasio manfaat-biaya", /rasio\s+manfaat[\s-]+biaya/i], ["rentang wajar", /rentang\s+wajar/i], ["skenario", /skenario/i], ["keluarga layanan", /keluarga\s+layanan/i],
  ["horizon", /horizon/i], ["umur ekonomis", /umur\s+ekonomis/i], ["Monte Carlo", /monte[\s-]*carlo/i], ["lensa", /lensa/i],
];
/** kebocoran nilai program / format asing: berlaku di SEMUA teks termasuk rincianTeknis */
const ANOMALI: ReadonlyArray<readonly [string, RegExp]> = [
  ["NaN", /(?<![A-Za-z])NaN(?![A-Za-z])/], ["Infinity", /Infinity/i], ["undefined", /(?<![A-Za-z])undefined(?![A-Za-z])/i], ["null", /(?<![A-Za-z])null(?![A-Za-z])/i],
  ["[object …]", /\[object\s/i], ["sisa templat ${…}", /\$\{|\{\{|\}\}/], ["angka berbahasa Inggris", /\b(billion|million|trillion|thousand)\b/i],
];
/** format dan ejaan rusak yang terlihat pembaca awam (berlaku di SEMUA teks termasuk rincianTeknis) */
const FORMAT_RUSAK: ReadonlyArray<readonly [string, RegExp]> = [
  ["urutan Rupiah salah: angka mendahului \"Rp\" (seharusnya mis. \"Rp16,4 miliar\")", /\d(?:[.,]\d+)*\s+Rp\s+(?:miliar|juta|triliun|ribu)\b/],
  ["singkatan berhuruf kecil di depan (mis. \"iGD\"; seharusnya \"IGD\")", /(?<![A-Za-z])(?!kVA)[a-z][A-Z]{2,}(?![A-Za-z])/],
  ["satuan ganda \"/tahun per tahun\"", /\/tahun\s+per\s+tahun/i],
  ["kata berulang berurutan", /(?<![\p{L}-])([\p{L}]{3,})\s+\1(?![\p{L}-])/iu],
  ["rentang berujung sama (mis. \"12.500–12.500\": tak ada ketidakpastian yang perlu ditampilkan)", /(?<![\d.,])(\d+(?:[.,]\d+)*)\s*[–-]\s*\1(?![\d.,])/],
  ["huruf besar di tengah kalimat (mis. \"(muatan Sekitar 90 ribu ton)\"; sisa penyambungan teks)", /(?<=[a-z,;(])\s+(?:Sekitar|Misalnya|Dengan|Karena|Bila|Jika|Agar|Namun|Tetapi|Selain|Hanya|Paling|Lebih|Kurang|Dari|Pada|Untuk|Yang|Dan|Atau)\b/],
];
/** kalimat yang diawali huruf kecil sesudah titik/tanda seru/tanya ("... 0,17). pelu..."); singkatan umum (mis., dll., dsb.) dan penomoran dikecualikan */
const SINGKATAN = new Set(["hal", "ed", "vol", "tab", "gbr", "mis", "dll", "dsb", "dst", "dkk", "yg", "dg", "tgl", "hlm", "no", "ca", "sbb", "spt", "cth", "dr", "ir", "a.n", "s.d", "u.p"]);
function awalKecil(teks: string): string[] {
  const hasil: string[] = [];
  for (const m of teks.matchAll(/(\S+?)([.!?])\s+([a-z])/g)) {
    const kata = m[1].toLowerCase().replace(/^[("“]+/, "");
    if (SINGKATAN.has(kata) || /^\d+$/.test(kata) || /^[a-z]$/.test(kata)) continue;
    hasil.push(teks.slice(Math.max(0, (m.index ?? 0) - 10), (m.index ?? 0) + m[0].length + 24).replace(/\s+/g, " "));
  }
  return hasil;
}
const cuplik = (teks: string, re: RegExp): string => { const m = re.exec(teks); if (!m) return ""; const i = m.index; return teks.slice(Math.max(0, i - 28), Math.min(teks.length, i + m[0].length + 28)).replace(/\s+/g, " "); };
const hingga = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const adaTeks = (x: unknown): x is string => typeof x === "string" && x.trim().length > 0;

/** Angka berformat salah menurut aturan Indonesia: titik sebagai desimal ("Rp18.00", "0.95", "12.5 kapal") atau angka besar tanpa pemisah ribuan ("Rp200000"). Pemisah ribuan sah ("1.200", "12.345.678") lolos. */
function formatSalah(teks: string): string[] {
  const hasil: string[] = [];
  const lewati = (i: number): boolean => /[A-Za-z]/.test(teks[i - 1] ?? "") && teks.slice(Math.max(0, i - 2), i) !== "Rp"; // "v1.2", "M1.5": bukan angka biasa
  for (const m of teks.matchAll(/(?<![\d.,])(\d+(?:\.\d+)+)(?!\d|[.,]\d)/g)) {
    const i = m.index ?? 0;
    if (lewati(i) || /^[1-9]\d{0,2}(?:\.\d{3})+$/.test(m[1])) continue;
    hasil.push(`"${m[1]}" (titik desimal: format Indonesia memakai koma, mis. 18,00)`);
  }
  for (const m of teks.matchAll(/(?<![\d.,])(\d{5,})(?!\d|[.,]\d)/g)) { if (!lewati(m.index ?? 0)) hasil.push(`"${m[1]}" (angka besar tanpa pemisah ribuan)`); }
  return hasil;
}

/** jumlah kalimat: titik pada singkatan dan angka (1.200; 18,5) tidak dihitung sebagai akhir kalimat */
function hitungKalimat(teks: string): number {
  const t = teks.trim();
  if (!t) return 0;
  const lindung = t.replace(/\b(mis|dll|dsb|dst|dkk|yg|dg|tgl|hlm|no|ca|sbb|spt|cth|dr|ir)\.(?=\s)/gi, "$1§").replace(/(\d)\.(?=\d)/g, "$1§").replace(/\bRp\./g, "Rp§");
  return lindung.split(/(?<=[.!?])\s+/).filter(s => /[\p{L}\p{N}]/u.test(s)).length;
}

type Lapor = (modul: string, pesan: string) => void;
interface OpsiTeks { teknis?: boolean; sumber?: boolean }
function periksaTeks(lapor: Lapor, modul: string, jalur: string, teks: unknown, o: OpsiTeks = {}): void {
  if (typeof teks !== "string") { lapor(modul, `${jalur}: bukan teks (${teks === null ? "null" : typeof teks})`); return; }
  if (!teks.trim()) { lapor(modul, `${jalur}: teks kosong`); return; }
  if (!o.teknis) for (const [nama, re] of TERLARANG) if (re.test(teks)) lapor(modul, `${jalur}: istilah terlarang "${nama}" → «${cuplik(teks, re)}»`);
  for (const [nama, re] of ANOMALI) if (re.test(teks)) lapor(modul, `${jalur}: kebocoran/format asing "${nama}" → «${cuplik(teks, re)}»`);
  for (const [nama, re] of FORMAT_RUSAK) if (re.test(teks)) lapor(modul, `${jalur}: ${nama} → «${cuplik(teks, re)}»`);
  if (!o.sumber) {
    for (const s of awalKecil(teks)) lapor(modul, `${jalur}: kalimat diawali huruf kecil → «${s}»`);
    const mB = /(?<![\d.,])\d+(?:,\d+)?\s\d{1,3}(?:\.\d{3})+(?![\d.,])/.exec(teks);
    if (mB) lapor(modul, `${jalur}: dua angka berdempet (\"${mB[0]}\": besaran + satuan yang memuat angka; tulis mis. 3.000 m² atau 3 × 1.000 m²) → «${cuplik(teks, /(?<![\d.,])\d+(?:,\d+)?\s\d{1,3}(?:\.\d{3})+(?![\d.,])/)}»`);
  }
  if (!o.sumber) for (const s of formatSalah(teks)) lapor(modul, `${jalur}: format angka salah ${s}`);
}

/** semua bidang angka yang tak terhingga (NaN/±Infinity) di dalam struktur apa pun */
function takHingga(x: unknown, jalur = "$", hasil: string[] = [], dalam = 0): string[] {
  if (dalam > 14) return hasil;
  if (typeof x === "number") { if (!Number.isFinite(x)) hasil.push(`${jalur}=${x}`); }
  else if (Array.isArray(x)) x.forEach((e, i) => takHingga(e, `${jalur}[${i}]`, hasil, dalam + 1));
  else if (x && typeof x === "object") for (const [k, e] of Object.entries(x)) takHingga(e, `${jalur}.${k}`, hasil, dalam + 1);
  return hasil;
}

/** angka dalam teks berformat Indonesia ("1.200", "18,5") → bilangan */
const tokenAngka = (teks: string): number[] => [...teks.matchAll(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g)].map(m => Number(m[0].replace(/\./g, "").replace(",", ".")));
const SKALA = [1, 1e3, 1e6, 1e9, 1e-3, 1e-6, 1e-9];
/** ada angka di teks yang sama dengan `nilai` (toleransi pembulatan; kata "ribu/juta/miliar" boleh memindahkan skala) */
const adaAngka = (teks: string, nilai: number): boolean => tokenAngka(teks).some(t => SKALA.some(s => Math.abs(t * s - nilai) <= Math.max(0.06 * Math.abs(nilai), (Math.abs(nilai * (1 / s)) < 20 ? 1 : 0.5) * s)));

// ───────────────────────── pembentuk kasus ─────────────────────────
interface Kasus { nama: string; templatId: string; aksiId: string; scn: Scenario; proyekId: string; namaProyek: string }
interface OpsiKasus { besaran?: number; biaya?: number; lon?: number; lat?: number; mulai?: number; tag?: string }
const namaPendek = (t: TemplatProyek): string => t.label.replace(/\s*\(.*\)\s*$/, "");
function proyekDari(t: TemplatProyek, a: AksiTemplat, id: string, o: OpsiKasus = {}): Project {
  const lok = t.lokasiBawaan ?? { lon: ZONA[0].lon, lat: ZONA[0].lat };
  const ruas = t.arketipe === "ruas_jaringan";
  return buatProyekLogistik({
    templatId: t.id, aksiId: a.id, mulai: o.mulai ?? 2027, besaran: o.besaran ?? a.besaranBawaan, lon: o.lon ?? lok.lon, lat: o.lat ?? lok.lat, id,
    ...(o.biaya !== undefined ? { biayaRpMiliar: o.biaya } : {}), ...(ruas ? { lon2: ZONA[3].lon, lat2: ZONA[3].lat } : {}),
  });
}
function buatKasus(t: TemplatProyek, a: AksiTemplat, o: OpsiKasus = {}): Kasus {
  return { nama: `${t.id}/${a.id}${o.tag ? ` {${o.tag}}` : ""}`, templatId: t.id, aksiId: a.id, scn: { ...skenarioKosong(2026, 12, 400), proyek: [proyekDari(t, a, "u", o)] }, proyekId: "u", namaProyek: `${namaPendek(t)}: ${a.label}` };
}
const templatWajib = (id: string): TemplatProyek => { const t = cariTemplat(id); assert.ok(t, `templat "${id}" tidak ada di katalog`); return t; };

// ───────────────────────── memo hasil mesin ─────────────────────────
const memoRing = new Map<string, RingkasanProyek | null>();
function ring(k: Kasus, n?: number): RingkasanProyek | null {
  const kunci = `${k.nama}#${n ?? "baku"}`;
  if (!memoRing.has(kunci)) memoRing.set(kunci, ringkasanProyek(ctx, k.scn, k.proyekId, n ? { sampel: n, sampelTemplat: n } : {}));
  return memoRing.get(kunci) ?? null;
}
const ringkasGalat = (e: unknown): string => { const s = e instanceof Error ? `${e.name}: ${e.message}` : String(e); const t = e instanceof Error ? (e.stack ?? "").split("\n").slice(1, 3).map(x => x.trim()).join(" | ") : ""; return `${s.slice(0, 220)}${t ? `  @ ${t.slice(0, 200)}` : ""}`; };

// ───────────────────────── pemeriksa bentuk: dampak daerah ─────────────────────────
function periksaDampak(lapor: Lapor, d: DampakDaerah, templatId: string, wajib: boolean): void {
  const M = "dampak-daerah";
  if (!JENIS.has(d.jenis)) lapor(M, `jenis tak sah: ${String(d.jenis)}`);
  const harus = JENIS_DAMPAK_HARUS[templatId];
  if (harus && d.jenis !== harus) lapor(M, `jenis "${d.jenis}" untuk templat ${templatId} (seharusnya "${harus}")`);
  periksaTeks(lapor, M, "judul", d.judul); periksaTeks(lapor, M, "periode", d.periode); periksaTeks(lapor, M, "kesimpulan", d.kesimpulan);
  if (typeof d.kesimpulan === "string") { const n = hitungKalimat(d.kesimpulan); if (n < 2 || n > 3) lapor(M, `kesimpulan ${n} kalimat (kontrak: 2–3) → «${d.kesimpulan.slice(0, 160)}»`); }
  if (!Array.isArray(d.catatan) || (wajib && d.catatan.length === 0)) lapor(M, "catatan kosong (asumsi besar dan keterbatasan wajib dinyatakan jujur)");
  else d.catatan.forEach((c, i) => periksaTeks(lapor, M, `catatan[${i}]`, c));
  if (!Array.isArray(d.sumber) || (wajib && d.sumber.length === 0)) lapor(M, "sumber kosong (asal parameter wajib disebut)");
  else d.sumber.forEach((c, i) => periksaTeks(lapor, M, `sumber[${i}]`, c, { sumber: true }));
  if (!Array.isArray(d.baris)) { lapor(M, "baris bukan larik"); return; }
  if (wajib && d.baris.length < 4) lapor(M, `hanya ${d.baris.length} baris (minimal 4)`);
  const id = new Set<string>();
  d.baris.forEach((b, i) => {
    const j = `baris[${i}:${b.id}]`;
    if (!adaTeks(b.id)) lapor(M, `${j}: id kosong`); else if (id.has(b.id)) lapor(M, `${j}: id ganda`); else id.add(b.id);
    if (!KELOMPOK.has(b.kelompok)) lapor(M, `${j}: kelompok tak sah "${String(b.kelompok)}"`);
    periksaTeks(lapor, M, `${j}.label`, b.label);
    if (b.angka === null) { periksaTeks(lapor, M, `${j}.sebabKosong (angka null)`, b.sebabKosong); return; }
    if (b.angka === undefined || typeof b.angka !== "object") { lapor(M, `${j}: angka bukan objek/null (${typeof b.angka})`); return; }
    const a = b.angka;
    if (![a.p10, a.p50, a.p90].every(hingga)) { lapor(M, `${j}: p10/p50/p90 tak terhingga (${a.p10}, ${a.p50}, ${a.p90})`); return; }
    if (!(a.p10 <= a.p50 && a.p50 <= a.p90)) lapor(M, `${j}: urutan salah p10=${a.p10} p50=${a.p50} p90=${a.p90} (harus p10 ≤ p50 ≤ p90)`);
    if (!STATUS.has(a.status)) lapor(M, `${j}: status tak sah "${String(a.status)}"`);
    else if (a.status === "belum_tersedia") lapor(M, `${j}: ada angka tetapi status "belum_tersedia" (baris tanpa data harus berangka null + sebabKosong)`);
    if (!adaTeks(a.satuan)) lapor(M, `${j}: satuan kosong`);
    else if (/^(kapal\/tahun|ribu ton\/tahun|orang|%)$/.test(a.satuan) && a.p10 < 0) lapor(M, `${j}: nilai negatif p10=${a.p10} untuk satuan ${a.satuan}`);
    periksaTeks(lapor, M, `${j}.cara`, a.cara); periksaTeks(lapor, M, `${j}.angka.teks`, a.teks);
    if (typeof a.teks === "string" && a.teks.trim()) {
      if (a.p90 > a.p10 && !/[–-]|sampai|hingga|antara|paling (?:banyak|sedikit|tinggi|rendah)|kurang dari|lebih dari|maksimal|minimal/i.test(a.teks)) lapor(M, `${j}.angka.teks tanpa rentang padahal p10 < p90 → «${a.teks.slice(0, 120)}»`);
      if (a.p50 >= 1 && !adaAngka(a.teks, a.p50)) lapor(M, `${j}.angka.teks tidak memuat angka tengah (${a.p50}) → «${a.teks.slice(0, 120)}»`);
    }
  });
  // hubungan logis antarbaris (dikenali dari id): bagian yang ditambah proyek tak boleh melebihi potensi penuh / perputaran seluruh proyek
  const perId = new Map(d.baris.map(b => [b.id, b.angka] as const));
  const PASANG: ReadonlyArray<readonly [string, string]> = [
    ["muatan_beralih", "potensi_kek"], ["kapal_beralih", "potensi_kapal"], ["pdrb_tambahan", "potensi_pdrb"], ["tenaga_kerja", "potensi_tenaga_kerja"], ["pajak_daerah", "potensi_pajak_daerah"], ["retribusi_daerah", "potensi_retribusi_daerah"],
    ["perputaran_tambahan", "perputaran_proyek"], ["perputaran_berpindah", "perputaran_proyek"],
  ];
  for (const [kecil, besar] of PASANG) {
    const a = perId.get(kecil), b = perId.get(besar);
    if (a && b) for (const q of ["p10", "p50", "p90"] as const) if (a[q] > b[q] * (1 + 1e-6) + 1e-9) lapor(M, `baris "${kecil}" (${q}=${a[q]}) melebihi "${besar}" (${b[q]}): bagian proyek tak boleh melebihi keseluruhan`);
  }
  if (wajib && !d.baris.some(b => b.angka)) lapor(M, "tidak ada satu baris pun berangka (semua null): kartu dampak tak berisi");
  if (wajib) {
    const labels = d.baris.map(b => String(b.label ?? "")).join(" | ");
    const harusAda: Array<[string, RegExp]> = templatId === "pelabuhan"
      ? [["kapal yang beralih (Semarang→Kendal)", /kapal/i], ["dampak ekonomi/PDRB", /PDRB|nilai tambah|ekonomi/i], ["retribusi/pajak daerah", /retribusi|pajak/i]]
      : [["perputaran/transaksi sekitar", /perputaran|transaksi/i], ["dampak ekonomi/PDRB", /PDRB|nilai tambah|ekonomi/i], ["retribusi/pajak daerah", /retribusi|pajak/i]];
    for (const [apa, re] of harusAda) if (!re.test(labels)) lapor(M, `tidak ada baris untuk "${apa}" (label: ${labels.slice(0, 200)})`);
  }
}

// ───────────────────────── pemeriksa bentuk: saran ─────────────────────────
function periksaLangkah(lapor: Lapor, l: LangkahSaran, i: number, vonisDasar: string | undefined): void {
  const M = "saran-layak", j = `langkah[${i}]`;
  if (!TUAS.has(l.tuas)) lapor(M, `${j}: tuas tak sah "${String(l.tuas)}"`);
  periksaTeks(lapor, M, `${j}.judul`, l.judul);
  if (typeof l.judul === "string" && l.judul.length > 60) lapor(M, `${j}.judul ${l.judul.length} karakter (harus pendek)`);
  periksaTeks(lapor, M, `${j}.kalimat`, l.kalimat);
  if (l.catatan !== null) periksaTeks(lapor, M, `${j}.catatan`, l.catatan);
  if (!HASIL.has(l.hasil)) lapor(M, `${j}: hasil tak sah "${String(l.hasil)}"`);
  if (!STATUS.has(l.status)) lapor(M, `${j}: status tak sah "${String(l.status)}"`);
  if (!adaTeks(l.satuan)) lapor(M, `${j}: satuan kosong`);
  for (const [n, v] of [["nilaiKini", l.nilaiKini], ["nilaiTarget", l.nilaiTarget]] as const) if (v !== null && !hingga(v)) lapor(M, `${j}.${n} bukan null atau angka terhingga (${String(v)})`);
  if (l.peluang !== null && !(hingga(l.peluang) && l.peluang >= 0 && l.peluang <= 1)) lapor(M, `${j}.peluang di luar 0–1 (${String(l.peluang)})`);
  if (l.nilaiTarget !== null && typeof l.kalimat === "string" && !/\d/.test(l.kalimat)) lapor(M, `${j}.kalimat tanpa angka padahal nilaiTarget ada («${l.kalimat.slice(0, 100)}»)`);
  // hasil dan peluang harus satu cerita (aturan v2: peluang menentukan vonis)
  // ("belum_cukup" boleh berarti "tidak menaikkan vonis dasar": mis. dasar sudah layak bersyarat dan langkah ini hanya menaikkan peluang di dalam pita yang sama)
  if (hingga(l.peluang) && HASIL.has(l.hasil) && l.hasil !== "tak_diketahui" && !dekatAmbang(l.peluang, 0.012)) {
    const tersirat = hasilDariPeluang(l.peluang);
    const takMenaikkan = l.hasil === "belum_cukup" && vonisDasar !== undefined && URUT[vonisDasar] >= URUT[tersirat];
    if (tersirat !== l.hasil && !takMenaikkan) lapor(M, `${j}: hasil "${l.hasil}" tidak cocok dengan peluang ${(100 * l.peluang).toFixed(1)}% (aturan: ≥ 80% layak, 20–80% layak bersyarat, < 20% belum cukup)`);
  }
}

function periksaSaran(lapor: Lapor, k: Kasus, s: SaranLayak, vonisKartu: string | undefined, peluangKartu: number | undefined, dasarN: RingkasanProyek | null): void {
  const M = "saran-layak";
  periksaTeks(lapor, M, "ringkas", s.ringkas);
  if (typeof s.adaJalan !== "boolean") lapor(M, `adaJalan bukan boolean (${String(s.adaJalan)})`);
  if (!hingga(s.sampel) || s.sampel <= 0) lapor(M, `sampel tak sah (${String(s.sampel)})`);
  if (!Array.isArray(s.langkah)) { lapor(M, "langkah bukan larik"); return; }
  if (s.langkah.length > 4) lapor(M, `${s.langkah.length} langkah (maksimum 4)`);
  if (s.adaJalan === false) periksaTeks(lapor, M, "alasanTakAdaJalan (adaJalan=false)", s.alasanTakAdaJalan);
  else if (s.alasanTakAdaJalan !== null && s.alasanTakAdaJalan !== undefined) lapor(M, "adaJalan=true tetapi alasanTakAdaJalan terisi");
  // vonis dasar pada jumlah simulasi yang sama dengan saran
  const vonisDasar = dasarN?.ringkasanKeputusan.rekomendasi ?? vonisKartu;
  s.langkah.forEach((l, i) => periksaLangkah(lapor, l, i, vonisDasar));
  for (const x of takHingga(s)) lapor(M, `angka tak terhingga di ${x}`);
  // konsistensi adaJalan dengan langkah, dan dengan kartu
  if (vonisDasar === undefined) return;
  const naik = s.langkah.some(l => URUT[l.hasil] > URUT[vonisDasar]);
  if (s.adaJalan === true && s.langkah.length > 0 && !naik) lapor(M, `adaJalan=true tetapi tak ada langkah yang menaikkan vonis dari "${vonisDasar}" (hasil langkah: ${s.langkah.map(l => l.hasil).join(", ")})`);
  // adaJalan=false boleh menyertakan langkah yang menaikkan vonis HANYA bila langkah itu diakui sangat berat (alasan atau catatan langkah menyebutnya); selain itu kartu bertentangan dengan dirinya sendiri
  if (s.adaJalan === false && naik) {
    const BERAT = /berat|tidak realistis|tak realistis|belum tentu masuk akal|tidak masuk akal|sulit/i;
    const diakui = BERAT.test(s.alasanTakAdaJalan ?? "") && s.langkah.filter(l => URUT[l.hasil] > URUT[vonisDasar]).every(l => BERAT.test(l.catatan ?? "") || BERAT.test(s.alasanTakAdaJalan ?? ""));
    if (!diakui) lapor(M, `adaJalan=false padahal ada langkah yang menaikkan vonis dari "${vonisDasar}" (${s.langkah.map(l => `${l.tuas}:${l.hasil}`).join(", ")}) dan alasanTakAdaJalan tidak mengakui langkah itu sebagai sangat berat`);
  }
  if (vonisKartu === "belum_layak" || vonisKartu === "layak_bersyarat") {
    if (s.adaJalan && s.langkah.length === 0) lapor(M, `saran menyatakan proyek SUDAH layak, tetapi kartu menyatakan "${vonisKartu}" (peluang kartu ${peluangKartu === undefined ? "?" : (100 * peluangKartu).toFixed(1)}%; saran memakai ${s.sampel} simulasi, kartu 400): dua keterangan bertentangan di layar yang sama`);
  }
  if (vonisKartu === "layak" && s.langkah.length > 0) lapor(M, `kartu menyatakan "layak" tetapi saran menawarkan ${s.langkah.length} langkah agar layak (peluang kartu ${peluangKartu === undefined ? "?" : (100 * peluangKartu).toFixed(1)}%)`);
}

/** Pasang langkah biaya atau kapasitas pada SALINAN skenario lalu hitung ulang lewat mesin kartu: peluang tak boleh turun (biaya) dan harus sama dengan klaim langkah. */
function hitungUlangLangkah(lapor: Lapor, k: Kasus, s: SaranLayak, dasarN: RingkasanProyek | null): void {
  const M = "saran-layak", p0 = k.scn.proyek.find(x => x.id === k.proyekId);
  if (!p0 || !p0.umum || !dasarN) return;
  const aksi = cariTemplat(p0.umum.templatId)?.aksi.find(a => a.id === p0.umum!.aksiId);
  const paket = k.scn.proyek.filter(q => q.jenis === "logistik" && q.umum?.templatId === p0.umum!.templatId);
  s.langkah.forEach((l, i) => {
    const j = `langkah[${i}] (${l.tuas})`;
    if (l.tuas !== "biaya" && l.tuas !== "kapasitas") return;
    if (!hingga(l.nilaiKini) || !hingga(l.nilaiTarget) || l.nilaiKini <= 0 || l.nilaiTarget <= 0) { lapor(M, `${j}: nilaiKini/nilaiTarget bukan angka positif (${String(l.nilaiKini)} → ${String(l.nilaiTarget)})`); return; }
    const f = l.nilaiTarget / l.nilaiKini;
    let proyek: Project[];
    if (l.tuas === "biaya") {
      const biayaPaket = paket.reduce((a, q) => a + q.biayaRpMiliar, 0);
      if (!/miliar/i.test(l.satuan)) { lapor(M, `${j}: satuan "${l.satuan}" bukan Rp miliar; tak dapat dipasang pada salinan skenario`); return; }
      if (Math.abs(l.nilaiKini - biayaPaket) > 0.01 * biayaPaket + 1e-6) lapor(M, `${j}: nilaiKini ${l.nilaiKini} ≠ biaya proyek di skenario ${biayaPaket}`);
      if (!(l.nilaiTarget < l.nilaiKini)) lapor(M, `${j}: langkah "turunkan biaya" tetapi target ${l.nilaiTarget} ≥ kini ${l.nilaiKini}`);
      proyek = k.scn.proyek.map(q => (paket.includes(q) ? { ...q, biayaRpMiliar: q.biayaRpMiliar * f } : q));
    } else {
      if (Math.abs(l.nilaiKini - p0.umum!.besaran) > 0.01 * p0.umum!.besaran + 1e-9) lapor(M, `${j}: nilaiKini ${l.nilaiKini} ≠ besaran proyek ${p0.umum!.besaran}`);
      if (aksi && l.nilaiTarget > aksi.besaranMaks * (1 + 1e-9)) lapor(M, `${j}: target ${l.nilaiTarget} melebihi batas besaran aksi (${aksi.besaranMaks} ${aksi.satuanBesaran})`);
      proyek = k.scn.proyek.map(q => (q.id === k.proyekId ? { ...q, biayaRpMiliar: q.biayaRpMiliar * f, umum: { ...q.umum!, besaran: q.umum!.besaran * f } } : q));
    }
    let baru: RingkasanProyek | null;
    try { baru = ringkasanProyek(ctx, { ...k.scn, proyek }, k.proyekId, { sampel: s.sampel, sampelTemplat: s.sampel }); } catch (e) { lapor(M, `${j}: hitung ulang pada salinan skenario melempar galat: ${ringkasGalat(e)}`); return; }
    if (!baru) { lapor(M, `${j}: hitung ulang pada salinan skenario mengembalikan null`); return; }
    const pBaru = baru.ringkasanKeputusan.peluangRasioMinSatu, pDasar = dasarN.ringkasanKeputusan.peluangRasioMinSatu, rBaru = baru.ringkasanKeputusan.rekomendasi;
    if (RINCI) console.log(`    hitung-ulang ${j}: target=${l.nilaiTarget} klaim P=${l.peluang === null ? "null" : (100 * l.peluang).toFixed(1)}% hasil=${l.hasil}; mesin P=${(100 * pBaru).toFixed(1)}% (${rBaru}); dasar P=${(100 * pDasar).toFixed(1)}% (n=${s.sampel})`);
    if (l.tuas === "biaya" && pBaru < pDasar - 1e-9) lapor(M, `${j}: biaya diturunkan ke ${l.nilaiTarget} tetapi peluang TURUN pada hitung ulang: ${(100 * pDasar).toFixed(1)}% → ${(100 * pBaru).toFixed(1)}%`);
    if (URUT[rBaru] < URUT[dasarN.ringkasanKeputusan.rekomendasi] && l.tuas === "biaya") lapor(M, `${j}: vonis TURUN setelah biaya diturunkan (${dasarN.ringkasanKeputusan.rekomendasi} → ${rBaru})`);
    if (l.peluang !== null && Math.abs(pBaru - l.peluang) > 0.03) lapor(M, `${j}: klaim peluang ${(100 * l.peluang).toFixed(1)}% ≠ hitung ulang mesin kartu ${(100 * pBaru).toFixed(1)}% (selisih > 3 poin pada ${s.sampel} simulasi yang sama)`);
    if (l.hasil !== "tak_diketahui" && !dekatAmbang(pBaru, 0.02) && hasilDariPeluang(pBaru) !== l.hasil) lapor(M, `${j}: klaim hasil "${l.hasil}" ≠ hitung ulang "${hasilDariPeluang(pBaru)}" (peluang mesin ${(100 * pBaru).toFixed(1)}%)`);
  });
}

// ───────────────────────── pemeriksa bentuk: kesimpulan awam ─────────────────────────
const KATA_VONIS: Record<string, RegExp> = { belum_layak: /belum|tidak|kurang|masih/i, layak_bersyarat: /bersyarat|syarat|jika|bila|asal|catatan|perlu/i, layak: /layak/i, data_kurang: /data|belum (bisa|dapat|cukup)|tidak (bisa|dapat)/i };
function periksaKesimpulan(lapor: Lapor, k: KesimpulanAwam, vonisKartu: string | undefined, label: string, dampak: DampakDaerah | null = null): void {
  const M = "kesimpulan-awam";
  if (!VONIS.has(k.vonis)) lapor(M, `${label}: vonis tak sah "${String(k.vonis)}"`);
  else if (vonisKartu !== undefined && k.vonis !== vonisKartu) lapor(M, `${label}: vonis "${k.vonis}" ≠ vonis kartu "${vonisKartu}"`);
  periksaTeks(lapor, M, `${label} judulVonis`, k.judulVonis);
  if (typeof k.judulVonis === "string") {
    const j = k.judulVonis.toLowerCase();
    const cocok = k.vonis === "belum_layak" ? /belum layak/.test(j) : k.vonis === "layak_bersyarat" ? /bersyarat/.test(j) : k.vonis === "layak" ? /layak/.test(j) && !/belum|bersyarat/.test(j) : /data/.test(j);
    if (VONIS.has(k.vonis) && !cocok) lapor(M, `${label}: judulVonis "${k.judulVonis}" tidak menggambarkan vonis "${k.vonis}"`);
  }
  periksaTeks(lapor, M, `${label} kesimpulan`, k.kesimpulan);
  if (typeof k.kesimpulan === "string" && k.kesimpulan.trim()) {
    const n = hitungKalimat(k.kesimpulan);
    if (n < 2 || n > 3) lapor(M, `${label}: kesimpulan ${n} kalimat (kontrak: 2–3) → «${k.kesimpulan.slice(0, 200)}»`);
    if (VONIS.has(k.vonis) && !KATA_VONIS[k.vonis].test(k.kesimpulan)) lapor(M, `${label}: kesimpulan tak menyebut vonis "${k.vonis}" → «${k.kesimpulan.slice(0, 160)}»`);
    if (k.vonis !== "layak" && /(?<!belum )(?<!tidak )\bsudah layak\b/i.test(k.kesimpulan)) lapor(M, `${label}: kesimpulan mengatakan "sudah layak" padahal vonis "${k.vonis}"`);
  }
  if (!Array.isArray(k.blok) || k.blok.length === 0) lapor(M, `${label}: blok kosong (kartu tanpa uraian awam)`);
  else k.blok.forEach((b, i) => {
    periksaTeks(lapor, M, `${label} blok[${i}].judul`, b.judul);
    if (!Array.isArray(b.isi) || b.isi.length === 0) lapor(M, `${label} blok[${i}] "${String(b.judul)}": isi kosong`);
    else b.isi.forEach((t, q) => periksaTeks(lapor, M, `${label} blok[${i}] "${String(b.judul)}".isi[${q}]`, t));
  });
  if (!Array.isArray(k.rincianTeknis)) lapor(M, `${label}: rincianTeknis bukan larik`);
  else k.rincianTeknis.forEach((r, i) => { periksaTeks(lapor, M, `${label} rincianTeknis[${i}].label`, r.label, { teknis: true }); periksaTeks(lapor, M, `${label} rincianTeknis[${i}] "${String(r.label)}".teks`, r.teks, { teknis: true }); });
  for (const x of takHingga({ ...k, poin: undefined })) lapor(M, `${label}: angka tak terhingga di ${x}`);
  if (POIN) periksaPoin(lapor, k, label, dampak);
}

// ───────────────────────── pemeriksa bentuk: poin kesimpulan (KesimpulanAwam.poin) ─────────────────────────
const ID_POIN = /^[a-z][a-z0-9_-]*$/;
const ID_POIN_VONIS = "penilaian-vonis";
const KELOMPOK_POIN = new Set(["didapat", "penilaian"]);
const jumlahKata = (t: string): number => t.trim().split(/\s+/).filter(Boolean).length;
interface Bilangan { teks: string; nilai: number; desimal: number }
/** bilangan berformat Indonesia ("1.200", "18,5") beserta jumlah angka desimal yang ditampilkan */
function bilangan(teks: string): Bilangan[] {
  return [...teks.matchAll(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g)].map(m => {
    const [bulat, pecahan = ""] = m[0].replace(/\./g, "").split(",");
    return { teks: m[0], nilai: Number(pecahan ? `${bulat}.${pecahan}` : bulat), desimal: pecahan.length };
  });
}
/** dua bilangan yang tampil sama menurut pembulatan pada digit terakhir yang ditampilkan, atau hanya beda satuan ("110 juta" ↔ "0,11 miliar", "26 ribu" ↔ "26.000") */
function sebangun(a: Bilangan, b: Bilangan): boolean {
  if (Math.abs(a.nilai - b.nilai) <= 0.5 * 10 ** -Math.min(a.desimal, b.desimal) + 1e-9) return true;
  return [1e3, 1e6, 1e9, 1e-3, 1e-6, 1e-9].some(s => Math.abs(a.nilai - b.nilai * s) <= Math.max(0.5 * 10 ** -a.desimal, 0.01 * Math.abs(a.nilai)) + 1e-9);
}
const cuplikPoin = (t: unknown, n = 150): string => String(t).replace(/\s+/g, " ").slice(0, n);

/**
 * Aturan poin (id aturan tampil pada pesan agar pelanggaran dapat dikelompokkan): poin.ada, poin.jumlah, poin.id, poin.kelompok, poin.urutan, poin.didapat, poin.vonis, poin.ringkas, poin.hitung, poin.status,
 * poin.kesesuaian (tak bertentangan dengan vonis), poin.angka (angka karangan), poin.tak-hingga. Kontrak: saran-dampak-tipe.ts "POIN KESIMPULAN".
 */
function periksaPoin(lapor: Lapor, k: KesimpulanAwam, label: string, dampak: DampakDaerah | null): void {
  const M = "kesimpulan-awam";
  const mentah: unknown = k.poin;
  if (mentah === undefined || mentah === null) { lapor(M, `${label}: poin tidak ada (KesimpulanAwam.poin belum diisi)`); return; }
  if (!Array.isArray(mentah)) { lapor(M, `${label}: poin.ada: poin bukan larik (${typeof mentah})`); return; }
  const poin = mentah as PoinKesimpulan[];
  if (poin.length < 2 || poin.length > 9) lapor(M, `${label}: poin.jumlah: ${poin.length} butir (kontrak: 2–9)`);
  for (const x of takHingga(poin, "poin")) lapor(M, `${label}: poin.tak-hingga: angka tak terhingga di ${x}`);

  const idAda = new Set<string>(), ringkasAda = new Map<string, string>();
  let adaDidapat = false, sudahPenilaian = false;
  const penilaian: PoinKesimpulan[] = [];
  poin.forEach((p, i) => {
    const j = `${label} poin[${i}${p && typeof p.id === "string" ? `:${p.id}` : ""}]`;
    if (!p || typeof p !== "object") { lapor(M, `${j}: poin.ada: butir bukan objek`); return; }
    // 2. id, kelompok, urutan
    if (!adaTeks(p.id)) lapor(M, `${j}: poin.id: id kosong atau bukan teks`);
    else {
      if (!ID_POIN.test(p.id)) lapor(M, `${j}: poin.id: id "${p.id}" tak sesuai pola ^[a-z][a-z0-9_-]*$ (huruf kecil, angka, tanda hubung, garis bawah)`);
      if (idAda.has(p.id)) lapor(M, `${j}: poin.id: id "${p.id}" kembar`);
      idAda.add(p.id);
    }
    if (!KELOMPOK_POIN.has(p.kelompok)) lapor(M, `${j}: poin.kelompok: kelompok tak sah "${String(p.kelompok)}" (didapat | penilaian)`);
    else if (p.kelompok === "didapat") { adaDidapat = true; if (sudahPenilaian) lapor(M, `${j}: poin.urutan: poin "didapat" muncul SESUDAH poin "penilaian" (semua didapat harus mendahului penilaian)`); }
    else { sudahPenilaian = true; penilaian.push(p); }
    // 3. hanya poin vonis yang bertanda
    if (p.tanda !== undefined && p.id !== ID_POIN_VONIS) lapor(M, `${j}: poin.vonis: hanya poin "${ID_POIN_VONIS}" boleh punya tanda; poin ini bertanda "${String(p.tanda)}"`);
    // 4. ringkas
    if (typeof p.ringkas !== "string" || !p.ringkas.trim()) lapor(M, `${j}: poin.ringkas: ringkas kosong atau bukan teks`);
    else {
      const t = p.ringkas.trim();
      periksaTeks(lapor, M, `${j}.ringkas`, t);
      const nk = hitungKalimat(t), nw = jumlahKata(t);
      if (nk > 1) lapor(M, `${j}: poin.ringkas: ${nk} kalimat (kontrak: satu kalimat) → «${cuplikPoin(t)}»`);
      if (nw < 4 || nw > 26) lapor(M, `${j}: poin.ringkas: ${nw} kata (kontrak: 4–26) → «${cuplikPoin(t)}»`);
      if (/^\p{Ll}/u.test(t)) lapor(M, `${j}: poin.ringkas: diawali huruf kecil → «${cuplikPoin(t, 60)}»`);
      const norm = t.toLowerCase().replace(/\s+/g, " "), sebelum = ringkasAda.get(norm);
      if (sebelum !== undefined) lapor(M, `${j}: poin.ringkas: ringkas kembar dengan poin "${sebelum}" → «${cuplikPoin(t, 100)}»`); else ringkasAda.set(norm, String(p.id));
      // kesesuaian dengan vonis: poin vonis tak boleh berkata "sudah layak" padahal vonis bukan layak (poin lain, mis. langkah saran, boleh berkata "bila ..., sudah layak")
      if (p.id === ID_POIN_VONIS && k.vonis !== "layak" && /(?<!belum )(?<!tidak )\bsudah layak\b/i.test(t)) lapor(M, `${j}: poin.kesesuaian: poin vonis mengatakan "sudah layak" padahal vonis "${k.vonis}" → «${cuplikPoin(t, 120)}»`);
    }
    // 4. hitung
    if (!Array.isArray(p.hitung)) lapor(M, `${j}: poin.hitung: hitung bukan larik`);
    else {
      if (p.hitung.length === 0 && (p.id === ID_POIN_VONIS || p.kelompok === "didapat")) lapor(M, `${j}: poin.hitung: poin ${p.id === ID_POIN_VONIS ? "vonis" : "\"didapat\""} tanpa baris hitung (wajib minimal 1)`);
      p.hitung.forEach((h, q) => {
        const jj = `${j}.hitung[${q}]`;
        if (!h || typeof h !== "object") { lapor(M, `${jj}: poin.hitung: baris bukan objek`); return; }
        periksaTeks(lapor, M, `${jj}.label`, h.label);
        periksaTeks(lapor, M, `${jj}.teks`, h.teks);
        if (typeof h.teks === "string" && typeof p.ringkas === "string" && h.teks.trim() !== "" && h.teks.trim() === p.ringkas.trim()) lapor(M, `${j}: poin.hitung: hitung[${q}].teks sama persis dengan ringkas (bukan perhitungan) → «${cuplikPoin(h.teks, 100)}»`);
      });
    }
    // 4. status
    if (p.status !== undefined && !STATUS.has(p.status)) lapor(M, `${j}: poin.status: status tak sah "${String(p.status)}" (teramati | diestimasi | asumsi | belum_tersedia)`);
    // 7. keamanan angka: ringkas poin "didapat-<id baris dampak>" hanya memuat bilangan yang ada pada baris itu (teks, cara; juga label dan periode sebagai keterangan keluaran mesin)
    if (dampak && p.kelompok === "didapat" && typeof p.id === "string" && p.id.startsWith("didapat-") && typeof p.ringkas === "string") {
      const polos = (s: string): string => s.replace(/[-_]/g, ""); // "didapat-kapal-beralih" dan "didapat-kapal_beralih" sama-sama menunjuk baris "kapal_beralih"
      const baris = dampak.baris.find(b => polos(b.id) === polos((p.id as string).slice("didapat-".length)));
      if (baris) {
        // baris pendamping (mis. "potensi_pdrb_persen" untuk poin "didapat-potensi_pdrb") sah sebagai sumber angka; KONTRAK_ANGKA_KETAT=1 membatasi pada baris poin itu sendiri
        const lain = ANGKA_KETAT ? [] : dampak.baris.filter(b => b !== baris && b.angka).map(b => b.angka!.teks);
        const sumber = [baris.label, dampak.periode, ...lain, ...(baris.angka ? [baris.angka.teks, baris.angka.cara] : [baris.sebabKosong ?? ""])].flatMap(bilangan);
        const tahun = (b: Bilangan): boolean => b.desimal === 0 && !b.teks.includes(".") && b.nilai >= 2000 && b.nilai <= 2100; // tahun linimasa proyek (mulai beroperasi, dst.) berasal dari kartu, bukan dari baris dampak
        for (const b of bilangan(p.ringkas)) if (!tahun(b) && !sumber.some(s => sebangun(b, s))) lapor(M, `${j}: poin.angka: angka karangan "${b.teks}" di ringkas tidak ada pada baris dampak "${baris.id}" (teks: «${cuplikPoin(baris.angka?.teks ?? baris.sebabKosong ?? "", 90)}»; cara: «${cuplikPoin(baris.angka?.cara ?? "", 90)}») → «${cuplikPoin(p.ringkas, 130)}»`);
      }
    }
  });
  // 2. minimal satu poin "didapat"
  if (!adaDidapat) lapor(M, `${label}: poin.didapat: tidak ada satu poin "didapat" pun (minimal 1)`);
  // 3. tepat satu poin vonis, kelompok penilaian, tanda sama dengan vonis, ringkas diawali judulVonis, vonis lebih dulu di kelompok penilaian
  const vonisPoin = poin.filter(p => p && p.id === ID_POIN_VONIS);
  if (vonisPoin.length !== 1) lapor(M, `${label}: poin.vonis: ada ${vonisPoin.length} poin "${ID_POIN_VONIS}" (harus tepat 1)`);
  for (const pv of vonisPoin) {
    if (pv.kelompok !== "penilaian") lapor(M, `${label}: poin.vonis: poin vonis berkelompok "${String(pv.kelompok)}" (harus "penilaian")`);
    if (pv.tanda !== k.vonis) lapor(M, `${label}: poin.vonis: tanda "${String(pv.tanda)}" ≠ vonis "${k.vonis}"`);
    if (typeof pv.ringkas === "string") {
      if (typeof k.judulVonis === "string" && !pv.ringkas.startsWith(`${k.judulVonis}: `)) lapor(M, `${label}: poin.vonis: ringkas tidak diawali persis "${k.judulVonis}: " → «${cuplikPoin(pv.ringkas, 100)}»`);
      if (VONIS.has(k.vonis) && !KATA_VONIS[k.vonis].test(pv.ringkas)) lapor(M, `${label}: poin.kesesuaian: ringkas poin vonis tak menyebut vonis "${k.vonis}" → «${cuplikPoin(pv.ringkas, 120)}»`);
    }
    if (penilaian.length > 0 && penilaian[0] !== pv) lapor(M, `${label}: poin.urutan: poin vonis bukan yang pertama di kelompok "penilaian" (kontrak: vonis lebih dulu, lalu sebab-sebabnya)`);
  }
}
const teksAwam = (k: KesimpulanAwam): string => [k.judulVonis, k.kesimpulan, ...k.blok.flatMap(b => [b.judul, ...b.isi])].join("\n");

// ───────────────────────── penjalan satu kasus ─────────────────────────
function jalankanKasus(k: Kasus): string[] {
  const v: string[] = [];
  const lapor: Lapor = (modul, pesan) => v.push(`[${modul}] ${k.nama}: ${pesan}`);
  const coba = <T>(modul: string, apa: string, f: () => T): { ok: true; nilai: T } | { ok: false } => { try { return { ok: true, nilai: f() }; } catch (e) { lapor(modul, `${apa} MELEMPAR galat: ${ringkasGalat(e)}`); return { ok: false }; } };
  const snapSkenario = JSON.stringify(k.scn);
  const rinci: string[] = [];

  // (a) ringkasan kartu
  const r = coba("ringkasanProyek", "ringkasanProyek()", () => ring(k));
  const rk = r.ok ? r.nilai : null;
  if (r.ok && rk === null) lapor("ringkasanProyek", "mengembalikan null untuk proyek yang ada");
  const vonis = rk?.ringkasanKeputusan.rekomendasi, peluang = rk?.ringkasanKeputusan.peluangRasioMinSatu;
  if (rk) rinci.push(`vonis=${vonis} P=${(100 * (peluang ?? 0)).toFixed(1)}%`);

  // (c) dampak daerah
  let dampak: DampakDaerah | null = null;
  if (pakai("dampak") || pakai("kesimpulan")) {
    const waktu: number[] = [];
    let pertama: string | undefined;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const h = coba("dampak-daerah", "dampakDaerah()", () => dampakDaerah(ctx, k.scn, k.proyekId));
      waktu.push(performance.now() - t0);
      if (!h.ok) break;
      if (i === 0) { dampak = h.nilai; pertama = JSON.stringify(h.nilai); } else if (JSON.stringify(h.nilai) !== pertama) { lapor("dampak-daerah", "TAK deterministik: panggilan berulang dengan masukan sama menghasilkan keluaran berbeda"); break; }
    }
    const wajib = WAJIB_DAMPAK.has(k.templatId);
    if (dampak === null) { if (wajib) lapor("dampak-daerah", `mengembalikan null untuk templat ${k.templatId} (wajib DampakDaerah)`); } else periksaDampak(lapor, dampak, k.templatId, wajib);
    if (dampak) for (const x of takHingga(dampak)) lapor("dampak-daerah", `angka tak terhingga di ${x}`);
    const terbaik = Math.min(...waktu);
    if (waktu.length && wajib && terbaik > BATAS_DAMPAK_MS) lapor("dampak-daerah", `terlalu lambat: ${terbaik.toFixed(0)} ms terbaik dari ${waktu.length} panggilan (batas ${BATAS_DAMPAK_MS} ms)`);
    rinci.push(`dampak=${dampak ? `${dampak.baris.length}baris/${dampak.baris.filter(b => b.angka).length}berangka` : "null"} ${waktu.map(x => x.toFixed(0)).join("/")}ms`);
  }

  // (b) saran agar layak
  let saran: SaranLayak | null = null;
  if (pakai("saran") || pakai("kesimpulan")) {
    const t0 = performance.now();
    const h = coba("saran-layak", "saranAgarLayak()", () => saranAgarLayak(ctx, k.scn, k.proyekId));
    const ms = performance.now() - t0;
    if (h.ok) {
      saran = h.nilai;
      const perlu = vonis === "belum_layak" || vonis === "layak_bersyarat";
      if (saran === null) { if (perlu) lapor("saran-layak", `mengembalikan null padahal vonis kartu "${vonis}" (wajib SaranLayak)`); }
      else {
        let dasarN: RingkasanProyek | null = null;
        if (perlu && pakai("saran")) { const d = coba("ringkasanProyek", `ringkasanProyek(sampel=${saran.sampel})`, () => ring(k, saran!.sampel)); dasarN = d.ok ? d.nilai : null; }
        periksaSaran(lapor, k, saran, vonis, peluang, dasarN);
        if (perlu && pakai("saran")) hitungUlangLangkah(lapor, k, saran, dasarN);
        if (DETERMINISME && pakai("saran") && perlu) {
          const h2 = coba("saran-layak", "saranAgarLayak() ke-2", () => saranAgarLayak(ctx, k.scn, k.proyekId));
          if (h2.ok && JSON.stringify(h2.nilai) !== JSON.stringify(saran)) lapor("saran-layak", "TAK deterministik: dua panggilan identik menghasilkan saran berbeda");
        }
      }
      if (ms > BATAS_SARAN_MS) lapor("saran-layak", `terlalu lambat: ${ms.toFixed(0)} ms (batas ${BATAS_SARAN_MS} ms; UI membeku)`);
      rinci.push(`saran=${saran ? `${saran.langkah.length}langkah adaJalan=${saran.adaJalan} [${saran.langkah.map(l => `${l.tuas}:${l.hasil}`).join(",")}] n=${saran.sampel}` : "null"} ${ms.toFixed(0)}ms`);
    }
  }

  // (d) kesimpulan awam, dalam empat kombinasi masukan (saran/dampak ada atau kosong)
  if (pakai("kesimpulan") && rk) {
    const snapRing = JSON.stringify(rk), snapSaran = JSON.stringify(saran), snapDampak = JSON.stringify(dampak);
    const varian: Array<[string, SaranLayak | null, DampakDaerah | null]> = [["saran+dampak", saran, dampak], ["tanpa saran dan dampak", null, null], ["hanya saran", saran, null], ["hanya dampak", null, dampak]];
    const sudahDiperiksa = new Set<string>(), idPoinPerVarian = new Map<string, string[]>();
    for (const [label, s, d] of varian) {
      const kunci = `${s ? "S" : "-"}${d ? "D" : "-"}`;
      if (sudahDiperiksa.has(kunci)) continue; // varian sama persis dengan yang sudah diperiksa (mis. saran null ⇒ "hanya dampak" = "saran+dampak")
      sudahDiperiksa.add(kunci);
      const masukan: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: rk, saran: s, dampak: d };
      const h = coba("kesimpulan-awam", `kesimpulanAwam() [${label}]`, () => kesimpulanAwam(masukan));
      if (!h.ok) continue;
      periksaKesimpulan(lapor, h.nilai, vonis, `[${label}]`, d);
      idPoinPerVarian.set(kunci, Array.isArray(h.nilai.poin) ? h.nilai.poin.map(p => String(p?.id)) : []);
      if (POIN) {
        const h2p = coba("kesimpulan-awam", `kesimpulanAwam() ke-2 [${label}]`, () => kesimpulanAwam(masukan));
        if (h2p.ok && !isDeepStrictEqual(h2p.nilai.poin, h.nilai.poin)) lapor("kesimpulan-awam", `[${label}] poin.murni: dua panggilan identik menghasilkan poin berbeda (poin harus murni dan deterministik)`);
      }
      if (label === "saran+dampak") {
        const awam = teksAwam(h.nilai);
        const KONTEKS = new Set(["penduduk_jangkauan", "belanja_ritel_jangkauan", "kapasitas_pelabuhan"]); // latar, bukan dampak proyek
        const berangka = (d?.baris ?? []).filter(b => b.angka && b.angka.p50 >= 1 && !KONTEKS.has(b.id));
        if (d && vonis !== "data_kurang" && berangka.length > 0 && !berangka.some(b => adaAngka(awam, b.angka!.p50))) lapor("kesimpulan-awam", `[${label}] teks awam tak memuat satu pun angka dampak daerah (mis. ${berangka[0].label}: ${berangka[0].angka!.p50}) padahal dampak diberikan sebagai masukan`);
        const langkah0 = s?.langkah[0];
        if (s && s.adaJalan && langkah0 && vonis !== "layak") {
          const angkaAwam = new Set(tokenAngka(awam)), angkaLangkah = tokenAngka(langkah0.kalimat).filter(x => x >= 10);
          const memuat = awam.toLowerCase().includes(langkah0.judul.toLowerCase()) || angkaLangkah.some(x => angkaAwam.has(x)) || (hingga(langkah0.nilaiTarget) && adaAngka(awam, langkah0.nilaiTarget));
          if (!memuat) lapor("kesimpulan-awam", `[${label}] teks awam tak memuat langkah saran pertama ("${langkah0.judul}": ${langkah0.kalimat.slice(0, 90)}…) padahal saran diberikan sebagai masukan`);
        }
        // angka batas biaya yang disebut kesimpulan harus sama dengan target pada saran (dua angka berbeda untuk hal yang sama membingungkan pembaca)
        const targetSah = (s?.langkah ?? []).filter(l => /miliar/i.test(l.satuan) && hingga(l.nilaiTarget)).map(l => l.nilaiTarget as number);
        if (targetSah.length > 0) {
          const teksPoin = (h.nilai.poin ?? []).flatMap(p => [p.ringkas, ...(p.hitung ?? []).map(x => x.teks)]).join("\n"); // batas biaya pada poin dan perhitungannya juga harus sama dengan target saran
          for (const m of `${awam}\n${teksPoin}`.matchAll(/(?:paling banyak|maksimal|tidak lebih dari|setinggi-tingginya)\s+Rp\s*([\d.,]+)\s*(miliar|juta|triliun)/gi)) {
            const x = Number(m[1].replace(/\./g, "").replace(",", ".")) * ({ miliar: 1, juta: 1e-3, triliun: 1e3 } as Record<string, number>)[m[2].toLowerCase()];
            if (!targetSah.some(t => Math.abs(x - t) <= 0.01 * t + 0.0006)) lapor("kesimpulan-awam", `[${label}] batas biaya "${m[0]}" tidak sama dengan target pada saran (${targetSah.map(t => `Rp${t} miliar`).join(" / ")}): dua angka berbeda untuk hal yang sama`);
          }
        }
        const h2 = coba("kesimpulan-awam", "kesimpulanAwam() ke-2", () => kesimpulanAwam(masukan));
        if (h2.ok && JSON.stringify({ ...h2.nilai, poin: undefined }) !== JSON.stringify({ ...h.nilai, poin: undefined })) lapor("kesimpulan-awam", "TAK deterministik: dua panggilan identik menghasilkan keluaran berbeda");
        rinci.push(`kesimpulan=${h.nilai.vonis}/${hitungKalimat(h.nilai.kesimpulan)}kal/${h.nilai.blok.length}blok/${Array.isArray(h.nilai.poin) ? h.nilai.poin.length : "tanpa"}poin`);
      }
    }
    // id poin harus stabil saat kartu dihitung ulang ketika saran tiba: id yang sudah tampil (tanpa saran) tidak boleh hilang ("poin yang sedang dibuka tidak boleh menutup sendiri")
    if (POIN) {
      const [dari, ke] = [idPoinPerVarian.get("-D"), idPoinPerVarian.get("SD")];
      if (dari && ke && dari.length > 0) { const hilang = dari.filter(id => !ke.includes(id)); if (hilang.length > 0) lapor("kesimpulan-awam", `poin.stabil: id poin hilang ketika saran tiba (kartu dihitung ulang, poin yang sedang dibuka menutup sendiri): ${hilang.join(", ")}`); }
      const [dari2, ke2] = [idPoinPerVarian.get("--"), idPoinPerVarian.get("S-")];
      if (dari2 && ke2 && dari2.length > 0) { const hilang = dari2.filter(id => !ke2.includes(id)); if (hilang.length > 0) lapor("kesimpulan-awam", `poin.stabil: id poin hilang ketika saran tiba tanpa dampak: ${hilang.join(", ")}`); }
    }
    if (JSON.stringify(rk) !== snapRing || JSON.stringify(saran) !== snapSaran || JSON.stringify(dampak) !== snapDampak) lapor("kesimpulan-awam", "MEMUTASI masukan (ringkasan/saran/dampak berubah setelah kesimpulanAwam dipanggil)");
  }

  if (JSON.stringify(k.scn) !== snapSkenario) lapor("saran-layak/dampak-daerah", "MEMUTASI skenario masukan (saranAgarLayak/dampakDaerah/ringkasanProyek mengubah scn)");
  if (RINCI) console.log(`  • ${k.nama}: ${rinci.join(" | ")}`);
  return v;
}

function selesai(v: string[], judul: string): void {
  if (v.length === 0) return;
  const per = new Map<string, number>();
  for (const x of v) { const m = /^\[([^\]]+)\]/.exec(x)?.[1] ?? "?"; per.set(m, (per.get(m) ?? 0) + 1); }
  const ringkas = [...per.entries()].map(([m, n]) => `${m}: ${n}`).join(", ");
  // "poin tidak ada" berulang pada tiap kasus dan varian masukan: dilipat menjadi satu baris agar pelanggaran lain tetap terbaca
  const tanpaPoin = v.filter(x => x.includes("poin tidak ada"));
  const daftar = tanpaPoin.length > 0 ? [...v.filter(x => !x.includes("poin tidak ada")), `[kesimpulan-awam] poin tidak ada pada ${tanpaPoin.length} pemanggilan kesimpulanAwam (KesimpulanAwam.poin belum diisi); contoh: ${tanpaPoin[0].replace(/^\[[^\]]+\]\s*/, "")}`] : v;
  const batas = process.env.KONTRAK_SEMUA === "1" ? Infinity : 70; // KONTRAK_SEMUA=1: cetak seluruh pelanggaran (untuk pengelompokan per aturan)
  assert.fail(`${judul}: ${v.length} pelanggaran kontrak (${ringkas})\n${daftar.slice(0, batas).map(x => `  ${x}`).join("\n")}${daftar.length > batas ? `\n  … dan ${daftar.length - batas} lagi (persempit dengan KONTRAK_TEMPLAT / KONTRAK_AKSI / KONTRAK_MODUL, atau KONTRAK_SEMUA=1)` : ""}`);
}

// ═════════════════════════ UJI ═════════════════════════
test("katalog: templat pelabuhan, pasar_rakyat, dan pusat_perbelanjaan (mal) terdaftar dan punya aksi", () => {
  const v: string[] = [];
  for (const id of WAJIB_DAMPAK) { const t = cariTemplat(id); if (!t) v.push(`[templat-proyek] templat "${id}" tidak ada di katalog (daftarTemplat)`); else if (t.aksi.length === 0) v.push(`[templat-proyek] templat "${id}" tanpa aksi`); }
  selesai(v, "katalog");
});

for (const t of daftarTemplat()) {
  if (SARING_TEMPLAT.length && !SARING_TEMPLAT.includes(t.id)) continue;
  test(`kontrak: ${t.id} × semua aksi katalog (${t.aksi.length})`, () => {
    const v: string[] = [];
    for (const a of t.aksi) { if (SARING_AKSI.length && !SARING_AKSI.includes(a.id)) continue; v.push(...jalankanKasus(buatKasus(t, a))); }
    selesai(v, `templat ${t.id}`);
  });
}

test("proyekId tak dikenal, skenario kosong, dan proyek akses (bukan templat): tanpa galat, hasil null yang jujur", () => {
  const v: string[] = [];
  const lapor: Lapor = (modul, pesan) => v.push(`[${modul}] ${pesan}`);
  const pel = templatWajib("pelabuhan");
  const k = buatKasus(pel, pel.aksi[0]);
  const akses: Project = { id: "b", nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan", lon: ZONA[0].lon, lat: ZONA[0].lat, kapasitas: 3000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 12 };
  const scnAkses: Scenario = { ...skenarioKosong(2026, 12, 400), proyek: [akses] };
  const kasusNull: Array<[string, Scenario, string]> = [["id tak dikenal", k.scn, "tidak-ada"], ["skenario kosong", skenarioKosong(2026, 12, 400), "u"], ["proyek akses (jenis bangun)", scnAkses, "b"]];
  for (const [nama, scn, id] of kasusNull) {
    for (const [modul, f] of [["dampak-daerah", () => dampakDaerah(ctx, scn, id)], ["saran-layak", () => saranAgarLayak(ctx, scn, id)]] as const) {
      try { const h = f(); if (h !== null) lapor(modul, `${nama}: seharusnya null, dapat objek`); } catch (e) { lapor(modul, `${nama}: MELEMPAR galat: ${ringkasGalat(e)}`); }
    }
  }
  // kartu proyek akses tetap harus punya kesimpulan awam yang bersih walau tanpa saran dan dampak
  try {
    const rk = ringkasanProyek(ctx, scnAkses, "b");
    if (!rk) lapor("ringkasanProyek", "proyek akses: null");
    else { const kk = kesimpulanAwam({ namaProyek: "Puskesmas baru", ringkasan: rk, saran: null, dampak: null }); periksaKesimpulan((m, p) => lapor(m, `proyek akses: ${p}`), kk, rk.ringkasanKeputusan.rekomendasi, "[tanpa saran dan dampak]"); }
  } catch (e) { lapor("kesimpulan-awam", `proyek akses: MELEMPAR galat: ${ringkasGalat(e)}`); }
  selesai(v, "kasus null");
});

test("kesimpulanAwam: keempat vonis (layak, layak bersyarat, belum layak, data kurang) memberi teks bersih dengan vonis yang sama", () => {
  if (!pakai("kesimpulan")) return;
  const v: string[] = [];
  const pel = templatWajib("pelabuhan"), k = buatKasus(pel, pel.aksi[0]);
  const rk = ring(k); assert.ok(rk, "ringkasan pelabuhan tidak null");
  const dampak = dampakDaerah(ctx, k.scn, k.proyekId);
  for (const rek of ["layak", "layak_bersyarat", "belum_layak", "data_kurang"] as const) {
    const lapor: Lapor = (m, p) => v.push(`[${m}] vonis dipaksa ${rek}: ${p}`);
    // data_kurang memakai keluaran mesin yang NYATA (biaya nol); tiga vonis lain dipaksa pada ringkasan nyata (angka tak diubah)
    const nol = rek === "data_kurang" ? ring(buatKasus(pel, pel.aksi[0], { tag: "biaya nol", biaya: 0 })) : null;
    const paksa: RingkasanProyek = nol ?? { ...rk, ringkasanKeputusan: { ...rk.ringkasanKeputusan, rekomendasi: rek } };
    for (const [label, d] of [["dengan dampak", dampak], ["tanpa dampak", null]] as const) {
      try {
        const masukan: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: paksa, saran: null, dampak: d };
        const hasil = kesimpulanAwam(masukan);
        periksaKesimpulan(lapor, hasil, rek, `[${label}]`, d);
        if (POIN && !isDeepStrictEqual(kesimpulanAwam(masukan).poin, hasil.poin)) lapor("kesimpulan-awam", `[${label}] poin.murni: dua panggilan identik menghasilkan poin berbeda`);
      } catch (e) { lapor("kesimpulan-awam", `[${label}] MELEMPAR galat: ${ringkasGalat(e)}`); }
    }
  }
  selesai(v, "empat vonis");
});

if (TEPI) test("kasus tepi: lokasi di laut, besaran minimum/maksimum, biaya sangat kecil/besar/nol, mulai jauh, dua proyek satu sistem, dua jenis proyek", () => {
  const v: string[] = [];
  for (const id of WAJIB_DAMPAK) {
    const t = cariTemplat(id);
    if (!t || (SARING_TEMPLAT.length && !SARING_TEMPLAT.includes(id))) continue;
    const a = t.aksi[0];
    const kasus: Kasus[] = [
      buatKasus(t, a, { tag: "lokasi laut", lon: 110.45, lat: -6.45 }),
      buatKasus(t, a, { tag: "besaran minimum", besaran: a.besaranMin }),
      buatKasus(t, a, { tag: "besaran maksimum", besaran: a.besaranMaks }),
      buatKasus(t, a, { tag: "biaya 0,05 miliar", biaya: 0.05 }),
      buatKasus(t, a, { tag: "biaya 40.000 miliar", biaya: 40_000 }),
      buatKasus(t, a, { tag: "biaya nol", biaya: 0 }),
      buatKasus(t, a, { tag: "mulai 2040", mulai: 2040 }),
    ];
    for (const kk of kasus) v.push(...jalankanKasus(kk));
  }
  // dua proyek: aksi berbeda pada templat yang sama (satu sistem), dan dua jenis proyek berbeda dalam satu skenario
  const pel = cariTemplat("pelabuhan"), pasar = cariTemplat("pasar_rakyat");
  if (pel && pel.aksi.length > 1 && (!SARING_TEMPLAT.length || SARING_TEMPLAT.includes("pelabuhan"))) {
    const p1 = proyekDari(pel, pel.aksi[0], "u"), p2 = proyekDari(pel, pel.aksi[1], "u2");
    for (const id of ["u", "u2"]) v.push(...jalankanKasus({ nama: `pelabuhan/dua-proyek {${id}}`, templatId: "pelabuhan", aksiId: id === "u" ? pel.aksi[0].id : pel.aksi[1].id, scn: { ...skenarioKosong(2026, 12, 400), proyek: [p1, p2] }, proyekId: id, namaProyek: `Pelabuhan: ${id === "u" ? pel.aksi[0].label : pel.aksi[1].label}` }));
    if (pasar) {
      const q = proyekDari(pasar, pasar.aksi[0], "u3");
      for (const [id, t, a] of [["u", pel, pel.aksi[0]], ["u3", pasar, pasar.aksi[0]]] as const) v.push(...jalankanKasus({ nama: `campuran pelabuhan+pasar {${id}}`, templatId: t.id, aksiId: a.id, scn: { ...skenarioKosong(2026, 12, 400), proyek: [p1, q] }, proyekId: id, namaProyek: `${namaPendek(t)}: ${a.label}` }));
    }
  }
  selesai(v, "kasus tepi");
});

test("dampakDaerah: manfaat bagi daerah tidak berkurang bila proyek diperbesar (besaran minimum ≤ bawaan ≤ maksimum), dan semua baris tetap tertib", () => {
  if (!pakai("dampak")) return;
  const v: string[] = [];
  const NAIK: Record<string, string[]> = {
    pelabuhan: ["muatan_beralih", "pdrb_tambahan", "tenaga_kerja", "pajak_daerah", "retribusi_daerah"],
    pasar_rakyat: ["tambahan_terpakai", "perputaran_tambahan", "nilai_tambah"],
    pusat_perbelanjaan: ["tambahan_terpakai", "perputaran_proyek", "perputaran_tambahan", "nilai_tambah", "tenaga_kerja", "penerimaan_daerah"],
  };
  for (const id of WAJIB_DAMPAK) {
    const t = cariTemplat(id);
    if (!t || (SARING_TEMPLAT.length && !SARING_TEMPLAT.includes(id))) continue;
    for (const a of t.aksi) {
      if (SARING_AKSI.length && !SARING_AKSI.includes(a.id)) continue;
      const titik = [a.besaranMin, a.besaranBawaan, a.besaranMaks];
      const hasil = titik.map(b => { const k = buatKasus(t, a, { besaran: b }); try { return dampakDaerah(ctx, k.scn, k.proyekId); } catch (e) { v.push(`[dampak-daerah] ${id}/${a.id} besaran ${b}: MELEMPAR galat: ${ringkasGalat(e)}`); return null; } });
      for (const rid of NAIK[id]) {
        const p = hasil.map(d => d?.baris.find(b => b.id === rid)?.angka?.p50 ?? null);
        for (let i = 1; i < p.length; i++) { const x = p[i - 1], y = p[i]; if (x !== null && y !== null && y < x * (1 - 1e-9) - 1e-9) v.push(`[dampak-daerah] ${id}/${a.id}: baris "${rid}" TURUN saat proyek diperbesar (besaran ${titik[i - 1]} → ${titik[i]}: p50 ${x} → ${y})`); }
      }
    }
  }
  selesai(v, "monoton terhadap besaran");
});
