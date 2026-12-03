
"use client";

import { Activity, ArrowDownToLine, ChartNoAxesCombined, GitFork, Leaf, UsersRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CountyGeography } from "./county-geography";
import {
  downloadRun, countyGet, errorText, formatNumber, inputGroups, placeName, requestBody, runPath,
  type Comparison, type ExportFormat, type Metric, type Replay, type RunBundle, type Scenario,
} from "./county-contract";
import { reasonText, statusText, Value } from "./county-values";
import { metrics, sectors, type Dimension, type Geography } from "./projection";

type Props = { bundle: RunBundle; catalog: Metric[]; geo: Geography; showMap: boolean };
const icons = { social: UsersRound, economy: ChartNoAxesCombined, environment: Leaf, spillover: GitFork };
const dimensions = Object.keys(metrics) as Dimension[];
const focusMetric: Record<Dimension, string> = {
  social: "operation_fte", economy: "net_va", environment: "emissions", spillover: "supplier_va",
};
const financeKeys = ["fnpv", "firr", "funding_peak", "funding_gap", "funding_gap_year"];
const switchFactors: Record<string, string> = { capex: "CAPEX", delay: "Keterlambatan operasi", demand: "Pengali permintaan", funding: "Dana terkomitmen" };
const criteria: Record<string, string> = {
  npv_zero: "NPV sama dengan nol", first_negative_npv: "Lama tunda hingga NPV negatif",
  gap_zero_on_input_receipt_year: "Gap nol pada tahun dana tersedia",
};
const asText = (entry: string | string[]) => Array.isArray(entry) ? entry.join(" · ") : entry;
const labels: Record<string, string> = { financial: "Finansial", data: "Kesiapan data", ...Object.fromEntries(dimensions.map(key => [key, metrics[key].label])) };

function Table({ name, children }: { name: string; children: ReactNode }) {
  return <div className="kw-table" role="region" aria-label={"Gulir " + name.toLowerCase()} tabIndex={0}><table aria-label={name}>{children}</table></div>;
}

function initialYear(comparison: Comparison, operationYear: number) {
  return comparison.annual.find(row => row.year === operationYear)?.year ?? comparison.annual[0]?.year ?? operationYear;
}

export function CountyResults({ bundle, catalog, geo, showMap }: Props) {
  const [optionRef, setOptionRef] = useState(bundle.comparisons[0]?.scenario_ref ?? "");
  const scenarioByRef = new Map(bundle.scenarios.map(row => [row.scenario_ref, row]));
  const comp = bundle.comparisons.find(row => row.scenario_ref === optionRef);
  const scenario = scenarioByRef.get(optionRef);
  const baseline = scenarioByRef.get(bundle.baseline_ref);
  const [year, setYear] = useState(comp && scenario ? initialYear(comp, scenario.operation_year) : 0);
  const [dimension, setDimension] = useState<Dimension>("social");
  const [spatialMetric, setSpatialMetric] = useState(focusMetric.social);
  const [seriesMetric, setSeriesMetric] = useState("cashflow");

  if (!comp || !scenario) return <p className="kw-warning" role="alert">Paket run tidak memuat skenario hasil yang dirujuk.</p>;

  const byMetric = new Map(catalog.map(row => [row.metric_id, row]));
  const impactMetrics = catalog.filter(row => row.category === dimension);
  const selectedSpatialMetric = byMetric.get(spatialMetric);
  const annual = comp.annual.find(row => row.year === year);
  const spatial = comp.spatial[String(year)];
  const series = byMetric.get(seriesMetric);
  const intervals = comp.reconciliation.intervals;
  const hasInterval = Object.values(intervals ?? {}).some(row => row[seriesMetric]);
  const finance = financeKeys.flatMap(key => byMetric.get(key) ?? []);

  function chooseOption(ref: string) {
    const next = bundle.comparisons.find(row => row.scenario_ref === ref);
    const nextScenario = scenarioByRef.get(ref);
    if (!next || !nextScenario) return;
    if (!next.annual.some(row => row.year === year)) setYear(initialYear(next, nextScenario.operation_year));
    setOptionRef(ref);
  }

  return <div className="kw-results" data-run-id={bundle.run_id}>
    <section className="kw-panel kw-report" id="dampak" aria-labelledby="county-result-title">
      <div className="kw-result-heading"><div><span className="kw-state">{statusText(bundle.status)}</span>
        <h2 id="county-result-title" tabIndex={-1}>{scenario.label}</h2>
        <p>{sectors[scenario.sector]} · {placeName(scenario.village_id, geo)} · {scenario.currency} riil {scenario.real_base_year}</p>
        <p>Run tersimpan <code>{bundle.run_id}</code> · Tanpa proyek <code>{bundle.baseline_ref}</code></p></div>
      </div>
      {bundle.manifest.sources.some(source => source.evidence_class === "synthetic") &&
        <p className="kw-warning">Paket memuat sumber sintetis. Gunakan untuk penelaahan alur simulasi.</p>}
      <div className="kw-map-options kw-filters">
        <label>Skenario hasil<select value={optionRef} onChange={e => chooseOption(e.target.value)}>
          {bundle.comparisons.map(item => <option key={item.scenario_ref} value={item.scenario_ref}>
            {scenarioByRef.get(item.scenario_ref)?.label ?? item.scenario_ref} · v{scenarioByRef.get(item.scenario_ref)?.version}
          </option>)}
        </select></label>
        <label>Tahun kalender<select value={year} onChange={e => setYear(Number(e.target.value))} disabled={!comp.annual.length}>
          {comp.annual.map(point => <option key={point.year} value={point.year}>{point.year}</option>)}
        </select></label>
        <label>Indikator peta<select value={spatialMetric} onChange={e => setSpatialMetric(e.target.value)}>
          {impactMetrics.filter(item => item.spatial).map(item => <option key={item.metric_id} value={item.metric_id}>{item.label} · {item.unit}</option>)}
        </select></label>
      </div>
      <div className="kw-metrics" role="group" aria-label="Dimensi dampak">
        {dimensions.map(key => {
          const Icon = icons[key];
          const metric = byMetric.get(focusMetric[key]);
          const description = "county-metric-" + key;
          return <div className="kw-metric" key={key} data-active={dimension === key}>
            <button type="button" aria-pressed={dimension === key} aria-describedby={description}
              onClick={() => { setDimension(key); setSpatialMetric(focusMetric[key]); }}>
              <Icon size={16} style={{ color: metrics[key].color }}/>{metrics[key].label}
            </button>
            <div id={description}>
              <small>{metric?.label}</small>
              <strong><Value measure={annual?.values[focusMetric[key]]} unit={metric?.unit}/></strong>
            </div>
          </div>;
        })}
      </div>
      <CountyGeography bundle={bundle} spatial={spatial} metric={selectedSpatialMetric} dimension={dimension}
        year={year} scenario={scenario} baseline={baseline} geo={geo} showMap={showMap}/>
      <h3 className="kw-section-title">Dampak tahun terpilih</h3>
      <Table name="Dampak tahun terpilih">
        <thead><tr><th scope="col">Indikator</th><th scope="col">Tanpa proyek</th><th scope="col">Skenario</th><th scope="col">Perubahan</th></tr></thead>
        <tbody>{impactMetrics.map(item => <tr key={item.metric_id}><th scope="row">{item.label}<small className="kw-value-status">{item.unit}</small></th>
          <td><Value measure={annual?.baseline_values[item.metric_id]}/></td>
          <td><Value measure={annual?.scenario_values[item.metric_id]}/></td>
          <td><Value measure={annual?.values[item.metric_id]}/></td>
        </tr>)}</tbody>
      </Table>
    </section>
    <section className="kw-panel" id="pembiayaan">
      <h2>Kelayakan dan pembiayaan</h2>
      <p className="kw-muted">Basis harga {scenario.currency} riil {scenario.real_base_year} · Kalender {scenario.start_year}–{scenario.end_year}.</p>
      <Table name="Kelayakan per skenario">
        <thead><tr><th scope="col">Indikator</th>{bundle.comparisons.map(item => <th scope="col" key={item.scenario_ref}>
          {scenarioByRef.get(item.scenario_ref)?.label ?? item.scenario_ref}
          <small className="kw-value-status">{item.scenario_ref}</small></th>)}</tr></thead>
        <tbody>{finance.map(item => <tr key={item.metric_id}><th scope="row">{item.label}<small className="kw-value-status">{item.unit}</small></th>
          {bundle.comparisons.map(result => <td key={result.scenario_ref}><Value measure={result.summary[item.metric_id]} year={item.metric_id === "funding_gap_year"}/></td>)}
        </tr>)}</tbody>
      </Table>
      {comp.summary.funding_gap?.value == null && comp.reconciliation.funding_evidence?.funding_gap_known_min && <p className="kw-warning">
        Defisit yang sudah terukur sekurang-kurangnya <Value measure={comp.reconciliation.funding_evidence.funding_gap_known_min} unit="IDR"/>.
        Tahun pertama defisit yang diketahui <Value measure={comp.reconciliation.funding_evidence.funding_first_known_deficit_year} year/>.
      </p>}
      {!!comp.reconciliation.financing?.length && <details className="kw-section-title">
        <summary>Saldo kas dan pencairan tahunan · IDR</summary>
        <Table name="Saldo kas dan pencairan tahunan">
          <thead><tr><th scope="col">Tahun</th><th scope="col">Arus kas</th><th scope="col">Dana tercair</th><th scope="col">Saldo sebelum dana</th><th scope="col">Saldo sesudah dana</th></tr></thead>
          <tbody>{comp.reconciliation.financing.map(row => <tr key={row.year} data-selected={row.year === year}>
            <th scope="row">{row.year}</th><td><Value measure={row.cashflow}/></td><td><Value measure={row.committed}/></td>
            <td><Value measure={row.balance_before_funding}/></td><td><Value measure={row.balance_after_funding}/></td>
          </tr>)}</tbody>
        </Table>
      </details>}
      {comp.reconciliation.financial_basis?.funding_beyond_calendar && <p className="kw-warning">
        Tahun pencairan {comp.reconciliation.financial_basis.funding_year} berada setelah akhir kalender simulasi.
      </p>}
      <h3 className="kw-section-title">Sensitivitas skenario hasil</h3>
      {comp.reconciliation.sensitivity?.length ? <Table name="Sensitivitas pembiayaan">
        <thead><tr><th scope="col">Perubahan asumsi</th>{finance.map(item => <th scope="col" key={item.metric_id}>{item.label}<small className="kw-value-status">{item.unit}</small></th>)}</tr></thead>
        <tbody>{comp.reconciliation.sensitivity.map(item => <tr key={item.factor}><th scope="row">{item.label}</th>
          {finance.map(metric => <td key={metric.metric_id}><Value measure={item.summary[metric.metric_id]} year={metric.metric_id === "funding_gap_year"}/></td>)}
        </tr>)}</tbody>
      </Table> : <p className="kw-muted">Sensitivitas belum tercantum pada paket ini.</p>}
      {!!comp.reconciliation.switches?.length && <>
        <h3 className="kw-section-title">Ambang analitis</h3>
        <Table name="Ambang perubahan keputusan">
          <thead><tr><th scope="col">Faktor</th><th scope="col">Kriteria simulasi</th><th scope="col">Ambang</th></tr></thead>
          <tbody>{comp.reconciliation.switches.map(item => <tr key={item.factor}>
            <th scope="row">{switchFactors[item.factor] ?? item.factor}</th>
            <td>{criteria[item.criterion] ?? statusText(item.criterion)}</td>
            <td><Value measure={item.threshold} unit={item.unit}/></td>
          </tr>)}</tbody>
        </Table>
      </>}
    </section>
    <section className="kw-panel" id="proyeksi">
      <h2>Proyeksi tahunan dan horizon</h2>
      <label className="kw-series-selector">Indikator seri tahunan<select value={seriesMetric} onChange={e => setSeriesMetric(e.target.value)}>
        {catalog.filter(item => !financeKeys.includes(item.metric_id)).map(item => <option key={item.metric_id} value={item.metric_id}>{item.label} · {item.unit}</option>)}
      </select></label>
      <Table name="Proyeksi tahunan">
        <thead><tr><th scope="col">Tahun</th><th scope="col">Tanpa proyek · {series?.unit}</th><th scope="col">Skenario · {series?.unit}</th><th scope="col">Perubahan · {series?.unit}</th>
          {hasInterval && <th scope="col">Rentang skenario · {series?.unit}</th>}</tr></thead>
        <tbody>{comp.annual.map(point => {
          const interval = intervals?.[String(point.year)]?.[seriesMetric];
          return <tr key={point.year} data-selected={point.year === year}>
          <th scope="row"><button type="button" aria-pressed={point.year === year} aria-label={"Tampilkan tahun " + point.year}
            onClick={() => setYear(point.year)}>{point.year}</button></th>
          <td><Value measure={point.baseline_values[seriesMetric]}/></td><td><Value measure={point.scenario_values[seriesMetric]}/></td>
          <td><Value measure={point.values[seriesMetric]}/></td>
          {hasInterval && <td>{interval?.lower.value == null || interval.upper.value == null
            ? <Value measure={interval?.lower}/> : <>
              <span title={interval.lower.value + " – " + interval.upper.value}>
                {formatNumber(interval.lower.value)} – {formatNumber(interval.upper.value)}
              </span><small className="kw-value-status">{statusText(interval.status)}</small>
            </>}</td>}
          </tr>;
        })}</tbody>
      </Table>
      <h3 className="kw-section-title">Horizon operasi · {metrics[dimension].label}</h3>
      <Table name="Ringkasan horizon operasi">
        <thead><tr><th scope="col">Indikator</th>{comp.horizons.map(item => <th key={item.years} scope="col">{item.years} tahun
          <small className="kw-value-status">{item.covered_years ? item.from_year + "–" + item.through_year + " · " + item.covered_years + " tahun tercakup" : "0 tahun tercakup"}</small>
        </th>)}</tr></thead>
        <tbody>{impactMetrics.map(item => <tr key={item.metric_id}><th scope="row">{item.label}<small className="kw-value-status">{item.unit}</small></th>
          {comp.horizons.map(period => <td key={period.years}><Value measure={period.values[item.metric_id]}/></td>)}
        </tr>)}</tbody>
      </Table>
      <div className="kw-highlight">
        <strong>{statusText(comp.forecast.status)} · {comp.forecast.method}</strong>
        <span title={comp.forecast.reason}>{reasonText(comp.forecast.reason)}</span>
        {(comp.forecast.lower_multiplier != null && comp.forecast.upper_multiplier != null) &&
          <span>Rentang pengali permintaan {formatNumber(comp.forecast.lower_multiplier)}–{formatNumber(comp.forecast.upper_multiplier)}</span>}
      </div>
      {!!comp.forecast.model_card && <details><summary>Kartu model</summary><pre>{JSON.stringify(comp.forecast.model_card, null, 2)}</pre></details>}
    </section>
    <section className="kw-panel kw-policy" id="kebijakan">
      <div className="kw-form-heading"><Activity size={21}/><h2>Pertimbangan kebijakan</h2></div>
      <p className="kw-muted">Prasyarat di bawah mengikuti paket run. Periksa dasar dan status bukti sebelum mengambil keputusan.</p>
      {comp.policy.length ? <ul className="kw-policy-list">{comp.policy.map((item, index) => <li key={item.dimension + index}>
        <h3>{labels[item.dimension] ?? statusText(item.dimension)} · {statusText(item.status)}</h3>
        <p>{item.reason}</p>
        {asText(item.conditions) && <p><strong>Syarat dan ambang</strong> · {asText(item.conditions)}</p>}
        {item.responsible_party && <p><strong>Penanggung jawab verifikasi</strong> · {item.responsible_party}</p>}
        {asText(item.monitoring) && <p><strong>Pemantauan</strong> · {asText(item.monitoring)}</p>}
      </li>)}</ul> : <p className="kw-muted">Syarat kebijakan belum tercantum.</p>}
    </section>
    <CountyEvidence bundle={bundle} comp={comp} baseline={baseline} scenario={scenario} mapMetric={selectedSpatialMetric} catalog={catalog} year={year} geo={geo}/>
    <CountyExports bundle={bundle}/>
  </div>;
}

function CountyEvidence({ bundle, comp, baseline, scenario, mapMetric, catalog, year, geo }: {
  bundle: RunBundle; comp: Comparison; baseline?: Scenario; scenario: Scenario; mapMetric?: Metric; catalog: Metric[]; year: number; geo?: Geography;
}) {
  const manifest = bundle.manifest;
  const [metricId, setMetricId] = useState("");
  const metric = catalog.find(item => item.metric_id === metricId) ?? mapMetric;
  const measure = metric && (comp.summary[metric.metric_id] ?? comp.annual.find(row => row.year === year)?.values[metric.metric_id]);
  return <section className="kw-panel kw-audit" id="bukti">
    <h2>Bukti dan versi</h2>
    <dl className="kw-audit-grid">
      {Object.entries({
        "ID run": bundle.run_id, "Hash input": manifest.input_hash, "Hash hasil": manifest.result_hash,
        "Kontrak": manifest.contract_version, Model: manifest.model_version, Kode: manifest.code_ref,
        Geografi: manifest.geography_version, "Hash geografi": manifest.geography_hash,
      }).map(([label, value]) => <div key={label}><dt>{label}</dt><dd><code>{value}</code></dd></div>)}
    </dl>
    <label className="kw-series-selector">Indikator bukti<select value={metricId} onChange={e => setMetricId(e.target.value)}>
      <option value="">Ikuti indikator peta</option>
      {catalog.map(item => <option key={item.metric_id} value={item.metric_id}>{item.label}</option>)}
    </select></label>
    {metric && <div className="kw-highlight"><strong>{metric.label} · {comp.summary[metric.metric_id] ? "Seluruh kalender" : year}</strong>
      <Value measure={measure} unit={metric.unit} year={metric.metric_id === "funding_gap_year"}/>
      <p>Metode <code>{metric.method_id}</code> · Aturan horizon {statusText(metric.horizon_rule)}.</p>
      <p>Sumber indikator · {measure?.source_ids?.length ? measure.source_ids.map(id =>
        manifest.sources.find(source => source.source_id === id)?.title ?? id).join(" · ") : "Rujuk cakupan sumber paket."}</p>
    </div>}
    {!!metric?.input_keys?.length && <details><summary>Input dan bukti indikator terpilih</summary>
      <Table name="Asumsi indikator">
        <thead><tr><th scope="col">Skenario</th><th scope="col">Angka dan satuan</th><th scope="col">Sumber dan tanggal bukti</th></tr></thead>
        <tbody>{[baseline, scenario].map(item => item && metric.input_keys!.map(key => {
          const evidence = item.input_evidence?.[key];
          const source = evidence && manifest.sources.find(entry => entry.source_id === evidence.source_id);
          const value = item.inputs[key];
          const groups = { ...inputGroups.finance, ...inputGroups.drivers };
          return <tr key={item.scenario_ref + key}>
            <th scope="row">{item.label}</th>
            <td>{groups[key][0]} · {value == null ? "Data kurang" : formatNumber(value, true)}</td>
            <td>{evidence ? [source?.title ?? evidence.source_id, evidence.date, source?.evidence_class && statusText(source.evidence_class),
              source?.license].filter(Boolean).join(" · ") : "Cakupan sumber skenario"}</td>
          </tr>;
        }))}</tbody>
      </Table>
    </details>}
    <h3 className="kw-section-title">Daftar sumber paket</h3>
    <ul className="kw-source-list">{manifest.sources.map(source => <li key={source.source_id}>
      <strong>{source.uri && /^https?:\/\//i.test(source.uri) ? <a href={source.uri}>{source.title}</a> : source.title}</strong>
      <small className="kw-value-status"><code>{source.source_id}</code> · {statusText(source.evidence_class)} · {statusText(source.verification_status)}
        {" · "}{source.date ?? "Tanggal belum tercatat"} · {source.license ?? "Lisensi belum tercatat"}
        {source.uri && !/^https?:\/\//i.test(source.uri) && " · " + source.uri}</small>
    </li>)}</ul>
    <details><summary>Versi dan input skenario tersimpan</summary>
      {bundle.scenarios.map(item => <details key={item.scenario_ref}>
        <summary>{item.label} · {item.scenario_ref}</summary>
        <p>{placeName(item.village_id, geo)} · Operasi {item.operation_year} · Umur {item.life_years} tahun · Sumber {item.source_ids.join(", ")}</p>
        {item.clone_from && <p>Klon dari {item.clone_from}</p>}
        <dl className="kw-audit-grid">{Object.entries({ ...inputGroups.finance, ...inputGroups.drivers }).map(([key, [label]]) => {
          const val = item.inputs[key as keyof Scenario["inputs"]];
          return <div key={key}><dt>{label}</dt><dd>{val == null ? "Data kurang" : formatNumber(val, true)}</dd></div>;
        })}</dl>
      </details>)}
    </details>
    <details><summary>Rekonsiliasi dan batas penggunaan</summary>
      <p>Run mematok {baseline?.scenario_ref ?? bundle.baseline_ref} dan opsi {scenario.scenario_ref}. Kode wilayah mengikuti snapshot {manifest.geography_version}. Simpan JSON untuk angka dengan presisi penuh dan rincian audit.</p>
      <pre>{JSON.stringify(Object.fromEntries(Object.entries(comp.reconciliation).filter(([key]) => !["sensitivity", "financing", "switches"].includes(key))), null, 2)}</pre>
    </details>
  </section>;
}

function CountyExports({ bundle }: { bundle: RunBundle }) {
  const [pending, setPending] = useState("");
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const runId = bundle.run_id;
  async function perform(action: ExportFormat | "replay") {
    if (pending) return;
    setPending(action);
    setFeedback(undefined);
    try {
      if (action === "replay") {
        const result = await countyGet<Replay>(runPath(runId) + "/replay", requestBody());
        const match = result.matches && result.run_id === runId &&
          result.input_hash === bundle.manifest.input_hash && result.result_hash === bundle.manifest.result_hash;
        setFeedback({ text: match ? "Replay cocok dengan run " + runId + "." : "Hash replay berbeda untuk run " + runId + ".", error: !match });
      } else {
        await downloadRun(runId, action);
        setFeedback({ text: "Unduhan " + action.toUpperCase() + " siap untuk " + runId + ".", error: false });
      }
    } catch (error) {
      setFeedback({ text: errorText(error), error: true });
    } finally {
      setPending("");
    }
  }
  return <section className="kw-panel" id="unduh">
    <h2>Unduh dan ulangi run</h2>
    <p className="kw-muted">Paket tersimpan <code>{runId}</code> mencakup seluruh opsi dan tahun.</p>
    <div className="kw-actions">
      {(["json", "csv", "html"] as const).map(format => <button type="button" className="kw-secondary" key={format} disabled={!!pending}
        onClick={() => void perform(format)}><ArrowDownToLine size={16}/>Unduh {format.toUpperCase()}</button>)}
      <button type="button" className="kw-primary" disabled={!!pending} onClick={() => void perform("replay")}>Ulangi run tersimpan</button>
    </div>
    {pending && <p role="status">Memproses {pending}…</p>}
    {feedback && <p className={feedback.error ? "kw-warning" : "kw-muted"} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
  </section>;
}
