import test from "node:test";
import assert from "node:assert/strict";
import { POLA_TITIK_DESIMAL, angkaId, daftarId } from "./format.ts";

test("angkaId: koma desimal, tanpa nol di belakang, bulat, negatif, tak hingga", () => {
  assert.equal(angkaId(0.95), "0,95");
  assert.equal(angkaId(2), "2");
  assert.equal(angkaId(0.03), "0,03");
  assert.equal(angkaId(1.1), "1,1");
  assert.equal(angkaId(-0.5), "-0,5");
  assert.equal(angkaId(0.1 + 0.2), "0,3", "galat floating point tidak bocor");
  assert.equal(angkaId(1 / 3, 3), "0,333");
  assert.equal(angkaId(Infinity), "Infinity");
  assert.equal(daftarId([0.75, 0.85]), "0,75; 0,85");
});

test("POLA_TITIK_DESIMAL: menangkap 0.95 dan [0.75; 0.85], tidak menangkap koma, versi, atau nama berkas", () => {
  for (const x of ["0.95 ×", "[0.75; 0.85]", "ambang 1.1", "(0.5)"]) assert.ok(POLA_TITIK_DESIMAL.test(x), x);
  for (const x of ["0,95 ×", "[0,75; 0,85]", "dunia-kendal.v1.json", "1.000.000 orang", "v1.2", "Σ_j C_j", "ke-3."]) assert.ok(!POLA_TITIK_DESIMAL.test(x), x);
});
