"use client";

import { useEffect, useMemo, useState } from "react";
import geography from "../../../contracts/county/geography-index.json";
import portAudit from "../../../contracts/kendal/port-actuals-audit-2026-12-06.json";
import { qualityLabels, type CalibrationSource, type EvidenceQuality, type PortCalibration } from "./port-calibration";
import type { PortImportSummary } from "./PortEvidenceImport";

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
type MetricQuality = Partial<Record<Metric, EvidenceQuality>>;
type Region = {id: string; name: string; district_id?: string; values: Values; supplier_share: number; household_share: number; quality_by_metric?: MetricQuality};
type Coverage = {outside_kendal: number; unknown_location: number; unknown_sme: number; records: number};
export type IndirectYear = {year: number; county: Values; districts: Region[]; villages: Region[]; unallocated: Values;
  import_coverage?: Partial<Record<"suppliers" | "payroll", Coverage>>; county_quality?: MetricQuality};
export type IndirectResult = {method: "first_round" | "observed_overlay"; years: IndirectYear[]};
type Level = "desa" | "kecamatan";
type View = "impact" | "quality" | "industry" | "residents" | "audit";
export type IndirectLayer = {level: Level; title: string; year: number; values: Record<string, number | null>;
  unit?: string; quality?: Record<string, EvidenceQuality>; showQuality?: boolean; source?: CalibrationSource; evidence?: string};
const formatter = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 3});
const format = (value: number | null) => value === null ? "—" : formatter.format(value);
const keys = Object.keys(labels) as Metric[];
const supplierMetrics = new Set<Metric>(["supplier_sales", "sme_sales", "supplier_va"]);
const regionNames = new Map([...geography.kecamatan, ...geography.desa].map(row => [row.id, row.nama]));
const unverified = "Bobot wilayah berasal dari asumsi. Bukti transaksi pemasok dan domisili penerima upah belum tersedia.";
const importTitles = {suppliers: "Transaksi pemasok", sme: "Register status UMKM", payroll: "Upah dan domisili"};
const incomeNotes: Partial<Record<Metric, string>> = {
  supplier_va: "Estimasi menggunakan transaksi impor dan rasio NTB per fase dari I-O BPS Jawa Tengah.",
  household_local_spending: "Potensi belanja dihitung dari upah impor dan asumsi porsi belanja lokal.",
};
const auditQuality: EvidenceQuality = "missing";
const auditSource: CalibrationSource = {
  id: "port-actuals-audit", title: "Audit Atlas dan FS Pelabuhan Kendal", publisher: "Atlas Kendal dan dokumen FS",
  period: "6 Desember 2026", scope: "Kabupaten Kendal", use: "Cakupan bukti realisasi",
};
const auditNote = "Bukti pembayaran pemasok, status UMKM pemasok, serta upah dan domisili pekerja belum ditemukan pada sumber yang diperiksa. Nilai per wilayah belum dapat dihitung.";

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

function PortAudit({level, search, setSearch}: {level: Level; search: string; setSearch: (value: string) => void}) {
  const all = level === "desa" ? geography.desa : geography.kecamatan;
  const query = search.trim().toLocaleLowerCase("id");
  const rows = all.filter(item => `${item.nama} ${item.id}`.toLocaleLowerCase("id").includes(query));
  const {operations, staff} = portAudit.reported;
  return <>
    <p className="live-macro-note">{auditNote}</p>
    <label>Cari wilayah audit<input type="search" value={search} onChange={event => setSearch(event.target.value)}/></label>
    <div className="live-macro-scroll" role="region" aria-label="Hasil audit per wilayah" tabIndex={0}><table>
      <caption>Ketersediaan bukti per wilayah · {rows.length} dari {all.length} wilayah</caption>
      <thead><tr><th scope="col">Wilayah dan kode BIG</th><th scope="col">Transaksi pemasok</th>
        <th scope="col">Status UMKM pemasok</th><th scope="col">Upah menurut domisili</th></tr></thead>
      <tbody>{rows.slice(0, 20).map(item => <tr key={item.id}>
        <th scope="row">{item.nama} · {item.id}</th>
        {["suppliers", "sme", "payroll"].map(kind => <td key={kind}>{qualityLabels[auditQuality]}</td>)}
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p role="status">Wilayah tidak ditemukan.</p>}
    {rows.length > 20 && <p className="live-macro-note">20 wilayah pertama. Cari nama atau kode BIG untuk melihat wilayah lain. Peta menampilkan seluruh wilayah.</p>}
    <dl className="live-macro-kpis" aria-label="Realisasi agregat yang ditemukan">
      <div><dt>Realisasi operasi dan pemeliharaan · {operations.year}</dt><dd>Rp{format(operations.realized_idr)}</dd>
        <small>Anggaran Rp{format(operations.planned_idr)}. <a href={operations.url}>{operations.locator}</a></small></div>
      <div><dt>Jumlah ASN UPTD Pelabuhan · {staff.year}</dt><dd>{format(staff.civil_servants)} orang</dd>
        <small><a href={staff.url}>{staff.locator}</a></small></div>
    </dl>
    <details className="live-macro-sources">
      <summary>Anggaran historis Pelabuhan Kendal dalam FS</summary>
      <p>{portAudit.budget.publisher}. Tabel sumber mencantumkan anggaran tingkat pelabuhan di Kecamatan {portAudit.site_district}. Rincian pembayaran dan desa penerima belum terverifikasi.</p>
      <div className="live-macro-scroll" role="region" aria-label="Anggaran historis" tabIndex={0}><table>
        <caption>Anggaran operasional 2018–2022 · rupiah nominal</caption>
        <thead><tr><th scope="col">Tahun</th><th scope="col">Belanja pegawai</th><th scope="col">Operasional</th>
          <th scope="col">Pengadaan barang dan jasa</th><th scope="col">Total</th></tr></thead>
        <tbody>{portAudit.budget.rows.map(row => <tr key={row.year}><th scope="row">{row.year}</th><td>{format(row.staff_idr)}</td>
          <td>{format(row.operations_idr)}</td><td>{format(row.procurement_idr)}</td><td>{format(row.total_idr)}</td></tr>)}</tbody>
      </table></div>
      <p><a href={portAudit.budget.url}>{portAudit.budget.locator}</a></p>
      <details><summary>Sidik SHA-256 salinan FS</summary><code>{portAudit.budget.sha256}</code></details>
    </details>
    <details className="live-macro-sources">
      <summary>Sumber yang diperiksa</summary>
      <ul>{portAudit.sources.map(item => <li key={item.id}>
        {item.url ? <a href={item.url}>{item.title}</a> : <strong>{item.title}</strong>} · {item.finding}
      </li>)}</ul>
    </details>
  </>;
}

export function IndirectImpact({years, activeYear, imports, onLayer, note, calibration, calibrated}: {
  years?: IndirectYear[]; activeYear?: number; imports?: PortImportSummary[];
  onLayer?: (layer?: IndirectLayer) => void; note?: string; calibration?: PortCalibration; calibrated?: boolean;
}) {
  const [metric, setMetric] = useState<Metric>("supplier_sales");
  const [level, setLevel] = useState<Level>("desa");
  const [showMap, setShowMap] = useState(true);
  const [selectedView, setView] = useState<View>();
  const [search, setSearch] = useState("");
  const [selectedYear, setSelectedYear] = useState<number>();
  const kind = supplierMetrics.has(metric) ? "suppliers" : "payroll";
  const imported = Boolean(imports?.length);
  const row = years?.find(item => item.year === selectedYear) ??
    (imported ? years?.findLast(item => item.import_coverage?.[kind]) ?? years?.findLast(item => item.import_coverage) : undefined) ??
    years?.find(item => item.year === activeYear) ?? years?.[0];
  const view = selectedView ?? (calibration && !row ? "audit" : "impact");
  const isAudit = view === "audit";
  const activeLevel = view === "industry" ? "kecamatan" : level;
  const coverage = row?.import_coverage?.[kind];
  const importSource = imports?.find(item => item.kind === kind);
  const register = metric === "sme_sales" ? imports?.find(item => item.kind === "sme" && row && item.years.includes(row.year)) : undefined;
  const sourceId = view === "industry" ? "dinas-small-industry-2019" : view === "residents" ? "dkb-2024" : calibrated && metric === "supplier_va" ? "bps-io-jateng-2016" : "fs-port-gaps";
  const officialSource = calibration?.sources.find(item => item.id === sourceId);
  const benchmark = metric === "supplier_va" ? calibration?.sources.find(item => item.id === "bps-io-jateng-2016") : undefined;
  const reference = view === "industry" ? calibration?.references?.small_industries : view === "residents" ?
    (activeLevel === "desa" ? calibration?.references?.population_villages : calibration?.references?.population_districts) : undefined;
  const source = useMemo<CalibrationSource | undefined>(() => {
    if (reference || !coverage || !importSource) return officialSource;
    return {id: importSource.id, title: importTitles[kind] + (register ? " dan register status UMKM" : ""), publisher: "Impor Pelabuhan Kendal",
      period: String(row?.year), scope: kind === "suppliers" ? "lokasi usaha pemasok" : "domisili pekerja", use: "Agregat dari berkas pengguna", sha256: importSource.sha256};
  }, [reference, coverage, importSource, officialSource, kind, register, row?.year]);
  const evidence = coverage ? incomeNotes[metric] ?? "Agregat impor berdasarkan kode desa dan rujukan bukti. Keyakinan menilai kelengkapan berkas." : unverified;
  const resultLayer = useMemo<IndirectLayer | undefined>(() => {
    if (isAudit) {
      const regions = activeLevel === "desa" ? geography.desa : geography.kecamatan;
      return {level: activeLevel, title: "Realisasi pemasok, UMKM, dan upah",
        year: Number(portAudit.as_of.slice(0, 4)), values: Object.fromEntries(regions.map(item => [item.id, null])),
        quality: Object.fromEntries(regions.map(item => [item.id, auditQuality])), showQuality: true, source: auditSource, evidence: auditNote};
    }
    if (reference) return {level: activeLevel, title: view === "industry" ? "Industri kecil Dinas" : "Penduduk administrasi",
      year: view === "industry" ? 2019 : 2024, values: reference, unit: view === "industry" ? "unit usaha" : "jiwa", source,
      quality: Object.fromEntries(Object.keys(reference).map(id => [id, "high"])), evidence: "Observasi resmi pada periode dan cakupan yang tercantum."};
    if (!row) return undefined;
    const selected = (activeLevel === "desa" ? row.villages : row.districts)
      .filter(item => coverage ? item.values[metric] !== null || (kind === "suppliers" ? item.values.supplier_sales : item.values.household_total_income) !== null
        : kind === "suppliers" ? item.supplier_share > 0 : item.household_share > 0);
    return {level: activeLevel, title: labels[metric], year: row.year, values: Object.fromEntries(selected.map(item => [item.id, item.values[metric]])),
      quality: Object.fromEntries(selected.map(item => [item.id, item.quality_by_metric?.[metric] ?? (item.values[metric] === null ? "missing" : "low")])),
      showQuality: view === "quality", source, evidence};
  }, [row, activeLevel, metric, view, source, reference, evidence, coverage, kind, isAudit]);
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
    {calibrated && !imported && <p className="live-macro-note">NTB pemasok memakai proksi BPS per fase. Keyakinan sebaran masih rendah karena bobot penerima berbasis asumsi.</p>}
    <div className="live-macro-select">
      {(calibration || imported) && <label>Lapisan bukti dan hasil<select value={view} onChange={event => {setView(event.target.value as View); setSearch("");}}>
        <option value="impact">Nilai dampak simulasi</option><option value="quality">Keyakinan bukti dampak</option>
        {calibration && <option value="audit">Audit sumber Atlas dan FS · 6 Des 2026</option>}
        {calibration?.references && <><option value="industry">Industri kecil Dinas · 2019</option><option value="residents">Penduduk administrasi · 2024</option></>}
      </select></label>}
      {!isAudit && !reference && imported && row && <label>Tahun dampak tidak langsung<select value={row.year} onChange={event => setSelectedYear(Number(event.target.value))}>
        {years?.map(item => <option key={item.year} value={item.year}>{item.year}{item.import_coverage ? " · impor" : ""}</option>)}
      </select></label>}
      {!isAudit && !reference && row && <label>Indikator dampak tidak langsung<select value={metric} onChange={event => setMetric(event.target.value as Metric)}>
        {keys.map(key => <option value={key} key={key}>{labels[key]}</option>)}
      </select></label>}
      <label>Tingkat wilayah dampak tidak langsung<select value={activeLevel} disabled={view === "industry"} onChange={event => setLevel(event.target.value as Level)}>
        <option value="desa">Desa dan kelurahan</option><option value="kecamatan">Kecamatan</option>
      </select></label>
      {onLayer && <label className="live-macro-toggle"><input type="checkbox" checked={showMap} onChange={event => setShowMap(event.target.checked)}/> Tampilkan sebaran pada peta 3D</label>}
    </div>
    {isAudit && <PortAudit level={activeLevel} search={search} setSearch={setSearch}/>}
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
    {!isAudit && !reference && !row && <p className="live-macro-note">Isi asumsi ekonomi dan aktifkan dampak tidak langsung untuk membuat hasil. Data resmi wilayah tersedia pada pilihan lapisan.</p>}
    {!isAudit && !reference && row && <><dl className="live-macro-kpis">{keys.map(key => <div key={key}><dt>{labels[key]}</dt><dd>{format(row.county[key])}
      {row.county_quality?.[key] && <small> · {qualityLabels[row.county_quality[key]]}</small>}</dd></div>)}</dl>
    {coverage && <div className="live-macro-sources">
      <strong>Cakupan impor {row.year}</strong>
      <p>{format(coverage.records)} baris · di luar Kendal Rp{format(coverage.outside_kendal)} miliar · lokasi tidak diketahui Rp{format(coverage.unknown_location)} miliar
        {kind === "suppliers" && <> · status UMKM belum diketahui di Kendal Rp{format(coverage.unknown_sme)} miliar</>}</p>
      <p><SourceLink source={source}/>{benchmark && <> · <SourceLink source={benchmark}/></>}</p>
      <details><summary>Sidik SHA-256 berkas impor</summary>
        <ul>{[importSource, register].map(item => item && <li key={item.id}>{importTitles[item.kind]} · <code>{item.sha256}</code></li>)}</ul>
      </details>
    </div>}
    <div className="live-macro-scroll" role="region" aria-label="Tabel dampak tidak langsung" tabIndex={0}><table>
      <caption>{coverage ? "Data impor" : "Estimasi"} {row.year} · Rp miliar harga konstan 2010</caption>
      <thead><tr><th scope="col">Wilayah</th><th scope="col">{labels[metric]}</th><th scope="col">Keyakinan</th></tr></thead>
      <tbody>{(level === "desa" ? row.villages : row.districts).map(entry => <tr key={entry.id}>
        <th scope="row">{level === "kecamatan" ? `Kecamatan ${entry.name}` : entry.name}</th><td>{format(entry.values[metric])}</td>
        <td>{qualityLabels[resultLayer?.quality?.[entry.id] ?? "missing"]}</td></tr>)}
        <tr><th scope="row">Belum teralokasi</th><td>{format(row.unallocated[metric])}</td><td>Belum cukup</td></tr>
      </tbody>
    </table></div>
    <p className="live-macro-note">{evidence} {!coverage && <SourceLink source={source}/>}</p>
    <p className="live-macro-note">Omzet UMKM termasuk omzet pemasok. Pendapatan rumah tangga diukur dari upah, sedangkan belanja lanjutan menunjukkan potensi pengeluaran. PDRB langsung dihitung terpisah.</p></>}
  </section>;
}
