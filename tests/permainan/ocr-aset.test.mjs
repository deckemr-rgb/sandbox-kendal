// Uji aset OCR lokal: pustaka PDF/OCR dilayani dari origin sendiri (web/public/vendor/ocr), bukan CDN.
import { test } from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const akar = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "public", "vendor", "ocr");
const berkas = [
  ["pdf.worker.min.mjs", 100_000],
  ["pdf.min.mjs", 100_000],
  ["tesseract.esm.min.js", 10_000],
  ["worker.min.js", 10_000],
  ["core/tesseract-core-lstm.wasm.js", 1_000_000],
  ["core/tesseract-core-simd-lstm.wasm.js", 1_000_000],
  ["core/tesseract-core-relaxedsimd-lstm.wasm.js", 1_000_000],
  ["lang/ind.traineddata.gz", 100_000],
  ["lang/eng.traineddata.gz", 100_000],
  // dekoder gambar pdf.js untuk PDF pindai CCITT/JBIG2/JPX: tanpa ini halaman pindai kosong dan OCR tidak membaca apa pun
  ["wasm/jbig2.wasm", 10_000],
  ["wasm/openjpeg.wasm", 10_000],
  ["wasm/qcms_bg.wasm", 1_000],
];
for (const [nama, minimal] of berkas) {
  test(`aset OCR ada dan tidak kosong: ${nama}`, () => {
    const s = statSync(join(akar, nama));
    assert.ok(s.isFile());
    assert.ok(s.size >= minimal, `${nama} hanya ${s.size} byte`);
  });
}
