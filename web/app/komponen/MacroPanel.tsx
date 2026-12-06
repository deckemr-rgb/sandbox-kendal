"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Activity, ArrowDownToLine, BarChart3, Database, Plus, RotateCw, Trash2 } from "lucide-react";
import { emptyMicro, microInput, MicroInputs, MicroResults, type MicroResult } from "../atlas/simulasi/micro";
import { portIllustrationActivity, portIllustrationName } from "../atlas/simulasi/port-illustration";
import { buildPortPresentation, portPercentDraft, portPresentationName } from "../atlas/simulasi/port-presentation";
import type { RegionalDistribution } from "../katalog/spatial";
import { LiveMacroImpact, rememberLiveImpact, type LiveImpact } from "./LiveMacroImpact";
import { emptyIndirect, indirectInput, IndirectInputs, portIndirectTest } from "./IndirectInputs";
import type { IndirectLayer } from "./IndirectImpact";
import type { PortCalibration } from "./port-calibration";
import { PortEvidenceImport, type ImportKind, type PortImports, type PortImportSummary } from "./PortEvidenceImport";
import { PortPresentationEvidence } from "./PortPresentationEvidence";
import "./macro-panel.css";

const endpoint = "/api/v3/kendal/macro";
const importStorageKey = "kendal:port-evidence-imports:v1";
const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
type Numeric = number | string | null;
type Source = { id: string; title: string; publisher: string; url?: string; status?: string;
  observation_period?: string; released_at?: string; revision_at?: string; geography?: string };
type Snapshot = { snapshot_id: string; cutoff: string; price_base_year: number; sources: Source[];
  baseline: { latest_year: number; growth_rate_pct: Partial<Record<Growth, Numeric>>; method?: string;
    sectors?: { id: string; title: string }[] };
  employment?: { year: number; period: string; employed: Numeric; unemployed: Numeric };
  example?: { id: string; project_type?: string; name: string; schedule?: { construction_start_year: number; operation_year: number } } };
type Growth = "low" | "base" | "high";
type YearResult = {
  year: number; pdrb_without_real_idr_billion: Numeric; pdrb_with_real_idr_billion: Numeric;
  pdrb_delta_real_idr_billion: Numeric; growth_without_pct: Numeric; growth_with_pct: Numeric;
  growth_delta_pp: number | null; construction_direct_fte_years: Numeric; construction_net_fte_years: Numeric;
  operation_direct_fte: Numeric; operation_net_fte: Numeric; supplier_fte: Numeric; local_hires: Numeric;
  leakage_real_idr_billion: Numeric; construction_workers_benchmark?: Numeric; operation_workers_benchmark?: Numeric;
};
type Simulation = Omit<LiveImpact, "years"> & { run_id: string; snapshot_id: string; status: string; model_version: string;
  scenario_origin: string; years: YearResult[]; limitations: string[]; sources: Source[];
  micro?: MicroResult; employment_benchmark?: { method?: string } };
export type MacroPlacement = { latitude: number; longitude: number; areaM2?: number; villageName?: string;
  templateId?: string; templateVersion?: string | number; templateHash?: string; assetHash?: string;
  placementId?: string; proposalRef?: string; phase?: string | number; lengthM?: number; widthM?: number;
  heightM?: number; rotationDeg?: number; geographyVersion?: string; villageId?: string; startYear?: number };
type DraftRow = { id: number; year: string; spend: string; local: string; va: string; labor: string; evidence?: string };
type CounterRow = { id: number; year: string; displaced: string; alternative: string; jobs: string;
  alternativeOperation: string; alternativeConstruction: string };

const format = (value: Numeric | undefined) => value === null || value === undefined || value === "" || !Number.isFinite(Number(value))
  ? "—" : formatter.format(Number(value));
const optional = (value: string) => value === "" ? undefined : Number(value);
const fraction = (value: string) => value === "" ? undefined : Number(value) / 100;
const initialRow = { id: 0, year: "", spend: "", local: "", va: "", labor: "" };
const emptyCounter = { id: 0, year: "", displaced: "", alternative: "", jobs: "", alternativeOperation: "", alternativeConstruction: "" };
const labels: Record<Growth, string> = { low: "Rendah", base: "Dasar", high: "Tinggi" };
const projectionYear = /^20(2[6-9]|[3-6][0-9]|70)$/;
const portTypes = new Set(["pelabuhan", "pelabuhan-kendal", "port"]);
const sourceStatus: Record<string, string> = { available: "Dipakai pada snapshot", after_cutoff: "Rilis setelah cutoff",
  context: "Konteks", metadata_only: "Metadata", unavailable: "Belum tersedia" };

const portPreset = buildPortPresentation();

function portPhaseDraft(row: typeof portPreset.construction[number] | typeof portPreset.operation[number], id: number): DraftRow {
  const labor = "direct_fte_years" in row ? row.direct_fte_years : row.direct_fte;
  return { id, year: String(row.year), spend: String(row.spend_real_idr_billion), local: portPercentDraft(row.local_share),
    va: portPercentDraft(row.value_added_share), labor: String(labor), evidence: row.evidence_note };
}

const defaultPortConstruction = portPreset.construction.map((row, index) => portPhaseDraft(row, index + 1));
const defaultPortOperation = portPreset.operation.map((row, index) => portPhaseDraft(row, index + 1 + defaultPortConstruction.length));
const defaultPortCounterfactual = portPreset.counterfactual.map((row, index) => ({
  id: index + 1 + defaultPortConstruction.length + defaultPortOperation.length,
  year: String(row.year), displaced: String(row.displaced_pdrb_real_idr_billion),
  alternative: String(row.alternative_pdrb_real_idr_billion), jobs: String(row.displaced_operation_fte),
  alternativeOperation: String(row.alternative_operation_fte), alternativeConstruction: String(row.alternative_construction_fte_years),
}));
const nextPortId = 1 + defaultPortConstruction.length + defaultPortOperation.length + defaultPortCounterfactual.length;

function safeLink(url: string | undefined) {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.href : undefined;
  } catch { return undefined; }
}

async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    const message = body?.message || body?.detail?.message || (typeof body?.detail === "string" ? body.detail : "");
    throw new Error(message || (response.status >= 500 ? "Layanan simulasi belum merespons." : "Periksa kembali input simulasi."));
  }
  return body as T;
}

function InputNumber({ label, value, onChange, min = 0, max, step = "any", required }: {
  label: string; value: string; onChange: (value: string) => void; min?: number; max?: number;
  step?: string | number; required?: boolean;
}) {
  return <label>{label}<input type="number" value={value} onChange={event => onChange(event.target.value)}
    min={min} max={max} step={step} required={required} inputMode={step === 1 ? "numeric" : "decimal"}/></label>;
}

function PhaseRows({ title, rows, onChange, onAdd, employment, operatorOutput = false }: {
  title: string; rows: DraftRow[]; onChange: (rows: DraftRow[]) => void; onAdd: () => void; employment: string; operatorOutput?: boolean;
}) {
  return <fieldset className="km-fieldset">
    <legend>{title}</legend>
    {operatorOutput && <p className="km-explain">Keluaran operator dipecah menjadi nilai tambah Kendal, input dari Kendal, dan input dari luar Kendal. Porsi Kendal menjumlahkan dua komponen pertama.</p>}
    {rows.map((row, index) => {
      const set = (key: keyof Omit<DraftRow, "id" | "evidence">, value: string) => onChange(rows.map(item =>
        item.id === row.id ? { ...item, [key]: value, evidence: undefined } : item));
      return <div className="km-row" key={row.id}>
        <span className="km-row-label">{title} {index + 1}</span>
        <InputNumber label={"Tahun " + title.toLowerCase() + " " + (index + 1)} value={row.year}
          onChange={value => set("year", value)} min={2026} max={2070} step={1} required/>
        <InputNumber label={(operatorOutput ? "Keluaran operator " : "Belanja riil " + title.toLowerCase() + " ") + (index + 1) + " (Rp miliar)"} value={row.spend}
          onChange={value => set("spend", value)} required/>
        <InputNumber label={operatorOutput ? "Porsi keluaran yang masuk Kendal (%)" : "Porsi belanja Kendal (%)"} value={row.local} onChange={value => set("local", value)} max={100}/>
        <InputNumber label={operatorOutput ? "Porsi NTB dari keluaran yang masuk Kendal (%)" : "Porsi nilai tambah (%)"} value={row.va} onChange={value => set("va", value)} max={100}/>
        <InputNumber label={employment} value={row.labor} onChange={value => set("labor", value)}/>
        <button className="kd-button km-icon-button" type="button" aria-label={"Hapus " + title.toLowerCase() + " " + (index + 1)}
          onClick={() => onChange(rows.filter(item => item.id !== row.id))}><Trash2 size={16}/></button>
      </div>;
    })}
    <button className="kd-button" type="button" onClick={onAdd} disabled={rows.length >= 40}>
      <Plus size={16}/> Tambah tahun {title.toLowerCase()}
    </button>
  </fieldset>;
}

function SeriesChart({ rows, label }: { rows: YearResult[]; label: string }) {
  const series = rows.filter(row => row.pdrb_without_real_idr_billion != null || row.pdrb_with_real_idr_billion != null);
  if (series.length < 2) return null;
  const numbers = series.flatMap(row => [row.pdrb_without_real_idr_billion, row.pdrb_with_real_idr_billion])
    .filter((n): n is string | number => n !== null && Number.isFinite(Number(n))).map(Number);
  if (!numbers.length) return null;
  const low = Math.min(...numbers), span = Math.max(...numbers) - low || 1;
  const path = (key: "pdrb_without_real_idr_billion" | "pdrb_with_real_idr_billion") => {
    let previous = false;
    return series.map((row, index) => {
      if (row[key] == null) { previous = false; return ""; }
      const x = 15 + 570 * index / (series.length - 1);
      const y = 132 - 103 * (Number(row[key]) - low) / span;
      const point = (previous ? "L" : "M") + x.toFixed(2) + "," + y.toFixed(2);
      previous = true;
      return point;
    }).join(" ");
  };
  return <div className="km-chart">
    <div className="km-chart-legend"><span className="km-base">Tanpa {label}</span><span className="km-project">Dengan {label}</span></div>
    <svg role="img" aria-label="Grafik proyeksi PDRB riil tahunan. Angka lengkap tersedia pada tabel." viewBox="0 0 600 153">
      <path d="M15 132H585 M15 81H585 M15 29H585" stroke="#dbe7e3" fill="none"/>
      <path d={path("pdrb_without_real_idr_billion")} stroke="#4d6a83" strokeWidth="2.5" strokeDasharray="6 4" fill="none"/>
      <path d={path("pdrb_with_real_idr_billion")} stroke="#13745e" strokeWidth="3" fill="none"/>
    </svg>
    <div className="km-years"><span>{series[0].year}</span><span>{series.at(-1)?.year}</span></div>
  </div>;
}

const pdrbColumns: readonly [keyof YearResult, string][] = [
  ["pdrb_without_real_idr_billion", "PDRB tanpa proyek"], ["pdrb_with_real_idr_billion", "PDRB dengan proyek"],
  ["pdrb_delta_real_idr_billion", "Selisih PDRB"], ["growth_without_pct", "Tumbuh tanpa (%)"],
  ["growth_with_pct", "Tumbuh dengan (%)"], ["growth_delta_pp", "Selisih laju (p.p.)"],
];
const employmentColumns: readonly [keyof YearResult, string][] = [
  ["construction_direct_fte_years", "Konstruksi langsung (FTE-tahun)"], ["construction_net_fte_years", "Konstruksi bersih (FTE-tahun)"],
  ["operation_direct_fte", "Operasi langsung (FTE)"], ["operation_net_fte", "Operasi bersih (FTE)"],
  ["construction_workers_benchmark", "Acuan pekerja konstruksi (orang ekuivalen)"],
  ["operation_workers_benchmark", "Acuan pekerja operasi (orang ekuivalen)"],
  ["supplier_fte", "Pemasok (FTE)"], ["local_hires", "Rekrutmen warga Kendal (orang)"],
  ["leakage_real_idr_billion", "Belanja luar Kendal (Rp miliar)"],
];

function YearTable({ rows, columns, label, caption }: {
  rows: YearResult[]; columns: readonly [keyof YearResult, string][]; label: string; caption: string;
}) {
  return <div className="km-scroll" tabIndex={0} role="region" aria-label={label}>
    <table><caption>{caption}</caption><thead><tr>
      <th scope="col">Tahun</th>{columns.map(([key, title]) => <th key={key} scope="col">{title}</th>)}
    </tr></thead><tbody>
      {rows.map(row => <tr key={row.year}><th scope="row">{row.year}</th>
        {columns.map(([key]) => <td key={key}>{format(row[key])}</td>)}
      </tr>)}
    </tbody></table>
  </div>;
}
function Sources({ rows }: { rows: Source[] }) {
  if (!rows.length) return null;
  return <details className="km-sources"><summary>Sumber data dan periode</summary>
    <ul>{rows.map(source => <li key={source.id}>
      {safeLink(source.url) ? <a href={safeLink(source.url)} target="_blank" rel="noreferrer">{source.title}</a> : <strong>{source.title}</strong>}
      <small>{[source.publisher, source.observation_period, source.geography,
        source.released_at && "Rilis " + source.released_at, source.revision_at && "Revisi " + source.revision_at,
        source.status && (sourceStatus[source.status] ?? source.status)].filter(Boolean).join(" · ")}</small>
    </li>)}</ul></details>;
}

export function MacroPanel({ projectType, projectName, placement, placementRequired = false, scenarioKind, locationInvalid,
  distribution, previewTarget, previewActive, portPresentation = false, onIndirectLayer, onCalculated }: {
  projectType: string; projectName?: string; placement?: MacroPlacement; placementRequired?: boolean;
  scenarioKind?: "project" | "policy"; locationInvalid?: boolean;
  distribution?: RegionalDistribution; previewTarget?: HTMLElement | null; previewActive?: boolean;
  portPresentation?: boolean;
  onIndirectLayer?: (layer?: IndirectLayer) => void;
  onCalculated?: (result: Simulation) => void;
}) {
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const previewRegion = useRef<HTMLDivElement>(null);
  const nextId = useRef(portPresentation ? nextPortId : 1);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [snapshotError, setSnapshotError] = useState("");
  const [snapshotAttempt, setSnapshotAttempt] = useState(0);
  const [growth, setGrowth] = useState<Growth>("base");
  const [horizon, setHorizon] = useState(portPresentation ? String(portPreset.endYear) : "");
  const [sectorId, setSectorId] = useState(portPresentation ? portPreset.payload.sector_id : "");
  const [construction, setConstruction] = useState<DraftRow[]>(() => portPresentation ? defaultPortConstruction : scenarioKind ? [] : [{ ...initialRow }]);
  const [operation, setOperation] = useState<DraftRow[]>(() => portPresentation ? defaultPortOperation : []);
  const [counterfactual, setCounterfactual] = useState<CounterRow[]>(() => portPresentation ? defaultPortCounterfactual : []);
  const [includeMicro, setIncludeMicro] = useState(Boolean(scenarioKind));
  const [micro, setMicro] = useState(portPresentation ? portPreset.micro : emptyMicro);
  const [includeIndirect, setIncludeIndirect] = useState(portPresentation);
  const [indirect, setIndirect] = useState(portPresentation ? portPreset.indirect : emptyIndirect);
  const [presentationActive, setPresentationActive] = useState(portPresentation);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Simulation>();
  const [resultSignature, setResultSignature] = useState("");
  const [replayMessage, setReplayMessage] = useState("");
  const [testAssumptions, setTestAssumptions] = useState(false);
  const [calibration, setCalibration] = useState<PortCalibration>();
  const [calibrationError, setCalibrationError] = useState(false);
  const [useCalibration, setUseCalibration] = useState(portPresentation);
  const [imports, setImports] = useState<PortImports>({});
  const [live, setLive] = useState<{ key: string; result?: LiveImpact; error?: string }>();
  const port = portTypes.has(projectType.toLowerCase());
  const acceptsPortImport = projectType === "pelabuhan" && scenarioKind === "project";
  const scenarioLabel = scenarioKind === "policy" ? "kebijakan" : "proyek";

  useEffect(() => {
    const controller = new AbortController();
    setSnapshotError("");
    json<Snapshot>(endpoint + "/snapshot", { signal: controller.signal }).then(setSnapshot).catch(error => {
      if (!controller.signal.aborted) setSnapshotError(error.message);
    });
    return () => controller.abort();
  }, [snapshotAttempt]);

  useEffect(() => {
    if (!port || scenarioKind !== "project") return;
    const controller = new AbortController();
    json<PortCalibration>(endpoint + "/port-calibration", {signal: controller.signal}).then(setCalibration).catch(() => {
      if (!controller.signal.aborted) setCalibrationError(true);
    });
    return () => controller.abort();
  }, [port, scenarioKind]);

  useEffect(() => {
    if (!acceptsPortImport) return;
    try {
      const saved = sessionStorage.getItem(importStorageKey);
      if (!saved) return;
      const previous = JSON.parse(saved) as PortImports;
      setImports(previous);
      if ((previous.suppliers || previous.payroll) && !micro.unit.trim()) setIncludeMicro(false);
    } catch { /* Select the evidence again when session storage is unavailable. */ }
    // Restore import selections when opening the port form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acceptsPortImport]);

  function changeImport(kind: ImportKind, data?: PortImportSummary) {
    setImports(previous => ({...previous, [kind]: data}));
    if (kind !== "sme" && data && !micro.unit.trim()) setIncludeMicro(false);
  }

  useEffect(() => {
    if (!acceptsPortImport || !Object.keys(imports).length) return;
    try { sessionStorage.setItem(importStorageKey, JSON.stringify(imports)); }
    catch { /* Imports are still available in the current form. */ }
  }, [acceptsPortImport, imports]);

  useEffect(() => {
    if (!scenarioKind) return;
    const settings = new URLSearchParams(location.search);
    const reference = settings.get("acuan");
    const end = settings.get("akhir");
    if (reference === "low" || reference === "base" || reference === "high") setGrowth(reference);
    if (end && projectionYear.test(end)) setHorizon(end);
  }, [scenarioKind]);

  function loadPortTest(calibrated = false) {
    const dates = snapshot?.example?.schedule;
    if (!dates) return;
    setPresentationActive(false);
    setTestAssumptions(true);
    setSectorId("");
    setUseCalibration(calibrated);
    setIncludeMicro(false);
    setIncludeIndirect(true);
    setIndirect(portIndirectTest);
    setHorizon(String(Math.max(Number(horizon), dates.operation_year)));
    const assumptions = calibrated ? calibration?.benchmarks : undefined;
    const share = (phase: "construction" | "operation", fallback: string) => assumptions ?
      String(Number((assumptions[phase].direct_va_share * 100).toFixed(6))) : fallback;
    const row = (phase: keyof typeof portIllustrationActivity, year: number) => {
      const { spend, localShare, valueAddedShare, workers } = portIllustrationActivity[phase];
      return { id: nextId.current++, year: String(year), spend: String(spend), local: String(localShare),
        va: share(phase, String(valueAddedShare)), labor: String(workers) };
    };
    setConstruction([row("construction", dates.construction_start_year)]);
    setOperation([row("operation", dates.operation_year)]);
    setCounterfactual([]);
  }

  function loadPortPresentation() {
    setPresentationActive(true);
    setTestAssumptions(false);
    setUseCalibration(true);
    setSectorId(portPreset.payload.sector_id);
    setIncludeMicro(true);
    setMicro(portPreset.micro);
    setIncludeIndirect(true);
    setIndirect(portPreset.indirect);
    setConstruction(defaultPortConstruction);
    setOperation(defaultPortOperation);
    setCounterfactual(defaultPortCounterfactual);
    const linkedHorizon = new URLSearchParams(location.search).get("akhir");
    setHorizon(linkedHorizon && projectionYear.test(linkedHorizon) ? linkedHorizon : String(portPreset.endYear));
    nextId.current = Math.max(nextPortId, nextId.current);
  }

  const inHorizon = (year: string) => !presentationActive || !horizon || !year || Number(year) <= Number(horizon);
  const phase = (rows: DraftRow[], labor: string) => rows.filter(row => inHorizon(row.year)).map(row => ({
      year: Number(row.year), spend_real_idr_billion: Number(row.spend), local_share: fraction(row.local),
      value_added_share: fraction(row.va), [labor]: optional(row.labor), evidence_note: row.evidence,
  }));
  const context = placement ? { template_id: placement.templateId, template_version: placement.templateVersion === undefined ? undefined : String(placement.templateVersion),
    latitude: placement.latitude, longitude: placement.longitude, area_m2: placement.areaM2,
    village_name: placement.villageName, placement_id: placement.placementId, proposal_ref: placement.proposalRef,
    template_hash: placement.templateHash, asset_hash: placement.assetHash, phase: placement.phase === undefined ? undefined : String(placement.phase),
    length_m: placement.lengthM, width_m: placement.widthM, height_m: placement.heightM, rotation_deg: placement.rotationDeg,
    geography_version: placement.geographyVersion, village_id: placement.villageId, start_year: placement.startYear } : undefined;
  const base = { growth_scenario: growth };
  const illustrative = port && testAssumptions && scenarioKind === "project";
  const calibrationId = calibration?.id ?? (presentationActive ? portPreset.payload.calibration_profile : undefined);
  const calibrated = Boolean(port && useCalibration && includeIndirect && calibrationId);
  const activeMicro = includeMicro && inHorizon(micro.year);
  const portEvidence = acceptsPortImport && (imports.suppliers || imports.payroll) ? {
    suppliers: imports.suppliers?.id, sme: imports.sme?.id, payroll: imports.payroll?.id,
  } : undefined;
  const exampleBody = { ...base, example_id: snapshot?.example?.id ?? "pelabuhan-kendal",
    ...(scenarioKind ? {context, spatial: distribution, end_year: optional(horizon), port_evidence: portEvidence} : {}) };
  const body = {
      ...base, project_type: projectType, end_year: optional(horizon), scenario_kind: scenarioKind,
      scenario_name: presentationActive ? portPresentationName : illustrative ? portIllustrationName : scenarioKind ? projectName?.trim() || undefined : undefined,
      sector_id: sectorId || undefined,
      micro: activeMicro ? microInput(micro) : undefined,
      indirect: includeIndirect ? indirectInput(indirect) : undefined,
      calibration_profile: calibrated ? calibrationId : undefined,
      port_evidence: portEvidence,
      construction: phase(construction, "direct_fte_years"), operation: phase(operation, "direct_fte"),
      counterfactual: counterfactual.filter(row => inHorizon(row.year)).map(row => ({
        year: Number(row.year), displaced_pdrb_real_idr_billion: optional(row.displaced),
        alternative_pdrb_real_idr_billion: optional(row.alternative), displaced_operation_fte: optional(row.jobs),
        alternative_operation_fte: optional(row.alternativeOperation), alternative_construction_fte_years: optional(row.alternativeConstruction),
      })),
      context, spatial: distribution,
  };
  const signature = JSON.stringify(body);
  const resultIsStale = result && signature !== resultSignature;
  const hasAssumptions = Boolean(body.construction.length || body.operation.length || body.counterfactual.length ||
    (activeMicro && micro.unit.trim()) || (portEvidence && includeIndirect));
  const hasInputs = Boolean(portEvidence || hasAssumptions);
  const readyToPreview = Boolean(previewActive && previewTarget && snapshot && !locationInvalid && (!placementRequired || placement));
  const useOfficialExample = port && projectName === snapshot?.example?.name && !hasAssumptions;
  const previewBody = readyToPreview && (hasInputs || useOfficialExample) ? (useOfficialExample ? JSON.stringify(exampleBody) : signature) : "";

  useEffect(() => {
    if (!previewBody) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (!useOfficialExample && !form.current?.matches(":valid")) {
        setLive({ key: previewBody, error: "Lengkapi isian wajib yang aktif agar pratinjau dapat dihitung." });
        return;
      }
      void json<LiveImpact>(endpoint + "/preview", { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: previewBody }).then(calculated => {
        if (controller.signal.aborted) return;
        setLive({ key: previewBody, result: calculated });
        rememberLiveImpact(calculated);
      }).catch(cause => {
        if (!controller.signal.aborted) setLive({ key: previewBody, error: cause.message });
      });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [previewBody, useOfficialExample]);

  async function run(event: FormEvent<HTMLFormElement> | null) {
    event?.preventDefault();
    if (running || !snapshot || ((placementRequired && !placement || locationInvalid) && event !== null)) return;
    setError("");
    const example = event === null || useOfficialExample;
    if (!example && !portEvidence && !body.construction.length && !body.operation.length && !activeMicro && (!scenarioKind || !body.counterfactual.length)) {
      setError(scenarioKind ? "Isi dampak mikro, atau tambahkan tahun kegiatan maupun pembanding." : "Tambahkan setidaknya satu tahun konstruksi atau operasi.");
      return;
    }
    if (!example && activeMicro && !micro.unit.trim()) {
      setError("Isi satuan volume yang dipakai pada kedua kondisi.");
      return;
    }
    setRunning(true);
    try {
      const calculated = await json<Simulation>(endpoint + "/simulate", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: example ? JSON.stringify(exampleBody) : signature,
      });
      setResult(calculated);
      setResultSignature(signature);
      onCalculated?.(calculated);
      if (previewActive) rememberLiveImpact(calculated);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Simulasi tidak dapat dijalankan.");
    } finally { setRunning(false); }
  }

  async function replay() {
    if (!result) return;
    setReplayMessage("Memeriksa run tersimpan…");
    try {
      const replayed = await json<Simulation>(endpoint + "/runs/" + encodeURIComponent(result.run_id) + "/replay", { method: "POST" });
      const matches = replayed.run_id === result.run_id && replayed.snapshot_id === result.snapshot_id;
      setReplayMessage(matches ? "Replay cocok dengan hasil tersimpan." : "Replay berbeda dari hasil tersimpan.");
    } catch (error) {
      setReplayMessage(error instanceof Error ? error.message : "Replay gagal.");
    }
  }

  const featured = result?.years.find(row => Number(row.pdrb_delta_real_idr_billion) !== 0 && row.pdrb_delta_real_idr_billion != null);
  return <section className="kd-card kd-padded kd-macro" id={scenarioKind === "policy" ? "simulasi-makro-kebijakan" : "simulasi-makro"} aria-labelledby={uid}>
    {previewTarget && previewActive && createPortal(<div ref={previewRegion} tabIndex={portPresentation ? -1 : undefined}><LiveMacroImpact
      result={previewBody && live?.key === previewBody ? live.result : undefined}
      message={previewBody && live?.key === previewBody ? live.error : undefined}
      pending={Boolean(previewBody && live?.key !== previewBody)} onIndirectLayer={onIndirectLayer} showIndirect={includeIndirect}
      calibration={port ? calibration : undefined}/></div>, previewTarget)}
    <div className="kd-section-head">
      <div><h2 id={uid}><BarChart3 size={22}/> {scenarioKind ? "Dampak ekonomi" : "Simulasi PDRB dan tenaga kerja"}</h2>
        <p>{projectName || (scenarioKind === "policy" ? "Usulan kebijakan" : "Usulan investasi")}{placement?.villageName ? " · " + placement.villageName : ""}
          {scenarioKind === "policy" && placement && ` · ${placement.longitude.toFixed(6)}, ${placement.latitude.toFixed(6)}`}</p></div>
      {snapshot && <span className="km-badge"><Database size={14}/> Data resmi · ADHK {snapshot.price_base_year}</span>}
    </div>
    {snapshotError ? <p className="km-message" role="alert">{snapshotError} <button className="kd-button" type="button"
      onClick={() => setSnapshotAttempt(value => value + 1)}>Muat ulang data resmi</button></p> :
      !snapshot && <p className="km-message" role="status">Memuat data ekonomi Kendal…</p>}
    {snapshot && <>
      <div className="km-context">
        <p>Cakupan perhitungan Kabupaten Kendal dengan snapshot resmi per {snapshot.cutoff.slice(0, 10)}. Gunakan rupiah harga konstan {snapshot.price_base_year} sesuai satuan tiap isian.</p>
        {snapshot.employment && <p>Baseline tenaga kerja BPS {snapshot.employment.year} · {format(snapshot.employment.employed)} orang bekerja.</p>}
      </div>
      {placementRequired && !placement && <p className="km-message" role="status">Tempatkan bangunan pada lokasi yang valid sebelum menjalankan simulasi usulan.</p>}
      {portPresentation && <PortPresentationEvidence active={presentationActive} running={running} onLoad={loadPortPresentation}
        onPreview={previewTarget ? () => { previewRegion.current?.focus({ preventScroll: true }); previewRegion.current?.scrollIntoView({ block: "start" }); } : undefined}/>}
      {acceptsPortImport && <PortEvidenceImport imports={imports} onChange={changeImport}/>}
      <form onSubmit={run} className="km-form" ref={form}>
        <fieldset className="km-controls km-fieldset" disabled={running}>
          <legend>Skenario pembanding</legend>
          {scenarioKind === "policy" && <label>Lapangan usaha terdampak<select required value={sectorId}
            onChange={event => setSectorId(event.target.value)}>
            <option value="">Pilih lapangan usaha</option>
            {snapshot.baseline.sectors?.map(sector => <option key={sector.id} value={sector.id}>{sector.title}</option>)}
          </select></label>}
          <label>Pertumbuhan tanpa {scenarioLabel}<select value={growth} onChange={event => setGrowth(event.target.value as Growth)}>
            {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>
              {label} · {format(snapshot.baseline.growth_rate_pct?.[key as Growth])}%
            </option>)}
          </select></label>
          <InputNumber label="Tahun akhir proyeksi (opsional)" value={horizon} onChange={setHorizon} min={2026} max={2070} step={1}/>
          {port && snapshot.example && <button className="kd-button" type="button" onClick={() => void run(null)}><Activity size={16}/> Pakai contoh Pelabuhan Kendal</button>}
          {port && scenarioKind === "project" && snapshot.example?.schedule && <>
            <button className="kd-button" type="button" onClick={() => loadPortTest()}>Isi asumsi uji Pelabuhan Kendal</button>
            {calibration && <button className="kd-button" type="button" onClick={() => loadPortTest(true)}>Uji Pelabuhan Kendal dengan rasio BPS</button>}
            {calibrationError && <p role="status">Referensi kalibrasi belum dapat dimuat.</p>}
          </>}
        </fieldset>
        {illustrative && <p className="km-message">{calibrated ? "Porsi NTB awal berasal dari proksi I-O Jawa Tengah. Belanja, FTE, upah, status UMKM, dan bobot wilayah masih berupa asumsi uji." :
          "Angka belanja, porsi nilai tambah, dan FTE pada uji ini adalah ilustrasi."} Tahun konstruksi awal dan operasi mengikuti kalender PH1 Pelabuhan Kendal.</p>}
        {presentationActive && horizon && Number(horizon) < portPreset.endYear && <p className="km-explain">Perhitungan memakai tahun kegiatan sampai {horizon}. Acuan lengkap dapat digunakan dengan memperpanjang horizon sampai {portPreset.endYear}.</p>}
        {presentationActive && horizon && Number(horizon) > portPreset.endYear && <p className="km-explain">Jadwal presentasi berhenti pada {portPreset.endYear}. Tambahkan baris operasi untuk menghitung dampak proyek pada tahun sesudahnya.</p>}
        {scenarioKind && <MicroInputs draft={micro} onChange={setMicro} enabled={includeMicro} onEnable={setIncludeMicro}/>}
        {scenarioKind && <p className="km-explain">Jadwal belanja di bawah dapat melengkapi simulasi. Gunakan metode operasi berbasis belanja hanya pada tahun yang belum dihitung sebagai dampak mikro.</p>}
        {scenarioKind && <IndirectInputs enabled={includeIndirect} draft={indirect} onEnable={setIncludeIndirect} onChange={setIndirect}
          calibrated={calibrated}/>}
        <PhaseRows title="Konstruksi" rows={construction} onChange={setConstruction} employment="Pekerjaan langsung (FTE-tahun)"
          onAdd={() => { const newRow = { ...initialRow, id: nextId.current++ }; setConstruction(rows => [...rows, newRow]); }}/>
        <PhaseRows title="Operasi" rows={operation} onChange={setOperation} employment="Pekerjaan langsung (FTE)" operatorOutput={presentationActive}
          onAdd={() => { const newRow = { ...initialRow, id: nextId.current++ }; setOperation(rows => [...rows, newRow]); }}/>
        <details className="km-sources" open={presentationActive || undefined}>
          <summary>Pengalihan kegiatan dan alternatif dana publik</summary>
          <p className="km-explain">Masukkan kegiatan ekonomi yang berpindah atau pekerjaan dari penggunaan dana alternatif bila ada bukti.</p>
          {counterfactual.map((row, index) => {
            const set = (key: keyof Omit<CounterRow, "id">, value: string) => setCounterfactual(rows =>
              rows.map(item => item.id === row.id ? { ...item, [key]: value } : item));
            return <div className="km-row" key={row.id}>
              <span className="km-row-label">Alternatif {index + 1}</span>
              <InputNumber label="Tahun pembanding" value={row.year} onChange={value => set("year", value)} min={2026} max={2070} step={1} required/>
              <InputNumber label="PDRB yang berpindah (Rp miliar)" value={row.displaced} onChange={value => set("displaced", value)}/>
              <InputNumber label="PDRB dari alternatif dana (Rp miliar)" value={row.alternative} onChange={value => set("alternative", value)}/>
              <InputNumber label="Pekerjaan operasi yang berpindah (FTE)" value={row.jobs} onChange={value => set("jobs", value)}/>
              <InputNumber label="Pekerjaan operasi dari alternatif (FTE)" value={row.alternativeOperation} onChange={value => set("alternativeOperation", value)}/>
              <InputNumber label="Konstruksi dari alternatif (FTE-tahun)" value={row.alternativeConstruction} onChange={value => set("alternativeConstruction", value)}/>
              <button className="kd-button km-icon-button" type="button" aria-label={"Hapus pembanding " + (index + 1)}
                onClick={() => setCounterfactual(rows => rows.filter(item => item.id !== row.id))}><Trash2 size={16}/></button>
            </div>;
          })}
          <button className="kd-button" type="button" disabled={counterfactual.length >= 40}
            onClick={() => { const newRow = { ...emptyCounter, id: nextId.current++ }; setCounterfactual(rows => [...rows, newRow]); }}><Plus size={16}/> Tambah tahun pembanding</button>
        </details>
        {error && <p className="km-message" role="alert">{error}</p>}
        <button className="kd-button kd-primary km-submit" disabled={running || (placementRequired && !placement) || locationInvalid}><Activity size={17}/>
          {running ? "Menghitung…" : scenarioKind ? "Jalankan simulasi" : "Jalankan simulasi makro"}</button>
      </form>
      <Sources rows={snapshot.sources}/>
    </>}
    {result && <div className="km-result" aria-live="polite">
      <div className="kd-section-head">
        <div><h3>Hasil proyeksi tahunan</h3><p>{result.status === "partial" ? "Hasil parsial" : "Hasil terhitung"}
          {result.scenario_origin === "built_in_example" ? " · Pelabuhan Kendal" : " · Asumsi usulan"}
          {featured ? " · Selisih pertama " + format(featured.pdrb_delta_real_idr_billion) + " Rp miliar pada " + featured.year : ""}</p></div>
        <div className="km-result-actions">
          <button className="kd-button" type="button" onClick={() => void replay()}><RotateCw size={16}/> Verifikasi replay</button>
          <a className="kd-button" href={endpoint + "/runs/" + encodeURIComponent(result.run_id) + "/export/json"} download>
            <ArrowDownToLine size={16}/> Unduh hasil JSON
          </a>
        </div>
      </div>
      {replayMessage && <p className="km-explain" role="status">{replayMessage}</p>}
      {resultIsStale && <p className="km-message" role="status">Input atau lokasi berubah. Jalankan kembali untuk hasil terbaru.</p>}
      {result.micro && <MicroResults result={result.micro}/>}
      <SeriesChart rows={result.years} label={scenarioLabel}/>
      <h4>PDRB dan pertumbuhan</h4>
      <YearTable rows={result.years} columns={scenarioKind === "policy" ? pdrbColumns.map(([key, label]) => [key, label.replace("proyek", "kebijakan")]) : pdrbColumns} label="Tabel PDRB tahunan"
        caption={"PDRB dalam Rp miliar ADHK " + (snapshot?.price_base_year ?? 2010) + "."}/>
      <h4>Tenaga kerja dan pengadaan</h4>
      <YearTable rows={result.years} columns={employmentColumns} label="Tabel tenaga kerja tahunan"
        caption="Pekerjaan konstruksi, operasi, dan pemasok dengan satuan masing-masing."/>
      <p className="km-explain">Tanda — menunjukkan hasil belum tersedia. FTE-tahun konstruksi mengukur beban kerja dalam satu tahun; FTE operasi mengukur posisi kerja ekuivalen penuh. Acuan pekerja dari Sakernas dan PDRB sektoral adalah proksi skala kegiatan. Acuan ini tidak dijumlahkan dengan FTE langsung.</p>
      {result.micro && <p className="km-explain">Pada tahun dampak mikro, belanja luar Kendal menunjukkan perubahan pengadaan dari luar wilayah untuk operasi, ditambah belanja konstruksi dari luar wilayah jika ada. Angka negatif menunjukkan pengurangan bersih.</p>}
      {!!result.limitations?.length && <details className="km-sources" open><summary>Batas dan asumsi hasil</summary>
        <ul>{result.limitations.map((limit, index) => <li key={index}>{limit}</li>)}</ul></details>}
      <p className="km-run">Run <code>{result.run_id}</code> · Model {result.model_version}</p>
    </div>}
  </section>;
}
