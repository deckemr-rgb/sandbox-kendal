// Uji penulisan cakupan tanpa presisi palsu (T3) pada pembantu kartu model: unit uji < ambang → "tak terhitung"; jenis layanan kecil → selang Wilson; galat baku 0 tak pernah ditulis "± 0 poin".
// Pembantu ini murni (tanpa React) dan hanya membaca bidang kartu, jadi diuji di sini bersama uji ML lain.
import test from "node:test";
import assert from "node:assert/strict";
import { ringkasCakupan } from "../../kartu-model-bantu.ts";

test("ringkasCakupan: unit uji di bawah ambang → 'tak terhitung' beserta jumlahnya; tak ada angka cakupan, tak dapat dikutip, bahkan bila kartu lama masih membawa 100 % ± 0", () => {
  const r = ringkasCakupan({ cakupan: null, galat_baku: null, selang_95: null, cakupan_dapat_diklaim: false, n_unit_uji: 3, ambang_n_min: 5 });
  assert.deepEqual(r, { jenis: "tak_terhitung", dapatDikutip: false, teks: "tak terhitung (hanya 3 fasilitas uji; minimal 5)" });
  // bendera klaim menang atas angka mentah yang ikut terbawa
  const lama = ringkasCakupan({ cakupan: 1, galat_baku: 0, selang_95: [1, 1], cakupan_dapat_diklaim: false, n_unit_uji: 2, ambang_n_min: 5 });
  assert.equal(lama.jenis, "tak_terhitung"); assert.equal(lama.dapatDikutip, false);
  assert.ok(!/100|± 0/.test(lama.teks), lama.teks);
  // ambang tidak diketahui → kalimat tetap benar, tanpa mengarang ambang; jumlah unit tak diketahui → 0
  assert.equal(ringkasCakupan({ cakupan: null, galat_baku: null, selang_95: null, cakupan_dapat_diklaim: false, n_unit_uji: 4 }).teks, "tak terhitung (hanya 4 fasilitas uji)");
  assert.equal(ringkasCakupan({ cakupan: null, galat_baku: null, selang_95: null, cakupan_dapat_diklaim: false }).teks, "tak terhitung (hanya 0 fasilitas uji)");
});

test("ringkasCakupan: cakupan berangka dengan galat baku positif ditulis 'cakupan ± galat baku poin' berkoma desimal dan dapat dikutip", () => {
  const r = ringkasCakupan({ cakupan: 0.815, galat_baku: 0.029, selang_95: [0.758, 0.872], cakupan_dapat_diklaim: true, n_unit_uji: 291, ambang_n_min: 5 });
  assert.deepEqual(r, { jenis: "angka", dapatDikutip: true, teks: "81,5% ± 2,9 poin" });
  // kartu lama (tanpa bendera klaim) diperlakukan sebagai dapat diklaim bila ada galat baku positif
  assert.equal(ringkasCakupan({ cakupan: 0.8, galat_baku: 0.022, selang_95: null }).jenis, "angka");
});

test("ringkasCakupan: jenis layanan kecil (tanpa galat baku) memakai selang Wilson; galat baku 0 tidak pernah ditulis '± 0 poin'", () => {
  const w = ringkasCakupan({ cakupan: 0.83, galat_baku: null, selang_95: [0.52, 0.96], cakupan_dapat_diklaim: true, n_unit_uji: 6, ambang_n_min: 5 });
  assert.equal(w.jenis, "selang"); assert.equal(w.dapatDikutip, true); assert.equal(w.teks, "83,0% (selang 95%: 52,0%–96,0%)");
  const nol = ringkasCakupan({ cakupan: 1, galat_baku: 0, selang_95: [0.54, 1] });
  assert.equal(nol.jenis, "selang"); assert.ok(!/± 0/.test(nol.teks), nol.teks); assert.match(nol.teks, /^100,0% \(selang 95%: 54,0%–100,0%\)$/);
  // tanpa galat baku dan tanpa selang: hanya angka cakupan, tidak ada presisi yang diklaim
  assert.deepEqual(ringkasCakupan({ cakupan: 1, galat_baku: 0, selang_95: null }), { jenis: "angka", dapatDikutip: true, teks: "100,0%" });
});

test("ringkasCakupan: tanpa angka cakupan sama sekali → tanda hubung dan tak dapat dikutip", () => {
  assert.deepEqual(ringkasCakupan({ cakupan: null, galat_baku: null, selang_95: null }), { jenis: "tanpa_cakupan", dapatDikutip: false, teks: "–" });
  assert.deepEqual(ringkasCakupan({ cakupan: null, galat_baku: null, selang_95: null, cakupan_dapat_diklaim: true }), { jenis: "tanpa_cakupan", dapatDikutip: false, teks: "–" });
});

test("ringkasCakupan: sifat umum pada kombinasi masukan — tak pernah memuat '± 0', NaN, atau Infinity; yang tak dapat dikutip tak memuat angka persen", () => {
  const nilai = [null, 0, 0.5, 0.8, 1] as const, se = [null, 0, 0.0004, 0.05] as const, selang: Array<[number, number] | null> = [null, [0.4, 1], [0.7, 0.9]], klaim = [undefined, true, false] as const, n = [undefined, 0, 3, 40] as const;
  let kombinasi = 0;
  for (const c of nilai) for (const s of se) for (const sl of selang) for (const k of klaim) for (const u of n) {
    const r = ringkasCakupan({ cakupan: c, galat_baku: s, selang_95: sl, cakupan_dapat_diklaim: k, n_unit_uji: u, ambang_n_min: 5 });
    kombinasi++;
    assert.ok(!/± 0(?![,\d])|NaN|Infinity/.test(r.teks), `${JSON.stringify({ c, s, sl, k, u })} → ${r.teks}`);
    if (!r.dapatDikutip) assert.ok(!/\d%/.test(r.teks), `tak dapat dikutip tetapi memuat persen: ${r.teks}`);
    if (k === false) assert.equal(r.jenis, "tak_terhitung");
  }
  assert.equal(kombinasi, 5 * 4 * 3 * 3 * 4);
});
