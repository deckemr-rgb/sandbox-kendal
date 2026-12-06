"use client";

import { useEffect, useState } from "react";
import { compareValues } from "./model";
import { dateLabel, format, Metrics, NumberField, numeric, percentage } from "./fields";

type Observation = { period: string; value: number; label: string; source: string; publisher: string; url: string | null; release: string | null };
type Series = { id: string; title: string; unit: string; module: string; observations: Observation[] };
const modules: Record<string, string> = { M1: "Momentum", M2: "Struktur ekonomi", M3: "Investasi", M4: "Manufaktur",
  M5: "Perdagangan", M6: "Keuangan dan fiskal", M7: "Tenaga kerja", M8: "Penduduk", M13: "Daya saing regional" };
const cadence = (period: string) => /^\d{4}-\d{2}_\d{2}$/.test(period) ? period.slice(4) : period.replace(/\d/g, "#");
const monthNames = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

function periodLabel(period: string) {
  const range = /^(\d{4})-(\d{2})_(\d{2})$/.exec(period);
  if (!range) return period;
  const first = monthNames[Number(range[2]) - 1];
  const last = monthNames[Number(range[3]) - 1];
  return first && last ? `${first}–${last} ${range[1]}` : period;
}

function Evidence({ label, row }: { label: string; row: Observation }) {
  return <p className="calc-meta">{label} · {periodLabel(row.period)} · {row.label} · {row.publisher} · {row.url && /^https?:\/\//i.test(row.url) ?
    <a href={row.url}>{row.source}</a> : row.source}{row.release && ` · rilis ${dateLabel(row.release)}`}</p>;
}

function Comparison({ series }: { series: Series }) {
  const observations = series.observations;
  const latest = observations.at(-1)!;
  const prior = observations.findLast(row => row.period !== latest.period && cadence(row.period) === cadence(latest.period));
  const [basePeriod, setBasePeriod] = useState(prior?.period ?? latest.period);
  const [targetPeriod, setTargetPeriod] = useState(prior ? latest.period : "manual");
  const [manualValue, setManualValue] = useState(String(latest.value));
  const base = observations.find(row => row.period === basePeriod)!;
  const target = observations.find(row => row.period === targetPeriod);
  const targetValue = target?.value ?? numeric(manualValue);
  const comparable = observations.filter(row => row.period !== base.period && cadence(row.period) === cadence(base.period));
  const result = Number.isFinite(targetValue) ? compareValues(base.value, targetValue) : null;
  const unit = /^(%|persen)$/i.test(series.unit) ? "poin persentase" : series.unit;

  return <>
    <div className="calc-fields">
      <label>Periode acuan Atlas<select value={basePeriod} onChange={event => {
        const next = event.target.value;
        setBasePeriod(next);
        if (target && (cadence(next) !== cadence(target.period) || next === target.period)) setTargetPeriod("manual");
      }}>{observations.map(row => <option key={row.period} value={row.period}>{periodLabel(row.period)}</option>)}</select></label>
      <label>Pembanding Atlas<select value={targetPeriod} onChange={event => setTargetPeriod(event.target.value)}>
        {comparable.map(row => <option key={row.period} value={row.period}>{periodLabel(row.period)}</option>)}<option value="manual">Nilai asumsi</option>
      </select></label>
      {!target && <NumberField label={`Nilai pembanding asumsi (${series.unit})`} value={manualValue} onChange={setManualValue}
        description={`Nilai awal mengikuti observasi ${periodLabel(latest.period)} dan dapat disunting.`}/>}
    </div>
    <Metrics values={[[`Nilai acuan · ${series.unit}`, format(base.value)], [`Nilai pembanding · ${series.unit}`, format(result ? targetValue : null)],
      [`Selisih · ${unit}`, format(result?.difference)], ["Perubahan relatif", percentage(result?.percent)]]}/>
    <Evidence label="Acuan" row={base}/>{target && <Evidence label="Pembanding" row={target}/>}
    {base.value <= 0 && <p className="calc-meta">Perubahan relatif tersedia ketika nilai acuan positif.</p>}
  </>;
}

export function AtlasComparison() {
  const [series, setSeries] = useState<Series[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [group, setGroup] = useState("M3");
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v3/kendal/macro/atlas-series", { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error("Seri Atlas belum tersedia.");
      return response.json() as Promise<{ series: Series[] }>;
    }).then(result => {
      if (!Array.isArray(result.series)) throw new Error("Seri Atlas belum lengkap.");
      if (!controller.signal.aborted) setSeries(result.series.filter(item => item.observations.length));
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  const available = Object.entries(modules).filter(([id]) => series?.some(item => item.module === id));
  const activeGroup = available.some(([id]) => id === group) ? group : available[0]?.[0];
  const items = series?.filter(item => item.module === activeGroup) ?? [];
  const active = items.find(item => item.id === selected) ?? items.find(item => item.id === "realisasi-investasi")
    ?? items.find(item => item.observations.length > 1) ?? items[0];
  return <section id="indikator-atlas" className="calc-card" aria-labelledby="calc-atlas">
    <h2 id="calc-atlas">Perbandingan indikator Atlas</h2>
    <p>Bandingkan dua observasi berfrekuensi sama atau satu observasi dengan nilai asumsi. Setiap perhitungan memakai satu indikator, satu wilayah, dan satu satuan.</p>
    {series?.length ? <>
      <p className="calc-meta">{format(series.length)} indikator Kabupaten Kendal dari seri terbuka Atlas.</p>
      <div className="calc-fields">
        <label>Kelompok indikator Atlas<select value={activeGroup} onChange={event => { setGroup(event.target.value); setSelected(""); }}>
          {available.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select></label>
        {active && <label>Indikator Atlas<select value={active.id} onChange={event => setSelected(event.target.value)}>
          {items.map(item => <option key={item.id} value={item.id}>{item.title} · {item.unit}</option>)}
        </select></label>}
      </div>
      {active && <Comparison key={active.id} series={active}/>}
      <p className="calc-meta"><a href="/atlas/sumber-data">Buka register sumber data Atlas</a></p>
    </> : <p role="status">{failed || series ? <>Seri tambahan Atlas belum tersedia. <button type="button" onClick={() => { setSeries(undefined); setFailed(false); setAttempt(attempt + 1); }}>Muat ulang seri</button></> : "Memuat indikator Atlas…"}</p>}
  </section>;
}
