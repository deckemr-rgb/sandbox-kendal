// Parameter TAMBAHAN untuk analisis ekonomi makro dengan dan tanpa proyek (dampak-makro.ts), 13 Des 2026.
// Besaran PDRB, PAD, pengganda, rasio nilai tambah, dan pajak diambil dari parameter-ekonomi-daerah.ts (tidak ditulis ulang). Di sini hanya yang belum ada di sana.
// Aturan sama: status "teramati" = terbaca dari sumber; "diestimasi" = diturunkan; "asumsi" = ilustratif (rentang lebar, alasan tertulis). Tidak ada angka karangan yang berlabel teramati.
// Angka teramati berasal dari paket data-github-kendal (kurasi BPS Kabupaten Kendal, dicocokkan dengan PDF BPS pada laporan pencocokan 13 Des 2026) dan dari parameter-ekonomi-daerah.ts.
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";

const KURASI = "Kurasi BPS Kabupaten Kendal di repositori data Kendal (data-github-kendal, observasi kurasi), dicocokkan dengan publikasi BPS pada laporan pencocokan 13 Des 2026";

export const TAHUN_DASAR_MAKRO = 2025;

/** pertumbuhan ekonomi riil tahunan tanpa proyek (garis dasar "tanpa proyek"); 2025 (7,99%) sangat sementara dan didorong KEK, jadi dasar memakai 2024 */
export const PERTUMBUHAN_RIIL: ParamDaerah = {
  nilai: 5.47, rendah: 4.0, tinggi: 7.99, satuan: "% per tahun", status: "diestimasi",
  sumber: `${KURASI}: pertumbuhan ekonomi Kendal 2024 = 5,47% dan 2025 = 7,99% (angka sangat sementara)`,
  catatan: "Dasar = 2024 (angka sementara BPS). Tinggi = 2025. Rendah = 4,0% (asumsi penyusun, kira-kira nasional tanpa dorongan KEK). Garis dasar hanya menggeser tingkat 'tanpa proyek'; selisih dengan dan tanpa proyek hampir tidak berubah.",
};
export const PEKERJA_KENDAL: ParamDaerah = {
  nilai: 617731, rendah: 617731, tinggi: 617731, satuan: "orang", status: "teramati",
  sumber: "BPS Kab. Kendal, Kabupaten Kendal Dalam Angka 2026, Tabel 3.2.5 (Sakernas Agustus 2025)",
  catatan: "Penduduk bekerja Agustus 2025; survei contoh kabupaten.",
};
export const TPT_KENDAL: ParamDaerah = {
  nilai: 4.6, rendah: 4.6, tinggi: 4.6, satuan: "% angkatan kerja", status: "teramati",
  sumber: `${KURASI}: tingkat pengangguran terbuka Kendal 2025 = 4,60% (2024 5,01%; 2023 5,76%)`,
};
export const LAJU_PENDUDUK: ParamDaerah = {
  nilai: 1.1, rendah: 1.1, tinggi: 1.1, satuan: "% per tahun", status: "teramati",
  sumber: "BPS Kab. Kendal, Kabupaten Kendal Dalam Angka 2026 (laju pertumbuhan penduduk 2025 = 1,10%)",
  catatan: "Dipakai juga sebagai laju pertumbuhan penduduk bekerja tanpa proyek (disederhanakan).",
};
export const UMK_KENDAL_BULAN: ParamDaerah = {
  nilai: 2992994, rendah: 2992994, tinggi: 2992994, satuan: "Rp/bulan", status: "teramati",
  sumber: `${KURASI}: Upah Minimum Kabupaten Kendal 2026 = Rp2.992.994 per bulan`,
};
/** rata-rata pendapatan pekerja baru sebagai kelipatan UMK */
export const KELIPATAN_UPAH_TERHADAP_UMK: ParamDaerah = {
  nilai: 1.3, rendah: 1.0, tinggi: 1.8, satuan: "kali UMK", status: "asumsi",
  sumber: "Asumsi penyusun",
  catatan: "Belum ada data upah menurut sektor proyek; perlu data dari BPS (Sakernas upah) dan Dinas Tenaga Kerja Kendal. Rendah = tepat UMK.",
};
export const KECENDERUNGAN_KONSUMSI: ParamDaerah = {
  nilai: 0.75, rendah: 0.6, tinggi: 0.9, satuan: "bagian", status: "asumsi",
  sumber: "Asumsi penyusun",
  catatan: "Bagian tambahan pendapatan rumah tangga yang dibelanjakan. Perlu data Susenas Kendal (pengeluaran dan tabungan) untuk mengganti asumsi ini.",
};
export const BAGIAN_BELANJA_DI_KENDAL: ParamDaerah = {
  nilai: 0.5, rendah: 0.3, tinggi: 0.6, satuan: "bagian", status: "asumsi",
  sumber: "Asumsi penyusun",
  catatan: "Bagian belanja rumah tangga yang jatuh ke toko, warung, dan jasa di Kendal sendiri (sisanya mengalir ke Semarang dan daerah lain): ini kebocoran (leakage). Perlu survei belanja warga.",
};
export const BAGIAN_PEKERJA_KENDAL_KONSTRUKSI: ParamDaerah = {
  nilai: 0.6, rendah: 0.4, tinggi: 0.8, satuan: "bagian", status: "asumsi",
  sumber: "Asumsi penyusun",
  catatan: "Bagian pekerja pembangunan yang warga Kendal (sisanya pekerja dari luar daerah, upahnya sebagian dibelanjakan di luar Kendal). Perlu data dari kontraktor atau Dinas Tenaga Kerja.",
};
export const BAGIAN_PEKERJA_DARI_PENGANGGUR: ParamDaerah = {
  nilai: 0.4, rendah: 0.2, tinggi: 0.6, satuan: "bagian", status: "asumsi",
  sumber: "Asumsi penyusun",
  catatan: "Dari pekerjaan baru yang diisi warga Kendal, bagian yang diambil dari penganggur terbuka; sisanya orang yang pindah kerja atau baru masuk angkatan kerja (tidak menurunkan angka pengangguran).",
};
/** ambang tekanan harga: belanja lokal tambahan setahun sebagai persen PDRB tanpa proyek */
export const AMBANG_TEKANAN_HARGA: { sedang: number; tinggi: number; status: "asumsi"; catatan: string } = {
  sedang: 0.5, tinggi: 2, status: "asumsi",
  catatan: "Ambang penyusun: di bawah 0,5% PDRB dianggap tekanan harga kecil, 0,5–2% sedang, di atas 2% besar. Inflasi lokal sebenarnya perlu data inflasi Kendal atau Kota Semarang dan kondisi pasokan bahan bangunan serta tanah.",
};
