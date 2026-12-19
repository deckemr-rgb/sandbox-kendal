// Konstanta bersama modul ML (tanpa dependensi, aman diimpor oleh runtime UI).

/** Pemakaian teramati dibatasi 1,1 × kapasitas (spesifikasi §5: O_j = min(1,1·C_j, V_j)(1+ε)). */
export const BATAS_PAKAI = 1.1;
/** Tingkat kesalahan interval konformal: 0,2 → cakupan nominal 80 %. */
export const ALPHA_KONFORMAL = 0.2;

/**
 * SATU-SATUNYA jendela "terkalibrasi" (simetris di sekitar 80 %): cakupan empiris validasi silang berkelompok harus berada di [0,75; 0,85] (inklusif).
 * Dipakai oleh syarat promosi (promosi.ts, syarat "cakupan"), tanda `interval_terkalibrasi` saat dipakai (model.ts), dan kartu model (latih.ts).
 * Dulu tanda saat dipakai memakai jendela [0,70; 0,90] yang lebih longgar daripada syarat promosi; keduanya kini satu definisi.
 */
export const JENDELA_KALIBRASI = [0.75, 0.85] as const;

/**
 * Jumlah MINIMUM unit uji independen (klaster yang dipakai untuk galat baku: kecamatan bila ≥ 5 kecamatan terlibat, selain itu fasilitas) agar cakupan sebuah keluarga boleh
 * dilaporkan sebagai ukuran ketepatan. Di bawah ini cakupan "tak terhitung": galat baku dari < 5 klaster tidak dapat diandalkan (mis. 3 fasilitas yang semuanya tercakup memberi
 * "100 % ± 0 poin", presisi palsu karena sampel satu fasilitas berkorelasi dan galat baku dari klaster yang seragam selalu 0). Satu definisi untuk kartu, artefak, dan label saat dipakai.
 */
export const AMBANG_UNIT_UJI_MIN = 5;

/**
 * Batas atas interval = rasio pemakaian TERTINGGI yang pernah teramati di data latih (tidak kurang dari BATAS_PAKAI). Pemakaian teramati = min(1,1·C, V)·(1+ε) dapat melampaui
 * 1,1 karena ε (di benchmark: sekitar 15 % sampel berada di atas 1,1), sehingga interval yang dijepit di 1,1 tidak mungkin memuat sampel itu dan cakupan nyatanya lebih rendah
 * daripada yang diukur dari |y − ŷ| ≤ q. Cakupan dilaporkan pada interval berbentuk SAMA dengan yang ditampilkan (dijepit ke [0, batasAmati]).
 * Dibulatkan ke atas pada 3 desimal supaya angkanya stabil dan tidak pernah di bawah maksimum data.
 */
export function hitungBatasAmati(y: ArrayLike<number>): number {
  let m = BATAS_PAKAI;
  for (let i = 0; i < y.length; i++) if (y[i] > m) m = y[i];
  return Math.ceil(m * 1000 - 1e-9) / 1000;
}
