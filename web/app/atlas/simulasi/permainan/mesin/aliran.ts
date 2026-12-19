// F6: warga terlayani (Φ) sebagai ALIRAN MAKSIMUM. Mesin murni, tanpa efek samping; dioptimalkan untuk jalur panas (satu "tick" < 250 ms).
//
// Hasilnya HARUS sama dengan implementasi acuan (aliran-acuan.ts, Dinic berdaftar-tertaut rekursif): bukan hanya nilai Φ (nilai aliran maksimum
// itu tunggal), tetapi juga pembagian aliran per zona, yang bergantung pada awal hangat dan urutan busur. Karena itu optimasi di sini tidak
// mengubah urutan operasi numerik apa pun: hanya struktur data dan alokasi.
//   - graf disimpan CSR (busur satu simpul berurutan di memori; urutan sama dengan daftar-tertaut kepala-di-depan lama),
//   - semua larik bertipe dan dipakai ulang antarpanggilan (tanpa alokasi pada jalur panas),
//   - BFS berhenti begitu sink ditemukan; DFS iteratif (tanpa rekursi) dengan penunjuk busur-aktif,
//   - topologi graf (yang tidak bergantung pada nilai kapasitas) di-cache per (adjacency, bobot) sehingga beberapa tahun / kapasitas
//     pada adjacency yang sama hanya mengisi ulang kapasitas.
/** Banyak lapisan kesediaan menempuh jarak pada F6 (K). Tiap lapisan membawa 1/K kebutuhan zona. */
export const LAPISAN_KESEDIAAN = 4;
export const EPS_ALIRAN = 1e-9;

/** Bagian adjacency yang dibutuhkan graf aliran: indeks fasilitas lokal tiap zona (urutan menentukan urutan busur, jadi hasil bit-identik). */
export interface TetanggaAliran { f: number[] }
export interface HasilAliran { total: number; perZona: Float64Array }

// ---- penyangga kerja (fungsi ini sinkron dan tidak reentran) -----------------------------------------------------------------------
const tumbuh32 = (b: Int32Array<ArrayBuffer>, n: number): Int32Array<ArrayBuffer> => (b.length >= n ? b : new Int32Array(Math.max(n, 2 * b.length)));
const tumbuh64 = (b: Float64Array<ArrayBuffer>, n: number): Float64Array<ArrayBuffer> => (b.length >= n ? b : new Float64Array(Math.max(n, 2 * b.length)));

/** Topologi graf untuk satu (adjacency, bobot, pola kebutuhan>0, pola kapasitas>0): tak bergantung pada nilai kapasitas. */
interface Topologi {
  Z: number; J: number; E: number; N: number; nArcU: number;
  /** pola yang dipakai membangun (untuk memeriksa kecocokan cache) */ polaD: Uint8Array; polaC: Uint8Array;
  mulaiZ: Int32Array; maksM: Int8Array; eF: Int32Array; eW: Float64Array; eM: Int8Array;
  /** CSR: mulai[u]..mulai[u+1] adalah busur keluar simpul u (urutan sama dengan daftar-tertaut kepala-di-depan lama) */
  mulai: Int32Array; ke: Int32Array; balik: Int32Array;
  /** kapasitas awal yang tak bergantung nilai: Infinity untuk rantai dan zona→fasilitas, 0 untuk lainnya (sumber dan sink diisi per panggilan) */ kapTetap: Float64Array;
  /** posisi CSR busur maju sumber→lapisan (indeks z*K+k−1) dan fasilitas→sink (indeks j); −1 bila tidak ada */ pSumber: Int32Array; pSink: Int32Array;
  /** posisi CSR busur BALIK: sumber→lapisan, rantai, zona→fasilitas (indeks edge), fasilitas→sink; kapasitas busur balik = aliran pada busur itu */
  rSumber: Int32Array; rRantai: Int32Array; rEdge: Int32Array; rSink: Int32Array;
  byte: number;
}

const K = LAPISAN_KESEDIAAN, S = 0, T = 1;

function bangunTopologi(permintaan: ArrayLike<number>, kapOrang: ArrayLike<number>, adj: TetanggaAliran[], bobot: number[][]): Topologi {
  const Z = adj.length, J = kapOrang.length, NS = Z * K, simpulFas = 2 + NS, N = 2 + NS + J;
  const polaD = new Uint8Array(Z), polaC = new Uint8Array(J);
  for (let z = 0; z < Z; z++) polaD[z] = permintaan[z] > 0 ? 1 : 0;
  for (let j = 0; j < J; j++) polaC[j] = kapOrang[j] > 0 ? 1 : 0;
  let batas = 0;
  for (let z = 0; z < Z; z++) if (polaD[z]) batas += adj[z].f.length;
  const mulaiZ = new Int32Array(Z + 1), maksM = new Int8Array(Z);
  const eF = new Int32Array(batas), eW = new Float64Array(batas), eM = new Int8Array(batas);
  const mulai = new Int32Array(N + 1); // sementara: derajat simpul pada indeks u+1
  let E = 0;
  for (let z = 0; z < Z; z++) {
    mulaiZ[z] = E;
    if (!polaD[z]) continue;
    const f = adj[z].f, w = bobot[z], zk = 2 + z * K;
    let mm = 0;
    for (let n = 0; n < f.length; n++) {
      if (!polaC[f[n]]) continue;
      let m = Math.floor(K * w[n] + 0.5);
      if (!(m >= 1)) continue;
      if (m > K) m = K;
      eF[E] = f[n]; eW[E] = w[n]; eM[E] = m; if (m > mm) mm = m; E++;
      mulai[zk + m]++; mulai[simpulFas + f[n] + 1]++; // derajat busur zona→fasilitas: simpul lapisan (indeks zk+m−1, +1) dan simpul fasilitas
    }
    maksM[z] = mm;
  }
  mulaiZ[Z] = E;
  // derajat busur sumber, rantai, dan sink (tiap busur takberarah menambah satu busur keluar pada kedua ujungnya)
  let nU = E;
  for (let z = 0; z < Z; z++) {
    const mm = maksM[z]; if (mm === 0) continue;
    const zk = 2 + z * K;
    mulai[S + 1] += mm; nU += mm;
    for (let k = 1; k <= mm; k++) mulai[zk + k]++; // balik busur sumber
    for (let k = 1; k < mm; k++) { mulai[zk + k]++; mulai[zk + k + 1]++; } nU += mm - 1;
  }
  for (let j = 0; j < J; j++) if (polaC[j]) { mulai[simpulFas + j + 1]++; mulai[T + 1]++; nU++; }
  for (let u = 0; u < N; u++) mulai[u + 1] += mulai[u];
  const isi = new Int32Array(N);
  for (let u = 0; u < N; u++) isi[u] = mulai[u + 1];

  // isi busur dalam urutan kronologis acuan; busur terbaru menempati posisi terdepan pada daftar simpulnya
  const ke = new Int32Array(2 * nU), balik = new Int32Array(2 * nU), kapTetap = new Float64Array(2 * nU);
  const pSumber = new Int32Array(NS).fill(-1), rSumber = new Int32Array(NS).fill(-1), rRantai = new Int32Array(NS).fill(-1);
  const rEdge = new Int32Array(E), pSink = new Int32Array(J).fill(-1), rSink = new Int32Array(J).fill(-1);
  for (let z = 0; z < Z; z++) {
    const mm = maksM[z]; if (mm === 0) continue;
    const zk = 2 + z * K;
    for (let k = 1; k <= mm; k++) {
      const v = zk + k - 1, pf = --isi[S], pr = --isi[v];
      ke[pf] = v; ke[pr] = S; balik[pf] = pr; balik[pr] = pf; pSumber[z * K + k - 1] = pf; rSumber[z * K + k - 1] = pr;
    }
    for (let k = 1; k < mm; k++) {
      const u = zk + k - 1, v = zk + k, pf = --isi[u], pr = --isi[v];
      ke[pf] = v; ke[pr] = u; balik[pf] = pr; balik[pr] = pf; kapTetap[pf] = Infinity; rRantai[z * K + k - 1] = pr;
    }
    for (let o = mulaiZ[z]; o < mulaiZ[z + 1]; o++) {
      const u = zk + eM[o] - 1, v = simpulFas + eF[o], pf = --isi[u], pr = --isi[v];
      ke[pf] = v; ke[pr] = u; balik[pf] = pr; balik[pr] = pf; kapTetap[pf] = Infinity; rEdge[o] = pr;
    }
  }
  for (let j = 0; j < J; j++) if (polaC[j]) {
    const u = simpulFas + j, pf = --isi[u], pr = --isi[T];
    ke[pf] = T; ke[pr] = u; balik[pf] = pr; balik[pr] = pf; pSink[j] = pf; rSink[j] = pr;
  }
  const byte = 5 * 4 * Z + 13 * E + 16 * nU + 8 * nU + 4 * (N + 1) + 4 * (NS * 3 + E + 2 * J) + Z + J;
  return { Z, J, E, N, nArcU: nU, polaD, polaC, mulaiZ, maksM, eF, eW, eM, mulai, ke, balik, kapTetap, pSumber, pSink, rSumber, rRantai, rEdge, rSink, byte };
}

// cache topologi: kunci adjacency (WeakMap, dilepas bersama adjacency) + bobot + pola; dibatasi total ~48 MB agar memori tak membengkak.
const BATAS_BYTE_CACHE = 48e6;
interface Masuk { topo: Topologi; bobot: number[][] }
const cacheTopo = new WeakMap<object, Masuk[]>();
const urutan: { ref: WeakRef<object>; topo: Topologi }[] = []; // FIFO untuk pembatasan memori (rujukan lemah: tidak menahan adjacency di memori)
let byteCache = 0;

function cocok(t: Topologi, permintaan: ArrayLike<number>, kapOrang: ArrayLike<number>): boolean {
  const { polaD, polaC } = t;
  for (let z = 0; z < t.Z; z++) if ((permintaan[z] > 0 ? 1 : 0) !== polaD[z]) return false;
  for (let j = 0; j < t.J; j++) if ((kapOrang[j] > 0 ? 1 : 0) !== polaC[j]) return false;
  return true;
}

function ambilTopologi(permintaan: ArrayLike<number>, kapOrang: ArrayLike<number>, adj: TetanggaAliran[], bobot: number[][]): Topologi {
  let daftar = cacheTopo.get(adj);
  if (daftar) for (const m of daftar) if (m.bobot === bobot && m.topo.Z === adj.length && m.topo.J === kapOrang.length && cocok(m.topo, permintaan, kapOrang)) return m.topo;
  const topo = bangunTopologi(permintaan, kapOrang, adj, bobot);
  if (!daftar) { daftar = []; cacheTopo.set(adj, daftar); }
  if (daftar.length >= 4) daftar.shift(); // byte-nya tetap dihitung sampai keluar dari FIFO (pembukuan sederhana)
  daftar.push({ topo, bobot });
  urutan.push({ ref: new WeakRef(adj), topo }); byteCache += topo.byte;
  while (byteCache > BATAS_BYTE_CACHE && urutan.length > 1) {
    const lama = urutan.shift()!, a = lama.ref.deref(), dl = a ? cacheTopo.get(a) : undefined;
    if (dl) { const i = dl.findIndex(m => m.topo === lama.topo); if (i >= 0) dl.splice(i, 1); }
    byteCache -= lama.topo.byte;
  }
  return topo;
}

// penyangga kapasitas dan keadaan Dinic (dipakai ulang)
let bKap = new Float64Array(0);
let bTingkat = new Int32Array(0), bAntre = new Int32Array(0), bPtr = new Int32Array(0), bFu = new Int32Array(0);
let bFb = new Float64Array(0), bFd = new Float64Array(0);
const bSumM = new Float64Array(K + 2), bTot = new Float64Array(K + 2), bG = new Float64Array(K + 2);
let bSisa = new Float64Array(0), bRem = new Float64Array(0), bRr = new Float64Array(0), bAlirSumber = new Float64Array(0), bAlirRantai = new Float64Array(0);
let bAlirSink = new Float64Array(0), bMuat = new Float64Array(0), bQ = new Float64Array(0), bRC = new Float64Array(0), bEAlir = new Float64Array(0);

/** BFS tingkat dari sumber; berhenti begitu sink ditemukan (simpul pada tingkat sink selain sink tak berguna dan tak diberi tingkat). */
function bfs(N: number, mulai: Int32Array, ke: Int32Array, kap: Float64Array, tingkat: Int32Array, antre: Int32Array): boolean {
  tingkat.fill(-1, 0, N); tingkat[S] = 0;
  let h = 0, t = 0; antre[t++] = S;
  while (h < t) {
    const u = antre[h++], lu = tingkat[u] + 1, akhir = mulai[u + 1];
    for (let p = mulai[u]; p < akhir; p++) {
      if (kap[p] > EPS_ALIRAN) {
        const v = ke[p];
        if (tingkat[v] < 0) { tingkat[v] = lu; if (v === T) return true; antre[t++] = v; }
      }
    }
  }
  return false;
}

/**
 * Aliran penghalang (DFS iteratif dengan busur aktif) pada graf berlapis. Urutan penjelajahan dan aritmetika sama persis dengan DFS rekursif acuan:
 * `fb[d]` = batas yang masih boleh didorong lewat bingkai d, `fd[d]` = yang sudah didorong, `ptr[u]` = busur aktif simpul u.
 */
function blokir(mulai: Int32Array, ke: Int32Array, balik: Int32Array, kap: Float64Array, tingkat: Int32Array, ptr: Int32Array, fu: Int32Array, fb: Float64Array, fd: Float64Array): void {
  let d = 0; fu[0] = S; fb[0] = Infinity; fd[0] = 0;
  outer: for (;;) {
    const u = fu[d], akhir = mulai[u + 1], lv = tingkat[u] + 1;
    let p = ptr[u];
    for (; p < akhir; p++) {
      const c = kap[p];
      if (c > EPS_ALIRAN) {
        const v = ke[p];
        if (tingkat[v] === lv) {
          const b = Math.min(fb[d] - fd[d], c);
          if (v === T) {
            kap[p] = c - b; kap[balik[p]] += b; fd[d] += b;
            if (fb[d] - fd[d] <= EPS_ALIRAN) { ptr[u] = p; break; }
            p--; continue; // busur yang sama dicoba lagi (seperti acuan: tanpa maju)
          }
          ptr[u] = p; d++; fu[d] = v; fb[d] = b; fd[d] = 0;
          continue outer;
        }
      }
    }
    if (p >= akhir) ptr[u] = akhir; // simpul habis
    // bingkai d selesai dengan nilai fd[d]: kembalikan ke induk
    let ret = fd[d];
    for (;;) {
      if (d === 0) return;
      d--;
      const pu = fu[d], pp = ptr[pu];
      if (ret > 0) {
        kap[pp] -= ret; kap[balik[pp]] += ret; fd[d] += ret;
        if (fb[d] - fd[d] <= EPS_ALIRAN) { ret = fd[d]; continue; }
        continue outer;
      }
      ptr[pu] = pp + 1;
      continue outer;
    }
  }
}

// Awal hangat dipecah menjadi fungsi kecil bertipe tetap: tiap fungsi cepat naik tingkat (JIT) pada panggilan pertama-pertama, sehingga hitungan dingin lebih singkat.

/** Ronde awal hangat, langkah 1: tiap zona membagi sisa kebutuhan tiap lapisan menurut w·sisa kapasitas; mengisi rr, RC, dan muat (beban yang diminta tiap fasilitas). */
function hitungMuat(Z: number, J: number, maksM: Int8Array, mulaiZ: Int32Array, eF: Int32Array, eW: Float64Array, eM: Int8Array,
  sisa: Float64Array, rem: Float64Array, rr: Float64Array, RC: Float64Array, muat: Float64Array, sumM: Float64Array, tot: Float64Array): void {
  muat.fill(0, 0, J);
  for (let z = 0; z < Z; z++) {
    const mm = maksM[z]; if (mm === 0) continue;
    const o0 = mulaiZ[z], o1 = mulaiZ[z + 1], zk = z * K, zr = z * (K + 1);
    sumM.fill(0);
    for (let o = o0; o < o1; o++) sumM[eM[o]] += eW[o] * sisa[eF[o]];
    let t = 0; for (let m = mm; m >= 1; m--) { t += sumM[m]; tot[m] = t; }
    let rc = 0;
    for (let k = 1; k <= mm; k++) { const r = tot[k] > EPS_ALIRAN && rem[zk + k - 1] > EPS_ALIRAN ? rem[zk + k - 1] / tot[k] : 0; rr[zk + k - 1] = r; rc += r; RC[zr + k] = rc; }
    for (let o = o0; o < o1; o++) muat[eF[o]] += eW[o] * sisa[eF[o]] * RC[zr + eM[o]];
  }
}

/** Ronde awal hangat, langkah 2: fasilitas yang kelebihan beban menerima secara proporsional (q_j); mencatat aliran sumber, rantai, busur, dan sink. */
function terapkanRonde(Z: number, J: number, maksM: Int8Array, mulaiZ: Int32Array, eF: Int32Array, eW: Float64Array, eM: Int8Array, kapOrang: ArrayLike<number>,
  sisa: Float64Array, muat: Float64Array, q: Float64Array, rem: Float64Array, rr: Float64Array, RC: Float64Array, alirSumber: Float64Array, alirRantai: Float64Array,
  eAlir: Float64Array, alirSink: Float64Array, sumM: Float64Array, G: Float64Array): void {
  for (let j = 0; j < J; j++) q[j] = muat[j] > sisa[j] ? sisa[j] / muat[j] : 1;
  for (let z = 0; z < Z; z++) {
    const mm = maksM[z]; if (mm === 0) continue;
    const o0 = mulaiZ[z], o1 = mulaiZ[z + 1], zk = z * K, zr = z * (K + 1);
    sumM.fill(0);
    for (let o = o0; o < o1; o++) sumM[eM[o]] += eW[o] * sisa[eF[o]] * q[eF[o]];
    let g = 0; G[mm + 1] = 0; for (let m = mm; m >= 1; m--) { g += sumM[m]; G[m] = g; }
    for (let k = 1; k <= mm; k++) {
      const d = rr[zk + k - 1] * G[k];
      rem[zk + k - 1] -= d; alirSumber[zk + k - 1] += d;
      if (k < mm) alirRantai[zk + k - 1] += RC[zr + k] * G[k + 1];
    }
    for (let o = o0; o < o1; o++) { const a = eW[o] * sisa[eF[o]] * q[eF[o]] * RC[zr + eM[o]]; eAlir[o] += a; alirSink[eF[o]] += a; }
  }
  for (let j = 0; j < J; j++) sisa[j] = Math.max(0, kapOrang[j] - alirSink[j]);
}

/** Memasang aliran awal pada sisa kapasitas (busur rantai dan zona→fasilitas berkapasitas tak hingga: hanya kapasitas busur balik yang berubah). */
function pasangAwal(t: Topologi, kap: Float64Array, alirSumber: Float64Array, alirRantai: Float64Array, eAlir: Float64Array, alirSink: Float64Array): void {
  const { J, E, pSumber, pSink, rSumber, rRantai, rEdge, rSink } = t, NS = t.Z * K;
  for (let s = 0; s < NS; s++) {
    let f = alirSumber[s]; if (f > 0) { kap[pSumber[s]] -= f; kap[rSumber[s]] += f; }
    f = alirRantai[s]; if (f > 0) kap[rRantai[s]] += f;
  }
  for (let o = 0; o < E; o++) { const f = eAlir[o]; if (f > 0) kap[rEdge[o]] += f; }
  for (let j = 0; j < J; j++) { const p = pSink[j]; if (p >= 0) { const f = alirSink[j]; if (f > 0) { kap[p] -= f; kap[rSink[j]] += f; } } }
}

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
export function alirkanKebutuhan(permintaan: number[], kapOrang: number[], adj: TetanggaAliran[], bobot: number[][], ronde = 2): HasilAliran {
  const topo = ambilTopologi(permintaan, kapOrang, adj, bobot);
  const { Z, J, E, N, mulaiZ, maksM, eF, eW, eM, mulai, ke, balik, pSumber, pSink, rSumber } = topo;
  const NS = Z * K, nArc2 = 2 * topo.nArcU;

  // ---- kapasitas awal
  bKap = tumbuh64(bKap, nArc2); const kap = bKap;
  kap.set(topo.kapTetap.subarray(0, nArc2));
  for (let z = 0; z < Z; z++) { const mm = maksM[z]; if (mm === 0) continue; const dk = permintaan[z] / K; for (let k = 0; k < mm; k++) kap[pSumber[z * K + k]] = dk; }
  for (let j = 0; j < J; j++) if (pSink[j] >= 0) kap[pSink[j]] = kapOrang[j];

  // ---- awal hangat: tiap lapisan membagi sisa kebutuhannya menurut w·(sisa kapasitas) di antara fasilitas bertingkat ≥ k;
  //      fasilitas yang kelebihan beban menerima secara proporsional (rasio q_j).
  bSisa = tumbuh64(bSisa, J); bMuat = tumbuh64(bMuat, J); bQ = tumbuh64(bQ, J); bAlirSink = tumbuh64(bAlirSink, J);
  bRem = tumbuh64(bRem, NS); bRr = tumbuh64(bRr, NS); bAlirSumber = tumbuh64(bAlirSumber, NS); bAlirRantai = tumbuh64(bAlirRantai, NS);
  bRC = tumbuh64(bRC, Z * (K + 1)); bEAlir = tumbuh64(bEAlir, E);
  const sisa = bSisa, muat = bMuat, q = bQ, alirSink = bAlirSink, rem = bRem, rr = bRr, alirSumber = bAlirSumber, alirRantai = bAlirRantai, RC = bRC, eAlir = bEAlir;
  for (let j = 0; j < J; j++) { sisa[j] = kapOrang[j]; alirSink[j] = 0; }
  rem.fill(0, 0, NS); rr.fill(0, 0, NS); alirSumber.fill(0, 0, NS); alirRantai.fill(0, 0, NS); eAlir.fill(0, 0, E);
  for (let z = 0; z < Z; z++) { const mm = maksM[z], dk = permintaan[z] / K; for (let k = 0; k < mm; k++) rem[z * K + k] = dk; }
  for (let ro = 0; ro < ronde; ro++) {
    hitungMuat(Z, J, maksM, mulaiZ, eF, eW, eM, sisa, rem, rr, RC, muat, bSumM, bTot);
    terapkanRonde(Z, J, maksM, mulaiZ, eF, eW, eM, kapOrang, sisa, muat, q, rem, rr, RC, alirSumber, alirRantai, eAlir, alirSink, bSumM, bG);
  }
  pasangAwal(topo, kap, alirSumber, alirRantai, eAlir, alirSink);

  // ---- Dinic: penyempurnaan ke aliran maksimum
  bTingkat = tumbuh32(bTingkat, N); bAntre = tumbuh32(bAntre, N); bPtr = tumbuh32(bPtr, N); bFu = tumbuh32(bFu, N + 2);
  bFb = tumbuh64(bFb, N + 2); bFd = tumbuh64(bFd, N + 2);
  const tingkat = bTingkat, antre = bAntre, ptr = bPtr;
  while (bfs(N, mulai, ke, kap, tingkat, antre)) {
    for (let i = 0; i < N; i++) ptr[i] = mulai[i];
    blokir(mulai, ke, balik, kap, tingkat, ptr, bFu, bFb, bFd);
  }
  const perZona = new Float64Array(Z); let total = 0;
  for (let s = 0; s < NS; s++) { const p = pSumber[s]; if (p >= 0) { const f = kap[rSumber[s]]; perZona[(s / K) | 0] += f; total += f; } }
  return { total, perZona };
}
