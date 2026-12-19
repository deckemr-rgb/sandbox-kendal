// Konversi Project (jenis "logistik") ⇄ ProyekUmum. Modul daun (tanpa impor nilai dari mesin lain) agar simulasi.ts dapat memakainya tanpa siklus.
import type { ProyekUmum } from "./dampak-tipe.ts";
import type { Project } from "./jenis.ts";

/** Kunci `ProyekUmum.parameterKustom` untuk kapasitas awal tahap setempat: `kapasitasAwal:<idTahap>`. */
export const AWALAN_KAPASITAS_AWAL = "kapasitasAwal:";

export const adalahLogistik = (p: Project): boolean => p.jenis === "logistik" && !!p.umum;

/** Project (jenis "logistik") → ProyekUmum untuk mesin umum; null bila bukan logistik atau templat tidak dikenal. */
export function keProyekUmum(p: Project): ProyekUmum | null {
  if (p.jenis !== "logistik" || !p.umum || typeof p.lon !== "number" || typeof p.lat !== "number") return null;
  const u = p.umum;
  const kustom: Record<string, number> = {};
  if (u.lon2 !== undefined && u.lat2 !== undefined) { kustom.lon2 = u.lon2; kustom.lat2 = u.lat2; }
  for (const [id, v] of Object.entries(u.kapasitasAwalSetempat ?? {})) if (Number.isFinite(v) && v > 0) kustom[AWALAN_KAPASITAS_AWAL + id] = v;
  return {
    id: p.id, nama: p.nama, templatId: u.templatId, aksiId: u.aksiId, besaran: u.besaran, biayaMiliar: p.biayaRpMiliar, statusBiaya: u.statusBiaya,
    tahunMulai: p.mulai, durasiTahun: p.tahunBangun, lon: p.lon, lat: p.lat, parameterKustom: Object.keys(kustom).length ? kustom : undefined,
    ...(u.templatKustom ? { templatKustom: u.templatKustom } : {}),
  };
}

/** Kapasitas awal setempat yang tersimpan pada `parameterKustom` sebuah proyek umum (id tahap → satuan layanan/tahun); undefined bila tidak ada. */
export function kapasitasAwalDariKustom(k: Record<string, number> | undefined): Record<string, number> | undefined {
  if (!k) return undefined;
  const hasil: Record<string, number> = {};
  for (const [kunci, v] of Object.entries(k)) if (kunci.startsWith(AWALAN_KAPASITAS_AWAL) && Number.isFinite(v) && v > 0) hasil[kunci.slice(AWALAN_KAPASITAS_AWAL.length)] = v;
  return Object.keys(hasil).length ? hasil : undefined;
}

/** ProyekUmum → Project logistik siap dipasang pada Scenario (id, nama, lokasi, biaya, tahun dan durasi dipertahankan). */
export function keProject(u: ProyekUmum): Project {
  const awal = kapasitasAwalDariKustom(u.parameterKustom);
  return {
    id: u.id, nama: u.nama, jenis: "logistik", family: "transportasi", lon: u.lon, lat: u.lat, kapasitas: 0, mulai: u.tahunMulai, tahunBangun: u.durasiTahun, biayaRpMiliar: u.biayaMiliar,
    umum: { templatId: u.templatId, aksiId: u.aksiId, besaran: u.besaran, statusBiaya: u.statusBiaya, lon2: u.parameterKustom?.lon2, lat2: u.parameterKustom?.lat2, ...(awal ? { kapasitasAwalSetempat: awal } : {}), ...(u.templatKustom ? { templatKustom: u.templatKustom } : {}) },
  };
}
