// Runtime model pemakaian (dipakai UI/mesin game). Memuat artefak JSON hasil `scripts/latih-model-permainan.ts` dan memprediksi
// pemakaian fasilitas dari fitur (fitur.ts). Tanpa DOM, tanpa Node API. Bila keluarga tidak dipromosikan, hasil dihitung dari
// aturan ahli (2SFCA) dan dinyatakan `sumber: "aturan"`. Model dilatih pada dunia benchmark SINTETIS: bukan klaim tentang Kendal.
import { FAMILIES, type Family } from "../jenis.ts";
import { NAMA_DASAR, NAMA_TEORI } from "./fitur.ts";
import { dk } from "../rumus.ts";
import { AMBANG_UNIT_UJI_MIN, BATAS_PAKAI, JENDELA_KALIBRASI } from "./konstanta.ts";
import { aturanAhli, aturanAhliTak, jepitRasio, kolomMetode } from "./pembanding.ts";
import { dariJson, prediksi, type ModelGBDT } from "./pohon.ts";

/**
 * Status kuantil sebuah keluarga (artefak berkalibrasi sadar-klaster):
 *  "sendiri"     = keluarga punya cukup fasilitas (≥ 20) untuk kuantil sendiri (Mondrian);
 *  "konservatif" = data kurang: lebar = max(kuantil global, kuantil/residu terbesar keluarga itu): sengaja lebar, TANPA klaim kalibrasi;
 *  "tanpa_data"  = keluarga tak punya residu kalibrasi sama sekali; kuantil global.
 */
export type StatusKuantilArtefak = "sendiri" | "konservatif" | "tanpa_data";
export interface KuantilKonformal {
  n: number; q: number; jatuhKeGlobal?: boolean;
  /** Jumlah fasilitas (unit independen) di balik q, level kuantil yang dipakai (⌈(nc+1)(1−α)⌉/nc), dan status. Hanya artefak berkalibrasi sadar-klaster yang memuatnya. */
  nFasilitas?: number; level?: number | null; status?: StatusKuantilArtefak;
}
export interface KonformalArtefak {
  alpha: number; global: KuantilKonformal; perKeluarga: Partial<Record<Family, KuantilKonformal>>;
  /**
   * Cakupan interval per keluarga pada validasi silang berkelompok BERSARANG (kuantil dari residu lipatan lain, model tak pernah melihat lipatan uji), diukur pada interval
   * berbentuk sama dengan yang ditampilkan (dijepit ke [0, batasAmati]). Bukan klaim nominal.
   */
  cakupanKirim?: Partial<Record<Family, number>>;
  /** Galat baku cakupan (sadar-klaster, kecamatan bila ≥ 5 kecamatan terlibat) dan selang 95 %; null bila tak dapat dihitung. */
  cakupanSe?: Partial<Record<Family, number | null>>;
  cakupanCi95?: Partial<Record<Family, [number, number] | null>>;
  /**
   * Turunan dari `cakupanKirim` lewat `intervalTerkalibrasi` (satu definisi): true bila cakupan ∈ [0,75; 0,85] DAN (artefak berkalibrasi sadar-klaster) keluarga punya cukup fasilitas
   * untuk kuantil sendiri (status "sendiri"). Keluarga data-kurang tidak pernah disebut terkalibrasi walau cakupan terukurnya kebetulan di jendela.
   */
  terkalibrasi?: Partial<Record<Family, boolean>>;
  /**
   * false = cakupan keluarga ini "tak terhitung": unit uji independen (fasilitas atau kecamatan) kurang dari `ambangUnitUji`, jadi galat baku dan selang dari klaster sekecil itu tidak andal
   * (3 fasilitas yang semuanya tercakup memberi "100 % ± 0 poin", presisi palsu). Keluarga itu SENGAJA tidak punya entri di cakupanKirim/cakupanSe/cakupanCi95. Artefak lama tak punya
   * penanda ini: dianggap dapat diklaim bila cakupanKirim ada.
   */
  cakupanDapatDiklaim?: Partial<Record<Family, boolean>>;
  /** Jumlah unit uji independen (klaster) di balik cakupan tiap keluarga, dan ambang minimumnya. */
  nUnitUji?: Partial<Record<Family, number>>;
  ambangUnitUji?: number;
  /**
   * Cara `cakupanCi95` dibuat: "klaster_normal" = galat baku sadar-klaster (keluarga besar), "wilson" = selang Wilson pada jumlah unit uji (keluarga kecil, atau galat baku tak terdefinisi);
   * pada metode "wilson" `cakupanSe` berisi null.
   */
  metodeSelang?: Partial<Record<Family, "klaster_normal" | "wilson">>;
  /** Cara kuantil ini dibuat, satu kalimat (untuk kartu dan UI). */
  skema?: string;
}

/** Jendela cakupan empiris yang boleh dibaca sebagai "kira-kira 80 %": SAMA dengan syarat promosi (konstanta.ts, JENDELA_KALIBRASI). */
export const JENDELA_TERKALIBRASI: readonly [number, number] = JENDELA_KALIBRASI;
const TOL_JENDELA = 1e-9;
/** Satu-satunya definisi "interval terkalibrasi": cakupan validasi silang diketahui dan berada di [0,75; 0,85] (inklusif). */
export function intervalTerkalibrasi(cakupan: number | null | undefined): boolean {
  return typeof cakupan === "number" && Number.isFinite(cakupan) && cakupan >= JENDELA_TERKALIBRASI[0] - TOL_JENDELA && cakupan <= JENDELA_TERKALIBRASI[1] + TOL_JENDELA;
}

export interface PromosiArtefak { status: "dipromosikan" | "aturan" | "data_kurang"; sumber: "model" | "aturan"; alasan: string[] }

/** Konfigurasi fitur yang dikirim: "dasar" = hanya fitur dasar; "dasar_teori" = dasar + berpandu teori. Dipilih lewat validasi silang (konfigurasi.ts). */
export type KonfigurasiFitur = "dasar" | "dasar_teori";
/** Kolom vektor gabungan [dasar..., teori...] yang dipakai model terkirim. */
export const kolomKonfigurasi = (k: KonfigurasiFitur): number[] => kolomMetode(k === "dasar" ? "gbdt_dasar" : "gbdt_dasar_teori");

export interface ArtefakModel {
  versi: 1;
  jenis: "model-pemakaian";
  /** Fitur yang benar-benar dipakai pohon; bila kosong (artefak lama) dianggap "dasar_teori". Fitur di luar konfigurasi tidak memengaruhi model maupun pemeriksaan rentang. */
  konfigurasi?: KonfigurasiFitur;
  /** Dunia latih adalah benchmark sintetis; teks ini ikut terbawa ke UI. */
  peringatan: string;
  batasPakai: number;
  fitur: { dasar: string[]; teori: string[] };
  /** Rentang fitur (vektor gabungan dasar+teori) pada data latih, per keluarga. */
  rentang: Partial<Record<Family, { min: number[]; maks: number[] }>>;
  pemakaian: ModelGBDT;
  takTerlayani: ModelGBDT;
  /**
   * Batas atas interval: rasio pemakaian tertinggi teramati di data latih (≥ batasPakai). Pemakaian teramati dapat melampaui batasPakai (galat ε), jadi interval yang dijepit di
   * batasPakai tak mungkin memuat sampel itu; cakupan diukur pada interval yang dijepit di sini. Artefak lama tidak punya: dianggap batasPakai.
   */
  batasAmati?: number;
  /**
   * Kuantil interval per sumber angka. `model` = prakiraan GBDT (hanya keluarga dipromosikan); `aturan` = aturan ahli 2SFCA benchmark (fasilitas tak terjangkau F8);
   * `f8` = interval aturan F8 teralokasi (kalibrasi validasi silang) untuk SEMUA keluarga, termasuk yang tidak dipromosikan. Artefak lama tidak punya `f8`.
   */
  konformal: { model: KonformalArtefak; aturan: KonformalArtefak; f8?: KonformalArtefak };
  promosi: Partial<Record<Family, PromosiArtefak>>;
}

export interface HasilPrediksi {
  /** Rasio pemakaian = pemakaian/kapasitas, dijepit ke [0, 1,1]. */
  rasio: number;
  bawah: number;
  atas: number;
  /** Rasio tak-terlayani = kebutuhan tak terlayani / kapasitas (tanpa interval). */
  tak_terlayani: number;
  sumber: "model" | "aturan";
  alasan: string;
  /** true bila ada fitur di luar rentang latih keluarga ini (nilai fitur dijepit ke rentang sebelum dipakai model). */
  luar_cakupan: boolean;
  /** true bila rasio mentah melampaui [0, 1,1] dan dijepit. */
  dijepit: boolean;
  /** Cakupan interval pada validasi silang benchmark untuk keluarga dan sumber ini; null bila tidak diketahui. */
  cakupan_interval: number | null;
  /** true bila (dan hanya bila) cakupan empiris berada di [0,75; 0,85] dan keluarga punya cukup fasilitas; di luar itu interval tidak boleh dibaca sebagai "80%". */
  interval_terkalibrasi: boolean;
  /** Asal lebar interval: "model_gbdt", "aturan_f8" (aturan F8 teralokasi, kalibrasi validasi silang), atau "aturan_2sfca" (aturan ahli benchmark). Tidak ada pada kapasitas 0. */
  interval_sumber?: SumberInterval;
  /** Status baca interval: "terkalibrasi", "tidak_terkalibrasi" (cakupan di luar jendela), "data_kurang" (keluarga kecil: lebar konservatif, tanpa klaim cakupan), "tanpa_data", atau "tanpa_interval". */
  interval_status?: StatusInterval;
  /** Kalimat awam siap tampil yang menyebut sumber dan status interval, mis. "Interval aturan F8 (kalibrasi CV)". */
  interval_label?: string;
  /** Galat baku cakupan_interval (sadar-klaster); null bila tak dapat dihitung, bila selangnya Wilson (keluarga kecil), atau artefak lama. */
  cakupan_se?: number | null;
  /** false bila cakupan keluarga ini tak terhitung (unit uji terlalu sedikit): cakupan_interval dan cakupan_se null, tak ada angka ketepatan yang boleh dikutip. Artefak lama: undefined. */
  cakupan_dapat_diklaim?: boolean;
  /** Batas atas yang dipakai menjepit interval (rasio tertinggi teramati di data latih; artefak lama: 1,1). */
  batas_atas_interval?: number;
  /** true bila lebar interval berasal dari kuantil GLOBAL (keluarga terlalu kecil untuk kuantil sendiri); cakupan_interval sudah diukur dengan aturan itu. */
  kuantil_global?: boolean;
  /**
   * true bila model sebenarnya dipromosikan untuk keluarga ini tetapi prakiraan model berada di luar rentang latih, sehingga angka yang tampil berasal dari
   * aturan lain (aturan ahli, atau F8 di prakiraan.ts). `luar_cakupan` tetap menandai fitur di luar rentang pada angka yang ditampilkan APABILA angka itu
   * memakai model/aturan benchmark; untuk angka F8 deterministik `luar_cakupan` = false dan alasan menjelaskan.
   */
  model_luar_rentang?: boolean;
  /** true bila angka berasal dari aturan deterministik (F8 teralokasi) dan tidak punya interval statistik; bawah = atas = rasio. Hanya pada artefak lama (tanpa konformal.f8). */
  tanpa_interval?: boolean;
}

export type SumberInterval = "model_gbdt" | "aturan_f8" | "aturan_2sfca";
export type StatusInterval = "terkalibrasi" | "tidak_terkalibrasi" | "data_kurang" | "tanpa_data" | "tanpa_interval";

export interface IntervalDipakai {
  q: number; bawah: number; atas: number;
  cakupan: number | null; cakupanSe: number | null;
  /** Selang 95 % cakupan (normal-klaster atau Wilson); null bila tak terhitung atau artefak lama. */
  cakupanSelang: [number, number] | null;
  /** false bila cakupan tak terhitung (unit uji < ambang): cakupan, cakupanSe, dan cakupanSelang null. */
  cakupanDapatDiklaim: boolean;
  terkalibrasi: boolean; kuantilGlobal: boolean;
  sumber: SumberInterval; status: StatusInterval; label: string; batasAtas: number;
}

const NAMA_SUMBER: Record<SumberInterval, string> = {
  model_gbdt: "Rentang perkiraan model (pohon keputusan), 80 %",
  aturan_f8: "Interval aturan F8 (kalibrasi CV), 80 %",
  aturan_2sfca: "Interval aturan 2SFCA benchmark (kalibrasi CV), 80 %",
};

/**
 * Interval di sekitar titik `titik` dari kuantil artefak `k` untuk satu keluarga: [max(0, titik−q), min(batasAtas, titik+q)], plus status dan label baca.
 * Dipakai prediksiPemakaian (model, aturan 2SFCA) dan prakiraan.ts (F8), jadi satu definisi untuk semua sumber.
 */
export function bangunInterval(k: KonformalArtefak, family: Family, titik: number, batasAtas: number, sumber: SumberInterval): IntervalDipakai {
  const e = k.perKeluarga[family];
  const q = e?.q ?? k.global.q;
  // cakupan "tak terhitung" (unit uji terlalu sedikit): tak ada angka cakupan, galat baku, maupun selang yang boleh dikutip
  const dapatDiklaim = k.cakupanDapatDiklaim?.[family] !== false;
  const cakupan = dapatDiklaim ? (k.cakupanKirim?.[family] ?? null) : null;
  const se = dapatDiklaim ? (k.cakupanSe?.[family] ?? null) : null;
  const selang = dapatDiklaim ? (k.cakupanCi95?.[family] ?? null) : null;
  const nUnit = k.nUnitUji?.[family] ?? null;
  const dalamJendela = intervalTerkalibrasi(cakupan);
  const sadarKlaster = e?.status !== undefined;
  const status: StatusInterval = !sadarKlaster ? (dalamJendela ? "terkalibrasi" : "tidak_terkalibrasi")
    : e.status === "sendiri" ? (dalamJendela ? "terkalibrasi" : "tidak_terkalibrasi") : e.status === "konservatif" ? "data_kurang" : "tanpa_data";
  const persen = (x: number) => dk(100 * x, 0);
  // galat baku di bawah 1 poin tetap ditulis dengan 1 desimal, supaya tidak terbaca "± 0 poin" (presisi palsu)
  const poin = (x: number) => dk(100 * x, 100 * x < 1 ? 1 : 0);
  const c = !dapatDiklaim ? ` Cakupan uji silang tak terhitung: hanya ${nUnit ?? 0} fasilitas uji (minimal ${k.ambangUnitUji ?? AMBANG_UNIT_UJI_MIN}).`
    : cakupan === null ? ""
    : se !== null ? ` Cakupan uji silang ${persen(cakupan)} % ± ${poin(se)} poin.`
    : selang ? ` Cakupan uji silang ${persen(cakupan)} % (selang 95 % ${persen(selang[0])}–${persen(selang[1])} %${nUnit === null ? "" : `, dari ${nUnit} unit uji`}).`
    : ` Cakupan uji silang ${persen(cakupan)} %.`;
  const label = status === "terkalibrasi" ? `${NAMA_SUMBER[sumber]}: terkalibrasi.${c}`
    : status === "tidak_terkalibrasi" ? `${NAMA_SUMBER[sumber]}: TIDAK terkalibrasi (${cakupan === null ? "cakupan belum terukur" : `cakupan di luar [${dk(100 * JENDELA_TERKALIBRASI[0], 0)} %; ${dk(100 * JENDELA_TERKALIBRASI[1], 0)} %]`}), jangan dibaca sebagai 80 %.${c}`
    : status === "data_kurang" ? `${NAMA_SUMBER[sumber]}: data kurang (fasilitas keluarga ini sedikit), lebar dibuat konservatif tanpa klaim cakupan.${c}`
    : `${NAMA_SUMBER[sumber]}: keluarga ini tidak ada di data kalibrasi; lebar memakai kuantil gabungan semua keluarga, tanpa klaim cakupan.`;
  return {
    q, bawah: Math.max(0, titik - q), atas: Number.isFinite(q) ? Math.min(batasAtas, titik + q) : batasAtas, // interval tidak boleh melampaui batas atas
    cakupan, cakupanSe: se, cakupanSelang: selang, cakupanDapatDiklaim: dapatDiklaim, terkalibrasi: status === "terkalibrasi", kuantilGlobal: !e || e.jatuhKeGlobal === true,
    sumber, status, label, batasAtas,
  };
}

/** Muat artefak dari teks/objek JSON dengan validasi bentuk. */
export function muatArtefak(sumber: string | unknown): ArtefakModel {
  const a = (typeof sumber === "string" ? JSON.parse(sumber) : sumber) as ArtefakModel;
  if (!a || a.versi !== 1 || a.jenis !== "model-pemakaian") throw new Error("Artefak model tidak dikenali");
  if (!a.fitur || a.fitur.dasar.length !== NAMA_DASAR.length || a.fitur.teori.length !== NAMA_TEORI.length) throw new Error("Daftar fitur artefak tidak cocok dengan fitur.ts");
  dariJson(a.pemakaian); dariJson(a.takTerlayani);
  const kol = kolomKonfigurasi(a.konfigurasi ?? "dasar_teori");
  if (a.pemakaian.nFitur !== kol.length || a.takTerlayani.nFitur !== kol.length) throw new Error("Jumlah fitur model tidak cocok dengan konfigurasi fitur");
  return a;
}

const TOLERANSI = 1e-9;

/**
 * Prediksi pemakaian satu fasilitas. `fiturDasar` dan `fiturTeori` = keluaran fiturFasilitas (fitur.ts) untuk fasilitas itu.
 * Kapasitas ≤ 0 → semua nol (tidak ada pemakaian yang bermakna) dengan sumber "aturan".
 */
export function prediksiPemakaian(artefak: ArtefakModel, family: Family, fiturDasar: number[], fiturTeori: number[]): HasilPrediksi {
  if (!FAMILIES.includes(family)) throw new Error(`Keluarga tak dikenal: ${family}`);
  if (fiturDasar.length !== NAMA_DASAR.length || fiturTeori.length !== NAMA_TEORI.length) {
    throw new Error(`Panjang fitur salah: dasar ${fiturDasar.length}/${NAMA_DASAR.length}, teori ${fiturTeori.length}/${NAMA_TEORI.length}`);
  }
  const x = [...fiturDasar, ...fiturTeori];
  if (x.some(v => !Number.isFinite(v))) throw new Error("Fitur memuat NaN atau tak hingga");
  const kapasitas = fiturDasar[0];
  if (!(kapasitas > 0)) {
    return { rasio: 0, bawah: 0, atas: 0, tak_terlayani: 0, sumber: "aturan", alasan: "Kapasitas 0: tidak ada pemakaian yang dapat diprediksi (rasio terhadap kapasitas tak terdefinisi).", luar_cakupan: false, dijepit: false, cakupan_interval: null, interval_terkalibrasi: false,
      interval_status: "tanpa_interval", interval_label: "Tanpa interval: kapasitas 0." };
  }

  const rentang = artefak.rentang[family];
  const xm = x.slice();
  // Dua pemeriksaan rentang: `luarModel` hanya pada kolom yang dipakai pohon (fitur yang tak dipakai tidak boleh membuat model dilewati);
  // `luarSemua` pada semua fitur (aturan ahli dan interval-nya memakai fitur berpandu teori, jadi peringatan angka aturan tetap memakai semuanya).
  const kol = kolomKonfigurasi(artefak.konfigurasi ?? "dasar_teori");
  const dipakai = new Set(kol);
  let luarModel = !rentang, luarSemua = !rentang;
  if (rentang) {
    for (let i = 0; i < x.length; i++) {
      const bawah = x[i] < rentang.min[i] - TOLERANSI, atas = x[i] > rentang.maks[i] + TOLERANSI;
      if (!bawah && !atas) continue;
      luarSemua = true; if (dipakai.has(i)) luarModel = true;
      xm[i] = bawah ? rentang.min[i] : rentang.maks[i];
    }
  }
  const xp = kol.map(i => xm[i]);

  const promosi = artefak.promosi[family];
  // Syarat promosi: fitur harus di dalam rentang latih. Di luar rentang, aplikasi jatuh ke aturan ahli dan mengatakannya.
  const dipromosikan = promosi?.sumber === "model";
  const pakaiModel = dipromosikan && !luarModel;
  // angka dari model: peringatan rentang menyangkut kolom model (bukan luar); angka aturan: semua fitur
  const luar = pakaiModel ? false : luarSemua;
  let mentah: number, tak: number;
  const kal = pakaiModel ? artefak.konformal.model : artefak.konformal.aturan;
  if (pakaiModel) {
    mentah = prediksi(artefak.pemakaian, xp);
    tak = Math.max(0, prediksi(artefak.takTerlayani, xp));
  } else {
    mentah = aturanAhli(family, fiturTeori);
    tak = aturanAhliTak(family, fiturTeori);
  }
  const j = jepitRasio(mentah);
  const iv = bangunInterval(kal, family, j.nilai, batasAtasInterval(artefak), pakaiModel ? "model_gbdt" : "aturan_2sfca");

  const bagian: string[] = [];
  if (pakaiModel) bagian.push("Model GBDT (dilatih pada dunia benchmark sintetis, bukan data Kendal) dipromosikan untuk keluarga ini.");
  else if (dipromosikan) bagian.push("Model GBDT dipromosikan untuk keluarga ini, tetapi aturan ahli 2SFCA dipakai karena fitur fasilitas ini di luar rentang latih.");
  else if (promosi) {
    const sebab = promosi.alasan.filter(a => !/lulus\.$|terpenuhi/.test(a) && a !== "Memakai aturan ahli untuk keluarga ini.");
    bagian.push(`Aturan ahli 2SFCA dipakai (status ${promosi.status}). ${sebab.join(" ")}`.trim());
  } else bagian.push("Aturan ahli 2SFCA dipakai: keluarga ini tidak ada dalam data latih.");
  if (luar) bagian.push(dipromosikan && luarModel ? "Ada fitur di luar rentang latih, sehingga model tidak dipakai; jatuh ke aturan ahli 2SFCA." : "Ada fitur di luar rentang data latih keluarga ini.");
  if (j.atas || j.bawah) bagian.push("Rasio mentah di luar [0; 1,1] dan dijepit ke batas kelayakan.");
  return { rasio: j.nilai, bawah: iv.bawah, atas: iv.atas, tak_terlayani: tak, sumber: pakaiModel ? "model" : "aturan", alasan: bagian.join(" "), luar_cakupan: luar, dijepit: j.atas || j.bawah,
    cakupan_interval: iv.cakupan, interval_terkalibrasi: iv.terkalibrasi,
    interval_sumber: iv.sumber, interval_status: iv.status, interval_label: iv.label, cakupan_se: iv.cakupanSe, cakupan_dapat_diklaim: iv.cakupanDapatDiklaim, batas_atas_interval: iv.batasAtas,
    kuantil_global: iv.kuantilGlobal,
    ...(dipromosikan && luarModel ? { model_luar_rentang: true } : {}) };
}

/** Batas atas interval artefak: rasio tertinggi teramati di data latih; artefak lama (tanpa batasAmati) memakai batas kelayakan 1,1. */
export function batasAtasInterval(a: Pick<ArtefakModel, "batasAmati">): number {
  return typeof a.batasAmati === "number" && Number.isFinite(a.batasAmati) && a.batasAmati >= BATAS_PAKAI ? a.batasAmati : BATAS_PAKAI;
}
