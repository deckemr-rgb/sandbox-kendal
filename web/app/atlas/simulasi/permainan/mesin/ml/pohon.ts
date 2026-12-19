// Pohon keputusan regresi dan pohon berpenguat gradien (GBDT), TypeScript murni, kerugian kuadrat.
// Pemisahan: histogram atas ambang kuantil (≤ maxKandidat per fitur), gain = SL²/nL + SR²/nR − S²/n,
// seri diputus deterministik (fitur terkecil, ambang terkecil). Subsampel baris berbenih per pohon.
// Nilai ambang dan daun dibulatkan ke 9 angka signifikan SAAT pelatihan, jadi model di memori == model terserialisasi.
import { buatAcak } from "./acak.ts";

export interface OpsiPohon { kedalaman: number; minDaun: number; maxKandidat: number }
export interface OpsiGBDT extends OpsiPohon { laju: number; nPohon: number; subsampel: number; benih: number }

/** Pengaturan bawaan sesuai spesifikasi §5 (kedalaman 3, laju 0,08, 160 pohon, min daun 5, ≤32 kandidat, subsampel 0,8). */
export const OPSI_GBDT_BAWAAN: OpsiGBDT = {
  kedalaman: 3, laju: 0.08, nPohon: 160, minDaun: 5, maxKandidat: 32, subsampel: 0.8, benih: 20261212,
};

/** Pohon dalam larik sejajar: f = indeks fitur (−1 = daun), t = ambang (≤ ke kiri) atau nilai daun, l/r = anak. */
export interface Pohon { f: number[]; t: number[]; l: number[]; r: number[] }

/** Model GBDT; murni data JSON. prediksi = dasar + laju · Σ daun_m(x). */
export interface ModelGBDT { v: 1; nFitur: number; dasar: number; laju: number; pohon: Pohon[] }

/** Pembulatan 9 angka signifikan (stabil dan ringkas di JSON). */
export function bulat9(x: number): number { return x === 0 || !Number.isFinite(x) ? x : Number(x.toPrecision(9)); }

interface Biner { nFitur: number; n: number; ambang: number[][]; kode: Uint8Array[]; kolom: Float64Array[] }

function hitungAmbang(nilai: Float64Array, maxKandidat: number): number[] {
  const urut = Float64Array.from(nilai).sort();
  const n = urut.length;
  const unik: number[] = [];
  for (let i = 0; i < n; i++) if (i === 0 || urut[i] !== urut[i - 1]) unik.push(urut[i]);
  const hasil: number[] = [];
  const tambah = (a: number, b: number) => {
    let thr = bulat9((a + b) / 2);
    if (!(a <= thr && thr < b)) thr = a; // pembulatan di luar celah: pakai a (a ≤ a < b)
    if (!hasil.length || thr > hasil[hasil.length - 1]) hasil.push(thr);
  };
  if (unik.length <= maxKandidat + 1) {
    for (let i = 1; i < unik.length; i++) tambah(unik[i - 1], unik[i]);
  } else {
    for (let q = 1; q <= maxKandidat; q++) {
      const pos = Math.floor((q * n) / (maxKandidat + 1));
      if (pos > 0 && urut[pos - 1] !== urut[pos]) tambah(urut[pos - 1], urut[pos]);
    }
  }
  return hasil;
}

function kodeBin(x: number, ambang: number[]): number {
  let lo = 0, hi = ambang.length; // bin terkecil b dengan x ≤ ambang[b]; ambang.length bila tak ada
  while (lo < hi) { const m = (lo + hi) >> 1; if (x <= ambang[m]) hi = m; else lo = m + 1; }
  return lo;
}

function buatBiner(X: number[][], maxKandidat: number): Biner {
  const n = X.length, nFitur = n ? X[0].length : 0;
  const kolom: Float64Array[] = [], ambang: number[][] = [], kode: Uint8Array[] = [];
  for (let j = 0; j < nFitur; j++) {
    const c = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const v = X[i][j];
      if (!Number.isFinite(v)) throw new Error(`Fitur ${j} baris ${i} tidak hingga/NaN`);
      c[i] = v;
    }
    const amb = hitungAmbang(c, maxKandidat);
    const k = new Uint8Array(n);
    for (let i = 0; i < n; i++) k[i] = kodeBin(c[i], amb);
    kolom.push(c); ambang.push(amb); kode.push(k);
  }
  return { nFitur, n, ambang, kode, kolom };
}

/** Bangun satu pohon pada target g (vektor penuh) atas himpunan baris tertentu. */
function bangunPohon(b: Biner, g: ArrayLike<number>, baris: Int32Array, o: OpsiPohon): Pohon {
  const pohon: Pohon = { f: [], t: [], l: [], r: [] };
  const sumBin = new Float64Array(256), cntBin = new Int32Array(256);
  const buat = (rows: Int32Array, kedalaman: number): number => {
    const idx = pohon.f.length;
    pohon.f.push(-1); pohon.t.push(0); pohon.l.push(-1); pohon.r.push(-1);
    const n = rows.length;
    let S = 0;
    for (let i = 0; i < n; i++) S += g[rows[i]];
    const daun = () => { pohon.t[idx] = n ? bulat9(S / n) : 0; return idx; };
    if (kedalaman >= o.kedalaman || n < 2 * o.minDaun) return daun();
    let terbaik = 1e-12, bf = -1, bb = -1;
    const dasarGain = (S * S) / n;
    for (let j = 0; j < b.nFitur; j++) {
      const nb = b.ambang[j].length + 1;
      if (nb < 2) continue;
      sumBin.fill(0, 0, nb); cntBin.fill(0, 0, nb);
      const kj = b.kode[j];
      for (let i = 0; i < n; i++) { const r = rows[i], c = kj[r]; sumBin[c] += g[r]; cntBin[c] += 1; }
      let sl = 0, nl = 0;
      for (let c = 0; c < nb - 1; c++) {
        sl += sumBin[c]; nl += cntBin[c];
        const nr = n - nl;
        if (nl < o.minDaun || nr < o.minDaun) continue;
        const sr = S - sl;
        const gain = (sl * sl) / nl + (sr * sr) / nr - dasarGain;
        if (gain > terbaik) { terbaik = gain; bf = j; bb = c; }
      }
    }
    if (bf < 0) return daun();
    const kj = b.kode[bf];
    let nKiri = 0;
    for (let i = 0; i < n; i++) if (kj[rows[i]] <= bb) nKiri++;
    const kiri = new Int32Array(nKiri), kanan = new Int32Array(n - nKiri);
    let a = 0, c2 = 0;
    for (let i = 0; i < n; i++) { const r = rows[i]; if (kj[r] <= bb) kiri[a++] = r; else kanan[c2++] = r; }
    pohon.f[idx] = bf; pohon.t[idx] = b.ambang[bf][bb];
    const li = buat(kiri, kedalaman + 1);
    const ri = buat(kanan, kedalaman + 1);
    pohon.l[idx] = li; pohon.r[idx] = ri;
    return idx;
  };
  buat(baris, 0);
  return pohon;
}

export function prediksiPohon(p: Pohon, x: ArrayLike<number>): number {
  let i = 0;
  while (p.f[i] >= 0) i = x[p.f[i]] <= p.t[i] ? p.l[i] : p.r[i];
  return p.t[i];
}

function validasiXY(X: number[][], y: ArrayLike<number>): void {
  if (X.length !== y.length) throw new Error(`X (${X.length}) dan y (${y.length}) berbeda panjang`);
  for (let i = 0; i < y.length; i++) if (!Number.isFinite(y[i])) throw new Error(`y[${i}] tidak hingga/NaN`);
}

/** Pohon regresi tunggal (daun = rata-rata target). */
export function latihPohonRegresi(X: number[][], y: ArrayLike<number>, o: Partial<OpsiPohon> = {}): Pohon {
  validasiXY(X, y);
  const opsi: OpsiPohon = { kedalaman: o.kedalaman ?? 3, minDaun: o.minDaun ?? 5, maxKandidat: o.maxKandidat ?? 32 };
  const b = buatBiner(X, opsi.maxKandidat);
  const semua = new Int32Array(X.length); for (let i = 0; i < semua.length; i++) semua[i] = i;
  return bangunPohon(b, y, semua, opsi);
}

/** GBDT kerugian kuadrat. Deterministik untuk (X, y, opsi) yang sama. */
export function latihGBDT(X: number[][], y: ArrayLike<number>, o: Partial<OpsiGBDT> = {}): ModelGBDT {
  validasiXY(X, y);
  const opsi: OpsiGBDT = { ...OPSI_GBDT_BAWAAN, ...o };
  const n = X.length, nFitur = n ? X[0].length : 0;
  if (n === 0) return { v: 1, nFitur, dasar: 0, laju: opsi.laju, pohon: [] };
  const b = buatBiner(X, opsi.maxKandidat);
  let rerata = 0; for (let i = 0; i < n; i++) rerata += y[i]; rerata = bulat9(rerata / n);
  const F = new Float64Array(n).fill(rerata);
  const g = new Float64Array(n);
  const rng = buatAcak(opsi.benih, "gbdt");
  const nSub = Math.max(Math.min(n, 2 * opsi.minDaun), Math.round(opsi.subsampel * n));
  const urutan = new Int32Array(n); for (let i = 0; i < n; i++) urutan[i] = i;
  const pohon: Pohon[] = [];
  for (let m = 0; m < opsi.nPohon; m++) {
    for (let i = 0; i < n; i++) g[i] = y[i] - F[i];
    // subsampel tanpa pengembalian: pengocokan parsial Fisher–Yates
    for (let i = 0; i < nSub; i++) { const j = i + rng.bulat(n - i); const t = urutan[i]; urutan[i] = urutan[j]; urutan[j] = t; }
    const baris = urutan.slice(0, nSub).sort();
    const p = bangunPohon(b, g, baris, opsi);
    pohon.push(p);
    for (let i = 0; i < n; i++) {
      let k = 0;
      while (p.f[k] >= 0) k = b.kolom[p.f[k]][i] <= p.t[k] ? p.l[k] : p.r[k];
      F[i] += opsi.laju * p.t[k];
    }
  }
  return { v: 1, nFitur, dasar: rerata, laju: opsi.laju, pohon };
}

export function prediksi(model: ModelGBDT, x: ArrayLike<number>): number {
  if (x.length !== model.nFitur) throw new Error(`Panjang fitur ${x.length} ≠ ${model.nFitur}`);
  let s = model.dasar;
  for (const p of model.pohon) s += model.laju * prediksiPohon(p, x);
  return s;
}

/** Serialisasi: model sudah berupa data murni; fungsi ini hanya menjamin bentuk kanonis. */
export function keJson(model: ModelGBDT): string { return JSON.stringify(model); }

/** Muat dari objek/teks JSON dengan validasi bentuk. */
export function dariJson(sumber: string | unknown): ModelGBDT {
  const o = (typeof sumber === "string" ? JSON.parse(sumber) : sumber) as ModelGBDT;
  if (!o || o.v !== 1 || !Array.isArray(o.pohon) || typeof o.dasar !== "number" || typeof o.laju !== "number" || typeof o.nFitur !== "number") {
    throw new Error("Berkas model GBDT tidak valid");
  }
  for (const p of o.pohon) {
    const m = p.f.length;
    if (p.t.length !== m || p.l.length !== m || p.r.length !== m) throw new Error("Pohon tidak konsisten");
    for (let i = 0; i < m; i++) {
      if (p.f[i] >= o.nFitur) throw new Error("Indeks fitur di luar jangkauan");
      if (p.f[i] >= 0 && (p.l[i] <= i || p.r[i] <= i || p.l[i] >= m || p.r[i] >= m)) throw new Error("Anak pohon tidak valid");
    }
  }
  return o;
}

/** Jumlah ambang kandidat terbesar yang dipakai pada fitur mana pun (untuk uji batas ≤ maxKandidat). */
export function ambangKandidat(X: number[][], maxKandidat = 32): number[] {
  return buatBiner(X, maxKandidat).ambang.map(a => a.length);
}
