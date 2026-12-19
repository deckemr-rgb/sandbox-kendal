import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FAMILIES } from "../jenis.ts";
import { buatDuniaBerkas, buatDuniaFixture } from "./fixture-dunia.ts";
import { latihDanEvaluasi, teksArtefak, teksKartu, PERNYATAAN_SINTETIS } from "./latih.ts";
import { METODE, kolomMetode } from "./pembanding.ts";
import { AMBANG_PROMOSI, DAFTAR_SYARAT } from "./promosi.ts";
import { jalankanEvaluasi, keluargaKuantilSendiri, kunciPartisi, putuskanPromosiSemua, tetapkanLipatanKecamatan, type MetodeEval } from "./evaluasi.ts";
import { JARAK_PARTISI_MIN, PENYANGGA_KM_ACUAN, geometriDataset, jarakPartisi } from "./lipatan-spasial.ts";
import { dk } from "../rumus.ts";
import { kalibrasiKlaster } from "./konformal.ts";
import { pilihKonfigurasiFitur } from "./konfigurasi.ts";
import { bangunInterval, kolomKonfigurasi, muatArtefak, prediksiPemakaian } from "./model.ts";
import { POLA_TITIK_DESIMAL, angkaId, daftarId } from "./format.ts";
import { intervalTerkalibrasi } from "./model.ts";
import { dataKeluarga } from "../dunia.ts";
import { NAMA_DASAR } from "./fitur.ts";

const meta = { dunia: { nama: "fixture", sha256: "a".repeat(64) }, versiKode: { ml: "ml-hash", mesin: "mesin-hash" } };

// Hasil pelatihan pada fixture bawaan dihitung sekali per berkas uji (fungsi murni dan deterministik; uji hanya membaca hasilnya).
// Uji determinisme di bawah sengaja tetap menjalankan pelatihan dua kali secara terpisah.
let _hasilDasar: ReturnType<typeof latihDanEvaluasi> | null = null;
const hasilDasar = () => (_hasilDasar ??= latihDanEvaluasi(buatDuniaFixture(), meta));
// Dunia fixture 2D (8 kecamatan berbentuk ubin 4 × 2): partisi spasial dapat berbeda antar putaran, jadi ulangan pembagian dapat diuji penuh
// (fixture bawaan hampir segaris: hanya satu partisi spasial yang mungkin, jadi tak ada ulangan pembagian).
const duniaUbin = () => buatDuniaFixture(7, { tataLetak: "ubin", nKecamatan: 8 });
let _hasilUbin: ReturnType<typeof latihDanEvaluasi> | null = null;
const hasilUbin = () => (_hasilUbin ??= latihDanEvaluasi(duniaUbin(), meta, { benihDuniaUji: [11, 12], perbandinganSkema: false }));

test("pelatihan deterministik: dua kali jalan menghasilkan artefak dan kartu yang sama persis", () => {
  const a = latihDanEvaluasi(buatDuniaFixture(), meta), b = latihDanEvaluasi(buatDuniaFixture(), meta);
  assert.equal(teksArtefak(a.artefak), teksArtefak(b.artefak));
  assert.equal(teksKartu(a.kartu), teksKartu(b.kartu));
});

test("kartu memuat pernyataan sintetis wajib, sidik, empat pembanding, ablasi, monotonisitas, promosi, batas pakai", () => {
  const { kartu, evaluasi } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  assert.equal(k.pernyataan_wajib, PERNYATAAN_SINTETIS);
  assert.match(k.pernyataan_wajib, /BENCHMARK SINTETIS/);
  assert.match(k.pernyataan_wajib, /BUKAN klaim tentang pemakaian fasilitas nyata di Kendal/);
  assert.equal(k.data.sha256, "a".repeat(64));
  assert.equal(k.versi_kode.ml, "ml-hash");
  assert.equal(k.data.jumlah_zona, 40);
  assert.equal(k.data.jumlah_fasilitas, 60);
  assert.equal(k.validasi.jumlah_lipatan, 5);
  assert.equal(k.validasi.jumlah_sampel, 1440);
  for (const m of METODE) {
    assert.ok(k.perbandingan.keseluruhan[m].mae > 0);
    assert.ok(k.perbandingan.keseluruhan[m].cakupan >= 0);
  }
  assert.ok(k.perbandingan.keseluruhan.aturan_terkalibrasi, "diagnostik tersedia");
  assert.equal(Object.keys(k.perbandingan.per_keluarga).length, FAMILIES.filter(f => f !== "utilitas").length);
  for (const f of Object.keys(k.promosi.per_keluarga)) {
    assert.ok(["dipromosikan", "aturan", "data_kurang"].includes(k.promosi.per_keluarga[f].status));
    assert.ok(k.promosi.per_keluarga[f].alasan.length > 0);
  }
  assert.equal(k.ablasi.hapus_kelompok.length, 8);
  assert.ok(k.monotonisitas.keseluruhan.gbdt_dasar_teori.pasangan > 0);
  assert.ok(k.temuan.length >= 6 && k.temuan.every((t: string) => typeof t === "string"));
  assert.ok(k.batas_penggunaan.length >= 5);
  assert.ok(k.dunia_sintetis.prior_parameter_tersembunyi && k.dunia_sintetis.penguncian);
  assert.ok(Object.values(k.promosi.per_keluarga).every((p: any) => p.n_fasilitas !== undefined));
  // kartu tidak memuat Infinity/NaN (JSON tidak dapat membawanya)
  assert.ok(!/NaN|Infinity/.test(teksKartu(kartu)));
  assert.equal(evaluasi.nSampel, 1440);
});

test("temuan jujur: kalimat tentang fitur berpandu teori sesuai arah selisih MAE, dan tidak ada klaim yang tak didukung angka", () => {
  const { kartu, evaluasi } = hasilDasar();
  const k = evaluasi.keseluruhan, rel = (k.gbdt_dasar.mae - k.gbdt_dasar_teori.mae) / k.gbdt_dasar.mae;
  const t = (kartu.temuan as string[]).find(x => x.includes("Pada validasi silang utama, fitur berpandu teori"))!;
  if (rel > 0.02) assert.match(t, /MEMBANTU/);
  else if (rel < -0.02) assert.match(t, /TIDAK membantu, malah memperburuk/);
  else assert.match(t, /TIDAK memberi perbaikan berarti/);
  const semua = JSON.stringify(kartu);
  assert.ok(!/dipertahankan hanya karena tidak merusak/.test(semua), "klaim lama yang bertentangan dengan angka ablasi sudah dihapus");
  assert.ok(!/Fitur berpandu teori MEMBANTU: MAE turun/.test(semua) || rel > 0.02);
});

test("interval konformal 80 %: alpha 0,2 tercatat di kartu dan artefak", () => {
  const { kartu, artefak } = hasilDasar();
  assert.equal((kartu as any).validasi.alpha, 0.2);
  assert.equal(artefak.konformal.model.alpha, 0.2);
  assert.equal(artefak.konformal.aturan.alpha, 0.2);
  assert.equal(artefak.konformal.f8!.alpha, 0.2);
});

test("konfigurasi fitur yang dikirim = hasil aturan terkunci pada semua validasi silang; artefak, kartu, dan kolom model sepakat", () => {
  const { kartu, artefak, evaluasi } = hasilDasar();
  const kf = (kartu as any).model.konfigurasi_fitur;
  const ulang = kf.per_ulangan as Array<{ jenis: string; label: string; mae_dasar: number; mae_dasar_teori: number; melebihi_ambang: boolean }>;
  assert.equal(ulang.length, 1 + (kartu as any).validasi.ulangan.pembagian_lipatan_acak.jumlah + 2, "utama + ulangan pembagian (0 pada fixture segaris) + 2 dunia lain");
  const aturan = pilihKonfigurasiFitur(ulang.map(u => ({ jenis: u.jenis as any, label: u.label, maeDasar: u.mae_dasar, maeDasarTeori: u.mae_dasar_teori })));
  assert.equal(kf.terpilih, aturan.konfigurasi);
  assert.equal(artefak.konfigurasi, aturan.konfigurasi);
  assert.equal(kf.jumlah_melebihi_ambang, aturan.jumlahMelebihiAmbang);
  assert.equal(kf.dipaksa, false);
  assert.ok(Math.abs(ulang[0].mae_dasar - evaluasi.keseluruhan.gbdt_dasar.mae) < 1e-6, "ulangan pertama adalah hasil utama (kartu membulatkan 6 desimal)");
  assert.equal(artefak.pemakaian.nFitur, kolomKonfigurasi(artefak.konfigurasi!).length);
  assert.equal(artefak.takTerlayani.nFitur, kolomKonfigurasi(artefak.konfigurasi!).length);
  assert.deepEqual(kf.fitur_dipakai, artefak.konfigurasi === "dasar" ? NAMA_DASAR : [...NAMA_DASAR, ...(artefak.fitur.teori)]);
  assert.equal((kartu as any).perbandingan.metode_terkirim, artefak.konfigurasi === "dasar" ? "gbdt_dasar" : "gbdt_dasar_teori");
  // tidak ada klaim teori jika tidak lolos ambang di semua ulangan
  if (aturan.konfigurasi === "dasar") assert.ok(!(kartu as any).model.apa_yang_dipelajari.some((x: string) => /klaim superioritas hanya berlaku/.test(x)));
  assert.ok((kartu as any).model.konfigurasi_fitur.keterbatasan.length > 50);
});

test("pelatihan dengan konfigurasi dipaksa: artefak, rentang pemeriksaan, dan tanda 'dipaksa' konsisten; konfigurasi dasar tidak peduli fitur teori ekstrem", () => {
  const kecil = { sintetis: { nSkenario: 6 }, evaluasi: { ablasi: false }, jumlahUlanganLipatan: 1, benihDuniaUji: [11], perbandinganSkema: false };
  const a = latihDanEvaluasi(buatDuniaFixture(), meta, { ...kecil, paksaKonfigurasi: "dasar" });
  const b = latihDanEvaluasi(buatDuniaFixture(), meta, { ...kecil, paksaKonfigurasi: "dasar_teori" });
  assert.equal(a.artefak.konfigurasi, "dasar"); assert.equal(b.artefak.konfigurasi, "dasar_teori");
  assert.equal((a.kartu as any).model.konfigurasi_fitur.dipaksa, true);
  assert.equal((a.kartu as any).perbandingan_skema_lipatan.tersedia, false, "perbandinganSkema: false → bagian perbandingan tak dihitung, dan kartu mengatakannya");
  assert.equal(a.artefak.pemakaian.nFitur, kolomMetode("gbdt_dasar").length);
  assert.equal(b.artefak.pemakaian.nFitur, kolomMetode("gbdt_dasar_teori").length);
  const paksaModel = (art: typeof a.artefak) => ({ ...art, promosi: { ...art.promosi, pendidikan: { status: "dipromosikan" as const, sumber: "model" as const, alasan: [] } } });
  const s = a.dataset.sampel.find(x => x.family === "pendidikan" && x.skenario === 0)!;
  const teoriEkstrem = s.teori.slice(); teoriEkstrem[1] = 1e6;
  const ra = prediksiPemakaian(paksaModel(a.artefak), "pendidikan", s.dasar, teoriEkstrem);
  assert.equal(ra.sumber, "model", "konfigurasi dasar tidak memakai fitur teori, jadi nilai teori ekstrem tidak membuat model dilewati");
  assert.equal(ra.luar_cakupan, false);
  const rb = prediksiPemakaian(paksaModel(b.artefak), "pendidikan", s.dasar, teoriEkstrem);
  assert.equal(rb.sumber, "aturan", "konfigurasi dasar+teori: fitur teori di luar rentang → aturan"); assert.equal(rb.model_luar_rentang, true);
  // artefak dasar tak dapat dimuat bila jumlah fitur pohon tidak cocok dengan konfigurasi yang diklaim
  const rusak = JSON.parse(teksArtefak(a.artefak)); rusak.konfigurasi = "dasar_teori";
  assert.throws(() => muatArtefak(rusak), /tidak cocok dengan konfigurasi/);
});

test("ulangan validasi silang INDEPENDEN: pembagian blok spasial diputar berbeda dari yang utama dan satu sama lain (bukan salinan), jumlahnya dilaporkan apa adanya; dunia segaris tidak dipaksa menghasilkan ulangan palsu", () => {
  const { kartu, dataset, evaluasi } = hasilUbin();
  const geo = geometriDataset(dataset);
  const u = (kartu as any).validasi.ulangan;
  assert.equal(u.pembagian_lipatan_acak.jenis_pembagian, "spasial_diputar");
  assert.equal(u.pembagian_lipatan_acak.jumlah, 2);
  assert.equal(u.dunia_sintetis_lain.jumlah, 2);
  assert.equal(u.jumlah_validasi_silang_total, 5);
  const benih = u.pembagian_lipatan_acak.benih as number[];
  const peta = [tetapkanLipatanKecamatan(dataset.sampel, 5, evaluasi.konfig.benih, "spasial", geo), ...benih.map(b => tetapkanLipatanKecamatan(dataset.sampel, 5, b, "spasial_putar", geo))];
  for (let i = 0; i < peta.length; i++) for (let j = i + 1; j < peta.length; j++) assert.ok(jarakPartisi(peta[i], peta[j]) >= JARAK_PARTISI_MIN, `partisi ${i} dan ${j} cukup berbeda`);
  // rincian partisi ulangan di kartu cocok dengan hitung ulang
  const detail = u.pembagian_lipatan_acak.partisi as any[];
  assert.equal(detail.length, 2);
  detail.forEach((d, i) => {
    assert.equal(d.benih, benih[i]); assert.equal(d.strategi, "spasial_putar");
    assert.ok(Math.abs(d.jarak_partisi_ke_utama - jarakPartisi(peta[i + 1], peta[0])) < 1e-6, "jarak partisi di kartu = hitung ulang");
    assert.ok(d.sudut_derajat >= 0 && d.sudut_derajat < 90); assert.equal(d.semua_menyatu, true); assert.ok(d.penyangga_km >= 0 && d.retensi_fasilitas_min > 0);
    assert.equal(d.blok.length, 5);
  });
  // kartu mencatat nilai MAE tiap ulangan; ulangan pembagian berbeda nilainya dari utama (bukan salinan)
  const per = (kartu as any).model.konfigurasi_fitur.per_ulangan as Array<{ jenis: string; mae_dasar: number }>;
  const utamaMae = per[0].mae_dasar;
  assert.ok(per.filter(x => x.jenis === "pembagian_lipatan").every(x => x.mae_dasar !== utamaMae), "MAE ulangan pembagian ≠ utama");
  assert.match(u.catatan, /DIPUTAR/); assert.match(u.catatan, /jarak partisinya/);
  // rincian stabilitas per keluarga: label ulangan menyebut pembagian spasial diputar
  const st = (kartu as any).model.model_akhir.stabilitas_promosi;
  for (const s of Object.values(st) as any[]) assert.ok(s.rincian.filter((r: any) => r.jenis === "pembagian_lipatan").every((r: any) => /pembagian lipatan spasial diputar ke-\d/.test(r.label)));
  // dunia fixture bawaan (enam kecamatan hampir segaris): tak ada partisi spasial lain; kartu melaporkan 0 ulangan, bukan salinan
  const segaris = (hasilDasar().kartu as any).validasi.ulangan;
  assert.equal(segaris.pembagian_lipatan_acak.jumlah, 0); assert.equal(segaris.jumlah_validasi_silang_total, 3);
});

test("skema lama masih dapat diminta secara eksplisit: serakah, ulangan acak, tanpa penyangga, tanpa perbandingan; kartu menyebut skema lama apa adanya", () => {
  const a = latihDanEvaluasi(buatDuniaFixture(), meta, { sintetis: { nSkenario: 6 }, evaluasi: { strategiLipatan: "serakah", ablasi: false }, jumlahUlanganLipatan: 2, benihDuniaUji: [11], perbandinganSkema: false });
  const k = JSON.parse(teksKartu(a.kartu));
  assert.equal(k.skema_lipatan.strategi, "serakah"); assert.equal(k.skema_lipatan.penyangga.km_berlaku, 0);
  assert.match(k.skema_lipatan.penyangga.dasar, /Tanpa penyangga/);
  assert.equal(k.validasi.ulangan.pembagian_lipatan_acak.jenis_pembagian, "acak"); assert.equal(k.validasi.ulangan.pembagian_lipatan_acak.jumlah, 2);
  const lain = (k.validasi.ulangan.pembagian_lipatan_acak.benih as number[]).map(b => kunciPartisi(a.dataset.sampel, 5, b, "acak"));
  assert.equal(new Set([kunciPartisi(a.dataset.sampel, 5, a.evaluasi.konfig.benih, "serakah"), ...lain]).size, 3, "tiga partisi berbeda");
  assert.match(k.validasi.skema, /skema LAMA/); assert.match(k.validasi.ulangan.catatan, /IDENTIK/); assert.match(k.validasi.keterbatasan_kebocoran, /tersebar dan tanpa penyangga/);
  assert.equal(k.perbandingan_skema_lipatan.tersedia, false);
  assert.ok(!k.temuan.some((t: string) => /KEBOCORAN TEPI VALIDASI SILANG/.test(t)));
  const st = k.model.model_akhir.stabilitas_promosi;
  for (const s of Object.values(st) as any[]) assert.ok(s.rincian.filter((r: any) => r.jenis === "pembagian_lipatan").every((r: any) => /pembagian lipatan acak ke-\d/.test(r.label)));
  assert.match(k.promosi.aturan_kestabilan, /pembagian kecamatan ACAK yang terbukti berbeda/);
});

test("daftar syarat promosi lengkap di kartu: id, kalimat awam, ambang; per keluarga hasil lulus/gagal/tidak dinilai dengan alasan; ringkasan awam", () => {
  const { kartu } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  assert.deepEqual(k.promosi.daftar_syarat.map((x: any) => x.id), DAFTAR_SYARAT.map(x => x.id));
  for (const s of k.promosi.daftar_syarat) { assert.ok(s.kalimat_awam.length > 40 && s.ambang_teks.length > 3 && s.judul.length > 5 && ["kartu", "saat_dipakai"].includes(s.tahap)); }
  for (const [f, p] of Object.entries(k.promosi.per_keluarga) as Array<[string, any]>) {
    assert.deepEqual(p.syarat.map((x: any) => x.id), DAFTAR_SYARAT.map(x => x.id), f);
    for (const s of p.syarat) assert.ok(s.alasan.length > 10 && (s.lulus === true || s.lulus === false || s.lulus === null), `${f}/${s.id}`);
    assert.ok(p.ringkasan_awam.length > 40, f);
    if (p.sumber === "aturan" && p.status === "aturan") assert.ok(p.syarat.some((s: any) => s.lulus === false), `${f}: gagal tetapi tak ada syarat yang tercatat gagal`);
    if (p.sumber === "model") assert.ok(p.syarat.filter((s: any) => s.id !== "rentang_fitur").every((s: any) => s.lulus !== false && (s.lulus === true || s.id === "dasar_vs_f8" || s.id === "dasar_vs_konstanta")), f);
    assert.equal(typeof p.data_kurang_hud, "boolean");
    assert.equal(typeof p.mae_f8_teralokasi, "number");
  }
  assert.ok(k.perbandingan.keseluruhan.f8_teralokasi.mae > 0, "f8_teralokasi ada pada kartu");
  assert.ok(k.perbandingan.nama_metode.f8_teralokasi.includes("TAMPIL"));
  assert.equal(k.promosi.ringkasan.jumlah_keluarga, Object.keys(k.promosi.per_keluarga).length);
  assert.equal(k.promosi.ringkasan.dipromosikan + k.promosi.ringkasan.aturan + k.promosi.ringkasan.data_kurang, k.promosi.ringkasan.jumlah_keluarga);
  // kejujuran: bila (hampir) tak ada keluarga lolos, temuan menyatakannya
  if (k.promosi.ringkasan.dipromosikan === 0) assert.ok(k.temuan.some((t: string) => /^Tidak ada keluarga yang lolos \(0 dari \d+\)/.test(t)), "tak ada yang dipromosikan: temuan menyebutnya terang, bukan 'hampir tak ada'");
  else if (k.promosi.ringkasan.dipromosikan <= 2) assert.ok(k.temuan.some((t: string) => /^Hampir tak ada keluarga yang lolos/.test(t)));
  assert.ok(k.temuan.some((t: string) => /f8_teralokasi/.test(t) && /SINTETIS|sintetis/.test(t)));
});

test("status data per atribut dan keluarga data kurang tercatat di kartu (jumlah per status, bukan hanya peringatan kebencanaan)", () => {
  const { kartu } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  const st = k.data.status_per_atribut;
  assert.deepEqual(Object.keys(st).sort(), ["jam_buka", "kapasitas", "keluarga", "koordinat", "nama", "waktu_tempuh"]);
  for (const a of Object.values(st) as any[]) assert.equal(a.teramati + a.diestimasi + a.asumsi + a.belum_tersedia, k.data.jumlah_fasilitas);
  assert.equal(st.nama.teramati, k.data.jumlah_fasilitas);
  assert.equal(st.jam_buka.teramati + st.jam_buka.belum_tersedia, k.data.jumlah_fasilitas);
  const kurang = dataKeluarga(buatDuniaFixture());
  assert.deepEqual(k.data.keluarga_data_kurang.map((x: string) => x.split(" ")[0]).sort(), Object.values(kurang).filter(d => d.dataKurang && d.nFasilitas > 0).map(d => d.family).sort());
});

/** Semua string di sebuah pohon JSON beserta jalurnya. */
function* semuaString(x: unknown, jalur = ""): Generator<[string, string]> {
  if (typeof x === "string") yield [jalur, x];
  else if (Array.isArray(x)) for (let i = 0; i < x.length; i++) yield* semuaString(x[i], `${jalur}[${i}]`);
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) yield* semuaString(v, `${jalur}.${k}`);
}

test("format angka: tak ada titik desimal pada kalimat kartu maupun artefak (0,95 bukan 0.95); hanya nilai teknis (hash, versi, berkas) dikecualikan", () => {
  const { kartu, artefak } = hasilDasar();
  const teknis = /^\.(data\.(berkas|sha256|versi_dunia)|versi_kode\.|model\.hiperparameter)/;
  const salah: string[] = [];
  for (const [jalur, teks] of [...semuaString(JSON.parse(teksKartu(kartu))), ...semuaString(JSON.parse(teksArtefak(artefak)), ".artefak")]) {
    if (teknis.test(jalur)) continue;
    if (POLA_TITIK_DESIMAL.test(teks)) salah.push(`${jalur}: ${teks.slice(0, 120)}`);
  }
  assert.deepEqual(salah, []);
  // dan angka ambang benar-benar tampil dengan koma
  const alasan = Object.values(artefak.promosi).flatMap(p => p!.alasan).join(" ");
  assert.match(alasan, /0,95 ×/);
  assert.equal(angkaId(0.95), "0,95"); assert.equal(angkaId(2), "2"); assert.equal(angkaId(0.03), "0,03"); assert.equal(daftarId([0.5, 2]), "0,5; 2");
});

test("kestabilan lintas ulangan (dunia ubin): kartu mencatat hasil per ulangan; promosi hanya bila lulus di semua; uji benih mengubah dataset tetapi bukan model akhir", () => {
  const basis = hasilUbin();
  const k = JSON.parse(teksKartu(basis.kartu));
  const st = k.model.model_akhir.stabilitas_promosi;
  for (const [f, p] of Object.entries(k.promosi.per_keluarga) as Array<[string, any]>) {
    const s = st[f];
    assert.equal(s.dari, 1 + 2 + 2, "utama + 2 pembagian lipatan spasial diputar + 2 benih dunia");
    assert.equal(s.rincian.length, s.dari);
    assert.deepEqual(s.rincian.map((r: any) => r.jenis), ["utama", "pembagian_lipatan", "pembagian_lipatan", "benih_dunia", "benih_dunia"]);
    assert.ok(s.rincian.some((r: any) => /benih dunia 11/.test(r.label)) && s.rincian.some((r: any) => /benih dunia 12/.test(r.label)));
    if (p.sumber === "model") assert.equal(s.lulus, s.dari, `${f}: dipromosikan ⇒ lulus di semua ulangan`);
    assert.deepEqual(p.kestabilan, s);
  }
  assert.equal(k.dunia_sintetis.benih, 20261212, "model akhir tetap dari benih bawaan");
  assert.match(k.promosi.aturan_kestabilan, /dunia sintetis berbenih lain \(11, 12\)/);
  assert.match(k.promosi.aturan_kestabilan, /pembagian blok spasial diputar yang terbukti berbeda/);
  // benih uji berbeda memang memberi ringkasan lintas-benih berbeda (jumlah benih = 1 + uji)
  const lintas = k.temuan.find((t: string) => t.startsWith("Konfigurasi fitur yang DIKIRIM"));
  assert.ok(lintas && /benih dunia 11/.test(lintas) && /benih dunia 12/.test(lintas), "temuan konfigurasi mencatat perbaikan per validasi silang termasuk benih dunia uji");
  // determinisme dengan benih uji yang sama
  const lagi = latihDanEvaluasi(duniaUbin(), meta, { benihDuniaUji: [11, 12], perbandinganSkema: false });
  assert.equal(teksKartu(lagi.kartu), teksKartu(basis.kartu));
  assert.equal(teksArtefak(lagi.artefak), teksArtefak(basis.artefak));
});

test("cakupan interval: tanda terkalibrasi di artefak dan kartu selalu = (kuantil sendiri DAN cakupan ∈ [0,75; 0,85]); keluarga < 20 fasilitas konservatif dan ditandai kuantil global", () => {
  const { kartu, artefak } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  for (const [jenis, bagianKartu] of [["model", "model"], ["aturan", "aturan_ahli"], ["f8", "f8_teralokasi"]] as const) {
    const kal = artefak.konformal[jenis]!;
    for (const [f, c] of Object.entries(kal.cakupanKirim!)) {
      const sendiri = kal.perKeluarga[f as keyof typeof kal.perKeluarga]!.status === "sendiri";
      assert.equal(kal.terkalibrasi![f as keyof typeof kal.terkalibrasi], sendiri && c >= 0.75 - 1e-9 && c <= 0.85 + 1e-9, `${jenis}/${f}`);
    }
    for (const [f, v] of Object.entries(k.cakupan_interval[bagianKartu]) as Array<[string, any]>) {
      assert.equal(v.terkalibrasi, kal.terkalibrasi![f as keyof typeof kal.terkalibrasi], `kartu ${jenis}/${f}`);
      assert.equal(v.kuantil_global, !!kal.perKeluarga[f as keyof typeof kal.perKeluarga]?.jatuhKeGlobal, `${jenis}/${f}: kartu dan artefak sepakat soal kuantil global`);
      assert.equal(v.status_kuantil, kal.perKeluarga[f as keyof typeof kal.perKeluarga]!.status, `${jenis}/${f}`);
      assert.ok(typeof v.galat_baku === "number" || v.galat_baku === null);
    }
  }
  // promosi: tanda cakupan per keluarga = tanda terkalibrasi artefak (kuantil sendiri DAN cakupan di jendela yang sama dengan syarat promosi)
  for (const [f, p] of Object.entries(k.promosi.per_keluarga) as Array<[string, any]>) {
    assert.equal(p.cakupan_terkalibrasi, artefak.konformal.model.terkalibrasi![f as keyof typeof artefak.konformal.model.terkalibrasi] ?? false, f);
    if (artefak.konformal.model.perKeluarga[f as keyof typeof artefak.konformal.model.perKeluarga]?.status !== "sendiri") assert.equal(p.cakupan_terkalibrasi, false, `${f}: keluarga kecil tak pernah terkalibrasi meski cakupannya kebetulan di jendela`);
    else assert.equal(p.cakupan_terkalibrasi, intervalTerkalibrasi(p.cakupan), f);
  }
  assert.deepEqual(k.cakupan_interval.jendela_terkalibrasi, [0.75, 0.85]);
  assert.deepEqual(k.kalibrasi_interval.jendela_terkalibrasi, [0.75, 0.85]);
  assert.deepEqual([k.promosi.ambang.cakupanMin, k.promosi.ambang.cakupanMaks], [0.75, 0.85]);
  assert.deepEqual([AMBANG_PROMOSI.cakupanMin, AMBANG_PROMOSI.cakupanMaks], [0.75, 0.85]);
});

test("interval ada untuk SEMUA 12 keluarga, termasuk yang memakai aturan F8: lebar hingga dan > 0; keluarga data kurang konservatif (≥ global) dan berlabel 'data kurang'; label F8 jelas", () => {
  const { kartu, artefak } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  const f8 = artefak.konformal.f8!;
  assert.deepEqual(Object.keys(f8.perKeluarga).sort(), [...FAMILIES].sort(), "satu entri interval F8 per keluarga (utilitas tak berdata: kuantil global, status tanpa_data)");
  assert.deepEqual(Object.keys(k.kalibrasi_interval.per_keluarga).sort(), [...FAMILIES].sort());
  for (const f of FAMILIES) {
    const e = f8.perKeluarga[f]!;
    assert.ok(Number.isFinite(e.q) && e.q > 0, `${f}: q hingga dan positif`);
    const baris = k.kalibrasi_interval.per_keluarga[f];
    assert.ok(Math.abs(baris.aturan_f8.q - e.q) < 1e-6, `${f}: kartu membulatkan 6 desimal`); assert.equal(baris.aturan_f8.status_kuantil, e.status);
    assert.match(baris.aturan_f8.label, /Interval aturan F8 \(kalibrasi CV\)/);
    const iv = bangunInterval(f8, f, 0.5, artefak.batasAmati!, "aturan_f8");
    assert.equal(iv.label, baris.aturan_f8.label, `${f}: label kartu = label saat dipakai (satu definisi)`);
    if (e.status === "sendiri") assert.ok(["terkalibrasi", "tidak_terkalibrasi"].includes(iv.status), f);
    else {
      assert.ok(e.q >= f8.global.q - 1e-12, `${f}: data kurang tidak pernah lebih sempit daripada global`);
      assert.equal(iv.status, e.status === "tanpa_data" ? "tanpa_data" : "data_kurang"); assert.equal(iv.terkalibrasi, false);
      if (e.status === "konservatif") assert.match(iv.label, /data kurang/);
    }
  }
  // ambang kuantil sendiri = 20 fasilitas (nFasilitasMin): tepat dan tak lebih rendah
  for (const f of FAMILIES) {
    const nFas = k.kalibrasi_interval.per_keluarga[f].n_fasilitas, st = f8.perKeluarga[f]!.status;
    if (nFas >= AMBANG_PROMOSI.nFasilitasMin) assert.equal(st, "sendiri", `${f}: ${nFas} fasilitas → kuantil sendiri`);
    else assert.notEqual(st, "sendiri", `${f}: ${nFas} fasilitas < 20 → konservatif atau tanpa data`);
  }
  assert.ok(FAMILIES.some(f => k.kalibrasi_interval.per_keluarga[f].n_fasilitas >= 20) && FAMILIES.some(f => k.kalibrasi_interval.per_keluarga[f].n_fasilitas > 0 && k.kalibrasi_interval.per_keluarga[f].n_fasilitas < 20), "fixture memuat kedua kasus");
  // sumber interval yang tampil: model hanya untuk keluarga yang dipromosikan, selain itu aturan F8; ringkasan = hitungan status interval yang tampil
  const hitung: Record<string, number> = { terkalibrasi: 0, tidak_terkalibrasi: 0, data_kurang: 0, tanpa_data: 0 };
  for (const f of FAMILIES) {
    const b = k.kalibrasi_interval.per_keluarga[f], promosi = k.promosi.per_keluarga[f];
    assert.equal(b.interval_tampil, promosi?.sumber === "model" ? "model_gbdt" : "aturan_f8", `${f}: sumber interval yang tampil mengikuti keputusan promosi`);
    assert.equal(b.status_promosi, promosi?.status ?? "tanpa_data", f);
    hitung[b.interval_tampil === "model_gbdt" ? b.model.status : b.aturan_f8.status]++;
  }
  const r = k.kalibrasi_interval.ringkasan_interval_tampil;
  assert.equal(r.terkalibrasi + r.tidak_terkalibrasi + r.data_kurang + r.tanpa_data, 12);
  assert.deepEqual({ terkalibrasi: r.terkalibrasi, tidak_terkalibrasi: r.tidak_terkalibrasi, data_kurang: r.data_kurang, tanpa_data: r.tanpa_data }, hitung);
});

test("kuantil konformal di artefak = kalibrasiKlaster atas residu luar-lipatan metode yang bersangkutan (model, aturan ahli, F8 memakai residunya sendiri; level dari jumlah fasilitas)", () => {
  const { artefak, evaluasi, dataset } = hasilDasar();
  const S = dataset.sampel, fam = S.map(s => s.family as string), fas = S.map(s => `${s.family}|${s.fasilitasId}`);
  const sendiri = keluargaKuantilSendiri(S);
  const cek = (nama: "model" | "aturan" | "f8", metode: MetodeEval) => {
    const res = S.map((s, i) => Math.abs(s.y - evaluasi.mentah.prediksiY[metode][i]));
    const kal = kalibrasiKlaster(res, fam, fas, 0.2, sendiri, FAMILIES), art = artefak.konformal[nama]!;
    assert.ok(Math.abs(art.global.q - kal.global.q) < 1e-8, `${nama}: global`);
    assert.equal(art.global.nFasilitas, 60);
    for (const f of FAMILIES) {
      const e = art.perKeluarga[f]!, h = kal.perKelompok[f]!;
      assert.ok(Math.abs(e.q - h.q) < 1e-8, `${nama}/${f}: q`); assert.equal(e.status, h.status, `${nama}/${f}`); assert.equal(e.nFasilitas, h.nKlaster, `${nama}/${f}`);
      if (h.level !== null) assert.ok(Math.abs((e.level as number) - h.level) < 1e-8, `${nama}/${f}: level`);
    }
  };
  cek("model", artefak.konfigurasi === "dasar" ? "gbdt_dasar" : "gbdt_dasar_teori"); cek("aturan", "aturan_ahli"); cek("f8", "f8_teralokasi");
  // residu tiap sumber berbeda, jadi uji ini gagal bila sumbernya tertukar
  const q = (n: "model" | "aturan" | "f8") => artefak.konformal[n]!.global.q;
  assert.ok(q("f8") !== q("aturan") && q("model") !== q("aturan") && q("model") !== q("f8"));
});

test("kartu jujur soal benchmark sintetis: ringkasan awam, jenis bukti (metodologi), apa yang TIDAK dibuktikan, dan syarat promosi pada data nyata dari OPD", () => {
  const { kartu } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  const j = k.kejujuran_benchmark;
  assert.match(k.pernyataan_wajib, /BENCHMARK SINTETIS/);
  assert.match(j.ringkasan_awam, /BUATAN/); assert.match(j.ringkasan_awam, /benchmark sintetis/); assert.match(j.ringkasan_awam, /bukan.*nyata di Kendal/);
  assert.match(j.ringkasan_awam, /dinas pemilik layanan/);
  assert.match(j.jenis_bukti, /METODOLOGI/); assert.match(j.jenis_bukti, /BUKAN bukti kinerja pada data pemakaian nyata/);
  assert.ok(j.bukti_yang_diberikan.length >= 3 && j.bukti_yang_diberikan.every((t: string) => t.length > 40));
  assert.ok(j.bukti_yang_tidak_diberikan.some((t: string) => /Tidak ada bukti bahwa model maupun hitungan F8 akurat pada pemakaian nyata/.test(t)));
  assert.ok(j.syarat_promosi_pada_data_nyata.length >= 4);
  assert.ok(j.syarat_promosi_pada_data_nyata.some((t: string) => /dinas pemilik layanan/.test(t)) && j.syarat_promosi_pada_data_nyata.some((t: string) => /20 fasilitas/.test(t)) && j.syarat_promosi_pada_data_nyata.some((t: string) => /sebelas syarat promosi/.test(t)));
  assert.ok(j.syarat_promosi_pada_data_nyata.some((t: string) => /tidak boleh dilatih pada data sintetis lalu diklaim untuk Kendal/.test(t)));
  assert.ok(j.penggunaan_untuk_kebijakan.some((t: string) => /Jangan mengutip angka model/.test(t)));
  // tak ada klaim kinerja nyata di bagian yang menyebut "bukti"
  assert.ok(!/akurat di Kendal|terbukti akurat|tepat untuk Kendal(?!\.| \(|,| bahwa)/.test(JSON.stringify(j.bukti_yang_diberikan)));
});

test("kalibrasi interval bersarang di kartu: cakupan pada kecamatan baru memenuhi 80 % dalam toleransi sampling; interval diukur pada bentuk yang tampil (batasAmati, bukan 1,1)", () => {
  const { kartu, artefak } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  const kal = k.kalibrasi_interval;
  assert.match(kal.skema, /BERSARANG/); assert.equal(kal.unit_independen, "fasilitas");
  assert.equal(kal.batas_amati, artefak.batasAmati);
  assert.ok(artefak.batasAmati! > 1.1 && artefak.batasAmati! <= 1.25, `batasAmati ${artefak.batasAmati}`);
  for (const sumber of ["model_terkirim", "aturan_f8", "aturan_ahli"] as const) {
    const c = kal.keseluruhan[sumber];
    assert.ok(c.cakupan > 0.7 && c.cakupan <= 1, `${sumber}: cakupan ${c.cakupan}`);
    assert.ok(c.galat_baku > 0 && c.selang_95[0] <= c.cakupan && c.cakupan <= c.selang_95[1]);
    assert.equal(c.klaster_galat_baku, "kecamatan");
    assert.equal(c.memenuhi_nominal_dalam_toleransi, c.cakupan + 1.96 * c.galat_baku >= 0.8, sumber);
    assert.ok(c.memenuhi_nominal_dalam_toleransi, `${sumber}: cakupan ${c.cakupan} ± ${c.galat_baku} tidak memenuhi 80 % dalam toleransi sampling`);
  }
  // per keluarga dan sumber: tanda "memenuhi nominal dalam toleransi" = cakupan + 1,96 × galat baku ≥ 0,80 (null bila galat baku tak dapat dihitung)
  let diperiksa = 0, tanpaSe = 0;
  for (const f of FAMILIES) for (const s of ["model", "aturan_f8", "aturan_ahli_2sfca"] as const) {
    const c = kal.per_keluarga[f][s];
    if (c.cakupan === null) { assert.equal(c.memenuhi_nominal_dalam_toleransi, null, `${f}/${s}`); continue; }
    // keluarga kecil (T3): tanpa galat baku, tetapi memakai selang Wilson; "memenuhi nominal" = batas atas selang ≥ 0,80
    if (c.galat_baku === null) { assert.equal(c.metode_selang, "wilson", `${f}/${s}`); assert.equal(c.memenuhi_nominal_dalam_toleransi, c.selang_95[1] >= 0.8, `${f}/${s}`); tanpaSe++; continue; }
    diperiksa++;
    assert.equal(c.memenuhi_nominal_dalam_toleransi, c.cakupan + 1.96 * c.galat_baku >= 0.8, `${f}/${s}`);
    assert.ok(c.selang_95[0] <= c.cakupan + 1e-9 && c.cakupan <= c.selang_95[1] + 1e-9, `${f}/${s}: selang memuat cakupan`);
  }
  // T3: galat baku sadar-klaster hanya untuk jenis layanan ≥ 20 fasilitas (di fixture: pendidikan × tiga sumber); jenis kecil memakai selang Wilson tanpa galat baku
  assert.ok(diperiksa >= 3 && tanpaSe >= 3, `ada keluarga dengan galat baku (${diperiksa}) dan keluarga kecil dengan selang Wilson (${tanpaSe})`);
  // jepit di 1,1 (bentuk lama) memuat lebih sedikit sampel karena sebagian y > 1,1
  assert.ok(kal.penjepitan.bagian_sampel_di_atas_batas_pakai > 0);
  for (const m of ["model", "f8_teralokasi", "aturan_ahli"] as const) assert.ok(kal.penjepitan.cakupan_bila_dijepit_1_1[m] < kal.keseluruhan[m === "model" ? "model_terkirim" : m === "f8_teralokasi" ? "aturan_f8" : "aturan_ahli"].cakupan, `${m}: penjepitan di 1,1 menurunkan cakupan`);
  // setiap lipatan: kalibrasi dari semua sampel di luar lipatan uji
  assert.equal(kal.per_lipatan.length, 5);
  for (const l of kal.per_lipatan) { assert.equal(l.n_residu_kalibrasi + l.n_uji, 1440); assert.ok(l.n_fasilitas_kalibrasi >= 4); }
  assert.match(k.validasi.skema, /BERSARANG/);
  assert.match(k.target.interval, /BERSARANG/); assert.match(k.target.interval, /jumlah FASILITAS/);
});

test("fitur: tak ada fitur nol-varians pada data latih; durasi jam tidak menjadi fitur dan alasannya tercatat", () => {
  const { kartu } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  assert.deepEqual(k.model.fitur_nol_varians, []);
  assert.ok(!NAMA_DASAR.includes("durasi_jam"));
  assert.ok(!k.model.fitur_dasar.includes("durasi_jam"));
  assert.ok(k.model.fitur_dibuang.some((x: any) => x.nama === "durasi_jam" && /nol varians/.test(x.alasan)));
  assert.ok(k.model.apa_yang_dipelajari.length >= 3 && k.model.apa_yang_dipelajari.every((t: string) => t.length > 20));
  assert.ok(k.model.apa_yang_dipelajari.some((t: string) => /bukan perilaku pemakaian nyata Kendal/.test(t)));
  assert.ok(!k.ablasi.hapus_kelompok.some((g: any) => g.kelompok === "jam_buka"));
});

test("kesesuaian F8: kartu mencatat selisih median dan korelasi model-F8 per keluarga; keluarga dipromosikan memenuhi ambang", () => {
  const { kartu } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu));
  assert.equal(k.kesesuaian_f8.ambang_selisih_median, 0.15);
  for (const [f, p] of Object.entries(k.promosi.per_keluarga) as Array<[string, any]>) {
    if (p.sumber === "model") assert.ok(k.kesesuaian_f8.per_keluarga[f].medianSelisih <= 0.15 + 1e-9, `${f} dipromosikan tetapi bertentangan dengan F8`);
  }
  for (const v of Object.values(k.kesesuaian_f8.per_keluarga) as any[]) assert.ok(v.n > 0 && v.medianSelisih >= 0);
});

test("klaim cakupan di kartu (T3): unit uji < 5 → 'tak terhitung' beserta alasan (tanpa cakupan, galat baku, selang); keluarga kecil → selang Wilson; tak ada '± 0 poin' di mana pun; kartu, artefak, dan label sepakat", () => {
  const { kartu, artefak } = hasilDasar();
  const teks = teksKartu(kartu), k = JSON.parse(teks);
  const kal = k.kalibrasi_interval;
  assert.equal(kal.ambang_n_min, 5); assert.match(kal.aturan_klaim_cakupan, /sedikitnya 5 unit uji independen/); assert.match(kal.aturan_klaim_cakupan, /tak terhitung/); assert.match(kal.aturan_klaim_cakupan, /Wilson/);
  // tak ada presisi palsu: galat baku tepat 0 tak muncul di bidang angka mana pun, dan tak ada label rentang yang menulis "± 0 poin" (teks aturan boleh MENYEBUT contoh yang dihindari)
  const galatNol: string[] = [];
  const telusuri = (v: unknown, jejak: string): void => {
    if (Array.isArray(v)) v.forEach((x, i) => telusuri(x, `${jejak}[${i}]`));
    else if (v && typeof v === "object") for (const [kk, x] of Object.entries(v as Record<string, unknown>)) { if ((kk === "galat_baku" || kk === "cakupanSe") && x === 0) galatNol.push(`${jejak}.${kk}`); telusuri(x, `${jejak}.${kk}`); }
  };
  telusuri(k, "kartu"); telusuri(JSON.parse(teksArtefak(artefak)), "artefak");
  assert.deepEqual(galatNol, [], "tak ada galat baku tepat 0 di kartu maupun artefak");
  for (const f of FAMILIES) for (const b of ["model", "aturan_f8", "aturan_ahli_2sfca"] as const) assert.ok(!/± 0 poin|100 % ± 0/.test(kal.per_keluarga[f][b].label), `label ${f}/${b} tanpa presisi palsu`);
  const nFas = (f: string) => new Set(hasilDasar().dataset.sampel.filter(s => s.family === f).map(s => s.fasilitasId)).size;
  const sumber: Array<["model" | "aturan_f8" | "aturan_ahli_2sfca", "model" | "f8" | "aturan"]> = [["model", "model"], ["aturan_f8", "f8"], ["aturan_ahli_2sfca", "aturan"]];
  let tak = 0, wilson = 0, normal = 0;
  for (const f of FAMILIES) for (const [bagian, jenis] of sumber) {
    const c = kal.per_keluarga[f][bagian], kk = artefak.konformal[jenis === "f8" ? "f8" : jenis === "aturan" ? "aturan" : "model"]!, id = `${f}/${bagian}`;
    assert.equal(c.ambang_n_min, 5, id); assert.equal(typeof c.cakupan_dapat_diklaim, "boolean", id);
    if (nFas(f) === 0) { assert.equal(c.cakupan_dapat_diklaim, false, id); assert.equal(c.cakupan, null, id); assert.match(c.alasan_tak_terhitung, /Tidak ada kasus uji/, id); assert.equal(c.cakupan_mentah, null, id); continue; }
    assert.equal(c.cakupan_dapat_diklaim, kk.cakupanDapatDiklaim![f as keyof typeof kk.cakupanDapatDiklaim], `${id}: kartu = artefak`);
    assert.equal(c.n_unit_uji, kk.nUnitUji![f as keyof typeof kk.nUnitUji], `${id}: unit uji kartu = artefak`);
    assert.equal(typeof c.cakupan_mentah, "number", id);
    if (!c.cakupan_dapat_diklaim) {
      tak++;
      assert.ok(c.n_unit_uji < 5, id);
      assert.deepEqual([c.cakupan, c.galat_baku, c.selang_95, c.memenuhi_nominal_dalam_toleransi, c.metode_selang], [null, null, null, null, null], `${id}: tak terhitung tak membawa angka`);
      assert.match(c.alasan_tak_terhitung, new RegExp(`^Hanya ${c.n_unit_uji} fasilitas uji; cakupan baru dihitung bila ada sedikitnya 5 unit uji independen`), id);
      assert.match(c.label, /tak terhitung: hanya \d+ fasilitas uji \(minimal 5\)/, id);
      assert.equal(c.terkalibrasi, false, id); assert.equal(c.status, "data_kurang", id);
    } else {
      assert.ok(c.n_unit_uji >= 5, id); assert.equal(c.alasan_tak_terhitung, null, id);
      assert.equal(c.cakupan, c.cakupan_mentah, `${id}: cakupan yang diklaim = angka terukur`);
      assert.ok(c.selang_95[1] > c.selang_95[0], `${id}: selang tidak selebar nol`);
      assert.ok(["kecamatan", "fasilitas"].includes(c.klaster_galat_baku), id);
      if (c.metode_selang === "wilson") { wilson++; assert.equal(c.galat_baku, null, id); assert.equal(c.memenuhi_nominal_dalam_toleransi, c.selang_95[1] >= 0.8, id); }
      else { normal++; assert.equal(c.metode_selang, "klaster_normal", id); assert.ok(c.galat_baku > 0, id); assert.ok(nFas(f) >= 20, `${id}: galat baku klaster hanya untuk keluarga besar`); }
      if (nFas(f) < 20) assert.equal(c.metode_selang, "wilson", `${id}: keluarga kecil selalu Wilson`);
    }
    // label kartu = label saat dipakai (satu definisi)
    assert.equal(c.label, bangunInterval(kk, f, 0.5, artefak.batasAmati!, jenis === "model" ? "model_gbdt" : jenis === "f8" ? "aturan_f8" : "aturan_2sfca").label, id);
  }
  assert.ok(tak >= 15 && wilson >= 6 && normal >= 1, `tak terhitung ${tak}, Wilson ${wilson}, klaster normal ${normal}`);
  // ringkasan: jumlah keluarga yang rentang tampilnya tak punya angka cakupan; status interval tetap lima kosakata lama
  const r = kal.ringkasan_interval_tampil;
  const hitung = FAMILIES.filter(f => { const b = kal.per_keluarga[f]; return !(b.interval_tampil === "model_gbdt" ? b.model : b.aturan_f8).cakupan_dapat_diklaim; }).length;
  assert.equal(r.cakupan_tak_terhitung, hitung); assert.ok(r.cakupan_tak_terhitung >= 5);
  assert.equal(r.terkalibrasi + r.tidak_terkalibrasi + r.data_kurang + r.tanpa_data, 12);
  // bidang lama dan tanda di promosi/perbandingan/cakupan_interval ikut sepakat
  for (const f of FAMILIES) {
    const p = k.promosi.per_keluarga[f];
    if (p) assert.equal(p.cakupan_dapat_diklaim, kal.per_keluarga[f].model.cakupan_dapat_diklaim, `promosi/${f}`);
    const pb = k.perbandingan.per_keluarga[f];
    if (pb) { assert.equal(pb.cakupan_dapat_diklaim, kal.per_keluarga[f].model.cakupan_dapat_diklaim, `perbandingan/${f}`); assert.equal(pb.n_unit_uji, kal.per_keluarga[f].model.n_unit_uji, `perbandingan/${f}`); }
    for (const [nama, bagian] of [["model", "model"], ["aturan_ahli", "aturan_ahli_2sfca"], ["f8_teralokasi", "aturan_f8"]] as const) {
      const lama = k.cakupan_interval[nama][f];
      if (!lama) continue;
      assert.equal(lama.cakupan_dapat_diklaim, kal.per_keluarga[f][bagian].cakupan_dapat_diklaim, `cakupan_interval/${nama}/${f}`);
      assert.equal(lama.cakupan, kal.per_keluarga[f][bagian].cakupan, `cakupan_interval/${nama}/${f}`);
      assert.equal(lama.galat_baku, kal.per_keluarga[f][bagian].galat_baku, `cakupan_interval/${nama}/${f}`);
    }
  }
  // contoh yang dikeluhkan peninjau: kebencanaan (2 fasilitas di fixture) tak lagi "100 % ± 0 poin"
  const bc = kal.per_keluarga.kebencanaan.aturan_f8;
  assert.equal(bc.cakupan_dapat_diklaim, false); assert.equal(bc.cakupan, null); assert.equal(bc.galat_baku, null); assert.equal(bc.n_unit_uji, 2);
  assert.match(k.temuan.find((t: string) => /Cakupan interval 80% pada validasi silang BERSARANG/.test(t)), /tak terhitung bila unit ujinya < 5/);
});

test("kartu memuat skema lipatan (T5): blok menyatu, penyangga beserta dasarnya, retensi, pendamping; angka kartu = hasil evaluasi; keterbatasan jujur", () => {
  const { kartu, evaluasi } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu)), sk = k.skema_lipatan, e = evaluasi.skemaLipatan;
  assert.equal(sk.strategi, "spasial"); assert.equal(sk.penyangga.diminta, "otomatis"); assert.equal(sk.penyangga.km_berlaku, e.penyanggaKm);
  assert.equal(sk.jumlah_blok, 5); assert.equal(sk.blok.length, 5);
  assert.deepEqual(sk.blok.map((b: any) => b.kecamatan), evaluasi.lipatan.map(l => l.kecamatanUji));
  assert.deepEqual(sk.pendamping.per_blok, e.blokPendamping);
  assert.match(sk.pendamping.aturan, /blok terdekat/);
  assert.deepEqual(sk.penyangga.kisi_km, [0, 1.5, 3, 4.5, 6, 7.5, 9]);
  assert.equal(sk.penyangga.min_fraksi_latih, 0.2);
  // dasar penyangga: jangkauan fitur diturunkan dari parameter dunia (bukan dipilih menurut hasil), dan alasannya tertulis
  assert.equal(sk.penyangga.acuan_jangkauan_fitur.radius_fitur_menit, 30);
  assert.ok(Math.abs(sk.penyangga.acuan_jangkauan_fitur.km_garis_lurus - PENYANGGA_KM_ACUAN) < 1e-5 && Math.abs(PENYANGGA_KM_ACUAN - (28 * 25) / (60 * 1.3)) < 1e-9);
  assert.match(sk.penyangga.dasar, /≤ 30 menit/); assert.match(sk.penyangga.dasar, /8,97 km garis lurus/); assert.match(sk.penyangga.dasar, /SETIAP model validasi silang/);
  assert.match(sk.penyangga.dasar, /tidak dapat dipakai pada dunia seluas Kendal/);
  // retensi: tak naik terhadap penyangga; pilihan = nilai kisi terbesar yang masih memenuhi syarat
  const r = sk.penyangga.retensi_per_kisi as any[];
  assert.equal(r.length, 7);
  for (let i = 1; i < r.length; i++) assert.ok(r[i].fraksi_min <= r[i - 1].fraksi_min + 1e-9, "retensi tak naik");
  const terpilih = r.find(x => x.km === sk.penyangga.km_berlaku), lebih = r.find(x => x.km > sk.penyangga.km_berlaku);
  assert.ok(terpilih && terpilih.fraksi_min >= 0.2 - 1e-9, "pilihan memenuhi syarat retensi");
  if (lebih) assert.ok(lebih.fraksi_min < 0.2, "nilai kisi berikutnya melanggar syarat retensi, jadi pilihan = terbesar");
  assert.deepEqual([sk.penyangga.retensi_berlaku.n_fasilitas_min, sk.penyangga.retensi_berlaku.n_fasilitas_total], [terpilih.n_fasilitas_min, 60]);
  // kekompakan dilaporkan apa adanya (fixture segaris: blok kecil menyatu, kotak pembatas tak menimpa)
  assert.equal(sk.kekompakan.menyatu, e.kekompakan.semuaMenyatu); assert.equal(sk.kekompakan.kotak_pembatas_tumpang_tindih, e.kekompakan.pasanganKotakTumpangTindih);
  // per lipatan di kalibrasi interval membawa info penyangga
  for (const l of k.kalibrasi_interval.per_lipatan) assert.ok(l.n_fasilitas_latih > 0 && l.n_fasilitas_penyangga >= 0 && Number.isInteger(l.blok_pendamping), `lipatan ${l.lipatan}`);
  // teks skema dan keterbatasan jujur dan konsisten dengan angka
  assert.match(k.validasi.skema, /BLOK SPASIAL/); assert.match(k.validasi.skema, new RegExp(`${String(e.penyanggaKm).replace(".", ",")} km`));
  assert.match(k.kalibrasi_interval.skema, /WILAYAH BARU/);
  assert.match(k.validasi.keterbatasan_kebocoran, /TIDAK hilang/); assert.match(k.validasi.keterbatasan_kebocoran, /pesimistis untuk fasilitas baru yang berdekatan/);
  assert.match(k.validasi.keterbatasan_kebocoran, /korelasi spasial antar kecamatan bertetangga tidak dimodelkan/);
  assert.match(k.model.model_akhir.skema, /WILAYAH BARU/);
  assert.ok(k.kejujuran_benchmark.bukti_yang_diberikan.some((t: string) => /blok kecamatan yang kompak/.test(t) && /penyangga/.test(t) && /sisa kebocoran tepi masih mungkin/.test(t)));
});

test("perbandingan skema lipatan di kartu (T5): 'sebelum' = skema lama dihitung ulang pada data yang sama, 'sesudah' = validasi silang utama; selisih benar; F8 tak berubah; kepekaan penyangga; keputusan satu validasi tidak sama dengan keputusan akhir", () => {
  const { kartu, evaluasi, dataset, artefak } = hasilDasar();
  const k = JSON.parse(teksKartu(kartu)), pb = k.perbandingan_skema_lipatan;
  assert.equal(pb.tersedia, true);
  const baris = new Map<string, any>(pb.baris.map((b: any) => [b.kunci, b]));
  for (const kunci of ["sebelum_serakah", "spasial_tanpa_penyangga", "sesudah_dikirim"]) assert.ok(baris.has(kunci), kunci);
  const metode = artefak.konfigurasi === "dasar" ? "gbdt_dasar" : "gbdt_dasar_teori";
  assert.equal(pb.metode_model, metode);
  const sesudah = baris.get("sesudah_dikirim"), sebelum = baris.get("sebelum_serakah");
  assert.equal(pb.kunci_sesudah, "sesudah_dikirim"); assert.equal(pb.kunci_sebelum, "sebelum_serakah");
  assert.equal(sesudah.strategi, "spasial"); assert.equal(sesudah.penyangga_km, evaluasi.skemaLipatan.penyanggaKm);
  assert.ok(Math.abs(sesudah.keseluruhan.model_terkirim.mae - evaluasi.keseluruhan[metode].mae) < 1e-6);
  assert.ok(Math.abs(sesudah.keseluruhan.model_terkirim.cakupan - (evaluasi.keseluruhan[metode].cakupan as number)) < 1e-6);
  // 'sebelum' = hitung ulang skema lama pada dataset yang sama: angkanya harus sama dengan jalankanEvaluasi lama
  const lama = jalankanEvaluasi(dataset, { ablasi: false, strategiLipatan: "serakah", penyanggaKm: 0 });
  assert.equal(sebelum.strategi, "serakah"); assert.equal(sebelum.penyangga_km, 0);
  assert.ok(Math.abs(sebelum.keseluruhan.model_terkirim.mae - lama.keseluruhan[metode].mae) < 1e-6);
  assert.ok(Math.abs(sebelum.keseluruhan.model_terkirim.cakupan - (lama.keseluruhan[metode].cakupan as number)) < 1e-6);
  assert.ok(Math.abs(sebelum.keseluruhan.model_terkirim.lebar_rata - (lama.keseluruhan[metode].lebarRata as number)) < 1e-6);
  assert.equal(sebelum.keseluruhan.gbdt_dasar_mae, Math.round(lama.keseluruhan.gbdt_dasar.mae * 1e6) / 1e6);
  // F8 tidak dilatih: MAE persis sama; aturan ahli juga (kebocoran hanya dapat memengaruhi yang dilatih dari label)
  assert.equal(sebelum.keseluruhan.f8_teralokasi.mae, sesudah.keseluruhan.f8_teralokasi.mae); assert.equal(pb.selisih_sesudah_vs_sebelum.keseluruhan.f8_teralokasi.mae, 0);
  assert.equal(pb.selisih_sesudah_vs_sebelum.keseluruhan.aturan_ahli.mae, 0);
  // selisih = sesudah − sebelum
  const s = pb.selisih_sesudah_vs_sebelum.keseluruhan.model_terkirim;
  assert.ok(Math.abs(s.mae - (sesudah.keseluruhan.model_terkirim.mae - sebelum.keseluruhan.model_terkirim.mae)) < 2e-6);
  assert.ok(Math.abs(s.mae_relatif - s.mae / sebelum.keseluruhan.model_terkirim.mae) < 1e-5);
  assert.ok(Math.abs(s.cakupan_poin - (sesudah.keseluruhan.model_terkirim.cakupan - sebelum.keseluruhan.model_terkirim.cakupan)) < 2e-6);
  const unggul = (r: any) => (r.keseluruhan.f8_teralokasi.mae - r.keseluruhan.model_terkirim.mae) / r.keseluruhan.f8_teralokasi.mae;
  assert.ok(Math.abs(pb.selisih_sesudah_vs_sebelum.keunggulan_model_atas_f8.sebelum - unggul(sebelum)) < 1e-5 && Math.abs(pb.selisih_sesudah_vs_sebelum.keunggulan_model_atas_f8.sesudah - unggul(sesudah)) < 1e-5);
  // baris kepekaan: berurut menurut penyangga naik (setelah 'sebelum'), memuat 3, 6, 9 km kecuali yang sama dengan penyangga terkirim, retensi tak naik
  const urut = pb.baris.filter((b: any) => b.kunci !== "sebelum_serakah");
  const km = urut.map((b: any) => (b.layak ? b.penyangga_km : b.penyangga_diminta_km));
  assert.deepEqual(km, [...km].sort((a: number, b: number) => a - b), "baris berurut menurut penyangga");
  for (const target of [3, 6, 9]) assert.ok(km.includes(target) || target === sesudah.penyangga_km, `kepekaan ${target} km`);
  const retensi = urut.filter((b: any) => b.layak).map((b: any) => b.retensi.fraksi_min);
  for (let i = 1; i < retensi.length; i++) assert.ok(retensi[i] <= retensi[i - 1] + 1e-9, "retensi tak naik terhadap penyangga");
  // keputusan satu validasi bukan keputusan akhir: kartu menyebutnya, dan keputusan akhir tak pernah lebih longgar daripada keputusan satu validasi skema yang dikirim
  assert.match(pb.catatan, /BUKAN keputusan akhir/);
  const ulangSatu = putuskanPromosiSemua(dataset, evaluasi, metode);
  for (const [f, v] of Object.entries(sesudah.per_keluarga) as Array<[string, any]>) {
    assert.ok(["dipromosikan", "aturan", "data_kurang"].includes(v.keputusan_satu_validasi), f); assert.ok(Array.isArray(v.syarat_gagal));
    const p = k.promosi.per_keluarga[f];
    if (v.keputusan_satu_validasi !== "dipromosikan") assert.notEqual(p?.status, "dipromosikan", `${f}: tak lolos pada satu validasi silang ⇒ tak dipromosikan`);
    assert.equal(v.keputusan_satu_validasi, (ulangSatu as Record<string, { status: string } | undefined>)[f]?.status ?? null, `${f}: keputusan satu validasi di kartu = hitung ulang dari evaluasi utama`);
    if (p?.status === "dipromosikan") assert.equal(v.keputusan_satu_validasi, "dipromosikan", f);
  }
  assert.deepEqual(pb.lolos_satu_validasi.sesudah, Object.entries(sesudah.per_keluarga).filter(([, v]: [string, any]) => v.keputusan_satu_validasi === "dipromosikan").map(([f]) => f));
  assert.deepEqual(pb.lolos_satu_validasi.sebelum, Object.entries(sebelum.per_keluarga).filter(([, v]: [string, any]) => v.keputusan_satu_validasi === "dipromosikan").map(([f]) => f));
  // temuan tertulis memakai angka kartu yang sama
  const t = k.temuan.find((x: string) => /KEBOCORAN TEPI VALIDASI SILANG/.test(x)) as string;
  assert.ok(t, "temuan tentang kebocoran tepi ada");
  for (const angka of [dk(sebelum.keseluruhan.model_terkirim.mae, 4), dk(sesudah.keseluruhan.model_terkirim.mae, 4), dk(sebelum.keseluruhan.f8_teralokasi.mae, 4)]) assert.ok(t.includes(angka), `temuan memuat ${angka}`);
  assert.match(t, /tidak boleh dikutip/);
  assert.match(t, /komponen terpisah per blok \d(\+\d)+ → \d(\+\d)+; pasangan kotak pembatas bertumpuk \d+ → \d+/, "temuan melaporkan kekompakan terukur (bukan hanya klaim 'menyatu')");
  // temuan promosi: daftar lolos per baris perbandingan + hasil nol keluarga dinyatakan terang
  const tl = k.temuan.find((x: string) => /Keluarga yang lolos semua syarat yang dapat dinilai pada SATU validasi silang/.test(x)) as string;
  assert.ok(tl, "temuan daftar lolos per baris ada"); assert.match(tl, /Menurut baris perbandingan \(satu validasi silang per baris\): serakah tanpa penyangga → /);
  for (const r of pb.baris.filter((x: any) => x.layak && x.strategi !== "serakah")) assert.ok(tl.includes(`blok spasial ${String(r.penyangga_km).replace(".", ",")} km → `), `baris ${r.kunci} ada di temuan`);
  const nProm = k.promosi.ringkasan.dipromosikan as number;
  if (nProm === 0) { assert.ok(k.temuan.some((x: string) => /^Tidak ada keluarga yang lolos \(0 dari \d+\): permainan memakai hitungan F8 teralokasi untuk semua keluarga/.test(x))); assert.ok(!k.temuan.some((x: string) => /^Hampir tak ada keluarga yang lolos/.test(x))); }
  assert.ok(k.temuan.some((x: string) => /Kepekaan terhadap penyangga/.test(x)) && k.temuan.some((x: string) => /LEBIH KECIL daripada jangkauan fitur/.test(x)));
});

// ---- skrip ujung ke ujung ----
const akar = fileURLToPath(new URL("../../../../../../../", import.meta.url));
const skrip = join(akar, "scripts", "latih-model-permainan.ts");

test("skrip pelatihan: dua kali jalan pada berkas dunia yang sama menghasilkan byte identik; berkas dunia tak ada → kode 2", () => {
  const tmp = mkdtempSync(join(tmpdir(), "latih-ml-"));
  try {
    const dunia = join(tmp, "dunia.json");
    writeFileSync(dunia, JSON.stringify(buatDuniaBerkas()));
    const jalan = (keluar: string) => spawnSync(process.execPath, [skrip, "--dunia", dunia, "--keluar", join(tmp, keluar)], { encoding: "utf8", cwd: akar });
    const r1 = jalan("a"), r2 = jalan("b");
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(r2.status, 0, r2.stderr);
    for (const nama of ["model-pemakaian.v1.json", "kartu-model.v1.json"]) {
      const x = readFileSync(join(tmp, "a", nama)), y = readFileSync(join(tmp, "b", nama));
      assert.ok(x.equals(y), `${nama} tidak identik`);
    }
    const kartu = JSON.parse(readFileSync(join(tmp, "a", "kartu-model.v1.json"), "utf8"));
    assert.equal(kartu.data.berkas, "dunia.json");
    assert.match(r1.stdout, /Skema lipatan: spasial, penyangga [\d.]+ km/);
    assert.match(r1.stdout, /Sebelum \(serakah, tanpa penyangga\) -> sesudah \(blok kompak \+ penyangga\): MAE model [\d.]+ -> [\d.]+/);
    assert.match(r1.stdout, /Lolos semua syarat pada satu validasi silang: sebelum \[.*\] -> sesudah \[.*\]/);
    assert.equal(kartu.perbandingan_skema_lipatan.tersedia, true); assert.equal(kartu.skema_lipatan.strategi, "spasial");
    assert.match(kartu.data.sha256, /^[0-9a-f]{64}$/);
    assert.match(kartu.versi_kode.ml, /^[0-9a-f]{64}$/);
    assert.match(kartu.versi_kode.mesin, /^[0-9a-f]{64}$/);
    const hilang = spawnSync(process.execPath, [skrip, "--dunia", join(tmp, "tidak-ada.json"), "--keluar", join(tmp, "c")], { encoding: "utf8", cwd: akar });
    assert.equal(hilang.status, 2);
    assert.match(hilang.stderr, /berkas dunia tidak ada/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
