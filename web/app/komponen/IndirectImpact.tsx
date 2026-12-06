"use client";

import { useEffect, useMemo, useState } from "react";
import geography from "../../../contracts/county/geography-index.json";
import { qualityLabels, type CalibrationSource, type EvidenceQuality, type PortCalibration } from "./port-calibration";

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
type View = "impact" | "quality" | "industry" | "residents";
export type IndirectLayer = {level: Level; title: string; year: number; values: Record<string, number | null>;
  unit?: string; quality?: Record<string, EvidenceQuality>; showQuality?: boolean; source?: CalibrationSource; evidence?: string};
const formatter = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 3});
const format = (value: number | null) => value === null ? "—" : formatter.format(value);
const keys = Object.keys(labels) as Metric[];
const supplierMetrics = new Set<Metric>(["supplier_sales", "sme_sales", "supplier_va"]);
const regionNames = new Map([...geography.kecamatan, ...geography.desa].map(row => [row.id, row.nama]));
const unverified = "Bobot wilayah berasal dari asumsi. Bukti transaksi pemasok dan domisili penerima upah belum tersedia.";

function SourceLink({source}: {source?: CalibrationSource}) {
  if (!source) return null;
  return source.url && /^https:\/\//.test(source.url) ? <a href={source.url}>{source.title}</a> : <strong>{source.title}</strong>;
}

function CalibrationSources({profile}: {profile: PortCalibration}) {
  return <details className="live-macro-sources">
    <summary>Sumber dan dasar kalibrasi Pelabuhan Kendal</summary>
    <p>Basis statistik per {profile.as_of}. Tingkat keyakinan menilai kecocokan bukti dengan indikator, periode, dan wilayah. Nilai resmi historis memiliki keyakinan tinggi sebagai observasi pada periodenya.</p>
    <ul>{Object.entries(profile.benchmarks).map(([phase, factor]) => <li key={phase}>
      <strong>{phase === "construction" ? "Konstruksi" : "Operasi"} · {factor.sector}</strong> · {factor.activity}. NTB langsung {format(factor.direct_va_share * 100)}% output dan NTB pemasok {format(factor.supplier_va_share * 100)}% pengadaan. Keduanya proksi provinsi dengan keyakinan terbatas.</li>)}</ul>
    <dl className="live-macro-kpis">
      <div><dt>UMKM Kendal · Dinas 2024</dt><dd>{format(profile.context.kendal_umkm_2024)}</dd></div>
      <div><dt>Upah formal bersih per bulan · BPS 2025</dt><dd>Rp{format(profile.context.formal_net_monthly_wage_2025_idr)}</dd></div>
      <div><dt>UMK Kendal 2027 per bulan</dt><dd>Rp{format(profile.context.umk_2027_idr)}</dd></div>
    </dl>
    <ul>{profile.sources.map(source => <li key={source.id}>
      <SourceLink source={source}/> · {source.publisher} · {source.period} · {source.scope}. {source.use}
      {source.sha256 && <details><summary>Identitas berkas sumber</summary><code>{source.sha256}</code></details>}
    </li>)}</ul>
  </details>;
}

export function IndirectImpact({row, onLayer, note, calibration, calibrated}: {
  row?: IndirectYear; onLayer?: (layer?: IndirectLayer) => void; note?: string; calibration?: PortCalibration; calibrated?: boolean;
}) {
  const [metric, setMetric] = useState<Metric>("supplier_sales");
  const [level, setLevel] = useState<Level>("desa");
  const [showMap, setShowMap] = useState(true);
  const [view, setView] = useState<View>("impact");
  const [search, setSearch] = useState("");
  const activeLevel = view === "industry" ? "kecamatan" : level;
  const sourceId = view === "industry" ? "dinas-small-industry-2019" : view === "residents" ? "dkb-2024" : calibrated && metric === "supplier_va" ? "bps-io-jateng-2016" : "fs-port-gaps";
  const source = calibration?.sources.find(item => item.id === sourceId);
  const reference = view === "industry" ? calibration?.references?.small_industries : view === "residents" ?
    (activeLevel === "desa" ? calibration?.references?.population_villages : calibration?.references?.population_districts) : undefined;
  const resultLayer = useMemo<IndirectLayer | undefined>(() => {
    if (reference) return {level: activeLevel, title: view === "industry" ? "Industri kecil Dinas" : "Penduduk administrasi",
      year: view === "industry" ? 2019 : 2024, values: reference, unit: view === "industry" ? "unit usaha" : "jiwa", source,
      quality: Object.fromEntries(Object.keys(reference).map(id => [id, "high"])), evidence: "Observasi resmi pada periode dan cakupan yang tercantum."};
    if (!row) return undefined;
    const selected = (activeLevel === "desa" ? row.villages : row.districts)
      .filter(item => supplierMetrics.has(metric) ? item.supplier_share > 0 : item.household_share > 0);
    return {level: activeLevel, title: labels[metric], year: row.year, values: Object.fromEntries(selected.map(item => [item.id, item.values[metric]])),
      quality: Object.fromEntries(selected.map(item => [item.id, item.values[metric] === null ? "missing" : "low"])),
      showQuality: view === "quality", source, evidence: unverified};
  }, [row, activeLevel, metric, view, source, reference]);
  useEffect(() => {
    onLayer?.(showMap ? resultLayer : undefined);
  }, [resultLayer, showMap, onLayer]);
  useEffect(() => () => onLayer?.(undefined), [onLayer]);
  if (!row && !calibration) return null;
  const referenceRows = Object.entries(reference ?? {}).filter(([id]) => `${regionNames.get(id)} ${id}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="live-macro-indirect" aria-label="Sebaran dampak tidak langsung">
    <h4>Dampak tidak langsung</h4>
    {row && note && <p className="live-macro-note">{note}</p>}
    {calibration && <CalibrationSources profile={calibration}/>}
    {calibrated && <p className="live-macro-note">NTB pemasok memakai proksi BPS per fase. Keyakinan sebaran masih rendah karena bobot penerima berbasis asumsi.</p>}
    <div className="live-macro-select">
      {calibration && <label>Lapisan bukti dan hasil<select value={view} onChange={event => {setView(event.target.value as View); setSearch("");}}>
        <option value="impact">Nilai dampak simulasi</option><option value="quality">Keyakinan bukti dampak</option>
        {calibration.references && <><option value="industry">Industri kecil Dinas · 2019</option><option value="residents">Penduduk administrasi · 2024</option></>}
      </select></label>}
      {!reference && row && <label>Indikator dampak tidak langsung<select value={metric} onChange={event => setMetric(event.target.value as Metric)}>
        {keys.map(key => <option value={key} key={key}>{labels[key]}</option>)}
      </select></label>}
      <label>Tingkat wilayah dampak tidak langsung<select value={activeLevel} disabled={view === "industry"} onChange={event => setLevel(event.target.value as Level)}>
        <option value="desa">Desa dan kelurahan</option><option value="kecamatan">Kecamatan</option>
      </select></label>
      {onLayer && <label className="live-macro-toggle"><input type="checkbox" checked={showMap} onChange={event => setShowMap(event.target.checked)}/> Tampilkan sebaran pada peta 3D</label>}
    </div>
    {reference && <>
      <label>Cari wilayah pada data resmi<input type="search" value={search} onChange={event => setSearch(event.target.value)}/></label>
      <div className="live-macro-scroll" role="region" aria-label="Data resmi per wilayah" tabIndex={0}><table>
        <caption>{referenceRows.length} wilayah · {resultLayer?.year}</caption>
        <thead><tr><th scope="col">Wilayah</th><th scope="col">{resultLayer?.title}</th><th scope="col">Keyakinan data</th></tr></thead>
        <tbody>{referenceRows.slice(0, 20).map(([id, value]) => <tr key={id}><th scope="row">{regionNames.get(id)}</th><td>{format(value)}</td><td>Tinggi · data resmi historis</td></tr>)}</tbody>
      </table></div>
      {referenceRows.length > 20 && <p className="live-macro-note">20 wilayah pertama. Gunakan pencarian untuk memilih desa. Peta menampilkan seluruh data.</p>}
      <p><SourceLink source={source}/></p>
    </>}
    {!reference && !row && <p className="live-macro-note">Isi asumsi ekonomi dan aktifkan dampak tidak langsung untuk membuat hasil. Data resmi wilayah tersedia pada pilihan lapisan.</p>}
    {!reference && row && <><dl className="live-macro-kpis">{keys.map(key => <div key={key}><dt>{labels[key]}</dt><dd>{format(row.county[key])}</dd></div>)}</dl>
    <div className="live-macro-scroll" role="region" aria-label="Tabel dampak tidak langsung" tabIndex={0}><table>
      <caption>Estimasi {row.year} · Rp miliar harga konstan 2010</caption>
      <thead><tr><th scope="col">Wilayah</th><th scope="col">{labels[metric]}</th><th scope="col">Keyakinan</th></tr></thead>
      <tbody>{(level === "desa" ? row.villages : row.districts).map(entry => <tr key={entry.id}>
        <th scope="row">{level === "kecamatan" ? `Kecamatan ${entry.name}` : entry.name}</th><td>{format(entry.values[metric])}</td>
        <td>{qualityLabels[resultLayer?.quality?.[entry.id] ?? "missing"]}</td></tr>)}
        <tr><th scope="row">Belum teralokasi</th><td>{format(row.unallocated[metric])}</td><td>Belum cukup</td></tr>
      </tbody>
    </table></div>
    <p className="live-macro-note">{unverified} <SourceLink source={source}/></p>
    <p className="live-macro-note">Omzet UMKM termasuk omzet pemasok. Pendapatan rumah tangga diukur dari upah, sedangkan belanja lanjutan menunjukkan potensi pengeluaran. PDRB langsung dihitung terpisah.</p></>}
  </section>;
}
