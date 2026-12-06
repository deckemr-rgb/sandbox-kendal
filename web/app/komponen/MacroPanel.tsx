"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Activity, ArrowDownToLine, BarChart3, Database, Plus, RotateCw, Trash2 } from "lucide-react";
import { emptyMicro, microInput, MicroInputs, MicroResults, type MicroResult } from "../atlas/simulasi/micro";
import { buildPortPresentation, portEvidenceSources, portPresentationName } from "../atlas/simulasi/port-presentation";
import type { RegionalDistribution } from "../katalog/spatial";
import { LiveMacroImpact, rememberLiveImpact, type LiveImpact } from "./LiveMacroImpact";
import { labourSource, pdrbSource, phaseArtifacts, uniqueArtifacts, type MacroSource } from "./macro-evidence";
import { emptyIndirect, indirectInput, IndirectInputs } from "./IndirectInputs";
import type { IndirectLayer } from "./IndirectImpact";
import type { PortCalibration } from "./port-calibration";
import { PortEvidenceImport, type ImportKind, type PortImports, type PortImportSummary } from "./PortEvidenceImport";
import { PortPresentationEvidence } from "./PortPresentationEvidence";
import { EvidenceRegion, EvidenceValue, evidenceHref, type SourceEvidence } from "./SourceEvidence";
import "./macro-panel.css";

const endpoint = "/api/v3/kendal/macro";
const importStorageKey = "kendal:port-evidence-imports:v1";
const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
type Numeric = number | string | null;
type Source = MacroSource & { status?: string; released_at?: string; revision_at?: string; geography?: string };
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
type DraftRow = { id: number; year: string; spend: string; local: string; va: string; labor: string; evidence?: string; sourcedYear?: boolean };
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
  return { ...initialRow, id, year: String(row.year), spend: String(row.spend_real_idr_billion), evidence: row.evidence_note, sourcedYear: true };
}

const defaultPortConstruction = portPreset.construction.map((row, index) => portPhaseDraft(row, index + 1));
const defaultPortOperation = portPreset.operation.map((row, index) => portPhaseDraft(row, index + 1 + defaultPortConstruction.length));
const nextPortId = 1 + defaultPortConstruction.length + defaultPortOperation.length;

async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    const message = body?.message || body?.detail?.message || (typeof body?.detail === "string" ? body.detail : "");
    throw new Error(message || (response.status >= 500 ? "Layanan simulasi belum merespons." : "Periksa kembali input simulasi."));
  }
  return body as T;
}

function InputNumber({ label, value, onChange, min = 0, max, step = "any", required, evidence }: {
  label: string; value: string; onChange: (value: string) => void; min?: number; max?: number;
  step?: string | number; required?: boolean; evidence?: SourceEvidence;
}) {
  const field = <label>{label}<input type="number" value={value} onChange={event => onChange(event.target.value)}
    min={min} max={max} step={step} required={required} inputMode={step === 1 ? "numeric" : "decimal"}/></label>;
  return evidence ? <div className="km-sourced-input">{field}<EvidenceValue evidence={evidence}>Lihat sumber</EvidenceValue></div> : field;
}

function PhaseRows({ title, rows, onChange, onAdd, employment, operatorOutput = false }: {
  title: string; rows: DraftRow[]; onChange: (rows: DraftRow[]) => void; onAdd: () => void; employment: string; operatorOutput?: boolean;
}) {
  return <fieldset className="km-fieldset">
    <legend>{title}</legend>
    {operatorOutput && <p className="km-explain">Keluaran kotor mengikuti volume dan tarif model FS. Isi porsi yang masuk Kendal dan porsi nilai tambah bila data pengadaan dan biaya tersedia.</p>}
    {rows.map((row, index) => {
      const set = (key: "year" | "spend" | "local" | "va" | "labor", value: string) => onChange(rows.map(item => {
        if (item.id !== row.id) return item;
        return {...item, [key]: value, evidence: key === "year" || key === "spend" ? undefined : item.evidence,
          sourcedYear: key === "year" ? false : item.sourcedYear};
      }));
      const phaseSource = operatorOutput ? portEvidenceSources.operation : portEvidenceSources.capex;
      const yearEvidence: SourceEvidence | undefined = row.sourcedYear ? {title: `Jadwal ${title.toLowerCase()} PH1 · ${row.year}`,
        kind: "source", artifacts: [phaseSource], note: "Tahun pada kalender perencanaan tahap Aktivasi."} : undefined;
      const spendEvidence: SourceEvidence | undefined = row.evidence ? {title: `${operatorOutput ? "Keluaran operator" : "Belanja konstruksi"} · PH1 · ${row.year}`,
        kind: "calculation", artifacts: [phaseSource, portEvidenceSources.pdrb, portEvidenceSources.escalation], note: row.evidence} : undefined;
      return <div className="km-row" key={row.id}>
        <span className="km-row-label">{title} {index + 1}</span>
        <InputNumber label={"Tahun " + title.toLowerCase() + " " + (index + 1)} value={row.year}
          onChange={value => set("year", value)} min={2026} max={2070} step={1} required evidence={yearEvidence}/>
        <InputNumber label={(operatorOutput ? "Keluaran operator " : "Belanja riil " + title.toLowerCase() + " ") + (index + 1) + " (Rp miliar)"} value={row.spend}
          onChange={value => set("spend", value)} required evidence={spendEvidence}/>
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

function SeriesChart({ result, label }: { result: Simulation; label: string }) {
  const series = result.years.filter(row => row.pdrb_without_real_idr_billion != null || row.pdrb_with_real_idr_billion != null);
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
  const firstYear = series[0].year;
  const lastYear = series.at(-1)!.year;
  return <EvidenceRegion className="km-chart" label="Lihat sumber grafik" evidence={{
    title: `Proyeksi PDRB Kendal · ${firstYear}–${lastYear}`, kind: "calculation",
    artifacts: uniqueArtifacts([pdrbSource(result.sources), ...series.filter(row => row.pdrb_with_real_idr_billion != null)
      .flatMap(row => phaseArtifacts(result, row.year))]),
    note: `Garis tanpa ${label} menerapkan laju pertumbuhan skenario pada PDRB riil terakhir dari BPS. Garis dengan ${label} menambahkan selisih nilai tambah bersih pada masing-masing tahun yang memiliki input cukup.`,
  }}>
    <div className="km-chart-legend"><span className="km-base">Tanpa {label}</span><span className="km-project">Dengan {label}</span></div>
    <svg role="img" aria-label="Grafik proyeksi PDRB riil tahunan. Angka lengkap tersedia pada tabel." viewBox="0 0 600 153">
      <path d="M15 132H585 M15 81H585 M15 29H585" stroke="#dbe7e3" fill="none"/>
      <path d={path("pdrb_without_real_idr_billion")} stroke="#4d6a83" strokeWidth="2.5" strokeDasharray="6 4" fill="none"/>
      <path d={path("pdrb_with_real_idr_billion")} stroke="#13745e" strokeWidth="3" fill="none"/>
    </svg>
    <div className="km-years"><span>{firstYear}</span><span>{lastYear}</span></div>
  </EvidenceRegion>;
}

type YearMeasure = Exclude<keyof YearResult, "year">;
const pdrbColumns: readonly [YearMeasure, string][] = [
  ["pdrb_without_real_idr_billion", "PDRB tanpa proyek"], ["pdrb_with_real_idr_billion", "PDRB dengan proyek"],
  ["pdrb_delta_real_idr_billion", "Selisih PDRB"], ["growth_without_pct", "Tumbuh tanpa (%)"],
  ["growth_with_pct", "Tumbuh dengan (%)"], ["growth_delta_pp", "Selisih laju (p.p.)"],
];
const employmentColumns: readonly [YearMeasure, string][] = [
  ["construction_direct_fte_years", "Konstruksi langsung (FTE-tahun)"], ["construction_net_fte_years", "Konstruksi bersih (FTE-tahun)"],
  ["operation_direct_fte", "Operasi langsung (FTE)"], ["operation_net_fte", "Operasi bersih (FTE)"],
  ["construction_workers_benchmark", "Acuan pekerja konstruksi (orang ekuivalen)"],
  ["operation_workers_benchmark", "Acuan pekerja operasi (orang ekuivalen)"],
  ["supplier_fte", "Pemasok (FTE)"], ["local_hires", "Rekrutmen warga Kendal (orang)"],
  ["leakage_real_idr_billion", "Belanja luar Kendal (Rp miliar)"],
];

const resultMethods: Record<YearMeasure, {formula: string; gap: string; phase?: "construction" | "operation" | "both"; baseline?: boolean; labour?: boolean}> = {
  pdrb_without_real_idr_billion: {formula: "PDRB ADHK tahun terakhir dari BPS yang ditumbuhkan dengan laju skenario pembanding.", gap: "Perlu PDRB ADHK terakhir dan laju skenario.", baseline: true},
  pdrb_with_real_idr_billion: {formula: "Proyeksi PDRB tanpa intervensi ditambah selisih nilai tambah bersih skenario.", gap: "Perlu nilai tambah dan dampak pembanding yang terhitung.", baseline: true, phase: "both"},
  pdrb_delta_real_idr_billion: {formula: "Nilai tambah langsung konstruksi dan operasi dikurangi nilai tambah yang berpindah dan alternatif dana publik.", gap: "Perlu belanja atau keluaran, porsi Kendal, dan rasio nilai tambah pada kegiatan terkait.", phase: "both"},
  growth_without_pct: {formula: "Perubahan PDRB riil tanpa intervensi terhadap tahun sebelumnya, dibagi PDRB skenario tahun sebelumnya.", gap: "Perlu PDRB riil tanpa intervensi pada dua tahun berturut.", baseline: true},
  growth_with_pct: {formula: "Perubahan PDRB riil dengan intervensi terhadap tahun sebelumnya, dibagi PDRB skenario tahun sebelumnya.", gap: "Perlu PDRB riil dengan intervensi pada dua tahun berturut.", baseline: true, phase: "both"},
  growth_delta_pp: {formula: "Laju pertumbuhan PDRB riil dengan intervensi dikurangi laju dari kondisi pembanding, dalam poin persentase.", gap: "Perlu kedua laju pertumbuhan pada tahun terkait.", baseline: true, phase: "both"},
  construction_direct_fte_years: {formula: "Beban kerja langsung pada jadwal konstruksi yang diisikan pengusul, dalam ekuivalen pekerja penuh selama satu tahun.", gap: "Perlu FTE-tahun konstruksi atau catatan beban kerja terkait."},
  construction_net_fte_years: {formula: "FTE-tahun konstruksi langsung dikurangi FTE-tahun dari alternatif dana publik.", gap: "Perlu FTE-tahun konstruksi dan data penggunaan dana alternatif."},
  operation_direct_fte: {formula: "Pekerjaan operasi langsung dari jadwal operasi atau kondisi dengan intervensi pada input mikro.", gap: "Perlu FTE operasi pada kegiatan terkait."},
  operation_net_fte: {formula: "Perubahan FTE operasi dikurangi pekerjaan yang berpindah dan pekerjaan alternatif dana publik.", gap: "Perlu FTE operasi dan data pembanding pekerjaan."},
  construction_workers_benchmark: {formula: "Nilai tambah konstruksi dikalikan rasio jumlah penduduk bekerja dari Sakernas terhadap PDRB sektor konstruksi.", gap: "Perlu nilai tambah konstruksi dan intensitas pekerja sektoral.", baseline: true, labour: true, phase: "construction"},
  operation_workers_benchmark: {formula: "Nilai tambah operasi dikalikan rasio jumlah penduduk bekerja dari Sakernas terhadap PDRB sektor operasi.", gap: "Perlu nilai tambah operasi dan intensitas pekerja sektoral. Tahun yang menggunakan pendekatan mikro memakai FTE pada input mikro.", baseline: true, labour: true, phase: "operation"},
  supplier_fte: {formula: "FTE dari pemasok pada cakupan proyek.", gap: "Perlu data tenaga kerja pemasok yang terkait kontrak proyek."},
  local_hires: {formula: "Jumlah pekerja yang direkrut dan berdomisili di Kendal.", gap: "Perlu data rekrutmen dan domisili pekerja proyek."},
  leakage_real_idr_billion: {formula: "Belanja konstruksi dan operasi ke luar Kendal, memakai porsi belanja luar wilayah atau perubahan pembelian antarwilayah dari input mikro.", gap: "Perlu belanja dan porsi Kendal atau pembelian luar wilayah dari data mikro.", phase: "both"},
};

function yearlyEvidence(result: Simulation, row: YearResult, key: YearMeasure, title: string): SourceEvidence {
  const {formula, gap, phase, baseline, labour} = resultMethods[key];
  const missing = format(row[key]) === "—";
  const growth = key === "growth_with_pct" || key === "growth_delta_pp";
  const needsCounterfactual = key === "pdrb_with_real_idr_billion" || key === "pdrb_delta_real_idr_billion" || growth;
  return {title: `${title} · Kabupaten Kendal · ${row.year}`, kind: missing ? "missing" : "calculation",
    note: [missing ? gap : formula,
      missing && needsCounterfactual && result.input.counterfactual_mode === "require_explicit" ? "Lengkapi pembanding kegiatan yang berpindah dan penggunaan dana alternatif." : ""].filter(Boolean).join(" "),
    artifacts: uniqueArtifacts([...(baseline ? [pdrbSource(result.sources)] : []), ...(labour ? [labourSource(result.sources)] : []),
      ...(phase ? phaseArtifacts(result, row.year, phase) : []), ...(growth ? phaseArtifacts(result, row.year - 1) : [])]),
  };
}

function YearTable({ result, columns, label, caption }: {
  result: Simulation; columns: readonly [YearMeasure, string][]; label: string; caption: string;
}) {
  return <div className="km-scroll" tabIndex={0} role="region" aria-label={label}>
    <table><caption>{caption}</caption><thead><tr>
      <th scope="col">Tahun</th>{columns.map(([key, title]) => <th key={key} scope="col">{title}</th>)}
    </tr></thead><tbody>
      {result.years.map(row => <tr key={row.year}><th scope="row">{row.year}</th>
        {columns.map(([key, title]) => <td key={key}><EvidenceValue evidence={yearlyEvidence(result, row, key, title)}>{format(row[key])}</EvidenceValue></td>)}
      </tr>)}
    </tbody></table>
  </div>;
}
function Sources({ rows }: { rows: Source[] }) {
  if (!rows.length) return null;
  return <details className="km-sources"><summary>Sumber data dan periode</summary>
    <ul>{rows.map(source => <li key={source.id}>
      {evidenceHref(source.url ?? undefined) ? <a href={evidenceHref(source.url ?? undefined)} target="_blank" rel="noreferrer">{source.title}</a> : <strong>{source.title}</strong>}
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
  const [counterfactual, setCounterfactual] = useState<CounterRow[]>([]);
  const [includeMicro, setIncludeMicro] = useState(Boolean(scenarioKind) && !portPresentation);
  const [micro, setMicro] = useState(emptyMicro);
  const [includeIndirect, setIncludeIndirect] = useState(false);
  const [indirect, setIndirect] = useState(emptyIndirect);
  const [presentationActive, setPresentationActive] = useState(portPresentation);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Simulation>();
  const [resultSignature, setResultSignature] = useState("");
  const [replayMessage, setReplayMessage] = useState("");
  const [calibration, setCalibration] = useState<PortCalibration>();
  const [calibrationError, setCalibrationError] = useState(false);
  const [useCalibration, setUseCalibration] = useState(false);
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

  function loadPortPresentation() {
    setPresentationActive(true);
    setUseCalibration(false);
    setSectorId(portPreset.payload.sector_id);
    setIncludeMicro(false);
    setMicro(emptyMicro);
    setIncludeIndirect(false);
    setIndirect(emptyIndirect);
    setConstruction(defaultPortConstruction);
    setOperation(defaultPortOperation);
    setCounterfactual([]);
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
  const calibrationId = calibration?.id;
  const calibrated = Boolean(port && useCalibration && includeIndirect && calibrationId);
  const activeMicro = includeMicro && inHorizon(micro.year);
  const portEvidence = acceptsPortImport && (imports.suppliers || imports.payroll) ? {
    suppliers: imports.suppliers?.id, sme: imports.sme?.id, payroll: imports.payroll?.id,
  } : undefined;
  const exampleBody = { ...base, example_id: snapshot?.example?.id ?? "pelabuhan-kendal",
    ...(scenarioKind ? {context, spatial: distribution, end_year: optional(horizon), port_evidence: portEvidence} : {}) };
  const body = {
      ...base, project_type: projectType, end_year: optional(horizon), scenario_kind: scenarioKind,
       scenario_name: presentationActive ? portPresentationName : scenarioKind ? projectName?.trim() || undefined : undefined,
       counterfactual_mode: presentationActive ? portPreset.payload.counterfactual_mode : undefined,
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
        {snapshot.employment && <p>Baseline tenaga kerja BPS {snapshot.employment.year} · <EvidenceValue evidence={{
          title: `Penduduk bekerja · Kabupaten Kendal · ${snapshot.employment.period}`, kind: "source", artifacts: [labourSource(snapshot.sources)],
        }}>{format(snapshot.employment.employed)}</EvidenceValue> orang bekerja.</p>}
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
          <div className="km-sourced-input"><label>Pertumbuhan tanpa {scenarioLabel}<select value={growth} onChange={event => setGrowth(event.target.value as Growth)}>
            {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>
              {label} · {format(snapshot.baseline.growth_rate_pct?.[key as Growth])}%
            </option>)}
          </select></label><EvidenceValue evidence={{title: `Asumsi laju pertumbuhan ${labels[growth].toLowerCase()}`,
            kind: "scenario", artifacts: [pdrbSource(snapshot.sources)],
            note: "Laju untuk proyeksi pembanding dihitung dari perubahan tahunan PDRB riil BPS. Skenario rendah memakai laju minimum, dasar memakai median, dan tinggi memakai laju maksimum dari histori pada snapshot.",
          }}>Lihat sumber</EvidenceValue></div>
          <InputNumber label="Tahun akhir proyeksi (opsional)" value={horizon} onChange={setHorizon} min={2026} max={2070} step={1}/>
          {port && snapshot.example && <button className="kd-button" type="button" onClick={() => void run(null)}><Activity size={16}/> Pakai contoh Pelabuhan Kendal</button>}
        </fieldset>
        {presentationActive && horizon && Number(horizon) < portPreset.endYear && <p className="km-explain">Perhitungan memakai tahun kegiatan sampai {horizon}. Acuan lengkap dapat digunakan dengan memperpanjang horizon sampai {portPreset.endYear}.</p>}
        {presentationActive && horizon && Number(horizon) > portPreset.endYear && <p className="km-explain">Jadwal presentasi berhenti pada {portPreset.endYear}. Tambahkan baris operasi untuk menghitung dampak proyek pada tahun sesudahnya.</p>}
        {scenarioKind && <MicroInputs draft={micro} onChange={setMicro} enabled={includeMicro} onEnable={setIncludeMicro}/>}
        {scenarioKind && <p className="km-explain">Jadwal belanja di bawah dapat melengkapi simulasi. Gunakan metode operasi berbasis belanja hanya pada tahun yang belum dihitung sebagai dampak mikro.</p>}
        {scenarioKind && <>
          {port && includeIndirect && calibration && <label className="km-indirect-toggle">
            <input type="checkbox" checked={useCalibration} onChange={event => setUseCalibration(event.target.checked)}/>
            Gunakan rasio nilai tambah pemasok dari BPS Jawa Tengah
          </label>}
          {port && includeIndirect && calibrationError && <p role="status">Referensi rasio BPS belum dapat dimuat.</p>}
          <IndirectInputs enabled={includeIndirect} draft={indirect} onEnable={setIncludeIndirect} onChange={setIndirect}
            calibrated={calibrated}/>
        </>}
        <PhaseRows title="Konstruksi" rows={construction} onChange={setConstruction} employment="Pekerjaan langsung (FTE-tahun)"
          onAdd={() => { const newRow = { ...initialRow, id: nextId.current++ }; setConstruction(rows => [...rows, newRow]); }}/>
        <PhaseRows title="Operasi" rows={operation} onChange={setOperation} employment="Pekerjaan langsung (FTE)" operatorOutput={presentationActive}
          onAdd={() => { const newRow = { ...initialRow, id: nextId.current++ }; setOperation(rows => [...rows, newRow]); }}/>
        <details className="km-sources" open={presentationActive || undefined}>
          <summary>Pengalihan kegiatan dan alternatif dana publik</summary>
          <p className="km-explain">Masukkan nilai kegiatan yang berpindah dan penggunaan dana alternatif bila datanya tersedia. Asumsi yang Anda masukkan berlaku untuk skenario ini.</p>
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
          {featured && <> · Selisih pertama <EvidenceValue evidence={yearlyEvidence(result, featured, "pdrb_delta_real_idr_billion", "Selisih pertama PDRB")}>
            {format(featured.pdrb_delta_real_idr_billion)}</EvidenceValue> Rp miliar pada {featured.year}</>}</p></div>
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
      <SeriesChart result={result} label={scenarioLabel}/>
      <h4>PDRB dan pertumbuhan</h4>
      <YearTable result={result} columns={scenarioKind === "policy" ? pdrbColumns.map(([key, label]) => [key, label.replace("proyek", "kebijakan")]) : pdrbColumns} label="Tabel PDRB tahunan"
        caption={"PDRB dalam Rp miliar ADHK " + (snapshot?.price_base_year ?? 2010) + "."}/>
      <h4>Tenaga kerja dan pengadaan</h4>
      <YearTable result={result} columns={employmentColumns} label="Tabel tenaga kerja tahunan"
        caption="Pekerjaan konstruksi, operasi, dan pemasok dengan satuan masing-masing."/>
      <p className="km-explain">Tanda — menunjukkan hasil belum tersedia. FTE-tahun konstruksi mengukur beban kerja dalam satu tahun; FTE operasi mengukur posisi kerja ekuivalen penuh. Acuan pekerja dari Sakernas dan PDRB sektoral adalah proksi skala kegiatan. Acuan ini tidak dijumlahkan dengan FTE langsung.</p>
      {result.micro && <p className="km-explain">Pada tahun dampak mikro, belanja luar Kendal menunjukkan perubahan pengadaan dari luar wilayah untuk operasi, ditambah belanja konstruksi dari luar wilayah jika ada. Angka negatif menunjukkan pengurangan bersih.</p>}
      {!!result.limitations?.length && <details className="km-sources" open><summary>Batas dan asumsi hasil</summary>
        <ul>{result.limitations.map((limit, index) => <li key={index}>{limit}</li>)}</ul></details>}
      <p className="km-run">Run <code>{result.run_id}</code> · Model {result.model_version}</p>
    </div>}
  </section>;
}
