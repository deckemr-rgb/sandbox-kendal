// Aturan promosi model per keluarga (spesifikasi §5). Model dipakai untuk satu keluarga HANYA bila SEMUA syarat berikut terpenuhi
// (DAFTAR_SYARAT di bawah memuat kalimat awam dan ambang tiap syarat; tiap keputusan membawa hasil per syarat + alasan berangka):
//   ukuran             ≥ 20 fasilitas
//   target_bervariasi  simpangan baku rasio pemakaian > 0
//   mae_vs_f8          MAE_cv ≤ 0,95 × MAE F8 teralokasi (angka yang SEBENARNYA tampil bila model tak dipakai; lawan yang bermakna)
//   mae_vs_konstanta   MAE_cv ≤ 0,95 × MAE konstanta rata-rata keluarga (tanpa struktur)
//   mae_vs_aturan_ahli MAE_cv ≤ 0,95 × MAE aturan ahli 2SFCA (pembanding benchmark; BUKAN fallback yang dikirim, jadi bukan satu-satunya lawan)
//   dasar_vs_f8, dasar_vs_konstanta   hal yang sama pada skenario dasar saja (kapasitas dan permintaan Kendal tanpa gangguan)
//   cakupan            cakupan interval ∈ [0,75; 0,85] (validasi silang berkelompok BERSARANG: kuantil dari residu lipatan lain, model tak pernah melihat lipatan uji)
//   kestabilan         keputusan yang sama pada SEMUA ulangan (terapkanKestabilan)
//   kesesuaian_f8      selisih median |model − min(1, F8)| ≤ 0,15 pada fasilitas dunia dasar (terapkanKesesuaianF8)
//   rentang_fitur      fitur fasilitas di dalam rentang latih (dinilai per fasilitas saat dipakai, model.ts)
// "Kebenaran" yang dipakai semua MAE adalah benchmark SINTETIS: lulus berarti model menirukan generator sintetis lebih baik daripada lawannya, bukan akurat di Kendal.
// Di bawah 20 fasilitas: status "data_kurang", jatuh ke F8/aturan. Gagal syarat lain: "aturan".
import type { Family } from "../jenis.ts";
import { dk } from "../rumus.ts";
import { JENDELA_KALIBRASI } from "./konstanta.ts";

/** Jendela cakupan [cakupanMin; cakupanMaks] = JENDELA_KALIBRASI (konstanta.ts): SATU definisi untuk syarat promosi dan tanda "terkalibrasi" saat dipakai. */
export const AMBANG_PROMOSI = { nFasilitasMin: 20, rasioMae: 0.95, cakupanMin: JENDELA_KALIBRASI[0], cakupanMaks: JENDELA_KALIBRASI[1] } as const;
/** Batas selisih median |model − min(1, F8)| pada fasilitas dunia dasar; di atas ini model dan F8 saling bertentangan dan keluarga tidak dipromosikan. */
export const SELISIH_F8_MAKS = 0.15;

export type StatusPromosi = "dipromosikan" | "aturan" | "data_kurang";

export type IdSyarat =
  | "ukuran" | "target_bervariasi" | "mae_vs_f8" | "mae_vs_konstanta" | "mae_vs_aturan_ahli" | "dasar_vs_f8" | "dasar_vs_konstanta"
  | "cakupan" | "kestabilan" | "kesesuaian_f8" | "rentang_fitur";

/** Hasil satu syarat untuk satu keluarga. lulus === null: tidak dinilai (alasan menjelaskan mengapa). */
export interface HasilSyarat { id: IdSyarat; lulus: boolean | null; nilai: number | null; ambang: number | null; alasan: string }

export interface InfoSyarat {
  id: IdSyarat;
  /** Judul pendek bahasa Indonesia. */
  judul: string;
  /** Kalimat awam yang siap ditampilkan di UI. */
  kalimat: string;
  /** Nilai ambang numerik (null bila syarat tidak berambang tunggal); `ambangTeks` memuat bentuk tampil dengan koma desimal. */
  ambang: number | [number, number] | null;
  ambangTeks: string;
  /** Tahap penilaian: pada kartu (per keluarga) atau saat dipakai (per fasilitas). */
  tahap: "kartu" | "saat_dipakai";
}

const f4 = (x: number) => dk(x, 4);
/** Ambang tampil dengan koma desimal gaya Indonesia (2 desimal), mis. 0,95 dan [0,75; 0,85]. */
const f2 = (x: number) => dk(x, 2);
const r = AMBANG_PROMOSI.rasioMae;

export const DAFTAR_SYARAT: readonly InfoSyarat[] = [
  { id: "ukuran", judul: "Cukup fasilitas", tahap: "kartu", ambang: AMBANG_PROMOSI.nFasilitasMin, ambangTeks: `≥ ${AMBANG_PROMOSI.nFasilitasMin} fasilitas`,
    kalimat: `Keluarga layanan harus punya sedikitnya ${AMBANG_PROMOSI.nFasilitasMin} fasilitas; di bawah itu model tidak punya cukup contoh untuk dinilai.` },
  { id: "target_bervariasi", judul: "Pemakaian bervariasi", tahap: "kartu", ambang: 0, ambangTeks: "simpangan baku > 0",
    kalimat: "Pemakaian pada data uji harus bervariasi; bila semuanya sama, tidak ada yang dapat dipelajari dan perbandingan galat tidak bermakna." },
  { id: "mae_vs_f8", judul: "Lebih baik dari hitungan F8", tahap: "kartu", ambang: r, ambangTeks: `MAE model ≤ ${f2(r)} × MAE F8 teralokasi`,
    kalimat: `Galat rata-rata model pada uji silang harus sekurang-kurangnya 5 % lebih kecil daripada galat hitungan F8 (kebutuhan dibagi kapasitas), yaitu angka yang tampil di aplikasi bila model tidak dipakai.` },
  { id: "mae_vs_konstanta", judul: "Lebih baik dari tebakan rata-rata", tahap: "kartu", ambang: r, ambangTeks: `MAE model ≤ ${f2(r)} × MAE rata-rata keluarga`,
    kalimat: "Galat model harus sekurang-kurangnya 5 % lebih kecil daripada menebak rata-rata pemakaian keluarga itu untuk semua fasilitas (tanpa struktur apa pun)." },
  { id: "mae_vs_aturan_ahli", judul: "Lebih baik dari aturan ahli", tahap: "kartu", ambang: r, ambangTeks: `MAE model ≤ ${f2(r)} × MAE aturan ahli`,
    kalimat: "Galat model harus sekurang-kurangnya 5 % lebih kecil daripada aturan ahli 2SFCA bawaan benchmark (pembanding tambahan; bukan angka yang tampil di aplikasi)." },
  { id: "dasar_vs_f8", judul: "Menang pada keadaan dasar (lawan F8)", tahap: "kartu", ambang: r, ambangTeks: `MAE dasar ≤ ${f2(r)} × MAE F8 teralokasi`,
    kalimat: "Keunggulan atas hitungan F8 harus muncul juga pada keadaan dasar Kendal (kapasitas dan kebutuhan apa adanya), bukan hanya pada skenario gangguan campuran." },
  { id: "dasar_vs_konstanta", judul: "Menang pada keadaan dasar (lawan rata-rata)", tahap: "kartu", ambang: r, ambangTeks: `MAE dasar ≤ ${f2(r)} × MAE rata-rata keluarga`,
    kalimat: "Keunggulan atas tebakan rata-rata harus muncul juga pada keadaan dasar Kendal." },
  { id: "cakupan", judul: "Interval terkalibrasi", tahap: "kartu", ambang: [AMBANG_PROMOSI.cakupanMin, AMBANG_PROMOSI.cakupanMaks], ambangTeks: `cakupan ∈ [${f2(AMBANG_PROMOSI.cakupanMin)}; ${f2(AMBANG_PROMOSI.cakupanMaks)}]`,
    kalimat: "Rentang ketidakpastian 80 % harus benar-benar memuat nilai sebenarnya pada sekitar 75 sampai 85 persen data uji; di luar itu rentangnya tidak boleh dipercaya." },
  { id: "kestabilan", judul: "Keputusan stabil", tahap: "kartu", ambang: null, ambangTeks: "sama pada semua ulangan",
    kalimat: "Keputusan memakai model harus sama pada semua ulangan uji (pembagian kecamatan lain dan dunia benchmark berbenih lain); bila berubah-ubah, hasilnya bergantung pada keberuntungan." },
  { id: "kesesuaian_f8", judul: "Tidak bertentangan dengan F8", tahap: "kartu", ambang: SELISIH_F8_MAKS, ambangTeks: `selisih median ≤ ${f2(SELISIH_F8_MAKS)}`,
    kalimat: "Pada fasilitas Kendal apa adanya, angka model dan angka F8 tidak boleh berbeda terlalu jauh (selisih median paling banyak 0,15), agar satu fasilitas tidak punya dua cerita beban yang bertentangan." },
  { id: "rentang_fitur", judul: "Kasus di dalam rentang latih", tahap: "saat_dipakai", ambang: null, ambangTeks: "fitur di dalam rentang data latih",
    kalimat: "Saat dipakai, ciri fasilitas (kapasitas, kebutuhan sekitar) harus berada di dalam rentang yang pernah dilihat model; di luar itu aplikasi kembali ke hitungan F8." },
];

export interface SkorKeluarga {
  family: Family;
  nFasilitas: number;
  maeModel: number;
  maeAturan: number;
  /** MAE konstanta rata-rata per keluarga (acuan tanpa struktur); bila ada, ikut menjadi syarat. */
  maeRataRata?: number;
  /** MAE F8 teralokasi = angka yang tampil di aplikasi bila model tak dipromosikan; bila ada, ikut menjadi syarat. */
  maeF8?: number;
  cakupan: number;
  /** Simpangan baku target latih keluarga; ≈ 0 berarti target degenerat (tidak ada yang dipelajari, MAE tidak bermakna). */
  sdTarget?: number;
  /** MAE pada skenario dasar saja (kapasitas dan permintaan Kendal tanpa gangguan): rezim pemakaian nyata, bukan campuran skenario gangguan. */
  dasar?: { maeModel: number; maeAturan: number; maeRataRata: number; maeF8?: number; n: number };
}

export interface KeputusanPromosi extends SkorKeluarga {
  status: StatusPromosi;
  sumber: "model" | "aturan";
  /** Satu kalimat per syarat yang dievaluasi (lulus maupun gagal), dengan angka. */
  alasan: string[];
  /** Hasil terstruktur per syarat, urutan = DAFTAR_SYARAT; selalu lengkap (syarat yang tak dinilai berstatus lulus null). */
  syarat: HasilSyarat[];
}

function kosong(): HasilSyarat[] {
  return DAFTAR_SYARAT.map(s => ({ id: s.id, lulus: null, nilai: null, ambang: typeof s.ambang === "number" ? s.ambang : null, alasan: s.tahap === "saat_dipakai" ? "Dinilai pada setiap fasilitas saat dipakai: fitur di luar rentang latih membuat aplikasi kembali ke hitungan F8." : "Belum dinilai." }));
}
const ganti = (daftar: HasilSyarat[], baru: HasilSyarat): HasilSyarat[] => daftar.map(x => (x.id === baru.id ? baru : x));
const tidakDinilai = (daftar: HasilSyarat[], sebab: string): HasilSyarat[] => daftar.map(x => (x.lulus === null && x.alasan === "Belum dinilai." ? { ...x, alasan: `Tidak dinilai: ${sebab}` } : x));

export function putuskanPromosi(skor: SkorKeluarga, ambang: typeof AMBANG_PROMOSI = AMBANG_PROMOSI): KeputusanPromosi {
  const alasan: string[] = [];
  let syarat = kosong();
  const catat = (id: IdSyarat, lulus: boolean | null, nilai: number | null, batas: number | null, teks: string) => {
    syarat = ganti(syarat, { id, lulus, nilai, ambang: batas, alasan: teks });
    alasan.push(teks);
  };
  if (!(skor.nFasilitas >= ambang.nFasilitasMin)) {
    catat("ukuran", false, skor.nFasilitas, ambang.nFasilitasMin, `Data kurang: ${skor.nFasilitas} fasilitas, minimal ${ambang.nFasilitasMin}. Memakai aturan ahli.`);
    return { ...skor, status: "data_kurang", sumber: "aturan", alasan, syarat: tidakDinilai(syarat, "keluarga ini sudah gagal pada syarat ukuran.") };
  }
  catat("ukuran", true, skor.nFasilitas, ambang.nFasilitasMin, `Fasilitas ${skor.nFasilitas} ≥ ${ambang.nFasilitasMin}: syarat ukuran terpenuhi.`);
  if (skor.sdTarget !== undefined && !(skor.sdTarget > 1e-6)) {
    catat("target_bervariasi", false, skor.sdTarget, 0, "Target tidak bervariasi (simpangan baku ≈ 0, mis. tidak ada pemakaian sama sekali di dunia benchmark): tidak ada yang dapat dipelajari dan perbandingan MAE tidak bermakna. Memakai aturan ahli.");
    return { ...skor, status: "data_kurang", sumber: "aturan", alasan, syarat: tidakDinilai(syarat, "target tidak bervariasi.") };
  }
  if (skor.sdTarget !== undefined) syarat = ganti(syarat, { id: "target_bervariasi", lulus: true, nilai: skor.sdTarget, ambang: 0, alasan: `Simpangan baku pemakaian ${f4(skor.sdTarget)} > 0: ada yang dapat dipelajari.` });
  let lulus = true;
  const valid = Number.isFinite(skor.maeModel) && Number.isFinite(skor.maeAturan) && Number.isFinite(skor.cakupan);
  if (!valid) {
    alasan.push("Skor tidak lengkap (NaN atau tak hingga): tidak dapat dinilai, memakai aturan ahli.");
    return { ...skor, status: "aturan", sumber: "aturan", alasan, syarat: tidakDinilai(syarat, "skor tidak lengkap (NaN atau tak hingga).") };
  }
  /** Satu syarat "model ≤ rasio × lawan". `penjelasanGagal` melengkapi kalimat gagal. */
  const lawan = (id: IdSyarat, maeModel: number, maeLawan: number | undefined, nama: string, awal: string, penjelasanGagal: string) => {
    if (maeLawan === undefined || !Number.isFinite(maeLawan)) { syarat = ganti(syarat, { id, lulus: null, nilai: null, ambang: null, alasan: `Tidak dinilai: MAE ${nama} tidak tersedia.` }); return; }
    const batas = ambang.rasioMae * maeLawan;
    const ok = maeModel <= batas;
    if (!ok) lulus = false;
    catat(id, ok, maeModel, batas, ok
      ? `${awal}MAE model ${f4(maeModel)} ≤ ${f2(ambang.rasioMae)} × MAE ${nama} ${f4(maeLawan)} (= ${f4(batas)}): lulus.`
      : `${awal}MAE model ${f4(maeModel)} > ${f2(ambang.rasioMae)} × MAE ${nama} ${f4(maeLawan)} (= ${f4(batas)}): ${penjelasanGagal}`);
  };
  lawan("mae_vs_f8", skor.maeModel, skor.maeF8, "F8 teralokasi", "", "model tidak cukup mengalahkan hitungan F8 yang tampil bila model tidak dipakai.");
  lawan("mae_vs_konstanta", skor.maeModel, skor.maeRataRata, "konstanta rata-rata", "", "model tidak cukup mengalahkan tebakan tanpa struktur.");
  lawan("mae_vs_aturan_ahli", skor.maeModel, skor.maeAturan, "aturan ahli", "", "model tidak cukup mengalahkan aturan.");
  if (skor.dasar && skor.dasar.n > 0 && [skor.dasar.maeModel, skor.dasar.maeAturan, skor.dasar.maeRataRata].every(Number.isFinite)) {
    const d = skor.dasar, awal = `Pada skenario dasar saja (n=${d.n}): `;
    lawan("dasar_vs_f8", d.maeModel, d.maeF8, "F8 teralokasi", awal, "keunggulan atas F8 hanya muncul pada skenario gangguan campuran, bukan pada keadaan dasar.");
    lawan("dasar_vs_konstanta", d.maeModel, d.maeRataRata, "konstanta", awal, "keunggulan hanya muncul pada skenario gangguan campuran, bukan pada keadaan dasar.");
  } else {
    for (const id of ["dasar_vs_f8", "dasar_vs_konstanta"] as const) syarat = ganti(syarat, { id, lulus: null, nilai: null, ambang: null, alasan: "Tidak dinilai: tidak ada sampel skenario dasar." });
  }
  const cakupanLulus = skor.cakupan >= ambang.cakupanMin && skor.cakupan <= ambang.cakupanMaks;
  if (!cakupanLulus) lulus = false;
  catat("cakupan", cakupanLulus, skor.cakupan, null, cakupanLulus
    ? `Cakupan interval ${f4(skor.cakupan)} ∈ [${f2(ambang.cakupanMin)}; ${f2(ambang.cakupanMaks)}]: lulus.`
    : `Cakupan interval ${f4(skor.cakupan)} di luar [${f2(ambang.cakupanMin)}; ${f2(ambang.cakupanMaks)}]: interval tidak terkalibrasi.`);
  // kestabilan dan kesesuaian_f8 dinilai kemudian (terapkanKestabilan, terapkanKesesuaianF8); sampai saat itu "Belum dinilai"
  if (lulus) alasan.push("Semua syarat terpenuhi: model dipromosikan untuk keluarga ini (selama fitur di dalam rentang latih).");
  else alasan.push("Memakai aturan ahli untuk keluarga ini.");
  if (!lulus) syarat = tidakDinilai(syarat, "keluarga ini sudah gagal pada syarat sebelumnya.");
  return { ...skor, status: lulus ? "dipromosikan" : "aturan", sumber: lulus ? "model" : "aturan", alasan, syarat };
}

// ---------------------------------------------------------------------------------------------------------------------
// Kestabilan lintas ulangan dan kesesuaian dengan F8: keduanya hanya dapat MENURUNKAN keputusan (model → aturan), tidak pernah menaikkan.

export interface UlanganPromosi {
  jenis: "benih_dunia" | "pembagian_lipatan";
  /** Penanda yang tampil, mis. "benih dunia 31337" atau "pembagian lipatan acak 1". */
  label: string;
  keputusan: KeputusanPromosi | undefined;
}
export interface RincianStabil {
  jenis: UlanganPromosi["jenis"] | "utama"; label: string; status: StatusPromosi | "tidak_ada";
  maeModel: number | null; maeAturan: number | null; cakupan: number | null;
}
export interface Stabilitas { lulus: number; dari: number; rincian: RincianStabil[] }

const angkaAtauNull = (x: number | undefined) => (typeof x === "number" && Number.isFinite(x) ? x : null);

/**
 * Promosi hanya bila keputusan utama DAN semua ulangan sama-sama memilih model. Ulangan = pembagian lipatan kecamatan acak lain pada dunia yang sama
 * dan dunia benchmark sintetis dengan benih lain (parameter tersembunyi dan skenario berbeda). Ulangan yang tidak memuat keluarga ini dihitung gagal.
 * Mengembalikan stabilitas untuk SEMUA keluarga (termasuk yang utamanya jatuh ke aturan), supaya kartu menunjukkan juga pembalikan ke arah model.
 */
export function terapkanKestabilan(utama: KeputusanPromosi, ulangan: UlanganPromosi[]): { keputusan: KeputusanPromosi; stabilitas: Stabilitas } {
  const rinci = (jenis: RincianStabil["jenis"], label: string, k: KeputusanPromosi | undefined): RincianStabil => ({
    jenis, label, status: k ? k.status : "tidak_ada", maeModel: angkaAtauNull(k?.maeModel), maeAturan: angkaAtauNull(k?.maeAturan), cakupan: angkaAtauNull(k?.cakupan),
  });
  const rincian = [rinci("utama", "benih dunia bawaan, pembagian lipatan bawaan", utama), ...ulangan.map(u => rinci(u.jenis, u.label, u.keputusan))];
  const lulus = rincian.filter((_, i) => (i === 0 ? utama : ulangan[i - 1].keputusan)?.sumber === "model").length;
  const stabilitas: Stabilitas = { lulus, dari: rincian.length, rincian };
  const sematkan = (k: KeputusanPromosi, h: HasilSyarat): KeputusanPromosi => ({ ...k, syarat: ganti(k.syarat, h) });
  if (utama.sumber !== "model") {
    return { keputusan: sematkan(utama, { id: "kestabilan", lulus: null, nilai: lulus, ambang: stabilitas.dari, alasan: `Tidak dinilai: keluarga ini sudah gagal pada syarat sebelumnya (model dipilih pada ${lulus} dari ${stabilitas.dari} ulangan, termasuk hasil utama).` }), stabilitas };
  }
  if (lulus < stabilitas.dari) {
    const gagal = ulangan.filter(u => u.keputusan?.sumber !== "model").map(u => u.label);
    const teks = `Tidak stabil: model dipilih pada ${lulus} dari ${stabilitas.dari} ulangan; tidak dipilih pada ${gagal.join("; ")}. Keputusan bergantung pada benih dunia sintetis atau pembagian lipatan, jadi aturan ahli dipakai.`;
    return {
      stabilitas,
      keputusan: {
        ...utama, status: "aturan", sumber: "aturan",
        alasan: [...utama.alasan.filter(a => !/Semua syarat terpenuhi/.test(a)), teks, "Memakai aturan ahli untuk keluarga ini."],
        syarat: ganti(utama.syarat, { id: "kestabilan", lulus: false, nilai: lulus, ambang: stabilitas.dari, alasan: teks }),
      },
    };
  }
  const teks = `Stabil: model dipilih pada ${stabilitas.dari} dari ${stabilitas.dari} ulangan (pembagian lipatan lain dan benih dunia sintetis lain).`;
  return { stabilitas, keputusan: { ...utama, alasan: [...utama.alasan, teks], syarat: ganti(utama.syarat, { id: "kestabilan", lulus: true, nilai: lulus, ambang: stabilitas.dari, alasan: teks }) } };
}

export interface KesesuaianF8 { n: number; medianSelisih: number; korelasi: number | null; bagianSelisihBesar: number }

/** Dua angka beban untuk satu fasilitas (model vs F8) tidak boleh saling bertentangan: selisih median di atas ambang → aturan. */
export function terapkanKesesuaianF8(k: KeputusanPromosi, kes: KesesuaianF8 | undefined, maks: number = SELISIH_F8_MAKS): KeputusanPromosi {
  const sematkan = (x: KeputusanPromosi, h: HasilSyarat): KeputusanPromosi => ({ ...x, syarat: ganti(x.syarat, h) });
  if (k.sumber !== "model") {
    const nilai = kes && Number.isFinite(kes.medianSelisih) ? kes.medianSelisih : null;
    return sematkan(k, { id: "kesesuaian_f8", lulus: null, nilai, ambang: maks, alasan: `Tidak dinilai: keluarga ini sudah gagal pada syarat sebelumnya${nilai === null ? "" : ` (selisih median model dan F8 bila model dipaksa: ${f4(nilai)})`}.` });
  }
  if (!kes || !(kes.n > 0) || !Number.isFinite(kes.medianSelisih)) {
    const teks = "Kesesuaian dengan F8 tidak dapat dihitung (tidak ada fasilitas dasar yang terjangkau); syarat ini dilewati.";
    return { ...sematkan(k, { id: "kesesuaian_f8", lulus: null, nilai: null, ambang: maks, alasan: teks }), alasan: [...k.alasan, teks] };
  }
  if (kes.medianSelisih <= maks) {
    const teks = `Sesuai dengan F8: selisih median |model − min(1; beban F8)| pada ${kes.n} fasilitas dasar ${f4(kes.medianSelisih)} ≤ ${f2(maks)}: lulus.`;
    return { ...sematkan(k, { id: "kesesuaian_f8", lulus: true, nilai: kes.medianSelisih, ambang: maks, alasan: teks }), alasan: [...k.alasan, teks] };
  }
  const teks = `Model bertentangan dengan F8: selisih median |model − min(1; beban F8)| pada ${kes.n} fasilitas dasar ${f4(kes.medianSelisih)} > ${f2(maks)}; dua angka beban untuk satu fasilitas tidak boleh berbeda sejauh itu.`;
  return {
    ...sematkan(k, { id: "kesesuaian_f8", lulus: false, nilai: kes.medianSelisih, ambang: maks, alasan: teks }), status: "aturan", sumber: "aturan",
    alasan: [...k.alasan.filter(a => !/Semua syarat terpenuhi/.test(a)), teks, "Memakai aturan ahli untuk keluarga ini."],
  };
}

/** Ringkasan 1–2 kalimat awam untuk satu keluarga, diturunkan dari hasil per syarat (bukan teks tetap). */
export function ringkasanAwam(k: KeputusanPromosi): string {
  if (k.status === "data_kurang") {
    const tak = k.syarat.find(s => s.id === "target_bervariasi" && s.lulus === false);
    return tak
      ? "Pemakaian benchmark tidak bervariasi untuk keluarga ini, jadi tidak ada yang dapat dipelajari model. Angka yang tampil memakai hitungan F8 (kebutuhan dibagi kapasitas)."
      : `Hanya ${k.nFasilitas} fasilitas (model butuh sedikitnya ${AMBANG_PROMOSI.nFasilitasMin}), jadi model tidak dipakai. Angka yang tampil memakai hitungan F8 (kebutuhan dibagi kapasitas).`;
  }
  if (k.sumber === "model") {
    return "Model dipakai: pada uji silang galatnya lebih kecil daripada hitungan F8 dan tebakan rata-rata, rentang ketidakpastiannya terkalibrasi, dan keputusan ini sama pada semua ulangan. Ini hasil pada dunia benchmark sintetis, bukan akurasi pada pemakaian nyata di Kendal.";
  }
  const gagal = k.syarat.filter(s => s.lulus === false).map(s => DAFTAR_SYARAT.find(d => d.id === s.id)!.judul.toLowerCase());
  const daftar = gagal.length ? gagal.join("; ") : "syarat penilaian";
  return `Model belum dipakai karena gagal pada: ${daftar}. Angka yang tampil memakai hitungan F8 (kebutuhan dibagi kapasitas).`;
}
