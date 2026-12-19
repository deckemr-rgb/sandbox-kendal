import test from "node:test";
import assert from "node:assert/strict";
import { buatAcak } from "./acak.ts";
import { ambangKandidat, dariJson, keJson, latihGBDT, latihPohonRegresi, prediksi, prediksiPohon, type ModelGBDT, type Pohon } from "./pohon.ts";

function mainan(n: number, seed: number, noise = 0) {
  const r = buatAcak(seed);
  const X: number[][] = [], y: number[] = [];
  for (let i = 0; i < n; i++) {
    const x1 = r.seragam(0, 1), x2 = r.seragam(0, 1), x3 = r.seragam(0, 1); // x3 = pengganggu
    X.push([x1, x2, x3]);
    y.push(2 * x1 + x2 * x2 + (noise ? r.normal(0, noise) : 0));
  }
  return { X, y };
}
const mae = (y: number[], p: number[]) => y.reduce((s, v, i) => s + Math.abs(v - p[i]), 0) / y.length;

test("GBDT mempelajari y = 2·x1 + x2² dan jauh lebih baik daripada rata-rata", () => {
  const latih = mainan(2000, 1), uji = mainan(1000, 2);
  const m = latihGBDT(latih.X, latih.y);
  const p = uji.X.map(x => prediksi(m, x));
  const rerata = latih.y.reduce((s, v) => s + v, 0) / latih.y.length;
  const maeModel = mae(uji.y, p), maeRerata = mae(uji.y, uji.y.map(() => rerata));
  assert.ok(maeModel < 0.08, `MAE model ${maeModel}`);
  assert.ok(maeModel < 0.2 * maeRerata, `model ${maeModel} vs rata-rata ${maeRerata}`);
  assert.equal(m.pohon.length, 160);
});

test("GBDT dengan noise: tetap mengalahkan rata-rata pada data uji", () => {
  const latih = mainan(2000, 3, 0.1), uji = mainan(1000, 4, 0.1);
  const m = latihGBDT(latih.X, latih.y);
  const rerata = latih.y.reduce((s, v) => s + v, 0) / latih.y.length;
  assert.ok(mae(uji.y, uji.X.map(x => prediksi(m, x))) < 0.5 * mae(uji.y, uji.y.map(() => rerata)));
});

test("serialisasi bolak-balik identik (teks dan prediksi bit-per-bit)", () => {
  const { X, y } = mainan(600, 5, 0.05);
  const m = latihGBDT(X, y, { nPohon: 40 });
  const teks = keJson(m);
  const m2 = dariJson(teks);
  assert.equal(keJson(m2), teks);
  assert.equal(JSON.stringify(dariJson(JSON.parse(teks))), teks);
  for (const x of X.slice(0, 100)) assert.equal(prediksi(m2, x), prediksi(m, x));
});

test("deterministik: benih sama → model sama; benih subsampel beda → model beda", () => {
  const { X, y } = mainan(500, 6, 0.05);
  const a = keJson(latihGBDT(X, y, { nPohon: 30, benih: 1 })), b = keJson(latihGBDT(X, y, { nPohon: 30, benih: 1 }));
  assert.equal(a, b);
  assert.notEqual(a, keJson(latihGBDT(X, y, { nPohon: 30, benih: 2 })));
});

test("pohon tunggal: menemukan ambang fungsi tangga persis dan menghormati kedalaman", () => {
  const r = buatAcak(7);
  const X = Array.from({ length: 400 }, () => [r.seragam(0, 1), r.seragam(0, 1)]);
  const y = X.map(([a]) => (a < 0.5 ? 1 : 3));
  const p = latihPohonRegresi(X, y, { kedalaman: 1 });
  assert.equal(p.f[0], 0);
  // ambang dibatasi ≤ 32 kandidat kuantil, jadi tidak persis 0,5; baris di dekat ambang boleh meleset
  assert.ok(Math.abs(p.t[0] - 0.5) < 0.05, `ambang ${p.t[0]}`);
  const benar = X.filter((x, i) => Math.abs(prediksiPohon(p, x) - y[i]) < 0.1).length;
  assert.ok(benar / X.length > 0.95, `benar ${benar}/${X.length}`);
  const dalam = (q: Pohon, i = 0): number => (q.f[i] < 0 ? 0 : 1 + Math.max(dalam(q, q.l[i]), dalam(q, q.r[i])));
  assert.equal(dalam(p), 1);
  assert.ok(dalam(latihPohonRegresi(X, y.map((v, i) => v + X[i][1]), { kedalaman: 3 })) <= 3);
});

test("min sampel daun 5: setiap daun memuat ≥ 5 baris latih", () => {
  const { X, y } = mainan(300, 8, 0.2);
  const p = latihPohonRegresi(X, y, { kedalaman: 3, minDaun: 5 });
  const hitung = new Map<number, number>();
  for (const x of X) {
    let i = 0;
    while (p.f[i] >= 0) i = x[p.f[i]] <= p.t[i] ? p.l[i] : p.r[i];
    hitung.set(i, (hitung.get(i) ?? 0) + 1);
  }
  for (const [, c] of hitung) assert.ok(c >= 5, `daun dengan ${c} baris`);
  // minDaun besar → daun lebih sedikit
  const kasar = latihPohonRegresi(X, y, { kedalaman: 3, minDaun: 120 });
  assert.ok(kasar.f.length < p.f.length || kasar.f.length === 1 || kasar.f.length <= 3);
});

test("ambang kandidat ≤ 32 per fitur, ketat naik", () => {
  const { X } = mainan(1000, 9);
  const jumlah = ambangKandidat(X, 32);
  assert.equal(jumlah.length, 3);
  for (const j of jumlah) assert.ok(j <= 32 && j > 0);
  const diskrit = X.map((x, i) => [i % 4, x[0]]);
  assert.equal(ambangKandidat(diskrit, 32)[0], 3, "4 nilai unik → 3 ambang");
});

test("kasus tepi: target konstan, data sedikit, kosong, fitur konstan", () => {
  const X = Array.from({ length: 50 }, (_, i) => [i, 1]);
  const konst = latihGBDT(X, X.map(() => 4.5), { nPohon: 10 });
  for (const x of X) assert.ok(Math.abs(prediksi(konst, x) - 4.5) < 1e-9);
  const kecil = latihGBDT([[1], [2], [3]], [1, 2, 3], { nPohon: 5 }); // n < 2·minDaun → hanya daun akar
  assert.ok(kecil.pohon.every(p => p.f.length === 1));
  assert.ok(Number.isFinite(prediksi(kecil, [2])));
  const kosong = latihGBDT([], []);
  assert.equal(kosong.pohon.length, 0);
  // fitur konstan tidak pernah dipecah
  const m = latihGBDT(X, X.map((x, i) => i), { nPohon: 5 });
  assert.ok(m.pohon.every(p => p.f.every(f => f !== 1)));
});

test("masukan tidak valid ditolak", () => {
  assert.throws(() => latihGBDT([[1], [2]], [1]), /berbeda panjang/);
  assert.throws(() => latihGBDT([[NaN], [2]], [1, 2]), /NaN/);
  assert.throws(() => latihGBDT([[1], [2]], [1, Infinity]), /y\[1\]/);
  const m: ModelGBDT = latihGBDT([[1, 2], [3, 4]], [1, 2], { nPohon: 1 });
  assert.throws(() => prediksi(m, [1]), /Panjang fitur/);
  assert.throws(() => dariJson({ v: 2 }), /tidak valid/);
});
