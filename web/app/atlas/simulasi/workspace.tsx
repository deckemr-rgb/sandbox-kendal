"use client";

import { useEffect, useMemo, useState } from "react";
import { Building2, FileSliders, LocateFixed } from "lucide-react";
import { projectTypes, templateHashes, templatesFor, type BuildingTemplate, type Dimensions, type ProjectType } from "../../katalog/catalogue";
import { BuildingEditor } from "../../katalog/editor";
import { makePlacement, placementGeometry } from "../../katalog/model";
import { allocationAt, footprintDistribution, indexBoundaries, pointDistribution, type Boundaries } from "../../katalog/spatial";
import { WilayahMap, type MapFocus } from "../../kabupaten/map";
import { MacroPanel, type MacroPlacement } from "../../komponen/MacroPanel";
import type { IndirectLayer } from "../../komponen/IndirectImpact";
import { coordinate, countyExtent, type LonLat, type MapSnapshot } from "../../wilayah-data/map-revc-contract";

const policyStock = (Object.keys(projectTypes) as ProjectType[]).flatMap(templatesFor);
const dimensionLabels = { length: "Panjang", width: "Lebar", height: "Tinggi" } as const;
const dimensionKeys = Object.keys(dimensionLabels) as (keyof Dimensions)[];
const areaFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const emptyModel = { length: "", width: "", height: "", rotation: "0", phase: "1", year: "2026" };
const numeric = (value: string) => value === "" ? NaN : Number(value);

function policyCoordinate(longitude: string, latitude: string): LonLat | undefined {
  if (longitude === "" || latitude === "") return undefined;
  const point = [Number(longitude), Number(latitude)];
  const [west, south, east, north] = countyExtent;
  return coordinate(point) && point[0] >= west && point[0] <= east && point[1] >= south && point[1] <= north ? point : undefined;
}

function policyPlacement(template: BuildingTemplate | undefined, point: LonLat | undefined,
  model: typeof emptyModel, geographyVersion?: string) {
  if (!template || !point) return undefined;
  try {
    const value = makePlacement(template, point, { length: numeric(model.length), width: numeric(model.width),
      height: numeric(model.height) }, numeric(model.rotation), numeric(model.phase), numeric(model.year));
    const geometry = placementGeometry(value);
    const context: MacroPlacement = {
      longitude: point[0], latitude: point[1], geographyVersion, areaM2: geometry.areaM2,
      templateId: template.id, templateVersion: template.version, templateHash: templateHashes[template.shapeId],
      assetHash: template.assetHash, lengthM: value.dimensions.length, widthM: value.dimensions.width,
      heightM: value.dimensions.height, rotationDeg: value.rotationDeg, phase: value.phase, startYear: value.startYear,
    };
    return { geometry, context, value };
  } catch (cause) {
    return { error: cause instanceof Error ? cause.message : "Periksa ukuran dan koordinat model kebijakan." };
  }
}

function PolicyScenario({ mapActive }: { mapActive: boolean }) {
  const [name, setName] = useState("");
  const [longitude, setLongitude] = useState("");
  const [latitude, setLatitude] = useState("");
  const [stock, setStock] = useState("");
  const [model, setModel] = useState(emptyModel);
  const [showModel, setShowModel] = useState(true);
  const [focus, setFocus] = useState<MapFocus>();
  const [imagery, setImagery] = useState(true);
  const [geographyVersion, setGeographyVersion] = useState<string>();
  const [boundaries, setBoundaries] = useState<ReturnType<typeof indexBoundaries>>([]);
  const [previewTarget, setPreviewTarget] = useState<HTMLDivElement | null>(null);
  const [indirectLayer, setIndirectLayer] = useState<IndirectLayer>();
  const point = useMemo(() => policyCoordinate(longitude, latitude), [longitude, latitude]);
  const invalidPoint = !point && (longitude !== "" || latitude !== "");
  const template = policyStock.find(item => item.id === stock);
  const placedModel = useMemo(() => policyPlacement(template, point, model, geographyVersion), [template, point, model, geographyVersion]);
  const pointContext = point && { longitude: point[0], latitude: point[1], geographyVersion };
  const distribution = useMemo(() => placedModel?.value ? footprintDistribution(allocationAt(placedModel.value, boundaries))
    : pointDistribution(point, boundaries), [placedModel, point, boundaries]);
  const highlightedIds = useMemo(() => distribution.villages.map(row => row.id), [distribution]);
  const [west, south, east, north] = countyExtent;

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/wilayah-data/snapshot", { signal: controller.signal }).then(async response => {
      if (response.ok) {
        const snapshot = await response.json() as MapSnapshot;
        if (!controller.signal.aborted) setGeographyVersion(snapshot.geographyVersion);
      }
    }).catch(() => {});
    void fetch("/wilayah-data/desa.geojson", { signal: controller.signal }).then(async response => {
      if (response.ok) {
        const geometry = await response.json() as Boundaries;
        if (!controller.signal.aborted) setBoundaries(indexBoundaries(geometry));
      }
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  function move([x, y]: LonLat) {
    setLongitude(x.toFixed(7));
    setLatitude(y.toFixed(7));
  }

  function chooseModel(id: string) {
    setStock(id);
    const selected = policyStock.find(item => item.id === id);
    if (!selected) return;
    setModel(previous => ({ ...previous, length: String(selected.defaults.length),
      width: String(selected.defaults.width), height: String(selected.defaults.height) }));
    setShowModel(true);
  }

  function modelField(field: keyof typeof emptyModel, value: string) {
    setModel(previous => ({ ...previous, [field]: value }));
  }

  return <div className="sim-policy">
    <section className="kd-card kd-padded sim-policy-map" aria-labelledby="lokasi-kebijakan">
      <div className="kd-section-head">
        <div><h2 id="lokasi-kebijakan"><LocateFixed size={21} aria-hidden="true"/> Lokasi kebijakan</h2>
          <p>Pilih titik di peta, geser penanda, atau isi koordinat. Kosongkan koordinat untuk kebijakan skala kabupaten.</p></div>
        <label>Nama kebijakan<input maxLength={120} value={name} onChange={event => setName(event.target.value)}/></label>
      </div>
      <label className="sim-policy-stock">Model 3D kebijakan (opsional)<select value={stock} onChange={event => chooseModel(event.target.value)}>
        <option value="">Tanpa model 3D</option>
        {(Object.entries(projectTypes) as [ProjectType, string][]).map(([type, title]) => <optgroup label={title} key={type}>
          {templatesFor(type).map(item => <option value={item.id} key={item.shapeId}>{item.title}</option>)}
        </optgroup>)}
      </select></label>
      {template && <fieldset className="sim-policy-model">
        <legend>Ukuran model 1:1</legend>
        <div className="sim-policy-fields">
          {dimensionKeys.map(key => <label key={key}>{dimensionLabels[key]} model kebijakan (m)
            <input type="number" step="any" min={template.bounds[key][0]} max={template.bounds[key][1]} value={model[key]}
              onChange={event => modelField(key, event.target.value)}/>
          </label>)}
          <label>Rotasi model kebijakan (°)<input type="number" step="any" min={0} max={360} value={model.rotation}
            onChange={event => modelField("rotation", event.target.value)}/></label>
          <label>Fase model kebijakan<select value={model.phase} onChange={event => modelField("phase", event.target.value)}>
            {[1, 2, 3].map(phase => <option value={phase} key={phase}>Fase {phase}</option>)}
          </select></label>
          <label>Tahun mulai model kebijakan<input type="number" step={1} min={2026} max={2100} value={model.year}
            onChange={event => modelField("year", event.target.value)}/></label>
        </div>
        <p className="katalog-muted">Stok konseptual versi {template.version}. <a href={`/katalog/stok?id=${encodeURIComponent(template.id)}&versi=${template.version}`}>Buka spesifikasi model</a>.</p>
        {!point && <p className="katalog-muted">Pilih lokasi untuk menempatkan model.</p>}
        {placedModel?.error && <p className="katalog-error" role="status">{placedModel.error}</p>}
        {placedModel?.geometry && <p className="katalog-muted">Luas tapak {areaFormat.format(placedModel.geometry.areaM2)} m².</p>}
      </fieldset>}
      {mapActive && <WilayahMap level={indirectLayer?.level ?? "desa"} rows={[]} dimension="social" chosen="" condition imagery={imagery} atlasBuildings maxZoom={21}
        regionLayer={indirectLayer}
        onSelect={() => {}} onPoint={move} onSiteDrag={move} site={point} focus={focus} highlightedIds={highlightedIds}
        overlay={showModel ? placedModel?.geometry?.overlay : undefined}/>}
      <div className="sim-policy-fields">
        <label>Bujur kebijakan (longitude)<input type="number" step="any" min={west} max={east} value={longitude}
          aria-invalid={invalidPoint || undefined} onChange={event => setLongitude(event.target.value)}/></label>
        <label>Lintang kebijakan (latitude)<input type="number" step="any" min={south} max={north} value={latitude}
          aria-invalid={invalidPoint || undefined} onChange={event => setLatitude(event.target.value)}/></label>
        <div className="sim-policy-actions">
          <button className="kd-button" type="button" disabled={!point} onClick={() => point &&
            setFocus({ key: Date.now(), center: point, zoom: template ? 17.8 : 17, pitch: 54 })}>Lihat lokasi</button>
          <button className="kd-button" type="button" disabled={!point && !invalidPoint && !template}
            onClick={() => { setLongitude(""); setLatitude(""); setStock(""); }}>{template ? "Hapus lokasi dan model" : "Hapus lokasi"}</button>
        </div>
      </div>
      {invalidPoint && <p className="katalog-error" role="status">Isi kedua koordinat dalam area kerja peta Kendal, atau kosongkan keduanya.</p>}
      <div className="sim-policy-actions">
        <label className="sim-imagery"><input type="checkbox" checked={imagery} onChange={event => setImagery(event.target.checked)}/> Citra Atlas</label>
        {placedModel?.geometry && <label className="sim-imagery"><input type="checkbox" checked={showModel}
          onChange={event => setShowModel(event.target.checked)}/> Tampilkan model kebijakan</label>}
        {indirectLayer && <button className="kd-button" type="button" onClick={() => setFocus({key: Date.now(), center: [110.141, -6.974], zoom: 10.1, pitch: 35})}>Lihat sebaran kabupaten</button>}
      </div>
      <p className="katalog-muted">Lokasi menentukan sebaran langsung dampak. Asumsi kegiatan menentukan nilai total untuk Kabupaten Kendal.</p>
      <a href="#simulasi-makro-kebijakan">Ubah asumsi ekonomi kebijakan</a><div ref={setPreviewTarget}/>
    </section>
    <MacroPanel projectType="kebijakan" projectName={name.trim() || undefined} scenarioKind="policy"
      locationInvalid={invalidPoint} placementRequired={Boolean(template)} placement={template ? placedModel?.context : pointContext}
      distribution={distribution} previewTarget={previewTarget} previewActive={mapActive} onIndirectLayer={setIndirectLayer}/>
  </div>;
}

export function SimulatorWorkspace() {
  const [mode, setMode] = useState<"project" | "policy">("project");
  const [policyOpened, setPolicyOpened] = useState(false);
  return <div className="sim-workspace">
    <header className="sim-heading">
      <h1>Simulasi Kendal</h1>
      <p>Uji usulan proyek dan kebijakan pada geografi Kendal. Bandingkan dampak bagi pelaku ekonomi, PDRB, dan tenaga kerja.</p>
    </header>
    <fieldset className="sim-modes">
      <legend>Jenis skenario</legend>
      <label><input type="radio" name="sim-kendal-mode" checked={mode === "project"} onChange={() => setMode("project")}/>
        <Building2 size={19} aria-hidden="true"/> Proyek</label>
      <label><input type="radio" name="sim-kendal-mode" checked={mode === "policy"} onChange={() => {
        setMode("policy");
        setPolicyOpened(true);
      }}/>
        <FileSliders size={19} aria-hidden="true"/> Kebijakan</label>
    </fieldset>
    <div hidden={mode !== "project"}><BuildingEditor simulator mapActive={mode === "project"}/></div>
    {policyOpened && <div hidden={mode !== "policy"}><PolicyScenario mapActive={mode === "policy"}/></div>}
  </div>;
}
