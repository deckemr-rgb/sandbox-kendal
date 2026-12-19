// F21: ruas jaringan (jalan, jembatan) → waktu tempuh pasangan desa–fasilitas. Modul daun: murni, tanpa impor dari simulasi.ts.
//
// Aproksimasi berprinsip (bukan model jaringan jalan; tidak ada data lalu lintas atau topologi jalan untuk Kendal):
//  1. Koridor = ruas garis A→B (lon,lat → lon2,lat2). Koordinat diproyeksikan datar (ekuirektangular) pada puluhan km.
//  2. Pasangan desa–fasilitas ikut terpengaruh bila KEDUA ujungnya berada ≤ radiusPengaruhKm dari ruas garis itu (jarak ke segmen).
//  3. Rute dimodelkan "ke koridor, menyusuri koridor, lalu keluar": panjang rute = |u_a − u_b| + |v_a| + |v_b| (u = posisi sepanjang sumbu koridor,
//     v = simpangan tegak lurus). Bagian yang berada DI koridor = tumpang tindih selang [u_a, u_b] dengan [0, L]. Pangsa s = tumpang tindih ÷ panjang rute ∈ [0, 1].
//     Perjalanan yang tegak lurus koridor, atau yang kedua ujungnya di luar satu ujung koridor, mendapat s = 0 (arah tidak sejajar/tidak melewati koridor).
//  4. Kecepatan koridor naik dari v0 ke v1 (hasil aksi templat × rampa); waktu di dalam kendaraan pada bagian koridor turun menjadi v0/v1.
//     Pengali waktu = 1 − Σ_koridor s·(1 − v0/v1), batas bawah 0,05. Waktu akses (jalan kaki ke kendaraan, parkir) tidak ikut berubah: pengali hanya pada waktu di kendaraan.
//  5. Berlaku untuk moda berkendara (motor, mobil, angkutan). Moda "jalan" (kaki) TIDAK berubah: peningkatan permukaan jalan tidak mempercepat pejalan kaki
//     dan tidak ada data jalan pintas bagi pejalan kaki.
import type { ProyekUmum, TemplatProyek } from "./dampak-tipe.ts";
import { type Ambil, ambilSkenario, cariAksi, operasiMulai, panjangKoridorKm } from "./proyek-umum.ts";
import { ramp } from "./rumus.ts";

export const MODA_TERPENGARUH_KORIDOR = ["motor", "mobil", "angkutan"] as const;
export const FAKTOR_WAKTU_MIN = 0.05;

export interface KoridorAktif {
  proyekId: string;
  lon: number; lat: number; lon2: number; lat2: number;
  /** panjang garis A→B (km, haversine); dasar pangsa peningkatan (gain × min(1, besaran / panjang)) */ panjangKm: number;
  v0: number; v1: number; radiusKm: number;
  /** konstanta proyeksi datar */ kx: number; ky: number; dx: number; dy: number; lp: number;
}

export interface TitikKoridor { X: number; Y: number; u: number; v: number; /** jarak ke segmen (km) */ jarak: number }

/** Koridor yang sudah beroperasi pada `tahun` untuk templat ruas `t`; kosong bila tidak ada. Besaran ruas ditingkatkan dibatasi panjang koridor. */
export function koridorAktif(t: TemplatProyek, proyek: ProyekUmum[], tahun: number, ambil: Ambil = ambilSkenario("dasar")): KoridorAktif[] {
  const ruas = t.ruas;
  if (!ruas) return [];
  const v0 = ambil("ruas:kecepatanAwal", ruas.kecepatanAwalKmJam);
  const hasil: KoridorAktif[] = [];
  for (const p of proyek) {
    if (p.templatId !== t.id || tahun < operasiMulai(p)) continue;
    const a = cariAksi(t, p);
    if (!a) continue;
    let gain = 0;
    const L = panjangKoridorKm(p);
    a.efek.forEach((e, i) => {
      if (e.jenis === "kecepatan") gain += ramp(tahun - operasiMulai(p), t.waktu.rampaTahun) * ambil(`aksi:${a.id}:efek:${i}`, { rentang: e.koefisien, status: e.status, sumber: e.sumber }) * Math.min(1, p.besaran / L);
    });
    const lon2 = p.parameterKustom?.lon2 ?? p.lon, lat2 = p.parameterKustom?.lat2 ?? p.lat;
    const kx = 111.32 * Math.cos(((p.lat + lat2) / 2) * Math.PI / 180), ky = 110.57;
    const dx = (lon2 - p.lon) * kx, dy = (lat2 - p.lat) * ky;
    hasil.push({ proyekId: p.id, lon: p.lon, lat: p.lat, lon2, lat2, panjangKm: L, v0, v1: Math.min(ruas.kecepatanMaksKmJam, v0 + gain), radiusKm: ruas.radiusPengaruhKm, kx, ky, dx, dy, lp: Math.hypot(dx, dy) });
  }
  return hasil;
}

/** Posisi sebuah titik terhadap koridor: koordinat datar, posisi sepanjang sumbu (u), simpangan tegak lurus (v), dan jarak ke segmen (km). */
export function titikKoridor(k: KoridorAktif, lon: number, lat: number): TitikKoridor {
  const X = (lon - k.lon) * k.kx, Y = (lat - k.lat) * k.ky;
  if (!(k.lp > 0)) return { X, Y, u: 0, v: Math.hypot(X, Y), jarak: Math.hypot(X, Y) };
  const u = (X * k.dx + Y * k.dy) / k.lp, v = (X * k.dy - Y * k.dx) / k.lp;
  const klem = Math.max(0, Math.min(k.lp, u));
  return { X, Y, u, v, jarak: Math.hypot(u - klem, v) };
}

/** Pengurangan pangsa waktu (s·(1 − v0/v1)) satu koridor untuk pasangan titik yang sudah diproyeksikan; 0 bila di luar radius atau tak melewati koridor. */
export function kurangDariKoridor(k: KoridorAktif, a: TitikKoridor, b: TitikKoridor): number {
  if (!(k.v1 > k.v0) || !(k.lp > 0) || a.jarak > k.radiusKm || b.jarak > k.radiusKm) return 0;
  const lo = Math.min(a.u, b.u), hi = Math.max(a.u, b.u);
  const tumpang = Math.max(0, Math.min(hi, k.lp) - Math.max(lo, 0));
  if (!(tumpang > 0)) return 0;
  const rute = (hi - lo) + Math.abs(a.v) + Math.abs(b.v);
  return Math.min(1, tumpang / rute) * (1 - k.v0 / k.v1);
}

/** Pengali waktu di kendaraan (≤ 1) pasangan titik terhadap semua koridor aktif. */
export function faktorWaktuPasangan(koridor: readonly KoridorAktif[], aLon: number, aLat: number, bLon: number, bLat: number): number {
  let kurang = 0;
  for (const k of koridor) kurang += kurangDariKoridor(k, titikKoridor(k, aLon, aLat), titikKoridor(k, bLon, bLat));
  return Math.max(FAKTOR_WAKTU_MIN, 1 - kurang);
}

/** Terapkan pengali pada waktu tempuh total t (menit): hanya bagian di kendaraan (t − waktu akses) yang berubah. */
export const terapkanFaktorWaktu = (t: number, faktor: number, waktuAksesMenit: number): number => (faktor >= 1 || t <= waktuAksesMenit ? t : waktuAksesMenit + (t - waktuAksesMenit) * faktor);

/** Ringkasan geometri untuk penyaring: apakah titik ini dalam radius koridor mana pun. */
export const dekatKoridor = (k: readonly KoridorAktif[], lon: number, lat: number): boolean => k.some(x => titikKoridor(x, lon, lat).jarak <= x.radiusKm);

/** Tanda tangan koridor untuk kunci cache adjacency (v0/v1 berubah menurut tahun karena rampa). */
export const tandaKoridor = (k: readonly KoridorAktif[]): string => k.map(x => `${x.lon},${x.lat},${x.lon2},${x.lat2},${x.v0.toFixed(4)},${x.v1.toFixed(4)},${x.radiusKm}`).join(";");
