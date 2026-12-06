"use client";

import { useEffect, useState } from "react";
import { TrendingUp, UsersRound } from "lucide-react";

type Baseline = {
  price_base_year: number;
  baseline: { history: { year: number; pdrb_real_idr_billion: number }[] };
  employment: { period: string; employed: number };
  sources: { id: string; url?: string }[];
};

const numbers = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });

export function CountyBaseline() {
  const [data, setData] = useState<Baseline>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch("/api/v3/kendal/macro/snapshot", { signal: controller.signal }).then(async res => {
      if (!res.ok) throw Error();
      const result: Baseline = await res.json();
      if (!controller.signal.aborted) setData(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  const history = data?.baseline.history ?? [];
  const latest = history.at(-1);
  const first = history[0];
  const values = history.map(row => row.pdrb_real_idr_billion);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const points = history.map((row, i) => [2 + i * (236 / Math.max(1, history.length - 1)), 45 - 39 * (row.pdrb_real_idr_billion - low) / span]);
  const line = points.map(([x,y]) => x + "," + y).join(" ");
  const source = data?.sources.find(item => item.id === "bps-kda-pdrb")?.url;
  return <section className="sp-baseline sp-box" aria-labelledby="sp-baseline-title">
    <h2 id="sp-baseline-title">Ekonomi Kendal</h2>
    {!latest || !data ? <p role="status">{failed ? <>Data acuan gagal dimuat. <button type="button" onClick={() => setAttempt(attempt + 1)}>Coba lagi</button></> : "Memuat data acuan…"}</p> : <>
      <div className="sp-baseline-label"><TrendingUp size={16}/> PDRB riil · {latest.year}</div>
      <strong className="sp-big-number">Rp {numbers.format(latest.pdrb_real_idr_billion / 1000)} <small>triliun</small></strong>
      <svg className="sp-trend" viewBox="0 0 240 52" preserveAspectRatio="none" role="img" aria-label={history.map(row => row.year + ", Rp " + numbers.format(row.pdrb_real_idr_billion / 1000) + " triliun").join(". ")}>
        <polygon points={"2,51 " + line + " 238,51"} fill="#e7f1f7"/>
        <polyline points={line} fill="none" stroke="#24789c" strokeWidth="2.4" vectorEffect="non-scaling-stroke"/>
        {points.map(([x,y], i) => <circle key={i} cx={x} cy={y} r="2.2" fill="#18759d"/>)}
      </svg>
      <div className="sp-chart-labels"><span>{first.year}</span><span>{latest.year}</span></div>
      <div className="sp-employment"><div className="sp-baseline-label"><UsersRound size={16}/> Penduduk bekerja</div>
        <strong>{numbers.format(data.employment.employed)} <small>orang</small></strong><span>{data.employment.period}</span></div>
      <p className="sp-source">{source ? <a href={source} target="_blank" rel="noreferrer">BPS Kabupaten Kendal</a> : "BPS Kabupaten Kendal"} · Harga konstan {data.price_base_year}</p>
    </>}
  </section>;
}
