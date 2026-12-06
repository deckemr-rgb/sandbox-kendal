"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDownToLine, Box, LocateFixed, Save, ScanLine } from "lucide-react";
import type { FeatureCollection } from "geojson";
import { WilayahMap, type MapFocus } from "../kabupaten/map";
import { validatePatch } from "../kabupaten/site-editor-model";
import { MacroPanel } from "../komponen/MacroPanel";
import type { IndirectLayer } from "../komponen/IndirectImpact";
import { geographyVersion, type LonLat, type MapSnapshot, type SpatialFeature } from "../wilayah-data/map-revc-contract";
import { projectTypes, templateAt, templateHashes, templatesFor, type BuildingTemplate, type Dimensions, type ProjectType } from "./catalogue";
import { readRevisions, saveRevision, type DraftRevision, type SpatialReview } from "./drafts";
import { makePlacement, placementGeometry, portExample, type BuildingPlacement } from "./model";
import { StockPreview } from "./preview";
import { allocationAt, footprintDistribution, indexBoundaries, type Boundaries } from "./spatial";
import "./katalog.css";

type Edit = {longitude: string; latitude: string; rotation: string; phase: string; year: string} & Record<keyof Dimensions, string>;
type BoundaryDetail = DraftRevision["boundaryDetail"];
type BoundaryData = {features: ReturnType<typeof indexBoundaries>; detail: BoundaryDetail};
type SiteResult = {snapshotId: string; counts: Record<string, number>; features: SpatialFeature[]; nextOffset: number | null};
const firstTemplate = templatesFor("pelabuhan")[0];
const emptyOverlay: FeatureCollection = {type: "FeatureCollection", features: []};
const format = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 2});
const reviewUnavailable: SpatialReview = {status: "unavailable", snapshotId: null, counts: {}};
const countLayers = {building: "Bangunan", road: "Jalan", water: "Perairan dan drainase"};
const dimensionLabels = {length: "Panjang", width: "Lebar", height: "Tinggi"} as const;

function initialFocus(center: LonLat, key = "awal"): MapFocus {return {key, center, zoom: 17.8, pitch: 54};}
function editDimensions(values: Dimensions) {
  return {length: String(values.length), width: String(values.width), height: String(values.height)};
}
function readNumber(value: string) {return value.trim() ? Number(value) : NaN;}
function revisionKey(revision: DraftRevision) {return `${revision.draftId}@${revision.version}`;}
function initialEdit(): Edit {
  return {longitude: String(portExample.coordinate[0]), latitude: String(portExample.coordinate[1]),
    rotation: String(portExample.rotationDeg), phase: "1", year: String(portExample.startYear), ...editDimensions(firstTemplate.defaults)};
}
function editFromPlacement(value: BuildingPlacement): Edit {
  return {longitude: String(value.coordinate[0]), latitude: String(value.coordinate[1]),
    rotation: String(value.rotationDeg), phase: String(value.phase), year: String(value.startYear), ...editDimensions(value.dimensions)};
}
function numericPlacement(template: BuildingTemplate, input: Edit) {
  try {
    const placement = makePlacement(template, [readNumber(input.longitude), readNumber(input.latitude)],
      {length: readNumber(input.length), width: readNumber(input.width), height: readNumber(input.height)},
      readNumber(input.rotation), readNumber(input.phase), readNumber(input.year));
    return {placement, geometry: placementGeometry(placement), error: ""};
  } catch (cause) {
    return {placement: null, geometry: null, error: cause instanceof Error ? cause.message : "Periksa input penempatan."};
  }
}

function NumberInput({label, value, onChange, min, max, step = "any", children}: {
  label: string; value: string; onChange: (value: string) => void; min?: number; max?: number;
  step?: number | "any"; children?: ReactNode;
}) {
  return <label>{label}<input aria-label={label} type="number" value={value} onChange={event => onChange(event.target.value)}
    min={min} max={max} step={step} />{children}</label>;
}

export function BuildingEditor({ simulator = false, mapActive = true }: { simulator?: boolean; mapActive?: boolean }) {
  const [template, setTemplate] = useState(firstTemplate);
  const [name, setName] = useState(portExample.name);
  const [edit, setEdit] = useState(initialEdit);
  const [showBuilding, setShowBuilding] = useState(true);
  const [imagery, setImagery] = useState(simulator);
  const [focus, setFocus] = useState<MapFocus>(() => initialFocus(portExample.coordinate));
  const [manualFocus, setManualFocus] = useState(false);
  const [boundaries, setBoundaries] = useState<BoundaryData>();
  const [snapshot, setSnapshot] = useState<MapSnapshot>();
  const [review, setReview] = useState<{key: string; value: SpatialReview}>();
  const [drafts, setDrafts] = useState<DraftRevision[]>([]);
  const [opened, setOpened] = useState<DraftRevision>();
  const [wanted, setWanted] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [draftError, setDraftError] = useState("");
  const [previewTarget, setPreviewTarget] = useState<HTMLDivElement | null>(null);
  const [indirectLayer, setIndirectLayer] = useState<IndirectLayer>();

  const {placement, geometry, error} = useMemo(() => numericPlacement(template, edit), [template, edit]);
  const allocation = useMemo(() => placement && boundaries?.features.length ? allocationAt(placement, boundaries.features) : null,
    [placement, boundaries]);
  const reviewKey = geometry ? JSON.stringify(geometry.footprint) : "";
  const currentReview = review?.key === reviewKey ? review.value : undefined;
  const outOfBounds = Boolean(allocation && !allocation.regions.length);
  const validPlacement = placement && (!outOfBounds || template.type === "pelabuhan");
  const openedMatches = opened && opened.name === name.trim() && placement &&
    JSON.stringify(opened.placement) === JSON.stringify(placement);
  const scenarioAllocation = openedMatches ? opened.allocation : allocation;
  const distribution = useMemo(() => footprintDistribution(scenarioAllocation), [scenarioAllocation]);
  const highlightedIds = useMemo(() => distribution.villages.map(row => row.id), [distribution]);
  const scenarioGeography = openedMatches ? opened.geographyVersion ?? undefined : boundaries?.features.length ? geographyVersion : undefined;
  const activeDraft = draftError || notice;

  useEffect(() => {
    if (!manualFocus || !placement) return;
    const timer = window.setTimeout(() => {
      setFocus(initialFocus(placement.coordinate, String(Date.now())));
      setManualFocus(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [manualFocus, placement]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/wilayah-data/desa.geojson", {signal: controller.signal}).then(async response => {
      if (!response.ok) throw new Error("Batas administrasi tidak tersedia.");
      const boundary = await response.json() as Boundaries;
      if (!controller.signal.aborted) setBoundaries({features: indexBoundaries(boundary),
        detail: response.headers.has("X-Kendal-Boundaries") ? "simplified" : "atlas"});
    }).catch(() => {if (!controller.signal.aborted) setBoundaries({features: [], detail: "unavailable"});});
    void fetch("/wilayah-data/snapshot", {signal: controller.signal}).then(async response => {
      if (!response.ok) return;
      const value = await response.json() as MapSnapshot;
      if (!controller.signal.aborted) setSnapshot(value);
    }).catch(() => {});
    void readRevisions().then(rows => {if (!controller.signal.aborted) setDrafts(rows);})
      .catch(() => {if (!controller.signal.aborted) setDraftError("Penyimpanan draf di peramban tidak dapat dibuka.");});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!reviewKey) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch("/wilayah-data/tapak", {method: "POST", headers: {"Content-Type": "application/json"},
        body: `{"geometry":${reviewKey}}`, signal: controller.signal}).then(async response => {
        if (!response.ok) throw new Error("Indeks tidak tersedia.");
        const result = await response.json() as SiteResult;
        const usable = (layer: string) => snapshot?.layers.some(row => row.id === layer && row.status === "available");
        const mappedWater = result.features.filter(feature => feature.properties.layer === "land-cover" && feature.properties.category === "80").length;
        const water = usable("land-cover") && result.nextOffset === null ? mappedWater : null;
        if (!controller.signal.aborted) setReview({key: reviewKey, value: {status: "available", snapshotId: result.snapshotId, counts: {
          building: usable("building") ? result.counts.building ?? 0 : null,
          road: usable("road") ? result.counts.road ?? 0 : null,
          water: usable("drainage") && water !== null ? (result.counts.drainage ?? 0) + water : null,
        }}});
      }).catch(() => {if (!controller.signal.aborted) setReview({key: reviewKey, value: reviewUnavailable});});
    }, 240);
    return () => {window.clearTimeout(timer); controller.abort();};
  }, [reviewKey, snapshot]);

  function field(key: keyof Edit, value: string) {
    setEdit(previous => ({...previous, [key]: value}));
    if (key === "longitude" || key === "latitude") setManualFocus(true);
  }
  function chooseTemplate(value: BuildingTemplate) {
    setTemplate(value);
    setEdit(previous => ({...previous, ...editDimensions(value.defaults)}));
    setShowBuilding(true);
  }
  function chooseType(type: ProjectType) {
    chooseTemplate(templatesFor(type)[0]);
    setOpened(undefined);
    setWanted("");
    setName("");
    setNotice("");
    setDraftError("");
  }
  function usePortExample() {
    chooseType("pelabuhan");
    setName(portExample.name);
    setEdit(initialEdit());
    setFocus(initialFocus(portExample.coordinate, String(Date.now())));
  }
  function moveSite([longitude, latitude]: LonLat) {
    setManualFocus(false);
    setEdit(previous => ({...previous, longitude: longitude.toFixed(7), latitude: latitude.toFixed(7)}));
  }
  const draftList = [...drafts].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  function reopen(revision?: DraftRevision) {
    const selected = revision ?? draftList.find(row => revisionKey(row) === wanted) ?? draftList[0];
    if (!selected) return;
    const stock = templateAt(selected.placement.templateId, selected.placement.templateVersion);
    if (!stock || !selected.placement || stock.assetHash !== selected.placement.assetHash || selected.templateHash !== templateHashes[stock.shapeId]) {
      setDraftError("Versi stok yang dipatok draf tidak dapat dimuat.");
      return;
    }
    setOpened(selected);
    setWanted(revisionKey(selected));
    setTemplate(stock);
    setName(selected.name);
    setEdit(editFromPlacement(selected.placement));
    setShowBuilding(true);
    setManualFocus(false);
    setFocus(initialFocus(selected.placement.coordinate, `${revisionKey(selected)}-${Date.now()}`));
    setDraftError("");
    setNotice(`Versi ${selected.version} dibuka.`);
  }
  async function save() {
    if (!placement || !geometry || !validPlacement || saving) return;
    if (!name.trim()) {setDraftError("Isi nama usulan sebelum menyimpan."); return;}
    setSaving(true);
    setDraftError("");
    setNotice("");
    try {
      const draftId = opened?.draftId ?? crypto.randomUUID();
      const patch = validatePatch({featureId: `catalogue:${draftId}`, operation: "add", baseFeatureId: null,
        name: name.trim(), phaseId: placement.phase, startYear: placement.startYear, endYear: null,
        geometry: geometry.footprint, heightM: placement.dimensions.height, verticalDatum: placement.datum, elevationM: 0,
        sourceIds: [`stok:${template.id}`], uncertainty: "Stok konseptual dengan ukuran dan posisi usulan."});
      const saved = await saveRevision({
        draftId, name: name.trim(), placement, patch,
        templateHash: templateHashes[template.shapeId], geographyVersion: boundaries?.features.length ? geographyVersion : null,
        review: currentReview ?? reviewUnavailable, allocation, footprint: geometry.footprint,
        boundaryDetail: boundaries?.detail ?? "unavailable",
      }, opened?.version ?? null);
      setOpened(saved);
      setWanted(revisionKey(saved));
      setDrafts(previous => [...previous, saved]);
      setNotice(`Versi ${saved.version} tersimpan.`);
    } catch (reason) {
      setDraftError(reason instanceof Error ? reason.message : "Draf tidak dapat disimpan di peramban ini.");
      void readRevisions().then(setDrafts).catch(() => {});
    } finally {setSaving(false);}
  }
  function download() {
    if (!opened) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify({schema: 1, ...opened}, null, 2)], {type: "application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = `tapak-${opened.draftId}-v${opened.version}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  return <div className="katalog-editor">
    <header className="katalog-hero">
      <div>{simulator ? <h2>Penempatan model 3D</h2> : <h1>Katalog bangunan 3D</h1>}
        <p>Tempatkan model dengan dimensi 1:1 dalam meter pada peta Kendal, lalu uji asumsi proyek.</p></div>
      <button type="button" className="katalog-example" onClick={usePortExample}><Box size={19} aria-hidden="true" />
        <span><small>Contoh aktif</small><strong>Pelabuhan Kendal</strong></span>
      </button>
    </header>
    <div className="katalog-grid">
      <section className="kd-card katalog-stock" aria-label="Model bangunan">
        <div className="katalog-section-head"><Box size={19} aria-hidden="true" /><h2>Model bangunan</h2></div>
        <label>Jenis proyek<select value={template.type} onChange={event => chooseType(event.target.value as ProjectType)}>
          {Object.entries(projectTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Model bangunan<select value={template.shapeId} onChange={event => {
          const stock = templatesFor(template.type).find(item => item.shapeId === event.target.value);
          if (stock) chooseTemplate(stock);
        }}>
          {[...templatesFor(template.type), ...(!templatesFor(template.type).some(item => item.shapeId === template.shapeId) ? [template] : [])]
            .map(item => <option key={item.shapeId} value={item.shapeId}>{item.title}</option>)}
        </select></label>
        <div className="katalog-preview">
          <StockPreview template={template} dimensions={placement?.dimensions ?? template.defaults} />
          <strong>{template.title}</strong><p>{template.purpose}</p>
          <span>Stok konseptual · versi {template.version}</span>
        </div>
        <fieldset>
          <legend>Ukuran model</legend>
          <div className="katalog-fields katalog-dimensions">
            {(Object.entries(dimensionLabels) as [keyof Dimensions, string][]).map(([key, label]) =>
              <NumberInput key={key} label={`${label} (m)`} value={edit[key]} onChange={value => field(key, value)}
                min={template.bounds[key][0]} max={template.bounds[key][1]}>
                <small>{format.format(template.bounds[key][0])}–{format.format(template.bounds[key][1])} m</small>
              </NumberInput>)}
          </div>
        </fieldset>
        <details id="bukti"><summary>Sumber dan versi model</summary>
          <p>{template.shapeId} · Geometri parametrik orisinal untuk penggunaan lokal. Izin publikasi belum ditetapkan. Ukuran adalah asumsi yang dapat diubah.</p>
          <p>Acuan fungsi <a href={template.source.url}>{template.source.title}</a></p>
          <p><a href={`/katalog/stok?id=${encodeURIComponent(template.id)}&versi=${template.version}`}>Buka spesifikasi dan hash model</a></p>
        </details>
      </section>
      <section className="kd-card katalog-map" aria-label="Penempatan di peta">
        <div className="katalog-map-head">
          <div><div className="katalog-section-head"><LocateFixed size={19} aria-hidden="true" /><h2>Peta tapak Kendal</h2></div>
            <p>Klik peta, geser titik kuning, atau isi koordinat.</p></div>
          <div className="katalog-map-actions">
            <button type="button" aria-pressed={!showBuilding} onClick={() => setShowBuilding(false)}>Kondisi awal</button>
            <button type="button" aria-pressed={showBuilding} onClick={() => setShowBuilding(true)}>Dengan usulan</button>
          </div>
        </div>
        {mapActive && <WilayahMap level={indirectLayer?.level ?? "desa"} rows={[]} dimension="social" chosen={allocation?.anchor?.id ?? ""} condition imagery={imagery}
          regionLayer={indirectLayer}
          atlasBuildings maxZoom={21} onSelect={() => {}} onPoint={moveSite} onSiteDrag={moveSite} highlightedIds={simulator && showBuilding ? highlightedIds : undefined}
          overlay={showBuilding && geometry ? geometry.overlay : emptyOverlay} site={placement?.coordinate} focus={focus} />}
        <div className="katalog-map-footer"><label><input type="checkbox" checked={imagery} onChange={event => setImagery(event.target.checked)} /> Citra Atlas</label>
          {indirectLayer && <button type="button" onClick={() => setFocus({key: Date.now(), center: [110.141, -6.974], zoom: 10.1, pitch: 35})}>Lihat sebaran kabupaten</button>}
          <span>Skala horizontal dan vertikal dalam meter</span></div>
        <div className="katalog-fields katalog-coordinates">
          <NumberInput label="Bujur (longitude)" value={edit.longitude} onChange={value => field("longitude", value)} />
          <NumberInput label="Lintang (latitude)" value={edit.latitude} onChange={value => field("latitude", value)} />
          <NumberInput label="Rotasi (°)" value={edit.rotation} onChange={value => field("rotation", value)} min={0} max={360} />
          <button type="button" disabled={!placement} onClick={() => placement && setFocus(initialFocus(placement.coordinate, String(Date.now())))}>
            <ScanLine size={16} aria-hidden="true" /> Lihat tapak
          </button>
        </div>
        <p className="katalog-muted">Rotasi 0° mengarahkan sisi panjang ke timur. Sudut bertambah searah jarum jam.</p>
        {error && <p className="katalog-error" role="status">{error}</p>}
        {outOfBounds && <p className="katalog-error" role="status">{template.type === "pelabuhan" ?
          "Tapak berada di luar poligon administrasi darat. Alokasi desa belum tersedia untuk tapak ini." :
          "Tapak berada di luar batas desa dan kelurahan Kabupaten Kendal."}</p>}
        {simulator && <>{!indirectLayer && showBuilding && highlightedIds.length > 0 && <p className="katalog-muted">Poligon kuning menunjukkan desa yang menerima bobot tapak.</p>}
          <a href="#simulasi-makro">Ubah asumsi ekonomi proyek</a><div ref={setPreviewTarget}/></>}
      </section>
    </div>
    <div className="katalog-grid katalog-lower">
      <section className="kd-card katalog-site" aria-label="Pemeriksaan tapak">
        <h2>Pemeriksaan tapak</h2>
        <div className="katalog-area"><strong>{geometry ? `${format.format(geometry.areaM2)} m²` : "—"}</strong>
          <span>Luas tapak · {allocation?.anchor?.name ?? (allocation ? "desa belum teralokasi" : "batas desa belum terbaca")}</span></div>
        {allocation && <ul className="katalog-allocation" aria-label="Irisan desa">
          {allocation.regions.map(region => <li key={region.id}>
            <span>{region.name} <small>{region.id}</small></span><strong>{format.format(region.areaM2)} m² · {format.format(region.share * 100)}%</strong>
          </li>)}
          {allocation.unallocatedM2 > .05 && <li><span>Luas belum teralokasi</span><strong>{format.format(allocation.unallocatedM2)} m²</strong></li>}
          {allocation.areaOverlapM2 > .05 && <li><span>Tumpang tindih pada batas sumber</span><strong>{format.format(allocation.areaOverlapM2)} m²</strong></li>}
        </ul>}
        <dl className="katalog-checks">
          {Object.entries(countLayers).map(([layer, title]) => <div key={layer}><dt>{title}</dt>
            <dd>{currentReview?.counts[layer] != null ? `${currentReview.counts[layer]} irisan terpetakan` :
              currentReview ? "Data belum cukup" : geometry ? "Memeriksa…" : "Menunggu tapak"}</dd></div>)}
          <div><dt>Lereng dan zonasi</dt><dd>Belum diperiksa</dd></div>
        </dl>
        <p className="katalog-muted">{boundaries?.detail === "simplified" ? "Irisan memakai batas BIG tersederhana." :
          boundaries?.detail === "atlas" ? "Irisan memakai batas BIG dari Atlas Kendal." : "Batas BIG belum tersedia."} Pemeriksaan memakai cakupan data terpetakan.</p>
        {currentReview?.snapshotId && <details><summary>Snapshot pemeriksaan</summary><p>{currentReview.snapshotId}</p></details>}
      </section>
      <section className="kd-card katalog-draft" aria-label="Draf dan riwayat">
        <h2>Draf dan riwayat</h2>
        <div className="katalog-fields katalog-draft-fields">
          <label>Nama usulan<input maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="Nama usulan Anda" /></label>
          <label>Fase<select value={edit.phase} onChange={event => field("phase", event.target.value)}>
            <option value="1">Fase 1</option><option value="2">Fase 2</option><option value="3">Fase 3</option>
          </select></label>
          <NumberInput label="Tahun mulai" value={edit.year} onChange={value => field("year", value)} min={2026} max={2100} step={1} />
        </div>
        <div className="katalog-draft-actions">
          <button type="button" className="katalog-primary" disabled={!validPlacement || saving} onClick={() => void save()}>
            <Save size={16} aria-hidden="true" />{saving ? "Menyimpan…" : "Simpan versi"}</button>
          {opened && <button type="button" onClick={download}><ArrowDownToLine size={16} aria-hidden="true" /> Ekspor versi {opened.version}</button>}
        </div>
        {activeDraft && <p className={draftError ? "katalog-error" : "katalog-draft-status"} role="status">{activeDraft}</p>}
        {draftList.length > 0 && <div className="katalog-draft-actions katalog-history">
          <label>Versi tersimpan<select value={wanted} onChange={event => setWanted(event.target.value)}>
            <option value="">Versi terbaru</option>
            {draftList.map(row => <option key={revisionKey(row)} value={revisionKey(row)}>{row.name} · Versi {row.version}</option>)}
          </select></label>
          <button type="button" onClick={() => reopen()}>Buka versi tersimpan</button>
        </div>}
        <p className="katalog-muted">Draf tersimpan di peramban ini. Ekspor versi untuk menyimpan salinannya.</p>
      </section>
    </div>
    <MacroPanel projectType={template.type} projectName={name.trim() || undefined} placementRequired scenarioKind={simulator ? "project" : undefined}
      distribution={simulator ? distribution : undefined} previewTarget={previewTarget} previewActive={simulator && mapActive} onIndirectLayer={setIndirectLayer}
      placement={validPlacement && placement && geometry ? {longitude: placement.coordinate[0], latitude: placement.coordinate[1], areaM2: geometry.areaM2,
        villageName: scenarioAllocation?.anchor?.name, villageId: scenarioAllocation?.anchor?.id,
        templateId: template.id, templateVersion: template.version,
        templateHash: templateHashes[template.shapeId], assetHash: template.assetHash,
        placementId: opened?.draftId, proposalRef: openedMatches && opened ? revisionKey(opened) : undefined,
        phase: placement.phase, startYear: placement.startYear, lengthM: placement.dimensions.length, widthM: placement.dimensions.width,
        heightM: placement.dimensions.height, rotationDeg: placement.rotationDeg, geographyVersion: scenarioGeography} : undefined} />
  </div>;
}
