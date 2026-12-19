import test from "node:test";
import assert from "node:assert/strict";
import { AMBANG_PERBAIKAN_TEORI, perbaikanRelatif, pilihKonfigurasiFitur, type UlanganKonfigurasi } from "./konfigurasi.ts";

/** Ulangan dengan MAE dasar 0,1 dan MAE dasar+teori yang memberi perbaikan relatif `r` persis. */
const ul = (r: number, jenis: UlanganKonfigurasi["jenis"] = "benih_dunia", label = `u${r}`): UlanganKonfigurasi => ({ jenis, label, maeDasar: 0.1, maeDasarTeori: 0.1 * (1 - r) });

test("ambang pemilihan fitur teori 2 % dan perbaikan relatif dihitung terhadap MAE dasar", () => {
  assert.equal(AMBANG_PERBAIKAN_TEORI, 0.02);
  assert.ok(Math.abs(perbaikanRelatif(0.1, 0.09) - 0.1) < 1e-12);
  assert.ok(perbaikanRelatif(0.1, 0.11) < 0, "dasar+teori lebih buruk → perbaikan negatif");
});

test("fitur teori dikirim hanya bila lebih baik dari 2 % pada SEMUA validasi silang", () => {
  const ok = pilihKonfigurasiFitur([ul(0.05, "utama"), ul(0.04, "pembagian_lipatan"), ul(0.03)]);
  assert.equal(ok.terpilih, "gbdt_dasar_teori"); assert.equal(ok.konfigurasi, "dasar_teori"); assert.equal(ok.jumlahMelebihiAmbang, 3);
  // satu ulangan negatif, rata-rata tetap besar: tidak boleh dikirim (membunuh mutan "rata-rata" atau "salah satu")
  const campur = pilihKonfigurasiFitur([ul(0.2, "utama"), ul(0.2), ul(-0.01)]);
  assert.equal(campur.terpilih, "gbdt_dasar"); assert.equal(campur.konfigurasi, "dasar"); assert.equal(campur.jumlahMelebihiAmbang, 2);
  // hanya utama unggul, yang lain tidak
  assert.equal(pilihKonfigurasiFitur([ul(0.1, "utama"), ul(0.0), ul(0.0)]).terpilih, "gbdt_dasar");
  // utama merugi tetapi semua ulangan lain unggul
  assert.equal(pilihKonfigurasiFitur([ul(-0.03, "utama"), ul(0.1), ul(0.1)]).terpilih, "gbdt_dasar");
});

test("batas 2 % eksklusif: tepat 2 % tidak cukup, 2,1 % cukup; satu validasi silang pun cukup bila unggul", () => {
  assert.equal(pilihKonfigurasiFitur([ul(0.02), ul(0.05)]).terpilih, "gbdt_dasar");
  assert.equal(pilihKonfigurasiFitur([ul(0.0201), ul(0.05)]).terpilih, "gbdt_dasar_teori");
  assert.equal(pilihKonfigurasiFitur([ul(0.05)]).terpilih, "gbdt_dasar_teori");
  assert.equal(pilihKonfigurasiFitur([ul(0.01)]).terpilih, "gbdt_dasar");
});

test("kasus tepi: kosong ditolak; MAE dasar 0 atau NaN tidak pernah memilih fitur teori; rincian per ulangan lengkap", () => {
  assert.throws(() => pilihKonfigurasiFitur([]), /sekurang-kurangnya satu/);
  assert.equal(pilihKonfigurasiFitur([{ jenis: "utama", label: "a", maeDasar: 0, maeDasarTeori: 0 }]).terpilih, "gbdt_dasar");
  assert.equal(pilihKonfigurasiFitur([{ jenis: "utama", label: "a", maeDasar: NaN, maeDasarTeori: 0.1 }]).terpilih, "gbdt_dasar");
  const p = pilihKonfigurasiFitur([ul(0.05, "utama", "A"), ul(-0.1, "benih_dunia", "B")]);
  assert.deepEqual(p.perUlangan.map(x => [x.label, x.melebihiAmbang]), [["A", true], ["B", false]]);
  assert.ok(Math.abs(p.perUlangan[0].perbaikanRelatif - 0.05) < 1e-12);
});

test("keadaan nyata hasil tinjauan: perbaikan -3,2 / +3,4 / -0,9 % ⇒ fitur dasar dikirim, bukan fitur teori", () => {
  const p = pilihKonfigurasiFitur([ul(-0.032, "utama"), ul(0.034), ul(-0.009)]);
  assert.equal(p.terpilih, "gbdt_dasar");
});
