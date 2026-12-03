import type { CustomLayerInterface, Map as AtlasMap } from "maplibre-gl";
import {
  atlasResponse, buildingMesh, canopyMesh, landmarkMesh, mercatorOrigin, treeModels, visibleBuildings,
  type AtlasCatalog, type AtlasBuildingCatalog,
} from "./map-model-data";

export const modelLayerId = "kendal-model-atlas";
const degrees = 180 / Math.PI;
const vertexSource = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 diffuse;
uniform mat4 u_atlas_transform;
out vec3 color;
void main() {
  gl_Position = u_atlas_transform * vec4(position, 1.0);
  color = diffuse;
}`;
const fragmentSource = `#version 300 es
precision mediump float;
in vec3 color;
out vec4 atlasColor;
void main() { atlasColor = vec4(color, 1.0); }
`;

type Batch = { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; vertices: number; trees: number };
export type ModelDraw = { landmarks: string[]; canopyTiles: string[]; trees: number; buildings: number; buildingLods: number[] };
export type ModelStatus = { draw: ModelDraw; issue?: boolean };

function createProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new Error("Program model 3D gagal ditautkan.");
  }
  return program;
}

function upload(gl: WebGL2RenderingContext, data: Float32Array, trees = 0): Batch {
  const vao = gl.createVertexArray()!, buffer = gl.createBuffer()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return { vao, buffer, vertices: data.length / 6, trees };
}

function overlaps([west, south, east, north]: number[], area: number[]) {
  return west <= area[2] && east >= area[0] && south <= area[3] && north >= area[1];
}

export function atlasModels(
  report: (status: ModelStatus) => void,
  onCatalog: (catalog: AtlasCatalog) => void,
  showBuildings = false,
): CustomLayerInterface {
  const life = new AbortController();
  const batches = new Map<string, Batch>();
  let batchLoad: AbortController | undefined;
  let details: AtlasCatalog | undefined;
  let buildings: AtlasBuildingCatalog | undefined;
  let buildingsLoading = false;
  let program: WebGLProgram;
  let gl: WebGL2RenderingContext;
  let map: AtlasMap;
  let active = new Set<string>();
  let lastReport = "";
  let issue = false;

  function dispose(batch: Batch) {
    gl.deleteVertexArray(batch.vao);
    gl.deleteBuffer(batch.buffer);
  }

  async function refresh() {
    if (!details || life.signal.aborted) return;
    const { landmarks, vegetation } = details;
    const bounds = map.getBounds();
    const area = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
    const center = map.getCenter();
    const relevant = landmarks.filter(item => overlaps(item.region.slice(0, 4).map(n => n * degrees), area));
    const tiles = vegetation.tiles.filter(item => overlaps(item.bbox, area)).map(item => ({
      item, distance: Math.hypot(center.lng - (item.bbox[0] + item.bbox[2]) / 2, center.lat - (item.bbox[1] + item.bbox[3]) / 2),
    })).sort((a, b) => a.distance - b.distance).slice(0, map.getZoom() >= 12 ? 4 : 2).map(({ item }) => item);
    if (showBuildings && map.getZoom() >= 11 && !buildings && !buildingsLoading) {
      buildingsLoading = true;
      void atlasResponse("/wilayah-data/atlas/bangunan.json", life.signal)
        .then(response => response.json() as Promise<AtlasBuildingCatalog>)
        .then(value => {
          if (life.signal.aborted) return;
          buildings = value;
          return refresh();
        }).catch(() => {
          if (life.signal.aborted) return;
          issue = true;
          map.triggerRepaint();
        }).finally(() => { buildingsLoading = false; });
    }
    const structures = buildings ? visibleBuildings(buildings, area, center.lng, center.lat, map.getZoom()) : [];
    const next = new Set([...relevant, ...tiles, ...structures].map(item => item.url));
    if (next.size === active.size && [...next].every(key => active.has(key))) return;

    batchLoad?.abort();
    batchLoad = new AbortController();
    const signal = batchLoad.signal;
    active = next;
    issue = false;
    for (const [key, batch] of batches) if (!active.has(key)) {
      dispose(batch);
      batches.delete(key);
    }

    const attach = (key: string, vertices: Float32Array, count?: number) => {
      if (signal.aborted || !vertices.length) return;
      batches.set(key, upload(gl, vertices, count));
      map.triggerRepaint();
    };
    const failed = () => {
      if (signal.aborted) return;
      issue = true;
      map.triggerRepaint();
    };
    map.triggerRepaint();
    for (const entry of relevant) if (!batches.has(entry.url)) {
      void landmarkMesh(entry, signal).then(mesh => attach(entry.url, mesh)).catch(failed);
    }
    for (const tile of structures) if (!batches.has(tile.url)) {
      void buildingMesh(tile, signal).then(mesh => attach(tile.url, mesh)).catch(failed);
    }
    const needed = tiles.filter(tile => !batches.has(tile.url));
    if (needed.length) {
      void treeModels(details, signal).then(models => Promise.allSettled(needed.map(tile =>
        canopyMesh(tile, vegetation.origin, models, signal).then(mesh => attach(tile.url, mesh.vertices, mesh.count)).catch(failed)
      ))).catch(failed);
    }
  }

  return {
    id: modelLayerId,
    type: "custom",
    renderingMode: "3d",
    onAdd(instance, context) {
      map = instance;
      gl = context as WebGL2RenderingContext;
      program = createProgram(gl);
      map.on("moveend", refresh);
      void atlasResponse("/wilayah-data/atlas/katalog.json", life.signal)
        .then(response => response.json() as Promise<AtlasCatalog>)
        .then(value => {
          if (life.signal.aborted) return;
          details = value;
          onCatalog(value);
          return refresh();
        }).catch(() => {
          if (life.signal.aborted) return;
          issue = true;
          map.triggerRepaint();
        });
    },
    render(_context, input) {
      const draw: ModelDraw = { landmarks: [], canopyTiles: [], trees: 0, buildings: 0, buildingLods: [] };
      if (batches.size) {
        const matrix = input.defaultProjectionData.mainMatrix;
        const local = new Float32Array(matrix);
        for (let row = 0; row < 4; row++) {
          local[12 + row] = matrix[row] * mercatorOrigin.x + matrix[row + 4] * mercatorOrigin.y + matrix[row + 12];
        }
        gl.useProgram(program);
        gl.uniformMatrix4fv(gl.getUniformLocation(program, "u_atlas_transform"), false, local);
        gl.disable(gl.CULL_FACE);
        gl.depthMask(true);
        for (const [url, batch] of batches) {
          gl.bindVertexArray(batch.vao);
          gl.drawArrays(gl.TRIANGLES, 0, batch.vertices);
          if (batch.trees) {
            draw.canopyTiles.push(url);
            draw.trees += batch.trees;
          } else if (url.includes("/bangunan/")) {
            draw.buildings++;
            const lod = url.includes("/16/") ? 16 : 14;
            if (!draw.buildingLods.includes(lod)) draw.buildingLods.push(lod);
          } else {
            draw.landmarks.push(url.split("/").pop()!);
          }
        }
        gl.bindVertexArray(null);
      }
      const signature = JSON.stringify([draw, issue]);
      if (signature !== lastReport) {
        lastReport = signature;
        report({ draw, issue });
      }
    },
    onRemove() {
      life.abort();
      batchLoad?.abort();
      map.off("moveend", refresh);
      batches.forEach(dispose);
      batches.clear();
      gl.deleteProgram(program);
    },
  };
}
