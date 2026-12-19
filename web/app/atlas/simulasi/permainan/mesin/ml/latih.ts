// Pipeline pelatihan murni (tanpa I/O): dunia → dataset sintetis → evaluasi CV → model akhir + konformal → artefak dan kartu.
// Skrip `scripts/latih-model-permainan.ts` hanya membaca berkas, memanggil ini, dan menulis dua keluaran.
// Deterministik: tanpa waktu, acak tak berbenih, atau urutan hash tak terurut.
import { FAMILIES, type Family, type World } from "../jenis.ts";
import { AMBANG_DATA_KURANG, dataKeluarga, ringkasanData } from "../dunia.ts";
import { dk } from "../rumus.ts";
import { ASSUMPTIONS, PARAMETER_VERSI } from "../parameter.ts";
import { bangunDataset, type Dataset, type KonfigSintetis } from "./dunia-sintetis.ts";
import {
  KONFIG_EVALUASI_KIRIM, METODE_EVAL, MIN_KECAMATAN_SE, hitungMetrik, jalankanEvaluasi, keluargaKuantilSendiri, kunciPartisi, putuskanPromosiSemua, tetapkanLipatanKecamatan,
  type HasilEvaluasi, type KonfigEvaluasi, type Metrik, type MetodeEval, type SkemaLipatan, type StrategiLipatan,
} from "./evaluasi.ts";
import { GRUP_FITUR, NAMA_DASAR, NAMA_TEORI, RADIUS_FITUR_MENIT } from "./fitur.ts";
import { JARAK_PARTISI_MIN, KANDIDAT_PENYANGGA_KM, MIN_FRAKSI_LATIH, PENYANGGA_KM_ACUAN, geometriDataset, jarakPartisi, sudutPutar, type GeometriDataset } from "./lipatan-spasial.ts";
import { angkaId, daftarId } from "./format.ts";
import { AMBANG_UNIT_UJI_MIN, BATAS_PAKAI, hitungBatasAmati } from "./konstanta.ts";
import { kalibrasiKlaster, klaimCakupan, memenuhiNominal, memenuhiNominalKlaim, type KalibrasiKlaster, type KlaimCakupan } from "./konformal.ts";
import { JENDELA_TERKALIBRASI, bangunInterval, intervalTerkalibrasi, type ArtefakModel, type KonformalArtefak, type SumberInterval } from "./model.ts";
import { NAMA_METODE, kolomMetode, latihPadaKolom, vektor, type MetodeModel } from "./pembanding.ts";
import { AMBANG_PERBAIKAN_TEORI, pilihKonfigurasiFitur, type HasilPemilihan } from "./konfigurasi.ts";
import { OPSI_GBDT_BAWAAN, bulat9, type OpsiGBDT } from "./pohon.ts";
import { kesesuaianDenganF8 } from "./kesesuaian.ts";
import {
  AMBANG_PROMOSI, DAFTAR_SYARAT, SELISIH_F8_MAKS, ringkasanAwam, terapkanKesesuaianF8, terapkanKestabilan, type KesesuaianF8, type Stabilitas, type UlanganPromosi,
} from "./promosi.ts";

export const PERNYATAAN_SINTETIS =
  "Dunia latih model ini adalah BENCHMARK SINTETIS dengan parameter tersembunyi (pilihan fasilitas gravitasi, peluruhan jarak, hambatan per kecamatan, " +
  "laju pemakaian). Geografi, penduduk, dan kapasitas bawaan memang diambil dari dunia Kendal, tetapi perilaku pemakaian dibangkitkan, bukan diamati. " +
  "Hasil di kartu ini adalah tentang METODE (apakah pohon berpenguat gradien dengan fitur berpandu teori dapat menirukan respons pemakaian terhadap perubahan kapasitas), " +
  "BUKAN klaim tentang pemakaian fasilitas nyata di Kendal.";

export interface MetaBerkas {
  dunia: { nama: string; sha256: string };
  versiKode: { ml: string; mesin: string };
}

export interface KonfigLatih {
  sintetis: Partial<KonfigSintetis>;
  evaluasi: Partial<KonfigEvaluasi>;
  /** Jumlah ulangan validasi silang dengan pembagian kecamatan lain yang terbukti berbeda dari pembagian utama dan satu sama lain (skema spasial: partisi spasial pada koordinat yang diputar menurut benih; skema lama: pembagian acak). Dipakai uji kestabilan promosi dan pemilihan fitur. */
  jumlahUlanganLipatan?: number;
  /** Hitung validasi silang pembanding (skema lama serakah, blok spasial tanpa penyangga, kepekaan penyangga) untuk bagian perbandingan_skema_lipatan di kartu; bawaan true. Deskriptif: tak memengaruhi keputusan promosi, pemilihan fitur, maupun kuantil. */
  perbandinganSkema?: boolean;
  /** Benih dunia sintetis LAIN untuk uji kestabilan keputusan promosi (hanya untuk keputusan; model akhir tetap dari benih bawaan). */
  benihDuniaUji?: number[];
  /** HANYA untuk uji dan analisis: memaksa konfigurasi fitur dan melewati aturan pemilihan terkunci. Skrip pelatihan tidak pernah memakainya; kartu menandai `dipaksa`. */
  paksaKonfigurasi?: "dasar" | "dasar_teori";
}

export const JUMLAH_ULANGAN_LIPATAN_BAWAAN = 2;
/** Batas percobaan mencari benih pembagian acak yang menghasilkan partisi baru; bila habis (dunia kecil), jumlah ulangan yang tercapai dilaporkan apa adanya. */
const PERCOBAAN_PARTISI = 400;
/** Dua benih dunia sintetis pembanding (31337 ditunjuk peninjau karena membalik keputusan; satunya ditetapkan di sini sebelum dijalankan). Bersama benih bawaan = 3 benih. */
export const BENIH_DUNIA_UJI_BAWAAN = [31337, 20270101];

export interface KartuModel { [k: string]: unknown }

export interface HasilLatih { artefak: ArtefakModel; kartu: KartuModel; evaluasi: HasilEvaluasi; dataset: Dataset }

/**
 * Cakupan validasi silang satu keluarga untuk satu metode: nilai MENTAH hasil pengukuran, galat baku sadar-klaster, selang 95 %, dan klaster yang dipakai. Yang boleh dikutip sebagai ukuran
 * ketepatan ada di `klaim` (konformal.ts: klaimCakupan): tak terhitung bila unit uji < AMBANG_UNIT_UJI_MIN, selang Wilson untuk keluarga kecil.
 */
export interface CakupanKeluarga { cakupan: number; se: number | null; ci95: [number, number] | null; klaster: "kecamatan" | "fasilitas" | null; nKlaster: number | null; klaim: KlaimCakupan }
export type CakupanPerKeluarga = Partial<Record<Family, CakupanKeluarga>>;

const bulat9N = (x: number | null | undefined): number | null => (typeof x === "number" && Number.isFinite(x) ? bulat9(x) : null);

/** Klaim cakupan dari metrik sebuah keluarga: keluarga kecil (tanpa kuantil sendiri) memakai selang Wilson; unit uji < AMBANG_UNIT_UJI_MIN → tak terhitung. */
export function klaimDariMetrik(m: Metrik, keluargaKecil: boolean): KlaimCakupan {
  return klaimCakupan({ cakupan: m.cakupan, se: m.cakupanSe, ci95: m.cakupanCi95, nUnit: m.nKlasterSe, unit: m.klasterSe ?? "fasilitas" }, { keluargaKecil });
}

/** Kuantil sadar-klaster → bagian artefak: q per keluarga (+ jumlah fasilitas, level, status), cakupan validasi silang bersarang beserta galat bakunya, dan tanda terkalibrasi. */
function keKlaster(kal: KalibrasiKlaster, cv: CakupanPerKeluarga, skema: string): KonformalArtefak {
  const perKeluarga: KonformalArtefak["perKeluarga"] = {};
  for (const f of FAMILIES) {
    const v = kal.perKelompok[f];
    if (v) perKeluarga[f] = { n: v.n, q: bulat9(v.q), nFasilitas: v.nKlaster, level: bulat9N(v.level), status: v.status, ...(v.status !== "sendiri" ? { jatuhKeGlobal: true } : {}) };
  }
  const cakupanKirim: NonNullable<KonformalArtefak["cakupanKirim"]> = {}, cakupanSe: NonNullable<KonformalArtefak["cakupanSe"]> = {}, cakupanCi95: NonNullable<KonformalArtefak["cakupanCi95"]> = {};
  const terkalibrasi: NonNullable<KonformalArtefak["terkalibrasi"]> = {};
  const dapatDiklaim: NonNullable<KonformalArtefak["cakupanDapatDiklaim"]> = {}, nUnitUji: NonNullable<KonformalArtefak["nUnitUji"]> = {}, metodeSelang: NonNullable<KonformalArtefak["metodeSelang"]> = {};
  for (const f of FAMILIES) {
    const c = cv[f];
    if (!c) continue;
    const kl = c.klaim;
    dapatDiklaim[f] = kl.dapatDiklaim;
    if (kl.nUnit !== null) nUnitUji[f] = kl.nUnit;
    if (kl.metode) metodeSelang[f] = kl.metode;
    // cakupan yang TAK TERHITUNG sengaja tidak ditulis (bukan 100 % ± 0): runtime membacanya sebagai tak ada angka ketepatan
    if (kl.dapatDiklaim && kl.cakupan !== null) {
      cakupanKirim[f] = bulat9(kl.cakupan); cakupanSe[f] = bulat9N(kl.se);
      cakupanCi95[f] = kl.ci95 ? [bulat9(kl.ci95[0]), bulat9(kl.ci95[1])] : null;
    }
    terkalibrasi[f] = kal.perKelompok[f]?.status === "sendiri" && intervalTerkalibrasi(cakupanKirim[f]);
  }
  return {
    alpha: kal.alpha, global: { n: kal.global.n, q: bulat9(kal.global.q), nFasilitas: kal.global.nKlaster, level: bulat9N(kal.global.level) }, perKeluarga,
    cakupanKirim, cakupanSe, cakupanCi95, terkalibrasi, cakupanDapatDiklaim: dapatDiklaim, nUnitUji, ambangUnitUji: AMBANG_UNIT_UJI_MIN, metodeSelang, skema,
  };
}

const SKEMA_KUANTIL =
  "Kuantil residu mutlak per keluarga (Mondrian) pada level ⌈(nc+1)(1−α)⌉/nc dengan nc = jumlah FASILITAS (unit independen; sampel satu fasilitas berkorelasi). " +
  "Residu = residu luar-lipatan validasi silang berkelompok per kecamatan. Keluarga dengan < 20 fasilitas: lebar = max(kuantil global, residu terbesar keluarga itu), " +
  "sengaja konservatif dan TANPA klaim cakupan (status data_kurang). Interval = [max(0, ŷ−q), min(batasAmati, ŷ+q)].";

/** Bulatkan angka ke 6 desimal secara rekursif; tak hingga/NaN → null. Mengurutkan tidak perlu: urutan kunci sudah tetap oleh pembangun. */
export function bulatkan<T>(v: T, desimal = 6): T {
  const p = Math.pow(10, desimal);
  const rek = (x: unknown): unknown => {
    if (typeof x === "number") return Number.isFinite(x) ? Math.round(x * p) / p + 0 : null;
    if (Array.isArray(x)) return x.map(rek);
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, w]) => [k, rek(w)]));
    return x;
  };
  return rek(v) as T;
}

const metrikRingkas = (m: Metrik) => ({ n: m.n, mae: m.mae, rmse: m.rmse, cakupan: m.cakupan, lebar_rata: m.lebarRata });
const tabelMetode = (t: Record<MetodeEval, Metrik>) => Object.fromEntries(METODE_EVAL.map(m => [m, metrikRingkas(t[m])]));

export interface Ulangan { jenis: "pembagian_lipatan" | "benih_dunia"; label: string; benih: number; ds: Dataset; h: HasilEvaluasi }

const strategiSpasial = (s: StrategiLipatan): boolean => s === "spasial" || s === "spasial_putar";

/**
 * Cari `jumlah` benih ulangan pembagian yang partisinya berbeda dari yang utama dan satu sama lain. Deterministik; mengembalikan yang berhasil ditemukan (dunia kecil dapat kekurangan partisi berbeda).
 *  - skema lama (serakah/acak): pembagian kecamatan ACAK menurut benih; berbeda = kunci partisi kanonik berbeda.
 *  - skema spasial: partisi spasial pada koordinat yang DIPUTAR menurut benih ("spasial_putar"); berbeda = jarakPartisi ≥ JARAK_PARTISI_MIN terhadap partisi utama dan semua ulangan terdahulu.
 *    Pembagian acak tidak dipakai di sini karena merusak kemenyatuan blok, yang justru diperbaiki skema ini; butuh `geo` (geometriDataset).
 */
export function carikBenihPartisiBerbeda(S: ReadonlyArray<{ kecamatanId: string }>, konf: KonfigEvaluasi, jumlah: number, geo?: GeometriDataset): number[] {
  const benih: number[] = [];
  if (strategiSpasial(konf.strategiLipatan)) {
    if (!geo) throw new Error("carikBenihPartisiBerbeda: skema spasial butuh geometri kecamatan (geometriDataset)");
    const diterima = [tetapkanLipatanKecamatan(S, konf.nLipatan, konf.benih, konf.strategiLipatan, geo)];
    for (let c = 1; c <= PERCOBAAN_PARTISI && benih.length < jumlah; c++) {
      const b = konf.benih + c;
      const p = tetapkanLipatanKecamatan(S, konf.nLipatan, b, "spasial_putar", geo);
      if (diterima.every(q => jarakPartisi(p, q) >= JARAK_PARTISI_MIN)) { diterima.push(p); benih.push(b); }
    }
    return benih;
  }
  const kunci = new Set([kunciPartisi(S, konf.nLipatan, konf.benih, konf.strategiLipatan)]);
  for (let c = 1; c <= PERCOBAAN_PARTISI && benih.length < jumlah; c++) {
    const b = konf.benih + c;
    const k = kunciPartisi(S, konf.nLipatan, b, "acak");
    if (!kunci.has(k)) { kunci.add(k); benih.push(b); }
  }
  return benih;
}

/**
 * Konfigurasi evaluasi yang berlaku: skema yang DIKIRIM (blok spasial menyatu + penyangga otomatis; evaluasi.ts KONFIG_EVALUASI_KIRIM) kecuali pemanggil meminta yang lain.
 * Pemanggil yang meminta skema lama secara eksplisit ("serakah"/"acak") mendapat skema lama utuh, tanpa penyangga, kecuali ia menyebut penyangga sendiri.
 */
export function konfigEvaluasiBerlaku(ubah: Partial<KonfigEvaluasi> | undefined): Partial<KonfigEvaluasi> {
  const u = ubah ?? {};
  if (u.strategiLipatan === "serakah" || u.strategiLipatan === "acak") return { penyanggaKm: 0, ...u };
  return { ...KONFIG_EVALUASI_KIRIM, ...u };
}

// ---------------------------------------------------------------------------------------------------------------------
// Perbandingan skema lipatan (T5): SEBELUM = lipatan serakah tanpa penyangga (skema putaran sebelumnya) vs SESUDAH = blok kecamatan kompak + penyangga. DESKRIPTIF: validasi silang
// pembanding ini tidak ikut keputusan promosi, pemilihan fitur, maupun kuantil; semuanya dihitung pada data dan benih yang sama dengan validasi silang utama.

type PeranSkema = "sebelum" | "sesudah" | "pembanding" | "kepekaan";
interface BarisSkema { kunci: string; judul: string; peran: PeranSkema; penyanggaDiminta: number; h: HasilEvaluasi | null; gagal: string | null }

interface RingkasMetrikSkema { mae: number; rmse: number; cakupan: number | null; galat_baku: number | null; selang_95: [number, number] | null; lebar_rata: number | null }
const ringkasMetrikSkema = (m: Metrik): RingkasMetrikSkema => ({ mae: m.mae, rmse: m.rmse, cakupan: m.cakupan, galat_baku: m.cakupanSe ?? null, selang_95: m.cakupanCi95 ?? null, lebar_rata: m.lebarRata });

interface RingkasKeluargaSkema {
  n_fasilitas: number; mae_model: number; mae_f8_teralokasi: number; rasio_mae_model_vs_f8: number | null;
  /** Cakupan hanya bila boleh diklaim (unit uji ≥ ambang; T3), selain itu null. */
  cakupan_model: number | null; galat_baku_cakupan: number | null; cakupan_dapat_diklaim: boolean;
  /** Keputusan promosi bila hanya validasi silang ini yang dilihat (tanpa kestabilan lintas ulangan, kesesuaian F8, dan rentang fitur): BUKAN keputusan akhir. */
  keputusan_satu_validasi: string | null; syarat_gagal: string[];
}
interface RingkasSkemaLayak {
  kunci: string; judul: string; peran: PeranSkema; layak: true; alasan_tak_layak: null;
  strategi: StrategiLipatan; penyangga_km: number;
  retensi: { fasilitas_min: number; fraksi_min: number; fraksi_median: number };
  kekompakan: { semua_menyatu: boolean; komponen_per_blok: number[]; diameter_rata_km: number; kotak_tumpang_tindih: number };
  blok: Array<{ lipatan: number; kecamatan: string[]; n_fasilitas: number; pendamping: number; n_fasilitas_latih: number; n_fasilitas_penyangga: number }>;
  keseluruhan: { model_terkirim: RingkasMetrikSkema; f8_teralokasi: RingkasMetrikSkema; aturan_ahli: RingkasMetrikSkema; gbdt_dasar_mae: number; gbdt_dasar_teori_mae: number; rata_rata_keluarga_mae: number };
  per_keluarga: Partial<Record<Family, RingkasKeluargaSkema>>;
}
interface RingkasSkemaTakLayak { kunci: string; judul: string; peran: PeranSkema; layak: false; alasan_tak_layak: string; penyangga_diminta_km: number }
type RingkasSkema = RingkasSkemaLayak | RingkasSkemaTakLayak;

interface SelisihMetrik { mae: number; mae_relatif: number | null; cakupan_poin: number | null; lebar_rata: number | null }
interface SelisihSkema {
  keseluruhan: { model_terkirim: SelisihMetrik; f8_teralokasi: SelisihMetrik; aturan_ahli: SelisihMetrik };
  /** (MAE F8 − MAE model) / MAE F8: seberapa jauh model mengalahkan hitungan F8 yang tampil; negatif = model kalah. */
  keunggulan_model_atas_f8: { sebelum: number | null; sesudah: number | null };
  per_keluarga: Record<string, unknown>;
}
export interface PerbandinganSkema { metodeModel: MetodeModel; baris: RingkasSkema[]; sebelum: RingkasSkemaLayak; sesudah: RingkasSkemaLayak; selisih: SelisihSkema }

/** Penyangga yang dicoba pada baris kepekaan (km): dari separuh sampai sebesar jangkauan fitur (≈ 9 km); baris yang menyisakan 0 sampel latih dicatat tak layak, bukan galat. */
const KEPEKAAN_PENYANGGA_KM: readonly number[] = [3, 6, 9];

function ringkasBarisSkema(b: BarisSkema, ds: Dataset, mm: MetodeModel, kuantilSendiri: ReadonlySet<string>): RingkasSkema {
  const h = b.h;
  if (!h) return { kunci: b.kunci, judul: b.judul, peran: b.peran, layak: false, alasan_tak_layak: b.gagal ?? "tidak dijalankan", penyangga_diminta_km: b.penyanggaDiminta };
  const sk = h.skemaLipatan, k = h.keseluruhan, promosi = putuskanPromosiSemua(ds, h, mm);
  const perKeluarga: Partial<Record<Family, RingkasKeluargaSkema>> = {};
  for (const f of FAMILIES) {
    const v = h.perKeluarga[f];
    if (!v) continue;
    const md = v.metode[mm], f8 = v.metode.f8_teralokasi, kl = klaimDariMetrik(md, !kuantilSendiri.has(f)), p = promosi[f];
    perKeluarga[f] = {
      n_fasilitas: v.nFasilitas, mae_model: md.mae, mae_f8_teralokasi: f8.mae, rasio_mae_model_vs_f8: f8.mae > 0 ? md.mae / f8.mae : null,
      cakupan_model: kl.dapatDiklaim ? kl.cakupan : null, galat_baku_cakupan: kl.dapatDiklaim ? kl.se : null, cakupan_dapat_diklaim: kl.dapatDiklaim,
      keputusan_satu_validasi: p?.status ?? null, syarat_gagal: p ? p.syarat.filter(s => s.lulus === false).map(s => s.id) : [],
    };
  }
  return {
    kunci: b.kunci, judul: b.judul, peran: b.peran, layak: true, alasan_tak_layak: null,
    strategi: sk.strategi, penyangga_km: sk.penyanggaKm,
    retensi: { fasilitas_min: sk.retensi.nFasilitasMin, fraksi_min: sk.retensi.fraksiMin, fraksi_median: sk.retensi.fraksiMedian },
    kekompakan: { semua_menyatu: sk.kekompakan.semuaMenyatu, komponen_per_blok: sk.kekompakan.komponen, diameter_rata_km: sk.kekompakan.diameterRataKm, kotak_tumpang_tindih: sk.kekompakan.pasanganKotakTumpangTindih },
    blok: h.lipatan.map(l => ({ lipatan: l.lipatan, kecamatan: l.kecamatanUji, n_fasilitas: l.nFasilitasUji, pendamping: l.blokPendamping, n_fasilitas_latih: l.nFasilitasLatih, n_fasilitas_penyangga: l.nFasilitasPenyangga })),
    keseluruhan: {
      model_terkirim: ringkasMetrikSkema(k[mm]), f8_teralokasi: ringkasMetrikSkema(k.f8_teralokasi), aturan_ahli: ringkasMetrikSkema(k.aturan_ahli),
      gbdt_dasar_mae: k.gbdt_dasar.mae, gbdt_dasar_teori_mae: k.gbdt_dasar_teori.mae, rata_rata_keluarga_mae: k.rata_rata_keluarga.mae,
    },
    per_keluarga: perKeluarga,
  };
}

const selisihNull = (x: number | null, y: number | null): number | null => (x === null || y === null ? null : y - x);
function selisihMetrik(a: RingkasMetrikSkema, b: RingkasMetrikSkema): SelisihMetrik {
  return { mae: b.mae - a.mae, mae_relatif: a.mae > 0 ? (b.mae - a.mae) / a.mae : null, cakupan_poin: selisihNull(a.cakupan, b.cakupan), lebar_rata: selisihNull(a.lebar_rata, b.lebar_rata) };
}
const keunggulanAtasF8 = (r: RingkasSkemaLayak): number | null => (r.keseluruhan.f8_teralokasi.mae > 0 ? (r.keseluruhan.f8_teralokasi.mae - r.keseluruhan.model_terkirim.mae) / r.keseluruhan.f8_teralokasi.mae : null);

function selisihSkema(a: RingkasSkemaLayak, b: RingkasSkemaLayak): SelisihSkema {
  const keluarga: Record<string, unknown> = {};
  for (const f of FAMILIES) {
    const x = a.per_keluarga[f], y = b.per_keluarga[f];
    if (!x || !y) continue;
    keluarga[f] = {
      mae_model: y.mae_model - x.mae_model, mae_model_relatif: x.mae_model > 0 ? (y.mae_model - x.mae_model) / x.mae_model : null,
      rasio_vs_f8_sebelum: x.rasio_mae_model_vs_f8, rasio_vs_f8_sesudah: y.rasio_mae_model_vs_f8, cakupan_model_poin: selisihNull(x.cakupan_model, y.cakupan_model),
      keputusan_sebelum: x.keputusan_satu_validasi, keputusan_sesudah: y.keputusan_satu_validasi, syarat_gagal_sebelum: x.syarat_gagal, syarat_gagal_sesudah: y.syarat_gagal,
    };
  }
  return {
    keseluruhan: {
      model_terkirim: selisihMetrik(a.keseluruhan.model_terkirim, b.keseluruhan.model_terkirim),
      f8_teralokasi: selisihMetrik(a.keseluruhan.f8_teralokasi, b.keseluruhan.f8_teralokasi),
      aturan_ahli: selisihMetrik(a.keseluruhan.aturan_ahli, b.keseluruhan.aturan_ahli),
    },
    keunggulan_model_atas_f8: { sebelum: keunggulanAtasF8(a), sesudah: keunggulanAtasF8(b) },
    per_keluarga: keluarga,
  };
}

/**
 * Jalankan validasi silang pembanding (skema lama; blok spasial tanpa penyangga; kepekaan penyangga 3, 6, 9 km) dan susun perbandingan terhadap validasi silang utama (SESUDAH).
 * Tiap pembanding memakai data, benih, GBDT, dan aturan kuantil yang sama; hanya skema lipatan yang berbeda.
 */
function bangunPerbandinganSkema(dataset: Dataset, konfEval: Partial<KonfigEvaluasi>, utama: HasilEvaluasi, mm: MetodeModel, kuantilSendiri: ReadonlySet<string>): PerbandinganSkema {
  const penyanggaUtama = utama.skemaLipatan.penyanggaKm;
  const jalankan = (kunci: string, judul: string, peran: PeranSkema, tambah: Partial<KonfigEvaluasi>, km: number): BarisSkema => {
    try { return { kunci, judul, peran, penyanggaDiminta: km, h: jalankanEvaluasi(dataset, { ...konfEval, ...tambah, ablasi: false }), gagal: null }; }
    catch (e) { return { kunci, judul, peran, penyanggaDiminta: km, h: null, gagal: e instanceof Error ? e.message : String(e) }; }
  };
  const sebelum = jalankan("sebelum_serakah", "SEBELUM: lipatan serakah (kecamatan tersebar), tanpa penyangga; skema putaran sebelumnya", "sebelum", { strategiLipatan: "serakah", penyanggaKm: 0 }, 0);
  const lain: BarisSkema[] = [];
  if (penyanggaUtama > 0) lain.push(jalankan("spasial_tanpa_penyangga", "Blok spasial kompak, tanpa penyangga", "pembanding", { strategiLipatan: "spasial", penyanggaKm: 0 }, 0));
  for (const km of KEPEKAAN_PENYANGGA_KM) if (km !== penyanggaUtama) lain.push(jalankan(`kepekaan_${km}_km`, `Kepekaan: blok spasial, penyangga ${angkaId(km, 1)} km`, "kepekaan", { strategiLipatan: "spasial", penyanggaKm: km }, km));
  const sesudah: BarisSkema = { kunci: "sesudah_dikirim", judul: `SESUDAH: blok spasial kompak + penyangga ${angkaId(penyanggaUtama, 1)} km (skema yang dikirim)`, peran: "sesudah", penyanggaDiminta: penyanggaUtama, h: utama, gagal: null };
  const urut = [...lain, sesudah].sort((x, y) => x.penyanggaDiminta - y.penyanggaDiminta);
  const baris = [sebelum, ...urut].map(b => ringkasBarisSkema(b, dataset, mm, kuantilSendiri));
  const rs = baris.find(b => b.kunci === "sebelum_serakah"), rn = baris.find(b => b.kunci === "sesudah_dikirim");
  if (!rs || !rs.layak || !rn || !rn.layak) throw new Error("perbandingan skema lipatan: baris sebelum/sesudah tak layak");
  return { metodeModel: mm, baris, sebelum: rs, sesudah: rn, selisih: selisihSkema(rs, rn) };
}

const KALIMAT_KEPUTUSAN_SATU_VALIDASI =
  "keputusan_satu_validasi = keputusan promosi bila HANYA validasi silang itu yang dilihat (tanpa kestabilan lintas ulangan, kesesuaian dengan F8, dan rentang fitur): 'dipromosikan' di sini BUKAN keputusan akhir; keputusan akhir ada di bagian promosi.";

/** Bagian kartu `perbandingan_skema_lipatan`: sebelum vs sesudah perbaikan kebocoran tepi, beserta kepekaan penyangga. */
function kartuPerbandingan(p: PerbandinganSkema | null): Record<string, unknown> {
  if (!p) return { tersedia: false, alasan: "Validasi silang pembanding tidak dihitung pada proses ini (perbandinganSkema dimatikan, atau skema yang dipakai bukan skema spasial)." };
  const lulus = (r: RingkasSkemaLayak) => FAMILIES.filter(f => r.per_keluarga[f]?.keputusan_satu_validasi === "dipromosikan");
  return {
    tersedia: true,
    catatan: "Perbandingan DESKRIPTIF pada data dan benih yang sama; validasi silang pembanding ini tidak ikut keputusan promosi, pemilihan fitur, maupun kuantil interval. 'Sebelum' = skema putaran sebelumnya " +
      "(kecamatan dibagi serakah menurut bobot: blok tersebar dan tanpa penyangga, sehingga fasilitas di tepi blok uji berbagi zona dan pesaing dengan fasilitas latih); 'sesudah' = skema yang dikirim (blok kecamatan " +
      "kompak + penyangga). F8 teralokasi tidak dilatih sehingga MAE-nya tak berubah; selisih MAE model mengukur seberapa besar kebocoran tepi menggelembungkan angka lama. Kuantil interval dikalibrasi ulang pada tiap " +
      "skema, jadi cakupan tetap dekat nominal dan dampak galat tampak pada LEBAR interval. Baris kepekaan: pada penyangga besar, model terkecil dilatih pada sebagian kecil fasilitas (lihat retensi), sehingga kenaikan " +
      `galat bercampur dengan efek data latih yang menyusut. ${KALIMAT_KEPUTUSAN_SATU_VALIDASI}`,
    metode_model: p.metodeModel, kunci_sebelum: p.sebelum.kunci, kunci_sesudah: p.sesudah.kunci,
    baris: p.baris,
    selisih_sesudah_vs_sebelum: p.selisih,
    lolos_satu_validasi: { sebelum: lulus(p.sebelum), sesudah: lulus(p.sesudah) },
  };
}

/** Temuan tertulis tentang dampak perbaikan skema lipatan; seluruhnya diturunkan dari angka perbandingan. */
function temuanSkema(p: PerbandinganSkema | null): string[] {
  if (!p) return [];
  const a = p.sebelum, b = p.sesudah, d = p.selisih;
  const ma = a.keseluruhan.model_terkirim, mb = b.keseluruhan.model_terkirim, fb = b.keseluruhan.f8_teralokasi;
  const pt = (x: number | null) => (x === null ? "tak terhitung" : persen(x));
  const poin = (x: number | null) => (x === null ? "tak terhitung" : `${x >= 0 ? "+" : "−"}${dk(100 * Math.abs(x), 1)} poin`);
  const lulus = (r: RingkasSkemaLayak) => FAMILIES.filter(f => r.per_keluarga[f]?.keputusan_satu_validasi === "dipromosikan");
  const daftar = (xs: readonly string[]) => (xs.length ? xs.join(", ") : "tidak ada");
  const sm = d.keseluruhan.model_terkirim, ua = d.keunggulan_model_atas_f8.sebelum, ub = d.keunggulan_model_atas_f8.sesudah;
  const t: string[] = [];
  t.push(
    `KEBOCORAN TEPI VALIDASI SILANG (T5): skema lama membagi kecamatan serakah menurut bobot (blok tersebar, tanpa penyangga), sehingga fasilitas latih di seberang batas kecamatan berbagi zona, pesaing, dan label bangkitan dengan fasilitas uji. ` +
    `Diganti blok kecamatan yang kompak (diameter rata-rata ${dk(a.kekompakan.diameter_rata_km, 1)} → ${dk(b.kekompakan.diameter_rata_km, 1)} km; komponen terpisah per blok ${a.kekompakan.komponen_per_blok.join("+")} → ${b.kekompakan.komponen_per_blok.join("+")}; pasangan kotak pembatas bertumpuk ${a.kekompakan.kotak_tumpang_tindih} → ${b.kekompakan.kotak_tumpang_tindih}) dengan penyangga ${angkaId(b.penyangga_km, 1)} km. ` +
    `Pada data dan benih yang sama: MAE model terkirim ${f4(ma.mae)} → ${f4(mb.mae)} (${sm.mae_relatif === null ? "tak terhitung" : `${sm.mae_relatif >= 0 ? "+" : "−"}${persen(Math.abs(sm.mae_relatif))}`}); MAE F8 teralokasi tak berubah (${f4(fb.mae)}; F8 tidak dilatih), ` +
    `sehingga keunggulan model atas F8 ${pt(ua)} → ${pt(ub)}. Cakupan interval 80 % model terkirim ${pt(ma.cakupan)} → ${pt(mb.cakupan)} (${poin(sm.cakupan_poin)}); lebar rata-rata interval ${ma.lebar_rata === null ? "tak terhitung" : f4(ma.lebar_rata)} → ${mb.lebar_rata === null ? "tak terhitung" : f4(mb.lebar_rata)}. ` +
    `Angka skema lama mengandung kebocoran tepi dan tidak boleh dikutip.`,
  );
  const ls = lulus(a), ln = lulus(b);
  const turun = ls.filter(f => !ln.includes(f)).map(f => `${f} (tak lulus: ${daftar(b.per_keluarga[f]?.syarat_gagal ?? [])})`);
  const layakSemua = p.baris.filter((r): r is RingkasSkemaLayak => r.layak);
  const barisLolos = layakSemua.map(r => `${r.strategi === "serakah" ? "serakah tanpa penyangga" : `blok spasial ${angkaId(r.penyangga_km, 1)} km`} → ${daftar(lulus(r))}`).join("; ");
  const spasialLayak = layakSemua.filter(r => r.strategi !== "serakah");
  const spasialKosong = spasialLayak.length > 0 && spasialLayak.every(r => lulus(r).length === 0);
  t.push(
    `Keluarga yang lolos semua syarat yang dapat dinilai pada SATU validasi silang: skema lama ${daftar(ls)}; skema baru ${daftar(ln)}${turun.length ? `. Gugur pada skema baru: ${turun.join("; ")}` : ""}. ` +
    `Itu belum keputusan akhir: kestabilan lintas ulangan, kesesuaian dengan F8, dan rentang fitur masih dapat menurunkannya (lihat promosi). Syarat dan ambangnya tidak diubah. ` +
    `Menurut baris perbandingan (satu validasi silang per baris): ${barisLolos}.` +
    `${spasialKosong ? ` Tak ada keluarga yang lolos pada blok spasial di penyangga mana pun yang dicoba (${angkaId(Math.min(...spasialLayak.map(r => r.penyangga_km)), 1)} sampai ${angkaId(Math.max(...spasialLayak.map(r => r.penyangga_km)), 1)} km), termasuk tanpa penyangga: hilangnya promosi tidak bergantung pada pilihan penyangga.` : ""}`,
  );
  const kep = p.baris.filter((r): r is RingkasSkemaLayak => r.layak && (r.peran === "kepekaan" || r.peran === "pembanding" || r.peran === "sesudah"));
  const tak = p.baris.filter((r): r is RingkasSkemaTakLayak => !r.layak);
  t.push(
    `Kepekaan terhadap penyangga (blok spasial; MAE model terkirim, retensi = fasilitas yang tersisa pada model latih terkecil): ` +
    `${kep.map(r => `${angkaId(r.penyangga_km, 1)} km → ${f4(r.keseluruhan.model_terkirim.mae)} (retensi ${persen(r.retensi.fraksi_min, 0)})`).join("; ")}${tak.length ? `; tak layak: ${tak.map(r => `${angkaId(r.penyangga_diminta_km, 1)} km`).join(", ")}` : ""}. ` +
    `MAE naik bersama penyangga, sebagian karena kebocoran yang berkurang, sebagian karena data latih yang menyusut; kedua efek tak dapat dipisahkan dari angka ini.`,
  );
  t.push(
    `Penyangga ${angkaId(b.penyangga_km, 1)} km LEBIH KECIL daripada jangkauan fitur (≈ ${angkaId(PENYANGGA_KM_ACUAN, 1)} km); penyangga sebesar itu hanya menyisakan ${persen(MIN_FRAKSI_LATIH, 0)} atau kurang fasilitas pada model terkecil di Kendal, jadi tidak dapat dipakai. ` +
    `Akibatnya sebagian kebocoran tepi masih ada dan angka skema baru masih dapat optimistis; sebaliknya penyangga membuang data latih terdekat, sehingga skema ini pesimistis untuk fasilitas baru yang berdekatan dengan fasilitas lama dan sesuai untuk wilayah baru.`,
  );
  return t;
}

interface DetailUlanganSkema {
  benih: number; strategi: StrategiLipatan; sudut_derajat: number | null; penyangga_km: number; jarak_partisi_ke_utama: number | null;
  blok: string[][]; semua_menyatu: boolean; retensi_fasilitas_min: number;
}
interface BahanSkema { perbandingan: PerbandinganSkema | null; ulangan: DetailUlanganSkema[] }

/** Uraian skema validasi silang yang berlaku (teks kartu), diturunkan dari skema sebenarnya yang dijalankan. */
function uraianSkema(sk: SkemaLipatan, nLipatan: number): string {
  if (!strategiSpasial(sk.strategi)) {
    return "validasi silang berkelompok per kecamatan (skema LAMA: kecamatan dibagi serakah menurut bobot; blok tersebar; tanpa penyangga); sampel semua skenario sebuah fasilitas selalu satu lipatan; model uji lipatan f dilatih tanpa lipatan f dan lipatan pasangan (f+1); kalibrasi interval BERSARANG: kuantil lipatan f dari residu semua lipatan lain g ≠ f, tiap residu dari model yang dilatih tanpa lipatan f DAN g (label lipatan f tak pernah memengaruhi interval lipatan f)";
  }
  const km = angkaId(sk.penyanggaKm, 1);
  return `validasi silang berkelompok per kecamatan dengan ${nLipatan} BLOK SPASIAL: kecamatan dikelompokkan menjadi blok yang kompak secara geografis (pembagian dua-bagi berulang pada pusat kecamatan menurut sumbu terpanjang, seimbang menurut jumlah sampel, tanpa unsur acak${sk.strategi === "spasial_putar" ? "; koordinat diputar menurut benih" : ""}); sampel semua skenario sebuah fasilitas selalu satu blok. ` +
    `Model uji blok f dilatih tanpa blok f, tanpa blok pendamping (blok terdekat), dan tanpa fasilitas yang berjarak kurang dari ${km} km dari blok f (penyangga). ` +
    `Kalibrasi interval BERSARANG: kuantil blok f dari residu semua blok lain g ≠ f, tiap residu dari model yang dilatih tanpa blok g, tanpa fasilitas dalam ${km} km dari blok g, dan tanpa blok f (label blok f tak pernah memengaruhi interval blok f)`;
}

/** Dasar penyangga (teks kartu): dari mana angka itu berasal dan mengapa bukan nilai penuh jangkauan fitur. */
function dasarPenyangga(sk: SkemaLipatan, radiusPilihMenit: number): string {
  if (!(sk.penyanggaKm > 0)) return "Tanpa penyangga (0 km): fasilitas latih di seberang batas blok boleh berdekatan dengan fasilitas uji.";
  const a = ASSUMPTIONS, ujung = sk.retensiKisi[sk.retensiKisi.length - 1];
  const aturan = sk.penyanggaDiminta === "otomatis"
    ? `dipilih otomatis: nilai terbesar di kisi ${daftarId(KANDIDAT_PENYANGGA_KM, 1)} km yang menyisakan sedikitnya ${persen(sk.minFraksiLatih, 0)} fasilitas untuk SETIAP model validasi silang (aturan murni geometri, tanpa label, ditetapkan sebelum hasil model dilihat)`
    : "ditetapkan oleh pemanggil";
  return `Fitur setiap fasilitas dihitung dari zona dan pesaing dalam ≤ ${RADIUS_FITUR_MENIT} menit (fitur.ts); pada moda motor (F1: waktu akses ${a.waktuAksesMenit.motor} menit, ${a.kecepatanKmJam.motor} km/jam, faktor kelokan ${angkaId(a.kelokan, 2)}) itu setara ≈ ${angkaId(PENYANGGA_KM_ACUAN, 2)} km garis lurus. ` +
    `Fasilitas latih yang lebih dekat daripada itu ke blok uji berbagi zona, pesaing, dan label bangkitan dengan fasilitas uji, jadi ≈ ${angkaId(PENYANGGA_KM_ACUAN, 1)} km adalah batas atas penyangga yang masuk akal; keluarga dengan t0 > ${RADIUS_FITUR_MENIT} menit memakai jendela fitur hingga t0, dan pilihan fasilitas benchmark berjangkauan lebih jauh lagi (hingga ${radiusPilihMenit} menit, dibatasi matriks waktu dunia), sehingga penyangga tidak menghapus seluruh ketergantungan spasial. ` +
    `Nilai penuh tidak dapat dipakai pada dunia seluas Kendal (≈ 45 × 36 km): pada ${angkaId(ujung.km, 1)} km model terkecil hanya menyisakan ${persen(ujung.fraksiMin, 0)} fasilitas (${ujung.nFasilitasMin} dari ${ujung.nFasilitasTotal}). ` +
    `Maka penyangga ${aturan}: ${angkaId(sk.penyanggaKm, 1)} km, model terkecil menyisakan ${persen(sk.retensi.fraksiMin, 0)} fasilitas (${sk.retensi.nFasilitasMin} dari ${sk.retensi.nFasilitasTotal}).`;
}

/** Bagian kartu `skema_lipatan`: skema validasi silang yang benar-benar dijalankan, dengan blok, kekompakan, penyangga beserta dasarnya, dan ulangan. */
function kartuSkemaLipatan(h: HasilEvaluasi, ulangan: DetailUlanganSkema[], radiusPilihMenit: number): Record<string, unknown> {
  const sk = h.skemaLipatan, spasial = strategiSpasial(sk.strategi), a = ASSUMPTIONS;
  return {
    strategi: sk.strategi, uraian: uraianSkema(sk, h.konfig.nLipatan), jumlah_blok: h.konfig.nLipatan,
    blok: h.lipatan.map(l => ({ lipatan: l.lipatan, kecamatan: l.kecamatanUji, n_fasilitas: l.nFasilitasUji, n_sampel: l.nUji, pendamping: l.blokPendamping, n_fasilitas_latih: l.nFasilitasLatih, n_fasilitas_penyangga: l.nFasilitasPenyangga, n_sampel_penyangga: l.nSampelPenyangga })),
    kekompakan: {
      menyatu: sk.kekompakan.semuaMenyatu, komponen_per_blok: sk.kekompakan.komponen, diameter_blok_km: sk.kekompakan.diameterBlokKm, diameter_rata_km: sk.kekompakan.diameterRataKm,
      kotak_pembatas_tumpang_tindih: sk.kekompakan.pasanganKotakTumpangTindih, ambang_tetangga_km: sk.kekompakan.ambangTetanggaKm,
      catatan: "Dua kecamatan dianggap bertetangga bila ada dua zona mereka lebih dekat daripada ambang (tanpa poligon batas: 4 × median jarak tetangga terdekat antar zona); blok menyatu bila kecamatannya membentuk satu komponen terhubung. Kotak pembatas = persegi panjang yang memuat pusat kecamatan sebuah blok; tumpang tindih berarti blok saling menyusup.",
    },
    penyangga: {
      diminta: sk.penyanggaDiminta, km_berlaku: sk.penyanggaKm, dasar: dasarPenyangga(sk, radiusPilihMenit),
      acuan_jangkauan_fitur: { radius_fitur_menit: RADIUS_FITUR_MENIT, km_garis_lurus: PENYANGGA_KM_ACUAN, moda: "motor", waktu_akses_menit: a.waktuAksesMenit.motor, kecepatan_km_jam: a.kecepatanKmJam.motor, kelokan: a.kelokan, rumus: "(menit − waktu akses) × kecepatan / (60 × kelokan)" },
      kisi_km: [...KANDIDAT_PENYANGGA_KM], min_fraksi_latih: sk.minFraksiLatih,
      retensi_berlaku: { fraksi_min: sk.retensi.fraksiMin, fraksi_median: sk.retensi.fraksiMedian, n_fasilitas_min: sk.retensi.nFasilitasMin, n_fasilitas_median: sk.retensi.nFasilitasMedian, n_fasilitas_total: sk.retensi.nFasilitasTotal },
      retensi_per_kisi: sk.retensiKisi.map(r => ({ km: r.km, fraksi_min: r.fraksiMin, fraksi_median: r.fraksiMedian, n_fasilitas_min: r.nFasilitasMin, n_fasilitas_median: r.nFasilitasMedian, n_fasilitas_total: r.nFasilitasTotal })),
    },
    pendamping: {
      aturan: spasial ? "blok terdekat (jarak antar pusat berbobot): ikut dikeluarkan dari pelatihan model uji, sehingga model uji dan model kalibrasi (yang selalu tanpa dua blok) dilatih pada data sebanding" : "lipatan berikutnya (f+1) mod L",
      per_blok: sk.blokPendamping,
    },
    ulangan: { strategi: spasial ? "spasial_putar" : "acak", jarak_partisi_min: spasial ? JARAK_PARTISI_MIN : null, partisi: ulangan },
  };
}

/** Teks kalibrasi interval menurut skema yang berlaku. */
function teksKalibrasiSkema(sk: SkemaLipatan): string {
  if (!strategiSpasial(sk.strategi)) {
    return "Validasi silang berkelompok per kecamatan, BERSARANG: model uji lipatan f dilatih tanpa lipatan f; kuantil interval lipatan f dihitung dari residu SEMUA lipatan lain g ≠ f, tiap residu dari model yang dilatih tanpa lipatan f dan g (aturan F8 dan aturan ahli tak perlu dilatih). Label lipatan f tak pernah memengaruhi interval lipatan f (hanya jumlah fasilitas per keluarga, bukan label, menentukan keluarga yang berhak atas kuantil sendiri), jadi cakupan yang diukur adalah cakupan pada kecamatan BARU. Kuantil model akhir dibuat dengan prosedur yang sama dari residu luar-lipatan seluruh kecamatan.";
  }
  const km = angkaId(sk.penyanggaKm, 1);
  return `Validasi silang berkelompok per BLOK kecamatan yang kompak, dengan penyangga ${km} km, BERSARANG: model uji blok f dilatih tanpa blok f, tanpa blok pendamping, dan tanpa fasilitas dalam ${km} km dari blok f; kuantil interval blok f dihitung dari residu SEMUA blok lain g ≠ f, tiap residu dari model yang dilatih tanpa blok g, tanpa fasilitas dalam ${km} km dari blok g, dan tanpa blok f (aturan F8 dan aturan ahli tak perlu dilatih). ` +
    "Label blok f tak pernah memengaruhi interval blok f (hanya jumlah fasilitas per keluarga, bukan label, menentukan keluarga yang berhak atas kuantil sendiri), jadi cakupan yang diukur adalah cakupan pada WILAYAH BARU, bukan pada fasilitas baru di tengah jaringan yang sudah ada. Kuantil model akhir dibuat dengan prosedur yang sama dari residu luar-lipatan seluruh blok, jadi mencerminkan galat pada wilayah baru dan cenderung lebar bila dipakai untuk fasilitas yang berdekatan dengan fasilitas lama.";
}

/** Keterbatasan kebocoran (teks kartu) menurut skema yang berlaku. */
function teksKebocoran(sk: SkemaLipatan, radiusPilihMenit: number): string {
  if (!strategiSpasial(sk.strategi)) {
    return "Kecamatan disjoin antara latih, kalibrasi, dan uji, tetapi blok kecamatan tersebar dan tanpa penyangga: fasilitas di tepi kecamatan berbagi zona tetangga lintas batas, sehingga galat uji dapat optimistis (lihat perbandingan_skema_lipatan bila tersedia).";
  }
  return `Blok kecamatan kompak secara geografis dan fasilitas latih dalam ${angkaId(sk.penyanggaKm, 1)} km dari blok uji disisihkan (penyangga), sehingga kebocoran lewat zona, pesaing, dan label bangkitan bersama di tepi blok berkurang. Kebocoran TIDAK hilang: jangkauan fitur ≈ ${angkaId(PENYANGGA_KM_ACUAN, 1)} km (lebih jauh untuk keluarga dengan t0 > ${RADIUS_FITUR_MENIT} menit) dan pilihan fasilitas benchmark hingga ${radiusPilihMenit} menit lebih jauh daripada penyangga yang layak di Kendal, jadi galat uji masih dapat sedikit optimistis. ` +
    "Sebaliknya penyangga membuang data latih terdekat, sehingga skema ini pesimistis untuk fasilitas baru yang berdekatan dengan fasilitas lama (infill) dan sesuai untuk wilayah baru. Galat baku cakupan memakai klaster kecamatan; korelasi spasial antar kecamatan bertetangga tidak dimodelkan, jadi galat baku dapat terlalu kecil.";
}

export function latihDanEvaluasi(world: World, meta: MetaBerkas, ubah: Partial<KonfigLatih> = {}): HasilLatih {
  const dataset = bangunDataset(world, ubah.sintetis ?? {});
  const konfEval = konfigEvaluasiBerlaku(ubah.evaluasi);
  const evaluasi = jalankanEvaluasi(dataset, konfEval);
  const konf = evaluasi.konfig;
  const S = dataset.sampel;
  const spasial = strategiSpasial(konf.strategiLipatan);
  const geo: GeometriDataset | undefined = spasial ? geometriDataset(dataset) : undefined;
  const strategiUlangan: StrategiLipatan = spasial ? "spasial_putar" : "acak";
  const opsi: Partial<OpsiGBDT> = { ...OPSI_GBDT_BAWAAN, ...konf.gbdt };

  // ---- ulangan validasi silang. Dua jenis, keduanya benar-benar berbeda dari hasil utama:
  //      (a) pembagian kecamatan lain pada data yang sama (skema spasial: partisi spasial pada koordinat yang diputar, jarak partisi ≥ JARAK_PARTISI_MIN; skema lama: pembagian acak berkunci
  //          berbeda; data sama, jadi bukan bukti independen soal data),
  //      (b) dunia sintetis berbenih lain (parameter tersembunyi dan skenario baru). ----
  const benihFold = carikBenihPartisiBerbeda(S, konf, ubah.jumlahUlanganLipatan ?? JUMLAH_ULANGAN_LIPATAN_BAWAAN, geo);
  const ulangFold: Ulangan[] = benihFold.map((b, i) => ({
    jenis: "pembagian_lipatan", label: spasial ? `pembagian lipatan spasial diputar ke-${i + 1} (benih ${b})` : `pembagian lipatan acak ke-${i + 1} (benih ${b})`, benih: b,
    ds: dataset, h: jalankanEvaluasi(dataset, { ...konfEval, benih: b, strategiLipatan: strategiUlangan, ablasi: false }),
  }));
  const benihUji = ubah.benihDuniaUji ?? BENIH_DUNIA_UJI_BAWAAN;
  const ulangDunia: Ulangan[] = benihUji.map(b => {
    const ds2 = bangunDataset(world, { ...(ubah.sintetis ?? {}), benih: b });
    return { jenis: "benih_dunia", label: `benih dunia ${b}`, benih: b, ds: ds2, h: jalankanEvaluasi(ds2, { ...konfEval, ablasi: false }) };
  });
  const ulangan: Ulangan[] = [...ulangFold, ...ulangDunia];

  // ---- pemilihan konfigurasi fitur yang dikirim (aturan terkunci di konfigurasi.ts), dari SEMUA validasi silang, SEBELUM keputusan promosi ----
  const semuaCV: Array<{ jenis: LintasBenih["jenis"]; label: string; h: HasilEvaluasi }> = [
    { jenis: "utama", label: `utama (benih dunia ${dataset.konfig.benih}, pembagian bawaan)`, h: evaluasi },
    ...ulangan,
  ];
  const lintasBenih: LintasBenih[] = semuaCV.map(u => ({ jenis: u.jenis, label: u.label, maeDasar: u.h.keseluruhan.gbdt_dasar.mae, maeDasarTeori: u.h.keseluruhan.gbdt_dasar_teori.mae }));
  const aturanPilihan = pilihKonfigurasiFitur(lintasBenih);
  const pilihan: HasilPemilihan = ubah.paksaKonfigurasi
    ? { ...aturanPilihan, konfigurasi: ubah.paksaKonfigurasi, terpilih: ubah.paksaKonfigurasi === "dasar" ? "gbdt_dasar" : "gbdt_dasar_teori", dipaksa: true }
    : aturanPilihan;
  const metodeModel: MetodeModel = pilihan.terpilih;
  evaluasi.promosi = putuskanPromosiSemua(dataset, evaluasi, metodeModel);
  for (const u of ulangan) u.h.promosi = putuskanPromosiSemua(u.ds, u.h, metodeModel);

  const stabilitas: Record<string, Stabilitas> = {};
  for (const f of FAMILIES) {
    const utama = evaluasi.promosi[f];
    if (!utama) continue;
    const daftar: UlanganPromosi[] = ulangan.map(u => ({ jenis: u.jenis, label: u.label, keputusan: u.h.promosi[f] }));
    const { keputusan, stabilitas: st } = terapkanKestabilan(utama, daftar);
    evaluasi.promosi[f] = keputusan; stabilitas[f] = st;
  }

  // ---- model akhir: dilatih pada SEMUA sampel (rentang fitur mencakup seluruh kecamatan) dengan konfigurasi fitur terpilih. Interval konformal dari residu luar-lipatan
  //      validasi silang seluruh kecamatan (mirip CV+); kinerja tetap dilaporkan dari validasi silang, bukan dari model akhir. ----
  const sLatih = S;
  const kol = kolomMetode(metodeModel);
  const mY = latihPadaKolom(sLatih, kol, "y", opsi), mT = latihPadaKolom(sLatih, kol, "yTak", opsi);
  const mentah = evaluasi.mentah;
  const resDari = (m: MetodeEval) => S.map((s, i) => Math.abs(s.y - mentah.prediksiY[m][i]));
  const fam = S.map(s => s.family as string), idFasilitas = S.map(s => `${s.family}|${s.fasilitasId}`);
  // Kuantil = residu luar-lipatan SEMUA kecamatan; level dari jumlah FASILITAS (kalibrasiKlaster: sampel satu fasilitas berkorelasi, jadi unit independen = fasilitas).
  // Kuantil sendiri hanya untuk keluarga ≥ 20 fasilitas (keluargaKuantilSendiri); aturan yang SAMA dipakai validasi silang bersarang di evaluasi.ts, sehingga cakupanKirim
  // mengukur jenis interval yang dikirim. Keluarga kecil: konservatif (≥ kuantil global), tanpa klaim cakupan.
  const kuantilSendiri = keluargaKuantilSendiri(S);
  const kalModel = kalibrasiKlaster(resDari(metodeModel), fam, idFasilitas, konf.alpha, kuantilSendiri, FAMILIES);
  const kalAturan = kalibrasiKlaster(resDari("aturan_ahli"), fam, idFasilitas, konf.alpha, kuantilSendiri, FAMILIES);
  // F8 teralokasi tidak dilatih (deterministik dari kebutuhan dan kapasitas): residunya terhadap benchmark memberi lebar interval untuk SEMUA keluarga, termasuk yang tak dipromosikan
  const kalF8 = kalibrasiKlaster(resDari("f8_teralokasi"), fam, idFasilitas, konf.alpha, kuantilSendiri, FAMILIES);
  if (![kalModel, kalAturan, kalF8].every(k => Number.isFinite(k.global.q))) {
    throw new Error(`Fasilitas kalibrasi terlalu sedikit (${new Set(idFasilitas).size}) untuk kuantil konformal alpha=${konf.alpha}`);
  }
  /** Batas atas interval: rasio tertinggi teramati di data (≥ 1,1). Interval dijepit di sini, dan cakupan validasi silang diukur pada interval berbentuk sama. */
  const batasAmati = hitungBatasAmati(mentah.y);

  // cakupan interval per keluarga dari VALIDASI SILANG BERSARANG (residu lipatan lain, model tak pernah melihat lipatan uji): bukan dari residu yang menentukan kuantil itu sendiri (itu tautologi ≈ 1−α)
  const cakupanCV = (metode: MetodeEval): CakupanPerKeluarga => {
    const hasil: CakupanPerKeluarga = {};
    for (const f of FAMILIES) {
      const m = evaluasi.perKeluarga[f]?.metode[metode];
      if (m && typeof m.cakupan === "number" && Number.isFinite(m.cakupan)) hasil[f] = { cakupan: m.cakupan, se: m.cakupanSe ?? null, ci95: m.cakupanCi95 ?? null, klaster: m.klasterSe ?? null, nKlaster: m.nKlasterSe ?? null, klaim: klaimDariMetrik(m, !kuantilSendiri.has(f)) };
    }
    return hasil;
  };
  // rentang disimpan untuk SEMUA fitur (vektor gabungan), tetapi model.ts hanya memeriksa kolom yang dipakai konfigurasi terpilih
  const kolSemua = kolomMetode("gbdt_dasar_teori");
  const rentang: ArtefakModel["rentang"] = {};
  const perFam = new Map<Family, number[][]>();
  for (const s of sLatih) { const a = perFam.get(s.family); const v = vektor(s, kolSemua); if (a) a.push(v); else perFam.set(s.family, [v]); }
  for (const f of FAMILIES) {
    const baris = perFam.get(f);
    if (!baris) continue;
    const d = kolSemua.length;
    const min = new Array<number>(d).fill(Infinity), maks = new Array<number>(d).fill(-Infinity);
    for (const v of baris) for (let i = 0; i < d; i++) { if (v[i] < min[i]) min[i] = v[i]; if (v[i] > maks[i]) maks[i] = v[i]; }
    rentang[f] = { min: min.map(bulat9), maks: maks.map(bulat9) };
  }
  // bulat9 pada min/maks dapat menggeser batas sedikit; pastikan data latih tetap di dalam rentang
  for (const f of FAMILIES) {
    const r = rentang[f]; if (!r) continue;
    r.min = r.min.map(v => v - Math.abs(v) * 1e-8); r.maks = r.maks.map(v => v + Math.abs(v) * 1e-8);
    r.min = r.min.map(bulat9); r.maks = r.maks.map(bulat9);
  }

  const cakupanModel = cakupanCV(metodeModel), cakupanAturan = cakupanCV("aturan_ahli"), cakupanF8 = cakupanCV("f8_teralokasi");
  const artefak: ArtefakModel = {
    versi: 1, jenis: "model-pemakaian", konfigurasi: pilihan.konfigurasi, peringatan: PERNYATAAN_SINTETIS, batasPakai: BATAS_PAKAI, batasAmati,
    fitur: { dasar: [...NAMA_DASAR], teori: [...NAMA_TEORI] },
    rentang, pemakaian: mY.model, takTerlayani: mT.model,
    konformal: {
      model: keKlaster(kalModel, cakupanModel, `Interval prakiraan model GBDT (hanya keluarga dipromosikan). ${SKEMA_KUANTIL}`),
      aturan: keKlaster(kalAturan, cakupanAturan, `Interval aturan ahli 2SFCA benchmark (fasilitas tak terjangkau F8). ${SKEMA_KUANTIL}`),
      f8: keKlaster(kalF8, cakupanF8, `Interval aturan F8 (kalibrasi CV): lebar di sekitar rasio F8 = min(1; τ·beban) untuk SEMUA keluarga. ${SKEMA_KUANTIL}`),
    },
    promosi: {},
  };

  // ---- kesesuaian dengan F8 (model akhir vs beban F8 pada fasilitas dunia dasar): syarat terakhir, hanya dapat menurunkan keputusan ----
  const kesesuaian = kesesuaianDenganF8(dataset, artefak);
  for (const f of FAMILIES) {
    const p = evaluasi.promosi[f];
    if (p) evaluasi.promosi[f] = terapkanKesesuaianF8(p, kesesuaian[f]);
  }
  for (const f of FAMILIES) {
    const p = evaluasi.promosi[f];
    if (p) artefak.promosi[f] = { status: p.status, sumber: p.sumber, alasan: p.alasan };
  }

  const nolVarians = fiturNolVarians(dataset);
  // perbandingan skema lipatan (deskriptif; dihitung SESUDAH keputusan promosi dan model akhir ditetapkan, jadi tak dapat memengaruhinya)
  const perbandingan = spasial && (ubah.perbandinganSkema ?? true) ? bangunPerbandinganSkema(dataset, konfEval, evaluasi, metodeModel, kuantilSendiri) : null;
  const petaUtama = geo ? tetapkanLipatanKecamatan(S, konf.nLipatan, konf.benih, konf.strategiLipatan, geo) : null;
  const detailUlangan: DetailUlanganSkema[] = ulangFold.map(u => {
    const sk = u.h.skemaLipatan;
    return {
      benih: u.benih, strategi: sk.strategi, sudut_derajat: geo ? (sudutPutar(u.benih) * 180) / Math.PI : null, penyangga_km: sk.penyanggaKm,
      jarak_partisi_ke_utama: geo && petaUtama ? jarakPartisi(tetapkanLipatanKecamatan(S, konf.nLipatan, u.benih, u.h.konfig.strategiLipatan, geo), petaUtama) : null,
      blok: u.h.lipatan.map(l => l.kecamatanUji), semua_menyatu: sk.kekompakan.semuaMenyatu, retensi_fasilitas_min: sk.retensi.nFasilitasMin,
    };
  });
  const kartu = bangunKartu(world, dataset, evaluasi, meta, {
    nLatihAkhir: sLatih.length, nKalibrasiAkhir: S.length, nFasilitasKalibrasiAkhir: new Set(idFasilitas).size, kalModel, kalAturan, kalF8, stabilitas, batasAmati, konformal: artefak.konformal,
    kuantilSendiri: [...kuantilSendiri].sort(), lintasBenih, kesesuaian, nolVarians, benihFold, benihDunia: benihUji, cakupanModel, cakupanAturan, cakupanF8, pilihan, metodeModel,
    skema: { perbandingan, ulangan: detailUlangan },
  });
  return { artefak, kartu, evaluasi, dataset };
}

// ---------------------------------------------------------------------------------------------------------------------

/** Kelompok fitur yang bila dihapus menaikkan MAE tidak lebih dari ini dianggap tidak terbukti berguna. */
const AMBANG_ABLASI_BERGUNA = 0.0005;
const persen = (x: number, d = 1) => `${dk(100 * x, d)}%`;
const f4 = (x: number) => dk(x, 4);

/** Kolom fitur (vektor gabungan) yang bernilai sama di seluruh sampel latih, tidak termasuk one-hot keluarga yang memang tidak ada di data. Model tak dapat belajar apa pun darinya. */
export function fiturNolVarians(ds: Dataset): string[] {
  const nama = [...NAMA_DASAR, ...NAMA_TEORI];
  const ada = new Set<string>(Object.keys(ds.konteks));
  const pertama = ds.sampel.length ? [...ds.sampel[0].dasar, ...ds.sampel[0].teori] : [];
  const berubah = new Array<boolean>(nama.length).fill(false);
  for (const s of ds.sampel) {
    const v = [...s.dasar, ...s.teori];
    for (let i = 0; i < nama.length; i++) if (v[i] !== pertama[i]) berubah[i] = true;
  }
  return nama.filter((n, i) => !berubah[i] && !(n.startsWith("kel_") && !ada.has(n.slice(4))));
}

interface LintasBenih { jenis: "utama" | "pembagian_lipatan" | "benih_dunia"; label: string; maeDasar: number; maeDasarTeori: number }

const NAMA_PENDEK: Record<MetodeModel, string> = { gbdt_dasar: "(3) GBDT fitur dasar", gbdt_dasar_teori: "(4) GBDT fitur dasar + berpandu teori" };

interface BahanTemuan {
  kapasitasAsumsi: number; fasilitas: number; pilihan: HasilPemilihan; metodeModel: MetodeModel; nolVarians: string[];
  dataKurangDunia: string[];
}

function bangunTemuan(h: HasilEvaluasi, w: BahanTemuan): string[] {
  const t: string[] = [];
  const mm = w.metodeModel, nm = NAMA_PENDEK[mm], namaUl = strategiSpasial(h.skemaLipatan.strategi) ? "pembagian blok spasial diputar" : "pembagian lipatan acak";
  if (w.kapasitasAsumsi > 0) t.push(`${w.kapasitasAsumsi} dari ${w.fasilitas} fasilitas memakai kapasitas bawaan berstatus asumsi (identik dalam satu keluarga); variasi kapasitas yang dipelajari model berasal dari skenario gangguan sintetis, bukan dari perbedaan kapasitas nyata antar fasilitas.`);
  const k = h.keseluruhan;
  const urut = [...METODE_EVAL].sort((a, b) => k[a].mae - k[b].mae);
  t.push(`MAE rasio pemakaian keseluruhan (luar-lipatan): ${urut.map(m => `${m} ${f4(k[m].mae)}`).join("; ")}. "Kebenaran" yang dipakai semua angka ini adalah benchmark SINTETIS yang dibangkitkan, bukan pemakaian nyata.`);

  // ---- konfigurasi fitur: hasil apa adanya ----
  const d3 = k.gbdt_dasar.mae, d4 = k.gbdt_dasar_teori.mae;
  const rel = (d3 - d4) / d3;
  if (rel > 0.02) t.push(`Pada validasi silang utama, fitur berpandu teori MEMBANTU: MAE turun dari ${f4(d3)} ke ${f4(d4)} (${persen(rel)} lebih baik).`);
  else if (rel < -0.02) t.push(`Pada validasi silang utama, fitur berpandu teori TIDAK membantu, malah memperburuk: MAE ${f4(d3)} (dasar) → ${f4(d4)} (dasar+teori), ${persen(-rel)} lebih buruk.`);
  else t.push(`Pada validasi silang utama, fitur berpandu teori TIDAK memberi perbaikan berarti: MAE ${f4(d3)} (dasar) vs ${f4(d4)} (dasar+teori), selisih ${persen(Math.abs(rel))} (< 2 %).`);
  const p = w.pilihan;
  t.push(`Konfigurasi fitur yang DIKIRIM: ${nm}. Aturan pemilihan (tertulis dan terkunci sebelum hasil akhir dilihat): fitur berpandu teori dikirim hanya bila MAE-nya lebih baik lebih dari ${persen(AMBANG_PERBAIKAN_TEORI, 0)} pada SEMUA ${p.perUlangan.length} validasi silang (utama, ${namaUl} lain, dunia sintetis berbenih lain); selain itu fitur dasar saja. Perbaikan relatif dasar → dasar+teori per validasi silang: ${p.perUlangan.map(x => `${x.label} ${persen(x.perbaikanRelatif)}`).join("; ")}. Melebihi ${persen(AMBANG_PERBAIKAN_TEORI, 0)} pada ${p.jumlahMelebihiAmbang} dari ${p.perUlangan.length}. ${p.terpilih === "gbdt_dasar_teori" ? "Keunggulan fitur teori konsisten pada benchmark ini (bukan klaim tentang Kendal)." : "Keunggulan fitur berpandu teori TIDAK terbukti, jadi tidak dikirim."}`);
  if (w.nolVarians.length) t.push(`PERINGATAN: fitur tanpa variasi di data latih: ${w.nolVarians.join(", ")}; model tidak dapat belajar dari fitur itu.`);

  // ---- promosi dan lawan F8 ----
  const nKel = Object.keys(h.promosi).length;
  const hitung = (s: string) => Object.values(h.promosi).filter(x => x?.status === s).length;
  const nProm = hitung("dipromosikan");
  t.push(`Promosi: ${nProm} dari ${nKel} keluarga dipromosikan ke model, ${hitung("aturan")} memakai hitungan F8 karena tidak lulus syarat, ${hitung("data_kurang")} berstatus data kurang (< ${AMBANG_PROMOSI.nFasilitasMin} fasilitas).`);
  const kecilDariF8 = Object.values(h.perKeluarga).filter(v => v && v.metode[mm].mae < v.metode.f8_teralokasi.mae).length;
  const lulusF8 = Object.values(h.promosi).filter(x => x && x.nFasilitas >= AMBANG_PROMOSI.nFasilitasMin && x.maeF8 !== undefined && x.maeModel <= AMBANG_PROMOSI.rasioMae * x.maeF8).length;
  const besar = Object.values(h.promosi).filter(x => x && x.nFasilitas >= AMBANG_PROMOSI.nFasilitasMin).length;
  t.push(`Lawan yang bermakna adalah f8_teralokasi, angka yang tampil di aplikasi bila model tidak dipakai (aturan ahli 2SFCA menghitung kebutuhan ganda dan bukan fallback yang dikirim). MAE keseluruhan: model ${f4(k[mm].mae)} vs F8 teralokasi ${f4(k.f8_teralokasi.mae)} (${k[mm].mae < k.f8_teralokasi.mae ? `model ${persen((k.f8_teralokasi.mae - k[mm].mae) / k.f8_teralokasi.mae)} lebih kecil` : `model ${persen((k[mm].mae - k.f8_teralokasi.mae) / k.f8_teralokasi.mae)} lebih besar`}). Model lebih kecil galatnya daripada F8 pada ${kecilDariF8} dari ${nKel} keluarga; selisih itu mencapai ambang ${angkaId(AMBANG_PROMOSI.rasioMae, 2)} × pada ${lulusF8} dari ${besar} keluarga yang cukup besar.`);
  t.push(nProm === 0
    ? `Tidak ada keluarga yang lolos (0 dari ${nKel}): permainan memakai hitungan F8 teralokasi untuk semua keluarga, dan model belajar-mesin hanya tampil sebagai pembanding di kartu model. Itu hasil yang jujur dari aturan yang ketat: model hanya dipakai bila terbukti lebih baik daripada hitungan F8 yang sebenarnya tampil, pada keadaan dasar maupun keseluruhan, stabil pada semua ulangan, dan tidak bertentangan dengan F8. Lebih baik tak ada keluarga dipromosikan daripada klaim yang lemah. Tingkat pemakaian benchmark dijangkarkan pada F8, jadi F8 punya keunggulan struktural pada TINGKAT; keunggulan model hanya dapat datang dari sebaran antar-fasilitas.`
    : nProm <= 2
    ? `Hampir tak ada keluarga yang lolos (${nProm} dari ${nKel}); itu hasil yang jujur dari aturan yang ketat: model hanya dipakai bila terbukti lebih baik daripada hitungan F8 yang sebenarnya tampil, pada keadaan dasar maupun keseluruhan, stabil pada semua ulangan, dan tidak bertentangan dengan F8. Lebih baik sedikit keluarga dipromosikan daripada klaim yang lemah. Tingkat pemakaian benchmark dijangkarkan pada F8, jadi F8 punya keunggulan struktural pada TINGKAT; keunggulan model hanya dapat datang dari sebaran antar-fasilitas.`
    : `${nProm} dari ${nKel} keluarga lolos semua syarat. Tingkat pemakaian benchmark dijangkarkan pada F8, jadi F8 punya keunggulan struktural pada TINGKAT; keunggulan model datang dari sebaran antar-fasilitas yang dibangkitkan generator sintetis, bukan dari pemakaian nyata.`);
  const kalah = Object.values(h.perKeluarga).filter(v => v && v.metode[mm].mae > v.metode.aturan_ahli.mae).length;
  if (kalah > 0) t.push(`Pada ${kalah} dari ${nKel} keluarga MAE model terkirim LEBIH BESAR daripada aturan ahli (2); angka per keluarga ada di tabel.`);
  if (k.aturan_terkalibrasi.mae < k[mm].mae) t.push(`DIAGNOSTIK: aturan ahli dengan satu skala per keluarga (MAE ${f4(k.aturan_terkalibrasi.mae)}) lebih baik daripada model (MAE ${f4(k[mm].mae)}); keunggulan model atas aturan ahli bawaan sebagian berasal dari skala τ_f yang tidak terkalibrasi.`);
  else t.push(`DIAGNOSTIK: aturan ahli dengan satu skala per keluarga (MAE ${f4(k.aturan_terkalibrasi.mae)}) tidak mengalahkan model (MAE ${f4(k[mm].mae)}); aturan ahli bawaan (MAE ${f4(k.aturan_ahli.mae)}) kalah ${persen((k.aturan_ahli.mae - k[mm].mae) / k.aturan_ahli.mae)} dari model.`);
  t.push(`Acuan tanpa struktur: konstanta rata-rata per keluarga memberi MAE ${f4(k.rata_rata_keluarga.mae)}; model terkirim ${f4(k[mm].mae)} (${k[mm].mae <= k.rata_rata_keluarga.mae ? `${persen((k.rata_rata_keluarga.mae - k[mm].mae) / k.rata_rata_keluarga.mae)} lebih baik` : `${persen((k[mm].mae - k.rata_rata_keluarga.mae) / k.rata_rata_keluarga.mae)} lebih buruk`}).`);
  if (k.aturan_ahli.mae > k.rata_rata_keluarga.mae) t.push(`Aturan ahli bawaan (MAE ${f4(k.aturan_ahli.mae)}) LEBIH BURUK daripada konstanta rata-rata per keluarga (MAE ${f4(k.rata_rata_keluarga.mae)}): pada benchmark ini 2SFCA dengan τ_f asumsi tidak memberi informasi di atas rata-rata; karena itu F8 teralokasi, bukan aturan ahli, yang dipakai sebagai lawan promosi.`);
  const tk = h.takTerlayani.keseluruhan;
  if (tk.aturan_ahli.mae > 3 * tk[mm].mae) t.push(`Rasio tak-terlayani: MAE aturan ahli ${dk(tk.aturan_ahli.mae, 2)} jauh di atas model ${dk(tk[mm].mae, 2)}; selisih besar ini mencerminkan skala τ_f (parameter.ts, asumsi) yang tidak terkalibrasi terhadap kapasitas bawaan, bukan keunggulan struktur model. MAE F8 teralokasi pada rasio tak-terlayani: ${dk(tk.f8_teralokasi.mae, 2)}.`);
  const cov = k[mm].cakupan as number, se = k[mm].cakupanSe, cf8 = k.f8_teralokasi;
  const pm = (m: Metrik) => `${persen(m.cakupan as number)}${typeof m.cakupanSe === "number" ? ` ± ${dk(100 * m.cakupanSe, 1)} poin (galat baku sadar-klaster, selang 95% ${persen((m.cakupanCi95 as [number, number])[0])}–${persen((m.cakupanCi95 as [number, number])[1])})` : ""}`;
  t.push(`Cakupan interval 80% pada validasi silang BERSARANG (kuantil dari residu kecamatan lain; model tak pernah melihat kecamatan uji), diukur pada interval berbentuk sama dengan yang tampil: model terkirim ${pm(k[mm])}; aturan F8 teralokasi ${pm(cf8)}. Model terkirim ${cov < JENDELA_TERKALIBRASI[0] ? "di bawah" : cov > JENDELA_TERKALIBRASI[1] ? "di atas" : "di dalam"} jendela terkalibrasi [${persen(JENDELA_TERKALIBRASI[0], 0)}; ${persen(JENDELA_TERKALIBRASI[1], 0)}]${memenuhiNominal(cov, se, 1 - h.konfig.alpha) === true ? "; target 80% tidak dapat ditolak dalam toleransi sampling" : "; target 80% TIDAK tercapai dalam toleransi sampling"}. Keluarga dengan < ${AMBANG_PROMOSI.nFasilitasMin} fasilitas memakai lebar konservatif (data kurang) dan tidak disebut terkalibrasi; cakupannya tak terhitung bila unit ujinya < ${AMBANG_UNIT_UJI_MIN}, selain itu dilaporkan dengan selang Wilson yang lebar, bukan galat baku klaster yang menipu (mis. "100 % ± 0 poin") pada klaster sedikit.`);
  const m = h.monotonisitas.keseluruhan[mm], lain: MetodeModel = mm === "gbdt_dasar" ? "gbdt_dasar_teori" : "gbdt_dasar";
  t.push(`Monotonisitas (pemakaian absolut seharusnya tidak turun saat kapasitas dinaikkan): model terkirim turun pada ${m.turun} dari ${m.pasangan} pasangan (${dk(m.persenTurun, 2)}%); konfigurasi lain ${dk(h.monotonisitas.keseluruhan[lain].persenTurun, 2)}%. Pohon tidak dipaksa monoton; aturan ahli monoton menurut konstruksi, F8 teralokasi turun pada ${h.monotonisitas.keseluruhan.f8_teralokasi.turun} pasangan (terukur).`);
  if (h.ablasi) {
    const a = h.ablasi.hapusKelompok;
    const merugikan = a.filter(x => x.deltaMae < -AMBANG_ABLASI_BERGUNA), netral = a.filter(x => Math.abs(x.deltaMae) <= AMBANG_ABLASI_BERGUNA);
    const terburuk = [...a].sort((x, y) => y.deltaMae - x.deltaMae)[0];
    t.push(`Ablasi (dari model penuh (4)): menghapus "${terburuk.kelompok}" paling merugikan (ΔMAE +${f4(terburuk.deltaMae)}).${merugikan.length ? ` Menghapus ${merugikan.map(x => `${x.kelompok} (${f4(x.deltaMae)})`).join(", ")} justru MENURUNKAN MAE, jadi fitur itu merugikan pada benchmark ini.` : ""}${netral.length ? ` Menghapus ${netral.map(x => x.kelompok).join(", ")} mengubah MAE tidak lebih dari ${f4(AMBANG_ABLASI_BERGUNA)} (tidak terbukti berguna).` : ""} ${mm === "gbdt_dasar" ? "Karena itu fitur berpandu teori tidak dikirim." : "Ablasi dihitung dari model penuh yang dikirim."}`);
  }
  const kb = h.kelayakanBatas[mm];
  t.push(`Kelayakan batas: ${kb.diklipAtas} dari ${kb.nPrediksi} prediksi model terkirim melampaui 1,1×kapasitas dan dijepit; ${kb.diklipBawah} di bawah 0 dijepit.`);
  if (w.dataKurangDunia.length) t.push(`Keluarga dengan data kurang di dunia Kendal (kurang dari ${AMBANG_DATA_KURANG} fasilitas berkapasitas): ${w.dataKurangDunia.join(", ")}; tidak diikutkan dalam rata-rata lintas keluarga.`);
  return t;
}

/** Ringkasan jujur tentang apa yang benar-benar dipelajari model, seluruhnya diturunkan dari angka ablasi dan perbandingan, bukan klaim tetap. */
function apaYangDipelajari(h: HasilEvaluasi, lintas: LintasBenih[], pilihan: HasilPemilihan): string[] {
  const t: string[] = [];
  if (h.ablasi) {
    const urut = [...h.ablasi.hapusKelompok].sort((a, b) => b.deltaMae - a.deltaMae);
    const berguna = urut.filter(x => x.deltaMae > AMBANG_ABLASI_BERGUNA);
    t.push(`Kelompok fitur yang terbukti dipakai (menghapusnya menaikkan MAE lebih dari ${f4(AMBANG_ABLASI_BERGUNA)}, dari model penuh (4)): ${berguna.length ? berguna.map(x => `${x.kelompok} (+${f4(x.deltaMae)})`).join("; ") : "tidak ada"}.`);
    const tak = urut.filter(x => x.deltaMae <= AMBANG_ABLASI_BERGUNA);
    if (tak.length) t.push(`Kelompok fitur yang tidak terbukti berguna di benchmark ini: ${tak.map(x => `${x.kelompok} (${x.deltaMae >= 0 ? "+" : "−"}${f4(Math.abs(x.deltaMae))}${x.deltaMae < -AMBANG_ABLASI_BERGUNA ? ", merugikan" : ""})`).join("; ")}.`);
    const teoriBerguna = berguna.filter(x => x.tipe === "teori").length, teoriSemua = h.ablasi.hapusKelompok.filter(x => x.tipe === "teori").length;
    t.push(`${teoriBerguna} dari ${teoriSemua} kelompok fitur berpandu teori terbukti dipakai; ${berguna.filter(x => x.tipe === "dasar").length} dari ${h.ablasi.hapusKelompok.filter(x => x.tipe === "dasar").length} kelompok fitur dasar.`);
  }
  t.push(`Konfigurasi fitur terkirim: ${pilihan.konfigurasi === "dasar" ? "fitur dasar saja" : "fitur dasar + berpandu teori"}. Fitur berpandu teori lebih baik lebih dari 2 % pada ${pilihan.jumlahMelebihiAmbang} dari ${lintas.length} validasi silang; klaim superioritas ${pilihan.terpilih === "gbdt_dasar_teori" ? "hanya berlaku untuk benchmark sintetis ini" : "tidak dibuat"}.`);
  t.push("Yang dipelajari adalah fungsi dari kapasitas, kepadatan penduduk sasaran per pita waktu, dan jumlah pesaing dekat" + (pilihan.konfigurasi === "dasar" ? "" : ", ditambah keluaran 2SFCA") + " ke rasio pemakaian pada dunia sintetis yang dibangkitkan pembangkit tersembunyi. Itu bukan perilaku pemakaian nyata Kendal.");
  return t;
}

function bangunKartu(world: World, ds: Dataset, h: HasilEvaluasi, meta: MetaBerkas,
  akhir: {
    nLatihAkhir: number; nKalibrasiAkhir: number; nFasilitasKalibrasiAkhir: number; kalModel: KalibrasiKlaster; kalAturan: KalibrasiKlaster; kalF8: KalibrasiKlaster;
    stabilitas: Record<string, Stabilitas>; batasAmati: number; konformal: ArtefakModel["konformal"];
    kuantilSendiri: string[]; lintasBenih: LintasBenih[]; kesesuaian: Partial<Record<Family, KesesuaianF8 & { dilewati: number }>>; nolVarians: string[]; benihFold: number[]; benihDunia: number[];
    cakupanModel: CakupanPerKeluarga; cakupanAturan: CakupanPerKeluarga; cakupanF8: CakupanPerKeluarga; pilihan: HasilPemilihan; metodeModel: MetodeModel; skema: BahanSkema;
  }): KartuModel {
  const mm = akhir.metodeModel;
  const nFasKel: Record<string, number> = {};
  for (const f of FAMILIES) { const v = ds.ringkasan.perKeluarga[f]; if (v) nFasKel[f] = v.nFasilitas; }
  const perKel: Record<string, unknown> = {};
  for (const f of FAMILIES) {
    const v = h.perKeluarga[f]; if (!v) continue;
    const klaimF = klaimDariMetrik(v.metode[mm], !akhir.kuantilSendiri.includes(f));
    perKel[f] = {
      n_fasilitas: v.nFasilitas, n_sampel: v.nSampel,
      metode: tabelMetode(v.metode),
      // angka cakupan di `metode` adalah nilai mentah (deskripsi); hanya bila cakupan_dapat_diklaim ia boleh dikutip sebagai ukuran ketepatan
      cakupan_dapat_diklaim: klaimF.dapatDiklaim, n_unit_uji: klaimF.nUnit,
      tak_terlayani_mae: Object.fromEntries(METODE_EVAL.map(m => [m, (h.takTerlayani.perKeluarga[f] as Record<MetodeEval, Metrik>)[m].mae])),
      monotonisitas: h.monotonisitas.perKeluarga[f] ?? null,
    };
  }
  const dataDunia = dataKeluarga(world), ringData = ringkasanData(world);
  const dataKurangDunia = Object.values(dataDunia).filter(d => d.dataKurang && d.nFasilitas > 0).map(d => `${d.family} (${d.nFasilitas})`);
  const benihTotal = 1 + akhir.benihDunia.length;
  const statusPromosi = (s: string) => Object.values(h.promosi).filter(p => p?.status === s).length;
  const nominal = 1 - h.konfig.alpha;
  const spasialKartu = strategiSpasial(h.skemaLipatan.strategi);
  const namaUlangan = spasialKartu ? "pembagian blok spasial diputar" : "pembagian kecamatan ACAK";
  const radiusPilih = ds.konfig.radiusPilihMenit;

  // ---- kalibrasi interval: cakupan (dengan galat baku) tiap sumber interval, keseluruhan dan per keluarga ----
  const ringkasCov = (m: Metrik) => ({
    n: m.n, cakupan: m.cakupan, galat_baku: m.cakupanSe ?? null, selang_95: m.cakupanCi95 ?? null, klaster_galat_baku: m.klasterSe ?? null, n_klaster_galat_baku: m.nKlasterSe ?? null,
    lebar_rata: m.lebarRata, memenuhi_nominal_dalam_toleransi: memenuhiNominal(m.cakupan, m.cakupanSe, nominal),
  });
  /** Cakupan bila interval dijepit di 1,1 seperti sebelumnya (hanya untuk transparansi: sampel di atas 1,1 tidak mungkin tercakup). */
  const cakupanJepit11 = (m: MetodeEval) => hitungMetrik(h.mentah.y, h.mentah.prediksiY[m], h.mentah.qY[m], { batasAtas: BATAS_PAKAI }).cakupan;
  const bagianTinggi = Array.from(h.mentah.y).filter(v => v > BATAS_PAKAI).length / Math.max(1, h.mentah.y.length);
  const barisKeluarga = (f: Family) => {
    const rujuk = (kal: KalibrasiKlaster, cv: CakupanPerKeluarga, kf: KonformalArtefak, sumber: SumberInterval) => {
      const e = kal.perKelompok[f], c = cv[f], iv = bangunInterval(kf, f, 0.5, akhir.batasAmati, sumber), kl = c?.klaim;
      return {
        status: iv.status, label: iv.label, terkalibrasi: iv.terkalibrasi, q: e?.q ?? null, n_fasilitas_kalibrasi: e?.nKlaster ?? 0, level_kuantil: e?.level ?? null, status_kuantil: e?.status ?? "tanpa_data",
        // cakupan, galat_baku, dan selang_95 hanya terisi bila boleh diklaim (unit uji ≥ ambang); selain itu null, bukan "100 % ± 0 poin"
        cakupan: kl?.cakupan ?? null, galat_baku: kl?.se ?? null, selang_95: kl?.ci95 ?? null, klaster_galat_baku: c?.klaster ?? null,
        memenuhi_nominal_dalam_toleransi: kl ? memenuhiNominalKlaim(kl, nominal) : null,
        // bidang klaim cakupan (baru): UI membaca ini untuk menulis "tak terhitung" beserta alasannya
        cakupan_dapat_diklaim: kl?.dapatDiklaim ?? false,
        alasan_tak_terhitung: kl ? kl.alasan : "Tidak ada kasus uji untuk jenis layanan ini, jadi cakupan tak dapat dihitung.",
        ambang_n_min: AMBANG_UNIT_UJI_MIN, n_unit_uji: kl?.nUnit ?? null, metode_selang: kl?.metode ?? null, cakupan_mentah: c?.cakupan ?? null,
      };
    };
    const prom = h.promosi[f];
    const tampil: SumberInterval = prom?.sumber === "model" ? "model_gbdt" : "aturan_f8";
    return {
      n_fasilitas: nFasKel[f] ?? 0, status_promosi: prom?.status ?? "tanpa_data", interval_tampil: tampil,
      model: rujuk(akhir.kalModel, akhir.cakupanModel, akhir.konformal.model, "model_gbdt"),
      aturan_f8: rujuk(akhir.kalF8, akhir.cakupanF8, akhir.konformal.f8!, "aturan_f8"),
      aturan_ahli_2sfca: rujuk(akhir.kalAturan, akhir.cakupanAturan, akhir.konformal.aturan, "aturan_2sfca"),
    };
  };
  const barisSemua = Object.fromEntries(FAMILIES.map(f => [f, barisKeluarga(f)])) as Record<Family, ReturnType<typeof barisKeluarga>>;
  const statusTampil = FAMILIES.map(f => { const b = barisSemua[f]; return b.interval_tampil === "model_gbdt" ? b.model.status : b.aturan_f8.status; });
  const hitungStatus = (s: string) => statusTampil.filter(x => x === s).length;
  const hitungTakTerhitung = FAMILIES.filter(f => { const b = barisSemua[f]; return !(b.interval_tampil === "model_gbdt" ? b.model : b.aturan_f8).cakupan_dapat_diklaim; }).length;
  const covF8 = h.keseluruhan.f8_teralokasi, covMod = h.keseluruhan[mm];
  const fraksi = (m: Metrik) => `${persen(m.cakupan as number)}${typeof m.cakupanSe === "number" ? ` ± ${dk(100 * m.cakupanSe, 1)} poin` : ""}`;
  const kartu: KartuModel = {
    versi: 1,
    judul: "Kartu model pemakaian fasilitas, Ruang simulasi Kendal",
    pernyataan_wajib: PERNYATAAN_SINTETIS,
    kejujuran_benchmark: {
      ringkasan_awam: "Model pembelajaran mesin di sini dilatih dan diuji pada dunia BUATAN (benchmark sintetis): pemakaian fasilitasnya dibangkitkan dari aturan tersembunyi, bukan diamati dari catatan pemakaian nyata di Kendal. Hasil ujinya membuktikan bahwa CARA validasinya bekerja (uji per kecamatan, rentang ketidakpastian yang dikalibrasi, aturan promosi yang ketat), bukan bahwa angkanya tepat untuk Kendal. Untuk keputusan di Kendal pakai hitungan F8 (kebutuhan dibagi kapasitas) beserta rentang ketidakpastiannya; angka model, bila tampil, hanya contoh cara kerja metode; model baru boleh menggantikannya hanya bila terbukti lebih baik pada catatan pemakaian nyata dari dinas pemilik layanan.",
      jenis_bukti: "bukti METODOLOGI pada benchmark sintetis (hukum gravitasi tersembunyi); BUKAN bukti kinerja pada data pemakaian nyata Kendal",
      bukti_yang_diberikan: [
        spasialKartu
          ? `Pengujian per blok kecamatan yang kompak secara geografis, dengan penyangga ${angkaId(h.skemaLipatan.penyanggaKm, 1)} km antara blok uji dan data latih, dan kalibrasi interval bersarang berjalan tanpa kebocoran label (diuji: mengubah label sebuah lipatan uji tidak mengubah prediksi maupun interval lipatan itu; mengubah label fasilitas di zona penyangga tidak mengubah prediksi lipatan uji), dan hasilnya dapat diulang bit demi bit. Penyangga lebih kecil daripada jangkauan fitur, jadi sisa kebocoran tepi masih mungkin (lihat validasi.keterbatasan_kebocoran).`
          : `Pengujian per kecamatan dan kalibrasi interval bersarang berjalan tanpa kebocoran label (diuji: mengubah label sebuah lipatan uji tidak mengubah interval lipatan itu), dan hasilnya dapat diulang bit demi bit.`,
        `Pada benchmark sintetis ini, rentang 80% yang dikalibrasi memuat nilai benchmark pada kecamatan baru dengan cakupan ${fraksi(covMod)} untuk model terkirim dan ${fraksi(covF8)} untuk aturan F8 teralokasi (nominal ${persen(nominal, 0)}; diukur pada kecamatan yang tidak ikut melatih maupun mengkalibrasi).`,
        `Aturan promosi sebelas butir diterapkan apa adanya: ${statusPromosi("dipromosikan")} dari ${Object.keys(h.promosi).length} keluarga dipromosikan ke model; sisanya memakai hitungan F8 dengan rentang kalibrasi.`,
      ],
      bukti_yang_tidak_diberikan: [
        "Tidak ada bukti bahwa model maupun hitungan F8 akurat pada pemakaian nyata fasilitas Kendal: 'kebenaran' dalam semua angka kartu ini adalah keluaran generator sintetis.",
        "Cakupan rentang 80% hanya berlaku di dunia sintetis ini; pada data nyata dapat berbeda, lebih sempit atau lebih lebar.",
        "Keunggulan model atas F8 pada satu keluarga berarti model menirukan generator sintetis lebih baik, bukan bahwa pola itu ada di Kendal.",
      ],
      syarat_promosi_pada_data_nyata: [
        "Catatan pemakaian nyata per fasilitas (mis. siswa aktif, kunjungan pasien, pengunjung) dari dinas pemilik layanan, untuk periode yang jelas dan satuan yang sama dengan kapasitas.",
        `Sedikitnya ${AMBANG_PROMOSI.nFasilitasMin} fasilitas per keluarga layanan, dari beberapa kecamatan, dengan kapasitas terukur (bukan kapasitas asumsi).`,
        `Latih ulang dan uji dengan prosedur yang sama pada data nyata itu: validasi silang per kecamatan, kalibrasi interval bersarang, dan sebelas syarat promosi (termasuk cakupan ∈ [${angkaId(JENDELA_TERKALIBRASI[0], 2)}; ${angkaId(JENDELA_TERKALIBRASI[1], 2)}] dengan galat baku). Ambang tidak boleh dilonggarkan setelah hasilnya dilihat.`,
        "Sebelum itu terpenuhi: model hanya pembanding, angka untuk keputusan tetap F8, dan model tidak boleh dilatih pada data sintetis lalu diklaim untuk Kendal.",
      ],
      penggunaan_untuk_kebijakan: [
        "Gunakan hitungan F8 untuk membaca sebab-akibat (apa yang terjadi pada beban fasilitas bila kapasitas, jarak, atau penduduk berubah); rentang ketidakpastiannya menunjukkan seberapa jauh pemakaian di dunia benchmark dapat menyimpang dari hitungan itu: indikatif, bukan prakiraan kunjungan.",
        "Keluarga berstatus data kurang: rentang sengaja lebar dan tanpa klaim cakupan; bacalah sebagai 'belum dapat ditentukan', bukan 'akurat'.",
        "Jangan mengutip angka model atau rentangnya sebagai pemakaian nyata di Kendal.",
      ],
      yang_sudah_siap: "Alur kerja (pembangkit benchmark, validasi silang per kecamatan, kalibrasi interval bersarang, aturan promosi, kartu model) sudah siap dijalankan ulang pada data pemakaian nyata dari dinas; yang belum ada adalah datanya.",
    },
    target: {
      utama: "rasio pemakaian y = O_j / C_j (bebas satuan; O_j pemakaian teramati sintetis dalam satuan kapasitas keluarga, C_j kapasitas efektif)",
      kedua: "rasio tak-terlayani U_j / C_j dengan U_j = max(0, V_j − C_j)",
      interval: `konformal ${persen(1 - h.konfig.alpha, 0)}, simetris ŷ ± q lalu dijepit ke [0; batasAmati ${angkaId(akhir.batasAmati, 3)}] (batasAmati = rasio tertinggi teramati di data, bukan 1,1; pemakaian teramati dapat melampaui 1,1 karena galat ε). q = kuantil residu mutlak luar-lipatan validasi silang SELURUH kecamatan pada level ⌈(nc+1)(1−α)⌉/nc, nc = jumlah FASILITAS (unit independen: sampel satu fasilitas berkorelasi, jadi jumlah fasilitas, bukan sampel, yang menentukan level). KUANTIL PER KELUARGA (Mondrian) hanya untuk keluarga dengan ≥ ${AMBANG_PROMOSI.nFasilitasMin} fasilitas (${akhir.kuantilSendiri.length} keluarga: ${akhir.kuantilSendiri.join(", ") || "tidak ada"}); keluarga lain: DATA KURANG, lebar = max(kuantil global, residu terbesar keluarga itu), sengaja konservatif dan tanpa klaim cakupan (ditandai jatuhKeGlobal dan status konservatif di artefak). Interval ada untuk SETIAP keluarga dan setiap sumber angka: model terkirim (hanya keluarga dipromosikan), aturan F8 teralokasi (angka yang tampil untuk keluarga lain), dan aturan ahli 2SFCA. Validasi silang BERSARANG (skema lipatan: lihat skema_lipatan): kuantil lipatan uji f dari residu semua lipatan lain g ≠ f, tiap residu dari model yang dilatih tanpa lipatan g dan f (dan, pada skema spasial, tanpa fasilitas dalam penyangga di sekitar g); cakupan diukur pada interval berbentuk sama dengan yang dikirim. Cakupan per keluarga yang tampil di UI (cakupanKirim) adalah cakupan validasi silang di bawah aturan ini; interval disebut terkalibrasi hanya bila keluarga punya kuantil sendiri DAN cakupan itu ∈ [${angkaId(JENDELA_TERKALIBRASI[0], 2)}; ${angkaId(JENDELA_TERKALIBRASI[1], 2)}]`,
      pertanyaan: "Berapa pemakaian dan kebutuhan tak terlayani sebuah fasilitas bila kapasitas, jam, dan sebaran penduduk sekitar berubah?",
      batas_kelayakan: `prediksi pemakaian dijepit ke [0; ${angkaId(BATAS_PAKAI)}×kapasitas]`,
    },
    data: {
      berkas: meta.dunia.nama, sha256: meta.dunia.sha256, versi_dunia: world.versi, tahun_dasar: world.tahunDasar,
      jumlah_zona: world.zones.length, jumlah_fasilitas: world.facilities.length, jumlah_kecamatan: ds.ringkasan.nKecamatan,
      fasilitas_per_keluarga_bersampel: nFasKel,
      kapasitas_dari_data: world.facilities.filter(f => f.statusKapasitas !== "asumsi").length,
      kapasitas_asumsi: world.facilities.filter(f => f.statusKapasitas === "asumsi").length,
      catatan: "Kapasitas berstatus asumsi memakai nilai bawaan per keluarga (parameter.ts); itu bukan fakta Kendal.",
      status_per_atribut: ringData.perAtribut, status_penduduk: ringData.penduduk,
      keluarga_data_kurang: dataKurangDunia, ambang_data_kurang: AMBANG_DATA_KURANG,
      penyaringan_sumber: world.catatan.filter(c => /^Penyaringan sumber|fasilitas ganda digabung|^Keluarga dengan data kurang/.test(c)),
    },
    versi_kode: { ...meta.versiKode, paket_parameter: PARAMETER_VERSI },
    dunia_sintetis: {
      deskripsi: "Benchmark sintetis tersembunyi: pilihan fasilitas gravitasi dengan parameter yang tidak diketahui pembelajar.",
      rumus: [
        "π_zj = a_zj / Σ_k a_zk ; a_zj = C_j^α · (H_j/8)^γ · exp(−t_zj·b_z/β*) , himpunan pilihan = fasilitas keluarga sama dalam ≤ " + ds.konfig.radiusPilihMenit + " menit, tetapi dibatasi jangkauan matriks waktu dunia (45 menit pada matriks jalan yang ada), sehingga yang berlaku adalah yang lebih kecil",
        "V_j = Σ_z D_zf · u_f · π_zj ; O_j = min(1,1·C_j, V_j)·(1+ε), ε ~ N(0, " + angkaId(ds.konfig.sdNoise) + ") terpotong ±3sd ; U_j = max(0, V_j − C_j)",
        "u_f dikalibrasi pada skenario dasar sehingga total V = ρ_f × total kapasitas keluarga f. Tingkat ρ_f DIANCHORKAN pada dunia: ρ_f = jepit(ρ̂_f × jitter_f; [" + daftarId(ds.konfig.prior.rhoJepit) + "]) dengan ρ̂_f = τ_f·Σ_j C_j·beban_j / Σ_j C_j (kebutuhan teralokasi F8 per kapasitas agregat keluarga f pada skenario dasar), jitter_f lognormal(0, " + angkaId(ds.konfig.prior.sdLogRho) + ") tersembunyi; skenario gangguan mengalikan tingkat itu dengan lognormal(0, " + angkaId(ds.konfig.prior.sdLogRhoSkenario) + ") tersembunyi. Hanya tingkat agregat yang dijangkarkan; sebaran spasial (α, γ, β*, hambatan) tetap tersembunyi dan berbeda dari F8",
      ],
      benih: ds.konfig.benih, jumlah_skenario_per_fasilitas: ds.konfig.nSkenario,
      skenario: {
        pengali_kapasitas: `log-seragam [${daftarId(ds.konfig.rentangPengaliKapasitas)}] per fasilitas`, pengali_permintaan: `seragam [${daftarId(ds.konfig.rentangPengaliPermintaan)}] per skenario × lognormal(0, ${angkaId(ds.konfig.sdPermintaanKecamatan)}) per kecamatan`,
        tambahan_jam: `peluang ${angkaId(ds.konfig.peluangTambahJam)}, seragam [${daftarId(ds.konfig.rentangTambahJam)}] jam; kapasitas efektif ×(1+efekJam·Δh/H). Jam buka BUKAN fitur model (data Kendal tidak memuat jam); jam hanya memengaruhi kapasitas efektif (yang terlihat model) dan daya tarik tersembunyi (H/8)^γ (yang tidak terlihat model)`, skenario_0: "dasar tanpa gangguan",
        catatan: "Dalam satu skenario semua fasilitas keluarga diganggu serentak dan independen; sampel satu fasilitas tersebar di K skenario.",
      },
      prior_parameter_tersembunyi: ds.konfig.prior,
      parameter_terwujud: {
        keluarga: Object.fromEntries(FAMILIES.filter(f => ds.parameter.keluarga[f]).map(f => [f, ds.parameter.keluarga[f]])),
        hambatan_kecamatan: ds.parameter.hambatanKecamatan,
      },
      penguncian: "Prior dan benih ditetapkan di KONFIG_SINTETIS_BAWAAN. Perubahan dibuat SESUDAH tinjauan menemukan kelemahan, bukan sebelum evaluasi pertama, dan harus dibaca demikian: (1) tingkat ρ_f diubah dari acak [0,8; 1,2] menjadi jangkar F8 (karena acak itu membuat model dan F8 memberi beban bertentangan, mis. 0,82 vs 0,39 pada pelayanan sosial); (2) syarat promosi dasar-saja, konstanta rata-rata, dan kesesuaian F8 ditambahkan sesudah melihat hasil; (3) uji kestabilan lintas benih dunia ditambahkan karena satu benih lain membalik dua keputusan; (4) pembanding f8_teralokasi, pemilihan konfigurasi fitur lewat validasi silang, dan ulangan pembagian lipatan acak yang sungguh berbeda ditambahkan sesudah tinjauan menemukan bahwa model yang dikirim bukan yang terbaik, aturan ahli bukan fallback yang dikirim, dan ulangan lipatan lama identik dengan yang utama. Prior bentuk spasial (α, γ, β*, hambatan) dan benih bawaan tidak diubah setelah evaluasi. Klaim 'tidak disetel' tidak dapat dibuktikan dari berkas; hanya riwayat versi yang dapat memeriksanya.",
      jumlah_sampel: ds.ringkasan.nSampel, jumlah_fasilitas_bersampel: ds.ringkasan.nFasilitas,
    },
    model: {
      jenis: "GBDT kerugian kuadrat, TypeScript murni",
      hiperparameter: { ...OPSI_GBDT_BAWAAN, ...h.konfig.gbdt }, fitur_dasar: [...NAMA_DASAR], fitur_teori: [...NAMA_TEORI],
      konfigurasi_fitur: {
        terpilih: akhir.pilihan.konfigurasi, nama: NAMA_PENDEK[mm],
        fitur_dipakai: akhir.pilihan.konfigurasi === "dasar" ? [...NAMA_DASAR] : [...NAMA_DASAR, ...NAMA_TEORI],
        aturan: `Kandidat tetap dua: (3) fitur dasar, (4) dasar + berpandu teori. (4) dikirim hanya bila MAE keseluruhan luar-lipatannya lebih baik lebih dari ${persen(AMBANG_PERBAIKAN_TEORI, 0)} dibanding (3) pada SEMUA validasi silang (utama, ulangan ${namaUlangan}, dunia sintetis berbenih lain); selain itu (3). Aturan ini ditulis sebelum hasil akhir dilihat dan dipakai juga untuk klaim keunggulan fitur teori.`,
        ambang_perbaikan: AMBANG_PERBAIKAN_TEORI, dipaksa: akhir.pilihan.dipaksa === true,
        per_ulangan: akhir.pilihan.perUlangan.map(u => ({ jenis: u.jenis, label: u.label, mae_dasar: u.maeDasar, mae_dasar_teori: u.maeDasarTeori, perbaikan_relatif: u.perbaikanRelatif, melebihi_ambang: u.melebihiAmbang })),
        jumlah_melebihi_ambang: akhir.pilihan.jumlahMelebihiAmbang, jumlah_ulangan: akhir.pilihan.perUlangan.length,
        keterbatasan: "Pemilihan memakai validasi silang yang sama dengan yang melaporkan kinerja, jadi MAE model terpilih sedikit optimistis; hanya dua kandidat dan aturan satu arah yang konservatif (fitur tambahan harus terbukti), sehingga optimisme itu kecil dan tidak menguntungkan fitur tambahan. Subset fitur teori (mis. tanpa R_j) sengaja tidak dicari karena ablasi sudah dilihat dan pencarian lanjutan akan menyetel pada lipatan uji.",
      },
      model_akhir: {
        fitur: akhir.pilihan.konfigurasi === "dasar" ? "dasar saja (metode 3)" : "dasar + berpandu teori (metode 4)", n_latih: akhir.nLatihAkhir, n_residu_kalibrasi: akhir.nKalibrasiAkhir,
        skema: "dilatih pada semua sampel; interval dari residu luar-lipatan validasi silang seluruh kecamatan (level dari jumlah fasilitas); kinerja DILAPORKAN dari validasi silang, bukan dari model akhir. Cakupan model akhir sendiri tidak diukur pada data terpisah; model akhir dilatih pada lebih banyak data daripada model validasi silang, jadi intervalnya cenderung sedikit konservatif. Pada skema spasial, residu validasi silang berasal dari model yang tak melihat blok uji maupun fasilitas di sekitarnya (penyangga), sehingga interval mencerminkan prakiraan untuk WILAYAH BARU dan cenderung terlalu lebar untuk fasilitas baru yang berdekatan dengan fasilitas lama.",
        stabilitas_promosi: akhir.stabilitas,
        konformal_model: akhir.kalModel, konformal_aturan: akhir.kalAturan, konformal_f8: akhir.kalF8,
      },
      fitur_nol_varians: akhir.nolVarians,
      fitur_dibuang: [{ nama: "durasi_jam", alasan: "Tak satu pun fasilitas di dunia Kendal punya data jam buka, jadi pada pemakaian di game nilainya selalu 8 (nol varians); ablasi menunjukkan ΔMAE ≈ 0. Pengaruh tambahan jam tetap masuk lewat kapasitas efektif." }],
      apa_yang_dipelajari: apaYangDipelajari(h, akhir.lintasBenih, akhir.pilihan),
    },
    validasi: {
      skema: uraianSkema(h.skemaLipatan, h.konfig.nLipatan),
      jumlah_lipatan: h.konfig.nLipatan, alpha: h.konfig.alpha, lipatan: h.lipatan,
      jumlah_sampel: h.nSampel, jumlah_fasilitas: h.nFasilitas,
      keterbatasan_kebocoran: teksKebocoran(h.skemaLipatan, radiusPilih),
      ulangan: {
        jumlah_validasi_silang_total: akhir.lintasBenih.length,
        // nama kunci dipertahankan demi kompatibilitas pembaca lama; `jenis_pembagian` menyebut jenis sebenarnya (skema spasial: partisi spasial pada koordinat yang diputar)
        pembagian_lipatan_acak: { jenis_pembagian: spasialKartu ? "spasial_diputar" : "acak", jumlah: akhir.benihFold.length, benih: akhir.benihFold, terbukti_berbeda_dari_utama_dan_satu_sama_lain: true, data: "sama dengan utama (hanya pembagian kecamatan yang berbeda), jadi bukan bukti independen soal data", partisi: akhir.skema.ulangan },
        dunia_sintetis_lain: { jumlah: akhir.benihDunia.length, benih: akhir.benihDunia, data: "dunia sintetis baru (parameter tersembunyi dan skenario berbeda), geografi Kendal sama" },
        catatan: spasialKartu
          ? `Ulangan pembagian memakai partisi spasial pada koordinat yang DIPUTAR menurut benih (sudut = hash(benih)/2^32 × 90°) dan diterima hanya bila jarak partisinya ≥ ${angkaId(JARAK_PARTISI_MIN, 2)} (bagian pasangan kecamatan yang berubah status "satu blok") terhadap partisi utama dan ulangan lain; bentuk blok tetap kompak (keterhubungan tiap partisi dilaporkan pada semua_menyatu) dan penyangga dipilih otomatis per partisi (lihat skema_lipatan.ulangan). Jumlah partisi kecamatan berbeda: ${1 + akhir.benihFold.length}; jumlah dunia sintetis berbeda: ${benihTotal}. Semua dari satu geografi dan satu pembangkit.`
          : `Ulangan pembagian lipatan lama memakai selisih benih pada pembagian serakah dan menghasilkan partisi yang IDENTIK dengan yang utama; kini pembagian acak dengan partisi yang dibuktikan berbeda. Jumlah partisi kecamatan berbeda: ${1 + akhir.benihFold.length}; jumlah dunia sintetis berbeda: ${benihTotal}. Semua dari satu geografi dan satu pembangkit.`,
      },
    },
    skema_lipatan: kartuSkemaLipatan(h, akhir.skema.ulangan, radiusPilih),
    perbandingan_skema_lipatan: kartuPerbandingan(akhir.skema.perbandingan),
    perbandingan: {
      nama_metode: {
        ...NAMA_METODE,
        aturan_terkalibrasi: "Diagnostik: aturan ahli dengan satu skala per keluarga dicocokkan di data latih (bukan satu dari empat pembanding)",
        rata_rata_keluarga: "Diagnostik: konstanta rata-rata rasio pemakaian data latih per keluarga (acuan tanpa struktur; bukan satu dari empat pembanding)",
        f8_teralokasi: "Diagnostik: F8 teralokasi, rasio = min(1; τ × beban) dari kebutuhan yang dialokasikan antarfasilitas dibagi kapasitas; ANGKA YANG SEBENARNYA TAMPIL di aplikasi bila model tidak dipromosikan. 'Kebenaran' yang dibandingkan adalah benchmark sintetis, bukan pemakaian nyata",
      },
      metode_terkirim: mm,
      keseluruhan: tabelMetode(h.keseluruhan),
      per_keluarga: perKel,
      tak_terlayani: { keseluruhan_mae_rmse: Object.fromEntries(METODE_EVAL.map(m => [m, { mae: h.takTerlayani.keseluruhan[m].mae, rmse: h.takTerlayani.keseluruhan[m].rmse }])) },
    },
    ablasi: h.ablasi && {
      catatan: "Ablasi dihitung dari model penuh (4) dasar + berpandu teori, apa pun konfigurasi yang dikirim. ΔMAE negatif berarti menghapus kelompok itu MENURUNKAN galat (fitur merugikan).",
      referensi_dasar_teori: metrikRingkas(h.ablasi.referensi), tanpa_semua_fitur_teori: metrikRingkas(h.ablasi.tanpaTeori),
      hapus_kelompok: h.ablasi.hapusKelompok.map(g => ({ kelompok: g.kelompok, tipe: g.tipe, mae: g.metrik.mae, rmse: g.metrik.rmse, delta_mae_vs_penuh: g.deltaMae, mae_per_keluarga: g.perKeluargaMae })),
      grup_fitur: GRUP_FITUR.map(g => ({ kelompok: g.nama, tipe: g.kelompok, kolom: g.kolom })),
    },
    monotonisitas: {
      definisi: "Untuk tiap fasilitas uji pada skenario dasar, hanya kapasitasnya dinaikkan berurutan; pemakaian absolut = rasio × kapasitas; 'turun' bila pemakaian sesudah < sebelum. Dilaporkan, tidak dijanjikan nol.",
      pengali_kapasitas: h.konfig.pengaliMonotonisitas,
      keseluruhan: h.monotonisitas.keseluruhan,
    },
    kelayakan_batas: h.kelayakanBatas,
    promosi: {
      ambang: { ...AMBANG_PROMOSI, selisihF8Maks: SELISIH_F8_MAKS },
      ringkasan: { dipromosikan: statusPromosi("dipromosikan"), aturan: statusPromosi("aturan"), data_kurang: statusPromosi("data_kurang"), jumlah_keluarga: Object.keys(h.promosi).length },
      aturan_kestabilan: `Model dipromosikan hanya bila keputusan yang sama jatuh pada SEMUA ulangan: ${akhir.benihFold.length} ${namaUlangan} yang terbukti berbeda dari yang utama (benih ${akhir.benihFold.join(", ")}) dan ${akhir.benihDunia.length} dunia sintetis berbenih lain (${akhir.benihDunia.join(", ")}); model akhir tetap dari benih bawaan ${ds.konfig.benih}. Batas: hanya ${benihTotal} dunia sintetis dan ${1 + akhir.benihFold.length} partisi kecamatan, semuanya dari pembangkit dan geografi yang sama; lulus tidak berarti akurat di Kendal.`,
      daftar_syarat: DAFTAR_SYARAT.map(s => ({ id: s.id, judul: s.judul, kalimat_awam: s.kalimat, ambang: s.ambang, ambang_teks: s.ambangTeks, tahap: s.tahap })),
      per_keluarga: Object.fromEntries(FAMILIES.filter(f => h.promosi[f]).map(f => {
        const p = h.promosi[f]!;
        return [f, {
          status: p.status, sumber: p.sumber, n_fasilitas: p.nFasilitas, mae_model: p.maeModel, mae_aturan_ahli: p.maeAturan, mae_konstanta: p.maeRataRata ?? null, mae_f8_teralokasi: p.maeF8 ?? null,
          mae_dasar: p.dasar ? { model: p.dasar.maeModel, aturan_ahli: p.dasar.maeAturan, konstanta: p.dasar.maeRataRata, f8_teralokasi: p.dasar.maeF8 ?? null, n: p.dasar.n } : null,
          cakupan: p.cakupan, cakupan_dapat_diklaim: akhir.cakupanModel[f]?.klaim.dapatDiklaim ?? false, cakupan_terkalibrasi: akhir.konformal.model.terkalibrasi?.[f] ?? false, kestabilan: akhir.stabilitas[f] ?? null, kesesuaian_f8: akhir.kesesuaian[f] ?? null, alasan: p.alasan,
          syarat: p.syarat.map(s => ({ id: s.id, lulus: s.lulus, nilai: s.nilai, ambang: s.ambang, alasan: s.alasan })),
          ringkasan_awam: ringkasanAwam(p), data_kurang_hud: dataDunia[f].dataKurang,
        }];
      })),
    },
    kesesuaian_f8: {
      definisi: "Per keluarga: prakiraan model murni vs min(1; τ·beban F8 teralokasi) pada fasilitas dunia dasar (skenario dasar, kapasitas dan kebutuhan Kendal). Ukuran KONSISTENSI antar-angka, bukan akurasi; sebagian sampel dasar ikut melatih model akhir.",
      ambang_selisih_median: SELISIH_F8_MAKS,
      per_keluarga: akhir.kesesuaian,
    },
    cakupan_interval: {
      sumber: "validasi silang berkelompok BERSARANG (kuantil dari residu lipatan lain; model tak pernah melihat lipatan uji), pada interval berbentuk sama dengan yang ditampilkan; aturan kuantil sama dengan yang dikirim",
      jendela_terkalibrasi: [...JENDELA_TERKALIBRASI],
      keluarga_kuantil_sendiri: akhir.kuantilSendiri,
      model: Object.fromEntries(FAMILIES.filter(f => akhir.cakupanModel[f] !== undefined).map(f => [f, { cakupan: akhir.cakupanModel[f]!.klaim.cakupan, galat_baku: akhir.cakupanModel[f]!.klaim.se, cakupan_dapat_diklaim: akhir.cakupanModel[f]!.klaim.dapatDiklaim, terkalibrasi: akhir.konformal.model.terkalibrasi?.[f] ?? false, kuantil_global: !akhir.kuantilSendiri.includes(f), status_kuantil: akhir.kalModel.perKelompok[f]?.status ?? "tanpa_data" }])),
      aturan_ahli: Object.fromEntries(FAMILIES.filter(f => akhir.cakupanAturan[f] !== undefined).map(f => [f, { cakupan: akhir.cakupanAturan[f]!.klaim.cakupan, galat_baku: akhir.cakupanAturan[f]!.klaim.se, cakupan_dapat_diklaim: akhir.cakupanAturan[f]!.klaim.dapatDiklaim, terkalibrasi: akhir.konformal.aturan.terkalibrasi?.[f] ?? false, kuantil_global: !akhir.kuantilSendiri.includes(f), status_kuantil: akhir.kalAturan.perKelompok[f]?.status ?? "tanpa_data" }])),
      f8_teralokasi: Object.fromEntries(FAMILIES.filter(f => akhir.cakupanF8[f] !== undefined).map(f => [f, { cakupan: akhir.cakupanF8[f]!.klaim.cakupan, galat_baku: akhir.cakupanF8[f]!.klaim.se, cakupan_dapat_diklaim: akhir.cakupanF8[f]!.klaim.dapatDiklaim, terkalibrasi: akhir.konformal.f8?.terkalibrasi?.[f] ?? false, kuantil_global: !akhir.kuantilSendiri.includes(f), status_kuantil: akhir.kalF8.perKelompok[f]?.status ?? "tanpa_data" }])),
    },
    kalibrasi_interval: {
      skema: teksKalibrasiSkema(h.skemaLipatan),
      alpha: h.konfig.alpha, cakupan_nominal: nominal, jendela_terkalibrasi: [...JENDELA_TERKALIBRASI],
      unit_independen: "fasilitas",
      alasan_unit: "Sampel satu fasilitas (24 skenario) berkorelasi kuat, jadi kuantil biasa ⌈(n+1)(1−α)⌉ atas SAMPEL terlalu optimistis untuk fasilitas baru. Level kuantil memakai jumlah fasilitas nc: ⌈(nc+1)(1−α)⌉/nc, lalu diterapkan pada seluruh residu sampel keluarga itu; level naik sendiri bila fasilitas sedikit.",
      aturan_data_kurang: `Keluarga dengan < ${AMBANG_PROMOSI.nFasilitasMin} fasilitas (data kurang): lebar = max(kuantil global, residu terbesar keluarga itu bila kuantil sendiri tak terdefinisi); sengaja konservatif. Cakupan terukurnya TIDAK disebut terkalibrasi dan dilaporkan menurut aturan klaim cakupan di bawah: tak terhitung bila unit ujinya < ${AMBANG_UNIT_UJI_MIN}, selain itu selang Wilson (bukan galat baku klaster). Keluarga tanpa fasilitas di data kalibrasi memakai kuantil global (status tanpa_data).`,
      ambang_n_min: AMBANG_UNIT_UJI_MIN,
      aturan_klaim_cakupan: `Cakupan sebuah jenis layanan hanya boleh dikutip sebagai ukuran ketepatan bila ada sedikitnya ${AMBANG_UNIT_UJI_MIN} unit uji independen (klaster: kecamatan bila ≥ ${MIN_KECAMATAN_SE} kecamatan terlibat, selain itu fasilitas; sampel satu fasilitas berkorelasi). Di bawah itu statusnya "tak terhitung": cakupan_dapat_diklaim = false, alasan_tak_terhitung berisi sebabnya, dan cakupan, galat_baku, selang_95 berisi null (angka mentahnya ada di cakupan_mentah hanya sebagai deskripsi, bukan ukuran ketepatan; contoh yang dihindari: 3 fasilitas yang semuanya tercakup memberi "100 % ± 0 poin", presisi palsu). Jenis layanan dengan < ${AMBANG_PROMOSI.nFasilitasMin} fasilitas tetapi ≥ ${AMBANG_UNIT_UJI_MIN} unit uji dilaporkan dengan selang Wilson pada jumlah unit (metode_selang = "wilson", galat_baku = null); selang itu tidak runtuh menjadi nol saat semua unit tercakup. Jenis layanan ≥ ${AMBANG_PROMOSI.nFasilitasMin} fasilitas memakai galat baku sadar-klaster dan selang normal (metode_selang = "klaster_normal"); bila galat baku itu 0 atau tak terdefinisi, jatuh ke Wilson.`,
      bentuk_interval: `[max(0; ŷ−q); min(batasAmati; ŷ+q)] dengan batasAmati = ${angkaId(akhir.batasAmati, 3)} (rasio tertinggi teramati di data)`,
      batas_amati: akhir.batasAmati,
      penjepitan: {
        bagian_sampel_di_atas_batas_pakai: bagianTinggi,
        catatan: "Pemakaian teramati = min(1,1·C; V)(1+ε) dapat melampaui 1,1 karena ε. Interval yang dijepit di 1,1 (bentuk lama) tidak mungkin memuat sampel itu, sehingga cakupan nyatanya lebih rendah daripada cakupan |y−ŷ| ≤ q. Cakupan di kartu ini diukur pada bentuk interval yang ditampilkan (dijepit di batasAmati).",
        cakupan_bila_dijepit_1_1: { model: cakupanJepit11(mm), f8_teralokasi: cakupanJepit11("f8_teralokasi"), aturan_ahli: cakupanJepit11("aturan_ahli") },
      },
      per_lipatan: h.lipatan.map(l => ({ lipatan: l.lipatan, kecamatan_uji: l.kecamatanUji, n_uji: l.nUji, n_fasilitas_uji: l.nFasilitasUji, n_residu_kalibrasi: l.nKalibrasiBersarang, n_fasilitas_kalibrasi: l.nFasilitasKalibrasi, batas_amati: l.batasAmati, blok_pendamping: l.blokPendamping, n_fasilitas_latih: l.nFasilitasLatih, n_fasilitas_penyangga: l.nFasilitasPenyangga })),
      toleransi_sampling: `Cakupan diukur pada sampel terbatas yang terklaster; galat baku dihitung sadar-klaster (klaster kecamatan bila ≥ ${MIN_KECAMATAN_SE} kecamatan terlibat, selain itu klaster fasilitas), jadi lebih besar daripada galat baku sampel-independen. Cakupan dianggap memenuhi target nominal ${persen(nominal, 0)} dalam toleransi bila cakupan + 1,96 × galat baku ≥ ${angkaId(nominal, 2)} (memenuhi_nominal_dalam_toleransi); untuk selang Wilson, bila batas atas selang ≥ ${angkaId(nominal, 2)}; tak terhitung → null.`,
      keseluruhan: { model_terkirim: ringkasCov(covMod), aturan_f8: ringkasCov(covF8), aturan_ahli: ringkasCov(h.keseluruhan.aturan_ahli) },
      ringkasan_interval_tampil: { terkalibrasi: hitungStatus("terkalibrasi"), tidak_terkalibrasi: hitungStatus("tidak_terkalibrasi"), data_kurang: hitungStatus("data_kurang"), tanpa_data: hitungStatus("tanpa_data"), jumlah_keluarga: FAMILIES.length, cakupan_tak_terhitung: hitungTakTerhitung },
      per_keluarga: barisSemua,
    },
    temuan: [
      ...bangunTemuan(h, { kapasitasAsumsi: world.facilities.filter(f => f.statusKapasitas === "asumsi").length, fasilitas: world.facilities.length, pilihan: akhir.pilihan, metodeModel: mm, nolVarians: akhir.nolVarians, dataKurangDunia }),
      ...temuanSkema(akhir.skema.perbandingan),
    ],
    batas_penggunaan: [
      "Hanya menjawab respons relatif pemakaian terhadap perubahan kapasitas, jam, dan permintaan DI DALAM dunia benchmark sintetis ini.",
      "Tidak boleh dikutip sebagai estimasi pemakaian, kunjungan, atau kebutuhan nyata di Kendal. Benchmark sintetis tidak punya 'kebenaran' Kendal; semua MAE mengukur kemampuan menirukan generator sintetis.",
      "Prediksi model di luar rentang fitur latih per keluarga (pada kolom yang dipakai konfigurasi terkirim) tidak dipakai: model_luar_rentang menyala dan angka jatuh ke F8 teralokasi (atau aturan ahli bila fasilitas tak terjangkau F8); luar_cakupan hanya menyala pada angka aturan benchmark yang fiturnya di luar rentang, bukan pada angka F8 deterministik.",
      "Keluarga berstatus data_kurang atau aturan memakai hitungan F8 teralokasi (kebutuhan dibagi kapasitas, tanpa interval statistik) bila fasilitasnya terjangkau; hanya fasilitas yang tak terjangkau kebutuhan mana pun memakai aturan ahli 2SFCA dengan kernel asumsi (parameter.ts), yang berstatus asumsi.",
      "Interval 80 % adalah target nominal. Cakupan empiris per keluarga dari validasi silang BERSARANG (kuantil dari residu kecamatan lain, model tak pernah melihat kecamatan uji) ada di artefak (konformal.*.cakupanKirim, beserta galat baku cakupanSe) dan di bagian kalibrasi_interval kartu ini; disebut terkalibrasi hanya bila keluarga punya cukup fasilitas (≥ 20) DAN cakupan ∈ [0,75; 0,85]. Keluarga dengan < 20 fasilitas memakai lebar konservatif (data kurang, jatuhKeGlobal) dan tidak pernah disebut terkalibrasi; cakupannya tak terhitung bila unit ujinya < 5 (tanpa angka maupun galat baku), selain itu dilaporkan dengan selang Wilson. Interval ada untuk SETIAP keluarga: rentang model hanya untuk keluarga dipromosikan, selain itu interval aturan F8 (konformal.f8). Cakupan ini perkiraan dengan galat baku, bukan jaminan: kuantil model akhir memakai prosedur yang sama tetapi dari seluruh kecamatan dan model yang dilatih pada lebih banyak data. Cakupan berlaku untuk benchmark sintetis ini; tidak dijamin pada dunia lain maupun pada pemakaian nyata Kendal.",
      "Rasio tak-terlayani diprediksi tanpa interval.",
      "Model dilatih HANYA pada moda bawaan tiap keluarga; aplikasi selalu menghitung fitur pada moda itu dan mengatakannya bila moda pilihan pengguna berbeda.",
      `Keputusan promosi diuji pada ${akhir.benihFold.length} ${namaUlangan} lain dan pada ${benihTotal} benih dunia sintetis (bawaan + ${akhir.benihDunia.length} lain) dan hanya lulus bila sama pada semuanya; itu memperkecil, bukan menghilangkan, ketergantungan pada satu dunia sintetis. Benih dari pembangkit yang sama tidak menjamin kestabilan pada pembangkit lain atau pada Kendal. Tingkat pemakaian benchmark dijangkarkan pada F8, jadi kesesuaian level model dengan F8 sebagian dibuat oleh konstruksi; ia tidak membuktikan model benar tentang Kendal.`,
      "Target pemakaian tidak disensor pada 1,1×kapasitas tetapi prediksi titik dijepit ke batas itu; sebagian sampel keluarga padat berada di atas batas, sehingga sebagian keunggulan model atas aturan ahli berasal dari mempelajari batas tersebut. Karena itu batas atas INTERVAL adalah rasio tertinggi teramati (batasAmati), bukan 1,1: interval yang dijepit di 1,1 tidak mungkin memuat sampel di atas 1,1 dan cakupan nyatanya lebih rendah (angkanya ada di kalibrasi_interval.penjepitan).",
      "Model tidak dipakai pada diagnosis penyebab F8 (dekat tetapi penuh); F8 memakai beban 2SFCA. Prakiraan model ditampilkan terpisah di kartu fasilitas.",
      "Prakiraan aturan ahli untuk fasilitas yang sangat kekurangan kapasitas dapat melampaui puluhan kali kapasitas pada rasio tak-terlayani; angka itu menunjukkan beban teoretis, bukan kunjungan nyata.",
      "Pohon tidak dipaksa monoton terhadap kapasitas; lihat statistik monotonisitas.",
    ],
  };
  return bulatkan(kartu) as KartuModel;
}

/** Bentuk teks keluaran yang sah dan stabil: artefak ringkas, kartu 2 spasi; keduanya diakhiri baris baru. */
export function teksArtefak(a: ArtefakModel): string { return JSON.stringify(a) + "\n"; }
export function teksKartu(k: KartuModel): string { return JSON.stringify(k, null, 2) + "\n"; }
