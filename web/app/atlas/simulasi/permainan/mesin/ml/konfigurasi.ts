// Pemilihan konfigurasi fitur model yang DIKIRIM, lewat validasi silang, dengan aturan tertulis dan terkunci SEBELUM hasil akhir dilihat.
//
// Kandidat tetap dua (tidak dicari lebih jauh agar tidak menyetel pada lipatan uji): (3) fitur dasar saja, (4) fitur dasar + berpandu teori.
// ATURAN (terkunci): pilih (4) hanya bila perbaikan relatif MAE keseluruhan luar-lipatan, (MAE₃ − MAE₄)/MAE₃, melebihi AMBANG_PERBAIKAN_TEORI
// pada SEMUA ulangan validasi silang (hasil utama, ulangan pembagian lipatan acak, dan dunia sintetis berbenih lain). Selain itu pilih (3):
// fitur tambahan yang tak terbukti membantu adalah kerumitan tanpa dasar. Ambang 2 % dan syarat "semua ulangan" sama dengan aturan klaim
// "fitur berpandu teori membantu" yang sudah tertulis di spesifikasi, jadi satu aturan untuk memilih dan untuk mengklaim.
// Keterbatasan yang dinyatakan di kartu: pemilihan memakai validasi silang yang sama dengan yang melaporkan kinerja, sehingga MAE terpilih sedikit optimistis;
// dengan hanya dua kandidat dan aturan satu arah yang konservatif, optimisme itu kecil dan arahnya tidak menguntungkan fitur tambahan.
import type { MetodeModel } from "./pembanding.ts";

export const AMBANG_PERBAIKAN_TEORI = 0.02;
/** Toleransi galat pembulatan desimal agar "tepat 2 %" konsisten tidak lulus. */
const TOLERANSI = 1e-9;

export interface UlanganKonfigurasi { jenis: "utama" | "pembagian_lipatan" | "benih_dunia"; label: string; maeDasar: number; maeDasarTeori: number }
export interface HasilPemilihan {
  terpilih: MetodeModel;
  /** "dasar" atau "dasar_teori": nama yang disimpan di artefak. */
  konfigurasi: "dasar" | "dasar_teori";
  perUlangan: Array<UlanganKonfigurasi & { perbaikanRelatif: number; melebihiAmbang: boolean }>;
  /** Jumlah ulangan di mana fitur teori melebihi ambang. */
  jumlahMelebihiAmbang: number;
  /** true bila konfigurasi dipaksa pemanggil (hanya uji); aturan di atas tidak dipakai. */
  dipaksa?: boolean;
}

export const perbaikanRelatif = (maeDasar: number, maeDasarTeori: number) => (maeDasar - maeDasarTeori) / maeDasar;

export function pilihKonfigurasiFitur(ulangan: UlanganKonfigurasi[]): HasilPemilihan {
  if (!ulangan.length) throw new Error("Pemilihan konfigurasi butuh sekurang-kurangnya satu hasil validasi silang");
  const perUlangan = ulangan.map(u => {
    const r = perbaikanRelatif(u.maeDasar, u.maeDasarTeori);
    return { ...u, perbaikanRelatif: r, melebihiAmbang: Number.isFinite(r) && r > AMBANG_PERBAIKAN_TEORI + TOLERANSI };
  });
  const jumlah = perUlangan.filter(u => u.melebihiAmbang).length;
  const teori = jumlah === perUlangan.length;
  return { terpilih: teori ? "gbdt_dasar_teori" : "gbdt_dasar", konfigurasi: teori ? "dasar_teori" : "dasar", perUlangan, jumlahMelebihiAmbang: jumlah };
}
