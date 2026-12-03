"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FeatureCollection, Polygon } from "geojson";
import { coordinate, geometryExtent, type FeaturePage, type LonLat,
  type SpatialFeature } from "../wilayah-data/map-revc-contract";
import type { compareTravel } from "../wilayah-data/map-revc-routing";
import { WilayahMap, type MapFocus, type MapViewport } from "./map";
import { compareSite, emptySite, nextSite, parseSiteGeometry, siteOverlay, validateSite,
  type BaseSiteFeature, type PatchOperation, type PhaseId, type SiteVersion, type VerticalDatum } from "./site-editor-model";
import "./map-revc.css";

export type SiteComparison = {year: number; phase: PhaseId; variant: "before" | "after"; depthLws?: -7 | -12 | -14};
export type SiteEditorProps = {
  proposalId: string;
  scenarioRef: string;
  initialVersion?: SiteVersion;
  baselineFeatures?: BaseSiteFeature[];
  site?: LonLat;
  focus?: MapFocus;
  comparison?: SiteComparison;
  initialComparison?: SiteComparison;
  onComparisonChange?: (comparison: SiteComparison) => void;
  onVersionChange?: (version: SiteVersion) => void;
  onViewport?: (viewport: MapViewport) => void;
  storage?: "local" | "none";
};
type Intersections = {features: SpatialFeature[]; counts: Record<string, number>; total: number; snapshotId: string};
type Travel = ReturnType<typeof compareTravel> & {snapshotId: string};
const noBase: BaseSiteFeature[] = [];
const initial: SiteComparison = {year: 2026, phase: 1, variant: "after"};
const format = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 1});
const statusLabel = {retained: "Dipertahankan", added: "Usulan baru", modified: "Diubah", moved: "Dipindah", removed: "Dibongkar / dihapus"};
const fromFeature = (feature: SpatialFeature): BaseSiteFeature => ({
  id: feature.id, name: feature.properties.name ?? feature.properties.category,
  geometry: feature.geometry, heightM: feature.properties.heightM, sourceIds: feature.properties.sourceIds,
});

function polygonCamera(polygon: Polygon, key: string): MapFocus {
  const [west, south, east, north] = geometryExtent(polygon);
  const span = Math.max(east - west, north - south, .001);
  return {key, center: [(west + east) / 2, (south + north) / 2],
    zoom: Math.min(15.6, Math.max(9.5, 9 + Math.log2(.22 / span)))};
}

function parsePoint(text: string): LonLat {
  const parts = text.split(",").map(chunk => chunk.trim() ? Number(chunk) : NaN);
  if (!coordinate(parts)) throw new Error("Masukkan koordinat longitude, latitude.");
  return parts;
}

async function requestJson<T>(url: string, signal: AbortSignal, body?: unknown): Promise<T> {
  const response = await fetch(url, {signal, ...(body === undefined ? {} :
    {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)})});
  if (!response.ok) throw new Error(response.status === 503 ? "Indeks lokal belum tersedia." : "Permintaan spasial tidak dapat diproses.");
  return response.json() as Promise<T>;
}

export function SiteEditor({proposalId, scenarioRef, initialVersion, baselineFeatures = noBase, site, focus, comparison,
  initialComparison = initial, onComparisonChange, onVersionChange, onViewport, storage = "local"}: SiteEditorProps) {
  const [version, setVersion] = useState(() => initialVersion ? validateSite(initialVersion) : emptySite(proposalId, scenarioRef));
  const [current, setCurrent] = useState(initialComparison);
  const [latest, setLatest] = useState(version.version);
  const [saved, setSaved] = useState(false);
  const [operation, setOperation] = useState<PatchOperation>("add");
  const [target, setTarget] = useState("");
  const [name, setName] = useState("");
  const [height, setHeight] = useState("");
  const [elevation, setElevation] = useState("");
  const [datum, setDatum] = useState<VerticalDatum>("terrain-relative");
  const [endYear, setEndYear] = useState("");
  const [evidence, setEvidence] = useState("");
  const [uncertainty, setUncertainty] = useState("Konseptual");
  const [drawing, setDrawing] = useState(false);
  const [positions, setPositions] = useState<LonLat[]>([]);
  const [point, setPoint] = useState("");
  const [geojson, setGeojson] = useState("");
  const [draft, setDraft] = useState<Polygon>();
  const [draftFocus, setDraftFocus] = useState<MapFocus | undefined>(focus);
  useEffect(() => {
    const last = initialVersion?.patches.at(-1);
    setDraftFocus(focus ?? (initialVersion && last?.geometry
      ? polygonCamera(last.geometry, initialVersion.proposalId + "@" + initialVersion.version) : undefined));
  }, [focus, initialVersion]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [targets, setTargets] = useState<BaseSiteFeature[]>([]);
  const [affected, setAffected] = useState<Intersections>();
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [travel, setTravel] = useState<{key: string; data: Travel}>();
  const [scanning, setScanning] = useState(false);
  const [routing, setRouting] = useState(false);
  const scan = useRef<AbortController | null>(null);
  const travelLoad = useRef<AbortController | null>(null);
  const storageKey = "kendal.site.v1:" + proposalId + ":" + scenarioRef;
  const view = comparison ?? current;

  useEffect(() => {
    const seed = initialVersion ? validateSite(initialVersion) : emptySite(proposalId, scenarioRef);
    setVersion(seed);
    setLatest(seed.version);
    setSaved(false);
    if (storage !== "local") return;
    try {
      const text = localStorage.getItem(storageKey);
      if (text) {
        const stored = validateSite(JSON.parse(text));
        if (stored.proposalId !== proposalId || stored.scenarioRef !== scenarioRef) throw new Error("ID versi tidak sesuai.");
        if (stored.version >= seed.version) {
          setVersion(stored);
          setLatest(stored.version);
          setSaved(true);
        }
      }
    } catch { setError("Versi lokal tidak dapat dibuka."); }
  }, [initialVersion, proposalId, scenarioRef, storage, storageKey]);

  useEffect(() => () => {scan.current?.abort(); travelLoad.current?.abort();}, []);

  useEffect(() => {
    const accepted = new Set(baselineFeatures.map(feature => feature.id));
    const added = new Set(version.patches.filter(patch => patch.operation === "add").map(patch => patch.featureId));
    const required = [...new Set(version.patches.flatMap(patch =>
      patch.baseFeatureId && !accepted.has(patch.baseFeatureId) && !added.has(patch.baseFeatureId) ? [patch.baseFeatureId] : []))];
    setTargets([]);
    if (!required.length) return;
    const controller = new AbortController();
    void (async () => {
      for (let i = 0; i < required.length && !controller.signal.aborted; i += 6) {
        const found = await Promise.all(required.slice(i, i + 6).map(id => requestJson<FeaturePage>(
          "/wilayah-data/fitur?" + new URLSearchParams({id, limit: "1"}), controller.signal).then(page =>
          page.features.map(fromFeature)).catch(() => [])));
        if (!controller.signal.aborted) setTargets(previous => [...previous, ...found.flat()]);
      }
    })();
    return () => controller.abort();
  }, [baselineFeatures, version]);

  const previousObjects = useMemo(() => {
    const map = new Map([...targets, ...baselineFeatures].map(item => [item.id, item]));
    for (const feature of affected?.features ?? []) if (!map.has(feature.id)) map.set(feature.id, fromFeature(feature));
    return [...map.values()];
  }, [targets, baselineFeatures, affected]);

  const scene = useMemo(() => compareSite(previousObjects, version.patches, view.year, view.phase),
    [previousObjects, version.patches, view.year, view.phase]);
  const closed = useMemo(() => scene.removed.filter(item => item.status === "removed" &&
    /^osm:way\/[1-9]\d*$/.test(item.id) && ["LineString", "MultiLineString"].includes(item.geometry.type))
    .map(item => item.id).sort(), [scene]);
  const travelKey = JSON.stringify([origin, destination, view.year, view.phase, closed]);
  const route = travel?.key === travelKey ? travel.data : undefined;
  const activeRoute = route?.[view.variant];

  const overlay = useMemo<FeatureCollection>(() => {
    const base = siteOverlay(scene, view.variant);
    if (activeRoute?.status === "available" && activeRoute.coordinates.length > 1) base.features.push({
      type: "Feature", geometry: {type: "LineString", coordinates: activeRoute.coordinates},
      properties: {color: "#fff2b2", selected: true},
    });
    if (view.variant === "before") return base;
    if (draft) base.features.push({type: "Feature", geometry: draft, properties: {color: "#ffe089", selected: true}});
    if (drawing && positions.length >= 2) base.features.push({type: "Feature",
      geometry: {type: "LineString", coordinates: positions}, properties: {color: "#ffe089", selected: true}});
    if (drawing) for (const pos of positions) base.features.push({type: "Feature",
      geometry: {type: "Point", coordinates: pos}, properties: {color: "#ffe089"}});
    return base;
  }, [scene, view.variant, draft, drawing, positions, activeRoute]);

  function updateView(update: Partial<SiteComparison>) {
    const next = {...view, ...update};
    if (!comparison) setCurrent(next);
    onComparisonChange?.(next);
  }

  function useDraft(polygon: Polygon) {
    scan.current?.abort();
    setScanning(false);
    setDraft(polygon);
    setAffected(undefined);
    setError("");
    setDrawing(false);
    setPositions([]);
    updateView({variant: "after"});
    setDraftFocus(prior => polygonCamera(polygon,
      "tapak-" + ((Number(String(prior?.key).split("-").pop()) || 0) + 1)));
    setNotice("Poligon tapak siap diperiksa.");
  }

  function setPointFromMap(value: LonLat) {
    setError("");
    setPositions(prior => prior.length >= 499 ? prior : [...prior, value]);
  }

  function finishDraw() {
    try { useDraft(parseSiteGeometry({type: "Polygon", coordinates: [[...positions, positions[0]]]})); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Poligon tidak sah."); }
  }

  function importGeoJSON() {
    try {
      if (geojson.length > 65536) throw new Error("GeoJSON melampaui 64 KiB.");
      useDraft(parseSiteGeometry(JSON.parse(geojson)));
    } catch (cause) {
      setError(cause instanceof SyntaxError ? "Teks GeoJSON tidak sah." : (cause as Error).message);
    }
  }

  async function checkAffected() {
    if (!draft) return;
    scan.current?.abort();
    const controller = new AbortController();
    scan.current = controller;
    setScanning(true);
    setError("");
    try {
      const data = await requestJson<Intersections>("/wilayah-data/tapak", controller.signal, {geometry: draft});
      if (!controller.signal.aborted) setAffected(data);
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally { if (!controller.signal.aborted) setScanning(false); }
  }

  function pickTarget(id: string) {
    const found = scene.after.find(row => row.id === id) ?? previousObjects.find(row => row.id === id);
    if (found) {
      setTarget(id);
      setName(found.name);
      setEvidence(found.sourceIds?.join(", ") ?? "");
      if (operation === "add") setOperation("change");
    }
  }

  function save() {
    setError("");
    try {
      if (version.version < latest) throw new Error("Buka versi terakhir sebelum menambahkan perubahan.");
      const selected = scene.after.find(row => row.id === target) ?? previousObjects.find(row => row.id === target);
      if (operation !== "add" && !selected) throw new Error("Pilih objek sumber yang tersedia pada peta atau daftar.");
      const featureId = operation === "add" ? "proposal:" + crypto.randomUUID() : target;
      const next = nextSite(version, {featureId, baseFeatureId: operation === "add" ? null : target, operation,
        name, phaseId: view.phase, startYear: view.year, endYear: endYear ? Number(endYear) : null,
        geometry: operation === "remove" ? null : draft ?? null,
        heightM: operation === "remove" || height === "" ? null : Number(height),
        elevationM: operation === "remove" || elevation === "" ? null : Number(elevation),
        verticalDatum: datum, sourceIds: evidence.split(",").map(id => id.trim()).filter(Boolean), uncertainty});
      if (storage === "local") {
        const text = localStorage.getItem(storageKey);
        if (text) {
          const stored = validateSite(JSON.parse(text));
          if (stored.version > version.version || stored.version === version.version &&
              JSON.stringify(stored) !== JSON.stringify(version)) {
            throw new Error("Ada versi lokal berbeda. Buka versi terbaru sebelum menyimpan.");
          }
        }
        localStorage.setItem(storageKey, JSON.stringify(next));
        setSaved(true);
      }
      setVersion(next);
      setLatest(next.version);
      setDraft(undefined);
      setTarget("");
      setNotice("Perubahan tersimpan pada versi " + next.version + ".");
      onVersionChange?.(next);
    } catch (cause) {setError((cause as Error).message);}
  }

  function reopen(wanted?: number) {
    setError("");
    try {
      const text = localStorage.getItem(storageKey);
      if (!text) throw new Error("Belum ada versi yang disimpan di browser.");
      const stored = validateSite(JSON.parse(text));
      if (stored.proposalId !== proposalId || stored.scenarioRef !== scenarioRef) throw new Error("ID versi tidak sesuai.");
      const n = wanted ?? stored.version;
      if (!Number.isInteger(n) || n < 1 || n > stored.version) throw new Error("Nomor versi tidak tersedia.");
      const opened: SiteVersion = {...stored, version: n, parentVersion: n === 1 ? null : n - 1,
        patches: stored.patches.slice(0, n - 1)};
      setLatest(stored.version);
      setVersion(opened);
      setSaved(true);
      setDraft(undefined);
      setAffected(undefined);
      setNotice("Versi " + n + " dibuka.");
      onVersionChange?.(opened);
    } catch (cause) {setError((cause as Error).message);}
  }

  async function travelTime() {
    travelLoad.current?.abort();
    const controller = new AbortController();
    travelLoad.current = controller;
    setRouting(true);
    setError("");
    try {
      const data = await requestJson<Travel>("/wilayah-data/akses", controller.signal,
        {origin: parsePoint(origin), destination: parsePoint(destination), closedWays: closed});
      if (!controller.signal.aborted) setTravel({key: travelKey, data});
    } catch (cause) { if (!controller.signal.aborted) setError((cause as Error).message); }
    finally { if (!controller.signal.aborted) setRouting(false); }
  }

  return <section className="revc-site" aria-label="Editor tapak">
    <div className="revc-site-switch" aria-label="Kondisi sebelum dan sesudah">
      <button type="button" aria-pressed={view.variant === "before"} onClick={() => {setDrawing(false); updateView({variant: "before"});}}>Sebelum</button>
      <button type="button" aria-pressed={view.variant === "after"} onClick={() => updateView({variant: "after"})}>Sesudah</button>
      <label>Tahun <input type="number" min="1900" max="2200" value={view.year}
        onChange={event => {const year = Number(event.target.value); if (year) updateView({year});}}/></label>
      <label>Fase <select value={view.phase} onChange={event => updateView({phase: Number(event.target.value) as PhaseId})}>
        <option value="1">Tahap 1</option><option value="2">Tahap 2</option><option value="3">Tahap 3</option>
      </select></label>
      {view.depthLws !== undefined && <span>Kedalaman rencana {view.depthLws} m LWS</span>}
      <span>Versi {version.version} · {scenarioRef}</span>
    </div>
    <WilayahMap condition level="kecamatan" rows={[]} chosen="" dimension="social" site={site} onSelect={() => {}}
      onObjectSelect={pickTarget} onPoint={drawing && view.variant === "after" ? setPointFromMap : undefined}
      onViewport={onViewport} overlay={overlay} focus={draftFocus}/>
    <div className="revc-site-results" role="region" aria-label="Status objek menurut fase">
      {view.variant === "after" && scene.removed.map(item => <p key={"old-" + item.id}>
        {item.name} · {item.status === "moved" ? "Posisi sebelum dipindah" : statusLabel.removed}
      </p>)}
      {(view.variant === "before" ? scene.before : scene.after).filter(item =>
        item.status !== "retained" || version.patches.some(patch => patch.featureId === item.id)).slice(0, 30).map(item => <p key={item.id}>
        {item.name} · {statusLabel[item.status]}{item.patch && " · Tahap " + item.patch.phaseId}
        {item.patch?.elevationM !== null && item.patch?.elevationM !== undefined && <small>
          {" · Elevasi "}{format.format(item.patch.elevationM)} m ({item.patch.verticalDatum})
        </small>}
      </p>)}
    </div>
    <form onSubmit={event => {event.preventDefault(); save();}}>
      <div className="revc-site-fields">
        <label>Aksi <select value={operation} onChange={event => setOperation(event.target.value as PatchOperation)}>
          <option value="add">Tambah</option><option value="change">Ubah atau pindah</option><option value="remove">Hapus</option>
        </select></label>
        {operation !== "add" && <label>Objek sumber <select value={target} onChange={event => pickTarget(event.target.value)}>
          <option value="">Pilih objek</option>
          {scene.after.map(item => <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}
        </select></label>}
        <label>Nama objek <input required value={name} maxLength={160} onChange={event => setName(event.target.value)}/></label>
        <label>Tahun akhir <input type="number" min={view.year} max="2200" value={endYear} onChange={event => setEndYear(event.target.value)}/></label>
        {operation !== "remove" && <>
          <label>Tinggi objek (m) <input type="number" min="0" max="1000" step="any" value={height}
            onChange={event => setHeight(event.target.value)}/></label>
          <label>Datum vertikal <select value={datum} onChange={event => {setDatum(event.target.value as VerticalDatum); setElevation("");}}>
            <option value="terrain-relative">Relatif terhadap medan</option><option value="WGS84-ellipsoid">Elipsoid WGS84</option>
            <option value="LWS">LWS · label kedalaman</option><option value="unverified">Belum diverifikasi</option>
          </select></label>
          {(datum === "terrain-relative" || datum === "WGS84-ellipsoid") &&
            <label>Elevasi (m) <input type="number" step="any" min="-12000" max="10000" value={elevation}
              onChange={event => setElevation(event.target.value)}/></label>}
        </>}
        <label>ID sumber <input maxLength={450} value={evidence} placeholder="Pisahkan dengan koma" onChange={event => setEvidence(event.target.value)}/></label>
        <label>Status kepastian <input required maxLength={300} value={uncertainty} onChange={event => setUncertainty(event.target.value)}/></label>
      </div>
      <fieldset>
        <legend>Poligon kerja</legend>
        <div className="revc-site-actions">
          <button type="button" aria-pressed={drawing} onClick={() => {updateView({variant: "after"}); setDrawing(!drawing);}}>
            {drawing ? "Jeda gambar" : "Gambar poligon"}</button>
          <button type="button" disabled={positions.length < 3} onClick={finishDraw}>Tutup poligon</button>
          <button type="button" disabled={!positions.length} onClick={() => setPositions(prior => prior.slice(0, -1))}>Batalkan titik terakhir</button>
        </div>
        {drawing && <div className="revc-travel-fields">
          <label>Titik longitude, latitude <input value={point} onChange={event => setPoint(event.target.value)}/></label>
          <button type="button" onClick={() => {
            try { setPointFromMap(parsePoint(point)); setPoint(""); }
            catch (cause) {setError((cause as Error).message);}
          }}>Tambah titik</button><span>{positions.length} titik</span>
        </div>}
        <label>GeoJSON tapak <textarea value={geojson} onChange={event => setGeojson(event.target.value)}/></label>
        <label>Berkas GeoJSON <input type="file" accept=".geojson,.json,application/geo+json,application/json"
          onChange={async event => {
            const file = event.target.files?.[0];
            if (!file) return;
            try {
              if (file.size > 65536) throw new Error("GeoJSON melampaui 64 KiB.");
              const text = await file.text();
              useDraft(parseSiteGeometry(JSON.parse(text)));
              setGeojson(text);
            } catch (cause) {setError((cause as Error).message);}
          }}/></label>
        <div className="revc-site-actions">
          <button type="button" onClick={importGeoJSON}>Impor GeoJSON</button>
          <button type="button" disabled={!draft || scanning} onClick={checkAffected}>Periksa objek beririsan</button>
        </div>
      </fieldset>
      {scanning && <p role="status">Memeriksa objek beririsan…</p>}
      {affected && <div className="revc-site-results" role="region" aria-label="Objek beririsan">
        <p>{affected.total} objek beririsan secara geometris · skrining berdasarkan fitur terpetakan</p>
        {Object.entries(affected.counts).map(([kind, count]) => <small key={kind}>{kind} {count} · </small>)}
        {affected.total > affected.features.length && <p>Menampilkan {affected.features.length} objek pertama.</p>}
        <ul className="revc-list" aria-label="Pilih objek beririsan">{affected.features.map(item => <li key={item.id}>
          <button type="button" onClick={() => pickTarget(item.id)}>{item.properties.name ?? item.properties.category} · {item.id}</button>
        </li>)}</ul>
      </div>}
      <div className="revc-site-actions">
        <button type="submit">Simpan versi perubahan</button>
        {storage === "local" && <button type="button" onClick={() => reopen()}>Buka versi tersimpan</button>}
        {storage === "local" && saved && <label>Riwayat versi <select value={version.version} onChange={event => reopen(Number(event.target.value))}>
          {Array.from({length: latest}, (_, i) => i + 1).map(n => <option key={n} value={n}>Versi {n}</option>)}
        </select></label>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
    <div className="revc-site-results">
      <details>
        <summary>Bandingkan akses perjalanan</summary>
        <div className="revc-travel-fields">
          <label>Asal longitude, latitude <input value={origin} onChange={event => setOrigin(event.target.value)}/></label>
          <label>Tujuan longitude, latitude <input value={destination} onChange={event => setDestination(event.target.value)}/></label>
        </div>
        <button type="button" disabled={routing} onClick={travelTime}>Bandingkan rute</button>
        <p>Mobil · jaringan OSM · waktu tempuh perkiraan menurut tag kecepatan atau kelas jalan. Titik masuk dijepit ke simpul jalan dalam 300 m.</p>
        {route && <div aria-label="Hasil perjalanan" role="status">
          {(["before", "after"] as const).map(variant => <p key={variant}>
            {variant === "before" ? "Sebelum" : "Sesudah"} · {route[variant].status === "available" ?
              (format.format(route[variant].distanceM / 1000) + " km · " + format.format(route[variant].minutes) + " menit") :
              route[variant].reason}
          </p>)}
          <p>Delta · {route.deltaMinutes === null ? "Belum tersedia" : format.format(route.deltaMinutes) + " menit"}</p>
          <p>Ruas ditutup {route.effectiveClosures.length} · ID di luar graf {route.unrecognizedClosures.length}</p>
        </div>}
      </details>
    </div>
  </section>;
}

export default SiteEditor;
