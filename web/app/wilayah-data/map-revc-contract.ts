import type { Feature, GeoJsonProperties, Geometry, Position } from "geojson";

export const cutoffAt = "2026-11-30T23:59:59+07:00";
export const geographyVersion = "kendal-big-atlas-2026-12-03";
export const countyExtent: Extent = [109.913, -7.215, 110.377, -6.719];

export type Extent = [number, number, number, number];
export type LonLat = [number, number];
export type Placement = "baseline" | "context";
export type SourceRecord = {
  id: string; title: string; publisher: string; version: string;
  observedPeriod: string | null; releasedAt: string | null; availableBy: string | null;
  accessedAt: string | null; availabilityEvidence?: string | null; url: string | null;
  sha256: string | null; resolution: string; rights: string; attribution: string;
};
export type LayerMetadata = {
  id: string; title: string; status: "available" | "missing" | "context";
  count: number | null; mappedVillages: number | null; unnamed: number | null;
  sourceIds: string[]; reason: string | null;
};
export type MapSnapshot = {
  schema: 1; geographyVersion: string; cutoffAt: string;
  id: string; payloadSha256: string | null; manifestSha256: string | null;
  status: "available" | "partial";
  admin: { counts: { kecamatan: number; desa: number }; boundaryHashes: Record<string, string> };
  sources: (SourceRecord & { placement: Placement })[];
  layers: LayerMetadata[];
  audit?: {
    featureCounts: Record<string, number>; routeWays: number; collapsedPoiWayAliases: number;
    reconciledOvertureAliases?: number; crossBoundary: number; unmappedAdmin: number; buildingsWithHeight: number;
  };
};
export type SpatialProperties = {
  layer: string; category: string; name: string | null;
  adminIds: string[]; districtIds: string[];
  sourceIds: string[]; sourceObjectRefs: string[];
  containment: "intersects-no-allocation" | "unassigned";
  validPeriod: null; rights: string;
  heightM: number | null; heightProvenance: string | null;
};
export type SpatialFeature = Feature<Geometry, SpatialProperties> & { id: string };
export type FeaturePage = {
  type: "FeatureCollection"; features: SpatialFeature[];
  snapshotId: string; status: "available" | "partial"; total: number; nextOffset: number | null;
};

export function snapshotPlacement({ releasedAt, availableBy }: Pick<SourceRecord, "releasedAt" | "availableBy">): Placement {
  const stamp = releasedAt ?? availableBy;
  if (!stamp || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(stamp)) return "context";
  return Date.parse(stamp) <= Date.parse(cutoffAt) ? "baseline" : "context";
}

export function normalizedName(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function metres(a: Position, b: Position) {
  const radians = Math.PI / 180;
  const h = Math.sin((b[1] - a[1]) * radians / 2) ** 2 +
    Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * Math.sin((b[0] - a[0]) * radians / 2) ** 2;
  return 6371008.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

type Portal = {name: string; layer: string; point: LonLat};
export function samePortal(a: Portal, b: Portal) {
  const name = normalizedName(a.name);
  return Boolean(name && a.layer === b.layer && name === normalizedName(b.name) && metres(a.point, b.point) <= 25);
}

export function coordinate(input: unknown): input is LonLat {
  return Array.isArray(input) && input.length === 2 && input.every(p => typeof p === "number" && Number.isFinite(p)) &&
    Math.abs(input[0]) <= 180 && Math.abs(input[1]) <= 85.051129;
}

export function extentIntersects(a: Extent, b: Extent) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export function geometryExtent(geometry: Geometry): Extent {
  const result: Extent = [Infinity, Infinity, -Infinity, -Infinity];
  function walk(item: Geometry) {
    if (item.type === "GeometryCollection") return item.geometries.forEach(walk);
    function points(value: Position | (Position | Position[] | Position[][])[]) {
      if (typeof value[0] === "number" && typeof value[1] === "number") {
        const [x, y] = value as Position;
        result[0] = Math.min(result[0], x);
        result[1] = Math.min(result[1], y);
        result[2] = Math.max(result[2], x);
        result[3] = Math.max(result[3], y);
      } else for (const point of value as Position[][]) points(point);
    }
    points(item.coordinates);
  }
  walk(geometry);
  return result;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type OverlayFeature = Feature<Geometry, GeoJsonProperties>;
