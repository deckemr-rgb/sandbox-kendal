// Sampel tetap untuk mengukur galat kuantisasi lapisan kesediaan F6 (K = LAPISAN_KESEDIAAN) terhadap acuan K yang lebih halus.
//
// Dipakai dua pihak dengan sampel yang sama persis:
//  - panel.test.ts: menghitung ulang K produksi dengan penyelesai produksi (mesin/aliran.ts) dan mensyaratkan galatnya, terhadap acuan tersimpan
//    (acuan-kuantisasi.ts), sama dengan angka yang diketik pada teks rumus F6 (GALAT_KUANTISASI di rumus-teks.ts), sehingga angka itu tidak dapat basi diam-diam;
//  - berkas ini sendiri bila dijalankan, untuk menghasilkan ulang acuan K = 64 dan K = 16:
//        node web/app/atlas/simulasi/permainan/sampel-kuantisasi.ts > web/app/atlas/simulasi/permainan/acuan-kuantisasi.ts
//    Kode mesin tidak diubah: penyelesai K lain adalah SALINAN sementara mesin/aliran.ts (berkas tanpa impor) yang hanya konstanta lapisannya diganti.
//
// Protokol ukur (sama dengan pengukuran agen mesin E2): benih 12345; Φ keadaan dasar 12 keluarga × 3 tahun (2026, 2032, 2040); ΔΦ 30 rumah sakit kecil acak
// (kesehatan 2032, +10..59 tempat tidur); ΔΦ 20 koridor jalan acak (ruas baru / peningkatan) pada kesehatan dan pendidikan 2032. Galat relatif terhadap acuan
// hanya dihitung bila |ΔΦ acuan| > 1 warga (ΔΦ yang praktis nol tak bermakna sebagai pembagi).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bobotAdjacency, LAPISAN_KESEDIAAN, type Adjacency, type MasukanKeluarga } from "./mesin/akses.ts";
import { normalisasiDunia } from "./mesin/dunia.ts";
import { FAMILIES, type Family, type Project, type World } from "./mesin/jenis.ts";
import { buatProyekLogistik } from "./mesin/logistik.ts";
import { buatKonteks, rakitKeluarga } from "./mesin/simulasi.ts";

/** Masukan penyelesai aliran untuk satu keluarga layanan pada satu tahun. */
export interface InstansAliran { permintaan: number[]; kap: number[]; adj: Adjacency[]; bobot: number[][] }
export type PenyelesaiAliran = (permintaan: number[], kap: number[], adj: Adjacency[], bobot: number[][]) => { total: number };
/** Sebuah proyek dan keadaan dasarnya (keluarga dan tahun sama): ΔΦ = Φ(proyek) − Φ(dasar). */
export interface KasusSelisih { proyek: InstansAliran; dasar: InstansAliran }
export interface SampelKuantisasi { dasar: InstansAliran[]; kapasitas: KasusSelisih[]; jalan: KasusSelisih[] }
/** Nilai ukur satu K: Φ keadaan dasar, ΔΦ proyek kapasitas, ΔΦ proyek jalan (urutan tetap menurut sampel). */
export interface UkuranKuantisasi { dasar: number[]; kapasitas: number[]; jalan: number[] }
/** Galat dalam persen terhadap acuan. `median` adalah median atas (indeks n >> 1), seperti pengukuran asal. */
export interface RingkasGalat {
  dasar: { rata: number; maks: number; n: number };
  kapasitas: { median: number; rata: number; maks: number; n: number };
  jalan: { median: number; rata: number; maks: number; n: number };
}

const instans = (m: MasukanKeluarga): InstansAliran => ({
  permintaan: m.permintaan, kap: m.fasilitas.map(f => f.kapasitas / m.p.targetPerOrang), adj: m.adj, bobot: bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min),
});

/** Bangun sampel dari dunia Kendal (deterministik: benih tetap, urutan pengundian tidak boleh diubah). */
export function bangunSampel(dunia: World): SampelKuantisasi {
  const ctx = buatKonteks(dunia);
  const masukan = (proyek: Project[], f: Family, tahun: number) => instans(rakitKeluarga(ctx, proyek, f, tahun, "motor").masukan);
  const dasar: InstansAliran[] = [];
  for (const f of FAMILIES) for (const tahun of [2026, 2032, 2040]) dasar.push(masukan([], f, tahun));
  let a = 12345 >>> 0;
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const dasarKesehatan = masukan([], "kesehatan", 2032), dasarPendidikan = masukan([], "pendidikan", 2032);
  const kapasitas: KasusSelisih[] = [];
  for (let i = 0; i < 30; i++) {
    const z = dunia.zones[Math.floor(rnd() * dunia.zones.length)];
    const p = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 10 + Math.floor(rnd() * 50), lon: z.lon, lat: z.lat, id: `rs-${i}` });
    kapasitas.push({ proyek: masukan([p], "kesehatan", 2032), dasar: dasarKesehatan });
  }
  const jalan: KasusSelisih[] = [];
  for (let i = 0; i < 20; i++) {
    const z0 = dunia.zones[Math.floor(rnd() * dunia.zones.length)], z1 = dunia.zones[Math.floor(rnd() * dunia.zones.length)];
    if (z0.id === z1.id) continue;
    const p = buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: i % 2 ? "ruas_baru" : "peningkatan_jalan", mulai: 2027, besaran: 3 + rnd() * 10, lon: z0.lon, lat: z0.lat, lon2: z1.lon, lat2: z1.lat, id: `jl-${i}`, tahunBangun: 1 });
    jalan.push({ proyek: masukan([p], "kesehatan", 2032), dasar: dasarKesehatan }, { proyek: masukan([p], "pendidikan", 2032), dasar: dasarPendidikan });
  }
  return { dasar, kapasitas, jalan };
}

/** Jalankan sampel dengan satu penyelesai (K produksi: alirkanKebutuhan dari mesin/aliran.ts). */
export function ukurSampel(s: SampelKuantisasi, selesaikan: PenyelesaiAliran): UkuranKuantisasi {
  const phi = (i: InstansAliran) => selesaikan(i.permintaan, i.kap, i.adj, i.bobot).total;
  const selisih = (k: KasusSelisih) => phi(k.proyek) - phi(k.dasar);
  return { dasar: s.dasar.map(phi), kapasitas: s.kapasitas.map(selisih), jalan: s.jalan.map(selisih) };
}

const rata = (v: number[]) => v.reduce((p, q) => p + q, 0) / v.length;
const medianAtas = (v: number[]) => [...v].sort((p, q) => p - q)[v.length >> 1];
/** Galat relatif (persen) `ukur` terhadap `acuan`: Φ dasar langsung; ΔΦ hanya pada kasus |ΔΦ acuan| > 1. */
export function galatTerhadapAcuan(ukur: UkuranKuantisasi, acuan: UkuranKuantisasi): RingkasGalat {
  const dasar = ukur.dasar.map((v, i) => 100 * Math.abs(v - acuan.dasar[i]) / acuan.dasar[i]);
  const selisih = (u: number[], r: number[]) => u.flatMap((v, i) => (Math.abs(r[i]) > 1 ? [100 * Math.abs(v - r[i]) / Math.abs(r[i])] : []));
  const kap = selisih(ukur.kapasitas, acuan.kapasitas), jln = selisih(ukur.jalan, acuan.jalan);
  return {
    dasar: { rata: rata(dasar), maks: Math.max(...dasar), n: dasar.length },
    kapasitas: { median: medianAtas(kap), rata: rata(kap), maks: Math.max(...kap), n: kap.length },
    jalan: { median: medianAtas(jln), rata: rata(jln), maks: Math.max(...jln), n: jln.length },
  };
}

/** Penyelesai dengan K lain: salinan sementara mesin/aliran.ts (tanpa impor) yang hanya konstanta LAPISAN_KESEDIAAN-nya diganti. Hanya untuk pengukuran ulang. */
export async function penyelesaiUntukK(K: number): Promise<PenyelesaiAliran> {
  const sumber = readFileSync(new URL("./mesin/aliran.ts", import.meta.url), "utf8");
  const pola = /export const LAPISAN_KESEDIAAN = \d+;/;
  if (!pola.test(sumber) || /^import\s/m.test(sumber)) throw new Error("mesin/aliran.ts berubah bentuk: salinan sementara untuk K lain tidak dapat dibuat otomatis");
  const dir = mkdtempSync(join(tmpdir(), "kuantisasi-"));
  try {
    const berkas = join(dir, `aliran_k${K}.ts`);
    writeFileSync(berkas, sumber.replace(pola, `export const LAPISAN_KESEDIAAN = ${K};`));
    const modul = await import(pathToFileURL(berkas).href) as { alirkanKebutuhan: PenyelesaiAliran };
    return modul.alirkanKebutuhan;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const larik = (v: number[]) => `[${v.map(x => String(x)).join(", ")}]`;
const objekUkuran = (u: UkuranKuantisasi) => `{ dasar: ${larik(u.dasar)},\n    kapasitas: ${larik(u.kapasitas)},\n    jalan: ${larik(u.jalan)} }`;

/** Tulis modul acuan-kuantisasi.ts ke keluaran standar (nilai K = 4 produksi ikut disimpan sebagai sidik jari sampel). */
async function cetakAcuan(): Promise<void> {
  const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
  const sampel = bangunSampel(dunia);
  const hasil: Record<number, UkuranKuantisasi> = {};
  for (const K of [LAPISAN_KESEDIAAN, 16, 64]) hasil[K] = ukurSampel(sampel, await penyelesaiUntukK(K));
  const g4 = galatTerhadapAcuan(hasil[LAPISAN_KESEDIAAN], hasil[64]), g16 = galatTerhadapAcuan(hasil[16], hasil[64]);
  const f = (v: number) => v.toFixed(2).replace(".", ",");
  console.log(`// DIHASILKAN oleh sampel-kuantisasi.ts (node sampel-kuantisasi.ts > acuan-kuantisasi.ts); jangan disunting tangan.
// Nilai Φ dan ΔΦ (warga) pada sampel tetap, menurut penyelesai aliran dengan K lapisan kesediaan. K = ${LAPISAN_KESEDIAAN} adalah penyelesai produksi saat pengukuran
// (sidik jari: uji panel gagal bila dunia, parameter, atau penyelesai produksi berubah sehingga sampel tak lagi sama); K = 16 dan K = 64 adalah acuan.
// Galat K = ${LAPISAN_KESEDIAAN} terhadap K = 64 (persen): Φ dasar rata-rata ${f(g4.dasar.rata)}, maks ${f(g4.dasar.maks)} (n = ${g4.dasar.n}); ΔΦ kapasitas median ${f(g4.kapasitas.median)}, rata-rata ${f(g4.kapasitas.rata)}, maks ${f(g4.kapasitas.maks)} (n = ${g4.kapasitas.n}); ΔΦ jalan median ${f(g4.jalan.median)} (n = ${g4.jalan.n}).
// Galat K = 16 terhadap K = 64 (persen): ΔΦ jalan median ${f(g16.jalan.median)}.
import type { UkuranKuantisasi } from "./sampel-kuantisasi.ts";

export const ACUAN_KUANTISASI: Record<number, UkuranKuantisasi> = {
  ${LAPISAN_KESEDIAAN}: ${objekUkuran(hasil[LAPISAN_KESEDIAAN])},
  16: ${objekUkuran(hasil[16])},
  64: ${objekUkuran(hasil[64])},
};`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  cetakAcuan().catch(e => { console.error(e); process.exitCode = 1; });
}
