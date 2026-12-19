import test from "node:test";
import assert from "node:assert/strict";
import { bangunDataset } from "./dunia-sintetis.ts";
import { buatDuniaFixture } from "./fixture-dunia.ts";
import { latihDanEvaluasi } from "./latih.ts";
import { kesesuaianDenganF8, korelasi, median } from "./kesesuaian.ts";

const meta = { dunia: { nama: "fixture", sha256: "0".repeat(64) }, versiKode: { ml: "x", mesin: "y" } };

test("median dan korelasi: nilai tangan, kasus tepi", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.ok(Number.isNaN(median([])));
  assert.ok(Math.abs(korelasi([1, 2, 3, 4], [2, 4, 6, 8])! - 1) < 1e-12);
  assert.ok(Math.abs(korelasi([1, 2, 3, 4], [8, 6, 4, 2])! + 1) < 1e-12);
  assert.equal(korelasi([1, 1, 1], [1, 2, 3]), null, "varians nol");
  assert.equal(korelasi([1, 2], [1, 2]), null, "terlalu sedikit titik");
});

test("kesesuaianDenganF8: model murni vs min(1, τ·beban F8) per keluarga; selisih ≥ 0, jumlah ≤ fasilitas, tidak mengubah artefak", () => {
  const w = buatDuniaFixture();
  const { artefak, dataset } = latihDanEvaluasi(w, meta);
  const sebelum = JSON.stringify(artefak);
  const k = kesesuaianDenganF8(dataset, artefak);
  assert.equal(JSON.stringify(artefak), sebelum, "promosi dipaksa pada salinan, bukan artefak asli");
  assert.ok(Object.keys(k).length >= 8);
  for (const [f, v] of Object.entries(k)) {
    const nFas = w.facilities.filter(x => x.family === f).length;
    assert.ok(v!.n > 0 && v!.n + v!.dilewati <= nFas, f);
    assert.ok(v!.medianSelisih >= 0 && v!.medianSelisih <= 1.1, f);
    assert.ok(v!.bagianSelisihBesar >= 0 && v!.bagianSelisihBesar <= 1);
  }
  // deterministik
  assert.deepEqual(kesesuaianDenganF8(dataset, artefak), k);
});

test("keluarga yang tidak ada di dunia tidak muncul di hasil kesesuaian", () => {
  const w = buatDuniaFixture();
  const ds = bangunDataset(w);
  const { artefak } = latihDanEvaluasi(w, meta);
  const k = kesesuaianDenganF8(ds, artefak);
  assert.ok(k.pendidikan);
  assert.equal(k.utilitas, undefined, "fixture tak punya fasilitas utilitas");
});
