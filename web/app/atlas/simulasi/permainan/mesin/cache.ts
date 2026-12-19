// Pemanasan hasil dasar (kondisi tanpa proyek) agar "tick" pertama tidak menjadi tugas panjang di utas UI.
//
// Hasil dasar tiap (keluarga, tahun, moda) dimemo di `ctx.cache.dasar` oleh `keluargaTahun`. `simulasi()` membutuhkan semuanya
// (12 keluarga × horizon tahun), sehingga hitungan dingin pertama menanggung seluruh biaya itu sekaligus. `panaskan` membaginya menjadi
// langkah kecil (satu keluarga-tahun, ±1–15 ms) yang dapat dijalankan saat idle: `requestIdleCallback`, atau `setTimeout` per potongan.
import type { Family, Mode } from "./jenis.ts";
import { keluargaTahun, type Konteks } from "./simulasi.ts";

export interface OpsiPanaskan {
  tahunAwal: number; horizon: number; moda: Mode;
  /** harus sama dengan yang dipakai simulasi() agar kunci cache cocok (bawaan true, seperti keluargaTahun) */ penyebab?: boolean;
}

export interface Pemanas {
  /** banyak langkah (keluarga-tahun) seluruhnya */ readonly total: number;
  /** banyak langkah yang sudah selesai */ readonly selesai: number;
  /** Mengerjakan langkah sampai anggaran waktu (ms) terlampaui; selalu mengerjakan paling sedikit satu langkah. Mengembalikan true bila MASIH ada langkah tersisa. */
  langkah(anggaranMs?: number): boolean;
}

const sekarang = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * Pemanas bertahap untuk hasil dasar. Urutan: tahun demi tahun (tahun awal lebih dulu, karena yang pertama tampil di peta), dan dalam satu tahun
 * keluarga yang diminta menurut urutan `keluarga`, sehingga UI cukup meletakkan keluarga terpilih di depan daftar.
 *
 * Contoh: `const p = panaskan(ctx, FAMILIES, { tahunAwal: 2026, horizon: 10, moda: "motor" });
 *          const jalan = (d) => { while (d.timeRemaining() > 4 && p.langkah(d.timeRemaining() - 2)) {} if (p.selesai < p.total) requestIdleCallback(jalan); };`
 */
export function panaskan(ctx: Konteks, keluarga: readonly Family[], opsi: OpsiPanaskan): Pemanas {
  const antrean: [Family, number][] = [];
  for (let y = opsi.tahunAwal; y < opsi.tahunAwal + opsi.horizon; y++) for (const f of keluarga) antrean.push([f, y]);
  let i = 0;
  return {
    get total() { return antrean.length; },
    get selesai() { return i; },
    langkah(anggaranMs = 8) {
      const mulai = sekarang();
      while (i < antrean.length) {
        const [f, y] = antrean[i++];
        keluargaTahun(ctx, [], f, y, opsi.moda, opsi.penyebab === false ? { penyebab: false } : {});
        if (sekarang() - mulai >= anggaranMs) break;
      }
      return i < antrean.length;
    },
  };
}

/** Panaskan semuanya sekaligus (untuk uji dan skrip). */
export function panaskanSemua(ctx: Konteks, keluarga: readonly Family[], opsi: OpsiPanaskan): void {
  const p = panaskan(ctx, keluarga, opsi);
  while (p.langkah(Infinity)) { /* sampai habis */ }
}
