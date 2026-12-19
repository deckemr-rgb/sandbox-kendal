// Melatih dan mengevaluasi model pemakaian Ruang simulasi pada DUNIA BENCHMARK SINTETIS, lalu menulis dua artefak deterministik:
//   web/public/data/permainan/model-pemakaian.v1.json  (pohon, batas konformal, rentang fitur, daftar fitur)
//   web/public/data/permainan/kartu-model.v1.json      (kartu model: data, sidik, perbandingan, ablasi, promosi, batas pakai)
// Jalankan dari root repo:  node scripts/latih-model-permainan.ts [--dunia <berkas>] [--keluar <folder>]
// Dua kali jalan pada masukan yang sama menghasilkan byte identik (tanpa cap waktu, tanpa acak tak berbenih).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalisasiDunia, type DuniaBerkas } from "../web/app/atlas/simulasi/permainan/mesin/dunia.ts";
import { latihDanEvaluasi, teksArtefak, teksKartu } from "../web/app/atlas/simulasi/permainan/mesin/ml/latih.ts";

const akar = resolve(fileURLToPath(new URL("..", import.meta.url)));
const mesinDir = join(akar, "web/app/atlas/simulasi/permainan/mesin");
const mlDir = join(mesinDir, "ml");

function argumen(nama: string, bawaan: string): string {
  const i = process.argv.indexOf(nama);
  return i >= 0 && process.argv[i + 1] ? resolve(process.argv[i + 1]) : bawaan;
}

const berkasDunia = argumen("--dunia", join(akar, "web/public/data/permainan/dunia-kendal.v1.json"));
const folderKeluar = argumen("--keluar", join(akar, "web/public/data/permainan"));

const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
/** Hash isi berkas dengan CRLF dinormalkan ke LF supaya sama di Windows dan Linux. */
function hashBerkas(daftar: string[]): string {
  const h = createHash("sha256");
  for (const p of daftar) h.update(basename(p) + "\n" + readFileSync(p, "utf8").replace(/\r\n/g, "\n") + "\n");
  return h.digest("hex");
}

if (!existsSync(berkasDunia)) {
  console.error(`GAGAL: berkas dunia tidak ada: ${berkasDunia}\nBangun dulu lewat scripts/bangun-dunia-permainan.py. Tidak ada data yang dikarang.`);
  process.exit(2);
}

const byteDunia = readFileSync(berkasDunia);
const world = normalisasiDunia(JSON.parse(byteDunia.toString("utf8")) as DuniaBerkas);
// Hanya berkas yang memengaruhi hasil pelatihan (bukan uji, fixture, atau perekat UI seperti prakiraan.ts) masuk sidik versi kode.
const berkasMl = ["acak", "dunia-sintetis", "evaluasi", "fitur", "format", "kesesuaian", "konfigurasi", "konformal", "konstanta", "latih", "lipatan-spasial", "model", "pembanding", "pohon", "promosi"].map(n => join(mlDir, `${n}.ts`));
const berkasMesin = ["jenis.ts", "parameter.ts", "rumus.ts", "akses.ts", "dunia.ts"].map(n => join(mesinDir, n));

const hasil = latihDanEvaluasi(world, {
  dunia: { nama: basename(berkasDunia), sha256: sha256(byteDunia) },
  versiKode: { ml: hashBerkas(berkasMl), mesin: hashBerkas(berkasMesin) },
});

mkdirSync(folderKeluar, { recursive: true });
const teksModel = teksArtefak(hasil.artefak), teksKartuModel = teksKartu(hasil.kartu);
writeFileSync(join(folderKeluar, "model-pemakaian.v1.json"), teksModel);
writeFileSync(join(folderKeluar, "kartu-model.v1.json"), teksKartuModel);

const k = hasil.evaluasi.keseluruhan;
console.log(`Dunia: ${basename(berkasDunia)} (${world.zones.length} zona, ${world.facilities.length} fasilitas)`);
console.log(`Sampel: ${hasil.evaluasi.nSampel} dari ${hasil.evaluasi.nFasilitas} fasilitas, ${hasil.evaluasi.konfig.nLipatan} lipatan`);
for (const [m, v] of Object.entries(k)) console.log(`  ${m.padEnd(20)} MAE ${v.mae.toFixed(4)}  RMSE ${v.rmse.toFixed(4)}  cakupan ${v.cakupan === null ? "-" : v.cakupan.toFixed(3)}${typeof v.cakupanSe === "number" ? ` ± ${v.cakupanSe.toFixed(3)}` : ""}`);
for (const [f, p] of Object.entries(hasil.evaluasi.promosi)) console.log(`  promosi ${f.padEnd(17)} ${p?.status}`);
{
  const dipromosikan = Object.entries(hasil.evaluasi.promosi).filter(([, p]) => p?.status === "dipromosikan").map(([f]) => f);
  console.log(`Keluarga dipromosikan ke model (keputusan akhir, setelah kestabilan): ${dipromosikan.length === 0 ? "TIDAK ADA; permainan memakai hitungan aturan F8 untuk semua keluarga" : dipromosikan.join(", ")}`);
}
const ki = (hasil.kartu as { kalibrasi_interval?: { ringkasan_interval_tampil: Record<string, number> } }).kalibrasi_interval?.ringkasan_interval_tampil;
if (ki) console.log(`Interval yang tampil (12 keluarga): ${ki.terkalibrasi} terkalibrasi, ${ki.tidak_terkalibrasi} tidak terkalibrasi, ${ki.data_kurang} data kurang, ${ki.tanpa_data} tanpa data; cakupan tak terhitung (unit uji < 5): ${ki.cakupan_tak_terhitung}`);
const sk = hasil.evaluasi.skemaLipatan;
console.log(`Skema lipatan: ${sk.strategi}, penyangga ${sk.penyanggaKm} km (diminta ${sk.penyanggaDiminta}), retensi data latih minimum ${(100 * sk.retensi.fraksiMin).toFixed(0)} % (${sk.retensi.nFasilitasMin} fasilitas), semua blok menyatu: ${sk.kekompakan.semuaMenyatu ? "ya" : "tidak"}`);
type Pembanding = { tersedia: boolean; selisih_sesudah_vs_sebelum?: { keseluruhan: { model_terkirim: { mae: number; mae_relatif: number | null; cakupan_poin: number | null; lebar_rata: number | null }; f8_teralokasi: { mae: number } } }; lolos_satu_validasi?: { sebelum: string[]; sesudah: string[] }; baris?: Array<{ kunci: string; layak: boolean; keseluruhan?: { model_terkirim: { mae: number; cakupan: number | null; lebar_rata: number | null } } }> };
const pb = (hasil.kartu as { perbandingan_skema_lipatan?: Pembanding }).perbandingan_skema_lipatan;
if (pb?.tersedia && pb.baris && pb.selisih_sesudah_vs_sebelum && pb.lolos_satu_validasi) {
  const a = pb.baris.find(b => b.kunci === "sebelum_serakah"), b = pb.baris.find(r => r.kunci === "sesudah_dikirim"), s = pb.selisih_sesudah_vs_sebelum.keseluruhan.model_terkirim;
  if (a?.keseluruhan && b?.keseluruhan) {
    const pc = (x: number | null) => (x === null ? "-" : `${(100 * x).toFixed(1)} %`);
    console.log(`Sebelum (serakah, tanpa penyangga) -> sesudah (blok kompak + penyangga): MAE model ${a.keseluruhan.model_terkirim.mae.toFixed(4)} -> ${b.keseluruhan.model_terkirim.mae.toFixed(4)} (${s.mae_relatif === null ? "-" : `${s.mae_relatif >= 0 ? "+" : ""}${(100 * s.mae_relatif).toFixed(1)} %`}); MAE F8 ${pb.selisih_sesudah_vs_sebelum.keseluruhan.f8_teralokasi.mae === 0 ? "tak berubah" : "berubah"}; cakupan model ${pc(a.keseluruhan.model_terkirim.cakupan)} -> ${pc(b.keseluruhan.model_terkirim.cakupan)}; lebar interval ${a.keseluruhan.model_terkirim.lebar_rata === null ? "-" : a.keseluruhan.model_terkirim.lebar_rata.toFixed(4)} -> ${b.keseluruhan.model_terkirim.lebar_rata === null ? "-" : b.keseluruhan.model_terkirim.lebar_rata.toFixed(4)}`);
    console.log(`Lolos semua syarat pada satu validasi silang: sebelum [${pb.lolos_satu_validasi.sebelum.join(", ")}] -> sesudah [${pb.lolos_satu_validasi.sesudah.join(", ")}]`);
  }
}
console.log(`Ditulis: ${join(folderKeluar, "model-pemakaian.v1.json")} (${teksModel.length} B), ${join(folderKeluar, "kartu-model.v1.json")} (${teksKartuModel.length} B)`);
