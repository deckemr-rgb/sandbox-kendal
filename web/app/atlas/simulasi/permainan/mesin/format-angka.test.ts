// Uji pemformat angka mesin: `dkGrup` (koma desimal + pemisah ribuan titik) dan `dkOrang` dipakai kalimat awam yang tampil di antarmuka.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dk, dkGrup, dkOrang } from "./rumus.ts";

test("dkGrup: pemisah ribuan titik dan koma desimal; di bawah 1.000 identik dengan dk", () => {
  assert.equal(dkGrup(7000, 2), "7.000,00");
  assert.equal(dkGrup(419, 2), "419,00");
  assert.equal(dkGrup(419, 2), dk(419, 2));
  assert.equal(dkGrup(1234567.891, 2), "1.234.567,89");
  assert.equal(dkGrup(0, 2), "0,00");
  assert.equal(dkGrup(12, 0), "12");
  assert.equal(dkGrup(1000, 0), "1.000");
});

test("dkGrup: pembulatan melewati 1.000 tetap benar; nilai negatif; nilai tak hingga dan NaN tidak diubah", () => {
  assert.equal(dkGrup(999.999, 2), "1.000,00");
  assert.equal(dkGrup(-1234.5, 2), "-1.234,50");
  assert.equal(dkGrup(-12.5, 1), "-12,5");
  assert.equal(dkGrup(Number.NaN, 2), "NaN");
  assert.equal(dkGrup(Number.POSITIVE_INFINITY, 2), "Infinity");
});

test("dkOrang: bilangan bulat dengan pemisah ribuan titik dan tanda minus sungguhan", () => {
  assert.equal(dkOrang(1234567), "1.234.567");
  assert.equal(dkOrang(-1500), "−1.500");
  assert.equal(dkOrang(0.4), "0");
});
