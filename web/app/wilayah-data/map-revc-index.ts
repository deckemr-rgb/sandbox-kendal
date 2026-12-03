import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { basename, resolve, sep } from "node:path";
import type { Polygon } from "geojson";
import geography from "../../../contracts/county/geography-index.json";
import { touchesSite } from "../kabupaten/site-editor-geometry";
import { cutoffAt, countyExtent, extentIntersects, geographyVersion, geometryExtent, normalizedName,
  snapshotPlacement, type Extent, type FeaturePage, type MapSnapshot, type SourceRecord, type SpatialFeature } from "./map-revc-contract";
import type { RoadGraph } from "./map-revc-routing";

type Manifest = Pick<MapSnapshot, "schema" | "cutoffAt" | "geographyVersion" | "payloadSha256" | "layers" | "admin" | "audit"> &
  {sources: SourceRecord[]};
type Query = {bbox: Extent; layers: string[]; text: string; admin: string | null; id: string | null; limit: number; offset: number};
type Location = {bbox: Extent; feature: SpatialFeature; terms: string};
const step = .01;
const hash = (value: Buffer) => createHash("sha256").update(value).digest("hex");
const atlasContext: SourceRecord = {
  id: "atlas-context", title: "Medan, model, vegetasi dan citra Atlas lokal", publisher: "Atlas Kendal",
  version: "paket Atlas skema 1", observedPeriod: "Citra Juli 2024–Agustus 2025; medan dan model memakai periode sumber yang beragam",
  releasedAt: null, availableBy: null, accessedAt: null, url: null, sha256: null,
  resolution: "Medan Terrarium; LOD z14/z16; kanopi taksiran",
  rights: "Akses lokal; izin redistribusi visual Atlas belum terverifikasi", attribution: "Atlas Kendal dan penyedia yang tercantum pada katalog",
};
const adminSource: SourceRecord = {
  id: "big-kendal-archive", title: "Indeks navigasi batas BIG / Atlas", publisher: "BIG / Atlas",
  version: geographyVersion, observedPeriod: null, releasedAt: null, availableBy: null,
  accessedAt: geography.source.accessed, url: null, sha256: geography.source.sha256,
  resolution: "Geometri Atlas, presisi survei belum terverifikasi", rights: geography.source.license, attribution: geography.source.label,
};
const fallbackLayers: MapSnapshot["layers"] = [
  {id: "admin", title: "Batas administrasi", status: "context", count: 306, mappedVillages: 286, unnamed: 0,
    sourceIds: [adminSource.id], reason: "Tanggal publikasi batas asli belum terbukti; digunakan sebagai referensi navigasi."},
  {id: "atlas", title: "Medan, GLB, kanopi dan citra Atlas", status: "context", count: null, mappedVillages: null, unnamed: null,
    sourceIds: [atlasContext.id], reason: "Paket visual digunakan sebagai konteks lokal."},
];

function snapshot(manifest?: Manifest, manifestSha256?: string): MapSnapshot {
  const layers = manifest ? [...manifest.layers, ...fallbackLayers] : fallbackLayers;
  const sources = manifest ? [...manifest.sources, atlasContext] : [adminSource, atlasContext];
  return {
    id: "kendal-asof-2026-11-30:" + (manifestSha256 ?? "navigation"),
    schema: 1, cutoffAt, geographyVersion,
    status: manifest ? "available" : "partial",
    manifestSha256: manifestSha256 ?? null, payloadSha256: manifest?.payloadSha256 ?? null,
    admin: manifest?.admin ?? {
      counts: {kecamatan: 20, desa: 286},
      boundaryHashes: {kecamatan: geography.source.boundaries.kecamatan.sha256, desa: geography.source.boundaries.desa.sha256},
    },
    sources: sources.map(row => ({...row, placement: snapshotPlacement(row)})), layers, audit: manifest?.audit,
  };
}

const fallback = snapshot();
type IndexCache = {opening?: Promise<FeatureIndex>; backoffUntil: number};
// Next can place every route in a separate runtime bundle in the same process.
const runtimes = globalThis as typeof globalThis & {kendalRevcIndexes?: Map<string, IndexCache>};
const indexes = runtimes.kendalRevcIndexes ??= new Map<string, IndexCache>();

function runtimeFolder() {
  const cwd = process.cwd();
  return resolve(process.env.REVC_RUNTIME_DIR ??
    resolve(cwd, basename(cwd) === "web" ? ".." : ".", ".runtime", "dec-revc"), "geography");
}

async function localFile(root: string, name: string, maxBytes: number) {
  const candidate = resolve(root, name);
  const actual = await realpath(/* turbopackIgnore: true */ candidate);
  if (actual.toLowerCase() !== candidate.toLowerCase() || !actual.toLowerCase().startsWith(root.toLowerCase() + sep)) throw new Error("Path out of scope");
  const info = await stat(/* turbopackIgnore: true */ actual);
  if (!info.isFile() || info.size > maxBytes) throw new Error("Unsupported index size");
  const data = await readFile(/* turbopackIgnore: true */ actual);
  if (data.length > maxBytes) throw new Error("Unsupported index size");
  return data;
}

async function loadIndex(folder: string) {
  const root = await realpath(/* turbopackIgnore: true */ folder);
  const raw = await localFile(root, "manifest.json", 1_000_000);
  const manifest = JSON.parse(raw.toString("utf8")) as Manifest;
  if (manifest.schema !== 1 || manifest.cutoffAt !== cutoffAt || manifest.geographyVersion !== geographyVersion ||
      !manifest.payloadSha256 || !/^[a-f0-9]{64}$/.test(manifest.payloadSha256) ||
      manifest.admin.counts.kecamatan !== 20 || manifest.admin.counts.desa !== 286 ||
      manifest.admin.boundaryHashes.kecamatan !== geography.source.boundaries.kecamatan.sha256 ||
      manifest.admin.boundaryHashes.desa !== geography.source.boundaries.desa.sha256) throw new Error("Index version not supported");
  const data = await localFile(root, manifest.payloadSha256 + ".json", 220_000_000);
  if (hash(data) !== manifest.payloadSha256) throw new Error("Index checksum mismatch");
  const { features, roadGraph } = JSON.parse(data.toString("utf8")) as { features: SpatialFeature[]; roadGraph: RoadGraph };
  const allowed = new Set(manifest.sources.filter(row => snapshotPlacement(row) === "baseline").map(row => row.id));
  return new FeatureIndex(snapshot(manifest, hash(raw)),
    features.filter(row => allowed.has(row.properties.sourceIds[0])),
    allowed.has("osm-java-20261129") ? roadGraph : {});
}

export async function getFeatureIndex() {
  const folder = runtimeFolder();
  let cache = indexes.get(folder);
  if (!cache) {
    cache = {backoffUntil: 0};
    indexes.set(folder, cache);
  }
  if (Date.now() < cache.backoffUntil) return null;
  const opened = cache.opening ??= loadIndex(folder);
  try {
    return await opened;
  } catch {
    if (cache.opening === opened) {
      cache.opening = undefined;
      cache.backoffUntil = Date.now() + 3000;
    }
    return null;
  }
}

export async function getMapSnapshot() {
  return (await getFeatureIndex())?.snapshot ?? fallback;
}

class FeatureIndex {
  private grid = new Map<string, Location[]>();
  private byId = new Map<string, Location>();
  private layers = new Map<string, Location[]>();

  constructor(readonly snapshot: MapSnapshot, features: SpatialFeature[], readonly roadGraph: RoadGraph) {
    for (const feature of features) {
      const p = feature.properties;
      const loc = {feature, bbox: geometryExtent(feature.geometry), terms: normalizedName([p.name, p.category, feature.id].join(" "))};
      this.byId.set(feature.id, loc);
      const list = this.layers.get(p.layer) ?? [];
      if (!list.length) this.layers.set(p.layer, list);
      list.push(loc);
      for (const cell of this.cells(loc.bbox)) {
        const bin = this.grid.get(cell) ?? [];
        if (!bin.length) this.grid.set(cell, bin);
        bin.push(loc);
      }
    }
  }

  private *cells([w, s, e, n]: Extent) {
    const [west, south, east, north] = countyExtent;
    for (let x = Math.floor(Math.max(w, west) / step); x <= Math.floor(Math.min(e, east) / step); x++) {
      for (let y = Math.floor(Math.max(s, south) / step); y <= Math.floor(Math.min(n, north) / step); y++) yield x + "," + y;
    }
  }

  private candidates(bbox: Extent) {
    const called = new Set<Location>();
    for (const cell of this.cells(bbox)) for (const loc of this.grid.get(cell) ?? []) called.add(loc);
    return called;
  }

  query({bbox, layers, text, admin, id, limit, offset}: Query): FeaturePage {
    const only = id ? this.byId.get(id) : undefined;
    const candidates = id ? only ? [only] : [] :
      text && layers.length ? layers.flatMap(layer => this.layers.get(layer) ?? []) : this.candidates(bbox);
    const terms = normalizedName(text);
    const selected: SpatialFeature[] = [];
    for (const {feature, bbox: extent, terms: haystack} of candidates) {
      const p = feature.properties;
      if ((!id && !extentIntersects(extent, bbox)) || (layers.length && !layers.includes(p.layer)) ||
          (admin && !p.adminIds.includes(admin) && !p.districtIds.includes(admin)) ||
          (terms && !haystack.includes(terms))) continue;
      selected.push(feature);
    }
    selected.sort((a, b) => a.id.localeCompare(b.id, "en"));
    const available = new Set(this.snapshot.layers.filter(row => row.status === "available").map(row => row.id));
    return { type: "FeatureCollection", snapshotId: this.snapshot.id,
      status: layers.every(layer => available.has(layer)) ? "available" : "partial",
      total: selected.length, nextOffset: offset + limit < selected.length ? offset + limit : null,
      features: selected.slice(offset, offset + limit) };
  }

  intersect(polygon: Polygon, layers: string[], offset: number, limit: number) {
    const bbox = geometryExtent(polygon);
    const selected: SpatialFeature[] = [];
    const counts: Record<string, number> = {};
    for (const {feature, bbox: extent} of this.candidates(bbox)) {
      const layer = feature.properties.layer;
      if ((layers.length && !layers.includes(layer)) || !extentIntersects(extent, bbox) || !touchesSite(feature.geometry, polygon)) continue;
      counts[layer] = (counts[layer] ?? 0) + 1;
      selected.push(feature);
    }
    selected.sort((a, b) => a.id.localeCompare(b.id, "en"));
    return {type: "FeatureCollection" as const, snapshotId: this.snapshot.id, counts, total: selected.length,
      features: selected.slice(offset, offset + limit), nextOffset: offset + limit < selected.length ? offset + limit : null};
  }
}

export function parseFeatureQuery(url: URL): Query {
  const bboxValue = url.searchParams.get("bbox");
  const bbox = bboxValue ? bboxValue.split(",").map(value => value.trim() ? Number(value) : NaN) : countyExtent;
  const layers = [...new Set((url.searchParams.get("layers") ?? "").split(",").filter(Boolean))].sort();
  const text = (url.searchParams.get("q") ?? "").trim();
  const admin = url.searchParams.get("admin");
  const id = url.searchParams.get("id");
  const limit = Number(url.searchParams.get("limit") ?? "120");
  const offset = Number(url.searchParams.get("offset") ?? "0");
  if (bbox.length !== 4 || !bbox.every(Number.isFinite) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3] ||
      bbox[0] < -180 || bbox[2] > 180 || bbox[1] < -85.052 || bbox[3] > 85.052 ||
      layers.length > 16 || !layers.every(layer => /^[a-z-]{1,30}$/.test(layer)) ||
      text.length > 100 || (admin !== null && !/^33\.24\.\d{2}(\.\d{4})?$/.test(admin)) ||
      (id !== null && !/^[a-z0-9][a-z0-9._:\/#-]{0,147}$/i.test(id)) ||
      !Number.isInteger(limit) || limit < 1 || limit > 500 || !Number.isInteger(offset) || offset < 0 || offset > 300000) {
    throw new Error("Parameter fitur wilayah tidak sah.");
  }
  return {bbox: bbox as Extent, layers, text, admin, id, limit, offset};
}

export async function readSmallJson(request: Request, maxBytes = 65536): Promise<unknown> {
  if (!request.body || (Number(request.headers.get("content-length")) || 0) > maxBytes) throw new Error("Payload terlalu besar atau kosong.");
  const decoder = new TextDecoder("utf-8", {fatal: true});
  const reader = request.body.getReader();
  let size = 0;
  let text = "";
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Payload terlalu besar.");
      }
      text += decoder.decode(value, {stream: true});
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

export function missingIndex() {
  return Response.json({status: "partial", message: "Indeks fitur lokal belum tersedia."}, {status: 503});
}
