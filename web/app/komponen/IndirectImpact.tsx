"use client";

import { useEffect, useState } from "react";

const labels = {
  supplier_sales: "Omzet pemasok lokal",
  sme_sales: "Omzet UMKM pemasok",
  supplier_va: "Nilai tambah pemasok",
  household_supplier_income: "Pendapatan rumah tangga dari pemasok",
  household_total_income: "Pendapatan rumah tangga dari proyek dan pemasok",
  household_local_spending: "Potensi belanja lanjutan rumah tangga di Kendal",
} as const;
type Metric = keyof typeof labels;
type Values = Record<Metric, number | null>;
type Region = {id: string; name: string; district_id?: string; values: Values; supplier_share: number; household_share: number};
export type IndirectYear = {year: number; county: Values; districts: Region[]; villages: Region[]; unallocated: Values};
export type IndirectResult = {method: "first_round"; years: IndirectYear[]};
type Level = "desa" | "kecamatan";
export type IndirectLayer = {level: Level; title: string; year: number; values: Record<string, number | null>};
const formatter = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 3});
const format = (value: number | null) => value === null ? "—" : formatter.format(value);
const keys = Object.keys(labels) as Metric[];
const supplierMetrics = new Set<Metric>(["supplier_sales", "sme_sales", "supplier_va"]);

export function IndirectImpact({row, onLayer, note}: {row?: IndirectYear; onLayer?: (layer?: IndirectLayer) => void; note?: string}) {
  const [metric, setMetric] = useState<Metric>("supplier_sales");
  const [level, setLevel] = useState<Level>("desa");
  const [showMap, setShowMap] = useState(true);
  useEffect(() => {
    if (!onLayer) return;
    onLayer(row && showMap ? {level, title: labels[metric], year: row.year,
      values: Object.fromEntries((level === "desa" ? row.villages : row.districts)
        .filter(item => supplierMetrics.has(metric) ? item.supplier_share > 0 : item.household_share > 0)
        .map(item => [item.id, item.values[metric]]))} : undefined);
  }, [row, level, metric, showMap, onLayer]);
  useEffect(() => () => onLayer?.(undefined), [onLayer]);
  if (!row) return null;
  return <section className="live-macro-indirect" aria-label="Sebaran dampak tidak langsung">
    <h4>Dampak tidak langsung</h4>
    {note && <p className="live-macro-note">{note}</p>}
    <div className="live-macro-select">
      <label>Indikator dampak tidak langsung<select value={metric} onChange={event => setMetric(event.target.value as Metric)}>
        {keys.map(key => <option value={key} key={key}>{labels[key]}</option>)}
      </select></label>
      <label>Tingkat wilayah dampak tidak langsung<select value={level} onChange={event => setLevel(event.target.value as Level)}>
        <option value="desa">Desa dan kelurahan</option><option value="kecamatan">Kecamatan</option>
      </select></label>
      {onLayer && <label className="live-macro-toggle"><input type="checkbox" checked={showMap} onChange={event => setShowMap(event.target.checked)}/> Tampilkan sebaran pada peta 3D</label>}
    </div>
    <dl className="live-macro-kpis">{keys.map(key => <div key={key}><dt>{labels[key]}</dt><dd>{format(row.county[key])}</dd></div>)}</dl>
    <div className="live-macro-scroll" role="region" aria-label="Tabel dampak tidak langsung" tabIndex={0}><table>
      <caption>Estimasi {row.year} · Rp miliar harga konstan 2010</caption>
      <thead><tr><th scope="col">Wilayah</th><th scope="col">{labels[metric]}</th></tr></thead>
      <tbody>{(level === "desa" ? row.villages : row.districts).map(entry => <tr key={entry.id}>
        <th scope="row">{level === "kecamatan" ? `Kecamatan ${entry.name}` : entry.name}</th><td>{format(entry.values[metric])}</td></tr>)}
        <tr><th scope="row">Belum teralokasi</th><td>{format(row.unallocated[metric])}</td></tr>
      </tbody>
    </table></div>
    <p className="live-macro-note">Omzet UMKM termasuk omzet pemasok. Pendapatan rumah tangga diukur dari upah, sedangkan belanja lanjutan menunjukkan potensi pengeluaran. PDRB langsung dihitung terpisah.</p>
  </section>;
}
