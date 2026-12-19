// Dunia mini deterministik untuk uji: kisi 6×6 desa di dua kecamatan, fasilitas kesehatan dan pendidikan. Bukan data Kendal.
import type { Facility, Scenario, World, Zone } from "./jenis.ts";

export function duniaMini(): World {
  const zones: Zone[] = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
    const kec = c < 3 ? "33.24.01" : "33.24.02";
    zones.push({ id: `${kec}.${2001 + r * 3 + (c % 3)}`, nama: `Desa ${r}-${c}`, kecamatanId: kec, kecamatan: c < 3 ? "Barat" : "Timur",
      lon: 110.05 + c * 0.03, lat: -7.05 + r * 0.03, penduduk: 1500 + ((r * 7 + c * 13) % 5) * 400, statusPenduduk: "diestimasi" });
  }
  const f = (id: string, family: Facility["family"], r: number, c: number, kapasitas: number): Facility => ({
    id, nama: id, family, lon: 110.05 + c * 0.03, lat: -7.05 + r * 0.03, zoneId: zones[r * 6 + c].id, kapasitas, statusKapasitas: "asumsi" });
  const facilities: Facility[] = [
    f("kes-1", "kesehatan", 0, 0, 9000), f("kes-2", "kesehatan", 1, 4, 9000), f("kes-3", "kesehatan", 4, 1, 6000), f("kes-4", "kesehatan", 5, 5, 6000),
    f("pen-1", "pendidikan", 0, 1, 900), f("pen-2", "pendidikan", 2, 3, 900), f("pen-3", "pendidikan", 3, 0, 700),
    f("pen-4", "pendidikan", 4, 4, 700), f("pen-5", "pendidikan", 5, 2, 700), f("pen-6", "pendidikan", 1, 5, 700),
  ];
  return { versi: "fixture-mini", tahunDasar: 2026, zones, facilities, catatan: ["Fixture uji, bukan data Kendal."] };
}

export function skenarioKosong(tahunAwal = 2026, horizon = 8, anggaran = 40): Scenario {
  return { proyek: [], anggaranTahunanRpMiliar: anggaran, moda: "motor", tahunAwal, horizon };
}
