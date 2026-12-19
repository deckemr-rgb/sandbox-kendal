// Membangun web/app/atlas/simulasi/permainan/mesin/data-penduduk-bps.ts dari paket statistik lokal (hanya baca, tanpa internet).
// Isi: laju pertumbuhan penduduk per kecamatan 2024→2025 (BPS, Proyeksi Penduduk Interim 2020–2025 dalam KDA 2026) dan proyeksi penduduk
// kabupaten 2020–2035 (BPS SP2020), dua-duanya dari rekaman paket `statistik-ecf8536551f68fd5`. Setiap angka membawa petunjuk lokasi (halaman/tabel) rekamannya.
// Jalankan dari akar repo:  node scripts/bangun-data-penduduk-bps.ts [--paket <folder>] [--keluar <berkas>]   (dua kali jalan = byte identik)
// Tidak ada angka yang diketik tangan: berkas keluaran adalah hasil penyaringan murni atas rekaman; uji (dinamika.test.ts) membandingkannya dengan rekaman bila paket ada.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const akar = resolve(fileURLToPath(new URL("..", import.meta.url)));
function argumen(nama: string, bawaan: string): string {
  const i = process.argv.indexOf(nama);
  return i >= 0 && process.argv[i + 1] ? resolve(process.argv[i + 1]) : bawaan;
}
const paket = argumen("--paket", join(akar, "data-kendal/standar/statistik/statistik-ecf8536551f68fd5"));
const keluar = argumen("--keluar", join(akar, "web/app/atlas/simulasi/permainan/mesin/data-penduduk-bps.ts"));

interface Rekaman { kind: string; locator: string; values: Record<string, unknown> }
const berkasRekaman = join(paket, "rekaman.jsonl"), berkasMeta = join(paket, "meta.json");
if (!existsSync(berkasRekaman) || !existsSync(berkasMeta)) {
  console.error(`GAGAL: paket statistik tidak ada: ${paket}\nTidak ada data yang dikarang; berkas keluaran tidak diubah.`);
  process.exit(2);
}
const byteRekaman = readFileSync(berkasRekaman);
const meta = JSON.parse(readFileSync(berkasMeta, "utf8")) as { id: string; sha256: string; jumlah_rekaman: number };
const rekaman = byteRekaman.toString("utf8").split("\n").filter(Boolean).map(l => JSON.parse(l) as Rekaman);
if (rekaman.length !== meta.jumlah_rekaman) { console.error(`GAGAL: jumlah rekaman ${rekaman.length} ≠ meta ${meta.jumlah_rekaman}`); process.exit(2); }

const num = (v: unknown, nama: string): number => { if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`nilai bukan angka: ${nama}`); return v; };
const str = (v: unknown, nama: string): string => { if (typeof v !== "string" || !v) throw new Error(`nilai bukan teks: ${nama}`); return v; };

const kecamatan = rekaman.filter(r => r.kind === "penduduk_kecamatan").map(r => ({
  id: str(r.values.wilayah_id, "wilayah_id"), nama: str(r.values.nama_kecamatan, "nama_kecamatan"), tahun: num(r.values.tahun, "tahun"),
  jiwa: num(r.values.nilai, "nilai"), lajuPersen: num(r.values.laju_persen_2024_2025, "laju_persen_2024_2025"), lokasi: r.locator,
})).sort((a, b) => a.id.localeCompare(b.id));
const proyeksi = rekaman.filter(r => r.kind === "proyeksi_penduduk_kabupaten").map(r => ({
  tahun: num(r.values.tahun, "tahun"), jiwa: num(r.values.nilai, "nilai"), label: str(r.values.label_sumber, "label_sumber"), lokasi: r.locator,
})).sort((a, b) => a.tahun - b.tahun);
if (kecamatan.length !== 20 || kecamatan.some(k => k.tahun !== 2025)) throw new Error("harus 20 kecamatan bertahun 2025");
if (proyeksi.length < 12 || proyeksi.some((p, i) => i > 0 && p.tahun !== proyeksi[i - 1].tahun + 1)) throw new Error("proyeksi kabupaten harus deret tahun berurutan");

const sha = createHash("sha256").update(byteRekaman).digest("hex");
const rel = relative(akar, paket).replace(/\\/g, "/");
const teks = `// BERKAS DIHASILKAN oleh scripts/bangun-data-penduduk-bps.ts. JANGAN disunting tangan: jalankan ulang skrip itu bila paket sumber berubah.
// Sumber: paket statistik lokal ${rel} (id ${meta.id}; sha256 paket menurut meta.json ${meta.sha256}; sha256 berkas rekaman.jsonl ${sha}).
// Folder data-kendal/ tidak ikut repositori, jadi angka di bawah ditanam di sini; dinamika.test.ts membandingkannya dengan rekaman bila paket tersedia.
// Status: laju kecamatan = angka resmi BPS (proyeksi interim), dipakai sebagai "diestimasi" karena diteruskan ke depan; proyeksi kabupaten berlabel "Resmi" di sumbernya.

export const SUMBER_PENDUDUK_BPS = {
  paket: ${JSON.stringify(rel)}, idPaket: ${JSON.stringify(meta.id)}, sha256Paket: ${JSON.stringify(meta.sha256)}, sha256Rekaman: ${JSON.stringify(sha)},
  laju: "BPS, Proyeksi Penduduk Interim 2020–2025 dalam Kabupaten Kendal Dalam Angka 2026, PDF 107, tabel 3.1.1 (laju 2024–2025 per kecamatan)",
  proyeksi: "BPS, Proyeksi Penduduk SP2020 Kabupaten Kendal 2020–2035, PDF 294–295, tabel 4.25.1.3 (label sumber: Resmi)",
} as const;

/** Penduduk kecamatan 2025 (jiwa) dan laju pertumbuhan 2024→2025 (persen per tahun), urut id kecamatan. */
export const LAJU_KECAMATAN_BPS: ReadonlyArray<{ id: string; nama: string; jiwa2025: number; lajuPersen2024_2025: number; lokasi: string }> = [
${kecamatan.map(k => `  { id: ${JSON.stringify(k.id)}, nama: ${JSON.stringify(k.nama)}, jiwa2025: ${k.jiwa}, lajuPersen2024_2025: ${k.lajuPersen}, lokasi: ${JSON.stringify(k.lokasi)} },`).join("\n")}
];

/** Proyeksi penduduk Kabupaten Kendal (jiwa), urut tahun. */
export const PROYEKSI_KABUPATEN_BPS: ReadonlyArray<{ tahun: number; jiwa: number; lokasi: string }> = [
${proyeksi.map(p => `  { tahun: ${p.tahun}, jiwa: ${p.jiwa}, lokasi: ${JSON.stringify(p.lokasi)} },`).join("\n")}
];
`;
writeFileSync(keluar, teks);
console.log(`Ditulis: ${relative(akar, keluar)} (${kecamatan.length} kecamatan, proyeksi ${proyeksi[0].tahun}–${proyeksi[proyeksi.length - 1].tahun}; sha256 rekaman ${sha.slice(0, 12)}…)`);
