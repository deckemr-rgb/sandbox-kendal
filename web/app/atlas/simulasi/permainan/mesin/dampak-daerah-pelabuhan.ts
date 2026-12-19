// Dampak bagi daerah untuk proyek PELABUHAN (templat "pelabuhan"), agen B. Kontrak tipe: saran-dampak-tipe.ts. Murni dan deterministik.
// RANTAI: (1) permintaan: perusahaan KEK Kendal yang sudah beroperasi (69; 144 terdaftar sebagai batas atas) × barang yang lewat laut per perusahaan × bagian yang kini lewat Tanjung Emas (Semarang)
//   × bagian yang mau pindah ke Kendal = POTENSI PENUH (batas atas, tanpa syarat kapasitas dan biaya). BAGIAN YANG DITAMBAH PROYEK INI SAJA = potensi dibatasi kapasitas sistem sesudah proyek, dan nol bila proyek tidak
//   menaikkan kapasitas sistem (titik sempit mesin umum; arus KEK lewat Kendal sebelum proyek dianggap nol). Kapal = muatan ÷ muatan satu kapal. Syarat terwujud di kesimpulan diambil dari mesin yang sama dengan kartu keputusan;
// (2) ekonomi: penghematan biaya angkut + belanja jasa pelabuhan yang tinggal di Kendal × pengganda × rasio nilai tambah → tambahan PDRB, persen PDRB, tenaga kerja;
// (3) fiskal: pajak dan retribusi DAERAH sebagai pangsa tambahan PDRB (parameter bersama). Jasa kepelabuhanan pusat (PNBP) dan pajak pusat BUKAN pendapatan daerah.
// Ketidakpastian: sampel ringan berbenih tetap (n = 400, tanpa Math.random), tiap angka berentang 10%–50%–90% (kemungkinan bawah, tengah, atas).
// Besaran makro dan fiskal (PDRB, PAD, rasio pajak/retribusi, pengganda, PDRB per pekerja) diimpor dari parameter-ekonomi-daerah.ts; bila "belum_tersedia" barisnya berangka null dengan sebab.
import type { Scenario, Status } from "./jenis.ts";
import type { Konteks } from "./simulasi.ts";
import type { MasukanSistem, ProyekUmum, Rentang, TemplatProyek } from "./dampak-tipe.ts";
import type { AngkaPerkiraan, BarisDampakDaerah, DampakDaerah } from "./saran-dampak-tipe.ts";
import * as PARAMETER_BERSAMA from "./parameter-ekonomi-daerah.ts";
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";
import { kapasitasAwalDariKustom, keProyekUmum } from "./konversi.ts";
import { sebabManfaatNol } from "./dampak-turunan.ts";
import { masukanProyek } from "./hasil-sistem.ts";
import { ambilSkenario, cariAksi, kelompokkanSistem, operasiMulai, simulasiSistem, statusTerlemah, tambahKapasitas } from "./proyek-umum.ts";
import { templatDariUmum } from "./templat-proyek.ts";
import { dkGrup, ramp } from "./rumus.ts";

/** Parameter bersama yang dipakai berkas ini (nama sama dengan ekspor parameter-ekonomi-daerah.ts); uji dapat menyuntikkan himpunan lain. */
export interface ParameterDaerahPelabuhan {
  PDRB_KENDAL: ParamDaerah; PAD_KENDAL: ParamDaerah;
  RASIO_PAJAK_DAERAH_PDRB: ParamDaerah; RASIO_RETRIBUSI_PDRB: ParamDaerah;
  PENGGANDA_OUTPUT_LOGISTIK: ParamDaerah; RASIO_NILAI_TAMBAH_OUTPUT: ParamDaerah;
  PDRB_PER_PEKERJA: ParamDaerah;
  /** perusahaan KEK terdaftar (144) */ JUMLAH_PERUSAHAAN_KEK_KENDAL?: ParamDaerah;
  /** perusahaan KEK yang sudah beroperasi (69; dasar kargo nyata); bila tidak ada dipakai `rendah` parameter terdaftar atau data studi kelayakan */ JUMLAH_PERUSAHAAN_KEK_BEROPERASI?: ParamDaerah;
  /** varian nilai tambah sektor logistik (diutamakan untuk pelabuhan); bila tak ada dipakai RASIO_NILAI_TAMBAH_OUTPUT */ RASIO_NILAI_TAMBAH_OUTPUT_LOGISTIK?: ParamDaerah;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Parameter KHUSUS pelabuhan (dari studi kelayakan pelabuhan Kendal dan data KEK); besaran makro/fiskal TIDAK ditulis di sini.
// ---------------------------------------------------------------------------------------------------------------------------------
export interface ParFs { rendah: number; dasar: number; tinggi: number; status: Status; sumber: string; alasan: string }
const FS = "Studi kelayakan pelabuhan Kendal (E:/fs-pelabuhan-kendal)";
const f = (rendah: number, dasar: number, tinggi: number, status: Status, sumber: string, alasan: string): ParFs => ({ rendah, dasar, tinggi, status, sumber, alasan });
const KIJA = `${FS}: data/DATA-MASTER.csv, KIJA Investor Presentation November 2026`;
const BPS_EKSPOR = `${FS}: bahan/lap-data.md §2.1 dan data/DATA-MASTER.csv (BPS Jawa Tengah, ekspor asal Jateng per pelabuhan muat 2025)`;

const TENANT_OPERASI = 69, TENANT_KONSTRUKSI = 27, TENANT_RENCANA = 48;
const EKSPOR_KEK_JAN_SEP_USD_JUTA = 1200;
const TANJUNG_EMAS_EKSPOR_USD_JUTA = 8907.96, TANJUNG_EMAS_EKSPOR_TON = 2_741_300, JATENG_EKSPOR_TON = 4_230_384;
/** kunjungan kapal Tanjung Emas 2025 (BPS Jateng, Statistik Perhubungan 2025; FS bahan/lap-pasar.md §1.1) */
export const KUNJUNGAN_KAPAL_TANJUNG_EMAS_2025 = 3934;
const TAHUN_DASAR_DATA = 2026;

export const PARAMETER_PELABUHAN = {
  perusahaanBeroperasi: f(TENANT_OPERASI, TENANT_OPERASI, TENANT_OPERASI, "teramati", `${KIJA} (atlas-2f2518c058ba7c21279a)`, "Perusahaan KEK Kendal yang beroperasi atau sedang uji coba pada Agustus 2026 (di luar itu 27 sedang dibangun dan 48 masih direncanakan; total 144 pelaku usaha)."),
  /** cadangan bila parameter bersama belum tersedia: dasar = yang sudah beroperasi (kargo nyata datang dari mereka), batas atas = seluruh pelaku usaha terdaftar */
  perusahaanTahunPenuh: f(TENANT_OPERASI, TENANT_OPERASI, TENANT_OPERASI + TENANT_KONSTRUKSI + TENANT_RENCANA, "diestimasi", KIJA, "69 yang sudah beroperasi (bawah dan dasar); batas atas bila 27 yang sedang dibangun dan 48 yang masih direncanakan (total 144) semuanya beroperasi."),
  eksporKekSetahunUsdJuta: f(1400, EKSPOR_KEK_JAN_SEP_USD_JUTA * 12 / 9, 2100, "diestimasi", `${FS}: data/DATA-MASTER.csv (atlas-2b8069d3156ee1af265a, ekspor kawasan KEK Kendal Januari–September 2026 US$1,2 miliar, sumber korporasi)`, "US$1.200 juta untuk sembilan bulan dijadikan setahun (× 12/9 = US$1.600 juta); batas atas karena ekspor triwulan III (US$515 juta) lebih tinggi dari rata-rata semester I, batas bawah bila triwulan IV melemah."),
  nilaiPerTonUsd: f(2500, TANJUNG_EMAS_EKSPOR_USD_JUTA * 1e6 / TANJUNG_EMAS_EKSPOR_TON, 10000, "diestimasi", BPS_EKSPOR, "Nilai ekspor Jateng yang dimuat di Tanjung Emas (US$8.907,96 juta) ÷ beratnya (2.741.300 ton) = ±US$3.250 per ton; batas atas ±US$10.000 per ton dari tenant KEK berbahan baterai (LBM: target US$1,2 miliar dari 120.000 ton); batas bawah asumsi."),
  rasioBahanBaku: f(0.5, 1.0, 2.0, "asumsi", "asumsi penyusun", "Berat bahan baku dan komponen yang masuk dibanding berat barang jadi yang keluar. Tidak ada data impor KEK per berat; pabrik perakitan biasanya mengimpor bahan seberat kira-kira sama; bahan curah (karbon hitam, grafit) membuat batas atas lebih besar."),
  bagianLewatLaut: f(0.80, 0.90, 0.97, "asumsi", "asumsi penyusun", "Bagian barang yang diangkut kapal (bukan pesawat atau darat saja); asumsi karena manifes KEK belum tersedia."),
  pertumbuhanTahunan: f(0.01, 0.04, 0.06, "diestimasi", `${FS}: asumsi/pasar.yaml (faktor_pertumbuhan_teu 0,01 / 0,04 / 0,06 per tahun)`, "Pertumbuhan arus barang per perusahaan sampai pabrik berproduksi penuh (laju pertumbuhan arus peti kemas yang dipakai studi kelayakan)."),
  bagianLewatTanjungEmas: f(0.50, 0.65, 0.80, "diestimasi", BPS_EKSPOR, `Dari ekspor Jawa Tengah, ${dkGrup(100 * TANJUNG_EMAS_EKSPOR_TON / JATENG_EKSPOR_TON, 1)}% beratnya dan 70,6% nilainya dimuat di Tanjung Emas; kiriman KEK bisa juga lewat Tanjung Priok atau Surabaya, sehingga rentangnya dibuat lebar.`),
  bagianBeralih: f(0.03, 0.18, 0.25, "asumsi", `${FS}: asumsi/pasar.yaml (pangsa_teu_ln_t2 0,03 / 0,18 / 0,25)`, "Bagian arus Tanjung Emas yang mau pindah ke Kendal bila layanan tersedia; rentang uji studi kelayakan, bukan hasil survei (belum ada survei asal-tujuan, jadwal pelayaran, atau surat minat)."),
  muatanPerKapalTon: f(800, 3500, 7000, "asumsi", `${FS}: asumsi/pasar.yaml (isi_curah 3.500 / 5.000 / 7.000 ton per kunjungan; pertukaran_feeder_kecil 80–250 TEU ≈ 800–2.500 ton)`, "Muatan satu kunjungan kapal pada kedalaman rencana studi kelayakan (pengerukan 4,25 m); bauran tongkang, kapal kargo kecil, dan feeder peti kemas."),
  hematPerTonRp: f(0, 5500, 45000, "asumsi", `${FS}: keluaran/ekonomi-kelembagaan.json (ecba.12.biaya_umum_pengguna: Rp4,137 juta vs Rp4,192 juta per TEU) dan asumsi penyusun`, "Dasar Rp5.500 per ton dari selisih biaya umum studi kelayakan (±1,3%, Rp55 ribu per TEU ÷ 10 ton); batas atas asumsi penghematan truk ±30 km × Rp1.500 per ton-km. Tarif truk Kendal–Tanjung Emas tidak ditemukan; batas bawah 0 bila Kendal tidak lebih murah."),
  bagianBelanjaLokal: f(0.10, 0.25, 0.40, "asumsi", "asumsi penyusun", "Bagian biaya angkut dan bongkar muat per ton yang dibelanjakan di Kendal (pekerja bongkar muat, gudang, truk lokal, jasa kapal); sisanya ongkos pelayaran dan keuntungan perusahaan luar daerah."),
} as const;

const LABEL_ALUR = "pengerukan_alur";
const BATAS_FAKTOR_KEDALAMAN: [number, number] = [0.15, 3];
const N_SAMPEL = 400;

// ---------------------------------------------------------------------------------------------------------------------------------
// Sampling ringan berbenih tetap (tanpa Math.random): satu seragam per (kunci, nomor sampel), campuran bit gaya murmur.
// ---------------------------------------------------------------------------------------------------------------------------------
const fnv = (s: string): number => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; };
const KUNCI = new Map<string, number>();
const seragam = (kunci: string, s: number): number => {
  let h = KUNCI.get(kunci); if (h === undefined) { h = fnv(kunci); KUNCI.set(kunci, h); }
  let x = (h ^ Math.imul(s + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};
/** segitiga (bawah, dasar, atas); tegas bila bawah = atas */
const segitiga = (u: number, lo: number, mode: number, hi: number): number => {
  if (!(hi > lo)) return mode;
  const m = Math.min(hi, Math.max(lo, mode)), fc = (m - lo) / (hi - lo);
  return u < fc ? lo + Math.sqrt(u * (hi - lo) * (m - lo)) : hi - Math.sqrt((1 - u) * (hi - lo) * (hi - m));
};
const kuantil = (urut: Float64Array, q: number): number => { const x = q * (urut.length - 1), i = Math.floor(x), fr = x - i; return i + 1 < urut.length ? urut[i] * (1 - fr) + urut[i + 1] * fr : urut[i]; };
const persentil = (v: Float64Array) => { const u = v.slice().sort(); return { p10: kuantil(u, 0.1), p50: kuantil(u, 0.5), p90: kuantil(u, 0.9) }; };

// ---------------------------------------------------------------------------------------------------------------------------------
// Format teks awam (angka Indonesia: titik ribuan, koma desimal; dua angka bermakna)
// ---------------------------------------------------------------------------------------------------------------------------------
const dua = (x: number): number => { if (!Number.isFinite(x) || x === 0) return 0; const m = Math.pow(10, Math.floor(Math.log10(Math.abs(x))) - 1); return Math.round(x / m) * m; };
const rapi = (s: string): string => (s.includes(",") ? s.replace(/,?0+$/, "") : s);
/** angka Indonesia dengan dua angka bermakna; desimal hanya bila di bawah 10 */
function angka(x: number): string {
  const r = dua(x);
  if (r === 0) return "0";
  const a = Math.abs(r), d = a >= 10 ? 0 : a >= 1 ? 1 : Math.min(4, Math.ceil(-Math.log10(a)) + 1);
  return rapi(dkGrup(r, d));
}
const bulat = (x: number): string => dkGrup(Math.round(x), 0);
const SKALA_RP = [0, 1e-3, 1, 1e3] as const, LABEL_RP = ["", "juta", "miliar", "triliun"] as const;
const kelasRp = (v: number): 1 | 2 | 3 => (v >= 1000 ? 3 : v >= 1 ? 2 : 1);
/** "Rp12 miliar" dari nilai dalam Rp miliar */
function rpTeks(miliar: number): string {
  if (Math.abs(miliar) < 0.0005) return "kurang dari Rp1 juta";
  const k = kelasRp(Math.abs(miliar));
  return `${miliar < 0 ? "−" : ""}Rp${angka(Math.abs(miliar) / SKALA_RP[k])} ${LABEL_RP[k]}`;
}
function rpRentang(lo: number, hi: number): string {
  if (hi < 0.0005) return "kurang dari Rp1 juta";
  const kh = kelasRp(hi);
  if (lo < 0.0005) return `Rp0–${rpTeks(hi)}`;
  const kl = kelasRp(lo);
  return kl === kh ? `Rp${angka(lo / SKALA_RP[kl])}–${angka(hi / SKALA_RP[kh])} ${LABEL_RP[kh]}` : `${rpTeks(lo)}–${rpTeks(hi)}`;
}
const persenTeks = (x: number): string => `${angka(x)}%`;

type P3 = { p10: number; p50: number; p90: number };
/** teks siap tampil beserta rentang ("kemungkinan a–b"); tanpa lambang statistik */
function teksAngka(satuan: string, v: P3): string {
  const { p10, p50, p90 } = v;
  switch (satuan) {
    case "kapal/tahun":
      if (p90 < 0.5) return "hampir tidak ada kapal yang pindah (kurang dari 1 kapal per tahun)";
      if (p50 < 0.5) return `kurang dari 1 kapal per tahun (kemungkinan 0–${bulat(p90)})`;
      return `sekitar ${bulat(p50)} kapal per tahun (kemungkinan ${bulat(p10)}–${bulat(p90)})`;
    case "ribu ton/tahun": {
      if (p90 < 0.5) return "hampir tidak ada muatan (kurang dari 1 ribu ton per tahun)";
      if (p50 >= 1000) return `sekitar ${angka(p50 / 1000)} juta ton per tahun (kemungkinan ${angka(p10 / 1000)}–${angka(p90 / 1000)} juta)`;
      return `sekitar ${angka(p50)} ribu ton per tahun (kemungkinan ${angka(p10)}–${angka(p90)})`;
    }
    case "Rp miliar/tahun":
      if (p90 < 0.0005) return "hampir nol (kurang dari Rp1 juta per tahun)";
      return `sekitar ${rpTeks(p50)} per tahun (kemungkinan ${rpRentang(p10, p90)})`;
    case "orang":
      if (p90 < 0.5) return "hampir tidak ada tambahan lapangan kerja";
      return `sekitar ${angka(p50)} orang (kemungkinan ${angka(p10)}–${angka(p90)})`;
    case "%":
      if (p90 < 1e-6) return "hampir nol persen";
      return `sekitar ${persenTeks(p50)} (kemungkinan ${angka(p10)}–${persenTeks(p90)})`;
    default:
      return `sekitar ${angka(p50)} ${satuan} (kemungkinan ${angka(p10)}–${angka(p90)})`;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Kapasitas sistem pelabuhan pada tahun beroperasi penuh (sama dengan F16 mesin umum; ditiru agar ketidakpastiannya dapat disampel dengan murah)
// ---------------------------------------------------------------------------------------------------------------------------------
interface KapasitasContoh { tanpa: number; dengan: number; sempitTanpa: string; sempitDengan: string; perTahapDengan: Record<string, number> }
function kapasitasContoh(t: TemplatProyek, proyek: ProyekUmum[], tahun: number, setempat: Record<string, number> | undefined, s: number | null): KapasitasContoh {
  const pilih = (kunci: string, r: Rentang): number => (s === null ? r.dasar : segitiga(seragam(kunci, s), r.rendah, r.dasar, r.tinggi));
  const urut = [...t.tahap].sort((a, b) => a.urutan - b.urutan);
  const awal: Record<string, number> = {}, dengan: Record<string, number> = {};
  for (const h of t.tahap) awal[h.id] = setempat?.[h.id] ?? pilih(`tahap:${h.id}`, h.kapasitasAwal.rentang);
  Object.assign(dengan, awal);
  const koefCache = new Map<string, number>();
  for (const p of proyek) {
    const a = cariAksi(t, p); if (!a) continue;
    const k = tahun - operasiMulai(p);
    if (k < 0) continue;
    const r = ramp(k, t.waktu.rampaTahun);
    a.efek.forEach((e, ei) => {
      if (e.jenis !== "kapasitas" || !e.tahap) return;
      const kunci = `aksi:${a.id}:efek:${ei}`;
      let koef = koefCache.get(kunci); if (koef === undefined) { koef = pilih(kunci, e.koefisien); koefCache.set(kunci, koef); }
      dengan[e.tahap] += r * tambahKapasitas(e, p.besaran, koef);
    });
  }
  const sempit = (c: Record<string, number>) => { let id = urut[0].id, m = Infinity; for (const h of urut) if (c[h.id] < m) { m = c[h.id]; id = h.id; } return { id, m }; };
  const a0 = sempit(awal), a1 = sempit(dengan);
  return { tanpa: a0.m, dengan: a1.m, sempitTanpa: a0.id, sempitDengan: a1.id, perTahapDengan: dengan };
}

/** pengali muatan satu kapal menurut kedalaman alur: ((acuan + B)/(acuan + B rencana))^eksponen, dengan B = total pengerukan alur pada sistem (eksponen dan acuan dari templat) */
function faktorKedalaman(t: TemplatProyek, proyek: ProyekUmum[], tahun: number): { faktor: number; total: number } {
  const aksi = t.aksi.find(a => a.id === LABEL_ALUR);
  const efek = aksi?.efek.find(e => e.jenis === "kapasitas" && e.pangkat);
  if (!aksi || !efek?.pangkat) return { faktor: 1, total: 0 };
  let total = 0;
  for (const p of proyek) if (p.aksiId === LABEL_ALUR && tahun >= operasiMulai(p)) total += p.besaran;
  const { acuan, eksponen } = efek.pangkat;
  const mentah = Math.pow((acuan + total) / (acuan + aksi.besaranBawaan), eksponen);
  return { faktor: Math.min(BATAS_FAKTOR_KEDALAMAN[1], Math.max(BATAS_FAKTOR_KEDALAMAN[0], mentah)), total };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Parameter bersama: ketersediaan dan instansi sumber data bila kosong
// ---------------------------------------------------------------------------------------------------------------------------------
const tersedia = (p: ParamDaerah): boolean => p.status !== "belum_tersedia" && Number.isFinite(p.nilai) && p.nilai > 0;
const batasParam = (p: ParamDaerah): [number, number, number] => {
  const lo = Number.isFinite(p.rendah) && p.rendah > 0 ? Math.min(p.rendah, p.nilai) : p.nilai, hi = Number.isFinite(p.tinggi) && p.tinggi > 0 ? Math.max(p.tinggi, p.nilai) : p.nilai;
  return [lo, p.nilai, hi];
};
const INSTANSI = {
  pdrb: "BPS Kabupaten Kendal (PDRB menurut lapangan usaha)",
  pengganda: "BPS Provinsi Jawa Tengah (tabel input–output) atau studi dampak ekonomi pelabuhan",
  nilaiTambah: "BPS Provinsi Jawa Tengah (tabel input–output)",
  perPekerja: "BPS Kabupaten Kendal (PDRB dan Sakernas)",
  pajak: "BPKAD atau Bapenda Kabupaten Kendal (realisasi pajak daerah)",
  retribusi: "BPKAD Kabupaten Kendal (realisasi retribusi daerah)",
  pad: "BPKAD Kabupaten Kendal (realisasi pendapatan asli daerah)",
} as const;
const sebabButuh = (apa: string, instansi: string[]): string => `Belum dapat dihitung: ${apa} belum tersedia; perlu data dari ${[...new Set(instansi)].join(" dan ")}.`;

// ---------------------------------------------------------------------------------------------------------------------------------
// Fungsi utama
// ---------------------------------------------------------------------------------------------------------------------------------
/** Sistem pelabuhan (templat sama, lokasi ≤ 10 km) yang memuat proyek ini, tahun beroperasi penuh, dan kapasitas awal setempat; null bila bukan proyek pelabuhan. */
function ambilSistem(scn: Pick<Scenario, "proyek">, proyekId: string) {
  const umumSemua = scn.proyek.map(keProyekUmum).filter((x): x is ProyekUmum => x !== null);
  const u0 = umumSemua.find(p => p.id === proyekId);
  if (!u0 || u0.templatId !== "pelabuhan") return null;
  const t = templatDariUmum(u0);
  if (!t || t.id !== "pelabuhan") return null;
  const grup = kelompokkanSistem(umumSemua).find(g => g.proyek.some(p => p.id === proyekId));
  const sistem = (grup?.proyek ?? [u0]).filter(p => cariAksi(t, p));
  if (!sistem.length) return null;
  const tahunPenuh = Math.max(...sistem.map(p => operasiMulai(p) + t.waktu.rampaTahun - 1));
  const setempat = kapasitasAwalDariKustom(sistem.find(p => kapasitasAwalDariKustom(p.parameterKustom))?.parameterKustom);
  return { t, sistem, tahunPenuh, setempat };
}

/** Kapasitas sistem pelabuhan pada tahun beroperasi penuh menurut nilai dasar (tanpa dan dengan proyek) dan tahap yang menjadi titik sempit; sama dengan hasil mesin umum (diuji). */
export function kapasitasDasarPelabuhan(scn: Pick<Scenario, "proyek">, proyekId: string): { tahun: number; tanpa: number; dengan: number; sempitTanpa: string; sempitDengan: string } | null {
  const a = ambilSistem(scn, proyekId); if (!a) return null;
  const k = kapasitasContoh(a.t, a.sistem, a.tahunPenuh, a.setempat, null);
  return { tahun: a.tahunPenuh, tanpa: k.tanpa, dengan: k.dengan, sempitTanpa: k.sempitTanpa, sempitDengan: k.sempitDengan };
}

interface JalurEko { hemat: Float64Array; belanja: Float64Array; pdrb: Float64Array; persen: Float64Array; tk: Float64Array; pajak: Float64Array; retribusi: Float64Array; pad: Float64Array; padPersen: Float64Array }
const jalurBaru = (n: number): JalurEko => ({ hemat: new Float64Array(n), belanja: new Float64Array(n), pdrb: new Float64Array(n), persen: new Float64Array(n), tk: new Float64Array(n), pajak: new Float64Array(n), retribusi: new Float64Array(n), pad: new Float64Array(n), padPersen: new Float64Array(n) });
const POTENSI = "Potensi penuh: ", PROYEK = "Bagian yang ditambah proyek ini saja: ";
const SYARAT_POTENSI = " (batas atas, bila seluruh rantai pelabuhan siap dan biaya lewat Kendal bersaing)";

export function dampakDaerahPelabuhan(ctx: Konteks, scn: Scenario, proyekId: string, param: ParameterDaerahPelabuhan = PARAMETER_BERSAMA): DampakDaerah | null {
  const dasarSistem = ambilSistem(scn, proyekId);
  if (!dasarSistem) return null;
  const { t, sistem, tahunPenuh, setempat } = dasarSistem;
  const kd = faktorKedalaman(t, sistem, tahunPenuh);
  const tahunTumbuh = Math.max(0, tahunPenuh - TAHUN_DASAR_DATA);
  const PP = PARAMETER_PELABUHAN;

  // ---- ketersediaan parameter bersama (nilai "teramati" berrentang nol tidak disampel: segitiga() mengembalikan nilainya)
  const paramNt: ParamDaerah = param.RASIO_NILAI_TAMBAH_OUTPUT_LOGISTIK && tersedia(param.RASIO_NILAI_TAMBAH_OUTPUT_LOGISTIK) ? param.RASIO_NILAI_TAMBAH_OUTPUT_LOGISTIK : param.RASIO_NILAI_TAMBAH_OUTPUT;
  const adaPdrb = tersedia(param.PDRB_KENDAL), adaPerPekerja = tersedia(param.PDRB_PER_PEKERJA), adaPad = tersedia(param.PAD_KENDAL);
  const adaPengganda = tersedia(param.PENGGANDA_OUTPUT_LOGISTIK), adaNt = tersedia(paramNt), adaRantai = adaPengganda && adaNt;
  const adaPajak = tersedia(param.RASIO_PAJAK_DAERAH_PDRB), adaRetribusi = tersedia(param.RASIO_RETRIBUSI_PDRB), adaFiskal = adaRantai && adaPajak && adaRetribusi;

  // ---- jumlah perusahaan KEK: dasar = yang sudah beroperasi (kargo nyata datang dari mereka); atas = seluruh pelaku usaha terdaftar
  const op = param.JUMLAH_PERUSAHAAN_KEK_BEROPERASI, daftar = param.JUMLAH_PERUSAHAAN_KEK_KENDAL;
  const adaOp = !!op && tersedia(op), adaDaftar = !!daftar && tersedia(daftar);
  let kekBatas: [number, number, number], statusKek: Status, sumberKek: string, pembagi: number;
  if (adaOp && op) { kekBatas = batasParam(op); statusKek = op.status; sumberKek = `Parameter bersama: ${op.sumber}`; pembagi = op.nilai; }
  else if (adaDaftar && daftar) {
    const lo = daftar.rendah > 0 ? Math.min(daftar.rendah, daftar.nilai) : daftar.nilai;
    kekBatas = [lo, lo, Math.max(daftar.tinggi, daftar.nilai)]; statusKek = daftar.status; sumberKek = `Parameter bersama: ${daftar.sumber}`; pembagi = lo;
  } else { const c = PP.perusahaanTahunPenuh; kekBatas = [c.rendah, c.dasar, c.tinggi]; statusKek = c.status; sumberKek = c.sumber; pembagi = PP.perusahaanBeroperasi.dasar; }
  const nOperasi = Math.round(kekBatas[1]), nTerdaftar = Math.round(adaDaftar && daftar ? daftar.nilai : kekBatas[2]);

  // ---- nilai dasar: kapasitas sebelum/sesudah (sama dengan mesin umum) dan keadaan menurut mesin yang sama dengan kartu "Ringkasan keputusan"
  const kapDasar = kapasitasContoh(t, sistem, tahunPenuh, setempat, null);
  const dasarM = { tahunAwal: scn.tahunAwal, horizon: Math.min(80, Math.max(scn.horizon, tahunPenuh - scn.tahunAwal + 1)), skenario: "dasar" as const };
  let mMesin: MasukanSistem;
  try { mMesin = masukanProyek(ctx.world, t, sistem, dasarM, ctx.asumsi); } catch { mMesin = { ...dasarM, ...(setempat ? { kapasitasAwalSetempat: setempat } : {}) }; }
  const ambilDasarMesin = ambilSkenario("dasar");
  const dengan = simulasiSistem(t, sistem, mMesin, ambilDasarMesin), tanpa = simulasiSistem(t, [], mMesin, ambilDasarMesin);
  const sebab = sebabManfaatNol(t, dengan, tanpa, ambilDasarMesin);
  // bila mesin menyebut biaya pengguna dibanding jalur Semarang, pakai tahun acuannya (tahun pertama selisih layanan terbesar) agar angkanya persis sama dengan kartu keputusan; selain itu tahun beroperasi penuh
  const acuan = sebab.kode === "biaya_di_atas_alternatif" || sebab.kode === "ada_manfaat" ? sebab.tahun : tahunPenuh;
  const kond = dengan.find(k => k.tahun === acuan) ?? dengan[dengan.length - 1];
  const biayaKendal = kond.biayaPerSatuanLayanan, biayaSemarang = t.biaya.alternatifPerSatuanRpRibu.rentang.dasar;
  const biayaBersaing = biayaKendal <= biayaSemarang + 1e-9;
  const arusMesinRibu = kond.permintaan / 1000;
  const menahan = kond.tertahan > 0.01 * Math.max(1, kond.kapasitasSistem);
  const labelTahap = (id: string) => t.tahap.find(h => h.id === id)?.label ?? id;

  // ---- sampel
  const n = N_SAMPEL;
  const V = { potensi: new Float64Array(n), potKapal: new Float64Array(n), kapDengan: new Float64Array(n), beralih: new Float64Array(n), kapal: new Float64Array(n), pangsaTE: new Float64Array(n) };
  const E = jalurBaru(n), Pt = jalurBaru(n);
  const biayaUmum = t.biaya.dasarPerSatuanRpRibu.rentang;
  const tri = (kunci: string, s: number, p: ParFs | [number, number, number]) => (Array.isArray(p) ? segitiga(seragam(kunci, s), p[0], p[1], p[2]) : segitiga(seragam(kunci, s), p.rendah, p.dasar, p.tinggi));
  const bPdrb = adaPdrb ? batasParam(param.PDRB_KENDAL) : null, bPeng = adaPengganda ? batasParam(param.PENGGANDA_OUTPUT_LOGISTIK) : null, bNt = adaNt ? batasParam(paramNt) : null;
  const bPerPekerja = adaPerPekerja ? batasParam(param.PDRB_PER_PEKERJA) : null, bPajak = adaPajak ? batasParam(param.RASIO_PAJAK_DAERAH_PDRB) : null, bRetribusi = adaRetribusi ? batasParam(param.RASIO_RETRIBUSI_PDRB) : null, bPad = adaPad ? batasParam(param.PAD_KENDAL) : null;
  const M = { hematTon: 0, biayaTon: 0, lokal: 0, pengganda: 0, nt: 0, pdrbKendal: 1, perPekerja: 1, rPajak: 0, rRetribusi: 0, pad: 1 };
  const isi = (ton: number, j: JalurEko, s: number) => {
    const hemat = (ton * M.hematTon) / 1e9, belanja = (ton * M.biayaTon * M.lokal) / 1e9;   // Rp miliar
    j.hemat[s] = hemat; j.belanja[s] = belanja;
    if (!adaRantai) return;
    const pdrb = belanja * M.pengganda * M.nt + hemat;
    j.pdrb[s] = pdrb;
    if (adaPdrb) j.persen[s] = (100 * pdrb) / M.pdrbKendal;
    if (adaPerPekerja) j.tk[s] = (pdrb * 1000) / M.perPekerja;
    const pajak = adaPajak ? (pdrb * M.rPajak) / 100 : 0, retribusi = adaRetribusi ? (pdrb * M.rRetribusi) / 100 : 0;
    j.pajak[s] = pajak; j.retribusi[s] = retribusi; j.pad[s] = pajak + retribusi;
    if (adaFiskal && adaPad) j.padPersen[s] = (100 * (pajak + retribusi)) / M.pad;
  };
  let terbatasKapasitas = 0;
  for (let s = 0; s < n; s++) {
    const nKek = tri("kek:jumlah", s, kekBatas);
    const eksporUsdJuta = tri("kek:ekspor", s, PP.eksporKekSetahunUsdJuta);
    const nilaiTon = tri("kek:nilaiTon", s, PP.nilaiPerTonUsd);
    const bahanBaku = tri("kek:bahanBaku", s, PP.rasioBahanBaku);
    const laut = tri("kek:laut", s, PP.bagianLewatLaut);
    const tumbuh = Math.pow(1 + tri("kek:tumbuh", s, PP.pertumbuhanTahunan), tahunTumbuh);
    const bagTE = tri("kek:te", s, PP.bagianLewatTanjungEmas);
    const bagAlih = tri("kek:alih", s, PP.bagianBeralih);
    // ton barang jadi KEK per tahun (2026) dari nilai ekspor ÷ nilai per ton; per perusahaan dibagi yang beroperasi saat data diambil
    const tonEksporKek = (eksporUsdJuta * 1e6) / nilaiTon;
    const tonPerPerusahaan = (tonEksporKek / pembagi) * (1 + bahanBaku) * laut * tumbuh;
    const dPotensi = nKek * tonPerPerusahaan * bagTE * bagAlih;   // ton/tahun yang bisa pindah, sebelum dibatasi kapasitas

    const kap = kapasitasContoh(t, sistem, tahunPenuh, setempat, s);
    // Arus KEK lewat Kendal SEBELUM proyek dianggap nol (FS: tidak ada data lalu lintas Kendal, ton_Kendal 2026 = 0; kapal berukuran niaga belum bisa masuk alur dangkal).
    // Proyek hanya "membuka" arus bila ia menaikkan kapasitas sistem; bila titik sempitnya tidak bergeser, tidak ada muatan yang pindah karena proyek ini.
    const naik = kap.dengan - kap.tanpa;
    const beralih = naik > Math.max(1000, 0.01 * kap.tanpa) ? Math.min(dPotensi, kap.dengan) : 0;
    if (dPotensi > kap.dengan) terbatasKapasitas++;
    const muatanDasar = tri("kapal:muatan", s, PP.muatanPerKapalTon);
    const kapal = beralih / (muatanDasar * kd.faktor);
    // potensi penuh memakai muatan per kapal yang SAMA dengan bagian proyek (menurut kedalaman alur sesudah proyek), sehingga untuk tiap sampel kapal proyek <= kapal potensi (muatan beralih <= muatan potensi)
    const potKapal = dPotensi / (muatanDasar * kd.faktor);
    V.potensi[s] = dPotensi / 1000; V.potKapal[s] = potKapal; V.kapDengan[s] = kap.dengan / 1000; V.beralih[s] = beralih / 1000;
    V.kapal[s] = kapal; V.pangsaTE[s] = (100 * kapal) / KUNJUNGAN_KAPAL_TANJUNG_EMAS_2025;

    M.hematTon = tri("eko:hemat", s, PP.hematPerTonRp);
    M.biayaTon = segitiga(seragam("eko:biayaUmum", s), biayaUmum.rendah, biayaUmum.dasar, biayaUmum.tinggi) * 1000;   // Rp per ton
    M.lokal = tri("eko:lokal", s, PP.bagianBelanjaLokal);
    if (bPeng) M.pengganda = tri("eko:pengganda", s, bPeng);
    if (bNt) M.nt = tri("eko:nilaiTambah", s, bNt) / 100;
    if (bPdrb) M.pdrbKendal = tri("eko:pdrbKendal", s, bPdrb);
    if (bPerPekerja) M.perPekerja = tri("eko:perPekerja", s, bPerPekerja);
    if (bPajak) M.rPajak = tri("fiskal:pajak", s, bPajak);
    if (bRetribusi) M.rRetribusi = tri("fiskal:retribusi", s, bRetribusi);
    if (bPad) M.pad = tri("fiskal:pad", s, bPad);
    isi(beralih, E, s);
    isi(dPotensi, Pt, s);
  }
  const peluangTerbatasKapasitas = terbatasKapasitas / n;

  // ---- status dan sebab kosong
  const angkaDari = (v: Float64Array, satuan: string, status: Status, cara: string): AngkaPerkiraan => { const p = persentil(v); return { ...p, satuan, teks: teksAngka(satuan, p), status, cara }; };
  const baris = (id: string, kelompok: BarisDampakDaerah["kelompok"], label: string, angkaPerk: AngkaPerkiraan | null, sebabKosong: string | null): BarisDampakDaerah => ({ id, kelompok, label, angka: angkaPerk, sebabKosong });
  const statusFs = statusTerlemah(statusKek, PP.eksporKekSetahunUsdJuta.status, PP.nilaiPerTonUsd.status, PP.rasioBahanBaku.status, PP.bagianLewatLaut.status, PP.pertumbuhanTahunan.status, PP.bagianLewatTanjungEmas.status, PP.bagianBeralih.status);
  const statusKap = statusTerlemah(...t.tahap.map(h => h.kapasitasAwal.status), ...t.aksi.filter(a => sistem.some(p => p.aksiId === a.id)).flatMap(a => a.efek.map(e => e.status)));
  const statusBeralih = statusTerlemah(statusFs, statusKap);
  const statusKapal = statusTerlemah(statusBeralih, PP.muatanPerKapalTon.status);
  const stDasar = (pot: boolean) => (pot ? statusFs : statusBeralih);
  const stHemat = (pot: boolean) => statusTerlemah(stDasar(pot), PP.hematPerTonRp.status);
  const stBelanja = (pot: boolean) => statusTerlemah(stDasar(pot), t.biaya.dasarPerSatuanRpRibu.status, PP.bagianBelanjaLokal.status);
  const stRantai = (pot: boolean): Status => (adaRantai ? statusTerlemah(stBelanja(pot), stHemat(pot), param.PENGGANDA_OUTPUT_LOGISTIK.status, paramNt.status) : "belum_tersedia");

  const kurangRantai = [!adaPengganda ? "pengganda ekonomi lokal" : "", !adaNt ? "bagian nilai tambah dari output" : ""].filter(Boolean);
  const instansiRantai = [!adaPengganda ? INSTANSI.pengganda : "", !adaNt ? INSTANSI.nilaiTambah : ""].filter(Boolean);
  const sebabPdrb = sebabButuh(kurangRantai.join(" dan "), instansiRantai);
  const kapTanpaK = Math.round(kapDasar.tanpa / 1000), kapDenganK = Math.round(kapDasar.dengan / 1000);
  const labelPajak = "tambahan pajak daerah (PBB, BPHTB, pajak barang dan jasa tertentu, reklame, dan sejenisnya)";

  // ---- baris ekonomi dan fiskal untuk satu jalur (potensi penuh atau bagian proyek ini saja)
  const buatEko = (j: JalurEko, pot: boolean): { eko: BarisDampakDaerah[]; fiskal: BarisDampakDaerah[] } => {
    const aw = pot ? POTENSI : PROYEK, idr = (a: string, b: string) => (pot ? a : b);
    const dari = pot ? "dari seluruh muatan potensi" : "dari muatan yang beralih karena proyek ini";
    const eko: BarisDampakDaerah[] = [], fiskal: BarisDampakDaerah[] = [];
    if (!pot) {
      eko.push(baris("hemat_logistik", "ekonomi", `${aw}penghematan biaya angkut perusahaan di KEK`,
        angkaDari(j.hemat, "Rp miliar/tahun", stHemat(pot), "muatan yang beralih × penghematan biaya angkut per ton (jarak truk lebih dekat, antrean lebih singkat); sangat bergantung pada tarif truk dan pelabuhan yang belum ditemukan datanya"), null));
      eko.push(baris("belanja_pelabuhan_lokal", "ekonomi", `${aw}belanja jasa pelabuhan dan angkutan yang tinggal di Kendal`,
        angkaDari(j.belanja, "Rp miliar/tahun", stBelanja(pot), "muatan yang beralih × biaya angkut dan bongkar muat per ton × bagian yang dibelanjakan di Kendal (pekerja bongkar muat, gudang, truk lokal, jasa kapal)"), null));
    }
    eko.push(adaRantai
      ? baris(idr("potensi_pdrb", "pdrb_tambahan"), "ekonomi", `${aw}tambahan nilai ekonomi di Kendal (PDRB)`, angkaDari(j.pdrb, "Rp miliar/tahun", stRantai(pot), `belanja di Kendal × pengganda ekonomi lokal × bagian yang menjadi nilai tambah, ditambah penghematan biaya perusahaan, ${dari}`), null)
      : baris(idr("potensi_pdrb", "pdrb_tambahan"), "ekonomi", `${aw}tambahan nilai ekonomi di Kendal (PDRB)`, null, sebabPdrb));
    eko.push(adaRantai && adaPdrb
      ? baris(idr("potensi_pdrb_persen", "pdrb_persen"), "ekonomi", `${aw}setara berapa persen dari ekonomi Kendal`, angkaDari(j.persen, "%", statusTerlemah(stRantai(pot), param.PDRB_KENDAL.status), "tambahan nilai ekonomi ÷ PDRB Kabupaten Kendal tahun terbaru"), null)
      : baris(idr("potensi_pdrb_persen", "pdrb_persen"), "ekonomi", `${aw}setara berapa persen dari ekonomi Kendal`, null, !adaRantai ? sebabPdrb : sebabButuh("PDRB Kabupaten Kendal", [INSTANSI.pdrb])));
    eko.push(adaRantai && adaPerPekerja
      ? baris(idr("potensi_tenaga_kerja", "tenaga_kerja"), "ekonomi", `${aw}lapangan kerja yang tertopang`, angkaDari(j.tk, "orang", statusTerlemah(stRantai(pot), param.PDRB_PER_PEKERJA.status), "tambahan nilai ekonomi ÷ nilai ekonomi rata-rata yang dihasilkan satu pekerja di Kendal (termasuk pekerja langsung dan tak langsung)"), null)
      : baris(idr("potensi_tenaga_kerja", "tenaga_kerja"), "ekonomi", `${aw}lapangan kerja yang tertopang`, null, !adaRantai ? sebabPdrb : sebabButuh("nilai ekonomi rata-rata per pekerja", [INSTANSI.perPekerja])));
    fiskal.push(adaRantai && adaPajak
      ? baris(idr("potensi_pajak_daerah", "pajak_daerah"), "fiskal", `${aw}${labelPajak}`, angkaDari(j.pajak, "Rp miliar/tahun", statusTerlemah(stRantai(pot), param.RASIO_PAJAK_DAERAH_PDRB.status), "tambahan nilai ekonomi × perbandingan rata-rata pajak daerah terhadap PDRB Kendal (bukan pajak nyata dari satu proyek)"), null)
      : baris(idr("potensi_pajak_daerah", "pajak_daerah"), "fiskal", `${aw}${labelPajak}`, null, !adaRantai ? sebabPdrb : sebabButuh("perbandingan pajak daerah terhadap PDRB", [INSTANSI.pajak])));
    fiskal.push(adaRantai && adaRetribusi
      ? baris(idr("potensi_retribusi_daerah", "retribusi_daerah"), "fiskal", `${aw}tambahan retribusi daerah`, angkaDari(j.retribusi, "Rp miliar/tahun", statusTerlemah(stRantai(pot), param.RASIO_RETRIBUSI_PDRB.status), "tambahan nilai ekonomi × perbandingan rata-rata retribusi daerah terhadap PDRB Kendal"), null)
      : baris(idr("potensi_retribusi_daerah", "retribusi_daerah"), "fiskal", `${aw}tambahan retribusi daerah`, null, !adaRantai ? sebabPdrb : sebabButuh("perbandingan retribusi daerah terhadap PDRB", [INSTANSI.retribusi])));
    if (!pot) {
      if (adaFiskal) {
        const a = angkaDari(j.pad, "Rp miliar/tahun", statusTerlemah(stRantai(pot), param.RASIO_PAJAK_DAERAH_PDRB.status, param.RASIO_RETRIBUSI_PDRB.status), "pajak daerah + retribusi daerah dari tambahan kegiatan ekonomi");
        if (adaPad) { const pp = persentil(j.padPersen); if (pp.p50 > 0.0005) a.teks += `, setara sekitar ${persenTeks(pp.p50)} dari penerimaan asli daerah Kendal`; }
        fiskal.push(baris("pad_tambahan", "fiskal", `${aw}total tambahan pajak dan retribusi daerah`, a, null));
      } else fiskal.push(baris("pad_tambahan", "fiskal", `${aw}total tambahan pajak dan retribusi daerah`, null, !adaRantai ? sebabPdrb : sebabButuh("perbandingan pajak dan retribusi daerah terhadap PDRB", [!adaPajak ? INSTANSI.pajak : "", !adaRetribusi ? INSTANSI.retribusi : ""].filter(Boolean))));
    }
    return { eko, fiskal };
  };

  // ---- baris (urut: permintaan → ekonomi → fiskal; potensi penuh lebih dulu pada tiap kelompok)
  const rows: BarisDampakDaerah[] = [];
  rows.push(baris("potensi_kek", "permintaan", `${POTENSI}muatan perusahaan KEK yang bisa pindah dari Semarang ke Kendal${SYARAT_POTENSI}`,
    angkaDari(V.potensi, "ribu ton/tahun", statusFs, "jumlah perusahaan KEK yang beroperasi × barang yang mereka kirim dan terima lewat laut per perusahaan × bagian yang kini lewat Pelabuhan Tanjung Emas Semarang × bagian yang mau pindah ke Kendal bila pelabuhannya siap"), null));
  rows.push(baris("potensi_kapal", "permintaan", `${POTENSI}kapal yang bisa pindah dari Semarang ke Kendal${SYARAT_POTENSI}`,
    angkaDari(V.potKapal, "kapal/tahun", statusTerlemah(statusFs, PP.muatanPerKapalTon.status), "muatan potensi ÷ muatan rata-rata satu kapal menurut kedalaman alur sesudah proyek ini (sekitar 3.500 ton pada kedalaman rencana studi kelayakan; kapal lebih kecil dan lebih banyak bila alur dangkal, lebih besar dan lebih sedikit bila lebih dalam)"), null));
  rows.push(baris("kapasitas_pelabuhan", "permintaan", "Muatan yang sanggup dilayani Pelabuhan Kendal setelah proyek ini",
    angkaDari(V.kapDengan, "ribu ton/tahun", statusKap, `bagian pelabuhan yang paling sempit setelah proyek (dermaga, alur, lapangan, crane, jalan akses); tanpa proyek sekitar ${dkGrup(kapTanpaK, 0)} ribu ton per tahun menurut nilai dasar`), null));
  rows.push(baris("muatan_beralih", "permintaan", `${PROYEK}muatan yang berpotensi beralih dari Semarang ke Kendal`,
    angkaDari(V.beralih, "ribu ton/tahun", statusBeralih, "muatan KEK yang mau pindah, paling banyak sebesar yang sanggup dilayani setelah proyek; nol bila proyek tidak menaikkan kapasitas pelabuhan (arus KEK lewat Kendal sebelum proyek dianggap nol)"), null));
  rows.push(baris("kapal_beralih", "permintaan", `${PROYEK}kapal yang berpotensi beralih dari Semarang ke Kendal`,
    angkaDari(V.kapal, "kapal/tahun", statusKapal, "muatan yang beralih ÷ muatan rata-rata satu kapal (makin dalam alur, makin besar kapal yang bisa masuk dan makin sedikit jumlah kapalnya)"), null));
  rows.push(baris("kapal_pangsa_semarang", "permintaan", `${PROYEK}setara berapa persen dari kunjungan kapal di Tanjung Emas Semarang`,
    angkaDari(V.pangsaTE, "%", statusKapal, `kapal yang beralih ÷ ${dkGrup(KUNJUNGAN_KAPAL_TANJUNG_EMAS_2025, 0)} kunjungan kapal di Tanjung Emas pada 2025 (BPS Jawa Tengah)`), null));
  const ekoPot = buatEko(Pt, true), ekoPro = buatEko(E, false);
  rows.push(...ekoPot.eko, ...ekoPro.eko, ...ekoPot.fiskal, ...ekoPro.fiskal);

  // ---- kesimpulan: potensi penuh dan bagian proyek ini saja, dengan syarat terwujud (selaras dengan mesin: titik sempit dan biaya terhadap jalur Semarang)
  const aksiUntuk = (id: string) => t.aksi.find(a => a.tahapSasaran === id)?.label;
  const kira = (x: string) => (x.startsWith("kurang") || x.startsWith("hampir") ? x : `sekitar ${x}`);
  const kapalPotP = persentil(V.potKapal), muatanPotP = persentil(V.potensi), kapalP = persentil(V.kapal);
  const pdrbPotP = persentil(Pt.pdrb), persenPotP = persentil(Pt.persen), padPotP = persentil(Pt.pad);
  const tanpaTambah = kapDasar.dengan <= kapDasar.tanpa * 1.01 + 1;
  const idSempit = kond.titikSempit, tahapSempit = labelTahap(idSempit), saran = aksiUntuk(idSempit);
  const kapSempitRibu = Math.round(kond.kapasitasSistem / 1000);
  const muatanTxt = (ribu: number) => (ribu >= 1000 ? `${angka(ribu / 1000)} juta ton` : `${angka(ribu)} ribu ton`);
  const kalimat: string[] = [];
  let s1 = `Dihitung dari sekitar ${nOperasi} perusahaan KEK yang sudah beroperasi (${nTerdaftar} terdaftar), potensi penuh yang bisa pindah dari Semarang ke Kendal adalah ${teksAngka("kapal/tahun", kapalPotP)} dengan muatan sekitar ${muatanTxt(muatanPotP.p50)} per tahun`;
  if (adaRantai) {
    const persenTxt = adaPdrb && persenPotP.p50 > 0.0005 ? ` (sekitar ${persenTeks(persenPotP.p50)} dari ekonomi Kendal)` : "";
    const padTxt = adaFiskal ? ` dan tambahan pajak serta retribusi daerah ${kira(rpTeks(padPotP.p50))} per tahun` : "";
    s1 += `, setara tambahan nilai ekonomi ${kira(rpTeks(pdrbPotP.p50))} per tahun${persenTxt}${padTxt}.`;
  } else s1 += `; besar tambahan ekonomi dan pajak bagi daerah belum bisa dihitung karena ${kurangRantai.join(" dan ")} belum tersedia.`;
  kalimat.push(s1);
  // syarat terwujud: sama dengan penjelasan mesin pada kartu (titik sempit berikutnya dan biaya lewat Kendal dibanding jalur Semarang)
  const jauh = arusMesinRibu > 1.5 * Math.max(1, kapSempitRibu);
  const syarat: string[] = [];
  if (menahan) syarat.push(`${tahapSempit.toLowerCase()}, bagian yang paling sempit${tanpaTambah ? " dan tidak berubah oleh proyek ini" : " setelah proyek ini"} (sekitar ${muatanTxt(kapSempitRibu)} per tahun), diperluas karena arus yang diperkirakan studi kelayakan (sekitar ${muatanTxt(arusMesinRibu)} per tahun) ${jauh ? "jauh " : "sedikit "}di atasnya${saran ? `, misalnya lewat "${saran.toLowerCase()}"` : ""}`);
  if (!biayaBersaing) syarat.push(`biaya lewat Kendal (sekitar Rp${dkGrup(biayaKendal, 0)} ribu per ton) turun ke bawah biaya lewat Semarang (sekitar Rp${dkGrup(biayaSemarang, 0)} ribu per ton)`);
  const bagianProyek = tanpaTambah
    ? `Proyek ini sendiri belum menambah muatan karena bagian yang paling sempit, yaitu ${tahapSempit.toLowerCase()}, tidak berubah olehnya (bagian yang ditambah proyek ini saja praktis nol)`
    : `Bagian yang ditambah proyek ini saja adalah ${teksAngka("kapal/tahun", kapalP)}`;
  const syaratTxt = syarat.length === 0 ? "potensi itu bisa terwujud bila perusahaan KEK benar-benar mau memindahkan kiriman ke Kendal, karena menurut mesin simulasi kapasitas dan biaya lewat Kendal sudah memadai"
    : syarat.length === 1 ? `potensi penuh baru terwujud bila ${syarat[0]}`
    : `potensi penuh baru terwujud bila dua syarat terpenuhi sekaligus: (1) ${syarat[0]}, dan (2) ${syarat[1]}`;
  kalimat.push(`${bagianProyek}; ${syaratTxt}.`);
  kalimat.push("Semua angka ini perkiraan kasar karena volume angkut tiap perusahaan KEK belum pernah disurvei; perlu data dari pengelola KEK Kendal.");

  // ---- catatan jujur
  const catatan: string[] = [
    "Perkiraan kasar: volume angkut tiap perusahaan KEK, kemauan mereka pindah dari Semarang, dan kapasitas awal Pelabuhan Kendal belum pernah diukur; perlu data jumlah perusahaan dan volume angkut dari pengelola KEK Kendal (PT Kawasan Industri Kendal dan Administrator KEK) serta survei asal-tujuan barang.",
    `Dasar hitung: ${nOperasi} perusahaan yang sudah beroperasi (rentang sampai ${nTerdaftar} terdaftar); volume dari ekspor KEK Januari–September 2026 (US$1,2 miliar), nilai per ton ekspor Jawa Tengah di Tanjung Emas, dan bahan baku yang masuk. Arus KEK lewat Pelabuhan Kendal sebelum proyek dianggap nol (tidak ada data lalu lintas Kendal; kapal berukuran niaga belum bisa masuk alur dangkal); kapasitas awal dermaga, alur, dan lapangan juga asumsi.${adaOp || adaDaftar ? "" : " Jumlah perusahaan memakai cadangan dari data studi kelayakan karena parameter bersama belum terisi."}`,
    `Menurut mesin simulasi yang sama dengan kartu keputusan, setelah proyek ini bagian yang paling sempit adalah ${tahapSempit.toLowerCase()} (sekitar ${kapSempitRibu === 0 ? "nol" : `${dkGrup(kapSempitRibu, 0)} ribu`} ton per tahun) sedangkan arus yang diperkirakan studi kelayakan sekitar ${muatanTxt(arusMesinRibu)} per tahun (mencakup seluruh muatan, bukan hanya perusahaan KEK${muatanPotP.p50 < kapSempitRibu ? `; muatan perusahaan KEK saja, sekitar ${muatanTxt(muatanPotP.p50)}, masih muat di bagian tersempit itu` : ""}); biaya lewat Kendal sekitar Rp${dkGrup(biayaKendal, 0)} ribu per ton ${biayaBersaing ? "sudah sebanding atau di bawah" : "masih di atas"} biaya lewat Semarang (sekitar Rp${dkGrup(biayaSemarang, 0)} ribu)${biayaBersaing ? "." : ", sehingga manfaat penghematan bagi pengguna pelabuhan dalam mesin masih nol dan kapal belum punya alasan hemat untuk pindah."} Angka mesin ini untuk tahun ${kond.tahun}.`,
    "Uang jasa pelabuhan (tarif labuh, tambat, dermaga) sebagian besar masuk ke pemerintah pusat atau badan usaha pelabuhan, bukan ke kas daerah; yang dihitung sebagai penerimaan daerah hanya pajak dan retribusi daerah, memakai perbandingan rata-rata seluruh Kendal (bukan tambahan nyata satu proyek), sehingga bisa lebih kecil. Pajak pusat tidak dihitung.",
    "Muatan yang pindah berarti berkurang di Semarang, bukan muatan baru bagi negara. Dampak saat pembangunan dan bila pabrik KEK berproduksi penuh (kini kira-kira seperempat kapasitas, klaim asosiasi logistik) tidak dihitung.",
  ];

  // ---- sumber
  const sumber = [
    `${FS}: asumsi/pasar.yaml (pangsa alih, muatan per kunjungan, pertumbuhan), asumsi/teknis.yaml (kapal), keluaran/ekonomi-kelembagaan.json (biaya umum pengguna)`,
    `${KIJA}: perusahaan KEK 69 beroperasi, 27 dibangun, 48 direncanakan; ekspor KEK Januari–September 2026 US$1,2 miliar`,
    `${BPS_EKSPOR}; kunjungan kapal Tanjung Emas 2025 (bahan/lap-pasar.md §1.1)`,
    "Templat pelabuhan (mesin/templat-proyek.ts): kapasitas tiap tahap, biaya per ton, dan efek proyek",
    sumberKek,
    ...[param.PDRB_KENDAL, param.PENGGANDA_OUTPUT_LOGISTIK, paramNt, param.PDRB_PER_PEKERJA, param.RASIO_PAJAK_DAERAH_PDRB, param.RASIO_RETRIBUSI_PDRB, param.PAD_KENDAL].filter(tersedia).map(p => `Parameter bersama: ${p.sumber}`),
  ];

  return {
    jenis: "pelabuhan",
    judul: "Dampak bagi Kendal bila proyek ini terwujud",
    periode: `per tahun, setelah beroperasi penuh (kira-kira ${tahunPenuh})`,
    baris: rows, kesimpulan: kalimat.join(" "), catatan, sumber,
  };
}
