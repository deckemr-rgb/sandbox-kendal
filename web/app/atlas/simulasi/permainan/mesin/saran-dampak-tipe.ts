// KONTRAK BERSAMA kartu "Ringkasan keputusan" (koordinator, 10:20). Modul baru (saran-layak, dampak-daerah-*, kesimpulan-awam) dan UI memakai tipe ini.
// Jangan mengubah bentuknya tanpa memberi tahu "main" (SendMessage to "main"); penambahan bidang opsional diperbolehkan.
import type { Status } from "./jenis.ts";
import type { RingkasanProyek } from "./ringkasan-proyek.ts";

// ───────────────────────── Dampak bagi daerah ─────────────────────────
/** Satu angka perkiraan beserta rentang dan asal-usulnya. Tidak pernah disajikan sebagai fakta: `status` dan `cara` wajib. */
export interface AngkaPerkiraan {
  p10: number; p50: number; p90: number;
  /** "kapal/tahun" | "ribu ton/tahun" | "Rp miliar/tahun" | "orang" | "%" */
  satuan: string;
  /** siap tampil, bahasa awam, memuat rentang: "sekitar 40 kapal per tahun (kemungkinan 25–70)" */
  teks: string;
  status: Status;
  /** satu kalimat awam cara menghitung: "jumlah perusahaan di KEK × kebutuhan angkut per perusahaan × bagian yang beralih ke Kendal" */
  cara: string;
}
export type KelompokDampak = "permintaan" | "ekonomi" | "fiskal" | "sosial";
export interface BarisDampakDaerah {
  id: string;
  kelompok: KelompokDampak;
  /** "Kapal yang berpotensi beralih dari Semarang ke Kendal" */
  label: string;
  angka: AngkaPerkiraan | null;
  /** awam; wajib terisi bila `angka` null */
  sebabKosong: string | null;
}
export interface DampakDaerah {
  jenis: "pelabuhan" | "komersial" | "umum";
  /** "Dampak bagi Kendal bila proyek ini terwujud" */
  judul: string;
  /** kapan angka berlaku: "per tahun, setelah beroperasi penuh (kira-kira 2032)" */
  periode: string;
  baris: BarisDampakDaerah[];
  /** 2–3 kalimat awam yang merangkum dampaknya (angka berasal dari `baris`; tanpa lambang statistik) */
  kesimpulan: string;
  /** asumsi besar dan keterbatasan, jujur dan pendek */
  catatan: string[];
  /** sumber parameter, mis. "Studi kelayakan pelabuhan Kendal (model/pasar.py)" */
  sumber: string[];
}

// ───────────────────────── Saran agar layak ─────────────────────────
export type HasilLangkah = "layak" | "layak_bersyarat" | "belum_cukup" | "tak_diketahui";
export type TuasSaran = "biaya" | "permintaan" | "kapasitas" | "aksi_pendamping" | "kombinasi";
export interface LangkahSaran {
  tuas: TuasSaran;
  /** judul pendek: "Turunkan biaya" */
  judul: string;
  /** kalimat awam dengan angka: "Biaya perlu turun dari Rp200 miliar menjadi paling banyak Rp60 miliar." */
  kalimat: string;
  nilaiKini: number | null; nilaiTarget: number | null; satuan: string;
  /** vonis bila HANYA langkah ini dilakukan (dihitung ulang oleh mesin, bukan ditebak) */
  hasil: HasilLangkah;
  /** peluang manfaat ≥ biaya bila langkah dilakukan (0–1); null bila tak dihitung */
  peluang: number | null;
  /** keterbatasan atau asumsi langkah ini; null bila tak ada */
  catatan: string | null;
  status: Status;
  /** TAMBAHAN OPSIONAL (E1-c): hanya pada langkah gabungan (tuas "kombinasi"), tiap syarat dengan angka kini dan targetnya (mis. biaya dan permintaan); tidak ada pada langkah tunggal */
  komponen?: Array<{ tuas: TuasSaran; nilaiKini: number; nilaiTarget: number; satuan: string }>;
}
export interface SaranLayak {
  /** satu kalimat awam: "Cara tercepat agar layak: ..." atau "Belum ada satu langkah pun yang membuatnya layak; ..." */
  ringkas: string;
  /** maksimum 4, urut dari yang paling berpengaruh atau mudah */
  langkah: LangkahSaran[];
  /** minimal satu langkah atau kombinasi menaikkan vonis */
  adaJalan: boolean;
  alasanTakAdaJalan: string | null;
  /** jumlah simulasi per evaluasi langkah */
  sampel: number;
}

// ───────────────────────── Kesimpulan awam ─────────────────────────
export type VonisAwam = "layak" | "layak_bersyarat" | "belum_layak" | "data_kurang";
export interface BlokAwam { judul: string; isi: string[] }
/** Kelompok tampil sebuah poin di kartu: "didapat" = yang diperoleh daerah bila proyek terwujud; "penilaian" = vonis kelayakan beserta sebab-sebabnya. */
export type KelompokPoin = "didapat" | "penilaian";
/** Satu baris perhitungan di dalam poin: label pendek dan teks awam (angka hanya dari mesin, tidak ada angka baru). */
export interface BarisHitungPoin { label: string; teks: string }
/**
 * POIN KESIMPULAN (permintaan pengguna 13 Des 2026): kesimpulan kartu berbentuk butir-butir; tiap butir satu kalimat berangka yang terbaca tanpa dibuka,
 * dan bila diketuk memperlihatkan PERHITUNGANNYA (`hitung`). Vonis ("Belum layak" dst.) hanya muncul sebagai salah satu poin kelompok "penilaian",
 * bukan sebagai judul besar di puncak kartu.
 */
export interface PoinKesimpulan {
  /** kunci stabil antarhitung ulang (kartu dihitung ulang ketika saran tiba; poin yang sedang dibuka tidak boleh menutup sendiri): "didapat-kapal", "penilaian-vonis", "penilaian-sebab-1" */
  id: string;
  kelompok: KelompokPoin;
  /** SATU kalimat awam berangka (kira-kira 8–24 kata) yang terbaca tanpa membuka poin; tanpa lambang statistik dan tanpa istilah teknis yang tak dijelaskan */
  ringkas: string;
  /** hanya pada poin vonis: kartu menggambar ikon vonis di depan kalimat (kalimatnya tetap menyebut vonisnya dengan kata) */
  tanda?: VonisAwam;
  /** isi yang tampil saat poin dibuka: pasangan label–teks yang menunjukkan perhitungannya, urut dari bahan ke hasil (minimal satu baris); angka hanya yang sudah ada di keluaran mesin */
  hitung: BarisHitungPoin[];
  /** status data bila poin memuat satu angka utama (teramati | diestimasi | asumsi | belum_tersedia) */
  status?: Status;
}
export interface KesimpulanAwam {
  vonis: VonisAwam;
  /** "Belum layak" */
  judulVonis: string;
  /** 2–3 kalimat: apa vonisnya, mengapa, dan satu langkah berikut */
  kesimpulan: string;
  /** blok awam siap tampil berurutan, mis. "Yang didapat bila terwujud", "Mengapa belum layak", "Yang perlu diperhatikan" */
  blok: BlokAwam[];
  /** pasangan label–teks untuk bagian teknis (dilipat): istilah teknis boleh di sini tetapi dijelaskan */
  rincianTeknis: { label: string; teks: string }[];
  /**
   * TAMBAHAN OPSIONAL (13 Des 2026): kesimpulan sebagai poin yang dapat dibuka (lihat PoinKesimpulan). Urutan: semua poin "didapat" dahulu, lalu poin "penilaian" (vonis lebih dulu, lalu sebab-sebabnya).
   * Bila ada, kartu menampilkan poin ini menggantikan blok "Yang didapat bila terwujud" dan "Mengapa ..." (blok "Yang perlu diperhatikan" tetap dari `blok`); tanpa poin kartu memakai `blok` seperti semula.
   */
  poin?: PoinKesimpulan[];
}
export interface MasukanKesimpulan {
  /** "Pelabuhan: Pengerukan alur dan kolam" */
  namaProyek: string;
  ringkasan: RingkasanProyek;
  saran: SaranLayak | null;
  dampak: DampakDaerah | null;
}
