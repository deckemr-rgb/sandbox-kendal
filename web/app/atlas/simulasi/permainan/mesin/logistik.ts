// API tunggal untuk UI: proyek logistik/umum (templat) sebagai jenis proyek "logistik" pada Scenario yang ada. Murni.
// Fase 2: integrasi ke jenis.ts/simulasi.ts (anggaran tahunan F13, cekProyek, undo/redo mengikuti Scenario.proyek).
// Pengaruh pada akses Φ (F21/F22) dipasang OTOMATIS oleh simulasi.ts menurut templat: layanan_area/utilitas terikat keluarga akses (rumah sakit, pasar, air bersih) mengubah kapasitas keluarga,
// ruas jaringan (jalan, jembatan) mengubah waktu tempuh; pelabuhan, bandara, terminal tidak. `proyekAksesEkuivalen` tetap ada untuk pembanding/uji tetapi JANGAN dipasang bersama proyek aslinya (hitung ganda).
import type { HasilSistem, ProyekUmum, SkenarioPermintaan, TemplatProyek, UsulanProyek, OpsiUsulan } from "./dampak-tipe.ts";
import type { Family, Project, Scenario } from "./jenis.ts";
import type { Konteks } from "./simulasi.ts";
import { hasilSistem, masukanDariDunia, masukanProyek } from "./hasil-sistem.ts";
import { adalahLogistik, keProject, keProyekUmum } from "./konversi.ts";
import { biayaBawaan, kelompokkanSistem, operasiMulai, simulasiSistem, ambilSkenario, belanjaTahunan } from "./proyek-umum.ts";
import { cariTemplat, daftarTemplat, templatDariUmum } from "./templat-proyek.ts";
import { usulkanProyek, usulanKeProyek } from "./usulan.ts";
import { penyediaSetempat, petaKesenjangan } from "./usulan-setempat.ts";
import { RADIUS_TAPAK_KM } from "./layanan-akses.ts";
import { haversineKm } from "./rumus.ts";

export { daftarTemplat, cariTemplat };

export { adalahLogistik, keProyekUmum, keProject };

/**
 * Proyek logistik baru dengan nilai bawaan templat (besaran, durasi, biaya = besaran × biaya per satuan dasar, lokasi bawaan templat bila ada).
 * Templat yang bukan objek katalog bawaan (templat kustom dari `templatTambahan`) DISALIN ke proyek (`umum.templatKustom`) sehingga proyek swa-lengkap: dapat dipasang,
 * disimpan sebagai JSON, dan dimuat ulang tanpa daftar templat sesi. Kesahan templat kustom TIDAK diperiksa di sini: `cekProyek` menolak proyek bertemplat tak sah dengan alasan jelas.
 */
export function buatProyekLogistik(o: { templatId: string; aksiId: string; mulai: number; id?: string; nama?: string; besaran?: number; lon?: number; lat?: number; tahunBangun?: number; biayaRpMiliar?: number; lon2?: number; lat2?: number }, templatTambahan: TemplatProyek[] = []): Project {
  const t = cariTemplat(o.templatId, templatTambahan);
  const a = t?.aksi.find(x => x.id === o.aksiId);
  if (!t || !a) throw new Error(`templat/aksi tidak dikenal: ${o.templatId}/${o.aksiId}`);
  const kustom = t !== cariTemplat(t.id) ? t : undefined;
  const besaran = o.besaran ?? a.besaranBawaan;
  const b = biayaBawaan(t, a.id, besaran);
  return keProject({
    id: o.id ?? `logistik-${t.id}-${a.id}-${o.mulai}`, nama: o.nama ?? a.label, templatId: t.id, aksiId: a.id, besaran, biayaMiliar: o.biayaRpMiliar ?? b.miliar, statusBiaya: o.biayaRpMiliar === undefined ? b.status : "diestimasi",
    tahunMulai: o.mulai, durasiTahun: o.tahunBangun ?? a.durasiBawaanTahun, lon: o.lon ?? t.lokasiBawaan?.lon ?? 110.2, lat: o.lat ?? t.lokasiBawaan?.lat ?? -7.0,
    parameterKustom: o.lon2 !== undefined && o.lat2 !== undefined ? { lon2: o.lon2, lat2: o.lat2 } : undefined,
    ...(kustom ? { templatKustom: kustom } : {}),
  });
}

export interface SistemLogistik { kunci: string; templatId: string; templatLabel: string; proyekIds: string[]; hasil: HasilSistem }
export interface HasilLogistikScenario {
  /** satu entri per sistem (templat + lokasi berdekatan ≤ 10 km); kosong bila skenario tidak memuat proyek logistik */
  sistem: SistemLogistik[];
  /** belanja konstruksi + operasi tahunan seluruh proyek logistik (Rp miliar), indeks = tahun − tahunAwal; sama dengan kontribusi pada anggaran F13 */
  biayaTahunanMiliar: number[];
  tahun: number[];
  skenario: SkenarioPermintaan;
  catatan: string[];
}

/**
 * API tunggal UI: untuk semua proyek logistik pada skenario, hasil per sistem = {kondisiDengan, kondisiTanpa, dampak (dengan/tanpa/selisih + persentil), keputusan,
 * zonaPengaruh, tornado, monteCarlo}. Proyek dikelompokkan menjadi sistem (templat sama, lokasi ≤ 10 km). Deterministik; MC berbenih tetap.
 * `scn.horizon` = horizon TAMPILAN (deret dan dampak turunan); rasio manfaat-biaya dan keputusan dinilai selama umur ekonomis aset, atau `opsi.horizonEkonomi` (tahun sejak tahun awal) bila ditetapkan.
 */
export function hasilLogistik(ctx: Pick<Konteks, "world"> & Partial<Pick<Konteks, "asumsi">>, scn: Pick<Scenario, "proyek" | "tahunAwal" | "horizon">, skenario: SkenarioPermintaan = "dasar", opsi: { sampel?: number; benih?: number; templatTambahan?: TemplatProyek[]; horizonEkonomi?: number } = {}): HasilLogistikScenario {
  const umum = scn.proyek.map(keProyekUmum).filter((x): x is ProyekUmum => x !== null);
  const sistem: SistemLogistik[] = [];
  const catatan: string[] = ["Simulasi bersyarat asumsi, bukan prediksi; bukan model ML terlatih pada data Kendal."];
  const biaya = new Array<number>(scn.horizon).fill(0);
  for (const g of kelompokkanSistem(umum)) {
    const t = templatDariUmum(g.proyek[0], opsi.templatTambahan);
    if (!t) { catatan.push(`Templat ${g.templatId} tidak dikenal; proyek diabaikan.`); continue; }
    const pusat = g.proyek[0];
    const m = masukanProyek(ctx.world, t, g.proyek, { tahunAwal: scn.tahunAwal, horizon: scn.horizon, skenario }, ctx.asumsi);
    const h = hasilSistem(ctx.world, t, g.proyek, m, { sampel: opsi.sampel, benih: opsi.benih, horizonEkonomi: opsi.horizonEkonomi });
    h.biayaTahunanMiliar.forEach((v, i) => { biaya[i] += v; });
    sistem.push({ kunci: `${t.id}@${pusat.id}`, templatId: t.id, templatLabel: t.label, proyekIds: g.proyek.map(p => p.id), hasil: h });
  }
  return { sistem, biayaTahunanMiliar: biaya, tahun: Array.from({ length: scn.horizon }, (_, i) => scn.tahunAwal + i), skenario, catatan };
}

/** Sama seperti `hasilLogistik` tetapi dari daftar ProyekUmum langsung (tanpa Scenario). */
export function hasilProyekUmum(ctx: Pick<Konteks, "world">, proyek: ProyekUmum[], skenario: SkenarioPermintaan = "dasar", o: { tahunAwal: number; horizon: number; sampel?: number; benih?: number; templatTambahan?: TemplatProyek[]; horizonEkonomi?: number }): HasilLogistikScenario {
  return hasilLogistik(ctx, { proyek: proyek.map(keProject), tahunAwal: o.tahunAwal, horizon: o.horizon }, skenario, o);
}

/**
 * Usulan proyek lintas templat dari skenario saat ini: proyek logistik terpasang mengurangi anggaran tahunan; `gapPp` (opsional) dari diagnosis akses.
 * Hasil berupa UsulanProyek; ubah ke Project lewat `usulanKeProject`.
 */
export function usulkanDariSkenario(ctx: Pick<Konteks, "world"> | Konteks, scn: Pick<Scenario, "proyek" | "tahunAwal" | "horizon" | "anggaranTahunanRpMiliar"> & Partial<Pick<Scenario, "moda">>, opsi: Partial<Omit<OpsiUsulan, "anggaranTahunan">> & { skenario?: SkenarioPermintaan; gapPp?: Parameters<typeof usulkanProyek>[1]["gapPp"]; templatTambahan?: TemplatProyek[]; /** false = abaikan mesin akses meski konteks penuh diberikan */ setempat?: boolean } = {}): UsulanProyek[] {
  const terpasang = scn.proyek.map(keProyekUmum).filter((x): x is ProyekUmum => x !== null);
  const tahun = opsi.tahun ?? scn.tahunAwal + 1;
  let gapPp = opsi.gapPp, setempat: ReturnType<typeof penyediaSetempat> | undefined;
  // Konteks penuh (mesin akses) ⇒ kapasitas awal setempat dari fasilitas dunia, kesenjangan nyata per desa, dan kebutuhan terukur (usulan-setempat.ts); hanya {world} ⇒ perilaku lama (nilai tipikal templat)
  if (opsi.setempat !== false && "idxKeluarga" in ctx) {
    const full = ctx as Konteks, s = { proyek: scn.proyek, moda: scn.moda ?? "motor" as const };
    const tDiag = Math.min(scn.tahunAwal + scn.horizon - 1, Math.max(scn.tahunAwal, tahun + ctx.asumsi.rampTahun));
    const keluarga = [...new Set(daftarTemplat().concat(opsi.templatTambahan ?? []).filter(t => !opsi.templat?.length || opsi.templat.includes(t.id)).map(t => t.keluargaAkses).filter((k): k is NonNullable<typeof k> => !!k))] as Family[];
    gapPp ??= petaKesenjangan(full, s, tDiag, keluarga);
    setempat = penyediaSetempat(full, s, tDiag);
  }
  return usulkanProyek(ctx, { tahunAwal: scn.tahunAwal, horizon: scn.horizon, skenario: opsi.skenario, gapPp, terpasang, templatTambahan: opsi.templatTambahan, setempat },
    { anggaranTahunan: scn.anggaranTahunanRpMiliar, templat: opsi.templat, tahun, n: opsi.n ?? 8, sampelAkhir: opsi.sampelAkhir });
}
export const usulanKeProject = (u: UsulanProyek, nama?: string): Project => keProject(usulanKeProyek(u, nama));

/**
 * Proyek akses Φ yang setara dengan proyek layanan_area terikat keluarga akses (rumah sakit → kesehatan, pasar → pasar_rakyat): menambah kapasitas efektif ΔC (pada tahun
 * rampa penuh) pada fasilitas sekeluarga yang satu tapak dengan lokasi proyek (≤ RADIUS_TAPAK_KM = 0,5 km, asumsi; sama dengan aturan F22), atau membangun fasilitas baru di lokasi proyek bila tak ada
 * (fasilitas yang lebih jauh, mis. 3 km, tidak dilebur). Null bila bukan layanan_area terikat atau ΔC ≤ 0.
 * `kapasitasEfektifFaktor` (min tahap) sudah tercermin pada ΔC. TIDAK dipasang otomatis oleh simulasi.ts; UI memilih memasangnya.
 */
export function proyekAksesEkuivalen(ctx: Pick<Konteks, "world">, p: Project, skenario: SkenarioPermintaan = "dasar", tahunAwal = p.mulai, horizon = 20): Project | null {
  const u = keProyekUmum(p);
  const t = templatDariUmum(u);
  if (!u || !t || t.arketipe !== "layanan_area" || !t.keluargaAkses) return null;
  const m = masukanDariDunia(ctx.world, t, u.lon, u.lat, { tahunAwal, horizon, skenario });
  const dengan = simulasiSistem(t, [u], m, ambilSkenario(skenario)), tanpa = simulasiSistem(t, [], m, ambilSkenario(skenario));
  const i = Math.min(dengan.length - 1, Math.max(0, operasiMulai(u) + t.waktu.rampaTahun - tahunAwal));
  const delta = dengan[i].kapasitasSistem - tanpa[i].kapasitasSistem;
  if (!(delta > 0)) return null;
  const family = t.keluargaAkses as Project["family"];
  let dekat: { id: string; d: number } | null = null;
  for (const f of ctx.world.facilities) if (f.family === family) { const d = haversineKm(u.lon, u.lat, f.lon, f.lat); if (!dekat || d < dekat.d) dekat = { id: f.id, d }; }
  const dasar = { id: `akses-${p.id}`, nama: `${p.nama} (setara akses)`, family, mulai: p.mulai, tahunBangun: p.tahunBangun, biayaRpMiliar: p.biayaRpMiliar, kapasitas: delta } as const;
  return dekat && dekat.d <= RADIUS_TAPAK_KM ? { ...dasar, jenis: "kapasitas", fasilitasId: dekat.id } : { ...dasar, jenis: "bangun", lon: u.lon, lat: u.lat };
}

export { belanjaTahunan };
