"use client";

import { useMemo, useState } from "react";
import { Crosshair, LineChart, MapPin, Table2 } from "lucide-react";
import { amount, geoLabel, phaseLabel, priceLabel, reasonLabel, scenarioLabel, statusLabel, type Bundle, type Catalog, type Point } from "./model";

export type Inspect = (point: Point, ref?: string) => void;
export const palette = ["#2454d3", "#a14b16", "#087768", "#7b4695", "#a22352", "#476717", "#435a79"];
const intervalLabels: Record<string, string> = { scenario: "Rentang skenario", projection: "Interval proyeksi", parameter: "Interval parameter" };

export function metricValue(point: Point, catalog: Catalog) {
  return amount(point.value, catalog[point.metric_id]?.display_decimals ?? 0, point.unit !== "tahun");
}

export function pointStatus(point: Point) {
  return [statusLabel(point.status), ...(point.reason_codes ?? (point.reason_code ? [point.reason_code] : [])).map(reasonLabel)].join(" · ");
}

export function readInterval(point: Point, catalog: Catalog) {
  if (!point.interval) return "";
  const { q10, q50, q90, kind } = point.interval;
  const d = catalog[point.metric_id]?.display_decimals ?? 0;
  return `${intervalLabels[kind] ?? statusLabel(kind)} · P10 ${amount(q10, d)} / P50 ${amount(q50, d)} / P90 ${amount(q90, d)}`;
}

export function MetricButton({ point, catalog, inspect, ref, children }: { point: Point; catalog: Catalog; inspect: Inspect; ref?: string; children?: React.ReactNode }) {
  return <button className="metric-link" type="button" onClick={() => inspect(point, ref)}>
    {children ?? catalog[point.metric_id]?.label ?? point.metric_id}
  </button>;
}

type Row = { point: Point; owner: string };
type Cell = { point?: Point; duplicate?: boolean };
type Track = { ref: string; label: string; color: string; entries: Map<number, Cell> };

const basis = (p: Point) => JSON.stringify([p.unit, p.price_basis ?? null]);
const groupKey = (p: Point) => p.beneficiary_group_id ?? "";
const sortValues = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
const scope = (p: Point) => p.phase_id ?? "";

export function SeriesView({ bundle, catalog, inspect }: { bundle: Bundle; catalog: Catalog; inspect: Inspect }) {
  const rows = useMemo(() => bundle.comparisons.flatMap(c => c.series.filter(p => Number.isInteger(p.year))
    .map(p => ({ point: p, owner: p.scenario_version_id ?? c.scenario_ref }))), [bundle]);
  const [metricChoice, setMetric] = useState("throughput");
  const [geoChoice, setGeo] = useState("33.24");
  const [phaseChoice, setPhase] = useState("");
  const [groupChoice, setGroup] = useState("");
  const [basisChoice, setBasis] = useState("");
  const [yearChoice, setYear] = useState("");
  const listed = sortValues(rows.map(({ point }) => point.metric_id));
  const metric = listed.includes(metricChoice) ? metricChoice : listed[0] ?? "";
  const positions = rows.filter(({ point }) => point.metric_id === metric);
  const geos = sortValues(positions.map(({ point }) => point.geography_id));
  const geo = geos.includes(geoChoice) ? geoChoice : geos.includes("33.24") ? "33.24" : geos[0] ?? "";
  const places = positions.filter(({ point }) => point.geography_id === geo);
  const phases = sortValues(places.map(({ point }) => scope(point)));
  const phase = phases.includes(phaseChoice) ? phaseChoice : phases[0] ?? "";
  const groups = sortValues(places.filter(({ point }) => scope(point) === phase).map(({ point }) => groupKey(point)));
  const group = groups.includes(groupChoice) ? groupChoice : groups[0] ?? "";
  const relevant = positions.filter(({ point }) => point.geography_id === geo && scope(point) === phase && groupKey(point) === group);
  const bases = [...new Map(relevant.map(({ point }) => [basis(point), [point.unit, point.price_basis] as const]))];
  const chosenBasis = bases.find(([key]) => key === basisChoice) ?? bases[0];
  const matching = relevant.filter(({ point }) => basis(point) === chosenBasis?.[0]);
  const baseline = bundle.scenarios.find(s => s.scenario_version_id === bundle.baseline_ref);
  const knownYears = matching.map(({ point }) => point.year!);
  const start = baseline?.start_year ?? Math.min(...knownYears);
  const end = baseline?.end_year ?? Math.max(...knownYears);
  const years = Number.isFinite(start) && end >= start && end - start <= 250
    ? Array.from({ length: end - start + 1 }, (_, i) => i + start) : [...new Set(knownYears)].sort((a, b) => a - b);
  const year = years.includes(+yearChoice) ? +yearChoice : years.includes(2033) ? 2033 : years[0];
  const refs = [...new Set([
    ...bundle.comparisons.map(c => c.scenario_ref),
    ...(matching.some(item => item.owner === bundle.baseline_ref) ? [bundle.baseline_ref] : []),
  ])];
  const tracks = refs.map((ref, i) => ({
    ref, color: palette[i % palette.length], label: scenarioLabel(bundle.scenarios, ref),
    entries: trackEntries(matching.filter(row => row.owner === ref)),
  }));
  const title = catalog[metric]?.label ?? metric;
  const selected = tracks.map(track => ({ ...track, focus: track.entries.get(year) }));
  const missing = "Nilai belum tersedia untuk kombinasi ini";
  return <section className="panel series-panel" aria-labelledby="series-title">
    <div className="section-pad section-heading">
      <div><p className="eyebrow"><LineChart size={15}/> LINTASAN KALENDER</p><h2 id="series-title">Seri tahunan</h2></div>
      <span className="pill">Kalender {Number.isFinite(start) ? `${start}–${end}` : "belum tersedia"}</span>
    </div>
    {!listed.length ? <div className="empty inner">Paket hasil belum memuat seri tahunan. Lihat indikator periode dan kesenjangan bukti.</div> : <>
      <div className="filters">
        <label>Metrik<select value={metric} onChange={e => { setMetric(e.target.value); setGroup(""); setBasis(""); }}>
          {listed.map(key => <option key={key} value={key}>{catalog[key]?.label ?? key}</option>)}</select></label>
        <label>Wilayah seri<select value={geo} onChange={e => { setGeo(e.target.value); setGroup(""); setBasis(""); }}>
          {geos.map(key => <option key={key} value={key}>{geoLabel(key)}</option>)}</select></label>
        <label>Fase seri<select value={phase} onChange={e => { setPhase(e.target.value); setGroup(""); setBasis(""); }}>
          {phases.map(key => <option key={key} value={key}>{phaseLabel(key)}</option>)}</select></label>
        <label>Tahun sorotan<select value={year ?? ""} onChange={e => setYear(e.target.value)}>
          {years.map(key => <option key={key}>{key}</option>)}</select></label>
        {groups.length > 1 && <label>Kelompok<select value={group} onChange={e => setGroup(e.target.value)}>
          {groups.map(key => <option key={key} value={key}>{key || "Agregat"}</option>)}</select></label>}
        {bases.length > 1 && <label>Satuan & basis<select value={chosenBasis?.[0]} onChange={e => setBasis(e.target.value)}>
          {bases.map(([key, [unit, price]]) => <option key={key} value={key}>{unit} · {priceLabel(price)}</option>)}</select></label>}
      </div>
      <div className="chart-title"><h3>{title}</h3><span>{chosenBasis?.[1][0] ?? catalog[metric]?.unit ?? ""}{chosenBasis?.[1][1] ? " · " + priceLabel(chosenBasis[1][1]) : ""}</span></div>
      <ul className="chart-legend" aria-label="Opsi grafik">{tracks.map((track, i) => <li key={track.ref}>
        <span style={{ background: track.color }} aria-hidden="true" className={"legend-key series-" + (i % 3)}/>{track.label}
      </li>)}</ul>
      {matching.some(({ point }) => point.value !== null) ?
        <CalendarChart tracks={tracks} years={years} focus={year} title={title} unit={chosenBasis?.[1][0] ?? ""}/> :
        <p className="empty chart-empty">Grafik kosong. {missing}.</p>}
      <div className="focus-strip"><span><Crosshair size={17}/> Sorotan <strong>{year}</strong></span>{selected.map(track => <div key={track.ref}>
        <span>{track.label}</span><strong>{track.focus?.point ? <MetricButton point={track.focus.point} catalog={catalog} inspect={inspect} ref={track.ref}>
          {metricValue(track.focus.point, catalog)} {track.focus.point.unit}</MetricButton> : "—"}</strong>
        {track.focus?.point && <small>{readInterval(track.focus.point, catalog) || pointStatus(track.focus.point)}</small>}
      </div>)}</div>
      <div className="table-heading"><h3><Table2 size={17}/> Padanan grafik tahunan</h3><p className="muted">— menunjukkan nilai kosong. Nol ditampilkan sebagai angka.</p></div>
      <div className="scroll-table series-table" tabIndex={0} role="region" aria-label="Gulir padanan grafik tahunan">
        <table aria-label="Padanan grafik tahunan"><thead><tr><th scope="col">Tahun</th>{tracks.map(track =>
          <th key={track.ref} scope="col">{track.label}<small>{chosenBasis?.[1][0]}</small></th>)}</tr></thead>
          <tbody>{years.map(y => <tr key={y} className={y === year ? "highlight-row" : undefined}>
            <th scope="row">{y}</th>{tracks.map(track => {
              const entry = track.entries.get(y);
              const p = entry?.point;
              return <td key={track.ref}>{p ? <><MetricButton point={p} catalog={catalog} inspect={inspect} ref={track.ref}>{metricValue(p, catalog)}</MetricButton>
                {readInterval(p, catalog) && <small>{readInterval(p, catalog)}</small>}<small>{pointStatus(p)}</small></>
                : <><span>—</span><small>{entry?.duplicate ? "Beberapa titik pada basis yang sama" : missing}</small></>}</td>;
            })}
          </tr>)}</tbody></table>
      </div>
    </>}
  </section>;
}

function trackEntries(rows: Row[]) {
  const map = new Map<number, Cell>();
  for (const { point } of rows) {
    const year = point.year!;
    const previous = map.get(year);
    if (!previous) map.set(year, { point });
    else if (previous.duplicate || JSON.stringify(previous.point) !== JSON.stringify(point)) map.set(year, { duplicate: true });
  }
  return map;
}

function CalendarChart({ tracks, years, focus, title, unit }: { tracks: Track[]; years: number[]; focus: number; title: string; unit: string }) {
  const first = years[0];
  const last = years[years.length - 1];
  const plot = tracks.map(track => ({
    ...track, records: years.map(year => track.entries.get(year)?.point),
  }));
  const all = plot.flatMap(track => track.records.flatMap(p => {
    if (!p || p.value === null) return [];
    return [p.value, ...(p.interval ? [p.interval.q10, p.interval.q90] : [])].map(Number).filter(Number.isFinite);
  }));
  const lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  const spread = hi === lo ? 1 : hi - lo;
  const x = (year: number) => 3 + (last === first ? .5 : (year - first) / (last - first)) * 94;
  const y = (value: string | number) => 7 + (1 - (Number(value) - lo) / spread) * 85;
  const ticks = [lo + spread, lo + .75 * spread, lo + .5 * spread, lo + .25 * spread, lo];
  const domains = [...new Set([first, Math.round(first + (last - first) / 3), Math.round(first + (last - first) * 2 / 3), last])];
  function chartNumber(value: number) {
    return new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  }
  return <div role="img" aria-label={`${title}, ${unit}, ${first}–${last}. Rincian pada padanan grafik tahunan.`} className="chart">
    <div className="y-axis" aria-hidden="true">{ticks.map(n => <span key={n} style={{ top: y(n) + "%" }}>{chartNumber(n)}</span>)}</div>
    <div className="plot" aria-hidden="true">
      <svg className="plot-grid" viewBox="0 0 100 100" preserveAspectRatio="none">
        {ticks.map(n => <line key={n} x1="0" x2="100" y1={y(n)} y2={y(n)} vectorEffect="non-scaling-stroke"/>)}
        {focus != null && <line className="chart-guide" x1={x(focus)} x2={x(focus)} y1="0" y2="96" vectorEffect="non-scaling-stroke"/>}
        {plot.map((series, idx) => <g key={series.ref}>
          {series.records.map((p, i) => {
            const prior = series.records[i - 1];
            if (!p?.interval || p.value === null || !prior?.interval || prior.value === null || p.interval.kind !== prior.interval.kind) return null;
            return <polygon key={p.year} fill={series.color} opacity=".15" points={`${x(prior.year!)},${y(prior.interval.q10)} ${x(p.year!)},${y(p.interval.q10)} ${x(p.year!)},${y(p.interval.q90)} ${x(prior.year!)},${y(prior.interval.q90)}`}/>;
          })}
          {series.records.map((p, i) => {
            const prior = series.records[i - 1];
            if (p?.value == null || prior?.value == null || !Number.isFinite(+p.value) || !Number.isFinite(+prior.value)) return null;
            return <line key={p.year} x1={x(prior.year!)} x2={x(p.year!)} y1={y(prior.value)} y2={y(p.value)} stroke={series.color}
              strokeWidth="2.5" strokeDasharray={idx % 3 === 1 ? "6 4" : idx % 3 === 2 ? "2 3" : undefined} vectorEffect="non-scaling-stroke"/>;
          })}
        </g>)}
      </svg>
      {plot.flatMap(series => series.records.map(p => p?.value == null || !Number.isFinite(+p.value) ? null :
        <span key={series.ref + ":" + p.year} className="plot-dot" data-year={p.year} data-value={p.value} title={`${series.label} · ${p.year} · ${p.value} ${unit}`}
          style={{ left: x(p.year!) + "%", top: y(p.value) + "%", background: series.color }}/>) )}
      {domains.map(tick => <span className="x-tick" key={tick} style={{ left: x(tick) + "%" }}>{tick}</span>)}
    </div>
  </div>;
}

const impactMetrics = new Set(["construction_fte", "operation_fte", "local_hires", "fishers_access", "traffic_burden", "sme_income",
  "regional_gross", "regional_net", "regional_ntb", "regional_wages", "regional_supply", "regional_leakage", "regional_displacement",
  "fiscal_revenue", "emissions_project", "emissions_baseline", "emissions_net", "dredging_volume", "sedimentation"]);
const socialRoles: Record<string, string> = {
  construction_fte: "Penerima manfaat kerja", operation_fte: "Penerima manfaat kerja", local_hires: "Pekerja lokal",
  fishers_access: "Kelompok terdampak", traffic_burden: "Kelompok terdampak", sme_income: "Penerima manfaat usaha", fiscal_revenue: "Penerima fiskal",
};
const layerMetrics = new Set(["turbidity", "habitat", "water_quality", "coastal_risk"]);
const layerTitles: Record<string, string> = { turbidity: "Kekeruhan", habitat: "Habitat", water_quality: "Kualitas air", coastal_risk: "Rob & risiko pesisir" };

export function ImpactTable({ bundle, catalog, inspect, layer }: { bundle: Bundle; catalog: Catalog; inspect: Inspect; layer?: boolean }) {
  const data = bundle.comparisons.flatMap(c => (layer ? [...c.series, ...c.decision_metrics] : c.series)
    .filter(p => (layer ? layerMetrics : impactMetrics).has(p.metric_id))
    .map(p => p.scenario_version_id ? p : { ...p, scenario_version_id: c.scenario_ref }));
  const years = [...new Set(data.flatMap(p => p.year === undefined ? [] : [p.year]))].sort((a, b) => a - b);
  const geographies = sortValues(data.map(p => p.geography_id));
  const [yearChoice, chooseYear] = useState("");
  const [geoChoice, chooseGeo] = useState("");
  const year = yearChoice || String(years.includes(2033) ? 2033 : years[0] ?? "");
  const geo = geoChoice || (geographies.includes("33.24") ? "33.24" : geographies[0] ?? "");
  const rows = data.filter(p => p.geography_id === geo && (p.year === undefined || String(p.year) === year));
  const absent = layer ? [...layerMetrics].filter(key => !rows.some(p => p.metric_id === key)) : [];
  const tableTitle = layer ? "Paparan menurut wilayah" : "Dampak menurut kelompok";
  return <section className="panel section-pad">
    <div className="section-heading"><div><p className="eyebrow">{layer && <MapPin size={15}/>} {layer ? "PAPARAN SPASIAL" : "DISTRIBUSI"}</p><h2>{tableTitle}</h2></div>
      {layer && <span className="pill caution">Layer peta belum tersedia</span>}</div>
    {layer && <p className="muted">Geometri, resolusi, dan tanggal layer belum tersedia pada tampilan ini. Tabel menampilkan bukti dari paket hasil.</p>}
    <div className="filters inline-filters">
      {geographies.length > 0 && <label>{layer ? "Wilayah paparan" : "Wilayah distribusi"}<select value={geo} onChange={e => chooseGeo(e.target.value)}>
        {geographies.map(key => <option key={key} value={key}>{geoLabel(key)}</option>)}</select></label>}
      {years.length > 0 && <label>{layer ? "Tahun paparan" : "Tahun distribusi"}<select value={year} onChange={e => chooseYear(e.target.value)}>
        {years.map(y => <option key={y}>{y}</option>)}</select></label>}
    </div>
    <div className="scroll-table" tabIndex={0} role="region" aria-label={"Gulir " + tableTitle.toLowerCase()}>
      <table aria-label={tableTitle}><thead><tr><th>Metrik / layer</th><th>Opsi</th><th>Fase / kelompok</th><th>Periode</th><th>Nilai</th><th>Status</th></tr></thead><tbody>
        {rows.map((p, i) => <tr key={i}><th><MetricButton point={p} catalog={catalog} inspect={inspect}/></th>
          <td>{scenarioLabel(bundle.scenarios, p.scenario_version_id ?? "")}</td><td>{phaseLabel(p.phase_id)}{socialRoles[p.metric_id] && <small>{socialRoles[p.metric_id]}</small>}{p.beneficiary_group_id && <small>{p.beneficiary_group_id}</small>}</td>
          <td>{p.year ?? p.period ?? "—"}</td><td>{metricValue(p, catalog)} {p.unit}{p.price_basis && <small>{priceLabel(p.price_basis)}</small>}</td><td>{pointStatus(p)}</td></tr>)}
        {absent.map(key => <tr key={key}><th>{catalog[key]?.label ?? layerTitles[key]}</th><td>—</td><td>—</td><td>—</td><td>—</td><td>Layer dan nilai paparan belum tersedia.</td></tr>)}
        {!rows.length && !absent.length && <tr><td colSpan={6}>Paket hasil belum memuat rincian kelompok untuk periode ini.</td></tr>}
      </tbody></table>
    </div>
  </section>;
}
