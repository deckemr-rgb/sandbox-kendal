import type { FeatureCollection, Geometry, Polygon } from "geojson";
import { isRecord } from "../wilayah-data/map-revc-contract";
export { parseSiteGeometry } from "./site-editor-geometry";
import { parseSiteGeometry, touchesSite } from "./site-editor-geometry";

export type PhaseId = 1 | 2 | 3;
export type VerticalDatum = "WGS84-ellipsoid" | "terrain-relative" | "LWS" | "unverified";
export type PatchOperation = "add" | "change" | "remove";
export type SitePatch = {
  featureId: string; baseFeatureId: string | null; operation: PatchOperation;
  name: string; phaseId: PhaseId; startYear: number; endYear: number | null;
  geometry: Polygon | null; heightM: number | null; elevationM: number | null;
  verticalDatum: VerticalDatum; sourceIds: string[]; uncertainty: string;
};
export type SiteVersion = {
  proposalId: string; scenarioRef: string; parentVersion: number | null;
  version: number; horizontalCrs: "EPSG:4326"; patches: SitePatch[];
};
export type BaseSiteFeature = {id: string; name: string; geometry: Geometry; heightM: number | null; sourceIds?: string[]};
export type SceneFeature = BaseSiteFeature & {
  status: "retained" | "added" | "modified" | "moved" | "removed";
  patch?: SitePatch;
};
export type SiteScene = { before: SceneFeature[]; after: SceneFeature[]; removed: SceneFeature[] };
const id = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9][a-z0-9._:\/#-]{0,147}$/i.test(value);
const year = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1900 && Number(value) <= 2200;
const scalar = (value: unknown, min: number, max: number): value is number | null =>
  value === null || typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

export function validatePatch(value: unknown): SitePatch {
  if (!isRecord(value) || !id(value.featureId) || !["add", "change", "remove"].includes(String(value.operation)) ||
      ![1, 2, 3].includes(Number(value.phaseId)) || typeof value.phaseId !== "number" ||
      !year(value.startYear) || !(value.endYear === null || year(value.endYear) && value.endYear >= value.startYear) ||
      typeof value.name !== "string" || !value.name.trim() || value.name.length > 160 ||
      typeof value.uncertainty !== "string" || !value.uncertainty.trim() || value.uncertainty.length > 300 ||
      !scalar(value.heightM, 0, 1000) || !scalar(value.elevationM, -12000, 10000) ||
      !["WGS84-ellipsoid", "terrain-relative", "LWS", "unverified"].includes(String(value.verticalDatum)) ||
      !Array.isArray(value.sourceIds) || value.sourceIds.length > 30 || !value.sourceIds.every(id)) {
    throw new Error("Isi identitas, fase, tahun, sumber, dan datum perubahan dengan nilai yang sah.");
  }
  const patch = value as SitePatch;
  if (patch.operation === "add" ? patch.baseFeatureId !== null : patch.baseFeatureId !== patch.featureId) {
    throw new Error("Perubahan dan penghapusan memerlukan ID objek asal yang sama.");
  }
  if (patch.elevationM !== null && (patch.verticalDatum === "LWS" || patch.verticalDatum === "unverified")) {
    throw new Error("Elevasi peta memerlukan datum elipsoid WGS84 atau offset terhadap medan. Kedalaman LWS tetap label teknis.");
  }
  if (patch.operation === "remove" && (patch.geometry !== null || patch.heightM !== null || patch.elevationM !== null)) {
    throw new Error("Penghapusan memakai geometri objek asal.");
  }
  return {featureId: patch.featureId, baseFeatureId: patch.baseFeatureId, operation: patch.operation,
    name: patch.name.trim(), phaseId: patch.phaseId, startYear: patch.startYear, endYear: patch.endYear,
    geometry: patch.operation === "remove" ? null : parseSiteGeometry(patch.geometry),
    heightM: patch.heightM, elevationM: patch.elevationM, verticalDatum: patch.verticalDatum,
    sourceIds: [...new Set(patch.sourceIds)], uncertainty: patch.uncertainty.trim()};
}

export function emptySite(proposalId: string, scenarioRef: string): SiteVersion {
  return {proposalId, scenarioRef, parentVersion: null, version: 1, horizontalCrs: "EPSG:4326", patches: []};
}

export function validateSite(value: unknown): SiteVersion {
  if (!isRecord(value) || !id(value.proposalId) || !id(value.scenarioRef) ||
      typeof value.version !== "number" || !Number.isInteger(value.version) || value.version < 1 || value.version > 501 ||
      (value.horizontalCrs !== undefined && value.horizontalCrs !== "EPSG:4326") ||
      value.parentVersion !== (value.version === 1 ? null : value.version - 1) ||
      !Array.isArray(value.patches) || value.patches.length !== value.version - 1) {
    throw new Error("Versi usulan tidak sah.");
  }
  const site = value as SiteVersion;
  let result = emptySite(site.proposalId, site.scenarioRef);
  for (const patch of site.patches) result = nextSite(result, patch);
  return result;
}

export function nextSite(site: SiteVersion, input: SitePatch): SiteVersion {
  if (site.patches.length >= 500) throw new Error("Usulan melampaui batas 500 perubahan.");
  const patch = validatePatch(input);
  if (patch.operation === "add" && site.patches.some(item => item.featureId === patch.featureId)) {
    throw new Error("ID objek usulan sudah digunakan.");
  }
  const parent = site.patches.find(item => item.featureId === patch.featureId && item.operation === "add");
  if (parent && (parent.phaseId > patch.phaseId || parent.startYear > patch.startYear ||
      parent.endYear !== null && parent.endYear < patch.startYear)) {
    throw new Error("Objek usulan belum aktif pada fase dan tahun aksi.");
  }
  return { ...site, parentVersion: site.version, version: site.version + 1, patches: [...site.patches, patch] };
}

function translated(previous: Geometry, next: Polygon) {
  if (previous.type !== "Polygon" || previous.coordinates.length !== next.coordinates.length) return false;
  const source = previous.coordinates, target = next.coordinates;
  const dx = target[0][0][0] - source[0][0][0], dy = target[0][0][1] - source[0][0][1];
  return Math.hypot(dx, dy) > 1e-7 && source.every((ring, i) => ring.length === target[i].length &&
    ring.every(([x, y], j) => Math.abs(target[i][j][0] - x - dx) < 1e-7 && Math.abs(target[i][j][1] - y - dy) < 1e-7));
}

export function compareSite(base: BaseSiteFeature[], patches: SitePatch[], year: number, phase: PhaseId): SiteScene {
  const before = base.map(feature => ({...feature, status: "retained" as const}));
  const after = new Map<string, SceneFeature>(before.map(feature => [feature.id, feature]));
  const removed = new Map<string, SceneFeature>();
  const baseline = new Map(before.map(feature => [feature.id, feature]));
  const active = patches.filter(patch => patch.startYear <= year && (patch.endYear === null || year <= patch.endYear) && patch.phaseId <= phase);
  for (const patch of active) {
    const current = after.get(patch.featureId);
    const original = baseline.get(patch.featureId);
    if (patch.operation === "add" ? current || !patch.geometry : !current) continue;
    if (patch.operation === "remove") {
      after.delete(patch.featureId);
      if (original) removed.set(patch.featureId, {...original, status: "removed", patch});
      continue;
    }
    if (!patch.geometry) continue;
    const moved = original && (!touchesSite(original.geometry, patch.geometry) || translated(original.geometry, patch.geometry));
    if (moved) removed.set(patch.featureId, {...original, status: "moved", patch});
    else removed.delete(patch.featureId);
    after.set(patch.featureId, {
      id: patch.featureId, name: patch.name, geometry: patch.geometry, heightM: patch.heightM,
      status: !original ? "added" : moved ? "moved" : "modified", patch,
    });
  }
  return { before, after: [...after.values()], removed: [...removed.values()] };
}

const colors = {retained: "#67b7df", added: "#6ddeb1", modified: "#ffd072", moved: "#e4abff", removed: "#fa837b"};

export function siteOverlay(scene: SiteScene, variant: "before" | "after"): FeatureCollection {
  const shown = variant === "before" ? scene.before : [...scene.after, ...scene.removed];
  return { type: "FeatureCollection", features: shown.map((item, index) => ({
    type: "Feature", id: index, geometry: item.geometry,
    properties: { featureId: item.id, color: colors[item.status], status: item.status,
      oldFootprint: scene.removed.includes(item),
      baseM: item.patch?.verticalDatum === "terrain-relative" ? item.patch.elevationM ?? 0 : 0,
      heightM: scene.removed.includes(item) ? 0 : item.heightM ?? 0 },
  })) };
}
