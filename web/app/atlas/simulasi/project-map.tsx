"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent,
  type MouseEvent, type ReactNode } from "react";
import type { MultiPolygon, Polygon } from "geojson";
import { X } from "lucide-react";
import { indexBoundaries, pointDistribution, type Boundaries } from "../../katalog/spatial";
import { countyExtent, type LonLat } from "../../wilayah-data/map-revc-contract";
import "./project-map.css";

type Project = { id: string; name: string; latitude: number; longitude: number };
type ProjectMapProps = {
  projects: Project[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  renderInfo: (id: string) => ReactNode;
  placing: boolean;
  onPlace: (latitude: number, longitude: number) => void;
};
type ScreenPoint = { x: number; y: number };
type Size = { width: number; height: number };
type MapFrame = { size: Size; toScreen: (longitude: number, latitude: number) => ScreenPoint;
  toGeography: (point: ScreenPoint) => LonLat };
type Marker = { project: Project; location: ScreenPoint; position: ScreenPoint; color: string };

const districtColors = ["#e0e6f0", "#d1dbe9", "#dce4ee", "#e9edf4", "#d7deeb"];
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
const insideExtent = ([longitude, latitude]: LonLat) => longitude >= west && longitude <= east && latitude >= south && latitude <= north;

function mapFrame(size: Size, northernEdge: number): MapFrame {
  const latitudeScale = Math.cos(-7 * Math.PI / 180);
  const padding = size.width < 480 ? 22 : 36;
  const scale = Math.min((size.width - padding * 2) / ((east - west) * latitudeScale),
    (size.height - padding * 2 - 26) / (northernEdge - south));
  const center = { x: size.width / 2, y: (size.height - 19) / 2 };
  const longitude = (west + east) / 2;
  const latitude = (south + northernEdge) / 2;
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

function positionMarkers(projects: Project[], frame: MapFrame) {
  const markers: Marker[] = [];
  for (const project of projects) {
    if (!insideExtent([project.longitude, project.latitude])) continue;
    const location = frame.toScreen(project.longitude, project.latitude);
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

export default function ProjectMap({ projects, selectedId, onSelect, renderInfo, placing, onPlace }: ProjectMapProps) {
  const [size, setSize] = useState<Size>({ width: 720, height: 500 });
  const [districts, setDistricts] = useState<Boundaries>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [cardHeight, setCardHeight] = useState(0);
  const [aim, setAim] = useState<LonLat>(initialPoint);
  const [placementNote, setPlacementNote] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const placementButton = useRef<HTMLButtonElement>(null);
  const lastPointerLeave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cardId = useId();
  const usageId = useId();
  const placementReady = placing && Boolean(districts);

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
  const frame = useMemo(() => mapFrame(size, northernEdge), [size, northernEdge]);
  const paths = useMemo(() => districts?.features.map((feature, index) => ({
    id: feature.id ?? feature.properties.nama, name: feature.properties.nama, color: districtColors[index % districtColors.length],
    d: districtPath(feature.geometry, frame.toScreen),
  })), [districts, frame]);
  const boundaries = useMemo(() => districts ? indexBoundaries(districts) : [], [districts]);
  const markers = useMemo(() => positionMarkers(projects, frame), [projects, frame]);
  const activeId = placing ? null : hovered ?? focused ?? selectedId;
  const aimPosition = frame.toScreen(...aim);

  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const measure = () => setCardHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [activeId]);

  function showPreview(id: string) {
    clearTimeout(lastPointerLeave.current);
    setHovered(id);
  }

  function hidePreview() {
    clearTimeout(lastPointerLeave.current);
    lastPointerLeave.current = setTimeout(() => setHovered(null), 200);
  }

  function dismiss(restoreFocus = false) {
    if (restoreFocus && activeId) {
      const buttons = container.current?.querySelectorAll<HTMLButtonElement>(".sim-project-map__marker");
      Array.from(buttons ?? []).find(button => button.dataset.projectId === activeId)?.focus();
    }
    clearTimeout(lastPointerLeave.current);
    setHovered(null);
    setFocused(null);
    onSelect(null);
  }

  function select(id: string) {
    clearTimeout(lastPointerLeave.current);
    setHovered(null);
    setFocused(null);
    onSelect(id === selectedId ? null : id);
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

  return <div className="sim-project-map" ref={container} role="region" aria-label="Peta lokasi proyek Kabupaten Kendal"
    aria-describedby={!placing ? usageId : undefined} onKeyDown={event => {
      if (event.key === "Escape" && activeId) { event.stopPropagation(); dismiss(true); }
    }}>
    <svg className="sim-project-map__geography" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true"
      onClick={() => { if (activeId) dismiss(); }}>
      {paths?.map(path => <path className="sim-project-map__district" key={path.id} d={path.d} fill={path.color} fillRule="evenodd">
        <title>{path.name}</title>
      </path>)}
      {paths && labels.map(label => {
        const [longitude, latitude] = label.coordinates;
        const { x, y } = frame.toScreen(longitude, latitude);
        return <text className={"sim-project-map__geolabel" + ("sea" in label ? " sim-project-map__geolabel--sea" : "")}
          key={label.name} x={x} y={y}>{label.name}</text>;
      })}
      {markers.map(({ project, location, position }) => location.x !== position.x || location.y !== position.y
        ? <line className="sim-project-map__leader" key={project.id} x1={location.x} y1={location.y} x2={position.x} y2={position.y}/> : null)}
    </svg>

    {!placing && <p className="sim-project-map__guide" id={usageId}>Pilih penanda untuk membuka proyek.</p>}
    {!paths && <p className="sim-project-map__status" role="status">
      {loadFailed ? "Batas kecamatan belum tersedia." : "Memuat batas kecamatan…"}
    </p>}

    {markers.map(({ project, position, color }) => <Fragment key={project.id}>
      <button type="button" className="sim-project-map__marker" data-project-id={project.id}
        style={{ left: position.x, top: position.y, "--project-pin": color } as CSSProperties}
        aria-label={project.name} aria-pressed={!placing && selectedId === project.id} aria-expanded={activeId === project.id}
        aria-controls={activeId === project.id ? cardId : undefined} disabled={placing}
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
      {activeId === project.id && <div className="sim-project-map__popover" id={cardId} ref={card}
        style={cardPosition(position, size, cardHeight)} role="region" aria-label={`Ringkasan ${project.name}`}
        onPointerEnter={event => { if (event.pointerType !== "touch") showPreview(project.id); }} onPointerLeave={hidePreview}
        onFocus={() => setFocused(project.id)} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null);
        }}>
        <button type="button" className="sim-project-map__close" onClick={() => dismiss(true)} aria-label="Tutup ringkasan proyek"><X size={15} aria-hidden="true"/></button>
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

    <div className="sim-project-map__legend" role="group" aria-label="Legenda peta">
      <span><i className="sim-project-map__legend-pin" aria-hidden="true"/> Lokasi proyek</span>
      <span><i className="sim-project-map__legend-district" aria-hidden="true"/> Batas kecamatan</span>
      <small className="sim-project-map__source">Badan Informasi Geospasial (BIG), olahan Atlas Kendal</small>
    </div>
  </div>;
}
