// Kontrak tipe mesin Ruang simulasi. Murni: tanpa React/DOM. Rumus ada di docs/superpowers/specs/2026-12-12-permainan-sandbox-design.md.
import type { TemplatProyek } from "./dampak-tipe.ts";

export type Status ="teramati" | "diestimasi" | "asumsi" | "belum_tersedia";

export const FAMILIES = [
  "pendidikan", "kesehatan", "pasar_rakyat", "pemerintahan", "pelayanan_sosial", "budaya",
  "olahraga", "keselamatan", "kebencanaan", "transportasi", "utilitas", "rth",
] as const;
export type Family = (typeof FAMILIES)[number];
export type Mode = "jalan" | "motor" | "mobil" | "angkutan";
export const MODES: readonly Mode[] = ["jalan", "motor", "mobil", "angkutan"];
export type KernelType = "gaussian" | "linear" | "step";

export interface Zone {
  id: string; nama: string; kecamatanId: string; kecamatan: string;
  lon: number; lat: number; penduduk: number; statusPenduduk: Status;
}

export interface Facility {
  id: string; nama: string; family: Family; lon: number; lat: number; zoneId: string;
  /** Unit layanan per tahun (kursi, kunjungan, dll. menurut keluarga). Bawaan: asumsi. */
  kapasitas: number; statusKapasitas: Status;
  /** Jam buka [mulai, selesai] dalam jam desimal; kosong = tidak diketahui (bukan tutup). */
  jam?: [number, number];
}

/** Waktu tempuh jarang: untuk zona ke-i, fasilitas (indeks ke World.facilities) dan menit. */
export interface TravelMatrix {
  mode: Mode; sumber: "jaringan_jalan" | "garis_lurus";
  rows: Array<{ f: number[]; t: number[] }>;
}

export interface World {
  versi: string; tahunDasar: number; zones: Zone[]; facilities: Facility[];
  waktu?: Partial<Record<Mode, TravelMatrix>>; catatan: string[];
}

export interface FamilyParam {
  id: Family; label: string; satuan: string;
  /** τ: target unit layanan per orang sasaran per tahun. */
  targetPerOrang: number;
  /** s: bagian penduduk yang menjadi kelompok sasaran. */
  bagianSasaran: number;
  kernel: { tipe: KernelType; t0Min: number };
  modeBawaan: Mode;
  /** Kapasitas bawaan fasilitas yang sudah ada (kapasitas tidak tersedia dari sumber). */
  kapasitasBawaan: number;
  /** Ukuran bawaan satu proyek fasilitas baru. */
  kapasitasProyek: number;
  biayaPerUnitRpJuta: number;
  opexRasio: number;
  /** φ: kunjungan per warga terlayani per tahun. */
  kunjunganPerTerlayani: number;
  /** m: penghematan rupiah per kunjungan pulang-pergi. */
  hematPerKunjunganRp: number;
  status: Status;
}

/**
 * F3b lintasan penduduk per kecamatan dari data resmi: laju kecamatan g_k(y) = laju[k] × pengali(y), dengan pengali(y) = laju kabupaten proyeksi pada tahun y ÷ laju kabupaten 2025
 * (proyeksi BPS melambat). Tahun di atas `tahunTerakhir` memakai pengali tahun terakhir (asumsi). Dibangun dari data oleh dinamika.ts; murni data (dapat diserialisasi).
 */
export interface JalurPenduduk {
  /** id kecamatan → laju pertumbuhan 2024→2025 (fraksi per tahun) */ laju: Record<string, number>;
  /** tahun tujuan pertumbuhan (y−1 → y) → pengali perlambatan */ pengali: Record<number, number>;
  tahunTerakhir: number; status: Status; sumber: string; catatan: string;
}

export interface Assumptions {
  tahunDasar: number; horizon: number;
  pertumbuhanPendudukPerTahun: number;
  /** Penggantian pertumbuhan KONSTAN per kecamatan (id kecamatan → g); prioritas tertinggi (dipakai uji dan skenario pengguna). Kosong secara bawaan. */
  pertumbuhanKecamatan?: Record<string, number>;
  /** F3b: lintasan laju per kecamatan menurut tahun dari data resmi (BPS); dipakai untuk kecamatan yang ada di tabel dan tidak ditimpa `pertumbuhanKecamatan`; selebihnya `pertumbuhanPendudukPerTahun`. */
  jalurPenduduk?: JalurPenduduk;
  /** F4b: penyusutan kapasitas efektif per tahun (fraksi; 0 = mati) pada fasilitas dunia yang TIDAK mendapat proyek kapasitas; proyek kapasitas menghentikannya sejak beroperasi. Kosong = 0. */
  penyusutanKapasitasPerTahun?: number;
  kelokan: number;
  kecepatanKmJam: Record<Mode, number>;
  waktuAksesMenit: Record<Mode, number>;
  lokal: { kontrak: number; pemasok: number; upah: number; belanja: number };
  tahunOrangPerMiliar: number;
  rampTahun: number;
  efekJam: number;
  status: Status;
}

/** Daftar jenis proyek tunggal; jenis baru ditambahkan di sini dan dipaksa kompilator ke semua pencabangan `switch` yang memakai pemeriksaan `never`. */
export const PROJECT_KINDS = ["bangun", "kapasitas", "jam", "rute", "logistik"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

export interface Project {
  id: string; nama: string; jenis: ProjectKind; family: Family;
  /** bangun: lokasi baru. */
  lon?: number; lat?: number;
  /** kapasitas | jam: fasilitas yang diubah. */
  fasilitasId?: string;
  /** bangun: kapasitas baru; kapasitas: tambahan unit. */
  kapasitas: number;
  /** jam: tambahan jam buka per hari. */
  jamTambah?: number;
  /** rute: kelokan baru pada radius dari titik. */
  kelokanBaru?: number; radiusKm?: number;
  mulai: number; tahunBangun: number; biayaRpMiliar: number;
  /** Bagian kapasitas fasilitas yang tertutup selama pembangunan (revitalisasi), 0–1. */
  penutupan?: number;
  relocatedHouseholds?: number;
  alternatif?: { grup: string; label: "A" | "B" };
  /**
   * logistik: proyek berbasis templat (pelabuhan, rumah sakit, bandara, jalan, dst.; mesin/dampak-tipe.ts). Wajib bila jenis = "logistik"; lon/lat = lokasi,
   * tahunBangun = durasi konstruksi, mulai = tahun mulai, biayaRpMiliar = biaya. `family` hanyalah penampung ("transportasi"). Pengaruh pada akses Φ ditentukan TEMPLAT, bukan `family`:
   *  - layanan_area/utilitas terikat keluarga akses (rumah sakit → kesehatan, pasar → pasar_rakyat, air bersih → utilitas): kapasitas efektif rantai (min tahap) dikonversi ke kapasitas keluarga (F22);
   *  - ruas_jaringan (jalan, jembatan): waktu tempuh pasangan desa–fasilitas yang melalui koridor berkurang (F21), berlaku pada semua keluarga;
   *  - simpul_transportasi (pelabuhan, bandara, terminal) dan kawasan_ekonomi: tidak mengubah Φ.
   * Biaya dan opex hanya dihitung SEKALI (jadwalBelanja memakai templat); pengaruh akses tidak menambah proyek akses terpisah ke `Scenario.proyek`.
   */
  umum?: { templatId: string; aksiId: string; besaran: number; statusBiaya: "asumsi" | "diestimasi"; /** ujung koridor (ruas_jaringan) */ lon2?: number; lat2?: number;
    /** kapasitas awal tahap SETEMPAT (id tahap → satuan layanan sistem/tahun) yang menggantikan nilai tipikal templat; mis. "dokter hanya 4 tim" atau diturunkan dari fasilitas dunia oleh pengusul */ kapasitasAwalSetempat?: Record<string, number>;
    /** salinan LENGKAP templat buatan pengguna (id sama dengan templatId) agar proyek swa-lengkap: dipasang, disimpan, dan dimuat ulang tanpa daftar templat sesi; dipakai hanya bila lolos validasiTemplat (templatDariUmum) */ templatKustom?: TemplatProyek };
}

export interface Scenario {
  proyek: Project[];
  anggaranTahunanRpMiliar: number | Record<number, number>;
  moda: Mode;
  tahunAwal: number; horizon: number;
}

/**
 * jauh: kapasitas tidak menahan siapa pun (hanya kesediaan menempuh jarak); jauh_dan_penuh: kesediaan menahan paling banyak, tetapi kapasitas juga menahan;
 * dekat_penuh | kapasitas_kurang | jadwal: kapasitas menahan paling banyak; tidak_ada_fasilitas | tutup_sementara: tak ada fasilitas beroperasi.
 */
export type CauseCode = "jauh" | "jauh_dan_penuh" | "dekat_penuh" | "jadwal" | "kapasitas_kurang" | "tidak_ada_fasilitas" | "tutup_sementara";
/**
 * Dekomposisi kontrafaktual aliran F6 untuk satu zona (F8). Selalu berlaku: terlayani + hilangKesediaan + hilangKapasitas + hilangFasilitas = permintaan.
 * - hilangKesediaan: warga yang tidak bersedia menempuh jarak ke fasilitas beroperasi terdekat (permintaan − permintaan·bersedia), berapa pun kapasitasnya;
 * - hilangKapasitas: warga bersedia yang tak tertampung (permintaan·bersedia − terlayani) = selisih aliran dengan kapasitas tak terbatas dan aliran nyata;
 * - hilangFasilitas: seluruh permintaan bila fasilitas ada tetapi ditutup, atau keluarga tanpa fasilitas.
 */
export interface DekomposisiAliran {
  permintaan: number;
  /** tingkat kesediaan tertinggi (0..lapisanTotal) di antara fasilitas beroperasi dalam jangkauan */ lapisanBersedia: number; lapisanTotal: number;
  /** lapisanBersedia / lapisanTotal */ bersedia: number; wargaBersedia: number;
  terlayani: number;
  hilangKesediaan: number; hilangKapasitas: number; hilangFasilitas: number;
  /** pangsa tiap kehilangan dari warga yang belum terlayani (0–1; jumlah 1 bila ada yang belum terlayani) */ pangsaKesediaan: number; pangsaKapasitas: number; pangsaFasilitas: number;
  /** kapasitas fasilitas beroperasi yang dapat dipakai desa ini (orang sasaran) */ kapasitasJangkauan: number;
  /** aliran maksimum bila hanya desa ini yang memakai fasilitas itu (orang sasaran) */ kapasitasSendiri: number;
}
export interface Cause {
  kode: CauseCode; bukti: string; angka: Record<string, number>;
  /** dekomposisi aliran yang menjadi dasar kode dan angka bukti */ dekomposisi?: DekomposisiAliran;
  /** fasilitas beroperasi terdekat yang menjadi sasaran perbaikan kapasitas/jam (id fasilitas dunia atau rencana) */ fasilitasId?: string;
}

export interface ZoneFamilyResult {
  zoneId: string; family: Family;
  permintaan: number;
  aksesA: number | null; cakupan: number | null; terlayani: number | null; gapPp: number | null;
  tMinMenit: number | null;
  status: "computed" | "di_luar_daerah_tangkapan" | "tertahan";
  alasan?: string;
  penyebab?: Cause;
}

export interface FamilyYear {
  family: Family; zones: ZoneFamilyResult[];
  permintaanTotal: number; terlayaniTotal: number;
  gapRataPp: number | null; tMinRataMenit: number | null;
  kapasitasTotal: number; fasilitasAktif: number;
}

export interface Spending {
  konstruksiRpMiliar: number; kontrakLokal: number; pesananPemasok: number; upah: number; belanjaKeluarga: number;
  tahunOrang: number; opexRpMiliar: number;
  penghematanWargaRpMiliar: number; belanjaLokalOperasiRpMiliar: number;
}

export interface BudgetYear { batas: number; terpakai: number; sisa: number; layak: boolean }

export interface YearResult {
  tahun: number;
  perKeluarga: Record<Family, FamilyYear>;
  anggaran: BudgetYear;
  belanja: Spending;
  /** Kepadatan penduduk total tahun ini. */
  penduduk: number;
}

/** `tahun` memuat skenario; `dasar` kondisi tanpa proyek untuk tahun yang sama (semua delta terhadap `dasar`). */
export interface Timeline { tahunAwal: number; tahun: YearResult[]; dasar: YearResult[]; catatan: string[] }

export interface BudgetViolation { tahun: number; terpakai: number; batas: number; selisih: number; saranMulai: number | null }
export interface ProjectCheck {
  ok: boolean; alasan: string[]; pelanggaran: BudgetViolation[];
  /** satu kalimat ringkas (≤ 40 kata): inti penolakan atau, bila ok, konfirmasi; selalu diisi oleh cekProyek */ ringkas?: string;
  /** satu kalimat solusi pertama (mis. tahun mulai paling awal yang layak); kosong bila ok */ solusi?: string;
  /** tahun yang SUDAH terlampaui oleh proyek terpasang (mis. anggaran diturunkan di bawah proyek terpasang), terlepas dari proyek baru; selalu diisi oleh cekProyek */ terlampauiTerpasang?: BudgetViolation[];
}
