// Fitur model pemakaian fasilitas. Dua kelompok:
//  DASAR            : kapasitas, keluarga (one-hot), penduduk sasaran per pita waktu, jumlah pesaing ≤ 10 menit.
//                     (Durasi jam buka SENGAJA tidak menjadi fitur: tak satu pun fasilitas di dunia Kendal punya data jam, sehingga nilainya selalu
//                     DURASI_JAM_BAWAAN = 8 saat dipakai di game, yaitu nol varians. Pengaruh tambahan jam masuk lewat kapasitas efektif.)
//  BERPANDU TEORI   : R_j (F5), beban crowd_j (F8), permintaan terbobot kernel (penyebut F5), waktu ke tetangga terdekat.
// R_j, crowd_j, penyebut diambil dari `duaLangkah` (akses.ts) sehingga IDENTIK dengan mesin game.
// Fungsi murni; dipanggil game pada tiap tick dan oleh pembangkit dataset pelatihan.
import { FAMILIES, type Assumptions, type Mode } from "../jenis.ts";
import { ASSUMPTIONS } from "../parameter.ts";
import { bangunAdjacency, type Adjacency, type DuaLangkah, type FasilitasMasuk, type MasukanKeluarga, type RuteAktif } from "../akses.ts";
import { DURASI_JAM_BAWAAN, haversineKm, waktuTempuhMenit } from "../rumus.ts";
import type { World } from "../jenis.ts";

/** Radius minimum adjacency agar pita 20–30 menit lengkap. R/crowd tidak berubah karena kernel bernilai 0 di luar t0. */
export const RADIUS_FITUR_MENIT = 30;
export const PITA_MENIT: ReadonlyArray<readonly [number, number]> = [[0, 5], [5, 10], [10, 20], [20, 30]];
export const RADIUS_PESAING_MENIT = 10;
/** Batas atas "waktu ke tetangga terdekat": tanpa tetangga dalam 60 menit (atau satu-satunya fasilitas) nilai = 60. */
export const BATAS_TETANGGA_MENIT = 60;
/** crowd tak hingga (kapasitas 0) dijepit ke nilai ini agar fitur tetap hingga. */
export const CROWD_MAKS = 100;
/** Durasi jam buka bila `jam` tidak diketahui (bukan berarti tutup). */
export { DURASI_JAM_BAWAAN };

export const NAMA_DASAR: readonly string[] = [
  "kapasitas", ...FAMILIES.map(f => `kel_${f}`),
  "pddk_0_5", "pddk_5_10", "pddk_10_20", "pddk_20_30", "pesaing_10mnt",
];
export const NAMA_TEORI: readonly string[] = ["R_j", "beban_crowd", "permintaan_terbobot", "menit_tetangga_terdekat"];

export const IDX_DASAR = { kapasitas: 0, keluarga: 1, pita: 1 + FAMILIES.length, pesaing: 1 + FAMILIES.length + PITA_MENIT.length } as const;
export const IDX_TEORI = { R: 0, crowd: 1, penyebut: 2, tetangga: 3 } as const;

/** Kelompok fitur untuk ablasi, dalam indeks vektor gabungan [dasar..., teori...]. */
export interface GrupFitur { nama: string; kolom: number[]; kelompok: "dasar" | "teori" }
const rentang = (a: number, n: number) => Array.from({ length: n }, (_, i) => a + i);
const OFS = NAMA_DASAR.length;
export const GRUP_FITUR: readonly GrupFitur[] = [
  { nama: "kapasitas", kolom: [IDX_DASAR.kapasitas], kelompok: "dasar" },
  { nama: "keluarga", kolom: rentang(IDX_DASAR.keluarga, FAMILIES.length), kelompok: "dasar" },
  { nama: "penduduk_pita_waktu", kolom: rentang(IDX_DASAR.pita, PITA_MENIT.length), kelompok: "dasar" },
  { nama: "pesaing_10mnt", kolom: [IDX_DASAR.pesaing], kelompok: "dasar" },
  { nama: "R_j", kolom: [OFS + IDX_TEORI.R], kelompok: "teori" },
  { nama: "beban_crowd", kolom: [OFS + IDX_TEORI.crowd], kelompok: "teori" },
  { nama: "permintaan_terbobot", kolom: [OFS + IDX_TEORI.penyebut], kelompok: "teori" },
  { nama: "tetangga_terdekat", kolom: [OFS + IDX_TEORI.tetangga], kelompok: "teori" },
];

export interface FiturFasilitas { dasar: number[]; teori: number[]; nama: { dasar: string[]; teori: string[] } }

export interface OpsiFitur {
  /** Hitung hanya fasilitas ini (indeks ke masukan.fasilitas); keluaran sejajar dengan urutan `indeks`. */
  indeks?: number[];
  /** Moda untuk waktu antar-fasilitas; bawaan = modeBawaan keluarga. */
  mode?: Mode;
  asumsi?: Pick<Assumptions, "kelokan" | "kecepatanKmJam" | "waktuAksesMenit">;
}

/** Bangun adjacency yang cukup lebar untuk fitur (radius = max(t0, 30)); aman dipakai bersama duaLangkah. */
export function adjacencyFitur(world: World, fasilitas: FasilitasMasuk[], indeksDunia: number[], mode: Mode, t0: number,
  a: Pick<Assumptions, "kelokan" | "kecepatanKmJam" | "waktuAksesMenit">, rute: RuteAktif[] = []): Adjacency[] {
  return bangunAdjacency(world, fasilitas, indeksDunia, mode, Math.max(t0, RADIUS_FITUR_MENIT), a, rute);
}

const NAMA_BERBAGI = { dasar: NAMA_DASAR as string[], teori: NAMA_TEORI as string[] };

function pita(t: number): number {
  for (let b = 0; b < PITA_MENIT.length; b++) {
    const [lo, hi] = PITA_MENIT[b];
    if (t >= lo && (t < hi || (b === PITA_MENIT.length - 1 && t <= hi))) return b;
  }
  return -1;
}

/**
 * Fitur tiap fasilitas pada satu keluarga. `masukan.adj` harus berradius ≥ 30 menit (lihat adjacencyFitur);
 * `dl` = duaLangkah(masukan.permintaan, kapasitas, masukan.adj, kernel, t0) pada masukan yang sama.
 * Objek `nama` dibagi (jangan diubah).
 */
export function fiturFasilitas(masukan: MasukanKeluarga, dl: DuaLangkah, opsi: OpsiFitur = {}): FiturFasilitas[] {
  const { fasilitas, adj, permintaan, family } = masukan;
  const nF = fasilitas.length;
  const mode = opsi.mode ?? masukan.p.modeBawaan;
  const asumsi = opsi.asumsi ?? ASSUMPTIONS;
  const indeks = opsi.indeks ?? Array.from({ length: nF }, (_, i) => i);
  const indeksKel = FAMILIES.indexOf(family);

  // penduduk sasaran per pita waktu untuk setiap fasilitas
  const band = Array.from({ length: nF }, () => [0, 0, 0, 0]);
  adj.forEach((row, z) => {
    const D = permintaan[z];
    if (!(D > 0)) return;
    row.f.forEach((k, n) => { const b = pita(row.t[n]); if (b >= 0) band[k][b] += D; });
  });

  const aktif: number[] = [];
  fasilitas.forEach((f, k) => { if (f.kapasitas > 0) aktif.push(k); });

  return indeks.map(j => {
    const fas = fasilitas[j];
    let pesaing = 0, tetangga = BATAS_TETANGGA_MENIT;
    for (const k of aktif) {
      if (k === j) continue;
      const t = waktuTempuhMenit(haversineKm(fas.lon, fas.lat, fasilitas[k].lon, fasilitas[k].lat), mode, asumsi);
      if (t <= RADIUS_PESAING_MENIT) pesaing++;
      if (t < tetangga) tetangga = t;
    }
    const satuKel = FAMILIES.map((_, i) => (i === indeksKel ? 1 : 0));
    const crowd = dl.crowd[j];
    const R = dl.R[j];
    return {
      dasar: [fas.kapasitas, ...satuKel, ...band[j], pesaing],
      teori: [
        R === null || !Number.isFinite(R) ? 0 : R,
        crowd === null ? 0 : Math.min(CROWD_MAKS, crowd),
        dl.penyebut[j],
        tetangga,
      ],
      nama: NAMA_BERBAGI,
    };
  });
}

/** Gabungkan dasar dan teori menjadi satu vektor (urutan tetap: dasar lalu teori). */
export function vektorGabungan(f: { dasar: number[]; teori: number[] }): number[] { return [...f.dasar, ...f.teori]; }
