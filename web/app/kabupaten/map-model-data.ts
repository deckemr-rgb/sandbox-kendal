import { MercatorCoordinate } from "maplibre-gl";
import { decodeGlb, type Mesh, type Meshopt, type Vec3 } from "./map-glb";

type Model = { url: string; sha256: string };
export type Landmark = Model & { transform: number[]; region: number[] };
type CanopyTile = { url: string; bbox: number[]; count: number };
export type AtlasCatalog = {
  landmarks: Landmark[];
  vegetation: { origin: Vec3; models: Model[]; tiles: CanopyTile[] };
  attribution: { sumber: string; teks: string; lisensi: string; url: string }[];
};

const major = 6378137;
const eccentricity2 = 6.6943799901413165e-3;
const rad = Math.PI / 180;
export const mercatorOrigin = MercatorCoordinate.fromLngLat([110.144535, -7.019035]);

export async function atlasResponse(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Aset Atlas tidak dapat dibaca.");
  return response;
}

async function model(entry: Model, signal: AbortSignal, decoder?: Meshopt) {
  const response = await atlasResponse(entry.url, signal);
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") !== entry.sha256) {
    throw new Error("Checksum GLB Atlas berbeda dari manifest.");
  }
  signal.throwIfAborted();
  return decodeGlb(bytes, decoder);
}

function geographic([x, y, z]: Vec3): Vec3 {
  const horizontal = Math.hypot(x, y);
  let latitude = Math.atan2(z, horizontal * (1 - eccentricity2));
  let radius = major;
  for (let i = 0; i < 4; i++) {
    const sine = Math.sin(latitude);
    radius = major / Math.sqrt(1 - eccentricity2 * sine * sine);
    latitude = Math.atan2(z + eccentricity2 * radius * sine, horizontal);
  }
  return [Math.atan2(y, x) / rad, latitude / rad, horizontal / Math.cos(latitude) - radius];
}

function mercator(ecef: Vec3, raise = 0): Vec3 {
  const [lon, lat, height] = geographic(ecef);
  const xyz = MercatorCoordinate.fromLngLat([lon, lat], height + raise);
  return [xyz.x - mercatorOrigin.x, xyz.y - mercatorOrigin.y, xyz.z];
}

function ecefPosition(m: number[], x: number, y: number, z: number): Vec3 {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

export async function landmarkMesh(entry: Landmark, signal: AbortSignal, decoder?: Meshopt) {
  const { vertices } = await model(entry, signal, decoder);
  for (let i = 0; i < vertices.length; i += 6) {
    const [x, y, z] = mercator(ecefPosition(entry.transform, vertices[i], -vertices[i + 2], vertices[i + 1]));
    vertices[i] = x;
    vertices[i + 1] = y;
    vertices[i + 2] = z;
  }
  return vertices;
}

function enuMatrix([lon, lat, height]: Vec3) {
  const sl = Math.sin(lon * rad), cl = Math.cos(lon * rad);
  const sp = Math.sin(lat * rad), cp = Math.cos(lat * rad);
  const n = major / Math.sqrt(1 - eccentricity2 * sp * sp);
  return [
    -sl, cl, 0, 0, -sp * cl, -sp * sl, cp, 0, cp * cl, cp * sl, sp, 0,
    (n + height) * cp * cl, (n + height) * cp * sl, (n * (1 - eccentricity2) + height) * sp, 1,
  ];
}

export function treeModels(catalog: AtlasCatalog, signal: AbortSignal) {
  return Promise.all(catalog.vegetation.models.map(entry => model(entry, signal)));
}

export async function canopyMesh(tile: CanopyTile, origin: Vec3, trees: Mesh[], signal: AbortSignal) {
  const bytes = await (await atlasResponse(tile.url, signal)).arrayBuffer();
  const records = new DataView(bytes);
  if (records.byteLength !== tile.count * 24) throw new Error("Ubin kanopi tidak cocok dengan indeks Atlas.");
  const frame = enuMatrix(origin);
  const vertices: number[] = [];
  let count = 0;
  // Space samples over each selected tile, including when a tile holds thousands of points.
  for (let sample = 0; sample < Math.min(tile.count, 144); sample++) {
    const i = Math.floor(sample * tile.count / Math.min(tile.count, 144)) * 24;
    const east = records.getFloat32(i, true), north = records.getFloat32(i + 4, true), up = records.getFloat32(i + 8, true);
    const scale = records.getFloat32(i + 12, true), rotation = records.getFloat32(i + 16, true);
    const mesh = trees[records.getUint8(i + 20)]?.vertices;
    if (!mesh || ![east, north, up, scale, rotation].every(Number.isFinite) || scale <= 0) continue;
    const [lon, lat, height] = geographic(ecefPosition(frame, east, north, up));
    // The source nests the point 0.12 m below its DEM. Lift it 1 m to reduce
    // downsampled terrain occlusion without replacing the point's recorded datum.
    const point = MercatorCoordinate.fromLngLat([lon, lat], height + 1);
    const cos = Math.cos(rotation), sin = Math.sin(rotation);
    const factor = scale * point.meterInMercatorCoordinateUnits();
    const x = point.x - mercatorOrigin.x, y = point.y - mercatorOrigin.y;
    for (let vertex = 0; vertex < mesh.length; vertex += 6) {
      const dx = mesh[vertex], dz = mesh[vertex + 2];
      vertices.push(x + (dx * cos + dz * sin) * factor, y + (dz * cos - dx * sin) * factor,
        point.z + mesh[vertex + 1] * factor, mesh[vertex + 3], mesh[vertex + 4], mesh[vertex + 5]);
    }
    count++;
  }
  return { vertices: new Float32Array(vertices), count };
}

export type AtlasBuildingTile = Landmark & {lod: 14 | 16};
export type AtlasBuildingCatalog = {tiles: (AtlasBuildingTile & {children: AtlasBuildingTile[]})[]};

function combineFrames(parent: number[], child: number[]) {
  return Array.from({length: 16}, (_, offset) => {
    const row = offset % 4, col = offset - row;
    return parent[row] * child[col] + parent[row + 4] * child[col + 1] +
      parent[row + 8] * child[col + 2] + parent[row + 12] * child[col + 3];
  });
}

export function visibleBuildings(index: AtlasBuildingCatalog, area: number[], lon: number, lat: number, zoom: number) {
  if (zoom < 11) return [];
  const overlaps = ([w,s,e,n]: number[]) => w <= area[2] && e >= area[0] && s <= area[3] && n >= area[1];
  const degrees = ({region}: AtlasBuildingTile) => region.slice(0, 4).map(value => value / rad);
  const order = (tile: AtlasBuildingTile) => {
    const [w,s,e,n] = degrees(tile);
    // Prefer the tile under the camera, followed by its nearest neighbors.
    return Math.hypot(lon - Math.min(e, Math.max(w, lon)), lat - Math.min(n, Math.max(s, lat)));
  };
  const groups = index.tiles.filter(tile => overlaps(degrees(tile)));
  const lod = zoom < 14.5 ? groups : groups.flatMap(group => group.children.length ? group.children
    .filter(child => overlaps(degrees(child))).map(child => ({...child, transform: combineFrames(group.transform, child.transform)})) : [group]);
  return lod.sort((a, b) => order(a) - order(b)).slice(0, zoom < 14.5 ? 4 : 8);
}

let loadingDecoder: Promise<Meshopt> | undefined;
async function buildingDecoder() {
  const url = "/wilayah-data/atlas/meshopt.mjs";
  loadingDecoder ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)
    .then(async ({MeshoptDecoder}: {MeshoptDecoder: Meshopt}) => { await MeshoptDecoder.ready; return MeshoptDecoder; })
    .catch(error => { loadingDecoder = undefined; throw error; });
  return loadingDecoder;
}

export async function buildingMesh(tile: AtlasBuildingTile, signal: AbortSignal) {
  const decoder = await buildingDecoder();
  signal.throwIfAborted();
  return landmarkMesh(tile, signal, decoder);
}
