import { mat3, mat4, vec3 } from "gl-matrix";

type Accessor = {
  bufferView: number; byteOffset?: number; count: number; componentType: number; type: string;
};
type View = { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number };
type Primitive = { attributes: { POSITION: number; NORMAL: number }; indices?: number; material?: number; mode?: number };
type Node = {
  mesh?: number; children?: number[];
  matrix?: number[]; rotation?: [number, number, number, number];
  translation?: [number, number, number]; scale?: [number, number, number];
};
type Document = {
  accessors: Accessor[]; bufferViews: View[]; nodes: Node[];
  scene?: number; scenes: { nodes: number[] }[];
  meshes: { primitives: Primitive[] }[];
  materials?: { pbrMetallicRoughness?: { baseColorFactor?: number[] } }[];
  extensionsRequired?: string[];
};
export type Vec3 = [number, number, number];
export type Mesh = { vertices: Float32Array };

// Only the uncompressed triangular geometry and material colours used by the allowlisted
// landmark and LOD2 models. No subresource URLs or runtime extensions are resolved.
export function decodeGlb(buffer: ArrayBuffer): Mesh {
  const file = new DataView(buffer);
  if (file.getUint32(0, true) !== 0x46546c67 || file.getUint32(4, true) !== 2 ||
      file.getUint32(8, true) !== buffer.byteLength || file.getUint32(16, true) !== 0x4e4f534a) {
    throw new Error("Header GLB Atlas tidak sah.");
  }
  const jsonSize = file.getUint32(12, true);
  const bin = 20 + jsonSize;
  if (file.getUint32(bin + 4, true) !== 0x004e4942 || bin + 8 + file.getUint32(bin, true) !== buffer.byteLength) {
    throw new Error("Chunk biner GLB Atlas tidak sah.");
  }
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonSize))) as Document;
  if (doc.extensionsRequired?.length) throw new Error("Ekstensi GLB Atlas tidak didukung.");
  const binary = new DataView(buffer, bin + 8);

  function reader(id: number, vector: boolean) {
    const accessor = doc.accessors[id];
    const view = doc.bufferViews[accessor.bufferView];
    const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const size = vector ? 12 : accessor.componentType === 5125 ? 4 : accessor.componentType === 5123 ? 2 : 1;
    const stride = view.byteStride ?? size;
    if (view.buffer !== 0 || stride < size || accessor.count <= 0 ||
        (accessor.byteOffset ?? 0) + (accessor.count - 1) * stride + size > view.byteLength ||
        offset + (accessor.count - 1) * stride + size > binary.byteLength ||
        (vector ? accessor.type !== "VEC3" || accessor.componentType !== 5126 :
          accessor.type !== "SCALAR" || ![5121, 5123, 5125].includes(accessor.componentType))) {
      throw new Error("Accessor GLB Atlas tidak didukung.");
    }
    return { count: accessor.count, size, at: (i: number) => offset + i * stride };
  }

  const vertices: number[] = [];
  const p = vec3.create(), n = vec3.create();
  function visit(id: number, parent: mat4) {
    const node = doc.nodes[id];
    const local = node.matrix ? new Float32Array(node.matrix) : mat4.fromRotationTranslationScale(
      mat4.create(), node.rotation ?? [0, 0, 0, 1], node.translation ?? [0, 0, 0], node.scale ?? [1, 1, 1]);
    const world = mat4.multiply(local, parent, local);
    const inverse = mat3.normalFromMat4(mat3.create(), world);
    if (!inverse) throw new Error("Transform GLB Atlas tidak dapat dibalik.");
    if (node.mesh !== undefined) for (const primitive of doc.meshes[node.mesh].primitives) {
      if (primitive.mode !== undefined && primitive.mode !== 4) throw new Error("GLB Atlas harus berupa segitiga.");
      const pos = reader(primitive.attributes.POSITION, true);
      const normal = reader(primitive.attributes.NORMAL, true);
      const ix = primitive.indices === undefined ? undefined : reader(primitive.indices, false);
      const color = doc.materials?.[primitive.material ?? -1]?.pbrMetallicRoughness?.baseColorFactor ?? [.64, .58, .49];
      const count = ix?.count ?? pos.count;
      if (count % 3 || vertices.length + count * 6 > 4_500_000) throw new Error("Mesh GLB Atlas melampaui anggaran.");
      for (let i = 0; i < count; i++) {
        const offset = ix?.at(i) ?? 0;
        const index = !ix ? i : ix.size === 4 ? binary.getUint32(offset, true) :
          ix.size === 2 ? binary.getUint16(offset, true) : binary.getUint8(offset);
        if (index >= pos.count || index >= normal.count) throw new Error("Indeks vertex GLB di luar buffer.");
        const a = pos.at(index), b = normal.at(index);
        vec3.set(p, binary.getFloat32(a, true), binary.getFloat32(a + 4, true), binary.getFloat32(a + 8, true));
        vec3.transformMat4(p, p, world);
        vec3.set(n, binary.getFloat32(b, true), binary.getFloat32(b + 4, true), binary.getFloat32(b + 8, true));
        vec3.transformMat3(n, n, inverse);
        vec3.normalize(n, n);
        const light = .62 + .38 * Math.max(0, .36 * n[0] + .86 * n[1] - .36 * n[2]);
        vertices.push(...p, ...color.slice(0, 3).map(channel => Math.pow(channel * light, 1 / 2.2)));
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  }
  for (const node of doc.scenes[doc.scene ?? 0].nodes) visit(node, mat4.create());
  if (!vertices.length) throw new Error("GLB Atlas tidak memuat segitiga.");
  return { vertices: new Float32Array(vertices) };
}
