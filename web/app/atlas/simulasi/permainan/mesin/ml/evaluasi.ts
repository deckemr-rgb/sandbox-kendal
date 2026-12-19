// Evaluasi: validasi silang BERKELOMPOK per kecamatan. Satu kelompok = satu kecamatan utuh; semua sampel (semua skenario)
// sebuah fasilitas ikut kecamatan fasilitas itu, jadi tidak pernah terpisah antar lipatan.
// LIPATAN SPASIAL BERPENYANGGA (skema yang dikirim; lipatan-spasial.ts): lipatan = BLOK kecamatan yang menyatu secara geografis (bukan penugasan serakah menurut bobot), dan fasilitas latih yang
// jaraknya ke blok uji < penyangga disisihkan dari pelatihan model uji, karena fitur sebuah fasilitas dihitung dari zona dan pesaing di sekitarnya. Skema lama ("serakah", tanpa penyangga) tetap dapat
// dijalankan sebagai pembanding "sebelum".
// MODEL UJI lipatan f = model(f, p_f): dilatih tanpa blok f (uji), tanpa blok pendamping p_f, dan tanpa penyangga di sekitar blok f. Tiga peran saling lepas (kecamatan, fasilitas, zona).
// KALIBRASI INTERVAL BERSARANG (leave-group-out): kuantil konformal lipatan uji f dihitung dari residu SEMUA lipatan lain g ≠ f, masing-masing dari model(g, f): dilatih tanpa blok f DAN blok g
// serta penyangga di sekitar blok g (prosedur yang sama dengan model uji). Jadi label lipatan f tak pernah memengaruhi model, kuantil, maupun batas atas interval lipatan f (uji kebocoran di evaluasi.test.ts);
// satu-satunya masukan dari lipatan f adalah JUMLAH fasilitas per keluarga (bukan label), yang menentukan keluarga mana yang berhak atas kuantil sendiri. Ini meniru PERSIS cara interval model akhir dibuat (kuantil dari residu luar-lipatan seluruh kecamatan),
// berbeda dari kalibrasi satu lipatan terpisah yang lama (satu lipatan ≈ 150 fasilitas, beda kecamatan, sehingga cakupan 77 % bukan cakupan interval yang dikirim).
// Level kuantil memakai jumlah FASILITAS (unit independen), bukan jumlah sampel: lihat kalibrasiKlaster (konformal.ts).
// Metrik: MAE, RMSE, cakupan interval (pada interval berbentuk SAMA dengan yang ditampilkan: dijepit ke [0, batasAmati]) beserta galat baku sadar-klaster, per keluarga dan keseluruhan.
// Ditambah ablasi, kepatuhan monotonisitas terhadap kapasitas, dan kelayakan batas (prediksi dijepit ke [0, 1,1·C], jumlah klip dilaporkan).
import { FAMILIES, type Family } from "../jenis.ts";
import { hashBenih } from "./acak.ts";
import { BATAS_PAKAI, fiturKontrafaktual, type Dataset, type Sampel } from "./dunia-sintetis.ts";
import { GRUP_FITUR } from "./fitur.ts";
import { ALPHA_KONFORMAL, hitungBatasAmati } from "./konstanta.ts";
import { cakupanKlaster, kalibrasiKlaster, qKelompokKlaster, type KalibrasiKlaster } from "./konformal.ts";
import {
  METODE, aturanAhli, aturanAhliTak, cocokkanSkalaAturan, f8Teralokasi, f8TeralokasiTak, jepitRasio, kolomMetode, latihPadaKolom, prediksiKolom,
  rasioPendudukFasilitas, type Metode, type MetodeModel, type ModelKolom,
} from "./pembanding.ts";
import { OPSI_GBDT_BAWAAN, type OpsiGBDT } from "./pohon.ts";
import { AMBANG_PROMOSI, putuskanPromosi, type KeputusanPromosi } from "./promosi.ts";
import {
  atomKecamatan, blokSpasial, blokTerdekat, geometriDataset, hitungJarakKeBlok, himpunanPenyangga, kekompakanPartisi, pilihPenyangga, retensiPenyangga, sudutPutar,
  MIN_FRAKSI_LATIH, type GeometriDataset, type KekompakanPartisi, type RetensiPenyangga,
} from "./lipatan-spasial.ts";

/**
 * Empat pembanding + tiga DIAGNOSTIK: aturan ahli berskala per keluarga, konstanta rata-rata latih per keluarga (acuan "tanpa struktur"), dan
 * f8_teralokasi (angka yang SEBENARNYA ditampilkan aplikasi untuk keluarga yang tidak dipromosikan; lawan yang bermakna bagi model).
 */
export const METODE_EVAL = [...METODE, "aturan_terkalibrasi", "rata_rata_keluarga", "f8_teralokasi"] as const;
export type MetodeEval = (typeof METODE_EVAL)[number];

export interface KonfigEvaluasi {
  nLipatan: number; alpha: number; benih: number;
  gbdt: Partial<OpsiGBDT>;
  ablasi: boolean;
  /** Tidak dipakai lagi (kuantil sendiri ditentukan keluargaKuantilSendiri: ≥ 20 fasilitas); dipertahankan agar konfigurasi lama tetap sah. */
  minKalibrasiKelompok: number;
  /** Pengali kapasitas berurutan untuk uji monotonisitas (pasangan berurutan). */
  pengaliMonotonisitas: number[];
  /**
   * "serakah" = skema LAMA (kecamatan menurut bobot, seri diputus hash; blok tidak menyatu): pembanding "sebelum"; "acak" = urutan kecamatan diacak menurut benih sehingga partisi BERBEDA (ulangan skema lama);
   * "spasial" = blok kecamatan yang menyatu secara geografis (lipatan-spasial.ts), pembagian kanonik; "spasial_putar" = partisi spasial pada koordinat yang diputar menurut benih (ulangan partisi spasial).
   */
  strategiLipatan: StrategiLipatan;
  /**
   * Penyangga (km): fasilitas latih yang jaraknya ke blok yang diujikan < penyangga disisihkan dari pelatihan model yang mengujikan blok itu. 0 = tanpa penyangga (skema lama).
   * "otomatis" = nilai terbesar di kisi (maks ≈ jangkauan fitur 30 menit ≈ 9 km) yang membuat setiap model validasi silang mempertahankan ≥ 20 % fasilitas (pilihPenyangga; murni geometri, tanpa label).
   */
  penyanggaKm: number | "otomatis";
  /** Konfigurasi fitur yang diperlakukan sebagai "model" pada keputusan promosi yang dihitung di sini (latih.ts memilihnya lewat konfigurasi.ts lalu menghitung ulang). */
  metodeModel: MetodeModel;
}

/**
 * Keluarga yang berhak atas kuantil konformal sendiri: ≥ nFasilitasMin fasilitas di dataset. SATU aturan ini dipakai validasi silang (di sini) DAN model akhir
 * (latih.ts), supaya cakupan per keluarga yang dilaporkan dari validasi silang adalah cakupan dari JENIS interval yang sama dengan yang dikirim ke pengguna.
 */
export function keluargaKuantilSendiri(sampel: ReadonlyArray<Pick<Sampel, "family" | "fasilitasId">>, minFasilitas: number = AMBANG_PROMOSI.nFasilitasMin): Set<string> {
  const per = new Map<string, Set<string>>();
  for (const s of sampel) { const a = per.get(s.family); if (a) a.add(s.fasilitasId); else per.set(s.family, new Set([s.fasilitasId])); }
  return new Set([...per].filter(([, v]) => v.size >= minFasilitas).map(([k]) => k));
}

export const KONFIG_EVALUASI_BAWAAN: KonfigEvaluasi = {
  nLipatan: 5, alpha: ALPHA_KONFORMAL, benih: 20261212, gbdt: {}, ablasi: true, minKalibrasiKelompok: 20,
  pengaliMonotonisitas: [1, 1.25, 1.5, 2], strategiLipatan: "serakah", penyanggaKm: 0, metodeModel: "gbdt_dasar",
};

/** Konfigurasi evaluasi yang DIKIRIM (dipakai latihDanEvaluasi): blok spasial menyatu + penyangga otomatis. KONFIG_EVALUASI_BAWAAN tetap skema lama, dipakai sebagai pembanding "sebelum". */
export const KONFIG_EVALUASI_KIRIM: Partial<KonfigEvaluasi> = { strategiLipatan: "spasial", penyanggaKm: "otomatis" };

// ---------- lipatan ----------

export interface PembagianFold {
  latih: number[]; kalibrasi: number[]; uji: number[];
  kecamatanLatih: string[]; kecamatanKalibrasi: string[]; kecamatanUji: string[];
}

export type StrategiLipatan = "serakah" | "acak" | "spasial" | "spasial_putar";

/**
 * Kecamatan → lipatan; deterministik.
 *  - "serakah": menurut bobot (jumlah sampel) menurun, seri hanya diputus hash benih, jadi benih lain hampir selalu menghasilkan partisi YANG SAMA (ulangan semu).
 *  - "acak": kecamatan diurutkan menurut hash benih (urutan acak), lalu tiap kecamatan masuk ke lipatan yang paling ringan; benih berbeda → partisi berbeda.
 */
export function tetapkanLipatanKecamatan(sampel: ReadonlyArray<Pick<Sampel, "kecamatanId">>, nLipatan: number, benih: number, strategi: StrategiLipatan = "serakah", geometri?: GeometriDataset): Map<string, number> {
  if (!(nLipatan >= 3)) throw new Error("nLipatan minimal 3 (latih, kalibrasi, uji)");
  const bobot = new Map<string, number>();
  for (const s of sampel) bobot.set(s.kecamatanId, (bobot.get(s.kecamatanId) ?? 0) + 1);
  if (bobot.size < nLipatan) throw new Error(`Kelompok kecamatan kurang: ${bobot.size} kecamatan untuk ${nLipatan} lipatan`);
  if (strategi === "spasial" || strategi === "spasial_putar") {
    if (!geometri) throw new Error(`Strategi lipatan "${strategi}" butuh geometri kecamatan (geometriDataset)`);
    return blokSpasial(atomKecamatan(sampel, geometri), nLipatan, strategi === "spasial_putar" ? sudutPutar(benih) : 0);
  }
  const urut = [...bobot.keys()].sort(strategi === "acak"
    ? (a, b) => hashBenih(benih, a) - hashBenih(benih, b) || (a < b ? -1 : 1)
    : (a, b) => (bobot.get(b) as number) - (bobot.get(a) as number) || hashBenih(benih, a) - hashBenih(benih, b) || (a < b ? -1 : 1));
  const total = new Array<number>(nLipatan).fill(0);
  const peta = new Map<string, number>();
  for (const k of urut) {
    let t = 0;
    for (let f = 1; f < nLipatan; f++) if (total[f] < total[t]) t = f;
    peta.set(k, t); total[t] += bobot.get(k) as number;
  }
  return peta;
}

/** Kunci kanonik sebuah partisi kecamatan (tidak peduli nomor lipatan): dua partisi sama persis ⇔ kunci sama. Dipakai untuk membuktikan ulangan tidak identik. */
export function kunciPartisi(sampel: ReadonlyArray<Pick<Sampel, "kecamatanId">>, nLipatan: number, benih: number, strategi: StrategiLipatan = "serakah", geometri?: GeometriDataset): string {
  const peta = tetapkanLipatanKecamatan(sampel, nLipatan, benih, strategi, geometri);
  const kelompok = Array.from({ length: nLipatan }, () => [] as string[]);
  for (const [k, l] of peta) kelompok[l].push(k);
  return kelompok.map(g => g.sort().join(",")).sort().join("|");
}

export function bagiFold(sampel: ReadonlyArray<Pick<Sampel, "kecamatanId">>, nLipatan: number, benih: number, strategi: StrategiLipatan = "serakah", geometri?: GeometriDataset): PembagianFold[] {
  const peta = tetapkanLipatanKecamatan(sampel, nLipatan, benih, strategi, geometri);
  const kec = (f: number) => [...peta.entries()].filter(([, v]) => v === f).map(([k]) => k).sort();
  return Array.from({ length: nLipatan }, (_, f) => {
    const kal = (f + 1) % nLipatan;
    const latih: number[] = [], kalibrasi: number[] = [], uji: number[] = [];
    sampel.forEach((s, i) => {
      const l = peta.get(s.kecamatanId) as number;
      if (l === f) uji.push(i); else if (l === kal) kalibrasi.push(i); else latih.push(i);
    });
    return {
      latih, kalibrasi, uji, kecamatanUji: kec(f), kecamatanKalibrasi: kec(kal),
      kecamatanLatih: Array.from({ length: nLipatan }, (_, g) => g).filter(g => g !== f && g !== kal).flatMap(kec).sort(),
    };
  });
}

/** Pembagian untuk model akhir (artefak): lipatan 0 = kalibrasi, sisanya latih. Tanpa set uji (sudah dievaluasi lewat CV). */
export function bagiFinal(sampel: ReadonlyArray<Pick<Sampel, "kecamatanId">>, nLipatan: number, benih: number): { latih: number[]; kalibrasi: number[]; kecamatanKalibrasi: string[] } {
  const peta = tetapkanLipatanKecamatan(sampel, nLipatan, benih);
  const latih: number[] = [], kalibrasi: number[] = [];
  sampel.forEach((s, i) => { if (peta.get(s.kecamatanId) === 0) kalibrasi.push(i); else latih.push(i); });
  return { latih, kalibrasi, kecamatanKalibrasi: [...peta.entries()].filter(([, v]) => v === 0).map(([k]) => k).sort() };
}

// ---------- metrik ----------

export interface Metrik {
  n: number; mae: number; rmse: number; cakupan: number | null; lebarRata: number | null;
  /** Galat baku cakupan sadar-klaster dan selang kepercayaan 95 % normal (hanya bila klaster diberikan); null bila < 2 klaster. */
  cakupanSe?: number | null; cakupanCi95?: [number, number] | null;
  /** Klaster yang dipakai untuk galat baku: "kecamatan" bila ≥ 5 kecamatan terlibat (galat baku lebih besar dan lebih jujur untuk generalisasi ke kecamatan baru), selain itu "fasilitas". */
  klasterSe?: "kecamatan" | "fasilitas" | null; nKlasterSe?: number;
}

/** Jumlah kecamatan minimum agar galat baku cakupan memakai klaster kecamatan; di bawah itu klaster fasilitas. */
export const MIN_KECAMATAN_SE = 5;

export interface OpsiMetrik {
  /** Batas atas interval (skalar atau per sampel): interval = [max(0, ŷ−q), min(batasAtas, ŷ+q)]. Bawaan: tak dijepit di atas. */
  batasAtas?: number | ArrayLike<number>;
  /** Pengenal klaster per sampel; bila diberikan, cakupan disertai galat baku sadar-klaster. */
  klaster?: { kecamatan: readonly string[]; fasilitas: readonly string[] };
}

/** Cakupan diukur pada interval berbentuk SAMA dengan yang ditampilkan (dijepit ke [0, batasAtas]); lebar rata-rata juga setelah penjepitan. */
export function hitungMetrik(y: ArrayLike<number>, yHat: ArrayLike<number>, q?: ArrayLike<number>, opsi: OpsiMetrik = {}): Metrik {
  const n = y.length;
  if (n === 0) return { n: 0, mae: NaN, rmse: NaN, cakupan: q ? NaN : null, lebarRata: q ? NaN : null };
  const atas = (i: number) => (opsi.batasAtas === undefined ? Infinity : typeof opsi.batasAtas === "number" ? opsi.batasAtas : opsi.batasAtas[i]);
  let a = 0, k = 0, dalam = 0, lebar = 0;
  const bendera = q && opsi.klaster ? new Uint8Array(n) : null;
  for (let i = 0; i < n; i++) {
    const e = y[i] - yHat[i];
    a += Math.abs(e); k += e * e;
    if (q) {
      const lo = Math.max(0, yHat[i] - q[i]), hi = Math.min(yHat[i] + q[i], atas(i));
      if (y[i] >= lo - 1e-12 && y[i] <= hi + 1e-12) { dalam++; if (bendera) bendera[i] = 1; }
      lebar += hi - lo;
    }
  }
  const m: Metrik = { n, mae: a / n, rmse: Math.sqrt(k / n), cakupan: q ? dalam / n : null, lebarRata: q ? lebar / n : null };
  if (bendera && opsi.klaster) {
    const kec = cakupanKlaster(bendera, opsi.klaster.kecamatan);
    const pakaiKec = kec.nKlaster >= MIN_KECAMATAN_SE;
    const c = pakaiKec ? kec : cakupanKlaster(bendera, opsi.klaster.fasilitas);
    m.cakupanSe = c.se; m.cakupanCi95 = c.ci95; m.klasterSe = c.se === null ? null : pakaiKec ? "kecamatan" : "fasilitas"; m.nKlasterSe = c.nKlaster;
  }
  return m;
}

// ---------- hasil ----------

export interface StatMonotonisitas { pasangan: number; turun: number; persenTurun: number; rataTurunRelatif: number }
export interface StatKlip { nPrediksi: number; diklipAtas: number; diklipBawah: number }

/** Ringkasan skema lipatan yang dipakai sebuah evaluasi (untuk kartu dan uji). */
export interface SkemaLipatan {
  strategi: StrategiLipatan;
  /** Permintaan pada konfigurasi: angka km atau "otomatis". */
  penyanggaDiminta: number | "otomatis";
  /** Penyangga yang berlaku (km). */
  penyanggaKm: number;
  /** Pendamping model uji tiap blok (blok yang dikeluarkan bersama blok uji): blok terdekat pada skema spasial, (f+1) mod L pada skema lama. */
  blokPendamping: number[];
  /** Fasilitas yang tersisa untuk melatih model, pada penyangga yang berlaku, untuk SEMUA pasangan terurut (geometri murni, tanpa label). */
  retensi: RetensiPenyangga;
  /** Hal yang sama untuk seluruh kisi penyangga (dasar pemilihan otomatis dan tabel kepekaan di kartu). */
  retensiKisi: RetensiPenyangga[];
  minFraksiLatih: number;
  kekompakan: KekompakanPartisi;
}

export interface HasilEvaluasi {
  konfig: KonfigEvaluasi;
  nSampel: number; nFasilitas: number;
  /**
   * `kecamatanKalibrasi`/`nKalibrasi`: lipatan PASANGAN (f+1) mod L, dikeluarkan dari latih model uji (model uji = P_{f,f+1}). Kalibrasi interval BERSARANG memakai semua lipatan lain:
   * `nKalibrasiBersarang` residu dari `nFasilitasKalibrasi` fasilitas, masing-masing dari model yang tak pernah melihat lipatan f. `batasAmati` = batas atas interval lipatan ini
   * (rasio tertinggi teramati di luar lipatan f).
   */
  lipatan: Array<{
    lipatan: number; kecamatanUji: string[]; kecamatanKalibrasi: string[]; nLatih: number; nKalibrasi: number; nUji: number; nFasilitasUji: number; nKalibrasiBersarang: number; nFasilitasKalibrasi: number; batasAmati: number;
    /** Blok pendamping model uji dan banyaknya fasilitas latih model uji; fasilitas (dan sampel) di luar blok uji dan pendamping yang disisihkan karena penyangga. */
    blokPendamping: number; nFasilitasLatih: number; nFasilitasPenyangga: number; nSampelPenyangga: number;
  }>;
  /** Skema lipatan yang berlaku: strategi, penyangga efektif, retensi data latih, kekompakan blok. */
  skemaLipatan: SkemaLipatan;
  /** Tabel kuantil kalibrasi bersarang per lipatan uji (indeks = lipatan), per metode: global, per keluarga, status ("sendiri" | "konservatif" | "tanpa_data"). Tidak ikut kartu. */
  kalibrasiLipatan: Array<Record<MetodeEval, KalibrasiKlaster>>;
  keseluruhan: Record<MetodeEval, Metrik>;
  perKeluarga: Partial<Record<Family, { nFasilitas: number; nSampel: number; metode: Record<MetodeEval, Metrik> }>>;
  takTerlayani: { keseluruhan: Record<MetodeEval, Metrik>; perKeluarga: Partial<Record<Family, Record<MetodeEval, Metrik>>> };
  ablasi: null | {
    referensi: Metrik;
    tanpaTeori: Metrik;
    hapusKelompok: Array<{ kelompok: string; tipe: "dasar" | "teori"; metrik: Metrik; deltaMae: number; perKeluargaMae: Partial<Record<Family, number>> }>;
  };
  monotonisitas: { keseluruhan: Record<MetodeEval, StatMonotonisitas>; perKeluarga: Partial<Record<Family, Record<MetodeEval, StatMonotonisitas>>> };
  kelayakanBatas: Record<MetodeEval, StatKlip>;
  promosi: Partial<Record<Family, KeputusanPromosi>>;
  /**
   * Prediksi luar-lipatan mentah (untuk uji dan analisis), sejajar dengan dataset.sampel. `qY` = setengah lebar interval dari kalibrasi BERSARANG; `batasAtas` = batas atas interval
   * (per sampel, menurut lipatannya): interval yang diukur = [max(0, ŷ−q), min(batasAtas, ŷ+q)].
   */
  mentah: { y: Float64Array; yTak: Float64Array; prediksiY: Record<MetodeEval, Float64Array>; qY: Record<MetodeEval, Float64Array>; batasAtas: Float64Array; prediksiTak: Record<MetodeEval, Float64Array>; lipatanUji: Int32Array };
}

type SampelRujukan = Pick<Sampel, "family" | "kapasitas" | "dasar" | "teori" | "pendudukPerFasilitas" | "beban">;

interface PrediktorFold { y: (m: MetodeEval, s: SampelRujukan) => number; tak: (m: MetodeEval, s: SampelRujukan) => number }

interface RataLatih { y: Partial<Record<Family, number>>; yTak: Partial<Record<Family, number>>; yGlobal: number; yTakGlobal: number }

function hitungRataLatih(sLatih: Sampel[]): RataLatih {
  const per = new Map<Family, { y: number; t: number; n: number }>();
  let gy = 0, gt = 0;
  for (const s of sLatih) {
    const a = per.get(s.family) ?? { y: 0, t: 0, n: 0 };
    a.y += s.y; a.t += s.yTak; a.n++; per.set(s.family, a); gy += s.y; gt += s.yTak;
  }
  const r: RataLatih = { y: {}, yTak: {}, yGlobal: sLatih.length ? gy / sLatih.length : 0, yTakGlobal: sLatih.length ? gt / sLatih.length : 0 };
  for (const [f, a] of per) { r.y[f] = a.y / a.n; r.yTak[f] = a.t / a.n; }
  return r;
}

/** Model yang dilatih tanpa dua lipatan {a, b}: P_{a,b}. Hanya target pemakaian (y); model tak-terlayani dilatih terpisah untuk pasangan yang menjadi model uji. */
interface ModelPasangan { m3: ModelKolom; m4: ModelKolom; skala: Partial<Record<Family, number>>; rata: RataLatih }

function buatPrediktor(m3: ModelKolom, m4: ModelKolom, m3t: ModelKolom | null, m4t: ModelKolom | null, skala: Partial<Record<Family, number>>, rata: RataLatih): PrediktorFold {
  return {
    y(m, s) {
      switch (m) {
        case "rasio_penduduk": return rasioPendudukFasilitas(s.family, s.kapasitas, s.pendudukPerFasilitas);
        case "aturan_ahli": return aturanAhli(s.family, s.teori);
        case "aturan_terkalibrasi": return aturanAhli(s.family, s.teori, skala[s.family] ?? 1);
        case "gbdt_dasar": return prediksiKolom(m3, s);
        case "gbdt_dasar_teori": return prediksiKolom(m4, s);
        case "rata_rata_keluarga": return rata.y[s.family] ?? rata.yGlobal;
        case "f8_teralokasi": return f8Teralokasi(s.family, s.beban);
      }
    },
    tak(m, s) {
      switch (m) {
        case "rasio_penduduk": return Math.max(0, rasioPendudukFasilitas(s.family, s.kapasitas, s.pendudukPerFasilitas) - 1);
        case "aturan_ahli": return aturanAhliTak(s.family, s.teori);
        case "aturan_terkalibrasi": return aturanAhliTak(s.family, s.teori, skala[s.family] ?? 1);
        case "gbdt_dasar": if (!m3t) throw new Error("Model tak-terlayani tidak dilatih untuk pasangan ini"); return Math.max(0, prediksiKolom(m3t, s));
        case "gbdt_dasar_teori": if (!m4t) throw new Error("Model tak-terlayani tidak dilatih untuk pasangan ini"); return Math.max(0, prediksiKolom(m4t, s));
        case "rata_rata_keluarga": return rata.yTak[s.family] ?? rata.yTakGlobal;
        case "f8_teralokasi": return f8TeralokasiTak(s.family, s.beban);
      }
    },
  };
}

const kosongStat = (): StatMonotonisitas => ({ pasangan: 0, turun: 0, persenTurun: 0, rataTurunRelatif: 0 });

export function jalankanEvaluasi(ds: Dataset, ubah: Partial<KonfigEvaluasi> = {}): HasilEvaluasi {
  const konfig: KonfigEvaluasi = { ...KONFIG_EVALUASI_BAWAAN, ...ubah };
  const S = ds.sampel;
  const n = S.length;
  const geo = geometriDataset(ds);
  const folds = bagiFold(S, konfig.nLipatan, konfig.benih, konfig.strategiLipatan, geo);
  const opsi: Partial<OpsiGBDT> = { ...OPSI_GBDT_BAWAAN, ...konfig.gbdt };
  const kuantilSendiri = keluargaKuantilSendiri(S);
  const kolDasar = kolomMetode("gbdt_dasar"), kolGab = kolomMetode("gbdt_dasar_teori");
  const L = konfig.nLipatan;
  const spasial = konfig.strategiLipatan === "spasial" || konfig.strategiLipatan === "spasial_putar";
  // peta kecamatan → lipatan, jarak fasilitas ke tiap blok, penyangga efektif, dan pendamping tiap blok (geometri murni; tak ada label di sini)
  const petaKec = new Map<string, number>();
  folds.forEach((fo, f) => { for (const k of fo.kecamatanUji) petaKec.set(k, f); });
  const jb = hitungJarakKeBlok(geo, petaKec, L);
  const pilihanPenyangga = pilihPenyangga(jb, L);
  const penyanggaKm = konfig.penyanggaKm === "otomatis" ? pilihanPenyangga.km : konfig.penyanggaKm;
  if (!(penyanggaKm >= 0) || !Number.isFinite(penyanggaKm)) throw new Error(`penyanggaKm tidak sah: ${konfig.penyanggaKm}`);
  const penyangga: Array<Set<string>> | null = penyanggaKm > 0 ? Array.from({ length: L }, (_, t) => himpunanPenyangga(jb, t, penyanggaKm)) : null;
  const pendamping = spasial ? blokTerdekat(geo, petaKec, L) : Array.from({ length: L }, (_, f) => (f + 1) % L);

  const y = Float64Array.from(S, s => s.y), yTak = Float64Array.from(S, s => s.yTak);
  const mk = () => Object.fromEntries(METODE_EVAL.map(m => [m, new Float64Array(n)])) as Record<MetodeEval, Float64Array>;
  const prediksiY = mk(), qY = mk(), prediksiTak = mk();
  const batasAtas = new Float64Array(n);
  const lipatanUji = new Int32Array(n).fill(-1);
  const lipatanDari = new Int32Array(n).fill(-1);
  folds.forEach((fo, f) => { for (const i of fo.uji) lipatanDari[i] = f; });
  const idFas = S.map(s => `${s.family}|${s.fasilitasId}`), idKec = S.map(s => s.kecamatanId);

  // Model pasangan model(t, p): dilatih tanpa blok t (yang diujikan), tanpa blok pendamping p, dan (bila ada penyangga) tanpa fasilitas yang jaraknya ke blok t < penyangga (target y).
  // Model uji blok f = model(f, pendamping[f]); kalibrasi bersarang blok f memakai model(g, f) untuk setiap g ≠ f: SATU prosedur (blok yang diujikan + satu blok yang dikeluarkan + penyangga di sekitar
  // blok yang diujikan), jadi residu kalibrasi dan residu uji berasal dari model yang setara. Tanpa penyangga model(t, p) = model(p, t) sehingga dilatih sekali (skema lama, identik bit demi bit).
  // Dilatih sekali dan dipakai ulang (urutan pemanggilan tidak memengaruhi hasil: tiap pelatihan hanya bergantung pada himpunan sampelnya).
  /** Indeks sampel latih untuk model(t, p), urut naik. */
  const indeksLatih = (t: number, p: number): number[] => {
    const hasil: number[] = [];
    for (let i = 0; i < n; i++) if (lipatanDari[i] !== t && lipatanDari[i] !== p && !(penyangga && (penyangga[t] as Set<string>).has(idFas[i]))) hasil.push(i);
    return hasil;
  };
  const cachePasangan = new Map<string, ModelPasangan>();
  const pasangan = (t: number, p: number): ModelPasangan => {
    const kunci = penyangga ? `${t}>${p}` : t < p ? `${t}-${p}` : `${p}-${t}`;
    let v = cachePasangan.get(kunci);
    if (!v) {
      const sLatih = indeksLatih(t, p).map(i => S[i]);
      if (!sLatih.length) throw new Error(`Penyangga ${penyanggaKm} km menyisakan 0 sampel latih untuk model(blok ${t}, pendamping ${p}); kecilkan penyangga`);
      v = { m3: latihPadaKolom(sLatih, kolDasar, "y", opsi), m4: latihPadaKolom(sLatih, kolGab, "y", opsi), skala: cocokkanSkalaAturan(sLatih), rata: hitungRataLatih(sLatih) };
      cachePasangan.set(kunci, v);
    }
    return v;
  };
  /** Batas atas interval lipatan f: rasio tertinggi teramati di LUAR lipatan f (data uji tak ikut menentukan). */
  const batasLipatan = (f: number) => { const sisa: number[] = []; for (let i = 0; i < n; i++) if (lipatanDari[i] !== f) sisa.push(y[i]); return hitungBatasAmati(sisa); };
  /**
   * Kalibrasi interval BERSARANG untuk lipatan uji f: residu semua lipatan g ≠ f dari model pasangan P_{f,g} (tak pernah melihat lipatan f), lalu konformal Mondrian
   * sadar-klaster (level dari jumlah fasilitas). Mengembalikan kuantil per metode, per keluarga.
   */
  const kalibrasiBersarang = (f: number) => {
    const res = Object.fromEntries(METODE_EVAL.map(m => [m, [] as number[]])) as Record<MetodeEval, number[]>;
    const kalIdx: number[] = [];
    for (let g = 0; g < L; g++) {
      if (g === f) continue;
      const mpg = pasangan(g, f);
      const Pg = buatPrediktor(mpg.m3, mpg.m4, null, null, mpg.skala, mpg.rata);
      for (const i of folds[g].uji) {
        kalIdx.push(i);
        for (const m of METODE_EVAL) res[m].push(Math.abs(S[i].y - jepitRasio(Pg.y(m, S[i])).nilai));
      }
    }
    const fam = kalIdx.map(i => S[i].family as string), fas = kalIdx.map(i => idFas[i]);
    const kal = {} as Record<MetodeEval, ReturnType<typeof kalibrasiKlaster>>;
    for (const m of METODE_EVAL) kal[m] = kalibrasiKlaster(res[m], fam, fas, konfig.alpha, kuantilSendiri, FAMILIES);
    return { kal, nResidu: kalIdx.length, nFasilitas: new Set(fas).size };
  };
  const infoKalibrasi: Array<{ nResidu: number; nFasilitas: number; batasAmati: number }> = [];
  const infoLatih: Array<{ nLatih: number; nFasilitasLatih: number }> = [];
  const kalibrasiLipatan: HasilEvaluasi["kalibrasiLipatan"] = [];
  const klip = Object.fromEntries(METODE_EVAL.map(m => [m, { nPrediksi: 0, diklipAtas: 0, diklipBawah: 0 }])) as Record<MetodeEval, StatKlip>;
  const ablasiPred = new Map<string, Float64Array>();
  const grupAblasi = konfig.ablasi ? GRUP_FITUR : [];
  for (const g of grupAblasi) ablasiPred.set(g.nama, new Float64Array(n));
  const mono = {
    total: Object.fromEntries(METODE_EVAL.map(m => [m, kosongStat()])) as Record<MetodeEval, StatMonotonisitas>,
    fam: new Map<Family, Record<MetodeEval, StatMonotonisitas>>(),
  };
  const monoJumlahRel: Record<string, number> = {};
  const cacheKF = new Map<string, ReturnType<typeof fiturKontrafaktual>>();
  const kf = (f: Family, id: string, m: number) => {
    const kunci = `${f}|${id}|${m}`;
    let v = cacheKF.get(kunci);
    if (!v) { v = fiturKontrafaktual(ds, f, id, m); cacheKF.set(kunci, v); }
    return v;
  };

  folds.forEach((fold, lip) => {
    const idxLatihUji = indeksLatih(lip, pendamping[lip]);
    const sLatih = idxLatihUji.map(i => S[i]);
    const mp = pasangan(lip, pendamping[lip]);
    infoLatih[lip] = { nLatih: idxLatihUji.length, nFasilitasLatih: new Set(idxLatihUji.map(i => idFas[i])).size };
    const m3t = latihPadaKolom(sLatih, kolDasar, "yTak", opsi), m4t = latihPadaKolom(sLatih, kolGab, "yTak", opsi);
    const P = buatPrediktor(mp.m3, mp.m4, m3t, m4t, mp.skala, mp.rata);

    // kalibrasi interval BERSARANG dari residu lipatan lain (model tak pernah melihat lipatan uji ini)
    const kb = kalibrasiBersarang(lip), batasF = batasLipatan(lip);
    infoKalibrasi[lip] = { nResidu: kb.nResidu, nFasilitas: kb.nFasilitas, batasAmati: batasF }; kalibrasiLipatan[lip] = kb.kal;
    for (const i of fold.uji) {
      lipatanUji[i] = lip; batasAtas[i] = batasF;
      for (const m of METODE_EVAL) {
        const j = jepitRasio(P.y(m, S[i]));
        prediksiY[m][i] = j.nilai; qY[m][i] = qKelompokKlaster(kb.kal[m], S[i].family);
        klip[m].nPrediksi++; if (j.atas) klip[m].diklipAtas++; if (j.bawah) klip[m].diklipBawah++;
        prediksiTak[m][i] = Math.max(0, P.tak(m, S[i]));
      }
    }

    // ablasi: hapus tiap kelompok dari model penuh
    for (const g of grupAblasi) {
      const hapus = new Set(g.kolom);
      const kol = kolGab.filter(c => !hapus.has(c));
      const mod = latihPadaKolom(sLatih, kol, "y", opsi);
      const arr = ablasiPred.get(g.nama) as Float64Array;
      for (const i of fold.uji) arr[i] = jepitRasio(prediksiKolom(mod, S[i])).nilai;
    }

    // monotonisitas: pakai fasilitas uji pada skenario dasar; hanya kapasitas fasilitas itu yang dinaikkan
    const sudah = new Set<string>();
    for (const i of fold.uji) {
      const s = S[i];
      const kunci = `${s.family}|${s.fasilitasId}`;
      if (sudah.has(kunci)) continue;
      sudah.add(kunci);
      const pemakaian = konfig.pengaliMonotonisitas.map(mult => {
        const k = kf(s.family, s.fasilitasId, mult);
        const ref: SampelRujukan = { family: s.family, kapasitas: k.kapasitas, dasar: k.dasar, teori: k.teori, pendudukPerFasilitas: k.pendudukPerFasilitas, beban: k.beban };
        return Object.fromEntries(METODE_EVAL.map(m => [m, jepitRasio(P.y(m, ref)).nilai * k.kapasitas])) as Record<MetodeEval, number>;
      });
      let tabel = mono.fam.get(s.family);
      if (!tabel) { tabel = Object.fromEntries(METODE_EVAL.map(m => [m, kosongStat()])) as Record<MetodeEval, StatMonotonisitas>; mono.fam.set(s.family, tabel); }
      for (let a = 1; a < pemakaian.length; a++) {
        for (const m of METODE_EVAL) {
          const sebelum = pemakaian[a - 1][m], sesudah = pemakaian[a][m];
          const turun = sesudah < sebelum - 1e-9;
          const rel = turun && sebelum > 0 ? (sebelum - sesudah) / sebelum : 0;
          for (const t of [mono.total[m], tabel[m]]) { t.pasangan++; if (turun) t.turun++; }
          monoJumlahRel[`T|${m}`] = (monoJumlahRel[`T|${m}`] ?? 0) + rel;
          monoJumlahRel[`${s.family}|${m}`] = (monoJumlahRel[`${s.family}|${m}`] ?? 0) + rel;
        }
      }
    }
  });

  // ---------- agregasi ----------
  const semua = Array.from({ length: n }, (_, i) => i);
  const metrikSubset = (idx: number[], m: MetodeEval): Metrik => hitungMetrik(idx.map(i => y[i]), idx.map(i => prediksiY[m][i]), idx.map(i => qY[m][i]), {
    batasAtas: idx.map(i => batasAtas[i]), klaster: { kecamatan: idx.map(i => idKec[i]), fasilitas: idx.map(i => idFas[i]) },
  });
  const metrikTak = (idx: number[], m: MetodeEval): Metrik => hitungMetrik(idx.map(i => yTak[i]), idx.map(i => prediksiTak[m][i]));
  const per = <T>(f: (m: MetodeEval) => T) => Object.fromEntries(METODE_EVAL.map(m => [m, f(m)])) as Record<MetodeEval, T>;

  const perKeluarga: HasilEvaluasi["perKeluarga"] = {};
  const perKeluargaTak: HasilEvaluasi["takTerlayani"]["perKeluarga"] = {};
  const idxKel = new Map<Family, number[]>();
  S.forEach((s, i) => { const a = idxKel.get(s.family); if (a) a.push(i); else idxKel.set(s.family, [i]); });
  const nFasilitasKel = (f: Family) => new Set((idxKel.get(f) ?? []).map(i => S[i].fasilitasId)).size;
  for (const f of FAMILIES) {
    const idx = idxKel.get(f);
    if (!idx) continue;
    perKeluarga[f] = { nFasilitas: nFasilitasKel(f), nSampel: idx.length, metode: per(m => metrikSubset(idx, m)) };
    perKeluargaTak[f] = per(m => metrikTak(idx, m));
  }

  const statMono = (t: StatMonotonisitas, kunci: string): StatMonotonisitas => ({
    pasangan: t.pasangan, turun: t.turun,
    persenTurun: t.pasangan ? (100 * t.turun) / t.pasangan : 0,
    rataTurunRelatif: t.turun ? (monoJumlahRel[kunci] ?? 0) / t.turun : 0,
  });
  const monoPerKel: HasilEvaluasi["monotonisitas"]["perKeluarga"] = {};
  for (const f of FAMILIES) { const t = mono.fam.get(f); if (t) monoPerKel[f] = per(m => statMono(t[m], `${f}|${m}`)); }

  let ablasi: HasilEvaluasi["ablasi"] = null;
  if (konfig.ablasi) {
    const referensi = metrikSubset(semua, "gbdt_dasar_teori");
    ablasi = {
      referensi, tanpaTeori: metrikSubset(semua, "gbdt_dasar"),
      hapusKelompok: GRUP_FITUR.map(g => {
        const arr = ablasiPred.get(g.nama) as Float64Array;
        const metrik = hitungMetrik(y, arr);
        const perKel: Partial<Record<Family, number>> = {};
        for (const f of FAMILIES) { const idx = idxKel.get(f); if (idx) perKel[f] = hitungMetrik(idx.map(i => y[i]), idx.map(i => arr[i])).mae; }
        return { kelompok: g.nama, tipe: g.kelompok, metrik, deltaMae: metrik.mae - referensi.mae, perKeluargaMae: perKel };
      }),
    };
  }

  const hasil: HasilEvaluasi = {
    konfig, nSampel: n, nFasilitas: new Set(S.map(s => `${s.family}|${s.fasilitasId}`)).size,
    lipatan: folds.map((fo, l) => ({
      lipatan: l, kecamatanUji: fo.kecamatanUji, kecamatanKalibrasi: folds[pendamping[l]].kecamatanUji, nLatih: infoLatih[l].nLatih,
      nKalibrasi: folds[pendamping[l]].uji.length, nUji: fo.uji.length, nFasilitasUji: new Set(fo.uji.map(i => idFas[i])).size,
      nKalibrasiBersarang: infoKalibrasi[l].nResidu, nFasilitasKalibrasi: infoKalibrasi[l].nFasilitas, batasAmati: infoKalibrasi[l].batasAmati,
      blokPendamping: pendamping[l], nFasilitasLatih: infoLatih[l].nFasilitasLatih,
      nFasilitasPenyangga: penyangga ? (penyangga[l] as Set<string>).size : 0,
      nSampelPenyangga: penyangga ? S.reduce((a, _, i) => a + (lipatanDari[i] !== l && (penyangga[l] as Set<string>).has(idFas[i]) ? 1 : 0), 0) : 0,
    })),
    skemaLipatan: {
      strategi: konfig.strategiLipatan, penyanggaDiminta: konfig.penyanggaKm, penyanggaKm, blokPendamping: pendamping,
      retensi: retensiPenyangga(jb, L, penyanggaKm), retensiKisi: pilihanPenyangga.tabel, minFraksiLatih: MIN_FRAKSI_LATIH,
      kekompakan: kekompakanPartisi(geo, petaKec, L),
    },
    kalibrasiLipatan,
    keseluruhan: per(m => metrikSubset(semua, m)),
    perKeluarga,
    takTerlayani: { keseluruhan: per(m => metrikTak(semua, m)), perKeluarga: perKeluargaTak },
    ablasi,
    monotonisitas: { keseluruhan: per(m => statMono(mono.total[m], `T|${m}`)), perKeluarga: monoPerKel },
    kelayakanBatas: klip,
    promosi: {},
    mentah: { y, yTak, prediksiY, qY, batasAtas, prediksiTak, lipatanUji },
  };
  hasil.promosi = putuskanPromosiSemua(ds, hasil, konfig.metodeModel);
  return hasil;
}

/**
 * Keputusan promosi tiap keluarga untuk konfigurasi fitur `metodeModel` yang diperlakukan sebagai "model", dari prediksi luar-lipatan `h`.
 * Dipisah dari jalankanEvaluasi supaya konfigurasi yang dikirim dapat dipilih (konfigurasi.ts) SESUDAH semua validasi silang selesai, tanpa melatih ulang.
 * Lawan model: aturan ahli (diagnostik benchmark), konstanta rata-rata, dan f8_teralokasi (angka yang tampil di aplikasi bila model tak dipromosikan).
 */
export function putuskanPromosiSemua(ds: Dataset, h: HasilEvaluasi, metodeModel: MetodeModel): HasilEvaluasi["promosi"] {
  const S = ds.sampel, y = h.mentah.y, prediksiY = h.mentah.prediksiY;
  const idxKel = new Map<Family, number[]>();
  S.forEach((s, i) => { const a = idxKel.get(s.family); if (a) a.push(i); else idxKel.set(s.family, [i]); });
  const promosi: HasilEvaluasi["promosi"] = {};
  for (const f of FAMILIES) {
    const k = h.perKeluarga[f];
    if (!k) continue;
    promosi[f] = putuskanPromosi({
      family: f, nFasilitas: k.nFasilitas, maeModel: k.metode[metodeModel].mae, maeAturan: k.metode.aturan_ahli.mae, maeRataRata: k.metode.rata_rata_keluarga.mae,
      maeF8: k.metode.f8_teralokasi.mae,
      cakupan: k.metode[metodeModel].cakupan as number,
      dasar: (() => {
        const ii = (idxKel.get(f) ?? []).filter(i => S[i].skenario === 0);
        if (!ii.length) return undefined;
        const mm = (m: MetodeEval) => hitungMetrik(ii.map(i => y[i]), ii.map(i => prediksiY[m][i])).mae;
        return { maeModel: mm(metodeModel), maeAturan: mm("aturan_ahli"), maeRataRata: mm("rata_rata_keluarga"), maeF8: mm("f8_teralokasi"), n: ii.length };
      })(),
      sdTarget: (() => { const ii = idxKel.get(f) ?? []; if (!ii.length) return 0; const m = ii.reduce((s2, i) => s2 + y[i], 0) / ii.length; return Math.sqrt(ii.reduce((s2, i) => s2 + (y[i] - m) ** 2, 0) / ii.length); })(),
    }, AMBANG_PROMOSI);
  }
  return promosi;
}

export { BATAS_PAKAI };
