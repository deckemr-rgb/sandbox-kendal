"use client";

import { useEffect, useState } from "react";
import { IndirectImpact, type IndirectLayer, type IndirectResult } from "./IndirectImpact";
import { geographyArtifact, pdrbSource, phaseArtifacts, uniqueArtifacts, type MacroSource } from "./macro-evidence";
import type { PortCalibration } from "./port-calibration";
import type { PortImportSummary } from "./PortEvidenceImport";
import { EvidenceValue, type SourceEvidence } from "./SourceEvidence";
import "./macro-live.css";

export type ImpactMeasures = { pdrb_delta: number | null; construction_fte_years: number | null; operation_fte: number | null };
type Region = ImpactMeasures & { id: string; name: string; district_id?: string; weight: number };
type RegionalYear = { year: number; county: ImpactMeasures; unallocated: ImpactMeasures; districts: Region[]; villages: Region[] };
export type LiveImpact = {
  scenario_origin: string; status: string; price_base_year: number;
  input: { scenario_name?: string; scenario_kind?: "project" | "policy"; context?: { longitude: number; latitude: number };
    construction?: {year: number; evidence_note?: string | null}[]; operation?: {year: number; evidence_note?: string | null}[];
    calibration_profile?: string; counterfactual_mode?: "require_explicit";
    indirect?: {evidence_note?: string; distribution?: {id: string}[]} };
  years: { year: number; growth_delta_pp: number | null }[];
  sources?: MacroSource[];
  spatial?: { method: "footprint" | "point" | "countywide" | "unlocated"; years: RegionalYear[] };
  indirect?: IndirectResult;
  port_calibration?: PortCalibration;
  port_import?: PortImportSummary[];
};

const storageKey = "kendal:live-macro-impact:v2";
const legacyStorageKey = "kendal:live-macro-impact:v1";
const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
const number = (value?: number | null) => value == null ? "—" : formatter.format(value);
const methods = {
  footprint: "Dampak langsung dibagi menurut porsi luas tapak di setiap desa, lalu dijumlahkan ke kecamatan.",
  point: "Dampak langsung skenario titik dicatat pada desa yang memuat titik intervensi dan kecamatannya.",
  countywide: "Skenario berlaku untuk seluruh kabupaten. Sebaran kecamatan dan desa memerlukan lokasi atau dasar pembagian.",
  unlocated: "Tapak belum dapat dialokasikan ke batas daratan yang tersedia, termasuk tapak lepas pantai atau batas yang bertumpang tindih.",
};

const metrics = {
  pdrb_delta: { title: "Selisih PDRB", formula: "Nilai tambah langsung konstruksi dan operasi dikurangi dampak kegiatan yang berpindah dan alternatif dana publik.", gap: "Perlu belanja atau keluaran, porsi Kendal, dan rasio nilai tambah pada fase terkait.", phase: "both" },
  growth_delta_pp: { title: "Selisih pertumbuhan", formula: "Selisih pertumbuhan PDRB dengan proyek dan pertumbuhan PDRB tanpa proyek, dalam poin persentase.", gap: "Perlu seri PDRB yang dapat dihitung pada tahun terkait dan tahun sebelumnya.", phase: "both" },
  construction_fte_years: { title: "Pekerjaan konstruksi neto", formula: "FTE-tahun konstruksi langsung dikurangi FTE-tahun dari penggunaan dana alternatif.", gap: "Perlu jumlah FTE-tahun konstruksi dari pengusul atau catatan tenaga kerja proyek.", phase: "construction" },
  operation_fte: { title: "Pekerjaan operasi neto", formula: "Perubahan FTE operasi langsung dikurangi pekerjaan yang berpindah dan pekerjaan dari alternatif dana publik.", gap: "Perlu jumlah FTE operasi dari pengusul atau catatan tenaga kerja proyek.", phase: "operation" },
} as const;

function directEvidence(result: LiveImpact, year: number, metric: keyof typeof metrics, value: number | null | undefined,
  region = "Kabupaten Kendal", method?: keyof typeof methods): SourceEvidence {
  const { title, formula, gap, phase } = metrics[metric];
  const regional = method && region !== "Kabupaten Kendal";
  const regionalNote = region === "Belum teralokasi" ? "Bagian di luar bobot lokasi atau pengurang tingkat kabupaten."
    : regional ? `${methods[method]} Angka setempat memakai dampak langsung sebelum pengurang kabupaten.` : "";
  const artifacts = uniqueArtifacts([
    ...(metric === "growth_delta_pp" ? [pdrbSource(result.sources), ...phaseArtifacts(result, year - 1)] : []),
    ...(metric === "pdrb_delta" || metric === "growth_delta_pp" ? phaseArtifacts(result, year, phase) : []),
    ...(regional ? [geographyArtifact] : []),
  ]);
  return { title: `${title} · ${region} · ${year}`, kind: value == null ? "missing" : "calculation", artifacts,
    note: [value == null ? gap : regional ? "Nilai diturunkan dari asumsi kegiatan dan lokasi skenario." : `${formula} Dasar kegiatan mengikuti asumsi skenario.`,
      value == null && result.input.counterfactual_mode === "require_explicit" ? "Dampak neto juga memerlukan nilai pembanding kegiatan yang berpindah dan alternatif penggunaan dana." : "", regionalNote].filter(Boolean).join(" ") };
}

export function rememberLiveImpact(result: LiveImpact) {
  if (!result.spatial && !result.indirect) return;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ scenario_origin: result.scenario_origin, status: result.status,
      price_base_year: result.price_base_year, input: result.input, sources: result.sources,
      years: result.years.map(({year, growth_delta_pp}) => ({year, growth_delta_pp})), spatial: result.spatial, indirect: result.indirect,
      port_calibration: result.port_calibration, port_import: result.port_import }));
  } catch { /* Preview remains available on the simulation page. */ }
}

const hasSignal = (row: RegionalYear) => Object.values(row.county).some(value => value !== 0);

export function LiveMacroImpact({ result, pending, message, inCalculator = false, example = false, onIndirectLayer, showIndirect, calibration }: {
  result?: LiveImpact; pending?: boolean; message?: string; inCalculator?: boolean; example?: boolean;
  onIndirectLayer?: (layer?: IndirectLayer) => void; showIndirect?: boolean;
  calibration?: PortCalibration;
}) {
  const [selectedYear, setSelectedYear] = useState<number>();
  const [district, setDistrict] = useState("");
  const spatial = result?.spatial;
  const row = spatial?.years.find(item => item.year === selectedYear) ?? spatial?.years.find(hasSignal) ?? spatial?.years[0];
  const growth = result?.years.find(item => item.year === row?.year);
  const regions = row?.districts ?? [];
  const filter = regions.some(item => item.id === district) ? district : "";
  const measure = (metric: keyof typeof metrics, value: number | null | undefined, region?: string) => result && row &&
    <EvidenceValue evidence={directEvidence(result, row.year, metric, value, region, spatial?.method)}>{number(value)}</EvidenceValue>;
  const cells = (item: ImpactMeasures, region: string) => <>
    <td>{measure("pdrb_delta", item.pdrb_delta, region)}</td>
    <td>{measure("construction_fte_years", item.construction_fte_years, region)}</td>
    <td>{measure("operation_fte", item.operation_fte, region)}</td>
  </>;
  const weight = (value: number | null, region: string) => row && spatial && <EvidenceValue evidence={{
    title: `Bobot lokasi · ${region} · ${row.year}`, kind: value === null ? "missing" : "calculation",
    note: methods[spatial.method], artifacts: [geographyArtifact],
  }}>{number(value)}{value !== null && "%"}</EvidenceValue>;
  const label = example ? "Pelabuhan Kendal · acuan PH1" : inCalculator ? "Pratinjau simulasi terakhir" : "Dampak makro langsung";
  return <section className="live-macro" aria-label={label}>
    <h3>{inCalculator && !example ? `${label} di tab ini` : label}</h3>
    {pending && <p role="status">Memperbarui dampak ekonomi…</p>}
    {!row && !pending && <p role="status">{message ?? "Isi asumsi ekonomi untuk melihat perubahan PDRB dan pekerjaan di sini."}</p>}
    {row && result && spatial && <>
      <p>{result.input.scenario_name || (result.scenario_origin === "built_in_example" ? "Pelabuhan Kendal · data kajian" : "Asumsi skenario")}
        {result.status === "partial" && " · hasil parsial"}</p>
      {example && <p className="live-macro-note">Kalender kegiatan dari studi kelayakan dan baseline dari BPS. Dampak muncul setelah input yang dibutuhkan tersedia. <a href="/atlas/simulasi#simulasi-makro">Buka dasar angka dan asumsi</a></p>}
      <div className="live-macro-select">
        <label>Tahun dampak wilayah<select value={row.year} onChange={event => setSelectedYear(Number(event.target.value))}>
          {spatial.years.map(item => <option key={item.year}>{item.year}</option>)}
        </select></label>
        {regions.length > 1 && <label>Kecamatan<select value={filter} onChange={event => setDistrict(event.target.value)}>
          <option value="">Semua kecamatan terdampak</option>{regions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
      </div>
      <dl className="live-macro-kpis">
        <div><dt>Selisih PDRB · Rp miliar ADHK {result.price_base_year}</dt><dd>{measure("pdrb_delta", row.county.pdrb_delta)}</dd></div>
        <div><dt>Selisih pertumbuhan · poin persentase</dt><dd>{measure("growth_delta_pp", growth?.growth_delta_pp)}</dd></div>
        <div><dt>Pekerjaan konstruksi neto · FTE-tahun</dt><dd>{measure("construction_fte_years", row.county.construction_fte_years)}</dd></div>
        <div><dt>Pekerjaan operasi neto · FTE</dt><dd>{measure("operation_fte", row.county.operation_fte)}</dd></div>
      </dl>
      <p>{methods[spatial.method]} Pergeseran kegiatan dan asumsi alternatif anggaran dicatat pada baris belum teralokasi.</p>
      <div className="live-macro-scroll" role="region" tabIndex={0} aria-label="Tabel dampak kecamatan dan desa"><table>
        <thead><tr><th scope="col">Wilayah</th><th scope="col">Bobot</th><th scope="col">Δ PDRB · Rp miliar</th>
          <th scope="col">Konstruksi · FTE-tahun</th><th scope="col">Operasi · FTE</th></tr></thead>
        <tbody>{regions.filter(item => !filter || item.id === filter).map(item => <tr key={item.id} className="live-macro-district">
          <th scope="row">Kecamatan {item.name}</th><td>{weight(item.weight * 100, `Kecamatan ${item.name}`)}</td>{cells(item, `Kecamatan ${item.name}`)}</tr>)}
        {row.villages.filter(item => !filter || item.district_id === filter).map(item => <tr key={item.id}>
          <th scope="row">Desa/kel. {item.name}</th><td>{weight(item.weight * 100, `Desa/kel. ${item.name}`)}</td>{cells(item, `Desa/kel. ${item.name}`)}</tr>)}
        <tr><th scope="row">Belum teralokasi</th><td>{weight(null, "Belum teralokasi")}</td>{cells(row.unallocated, "Belum teralokasi")}</tr></tbody>
      </table></div>
      <p className="live-macro-note">Angka per wilayah merupakan estimasi dampak langsung skenario. FTE menunjukkan beban kerja ekuivalen penuh. Angka bertanda — membutuhkan data tambahan.</p>
    </>}
    {(showIndirect || result?.indirect || calibration) && <IndirectImpact years={result?.indirect?.years} activeYear={row?.year} imports={result?.port_import}
      note={result?.input.indirect?.evidence_note} onLayer={onIndirectLayer} calibration={calibration ?? result?.port_calibration}
      calibrated={Boolean(result?.input.calibration_profile)}/>}
    {row && !inCalculator && <a href="/atlas/kalkulator-makro#simulasi-terakhir">Buka hasil di Kalkulator Makro</a>}
  </section>;
}

type LinkedImpactState = { kind: "pending" | "unavailable" } | { kind: "example" | "session"; result: LiveImpact };

function isFormerPortExample(result: LiveImpact) {
  if (result.port_import?.length) return false;
  const name = result.input.scenario_name?.toLowerCase();
  return result.scenario_origin === "built_in_example" || Boolean(name?.startsWith("pelabuhan kendal") &&
    /asumsi uji ilustratif|skenario presentasi ph1/.test(name));
}

export function LinkedMacroImpact({ loadExample }: { loadExample: (signal: AbortSignal) => Promise<LiveImpact> }) {
  const [state, setState] = useState<LinkedImpactState>({ kind: "pending" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    try {
      const current = sessionStorage.getItem(storageKey);
      const saved = current ?? sessionStorage.getItem(legacyStorageKey);
      const result = saved ? JSON.parse(saved) as LiveImpact : null;
      if (result?.input && Array.isArray(result.years) && (result.spatial || result.indirect) && (current || !isFormerPortExample(result))) {
        setState({ kind: "session", result });
        return;
      }
    } catch { /* The built-in preview works without session storage. */ }

    const controller = new AbortController();
    loadExample(controller.signal).then(result => {
      if (!controller.signal.aborted) setState({ kind: "example", result });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ kind: "unavailable" });
    });
    return () => controller.abort();
  }, [attempt, loadExample]);

  return <div id="simulasi-terakhir"><LiveMacroImpact result={"result" in state ? state.result : undefined}
    inCalculator example={state.kind !== "session"} pending={state.kind === "pending"}
    message="Pratinjau PH1 belum tersedia."/>
    {state.kind === "unavailable" && <button type="button" onClick={() => {
      setState({ kind: "pending" }); setAttempt(value => value + 1);
    }}>Muat ulang pratinjau PH1</button>}
    <p><a href="/atlas/simulasi">Buka Simulasi proyek dan kebijakan</a></p>
  </div>;
}
