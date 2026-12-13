// Menyalin aset pdf.js dan Tesseract.js dari web/node_modules ke web/public/vendor/ocr agar dilayani dari origin sendiri (tanpa CDN).
// Jalankan ulang setelah memperbarui versi pustaka: node scripts/salin-aset-ocr.mjs
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const akar = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const nm = join(akar, "node_modules");
const keluar = join(akar, "public", "vendor", "ocr");
const salinan = [
  [join(nm, "pdfjs-dist", "build", "pdf.worker.min.mjs"), "pdf.worker.min.mjs"],
  [join(nm, "pdfjs-dist", "build", "pdf.min.mjs"), "pdf.min.mjs"],
  [join(nm, "tesseract.js", "dist", "tesseract.esm.min.js"), "tesseract.esm.min.js"],
  [join(nm, "tesseract.js", "dist", "worker.min.js"), "worker.min.js"],
  ...["jbig2.wasm", "openjpeg.wasm", "qcms_bg.wasm"].map(n => [join(nm, "pdfjs-dist", "wasm", n), `wasm/${n}`]),
  ...["tesseract-core-lstm", "tesseract-core-simd-lstm", "tesseract-core-relaxedsimd-lstm"].map(n => [join(nm, "tesseract.js-core", `${n}.wasm.js`), `core/${n}.wasm.js`]),
  [join(nm, "@tesseract.js-data", "ind", "4.0.0_best_int", "ind.traineddata.gz"), "lang/ind.traineddata.gz"],
  [join(nm, "@tesseract.js-data", "eng", "4.0.0_best_int", "eng.traineddata.gz"), "lang/eng.traineddata.gz"],
];
let total = 0;
for (const [dari, ke] of salinan) {
  const tujuan = join(keluar, ke);
  mkdirSync(dirname(tujuan), { recursive: true });
  copyFileSync(dari, tujuan);
  const u = statSync(tujuan).size; total += u;
  console.log(`${ke}\t${(u / 1024).toFixed(0)} KB`);
}
console.log(`total\t${(total / 1048576).toFixed(1)} MB`);
