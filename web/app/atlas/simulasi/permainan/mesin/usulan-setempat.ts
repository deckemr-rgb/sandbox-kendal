// F20b: keadaan SETEMPAT untuk pengusul proyek layanan (rumah sakit, pasar, air bersih): kapasitas awal dari fasilitas dunia, kesenjangan dan penyebab dominan dari diagnosis aliran (F8),
// serta kebutuhan kapasitas yang DIUKUR dengan mesin akses (probe: kapasitas tak terbatas di titik itu, lalu probe kecil untuk utilisasi bersih). Semua angka berasal dari mesin akses yang sama dengan pemasangan proyek.
import type { InfoSetempat, TemplatProyek } from "./dampak-tipe.ts";
import type { Family, Project, Scenario, Zone } from "./jenis.ts";
import { type Konteks, keluargaTahun } from "./simulasi.ts";
import { RADIUS_TAPAK_KM, fasilitasTempel } from "./layanan-akses.ts";

export type PenyediaSetempat = (t: TemplatProyek, zona: Zone) => InfoSetempat | null;

/** Kapasitas awal tiap tahap templat bila tahap nominal = kapasitas fasilitas dunia ÷ faktor; tahap lain mengikuti rasio templat (asumsi: rantai seimbang seperti templat). */
export function kapasitasAwalDariFasilitas(t: TemplatProyek, kapasitasFasilitasKeluarga: number, faktor: number): Record<string, number> {
  const nominalId = t.tahapNominal ?? t.tahap[0].id;
  const nom = t.tahap.find(h => h.id === nominalId) ?? t.tahap[0];
  const awalNominal = kapasitasFasilitasKeluarga / faktor;
  const hasil: Record<string, number> = {};
  for (const h of t.tahap) hasil[h.id] = awalNominal * (h.kapasitasAwal.rentang.dasar / nom.kapasitasAwal.rentang.dasar);
  return hasil;
}

const proksi = (family: Family, fasilitasId: string | null, lon: number, lat: number, kapasitas: number, tahun: number): Project =>
  ({ id: "probe-setempat", nama: "probe", family, jenis: fasilitasId ? "kapasitas" : "bangun", fasilitasId: fasilitasId ?? undefined, lon, lat, kapasitas, mulai: tahun - 3, tahunBangun: 1, biayaRpMiliar: 0 });

/**
 * Penyedia info setempat untuk satu skenario dan tahun diagnosis. Memo per (keluarga, desa); deterministik. Null untuk templat tanpa keluarga akses (ruas, simpul, kawasan)
 * atau desa tanpa kebutuhan yang dapat diukur (ΔΦ maksimum < 1 warga atau probe kecil tak menambah warga).
 */
export function penyediaSetempat(ctx: Konteks, scn: Pick<Scenario, "proyek" | "moda">, tahun: number): PenyediaSetempat {
  const memo = new Map<string, InfoSetempat | null>();
  const diag = new Map<Family, ReturnType<typeof keluargaTahun>>();
  const dasarKeluarga = (f: Family) => { let d = diag.get(f); if (!d) { d = keluargaTahun(ctx, scn.proyek, f, tahun, scn.moda); diag.set(f, d); } return d; };
  const indeksZona = new Map(ctx.world.zones.map((z, i) => [z.id, i]));
  return (t, zona) => {
    if (!t.keluargaAkses) return null;
    const fam = t.keluargaAkses as Family, kunci = `${fam}|${zona.id}|${t.id}`;
    if (memo.has(kunci)) return memo.get(kunci) ?? null;
    const hitung = (): InfoSetempat | null => {
      const dasar = dasarKeluarga(fam), i = indeksZona.get(zona.id);
      if (i === undefined) return null;
      const zr = dasar.zones[i], dek = zr.penyebab?.dekomposisi;
      const permintaan = zr.permintaan, terlayani = zr.terlayani ?? 0, belum = Math.max(0, permintaan - terlayani);
      if (!(belum > 0)) return null;
      const hk = dek?.hilangKesediaan ?? 0, hp = dek?.hilangKapasitas ?? 0, hf = dek?.hilangFasilitas ?? 0;
      const dominan: InfoSetempat["penyebabDominan"] = hk + hp + hf <= 0 ? "tidak_ada" : hf >= hk && hf >= hp ? "fasilitas" : hk >= hp ? "kesediaan" : "kapasitas";
      // F22: kapasitas menempel hanya pada fasilitas yang satu tapak (≤ RADIUS_TAPAK_KM); fasilitas lebih jauh (≤ 5 km) hanya konteks dan tidak menjadi dasar kapasitas awal
      const tempel = fasilitasTempel(ctx, fam, zona.lon, zona.lat, RADIUS_TAPAK_KM);
      const terdekat = tempel ?? fasilitasTempel(ctx, fam, zona.lon, zona.lat);
      const fas = tempel ? ctx.world.facilities.find(f => f.id === tempel.id) : undefined;
      const faktor = t.faktorKapasitasKeluarga?.rentang.dasar ?? 1;
      const tau = ctx.params[fam].targetPerOrang;
      const awal = fas ? kapasitasAwalDariFasilitas(t, fas.kapasitas, faktor) : undefined;
      // probe 1: kapasitas tak terbatas ⇒ ΔΦ maksimum di titik ini; probe 2: ΔC kecil ⇒ utilisasi bersih
      const tinggi = Math.max(1, dasar.permintaanTotal) * tau * 5;
      const phi = (kap: number) => keluargaTahun(ctx, [...scn.proyek, proksi(fam, fas?.id ?? null, zona.lon, zona.lat, kap, tahun)], fam, tahun, scn.moda, { penyebab: false }).terlayaniTotal - dasar.terlayaniTotal;
      const maks = phi(tinggi);
      if (!(maks >= 1)) return null;
      const d1 = tau * maks * 0.25, dPhi1 = phi(d1);
      const util = dPhi1 > 1e-9 ? Math.min(1, (dPhi1 * tau) / d1) : null;
      const butuh = dPhi1 > 1e-9 ? (d1 * maks) / dPhi1 : null;
      return {
        keluarga: fam, zoneId: zona.id, desa: zona.nama, tahun, gapPp: zr.gapPp, permintaan, terlayani, belumTerlayani: belum, hilangKesediaan: hk, hilangKapasitas: hp, hilangFasilitas: hf, penyebabDominan: dominan,
        fasilitasId: fas?.id ?? null, jarakFasilitasKm: tempel?.jarakKm ?? null, fasilitasTerdekatId: terdekat?.id ?? null, jarakTerdekatKm: terdekat?.jarakKm ?? null, kapasitasFasilitasKeluarga: fas?.kapasitas ?? null, statusKapasitasFasilitas: fas?.statusKapasitas ?? null,
        faktorKapasitasKeluarga: faktor, kapasitasAwalSetempat: awal, deltaPhiMaks: maks, kapasitasKeluargaDibutuhkan: butuh, utilisasiProbe: util,
      };
    };
    const hasil = hitung();
    memo.set(kunci, hasil);
    return hasil;
  };
}

/** Peta kesenjangan (pp) per keluarga per desa dari diagnosis mesin akses pada `tahun`; untuk `gapPp` pengusul. */
export function petaKesenjangan(ctx: Konteks, scn: Pick<Scenario, "proyek" | "moda">, tahun: number, keluarga: Family[]): Record<string, Record<string, number | null>> {
  const hasil: Record<string, Record<string, number | null>> = {};
  for (const f of keluarga) {
    const y = keluargaTahun(ctx, scn.proyek, f, tahun, scn.moda);
    hasil[f] = Object.fromEntries(y.zones.map(z => [z.zoneId, z.gapPp]));
  }
  return hasil;
}
