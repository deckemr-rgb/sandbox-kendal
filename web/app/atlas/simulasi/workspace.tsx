"use client";

import { useEffect, useRef, useState } from "react";
import { Anchor, ArrowRight, ChevronRight, FileSliders, MapPin, Plus, X } from "lucide-react";
import { MacroPanel } from "../../komponen/MacroPanel";
import { portExample } from "../../katalog/model";
import { indexBoundaries, pointDistribution, type Boundaries, type RegionalDistribution } from "../../katalog/spatial";
import { openScenarioDraft, portPresentationBasis } from "./portofolio/scenario";
import { CountyBaseline } from "./county-baseline";
import { calculatePort, calculatePortPresentation, snapshotFromResult, type ProjectSnapshot } from "./project-calculation";
import { portPresentationAllocationNote } from "./port-presentation";
import ProjectForm, { type SavedProject, type ProjectLocation } from "./project-form";
import ProjectMap, { type MapView } from "./project-map";
import { ProjectInfo } from "./project-info";

const portLocation = { latitude: portExample.coordinate[1], longitude: portExample.coordinate[0] };
const example = { id: portExample.id, name: portExample.name, ...portLocation };
const storagePrefix = "kendal:simulation-project:v1:";
type Pin = ProjectLocation & { id: string; name: string; snapshot?: ProjectSnapshot; input?: SavedProject["input"]; policy?: boolean };
type AdvancedMode = "port" | "policy";

function loadPins(): Pin[] {
  const pins: Pin[] = [];
  for (const key of Object.keys(localStorage).filter(item => item.startsWith(storagePrefix))) {
    try {
      const value: Pin = JSON.parse(localStorage.getItem(key)!);
      if (value.id === key.slice(storagePrefix.length) && typeof value.name === "string" &&
        Number.isFinite(value.latitude) && Number.isFinite(value.longitude) && Array.isArray(value.snapshot?.years)) pins.push(value);
    } catch { /* Other valid projects can still be displayed. */ }
  }
  return pins;
}

function AdvancedEconomy({ mode, location, onPick, onClear, onClose, onRun }: {
  mode: AdvancedMode; location: ProjectLocation | null; onPick: () => void; onClear: () => void; onClose: () => void;
  onRun: (name: string, snapshot: ProjectSnapshot) => void;
}) {
  const port = mode === "port";
  const [name, setName] = useState("");
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [distribution, setDistribution] = useState<RegionalDistribution>();
  const longitude = location?.longitude, latitude = location?.latitude;
  useEffect(() => {
    if (longitude == null || latitude == null) { setDistribution({method:"countywide",villages:[]}); return; }
    const controller = new AbortController();
    setDistribution(undefined);
    fetch("/wilayah-data/desa.geojson", {signal: controller.signal}).then(async res => {
      if (!res.ok) throw Error();
      const bounds: Boundaries = await res.json();
      if (!controller.signal.aborted) setDistribution(pointDistribution([longitude, latitude], indexBoundaries(bounds)));
    }).catch(() => { if (!controller.signal.aborted) setDistribution({method:"unlocated", villages:[]}); });
    return () => controller.abort();
  }, [longitude, latitude]);

  return <section className="sp-advanced sp-box" aria-label={port ? "Rincian Pelabuhan Kendal" : "Simulasi kebijakan"}>
    <div className="sp-row"><h2>{port ? "Rincian Pelabuhan Kendal" : "Simulasi kebijakan"}</h2>
      <button className="sp-icon" type="button" aria-label="Tutup rincian" onClick={onClose}><X size={18}/></button></div>
    {!port && <div className="sp-policy-input"><label>Nama kebijakan<input value={name} maxLength={120} placeholder="Masukkan nama kebijakan" onChange={e => setName(e.target.value)}/></label>
      <div><button type="button" className="sp-subbutton" onClick={onPick}><MapPin size={15}/>{location ? "Ubah lokasi kebijakan" : "Pilih lokasi kebijakan"}</button>
      {location && <button type="button" className="sp-subbutton" onClick={onClear}>Gunakan seluruh kabupaten</button>}</div>
      <span>{location ? latitude?.toFixed(5) + ", " + longitude?.toFixed(5) : "Cakupan seluruh Kabupaten Kendal"}</span></div>}
    <MacroPanel projectType={port ? "pelabuhan" : "kebijakan"} projectName={port ? example.name : name.trim() || undefined}
      scenarioKind={port ? "project" : "policy"} locationInvalid={!distribution} placement={location ?? undefined}
      distribution={distribution} previewActive previewTarget={target} portPresentation={port}
      onCalculated={result => onRun(port ? example.name : name.trim() || "Usulan kebijakan", snapshotFromResult(result, port ? example.name : name.trim() || "Usulan kebijakan"))}/>
    <div ref={setTarget}/>
  </section>;
}

export function SimulatorWorkspace() {
  const [pins, setPins] = useState<Pin[]>([]);
  const [port, setPort] = useState<ProjectSnapshot>();
  const [portError, setPortError] = useState("");
  const [portMode, setPortMode] = useState<"study" | "presentation" | "saved">();
  const [presentation, setPresentation] = useState<ProjectSnapshot>();
  const [presentationError, setPresentationError] = useState("");
  const [yearChoice, setYearChoice] = useState<{pin:string; run:string; year:number}>();
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelectedId] = useState<string | null>(null);
  const [mapView, setMapView] = useState<MapView>({kind:"project"});
  function setSelected(id: string | null) {
    setSelectedId(id);
    setMapView({kind:"project"});
  }
  const [form, setForm] = useState<"add" | SavedProject | null>(null);
  const [placing, setPlacing] = useState<"form" | "policy" | null>(null);
  const [place, setPlace] = useState<ProjectLocation | null>(null);
  const [policyLocation, setPolicyLocation] = useState<ProjectLocation | null>(null);
  const [advanced, setAdvanced] = useState<AdvancedMode | null>(null);
  const policyId = useRef("");
  const [message, setMessage] = useState("");
  const mapArea = useRef<HTMLDivElement>(null);
  const formArea = useRef<HTMLDivElement>(null);
  const advancedArea = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const restore = () => { try { setPins(loadPins()); } catch { setMessage("Penyimpanan peramban belum dapat dibaca."); } };
    restore();
    function sync(event: StorageEvent) { if (!event.key || event.key.startsWith(storagePrefix)) restore(); }
    window.addEventListener("storage", sync);
    if (window.location.hash === "#simulasi-makro") setAdvanced("port");
    if (window.location.hash === "#simulasi-makro-kebijakan") setAdvanced("policy");
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    setPortError("");
    const display = (result: ProjectSnapshot) => { if (!ctrl.signal.aborted) setPort(result); };
    calculatePort(ctrl.signal, display).then(display).catch(() => {
      if (!ctrl.signal.aborted) setPortError("Hasil Pelabuhan Kendal belum dapat dimuat.");
    });
    return () => ctrl.abort();
  }, [attempt]);

  const portPin = pins.find(item => item.id === example.id);
  const projects: Pin[] = [{ ...example, snapshot: portPin?.snapshot ?? port }, ...pins.filter(item => item.id !== example.id)];
  const mode = portMode === "saved" && !portPin ? "presentation" : portMode ?? (selected === example.id ? "presentation" : "study");
  const usePresentation = mode === "presentation";
  useEffect(() => {
    if (!usePresentation || (selected !== example.id && portMode !== "presentation") || presentation) return;
    const controller = new AbortController();
    setPresentationError("");
    calculatePortPresentation(controller.signal).then(result => {
      if (!controller.signal.aborted) setPresentation(result);
    }).catch(() => { if (!controller.signal.aborted) setPresentationError("Proyeksi presentasi gagal dimuat."); });
    return () => controller.abort();
  }, [selected, portMode, usePresentation, presentation, attempt]);

  const activePort = mode === "presentation" ? presentation : mode === "saved" ? portPin?.snapshot : port;
  const activeSnapshot = selected === example.id ? activePort : projects.find(pin => pin.id === selected)?.snapshot;
  const impactYear = selected === yearChoice?.pin && activeSnapshot?.runId === yearChoice?.run ? yearChoice?.year : activeSnapshot?.defaultYear;
  function sendScenario(id: string, name: string, snapshot: ProjectSnapshot, year: number, location: {area_id:string} | ProjectLocation, basis: string) {
    try { openScenarioDraft(id, name, location, snapshot, year, basis); }
    catch { setMessage("Draf gagal dibuka. Periksa izin penyimpanan tab dan coba lagi."); }
  }
  const [countyPolicy, setCountyPolicy] = useState<ProjectSnapshot>();
  function chooseYear(year: number) {
    if (selected && activeSnapshot) setYearChoice({pin:selected, run:activeSnapshot.runId, year});
  }
  const scroll = (el: HTMLDivElement | null) => requestAnimationFrame(() => el?.scrollIntoView({block:"nearest"}));

  function startForm(existing?: SavedProject) {
    setForm(existing ?? "add"); setPlace(existing ? {latitude:existing.latitude, longitude:existing.longitude} : null);
    setSelected(null); setPlacing(null); setAdvanced(null); setMessage(""); scroll(formArea.current);
  }
  function save(pin: Pin) {
    setPins(previous => [...previous.filter(item => item.id !== pin.id), pin]);
    let notice = pin.name + " tersimpan di peramban ini dan sudah ditampilkan di peta.";
    try { localStorage.setItem(storagePrefix + pin.id, JSON.stringify(pin)); }
    catch { notice = pin.name + " sudah ditampilkan di peta untuk sesi ini. Penyimpanan peramban penuh atau dibatasi."; }
    setMessage(notice); setSelected(pin.id); setForm(null); setPlacing(null); scroll(mapArea.current);
  }
  function showAdvanced(mode: AdvancedMode) {
    if (mode === "policy" && advanced !== "policy") policyId.current = crypto.randomUUID();
    setCountyPolicy(undefined); setAdvanced(mode); setForm(null); setPlacing(null); setSelected(null); setMessage("");
    scroll(advancedArea.current);
  }
  function requestPoint(kind: "form" | "policy") {
    setPlacing(kind); setSelected(null); scroll(mapArea.current);
  }
  function finishPlacing(point?: ProjectLocation) {
    if (placing === "form") { if (point) setPlace(point); scroll(formArea.current); }
    if (placing === "policy") { if (point) setPolicyLocation(point); scroll(advancedArea.current); }
    setPlacing(null);
  }
  function info(id: string) {
    const pin = projects.find(item => item.id === id);
    if (!pin) return null;
    const isPort = id === example.id;
    const portToShow = activePort ? {...activePort, port:activePort.port ?? port?.port} : undefined;
    return <ProjectInfo key={id + (isPort ? "-" + mode : "")} name={pin.name} snapshot={isPort ? portToShow : pin.snapshot} isPort={isPort}
      selectedYear={selected === id ? impactYear : undefined} onYear={selected === id ? chooseYear : undefined}
      presentation={isPort && usePresentation} portScenario={mode !== "study"} investment={pin.input?.investment}
      basisControl={isPort && <div className="sp-illustration">
        <label>Dasar angka Pelabuhan<select value={mode} onChange={e => {
          setPortMode(e.target.value as typeof mode); setSelected(example.id);
        }}><option value="presentation">Proyeksi presentasi · FS dan BPS</option><option value="study">Data kajian awal</option>
          {portPin && <option value="saved">Hasil simulasi tersimpan</option>}</select></label>
        </div>}
      error={isPort ? usePresentation ? presentationError : portError : undefined} onRetry={() => setAttempt(n => n + 1)}
      actionLabel={isPort ? "Buka data dan asumsi" : "Ubah proyek"}
      onOpen={isPort ? () => showAdvanced("port") : pin.input ? () => startForm(pin as SavedProject) : undefined}/>;
  }

  return <div className="sim-workspace sp-dashboard">
    <header className="sp-header"><div><h1>Simulasi dampak proyek</h1>
      <p>Telusuri lokasi proyek dan bandingkan dampaknya bagi Kendal.</p></div>
      <button type="button" className="sp-primary" ref={addButton} onClick={() => startForm()}><Plus size={18}/>Tambah proyek</button></header>
    <div className="sp-layout">
      <aside className="sp-rail" aria-label="Ringkasan Kabupaten Kendal">
        <section className="sp-box sp-projects"><div className="sp-row"><h2>Daftar proyek</h2><span className="sp-count">{projects.length}</span></div>
          <div className="sp-project-list">{projects.map(item => <button type="button" key={item.id} aria-pressed={selected === item.id}
            onClick={() => { setSelected(item.id); setPlacing(null); scroll(mapArea.current); }}>
            <i>{item.id === example.id ? <Anchor size={17}/> : <MapPin size={17}/>}</i><span><strong>{item.name}</strong>
            <small>{item.id === example.id ? "Contoh bawaan" : item.policy ? "Usulan kebijakan" : "Usulan proyek"}</small></span><ChevronRight size={15}/></button>)}</div>
        </section>

    {selected && activeSnapshot && impactYear != null && <section className="sp-selection" aria-label="Skenario terpilih">
      <div><small>Skenario terpilih · {impactYear}</small><h2>{activeSnapshot.name}</h2></div>
      {selected === example.id && mode === "presentation" && <p>Di portofolio, dampak dihitung dari volume muatan terlayani dan asumsi pengadaan lokal 50% saat konstruksi. Opsi lapangan konsolidasi dapat diuji terpisah.</p>}
      <button type="button" className="sp-primary" onClick={() => {
        const pin = projects.find(item => item.id === selected)!;
        const basis = selected === example.id ? {study:"Data kajian awal",presentation:portPresentationBasis,saved:"Hasil simulasi tersimpan"}[mode] : "Hasil simulasi tersimpan";
        sendScenario(pin.id, pin.name, activeSnapshot, impactYear, {latitude:pin.latitude,longitude:pin.longitude}, basis);
      }}>Tambahkan ke draf portofolio <ArrowRight size={16}/></button></section>}

        <button type="button" className="sp-policy-link" onClick={() => showAdvanced("policy")}><FileSliders size={17}/>Simulasi kebijakan<ArrowRight size={15}/></button>
        <CountyBaseline/>
      </aside>
      <div className="sp-map-wrap sp-box" ref={mapArea}>
        <div className="sp-map-head"><div><MapPin size={17}/><h2>Peta proyek</h2></div><span>{selected === example.id && mapView.kind === "project" ? "Wonorejo · Kaliwungu" : "Kabupaten Kendal"}</span></div>
        {placing && <div className="sp-picking" role="status">Pilih lokasi pada peta Kendal.<button type="button" onClick={() => finishPlacing()}>Batal memilih</button></div>}
        <ProjectMap projects={projects} selectedId={selected} onSelect={setSelected} view={mapView} onView={setMapView} renderInfo={info} placing={!!placing}
          impactSnapshot={activeSnapshot} impactYear={impactYear} onImpactYear={chooseYear}
          impactBasis={selected === example.id ? usePresentation
            ? portPresentationAllocationNote
            : mode === "study" ? "Data kajian awal Pelabuhan Kendal." : activeSnapshot?.allocationNote ?? "Hasil simulasi tersimpan." : activeSnapshot?.allocationNote ?? "Hasil perhitungan proyek terpilih."}
          onPlace={(latitude, longitude) => finishPlacing({latitude,longitude})}/>
      </div>
    </div>

    {message && <p role="status" className="sp-notice">{message}</p>}
    <div ref={formArea} hidden={!form || placing === "form"}>
      {form && <ProjectForm key={typeof form === "string" ? form : form.id} location={place}
        initialProject={typeof form === "object" ? form : undefined} onRequestLocation={() => requestPoint("form")}
        onCancel={() => { setForm(null); setPlacing(null); addButton.current?.focus(); }} onSaved={save}/>}
    </div>
    <div ref={advancedArea} hidden={!advanced || placing === "policy"}>
      {advanced && <AdvancedEconomy key={advanced} mode={advanced} location={advanced === "port" ? portLocation : policyLocation}
        onPick={() => requestPoint("policy")} onClear={() => setPolicyLocation(null)} onClose={() => {setAdvanced(null); addButton.current?.focus();}}
        onRun={(name, snapshot) => {
          if (advanced === "port") { setPortMode("saved"); save({...example, snapshot:{...snapshot, port:port?.port}}); }
          else if (policyLocation) { policyId.current ||= crypto.randomUUID(); save({id:policyId.current, name, ...policyLocation, policy:true, snapshot}); }
          else { policyId.current ||= crypto.randomUUID(); setCountyPolicy(snapshot); setMessage("Hasil kebijakan skala kabupaten tersedia di rincian tahunan."); }
        }}/>}
      {advanced === "policy" && countyPolicy && !policyLocation && <button className="sp-primary" onClick={() =>
        sendScenario(policyId.current, countyPolicy.name, countyPolicy, countyPolicy.defaultYear, {area_id:"33.24"}, "Kebijakan skala kabupaten")}>Tambahkan {countyPolicy.name} ke draf portofolio</button>}
    </div>
  </div>;
}
