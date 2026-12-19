// F5–F8: aksesibilitas dua langkah, cakupan, kesenjangan, penyebab. Fungsi murni, tanpa efek samping.
import type { Assumptions, Cause, DekomposisiAliran, Family, FamilyParam, FamilyYear, Mode, World, ZoneFamilyResult } from "./jenis.ts";
import { IRISAN_JAM_MINIMAL, JAM_KEBUTUHAN, dkJam, dkMenit, dkOrang, dkPersen, dkRasio, haversineKm, bobotKernel, irisanJam, waktuTempuhMenit } from "./rumus.ts";

/** Tetangga per zona: indeks fasilitas lokal dan menit (hanya t ≤ t0), serta waktu ke fasilitas terdekat (Infinity bila tak ada). */
export interface Adjacency { f: number[]; t: number[]; tMin: number }

export interface FasilitasMasuk { id: string; lon: number; lat: number; kapasitas: number; jam?: [number, number] }

export interface RuteAktif { lon: number; lat: number; radiusKm: number; kelokanBaru: number }

/** Bangun tetangga dari matriks jalan (bila ada) atau garis lurus × kelokan. `indeksDunia[k]` = indeks fasilitas k pada World.facilities, atau -1 untuk fasilitas rencana. */
import { bangunAdjacencyCepat, duaLangkahCepat } from "./aliran-adjacency.ts";
export const bangunAdjacency = bangunAdjacencyCepat;

export interface DuaLangkah {
  R: (number | null)[]; A: number[]; penyebut: number[]; crowd: (number | null)[];
  /** F8 (beban teralokasi, satuan: orang sasaran per satuan kapasitas, belum dikali τ): tiap zona membagi kebutuhannya kepada fasilitas terjangkau menurut w·C, jadi Σ_j C_j·beban_j = Σ D (kebutuhan tidak terhitung ganda). null bila fasilitas tak melayani siapa pun atau kapasitas 0. */
  beban: (number | null)[];
}

/** F5: R_j = C_j / Σ_z D_z w_zj; A_z = Σ_j R_j w_zj. R_j = null bila penyebut 0 (di luar daerah tangkapan). */
const bobotCache = new WeakMap<Adjacency[], Map<string, number[][]>>();
/** Bobot kernel per busur adjacency. Adjacency dipakai ulang antartahun (cache mesin), jadi bobotnya dihitung sekali per (tipe, t0). Hasil tidak boleh diubah pemanggil. */
export const bobotAdjacency = (adj: Adjacency[], tipe: FamilyParam["kernel"]["tipe"], t0: number): number[][] => {
  let m = bobotCache.get(adj); if (!m) { m = new Map(); bobotCache.set(adj, m); }
  const k = `${tipe}|${t0}`; let b = m.get(k);
  if (!b) { b = adj.map(row => row.t.map(t => bobotKernel(tipe, t, t0))); m.set(k, b); }
  return b;
};

export function duaLangkah(permintaan: number[], kapasitas: number[], adj: Adjacency[], tipe: FamilyParam["kernel"]["tipe"], t0: number, bobotPraHitung?: number[][]): DuaLangkah {
  const penyebut = new Array<number>(kapasitas.length).fill(0);
  const bobot: number[][] = bobotPraHitung ?? bobotAdjacency(adj, tipe, t0);
  adj.forEach((row, z) => row.f.forEach((k, n) => { penyebut[k] += permintaan[z] * bobot[z][n]; }));
  const R = kapasitas.map((c, k) => (penyebut[k] > 0 ? c / penyebut[k] : null));
  const A = adj.map((row, z) => row.f.reduce((s, k, n) => s + (R[k] ?? 0) * bobot[z][n], 0));
  const crowd = kapasitas.map((c, k) => (penyebut[k] <= 0 ? null : c > 0 ? penyebut[k] / c : Infinity));
  // alokasi kebutuhan (Huff): bagian zona z untuk fasilitas j = w_zj·C_j / Σ_k w_zk·C_k. `crowd` di atas menghitung kebutuhan zona yang sama utuh di SETIAP fasilitas
  // terjangkau (dipertahankan sebagai fitur model dan aturan ahli benchmark), sehingga bukan ukuran keterisian.
  const muat = new Array<number>(kapasitas.length).fill(0);
  adj.forEach((row, z) => {
    const S = row.f.reduce((s, k, n) => s + bobot[z][n] * kapasitas[k], 0);
    if (S > 0) row.f.forEach((k, n) => { muat[k] += permintaan[z] * bobot[z][n] / S; });
  });
  const beban = kapasitas.map((c, k) => (c > 0 && penyebut[k] > 0 ? muat[k] : null));
  return { R, A, penyebut, crowd, beban };
}

import { alirkanKebutuhan, LAPISAN_KESEDIAAN } from "./aliran.ts";
export { alirkanKebutuhan, LAPISAN_KESEDIAAN };

export interface MasukanKeluarga {
  world: World; family: Family; p: FamilyParam;
  /** D_z untuk tiap zona (sudah memuat pertumbuhan dan bagian sasaran). */
  permintaan: number[];
  /** Penduduk total per zona (pembobot waktu tempuh rata-rata). */
  penduduk: number[];
  fasilitas: FasilitasMasuk[];
  adj: Adjacency[];
}

const idDuniaCache = new WeakMap<World, Set<string>>();
const idFasilitasDunia = (w: World): Set<string> => { let s = idDuniaCache.get(w); if (!s) { s = new Set(w.facilities.map(f => f.id)); idDuniaCache.set(w, s); } return s; };

/** Tingkat kesediaan m ∈ {0..K} sebuah busur zona–fasilitas: lapisan 1..m bersedia memakai fasilitas itu. Satu-satunya definisi, dipakai graf F6 dan diagnosis F8. */
export const tingkatKesediaan = (w: number): number => Math.min(LAPISAN_KESEDIAAN, Math.floor(LAPISAN_KESEDIAAN * w + 0.5));

const sufiksKap = new Float64Array(LAPISAN_KESEDIAAN + 2);
/** Kehilangan kapasitas sekecil ini (bagian dari D) dianggap nol: di bawah derau numerik aliran. */
const TOL_KAPASITAS = 1e-7;

/**
 * F8: dekomposisi kontrafaktual aliran satu zona. Dengan kapasitas tak terbatas, aliran zona = D·M/K, M = tingkat kesediaan tertinggi di antara fasilitas
 * beroperasi dalam jangkauan (fasilitas terdekat, karena kernel menurun). Maka kehilangan karena kesediaan = D − D·M/K, kehilangan karena kapasitas =
 * D·M/K − terlayani (selisih aliran dengan kapasitas tak terbatas dan aliran nyata), dan kehilangan karena fasilitas tutup/tak ada dicatat terpisah.
 * `kapasitasSendiri` = aliran maksimum bila hanya zona ini yang memakai fasilitas itu = min_k [D(k−1)/K + C(R_k)] (pemotongan minimum graf bertingkat), dengan
 * C(R_k) = kapasitas fasilitas bertingkat ≥ k; membedakan "kapasitas sekitar memang kurang" dari "cukup tetapi direbut desa lain".
 */
export function dekomposisiZona(D: number, terlayani: number, row: Adjacency, w: number[], kapOrang: number[], tanpaFasilitasBeroperasi = false): DekomposisiAliran {
  const K = LAPISAN_KESEDIAAN;
  if (tanpaFasilitasBeroperasi) {
    return { permintaan: D, lapisanBersedia: 0, lapisanTotal: K, bersedia: 0, wargaBersedia: 0, terlayani: 0, hilangKesediaan: 0, hilangKapasitas: 0, hilangFasilitas: D,
      pangsaKesediaan: 0, pangsaKapasitas: 0, pangsaFasilitas: 1, kapasitasJangkauan: 0, kapasitasSendiri: 0 };
  }
  sufiksKap.fill(0);
  let mMaks = 0, kapJ = 0;
  for (let n = 0; n < row.f.length; n++) {
    const c = kapOrang[row.f[n]]; if (!(c > 0)) continue;
    const m = tingkatKesediaan(w[n]); if (m < 1) continue;
    sufiksKap[m] += c; kapJ += c; if (m > mMaks) mMaks = m;
  }
  for (let k = K - 1; k >= 1; k--) sufiksKap[k] += sufiksKap[k + 1];
  let sendiri = D * mMaks / K;
  for (let k = 1; k <= mMaks; k++) sendiri = Math.min(sendiri, D * (k - 1) / K + sufiksKap[k]);
  const bersedia = mMaks / K, wargaBersedia = D * bersedia;
  const hilangKesediaan = D - wargaBersedia, hilangKapasitas = Math.max(0, wargaBersedia - terlayani);
  const belum = hilangKesediaan + hilangKapasitas;
  return { permintaan: D, lapisanBersedia: mMaks, lapisanTotal: K, bersedia, wargaBersedia, terlayani, hilangKesediaan, hilangKapasitas, hilangFasilitas: 0,
    pangsaKesediaan: belum > 0 ? hilangKesediaan / belum : 0, pangsaKapasitas: belum > 0 ? hilangKapasitas / belum : 0, pangsaFasilitas: 0,
    kapasitasJangkauan: kapJ, kapasitasSendiri: sendiri };
}

/**
 * F8 penyebab, dibangun dari dekomposisi aliran (bukan dari beban 2SFCA): penyebab dominan = pangsa kehilangan terbesar.
 * Urutan: keluarga tanpa fasilitas → tidak_ada_fasilitas; fasilitas yang ADA dalam jangkauan tetapi semuanya berkapasitas 0 → tutup_sementara;
 * tidak ada fasilitas beroperasi dalam jangkauan, atau kapasitas tidak menahan siapa pun (kehilangan kapasitas ≈ 0) → jauh; kapasitas menahan tetapi kesediaan menahan lebih
 * banyak → jauh_dan_penuh; selain itu kapasitas yang terbesar, dengan rincian:
 * jadwal (jam buka fasilitas terdekat beririsan < 6 jam dengan jam kebutuhan), kapasitas_kurang (kapasitas dalam jangkauan tak cukup walau dipakai desa ini
 * sendirian), atau dekat_penuh (cukup untuk desa ini sendirian tetapi direbut desa sekitar). Semua angka bukti adalah angka aliran yang sama dengan F6.
 */
function sebab(zi: number, m: MasukanKeluarga, bobotRow: number[], kapOrang: number[], A: number, terdekat: number, D: number, terlayani: number): Cause {
  const { adj, p } = m;
  const row = adj[zi];
  const t0 = p.kernel.t0Min;
  if (!m.fasilitas.length) return sebabMalas("tidak_ada_fasilitas", () => "Tidak ada fasilitas keluarga ini di Kendal.", {}, dekomposisiZona(D, terlayani, row, bobotRow, kapOrang, true));
  // hanya fasilitas yang SUDAH ADA di dunia yang bisa "ditutup sementara"; fasilitas rencana yang belum beroperasi tidak mengubah diagnosis jarak
  let tutup = Infinity;
  if (terdekat < 0) { const idAda = idFasilitasDunia(m.world); row.f.forEach((k, n) => { if (idAda.has(m.fasilitas[k].id) && row.t[n] < tutup) tutup = row.t[n]; }); }
  if (terdekat < 0 && tutup < Infinity) {
    // ada fasilitas dalam jangkauan, tetapi semuanya berkapasitas 0 (ditutup sementara oleh proyek pembangunan): bukan soal jarak
    return sebabMalas("tutup_sementara", () => `Fasilitas dalam jangkauan (terdekat ${dkMenit(tutup)}) sedang ditutup sementara selama pembangunan; kapasitas efektifnya 0, sehingga ${dkOrang(D)} warga sasaran desa ini belum terlayani.`,
      { tMenit: tutup, permintaan: D, terlayani, hilangFasilitas: D }, dekomposisiZona(D, terlayani, row, bobotRow, kapOrang, true));
  }
  const dek = dekomposisiZona(D, terlayani, row, bobotRow, kapOrang);
  if (terdekat < 0) {
    const tMin = row.tMin;
    return sebabMalas("jauh", () => Number.isFinite(tMin) ? `Fasilitas beroperasi terdekat ${dkMenit(tMin)}, di atas batas jangkauan ${dkMenit(t0)}; tidak ada dari ${dkOrang(D)} warga sasaran yang bersedia menempuhnya.`
      : `Tidak ada fasilitas beroperasi dalam radius data (batas jangkauan ${dkMenit(t0)}); ${dkOrang(D)} warga sasaran belum terlayani.`,
    { permintaan: D, terlayani, hilangKesediaan: dek.hilangKesediaan, hilangKapasitas: dek.hilangKapasitas, tMinMenit: Number.isFinite(tMin) ? tMin : -1, t0Menit: t0 }, dek);
  }
  const fas = m.fasilitas[row.f[terdekat]];
  const t = row.t[terdekat], w = bobotRow[terdekat];
  const angka: Record<string, number> = { permintaan: D, terlayani, hilangKesediaan: dek.hilangKesediaan, hilangKapasitas: dek.hilangKapasitas, tMenit: t, t0Menit: t0, bobot: w,
    bersedia: dek.bersedia, lapisanBersedia: dek.lapisanBersedia, kapasitasJangkauan: dek.kapasitasJangkauan, kapasitasSendiri: dek.kapasitasSendiri, akses: A, target: p.targetPerOrang };
  // bilangan bulat yang tampil harus berjumlah tepat: masing-masing dibulatkan, lalu selisih pembulatan ditanggung komponen terbesar (komponen kecil/nol tak berubah)
  const rinci = () => {
    const bagian = [terlayani, dek.hilangKesediaan, dek.hilangKapasitas].map(x => Math.max(0, Math.round(x)));
    const selisih = Math.round(D) - bagian[0] - bagian[1] - bagian[2];
    if (selisih !== 0) bagian[bagian.indexOf(Math.max(...bagian))] += selisih;
    const [tr, kr, pr] = bagian;
    return { pr, teks: `Dari ${dkOrang(D)} warga sasaran: ${dkOrang(tr)} terlayani, ${dkOrang(kr)} tak bersedia menempuh jarak, ${dkOrang(pr)} tak tertampung kapasitas.` };
  };
  // kapasitas tidak menahan siapa pun (aliran = D·bersedia): penyebabnya semata kesediaan menempuh jarak, sehingga menambah kapasitas tidak mengubah cakupan
  if (dek.hilangKapasitas <= TOL_KAPASITAS * Math.max(1, D)) {
    return sebabMalas("jauh", () => `Fasilitas beroperasi terdekat ${dkMenit(t)} (bobot jarak ${dkRasio(w)}, ${dek.lapisanBersedia} dari ${dek.lapisanTotal} lapisan kesediaan): ${dek.lapisanBersedia === 0 ? "tidak ada warga sasaran yang bersedia menempuhnya" : `hanya ${dkPersen(dek.bersedia)} warga sasaran bersedia menempuhnya, dan kapasitas tidak menahan mereka`}. ${rinci().teks}`, angka, dek, fas.id);
  }
  if (dek.hilangKesediaan > dek.hilangKapasitas) {
    return sebabMalas("jauh_dan_penuh", () => `Dua hambatan: fasilitas beroperasi terdekat ${dkMenit(t)} (bobot jarak ${dkRasio(w)}) hanya dipakai ${dkPersen(dek.bersedia)} warga sasaran, dan dari yang bersedia itu kapasitas menahan ${dkOrang(rinci().pr)} warga. Hambatan terbesar: jarak. ${rinci().teks}`, angka, dek, fas.id);
  }
  const irisan = irisanJam(fas.jam, JAM_KEBUTUHAN);
  if (irisan !== null && irisan < IRISAN_JAM_MINIMAL) {
    return sebabMalas("jadwal", () => `Fasilitas terdekat (${dkMenit(t)}) buka ${dkJam(irisan)} jam dalam jam kebutuhan ${JAM_KEBUTUHAN[0]}–${JAM_KEBUTUHAN[1]} (minimal ${IRISAN_JAM_MINIMAL} jam) dan kapasitasnya terpakai penuh. ${rinci().teks}`, { ...angka, irisanJam: irisan }, dek, fas.id);
  }
  if (dek.kapasitasSendiri < dek.wargaBersedia - 1e-6 * Math.max(1, dek.wargaBersedia)) {
    return sebabMalas("kapasitas_kurang", () => `Kapasitas semua fasilitas dalam jangkauan (${dkOrang(dek.kapasitasJangkauan)} warga sasaran) tidak cukup: bila desa ini memakainya sendirian pun hanya ${dkOrang(dek.kapasitasSendiri)} dari ${dkOrang(dek.wargaBersedia)} warga yang bersedia tertampung. ${rinci().teks}`, angka, dek, fas.id);
  }
  return sebabMalas("dekat_penuh", () => `Fasilitas terdekat (${dkMenit(t)}) penuh dipakai bersama desa sekitar: kapasitas dalam jangkauan (${dkOrang(dek.kapasitasJangkauan)} warga sasaran) cukup untuk desa ini sendirian, tetapi tidak untuk semua desa yang memakainya. ${rinci().teks}`, angka, dek, fas.id);
}

/**
 * Cause dengan `bukti` yang disusun saat pertama dibaca (lalu disimpan): ribuan penyebab dihitung tiap tahun, tetapi hanya segelintir yang ditampilkan.
 * Properti tetap enumerable, jadi JSON, salinan, dan perbandingan mendalam melihat string yang sama.
 */
function sebabMalas(kode: Cause["kode"], bangun: () => string, angka: Record<string, number>, dekomposisi: DekomposisiAliran, fasilitasId?: string): Cause {
  const c: Cause = { kode, bukti: "", angka, dekomposisi };
  if (fasilitasId !== undefined) c.fasilitasId = fasilitasId;
  let memo: string | undefined;
  Object.defineProperty(c, "bukti", { enumerable: true, configurable: true, get: () => (memo ??= bangun()) });
  return c;
}

/** F6 + F8 + agregat per keluarga. */
export function hitungKeluarga(m: MasukanKeluarga, opsi: { penyebab?: boolean } = {}): FamilyYear {
  const { world, p, permintaan, penduduk, fasilitas, adj } = m;
  const bobot = bobotAdjacency(adj, p.kernel.tipe, p.kernel.t0Min);
  const dl = duaLangkahCepat(permintaan, fasilitas.map(f => f.kapasitas), adj, bobot);
  const kapOrang = fasilitas.map(f => f.kapasitas / p.targetPerOrang);
  const aliran = alirkanKebutuhan(permintaan, kapOrang, adj, bobot);
  let permintaanTotal = 0, terlayaniTotal = 0, tBobot = 0, pBobot = 0;
  const zones: ZoneFamilyResult[] = world.zones.map((zona, zi) => {
    const D = permintaan[zi];
    permintaanTotal += D;
    const row = adj[zi];
    // terdekat di antara fasilitas yang beroperasi (kapasitas > 0); -1 bila tidak ada dalam jangkauan
    let terdekat = -1;
    row.t.forEach((t, n) => { if (fasilitas[row.f[n]].kapasitas > 0 && (terdekat < 0 || t < row.t[terdekat])) terdekat = n; });
    if (Number.isFinite(row.tMin)) { tBobot += penduduk[zi] * row.tMin; pBobot += penduduk[zi]; }
    if (!(D > 0)) return { zoneId: zona.id, family: m.family, permintaan: D, aksesA: null, cakupan: null, terlayani: null, gapPp: null,
      tMinMenit: Number.isFinite(row.tMin) ? row.tMin : null, status: "tertahan", alasan: "tanpa_kelompok_sasaran" };
    const A = dl.A[zi];
    const terlayani = Math.min(D, aliran.perZona[zi]);
    const cakupan = Math.min(1, terlayani / D);
    terlayaniTotal += terlayani;
    const status = terdekat >= 0 ? "computed" : "di_luar_daerah_tangkapan";
    const hasil: ZoneFamilyResult = { zoneId: zona.id, family: m.family, permintaan: D, aksesA: A, cakupan, terlayani,
      gapPp: 100 * (1 - cakupan), tMinMenit: Number.isFinite(row.tMin) ? row.tMin : null, status };
    if (cakupan < 1 - 1e-9 && opsi.penyebab !== false) hasil.penyebab = sebab(zi, m, bobot[zi], kapOrang, A, terdekat, D, terlayani);
    return hasil;
  });
  const kapasitasTotal = fasilitas.reduce((s, f) => s + f.kapasitas, 0);
  return {
    family: m.family, zones, permintaanTotal, terlayaniTotal,
    gapRataPp: permintaanTotal > 0 ? 100 * (1 - terlayaniTotal / permintaanTotal) : null,
    tMinRataMenit: pBobot > 0 ? tBobot / pBobot : null,
    kapasitasTotal, fasilitasAktif: fasilitas.filter(f => f.kapasitas > 0).length,
  };
}
