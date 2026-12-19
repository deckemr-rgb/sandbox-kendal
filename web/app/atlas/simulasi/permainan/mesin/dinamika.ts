// F3b dan F4b: dinamika STATUS QUO (keadaan tanpa proyek yang bergerak sendiri). Murni dan deterministik.
//   F3b  lintasan penduduk per kecamatan dari data resmi BPS: laju tiap kecamatan berbeda dan melambat mengikuti proyeksi kabupaten (bukan 0,8 % seragam);
//   F4b  penyusutan kapasitas fasilitas yang tidak dirawat: asumsi berrentang (0–2 %/tahun), 0 = mati.
// Kejujuran data: laju kecamatan dan proyeksi kabupaten diambil apa adanya dari rekaman BPS (data-penduduk-bps.ts, dihasilkan skrip, bukan diketik); pengikatnya
// (laju kecamatan × rasio perlambatan kabupaten) adalah estimasi; tahun di luar proyeksi (> 2035) menahan rasio terakhir dan berstatus asumsi.
import type { NilaiBerlabel } from "./dampak-tipe.ts";
import type { Assumptions, JalurPenduduk } from "./jenis.ts";
import { LAJU_KECAMATAN_BPS, PROYEKSI_KABUPATEN_BPS, SUMBER_PENDUDUK_BPS } from "./data-penduduk-bps.ts";

// ---------------------------------------------------------------------------------------------------------------------------------
// F3b lintasan penduduk
// ---------------------------------------------------------------------------------------------------------------------------------

type BarisKecamatan = { id: string; lajuPersen2024_2025: number };
type BarisProyeksi = { tahun: number; jiwa: number };

/**
 * Membangun lintasan dari tabel: pengali(y) = g_kab(y) ÷ g_kab(2025) dengan g_kab(y) = P_kab(y)/P_kab(y−1) − 1 dari proyeksi kabupaten, y = 2026 … tahun terakhir tabel;
 * laju kecamatan = laju 2024→2025 resmi (persen ÷ 100). Bila laju kabupaten 2025 tak positif, pengali = 1 (tanpa perlambatan).
 */
export function bangunJalurPenduduk(kecamatan: ReadonlyArray<BarisKecamatan> = LAJU_KECAMATAN_BPS, proyeksi: ReadonlyArray<BarisProyeksi> = PROYEKSI_KABUPATEN_BPS): JalurPenduduk {
  const jiwa = new Map(proyeksi.map(p => [p.tahun, p.jiwa]));
  const gKab = (y: number): number => (jiwa.get(y) as number) / (jiwa.get(y - 1) as number) - 1;
  const tahunLaju = 2025, tahunTerakhir = Math.max(...proyeksi.map(p => p.tahun));
  const g0 = jiwa.has(tahunLaju) && jiwa.has(tahunLaju - 1) ? gKab(tahunLaju) : 0;
  const pengali: Record<number, number> = {};
  for (let y = tahunLaju + 1; y <= tahunTerakhir; y++) pengali[y] = g0 > 0 && jiwa.has(y) && jiwa.has(y - 1) ? gKab(y) / g0 : 1;
  const laju: Record<string, number> = {};
  for (const k of kecamatan) laju[k.id] = k.lajuPersen2024_2025 / 100;
  return {
    laju, pengali, tahunTerakhir, status: "diestimasi",
    sumber: `${SUMBER_PENDUDUK_BPS.laju}; ${SUMBER_PENDUDUK_BPS.proyeksi}`,
    catatan: `Laju tiap kecamatan = laju resmi 2024–2025 × (laju proyeksi kabupaten pada tahun itu ÷ laju kabupaten 2025); proyeksi kabupaten melambat dari ${(100 * g0).toFixed(2)} %/tahun (2025). `
      + `Setelah ${tahunTerakhir} rasio perlambatan ditahan pada nilai ${tahunTerakhir} (asumsi). Desa mewarisi laju kecamatannya (tidak ada laju per desa). Penduduk desa pada tahun dasar sendiri berstatus diestimasi.`,
  };
}

/** Lintasan bawaan dari data BPS yang tertanam. */
export const JALUR_PENDUDUK_BPS: JalurPenduduk = bangunJalurPenduduk();

/** Pengali perlambatan tahun y (pertumbuhan y−1 → y): nilai tabel; sebelum tabel 1; sesudah tahun terakhir tabel menahan nilai terakhir. */
export function pengaliPerlambatan(j: JalurPenduduk, tahun: number): number {
  const y = Math.min(tahun, j.tahunTerakhir);
  return j.pengali[y] ?? 1;
}

/**
 * Laju pertumbuhan penduduk (fraksi per tahun) sebuah kecamatan untuk pertumbuhan tahun−1 → tahun. Prioritas: penggantian konstan `pertumbuhanKecamatan`
 * > lintasan data resmi `jalurPenduduk` (bila kecamatan ada di tabel) > nilai global `pertumbuhanPendudukPerTahun` (asumsi).
 */
export function lajuPendudukTahun(a: Assumptions, kecamatanId: string, tahun: number): number {
  const tetap = a.pertumbuhanKecamatan?.[kecamatanId];
  if (tetap !== undefined) return tetap;
  const l = a.jalurPenduduk?.laju[kecamatanId];
  if (a.jalurPenduduk && l !== undefined) return l * pengaliPerlambatan(a.jalurPenduduk, tahun);
  return a.pertumbuhanPendudukPerTahun;
}

/**
 * Faktor penduduk P(y)/P(y0), y0 = tahun dasar. Kasus konstan (penggantian atau global): (1+g)^(y−y0), identik bit-demi-bit dengan `pendudukTahun`.
 * Kasus lintasan: hasil kali (1 + g_k(j)) untuk j = y0+1 … y (rekursi P(y+1) = P(y)(1+g(y+1))); mundur (y < y0) membagi.
 */
export function faktorPenduduk(a: Assumptions, kecamatanId: string, tahun: number): number {
  const n = tahun - a.tahunDasar;
  const tetap = a.pertumbuhanKecamatan?.[kecamatanId], l = a.jalurPenduduk?.laju[kecamatanId];
  if (tetap !== undefined || !a.jalurPenduduk || l === undefined) return Math.pow(1 + (tetap ?? a.pertumbuhanPendudukPerTahun), n);
  let f = 1;
  if (n >= 0) for (let y = a.tahunDasar + 1; y <= tahun; y++) f *= 1 + l * pengaliPerlambatan(a.jalurPenduduk, y);
  else for (let y = tahun + 1; y <= a.tahunDasar; y++) f /= 1 + l * pengaliPerlambatan(a.jalurPenduduk, y);
  return f;
}

/** Penduduk sebuah zona pada tahun y (F3b). */
export const pendudukZonaTahun = (a: Assumptions, p0: number, kecamatanId: string, tahun: number): number => p0 * faktorPenduduk(a, kecamatanId, tahun);

/** Penduduk semua zona pada tahun y dengan memo faktor per kecamatan (dipakai di jalur panas). */
export function pendudukSemuaZona(a: Assumptions, zones: ReadonlyArray<{ penduduk: number; kecamatanId: string }>, tahun: number): number[] {
  const memo = new Map<string, number>();
  return zones.map(z => {
    let f = memo.get(z.kecamatanId);
    if (f === undefined) { f = faktorPenduduk(a, z.kecamatanId, tahun); memo.set(z.kecamatanId, f); }
    return z.penduduk * f;
  });
}

export interface RingkasanLaju {
  /** laju terkecil dan terbesar antar kecamatan, fraksi per tahun, untuk pertumbuhan tahun−1 → tahun */ min: number; maks: number;
  /** rata-rata terbobot penduduk dasar */ rata: number;
  /** jumlah kecamatan yang memakai lintasan data resmi, dan yang memakai nilai global */ kecamatanData: number; kecamatanGlobal: number;
}

/** Ringkasan laju antar kecamatan untuk teks antarmuka (menggantikan angka seragam). */
export function ringkasLajuPenduduk(a: Assumptions, zones: ReadonlyArray<{ penduduk: number; kecamatanId: string }>, tahun = a.tahunDasar + 1): RingkasanLaju {
  const per = new Map<string, number>();
  for (const z of zones) per.set(z.kecamatanId, (per.get(z.kecamatanId) ?? 0) + z.penduduk);
  let min = Infinity, maks = -Infinity, jumlah = 0, bobot = 0, data = 0, global = 0;
  for (const [id, p] of per) {
    const g = lajuPendudukTahun(a, id, tahun);
    min = Math.min(min, g); maks = Math.max(maks, g); jumlah += g * p; bobot += p;
    if (a.pertumbuhanKecamatan?.[id] === undefined && a.jalurPenduduk?.laju[id] !== undefined) data++; else global++;
  }
  return { min: Number.isFinite(min) ? min : a.pertumbuhanPendudukPerTahun, maks: Number.isFinite(maks) ? maks : a.pertumbuhanPendudukPerTahun,
    rata: bobot > 0 ? jumlah / bobot : a.pertumbuhanPendudukPerTahun, kecamatanData: data, kecamatanGlobal: global };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// F4b penyusutan kapasitas tanpa pemeliharaan
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * Penyusutan kapasitas efektif per tahun fasilitas dunia yang tidak dirawat (fraksi). Tidak ada data umur atau kondisi fasilitas Kendal (kapasitas fasilitas pun berstatus asumsi),
 * jadi ini asumsi berrentang: 0 (mati, untuk uji A/B), 0,5 % bawaan konservatif (≈ 5 % hilang dalam 10 tahun), 2 % batas atas uji kepekaan.
 */
export const PENYUSUTAN_KAPASITAS: NilaiBerlabel = {
  rentang: { rendah: 0, dasar: 0.005, tinggi: 0.02 }, status: "asumsi",
  sumber: "asumsi penyusun; tidak ada data umur atau kondisi fasilitas Kendal",
  alasan: "Fasilitas tanpa pemeliharaan kehilangan kapasitas efektif (kerusakan, perabot, tenaga) tiap tahun. Berlaku hanya pada fasilitas yang sudah ada di dunia dan tidak mendapat proyek kapasitas; proyek kapasitas menghentikan penyusutan sejak beroperasi (tidak memulihkan yang sudah hilang).",
};

/** Faktor kapasitas yang tersisa setelah `umurTahun` tahun tanpa pemeliharaan: (1 − s)^umur, s terjepit ke [0, 1], umur negatif = 0. */
export function faktorAusKapasitas(s: number, umurTahun: number): number {
  const laju = Number.isFinite(s) ? Math.min(1, Math.max(0, s)) : 0;
  return Math.pow(1 - laju, Math.max(0, umurTahun));
}
