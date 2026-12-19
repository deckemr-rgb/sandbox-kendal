// "Dunia benchmark sintetis" TERSEMBUNYI (spesifikasi §5). Geografi, penduduk, dan kapasitas bawaan diambil dari dunia yang diberikan,
// tetapi PERILAKU PEMAKAIAN dibangkitkan dari parameter tersembunyi sintetis. Hasil pelatihan di sini adalah tentang METODE,
// BUKAN klaim tentang Kendal.
//
// Pilihan fasilitas (gravitasi), untuk zona z dengan himpunan pilihan N(z) (fasilitas ≤ radiusPilihMenit):
//     π_zj = a_zj / Σ_{k∈N(z)} a_zk,      a_zj = C_j^α_f · (H_j/8)^γ_f · exp(−t_zj · b_z / β*_f)
// Permintaan yang tiba di j:  V_j = Σ_z D_zf · u_f · π_zj
// Teramati:                   O_j = min(1,1·C_j, V_j) · (1+ε),  ε ~ N(0, sd) terpotong ±3sd
// Tak terlayani:              U_j = max(0, V_j − C_j)
// Target yang dipelajari (bebas satuan): y = O_j/C_j  dan  yTak = U_j/C_j.
//
// Tersembunyi dari pembelajar: α_f, γ_f, β*_f, hambatan b (lognormal per kecamatan), u_f (dikalibrasi sehingga total V pada skenario dasar = ρ_f · total kapasitas).
// TINGKAT pemakaian ρ_f DIANCHORKAN pada dunia yang diberikan (revisi sesudah tinjauan, bukan sebelum evaluasi): ρ_f = jepit(ρ̂_f · jitter_f), dengan
//     ρ̂_f = τ_f · Σ_j C_j·beban_j / Σ_j C_j   (= τ_f·ΣD tercakup / ΣC pada skenario dasar; beban = F8 teralokasi, akses.ts)
// supaya total pemakaian benchmark berskala sama dengan kebutuhan/kapasitas dunia, bukan angka acak yang tak peduli pada keluarga itu. Hanya TINGKAT agregat yang
// dijangkarkan; bentuk spasial (α, γ, β*, hambatan) tetap tersembunyi dan berbeda dari F8. jitter_f (lognormal) dan pengali per skenario tetap tersembunyi.
// Pembelajar tidak pernah melihat ρ̂, ρ, atau jitter; model hanya melihat fitur yang juga tersedia di game.
// Prior lain dan benih dikunci di KONFIG_SINTETIS_BAWAAN.
import { FAMILIES, type Family, type World } from "../jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "../parameter.ts";
import { bangunAdjacency, duaLangkah, type Adjacency, type FasilitasMasuk, type MasukanKeluarga } from "../akses.ts";
import { buatAcak } from "./acak.ts";
import { BATAS_PAKAI } from "./konstanta.ts";
import { DURASI_JAM_BAWAAN, fiturFasilitas } from "./fitur.ts";

export { BATAS_PAKAI };

export interface KonfigSintetis {
  benih: number;
  /** K skenario per fasilitas, termasuk skenario 0 = dasar tanpa gangguan. */
  nSkenario: number;
  radiusPilihMenit: number;
  sdNoise: number;
  rentangPengaliKapasitas: [number, number];
  rentangPengaliPermintaan: [number, number];
  /** Variasi lognormal sd antar kecamatan pada pengali permintaan skenario. */
  sdPermintaanKecamatan: number;
  peluangTambahJam: number;
  rentangTambahJam: [number, number];
  prior: {
    alpha: [number, number]; gamma: [number, number];
    /** Batas jepit ρ_f (setelah jangkar F8 × jitter): menjaga benchmark tetap bervariasi, bukan jenuh total atau kosong. */
    rhoJepit: [number, number];
    /** sd log jitter ρ_f tersembunyi per keluarga (ketidakpastian jangkar). */
    sdLogRho: number;
    /** sd log pengali tingkat pemakaian tersembunyi per skenario (skenario 0 = 1). */
    sdLogRhoSkenario: number;
    /** β*_f = t0_f · lognormal(ln(skalaBeta), sdLogBeta). */
    skalaBeta: number; sdLogBeta: number;
    sdLogHambatan: number;
  };
}

export const KONFIG_SINTETIS_BAWAAN: KonfigSintetis = {
  benih: 20261212,
  nSkenario: 24,
  radiusPilihMenit: 60,
  sdNoise: 0.03,
  rentangPengaliKapasitas: [0.5, 2],
  rentangPengaliPermintaan: [0.9, 1.4],
  sdPermintaanKecamatan: 0.08,
  peluangTambahJam: 0.5,
  rentangTambahJam: [0.5, 3],
  prior: { alpha: [0.4, 0.8], gamma: [0.15, 0.45], rhoJepit: [0.3, 1.8], sdLogRho: 0.1, sdLogRhoSkenario: 0.06, skalaBeta: 0.45, sdLogBeta: 0.2, sdLogHambatan: 0.25 },
};

export interface ParameterKeluarga {
  alpha: number; gamma: number; betaStar: number;
  /** ρ_f efektif pada skenario dasar = jepit(rhoJangkar × jitterRho). */
  rho: number;
  /** ρ̂_f = τ_f·Σ_j C_j·beban_j / Σ_j C_j pada skenario dasar (jangkar F8; fungsi dunia, bukan acak). */
  rhoJangkar: number;
  jitterRho: number;
  u: number;
}
export interface ParameterTersembunyi {
  keluarga: Partial<Record<Family, ParameterKeluarga>>;
  /** Pengali hambatan waktu per kecamatan (b_z). */
  hambatanKecamatan: Record<string, number>;
}

export interface Sampel {
  fasilitasId: string; family: Family; kecamatanId: string; skenario: number;
  dasar: number[]; teori: number[];
  /** Kapasitas efektif skenario (= dasar[0]); disimpan untuk kemudahan. */
  kapasitas: number;
  /** y = O/C (rasio pemakaian). */
  y: number;
  /** U/C (rasio tak terlayani). */
  yTak: number;
  /** Rujukan pembanding (1): penduduk sasaran kecamatan / fasilitas aktif keluarga yang sama di kecamatan itu. */
  pendudukPerFasilitas: number;
  /** Beban F8 teralokasi (kebutuhan yang dialokasikan ke fasilitas ini per kapasitas; akses.ts) pada skenario ini; null bila tak ada kebutuhan yang terjangkau. Bahan pembanding f8_teralokasi, BUKAN fitur model. */
  beban: number | null;
}

export interface KonteksKeluarga {
  family: Family;
  /** Masukan skenario dasar (k=0) – dipakai untuk kontrafaktual kapasitas. */
  masukan: MasukanKeluarga;
  indeksLokal: Map<string, number>;
  pendudukPerFasilitas: Map<string, number>;
}

export interface Dataset {
  sampel: Sampel[];
  konteks: Partial<Record<Family, KonteksKeluarga>>;
  parameter: ParameterTersembunyi;
  konfig: KonfigSintetis;
  ringkasan: {
    nSampel: number; nFasilitas: number; nKecamatan: number; nSkenario: number;
    perKeluarga: Partial<Record<Family, { nFasilitas: number; nSampel: number; dikecualikanKapasitasNol: number }>>;
  };
}

/** Inti kebenaran: V per satuan u (V_j/u) dari pilihan gravitasi. Murni; dipakai uji monotonisitas kebenaran. */
export function permintaanGravitasi(a: {
  adj: Adjacency[]; D: number[]; C: number[]; H: number[]; hambatanZona: number[];
  alpha: number; gamma: number; betaStar: number;
}): number[] {
  const V = new Array<number>(a.C.length).fill(0);
  const tarik = a.C.map((c, k) => (c > 0 ? Math.pow(c, a.alpha) * Math.pow(Math.max(a.H[k], 0.5) / DURASI_JAM_BAWAAN, a.gamma) : 0));
  a.adj.forEach((row, z) => {
    if (!(a.D[z] > 0) || !row.f.length) return;
    const w = row.f.map((k, n) => tarik[k] * Math.exp((-row.t[n] * a.hambatanZona[z]) / a.betaStar));
    let s = 0; for (const x of w) s += x;
    if (!(s > 0)) return;
    row.f.forEach((k, n) => { V[k] += (a.D[z] * w[n]) / s; });
  });
  return V;
}

/** Teramati dan tak-terlayani dari V (sudah dikali u). ε dari pemanggil (0 = tanpa noise). */
export function pemakaianDariV(V: number, C: number, eps: number): { O: number; U: number } {
  return { O: Math.min(BATAS_PAKAI * C, V) * (1 + eps), U: Math.max(0, V - C) };
}

function pengaliDariRentang(r: [number, number], seragamLog: boolean, rng: ReturnType<typeof buatAcak>): number {
  return seragamLog ? rng.seragamLog(r[0], r[1]) : rng.seragam(r[0], r[1]);
}

/** Bagian parameter yang dibangkitkan tanpa melihat kapasitas/kebutuhan dunia; ρ_f dan u_f dilengkapi saat skenario dasar dibangun. */
export type ParameterAwal = Pick<ParameterKeluarga, "alpha" | "gamma" | "betaStar" | "jitterRho">;

/**
 * Jangkar tingkat pemakaian dari dunia: ρ̂ = τ·Σ_j C_j·beban_j / Σ_j C_j. Σ_j C_j·beban_j = kebutuhan sasaran yang terjangkau kernel (F8 tidak menghitung ganda).
 * Fungsi murni dari (D, C, adjacency); sama sekali tidak memakai parameter tersembunyi.
 */
export function rhoJangkarF8(D: number[], C: number[], adj: Adjacency[], kernel: { tipe: "step" | "linear" | "gaussian"; t0Min: number }, tau: number): number {
  const dl = duaLangkah(D, C, adj, kernel.tipe, kernel.t0Min);
  let kebutuhan = 0, kapasitas = 0;
  for (let j = 0; j < C.length; j++) {
    if (!(C[j] > 0)) continue;
    kapasitas += C[j];
    const b = dl.beban[j];
    if (b !== null) kebutuhan += C[j] * b;
  }
  return kapasitas > 0 ? (tau * kebutuhan) / kapasitas : 0;
}

export const jepit = (x: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, x));

export function bangkitkanParameter(world: World, konfig: KonfigSintetis): Omit<ParameterTersembunyi, "keluarga"> & { keluarga: Partial<Record<Family, ParameterAwal>> } {
  const keluarga: Partial<Record<Family, ParameterAwal>> = {};
  for (const f of FAMILIES) {
    const r = buatAcak(konfig.benih, "param", f);
    const t0 = FAMILY_PARAMS[f].kernel.t0Min;
    keluarga[f] = {
      alpha: r.seragam(...konfig.prior.alpha), gamma: r.seragam(...konfig.prior.gamma),
      jitterRho: r.lognormal(0, konfig.prior.sdLogRho),
      betaStar: t0 * r.lognormal(Math.log(konfig.prior.skalaBeta), konfig.prior.sdLogBeta),
    };
  }
  const hambatanKecamatan: Record<string, number> = {};
  const idKec = [...new Set(world.zones.map(z => z.kecamatanId))].sort();
  for (const k of idKec) hambatanKecamatan[k] = buatAcak(konfig.benih, "hambatan", k).lognormal(0, konfig.prior.sdLogHambatan);
  return { keluarga, hambatanKecamatan };
}

/** Bangun dataset pelatihan: K skenario × fasilitas × keluarga. Deterministik untuk (world, konfig). */
export function bangunDataset(world: World, konfigUbah: Partial<KonfigSintetis> = {}): Dataset {
  const konfig: KonfigSintetis = { ...KONFIG_SINTETIS_BAWAAN, ...konfigUbah, prior: { ...KONFIG_SINTETIS_BAWAAN.prior, ...(konfigUbah.prior ?? {}) } };
  if (konfig.nSkenario < 1) throw new Error("nSkenario minimal 1");
  const zonaIdx = new Map(world.zones.map((z, i) => [z.id, i]));
  const kecZona = world.zones.map(z => z.kecamatanId);
  const dasarParam = bangkitkanParameter(world, konfig);
  const parameter: ParameterTersembunyi = { keluarga: {}, hambatanKecamatan: dasarParam.hambatanKecamatan };
  const hambatanZona = kecZona.map(k => dasarParam.hambatanKecamatan[k]);
  const idKecamatan = [...new Set(kecZona)].sort();
  const sampel: Sampel[] = [];
  const konteks: Dataset["konteks"] = {};
  const perKeluarga: Dataset["ringkasan"]["perKeluarga"] = {};
  let nFasilitas = 0;

  for (const family of FAMILIES) {
    const p = FAMILY_PARAMS[family];
    const idxDunia: number[] = [];
    world.facilities.forEach((f, i) => { if (f.family === family) idxDunia.push(i); });
    if (!idxDunia.length) continue;
    const fas0: FasilitasMasuk[] = idxDunia.map(i => {
      const f = world.facilities[i];
      return { id: f.id, lon: f.lon, lat: f.lat, kapasitas: f.kapasitas, ...(f.jam ? { jam: f.jam } : {}) };
    });
    const kecFas = idxDunia.map(i => {
      const zi = zonaIdx.get(world.facilities[i].zoneId);
      if (zi === undefined) throw new Error(`Fasilitas ${world.facilities[i].id}: zona ${world.facilities[i].zoneId} tidak ada`);
      return kecZona[zi];
    });
    const H0 = fas0.map(f => (f.jam ? Math.max(0, f.jam[1] - f.jam[0]) : DURASI_JAM_BAWAAN));
    const adj = bangunAdjacency(world, fas0, idxDunia, p.modeBawaan, konfig.radiusPilihMenit, ASSUMPTIONS);
    const dp = dasarParam.keluarga[family] as ParameterAwal;
    let u = 0;
    const jumlahKapasitasNol = fas0.filter(f => !(f.kapasitas > 0)).length;
    perKeluarga[family] = { nFasilitas: fas0.length - jumlahKapasitasNol, nSampel: 0, dikecualikanKapasitasNol: jumlahKapasitasNol };
    nFasilitas += fas0.length - jumlahKapasitasNol;

    for (let k = 0; k < konfig.nSkenario; k++) {
      const rng = buatAcak(konfig.benih, "skenario", family, k);
      const dasar = k === 0;
      const G = dasar ? 1 : pengaliDariRentang(konfig.rentangPengaliPermintaan, false, rng);
      const Gkec = new Map<string, number>(idKecamatan.map(kc => [kc, dasar ? 1 : G * rng.lognormal(0, konfig.sdPermintaanKecamatan)]));
      // tingkat pemakaian per skenario (tersembunyi): skenario dasar tepat ρ_f, skenario gangguan bervariasi di sekitarnya
      const pengaliRho = dasar ? 1 : rng.lognormal(0, konfig.prior.sdLogRhoSkenario);
      const C: number[] = [], H: number[] = [], dH: number[] = [];
      fas0.forEach((f, j) => {
        const m = dasar ? 1 : pengaliDariRentang(konfig.rentangPengaliKapasitas, true, rng);
        const tambah = dasar ? 0 : (rng.berikut() < konfig.peluangTambahJam ? rng.seragam(...konfig.rentangTambahJam) : 0);
        dH.push(tambah);
        H.push(H0[j] + tambah);
        C.push(f.kapasitas > 0 ? f.kapasitas * m * (1 + (ASSUMPTIONS.efekJam * tambah) / Math.max(H0[j], 0.5)) : 0);
      });
      const D = world.zones.map((z, zi) => z.penduduk * p.bagianSasaran * (Gkec.get(kecZona[zi]) as number));
      const P = world.zones.map((z, zi) => z.penduduk * (Gkec.get(kecZona[zi]) as number));
      const fasilitas: FasilitasMasuk[] = fas0.map((f, j) => ({
        id: f.id, lon: f.lon, lat: f.lat, kapasitas: C[j],
        // jam tak diketahui: jendela 7–(7+durasi bawaan); hanya dipakai kebenaran tersembunyi (H_j), BUKAN fitur model (durasi jam bukan fitur)
        jam: (f.jam ? [f.jam[0], f.jam[1] + dH[j]] : [7, 7 + H0[j] + dH[j]]) as [number, number],
      }));
      const masukan: MasukanKeluarga = { world, family, p, permintaan: D, penduduk: P, fasilitas, adj };
      const dl = duaLangkah(D, C, adj, p.kernel.tipe, p.kernel.t0Min);
      const fit = fiturFasilitas(masukan, dl);

      const Vsatuan = permintaanGravitasi({ adj, D, C, H, hambatanZona, alpha: dp.alpha, gamma: dp.gamma, betaStar: dp.betaStar });
      if (dasar) {
        let sv = 0, sc = 0;
        for (let j = 0; j < Vsatuan.length; j++) { sv += Vsatuan[j]; sc += C[j]; }
        const rhoJangkar = rhoJangkarF8(D, C, adj, p.kernel, p.targetPerOrang);
        const rho = jepit(rhoJangkar * dp.jitterRho, konfig.prior.rhoJepit);
        u = sv > 0 ? (rho * sc) / sv : 0;
        parameter.keluarga[family] = { ...dp, rho, rhoJangkar, u };
      }
      // rujukan pembanding (1)
      const pendKec = new Map<string, number>(), nAktifKec = new Map<string, number>();
      world.zones.forEach((z, zi) => pendKec.set(kecZona[zi], (pendKec.get(kecZona[zi]) ?? 0) + D[zi]));
      fas0.forEach((_, j) => { if (C[j] > 0) nAktifKec.set(kecFas[j], (nAktifKec.get(kecFas[j]) ?? 0) + 1); });

      if (dasar) {
        const indeksLokal = new Map(fas0.map((f, j) => [f.id, j] as [string, number]));
        const ppf = new Map(fas0.map((f, j) => [f.id, (pendKec.get(kecFas[j]) ?? 0) / Math.max(1, nAktifKec.get(kecFas[j]) ?? 1)] as [string, number]));
        konteks[family] = { family, masukan, indeksLokal, pendudukPerFasilitas: ppf };
      }
      for (let j = 0; j < fas0.length; j++) {
        if (!(fas0[j].kapasitas > 0)) continue;
        const eps = Math.max(-3 * konfig.sdNoise, Math.min(3 * konfig.sdNoise, rng.normal(0, konfig.sdNoise)));
        const { O, U } = pemakaianDariV(u * pengaliRho * Vsatuan[j], C[j], eps);
        sampel.push({
          fasilitasId: fas0[j].id, family, kecamatanId: kecFas[j], skenario: k,
          dasar: fit[j].dasar, teori: fit[j].teori, kapasitas: C[j],
          y: O / C[j], yTak: U / C[j],
          pendudukPerFasilitas: (pendKec.get(kecFas[j]) ?? 0) / Math.max(1, nAktifKec.get(kecFas[j]) ?? 1),
          beban: dl.beban[j],
        });
        (perKeluarga[family] as { nSampel: number }).nSampel++;
      }
    }
  }
  return {
    sampel, konteks, parameter, konfig,
    ringkasan: { nSampel: sampel.length, nFasilitas, nKecamatan: idKecamatan.length, nSkenario: konfig.nSkenario, perKeluarga },
  };
}

/** Fitur bila HANYA kapasitas fasilitas j yang diubah (×pengali) pada skenario dasar; yang lain tetap. */
export function fiturKontrafaktual(ds: Dataset, family: Family, fasilitasId: string, pengali: number): { dasar: number[]; teori: number[]; kapasitas: number; pendudukPerFasilitas: number; beban: number | null } {
  const ctx = ds.konteks[family];
  if (!ctx) throw new Error(`Keluarga ${family} tidak ada di dataset`);
  const j = ctx.indeksLokal.get(fasilitasId);
  if (j === undefined) throw new Error(`Fasilitas ${fasilitasId} tidak ada`);
  const m = ctx.masukan;
  const fasilitas = m.fasilitas.map((f, k) => (k === j ? { ...f, kapasitas: f.kapasitas * pengali } : f));
  const masukan: MasukanKeluarga = { ...m, fasilitas };
  const dl = duaLangkah(m.permintaan, fasilitas.map(f => f.kapasitas), m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
  const [fit] = fiturFasilitas(masukan, dl, { indeks: [j] });
  return { dasar: fit.dasar, teori: fit.teori, kapasitas: fasilitas[j].kapasitas, pendudukPerFasilitas: ctx.pendudukPerFasilitas.get(fasilitasId) as number, beban: dl.beban[j] };
}
