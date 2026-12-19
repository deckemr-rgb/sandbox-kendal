// F17b: ekonomi proyek berbasis UMUR EKONOMIS aset, bukan horizon tetap permainan. Murni dan deterministik.
// Mengapa: dengan horizon 10 tahun tanpa nilai sisa, manfaat jauh sebelum aset habis dipakai terpotong dan rasio manfaat-biaya terlalu rendah
// (jalan_jembatan 0,61 pada 12 tahun → 1,06 pada 30 tahun; bandara 1,26 → 1,92). Di sini horizon penilaian = jeda sampai proyek pertama beroperasi + umur ekonomis;
// manfaat dan biaya operasi dihitung selama umur itu lalu berhenti (tanpa nilai sisa, jadi tetap hati-hati). Rasio pada 10 tahun pertama tetap dihitung sebagai PEMBANDING.
// Rumus diskonto dan manfaat pengguna tetap di hitungEkonomi (dampak-turunan.ts); modul ini hanya menentukan horizon dan menyiapkan keluaran dengan/tanpa.
import type { KondisiSistem, MasukanSistem, NilaiBerlabel, ProyekUmum, TemplatProyek } from "./dampak-tipe.ts";
import { type Ekonomi, hitungEkonomi } from "./dampak-turunan.ts";
import { type Ambil, operasiMulai, simulasiSistem } from "./proyek-umum.ts";

/** Batas atas umur ekonomis (tahun operasi) yang diterima mesin dan validasiTemplat. */
export const UMUR_EKONOMIS_MAKS_TAHUN = 50;
/** Batas atas horizon penilaian (tahun sejak tahun awal simulasi): umur maksimum ditambah jeda konstruksi. */
export const HORIZON_EKONOMI_MAKS_TAHUN = 60;
/** Horizon pembanding (tahun sejak tahun awal): sama dengan horizon tetap permainan sebelum umur ekonomis dipakai. */
export const HORIZON_PEMBANDING_TAHUN = 10;
/** Kunci parameter umur ekonomis pada `Ambil` (Monte Carlo dan tornado). */
export const KUNCI_UMUR = "ekonomi:umurEkonomis";

/** Umur ekonomis bawaan untuk proyek tanpa templat (proyek akses murni) atau templat lama tanpa nilai: ASUMSI penyusun, belum bersumber. */
export const UMUR_EKONOMIS_BAWAAN: NilaiBerlabel = {
  rentang: { rendah: 20, dasar: 30, tinggi: 40 }, status: "asumsi", sumber: "asumsi penyusun",
  alasan: "Umur layanan fasilitas publik lazim puluhan tahun (bangunan lebih lama, peralatan lebih pendek); rentang 20–40 tahun BELUM bersumber, ganti dengan umur aset hasil kajian teknis.",
};

/** Umur ekonomis templat; templat tanpa nilai (data lama) memakai bawaan berstatus asumsi. */
export const umurEkonomisDari = (t: Pick<TemplatProyek, "umurEkonomisTahun">): NilaiBerlabel => t.umurEkonomisTahun ?? UMUR_EKONOMIS_BAWAAN;

/** Bulatkan ke tahun utuh dan jepit ke [1, UMUR_EKONOMIS_MAKS_TAHUN]. */
export const batasiUmur = (umur: number): number => Math.max(1, Math.min(UMUR_EKONOMIS_MAKS_TAHUN, Math.round(umur)));

/** Horizon yang ditetapkan pemanggil: bulat, dijepit ke [1, HORIZON_EKONOMI_MAKS_TAHUN]. */
export const batasiHorizon = (horizon: number): number => Math.max(1, Math.min(HORIZON_EKONOMI_MAKS_TAHUN, Math.round(horizon)));

/** Jeda (tahun) dari tahun awal simulasi sampai proyek PERTAMA beroperasi; 0 bila tak ada proyek atau sudah beroperasi pada tahun awal. */
export const jedaSampaiOperasi = (operasiPertama: number | null, tahunAwal: number): number => (operasiPertama === null ? 0 : Math.max(0, operasiPertama - tahunAwal));

/** Horizon penilaian (tahun sejak tahun awal) = jeda + umur ekonomis, dijepit ke [1, HORIZON_EKONOMI_MAKS_TAHUN]. Menghitung SEMUA tahun operasi selama umur aset. */
export const horizonDariUmur = (jeda: number, umur: number): number => Math.max(1, Math.min(HORIZON_EKONOMI_MAKS_TAHUN, jeda + batasiUmur(umur)));

/** Tahun operasi pertama (min tahunMulai + durasi) sekelompok proyek umum; null bila kosong. */
export const operasiPertama = (proyek: ProyekUmum[]): number | null => (proyek.length ? Math.min(...proyek.map(operasiMulai)) : null);

export interface PenilaianEkonomi {
  /** simulasi dengan dan tanpa proyek sepanjang max(horizon tampilan, horizon penilaian, horizon pembanding) tahun; potong ke m.horizon untuk tampilan */
  dengan: KondisiSistem[]; tanpa: KondisiSistem[];
  /** horizon penilaian yang dipakai (tahun sejak tahun awal); umur terpakai (tahun operasi; null bila horizon ditetapkan pemanggil); jeda sampai operasi pertama */
  horizon: number; umur: number | null; jeda: number;
  /** ekonomi utama (selama horizon penilaian), pembanding 10 tahun sejak tahun awal, dan ekonomi tampilan (selama m.horizon; dasar dampak turunan yang ditampilkan) */
  utama: Ekonomi; h10: Ekonomi; tampil: Ekonomi;
}

/**
 * Satu evaluasi lengkap untuk satu pengambil nilai (dasar skenario, satu sampel Monte Carlo, atau satu titik tornado).
 * `opsi.horizon` menetapkan horizon penilaian sendiri (tahun sejak tahun awal); tanpa itu horizon = jeda + umur ekonomis yang diambil lewat KUNCI_UMUR.
 */
export function nilaiEkonomi(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem, ambil: Ambil, opsi: { horizon?: number } = {}): PenilaianEkonomi {
  const jeda = jedaSampaiOperasi(operasiPertama(proyek), m.tahunAwal);
  const paksa = opsi.horizon !== undefined;
  const umur = paksa ? null : batasiUmur(ambil(KUNCI_UMUR, umurEkonomisDari(t)));
  const horizon = paksa ? batasiHorizon(opsi.horizon as number) : horizonDariUmur(jeda, umur as number);
  const panjang = Math.max(m.horizon, horizon, HORIZON_PEMBANDING_TAHUN);
  const mm: MasukanSistem = panjang === m.horizon ? m : { ...m, horizon: panjang };
  const dengan = simulasiSistem(t, proyek, mm, ambil), tanpa = simulasiSistem(t, [], mm, ambil);
  const ekonomi = (n: number) => hitungEkonomi(t, dengan.slice(0, n), tanpa.slice(0, n), ambil);
  return { dengan, tanpa, horizon, umur, jeda, utama: ekonomi(horizon), h10: ekonomi(HORIZON_PEMBANDING_TAHUN), tampil: ekonomi(m.horizon) };
}
