// PRNG berbenih untuk modul ML. Murni, deterministik, tanpa Math.random.
// mulberry32 (32-bit) + Box–Muller untuk normal/lognormal. Benih teks di-hash dengan FNV-1a.

/** Hash FNV-1a 32-bit atas rangkaian bagian (teks/angka) → bilangan bulat tak bertanda. Dipakai menurunkan sub-benih. */
export function hashBenih(...bagian: Array<string | number>): number {
  let h = 0x811c9dc5;
  const teks = bagian.map(b => String(b)).join("\u001f");
  for (let i = 0; i < teks.length; i++) {
    h ^= teks.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: generator seragam [0,1). */
export function mulberry32(benih: number): () => number {
  let a = benih >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Acak {
  /** Seragam [0,1). */
  berikut(): number;
  /** Seragam [a,b). */
  seragam(a: number, b: number): number;
  /** Bilangan bulat seragam di [0,n). */
  bulat(n: number): number;
  /** Normal(mu, sd) lewat Box–Muller (pasangan kedua disimpan). */
  normal(mu?: number, sd?: number): number;
  /** exp(Normal(mu, sigma)); selalu > 0. */
  lognormal(mu: number, sigma: number): number;
  /** Seragam-log di [a,b], a>0. */
  seragamLog(a: number, b: number): number;
  /** Fisher–Yates; mengembalikan salinan. */
  kocok<T>(isi: readonly T[]): T[];
  /** Sub-pengacak independen dari benih turunan (label menentukan). */
  turunan(...label: Array<string | number>): Acak;
}

export function buatAcak(benih: number | string, ...label: Array<string | number>): Acak {
  const awal = typeof benih === "string" ? hashBenih(benih, ...label) : label.length ? hashBenih(benih, ...label) : benih >>> 0;
  const gen = mulberry32(awal);
  let sisa: number | null = null;
  const o: Acak = {
    berikut: gen,
    seragam: (a, b) => a + (b - a) * gen(),
    bulat: n => Math.min(n - 1, Math.floor(gen() * n)),
    normal(mu = 0, sd = 1) {
      if (sisa !== null) { const z = sisa; sisa = null; return mu + sd * z; }
      const u1 = Math.max(gen(), 1e-12), u2 = gen();
      const r = Math.sqrt(-2 * Math.log(u1)), th = 2 * Math.PI * u2;
      sisa = r * Math.sin(th);
      return mu + sd * r * Math.cos(th);
    },
    lognormal(mu, sigma) { return Math.exp(o.normal(mu, sigma)); },
    seragamLog(a, b) { return Math.exp(o.seragam(Math.log(a), Math.log(b))); },
    kocok<T>(isi: readonly T[]): T[] {
      const x = isi.slice();
      for (let i = x.length - 1; i > 0; i--) { const j = o.bulat(i + 1); const t = x[i]; x[i] = x[j]; x[j] = t; }
      return x;
    },
    turunan: (...l) => buatAcak(awal, ...l),
  };
  return o;
}
