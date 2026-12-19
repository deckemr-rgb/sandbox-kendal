// Uji EMAS ekonomi proyek (F16 kapasitas berantai, F17 biaya dan manfaat, F17b umur ekonomis, F18 rantai dampak): angka ditulis ulang dari definisi dengan hitungan tangan
// (skrip bebas yang tidak mengimpor mesin), bukan disalin dari keluaran mesin. Ditulis setelah uji mutasi mandiri peninjau independen (R11) menunjukkan mutan yang selamat:
//   G1 (rampa memakai k+1), G3 (diskonto memakai eksponen -(i+1)), G6 (lantai pengali skala 0,35 → 0,01), G7 (jeda kanal diabaikan),
//   G11 (tambahan kapasitas pangkat tanpa mengurangi nilai acuan), G12 (biaya operasi dibagi 2). Tiap uji menyebut mutan yang dibunuhnya.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { KanalDampak, MasukanSistem } from "./dampak-tipe.ts";
import { DISKONTO, KUNCI_DISKONTO, hitungEkonomi, rantaiKanal } from "./dampak-turunan.ts";
import {
  HORIZON_EKONOMI_MAKS_TAHUN, HORIZON_PEMBANDING_TAHUN, KUNCI_UMUR, UMUR_EKONOMIS_MAKS_TAHUN, batasiHorizon, batasiUmur, horizonDariUmur, jedaSampaiOperasi, nilaiEkonomi, operasiPertama,
} from "./ekonomi-proyek.ts";
import { FAKTOR_BIAYA_MIN, RHO_MAKS, type Ambil, ambilSkenario, daftarParameter, pengaliBiayaProyek, pengaliBiayaSkala, simulasiSistem, tambahKapasitas } from "./proyek-umum.ts";
import { aksiMini, dekat, efekBiayaSatuan, efekKapasitas, kondisi, proyekMini, rentangNb, tetapNb, templatMini } from "./uji-bantu.ts";

const M: MasukanSistem = { tahunAwal: 2026, horizon: 8, skenario: "dasar" };
const dasar = ambilSkenario("dasar");

// ---- G3: diskonto ----------------------------------------------------------------------------------------------------------------------------------------------------------------

test("hitungEkonomi: nilai kini manfaat dan biaya (hitung tangan); tahun 0 tidak didiskon, tahun i dikalikan (1+r)^-i (mutan G3: eksponen -(i+1) mengubah nilai kini walau rasio tetap)", () => {
  // tanpa proyek tiap tahun: 1.000.000 tertangani dan 1.000.000 tertahan, biaya sistem 100 = alternatif 100 ⇒ biaya pengguna 2×10^8 ribu
  // dengan proyek: tahun 0 sama (hanya membangun, biaya 50); tahun 1–2: 2.000.000 tertangani pada biaya 50 ⇒ 10^8 ribu ⇒ manfaat (2×10^8 − 10^8) ÷ 10^6 = Rp100 miliar per tahun
  const tanpa = [0, 1, 2].map(i => kondisi(2026 + i, { tertangani: 1e6, tertahan: 1e6, biayaPerSatuanLayanan: 100 }));
  const dengan = [
    kondisi(2026, { tertangani: 1e6, tertahan: 1e6, biayaPerSatuanLayanan: 100, biayaKonstruksiMiliar: 50 }),
    kondisi(2027, { tertangani: 2e6, tertahan: 0, biayaPerSatuanLayanan: 50, biayaKonstruksiMiliar: 50 }),
    kondisi(2028, { tertangani: 2e6, tertahan: 0, biayaPerSatuanLayanan: 50, biayaOperasiMiliar: 10 }),
  ];
  const r = 0.10;
  const ambil: Ambil = (k, nb) => (k === KUNCI_DISKONTO ? r : nb.rentang.dasar);
  const e = hitungEkonomi(templatMini(), dengan, tanpa, ambil);
  assert.deepEqual(e.penghematanMiliar, [0, 100, 100]);
  assert.deepEqual(e.biayaMiliar, [50, 50, 10]);
  assert.equal(e.diskonto, r);
  // PV manfaat = 100/1,1 + 100/1,21 = 173,553719…; PV biaya = 50 + 50/1,1 + 10/1,21 = 103,719008…
  assert.ok(dekat(e.pvManfaat, 173.55371900826447), `pvManfaat ${e.pvManfaat}`);
  assert.ok(dekat(e.pvBiaya, 103.71900826446281), `pvBiaya ${e.pvBiaya}`);
  assert.ok(dekat(e.rasio, 1.6733067729083664, 1e-12), `rasio ${e.rasio}`);
  // laju diskonto lain mengubah angka (diskonto benar-benar dipakai, bukan konstanta)
  const e6 = hitungEkonomi(templatMini(), dengan, tanpa, (k, nb) => (k === KUNCI_DISKONTO ? 0.06 : nb.rentang.dasar));
  assert.ok(dekat(e6.pvManfaat, 100 / 1.06 + 100 / 1.06 ** 2) && dekat(e6.pvBiaya, 50 + 50 / 1.06 + 10 / 1.06 ** 2));
  // laju diskonto bawaan (tanpa pengambil khusus) = nilai dasar DISKONTO
  assert.equal(hitungEkonomi(templatMini(), dengan, tanpa).diskonto, DISKONTO.rentang.dasar);
});

test("hitungEkonomi: tanpa biaya ⇒ rasio 0 (tak terdefinisi, bukan tak hingga); manfaat negatif bila proyek memperburuk; biaya di atas alternatif ⇒ manfaat 0", () => {
  const tanpa = [kondisi(2026, { tertangani: 100, tertahan: 100, biayaPerSatuanLayanan: 100 })];
  const lebihBaik = [kondisi(2026, { tertangani: 200, tertahan: 0, biayaPerSatuanLayanan: 50 })];
  assert.equal(hitungEkonomi(templatMini(), lebihBaik, tanpa).rasio, 0, "tanpa biaya rasio dilaporkan 0");
  assert.ok(hitungEkonomi(templatMini(), lebihBaik, tanpa).pvManfaat > 0);
  // biaya sistem 130 > alternatif 100 pada kedua keadaan ⇒ pengguna tetap memilih alternatif (min(c, alt) = alt) ⇒ tidak ada penghematan walau layanan tertangani bertambah
  const mahalTanpa = [kondisi(2026, { tertangani: 100, tertahan: 100, biayaPerSatuanLayanan: 140 })];
  const mahalDengan = [kondisi(2026, { tertangani: 200, tertahan: 0, biayaPerSatuanLayanan: 130, biayaKonstruksiMiliar: 1 })];
  const e = hitungEkonomi(templatMini(), mahalDengan, mahalTanpa);
  assert.deepEqual(e.penghematanMiliar, [0]); assert.equal(e.rasio, 0);
});

// ---- F16 rampa dan biaya: G1, G12 ------------------------------------------------------------------------------------------------------------------------------------------------

test("simulasiSistem: kapasitas naik bertahap menurut rampa r(k) = min(1, (k+1)/R) sejak tahun operasi (mutan G1: k+1), biaya konstruksi dibagi rata, biaya operasi = rasio × investasi (mutan G12: ÷2)", () => {
  const t = templatMini(), p = proyekMini(t); // mulai 2027, durasi 2 ⇒ operasi 2029 (i = 3); +10.000 × 5 = 50.000 pada rampa penuh; R = 4
  const s = simulasiSistem(t, [p], M, dasar);
  assert.deepEqual(s.map(k => k.kapasitasSistem), [100_000, 100_000, 100_000, 112_500, 125_000, 137_500, 150_000, 150_000], "r = 0,25; 0,5; 0,75; 1; 1");
  assert.deepEqual(s.map(k => k.biayaKonstruksiMiliar), [0, 5, 5, 0, 0, 0, 0, 0], "Rp10 miliar dibagi 2 tahun konstruksi");
  assert.deepEqual(s.map(k => k.biayaOperasiMiliar), [0, 0, 0, 1, 1, 1, 1, 1], "10% × Rp10 miliar sejak beroperasi");
  assert.deepEqual(s.map(k => k.tertangani), s.map(k => k.kapasitasSistem), "permintaan 200.000 selalu melebihi kapasitas");
  assert.deepEqual(s.map(k => k.titikSempit), Array(8).fill("t1"));
  assert.ok(s.every(k => k.biayaPerSatuanLayanan === 50 && k.antreanHari === 0), "τ = 0 ⇒ tanpa antrean ⇒ biaya = biaya dasar 50");
  // tanpa proyek: kapasitas dan biaya tidak berubah
  const x = simulasiSistem(t, [], M, dasar);
  assert.ok(x.every(k => k.kapasitasSistem === 100_000 && k.biayaOperasiMiliar === 0 && k.biayaKonstruksiMiliar === 0));
  // dua proyek: biaya operasi menjumlahkan investasi keduanya sejak masing-masing beroperasi
  const p2 = proyekMini(t, { id: "p2", tahunMulai: 2028, durasiTahun: 1, biayaMiliar: 30 }); // beroperasi 2029 juga
  const dua = simulasiSistem(t, [p, p2], M, dasar);
  assert.deepEqual(dua.map(k => k.biayaOperasiMiliar), [0, 0, 0, 4, 4, 4, 4, 4], "10% × (10 + 30)");
  assert.deepEqual(dua.map(k => k.biayaKonstruksiMiliar), [0, 5, 35, 0, 0, 0, 0, 0], "2027: 5; 2028: 5 + 30");
});

test("biaya per satuan aksi ikut diambil dari sebaran: pengali = nilai ÷ dasar menskalakan belanja konstruksi dan biaya operasi, tepat 1 pada skenario dasar (mutan N6: pengali selalu 1, rentang capex tak berefek)", () => {
  const t = templatMini({ aksi: [aksiMini({ biayaPerSatuan: rentangNb(1, 2, 4) })] }), p = proyekMini(t); // Rp10 miliar pada nilai dasar Rp2 miliar per unit
  const a = t.aksi[0], kunci = `aksi:${a.id}:biayaPerSatuan`;
  assert.ok(daftarParameter(t).some(x => x.kunci === kunci), "capex terdaftar sebagai parameter berrentang");
  const tinggi: Ambil = (k, nb) => (k === kunci ? nb.rentang.tinggi : dasar(k, nb)), rendah: Ambil = (k, nb) => (k === kunci ? nb.rentang.rendah : dasar(k, nb));
  assert.equal(pengaliBiayaProyek(a, dasar), 1); assert.equal(pengaliBiayaProyek(a, tinggi), 2); assert.equal(pengaliBiayaProyek(a, rendah), 0.5);
  assert.equal(pengaliBiayaProyek({ ...a, biayaPerSatuan: tetapNb(0) }, tinggi), 1, "biaya dasar 0 ⇒ pengali 1 (tak ada pembagian nol)");
  const sT = simulasiSistem(t, [p], M, tinggi), sR = simulasiSistem(t, [p], M, rendah);
  assert.deepEqual(sT.map(k => k.biayaKonstruksiMiliar), [0, 10, 10, 0, 0, 0, 0, 0], "Rp20 miliar (2×) dibagi 2 tahun konstruksi");
  assert.deepEqual(sT.map(k => k.biayaOperasiMiliar), [0, 0, 0, 2, 2, 2, 2, 2], "10% × Rp20 miliar");
  assert.deepEqual(sR.map(k => k.biayaKonstruksiMiliar), [0, 2.5, 2.5, 0, 0, 0, 0, 0], "Rp5 miliar (0,5×) dibagi 2 tahun");
  assert.deepEqual(sR.map(k => k.biayaOperasiMiliar), [0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(sT.map(k => k.kapasitasSistem), simulasiSistem(t, [p], M, dasar).map(k => k.kapasitasSistem), "capex hanya mengubah uang, bukan kapasitas");
  // rasio: nilai kini biaya terskala tepat oleh pengali, nilai kini manfaat tak berubah ⇒ rasio dibagi pengali
  const eT = nilaiEkonomi(t, [p], M, tinggi), eD = nilaiEkonomi(t, [p], M, dasar), eR = nilaiEkonomi(t, [p], M, rendah);
  assert.ok(dekat(eT.utama.pvBiaya, 2 * eD.utama.pvBiaya) && dekat(eR.utama.pvBiaya, 0.5 * eD.utama.pvBiaya), "PV biaya mengikuti pengali");
  assert.ok(dekat(eT.utama.pvManfaat, eD.utama.pvManfaat) && dekat(eR.utama.pvManfaat, eD.utama.pvManfaat), "PV manfaat tak bergantung capex");
  assert.ok(dekat(eT.utama.rasio, eD.utama.rasio / 2, 1e-12) && dekat(eR.utama.rasio, eD.utama.rasio * 2, 1e-12), "rasio berbanding terbalik dengan capex");
});

test("nilaiEkonomi: manfaat, biaya, dan rasio selama horizon = jeda + umur ekonomis cocok dengan hitungan tangan; rasio 8, 10, dan 13 tahun berbeda", () => {
  const t = templatMini(), p = proyekMini(t);
  const ev = nilaiEkonomi(t, [p], M, dasar); // jeda 2029 − 2026 = 3; umur 10 ⇒ horizon 13
  assert.equal(ev.jeda, 3); assert.equal(ev.umur, 10); assert.equal(ev.horizon, 13);
  assert.equal(ev.dengan.length, 13, "simulasi sepanjang horizon penilaian walau horizon tampilan hanya 8");
  assert.deepEqual(ev.utama.penghematanMiliar.slice(0, 8), [0, 0, 0, 0.625, 1.25, 1.875, 2.5, 2.5]);
  // hitungan tangan (skrip bebas), r = 9%: PV manfaat dan biaya menurut panjang horizon
  assert.ok(dekat(ev.utama.pvManfaat, 10.76445257136404) && dekat(ev.utama.pvBiaya, 14.197170020334152), "13 tahun (umur ekonomis)");
  assert.ok(dekat(ev.utama.rasio, 0.7582111474291328, 1e-12));
  assert.ok(dekat(ev.h10.pvManfaat, 7.850756615458062) && dekat(ev.h10.pvBiaya, 13.03169163797176) && dekat(ev.h10.rasio, 0.6024357261940205, 1e-12), "10 tahun pertama (pembanding)");
  assert.ok(dekat(ev.tampil.pvManfaat, 5.4450214674853905) && dekat(ev.tampil.pvBiaya, 12.06939757878269) && dekat(ev.tampil.rasio, 0.4511427709579662, 1e-12), "8 tahun (horizon tampilan)");
  assert.ok(ev.utama.rasio > ev.h10.rasio && ev.h10.rasio > ev.tampil.rasio, "memotong horizon menurunkan rasio (manfaat terakhir hilang, biaya awal tetap): bias yang diperbaiki");
});

test("nilaiEkonomi: horizon penilaian bebas dari horizon tampilan; horizon ditetapkan pemanggil menggantikan umur ekonomis; batas umur dan horizon", () => {
  const t = templatMini(), p = proyekMini(t);
  const a = nilaiEkonomi(t, [p], { ...M, horizon: 5 }, dasar), b = nilaiEkonomi(t, [p], { ...M, horizon: 30 }, dasar);
  assert.equal(a.horizon, 13); assert.equal(b.horizon, 13);
  assert.equal(a.utama.rasio, b.utama.rasio, "rasio keputusan sama untuk horizon tampilan 5 atau 30 tahun");
  assert.equal(a.tampil.penghematanMiliar.length, 5); assert.equal(b.tampil.penghematanMiliar.length, 30);
  const tetap10 = nilaiEkonomi(t, [p], M, dasar, { horizon: 10 });
  assert.equal(tetap10.horizon, 10); assert.equal(tetap10.umur, null);
  assert.equal(tetap10.utama.rasio, tetap10.h10.rasio, "horizon 10 = pembanding 10");
  // umur dari pengambil nilai (Monte Carlo/tornado): umur 20 ⇒ jeda 3 + 20 = 23
  const umur20 = nilaiEkonomi(t, [p], M, (k, nb) => (k === KUNCI_UMUR ? 20 : dasar(k, nb)));
  assert.equal(umur20.horizon, 23); assert.equal(umur20.umur, 20); assert.ok(umur20.utama.rasio > a.utama.rasio, "umur lebih panjang ⇒ manfaat lebih banyak ⇒ rasio naik");
  // satuan dan batas
  assert.equal(batasiUmur(0), 1); assert.equal(batasiUmur(120), UMUR_EKONOMIS_MAKS_TAHUN); assert.equal(batasiUmur(24.6), 25);
  assert.equal(horizonDariUmur(3, 10), 13); assert.equal(horizonDariUmur(20, 50), HORIZON_EKONOMI_MAKS_TAHUN, "jeda + umur dijepit ke 60"); assert.equal(horizonDariUmur(0, 0), 1);
  assert.equal(batasiHorizon(500), HORIZON_EKONOMI_MAKS_TAHUN); assert.equal(batasiHorizon(0.2), 1);
  // batas dipaku pada angka rancangan (F17b): perubahan sengaja harus mengubah spesifikasi dan uji ini (mutan E2: 60 → 30, N13: 50 → 40)
  assert.equal(HORIZON_EKONOMI_MAKS_TAHUN, 60); assert.equal(UMUR_EKONOMIS_MAKS_TAHUN, 50);
  assert.equal(horizonDariUmur(3, 50), 53, "jeda 3 + umur 50 masih di bawah batas 60"); assert.equal(horizonDariUmur(10, 50), 60); assert.equal(horizonDariUmur(20, 40), 60, "jeda 20 + umur 40 dijepit ke 60");
  assert.equal(batasiUmur(45), 45, "umur 45 tahun tidak dipotong"); assert.equal(batasiUmur(50), 50); assert.equal(batasiUmur(51), 50); assert.equal(batasiHorizon(59), 59);
  assert.equal(jedaSampaiOperasi(null, 2026), 0); assert.equal(jedaSampaiOperasi(2029, 2026), 3); assert.equal(jedaSampaiOperasi(2020, 2026), 0);
  assert.equal(operasiPertama([]), null); assert.equal(operasiPertama([p, proyekMini(t, { id: "x", tahunMulai: 2030 })]), 2029);
  assert.equal(HORIZON_PEMBANDING_TAHUN, 10);
});

// ---- N5: belanja konstruksi per tahun -----------------------------------------------------------------------------------------------------------------------------------------------

test("simulasiSistem: biaya konstruksi dibagi rata selama masa bangun (mutan N5: pembagi durasi dibuang); jumlahnya sama dengan biaya proyek dan tidak ada belanja sebelum atau sesudah masa bangun", () => {
  const t = templatMini(), m: MasukanSistem = { tahunAwal: 2026, horizon: 10, skenario: "dasar" };
  const p = proyekMini(t, { biayaMiliar: 100, durasiTahun: 4, tahunMulai: 2027 });
  const k = simulasiSistem(t, [p], m, dasar);
  // membangun 2027–2030 (empat tahun): 100 ÷ 4 = 25 per tahun; tahun lain tanpa belanja konstruksi
  assert.deepEqual(k.map(x => x.biayaKonstruksiMiliar), [0, 25, 25, 25, 25, 0, 0, 0, 0, 0]);
  assert.equal(k.reduce((s, x) => s + x.biayaKonstruksiMiliar, 0), 100, "jumlah belanja konstruksi = biaya proyek");
  // durasi satu tahun: seluruh biaya pada tahun itu; durasi 0 diperlakukan satu tahun (tak membagi nol)
  assert.deepEqual(simulasiSistem(t, [proyekMini(t, { biayaMiliar: 60, durasiTahun: 1, tahunMulai: 2028 })], m, dasar).map(x => x.biayaKonstruksiMiliar).slice(0, 5), [0, 0, 60, 0, 0]);
  // dua proyek pada templat yang sama menjumlah: 100 ÷ 4 = 25 (2027–2030) dan 30 ÷ 2 = 15 (2028–2029) ⇒ 2028 dan 2029: 40
  const dua = simulasiSistem(t, [p, proyekMini(t, { id: "p2", biayaMiliar: 30, durasiTahun: 2, tahunMulai: 2028 })], m, dasar);
  assert.deepEqual(dua.map(x => x.biayaKonstruksiMiliar).slice(0, 6), [0, 25, 40, 40, 25, 0]);
});

// ---- G6: pengali skala ekonomi dan lantainya -------------------------------------------------------------------------------------------------------------------------------

test("skala ekonomi: pengali biaya = ((acuan+b)/acuan)^-ε dan tidak turun di bawah lantai 0,35 (mutan G6: lantai 0,01)", () => {
  assert.equal(FAKTOR_BIAYA_MIN, 0.35);
  const acuan = { eksponen: 1, acuan: 1 };
  assert.ok(dekat(pengaliBiayaSkala(efekBiayaSatuan(2, acuan), 9, 2), 0.01), "(10)^-2");
  assert.ok(dekat(pengaliBiayaSkala(efekBiayaSatuan(0.2, acuan), 9, 0.2), 0.6309573444801932), "10^-0,2");
  assert.equal(pengaliBiayaSkala(efekBiayaSatuan(0, acuan), 9, 0), 1, "ε = 0: tanpa skala");
  assert.equal(pengaliBiayaSkala(efekBiayaSatuan(2, acuan), 0, 2), 1, "besaran 0: tanpa skala");
  // simulasi: ε = 2, besaran 9 (mentah 0,01) ⇒ biaya per satuan = 50 × max(0,35; 1 − r(1 − 0,01)); mulai 2027 durasi 1 ⇒ operasi 2028 (i = 2), R = 4
  const t = templatMini({ aksi: [aksiMini({ efek: [efekBiayaSatuan(2, acuan)] })] });
  const p = proyekMini(t, { besaran: 9, durasiTahun: 1 });
  const s = simulasiSistem(t, [p], M, dasar);
  const harapan = [50, 50, 37.625, 25.25, 17.5, 17.5, 17.5, 17.5]; // r = 0,25 → 0,7525; 0,5 → 0,505; 0,75 → 0,2575 ⇒ lantai 0,35; 1 → 0,01 ⇒ lantai 0,35
  s.forEach((k, i) => assert.ok(dekat(k.biayaPerSatuanLayanan, harapan[i]), `tahun ${k.tahun}: ${k.biayaPerSatuanLayanan} ≠ ${harapan[i]}`));
  assert.ok(s.slice(4).every(k => dekat(k.biayaPerSatuanLayanan, 50 * FAKTOR_BIAYA_MIN)), "skala berlebih terjepit di lantai: biaya per satuan tak pernah di bawah 35% biaya dasar");
  // tanpa lantai yang terlampaui (ε = 0,2): murni rumus
  const t2 = templatMini({ aksi: [aksiMini({ efek: [efekBiayaSatuan(0.2, acuan)] })] });
  const s2 = simulasiSistem(t2, [proyekMini(t2, { besaran: 9, durasiTahun: 1 })], { ...M, horizon: 6 }, dasar);
  const h2 = [50, 50, 45.38696680600241, 40.77393361200483, 36.160900418007245, 31.547867224009664];
  s2.forEach((k, i) => assert.ok(dekat(k.biayaPerSatuanLayanan, h2[i]), `ε 0,2 tahun ${k.tahun}: ${k.biayaPerSatuanLayanan}`));
});

// ---- G11: tambahan kapasitas pangkat ---------------------------------------------------------------------------------------------------------------------------------------

test("tambahKapasitas: linear = koef × besaran; pangkat = koef × ((acuan+b)^e − acuan^e) dan nol pada besaran 0 (mutan G11: tanpa pengurang acuan^e)", () => {
  const linear = efekKapasitas("t1", 10);
  assert.equal(tambahKapasitas(linear, 7, 10), 70); assert.equal(tambahKapasitas(linear, -3, 10), 0, "besaran negatif dianggap 0");
  const pangkat = efekKapasitas("t1", 1000, { eksponen: 2, acuan: 4 });
  assert.equal(tambahKapasitas(pangkat, 2.25, 1000), 23_062.5, "1000 × (6,25² − 4²) = 1000 × (39,0625 − 16)");
  assert.equal(tambahKapasitas(pangkat, 0, 1000), 0, "tanpa tambahan fisik tidak ada tambahan kapasitas");
  assert.ok(tambahKapasitas(pangkat, 3, 1000) > tambahKapasitas(pangkat, 2, 1000), "monoton naik terhadap besaran");
  // lewat simulasi pada rampa penuh dan setengah-awal
  const t = templatMini({ aksi: [aksiMini({ efek: [pangkat] })] });
  const s = simulasiSistem(t, [proyekMini(t, { besaran: 2.25, durasiTahun: 1 })], M, dasar); // operasi 2028 (i = 2)
  assert.equal(s[1].kapasitasSistem, 100_000, "sebelum beroperasi tidak ada tambahan");
  assert.ok(dekat(s[2].kapasitasSistem, 100_000 + 0.25 * 23_062.5), `rampa 0,25: ${s[2].kapasitasSistem}`);
  assert.ok(dekat(s[5].kapasitasSistem, 123_062.5), `rampa penuh: ${s[5].kapasitasSistem}`);
});

// ---- G7: rantai kanal dan jeda ---------------------------------------------------------------------------------------------------------------------------------------------

test("rantaiKanal: setiap jenis basis dan jeda tahun dihitung tepat (mutan G7: jeda diabaikan); stok = kumulatif kanal sumber; tanpa proyek semua nol", () => {
  const kanal = (id: string, basis: string, koef: number, lagTahun?: number): KanalDampak => ({ id, label: id, satuan: "u", basis, koefisien: tetapNb(koef), lagTahun, rantaiSebab: ["a", "b"], penjelasanAwam: "uji" });
  const t = templatMini({ dampakTurunan: [kanal("a", "penghematan_biaya", 2), kanal("b", "kanal:a", 3, 2), kanal("c", "stok:a", 1), kanal("d", "belanja_konstruksi", 0.5), kanal("e", "opex", 4), kanal("f", "tertangani_tambahan", 1)] });
  const p = proyekMini(t);
  const dengan = simulasiSistem(t, [p], M, dasar), tanpa = simulasiSistem(t, [], M, dasar);
  const eko = hitungEkonomi(t, dengan, tanpa, dasar);
  const n = rantaiKanal(t, dengan, tanpa, eko, dasar);
  const sama = (hasil: number[], harapan: number[], nama: string) => hasil.forEach((v, i) => assert.ok(dekat(v, harapan[i], 1e-9), `${nama}[${i}] = ${v} ≠ ${harapan[i]}`));
  sama(n.a, [0, 0, 0, 1.25, 2.5, 3.75, 5, 5], "a = 2 × manfaat");
  sama(n.b, [0, 0, 0, 0, 0, 3.75, 7.5, 11.25], "b = 3 × a dua tahun sebelumnya");
  sama(n.c, [0, 0, 0, 1.25, 3.75, 7.5, 12.5, 17.5], "c = kumulatif a");
  sama(n.d, [0, 2.5, 2.5, 0, 0, 0, 0, 0], "d = 0,5 × belanja konstruksi");
  sama(n.e, [0, 0, 0, 4, 4, 4, 4, 4], "e = 4 × biaya operasi");
  sama(n.f, [0, 0, 0, 12_500, 25_000, 37_500, 50_000, 50_000], "f = layanan tertangani tambahan");
  const kosong = rantaiKanal(t, tanpa, tanpa, hitungEkonomi(t, tanpa, tanpa, dasar), dasar);
  for (const id of Object.keys(kosong)) assert.ok(kosong[id].every(v => v === 0), `tanpa proyek ${id} nol`);
});

// ---- E7 dan N16: antrean F17 -----------------------------------------------------------------------------------------------------------------------------------------------------------------

test("antrean F17 (mutan E7: batas RHO_MAKS dibuang; N16: pengali variasi Kingman dibuang): W = ρ'/(1 − ρ') × variasi × waktu layanan, ρ' = min(0,97; ρ × ρK); biaya per satuan = dasar + W × nilai tunggu (emas hitung tangan)", () => {
  const bi = (over: Record<string, ReturnType<typeof tetapNb>> = {}) => ({ ...templatMini().biaya, dasarPerSatuanRpRibu: tetapNb(50), alternatifPerSatuanRpRibu: tetapNb(1e6), nilaiTungguPerHariRpRibu: tetapNb(40), waktuLayananHari: tetapNb(2), variasiKuadrat: tetapNb(1.5), utilisasiFisikPadaKapasitas: tetapNb(1), ...over });
  const tahun0 = (t: ReturnType<typeof templatMini>) => simulasiSistem(t, [], M, dasar)[0];
  // permintaan 200.000 > kapasitas 100.000 ⇒ ρ = 1; ρK = 1 ⇒ ρ·ρK = 1 melampaui batas ⇒ ρ' = 0,97 ⇒ W = (0,97 ÷ 0,03) × 1,5 × 2 = 97 hari; c = 50 + 97 × 40 = 3930 (Rp ribu per satuan)
  const penuh = tahun0(templatMini({ biaya: bi() }));
  assert.equal(RHO_MAKS, 0.97, "batas utilisasi efektif antrean");
  assert.ok(dekat(penuh.utilisasi, 1, 1e-12));
  assert.ok(dekat(penuh.antreanHari, 97, 1e-9), `W = ${penuh.antreanHari} (tanpa batas ρ' W meledak; tanpa variasi W = 64,67)`);
  assert.ok(dekat(penuh.biayaPerSatuanLayanan, 3930, 1e-6), `c = ${penuh.biayaPerSatuanLayanan}`);
  // variasi dua kali lipat ⇒ W dua kali lipat (194 hari); variasi 0 ⇒ tanpa antrean
  assert.ok(dekat(tahun0(templatMini({ biaya: bi({ variasiKuadrat: tetapNb(3) }) })).antreanHari, 194, 1e-9));
  assert.ok(dekat(tahun0(templatMini({ biaya: bi({ variasiKuadrat: tetapNb(0) }) })).antreanHari, 0, 1e-12), "variasi 0 ⇒ tak ada antrean");
  // sebagian terisi: permintaan 50.000, kapasitas 100.000 ⇒ ρ = 0,5; ρK = 0,9 ⇒ ρ' = 0,45 (di bawah batas) ⇒ W = (0,45 ÷ 0,55) × 1,5 × 2
  const separuh = tahun0(templatMini({ permintaan: { ...templatMini().permintaan, awal: tetapNb(50_000) }, biaya: bi({ utilisasiFisikPadaKapasitas: tetapNb(0.9) }) }));
  assert.ok(dekat(separuh.utilisasi, 0.5, 1e-12));
  assert.ok(dekat(separuh.antreanHari, (0.45 / 0.55) * 3, 1e-9), `W = ${separuh.antreanHari}`);
  assert.ok(dekat(separuh.biayaPerSatuanLayanan, 50 + (0.45 / 0.55) * 3 * 40, 1e-6));
});
