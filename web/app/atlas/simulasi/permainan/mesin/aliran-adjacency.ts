// Pembangun adjacency (tetangga zona–fasilitas), bobot kernel, dan F5 dua-langkah yang dioptimalkan untuk jalur panas. Hasilnya SAMA PERSIS dengan `bangunAdjacency`,
// `bobotAdjacency`, dan `duaLangkah` di akses.ts
// (urutan fasilitas, waktu, dan tMin identik bit demi bit; diuji di aliran.test.ts). Perbedaannya hanya cara kerja:
//   - peta indeks dunia→lokal berupa Int32Array (bukan Map): matriks jalan memuat SEMUA fasilitas dunia pada tiap baris, padahal satu keluarga hanya memakai sebagian kecilnya;
//   - bila ada matriks, hanya fasilitas rencana (indeksDunia < 0) yang perlu dihitung garis lurusnya; fasilitas yang ada dan di luar baris matriks dilewati
//     (aturan acuan), jadi tidak ada lagi lingkaran zona × semua fasilitas dengan Set;
//   - tanpa penutupan (closure) per zona.
import type { Adjacency, DuaLangkah, FasilitasMasuk, RuteAktif } from "./akses.ts";
import type { Assumptions, FamilyParam, Mode, World } from "./jenis.ts";
import { bobotKernel, haversineKm, waktuTempuhMenit } from "./rumus.ts";
import { FAKTOR_WAKTU_MIN, kurangDariKoridor, terapkanFaktorWaktu, titikKoridor, type KoridorAktif, type TitikKoridor } from "./koridor.ts";

export function bangunAdjacencyCepat(world: World, fasilitas: FasilitasMasuk[], indeksDunia: number[], mode: Mode, t0: number,
  a: Pick<Assumptions, "kelokan" | "kecepatanKmJam" | "waktuAksesMenit">, rute: RuteAktif[] = [], skalaBaru = 1, koridor: readonly KoridorAktif[] = []): Adjacency[] {
  const matrix = world.waktu?.[mode];
  const nDunia = world.facilities.length, nF = fasilitas.length;
  // d (indeks dunia) → k (indeks lokal); entri terakhir menang seperti Map.set pada acuan. Indeks di luar daerah (tak sah) diperlakukan sebagai tak ada.
  const lokal = new Int32Array(nDunia).fill(-1);
  for (let k = 0; k < nF; k++) { const d = indeksDunia[k]; if (d >= 0 && d < nDunia) lokal[d] = k; }
  // fasilitas yang dihitung dari garis lurus: semua (tanpa matriks) atau hanya fasilitas rencana (dengan matriks), urut indeks lokal
  const garisIdx: number[] = [];
  for (let k = 0; k < nF; k++) if (!matrix || !(indeksDunia[k] >= 0)) garisIdx.push(k);
  const zones = world.zones, nZ = zones.length, nR = rute.length;
  const hasil: Adjacency[] = new Array(nZ);
  const rasio: number[] = rute.map(r => r.kelokanBaru / a.kelokan);
  // F21 koridor ruas jaringan: titik fasilitas yang dalam radius koridor dihitung sekali; per zona hanya pasangan dengan KEDUA ujung dalam radius yang dihitung pengalinya
  const nK = koridor.length, aksesMenit = a.waktuAksesMenit[mode];
  const titikFas: Array<Array<TitikKoridor | null>> = koridor.map(k => fasilitas.map(f => { const t = titikKoridor(k, f.lon, f.lat); return t.jarak <= k.radiusKm ? t : null; }));
  const faktorKoridor = (zp: Array<TitikKoridor | null>, k: number): number => {
    let kurang = 0;
    for (let c = 0; c < nK; c++) { const tz = zp[c], tf = titikFas[c][k]; if (tz && tf) kurang += kurangDariKoridor(koridor[c], tz, tf); }
    return Math.max(FAKTOR_WAKTU_MIN, 1 - kurang);
  };
  for (let zi = 0; zi < nZ; zi++) {
    const zona = zones[zi];
    let zk: Array<TitikKoridor | null> | null = null;
    if (nK) { const z = koridor.map(k => { const t = titikKoridor(k, zona.lon, zona.lat); return t.jarak <= k.radiusKm ? t : null; }); if (z.some(Boolean)) zk = z; }
    let faktor = 1;
    for (let i = 0; i < nR; i++) { const r = rute[i]; if (haversineKm(zona.lon, zona.lat, r.lon, r.lat) <= r.radiusKm) faktor = Math.min(faktor, rasio[i]); }
    const pengali = faktor < 1 ? faktor : 1;
    const f: number[] = [], t: number[] = [];
    let tMin = Infinity;
    const baris = matrix?.rows[zi];
    if (baris) {
      const bf = baris.f, bt = baris.t;
      for (let n = 0; n < bf.length; n++) {
        const d = bf[n];
        const k = d >= 0 && d < nDunia ? lokal[d] : -1;
        if (k < 0) continue;
        let m = bt[n] * pengali;
        if (zk) m = terapkanFaktorWaktu(m, faktorKoridor(zk, k), aksesMenit);
        // Hanya fasilitas yang sudah punya kapasitas efektif yang dihitung sebagai "terdekat" (yang belum beroperasi atau ditutup penuh tidak melayani).
        if (m < tMin && fasilitas[k].kapasitas > 0) tMin = m;
        if (m <= t0) { f.push(k); t.push(m); }
      }
    }
    for (let g = 0; g < garisIdx.length; g++) {
      const k = garisIdx[g];
      // acuan: fasilitas yang sudah termuat di baris matriks dilewati. Dengan matriks hanya fasilitas rencana (tak mungkin ada di baris) yang sampai sini;
      // tanpa matriks tidak ada baris. Jadi tidak perlu pemeriksaan `tercakup` lagi.
      const fas = fasilitas[k];
      const garis = waktuTempuhMenit(haversineKm(zona.lon, zona.lat, fas.lon, fas.lat), mode, a);
      // Fasilitas rencana (tanpa baris matriks) diskalakan dengan rasio median jalan/garis-lurus dunia agar sebanding dengan fasilitas yang sudah ada.
      let m = (indeksDunia[k] < 0 ? garis * skalaBaru : garis) * pengali;
      if (zk) m = terapkanFaktorWaktu(m, faktorKoridor(zk, k), aksesMenit);
      if (m < tMin && fas.kapasitas > 0) tMin = m;
      if (m <= t0) { f.push(k); t.push(m); }
    }
    hasil[zi] = { f, t, tMin };
  }
  return hasil;
}

/** Bobot kernel per busur (sama dengan isi `bobotAdjacency` di akses.ts, tanpa closure per baris). */
export function hitungBobotCepat(adj: Adjacency[], tipe: FamilyParam["kernel"]["tipe"], t0: number): number[][] {
  const hasil: number[][] = new Array(adj.length);
  for (let z = 0; z < adj.length; z++) {
    const t = adj[z].t, w: number[] = new Array(t.length);
    for (let n = 0; n < t.length; n++) w[n] = bobotKernel(tipe, t[n], t0);
    hasil[z] = w;
  }
  return hasil;
}

/** F5 dua-langkah: urutan penjumlahan sama persis dengan `duaLangkah` (akses.ts), tetapi dengan lingkaran biasa tanpa forEach/reduce. */
export function duaLangkahCepat(permintaan: number[], kapasitas: number[], adj: Adjacency[], bobot: number[][]): DuaLangkah {
  const J = kapasitas.length, Z = adj.length;
  const penyebut = new Array<number>(J).fill(0);
  for (let z = 0; z < Z; z++) { const f = adj[z].f, w = bobot[z], d = permintaan[z]; for (let n = 0; n < f.length; n++) penyebut[f[n]] += d * w[n]; }
  const R: (number | null)[] = new Array(J), crowd: (number | null)[] = new Array(J);
  for (let k = 0; k < J; k++) {
    const c = kapasitas[k], p = penyebut[k];
    R[k] = p > 0 ? c / p : null;
    crowd[k] = p <= 0 ? null : c > 0 ? p / c : Infinity;
  }
  const A: number[] = new Array(Z);
  for (let z = 0; z < Z; z++) { const f = adj[z].f, w = bobot[z]; let s = 0; for (let n = 0; n < f.length; n++) s = s + (R[f[n]] ?? 0) * w[n]; A[z] = s; }
  // alokasi kebutuhan (Huff): bagian zona z untuk fasilitas j = w_zj·C_j / Σ_k w_zk·C_k
  const muat = new Array<number>(J).fill(0);
  for (let z = 0; z < Z; z++) {
    const f = adj[z].f, w = bobot[z];
    let S = 0; for (let n = 0; n < f.length; n++) S = S + w[n] * kapasitas[f[n]];
    if (S > 0) { const d = permintaan[z]; for (let n = 0; n < f.length; n++) muat[f[n]] += d * w[n] / S; }
  }
  const beban: (number | null)[] = new Array(J);
  for (let k = 0; k < J; k++) beban[k] = kapasitas[k] > 0 && penyebut[k] > 0 ? muat[k] : null;
  return { R, A, penyebut, crowd, beban };
}
