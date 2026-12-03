"use client";

import { useState } from "react";
import { Activity, ArrowUpRight, CalendarDays, ChartNoAxesCombined, ClipboardCheck, Landmark, Leaf, Users, Wallet } from "lucide-react";
import { actualSchedule, amount, assumptionNames, display, geoLabel, horizonsFor, object, phaseLabel, priceLabel, reasonLabel, scenarioLabel, scenarioPrice, statusLabel,
  type Bundle, type Catalog, type Comparison, type Point } from "./model";
import { ImpactTable, MetricButton, metricValue, palette, pointStatus, readInterval, SeriesView, type Inspect } from "./series";

const keyMetrics = [
  { key: "fnpv", heading: "NPV finansial", icon: ChartNoAxesCombined, detail: "Nilai kini proyek" },
  { key: "firr", heading: "IRR finansial", icon: Activity, detail: "Imbal hasil proyek" },
  { key: "enpv", heading: "NPV ekonomi", icon: Landmark, detail: "Manfaat ekonomi bersih" },
  { key: "funding_gap", heading: "Gap pendanaan", icon: Wallet, detail: "Kekurangan kas puncak" },
];
const dimensions = [
  { key: "finance", name: "Finansial", icon: Wallet }, { key: "economic", name: "Ekonomi", icon: Landmark },
  { key: "social", name: "Sosial", icon: Users }, { key: "environment", name: "Lingkungan", icon: Leaf },
  { key: "evidence", name: "Kesiapan data", icon: ClipboardCheck },
];

function pillStyle(status: string) {
  if (["missing_input", "conditional", "partial", "illustrative"].includes(status)) return " caution";
  if (status === "failed") return " bad";
  return "";
}

function pointFor(comparison: Comparison, metric: string) {
  const matches = comparison.decision_metrics.filter(p => p.metric_id === metric && !p.phase_id && !p.beneficiary_group_id &&
    (!p.scenario_version_id || p.scenario_version_id === comparison.scenario_ref));
  const kendal = matches.filter(p => p.geography_id === "33.24");
  return kendal.length === 1 ? kendal[0] : matches.length === 1 ? matches[0] : undefined;
}

export function Results({ bundle, catalog, inspect, impact = false }: {
  bundle: Bundle; catalog: Catalog; inspect: Inspect; impact?: boolean;
}) {
  const [caseChoice, setCase] = useState("");
  const focus = bundle.comparisons.find(c => c.scenario_ref === caseChoice) ?? bundle.comparisons[0];
  if (!focus) return <p className="empty">Paket hasil belum memuat opsi pembanding.</p>;
  const option = bundle.scenarios.find(s => s.scenario_version_id === focus.scenario_ref);
  const provenance = option ? scenarioPrice(option) : priceLabel(focus.decision_metrics[0]?.price_basis);
  return <>
    {!impact && <>
      <section className="snapshot-intro" aria-label="Ringkasan perbandingan">
        <div><span className="eyebrow">RINGKASAN PROGRAM</span><h2>{option?.label ?? focus.scenario_ref}</h2>
          <p>vs. {scenarioLabel(bundle.scenarios, bundle.baseline_ref)} <span aria-hidden="true">·</span> {provenance} <span aria-hidden="true">·</span> {option ? `${option.start_year}–${option.end_year}` : "Horizon belum tersedia"}</p></div>
        <label className="light-label">Opsi ringkasan<select value={focus.scenario_ref} onChange={e => setCase(e.target.value)}>
          {bundle.comparisons.map(c => <option key={c.scenario_ref} value={c.scenario_ref}>{scenarioLabel(bundle.scenarios, c.scenario_ref)}</option>)}
        </select></label>
      </section>
      <div className="kpi-grid" aria-label="Indikator utama Program">
        {keyMetrics.map(({ key, heading, icon: Icon, detail }) => {
          const p = pointFor(focus, key);
          return <article className={"panel kpi " + (key === "funding_gap" ? "kpi-gap" : "")} key={key}>
            <Icon size={19} aria-hidden="true"/>
            {p ? <MetricButton point={p} catalog={catalog} inspect={inspect} ref={focus.scenario_ref}>{heading}<ArrowUpRight aria-hidden="true" size={14}/></MetricButton> : <span className="kpi-label">{heading}</span>}
            <strong>{p ? metricValue(p, catalog) : "—"}</strong>
            <span className="muted">{p ? p.unit + " · " + (p.value === null ? pointStatus(p) : detail) : "Indikator belum tersedia"}</span>
          </article>;
        })}
      </div>
      <section className="panel section-pad" aria-labelledby="decision-title">
        <div className="section-heading"><div><p className="eyebrow">PENILAIAN BERSYARAT</p><h2 id="decision-title">Lima dimensi keputusan</h2></div>
          <span className="pill">{option?.label ?? focus.scenario_ref}</span></div>
        <div className="decision-grid">{dimensions.map(({ key, name, icon: Icon }) => {
          const decision = focus.decisions.find(item => item.dimension === key);
          return <article className="decision-card" key={key}><h3><Icon size={16}/>{name}</h3>
            <span className={"pill" + pillStyle(decision?.status ?? "missing_input")}>{statusLabel(decision?.status ?? "missing_input")}</span>
            <p>{decision?.reason ?? "Paket hasil belum memuat penilaian dimensi ini."}</p>
            {decision && <details><summary>Syarat & pantauan</summary><div className="detail-body stack-sm">
              <p><strong>Penanggung jawab</strong> {decision.responsible_party}</p>
              {decision.conditions.length > 0 && <div><strong>Syarat</strong><ul>{decision.conditions.map(text => <li key={text}>{text}</li>)}</ul></div>}
              {decision.monitoring.length > 0 && <div><strong>Pantauan</strong><ul>{decision.monitoring.map(text => <li key={text}>{text}</li>)}</ul></div>}
            </div></details>}
          </article>;
        })}</div>
      </section>
    </>}
    <SeriesView bundle={bundle} catalog={catalog} inspect={inspect}/>
    {impact ? <>
      <ImpactTable bundle={bundle} catalog={catalog} inspect={inspect}/>
      <ImpactTable bundle={bundle} catalog={catalog} inspect={inspect} layer/>
      <RiskPanel bundle={bundle} catalog={catalog}/>
      <Horizons bundle={bundle} catalog={catalog} inspect={inspect}/>
    </> : <>
      <Schedules bundle={bundle}/>
      <DecisionTable bundle={bundle} catalog={catalog} inspect={inspect}/>
      <Horizons bundle={bundle} catalog={catalog} inspect={inspect}/>
    </>}
  </>;
}

function DecisionTable({ bundle, catalog, inspect }: { bundle: Bundle; catalog: Catalog; inspect: Inspect }) {
  const references = bundle.comparisons.map(c => c.scenario_ref);
  const index = new Map<string, { point: Point; values: Map<string, Point | null> }>();
  for (const c of bundle.comparisons) {
    for (const p of c.decision_metrics) {
      const key = JSON.stringify([p.metric_id, p.geography_id, p.year, p.period, p.phase_id, p.beneficiary_group_id, p.unit, p.price_basis]);
      const row = index.get(key) ?? { point: p, values: new Map() };
      const ref = p.scenario_version_id ?? c.scenario_ref;
      const prior = row.values.get(ref);
      if (prior === undefined || (prior !== null && JSON.stringify(prior) === JSON.stringify(p))) row.values.set(ref, p);
      else row.values.set(ref, null);
      index.set(key, row);
    }
  }
  const refs = [...new Set([...references, ...(Array.from(index.values()).some(row => row.values.has(bundle.baseline_ref)) ? [bundle.baseline_ref] : [])])];
  return <section className="panel section-pad">
    <div className="section-heading"><div><p className="eyebrow">NILAI KINI, IMBAL HASIL & KAS</p><h2>Indikator per opsi</h2></div></div>
    <p className="muted">Kontribusi NPV tahap berasal dari model Program. IRR dibaca menurut lingkupnya.</p>
    <div className="scroll-table" tabIndex={0} role="region" aria-label="Gulir indikator per opsi"><table aria-label="Indikator per opsi">
      <thead><tr><th>Metrik</th><th>Basis</th>{refs.map(ref => <th key={ref}>{scenarioLabel(bundle.scenarios, ref)}</th>)}</tr></thead>
      <tbody>{[...index.entries()].map(([key, row]) => <tr key={key}>
        <th>{catalog[row.point.metric_id]?.label ?? row.point.metric_id}{row.point.phase_id && <small>{phaseLabel(row.point.phase_id)}</small>}</th>
        <td>{row.point.unit}{row.point.price_basis && <small>{priceLabel(row.point.price_basis)}</small>}<small>{geoLabel(row.point.geography_id)} · {row.point.year ?? row.point.period ?? "—"}{row.point.beneficiary_group_id && " · " + row.point.beneficiary_group_id}</small></td>
        {refs.map(ref => {
          const p = row.values.get(ref);
          return <td key={ref}>{p ? <><MetricButton point={p} catalog={catalog} inspect={inspect} ref={ref}>{metricValue(p, catalog)}</MetricButton>
            <small>{pointStatus(p)}</small>{p.interval && <small>{readInterval(p, catalog)}</small>}</> : <><span>—</span><small>{p === null ? "Lebih dari satu hasil pada basis ini" : "Tidak tersedia"}</small></>}</td>;
        })}
      </tr>)}
      {!index.size && <tr><td colSpan={refs.length + 2}>Indikator periode belum tersedia.</td></tr>}</tbody>
    </table></div>
  </section>;
}

function Schedules({ bundle }: { bundle: Bundle }) {
  return <section className="panel section-pad">
    <div className="section-heading"><div><p className="eyebrow"><CalendarDays size={15}/> TAHAP INVESTASI</p><h2>Jadwal operasi</h2></div></div>
    <div className="scroll-table" tabIndex={0} role="region" aria-label="Gulir jadwal operasi"><table aria-label="Jadwal operasi tiap opsi">
      <thead><tr><th>Opsi</th><th>Tahap</th><th>Konstruksi</th><th>Mulai operasi</th><th>Dasar</th></tr></thead>
      <tbody>{bundle.comparisons.flatMap((c, index) => {
        const s = bundle.scenarios.find(scenario => scenario.scenario_version_id === c.scenario_ref);
        const actual = actualSchedule(c);
        const planned = s?.phase_schedule ?? [];
        const phases = [...new Set([...planned, ...actual].map(row => row.phase_id))];
        const label = s?.label ?? c.scenario_ref;
        return phases.length ? phases.map((phase, i) => {
          const a = actual.find(row => row.phase_id === phase);
          const p = planned.find(row => row.phase_id === phase);
          const fallback = c.series.concat(c.decision_metrics).find(p => p.metric_id === "operation_year" && p.phase_id === phase && p.value != null);
          return <tr key={c.scenario_ref + phase}><th>{i === 0 ? <><span className="dot" style={{ background: palette[index % palette.length] }}/>{label}</> : label}</th>
            <td>{phaseLabel(phase)}</td><td>{a ? a.construction_start_year ?? "—" : p?.construction_start_year ?? "—"}
              {a && !Number.isInteger(a.construction_start_year) && <small>Tahun konstruksi aktual belum tersedia.</small>}</td>
            <td>{a?.operation_year ?? fallback?.value ?? p?.operation_year ?? "—"}</td>
            <td>{a ? "Jadwal aktual model" : fallback ? "Operasi dari metrik · konstruksi dari usulan" : "Usulan · jadwal aktual belum tersedia"}</td></tr>;
        }) : <tr key={c.scenario_ref}><th>{label}</th><td colSpan={4}>{s && planned.length === 0 ? "Tanpa tahap investasi." : "Jadwal belum tersedia."}</td></tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function Horizons({ bundle, catalog, inspect }: { bundle: Bundle; catalog: Catalog; inspect: Inspect }) {
  return <section className="panel section-pad">
    <div className="section-heading"><div><p className="eyebrow">5 / 10 / 20 / 30 TAHUN</p><h2>Ringkasan sejak mulai operasi</h2></div></div>
    <div className="scroll-table" tabIndex={0} role="region" aria-label="Gulir ringkasan horizon"><table aria-label="Ringkasan horizon">
      <thead><tr><th>Opsi</th><th>Jendela kalender</th><th>Cakupan</th><th>Metrik</th><th>Nilai</th></tr></thead>
      <tbody>{bundle.comparisons.flatMap(c => {
        const horizons = horizonsFor(c);
        const label = scenarioLabel(bundle.scenarios, c.scenario_ref);
        return horizons.length ? horizons.flatMap(h => (h.metrics.length ? h.metrics : [null]).map((p, index) =>
          <tr key={c.scenario_ref + h.years + ":" + index}><th>{label}</th>
            <td>{h.years} tahun · {h.start_year}–{h.end_year}</td>
            <td>{h.covered_years}/{h.years} tahun{h.reason_code && <small>{reasonLabel(h.reason_code)}</small>}</td>
            <td>{p ? <><MetricButton point={p} catalog={catalog} inspect={inspect} ref={c.scenario_ref}/><small>{geoLabel(p.geography_id)} · {object(p).aggregation === "end_of_window" ? "Akhir jendela" : object(p).aggregation === "annual_sum" ? "Jumlah tahunan" : "Agregasi menurut metode"}</small></> : "—"}</td>
            <td>{p ? <>{metricValue(p, catalog)} {p.unit}<small>{pointStatus(p)}{p.price_basis && " · " + priceLabel(p.price_basis)}</small></> : "Data belum tersedia"}</td>
          </tr>)) : <tr key={c.scenario_ref}><th>{label}</th><td colSpan={4}>Ringkasan sejak operasi belum disediakan layanan. Lihat seri kalender.</td></tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function RiskPanel({ bundle, catalog }: { bundle: Bundle; catalog: Catalog }) {
  return <section className="panel section-pad">
    <div className="section-heading"><div><p className="eyebrow">KETAHANAN ASUMSI</p><h2>Risiko & sensitivitas</h2></div></div>
    {bundle.comparisons.map(c => {
      const risk = c.risks;
      const stress = Object.entries(object(risk.stress_tests));
      const sampling = object(risk.monte_carlo);
      const outcomes = Object.entries(object(sampling.outcomes));
      const sensitivities = object(risk.sensitivities);
      const unmodeled = Array.isArray(risk.unmodeled_factors) ? risk.unmodeled_factors : [];
      const ranking = Object.entries(object(risk.ranking)).flatMap(([metric, rows]) => Array.isArray(rows) ? rows.map((item, i) => ({ metric, rank: i + 1, ...object(item) })) : []) as
        { metric: string; rank: number; factor?: string; span?: string }[];
      const unit = typeof risk.unit === "string" ? risk.unit : "";
      const basis = typeof risk.price_basis === "string" ? priceLabel(risk.price_basis) : unit;
      return <details className="asset-list" key={c.scenario_ref}>
        <summary>{scenarioLabel(bundle.scenarios, c.scenario_ref)}</summary><div className="detail-body stack-sm">
          {!Object.keys(risk).length ? <p>Diagnostik risiko belum tersedia.</p> : <>
            <p className="muted">Seed {display(risk.seed)} · Basis {basis || "belum tersedia"} · {typeof risk.status === "string" ? statusLabel(risk.status) : "Cakupan sesuai paket hasil"}</p>
            {unmodeled.length > 0 && <p className="muted">Jalur dampak yang masih memerlukan model tersendiri: {unmodeled.map(key => assumptionNames[key] ?? key).join(", ")}.</p>}
            {stress.length > 0 && <div className="scroll-table"><table aria-label="Skenario stres"><thead><tr><th>Skenario stres</th>{["fnpv", "enpv", "funding_gap"].map(key => <th key={key}>{catalog[key]?.label ?? key}</th>)}<th>Status</th></tr></thead>
              <tbody>{stress.map(([key, value]) => {
                const item = object(value);
                const output = item.outcomes ? object(item.outcomes) : item;
                return <tr key={key}><th>{statusLabel(key)}</th>{["fnpv", "enpv", "funding_gap"].map(metric => {
                  const reasons = object(item.reason_codes)[metric];
                  return <td key={metric}>{amount(output[metric] as string | number | null, catalog[metric]?.display_decimals)}
                    {Array.isArray(reasons) && <small>{reasons.map(reasonLabel).join(" · ")}</small>}</td>;
                })}<td>{typeof item.status === "string" ? statusLabel(item.status) : "Sintetis"}
                  {Array.isArray(item.reason_codes) && <small>{item.reason_codes.map(reasonLabel).join(" · ")}</small>}</td></tr>;
              })}</tbody></table></div>}
            {ranking.length > 0 && <div className="scroll-table"><table aria-label="Peringkat sensitivitas"><thead><tr><th>Metrik</th><th>Peringkat</th><th>Faktor</th><th>Rentang hasil</th><th>Ambang perubahan</th></tr></thead>
              <tbody>{ranking.map(({ metric, rank, factor, span }) => {
                const switches = object(object(sensitivities[factor ?? ""]).switches)[metric];
                return <tr key={metric + rank}><th>{catalog[metric]?.label ?? metric}</th><td>{rank}</td><td>{assumptionNames[factor ?? ""] ?? factor}</td>
                  <td>{amount(span)} {unit}</td><td>{Array.isArray(switches) && switches.length ? switches.map(item => `${display(item.lower)}–${display(item.upper)}`).join(", ") : "Ambang belum terlihat"}</td></tr>;
              })}</tbody></table></div>}
            {outcomes.length > 0 && <>
              <p className="muted">Horizon proyeksi tervalidasi {sampling.validated_projection_horizon_years == null
                ? "belum tersedia" : display(sampling.validated_projection_horizon_years) + " tahun"}. Kuantil mengikuti distribusi input yang tercatat.</p>
              <p className="muted">{display(sampling.draws)} penarikan · Korelasi laten {display(sampling.target_latent_correlation)} · Faktor {Array.isArray(sampling.correlation_order) ? sampling.correlation_order.map(key => assumptionNames[key] ?? key).join(", ") : "—"}</p>
              <div className="scroll-table"><table aria-label="Kuantil hasil simulasi"><thead><tr><th>Metrik</th><th>P10</th><th>P50</th><th>P90</th><th>Penarikan valid</th><th>Peluang kondisi uji</th></tr></thead><tbody>
                {outcomes.map(([key, raw]) => { const row = object(raw); const interval = object(row.interval);
                  return <tr key={key}><th>{catalog[key]?.label ?? key}</th>{["q10", "q50", "q90"].map(q => <td key={q}>{amount(interval[q] as string | number | null)}</td>)}
                    <td>{display(row.valid_draws)} / {display(sampling.draws)}</td>
                    <td>{row.event_probability == null ? "—" : amount(Number(row.event_probability) * 100, 1) + "%"}
                      {Array.isArray(row.reason_codes) && <small>{row.reason_codes.map(reasonLabel).join(" · ")}</small>}
                      <small>{display(object(risk.decision_events)[key])}</small></td></tr>; })}
              </tbody></table></div>
            </>}
            {!stress.length && !ranking.length && !outcomes.length && <p>Rincian stres, sensitivitas, dan kuantil belum dikirim layanan.</p>}
          </>}
        </div></details>;
    })}
  </section>;
}
