// Menghubungkan model ML ke permainan: prakiraan pemakaian satu fasilitas pada tahun dan skenario tertentu.
// Fitur dihitung dari keadaan yang sama dengan mesin (rakitKeluarga + duaLangkah), jadi berubah bersama proyek dan waktu.
import type { Family, Mode, Project } from "../jenis.ts";
import { duaLangkah } from "../akses.ts";
import { proyekRelevan, rakitKeluarga, type Konteks } from "../simulasi.ts";
import { FAMILY_PARAMS } from "../parameter.ts";
import { dk } from "../rumus.ts";
import { RADIUS_FITUR_MENIT, fiturFasilitas } from "./fitur.ts";
import { bangunInterval, batasAtasInterval, prediksiPemakaian, type ArtefakModel, type HasilPrediksi } from "./model.ts";

export interface Prakiraan extends HasilPrediksi {
  kapasitas: number;
  /** pemakaian = rasio × kapasitas (satuan kapasitas keluarga), dengan batas bawah/atas interval. */
  pemakaian: number; pemakaianBawah: number; pemakaianAtas: number;
  takTerlayaniUnit: number;
  /** Beban F8 teralokasi (τ·Σ_z D_z·w_zj / Σ_k w_zk·C_k; kebutuhan dibagi antarfasilitas, dibanding kapasitas) untuk perbandingan dengan prakiraan model. */
  bebanCrowd: number | null;
  /**
   * Asal angka rasio yang tampil: "model" (GBDT dipromosikan, fitur dalam rentang), "f8_teralokasi" (hitungan deterministik kebutuhan/kapasitas; `luar_cakupan` selalu false
   * di sini karena tak ada model yang dipakai; intervalnya = interval aturan F8 dari kalibrasi validasi silang bila artefak memuatnya, `interval_sumber` = "aturan_f8"),
   * atau "aturan_2sfca" (aturan benchmark, fasilitas tak terjangkau F8).
   */
  asalAngka: "model" | "f8_teralokasi" | "aturan_2sfca";
}

export function prakiraanFasilitas(ctx: Konteks, proyek: Project[], family: Family, tahun: number, modeDipilih: Mode, fasilitasId: string, artefak: ArtefakModel): Prakiraan | null {
  const fam = proyekRelevan(proyek, family);
  // Model hanya dilatih pada moda bawaan keluarga; moda lain berada di luar distribusi latih, jadi fitur selalu dihitung pada moda latih.
  const mode: Mode = FAMILY_PARAMS[family].modeBawaan;
  const { masukan } = rakitKeluarga(ctx, fam, family, tahun, mode, RADIUS_FITUR_MENIT);
  const k = masukan.fasilitas.findIndex(f => f.id === fasilitasId);
  if (k < 0) return null;
  const dl = duaLangkah(masukan.permintaan, masukan.fasilitas.map(f => f.kapasitas), masukan.adj, masukan.p.kernel.tipe, masukan.p.kernel.t0Min);
  const [f] = fiturFasilitas(masukan, dl, { indeks: [k], mode });
  const hasil = prediksiPemakaian(artefak, family, f.dasar, f.teori);
  if (modeDipilih !== mode) hasil.alasan += ` Prakiraan dihitung pada moda latih "${mode}", bukan moda "${modeDipilih}" yang dipilih: model tidak dilatih pada moda lain.`;
  const kap = masukan.fasilitas[k].kapasitas;
  const beban = dl.beban[k] === null ? null : dl.beban[k]! * masukan.p.targetPerOrang;
  let asalAngka: Prakiraan["asalAngka"] = hasil.sumber === "model" ? "model" : "aturan_2sfca";
  if (hasil.sumber === "aturan" && beban !== null && kap > 0) {
    // keluarga yang tidak dipromosikan memakai F8 teralokasi (konsisten dengan rantai sebab-akibat), bukan aturan benchmark yang menghitung kebutuhan ganda
    const rasio = Math.min(1, beban);
    const modelLuar = hasil.model_luar_rentang === true;
    hasil.rasio = rasio; hasil.tak_terlayani = Math.max(0, beban - 1);
    const kf8 = artefak.konformal.f8;
    if (kf8) {
      // interval aturan F8 (kalibrasi validasi silang): ada untuk SEMUA keluarga; keluarga kecil berlabel "data kurang" dan konservatif
      const iv = bangunInterval(kf8, family, rasio, batasAtasInterval(artefak), "aturan_f8");
      hasil.bawah = iv.bawah; hasil.atas = iv.atas; hasil.cakupan_interval = iv.cakupan; hasil.interval_terkalibrasi = iv.terkalibrasi; hasil.kuantil_global = iv.kuantilGlobal;
      hasil.interval_sumber = iv.sumber; hasil.interval_status = iv.status; hasil.interval_label = iv.label; hasil.cakupan_se = iv.cakupanSe; hasil.cakupan_dapat_diklaim = iv.cakupanDapatDiklaim; hasil.batas_atas_interval = iv.batasAtas;
      delete hasil.tanpa_interval;
    } else {
      // artefak lama (tanpa konformal.f8): hanya angka deterministik, tanpa interval
      hasil.bawah = rasio; hasil.atas = rasio;
      hasil.cakupan_interval = null; hasil.interval_terkalibrasi = false; hasil.tanpa_interval = true; hasil.kuantil_global = false;
      hasil.interval_sumber = undefined; hasil.interval_status = "tanpa_interval"; hasil.interval_label = "Tanpa interval: hitungan F8 deterministik."; hasil.cakupan_se = null; hasil.batas_atas_interval = undefined;
    }
    // peringatan "di luar rentang, jangan dipercaya" menyangkut MODEL; angka F8 tidak memakai model, jadi tidak boleh membawa peringatan itu
    hasil.luar_cakupan = false; hasil.dijepit = false;
    asalAngka = "f8_teralokasi";
    const sebab = modelLuar
      ? "Model GBDT dipromosikan untuk keluarga ini, tetapi fitur fasilitas ini berada di luar rentang latih (nilai yang belum pernah dilihat model), jadi prakiraan model tidak dipakai dan angka jatuh ke aturan F8 teralokasi."
      : "Keluarga ini memakai aturan F8 teralokasi (model tidak dipromosikan atau datanya kurang).";
    hasil.alasan = `${sebab} Rasio pemakaian = min(1; beban), dengan beban = kebutuhan yang dialokasikan ke fasilitas ini dibagi kapasitasnya. Ini hitungan deterministik dari kebutuhan dan kapasitas, bukan prakiraan statistik. ${kf8 ? `Rentang di sekitarnya (${hasil.interval_label}) dikalibrasi pada benchmark sintetis: ia menunjukkan seberapa jauh pemakaian benchmark menyimpang dari hitungan F8, bukan ketidakpastian pemakaian nyata di Kendal.` : "Artefak ini tidak memuat interval F8, jadi tanpa interval."}${modeDipilih !== mode ? ` Dihitung pada moda latih "${mode}", bukan "${modeDipilih}".` : ""}`;
  }
  if (hasil.sumber === "model" && beban !== null && Math.abs(hasil.rasio - Math.min(1, beban)) > 0.25) {
    hasil.alasan += ` Catatan: model memprakirakan pemakaian ${dk(hasil.rasio, 2)}, sedangkan beban F8 dari kebutuhan dan kapasitas Kendal ${dk(Math.min(1, beban), 2)}. Keduanya berbeda definisi: model belajar dari dunia benchmark sintetis dengan sebaran spasial pemakaian sendiri (hanya tingkat agregatnya dijangkarkan pada F8), jadi untuk membaca sebab-akibat di Kendal pakai F8 dan anggap prakiraan model sebagai demonstrasi.`;
  }
  return { ...hasil, kapasitas: kap, pemakaian: hasil.rasio * kap, pemakaianBawah: hasil.bawah * kap, pemakaianAtas: hasil.atas * kap,
    takTerlayaniUnit: hasil.tak_terlayani * kap,
    bebanCrowd: beban, asalAngka };
}
