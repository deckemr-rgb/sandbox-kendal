"use client";

import { useEffect, useMemo, useState } from "react";
import geography from "../../../contracts/county/geography-index.json";
import portAudit from "../../../contracts/kendal/port-actuals-audit-2026-12-06.json";
import { portEvidenceSources } from "../atlas/simulasi/port-presentation";
import { geographyArtifact } from "./macro-evidence";
import { qualityLabels, type CalibrationSource, type EvidenceQuality, type PortCalibration } from "./port-calibration";
import type { PortImportSummary } from "./PortEvidenceImport";
import { EvidenceValue, type SourceArtifact, type SourceEvidence } from "./SourceEvidence";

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
  unit?: string; quality?: Record<string, EvidenceQuality>; showQuality?: boolean; source?: CalibrationSource;
  evidence?: string; sourceDetail?: SourceEvidence};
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
const auditArtifact: SourceArtifact = {title: auditSource.title, publisher: auditSource.publisher,
  period: auditSource.period, locator: "Audit register proyek serta arsip studi kelayakan dan Atlas Kendal."};
const scenarioFormula: Record<Metric, string> = {
  supplier_sales: "Jumlah pembelian barang dan jasa dari pemasok Kendal pada fase konstruksi dan operasi.",
  sme_sales: "Pembelian dari pemasok Kendal dikalikan porsi UMKM yang diisikan pada skenario.",
  supplier_va: "Omzet pemasok Kendal dikalikan rasio nilai tambah pemasok.",
  household_supplier_income: "Nilai tambah pemasok Kendal dikalikan porsi upah pemasok pada skenario.",
  household_total_income: "Upah pekerja langsung proyek dan upah pekerja pemasok dijumlahkan.",
  household_local_spending: "Pendapatan pekerja proyek dan pemasok dikalikan asumsi porsi belanja rumah tangga di Kendal.",
};
const importFormula: Record<Metric, string> = {
  supplier_sales: "Jumlah transaksi tercatat dengan kode lokasi usaha pemasok di Kendal.",
  sme_sales: "Jumlah transaksi pemasok berstatus UMKM dari isian transaksi atau register yang cocok menurut kode pemasok dan tahun.",
  supplier_va: "Nilai transaksi impor per fase dikalikan rasio nilai tambah I-O Jawa Tengah.",
  household_supplier_income: "Jumlah upah pekerja pemasok dengan kode desa domisili di Kendal.",
  household_total_income: "Jumlah upah pekerja proyek dan pemasok dengan kode desa domisili di Kendal.",
  household_local_spending: "Upah tercatat dikalikan asumsi porsi belanja rumah tangga di Kendal.",
};

function sourceArtifact(source: CalibrationSource): SourceArtifact {
  return {title: source.title, href: source.url ?? undefined, publisher: source.publisher, period: source.period,
    locator: source.scope, note: source.use};
}

function importArtifact(item: PortImportSummary, year: number): SourceArtifact {
  return {title: importTitles[item.kind], publisher: "Berkas yang diimpor pengguna", period: String(year),
    locator: `Agregat impor ${item.format.toUpperCase()} · SHA-256 ${item.sha256}`};
}

function indirectEvidence(row: IndirectYear, metric: Metric, value: number | null, region: string,
  imports?: PortImportSummary[], calibrated?: boolean): SourceEvidence {
  const supplier = supplierMetrics.has(metric);
  const kind = supplier ? "suppliers" : "payroll";
  const observed = Boolean(row.import_coverage?.[kind]);
  const file = imports?.find(item => item.kind === kind && item.years.includes(row.year));
  const register = imports?.find(item => item.kind === "sme" && item.years.includes(row.year));
  const usesIo = observed ? metric === "supplier_va" : calibrated &&
    ["supplier_va", "household_supplier_income", "household_total_income", "household_local_spending"].includes(metric);
  const artifacts = [
    ...(observed && file ? [importArtifact(file, row.year)] : []),
    ...(observed && metric === "sme_sales" && register ? [importArtifact(register, row.year)] : []),
    ...(usesIo ? [portEvidenceSources.io] : []),
    ...(observed && region !== "Kabupaten Kendal" && region !== "Belum teralokasi" ? [geographyArtifact] : []),
  ];
  const context = observed ? importFormula[metric] : scenarioFormula[metric];
  const scope = region === "Belum teralokasi" ? (observed ? "Nilai impor dengan lokasi tidak diketahui ditampilkan pada ringkasan cakupan."
    : "Sisa nilai kabupaten setelah sebaran menurut bobot skenario.")
    : !observed && region !== "Kabupaten Kendal" ? "Sebaran wilayah memakai bobot yang diisikan pada skenario." : "";
  const gap = observed ? (metric === "household_local_spending" ? "Perlu data upah dan isian porsi belanja lokal." :
    "Berkas tahun terpilih belum memuat catatan yang cukup untuk indikator dan wilayah ini.") :
    (supplier ? "Perlu dasar pengadaan dan data lokasi pemasok. Indikator UMKM juga memerlukan status pemasok." :
      "Perlu dasar upah dan data domisili pekerja. Belanja lanjutan juga memerlukan porsi belanja lokal.");
  return {title: `${labels[metric]} · ${region} · ${row.year}`, kind: value === null ? "missing" :
    observed && (metric === "supplier_va" || metric === "household_local_spending") ? "calculation" : observed ? "source" : "scenario",
    artifacts, note: [value === null ? gap : context, scope].filter(Boolean).join(" ")};
}

function SourceLink({source}: {source?: CalibrationSource}) {
  if (!source) return null;
  return source.url && /^https:\/\//.test(source.url) ? <a href={source.url}>{source.title}</a> : <strong>{source.title}</strong>;
}

function CalibrationSources({profile}: {profile: PortCalibration}) {
  const value = (title: string, count: number, artifact: SourceArtifact, prefix = "") => <EvidenceValue
    evidence={{title, kind: "source", artifacts: [artifact]}}>{prefix}{format(count)}</EvidenceValue>;
  return <details className="live-macro-sources">
    <summary>Sumber dan dasar kalibrasi Pelabuhan Kendal</summary>
    <p>Basis statistik per {profile.as_of}. Tingkat keyakinan menilai kecocokan bukti dengan indikator, periode, dan wilayah. Nilai resmi historis memiliki keyakinan tinggi sebagai observasi pada periodenya.</p>
    <ul>{Object.entries(profile.benchmarks).map(([phase, factor]) => <li key={phase}>
      <strong>{phase === "construction" ? "Konstruksi" : "Operasi"} · {factor.sector}</strong> · {factor.activity}. NTB langsung <EvidenceValue evidence={{
        title: `Rasio NTB langsung · ${factor.activity}`, kind: "calculation", artifacts: [portEvidenceSources.io],
        note: "NTB sektor dibagi total output sektor. Rasio Jawa Tengah dipakai sebagai proksi bila kalibrasi dipilih.",
      }}>{format(factor.direct_va_share * 100)}%</EvidenceValue> output dan NTB pemasok <EvidenceValue evidence={{
        title: `Rasio NTB pemasok · ${factor.activity}`, kind: "calculation", artifacts: [portEvidenceSources.io],
        note: "Rasio NTB sektor pemasok dibobot menurut komposisi transaksi antara pada kolom sektor. Rasio Jawa Tengah dipakai sebagai proksi bila kalibrasi dipilih.",
      }}>{format(factor.supplier_va_share * 100)}%</EvidenceValue> pengadaan. Keduanya proksi provinsi dengan keyakinan terbatas.</li>)}</ul>
    <dl className="live-macro-kpis">
      <div><dt>UMKM Kendal · Dinas 2024</dt><dd>{value("UMKM Kabupaten Kendal · 2024", profile.context.kendal_umkm_2024, portEvidenceSources.sme)}</dd></div>
      <div><dt>Upah formal bersih per bulan · BPS 2025</dt><dd>{value("Upah formal bersih · Kendal · 2025", profile.context.formal_net_monthly_wage_2025_idr, portEvidenceSources.wage, "Rp")}</dd></div>
      <div><dt>UMK Kendal 2027 per bulan</dt><dd><EvidenceValue evidence={{title: "UMK Kendal · 2027", kind: "source",
        artifacts: profile.sources.filter(source => source.id.includes("umk") && !source.id.includes("umkm")).map(sourceArtifact),
        note: "Upah minimum kabupaten per bulan pada periode penetapan yang ditampilkan.",
      }}>Rp{format(profile.context.umk_2027_idr)}</EvidenceValue></dd></div>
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
  const operationsArtifact = {title: "Renja Dishub Kendal 2025", href: operations.url, publisher: "Dinas Perhubungan Kabupaten Kendal",
    period: String(operations.year), locator: operations.locator};
  const staffingArtifact = {title: "LKjIP Dishub Kendal 2022", href: staff.url, publisher: "Dinas Perhubungan Kabupaten Kendal",
    period: String(staff.year), locator: staff.locator};
  const historicalBudget = (title: string, year: number, amount: number) => <EvidenceValue evidence={{
    title: `${title} · Pelabuhan Kendal · ${year}`, kind: "source", note: "Alokasi anggaran pelabuhan dalam rupiah nominal. Data pembayaran dan desa penerima belum terverifikasi.",
    artifacts: [{title: "Kajian Kelayakan Investasi Pelabuhan Kendal 2022", href: portAudit.budget.url, publisher: portAudit.budget.publisher,
      period: String(year), locator: portAudit.budget.locator}],
  }}>{format(amount)}</EvidenceValue>;
  return <>
    <p className="live-macro-note">{auditNote}</p>
    <label>Cari wilayah audit<input type="search" value={search} onChange={event => setSearch(event.target.value)}/></label>
    <div className="live-macro-scroll" role="region" aria-label="Hasil audit per wilayah" tabIndex={0}><table>
      <caption>Ketersediaan bukti per wilayah · {rows.length} dari {all.length} wilayah</caption>
      <thead><tr><th scope="col">Wilayah dan kode BIG</th><th scope="col">Transaksi pemasok</th>
        <th scope="col">Status UMKM pemasok</th><th scope="col">Upah menurut domisili</th></tr></thead>
      <tbody>{rows.slice(0, 20).map(item => <tr key={item.id}>
        <th scope="row">{item.nama} · {item.id}</th>
        {Object.entries(importTitles).map(([kind, title]) => <td key={kind}><EvidenceValue evidence={{
          title: `${title} · ${item.nama} · ${portAudit.as_of}`, kind: "missing", note: auditNote, artifacts: [auditArtifact],
        }}>{qualityLabels[auditQuality]}</EvidenceValue></td>)}
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p role="status">Wilayah tidak ditemukan.</p>}
    {rows.length > 20 && <p className="live-macro-note">20 wilayah pertama. Cari nama atau kode BIG untuk melihat wilayah lain.</p>}
    <dl className="live-macro-kpis" aria-label="Realisasi agregat yang ditemukan">
      <div><dt>Realisasi operasi dan pemeliharaan · {operations.year}</dt><dd><EvidenceValue evidence={{title: "Realisasi operasi dan pemeliharaan Pelabuhan Kendal · 2023",
        kind: "source", artifacts: [operationsArtifact]}}>Rp{format(operations.realized_idr)}</EvidenceValue></dd>
        <small>Anggaran <EvidenceValue evidence={{title: "Anggaran operasi dan pemeliharaan Pelabuhan Kendal · 2023",
          kind: "source", artifacts: [operationsArtifact]}}>Rp{format(operations.planned_idr)}</EvidenceValue>. <a href={operations.url}>{operations.locator}</a></small></div>
      <div><dt>Jumlah ASN UPTD Pelabuhan · {staff.year}</dt><dd><EvidenceValue evidence={{title: "Jumlah ASN UPTD Pelabuhan Kendal · 2022",
        kind: "source", artifacts: [staffingArtifact]}}>{format(staff.civil_servants)} orang</EvidenceValue></dd>
        <small><a href={staff.url}>{staff.locator}</a></small></div>
    </dl>
    <details className="live-macro-sources">
      <summary>Anggaran historis Pelabuhan Kendal dalam FS</summary>
      <p>{portAudit.budget.publisher}. Tabel sumber mencantumkan anggaran tingkat pelabuhan di Kecamatan {portAudit.site_district}. Rincian pembayaran dan desa penerima belum terverifikasi.</p>
      <div className="live-macro-scroll" role="region" aria-label="Anggaran historis" tabIndex={0}><table>
        <caption>Anggaran operasional 2018–2022 · rupiah nominal</caption>
        <thead><tr><th scope="col">Tahun</th><th scope="col">Belanja pegawai</th><th scope="col">Operasional</th>
          <th scope="col">Pengadaan barang dan jasa</th><th scope="col">Total</th></tr></thead>
        <tbody>{portAudit.budget.rows.map(row => <tr key={row.year}><th scope="row">{row.year}</th><td>{historicalBudget("Belanja pegawai", row.year, row.staff_idr)}</td>
          <td>{historicalBudget("Belanja operasional", row.year, row.operations_idr)}</td><td>{historicalBudget("Pengadaan barang dan jasa", row.year, row.procurement_idr)}</td>
          <td>{historicalBudget("Total anggaran operasional", row.year, row.total_idr)}</td></tr>)}</tbody>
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
        quality: Object.fromEntries(regions.map(item => [item.id, auditQuality])), showQuality: true, source: auditSource, evidence: auditNote,
        sourceDetail: {title: "Audit realisasi pemasok, UMKM, dan upah", kind: "missing", artifacts: [auditArtifact], note: auditNote}};
    }
    if (reference) return {level: activeLevel, title: view === "industry" ? "Industri kecil Dinas" : "Penduduk administrasi",
      year: view === "industry" ? 2019 : 2024, values: reference, unit: view === "industry" ? "unit usaha" : "jiwa", source,
      quality: Object.fromEntries(Object.keys(reference).map(id => [id, "high"])), evidence: "Observasi resmi pada periode dan cakupan yang tercantum.",
      sourceDetail: {title: view === "industry" ? "Industri kecil Dinas · 2019" : "Penduduk administrasi · 2024", kind: "source",
        artifacts: view === "residents" ? [{...portEvidenceSources.population,
          href: portEvidenceSources.population.href.split("#")[0] + (activeLevel === "kecamatan" ? "#page=21" : ""),
          locator: activeLevel === "kecamatan" ? "DKB Semester II, jumlah penduduk per kecamatan, halaman PDF 21."
            : "DKB Semester II, jumlah penduduk per desa/kelurahan, halaman PDF 22–29.",
        }] : source ? [sourceArtifact(source)] : [], note: "Observasi resmi pada periode dan cakupan yang tercantum."}};
    if (!row) return undefined;
    const selected = (activeLevel === "desa" ? row.villages : row.districts)
      .filter(item => coverage ? item.values[metric] !== null || (kind === "suppliers" ? item.values.supplier_sales : item.values.household_total_income) !== null
        : kind === "suppliers" ? item.supplier_share > 0 : item.household_share > 0);
    return {level: activeLevel, title: labels[metric], year: row.year, values: Object.fromEntries(selected.map(item => [item.id, item.values[metric]])),
      quality: Object.fromEntries(selected.map(item => [item.id, item.quality_by_metric?.[metric] ?? (item.values[metric] === null ? "missing" : "low")])),
      showQuality: view === "quality", source, evidence,
      sourceDetail: indirectEvidence(row, metric, row.county[metric], "Kabupaten Kendal", imports, calibrated)};
  }, [row, activeLevel, metric, view, source, reference, evidence, coverage, kind, isAudit, imports, calibrated]);
  useEffect(() => {
    onLayer?.(showMap ? resultLayer : undefined);
  }, [resultLayer, showMap, onLayer]);
  useEffect(() => () => onLayer?.(undefined), [onLayer]);
  if (!row && !calibration) return null;
  const referenceRows = Object.entries(reference ?? {}).filter(([id]) => `${regionNames.get(id)} ${id}`.toLowerCase().includes(search.trim().toLowerCase()));
  const value = (key: Metric, amount: number | null, region: string) => row && <EvidenceValue
    evidence={indirectEvidence(row, key, amount, region, imports, calibrated)}>{format(amount)}</EvidenceValue>;
  const grade = (key: Metric, amount: number | null, region: string, quality: EvidenceQuality) => {
    if (!row) return null;
    const base = indirectEvidence(row, key, amount, region, imports, calibrated);
    return <EvidenceValue evidence={{...base, title: `Keyakinan · ${base.title}`, note: `${qualityLabels[quality]}. ${base.note}`}}>
      {qualityLabels[quality]}</EvidenceValue>;
  };
  const coverageValue = (title: string, count: number, prefix = "") => row && <EvidenceValue evidence={{
    title: `${title} · ${row.year}`, kind: "calculation",
    artifacts: importSource ? [importArtifact(importSource, row.year)] : [],
    note: "Agregat cakupan berkas impor menurut kode desa dan informasi status pemasok yang tercatat.",
  }}>{prefix}{format(count)}</EvidenceValue>;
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
        <tbody>{referenceRows.slice(0, 20).map(([id, amount]) => {
          const title = `${resultLayer?.title} · ${regionNames.get(id) ?? id} · ${resultLayer?.year}`;
          const ref = resultLayer?.sourceDetail;
          const official: SourceEvidence = {title, kind: "source", artifacts: ref?.artifacts?.map(artifact => ({...artifact,
            locator: [artifact.locator, `Kode BIG ${id}`].filter(Boolean).join(" · ")})), note: ref?.note};
          return <tr key={id}><th scope="row">{regionNames.get(id)}</th>
            <td><EvidenceValue evidence={official}>{format(amount)}</EvidenceValue></td>
            <td><EvidenceValue evidence={{...official, title: `Keyakinan · ${title}`}}>Tinggi · data resmi historis</EvidenceValue></td></tr>;
        })}</tbody>
      </table></div>
      {referenceRows.length > 20 && <p className="live-macro-note">20 wilayah pertama. Gunakan pencarian untuk memilih desa.</p>}
      <p><SourceLink source={source}/></p>
    </>}
    {!isAudit && !reference && !row && <p className="live-macro-note">Isi asumsi ekonomi dan aktifkan dampak tidak langsung untuk membuat hasil. Data resmi wilayah tersedia pada pilihan lapisan.</p>}
    {!isAudit && !reference && row && <><dl className="live-macro-kpis">{keys.map(key => <div key={key}><dt>{labels[key]}</dt><dd>{value(key, row.county[key], "Kabupaten Kendal")}
      {row.county_quality?.[key] && <small> · {grade(key, row.county[key], "Kabupaten Kendal", row.county_quality[key])}</small>}</dd></div>)}</dl>
    {coverage && <div className="live-macro-sources">
      <strong>Cakupan impor {row.year}</strong>
      <p>{coverageValue("Jumlah baris impor", coverage.records)} baris · di luar Kendal {coverageValue("Nilai di luar Kendal", coverage.outside_kendal, "Rp")} miliar · lokasi tidak diketahui {coverageValue("Nilai tanpa lokasi", coverage.unknown_location, "Rp")} miliar
        {kind === "suppliers" && <> · status UMKM belum diketahui di Kendal {coverageValue("Nilai transaksi tanpa status UMKM", coverage.unknown_sme, "Rp")} miliar</>}</p>
      <p><SourceLink source={source}/>{benchmark && <> · <SourceLink source={benchmark}/></>}</p>
      <details><summary>Sidik SHA-256 berkas impor</summary>
        <ul>{[importSource, register].map(item => item && <li key={item.id}>{importTitles[item.kind]} · <code>{item.sha256}</code></li>)}</ul>
      </details>
    </div>}
    <div className="live-macro-scroll" role="region" aria-label="Tabel dampak tidak langsung" tabIndex={0}><table>
      <caption>{coverage ? "Data impor" : "Estimasi"} {row.year} · Rp miliar harga konstan 2010</caption>
      <thead><tr><th scope="col">Wilayah</th><th scope="col">{labels[metric]}</th><th scope="col">Keyakinan</th></tr></thead>
      <tbody>{(level === "desa" ? row.villages : row.districts).map(entry => {
        const region = level === "kecamatan" ? `Kecamatan ${entry.name}` : entry.name;
        return <tr key={entry.id}><th scope="row">{region}</th><td>{value(metric, entry.values[metric], region)}</td>
          <td>{grade(metric, entry.values[metric], region, resultLayer?.quality?.[entry.id] ?? "missing")}</td></tr>;
      })}
        <tr><th scope="row">Belum teralokasi</th><td>{value(metric, row.unallocated[metric], "Belum teralokasi")}</td>
          <td>{grade(metric, row.unallocated[metric], "Belum teralokasi", "missing")}</td></tr>
      </tbody>
    </table></div>
    <p className="live-macro-note">{evidence} {!coverage && <SourceLink source={source}/>}</p>
    <p className="live-macro-note">Omzet UMKM termasuk omzet pemasok. Pendapatan rumah tangga diukur dari upah, sedangkan belanja lanjutan menunjukkan potensi pengeluaran. PDRB langsung dihitung terpisah.</p></>}
  </section>;
}
