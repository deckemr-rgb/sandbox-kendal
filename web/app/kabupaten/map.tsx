"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import { PMTiles } from "pmtiles";
import type { GeoJSONSource, Map as MapLibreMap, MapLayerMouseEvent } from "maplibre-gl";
import type { FeatureCollection, Geometry, MultiPolygon, Polygon } from "geojson";
import { terrainProtocol, terrainTiles, tileSize } from "./terrain";
import { atlasModels, modelLayerId, type ModelStatus } from "./map-model-layer";
import type { AtlasCatalog } from "./map-model-data";
import { metrics, type Dimension, type RegionResult } from "./projection";
import { extentIntersects, countyExtent, type Extent, type LonLat } from "../wilayah-data/map-revc-contract";
import type { IndirectLayer } from "../komponen/IndirectImpact";
import { qualityColors, qualityLabels, type EvidenceQuality } from "../komponen/port-calibration";
import "./map-local.css";

type Boundaries = FeatureCollection<Polygon | MultiPolygon, { nama: string }>;
type Level = "kecamatan" | "desa";
type Presentation = { title: string; unit: string; color: string };
type MapRow = Omit<RegionResult, "values"> & { values: Record<Dimension, number | null> };
type Failure = "atlas" | "webgl";
const bounds: [[number, number], [number, number]] = [[109.913, -7.215], [110.377, -6.719]];
const sourceId = "kendal-wilayah";
const fillId = "kendal-dampak";
const lineId = "kendal-batas";
const dem = "kendal-terrain";
const imagerySource = "kendal-ortofoto";
const imageryArchive = "/wilayah-data/atlas/gabungan/permukaan/permukaan.pmtiles";
const imageryProtocol = "kendal-imagery";
const overlaySource = "kendal-objects";
const overlayLayers = ["kendal-object-fill", "kendal-object-volume", "kendal-object-line", "kendal-object-point"];
const emptyOverlay: FeatureCollection = {type: "FeatureCollection", features: []};
export type MapViewport = {extent: Extent; center: LonLat; zoom: number; bearing: number; pitch: number};
export type MapFocus = {key: string | number; center: LonLat; zoom: number; pitch?: number};
type MapExtensions = {
  overlay?: FeatureCollection;
  onObjectSelect?: (id: string) => void;
  onPoint?: (point: LonLat) => void;
  onSiteDrag?: (point: LonLat) => void;
  onViewport?: (viewport: MapViewport) => void;
  focus?: MapFocus;
  atlasBuildings?: boolean;
  imagery?: boolean;
  condition?: boolean;
  highlightedIds?: readonly string[];
  regionLayer?: Omit<IndirectLayer, "level">;
  maxZoom?: number;
  /** Dipanggil dengan instans MapLibre saat siap (dan null saat dilepas); untuk penanda HTML dan kamera dari luar. */
  onMap?: (map: MapLibreMap | null) => void;
  /** Warna isian per id wilayah; menimpa warna bawaan dan menaikkan keburaman isian. */
  regionColors?: Readonly<Record<string, string>>;
};
const zeroColor = "#557483", missingColor = "#263a49", negativeColor = "#ef9d91";
const outsideEvidenceColor = "#c5cdd1";
const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const terrainListeners = new Set<() => void>();
let imageryUsers = 0;
let transparent: Promise<ArrayBuffer> | undefined;
function transparentTile() {
  transparent ??= new OffscreenCanvas(1, 1).convertToBlob().then(blob => blob.arrayBuffer());
  return transparent;
}

function picturePoint(lon: number, lat: number): [number, number] {
  return [(lon - bounds[0][0]) * 810, (bounds[1][1] - lat) * 818];
}

function flatPath(geometry: Polygon | MultiPolygon) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.flatMap(poly => poly.map(ring => ring.map(([lon, lat], i) => {
    const [x, y] = picturePoint(lon, lat);
    return (i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1);
  }).join(" ") + "Z")).join(" ");
}

function scaleColor(value: number | null, max: number, positive: string) {
  if (value === null) return missingColor;
  if (value === 0) return zeroColor;
  const color = value < 0 ? negativeColor : positive;
  const start = [42, 68, 82];
  const parsed = /^#[\da-f]{6}$/i.test(color) ? color : "#36bfa7";
  const end = [1, 3, 5].map(index => parseInt(parsed.slice(index, index + 2), 16));
  const t = .2 + .8 * Math.abs(value) / max;
  return "rgb(" + end.map((channel, i) => Math.round(start[i] * (1 - t) + channel * t)).join(",") + ")";
}

function fallbackShape(geometry: Geometry) {
  if (geometry.type === "Polygon" || geometry.type === "MultiPolygon") return flatPath(geometry);
  const parts = geometry.type === "LineString" ? [geometry.coordinates] : geometry.type === "MultiLineString" ? geometry.coordinates : [];
  return parts.map(part => part.map(([x, y], index) => (index ? "L" : "M") + picturePoint(x, y).join(",")).join(" ")).join(" ");
}

export function WilayahMap({level, rows, dimension, chosen, site, onSelect, presentation, overlay = emptyOverlay,
  onObjectSelect, onPoint, onSiteDrag, onViewport, focus, atlasBuildings = false, imagery = false, condition = false, highlightedIds, regionLayer, maxZoom = 17, onMap, regionColors}: {
  level: Level; rows: MapRow[]; dimension: Dimension; chosen: string;
  site?: [number, number]; onSelect: (id: string) => void; presentation?: Presentation;
} & MapExtensions) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const markerDragging = useRef(false);
  const handlers = useRef({onSelect, onObjectSelect, onPoint, onSiteDrag, onViewport});
  const onMapRef = useRef(onMap);
  useEffect(() => { onMapRef.current = onMap; }, [onMap]);
  const lastFocus = useRef<string | number | undefined>(undefined);
  useEffect(() => { handlers.current = {onSelect, onObjectSelect, onPoint, onSiteDrag, onViewport}; },
    [onSelect, onObjectSelect, onPoint, onSiteDrag, onViewport]);
  const [ready, setReady] = useState(false);
  const [terrainReady, setTerrainReady] = useState(false);
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const [failure, setFailure] = useState<Failure>();
  const [loadError, setLoadError] = useState(false);
  const [imageryError, setImageryError] = useState(false);
  const [features, setFeatures] = useState<{ level: Level; geo: Boundaries; offline: boolean }>();
  const [modelStatus, setModelStatus] = useState<ModelStatus>();
  const [catalog, setCatalog] = useState<AtlasCatalog>();
  const [hoveredRegion, setHoveredRegion] = useState<{id: string; name: string}>();
  const help = useId();
  const spec = regionLayer ? {title: `${regionLayer.title} · ${regionLayer.year}`, unit: regionLayer.unit ?? "Rp miliar ADHK 2010", color: "#55e6c1"}
    : presentation ?? metrics[dimension];
  const data = features?.level === level ? features.geo : undefined;
  const oldBoundaries = features?.level === level && features.offline;
  const { values, max, hasNegative } = useMemo(() => {
    const values = new Map(regionLayer ? Object.entries(regionLayer.values) : rows.map(row => [row.id, row.values[dimension]]));
    const valid = [...values.values()].filter((value): value is number => value !== null && Number.isFinite(value));
    return { values, max: Math.max(0, ...valid.map(Math.abs)), hasNegative: valid.some(value => value < 0) };
  }, [rows, dimension, regionLayer]);
  const marked = useMemo<Boundaries>(() => ({
    type: "FeatureCollection",
    features: (data?.features ?? []).map(feature => ({
      ...feature,
      id: String(feature.id),
      properties: {
        ...feature.properties,
        color: regionColors ? regionColors[String(feature.id)] ?? "#d9e1de" : (regionLayer && values.has(String(feature.id)) ?
          regionLayer.showQuality ? qualityColors[regionLayer.quality?.[String(feature.id)] ?? "missing"] : scaleColor(values.get(String(feature.id)) ?? null, max, spec.color)
          : regionLayer?.showQuality ? outsideEvidenceColor : highlightedIds?.includes(String(feature.id)) ? "#fac865"
            : condition ? "#94c8aa" : scaleColor(values.get(String(feature.id)) ?? null, max, spec.color)),
      },
    })),
  }), [data, values, max, spec.color, condition, highlightedIds, regionLayer, regionColors]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError(false);
    fetch("/wilayah-data/" + level + ".geojson", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Batas tidak tersedia.");
        const geo = await response.json() as Boundaries;
        if (!controller.signal.aborted) setFeatures({ level, geo, offline: response.headers.has("X-Kendal-Boundaries") });
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [level]);

  useEffect(() => {
    if (failure || !container.current) return;
    const controller = new AbortController();
    const element = container.current;
    let map: MapLibreMap | undefined;
    let decoded = false;
    const onTile = () => {
      if (!decoded && !controller.signal.aborted) {
        decoded = true;
        setTerrainReady(true);
      }
    };
    const fail = (reason: Failure) => {
      if (!controller.signal.aborted) setFailure(reason);
    };
    const contextLost = () => fail("webgl");
    async function start() {
      try {
        const probe = await fetch("/wilayah-data/medan.pmtiles", { method: "HEAD", signal: controller.signal });
        if (!probe.ok) throw new Error("Medan tidak tersedia.");
      } catch {
        fail("atlas");
        return;
      }
      if (controller.signal.aborted) return;
      try {
        maplibregl.setWorkerUrl(window.location.origin + "/wilayah-data/worker/maplibre-gl-worker.mjs");
        if (!terrainListeners.size) {
          const load = terrainTiles(window.location.origin + "/wilayah-data/medan.pmtiles",
            () => terrainListeners.forEach(notify => notify()));
          maplibregl.addProtocol(terrainProtocol, load);
        }
        terrainListeners.add(onTile);
        const demSource = {
          type: "raster-dem" as const, tiles: [terrainProtocol + "://{z}/{x}/{y}"],
          encoding: "terrarium" as const, tileSize, minzoom: 8, maxzoom: 14,
        };
        map = new maplibregl.Map({
          container: element, center: [110.143, -7.01], zoom: 9.3, pitch: 44, bearing: -10, maxZoom,
          canvasContextAttributes: { antialias: true },
          attributionControl: false,
          style: {
            version: 8,
            sources: { "kendal-shade": demSource, [dem]: demSource,
              [sourceId]: { type: "geojson", data: emptyOverlay }, [overlaySource]: {type: "geojson", data: emptyOverlay},
            },
            layers: [
              { id: "sea", type: "background", paint: { "background-color": condition ? "#d2e9ed" : "#102636" } },
              { id: "relief", type: "hillshade", source: "kendal-shade",
                paint: { "hillshade-shadow-color": condition ? "#426c68" : "#0b2028", "hillshade-highlight-color": condition ? "#f3efd1" : "#698d7b",
                  "hillshade-accent-color": condition ? "#9cae8c" : "#284051", "hillshade-exaggeration": .58 } },
              { id: fillId, type: "fill", source: sourceId, paint: { "fill-color": ["get", "color"], "fill-opacity": condition ? .4 : .58 } },
              { id: lineId, type: "line", source: sourceId, paint: { "line-color": "#86a9a9", "line-width": 1 } },
              { id: overlayLayers[0], type: "fill", source: overlaySource, filter: ["==", ["geometry-type"], "Polygon"],
                paint: {"fill-color": ["coalesce", ["get", "color"], "#4da99a"], "fill-opacity": .57} },
              { id: overlayLayers[1], type: "fill-extrusion", source: overlaySource,
                filter: ["all", ["==", ["geometry-type"], "Polygon"], [">", ["number", ["get", "heightM"], 0], 0]],
                paint: {"fill-extrusion-color": ["coalesce", ["get", "color"], "#4da99a"],
                  "fill-extrusion-base": ["max", 0, ["number", ["get", "baseM"], 0]],
                  "fill-extrusion-height": ["+", ["number", ["get", "heightM"], 0], ["max", 0, ["number", ["get", "baseM"], 0]]],
                  "fill-extrusion-opacity": .78} },
              { id: overlayLayers[2], type: "line", source: overlaySource, filter: ["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]],
                paint: {"line-color": ["coalesce", ["get", "color"], "#5bd3c1"],
                  "line-width": ["case", ["boolean", ["get", "selected"], false], 4, 1.6], "line-opacity": .92,
                  "line-dasharray": ["case", ["boolean", ["get", "oldFootprint"], false], ["literal", [2, 2]], ["literal", [1, 0]]]} },
              { id: overlayLayers[3], type: "circle", source: overlaySource, filter: ["==", ["geometry-type"], "Point"],
                paint: {"circle-color": ["coalesce", ["get", "color"], "#f8ce76"], "circle-radius": 4.5,
                  "circle-stroke-width": 1, "circle-stroke-color": "#122a38"} },
            ],
            terrain: { source: dem, exaggeration: 1 },
          },
        });
      } catch {
        fail("webgl");
        return;
      }
      const instance = map;
      instance.getCanvas().addEventListener("webglcontextlost", contextLost);
      instance.on("error", event => {
        if (instance.getTerrain() && (String(event.error).includes(terrainProtocol) ||
            ("sourceId" in event && [dem, "kendal-shade"].includes(String(event.sourceId))))) fail("atlas");
      });
      mapRef.current = instance;
      instance.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      instance.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
      instance.once("load", () => {
        instance.on("click", event => {
          if (handlers.current.onPoint) {
            handlers.current.onPoint([event.lngLat.lng, event.lngLat.lat]);
            return;
          }
          const found = instance.queryRenderedFeatures(event.point, {layers: overlayLayers})
            .find(feature => typeof feature.properties.featureId === "string");
          if (found && handlers.current.onObjectSelect) {
            handlers.current.onObjectSelect(found.properties.featureId);
            return;
          }
          const district = instance.queryRenderedFeatures(event.point, {layers: [fillId]})[0]?.id;
          if (district !== undefined) handlers.current.onSelect(String(district));
        });
        const viewport = () => {
          const center = instance.getCenter();
          const box = instance.getBounds();
          const wide: Extent = [box.getWest(), box.getSouth(), box.getEast(), box.getNorth()];
          const extent: Extent = extentIntersects(wide, countyExtent)
            ? [Math.max(wide[0], countyExtent[0]), Math.max(wide[1], countyExtent[1]),
                Math.min(wide[2], countyExtent[2]), Math.min(wide[3], countyExtent[3])]
            : countyExtent;
          handlers.current.onViewport?.({extent, center: [center.lng, center.lat],
            zoom: instance.getZoom(), bearing: instance.getBearing(), pitch: instance.getPitch()});
        };
        instance.on("moveend", viewport);
        instance.on("resize", viewport);
        instance.fitBounds(bounds, { padding: 38, duration: 0 });
        viewport();
        instance.on("idle", () => {
          element.dataset.wilayahRendered = String(instance.queryRenderedFeatures(undefined, { layers: [fillId] }).length);
        });
        setReady(true);
      });
    }
    void start();
    return () => {
      controller.abort();
      marker.current?.remove();
      marker.current = null;
      map?.getCanvas().removeEventListener("webglcontextlost", contextLost);
      map?.remove();
      mapRef.current = null;
      if (terrainListeners.delete(onTile) && !terrainListeners.size) maplibregl.removeProtocol(terrainProtocol);
    };
  }, [failure, condition, maxZoom]);

  const offline = Boolean(failure);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || offline) return;
    map.setLayoutProperty(overlayLayers[1], "visibility", mode === "3d" ? "visible" : "none");
    if (mode === "3d") {
      map.setLayoutProperty("relief", "visibility", "visible");
      map.setTerrain({ source: dem, exaggeration: 1 });
      map.dragRotate.enable();
      map.touchPitch.enable();
      map.touchZoomRotate.enableRotation();
      try {
        map.addLayer(atlasModels(setModelStatus, setCatalog, atlasBuildings));
      } catch {
        setFailure("webgl");
      }
    } else {
      map.setTerrain(null);
      map.setLayoutProperty("relief", "visibility", "none");
      map.dragRotate.disable();
      map.touchPitch.disable();
      map.touchZoomRotate.disableRotation();
      setModelStatus(undefined);
    }
    return () => {
      if (mapRef.current === map && map.getLayer(modelLayerId)) map.removeLayer(modelLayerId);
    };
  }, [ready, mode, offline, atlasBuildings]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || offline) return;
    onMapRef.current?.(map);
    return () => onMapRef.current?.(null);
  }, [ready, offline]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || offline) return;
    map.getSource<GeoJSONSource>(sourceId)?.setData(marked);
    map.setPaintProperty(lineId, "line-color", ["case", ["==", ["id"], chosen], "#ffffff", condition ? "#427b74" : "#8ea9b7"]);
    map.setPaintProperty(lineId, "line-width", ["case", ["==", ["id"], chosen], 2.5, level === "desa" ? .55 : 1.05]);
  }, [ready, offline, marked, chosen, level, condition]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || offline || !condition) return;
    const districts = ["Kendal", "Sukorejo", "Boja", "Weleri", "Kaliwungu"];
    const places = level === "kecamatan"
      ? districts.flatMap(name => rows.filter(row => row.nama === name))
      : rows.filter(row => row.id === chosen).concat(rows.slice(0, 4));
    const labels = [...new Map(places.map(row => [row.id, row])).values()].map(row => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "kd-place-marker";
      button.textContent = row.nama;
      button.setAttribute("aria-label", "Tampilkan " + level + " " + row.nama);
      button.addEventListener("click", event => {
        event.stopPropagation();
        handlers.current.onSelect(row.id);
      });
      const point: LonLat = [row.centroidLon, row.centroidLat];
      const label = new maplibregl.Marker({element: button, anchor: "bottom-left"}).setLngLat(point).addTo(map);
      return {button, label, point};
    });
    const layout = () => {
      const placed: {x: number; y: number; width: number}[] = [];
      for (const {button, point} of labels) {
        const {x, y} = map.project(point);
        const width = 16 + (button.textContent?.length ?? 0) * 7;
        const fits = x > 8 && x + width < map.getContainer().clientWidth - 8 && y > 44 &&
          y < map.getContainer().clientHeight - 25 &&
          placed.every(prev => Math.abs(prev.y - y) > 27 || x > prev.x + prev.width + 5 || x + width + 5 < prev.x);
        button.hidden = !fits;
        if (fits) placed.push({x, y, width});
      }
    };
    layout();
    map.on("move", layout);
    map.on("resize", layout);
    return () => {
      map.off("move", layout);
      map.off("resize", layout);
      labels.forEach(entry => entry.label.remove());
    };
  }, [condition, ready, offline, rows, level, chosen]);

  const draggableSite = Boolean(onSiteDrag);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !site || offline) {
      marker.current?.remove();
      marker.current = null;
      markerDragging.current = false;
      return;
    }
    if (marker.current && marker.current.isDraggable() !== draggableSite) {
      marker.current.remove();
      marker.current = null;
      markerDragging.current = false;
    }
    if (!marker.current) {
      let element: HTMLElement | undefined;
      if (draggableSite) {
        element = document.createElement("div");
        element.className = "kc-site-drag";
        element.setAttribute("aria-label", "Geser titik tapak");
        element.title = "Geser titik tapak";
        element.addEventListener("click", event => event.stopPropagation());
      }
      const point = new maplibregl.Marker({color: "#fad276", scale: .8, element, draggable: draggableSite});
      function move(dragging: boolean) {
        markerDragging.current = dragging;
        const {lng, lat} = point.getLngLat();
        handlers.current.onSiteDrag?.([lng, lat]);
      }
      if (draggableSite) {
        point.on("drag", () => move(true));
        point.on("dragend", () => move(false));
      }
      marker.current = point.setLngLat(site).addTo(map);
    } else if (!markerDragging.current) marker.current.setLngLat(site);
  }, [ready, site, offline, draggableSite]);

  useEffect(() => {
    if (!ready || offline) return;
    mapRef.current?.getSource<GeoJSONSource>(overlaySource)?.setData(overlay);
  }, [ready, offline, overlay]);

  useEffect(() => {
    if (!ready || offline || !focus || lastFocus.current === focus.key) return;
    lastFocus.current = focus.key;
    mapRef.current?.jumpTo({center: focus.center, zoom: focus.zoom, pitch: mode === "2d" ? 0 : focus.pitch});
  }, [ready, offline, focus, mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || offline || !map || !imagery) return;
    setImageryError(false);
    const url = window.location.origin + imageryArchive;
    if (!imageryUsers++) {
      const archive = new PMTiles(url);
      maplibregl.addProtocol(imageryProtocol, async ({url: tile}, controller) => {
        const coords = /^kendal-imagery:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(tile);
        if (!coords) throw new Error("URL ubin citra Kendal tidak sah.");
        try {
          const [z, x, y] = coords.slice(1).map(Number);
          const result = await archive.getZxy(z, x, y, controller.signal);
          controller.signal.throwIfAborted();
          return {data: result?.data ?? (await transparentTile()).slice(0)};
        } catch (cause) {
          if (controller.signal.aborted) throw cause;
          throw new Error("Citra Atlas tidak dapat dibaca.", {cause});
        }
      });
    }
    const error = (event: {sourceId?: string; error: unknown}) => {
      if (event.sourceId === imagerySource || String(event.error).includes("Citra Atlas")) setImageryError(true);
    };
    map.on("error", error);
    map.addSource(imagerySource, {type: "raster", tiles: [imageryProtocol + "://{z}/{x}/{y}"],
      tileSize: 256, minzoom: 8, maxzoom: 17, bounds: countyExtent});
    map.addLayer({id: imagerySource, type: "raster", source: imagerySource,
      paint: {"raster-opacity": .85, "raster-fade-duration": 0}}, fillId);
    return () => {
      map.off("error", error);
      if (mapRef.current === map && map.getLayer(imagerySource)) {
        map.removeLayer(imagerySource);
        map.removeSource(imagerySource);
      }
      if (--imageryUsers === 0) maplibregl.removeProtocol(imageryProtocol);
    };
  }, [ready, offline, imagery]);

  const thematic = Boolean(regionLayer);
  const colored = Boolean(regionColors);
  useEffect(() => {
    if (!ready || offline) return;
    mapRef.current?.setPaintProperty(fillId, "fill-opacity", colored ? .86 : thematic ? .69 : imagery ? .19 : condition ? .4 : .58);
  }, [ready, offline, imagery, condition, thematic, colored]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || offline || !thematic) return;
    const inspect = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature || feature.id === undefined) { setHoveredRegion(undefined); return; }
      const id = String(feature.id);
      setHoveredRegion(previous => previous?.id === id ? previous : {id, name: String(feature.properties?.nama ?? id)});
    };
    const clear = () => setHoveredRegion(undefined);
    map.on("mousemove", fillId, inspect);
    map.on("mouseleave", fillId, clear);
    return () => { map.off("mousemove", fillId, inspect); map.off("mouseleave", fillId, clear); };
  }, [ready, offline, thematic]);

  function toggleTerrain() {
    const next = mode === "3d" ? "2d" : "3d";
    mapRef.current?.jumpTo({ pitch: next === "3d" ? 44 : 0, bearing: next === "3d" ? -10 : 0 });
    setMode(next);
  }

  const detail = catalog?.landmarks.find(item => item.url.endsWith("/masjid-agung.glb"));
  function showDetail() {
    if (!detail) return;
    const [w, s, e, n] = detail.region;
    const deg = 180 / Math.PI;
    mapRef.current?.jumpTo({ center: [(w + e) / 2 * deg, (s + n) / 2 * deg], zoom: 16, pitch: 51, bearing: -15 });
  }

  const activeMode = offline ? "fallback" : !ready || (mode === "3d" && !terrainReady) ? "loading" : mode;
  const draw = activeMode === "3d" ? modelStatus?.draw : undefined;
  const atlasLayers = [draw?.landmarks.length ? "bangunan" : "", draw?.trees ? "vegetasi" : ""].filter(Boolean);
  const sitePoint = site && picturePoint(...site);
  const hoverValue = hoveredRegion && regionLayer ? regionLayer.values[hoveredRegion.id] : undefined;
  const hoverQuality = hoveredRegion && regionLayer?.quality ? regionLayer.quality[hoveredRegion.id] ?? "missing" : undefined;
  return <div className="kw-map-frame kc-map-frame" aria-describedby={help}>
    <div className="kw-map" role="region" aria-label={!condition || regionLayer ? "Peta dampak Kabupaten Kendal" : "Peta kondisi Kabupaten Kendal"} ref={container} hidden={offline}
      data-map-mode={activeMode} data-atlas-landmarks={draw?.landmarks.length ? draw.landmarks.join(",") : undefined}
      data-impact-level={regionLayer ? level : undefined}
      data-impact-mode={regionLayer?.showQuality ? "quality" : regionLayer ? "value" : undefined}
      data-impact-regions={regionLayer ? marked.features.filter(feature => values.has(String(feature.id))).length : undefined}
      data-atlas-building-lods={draw?.buildingLods.length ? draw.buildingLods.join(",") : undefined} data-atlas-vegetation={draw?.trees || undefined} data-atlas-canopy-tiles={draw?.canopyTiles.length ? draw.canopyTiles.join(",") : undefined}/>
    {offline && <svg viewBox="0 0 377 407" role="img" aria-label="Batas wilayah Kendal dua dimensi"
      onClick={onPoint ? event => {
        const svg = event.currentTarget;
        const matrix = svg.getScreenCTM();
        if (!matrix) return;
        const point = svg.createSVGPoint();
        point.x = event.clientX;
        point.y = event.clientY;
        const {x, y} = point.matrixTransform(matrix.inverse());
        if (x >= 0 && x <= 377 && y >= 0 && y <= 407) handlers.current.onPoint?.([bounds[0][0] + x / 810, bounds[1][1] - y / 818]);
      } : undefined}>
      {marked.features.map(feature => {
        const id = String(feature.id);
        const color = (feature.properties as { color?: string })?.color;
        return <path key={id} data-region-id={id} d={flatPath(feature.geometry)} fillRule="evenodd" fill={color}
          stroke={id === chosen ? "#fff" : "#91a9b2"} strokeWidth={id === chosen ? 1.55 : .6}
          onClick={onPoint ? undefined : () => handlers.current.onSelect(id)}><title>{feature.properties.nama}</title></path>;
      })}
      {overlay.features.map((feature, index) => {
        if (!feature.geometry) return null;
        const from = feature.properties ?? {};
        const color = typeof from.color === "string" ? from.color : "#59dcc9";
        const id = typeof from.featureId === "string" ? from.featureId : undefined;
        const selectObject = id ? () => handlers.current.onObjectSelect?.(id) : undefined;
        if (feature.geometry.type === "Point") {
          const [x, y] = picturePoint(feature.geometry.coordinates[0], feature.geometry.coordinates[1]);
          return <circle key={index} cx={x} cy={y} r={2.2} fill={color} onClick={selectObject}/>;
        }
        const polygon = ["Polygon", "MultiPolygon"].includes(feature.geometry.type);
        return <path key={index} d={fallbackShape(feature.geometry)} fill={polygon ? color : "none"} fillOpacity={.52}
          fillRule="evenodd" stroke={color} strokeWidth={from.selected ? 2.7 : 1.1}
          strokeDasharray={from.oldFootprint ? "3 2" : undefined} onClick={selectObject}/>;
      })}
      {sitePoint && <circle cx={sitePoint[0]} cy={sitePoint[1]} r="4" fill="#fad276" stroke="#142732" data-site-marker="true">
        <title>Tapak proyek</title>
      </circle>}
    </svg>}
    <div className="kw-map-controls kc-map-controls">
      <span role="status">{activeMode === "fallback" ? "Peta batas 2D" : activeMode === "3d" ? "Medan 3D" :
        activeMode === "2d" ? "Peta 2D" : "Memuat peta…"}</span>
      {ready && !offline && <button type="button" onClick={toggleTerrain}>Tampilkan {mode === "3d" ? "2D" : "3D"}</button>}
      {ready && !offline && mode === "3d" && detail && <button type="button" onClick={showDetail}>Lihat detail 3D</button>}
    </div>
    <div className="kc-map-context">
      {failure === "webgl" && <p role="status">WebGL tidak tersedia. Gunakan batas 2D dan tabel wilayah.</p>}
      {failure === "atlas" && <p role="status">Aset Atlas tidak tersedia. Gunakan batas 2D tersimpan dan tabel wilayah.</p>}
      {oldBoundaries && failure !== "atlas" && <p role="status">Menggunakan snapshot batas BIG tersederhana.</p>}
      {imagery && imageryError && <p role="status">Citra Atlas tidak tersedia.</p>}
      {imagery && ready && !offline && !imageryError && <p>Citra Atlas · Juli 2024–Agustus 2025 · konteks</p>}
      {loadError && <p role="status">Batas wilayah sedang tidak tersedia. Gunakan tabel wilayah.</p>}
      {activeMode === "3d" && atlasLayers.length > 0 && <p>Atlas · {atlasLayers.join(" dan ")} 3D</p>}
      {activeMode === "3d" && modelStatus?.issue && <p role="status">Sebagian model Atlas gagal dimuat.</p>}
    </div>
    <div className="kc-map-footer">
      {(!condition || regionLayer) && <div className="kc-map-legend" aria-label="Legenda peta">
        <strong>{regionLayer?.showQuality ? `Keyakinan bukti · ${spec.title}` : `${spec.title} (${spec.unit})`}</strong>
        {regionLayer?.showQuality ? <div>{(Object.keys(qualityColors) as EvidenceQuality[]).map(key => <span key={key}>
          <i style={{background: qualityColors[key]}}/>{qualityLabels[key]} </span>)}
          <span><i style={{background: outsideEvidenceColor}}/>Di luar alokasi</span></div> :
        <div><i style={{ background: spec.color }}/>{max ? "+" + formatter.format(max) : "Positif"}
          {hasNegative && <><i style={{ background: negativeColor }}/>{formatter.format(-max)}</>}
          <i style={{ background: zeroColor }}/>0 <i style={{ background: missingColor }}/>Data kosong
          {regionLayer && <><i style={{background: "#94c8aa"}}/>Tanpa bobot</>}
          <i style={{ background: "#fad276" }}/>Tapak</div>}
        {regionLayer?.source && <p className="live-macro-map-source">Sumber · {regionLayer.source.title} · {regionLayer.source.publisher} · {regionLayer.source.period}</p>}
        {regionLayer && hoveredRegion && hoverQuality && <p className="live-macro-map-source" aria-label="Bukti wilayah pada peta">
          <strong>{hoveredRegion.name}</strong> · Keyakinan {qualityLabels[hoverQuality].toLowerCase()}
          {hoverValue != null && ` · ${formatter.format(hoverValue)} ${spec.unit}`}
        </p>}
      </div>
      }
      <details className="kc-map-credits">
        <summary>Sumber peta</summary>
        <p>Batas Badan Informasi Geospasial (BIG) · olahan Atlas Kendal untuk pemakaian lokal.</p>
        {(catalog?.attribution ?? []).map(source => <p key={source.sumber}>
          {/^https:\/\//.test(source.url) ? <a href={source.url}>{source.teks}</a> : source.teks} · {source.lisensi}
        </p>)}
        {catalog && <p>Bangunan landmark dan model pohon · Atlas Kendal. Vegetasi merupakan taksiran tutupan kanopi.</p>}
      </details>
    </div>
    <span className="kc-map-sr" id={help}>{onPoint ? "Gunakan kolom koordinat untuk menentukan tapak dengan keyboard." :
      "Gunakan tabel wilayah untuk memilih wilayah dengan keyboard."}</span>
  </div>;
}
