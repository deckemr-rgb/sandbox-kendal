"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { terrainProtocol, terrainTiles, tileSize } from "./terrain";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { metrics, type Dimension, type RegionResult } from "./projection";

type Boundaries = FeatureCollection<Polygon | MultiPolygon, { nama: string }>;
type Level = "kecamatan" | "desa";
const bounds: [[number, number], [number, number]] = [[109.91, -7.245], [110.351, -6.865]];
const sourceId = "kendal-wilayah";
const fillId = "kendal-dampak";
const lineId = "kendal-batas";

function flatPath(geometry: Polygon | MultiPolygon) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.flatMap(poly => poly.map(ring => ring.map(([lon, lat], i) =>
    (i === 0 ? "M" : "L") + ((lon - 109.91) * 900).toFixed(1) + "," + ((-6.865 - lat) * 910).toFixed(1)).join(" ") + "Z")).join(" ");
}

export function WilayahMap({ level, rows, dimension, chosen, site, onSelect }: {
  level: Level; rows: RegionResult[]; dimension: Dimension; chosen: string;
  site?: [number, number]; onSelect: (id: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const select = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const [threeD, setThreeD] = useState(true);
  const [fallback, setFallback] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [features, setFeatures] = useState<{ level: Level; geo: Boundaries }>();
  const data = features?.level === level ? features.geo : undefined;
  const rowIndex = new Map(rows.map(row => [row.id, row.values[dimension]]));

  useEffect(() => { select.current = onSelect; }, [onSelect]);
  useEffect(() => {
    const controller = new AbortController();
    setLoadError(false);
    fetch("/wilayah-data/" + level + ".geojson", { signal: controller.signal })
      .then(resp => { if (!resp.ok) throw new Error("Batas tidak tersedia"); return resp.json() as Promise<Boundaries>; })
      .then(geo => { if (!controller.signal.aborted) setFeatures({ level, geo }); })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); });
    return () => controller.abort();
  }, [level]);

  useEffect(() => {
    if (!container.current) return;
    maplibregl.setWorkerUrl(window.location.origin + "/wilayah-data/worker/maplibre-gl-worker.mjs");
    maplibregl.addProtocol(terrainProtocol, terrainTiles(window.location.origin + "/wilayah-data/medan.pmtiles"));
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: container.current, center: [110.13, -7.06], zoom: 9.3, pitch: 44, bearing: -10, maxZoom: 15,
        canvasContextAttributes: { antialias: true },
        attributionControl: false,
        style: {
          version: 8,
          sources: {
            "kendal-shade": {
              type: "raster-dem", tiles: [terrainProtocol + "://{z}/{x}/{y}"],
              encoding: "terrarium", tileSize, maxzoom: 14,
            },
            "kendal-terrain": {
              type: "raster-dem", tiles: [terrainProtocol + "://{z}/{x}/{y}"],
              encoding: "terrarium", tileSize, maxzoom: 14,
            },
          },
          layers: [
            { id: "sea", type: "background", paint: { "background-color": "#102636" } },
            { id: "relief", type: "hillshade", source: "kendal-shade",
              paint: { "hillshade-shadow-color": "#0b2028", "hillshade-highlight-color": "#698d7b",
                "hillshade-accent-color": "#284051", "hillshade-exaggeration": .58 } },
          ],
          terrain: { source: "kendal-terrain", exaggeration: 1.65 },
        },
      });
    } catch {
      maplibregl.removeProtocol(terrainProtocol);
      setFallback(true);
      return;
    }
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
    map.once("load", () => {
      map.addSource(sourceId, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: fillId, source: sourceId, type: "fill", paint: { "fill-color": "#22615a", "fill-opacity": .68 } });
      map.addLayer({ id: lineId, source: sourceId, type: "line", paint: { "line-color": "#86a9a9", "line-width": 1 } });
      map.on("click", fillId, e => {
        const id = e.features?.[0]?.id;
        if (id !== undefined) select.current(String(id));
      });
      map.on("mouseenter", fillId, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", fillId, () => { map.getCanvas().style.cursor = ""; });
      map.fitBounds(bounds, { padding: 44, duration: 0 });
      map.on("idle", () => {
        map.getContainer().dataset.wilayahRendered = String(map.queryRenderedFeatures(undefined, { layers: [fillId] }).length);
      });
      setReady(true);
    });
    return () => {
      marker.current?.remove();
      marker.current = null;
      map.remove();
      mapRef.current = null;
      maplibregl.removeProtocol(terrainProtocol);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const values = new Map(rows.map(row => [row.id, row.values[dimension]]));
    const max = Math.max(0, ...values.values());
    map.getSource<GeoJSONSource>(sourceId)?.setData({ type: "FeatureCollection", features: (data?.features ?? []).map(feature => ({
      ...feature, properties: { ...feature.properties, fraction: max ? (values.get(String(feature.id)) ?? 0) / max : 0 },
    })) });
    map.setPaintProperty(fillId, "fill-color", ["case", [">", ["get", "fraction"], 0],
      ["interpolate", ["linear"], ["get", "fraction"], 0, "#285364", .55, metrics[dimension].color, 1, metrics[dimension].color],
      "#264552"]);
    map.setPaintProperty(lineId, "line-color", ["case", ["==", ["id"], chosen], "#ffffff", "#8ea9b7"]);
    map.setPaintProperty(lineId, "line-width", ["case", ["==", ["id"], chosen], 2.5, level === "desa" ? .55 : 1.05]);
  }, [ready, data, rows, dimension, chosen, level]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !site) return;
    marker.current ??= new maplibregl.Marker({ color: "#fad276", scale: .8 });
    marker.current.setLngLat(site).addTo(map);
  }, [ready, site]);

  const toggleTerrain = () => {
    const next = !threeD;
    const map = mapRef.current;
    if (!map) return;
    map.setTerrain(next ? { source: "kendal-terrain", exaggeration: 1.65 } : null);
    map.jumpTo({ pitch: next ? 44 : 0, bearing: next ? -10 : 0 });
    setThreeD(next);
  };

  return <div className="kw-map-frame">
    <div className="kw-map" role="region" aria-label="Peta dampak Kabupaten Kendal" ref={container} hidden={fallback}/>
    {fallback && <svg viewBox="0 0 399 349" role="img" aria-label="Batas wilayah Kendal dua dimensi">
      {data?.features.map(feature => <path key={feature.id} d={flatPath(feature.geometry)} fillRule="evenodd"
        fill={rowIndex.get(String(feature.id)) ? metrics[dimension].color : "#254753"}
        stroke={feature.id === chosen ? "#fff" : "#91a9b2"} strokeWidth={feature.id === chosen ? 1.5 : .55}/>)}
    </svg>}
    <div className="kw-map-controls">
      <span>{fallback ? "Peta batas 2D" : ready && threeD ? "Medan 3D" : ready ? "Peta 2D" : "Memuat peta…"}</span>
      {ready && !fallback && <button type="button" onClick={toggleTerrain}>Tampilkan {threeD ? "2D" : "3D"}</button>}
    </div>
    {loadError && <p className="kw-map-message" role="status">Batas wilayah dari Atlas sedang tidak tersedia. Gunakan tabel wilayah.</p>}
    <div className="kw-map-legend"><i style={{ background: metrics[dimension].color }}/>{metrics[dimension].title}<span>· kuning menandai tapak</span></div>
    <div className="kw-attribution">Batas BIG · Medan GEDTM30 / Atlas Kendal</div>
  </div>;
}
