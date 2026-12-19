import test from "node:test";
import assert from "node:assert/strict";
import { buatAcak, hashBenih, mulberry32 } from "./acak.ts";

test("hashBenih: FNV-1a 32-bit sesuai nilai rujukan dan stabil", () => {
  assert.equal(hashBenih("a"), 3826002220); // 0xe40c292c
  assert.equal(hashBenih("a", 1), hashBenih("a", 1));
  assert.notEqual(hashBenih("a", 1), hashBenih("a", 2));
  assert.notEqual(hashBenih("ab", "c"), hashBenih("a", "bc"), "pemisah bagian mencegah tabrakan sambungan");
});

test("mulberry32: deterministik, nilai rujukan, di [0,1)", () => {
  assert.equal(mulberry32(1)(), 0.6270739405881613);
  const a = mulberry32(99), b = mulberry32(99);
  for (let i = 0; i < 500; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
  assert.notEqual(mulberry32(1)(), mulberry32(2)());
});

test("buatAcak: urutan sama untuk benih sama, beda untuk benih beda", () => {
  const r1 = buatAcak(7), r2 = buatAcak(7), r3 = buatAcak(8);
  const s1 = Array.from({ length: 50 }, () => r1.normal()), s2 = Array.from({ length: 50 }, () => r2.normal());
  const s3 = Array.from({ length: 50 }, () => r3.normal());
  assert.deepEqual(s1, s2);
  assert.notDeepEqual(s1, s3);
});

test("normal: rerata dan simpangan baku mendekati parameter", () => {
  const r = buatAcak(2026);
  const n = 40000, x = Array.from({ length: n }, () => r.normal(3, 2));
  const m = x.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / n);
  assert.ok(Math.abs(m - 3) < 0.05, `rerata ${m}`);
  assert.ok(Math.abs(sd - 2) < 0.05, `sd ${sd}`);
});

test("lognormal: selalu positif, median ≈ exp(mu)", () => {
  const r = buatAcak(5);
  const x = Array.from({ length: 20001 }, () => r.lognormal(Math.log(10), 0.4)).sort((a, b) => a - b);
  assert.ok(x[0] > 0);
  assert.ok(Math.abs(x[10000] / 10 - 1) < 0.03, `median ${x[10000]}`);
});

test("seragam, seragamLog, bulat: rentang benar", () => {
  const r = buatAcak(11);
  for (let i = 0; i < 2000; i++) {
    const u = r.seragam(-2, 5); assert.ok(u >= -2 && u < 5);
    const l = r.seragamLog(0.5, 2); assert.ok(l >= 0.5 && l <= 2);
    const b = r.bulat(7); assert.ok(Number.isInteger(b) && b >= 0 && b < 7);
  }
  // seragam-log: peluang di bawah 1 = 0,5 (simetris di skala log)
  const x = Array.from({ length: 20000 }, () => r.seragamLog(0.5, 2));
  assert.ok(Math.abs(x.filter(v => v < 1).length / x.length - 0.5) < 0.02);
});

test("kocok: permutasi deterministik dan tidak mengubah masukan", () => {
  const masukan = Array.from({ length: 30 }, (_, i) => i);
  const a = buatAcak(3).kocok(masukan), b = buatAcak(3).kocok(masukan);
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort((p, q) => p - q), masukan);
  assert.notDeepEqual(a, masukan);
  assert.deepEqual(masukan, Array.from({ length: 30 }, (_, i) => i));
});

test("turunan: sub-aliran independen dan deterministik menurut label", () => {
  const induk = buatAcak(1);
  const a1 = induk.turunan("a").berikut(), a2 = buatAcak(1).turunan("a").berikut(), b1 = induk.turunan("b").berikut();
  assert.equal(a1, a2);
  assert.notEqual(a1, b1);
});

test("benih teks sama dengan hash yang sama", () => {
  assert.equal(buatAcak("kendal").berikut(), buatAcak("kendal").berikut());
  assert.notEqual(buatAcak("kendal").berikut(), buatAcak("kendal2").berikut());
});
