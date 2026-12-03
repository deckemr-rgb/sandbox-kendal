import { createHash } from "node:crypto";
import { open, realpath, type FileHandle } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

const packages = {
  base: "dunia-kabupaten",
  gabungan: "dunia-kabupaten-gabungan",
  vegetasi: "dunia-kabupaten-vegetasi",
} as const;
type Package = keyof typeof packages;
type Entry = { jalur: string; ukuran: number; sha256: string };
type Attribution = { sumber: string; teks: string; lisensi: string; url: string };
type Manifest = {
  skema: number; aset: Entry[]; atribusi: Attribution[];
  pusat_kendal: { lon: number; lat: number; tinggi: number };
};
type Tile = {
  boundingVolume?: { region?: number[] };
  transform?: number[];
  content?: { uri: string };
  children?: Tile[];
};
type Vegetation = {
  skema: number;
  spesies: { id: string; url: string }[];
  ubin: { url: string; jumlah: number; bbox: number[] }[];
};

const landmarkPath = /^landmark\/(masjid-agung|terminal-kendal)\.glb$/;
const treePath = /^pohon\/(mahoni|beringin|bakau)-lod2\.glb$/;
const canopyPath = /^vegetasi\/15\/\d{1,5}\/\d{1,5}\.bin$/;
const terrainPath = "medan/medan.pmtiles";
const digests = new Map<string, Promise<{ manifest: Manifest; entries: Map<string, Entry> }>>();
const atlasRoot = () => process.env.SANDBOX_ATLAS_ROOT ?? "E:/atlas-kendal-runtime";

// Only server-owned relative paths reach this helper. Check the physical path as well.
async function atlasFile(path: string) {
  const root = await realpath(/* turbopackIgnore: true */ atlasRoot());
  const candidate = resolve(root, path);
  const actual = await realpath(/* turbopackIgnore: true */ candidate);
  const fromRoot = relative(root, actual);
  if (actual.toLowerCase() !== candidate.toLowerCase() || fromRoot === ".." ||
      fromRoot.startsWith(".." + sep) || isAbsolute(fromRoot)) throw new Error("Jalur Atlas tidak sah.");
  return open(actual, "r");
}

async function bytes(path: string, limit: number) {
  const handle = await atlasFile(path);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw new Error("Ukuran katalog Atlas tidak sah.");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

function packagePath(pkg: Package, path: string) {
  return "public/" + packages[pkg] + "/" + path;
}

function signedJson<T>(data: Buffer, entry?: Entry) {
  if (entry && (entry.ukuran !== data.length || createHash("sha256").update(data).digest("hex") !== entry.sha256)) {
    throw new Error("Berkas Atlas berbeda dari manifest.");
  }
  return JSON.parse(data.toString("utf8")) as T;
}

async function inventory(pkg: Package) {
  const key = atlasRoot() + ":" + pkg;
  if (!digests.has(key)) {
    const reading = bytes(packagePath(pkg, "manifest.json"), 2_000_000).then(data => {
      const manifest = signedJson<Manifest>(data);
      if (manifest.skema !== 1 || !Array.isArray(manifest.aset)) throw new Error("Skema manifest Atlas tidak sah.");
      const entries = new Map(manifest.aset.map(row => [row.jalur, row]));
      if (entries.size !== manifest.aset.length) throw new Error("Manifest Atlas memiliki jalur duplikat.");
      return { manifest, entries };
    });
    digests.set(key, reading);
    void reading.catch(() => { digests.delete(key); });
  }
  return digests.get(key)!;
}

function getEntry(entries: Map<string, Entry>, path: string) {
  const entry = entries.get(path);
  if (!entry || !Number.isSafeInteger(entry.ukuran) || entry.ukuran <= 0 || !/^[\da-f]{64}$/.test(entry.sha256)) {
    throw new Error("Aset tidak tercantum dalam manifest Atlas.");
  }
  return entry;
}

async function catalogFile<T>(pkg: Package, path: string) {
  const entry = getEntry((await inventory(pkg)).entries, path);
  return signedJson<T>(await bytes(packagePath(pkg, path), entry.ukuran), entry);
}

const url = (pkg: Package, path: string) => "/wilayah-data/atlas/" + pkg + "/" + path;
const finite = (values: unknown, length: number): values is number[] =>
  Array.isArray(values) && values.length === length && values.every(Number.isFinite);

export async function catalog() {
  const [combined, green, landmarks, vegetation] = await Promise.all([
    inventory("gabungan"),
    inventory("vegetasi"),
    catalogFile<{ root: Tile }>("gabungan", "landmark/tileset.json"),
    catalogFile<Vegetation>("vegetasi", "vegetasi/indeks.json"),
  ]);
  const landmarkModels = (landmarks.root.children ?? []).flatMap(tile => {
    const path = "landmark/" + tile.content?.uri;
    const region = tile.boundingVolume?.region;
    if (!landmarkPath.test(path) || !finite(tile.transform, 16) || !finite(region, 6)) return [];
    const entry = getEntry(combined.entries, path);
    return [{ url: url("gabungan", path), transform: tile.transform, region, sha256: entry.sha256 }];
  });
  if (landmarkModels.length !== 2 || new Set(landmarkModels.map(row => row.url)).size !== 2 ||
      vegetation.skema !== 1 || vegetation.spesies.length !== 3) {
    throw new Error("Katalog model Atlas tidak lengkap.");
  }
  const models = vegetation.spesies.map(species => {
    const path = species.url.replace(/^\/dunia\//, "").replace(/\.glb$/, "-lod2.glb");
    if (!treePath.test(path)) throw new Error("Model pohon di luar daftar.");
    return { url: url("vegetasi", path), sha256: getEntry(green.entries, path).sha256 };
  });
  const tiles = vegetation.ubin.map(tile => {
    const path = tile.url.replace(/^\/dunia\//, "");
    if (!canopyPath.test(path) || !finite(tile.bbox, 4) || !Number.isSafeInteger(tile.jumlah) ||
        tile.jumlah < 1 || getEntry(green.entries, path).ukuran !== tile.jumlah * 24) {
      throw new Error("Ubin kanopi berbeda dari manifest.");
    }
    return { url: url("vegetasi", path), bbox: tile.bbox, count: tile.jumlah };
  });
  const origin = Object.values(green.manifest.pusat_kendal);
  const { lon, lat, tinggi } = green.manifest.pusat_kendal;
  if (!origin.every(Number.isFinite)) throw new Error("Titik asal kanopi tidak sah.");
  return {
    landmarks: landmarkModels,
    vegetation: { origin: [lon, lat, tinggi], models, tiles },
    attribution: green.manifest.atribusi.filter(item =>
      ["gedtm30", "geoid", "glo30", "wbm", "etopo", "darat-laut", "kanopi", "worldcover", "gmw", "osm"].includes(item.sumber)),
  };
}

export const unavailable = () =>
  Response.json({ message: "Aset Atlas lokal tidak tersedia." }, { status: 503 });

export async function boundary(level: "kecamatan" | "desa", expectedHash: string) {
  const data = await bytes("public/data/kendal-" + level + ".geojson", 2_000_000);
  if (createHash("sha256").update(data).digest("hex") !== expectedHash) {
    throw new Error("Batas Atlas berbeda dari snapshot Kendal.");
  }
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": "application/geo+json", "Cache-Control": "no-cache" },
  });
}

function byteRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  if ((match[1] && !Number.isSafeInteger(Number(match[1]))) || (match[2] && !Number.isSafeInteger(Number(match[2])))) return null;
  const first = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const last = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return Number.isSafeInteger(first) && first >= 0 && first <= last && first < size ? { first, last } : null;
}

function rangeBody(handle: FileHandle, first: number, last: number, signal: AbortSignal) {
  let offset = first;
  let closed = false;
  let onAbort: () => void;
  async function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", onAbort);
    await handle.close();
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      onAbort = () => {
        if (closed) return;
        controller.close();
        void close().catch(() => {});
      };
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
    },
    async pull(controller) {
      try {
        const buffer = new Uint8Array(Math.min(64 * 1024, last - offset + 1));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
        if (closed) return;
        if (bytesRead === 0) throw new Error("Aset Atlas berhenti sebelum rentang selesai.");
        offset += bytesRead;
        controller.enqueue(buffer.subarray(0, bytesRead));
        if (offset > last) {
          controller.close();
          await close();
        }
      } catch (error) {
        if (closed) return;
        controller.error(error);
        await close();
      }
    },
    cancel: close,
  });
}

async function streamAsset(request: Request, pkg: Package, path: string, type: string) {
  let handle: FileHandle | undefined;
  try {
    const { entries } = await inventory(pkg);
    if (!entries.has(path)) return new Response(null, { status: 404 });
    const entry = getEntry(entries, path);
    handle = await atlasFile(packagePath(pkg, path));
    const info = await handle.stat();
    if (!info.isFile() || info.size !== entry.ukuran) return unavailable();
    const headers = new Headers({
      "Content-Type": type, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff",
      ETag: '"' + entry.sha256 + '"', "Accept-Ranges": "bytes",
    });
    const requested = request.headers.get("Range");
    const ifRange = request.headers.get("If-Range");
    const useRange = requested !== null && (!ifRange || ifRange === headers.get("ETag"));
    const range = useRange ? byteRange(requested, info.size) : { first: 0, last: info.size - 1 };
    if (!range) {
      headers.set("Content-Range", "bytes */" + info.size);
      return new Response(null, { status: 416, headers });
    }
    const { first, last } = range;
    headers.set("Content-Length", String(last - first + 1));
    if (useRange) headers.set("Content-Range", `bytes ${first}-${last}/${info.size}`);
    const status = useRange ? 206 : 200;
    if (request.method === "HEAD") return new Response(null, { status, headers });
    const stream = rangeBody(handle, first, last, request.signal);
    handle = undefined; // Ownership belongs to the stream until completion or cancellation.
    return new Response(stream, { status, headers });
  } catch {
    return unavailable();
  } finally {
    await handle?.close();
  }
}

export function terrain(request: Request) {
  return streamAsset(request, "base", terrainPath, "application/vnd.pmtiles");
}

export function atlasAsset(request: Request, [pack, ...segments]: string[]) {
  if (segments.some(segment => !/^[a-z0-9.-]+$/.test(segment) || segment === "." || segment === "..")) {
    return new Response(null, { status: 404 });
  }
  const path = segments.join("/");
  if (pack === "gabungan" && path === "permukaan/permukaan.pmtiles") {
    return streamAsset(request, pack, path, "application/vnd.pmtiles");
  }
  if (pack === "gabungan" && (landmarkPath.test(path) || buildingPath.test(path))) return streamAsset(request, pack, path, "model/gltf-binary");
  if (pack === "vegetasi" && treePath.test(path)) return streamAsset(request, pack, path, "model/gltf-binary");
  if (pack === "vegetasi" && canopyPath.test(path)) return streamAsset(request, pack, path, "application/octet-stream");
  return new Response(null, { status: 404 });
}

type BuildingTile = { url: string; transform: number[]; region: number[]; sha256: string; lod: 14 | 16 };
const buildingPath = /^bangunan\/(14|16)\/\d{1,5}-\d{1,5}\.glb$/;
const decoderHash = "d428e73a000057c6c94bfcedc3412d0c2dc14ca8800e88553aab05113ad2bf19";

export async function buildingCatalog() {
  const [manifest, tiles] = await Promise.all([
    inventory("gabungan"), catalogFile<{root: Tile}>("gabungan", "bangunan/tileset.json"),
  ]);
  function entry(tile: Tile, lod: 14 | 16): BuildingTile {
    const path = "bangunan/" + tile.content?.uri;
    if (!buildingPath.test(path) || !path.startsWith("bangunan/" + lod + "/") ||
        !finite(tile.transform, 16) || !finite(tile.boundingVolume?.region, 6)) {
      throw new Error("Ubin bangunan Atlas tidak sah.");
    }
    return {url: url("gabungan", path), transform: tile.transform, region: tile.boundingVolume.region,
      sha256: getEntry(manifest.entries, path).sha256, lod};
  }
  const seen = new Set<string>();
  const groups = (tiles.root.children ?? []).map(tile => ({
    ...entry(tile, 14), children: (tile.children ?? []).map(child => entry(child, 16)),
  }));
  for (const group of groups) for (const item of [group, ...group.children]) {
    if (seen.has(item.url)) throw new Error("Jalur ubin bangunan duplikat.");
    seen.add(item.url);
  }
  if (!seen.size) throw new Error("Katalog ubin bangunan kosong.");
  return {tiles: groups};
}

export async function meshoptDecoder() {
  const data = await bytes("public/vendor/meshopt_decoder.module.js", 100_000);
  if (createHash("sha256").update(data).digest("hex") !== decoderHash) return unavailable();
  return new Response(new Uint8Array(data), {headers: {"Content-Type": "text/javascript; charset=utf-8",
    "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"}});
}
