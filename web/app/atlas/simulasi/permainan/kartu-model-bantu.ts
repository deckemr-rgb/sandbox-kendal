// Bagian murni kartu model (tanpa React): tipe artefak, daftar syarat promosi, pembacaan hasil syarat, dan penerjemah istilah.
import { idAngka, nf0, nf1, nf2 } from "./format.ts";

export interface Metrik { mae: number; rmse: number; cakupan: number; n: number }
/** Hasil satu syarat promosi untuk satu keluarga: bentuk terstruktur artefak (id teks, lulus true/false/null, alasan berangka); bentuk lama (id nomor) tetap dibaca. */
export interface SyaratHasil { id?: string | number; kode?: string; lulus?: boolean | null; ok?: boolean | null; catatan?: string; alasan?: string; nilai?: number | null }
/** Definisi syarat di artefak (kartu.promosi.daftar_syarat). */
export interface SyaratDef { id: string; judul: string; kalimat_awam: string; ambang?: unknown; ambang_teks: string; tahap?: string }
export interface PerKeluarga {
  status: string; n_fasilitas: number; mae_model: number; mae_aturan_ahli: number; alasan: string[]; syarat?: SyaratHasil[];
  ringkasan_awam?: string; mae_f8_teralokasi?: number | null; mae_konstanta?: number | null; data_kurang_hud?: boolean;
}
/** Kejujuran benchmark (kartu.kejujuran_benchmark): apa yang dan tidak dibuktikan benchmark sintetis, serta syarat promosi pada data nyata dari dinas. */
export interface KejujuranBenchmark {
  ringkasan_awam: string; jenis_bukti: string; bukti_yang_diberikan: string[]; bukti_yang_tidak_diberikan: string[];
  syarat_promosi_pada_data_nyata: string[]; penggunaan_untuk_kebijakan: string[]; yang_sudah_siap?: string | string[];
}
/** Cakupan satu sumber interval beserta galat baku sadar-klaster (kartu.kalibrasi_interval.keseluruhan.*). */
export interface CakupanKeseluruhan {
  n: number; cakupan: number; galat_baku: number | null; selang_95: [number, number] | null; klaster_galat_baku: string | null; lebar_rata?: number; memenuhi_nominal_dalam_toleransi: boolean | null;
}
/** Satu sumber interval pada satu keluarga (kartu.kalibrasi_interval.per_keluarga[f].model | aturan_f8 | aturan_ahli_2sfca). */
export interface IntervalKeluarga {
  status: string; label: string; terkalibrasi: boolean; q: number | null; n_fasilitas_kalibrasi: number; level_kuantil: number | null; status_kuantil: string;
  cakupan: number | null; galat_baku: number | null; selang_95: [number, number] | null; klaster_galat_baku: string | null; memenuhi_nominal_dalam_toleransi: boolean | null;
  /**
   * Klaim cakupan (kartu baru; opsional agar kartu lama tetap terbaca). `cakupan_dapat_diklaim` false = "tak terhitung": unit uji (fasilitas atau kecamatan) kurang dari `ambang_n_min`,
   * sehingga cakupan, galat_baku, dan selang_95 SENGAJA null (bukan "100 % ± 0 poin"); sebabnya di `alasan_tak_terhitung`; angka mentahnya hanya deskripsi di `cakupan_mentah`.
   * `metode_selang`: "klaster_normal" (galat baku sadar-klaster, jenis layanan besar) atau "wilson" (jenis layanan kecil: selang_95 = selang Wilson pada `n_unit_uji` unit, galat_baku null).
   */
  cakupan_dapat_diklaim?: boolean; alasan_tak_terhitung?: string | null; ambang_n_min?: number; n_unit_uji?: number | null;
  metode_selang?: "klaster_normal" | "wilson" | null; cakupan_mentah?: number | null;
}
/** Kalibrasi interval (kartu.kalibrasi_interval): cakupan ± galat baku untuk semua keluarga, termasuk yang memakai interval aturan F8. */
export interface KalibrasiInterval {
  skema: string; alpha: number; cakupan_nominal: number; jendela_terkalibrasi: [number, number]; batas_amati: number; toleransi_sampling: string; aturan_data_kurang: string;
  bentuk_interval?: string; alasan_unit?: string;
  /** Minimum unit uji independen agar cakupan sebuah jenis layanan boleh dikutip, dan aturan klaimnya (satu kalimat panjang). Opsional: kartu lama tak memuatnya. */
  ambang_n_min?: number; aturan_klaim_cakupan?: string;
  penjepitan?: { bagian_sampel_di_atas_batas_pakai: number; catatan: string; cakupan_bila_dijepit_1_1?: Record<string, number> };
  keseluruhan: { model_terkirim: CakupanKeseluruhan; aturan_f8: CakupanKeseluruhan; aturan_ahli: CakupanKeseluruhan };
  /** `cakupan_tak_terhitung`: jumlah jenis layanan yang rentang tampilnya tak punya angka cakupan (unit uji < ambang); tidak menjadi status baru, jadi empat hitungan lain tetap berjumlah jumlah_keluarga. */
  ringkasan_interval_tampil: { terkalibrasi: number; tidak_terkalibrasi: number; data_kurang: number; tanpa_data: number; jumlah_keluarga: number; cakupan_tak_terhitung?: number };
  per_keluarga: Record<string, { n_fasilitas: number; status_promosi: string; interval_tampil: string; model: IntervalKeluarga; aturan_f8: IntervalKeluarga; aturan_ahli_2sfca: IntervalKeluarga }>;
}
export interface Kartu {
  judul: string; pernyataan_wajib: string;
  /** Opsional: kartu lama (sebelum kalibrasi bersarang) tidak memuatnya. */
  kejujuran_benchmark?: KejujuranBenchmark; kalibrasi_interval?: KalibrasiInterval;
  data: { jumlah_zona: number; jumlah_fasilitas: number; kapasitas_dari_data: number; kapasitas_asumsi: number; sha256: string; fasilitas_per_keluarga_bersampel?: Record<string, number>;
    status_per_atribut?: Record<string, string>; status_penduduk?: string; keluarga_data_kurang?: string[]; ambang_data_kurang?: number; penyaringan_sumber?: unknown };
  dunia_sintetis: { jumlah_sampel: number; penguncian: string };
  validasi: { jumlah_lipatan: number; skema: string; ulangan?: unknown };
  perbandingan: { nama_metode: Record<string, string>; keseluruhan: Record<string, Metrik>; metode_terkirim?: string };
  promosi: { ambang: { nFasilitasMin: number; rasioMae: number; cakupanMin?: number; cakupanMaks?: number; selisihF8Maks?: number }; daftar_syarat?: SyaratDef[];
    ringkasan?: { dipromosikan: number; aturan: number; data_kurang: number; jumlah_keluarga: number }; per_keluarga: Record<string, PerKeluarga> };
  monotonisitas: { keseluruhan: Record<string, { pasangan: number; turun: number }> };
  temuan: string[]; batas_penggunaan: string[];
}

/**
 * Metode yang DIKIRIM aplikasi, dibaca dari artefak (`perbandingan.metode_terkirim`); bila tidak tercatat atau tanpa metrik, `gbdt_dasar`.
 * Semua angka "model" di kartu berasal dari metode ini, bukan dari varian lain yang hanya dibandingkan.
 */
export function metodeDikirim(p: Pick<Kartu["perbandingan"], "keseluruhan" | "metode_terkirim">): string {
  const k = p.metode_terkirim;
  return k && p.keseluruhan[k] ? k : "gbdt_dasar";
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Rentang (interval) pada prakiraan dan kalibrasinya, dibaca dari artefak/prakiraan; tidak ada angka yang diketik di sini.
// ---------------------------------------------------------------------------------------------------------------------------------

export type StatusRentang = "terkalibrasi" | "tidak_terkalibrasi" | "data_kurang" | "tanpa_data" | "tanpa_interval";

/** Kata awam untuk status rentang (lapisan utama kartu fasilitas dan kartu model). */
export const KATA_STATUS_RENTANG: Record<StatusRentang, string> = {
  terkalibrasi: "terkalibrasi",
  tidak_terkalibrasi: "tidak terkalibrasi",
  data_kurang: "data kurang",
  tanpa_data: "tanpa data uji",
  tanpa_interval: "tanpa rentang",
};

/** Bagian prakiraan (mesin/ml/prakiraan.ts) yang dibutuhkan pesan rentang; hanya bentuk, supaya berkas ini tidak bergantung pada mesin. */
export interface InfoRentang {
  rasio: number; bawah: number; atas: number;
  cakupan_interval: number | null; cakupan_se?: number | null; interval_terkalibrasi: boolean;
  /** false = cakupan tak terhitung (unit uji terlalu sedikit): cakupan_interval dan cakupan_se null. */ cakupan_dapat_diklaim?: boolean;
  interval_status?: StatusRentang; interval_label?: string; batas_atas_interval?: number; tanpa_interval?: boolean;
}
export interface PesanRentang {
  status: StatusRentang;
  /** "10 sampai 20"-gaya rentang tampil ("0,45–0,93"); null bila tanpa rentang */ rentang: string | null;
  /** kalimat pembuka yang ditebalkan (hanya untuk peringatan); null bila tidak ada */ tebal: string | null;
  kalimat: string;
  /** kalimat tentang batas atas rentang; null bila batas atas tidak melewati 1 */ batas: string | null;
}

/**
 * Pesan rentang untuk kartu fasilitas. `asal`: "model" (prakiraan pohon keputusan), "f8" (hitungan aturan tetap beserta rentang kalibrasinya),
 * "aturan" (aturan benchmark untuk fasilitas di luar jangkauan). Satu pesan koheren: status "data kurang" dan "tanpa data uji" TIDAK pernah disebut terkalibrasi
 * atau dibaca sebagai 80%; status "tanpa rentang" hanya untuk artefak lama.
 */
export function pesanRentang(p: InfoRentang, asal: "model" | "f8" | "aturan"): PesanRentang {
  const status: StatusRentang = p.interval_status ?? (p.tanpa_interval ? "tanpa_interval" : p.interval_terkalibrasi ? "terkalibrasi" : "tidak_terkalibrasi");
  const rentang = status === "tanpa_interval" ? null : `${nf2.format(p.bawah)}–${nf2.format(p.atas)}`;
  const pct = p.cakupan_interval === null || p.cakupan_interval === undefined ? null : `${nf0.format(p.cakupan_interval * 100)}%${typeof p.cakupan_se === "number" ? ` ± ${nf0.format(p.cakupan_se * 100)} poin` : ""}`;
  const jenis = asal === "model" ? "Rentang perkiraan model" : asal === "f8" ? "Rentang di sekitar hitungan aturan tetap" : "Rentang aturan benchmark";
  // "dipotong" hanya bila batas atas rentang benar-benar menyentuh batas teramati; selain itu rentang sekadar tidak boleh melewatinya
  const tinggiBatas = p.batas_atas_interval ?? 1.1;
  const batas = status !== "tanpa_interval" && p.atas > 1
    ? `${p.atas >= tinggiBatas - 0.005 ? `Batas atas dipotong di ${nf2.format(tinggiBatas)}` : `Rentang tidak melewati ${nf2.format(tinggiBatas)}`} (pemakaian tertinggi yang pernah teramati di dunia contoh); boleh melewati 1 karena pemakaian dapat melebihi kapasitas.` : null;
  const makna = asal === "model" ? "Tidak dijamin untuk Kendal."
    : "Rentang ini menunjukkan seberapa jauh pemakaian di dunia contoh menyimpang dari hitungan aturan tetap; bukan ketidakpastian pemakaian nyata di Kendal.";
  // fasilitas uji terlalu sedikit: angka cakupan sengaja tidak dihitung; pesan menyebutnya terang-terangan (bukan "100%" dan bukan nol)
  const takTerhitung = p.cakupan_dapat_diklaim === false ? " Cakupan rentang ini tak terhitung: fasilitas ujinya terlalu sedikit, jadi tidak ada angka ketepatan yang dapat dikutip." : "";
  if (status === "tanpa_interval") return { status, rentang, tebal: null, batas, kalimat: "Hitungan pasti dari kebutuhan warga dan kapasitas, tanpa rentang: kartu model yang terpasang belum memuat uji rentang untuk jenis layanan ini." };
  if (status === "terkalibrasi") return { status, rentang, tebal: null, batas, kalimat: `${jenis}: ${rentang}.${pct === null ? "" : ` Pada uji silang ${pct} kasus uji jatuh di dalamnya (sasaran 80%).`}${takTerhitung} ${makna}` };
  if (status === "tidak_terkalibrasi") return { status, rentang, batas, tebal: `${jenis} ${rentang} tidak terkalibrasi untuk jenis layanan ini`, kalimat: `${pct === null ? "" : `: pada uji silang ${pct} kasus uji jatuh di dalamnya, bukan 80%`}. Baca sebagai ukuran sebaran kasar.${takTerhitung} ${makna}` };
  if (status === "data_kurang") return { status, rentang, tebal: null, batas, kalimat: `${jenis}: ${rentang}. Data kurang: jenis layanan ini hanya punya sedikit fasilitas di data contoh, jadi lebar rentang sengaja dibuat konservatif dan tidak boleh dibaca sebagai 80%.${takTerhitung} ${makna}` };
  return { status, rentang, tebal: null, batas, kalimat: `${jenis}: ${rentang}. Jenis layanan ini tidak ada di data uji, jadi lebar rentang memakai gabungan semua jenis layanan dan tidak mengklaim cakupan.${takTerhitung} ${makna}` };
}

/** Label rentang dari mesin (interval_label) ditulis ulang dalam bahasa awam untuk lapisan "Detail teknis". */
export function awamkanLabelRentang(t: string): string {
  return awamkan(t.replace(/Interval aturan F8 \(kalibrasi CV\)/g, "Rentang hitungan aturan tetap (kalibrasi uji silang)")
    .replace(/Interval aturan 2SFCA benchmark \(kalibrasi CV\)/g, "Rentang aturan benchmark (kalibrasi uji silang)")
    .replace(/Rentang perkiraan model \(pohon keputusan\), 80 %/g, "Rentang perkiraan model, 80%"))
    .replace(/\bCV\b/g, "uji silang").replace(/\b2SFCA\b/g, "aturan benchmark");
}

export interface RingkasCakupan {
  /** "angka" = cakupan ± galat baku; "selang" = cakupan dengan selang Wilson; "tak_terhitung" = unit uji terlalu sedikit; "tanpa_cakupan" = tak ada angka (kartu lama atau tanpa kasus uji). */
  jenis: "angka" | "selang" | "tak_terhitung" | "tanpa_cakupan";
  /** Kalimat/angka siap tampil (koma desimal); tak pernah memuat "± 0 poin". */
  teks: string;
  /** false bila angkanya tidak boleh dikutip sebagai ukuran ketepatan. */
  dapatDikutip: boolean;
}

/**
 * Cara menulis cakupan satu baris rentang tanpa presisi palsu: unit uji kurang dari ambang → "tak terhitung" beserta alasan; jenis layanan kecil → selang Wilson (bukan galat baku klaster);
 * galat baku 0 (kartu lama dari klaster seragam) tidak ditulis sebagai "± 0 poin". Murni dari bidang kartu; tak ada angka yang diketik di sini.
 */
export function ringkasCakupan(iv: Pick<IntervalKeluarga, "cakupan" | "galat_baku" | "selang_95"> & Partial<Pick<IntervalKeluarga, "cakupan_dapat_diklaim" | "ambang_n_min" | "n_unit_uji" | "alasan_tak_terhitung">>): RingkasCakupan {
  const pct = (v: number) => `${nf1.format(100 * v)}%`;
  if (iv.cakupan_dapat_diklaim === false) {
    const n = iv.n_unit_uji ?? 0, amb = iv.ambang_n_min;
    return { jenis: "tak_terhitung", dapatDikutip: false, teks: `tak terhitung (hanya ${nf0.format(n)} fasilitas uji${amb === undefined ? "" : `; minimal ${nf0.format(amb)}`})` };
  }
  if (iv.cakupan === null || iv.cakupan === undefined) return { jenis: "tanpa_cakupan", dapatDikutip: false, teks: "–" };
  if (typeof iv.galat_baku === "number" && iv.galat_baku > 0) return { jenis: "angka", dapatDikutip: true, teks: `${pct(iv.cakupan)} ± ${nf1.format(100 * iv.galat_baku)} poin` };
  if (iv.selang_95) return { jenis: "selang", dapatDikutip: true, teks: `${pct(iv.cakupan)} (selang 95%: ${pct(iv.selang_95[0])}–${pct(iv.selang_95[1])})` };
  return { jenis: "angka", dapatDikutip: true, teks: pct(iv.cakupan) };
}

/** Status dan angka rentang yang TAMPIL di permainan untuk satu keluarga (model bila dipromosikan, selain itu hitungan aturan tetap), dari kartu.kalibrasi_interval. */
export function rentangTampil(b: NonNullable<Kartu["kalibrasi_interval"]>["per_keluarga"][string]): { sumber: "model" | "f8"; iv: IntervalKeluarga } {
  return b.interval_tampil === "model_gbdt" ? { sumber: "model", iv: b.model } : { sumber: "f8", iv: b.aturan_f8 };
}

/** Syarat promosi, urut. Dari artefak bila ada (kartu.promosi.daftar_syarat), selain itu tujuh syarat bawaan dari ambang. */
export interface SyaratTampil { no: number; id?: string; nama: string; penjelasan: string; ambangTeks?: string; tahap?: string }
export function daftarSyarat(p: Pick<Kartu["promosi"], "ambang"> & { daftar_syarat?: SyaratDef[] }): SyaratTampil[] {
  if (p.daftar_syarat?.length) return p.daftar_syarat.map((d, i) => ({ no: i + 1, id: d.id, nama: d.judul, penjelasan: idAngka(d.kalimat_awam), ambangTeks: d.ambang_teks, tahap: d.tahap }));
  const amb = p.ambang;
  const lo = Math.round((amb.cakupanMin ?? 0.75) * 100), hi = Math.round((amb.cakupanMaks ?? 0.85) * 100);
  return [
    { no: 1, nama: "Fasilitas cukup", penjelasan: `Minimal ${amb.nFasilitasMin} fasilitas di keluarga itu agar model punya cukup contoh.` },
    { no: 2, nama: "Lebih akurat dari aturan ahli", penjelasan: `Rata-rata selisih (MAE) model tidak lebih dari ${nf2.format(amb.rasioMae)} kali milik aturan ahli (pembanding).` },
    { no: 3, nama: "Lebih akurat dari tebakan rata-rata", penjelasan: `MAE model tidak lebih dari ${nf2.format(amb.rasioMae)} kali tebakan paling sederhana (selalu menebak rata-rata keluarga itu).` },
    { no: 4, nama: "Unggul pada keadaan dasar", penjelasan: `Pada keadaan dasar saja (tanpa gangguan acak), MAE model tetap tidak lebih dari ${nf2.format(amb.rasioMae)} kali pembanding terbaik.` },
    { no: 5, nama: "Rentang 80% jujur", penjelasan: `Rentang perkiraan yang diklaim 80% benar-benar memuat nilai sebenarnya pada ${lo}–${hi}% kasus uji.` },
    { no: 6, nama: "Hasil stabil", penjelasan: "Keputusan sama pada semua ulangan (pembagian kelompok dan dunia buatan yang berbeda); satu ulangan gagal berarti tidak lolos." },
    { no: 7, nama: "Sejalan dengan hitungan aturan tetap", penjelasan: `Selisih median antara perkiraan model dan hitungan aturan tetap tidak lebih dari ${nf2.format(amb.selisihF8Maks ?? 0.15)} (F8 di bagian Rumus).` },
  ];
}

export type HasilSyarat = "lulus" | "gagal" | "tidak_diperiksa";

/**
 * Hasil tiap syarat untuk satu keluarga, urut menurut `daftar` (bawaan: tujuh syarat lama). Bila artefak menyertakan `syarat` terstruktur dengan id yang cocok dengan daftar,
 * itu dipakai (lulus true/false/null + alasan); bentuk lama bernomor tetap dibaca; selain itu dibaca dari kalimat `alasan` (skrip pelatihan lama).
 */
export function hasilSyarat(r: PerKeluarga, daftar?: SyaratTampil[]): { hasil: HasilSyarat[]; catatan: (string | undefined)[] } {
  const n = daftar?.length ?? 7;
  const hasil: HasilSyarat[] = Array(n).fill("tidak_diperiksa"), catatan: (string | undefined)[] = Array(n).fill(undefined);
  if (Array.isArray(r.syarat) && r.syarat.length) {
    const perId = new Map((daftar ?? []).map((d, i) => [d.id, i] as const));
    r.syarat.forEach((s, i) => {
      const sid = String(s.id ?? s.kode ?? "");
      const idx = perId.has(sid) ? perId.get(sid)! : (Number(sid.replace(/\D/g, "")) || i + 1) - 1;
      const v = s.lulus ?? s.ok;
      if (idx >= 0 && idx < n) { hasil[idx] = v === null || v === undefined ? "tidak_diperiksa" : v ? "lulus" : "gagal"; catatan[idx] = s.catatan ?? s.alasan; }
    });
    return { hasil, catatan };
  }
  for (const a of r.alasan) {
    const lulus = /lulus\.?$|terpenuhi\.|^Stabil:|Sesuai dengan F8/.test(a) && !/^Tidak stabil|^Tidak sesuai/.test(a);
    const set = (i: number, ok: boolean) => { if (i < n) { hasil[i] = ok ? "lulus" : "gagal"; catatan[i] = a; } };
    if (/^Data kurang/.test(a)) set(0, false);
    else if (/^Fasilitas \d+ ≥/.test(a)) set(0, true);
    else if (/^Pada skenario dasar saja/.test(a)) set(3, /: lulus\.?$/.test(a));
    else if (/MAE konstanta rata-rata|konstanta rata-rata/.test(a) && /^MAE model/.test(a)) set(2, /: lulus\.?$/.test(a));
    else if (/^MAE model/.test(a)) set(1, /: lulus\.?$/.test(a));
    else if (/^Cakupan interval/.test(a)) set(4, /: lulus\.?$/.test(a));
    else if (/^Stabil:|^Tidak stabil/.test(a)) set(5, !/^Tidak stabil/.test(a));
    else if (/^Sesuai dengan F8|^Tidak sesuai dengan F8|^Tidak sejalan/.test(a)) set(6, lulus && !/^Tidak/.test(a));
  }
  return { hasil, catatan };
}

/** Pengenal internal dalam teks artefak diganti nama awam untuk lapisan utama; teks asli tetap ada di lapisan teknis. */
export function awamkan(t: string): string {
  return idAngka(t)
    .replace(/\bgbdt_dasar_teori\b/g, "model pohon + ciri teori").replace(/\bgbdt_dasar\b/g, "model pohon ciri dasar")
    .replace(/\baturan_terkalibrasi\b/g, "aturan ahli yang diskalakan").replace(/\brata_rata_keluarga\b/g, "tebakan rata-rata keluarga")
    .replace(/\baturan_ahli\b/g, "aturan ahli").replace(/\brasio_penduduk\b/g, "rasio sederhana")
    .replace(/\bparameter\.ts\b/g, "berkas parameter").replace(/\bcakupanKirim\b/g, "cakupan rentang yang dipakai di permainan")
    .replace(/\bmodel_luar_rentang\b/g, "ciri di luar rentang latih").replace(/KONFIG_SINTETIS_BAWAAN/g, "konfigurasi dunia buatan")
    .replace(/\s*\(memenuhi_nominal_dalam_toleransi\)/g, "").replace(/\bbatasAmati\b/g, "batas atas teramati").replace(/\bjatuhKeGlobal\b/g, "memakai sebaran gabungan").replace(/\bcakupanSe\b/g, "galat baku cakupan")
    .replace(/\bGBDT\b/g, "pohon keputusan").replace(/ρ_f/g, "tingkat pemakaian dasar")
    // "keluarga" di artefak berarti jenis layanan (bagi perencana daerah, "keluarga" berarti rumah tangga); kata yang ditulis kapital untuk penekanan diturunkan
    .replace(/\b(Keluarga)\b/g, "Jenis layanan").replace(/\bkeluarga\b/g, "jenis layanan")
    .replace(/\b(?:aturan|hitungan) F8(?: teralokasi)?\b/g, "hitungan aturan tetap (F8)").replace(/\blipatan\b/g, "kelompok kecamatan")
    .replace(/\b(BARU|BERSARANG|BUATAN|BUKAN|CARA|METODOLOGI|SAMPEL|SEMUA|SELURUH|SETIAP|TIDAK)\b/g, m => m.toLowerCase());
}

