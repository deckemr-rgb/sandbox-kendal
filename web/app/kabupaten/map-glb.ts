import { mat3, mat4, vec3 } from "gl-matrix";

type Accessor = {
  bufferView: number; byteOffset?: number; count: number; componentType: number; type: string; normalized?: boolean;
};
type EncodedView = {
  buffer: number; byteOffset?: number; byteLength: number; byteStride: number;
  count: number; mode: string; filter?: string;
};
type View = {
  buffer: number; byteOffset?: number; byteLength: number; byteStride?: number;
  extensions?: {EXT_meshopt_compression?: EncodedView};
};
type Primitive = {attributes: {POSITION: number; NORMAL: number; COLOR_0?: number}; indices?: number; material?: number; mode?: number};
type Node = {
  mesh?: number; children?: number[];
  matrix?: number[]; rotation?: [number, number, number, number];
  translation?: [number, number, number]; scale?: [number, number, number];
};
type Document = {
  accessors: Accessor[]; bufferViews: View[]; nodes: Node[];
  scene?: number; scenes: {nodes: number[]}[];
  meshes: {primitives: Primitive[]}[];
  materials?: {pbrMetallicRoughness?: {baseColorFactor?: number[]}}[];
  extensionsRequired?: string[];
};
export type Vec3 = [number, number, number];
export type Mesh = {vertices: Float32Array};
export type Meshopt = {
  ready: Promise<void>;
  decodeGltfBuffer(target: Uint8Array, count: number, stride: number, source: Uint8Array, mode: string, filter?: string): void;
};
const viewBudget = 32_000_000;

function component(data: DataView, offset: number, type: number, normalized: boolean) {
  switch (type) {
    case 5120: return normalized ? Math.max(-1, data.getInt8(offset) / 127) : data.getInt8(offset);
    case 5121: return data.getUint8(offset) / (normalized ? 255 : 1);
    case 5122: return normalized ? Math.max(-1, data.getInt16(offset, true) / 32767) : data.getInt16(offset, true);
    case 5123: return data.getUint16(offset, true) / (normalized ? 65535 : 1);
    case 5125: return data.getUint32(offset, true);
    case 5126: return data.getFloat32(offset, true);
    default: throw new Error("Komponen GLB Atlas tidak didukung.");
  }
}

export function decodeGlb(buffer: ArrayBuffer, meshopt?: Meshopt): Mesh {
  const file = new DataView(buffer);
  if (buffer.byteLength < 28 || file.getUint32(0, true) !== 0x46546c67 || file.getUint32(4, true) !== 2 ||
      file.getUint32(8, true) !== buffer.byteLength || file.getUint32(16, true) !== 0x4e4f534a) {
    throw new Error("Header GLB Atlas tidak sah.");
  }
  const jsonSize = file.getUint32(12, true);
  const bin = 20 + jsonSize;
  if (bin + 8 > buffer.byteLength || file.getUint32(bin + 4, true) !== 0x004e4942 ||
      bin + 8 + file.getUint32(bin, true) !== buffer.byteLength) throw new Error("Chunk biner GLB Atlas tidak sah.");
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonSize))) as Document;
  // KTX2 material textures are intentionally skipped in this color-only geometry renderer.
  const supported = meshopt ? ["KHR_mesh_quantization", "EXT_meshopt_compression", "KHR_texture_basisu"] : [];
  if (doc.extensionsRequired?.some(name => !supported.includes(name))) throw new Error("Ekstensi GLB Atlas tidak didukung.");
  const binary = new DataView(buffer, bin + 8);
  const expanded = new Map<number, DataView>();
  let decodedBytes = 0;

  function unpack(id: number, view: View): DataView {
    const ext = view.extensions?.EXT_meshopt_compression;
    if (!ext) {
      const offset = view.byteOffset ?? 0;
      if (view.buffer !== 0 || offset < 0 || offset + view.byteLength > binary.byteLength) throw new Error("Buffer GLB tidak sah.");
      return new DataView(buffer, binary.byteOffset + offset, view.byteLength);
    }
    const existing = expanded.get(id);
    if (existing) return existing;
    const offset = ext.byteOffset ?? 0;
    if (!meshopt || ext.buffer !== 0 || offset < 0 || ext.byteLength <= 0 || offset + ext.byteLength > binary.byteLength ||
        ext.count <= 0 || ext.byteStride <= 0 || ext.count * ext.byteStride !== view.byteLength ||
        (decodedBytes += view.byteLength) > viewBudget) throw new Error("Buffer meshopt Atlas tidak sah.");
    const unpacked = new Uint8Array(view.byteLength);
    meshopt.decodeGltfBuffer(unpacked, ext.count, ext.byteStride,
      new Uint8Array(buffer, binary.byteOffset + offset, ext.byteLength), ext.mode, ext.filter);
    const data = new DataView(unpacked.buffer);
    expanded.set(id, data);
    return data;
  }

  function reader(id: number, kinds: string[], types: number[]) {
    const accessor = doc.accessors[id];
    if (!accessor || !kinds.includes(accessor.type) || !types.includes(accessor.componentType)) {
      throw new Error("Accessor GLB Atlas tidak didukung.");
    }
    const view = doc.bufferViews[accessor.bufferView];
    const data = unpack(accessor.bufferView, view);
    const start = accessor.byteOffset ?? 0;
    const size = accessor.componentType >= 5125 ? 4 : accessor.componentType >= 5122 ? 2 : 1;
    const length = accessor.type === "SCALAR" ? 1 : accessor.type === "VEC3" ? 3 : 4;
    const stride = view.byteStride ?? view.extensions?.EXT_meshopt_compression?.byteStride ?? size * length;
    if (start < 0 || stride < size * length || accessor.count <= 0 ||
        start + (accessor.count - 1) * stride + size * length > data.byteLength) throw new Error("Accessor GLB tidak sah.");
    return {count: accessor.count, get: (i: number, j = 0) =>
      component(data, start + i * stride + j * size, accessor.componentType, accessor.normalized === true)};
  }

  const vertices: number[] = [];
  const p = vec3.create(), n = vec3.create();
  const path = new Set<number>();
  function visit(id: number, parent: mat4) {
    const node = doc.nodes[id];
    if (!node || path.has(id) || path.size > 80) throw new Error("Node GLB tidak sah.");
    path.add(id);
    const local = node.matrix ? new Float32Array(node.matrix) : mat4.fromRotationTranslationScale(
      mat4.create(), node.rotation ?? [0, 0, 0, 1], node.translation ?? [0, 0, 0], node.scale ?? [1, 1, 1]);
    const world = mat4.multiply(local, parent, local);
    const inverse = mat3.normalFromMat4(mat3.create(), world);
    if (!inverse) throw new Error("Transform GLB Atlas tidak dapat dibalik.");
    if (node.mesh !== undefined) for (const primitive of doc.meshes[node.mesh].primitives) {
      if (primitive.mode !== undefined && primitive.mode !== 4) throw new Error("GLB Atlas harus berupa segitiga.");
      const pos = reader(primitive.attributes.POSITION, ["VEC3"], [5120, 5121, 5122, 5123, 5126]);
      const normal = reader(primitive.attributes.NORMAL, ["VEC3"], [5120, 5122, 5126]);
      const attributeColor = primitive.attributes.COLOR_0;
      const vertexColor = attributeColor === undefined ? undefined : reader(attributeColor, ["VEC3", "VEC4"], [5121, 5123, 5126]);
      const ix = primitive.indices === undefined ? undefined : reader(primitive.indices, ["SCALAR"], [5121, 5123, 5125]);
      const color = doc.materials?.[primitive.material ?? -1]?.pbrMetallicRoughness?.baseColorFactor ??
        (vertexColor ? [1, 1, 1] : [.64, .58, .49]);
      const count = ix?.count ?? pos.count;
      if (count % 3 || vertices.length + count * 6 > 4_500_000) throw new Error("Mesh GLB Atlas melampaui anggaran.");
      for (let i = 0; i < count; i++) {
        const index = ix ? ix.get(i) : i;
        if (index >= pos.count || index >= normal.count || (vertexColor && index >= vertexColor.count)) {
          throw new Error("Indeks vertex GLB di luar buffer.");
        }
        vec3.set(p, pos.get(index), pos.get(index, 1), pos.get(index, 2));
        vec3.transformMat4(p, p, world);
        vec3.set(n, normal.get(index), normal.get(index, 1), normal.get(index, 2));
        vec3.transformMat3(n, n, inverse);
        vec3.normalize(n, n);
        const light = .62 + .38 * Math.max(0, .36 * n[0] + .86 * n[1] - .36 * n[2]);
        vertices.push(...p, ...color.slice(0, 3).map((channel, indexColor) =>
          Math.pow(Math.max(0, channel * (vertexColor?.get(index, indexColor) ?? 1) * light), 1 / 2.2)));
      }
    }
    for (const child of node.children ?? []) visit(child, world);
    path.delete(id);
  }
  for (const node of doc.scenes[doc.scene ?? 0].nodes) visit(node, mat4.create());
  if (!vertices.length) throw new Error("GLB Atlas tidak memuat segitiga.");
  return {vertices: new Float32Array(vertices)};
}
