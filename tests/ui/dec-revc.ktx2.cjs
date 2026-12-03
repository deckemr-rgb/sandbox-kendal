// Local verification of the Atlas package's KTX2 and pinned Basis decoder.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const atlas = process.env.SANDBOX_ATLAS_ROOT || "E:/atlas-kendal-runtime";
const sha256 = data => createHash("sha256").update(data).digest("hex");
const signatures = {
  "basis_transcoder.js": "8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1",
  "basis_transcoder.wasm": "6cf17dc889352c42e9acf8897107978d127005fe3386c36a0e3845e27967630a",
};

async function main() {
  const loaded = await Promise.all(Object.entries(signatures).map(async ([name, expected]) => {
    const bytes = await readFile(join(atlas, "public/vendor/basis", name));
    assert.equal(sha256(bytes), expected);
    return bytes;
  }));
  const [decoder, wasm] = loaded;
  const pack = join(atlas, "public/dunia-kabupaten-gabungan");
  const manifest = JSON.parse(await readFile(join(pack, "manifest.json"), "utf8"));
  const model = manifest.aset.find(item => item.jalur === "bangunan/16/52829-34030.glb");
  assert(model);
  const glb = await readFile(join(pack, model.jalur));
  assert.equal(glb.length, model.ukuran);
  assert.equal(sha256(glb), model.sha256);
  const jsonLength = glb.readUInt32LE(12);
  const data = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8"));
  assert(data.extensionsRequired.includes("KHR_texture_basisu"));
  const imageIndex = data.textures.find(texture => texture.extensions?.KHR_texture_basisu)
    .extensions.KHR_texture_basisu.source;
  const image = data.images[imageIndex];
  assert.equal(image.uri, "../../bahan/plester.ktx2");
  const textureEntry = manifest.aset.find(item => item.jalur === "bahan/plester.ktx2");
  assert(textureEntry);
  const ktx = await readFile(join(pack, textureEntry.jalur));
  assert.equal(ktx.length, textureEntry.ukuran);
  assert.equal(sha256(ktx), textureEntry.sha256);
  assert.equal(ktx.subarray(0, 12).toString("hex"), "ab4b5458203230bb0d0a1a0a");
  const factory = runInNewContext(decoder.toString("utf8") + "\nBASIS", {
    WebAssembly, Uint8Array, ArrayBuffer, DataView, TextDecoder, TextEncoder, console,
  });
  const basis = await factory({wasmBinary: new Uint8Array(wasm)});
  basis.initializeBasis();
  const texture = new basis.KTX2File(new Uint8Array(ktx));
  try {
    assert(texture.isValid());
    assert(texture.startTranscoding());
    const formatRgba32 = 13;
    const size = texture.getImageTranscodedSizeInBytes(0, 0, 0, formatRgba32);
    assert.equal(size, texture.getWidth() * texture.getHeight() * 4);
    const rgba = new Uint8Array(size);
    assert(texture.transcodeImage(rgba, 0, 0, 0, formatRgba32, 0, -1, -1));
    assert(rgba.some(channel => channel > 0));
    process.stdout.write(JSON.stringify({model: model.jalur, sha256: model.sha256, width: texture.getWidth(),
      height: texture.getHeight(), rgbaBytes: size}) + "\n");
  } finally {
    texture.close();
    texture.delete();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
