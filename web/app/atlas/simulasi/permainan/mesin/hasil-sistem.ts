// Perakit hasil satu sistem untuk UI: simulasi dengan/tanpa, dampak turunan, Monte Carlo, tornado, keputusan, zona pengaruh. Murni.
// Juga: zonaPengaruh (kernel waktu tempuh) dan faktorWaktuKoridor (ruas_jaringan; geometri di koridor.ts, dipasang ke waktu tempuh oleh simulasi.ts: F21).
import type { HasilSistem, KondisiSistem, MasukanSistem, PerbandinganDenganTanpa, ProyekUmum, SebabNol, TemplatProyek, ZonaPengaruh } from "./dampak-tipe.ts";
import { bandingkanDenganTanpa, hitungDampak, sebabManfaatNol } from "./dampak-turunan.ts";
import { HORIZON_EKONOMI_MAKS_TAHUN, nilaiEkonomi } from "./ekonomi-proyek.ts";
import { monteCarlo, ringkasanKeputusan, tornado, type HasilMonteCarlo } from "./ketidakpastian.ts";
import { ASSUMPTIONS } from "./parameter.ts";
import { type Ambil, ambilSkenario, belanjaTahunan, faktorPendudukAreaPerTahun, pendudukDalamArea, pendudukDalamAreaPerKecamatan, ringkasPertumbuhanPermintaan } from "./proyek-umum.ts";
import { faktorWaktuPasangan, koridorAktif } from "./koridor.ts";
import { kapasitasAwalDariKustom } from "./konversi.ts";
import { bobotKernel, haversineKm, waktuTempuhMenit } from "./rumus.ts";
import type { Assumptions, Mode, World } from "./jenis.ts";

// ---------------------------------------------------------------------------------------------------------------------------------
// Zona pengaruh
// ---------------------------------------------------------------------------------------------------------------------------------
/** Radius pengaruh bawaan (menit tempuh) menurut arketipe; ASUMSI penyusun (bukan data komuter). */
export const MENIT_PENGARUH: Record<TemplatProyek["arketipe"], number> = { layanan_area: 30, simpul_transportasi: 60, ruas_jaringan: 20, utilitas: 30, kawasan_ekonomi: 60 };

/**
 * Bobot 0–1 per desa: kernel Gaussian pada waktu tempuh (garis lurus × kelokan, moda motor) dari lokasi proyek; ruas_jaringan memakai jarak ke koridor.
 * Hanya desa dengan bobot > 0 dikembalikan; urut menurun menurut bobot lalu id. Status "asumsi": kernel dan radius belum dikalibrasi pada data komuter.
 */
export function zonaPengaruh(world: Pick<World, "zones">, t: TemplatProyek, lon: number, lat: number, opsi: { menit?: number; moda?: Mode; lon2?: number; lat2?: number } = {}): ZonaPengaruh[] {
  const moda = opsi.moda ?? t.permintaan.areaLayanan?.moda ?? "motor";
  const menit = opsi.menit ?? t.permintaan.areaLayanan?.menit ?? MENIT_PENGARUH[t.arketipe];
  const peran: ZonaPengaruh["peran"] = t.arketipe === "layanan_area" || t.arketipe === "utilitas" ? "pengguna_layanan" : t.arketipe === "ruas_jaringan" ? "koridor" : "pekerja_pemasok";
  const hasil: ZonaPengaruh[] = [];
  for (const z of world.zones) {
    let d = haversineKm(lon, lat, z.lon, z.lat);
    if (peran === "koridor" && opsi.lon2 !== undefined && opsi.lat2 !== undefined) d = jarakKeRuasKm(z.lon, z.lat, lon, lat, opsi.lon2, opsi.lat2);
    const mnt = waktuTempuhMenit(d, moda, ASSUMPTIONS);
    const bobot = bobotKernel("gaussian", mnt, menit);
    if (bobot > 0) hasil.push({ zoneId: z.id, bobot, menit: mnt, peran, status: "asumsi" });
  }
  return hasil.sort((a, b) => b.bobot - a.bobot || a.zoneId.localeCompare(b.zoneId));
}

/** Jarak (km) titik ke segmen garis (aproksimasi equirectangular; cukup untuk puluhan km). */
export function jarakKeRuasKm(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const kx = 111.32 * Math.cos(((ay + by) / 2) * Math.PI / 180), ky = 110.57;
  const X = (px - ax) * kx, Y = (py - ay) * ky, dx = (bx - ax) * kx, dy = (by - ay) * ky;
  const L2 = dx * dx + dy * dy;
  const u = L2 === 0 ? 0 : Math.max(0, Math.min(1, (X * dx + Y * dy) / L2));
  return Math.hypot(X - u * dx, Y - u * dy);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Ruas jaringan: pengali waktu tempuh antar-desa
// ---------------------------------------------------------------------------------------------------------------------------------
/**
 * Pengali waktu di kendaraan perjalanan A→B pada tahun tertentu akibat proyek ruas (≤ 1 = lebih cepat), F21. Geometri dan asumsi ada pada koridor.ts: kedua ujung ≤ radiusPengaruhKm dari koridor,
 * pangsa rute di koridor s = tumpang tindih sumbu ÷ panjang rute (sejajar), pengali = 1 − Σ_p s_p·(1 − v0/v_p). Dipakai simulasi.ts (rakitKeluarga → bangunAdjacency) untuk memodifikasi waktu tempuh.
 */
export function faktorWaktuKoridor(t: TemplatProyek, proyek: ProyekUmum[], tahun: number, ambil: Ambil = ambilSkenario("dasar")): (aLon: number, aLat: number, bLon: number, bLat: number) => number {
  const kor = koridorAktif(t, proyek, tahun, ambil);
  if (kor.length === 0) return () => 1;
  return (aLon, aLat, bLon, bLat) => faktorWaktuPasangan(kor, aLon, aLat, bLon, bLat);
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Hasil lengkap
// ---------------------------------------------------------------------------------------------------------------------------------
/**
 * Masukan dari dunia: penduduk area layanan untuk templat yang memakainya. Templat yang mengisi `permintaan.pertumbuhanPendudukTersirat` juga mendapat lintasan penduduk area per tahun (`faktorPendudukArea`,
 * F3b): penduduk tiap kecamatan dalam area tumbuh menurut laju resmi BPS kecamatan itu (diestimasi) alih-alih satu laju seragam. `asumsi` bawaan = ASSUMPTIONS (konteks mesin akses memakai asumsi yang sama).
 */
export function masukanDariDunia(world: Pick<World, "zones">, t: TemplatProyek, lon: number, lat: number, dasar: Omit<MasukanSistem, "pendudukArea" | "faktorPendudukArea">, asumsi: Assumptions = ASSUMPTIONS): MasukanSistem {
  const a = t.permintaan.areaLayanan;
  if (!a || !t.permintaan.layananPerOrang) return { ...dasar };
  const v = ASSUMPTIONS.kecepatanKmJam[a.moda], k = ASSUMPTIONS.kelokan, w = ASSUMPTIONS.waktuAksesMenit[a.moda];
  const hasil: MasukanSistem = { ...dasar, pendudukArea: pendudukDalamArea(world.zones, lon, lat, a.menit, v, k, w) };
  if (t.permintaan.pertumbuhanPendudukTersirat === undefined) return hasil;
  const panjang = Math.max(dasar.horizon, HORIZON_EKONOMI_MAKS_TAHUN) + 1;
  return { ...hasil, faktorPendudukArea: faktorPendudukAreaPerTahun(asumsi, pendudukDalamAreaPerKecamatan(world.zones, lon, lat, a.menit, v, k, w), dasar.tahunAwal, panjang) };
}

/**
 * Masukan sistem untuk SATU kelompok proyek (templat sama, berdekatan): penduduk area di sekitar proyek pertama, dan kapasitas awal setempat yang tersimpan pada proyek
 * (`parameterKustom["kapasitasAwal:<tahap>"]`, id proyek terurut; yang pertama menang). Dipakai hasilLogistik dan mesin akses sehingga kedua jalur memakai keadaan awal yang SAMA.
 */
export function masukanProyek(world: Pick<World, "zones">, t: TemplatProyek, kelompok: ProyekUmum[], dasar: Omit<MasukanSistem, "pendudukArea" | "faktorPendudukArea" | "kapasitasAwalSetempat">, asumsi: Assumptions = ASSUMPTIONS): MasukanSistem {
  const pusat = kelompok[0];
  const m = pusat ? masukanDariDunia(world, t, pusat.lon, pusat.lat, dasar, asumsi) : { ...dasar };
  let awal: Record<string, number> | undefined;
  for (const p of kelompok) for (const [k, v] of Object.entries(kapasitasAwalDariKustom(p.parameterKustom) ?? {})) { awal ??= {}; if (awal[k] === undefined) awal[k] = v; }
  return awal ? { ...m, kapasitasAwalSetempat: awal } : m;
}

const NOL = 1e-9;
const nolSemua = (nilai: number[] | undefined) => !nilai || nilai.every(v => Math.abs(v) < NOL);

/**
 * Sebab nol per indikator (HANYA yang nol pada semua tahun tampilan): "manfaat_pengguna" dan tiap kanal dampak turunan. Sebab dasar memakai `sebabManfaatNol` (dampak-turunan.ts) atas dengan/tanpa yang SAMA
 * dengan hitungan dampak, sehingga kalimatnya (titik sempit, biaya terhadap alternatif) selaras dengan `titikSempit` pada ringkasan proyek. Kanal turunan mewarisi sebab kanal sumbernya.
 * Murni; tanpa proyek ⇒ kosong.
 */
export function sebabNolDampak(t: TemplatProyek, dengan: KondisiSistem[], tanpa: KondisiSistem[], dampak: PerbandinganDenganTanpa, ambil: Ambil = ambilSkenario("dasar"), adaProyek = true): Record<string, SebabNol> {
  const hasil: Record<string, SebabNol> = {};
  if (!adaProyek || !dengan.length) return hasil;
  const dasar = sebabManfaatNol(t, dengan, tanpa, ambil);
  const sebabDasar: SebabNol | null = dasar.kode === "ada_manfaat" ? null : { kode: dasar.kode, kalimat: dasar.kalimat };
  if (nolSemua(dampak.selisih.manfaat_pengguna)) hasil.manfaat_pengguna = sebabDasar ?? { kode: "tanpa_penyebab", kalimat: "Manfaat pengguna nol tanpa penyebab yang dikenali." };
  const label = (id: string) => t.dampakTurunan.find(k => k.id === id)?.label ?? id;
  for (const k of t.dampakTurunan) {
    if (!nolSemua(dampak.selisih[k.id])) continue;
    const m = /^(kanal|stok):(.+)$/.exec(k.basis);
    let s: SebabNol;
    if (m) s = hasil[m[2]] ? { kode: "bergantung_kanal_nol", kalimat: `Dihitung dari "${label(m[2])}" yang bernilai nol: ${hasil[m[2]].kalimat}` } : { kode: "koefisien_nol", kalimat: `Koefisien kanal ini nol (atau kanal sumbernya nol tanpa sebab yang dikenali).` };
    else if (k.basis === "penghematan_biaya" || k.basis === "tertangani_tambahan") s = sebabDasar ?? { kode: "tanpa_penyebab", kalimat: "Tidak ada perubahan layanan tertangani atau penghematan biaya pengguna pada tahun mana pun." };
    else s = { kode: "koefisien_nol", kalimat: `Basis ${k.basis} bernilai nol sepanjang horizon (biaya proyek nol).` };
    hasil[k.id] = s;
  }
  return hasil;
}

/**
 * F16–F19 terpadu untuk SATU sistem (semua proyek harus bertemplat t). MC sampel bawaan 400.
 * Deret dan dampak turunan yang ditampilkan sepanjang `m.horizon` (horizon tampilan permainan). Rasio manfaat-biaya dan keputusan dinilai selama UMUR EKONOMIS aset (F17b) terlepas dari m.horizon;
 * `opsi.horizonEkonomi` (tahun sejak tahun awal) menggantinya dengan horizon yang ditetapkan pemanggil. Pembanding 10 tahun ada di keputusan.rasioManfaatBiayaH10.
 */
export function hasilSistem(world: Pick<World, "zones">, t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem, opsi: { sampel?: number; benih?: number; mc?: boolean; horizonEkonomi?: number } = {}): HasilSistem {
  const ambil = ambilSkenario(m.skenario);
  const ev = nilaiEkonomi(t, proyek, m, ambil, { horizon: opsi.horizonEkonomi });
  const dengan = ev.dengan.slice(0, m.horizon), tanpa = ev.tanpa.slice(0, m.horizon);
  const dampakTahunan = hitungDampak(t, dengan, tanpa, ev.tampil, ambil);
  const ada = proyek.length > 0;
  const mc: HasilMonteCarlo = ada && opsi.mc !== false
    ? monteCarlo(t, proyek, m, { sampel: opsi.sampel, benih: opsi.benih, horizon: opsi.horizonEkonomi })
    : { sampel: 0, benih: opsi.benih ?? 0, milidetik: 0, rasio: { p10: 0, p50: 0, p90: 0 }, rasioH10: { p10: 0, p50: 0, p90: 0 }, peluangRasioMinSatu: 0, persentilSeri: {}, rasioSampel: [], pvManfaatSampel: [], pvBiayaSampel: [], tahapSasaran: [], sasaranSempit: null, tanpaBiaya: false };
  const torn = ada ? tornado(t, proyek, m, { horizon: opsi.horizonEkonomi }) : [];
  const dampak = bandingkanDenganTanpa(t, dengan, tanpa, dampakTahunan, ev.tampil, mc.persentilSeri);
  const akhir = dengan.length - 1;
  const keputusan = ringkasanKeputusan({ t, proyek, m, mc, torn, akhirDengan: dengan[akhir], akhirTanpa: tanpa[akhir], dengan: ev.dengan.slice(0, Math.max(ev.horizon, m.horizon)), tanpa: ev.tanpa.slice(0, Math.max(ev.horizon, m.horizon)), horizonEkonomi: ev.horizon, horizonDariUmur: opsi.horizonEkonomi === undefined });
  const pusat = proyek[0] ?? (t.lokasiBawaan ? { lon: t.lokasiBawaan.lon, lat: t.lokasiBawaan.lat, parameterKustom: undefined } : undefined);
  const zona = pusat ? zonaPengaruh(world, t, pusat.lon, pusat.lat, { lon2: pusat.parameterKustom?.lon2, lat2: pusat.parameterKustom?.lat2 }) : [];
  return {
    templatId: t.id, skenario: m.skenario, tahun: dengan.map(d => d.tahun), kondisiDengan: dengan, kondisiTanpa: tanpa, dampakTahunan, dampak, sebabNol: sebabNolDampak(t, dengan, tanpa, dampak, ambil, ada), keputusan,
    zonaPengaruh: zona, tornado: torn, monteCarlo: { sampel: mc.sampel, benih: mc.benih, milidetik: mc.milidetik },
    biayaTahunanMiliar: belanjaTahunan(proyek, m.tahunAwal, m.horizon).map((x, i) => x + dengan[i].biayaOperasiMiliar),
    pertumbuhanPermintaan: ringkasPertumbuhanPermintaan(t, m, ambil),
  };
}
