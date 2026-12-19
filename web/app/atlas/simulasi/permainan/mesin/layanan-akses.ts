// F21 dan F22: pengaruh proyek berbasis templat (jenis "logistik") pada mesin akses Φ. Modul ini dipakai simulasi.ts (rakitKeluarga, proyekRelevan, keluargaTerdampak).
//  - F22 layanan_area/utilitas terikat keluarga akses (rumah sakit → kesehatan, pasar_rakyat, air_bersih → utilitas): kapasitas sistem (min tahap, F16) dengan dan tanpa proyek
//    pada tahun itu; selisihnya × faktorKapasitasKeluarga menjadi tambahan kapasitas KELUARGA akses DI LOKASI PROYEK: simpul fasilitas baru pada koordinat proyek, kecuali titik proyek
//    berada dalam RADIUS_TAPAK_KM (0,5 km) dari fasilitas dunia sekeluarga, yaitu satu tapak: perluasan fasilitas itu. Lokasi proyek menentukan desa mana yang memperoleh manfaat
//    (bukan lagi peleburan ke fasilitas sekeluarga terdekat ≤ 5 km).
//    Proyek dalam satu kelompok (templat sama, ≤ 10 km) dihitung SEKALIGUS karena min tahap tidak aditif: tempat tidur dan dokter harus naik bersama; tambahannya diletakkan di titik tengah kelompok.
//  - F21 ruas_jaringan: koridor aktif (koridor.ts) dipasang ke waktu tempuh pada pembangun adjacency.
// Tidak ada proyek akses tambahan yang dimasukkan ke Scenario.proyek, jadi biaya dan opex tetap dihitung SEKALI (jadwalBelanja memakai templat).
import type { KondisiSistem, NilaiBerlabel, ProyekUmum, SkenarioPermintaan, TemplatProyek } from "./dampak-tipe.ts";
import { FAMILIES, type Family, type Project } from "./jenis.ts";
import { keProyekUmum } from "./konversi.ts";
import { masukanProyek } from "./hasil-sistem.ts";
import { koridorAktif, type KoridorAktif, titikKoridor } from "./koridor.ts";
import { ambilSkenario, kelompokkanSistem, operasiMulai, simulasiSistem } from "./proyek-umum.ts";
import { dk, haversineKm } from "./rumus.ts";
import type { Konteks } from "./simulasi.ts";
import { tandaTemplat, templatDariUmum } from "./templat-proyek.ts";

/**
 * Jarak (km) fasilitas dunia sekeluarga yang masih dianggap "dekat" sebagai KONTEKS: dasar kapasitas awal setempat pada usulan (usulan-setempat.ts) dan keterangan fasilitas terdekat.
 * Tidak lagi menentukan di mana tambahan kapasitas F22 diletakkan (lihat RADIUS_TAPAK_KM).
 */
export const RADIUS_TEMPEL_KM = 5;

/**
 * F22 (lokasi): tambahan kapasitas proyek layanan muncul DI LOKASI PROYEK. Hanya bila titik proyek berada dalam radius ini dari fasilitas dunia sekeluarga, proyek dianggap perluasan tapak
 * fasilitas itu dan tambahannya menempel pada fasilitas tersebut (ikut jam buka dan penutupannya); selain itu menjadi simpul fasilitas baru `layanan:<id>` pada koordinat proyek, sehingga
 * memindahkan proyek mengubah desa mana yang memperoleh manfaat. Status asumsi: tidak ada data ukuran tapak fasilitas Kendal; 0,5 km kira-kira ketelitian koordinat fasilitas dan klik peta.
 */
export const RADIUS_TAPAK: NilaiBerlabel = {
  rentang: { rendah: 0.25, dasar: 0.5, tinggi: 1 }, status: "asumsi",
  sumber: "asumsi penyusun; tidak ada data ukuran tapak atau denah fasilitas Kendal",
  alasan: "Pada 0,5 km (kira-kira ketelitian koordinat fasilitas dan klik peta) proyek dianggap perluasan fasilitas itu; lebih jauh menjadi fasilitas baru di titik proyek. Rentang 0,25–1 km.",
};
export const RADIUS_TAPAK_KM = RADIUS_TAPAK.rentang.dasar;

export type EfekAkses = { tipe: "layanan"; family: Family; faktor: number; t: TemplatProyek } | { tipe: "ruas"; t: TemplatProyek } | null;

/** Jenis pengaruh akses sebuah proyek (hanya jenis "logistik" yang punya): layanan (keluarga tertentu), ruas (semua keluarga), atau tidak ada. */
export function efekAkses(p: Project): EfekAkses {
  if (p.jenis !== "logistik" || !p.umum) return null;
  const t = templatDariUmum(p.umum);
  if (!t) return null;
  if (t.arketipe === "ruas_jaringan" && t.ruas) return { tipe: "ruas", t };
  if (t.keluargaAkses && (FAMILIES as readonly string[]).includes(t.keluargaAkses)) return { tipe: "layanan", family: t.keluargaAkses as Family, faktor: t.faktorKapasitasKeluarga?.rentang.dasar ?? 1, t };
  return null;
}

/** Apakah proyek logistik ini ikut menentukan keadaan keluarga `family`? (layanan terikat keluarga itu, atau ruas jaringan untuk semua keluarga) */
export function logistikMempengaruhi(p: Project, family: Family): boolean {
  const e = efekAkses(p);
  return e !== null && (e.tipe === "ruas" || e.family === family);
}

/** Keadaan satu kelompok proyek layanan pada satu tahun: kapasitas rantai dengan/tanpa, titik sempit, dan tambahan kapasitas keluarga akses. */
export interface KondisiLayananGrup {
  tahun: number; templatId: string; family: Family; faktor: number;
  proyekIds: string[];
  /** titik tambahan kapasitas muncul: lokasi proyek (kelompok lebih dari satu proyek: titik tengah lokasi proyek-proyeknya) */ lon: number; lat: number;
  /** id fasilitas dunia sekeluarga yang satu tapak dengan titik proyek (≤ RADIUS_TAPAK_KM) tempat tambahan kapasitas ditempelkan; null = fasilitas baru di titik proyek */ fasilitasId: string | null;
  /** jarak (km) titik proyek ke fasilitas tempat ditempelkan; null bila fasilitas baru */ jarakFasilitasKm: number | null;
  /** fasilitas sekeluarga terdekat dalam RADIUS_TEMPEL_KM (konteks; mungkin sama dengan fasilitasId, atau di luar radius tapak) dan jaraknya; null bila tak ada */ fasilitasTerdekatId: string | null; jarakTerdekatKm: number | null;
  /** kalimat siap tampil tentang tempat tambahan kapasitas (perluasan fasilitas, atau fasilitas baru di titik proyek beserta fasilitas terdekatnya) */ keteranganTempat: string;
  kapasitasTahapDengan: Record<string, number>; kapasitasTahapTanpa: Record<string, number>;
  kapasitasSistemDengan: number; kapasitasSistemTanpa: number;
  titikSempitTanpa: string; titikSempitDengan: string; titikSempitBerikutDengan: string;
  /** = kapasitasSistem / kapasitas tahap nominal, dengan proyek (1 bila tahap nominal adalah titik sempit) */ kapasitasEfektifFaktor: number; kapasitasEfektifFaktorTanpa: number;
  /** tambahan kapasitas sistem (satuan layanan/tahun) akibat proyek: min tahap dengan − tanpa */ deltaSistem: number;
  /** deltaSistem × faktorKapasitasKeluarga: satuan kapasitas keluarga akses (mis. kunjungan/tahun) yang ditambahkan ke mesin akses */ deltaKeluarga: number;
  dengan: KondisiSistem; tanpa: KondisiSistem;
}

const tandaProyek = (p: ProyekUmum): string => [p.id, p.aksiId, p.besaran, p.tahunMulai, p.durasiTahun, p.lon, p.lat, JSON.stringify(p.parameterKustom ?? {}), p.templatKustom ? tandaTemplat(p.templatKustom) : ""].join("~");
export const tandaKelompok = (g: ProyekUmum[]): string => g.map(tandaProyek).join("|");

export interface KelompokLayanan { t: TemplatProyek; family: Family; faktor: number; proyek: ProyekUmum[] }

/** Kelompok proyek layanan untuk satu keluarga: dari daftar Project mana pun, hanya proyek logistik layanan keluarga itu; templat sama dan ≤ 10 km menjadi satu sistem (urutan id). */
export function kelompokLayanan(proyek: readonly Project[], family: Family): KelompokLayanan[] {
  const umum: ProyekUmum[] = [], info = new Map<string, { t: TemplatProyek; faktor: number }>();
  for (const p of proyek) {
    const e = efekAkses(p);
    if (!e || e.tipe !== "layanan" || e.family !== family) continue;
    const u = keProyekUmum(p);
    if (!u) continue;
    umum.push(u); info.set(u.id, { t: e.t, faktor: e.faktor });
  }
  return kelompokkanSistem(umum).map(g => { const i = info.get(g.proyek[0].id)!; return { t: i.t, family, faktor: i.faktor, proyek: g.proyek }; });
}

/** Fasilitas dunia sekeluarga terdekat dari titik, atau null bila tak ada dalam `radiusKm` (bawaan RADIUS_TEMPEL_KM; F22 memakai RADIUS_TAPAK_KM). Seri jarak: urutan indeks dunia. */
export function fasilitasTempel(ctx: Pick<Konteks, "world" | "idxKeluarga">, family: Family, lon: number, lat: number, radiusKm = RADIUS_TEMPEL_KM): { id: string; jarakKm: number } | null {
  let dekat: { id: string; jarakKm: number } | null = null;
  for (const i of ctx.idxKeluarga[family]) {
    const f = ctx.world.facilities[i], d = haversineKm(lon, lat, f.lon, f.lat);
    if (!dekat || d < dekat.jarakKm) dekat = { id: f.id, jarakKm: d };
  }
  return dekat && dekat.jarakKm <= radiusKm ? dekat : null;
}

/** Titik tengah (rata-rata lon dan lat) lokasi proyek dalam satu kelompok; untuk satu proyek persis koordinat proyek itu. */
export function titikTengah(proyek: ReadonlyArray<{ lon: number; lat: number }>): { lon: number; lat: number } {
  if (proyek.length === 1) return { lon: proyek[0].lon, lat: proyek[0].lat };
  return { lon: proyek.reduce((s, p) => s + p.lon, 0) / proyek.length, lat: proyek.reduce((s, p) => s + p.lat, 0) / proyek.length };
}

type CacheLayanan = Map<string, KondisiLayananGrup | boolean>;
const cacheLayanan = (ctx: Konteks): CacheLayanan => (ctx.cache.layanan ??= new Map());

/**
 * F22: keadaan satu kelompok pada `tahun` (rampa penuh menurut templat). Kapasitas tahap dan titik sempit dari simulasiSistem dengan dan tanpa kelompok pada masukan yang SAMA
 * (penduduk area dan kapasitas awal setempat dari proyek), skenario permintaan "dasar" kecuali diminta lain (kapasitas tidak bergantung permintaan; `skenario` hanya memengaruhi kolom permintaan).
 */
export function kondisiLayanan(ctx: Konteks, g: KelompokLayanan, tahun: number, skenario: SkenarioPermintaan = "dasar"): KondisiLayananGrup {
  const kunci = `L|${skenario}|${tahun}|${tandaKelompok(g.proyek)}`;
  const ada = cacheLayanan(ctx).get(kunci);
  if (ada && typeof ada !== "boolean") return ada;
  const m = masukanProyek(ctx.world, g.t, g.proyek, { tahunAwal: tahun, horizon: 1, skenario });
  const ambil = ambilSkenario(skenario);
  const dengan = simulasiSistem(g.t, g.proyek, m, ambil)[0], tanpa = simulasiSistem(g.t, [], m, ambil)[0];
  const pusat = titikTengah(g.proyek), tempel = fasilitasTempel(ctx, g.family, pusat.lon, pusat.lat, RADIUS_TAPAK_KM);
  const terdekat = tempel ?? fasilitasTempel(ctx, g.family, pusat.lon, pusat.lat);
  const keteranganTempat = tempel
    ? `perluasan fasilitas ${tempel.id} (${dk(tempel.jarakKm, 1)} km dari titik proyek, satu tapak dalam radius ${dk(RADIUS_TAPAK_KM, 1)} km)`
    : `fasilitas baru di titik proyek (${terdekat ? `fasilitas sekeluarga terdekat ${terdekat.id} berjarak ${dk(terdekat.jarakKm, 1)} km, di luar radius tapak ${dk(RADIUS_TAPAK_KM, 1)} km` : `tak ada fasilitas sekeluarga dalam ${dk(RADIUS_TEMPEL_KM, 0)} km`})`;
  const deltaSistem = Math.max(0, dengan.kapasitasSistem - tanpa.kapasitasSistem);
  const hasil: KondisiLayananGrup = {
    tahun, templatId: g.t.id, family: g.family, faktor: g.faktor, proyekIds: g.proyek.map(p => p.id), lon: pusat.lon, lat: pusat.lat,
    fasilitasId: tempel?.id ?? null, jarakFasilitasKm: tempel?.jarakKm ?? null, fasilitasTerdekatId: terdekat?.id ?? null, jarakTerdekatKm: terdekat?.jarakKm ?? null, keteranganTempat,
    kapasitasTahapDengan: dengan.kapasitasTahap, kapasitasTahapTanpa: tanpa.kapasitasTahap,
    kapasitasSistemDengan: dengan.kapasitasSistem, kapasitasSistemTanpa: tanpa.kapasitasSistem,
    titikSempitTanpa: tanpa.titikSempit, titikSempitDengan: dengan.titikSempit, titikSempitBerikutDengan: dengan.titikSempitBerikut,
    kapasitasEfektifFaktor: dengan.kapasitasEfektifFaktor, kapasitasEfektifFaktorTanpa: tanpa.kapasitasEfektifFaktor,
    deltaSistem, deltaKeluarga: deltaSistem * g.faktor, dengan, tanpa,
  };
  const c = cacheLayanan(ctx);
  if (c.size > 600) c.clear();
  c.set(kunci, hasil);
  return hasil;
}

export interface LayananKeluarga {
  /** tambahan kapasitas keluarga per id fasilitas dunia */ tambah: Map<string, number>;
  /** fasilitas baru di titik proyek (tidak ada fasilitas sekeluarga dalam RADIUS_TAPAK_KM) */ baru: Array<{ id: string; lon: number; lat: number; kapasitas: number }>;
}

/** Tambahan kapasitas keluarga `family` pada `tahun` dari semua kelompok layanan di `fam` (yang beroperasi pada tahun itu). */
export function layananUntukKeluarga(ctx: Konteks, fam: readonly Project[], family: Family, tahun: number): LayananKeluarga {
  const hasil: LayananKeluarga = { tambah: new Map(), baru: [] };
  for (const g of kelompokLayanan(fam, family)) {
    if (!g.proyek.some(p => tahun >= operasiMulai(p))) continue;
    const k = kondisiLayanan(ctx, g, tahun);
    if (!(k.deltaKeluarga > 0)) continue;
    if (k.fasilitasId !== null) hasil.tambah.set(k.fasilitasId, (hasil.tambah.get(k.fasilitasId) ?? 0) + k.deltaKeluarga);
    else hasil.baru.push({ id: `layanan:${g.proyek[0].id}`, lon: k.lon, lat: k.lat, kapasitas: k.deltaKeluarga });
  }
  return hasil;
}

// ---- F21: koridor -------------------------------------------------------------------------------------------------------------------

/** Koridor aktif (sudah beroperasi pada `tahun`) dari proyek ruas pada `fam`, dalam urutan proyek. Moda "jalan" selalu kosong (lihat koridor.ts). */
export function koridorUntukKeluarga(fam: readonly Project[], tahun: number, moda: string): KoridorAktif[] {
  if (moda === "jalan") return [];
  const hasil: KoridorAktif[] = [];
  for (const p of fam) {
    const e = efekAkses(p);
    if (!e || e.tipe !== "ruas") continue;
    const u = keProyekUmum(p);
    if (u) hasil.push(...koridorAktif(e.t, [u], tahun));
  }
  return hasil;
}

/**
 * Apakah koridor proyek ruas `p` mungkin mengubah waktu tempuh keluarga `family`? Tidak bila aksinya tak menambah kecepatan, tidak ada desa dalam radius koridor, atau tidak ada fasilitas
 * keluarga itu (dunia atau `bangunBaru`) dalam radius koridor: kedua ujung perjalanan harus berada dalam radius, jadi pengali pasti 1 dan keluarga dapat memakai hasil tanpa proyek.
 * Memo per (proyek, keluarga) pada cache konteks.
 */
export function ruasBerpengaruh(ctx: Konteks, p: Project, family: Family, bangunBaru: ReadonlyArray<{ lon: number; lat: number }> = []): boolean {
  const e = efekAkses(p), u = keProyekUmum(p);
  if (!e || e.tipe !== "ruas" || !u) return false;
  const kunci = `R|${family}|${tandaProyek(u)}`;
  const c = cacheLayanan(ctx);
  let dasar = c.get(kunci);
  if (typeof dasar !== "boolean") {
    const kor = koridorAktif(e.t, [u], operasiMulai(u) + 100)[0];
    dasar = false;
    if (kor && kor.v1 > kor.v0 && kor.lp > 0) {
      const ada = ctx.world.zones.some(z => titikKoridor(kor, z.lon, z.lat).jarak <= kor.radiusKm)
        && ctx.idxKeluarga[family].some(i => titikKoridor(kor, ctx.world.facilities[i].lon, ctx.world.facilities[i].lat).jarak <= kor.radiusKm);
      dasar = ada;
    }
    if (c.size > 600) c.clear();
    c.set(kunci, dasar);
  }
  if (dasar) return true;
  // fasilitas rencana (proyek bangun) dekat koridor juga dapat terpengaruh
  const kor = koridorAktif(e.t, [u], operasiMulai(u) + 100)[0];
  return !!kor && kor.v1 > kor.v0 && kor.lp > 0 && bangunBaru.some(b => titikKoridor(kor, b.lon, b.lat).jarak <= kor.radiusKm)
    && ctx.world.zones.some(z => titikKoridor(kor, z.lon, z.lat).jarak <= kor.radiusKm);
}
