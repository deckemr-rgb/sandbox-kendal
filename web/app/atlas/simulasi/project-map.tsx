"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent,
  type MouseEvent, type ReactNode } from "react";
import type { MultiPolygon, Polygon } from "geojson";
import { Maximize2, X } from "lucide-react";
import { portExample } from "../../katalog/model";
import { EvidenceValue } from "../../komponen/SourceEvidence";
import { impactEvidence, populationSource } from "./project-evidence";
import { indexBoundaries, pointDistribution, type Boundaries } from "../../katalog/spatial";
import { countyExtent, geographyVersion, geometryExtent, type Extent, type LonLat } from "../../wilayah-data/map-revc-contract";
import type { ProjectSnapshot } from "./project-calculation";
import { formatImpact, impactColor, impactIndicator, impactScale, impactStatus, impactValue, impactVillageList,
  mapImpact, resolveImpactYear, type IndicatorId, type MapMetric } from "./project-map-impact";
import { ImpactMapControls, ImpactMapDistrict, ImpactMapLegend } from "./project-map-panel";
import "./project-map.css";

type Project = { id: string; name: string; latitude: number; longitude: number };
export type MapView = { kind: "project" | "county" } | { kind: "district"; id: string };
type ProjectMapProps = {
  projects: Project[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  view: MapView;
  onView: (view: MapView) => void;
  renderInfo: (id: string) => ReactNode;
  placing: boolean;
  onPlace: (latitude: number, longitude: number) => void;
  impactSnapshot?: ProjectSnapshot;
  impactYear?: number;
  onImpactYear?: (year: number) => void;
  impactBasis?: string;
};
type ScreenPoint = { x: number; y: number };
type Size = { width: number; height: number };
type MapFrame = { size: Size; toScreen: (longitude: number, latitude: number) => ScreenPoint;
  toGeography: (point: ScreenPoint) => LonLat };
type Marker = { project: Project; location: ScreenPoint; position: ScreenPoint; color: string };

const districtColors = ["#638f70", "#77967a", "#6d8973", "#8a9a7a", "#648e81"];
const markerColors = ["#1460a1", "#0b747e", "#386fa4", "#087f83"];
const [west, south, east, north] = countyExtent;
const referenceNorth = -6.792;
const initialPoint: LonLat = [110.141, -7.008];
const markerDistance = 45;
const labels = [
  { name: "Laut Jawa", coordinates: [110.13, -6.835], sea: true },
  { name: "Weleri", coordinates: [110.07463, -6.98738] },
  { name: "Sukorejo", coordinates: [110.00163, -7.12884] },
  { name: "Patean", coordinates: [110.12804, -7.08912] },
  { name: "Boja", coordinates: [110.28459, -7.10208] },
  { name: "Kaliwungu", coordinates: [110.26681, -6.94797] },
] as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const insideExtent = ([longitude, latitude]: LonLat, [left, bottom, right, top] = countyExtent) =>
  longitude >= left && longitude <= right && latitude >= bottom && latitude <= top;

function mapFrame(size: Size, [left, bottom, right, top]: Extent, roomForLegend: boolean): MapFrame {
  const latitudeScale = Math.cos(-7 * Math.PI / 180);
  const padding = size.width < 480 ? 22 : 36;
  const scale = Math.min((size.width - padding * 2) / ((right - left) * latitudeScale),
    (size.height - padding * 2 - (roomForLegend ? 26 : 0)) / (top - bottom));
  const center = { x: size.width / 2, y: (size.height - (roomForLegend ? 19 : 0)) / 2 };
  const longitude = (left + right) / 2;
  const latitude = (bottom + top) / 2;
  return { size,
    toScreen: (lon, lat) => ({ x: center.x + (lon - longitude) * scale * latitudeScale, y: center.y - (lat - latitude) * scale }),
    toGeography: ({ x, y }) => [longitude + (x - center.x) / (scale * latitudeScale), latitude - (y - center.y) / scale],
  };
}

function districtPath(geometry: Polygon | MultiPolygon, toScreen: MapFrame["toScreen"]) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.flatMap(polygon => polygon.map(ring => ring.map(([longitude, latitude], index) => {
    const { x, y } = toScreen(longitude, latitude);
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join("") + "Z")).join("");
}

function positionMarkers(projects: Project[], frame: MapFrame, extent: Extent) {
  const markers: Marker[] = [];
  for (const project of projects) {
    const point: LonLat = [project.longitude, project.latitude];
    if (!insideExtent(point) || !insideExtent(point, extent)) continue;
    const location = frame.toScreen(...point);
    let position = location;
    search: for (let ring = 0; ring <= markers.length; ring++) {
      const positions = ring === 0 ? 1 : ring * 8;
      for (let step = 0; step < positions; step++) {
        const angle = step * 2 * Math.PI / positions;
        const candidate = {
          x: clamp(location.x + ring * markerDistance * Math.cos(angle), 25, frame.size.width - 25),
          y: clamp(location.y + ring * markerDistance * Math.sin(angle), 25, frame.size.height - 37),
        };
        if (markers.every(({ position: other }) => Math.hypot(candidate.x - other.x, candidate.y - other.y) >= markerDistance - 0.1)) {
          position = candidate;
          break search;
        }
      }
    }
    markers.push({ project, location, position, color: markerColors[markers.length % markerColors.length] });
  }
  return markers;
}

function cardPosition({ x, y }: ScreenPoint, { width, height }: Size, cardHeight: number): CSSProperties {
  const gutter = 10;
  const maxHeight = height - 2 * gutter;
  if (width < 540) return { left: gutter, right: gutter, bottom: gutter, maxHeight };
  const cardWidth = Math.min(292, width / 2 - 28);
  const nearPin = x <= width / 2 ? x + 24 : x - 24 - cardWidth;
  return { left: clamp(nearPin, gutter, width - cardWidth - gutter), width: cardWidth, maxHeight,
    top: clamp(y - 18, gutter, height - Math.min(cardHeight, maxHeight) - gutter) };
}

export default function ProjectMap({ projects, selectedId, onSelect, view, onView, renderInfo, placing, onPlace,
  impactSnapshot, impactYear, onImpactYear, impactBasis }: ProjectMapProps) {
  const [size, setSize] = useState<Size>({ width: 720, height: 500 });
  const [districts, setDistricts] = useState<Boundaries>();
  const [villageBoundaries, setVillageBoundaries] = useState<Boundaries>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [villagesFailed, setVillagesFailed] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [chosenIndicator, setIndicator] = useState<IndicatorId>();
  const [localYear, setLocalYear] = useState<{ runId: string; year: number }>();
  const [villagePick, setVillagePick] = useState<{ view: MapView; id: string }>();
  const [cardHeight, setCardHeight] = useState(0);
  const [aim, setAim] = useState<LonLat>(initialPoint);
  const [placementNote, setPlacementNote] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const placementButton = useRef<HTMLButtonElement>(null);
  const lastPointerLeave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cardId = useId();
  const usageId = useId();
  const patternId = useId();
  const placementReady = placing && Boolean(districts);
  const selectedProject = !placing && selectedId ? projects.find(project => project.id === selectedId) : undefined;
  const portFocus = selectedProject?.id === portExample.id && view.kind === "project";
  const portLongitude = portFocus ? selectedProject.longitude : undefined;
  const portLatitude = portFocus ? selectedProject.latitude : undefined;
  const boundaries = useMemo(() => districts ? indexBoundaries(districts) : [], [districts]);
  const portDistrictId = useMemo(() => portLongitude !== undefined && portLatitude !== undefined
    ? pointDistribution([portLongitude, portLatitude], boundaries).villages[0]?.id : undefined,
    [portLongitude, portLatitude, boundaries]);
  const snapshot = selectedProject ? impactSnapshot : undefined;
  const year = resolveImpactYear(snapshot, onImpactYear ? impactYear : localYear?.runId === snapshot?.runId ? localYear?.year : impactYear);
  const indicatorId = chosenIndicator ?? (selectedId === portExample.id && year?.macro.find(row => row.id === "pdrbDelta")?.value == null ? "population2024" : "pdrbDelta");
  const indicator = impactIndicator(indicatorId);
  const impact = useMemo(() => year ? mapImpact(year, indicator) : null, [year, indicator]);
  const hasImpact = Boolean(impact);
  const districtId = impact ? view.kind === "district" ? view.id : portDistrictId : undefined;
  const districtFeature = districtId ? districts?.features.find(feature => String(feature.id) === districtId) : undefined;
  const villageList = useMemo(() => districtFeature && districtId ? impactVillageList(districtId) : [], [districtFeature, districtId]);
  const selectedVillage = villagePick?.view === view ? villageList.find(village => village.id === villagePick.id) : undefined;
  const villageMetric = selectedVillage ? impact?.villages.get(selectedVillage.id) : undefined;
  const evidenceFor = (metric?: MapMetric, area?: string) => indicator.id === "population2024"
    ? {kind:"source" as const,title:"Penduduk 2024 · " + area,artifacts:[populationSource]}
    : impactEvidence(metric, [indicator.label,area].filter(Boolean).join(" · "),year?.year ?? 0,snapshot);
  const drilled = Boolean(districtFeature);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    function resize({ width, height }: Size) {
      if (width < 80 || height < 80) return;
      setSize(prior => prior.width === width && prior.height === height ? prior : { width, height });
    }
    resize(element.getBoundingClientRect());
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!drilled || villageBoundaries) return;
    const controller = new AbortController();
    setVillagesFailed(false);
    fetch("/wilayah-data/desa.geojson", { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Batas desa belum tersedia.");
      const geometry = await response.json() as Boundaries;
      if (geometry.type !== "FeatureCollection" || !geometry.features.length) throw new Error("Batas desa kosong.");
      if (!controller.signal.aborted) setVillageBoundaries(geometry);
    }).catch(() => {
      if (!controller.signal.aborted) setVillagesFailed(true);
    });
    return () => controller.abort();
  }, [drilled, villageBoundaries]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/wilayah-data/kecamatan.geojson", { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Batas kecamatan tidak tersedia.");
      const geometry = await response.json() as Boundaries;
      if (geometry.type !== "FeatureCollection" || !geometry.features.length) throw new Error("Batas kecamatan kosong.");
      if (!controller.signal.aborted) setDistricts(geometry);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadFailed(true);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => () => clearTimeout(lastPointerLeave.current), []);
  useEffect(() => {
    if (!placementReady) return;
    clearTimeout(lastPointerLeave.current);
    setHovered(null);
    setFocused(null);
    setPlacementNote("");
    placementButton.current?.focus({ preventScroll: true });
  }, [placementReady]);

  const northernEdge = projects.reduce((edge, project) => insideExtent([project.longitude, project.latitude])
    ? Math.max(edge, project.latitude + 0.015) : edge, referenceNorth);
  const extent = useMemo<Extent>(() => {
    if (portLongitude !== undefined && portLatitude !== undefined) {
      // Show about seven kilometres around the site, keeping the port at the centre on any screen.
      const radius = .032;
      return [portLongitude - radius, portLatitude - radius, portLongitude + radius, portLatitude + radius];
    }
    return districtFeature ? geometryExtent(districtFeature.geometry) : [west, south, east, northernEdge];
  }, [portLongitude, portLatitude, districtFeature, northernEdge]);
  const frame = useMemo(() => mapFrame(size, extent, !hasImpact && !portFocus), [size, extent, hasImpact, portFocus]);
  const paths = useMemo(() => districts?.features.map((feature, index) => ({
    id: String(feature.id ?? feature.properties.nama), name: feature.properties.nama, color: districtColors[index % districtColors.length],
    d: districtPath(feature.geometry, frame.toScreen),
  })), [districts, frame]);
  const villagePaths = useMemo(() => {
    const members = new Set(villageList.map(village => village.id));
    return villageBoundaries?.features.filter(feature => members.has(String(feature.id))).map(feature => ({
      id: String(feature.id), name: feature.properties.nama, d: districtPath(feature.geometry, frame.toScreen),
    }));
  }, [villageBoundaries, villageList, frame]);
  const mapDistricts = useMemo(() => [...paths ?? []].sort((a, b) => a.name.localeCompare(b.name, "id-ID")), [paths]);
  const markers = useMemo(() => positionMarkers(projects, frame, extent), [projects, frame, extent]);
  const dockedId = impact || portFocus ? selectedProject?.id : undefined;
  const activeId = placing ? null : hovered ?? focused ?? selectedId;
  const previewId = activeId !== dockedId ? activeId : null;
  const visibleImpactScale = impactScale((drilled ? villagePaths ?? [] : paths ?? []).map(path =>
    impactValue((drilled ? impact?.villages : impact?.districts)?.get(path.id))));
  const imageNW = frame.toScreen(109.91, -6.725);
  const imageSE = frame.toScreen(110.38, -7.22);
  const aimPosition = frame.toScreen(...aim);

  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const measure = () => setCardHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [previewId]);

  function showPreview(id: string) {
    clearTimeout(lastPointerLeave.current);
    setHovered(id);
  }

  function hidePreview() {
    clearTimeout(lastPointerLeave.current);
    lastPointerLeave.current = setTimeout(() => {
      if (!document.querySelector("dialog[open]")) setHovered(null);
    }, 200);
  }

  function dismiss(id: string, restoreFocus = false) {
    if (restoreFocus) {
      const buttons = container.current?.querySelectorAll<HTMLButtonElement>(".sim-project-map__marker");
      const trigger = Array.from(buttons ?? []).find(button => button.dataset.projectId === id);
      if (trigger) trigger.focus({ preventScroll: true });
      else requestAnimationFrame(() => Array.from(container.current?.querySelectorAll<HTMLButtonElement>(".sim-project-map__marker") ?? [])
        .find(button => button.dataset.projectId === id)?.focus({ preventScroll: true }));
    }
    clearTimeout(lastPointerLeave.current);
    setHovered(null);
    setFocused(null);
    if (!dockedId || id === selectedId) {
      onSelect(null);
    }
  }

  function select(id: string) {
    clearTimeout(lastPointerLeave.current);
    setHovered(null);
    setFocused(null);
    onSelect(id === selectedId && (id !== portExample.id || portFocus) ? null : id);
  }

  function chooseDistrict(id: string | null) {
    onView(id ? {kind: "district", id} : {kind: "county"});
  }

  function selectVillage(id: string) { setVillagePick({view, id}); }

  function closeDistrict() {
    chooseDistrict(null);
    container.current?.closest(".sim-project-map")?.querySelector<HTMLSelectElement>('select[aria-label="Kecamatan dampak"]')?.focus();
  }

  function choosePoint(event: MouseEvent<HTMLButtonElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const point = event.detail === 0 ? aim : frame.toGeography({ x: event.clientX - box.left, y: event.clientY - box.top });
    if (!insideExtent(point) || pointDistribution(point, boundaries).method !== "point") {
      setPlacementNote("Pilih titik di dalam batas Kabupaten Kendal.");
      return;
    }
    setAim(point);
    setPlacementNote("");
    onPlace(Number(point[1].toFixed(6)), Number(point[0].toFixed(6)));
  }

  function moveAim(event: KeyboardEvent<HTMLButtonElement>) {
    const directions: Record<string, LonLat> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.01 : 0.002;
    setAim(([longitude, latitude]) => [clamp(longitude + direction[0] * step, west, east),
      clamp(latitude + direction[1] * step, south, Math.min(north, northernEdge))]);
    setPlacementNote("");
  }

  return <div className="sim-project-map" role="region" aria-label="Peta lokasi proyek Kabupaten Kendal"
    aria-describedby={!placing ? usageId : undefined} onKeyDown={event => {
      if (event.key === "Escape" && activeId && (event.target as Element).tagName !== "SELECT") {
        event.stopPropagation();
        if (drilled && !previewId) closeDistrict();
        else dismiss(activeId, true);
      }
    }}>
    {snapshot && year && <ImpactMapControls snapshot={snapshot} year={year} indicator={indicatorId}
      onIndicator={setIndicator} onYear={onImpactYear ?? (value => setLocalYear({ runId: snapshot.runId, year: value }))}
      districts={mapDistricts} district={districtId ?? null} onDistrict={chooseDistrict}/>}
    <div className={`sim-project-map__layout${dockedId ? " sim-project-map__layout--impact" : ""}`}>
      <div className="sim-project-map__map-column">
        <div className="sim-project-map__stage" ref={container}>
          <svg className="sim-project-map__geography" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true"
            onClick={() => { if (!impact && activeId) dismiss(activeId); }}>
            {!impact && <image href="/wilayah-data/visual/kendal.webp" x={imageNW.x} y={imageNW.y}
              width={imageSE.x-imageNW.x} height={imageSE.y-imageNW.y} preserveAspectRatio="none"/>}
            {impact && <defs><pattern id={patternId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill={impactColor(null, visibleImpactScale)}/><path d="M0 0V6" stroke="#a7b1bf" strokeWidth="1.3"/>
            </pattern></defs>}
            {paths?.map(path => {
              const metric = impact?.districts.get(path.id);
              return <path className={"sim-project-map__district" + (impact ? " sim-project-map__district--interactive" : "")}
                key={path.id} d={path.d} fill={impact ? drilled ? path.id === districtId ? "#c5d5e1" : "#e8edf3"
                  : impactFill(metric, visibleImpactScale, patternId) : path.color} fillOpacity={impact ? 1 : .18} fillRule="evenodd"
                data-impact-level={impact ? "kecamatan" : undefined} data-region-id={path.id}
                data-impact-value={impact ? impactValue(metric) ?? "" : undefined} data-impact-status={impact ? metric?.status ?? "unknown" : undefined}
                onClick={impact ? event => { event.stopPropagation(); chooseDistrict(path.id); } : undefined}>
                <title>{impact ? polygonTitle(path.name, metric) : path.name}</title>
              </path>;
            })}
            {villagePaths?.map(path => {
              const metric = impact?.villages.get(path.id);
              return <path className="sim-project-map__village" key={path.id} d={path.d} fill={impactFill(metric, visibleImpactScale, patternId)}
                fillRule="evenodd" data-impact-level="desa" data-region-id={path.id} data-impact-value={impactValue(metric) ?? ""}
                data-impact-status={metric?.status ?? "unknown"} data-selected={selectedVillage?.id === path.id || undefined}
                onClick={() => selectVillage(path.id)}><title>{polygonTitle(path.name, metric)}</title></path>;
            })}
            {portFocus && villageList.filter(village => insideExtent([village.centroidLon, village.centroidLat], extent)).map(village => {
              const {x, y} = frame.toScreen(village.centroidLon, village.centroidLat);
              return <text className="sim-project-map__geolabel" key={village.id} x={x} y={y}>{village.nama}</text>;
            })}
            {portFocus && <text className="sim-project-map__geolabel sim-project-map__geolabel--sea" x={size.width / 2} y={size.height * .24}>Laut Jawa</text>}
            {paths && !drilled && labels.map(label => {
              const [longitude, latitude] = label.coordinates;
              const { x, y } = frame.toScreen(longitude, latitude);
              return <text className={"sim-project-map__geolabel" + ("sea" in label ? " sim-project-map__geolabel--sea" : "")}
                key={label.name} x={x} y={y}>{label.name}</text>;
            })}
            {markers.map(({ project, location, position }) => location.x !== position.x || location.y !== position.y
              ? <line className="sim-project-map__leader" key={project.id} x1={location.x} y1={location.y} x2={position.x} y2={position.y}/> : null)}
          </svg>

          {!placing && <p className="sim-project-map__guide" id={usageId} aria-live="polite">
            {selectedVillage ? <><strong>{selectedVillage.nama} · {districtFeature?.properties.nama}</strong>
              <span>{indicator.label} · <EvidenceValue evidence={evidenceFor(villageMetric,selectedVillage.nama)}>{formatImpact(villageMetric)}</EvidenceValue></span></>
              : portFocus ? "Sekitar Pelabuhan Kendal" : impact ? drilled ? "Pilih desa/kelurahan pada peta atau daftar." : "Pilih kecamatan untuk melihat dampak per desa."
                : "Pilih penanda untuk membuka proyek."}
          </p>}
          {(portFocus || drilled) && <button type="button" className="sim-project-map__county-view" onClick={closeDistrict}>
            <Maximize2 size={15} aria-hidden="true"/>Lihat seluruh kabupaten
          </button>}
          {!paths && <p className="sim-project-map__status" role="status">
            {loadFailed ? "Batas kecamatan belum tersedia." : "Memuat batas kecamatan…"}
          </p>}
          {drilled && !villageBoundaries && <p className="sim-project-map__status" role="status">
            {villagesFailed ? "Batas desa belum tersedia. Rincian nilai tersedia di bawah peta." : "Memuat batas desa…"}
          </p>}

          {markers.map(({ project, position, color }) => <Fragment key={project.id}>
            <button type="button" className="sim-project-map__marker" data-project-id={project.id}
              style={{ left: position.x, top: position.y, "--project-pin": color } as CSSProperties}
              aria-label={project.name} aria-pressed={!placing && selectedId === project.id}
              aria-expanded={previewId === project.id || dockedId === project.id}
              aria-controls={previewId === project.id ? cardId : dockedId === project.id ? `${cardId}-selected` : undefined} disabled={placing}
              onPointerEnter={event => { if (event.pointerType !== "touch") showPreview(project.id); }}
              onPointerLeave={hidePreview}
              onFocus={event => {
                if (event.currentTarget.matches(":focus-visible")) {
                  clearTimeout(lastPointerLeave.current);
                  setHovered(null);
                  setFocused(project.id);
                }
              }}
              onBlur={event => { if (!card.current?.contains(event.relatedTarget)) setFocused(null); }}
              onClick={() => select(project.id)}><span aria-hidden="true"/></button>
            {previewId === project.id && <div className="sim-project-map__popover" id={cardId} ref={card}
              style={cardPosition(position, size, cardHeight)} role="region" aria-label={`Ringkasan ${project.name}`}
              onPointerEnter={event => { if (event.pointerType !== "touch") showPreview(project.id); }} onPointerLeave={hidePreview}
              onFocus={() => setFocused(project.id)} onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null);
              }}>
              <button type="button" className="sim-project-map__close" onClick={() => dismiss(project.id, true)} aria-label="Tutup ringkasan proyek"><X size={15} aria-hidden="true"/></button>
              {renderInfo(project.id)}
            </div>}
          </Fragment>)}

          {placementReady && <>
            <button className="sim-project-map__placement" type="button" ref={placementButton}
              aria-label="Pilih koordinat tapak. Gunakan tombol panah untuk menggeser penanda, lalu Enter untuk memilih."
              onClick={choosePoint} onKeyDown={moveAim}/>
            <span className="sim-project-map__aim" aria-hidden="true" style={{ left: aimPosition.x, top: aimPosition.y }}/>
            {placementNote && <p className="sim-project-map__status" role="status">{placementNote}</p>}
          </>}

          {!impact && <div className="sim-project-map__legend" role="group" aria-label="Legenda peta">
            <span><i className="sim-project-map__legend-pin" aria-hidden="true"/> Lokasi proyek</span>
            <span><i className="sim-project-map__legend-district" aria-hidden="true"/> Batas kecamatan</span>
            <small className="sim-project-map__source">BIG · Atlas Kendal{!impact && " · Contains modified Copernicus Sentinel data 2024–2025"}</small>
          </div>}
        </div>
        {impact && snapshot && <ImpactMapLegend basis={impactBasis} district={drilled} scope={indicator.scope} evidenceFor={evidenceFor} population={indicator.id === "population2024"}
          unit={"unit" in indicator ? indicator.unit : `Rp miliar ADHK ${snapshot.priceBaseYear}`}
          scale={visibleImpactScale} residual={impact.residual} county={impact.county} unmatchedCount={impact.unmatchedCount}
          versionChanged={Boolean(snapshot.geographyVersion && snapshot.geographyVersion !== geographyVersion)}/>}
      </div>
      {dockedId && selectedProject && <div className="sim-project-map__docked" id={`${cardId}-selected`}
        role="region" aria-label={`Ringkasan ${selectedProject.name}`}>
        <button type="button" className="sim-project-map__close" onClick={() => dismiss(dockedId, true)} aria-label="Tutup ringkasan proyek"><X size={15} aria-hidden="true"/></button>
        {renderInfo(dockedId)}
      </div>}
    </div>
    {districtFeature && districtId && impact && <ImpactMapDistrict name={districtFeature.properties.nama} evidenceFor={evidenceFor} population={indicator.id === "population2024"}
      villages={villageList} metric={impact.districts.get(districtId)} values={impact.villages}
      selectedVillage={selectedVillage?.id} onVillage={selectVillage} onBack={closeDistrict}/>}
  </div>;
}

function impactFill(metric: MapMetric | undefined, scale: ReturnType<typeof impactScale>, patternId: string) {
  const value = impactValue(metric);
  return value === null ? `url(#${patternId})` : impactColor(value, scale);
}

function polygonTitle(name: string, metric?: MapMetric) {
  return `${name} · ${formatImpact(metric)}${impactValue(metric) === null ? "" : ` · ${impactStatus(metric)}`}`;
}
