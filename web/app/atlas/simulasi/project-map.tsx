"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent,
  type MouseEvent, type ReactNode } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import type { MultiPolygon, Polygon } from "geojson";
import { Maximize2, X } from "lucide-react";
import { portExample } from "../../katalog/model";
import { EvidenceValue } from "../../komponen/SourceEvidence";
import { WilayahMap } from "../../kabupaten/map";
import type { RegionResult } from "../../kabupaten/projection";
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

const markerColors = ["#1460a1", "#0b747e", "#386fa4", "#087f83"];
const [west, south, east, north] = countyExtent;
const initialPoint: LonLat = [110.141, -7.008];
const countyBounds: [[number, number], [number, number]] = [[109.913, -7.215], [110.377, -6.719]];
const emptyRows: (Omit<RegionResult, "values"> & { values: Record<"social" | "economy" | "environment" | "spillover", number | null> })[] = [];
const noop = () => undefined;
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const insideExtent = ([longitude, latitude]: LonLat, [left, bottom, right, top] = countyExtent) =>
  longitude >= left && longitude <= right && latitude >= bottom && latitude <= top;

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
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [camera, setCamera] = useState({ zoom: 0, revision: 0 });
  const [districts, setDistricts] = useState<Boundaries>();
  const [loadFailed, setLoadFailed] = useState(false);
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
  const markerButtons = useRef(new Map<string, HTMLButtonElement>());
  const lastPointerLeave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cardId = useId();
  const usageId = useId();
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

  const mapDistricts = useMemo(() => (districts?.features ?? []).map(feature => ({
    id: String(feature.id ?? feature.properties.nama), name: feature.properties.nama,
  })).sort((a, b) => a.name.localeCompare(b.name, "id-ID")), [districts]);
  const visibleProjects = useMemo(() => projects.filter(project => insideExtent([project.longitude, project.latitude])), [projects]);
  const markerColor = useCallback((id: string) => markerColors[Math.max(0, visibleProjects.findIndex(item => item.id === id)) % markerColors.length], [visibleProjects]);
  const dockedId = impact || portFocus ? selectedProject?.id : undefined;
  const activeId = placing ? null : hovered ?? focused ?? selectedId;
  const previewId = activeId !== dockedId ? activeId : null;
  const visibleImpactScale = impactScale((drilled ? villageList.map(village => village.id) : mapDistricts.map(item => item.id)).map(id =>
    impactValue((drilled ? impact?.villages : impact?.districts)?.get(id))));
  const regionColors = useMemo(() => {
    if (!impact) return undefined;
    const colors: Record<string, string> = {};
    if (drilled) for (const village of villageList) colors[village.id] = impactColor(impactValue(impact.villages.get(village.id)), visibleImpactScale);
    else for (const item of mapDistricts) colors[item.id] = impactColor(impactValue(impact.districts.get(item.id)), visibleImpactScale);
    return colors;
  }, [impact, drilled, villageList, mapDistricts, visibleImpactScale]);

  // Kartu ringkasan yang menempel mengubah lebar panggung; kanvas WebGL harus mengikuti agar pusat kamera tetap di tengah.
  useEffect(() => { map?.resize(); }, [map, size.width, size.height]);

  // Kamera: kabupaten, kecamatan terpilih, atau sekitar tapak Pelabuhan. Posisi penanda mengikuti kamera.
  useEffect(() => {
    if (!map) return;
    map.resize(); // lebar panggung sudah berubah pada commit ini; pivot easeTo harus memakai pusat yang baru
    const duration = reducedMotion() ? 0 : 900;
    if (portLongitude !== undefined && portLatitude !== undefined) {
      map.easeTo({ center: [portLongitude, portLatitude], zoom: 13.6, pitch: 55, bearing: -10, duration });
    } else if (districtFeature) {
      const [left, bottom, right, top] = geometryExtent(districtFeature.geometry as Polygon | MultiPolygon);
      map.fitBounds([[left, bottom], [right, top]], { padding: 48, pitch: 50, bearing: -10, duration, maxZoom: 14.5 });
    } else {
      map.fitBounds(countyBounds, { padding: 38, pitch: 44, bearing: -10, duration });
    }
  }, [map, portLongitude, portLatitude, districtFeature]);

  useEffect(() => {
    if (!map) return;
    const place = () => {
      for (const project of visibleProjects) {
        const button = markerButtons.current.get(project.id);
        if (!button) continue;
        const point = map.project([project.longitude, project.latitude]);
        button.style.left = `${point.x}px`;
        button.style.top = `${point.y}px`;
      }
    };
    const settle = () => setCamera(prior => ({ zoom: Number(map.getZoom().toFixed(2)), revision: prior.revision + 1 }));
    place();
    settle();
    map.on("render", place);
    map.on("moveend", settle);
    return () => { map.off("render", place); map.off("moveend", settle); };
  }, [map, visibleProjects]);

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
      const trigger = markerButtons.current.get(id);
      if (trigger) trigger.focus({ preventScroll: true });
      else requestAnimationFrame(() => markerButtons.current.get(id)?.focus({ preventScroll: true }));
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

  // Klik pada poligon peta: kecamatan di tampilan kabupaten, desa di tampilan kecamatan.
  const regionClick = useRef<(id: string) => void>(noop);
  useEffect(() => {
    regionClick.current = id => {
      if (!impact) return;
      if (drilled) { if (villageList.some(village => village.id === id)) selectVillage(id); }
      else chooseDistrict(id);
    };
  });
  const onRegion = useCallback((id: string) => regionClick.current(id), []);

  function placePoint(point: LonLat) {
    if (!insideExtent(point) || pointDistribution(point, boundaries).method !== "point") {
      setPlacementNote("Pilih titik di dalam batas Kabupaten Kendal.");
      return;
    }
    setAim(point);
    setPlacementNote("");
    onPlace(Number(point[1].toFixed(6)), Number(point[0].toFixed(6)));
  }
  const pointRef = useRef(placePoint);
  useEffect(() => { pointRef.current = placePoint; });
  const onMapPoint = useCallback((point: LonLat) => pointRef.current(point), []);

  function choosePoint(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail === 0) placePoint(aim);
  }

  function moveAim(event: KeyboardEvent<HTMLButtonElement>) {
    const directions: Record<string, LonLat> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.01 : 0.002;
    setAim(([longitude, latitude]) => [clamp(longitude + direction[0] * step, west, east),
      clamp(latitude + direction[1] * step, south, north)]);
    setPlacementNote("");
  }

  const project = (point: LonLat): ScreenPoint => {
    const projected = map?.project(point);
    return projected ? { x: projected.x, y: projected.y } : { x: size.width / 2, y: size.height / 2 };
  };
  const aimPosition = project(aim);
  const previewProject = previewId ? visibleProjects.find(item => item.id === previewId) : undefined;
  const regionRows = mapDistricts.map(item => ({ ...item, metric: impact?.districts.get(item.id) }));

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
        <div className="sim-project-map__stage sim-project-map__stage--gl" ref={container} data-map-zoom={camera.zoom || undefined}
          data-map-ready={map ? "true" : undefined}>
          <div className="sim-project-map__canvas">
            <WilayahMap level={drilled ? "desa" : "kecamatan"} rows={emptyRows} dimension="social"
              chosen={selectedVillage?.id ?? districtId ?? ""} onSelect={onRegion} condition atlasBuildings
              regionColors={regionColors} onMap={setMap} onPoint={placementReady ? onMapPoint : undefined}/>
          </div>

          {!placing && <p className="sim-project-map__guide" id={usageId} aria-live="polite">
            {selectedVillage ? <><strong>{selectedVillage.nama} · {districtFeature?.properties.nama}</strong>
              <span>{indicator.label} · <EvidenceValue evidence={evidenceFor(villageMetric,selectedVillage.nama)}>{formatImpact(villageMetric)}</EvidenceValue></span></>
              : portFocus ? "Sekitar Pelabuhan Kendal" : impact ? drilled ? "Pilih desa/kelurahan pada peta atau daftar." : "Pilih kecamatan untuk melihat dampak per desa."
                : "Pilih penanda untuk membuka proyek."}
          </p>}
          {(portFocus || drilled) && <button type="button" className="sim-project-map__county-view" onClick={closeDistrict}>
            <Maximize2 size={15} aria-hidden="true"/>Lihat seluruh kabupaten
          </button>}
          {!districts && <p className="sim-project-map__status" role="status">
            {loadFailed ? "Batas kecamatan belum tersedia." : "Memuat batas kecamatan…"}
          </p>}

          {visibleProjects.map(item => <button key={item.id} type="button" className="sim-project-map__marker" data-project-id={item.id}
            ref={element => { if (element) markerButtons.current.set(item.id, element); else markerButtons.current.delete(item.id); }}
            style={{ "--project-pin": markerColor(item.id) } as CSSProperties}
            aria-label={item.name} aria-pressed={!placing && selectedId === item.id}
            aria-expanded={previewId === item.id || dockedId === item.id}
            aria-controls={previewId === item.id ? cardId : dockedId === item.id ? `${cardId}-selected` : undefined} disabled={placing}
            onPointerEnter={event => { if (event.pointerType !== "touch") showPreview(item.id); }}
            onPointerLeave={hidePreview}
            onFocus={event => {
              if (event.currentTarget.matches(":focus-visible")) {
                clearTimeout(lastPointerLeave.current);
                setHovered(null);
                setFocused(item.id);
              }
            }}
            onBlur={event => { if (!card.current?.contains(event.relatedTarget)) setFocused(null); }}
            onClick={() => select(item.id)}><span aria-hidden="true"/></button>)}
          {previewProject && <div className="sim-project-map__popover" id={cardId} ref={card}
            style={cardPosition(project([previewProject.longitude, previewProject.latitude]), size, cardHeight)} role="region"
            aria-label={`Ringkasan ${previewProject.name}`}
            onPointerEnter={event => { if (event.pointerType !== "touch") showPreview(previewProject.id); }} onPointerLeave={hidePreview}
            onFocus={() => setFocused(previewProject.id)} onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null);
            }}>
            <button type="button" className="sim-project-map__close" onClick={() => dismiss(previewProject.id, true)} aria-label="Tutup ringkasan proyek"><X size={15} aria-hidden="true"/></button>
            {renderInfo(previewProject.id)}
          </div>}

          {placementReady && <>
            <button className="sim-project-map__placement" type="button" ref={placementButton}
              aria-label="Pilih koordinat tapak. Gunakan tombol panah untuk menggeser penanda, lalu Enter untuk memilih. Atau klik titik pada peta."
              onClick={choosePoint} onKeyDown={moveAim}/>
            <span className="sim-project-map__aim" aria-hidden="true" style={{ left: aimPosition.x, top: aimPosition.y }}/>
            {placementNote && <p className="sim-project-map__status" role="status">{placementNote}</p>}
          </>}

          {!impact && <div className="sim-project-map__legend" role="group" aria-label="Legenda peta">
            <span><i className="sim-project-map__legend-pin" aria-hidden="true"/> Lokasi proyek</span>
            <span><i className="sim-project-map__legend-district" aria-hidden="true"/> Batas kecamatan</span>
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
    <details className="sim-project-map__regions">
      <summary>Tabel pengganti peta: nilai per kecamatan</summary>
      <table aria-label="Nilai dampak per kecamatan">
        <thead><tr><th scope="col">Kecamatan</th><th scope="col">{hasImpact ? indicator.label : "Nilai"}</th></tr></thead>
        <tbody>{regionRows.map(row => <tr key={row.id} data-impact-level="kecamatan" data-region-id={row.id}
          data-impact-value={hasImpact ? impactValue(row.metric) ?? "" : undefined}
          data-impact-status={hasImpact ? row.metric?.status ?? "unknown" : undefined}>
          <th scope="row">{hasImpact
            ? <button type="button" aria-pressed={districtId === row.id} onClick={() => chooseDistrict(row.id)}>{row.name}</button> : row.name}</th>
          <td>{hasImpact ? <>{formatImpact(row.metric)}{impactValue(row.metric) !== null && <small> · {impactStatus(row.metric)}</small>}</> : "—"}</td>
        </tr>)}</tbody>
      </table>
    </details>
    {districtFeature && districtId && impact && <ImpactMapDistrict name={districtFeature.properties.nama} evidenceFor={evidenceFor} population={indicator.id === "population2024"}
      villages={villageList} metric={impact.districts.get(districtId)} values={impact.villages}
      selectedVillage={selectedVillage?.id} onVillage={selectVillage} onBack={closeDistrict}/>}
  </div>;
}
