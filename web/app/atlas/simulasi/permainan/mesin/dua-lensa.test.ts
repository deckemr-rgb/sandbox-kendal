// Uji DUA LENSA, SATU CERITA (putaran 2, temuan peninjau independen R1 dan "Kerangka proyek umum": dua rasio manfaat-biaya untuk proyek yang sama, kartu hanya menampilkan satu).
// Proyek layanan (rumah sakit, pasar, air bersih) dan ruas jalan punya dua cara menilai manfaat YANG SAMA (lensa sistem: kapasitas, antrean, biaya pengguna templat; lensa akses: warga yang
// bertambah terlayani). Keputusan membawa KEDUANYA (`lensa`), tidak menjumlahkan manfaat, dan kalimatnya menamai kedua kesimpulan dalam bahasa awam. Dunia: dunia nyata Kendal (sapuan peninjau).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks } from "./simulasi.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { daftarTemplat } from "./templat-proyek.ts";
import { biayaTahunSampel, rakitLensa, ringkasanProyek } from "./ringkasan-proyek.ts";
import { SAMPEL_MIN_KEPUTUSAN } from "./ketidakpastian.ts";
import { ambilSkenario, simulasiSistem } from "./proyek-umum.ts";
import { dekat, proyekMini, templatMini } from "./uji-bantu.ts";
import type { Project } from "./jenis.ts";

const world = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(world);
const zonaTerbesar = [...world.zones].sort((a, b) => b.penduduk - a.penduduk || a.id.localeCompare(b.id))[0];
const BOCOR = /[ΦΔ]|\bpp\b|\bp10\b|\bp50\b|\bp90\b|B\/C|ENPV|\bBCR\b/;
const scn = (proyek: Project[]) => ({ proyek, anggaranTahunanRpMiliar: 100_000, moda: "motor" as const, tahunAwal: 2026, horizon: 10 });
const pasang = (templatId: string, aksiId: string, z = zonaTerbesar, biayaRpMiliar?: number): Project => buatProyekLogistik({
  templatId, aksiId, mulai: 2027, id: "u", lon: z.lon, lat: z.lat, ...(biayaRpMiliar !== undefined ? { biayaRpMiliar } : {}), ...(templatId === "jalan_jembatan" ? { lon2: z.lon + 0.05, lat2: z.lat + 0.01 } : {}),
});
const kartu = (templatId: string, aksiId: string, z = zonaTerbesar) => ringkasanProyek(ctx, scn([pasang(templatId, aksiId, z)]), "u")!.ringkasanKeputusan;
const namaRek = (r: string) => r.replace("_", " ");
/** jumlah kalimat: dipisah titik/tanda seru/tanya yang diikuti huruf kapital */
const kalimatHitung = (s: string) => s.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean).length;

test("emas pasar_rakyat/tambah_lapak (temuan peninjau): lensa sistem 'belum layak', lensa akses 'layak' ⇒ keduanya ada di keputusan, kalimat menamai kedua kesimpulan, status kartu = lensa utama", () => {
  const k = kartu("pasar_rakyat", "tambah_lapak"), L = k.lensa!;
  assert.ok(L, "keputusan membawa lensa");
  assert.equal(L.utama.nama, "sistem"); assert.equal(L.kedua!.nama, "akses");
  assert.equal(k.rekomendasi, L.utama.rekomendasi, "status kartu mengikuti lensa utama (tanpa penjumlahan manfaat)");
  assert.equal(L.utama.rekomendasi, "belum_layak"); assert.equal(L.kedua!.rekomendasi, "layak");
  assert.equal(L.sepakat, false); assert.equal(L.bertentangan, true, "satu layak dan satu belum layak = bertentangan tegas");
  assert.equal(L.kedua!.rekomendasi, k.akses!.rekomendasi, "lensa kedua = keputusan jalur akses yang sama dengan akses.rekomendasi");
  assert.ok(L.kedua!.peluangRasioMinSatu >= 0.99 && L.kedua!.rasioP50 > 5, `lensa akses menilai sangat baik: P ${L.kedua!.peluangRasioMinSatu}, tengah ${L.kedua!.rasioP50}`);
  assert.ok(L.utama.peluangRasioMinSatu < 0.05 && L.utama.rasioP50 < 0.1, "lensa sistem tak menemukan manfaat pengguna");
  // kalimat: menamai KEDUA kesimpulan, bukan lambang statistik; menjadi alasan kedua di kartu; tidak menjumlahkan
  assert.equal(k.alasan[1], L.kalimat); assert.match(k.alasan[0], /peluang manfaat ≥ biaya \d+%/, "angka utama tetap alasan pertama");
  assert.match(L.kalimat, /^Cara utama \([^)]+\) menyimpulkan belum layak; cara kedua \([^)]+\) menyimpulkan layak\./, "kalimat 1: apa yang diukur tiap lensa dan vonisnya");
  assert.match(L.kalimat, /tidak dijumlahkan/); assert.match(L.kalimat, /belum pasti/, "pertentangan tegas ⇒ hasil dibaca belum pasti"); assert.ok(!BOCOR.test(L.kalimat), L.kalimat);
  assert.match(L.kalimat, /warga tambahan terlayani/, "kalimat 2: satu sebab utama (lensa kedua menemukan warga tambahan, lensa utama hampir tak menemukan manfaat)");
  // paling banyak tiga kalimat pendek dan sekitar 420 karakter; sisanya (angka, semua sebab, arti penuh, alasan utama) di rincian yang dilipat UI
  assert.ok(L.kalimat.length <= 420 && kalimatHitung(L.kalimat) <= 3, `${L.kalimat.length} karakter, ${kalimatHitung(L.kalimat)} kalimat: ${L.kalimat}`);
  assert.ok(L.rincian.length >= 4, "rincian memuat angka tiap lensa, sebab lengkap, arti penuh, dan alasan utama");
  assert.match(L.rincian[0], /^Cara utama \([^)]+\): belum layak; peluang manfaat ≥ biaya \d+%, manfaat tengah /); assert.match(L.rincian[1], /^Cara kedua \([^)]+\): layak; peluang manfaat ≥ biaya 100%, manfaat tengah /);
  assert.match(L.rincian.join(" "), /fasilitas baru/, "titik tanpa pasar sejenis: sebab beda dasar tertulis (di rincian)"); assert.ok(L.rincian.every(r => !BOCOR.test(r)), L.rincian.join(" | "));
  assert.ok(L.alasanUtama.length > 40 && L.alasanUtama.length <= 200 && !BOCOR.test(L.alasanUtama), "alasan lensa utama: satu kalimat tertulis"); assert.ok(L.rincian.at(-1)!.startsWith("Cara utama memakai rantai kapasitas"), "uraian lengkap alasan utama ada di rincian");
});

test("emas rumah_sakit/tambah_tempat_tidur dan perluas_igd: lensa sistem 'layak bersyarat', lensa akses 'belum layak' ⇒ kalimat menyebut kedua status dan sebab yang dapat ditelusuri", () => {
  for (const aksi of ["tambah_tempat_tidur", "perluas_igd"]) {
    const k = kartu("rumah_sakit", aksi), L = k.lensa!;
    assert.equal(L.utama.rekomendasi, "layak_bersyarat", aksi); assert.equal(L.kedua!.rekomendasi, "belum_layak", aksi);
    assert.equal(L.sepakat, false); assert.equal(L.bertentangan, false, "layak bersyarat vs belum layak bukan pertentangan tegas");
    assert.equal(k.alasan[1], L.kalimat);
    assert.match(L.kalimat, /^Cara utama \([^)]+\) menyimpulkan layak bersyarat; cara kedua \([^)]+\) menyimpulkan belum layak\./); assert.ok(!BOCOR.test(L.kalimat), L.kalimat);
    assert.match(L.kalimat, /tidak dijumlahkan/); assert.match(L.kalimat, /peka terhadap cara menilai manfaat/); assert.doesNotMatch(L.kalimat, /belum pasti/, "bukan pertentangan tegas");
    assert.ok(L.kalimat.length <= 420 && kalimatHitung(L.kalimat) <= 3, `${aksi}: ${L.kalimat.length} karakter`);
    assert.match(L.rincian[0], /^Cara utama \([^)]+\): layak bersyarat; peluang manfaat ≥ biaya /); assert.match(L.rincian[1], /^Cara kedua \([^)]+\): belum layak; peluang manfaat ≥ biaya /);
  }
  // sebab berbeda menurut aksi: tempat tidur = nilai per layanan; IGD = tahap itu bukan titik sempit pada nilai dasar (akses tak menemukan warga tambahan)
  assert.match(kartu("rumah_sakit", "perluas_igd").lensa!.kalimat, /tidak menambah warga terlayani/);
  assert.match(kartu("rumah_sakit", "tambah_tempat_tidur").lensa!.kalimat, /asumsi berbeda/);
});

test("ruas jalan: lensa utama = biaya perjalanan seluruh pengguna, lensa kedua = kemudahan mencapai fasilitas layanan (satu bagian kecil manfaat jalan); selisih dijelaskan sebagai wajar, bukan pertentangan", () => {
  const k = kartu("jalan_jembatan", "peningkatan_jalan"), L = k.lensa!;
  assert.equal(L.utama.nama, "sistem"); assert.equal(L.kedua!.nama, "akses"); assert.equal(k.rekomendasi, L.utama.rekomendasi);
  assert.match(L.utama.label, /perjalanan/); assert.match(L.kedua!.label, /fasilitas layanan/);
  assert.equal(L.sepakat, L.utama.rekomendasi === L.kedua!.rekomendasi);
  if (!L.sepakat) {
    assert.equal(k.alasan[1], L.kalimat); assert.match(L.kalimat, /bagian kecil dari manfaat jalan/); assert.match(L.kalimat, /keputusan mengikuti cara utama/); assert.ok(!BOCOR.test(L.kalimat), L.kalimat);
    assert.ok(L.kalimat.length <= 420 && kalimatHitung(L.kalimat) <= 3, L.kalimat); assert.match(L.rincian.join(" "), /sebagian kecil manfaat jalan/, "arti penuh ada di rincian");
  }
  assert.match(L.alasanUtama, /penghematan biaya perjalanan seluruh pengguna ruas/);
});

test("proyek tanpa lensa kedua: simpul (pelabuhan) dan proyek akses murni punya satu lensa, sepakat = true, kalimat kosong, alasan kartu tak disisipi", () => {
  const pel = ringkasanProyek(ctx, scn([buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pengerukan_alur", mulai: 2027, id: "u" })]), "u")!.ringkasanKeputusan;
  assert.equal(pel.lensa!.utama.nama, "sistem"); assert.equal(pel.lensa!.kedua, null); assert.equal(pel.lensa!.sepakat, true); assert.equal(pel.lensa!.kalimat, ""); assert.equal(pel.lensa!.bertentangan, false); assert.deepEqual(pel.lensa!.rincian, [], "satu lensa: tak ada yang dilipat");
  assert.equal(pel.akses, null, "simpul tak punya jalur akses");
  const z = world.zones[3];
  const murni: Project = { id: "b1", nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan", lon: z.lon, lat: z.lat, kapasitas: 30_000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 20 };
  const m = ringkasanProyek(ctx, scn([murni]), "b1")!.ringkasanKeputusan;
  assert.equal(m.lensa!.utama.nama, "akses"); assert.equal(m.lensa!.kedua, null); assert.equal(m.lensa!.sepakat, true); assert.equal(m.lensa!.kalimat, ""); assert.deepEqual(m.lensa!.rincian, []);
  assert.equal(m.lensa!.utama.rekomendasi, m.rekomendasi); assert.match(m.lensa!.alasanUtama, /satu-satunya cara menilai manfaat/);
});

test("sapuan semua templat × aksi di dua lokasi (sapuan peninjau): kedua lensa konsisten dengan keputusan jalur akses; beda status ⇒ kalimat menamai kedua status tanpa lambang statistik dan menjadi alasan kedua; sama ⇒ sepakat", () => {
  const lokasi = [zonaTerbesar, world.zones[40]];
  let kasus = 0, beda = 0, tegas = 0;
  for (const t of daftarTemplat()) for (const a of t.aksi) for (const z of lokasi) {
    const k = ringkasanProyek(ctx, scn([pasang(t.id, a.id, z)]), "u")!.ringkasanKeputusan, L = k.lensa!;
    assert.ok(L, `${t.id}/${a.id}: lensa ada`); assert.equal(L.utama.rekomendasi, k.rekomendasi, `${t.id}/${a.id}: status kartu = lensa utama`);
    assert.equal(k.sampel, SAMPEL_MIN_KEPUTUSAN); assert.equal(k.pratinjau, false);
    if (!k.akses || !L.kedua) { assert.equal(L.kedua, null, `${t.id}/${a.id}`); assert.equal(L.sepakat, true); assert.equal(L.kalimat, ""); continue; }
    kasus++;
    assert.equal(L.kedua.nama, "akses"); assert.equal(L.kedua.rekomendasi, k.akses.rekomendasi, `${t.id}/${a.id}`);
    assert.equal(L.sepakat, L.utama.rekomendasi === L.kedua.rekomendasi, `${t.id}/${a.id}: sepakat ⇔ status sama`);
    assert.ok(!BOCOR.test(L.kalimat) && !BOCOR.test(L.alasanUtama) && L.rincian.every(r => !BOCOR.test(r)), `${t.id}/${a.id}: ${L.kalimat}`);
    assert.ok(L.rincian.length >= 3 && L.alasanUtama.length <= 200, `${t.id}/${a.id}: rincian memuat angka kedua lensa dan alasan utama`);
    if (L.sepakat) {
      assert.ok(L.kalimat.includes(namaRek(L.utama.rekomendasi)) && L.kalimat.length < 280, `${t.id}/${a.id}: kalimat pendek bila sepakat`);
      assert.ok(!k.alasan.includes(L.kalimat), "tak ada sisipan alasan bila sepakat");
    } else {
      beda++;
      assert.ok(L.kalimat.includes(`menyimpulkan ${namaRek(L.utama.rekomendasi)}`) && L.kalimat.includes(`menyimpulkan ${namaRek(L.kedua.rekomendasi)}`), `${t.id}/${a.id}: kalimat menamai kedua status: ${L.kalimat}`);
      assert.ok(L.kalimat.length <= 420 && kalimatHitung(L.kalimat) <= 3, `${t.id}/${a.id}: ${L.kalimat.length} karakter, ${kalimatHitung(L.kalimat)} kalimat: ${L.kalimat}`);
      assert.equal(k.alasan[1], L.kalimat); assert.match(L.kalimat, /tidak dijumlahkan/);
      assert.equal(L.bertentangan, (L.utama.rekomendasi === "layak" && L.kedua.rekomendasi === "belum_layak") || (L.utama.rekomendasi === "belum_layak" && L.kedua.rekomendasi === "layak"));
      if (L.bertentangan) { tegas++; assert.match(L.kalimat, /belum pasti/, `${t.id}/${a.id}: pertentangan tegas dinyatakan belum pasti`); }
    }
  }
  assert.ok(kasus >= 30, `${kasus} kasus ber-akses`); assert.ok(beda >= 6, `${beda} kasus beda status (sapuan peninjau: 14 dari 68 pada empat lokasi)`); assert.ok(tegas >= 2, `${tegas} pertentangan tegas`);
});

test("rakitLensa: bila status sama, kalimat satu baris yang menyebut status itu; tanpa model sama sekali ⇒ null", () => {
  const ke = (rek: "layak" | "layak_bersyarat" | "belum_layak", p: number, r: number) => ({ rekomendasi: rek, peluangRasioMinSatu: p, rasioManfaatBiaya: { p10: 0, p50: r, p90: r * 2 } }) as never;
  const sama = rakitLensa({ jenis: "layanan", sistem: ke("layak_bersyarat", 0.5, 0.9), sebabNol: null, akses: { dTerlayani: 100 } as never, keputusanAkses: ke("layak_bersyarat", 0.6, 1.1), fasilitasBaru: false })!;
  assert.equal(sama.sepakat, true); assert.equal(sama.bertentangan, false); assert.match(sama.kalimat, /sama-sama menyimpulkan layak bersyarat/);
  assert.equal(rakitLensa({ jenis: "akses", sistem: null, sebabNol: null, akses: null, keputusanAkses: null, fasilitasBaru: null }), null);
  const bertentangan = rakitLensa({ jenis: "layanan", sistem: ke("layak", 0.9, 1.4), sebabNol: null, akses: { dTerlayani: 100 } as never, keputusanAkses: ke("belum_layak", 0, 0.1), fasilitasBaru: true })!;
  assert.equal(bertentangan.bertentangan, true); assert.match(bertentangan.kalimat, /^Cara utama \([^)]+\) menyimpulkan layak; cara kedua \([^)]+\) menyimpulkan belum layak\./); assert.match(bertentangan.kalimat, /belum pasti/);
  assert.ok(bertentangan.kalimat.length <= 420 && kalimatHitung(bertentangan.kalimat) <= 3, bertentangan.kalimat);
  assert.match(bertentangan.rincian[0], /^Cara utama \([^)]+\): layak; peluang manfaat ≥ biaya 90%, manfaat tengah 1,40 kali biaya\.$/); assert.match(bertentangan.rincian[1], /^Cara kedua \([^)]+\): belum layak; peluang manfaat ≥ biaya 0%, manfaat tengah 0,10 kali biaya\.$/);
  assert.ok(bertentangan.rincian.some(r => /fasilitas baru/.test(r)) && bertentangan.rincian.some(r => /periksa kapasitas serta kebutuhan setempat/.test(r)), "sebab dasar dan arti penuh dipindah ke rincian");
  // ruas yang bertentangan: tetap menyebut 'belum pasti' dan bahwa keputusan mengikuti cara utama
  const ruas = rakitLensa({ jenis: "ruas", sistem: ke("layak", 0.9, 1.4), sebabNol: null, akses: { dTerlayani: 100 } as never, keputusanAkses: ke("belum_layak", 0, 0.1), fasilitasBaru: null })!;
  assert.equal(ruas.bertentangan, true); assert.match(ruas.kalimat, /belum pasti/); assert.match(ruas.kalimat, /keputusan mengikuti cara utama/); assert.ok(ruas.kalimat.length <= 420 && kalimatHitung(ruas.kalimat) <= 3, ruas.kalimat);
});

test("skala biaya disatukan (T1c): jalur akses menskala konstruksi DAN operasi dengan pengali biaya, sama dengan jalur templat (emas: (5 + 1) × 1,4 × 0,5 = 4,2; rumus lama 5 × 1,4 + 1 = 8)", () => {
  assert.ok(dekat(biayaTahunSampel({ konstruksi: 5, opex: 1 }, 1.4, 0.5), 4.2, 1e-12));
  assert.ok(dekat(biayaTahunSampel({ konstruksi: 5, opex: 1 }, 1.4, 1), 8.4, 1e-12) && !dekat(biayaTahunSampel({ konstruksi: 5, opex: 1 }, 1.4, 1), 5 * 1.4 + 1, 1e-6));
  assert.ok(dekat(biayaTahunSampel({ konstruksi: 0, opex: 3 }, 1.4, 1), 4.2, 1e-12), "tahun operasi saja: opex ikut berskala (rumus lama: 3)");
  // jalur templat pada pengali biaya 1,4: konstruksi + opex tiap tahun = 1,4 × (nilai pada pengali 1), persis rumus jalur akses
  const t = templatMini(), p = proyekMini(t), M = { tahunAwal: 2026, horizon: 8, skenario: "dasar" as const };
  const dasar = ambilSkenario("dasar"), kunciBiaya = `aksi:${t.aksi[0].id}:biayaPerSatuan`;
  const mahal = (k: string, nb: { rentang: { dasar: number } }) => (k === kunciBiaya ? nb.rentang.dasar * 1.4 : dasar(k, nb as never));
  const a = simulasiSistem(t, [p], M, dasar), b = simulasiSistem(t, [p], M, mahal as never);
  for (let i = 0; i < a.length; i++) {
    const asal = { konstruksi: a[i].biayaKonstruksiMiliar, opex: a[i].biayaOperasiMiliar };
    assert.ok(dekat(b[i].biayaKonstruksiMiliar + b[i].biayaOperasiMiliar, biayaTahunSampel(asal, 1.4, 1), 1e-9), `tahun ${a[i].tahun}`);
  }
  assert.ok(a.some(x => x.biayaOperasiMiliar > 0) && a.some(x => x.biayaKonstruksiMiliar > 0), "uji mencakup tahun konstruksi dan tahun operasi");
});
