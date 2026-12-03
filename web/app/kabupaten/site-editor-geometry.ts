import type { Geometry, Polygon, Position } from "geojson";
import { coordinate, geometryExtent, extentIntersects, isRecord, countyExtent } from "../wilayah-data/map-revc-contract";

const epsilon = 1e-13;
const equal = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];
const cross = (a: Position, b: Position, c: Position) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const within = (a: Position, b: Position, p: Position) =>
  p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) &&
  p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);

function segmentsMeet(a: Position, b: Position, c: Position, d: Position) {
  const ac = cross(a, b, c), ad = cross(a, b, d), ca = cross(c, d, a), cb = cross(c, d, b);
  return ((ac > epsilon && ad < -epsilon || ad > epsilon && ac < -epsilon) &&
          (ca > epsilon && cb < -epsilon || cb > epsilon && ca < -epsilon)) ||
    (Math.abs(ac) <= epsilon && within(a, b, c)) || (Math.abs(ad) <= epsilon && within(a, b, d)) ||
    (Math.abs(ca) <= epsilon && within(c, d, a)) || (Math.abs(cb) <= epsilon && within(c, d, b));
}

function inRing(p: Position, ring: Position[]) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i];
    if (Math.abs(cross(a, b, p)) <= epsilon && within(a, b, p)) return 0;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? 1 : -1;
}

function inPolygon(p: Position, rings: Position[][]) {
  const exterior = inRing(p, rings[0]);
  return exterior >= 0 && rings.slice(1).every(ring => inRing(p, ring) <= 0);
}

function ringsMeet(a: Position[], b: Position[]) {
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) if (segmentsMeet(a[i - 1], a[i], b[j - 1], b[j])) return true;
  }
  return false;
}

export function parseSiteGeometry(input: unknown): Polygon {
  if (!isRecord(input) || "crs" in input) throw new Error("Gunakan GeoJSON RFC 7946 (EPSG:4326, longitude lalu latitude).");
  if (input.type === "FeatureCollection" && Array.isArray(input.features) && input.features.length === 1) {
    return parseSiteGeometry(input.features[0]);
  }
  if (input.type === "Feature") return parseSiteGeometry(input.geometry);
  if (input.type !== "Polygon" || !Array.isArray(input.coordinates) ||
      !input.coordinates.length || input.coordinates.length > 12) throw new Error("Impor satu poligon GeoJSON.");
  let count = 0;
  const rings: Position[][] = [];
  for (const value of input.coordinates) {
    if (!Array.isArray(value) || value.length < 4 || (count += value.length) > 500 || !value.every(coordinate)) {
      throw new Error("Poligon memerlukan 3 titik berbeda dan maksimal 500 koordinat.");
    }
    const ring = value.map(([x, y]) => [x, y]);
    if (!equal(ring[0], ring[ring.length - 1])) throw new Error("Cincin poligon harus tertutup.");
    let signed = 0;
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      if (equal(a, b)) throw new Error("Poligon memiliki titik berurutan yang sama.");
      if (i > 1 && (within(ring[i - 2], a, b) || within(a, b, ring[i - 2])) &&
          Math.abs(cross(ring[i - 2], a, b)) <= epsilon) throw new Error("Sisi poligon bertumpuk.");
      signed += cross(ring[0], a, b);
      for (let j = i + 2; j < ring.length; j++) {
        if (i === 1 && j === ring.length - 1) continue;
        if (segmentsMeet(a, b, ring[j - 1], ring[j])) throw new Error("Sisi poligon saling memotong.");
      }
    }
    if (Math.abs(signed) < epsilon) throw new Error("Poligon memiliki luas nol.");
    if (rings.length && (inRing(ring[0], rings[0]) !== 1 || rings.some(existing => ringsMeet(existing, ring)) ||
        rings.slice(1).some(other => inRing(ring[0], other) === 1 || inRing(other[0], ring) === 1))) {
      throw new Error("Lubang poligon harus terpisah dan berada di dalam cincin luar.");
    }
    rings.push(rings.length ? (signed > 0 ? ring.reverse() : ring) : (signed < 0 ? ring.reverse() : ring));
  }
  const polygon: Polygon = { type: "Polygon", coordinates: rings };
  const [w, s, e, n] = geometryExtent(polygon);
  if (w < countyExtent[0] - .03 || e > countyExtent[2] + .03 || s < countyExtent[1] - .03 || n > countyExtent[3] + .03) {
    throw new Error("Poligon berada di luar area kerja Kendal.");
  }
  return polygon;
}

export function touchesSite(geometry: Geometry, site: Polygon): boolean {
  if (!extentIntersects(geometryExtent(geometry), geometryExtent(site))) return false;
  const rings = site.coordinates;
  const point = (position: Position) => inPolygon(position, rings);
  const line = (positions: Position[]) => positions.some(point) || rings.some(ring => ringsMeet(ring, positions));
  const polygon = (parts: Position[][]) => parts.some(line) || inPolygon(rings[0][0], parts);
  switch (geometry.type) {
    case "Point": return point(geometry.coordinates);
    case "MultiPoint": return geometry.coordinates.some(point);
    case "LineString": return line(geometry.coordinates);
    case "MultiLineString": return geometry.coordinates.some(line);
    case "Polygon": return polygon(geometry.coordinates);
    case "MultiPolygon": return geometry.coordinates.some(polygon);
    case "GeometryCollection": return geometry.geometries.some(part => touchesSite(part, site));
  }
}
