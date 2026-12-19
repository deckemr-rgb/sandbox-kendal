// Interval konformal terpisah (split conformal) dari residu mutlak set kalibrasi.
// Jaminan: bila kalibrasi dan uji dapat dipertukarkan, P(y ∈ [ŷ−q, ŷ+q]) ≥ 1−α (batas atas ≈ 1−α+1/(n+1)).
// Catatan kejujuran: sampel satu fasilitas (beberapa skenario) berkorelasi; jaminan berlaku antar-KELOMPOK, bukan antar-sampel.
import { AMBANG_UNIT_UJI_MIN } from "./konstanta.ts";

/** Kuantil konformal: nilai terurut ke-k dengan k = ⌈(n+1)(1−α)⌉. Mengembalikan Infinity bila k > n (kalibrasi terlalu kecil). */
export function kuantilKonformal(residuMutlak: ArrayLike<number>, alpha: number): number {
  const n = residuMutlak.length;
  if (!(alpha > 0 && alpha < 1)) throw new Error("alpha harus di (0,1)");
  if (n === 0) return Infinity;
  const k = Math.ceil((n + 1) * (1 - alpha));
  if (k > n) return Infinity;
  const urut = Float64Array.from(residuMutlak as ArrayLike<number>).sort();
  return urut[k - 1];
}

export interface Interval { bawah: number; atas: number }

/** Interval simetris ŷ ± q; batas bawah boleh dijepit (mis. target tak negatif) lewat `bawahMin`. */
export function intervalKonformal(prediksi: number, q: number, bawahMin = -Infinity): Interval {
  return { bawah: Math.max(bawahMin, prediksi - q), atas: prediksi + q };
}

/** Cakupan empiris: bagian y yang jatuh di dalam interval ŷ ± q. */
export function cakupanEmpiris(y: ArrayLike<number>, yHat: ArrayLike<number>, q: number, bawahMin = -Infinity): number {
  if (y.length === 0) return NaN;
  let dalam = 0;
  for (let i = 0; i < y.length; i++) {
    const { bawah, atas } = intervalKonformal(yHat[i], q, bawahMin);
    if (y[i] >= bawah && y[i] <= atas) dalam++;
  }
  return dalam / y.length;
}

export interface KalibrasiKelompok {
  alpha: number;
  global: { n: number; q: number };
  /** q per kelompok; kelompok yang kalibrasinya < minimum memakai q global (dicatat di `jatuhKeGlobal`). */
  perKelompok: Record<string, { n: number; q: number; jatuhKeGlobal: boolean }>;
}

/** Konformal Mondrian: kuantil terpisah per kelompok (mis. keluarga layanan) dengan jatuh ke global bila n kecil atau kelompok tidak diizinkan (`izinkan`). */
export function kalibrasiPerKelompok(residuMutlak: ArrayLike<number>, kelompok: readonly string[], alpha: number, minimum = 20, izinkan?: ReadonlySet<string>): KalibrasiKelompok {
  if (residuMutlak.length !== kelompok.length) throw new Error("Residu dan kelompok berbeda panjang");
  const global = { n: residuMutlak.length, q: kuantilKonformal(residuMutlak, alpha) };
  const per = new Map<string, number[]>();
  for (let i = 0; i < kelompok.length; i++) {
    const a = per.get(kelompok[i]);
    if (a) a.push(residuMutlak[i]); else per.set(kelompok[i], [residuMutlak[i]]);
  }
  const hasil: KalibrasiKelompok["perKelompok"] = {};
  for (const nama of [...per.keys()].sort()) {
    const r = per.get(nama) as number[];
    // kelompok di luar `izinkan` (mis. keluarga dengan terlalu sedikit fasilitas) selalu memakai kuantil global, berapa pun sampelnya
    const q = r.length >= minimum && (!izinkan || izinkan.has(nama)) ? kuantilKonformal(r, alpha) : Infinity;
    hasil[nama] = Number.isFinite(q) ? { n: r.length, q, jatuhKeGlobal: false } : { n: r.length, q: global.q, jatuhKeGlobal: true };
  }
  return { alpha, global, perKelompok: hasil };
}

/** q untuk sebuah kelompok (global bila kelompok tak dikenal). */
export function qKelompok(k: KalibrasiKelompok, nama: string): number {
  return k.perKelompok[nama]?.q ?? k.global.q;
}

// ---------------------------------------------------------------------------------------------------------------------
// Kalibrasi sadar-klaster (unit independen = FASILITAS, bukan sampel) untuk residu leave-group-out.
//
// Satu fasilitas menyumbang banyak sampel (skenario) yang berkorelasi kuat, jadi jumlah sampel melebih-lebihkan jumlah informasi. Jaminan konformal
// berlaku antar-unit yang dapat dipertukarkan; di sini unitnya fasilitas. Level kuantil karena itu ditentukan oleh JUMLAH FASILITAS nc:
//     level = ⌈(nc+1)(1−α)⌉ / nc        (tak hingga bila ⌈(nc+1)(1−α)⌉ > nc, yaitu nc < 4 pada α = 0,2),
// lalu kuantil itu diambil dari seluruh residu sampel keluarga. Untuk keluarga besar level ≈ 1−α (mis. nc = 291 → 0,804); untuk keluarga kecil level naik
// otomatis (nc = 10 → 0,9; nc ≤ 4 → 1,0 = residu terbesar), yaitu konservatif tepat ketika bukti sedikit.

/** Level kuantil terkoreksi-klaster; Infinity bila fasilitasnya terlalu sedikit untuk kuantil hingga. */
export function levelKlaster(nKlaster: number, alpha: number): number {
  if (!(alpha > 0 && alpha < 1)) throw new Error("alpha harus di (0,1)");
  if (!(nKlaster >= 1)) return Infinity;
  const k = Math.ceil((nKlaster + 1) * (1 - alpha) - 1e-9);
  return k > nKlaster ? Infinity : k / nKlaster;
}

export interface KuantilKlaster {
  /** Setengah lebar interval; Infinity bila tak dapat ditentukan. */
  q: number;
  /** Jumlah residu (sampel) dan jumlah klaster (fasilitas) yang mendasarinya. */
  n: number; nKlaster: number;
  /** Level kuantil yang dipakai (terkoreksi-klaster); null bila tak hingga. */
  level: number | null;
}

/** Kuantil residu mutlak pada level terkoreksi-klaster. Indeks = ⌈k·N/nc⌉ dengan k = ⌈(nc+1)(1−α)⌉ (bilangan bulat, tanpa galat pembulatan). */
export function kuantilKlaster(residuMutlak: ArrayLike<number>, nKlaster: number, alpha: number): KuantilKlaster {
  if (!(alpha > 0 && alpha < 1)) throw new Error("alpha harus di (0,1)");
  const N = residuMutlak.length;
  const level = levelKlaster(nKlaster, alpha);
  if (N === 0 || !Number.isFinite(level)) return { q: Infinity, n: N, nKlaster, level: null };
  const k = Math.ceil((nKlaster + 1) * (1 - alpha) - 1e-9);
  const idx = Math.min(N, Math.max(1, Math.ceil((k * N) / nKlaster)));
  const urut = Float64Array.from(residuMutlak as ArrayLike<number>).sort();
  return { q: urut[idx - 1], n: N, nKlaster, level };
}

/**
 * "sendiri"     : keluarga berhak atas kuantil sendiri (fasilitasnya cukup); kuantil keluarga itu (Mondrian).
 * "konservatif" : data kurang (fasilitas sedikit): lebar = max(kuantil global, kuantil keluarga bila hingga, selain itu residu terbesarnya); tidak pernah lebih sempit daripada global.
 * "tanpa_data"  : keluarga tak punya residu kalibrasi sama sekali; memakai kuantil global.
 */
export type StatusKuantil = "sendiri" | "konservatif" | "tanpa_data";
export interface KuantilKelompokKlaster extends KuantilKlaster { status: StatusKuantil }
export interface KalibrasiKlaster { alpha: number; global: KuantilKlaster; perKelompok: Record<string, KuantilKelompokKlaster> }

/**
 * Konformal Mondrian sadar-klaster. `residuMutlak[i]` milik kelompok `kelompok[i]` (keluarga) dan klaster `klaster[i]` (fasilitas).
 * `izinkan` = kelompok yang berhak atas kuantil sendiri (keluarga dengan cukup fasilitas di SELURUH dataset, supaya validasi silang dan model akhir memakai aturan yang
 * sama); kelompok lain, atau yang kuantil sendirinya tak hingga, konservatif. Kelompok di `semuaKelompok` yang tak punya residu tetap mendapat entri "tanpa_data"
 * (kuantil global), jadi setiap keluarga selalu punya interval.
 */
export function kalibrasiKlaster(
  residuMutlak: ArrayLike<number>, kelompok: readonly string[], klaster: readonly string[], alpha: number, izinkan: ReadonlySet<string>, semuaKelompok: readonly string[] = [],
): KalibrasiKlaster {
  if (residuMutlak.length !== kelompok.length || residuMutlak.length !== klaster.length) throw new Error("Residu, kelompok, dan klaster berbeda panjang");
  const global = kuantilKlaster(residuMutlak, new Set(klaster).size, alpha);
  const per = new Map<string, { r: number[]; k: Set<string> }>();
  for (let i = 0; i < kelompok.length; i++) {
    let a = per.get(kelompok[i]);
    if (!a) { a = { r: [], k: new Set() }; per.set(kelompok[i], a); }
    a.r.push(residuMutlak[i]); a.k.add(klaster[i]);
  }
  const hasil: KalibrasiKlaster["perKelompok"] = {};
  for (const nama of [...new Set([...per.keys(), ...semuaKelompok])].sort()) {
    const a = per.get(nama);
    if (!a) { hasil[nama] = { q: global.q, n: 0, nKlaster: 0, level: global.level, status: "tanpa_data" }; continue; } // tak punya data sendiri: kuantil global (n, nKlaster = 0 menandai tak ada data keluarga ini)
    const own = kuantilKlaster(a.r, a.k.size, alpha);
    if (izinkan.has(nama) && Number.isFinite(own.q)) { hasil[nama] = { ...own, status: "sendiri" }; continue; }
    // data kurang: tidak pernah lebih sempit daripada global; bila kuantil sendiri tak hingga, pakai residu terbesar keluarga itu
    const tinggi = Number.isFinite(own.q) ? own.q : a.r.reduce((m, v) => (v > m ? v : m), 0);
    hasil[nama] = { q: Math.max(global.q, tinggi), n: own.n, nKlaster: own.nKlaster, level: own.level, status: "konservatif" };
  }
  return { alpha, global, perKelompok: hasil };
}

/** q untuk sebuah kelompok pada kalibrasi sadar-klaster (global bila kelompok tak dikenal). */
export function qKelompokKlaster(k: KalibrasiKlaster, nama: string): number {
  return k.perKelompok[nama]?.q ?? k.global.q;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ketidakpastian cakupan empiris: galat baku sadar-klaster (penduga rasio linearisasi). Sampel dalam satu klaster (fasilitas atau kecamatan) berkorelasi,
// jadi galat baku sampel-independen (√(p(1−p)/n)) terlalu kecil; yang benar menjumlahkan penyimpangan PER KLASTER.

/** Kuantil normal baku dua sisi 95 %: dipakai selang kepercayaan cakupan dan uji "memenuhi nominal dalam toleransi sampling". */
export const Z95 = 1.96;

/**
 * Cakupan empiris dianggap memenuhi target nominal DALAM TOLERANSI SAMPLING bila batas atas selang 95 % (cakupan + 1,96 × galat baku) tidak di bawah nominal. Cakupan atau galat baku yang
 * tak diketahui (null, NaN, tak hingga) → null (tidak dapat dinilai), bukan true atau false.
 */
export function memenuhiNominal(cakupan: number | null | undefined, galatBaku: number | null | undefined, nominal: number): boolean | null {
  if (typeof cakupan !== "number" || !Number.isFinite(cakupan) || typeof galatBaku !== "number" || !Number.isFinite(galatBaku)) return null;
  return cakupan + Z95 * galatBaku >= nominal;
}

export interface CakupanKlaster {
  n: number; nKlaster: number; cakupan: number;
  /** Galat baku cakupan; null bila klaster < 2 (tak dapat dihitung). */
  se: number | null;
  /** Selang kepercayaan 95 % normal [bawah, atas] terpotong ke [0,1]; null bila se null. */
  ci95: [number, number] | null;
}

/** `dalam[i]` (0/1 atau boolean) = sampel i tercakup interval; `klaster[i]` = pengenal klaster. SE = √( G/(G−1) · Σ_g (S_g − p·n_g)² ) / n. */
export function cakupanKlaster(dalam: ArrayLike<number | boolean>, klaster: readonly string[]): CakupanKlaster {
  const n = dalam.length;
  if (n !== klaster.length) throw new Error("Cakupan dan klaster berbeda panjang");
  if (n === 0) return { n: 0, nKlaster: 0, cakupan: NaN, se: null, ci95: null };
  const per = new Map<string, { s: number; n: number }>();
  let total = 0;
  for (let i = 0; i < n; i++) {
    const v = dalam[i] ? 1 : 0;
    total += v;
    const a = per.get(klaster[i]);
    if (a) { a.s += v; a.n++; } else per.set(klaster[i], { s: v, n: 1 });
  }
  const p = total / n, G = per.size;
  if (G < 2) return { n, nKlaster: G, cakupan: p, se: null, ci95: null };
  let ss = 0;
  for (const a of per.values()) ss += (a.s - p * a.n) ** 2;
  const se = Math.sqrt(((G / (G - 1)) * ss)) / n;
  return { n, nKlaster: G, cakupan: p, se, ci95: [Math.max(0, p - Z95 * se), Math.min(1, p + Z95 * se)] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Klaim cakupan per keluarga: kapan sebuah cakupan boleh disebut ukuran ketepatan.
//
// Galat baku sadar-klaster dan selang normal hanya andal bila klasternya cukup banyak. Pada keluarga kecil mereka menipu: 3 fasilitas yang semuanya tercakup memberi cakupan 100 %
// dengan galat baku TEPAT 0 ("100 % ± 0 poin"), presisi yang tidak ada. Aturannya (satu tempat, dipakai kartu, artefak, dan label saat dipakai):
//   1. unit uji independen (klaster) < AMBANG_UNIT_UJI_MIN (5)  → "tak terhitung": tidak ada cakupan, galat baku, maupun selang yang boleh dikutip (angka mentah hanya deskripsi);
//   2. keluarga kecil (tanpa kuantil sendiri, < 20 fasilitas), atau galat baku tak terdefinisi / nol → selang Wilson pada n = jumlah unit uji independen (selang tak pernah selebar nol,
//      dan konservatif untuk cakupan per-klaster yang berada di [0, 1] karena varians pecahan-klaster ≤ p(1−p));
//   3. selain itu galat baku sadar-klaster dan selang normal, seperti biasa.

/** Selang Wilson (skor) untuk proporsi `p` dari `n` unit independen pada kuantil normal `z`. Tetap bermakna di p = 0 dan p = 1, tidak runtuh menjadi lebar nol seperti selang normal. */
export function selangWilson(p: number, n: number, z: number = Z95): [number, number] {
  if (!(n >= 1) || !(p >= 0 && p <= 1)) throw new Error("selangWilson: butuh n ≥ 1 dan p di [0, 1]");
  const z2 = z * z, penyebut = 1 + z2 / n;
  const tengah = (p + z2 / (2 * n)) / penyebut;
  const setengah = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / penyebut;
  return [Math.max(0, tengah - setengah), Math.min(1, tengah + setengah)];
}

export type MetodeSelang = "klaster_normal" | "wilson";
export interface KlaimCakupan {
  /** true bila cakupan boleh disebut ukuran ketepatan; false = "tak terhitung" (alasannya di `alasan`). */
  dapatDiklaim: boolean;
  /** Jumlah unit uji independen (klaster) di balik ukuran ini; null bila tak diketahui. */
  nUnit: number | null;
  /** Cara selang dibuat; null bila tak terhitung. */
  metode: MetodeSelang | null;
  /** Cakupan yang boleh dikutip; null bila tak terhitung (angka mentahnya tetap ada di sumbernya sebagai deskripsi). */
  cakupan: number | null;
  /** Galat baku sadar-klaster; hanya pada metode "klaster_normal" (selang Wilson tak memakai galat baku). */
  se: number | null;
  ci95: [number, number] | null;
  /** Mengapa tak terhitung (kalimat awam); null bila dapat diklaim. */
  alasan: string | null;
}
export interface MasukanKlaim {
  cakupan: number | null | undefined; se: number | null | undefined; ci95: [number, number] | null | undefined; nUnit: number | null | undefined;
  /** Jenis unit (untuk kalimat alasan); bawaan "fasilitas". */
  unit?: "kecamatan" | "fasilitas" | null;
}
export interface OpsiKlaim {
  /** true bila keluarga tak berhak atas kuantil sendiri (fasilitas < ambang): galat baku klaster tidak dipercaya, pakai selang Wilson. */
  keluargaKecil: boolean;
  /** Minimum unit uji independen; bawaan AMBANG_UNIT_UJI_MIN. */
  nMin?: number;
}

const berhingga = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export function klaimCakupan(m: MasukanKlaim, opsi: OpsiKlaim): KlaimCakupan {
  const nMin = opsi.nMin ?? AMBANG_UNIT_UJI_MIN;
  const nUnit = berhingga(m.nUnit) ? m.nUnit : null;
  const tak = (alasan: string): KlaimCakupan => ({ dapatDiklaim: false, nUnit, metode: null, cakupan: null, se: null, ci95: null, alasan });
  if (!berhingga(m.cakupan)) return tak("Tidak ada kasus uji untuk jenis layanan ini, jadi cakupan tak dapat dihitung.");
  if (nUnit === null || nUnit < nMin) {
    return tak(`Hanya ${nUnit ?? 0} ${m.unit ?? "fasilitas"} uji; cakupan baru dihitung bila ada sedikitnya ${nMin} unit uji independen (sampel satu fasilitas berkorelasi, jadi ${nUnit ?? 0} fasilitas hanya ${nUnit ?? 0} bukti). Angka mentahnya tidak boleh dibaca sebagai ketepatan.`);
  }
  const se = berhingga(m.se) ? m.se : null;
  if (opsi.keluargaKecil || se === null || !(se > 0)) {
    return { dapatDiklaim: true, nUnit, metode: "wilson", cakupan: m.cakupan, se: null, ci95: selangWilson(m.cakupan, nUnit), alasan: null };
  }
  return { dapatDiklaim: true, nUnit, metode: "klaster_normal", cakupan: m.cakupan, se, ci95: m.ci95 ?? null, alasan: null };
}

/**
 * Seperti memenuhiNominal, tetapi mengikuti metode selang klaim: cakupan "memenuhi nominal dalam toleransi" bila batas atas selang 95 % tidak di bawah nominal. Tak terhitung → null.
 */
export function memenuhiNominalKlaim(k: Pick<KlaimCakupan, "dapatDiklaim" | "metode" | "cakupan" | "se" | "ci95">, nominal: number): boolean | null {
  if (!k.dapatDiklaim || k.cakupan === null) return null;
  if (k.metode === "klaster_normal") return memenuhiNominal(k.cakupan, k.se, nominal);
  return k.ci95 ? k.ci95[1] >= nominal : null;
}
