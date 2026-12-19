// Implementasi ACUAN aliran maksimum (Dinic berdaftar-tertaut, rekursif) sebelum optimasi kinerja. Hanya dipakai uji kesetaraan:
// mesin/aliran.ts harus memberi Φ dan aliran per zona yang sama dengan berkas ini (bit demi bit pada instans uji). JANGAN diimpor oleh kode aplikasi.
import type { Adjacency, FasilitasMasuk, RuteAktif } from "./akses.ts";
import type { Assumptions, Mode, World } from "./jenis.ts";
import { haversineKm, waktuTempuhMenit } from "./rumus.ts";

export interface TetanggaAcuan { f: number[] }

/** Banyak lapisan kesediaan menempuh jarak pada F6 (K). Tiap lapisan membawa 1/K kebutuhan zona. */
const LAPISAN_KESEDIAAN = 4;
const EPS_ALIRAN = 1e-9;

// Penyangga yang dipakai ulang antarpanggilan (fungsi ini murni dan tidak reentran) agar tidak membebani pengumpul sampah pada jalur panas.
function besarkan<T extends Float64Array | Int32Array>(buf: T, n: number, baru: (n: number) => T): T { return buf.length >= n ? buf : baru(Math.max(n, 2 * buf.length)); }
let gKe = new Int32Array(0), gNxt = new Int32Array(0), gSisa = new Float64Array(0);

/**
 * F6: warga terlayani sebagai ALIRAN MAKSIMUM dengan kendala kapasitas dan kesediaan menempuh jarak.
 * Bobot kernel w_zj dibaca sebagai bagian warga zona z yang bersedia memakai fasilitas j. Kebutuhan zona dibagi K lapisan sama besar
 * (D_z/K); lapisan k hanya bersedia memakai fasilitas j bila w_zj ≥ θ_k, θ_k = (k − ½)/K (kaidah titik tengah untuk ∫ dθ), yaitu
 * bila tingkat m_zj = ⌊K·w_zj + ½⌋ ≥ k. Fasilitas j menampung paling banyak C_j/τ orang sasaran. Φ = nilai aliran maksimum sumber→lapisan→fasilitas→sink;
 * terlayani_z = aliran yang keluar dari lapisan-lapisan zona z. Menurunkan waktu tempuh hanya menaikkan w, sehingga himpunan pilihan setiap lapisan hanya
 * membesar; nilai aliran maksimum tidak pernah turun (monoton), berbeda dengan Σ D·min(1, A/τ) yang dapat turun ketika kapasitas bergeser ke zona yang sudah jenuh.
 * Graf memakai simpul tingkat A(z,m) berantai (A(z,m) → A(z,m+1), kapasitas tak hingga) sehingga lapisan k yang masuk di A(z,k) dapat mencapai semua fasilitas
 * bertingkat ≥ k dan tiap pasangan zona–fasilitas hanya satu busur.
 * Awal hangat: alokasi proporsional ala Huff (w·sisa kapasitas) beberapa ronde supaya pembagian antarzona wajar; Dinic lalu menyempurnakannya
 * ke nilai aliran maksimum yang tepat (aliran tiap zona tidak pernah berkurang oleh penyempurnaan itu).
 */
export function alirkanKebutuhanAcuan(permintaan: number[], kapOrang: number[], adj: TetanggaAcuan[], bobot: number[][], ronde = 2): { total: number; perZona: Float64Array } {
  const K = LAPISAN_KESEDIAAN, Z = adj.length, J = kapOrang.length, NS = Z * K, simpulFas = 2 + NS, N = 2 + NS + J, S = 0, T = 1;
  // ---- daftar busur zona–fasilitas yang sah (zona berkebutuhan, fasilitas berkapasitas, tingkat ≥ 1)
  let E = 0;
  const mulaiZ = new Int32Array(Z + 1), maksM = new Int8Array(Z);
  for (let z = 0; z < Z; z++) {
    mulaiZ[z] = E;
    if (!(permintaan[z] > 0)) continue;
    const f = adj[z].f, w = bobot[z];
    for (let n = 0; n < f.length; n++) if (kapOrang[f[n]] > 0 && Math.floor(K * w[n] + 0.5) >= 1) E++;
  }
  mulaiZ[Z] = E;
  const eF = new Int32Array(E), eW = new Float64Array(E), eM = new Int8Array(E), eArc = new Int32Array(E), eAlir = new Float64Array(E);
  for (let z = 0; z < Z; z++) {
    let o = mulaiZ[z];
    if (mulaiZ[z + 1] === o) continue;
    const f = adj[z].f, w = bobot[z];
    for (let n = 0; n < f.length; n++) {
      if (!(kapOrang[f[n]] > 0)) continue;
      const m = Math.min(K, Math.floor(K * w[n] + 0.5));
      if (m < 1) continue;
      eF[o] = f[n]; eW[o] = w[n]; eM[o] = m; if (m > maksM[z]) maksM[z] = m; o++;
    }
  }
  // ---- graf
  let ZA = 0, nArc = J; // zona aktif (punya busur) → K sumber + (K−1) rantai + busur fasilitas
  for (let z = 0; z < Z; z++) if (maksM[z] > 0) nArc += 2 * maksM[z] - 1;
  nArc += E;
  gKe = besarkan(gKe, 2 * nArc, n => new Int32Array(n)); gNxt = besarkan(gNxt, 2 * nArc, n => new Int32Array(n)); gSisa = besarkan(gSisa, 2 * nArc, n => new Float64Array(n));
  const ke = gKe, nxt = gNxt, sisaKap = gSisa, kepala = new Int32Array(N).fill(-1);
  let c = 0;
  const tambah = (u: number, v: number, kap: number) => { ke[c] = v; sisaKap[c] = kap; nxt[c] = kepala[u]; kepala[u] = c++; ke[c] = u; sisaKap[c] = 0; nxt[c] = kepala[v]; kepala[v] = c++; };
  const arcSumber = new Int32Array(NS).fill(-1), arcRantai = new Int32Array(NS).fill(-1);
  for (let z = 0; z < Z; z++) {
    const mm = maksM[z]; if (mm === 0) continue; ZA++;
    for (let k = 1; k <= mm; k++) { arcSumber[z * K + k - 1] = c; tambah(S, 2 + z * K + k - 1, permintaan[z] / K); }
    for (let k = 1; k < mm; k++) { arcRantai[z * K + k - 1] = c; tambah(2 + z * K + k - 1, 2 + z * K + k, Infinity); }
    for (let o = mulaiZ[z]; o < mulaiZ[z + 1]; o++) { eArc[o] = c; tambah(2 + z * K + eM[o] - 1, simpulFas + eF[o], Infinity); }
  }
  const arcSink = new Int32Array(J).fill(-1);
  for (let j = 0; j < J; j++) if (kapOrang[j] > 0) { arcSink[j] = c; tambah(simpulFas + j, T, kapOrang[j]); }

  // ---- awal hangat: tiap lapisan membagi sisa kebutuhannya menurut w·(sisa kapasitas) di antara fasilitas bertingkat ≥ k;
  //      fasilitas yang kelebihan beban menerima secara proporsional (rasio q_j).
  const sisa = Float64Array.from(kapOrang), rem = new Float64Array(NS), rr = new Float64Array(NS);
  const alirSumber = new Float64Array(NS), alirRantai = new Float64Array(NS), alirSink = new Float64Array(J), muat = new Float64Array(J), q = new Float64Array(J);
  for (let z = 0; z < Z; z++) for (let k = 0; k < maksM[z]; k++) rem[z * K + k] = permintaan[z] / K;
  const sumM = new Float64Array(K + 2), Rcum = new Float64Array(K + 2), tot = new Float64Array(K + 2), G = new Float64Array(K + 2);
  const RC = new Float64Array(Z * (K + 1)); // Rcum per zona, dipakai ulang pada langkah kedua
  for (let ro = 0; ro < ronde; ro++) {
    muat.fill(0);
    for (let z = 0; z < Z; z++) {
      const mm = maksM[z]; if (mm === 0) continue;
      sumM.fill(0);
      for (let o = mulaiZ[z]; o < mulaiZ[z + 1]; o++) sumM[eM[o]] += eW[o] * sisa[eF[o]];
      let t = 0; for (let m = mm; m >= 1; m--) { t += sumM[m]; tot[m] = t; }
      let rc = 0;
      for (let k = 1; k <= mm; k++) { const r = tot[k] > EPS_ALIRAN && rem[z * K + k - 1] > EPS_ALIRAN ? rem[z * K + k - 1] / tot[k] : 0; rr[z * K + k - 1] = r; rc += r; RC[z * (K + 1) + k] = rc; }
      for (let o = mulaiZ[z]; o < mulaiZ[z + 1]; o++) muat[eF[o]] += eW[o] * sisa[eF[o]] * RC[z * (K + 1) + eM[o]];
    }
    for (let j = 0; j < J; j++) q[j] = muat[j] > sisa[j] ? sisa[j] / muat[j] : 1;
    for (let z = 0; z < Z; z++) {
      const mm = maksM[z]; if (mm === 0) continue;
      sumM.fill(0);
      for (let o = mulaiZ[z]; o < mulaiZ[z + 1]; o++) sumM[eM[o]] += eW[o] * sisa[eF[o]] * q[eF[o]];
      let g = 0; G[mm + 1] = 0; for (let m = mm; m >= 1; m--) { g += sumM[m]; G[m] = g; }
      for (let k = 1; k <= mm; k++) {
        const d = rr[z * K + k - 1] * G[k];
        rem[z * K + k - 1] -= d; alirSumber[z * K + k - 1] += d;
        if (k < mm) alirRantai[z * K + k - 1] += RC[z * (K + 1) + k] * G[k + 1];
      }
      for (let o = mulaiZ[z]; o < mulaiZ[z + 1]; o++) { const a = eW[o] * sisa[eF[o]] * q[eF[o]] * RC[z * (K + 1) + eM[o]]; eAlir[o] += a; alirSink[eF[o]] += a; }
    }
    for (let j = 0; j < J; j++) sisa[j] = Math.max(0, kapOrang[j] - alirSink[j]);
  }
  void tot; void Rcum;
  // pasang aliran awal pada sisa kapasitas
  const pasang = (arc: number, f: number) => { if (f > 0) { sisaKap[arc] -= f; sisaKap[arc + 1] += f; } };
  for (let s = 0; s < NS; s++) { if (arcSumber[s] >= 0) pasang(arcSumber[s], alirSumber[s]); if (arcRantai[s] >= 0) pasang(arcRantai[s], alirRantai[s]); }
  for (let o = 0; o < E; o++) pasang(eArc[o], eAlir[o]);
  for (let j = 0; j < J; j++) if (arcSink[j] >= 0) pasang(arcSink[j], alirSink[j]);

  // ---- Dinic: penyempurnaan ke aliran maksimum
  const tingkat = new Int32Array(N), arus = new Int32Array(N), antre = new Int32Array(N);
  const bfs = () => {
    tingkat.fill(-1); tingkat[S] = 0; let h = 0, t = 0; antre[t++] = S;
    while (h < t) {
      const u = antre[h++];
      if (tingkat[T] >= 0 && tingkat[u] >= tingkat[T]) break;
      for (let e = kepala[u]; e >= 0; e = nxt[e]) if (sisaKap[e] > EPS_ALIRAN && tingkat[ke[e]] < 0) { tingkat[ke[e]] = tingkat[u] + 1; antre[t++] = ke[e]; }
    }
    return tingkat[T] >= 0;
  };
  const dfs = (u: number, batas: number): number => {
    if (u === T) return batas;
    let dorong = 0;
    while (arus[u] >= 0) {
      const e = arus[u], v = ke[e];
      if (sisaKap[e] > EPS_ALIRAN && tingkat[v] === tingkat[u] + 1) {
        const d = dfs(v, Math.min(batas - dorong, sisaKap[e]));
        if (d > 0) { sisaKap[e] -= d; sisaKap[e ^ 1] += d; dorong += d; if (batas - dorong <= EPS_ALIRAN) return dorong; }
      }
      arus[u] = nxt[e];
    }
    return dorong;
  };
  while (bfs()) { for (let i = 0; i < N; i++) arus[i] = kepala[i]; dfs(S, Infinity); }
  const perZona = new Float64Array(Z); let total = 0;
  for (let s = 0; s < NS; s++) if (arcSumber[s] >= 0) { const f = sisaKap[arcSumber[s] + 1]; perZona[(s / K) | 0] += f; total += f; }
  void ZA;
  return { total, perZona };
}


/** Acuan `bangunAdjacency` (akses.ts) sebelum optimasi: Map dan Set per zona. Pembanding bagi aliran-adjacency.ts pada uji kesetaraan. */
export function bangunAdjacencyAcuan(world: World, fasilitas: FasilitasMasuk[], indeksDunia: number[], mode: Mode, t0: number,
  a: Pick<Assumptions, "kelokan" | "kecepatanKmJam" | "waktuAksesMenit">, rute: RuteAktif[] = [], skalaBaru = 1): Adjacency[] {
  const matrix = world.waktu?.[mode];
  const lokal = new Map<number, number>();
  indeksDunia.forEach((d, k) => { if (d >= 0) lokal.set(d, k); });
  return world.zones.map((zona, zi) => {
    const faktor = rute.reduce((m, r) => haversineKm(zona.lon, zona.lat, r.lon, r.lat) <= r.radiusKm ? Math.min(m, r.kelokanBaru / a.kelokan) : m, 1);
    const f: number[] = [], t: number[] = [];
    let tMin = Infinity;
    const lihat = (k: number, menit: number) => {
      const m = menit * (faktor < 1 ? faktor : 1);
      if (m < tMin && fasilitas[k].kapasitas > 0) tMin = m;
      if (m <= t0) { f.push(k); t.push(m); }
    };
    const baris = matrix?.rows[zi];
    const tercakup = new Set<number>();
    if (baris) baris.f.forEach((d, n) => { const k = lokal.get(d); if (k !== undefined) { tercakup.add(k); lihat(k, baris.t[n]); } });
    fasilitas.forEach((fas, k) => {
      if (tercakup.has(k)) return;
      if (matrix && indeksDunia[k] >= 0) return;
      const garis = waktuTempuhMenit(haversineKm(zona.lon, zona.lat, fas.lon, fas.lat), mode, a);
      lihat(k, indeksDunia[k] < 0 ? garis * skalaBaru : garis);
    });
    return { f, t, tMin };
  });
}
