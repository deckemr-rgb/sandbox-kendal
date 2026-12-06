import type { FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import { extentIntersects, geometryExtent, type LonLat } from "../wilayah-data/map-revc-contract";
import type { BuildingPlacement } from "./model";

const rad = Math.PI / 180;
const semiMajorAxis = 6378137;
const eccentricitySq = 0.00669437999014;

function metresPerDegree(latitude: number): LonLat {
  const sine = Math.sin(latitude * rad);
  const root = Math.sqrt(1 - eccentricitySq * sine * sine);
  return [semiMajorAxis * Math.cos(latitude * rad) / root * rad,
    semiMajorAxis * (1 - eccentricitySq) / root ** 3 * rad];
}

// Local east/north tangent grid on WGS84. Stock extents are limited to 400 m.
export function pointFromMetres(anchor: LonLat, [east, north]: LonLat): LonLat {
  const [mx, my] = metresPerDegree(anchor[1]);
  return [anchor[0] + east / mx, anchor[1] + north / my];
}

export function localMetres(anchor: LonLat, point: Position): LonLat {
  const [mx, my] = metresPerDegree(anchor[1]);
  return [(point[0] - anchor[0]) * mx, (point[1] - anchor[1]) * my];
}

function turn([x, y]: LonLat, degrees: number): LonLat {
  const c = Math.cos(degrees * rad);
  const s = Math.sin(degrees * rad);
  return [x * c + y * s, -x * s + y * c];
}

export function polygonFor(placement: BuildingPlacement, xMin = -.5, xMax = .5, yMin = -.5, yMax = .5): Polygon {
  const {length, width} = placement.dimensions;
  const ring: LonLat[] = [[xMin, yMin], [xMax, yMin], [xMax, yMax], [xMin, yMax], [xMin, yMin]];
  return {type: "Polygon", coordinates: [ring.map(([x, y]) =>
    pointFromMetres(placement.coordinate, turn([x * length, y * width], placement.rotationDeg)))]};
}

type Village = {id: string; name: string};
export type Boundaries = FeatureCollection<Polygon | MultiPolygon, {nama: string}>;
export type RegionShare = Village & {areaM2: number; share: number};
export type Allocation = {anchor: Village | undefined; regions: RegionShare[]; unallocatedM2: number; areaOverlapM2: number};
export type RegionalDistribution = { method: "footprint" | "point" | "countywide" | "unlocated"; villages: { id: string; weight: number }[] };

export function footprintDistribution(allocation: Allocation | null | undefined): RegionalDistribution {
  if (!allocation?.regions.length || allocation.areaOverlapM2 > .05) return {method: "unlocated", villages: []};
  const total = Math.max(1, allocation.regions.reduce((sum, region) => sum + region.share, 0));
  return {method: "footprint", villages: allocation.regions.map(region => ({id: region.id, weight: region.share / total}))};
}

export function pointDistribution(point: LonLat | undefined, boundaries: ReturnType<typeof indexBoundaries>): RegionalDistribution {
  if (!point) return {method: "countywide", villages: []};
  const matches = boundaries.filter(({extent, polygons}) =>
    extentIntersects(extent, [...point, ...point]) && polygons.some(polygon => {
      const [outer, ...holes] = polygon.map(ring => ring.map(([x, y]): LonLat => [x - point[0], y - point[1]]));
      return ringContainsAnchor(outer) && !holes.some(ringContainsAnchor);
    }));
  return matches.length === 1 ? {method: "point", villages: [{id: matches[0].id, weight: 1}]} : {method: "unlocated", villages: []};
}

export function indexBoundaries(boundaries: Boundaries) {
  return boundaries.features.flatMap(feature => feature.id !== undefined && feature.geometry && feature.properties?.nama ? [{
    id: String(feature.id), name: feature.properties.nama, extent: geometryExtent(feature.geometry),
    polygons: feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates,
  }] : []);
}

function ringContainsAnchor(ring: LonLat[]) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1];
    const [x2, y2] = ring[i];
    if ((y1 > 0) !== (y2 > 0) && 0 < (x2 - x1) * -y1 / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

function clippedRingArea(ring: LonLat[], limits: readonly [number, number, number, number]) {
  let segment = ring.slice(0, -1);
  for (const [axis, edge, side] of [[0, limits[0], 1], [0, limits[2], -1], [1, limits[1], 1], [1, limits[3], -1]] as const) {
    if (!segment.length) return 0;
    const input = segment;
    segment = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[(i + input.length - 1) % input.length];
      const b = input[i];
      const insideA = side * (a[axis] - edge) >= 0;
      const insideB = side * (b[axis] - edge) >= 0;
      if (insideA !== insideB) {
        const mix = (edge - a[axis]) / (b[axis] - a[axis]);
        const cross: LonLat = [a[0] + mix * (b[0] - a[0]), a[1] + mix * (b[1] - a[1])];
        cross[axis] = edge;
        segment.push(cross);
      }
      if (insideB) segment.push(b);
    }
  }
  return Math.abs(segment.reduce((sum, a, i) => {
    const b = segment[(i + 1) % segment.length];
    return sum + a[0] * b[1] - a[1] * b[0];
  }, 0) / 2);
}

export function allocationAt(placement: BuildingPlacement, boundaries: Boundaries | ReturnType<typeof indexBoundaries>): Allocation {
  const features = Array.isArray(boundaries) ? boundaries : indexBoundaries(boundaries);
  const extent = geometryExtent(polygonFor(placement));
  const {length, width} = placement.dimensions;
  const limits = [-length / 2, -width / 2, length / 2, width / 2] as const;
  const size = length * width;
  const regions: RegionShare[] = [];
  let anchor: Village | undefined;
  for (const {id, name, polygons, extent: featureExtent} of features) {
    if (!extentIntersects(extent, featureExtent)) continue;
    let areaM2 = 0;
    for (const rings of polygons) {
      const [outer, ...holes] = rings.map(ring => ring.map(point =>
        turn(localMetres(placement.coordinate, point), -placement.rotationDeg)));
      if (ringContainsAnchor(outer) && !holes.some(ringContainsAnchor)) anchor ??= {id, name};
      areaM2 += Math.max(0, clippedRingArea(outer, limits) - holes.reduce((sum, ring) => sum + clippedRingArea(ring, limits), 0));
    }
    if (areaM2 > .0001) regions.push({id, name, areaM2, share: areaM2 / size});
  }
  const allocated = regions.reduce((sum, region) => sum + region.areaM2, 0);
  return {anchor, regions, unallocatedM2: Math.max(0, size - allocated), areaOverlapM2: Math.max(0, allocated - size)};
}
