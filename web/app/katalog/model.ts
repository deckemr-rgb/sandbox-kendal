import type { FeatureCollection } from "geojson";
import { coordinate, countyExtent, type LonLat } from "../wilayah-data/map-revc-contract";
import { templateAt, type BuildingTemplate, type Dimensions, type ProjectType } from "./catalogue";
import { polygonFor } from "./spatial";

export const portExample = {
  id: "pelabuhan-kendal",
  name: "Pelabuhan Kendal",
  coordinate: [110.282, -6.923] as LonLat,
  rotationDeg: 22,
  startYear: 2027,
  sourceUrl: "https://eprints.walisongo.ac.id/id/eprint/20907/1/Tesis_2002048007_Kurniawati.pdf#page=48",
};

export type Phase = 1 | 2 | 3;
export type BuildingPlacement = {
  templateId: string; templateVersion: number; assetHash: string; type: ProjectType;
  coordinate: LonLat; rotationDeg: number; dimensions: Dimensions; phase: Phase; startYear: number;
  datum: "terrain-relative"; anchor: "footprint-centre";
};

const dimensionNames = {length: "Panjang", width: "Lebar", height: "Tinggi"} as const;

export function makePlacement(template: BuildingTemplate, position: LonLat, dimensions: Dimensions,
  rotationDeg: number, phase: number, startYear: number): BuildingPlacement {
  const [west, south, east, north] = countyExtent;
  if (!coordinate(position) || position[0] < west || position[0] > east || position[1] < south || position[1] > north) {
    throw new Error("Masukkan koordinat di area kerja Kabupaten Kendal.");
  }
  for (const key of Object.keys(dimensionNames) as (keyof Dimensions)[]) {
    const [min, max] = template.bounds[key];
    if (!Number.isFinite(dimensions[key]) || dimensions[key] < min || dimensions[key] > max) {
      throw new Error(`${dimensionNames[key]} harus antara ${min} dan ${max} m.`);
    }
  }
  if (!Number.isFinite(rotationDeg) || rotationDeg < 0 || rotationDeg > 360) {
    throw new Error("Rotasi harus antara 0 dan 360°.");
  }
  if (phase !== 1 && phase !== 2 && phase !== 3) throw new Error("Pilih fase 1, 2, atau 3.");
  if (!Number.isInteger(startYear) || startYear < 2026 || startYear > 2100) {
    throw new Error("Tahun mulai harus antara 2026 dan 2100.");
  }
  return {templateId: template.id, templateVersion: template.version, assetHash: template.assetHash, type: template.type,
    coordinate: [...position], rotationDeg: rotationDeg % 360, dimensions: {...dimensions}, phase, startYear,
    datum: "terrain-relative", anchor: "footprint-centre"};
}

export function placementGeometry(placement: BuildingPlacement) {
  const template = templateAt(placement.templateId, placement.templateVersion);
  if (!template || template.assetHash !== placement.assetHash) {
    throw new Error("Versi model stok untuk penempatan ini tidak tersedia.");
  }
  const {length, width, height} = placement.dimensions;
  const footprint = polygonFor(placement);
  const overlay: FeatureCollection = {type: "FeatureCollection", features: template.parts.map(part => ({
    type: "Feature", geometry: polygonFor(placement, part.xMin, part.xMax, part.yMin, part.yMax),
    properties: {featureId: part.id, color: part.color, baseM: height * part.base, heightM: height * (part.top - part.base)},
  }))};
  return {footprint, overlay, areaM2: length * width};
}
