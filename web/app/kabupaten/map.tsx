"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { terrainProtocol, terrainTiles, tileSize } from "./terrain";
import { atlasModels, modelLayerId, type ModelStatus } from "./map-model-layer";
import type { AtlasCatalog } from "./map-model-data";
import { metrics, type Dimension, type RegionResult } from "./projection";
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
const zeroColor = "#557483", missingColor = "#263a49", negativeColor = "#ef9d91";
const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const terrainListeners = new Set<() => void>();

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

export function WilayahMap({ level, rows, dimension, chosen, site, onSelect, presentation }: {
  level: Level; rows: MapRow[]; dimension: Dimension; chosen: string;
  site?: [number, number]; onSelect: (id: string) => void; presentation?: Presentation;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const select = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const [terrainReady, setTerrainReady] = useState(false);
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const [failure, setFailure] = useState<Failure>();
  const [loadError, setLoadError] = useState(false);
  const [features, setFeatures] = useState<{ level: Level; geo: Boundaries; offline: boolean }>();
  const [modelStatus, setModelStatus] = useState<ModelStatus>();
  const [catalog, setCatalog] = useState<AtlasCatalog>();
  const help = useId();
  const spec = presentation ?? metrics[dimension];
  const data = features?.level === level ? features.geo : undefined;
  const oldBoundaries = features?.level === level && features.offline;
  const { values, max, hasNegative } = useMemo(() => {
    const values = new Map(rows.map(row => [row.id, row.values[dimension]]));
    const valid = [...values.values()].filter((value): value is number => value !== null && Number.isFinite(value));
    return { values, max: Math.max(0, ...valid.map(Math.abs)), hasNegative: valid.some(value => value < 0) };
  }, [rows, dimension]);
  const marked = useMemo<Boundaries>(() => ({
    type: "FeatureCollection",
    features: (data?.features ?? []).map(feature => ({
      ...feature,
      id: String(feature.id),
      properties: {
        ...feature.properties,
        color: scaleColor(values.get(String(feature.id)) ?? null, max, spec.color),
      },
    })),
  }), [data, values, max, spec.color]);

  useEffect(() => { select.current = onSelect; }, [onSelect]);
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
          container: element, center: [110.143, -7.01], zoom: 9.3, pitch: 44, bearing: -10, maxZoom: 17,
          canvasContextAttributes: { antialias: true },
          attributionControl: false,
          style: {
            version: 8,
            sources: { "kendal-shade": demSource, [dem]: demSource,
              [sourceId]: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
            },
            layers: [
              { id: "sea", type: "background", paint: { "background-color": "#102636" } },
              { id: "relief", type: "hillshade", source: "kendal-shade",
                paint: { "hillshade-shadow-color": "#0b2028", "hillshade-highlight-color": "#698d7b",
                  "hillshade-accent-color": "#284051", "hillshade-exaggeration": .58 } },
              { id: fillId, type: "fill", source: sourceId, paint: { "fill-color": ["get", "color"], "fill-opacity": .58 } },
              { id: lineId, type: "line", source: sourceId, paint: { "line-color": "#86a9a9", "line-width": 1 } },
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
        instance.on("click", fillId, event => {
          const id = event.features?.[0]?.id;
          if (id !== undefined) select.current(String(id));
        });
        instance.on("mouseenter", fillId, () => { instance.getCanvas().style.cursor = "pointer"; });
        instance.on("mouseleave", fillId, () => { instance.getCanvas().style.cursor = ""; });
        instance.fitBounds(bounds, { padding: 38, duration: 0 });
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
  }, [failure]);

  const offline = Boolean(failure);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || offline) return;
    if (mode === "3d") {
      map.setLayoutProperty("relief", "visibility", "visible");
      map.setTerrain({ source: dem, exaggeration: 1 });
      map.dragRotate.enable();
      map.touchPitch.enable();
      map.touchZoomRotate.enableRotation();
      try {
        map.addLayer(atlasModels(setModelStatus, setCatalog));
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
  }, [ready, mode, offline]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || offline) return;
    map.getSource<GeoJSONSource>(sourceId)?.setData(marked);
    map.setPaintProperty(lineId, "line-color", ["case", ["==", ["id"], chosen], "#ffffff", "#8ea9b7"]);
    map.setPaintProperty(lineId, "line-width", ["case", ["==", ["id"], chosen], 2.5, level === "desa" ? .55 : 1.05]);
  }, [ready, offline, marked, chosen, level]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !site || offline) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    marker.current ??= new maplibregl.Marker({ color: "#fad276", scale: .8 });
    marker.current.setLngLat(site).addTo(map);
  }, [ready, site, offline]);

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
  return <div className="kw-map-frame kc-map-frame" aria-describedby={help}>
    <div className="kw-map" role="region" aria-label="Peta dampak Kabupaten Kendal" ref={container} hidden={offline}
      data-map-mode={activeMode} data-atlas-landmarks={draw?.landmarks.length ? draw.landmarks.join(",") : undefined}
      data-atlas-vegetation={draw?.trees || undefined} data-atlas-canopy-tiles={draw?.canopyTiles.length ? draw.canopyTiles.join(",") : undefined}/>
    {offline && <svg viewBox="0 0 377 407" role="img" aria-label="Batas wilayah Kendal dua dimensi">
      {marked.features.map(feature => {
        const id = String(feature.id);
        const color = (feature.properties as { color?: string })?.color;
        return <path key={id} data-region-id={id} d={flatPath(feature.geometry)} fillRule="evenodd" fill={color}
          stroke={id === chosen ? "#fff" : "#91a9b2"} strokeWidth={id === chosen ? 1.55 : .6}
          onClick={() => select.current(id)}><title>{feature.properties.nama}</title></path>;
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
      {loadError && <p role="status">Batas wilayah sedang tidak tersedia. Gunakan tabel wilayah.</p>}
      {activeMode === "3d" && atlasLayers.length > 0 && <p>Atlas · {atlasLayers.join(" dan ")} 3D</p>}
      {activeMode === "3d" && modelStatus?.issue && <p role="status">Sebagian model Atlas gagal dimuat.</p>}
    </div>
    <div className="kc-map-footer">
      <div className="kc-map-legend" aria-label="Legenda peta">
        <strong>{spec.title} ({spec.unit})</strong>
        <div><i style={{ background: spec.color }}/>{max ? "+" + formatter.format(max) : "Positif"}
          {hasNegative && <><i style={{ background: negativeColor }}/>{formatter.format(-max)}</>}
          <i style={{ background: zeroColor }}/>0 <i style={{ background: missingColor }}/>Data kosong
          <i style={{ background: "#fad276" }}/>Tapak</div>
      </div>
      <details className="kc-map-credits">
        <summary>Sumber peta</summary>
        <p>Batas Badan Informasi Geospasial (BIG) · olahan Atlas Kendal untuk pemakaian lokal.</p>
        {(catalog?.attribution ?? []).map(source => <p key={source.sumber}>
          {/^https:\/\//.test(source.url) ? <a href={source.url}>{source.teks}</a> : source.teks} · {source.lisensi}
        </p>)}
        {catalog && <p>Bangunan landmark dan model pohon · Atlas Kendal. Vegetasi merupakan taksiran tutupan kanopi.</p>}
      </details>
    </div>
    <span className="kc-map-sr" id={help}>Gunakan tabel wilayah untuk memilih wilayah dengan keyboard.</span>
  </div>;
}
