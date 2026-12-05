import { expect, test } from "../../web/node_modules/@playwright/test";
import { createHash } from "node:crypto";
import type { FeatureCollection, Polygon } from "geojson";
import { catalogue, templateHashes, templatesFor } from "../../web/app/katalog/catalogue";
import { makePlacement, placementGeometry } from "../../web/app/katalog/model";
import { allocationAt, localMetres, pointFromMetres } from "../../web/app/katalog/spatial";

const warehouse = templatesFor("pelabuhan")[0];
const coordinate: [number, number] = [110.2384, -6.9188];
const dimensions = {length: 30, width: 12, height: 8};

test("catalogue stock allows each public type and identifies geometry for replay", () => {
  for (const type of ["pelabuhan", "sekolah", "puskesmas", "pasar", "kantor-publik"] as const) {
    expect(templatesFor(type).length).toBeGreaterThan(0);
  }
  expect(new Set(catalogue.map(item => item.id)).size).toBe(catalogue.length);
  for (const stock of catalogue) {
    expect(stock.assetHash).toBe(createHash("sha256").update(JSON.stringify([stock.format, stock.parts])).digest("hex"));
    expect(templateHashes[stock.shapeId]).toBe(createHash("sha256").update(JSON.stringify(stock)).digest("hex"));
  }
});

test("a rotated 30 by 12 metre footprint keeps the same true length and width at both anchors", () => {
  for (const anchor of [coordinate, [110.0610, -7.0683] as [number, number]]) {
    const geom = placementGeometry(makePlacement(warehouse, anchor, dimensions, 30, 2, 2030));
    const [a, b, c] = geom.footprint.coordinates[0].map(point => localMetres(anchor, point));
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(30, 5);
    expect(Math.hypot(c[0] - b[0], c[1] - b[1])).toBeCloseTo(12, 5);
    expect(Math.atan2(a[1] - b[1], b[0] - a[0]) * 180 / Math.PI).toBeCloseTo(30, 5);
    expect(geom.areaM2).toBe(360);
    expect(geom.overlay.features.some(feature => feature.properties && feature.properties.baseM + feature.properties.heightM === 8)).toBe(true);
  }
});

test("relocation reallocates the same footprint across villages using area shares", () => {
  const village = (id: string, left: number, right: number) => ({
    type: "Feature" as const, id, properties: {nama: id}, geometry: {type: "Polygon" as const,
      coordinates: [[[left, -100], [right, -100], [right, 100], [left, 100], [left, -100]]
        .map(([x, y]) => pointFromMetres(coordinate, [x, y]))]},
  });
  const boundaries: FeatureCollection<Polygon, {nama: string}> = {
    type: "FeatureCollection", features: [village("barat", -100, 0), village("timur", 0, 100)],
  };
  const boundaryPlacement = makePlacement(warehouse, coordinate, dimensions, 0, 1, 2030);
  const divided = allocationAt(boundaryPlacement, boundaries);
  expect(divided.regions.map(region => region.share)).toEqual([expect.closeTo(.5, 6), expect.closeTo(.5, 6)]);
  expect(divided.unallocatedM2).toBeCloseTo(0, 6);
  const eastPlacement = {...boundaryPlacement, coordinate: pointFromMetres(coordinate, [50, 0])};
  const east = allocationAt(eastPlacement, boundaries);
  expect(east.anchor?.id).toBe("timur");
  expect(east.regions).toEqual([{id: "timur", name: "timur", areaM2: expect.closeTo(360, 6), share: expect.closeTo(1, 6)}]);
});

test("out-of-range stock dimensions cannot form an exportable placement", () => {
  expect(() => makePlacement(warehouse, coordinate, {...dimensions, length: 0}, 0, 1, 2030)).toThrow(/Panjang/);
  expect(() => makePlacement(warehouse, [120, -6], dimensions, 0, 1, 2030)).toThrow(/Kendal/);
});
