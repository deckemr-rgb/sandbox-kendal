// Fixture mini deterministik untuk uji dan pengembangan modul ML: ±40 zona, 60 fasilitas, 6 kecamatan, bukan data Kendal.
// Sebagian fasilitas tanpa kapasitas/jam (agar jalur nilai bawaan ikut teruji); satu keluarga hanya punya satu fasilitas, satu keluarga kosong.
import type { Family } from "../jenis.ts";
import { FAMILY_PARAMS } from "../parameter.ts";
import { normalisasiDunia, type DuniaBerkas, type FasilitasBerkas } from "../dunia.ts";
import type { World, Zone } from "../jenis.ts";
import { buatAcak } from "./acak.ts";

/** Jumlah fasilitas per keluarga pada fixture (jumlah 60). utilitas = 0, transportasi = 1. */
export const JUMLAH_FIXTURE: Partial<Record<Family, number>> = {
  pendidikan: 22, kesehatan: 12, pasar_rakyat: 5, pemerintahan: 5, pelayanan_sosial: 3, budaya: 3,
  olahraga: 4, keselamatan: 2, kebencanaan: 2, transportasi: 1, rth: 1,
};

/** Tata letak kecamatan fixture: "garis" = potongan baris berurutan (bawaan; kecamatan hampir segaris), "ubin" = ubin dua dimensi (≥ 6 kecamatan: dua baris ubin), untuk uji partisi spasial yang butuh susunan 2D. */
export type TataLetakFixture = "garis" | "ubin";

export function buatDuniaBerkas(benih = 7, opsi: { kolom?: number; baris?: number; nKecamatan?: number; tataLetak?: TataLetakFixture } = {}): DuniaBerkas {
  const rng = buatAcak(benih, "fixture");
  const kolom = opsi.kolom ?? 8, baris = opsi.baris ?? 5, nKec = opsi.nKecamatan ?? 6;
  const ubinY = nKec >= 6 ? 2 : 1, ubinX = Math.ceil(nKec / ubinY);
  const zones: Zone[] = [];
  for (let b = 0; b < baris; b++) {
    for (let k = 0; k < kolom; k++) {
      const i = b * kolom + k;
      const kec = opsi.tataLetak === "ubin"
        ? Math.min(nKec - 1, Math.floor((b * ubinY) / baris) * ubinX + Math.floor((k * ubinX) / kolom))
        : Math.min(nKec - 1, Math.floor((i * nKec) / (kolom * baris)));
      zones.push({
        id: `Z${String(i + 1).padStart(2, "0")}`, nama: `Desa ${i + 1}`, kecamatanId: `K${kec + 1}`, kecamatan: `Kecamatan ${kec + 1}`,
        lon: 110.05 + k * 0.05 + rng.seragam(-0.008, 0.008), lat: -7.05 + b * 0.04 + rng.seragam(-0.006, 0.006),
        penduduk: Math.round(rng.lognormal(Math.log(3500), 0.5)), statusPenduduk: "diestimasi",
      });
    }
  }
  const facilities: FasilitasBerkas[] = [];
  let n = 0;
  for (const [fam, jumlah] of Object.entries(JUMLAH_FIXTURE) as Array<[Family, number]>) {
    for (let i = 0; i < jumlah; i++) {
      const z = zones[rng.bulat(zones.length)];
      n++;
      const kapasitasTahu = rng.berikut() < 0.5;
      facilities.push({
        id: `F${String(n).padStart(3, "0")}`, nama: `${fam} ${i + 1}`, family: fam,
        lon: z.lon + rng.seragam(-0.012, 0.012), lat: z.lat + rng.seragam(-0.01, 0.01), zoneId: z.id,
        kapasitas: kapasitasTahu ? Math.round(FAMILY_PARAMS[fam].kapasitasBawaan * rng.lognormal(0, 0.35) * 100) / 100 : null,
        statusKapasitas: kapasitasTahu ? "diestimasi" : "asumsi",
        jam: rng.berikut() < 0.6 ? [6 + rng.bulat(3), 14 + rng.bulat(6)] : null,
      });
    }
  }
  return { versi: "fixture-ml-1", tahunDasar: 2026, zones, facilities, catatan: ["Fixture uji ML, bukan data Kendal."] };
}

export function buatDuniaFixture(benih = 7, opsi: { kolom?: number; baris?: number; nKecamatan?: number; tataLetak?: TataLetakFixture } = {}): World {
  return normalisasiDunia(buatDuniaBerkas(benih, opsi));
}
