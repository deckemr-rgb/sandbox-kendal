"use client";

import { useState, type ReactNode } from "react";
import { Anchor, ArrowUpRight, MapPin } from "lucide-react";
import { EvidenceValue } from "../../komponen/SourceEvidence";
import history from "../../../../contracts/kendal/port-actuals-audit-2026-12-06.json";
import regional from "../../../../contracts/kendal/atlas-port-regional.json";
import { atlasRegional, impactEvidence, portCapex, portSchedule, portSite } from "./project-evidence";
import { portEvidenceSources } from "./port-presentation";
import { portExample } from "../../katalog/model";
import type { ProjectMetric, ProjectSnapshot } from "./project-calculation";

const money = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
function format(value: number) {
  return value !== 0 && Math.abs(value) < 0.001 ? value.toLocaleString("id-ID", { maximumSignificantDigits: 2 }) : money.format(value);
}
function metricValue(metric?: ProjectMetric) {
  return metric?.value == null ? "Belum tersedia" : format(metric.value);
}

export function ProjectInfo({ name, snapshot, isPort, portScenario, presentation, investment, basisControl, selectedYear, onYear, onOpen, actionLabel, error, onRetry }: {
  name: string; snapshot?: ProjectSnapshot; isPort: boolean; portScenario?: boolean;
  investment?: string;
  basisControl?: ReactNode;
  presentation?: boolean; selectedYear?: number; onYear?: (year:number) => void;
  onOpen?: () => void; actionLabel?: string; error?: string; onRetry?: () => void;
}) {
  const [pickedYear, setPickedYear] = useState<number>();
  const year = snapshot?.years.find(row => row.year === (onYear ? selectedYear : pickedYear)) ?? snapshot?.years.find(row => row.year === snapshot.defaultYear) ?? snapshot?.years[0];
  const metric = (id: string) => [...(year?.macro ?? []), ...(year?.trickleDown ?? [])].find(row => row.id === id);
  const jobs = metric("constructionJobs");
  const operations = metric("operationJobs");
  const bestJobs = (operations?.value || (isPort && snapshot?.port && year && year.year >= snapshot.port.operationYear)) ? operations : jobs;
  const pdrb = metric("pdrbDelta");
  const site = year?.localEffects.find(row => row.id !== "unallocated" && row.allocationShare === 1);
  const budget = investment ? Number(investment.replace(",", ".")) : undefined;
  const flows = [{ id: "supplierSales", label: "Penjualan pemasok" }, { id: "smeSales", label: "Bagian UMKM" }, { id: "householdIncome", label: "Pendapatan rumah tangga" }];
  const scale = Math.max(...flows.map(row => Math.abs(metric(row.id)?.value ?? 0)), 0);
  const showMetric = (item: ProjectMetric | undefined, title: string) => <EvidenceValue evidence={impactEvidence(item,title,year?.year ?? snapshot?.defaultYear ?? 0,snapshot)}>{metricValue(item)}</EvidenceValue>;
  const actual = history.reported.operations;
  return <div className="sp-info">
    <div className="sp-info-type">{isPort ? <Anchor size={15}/> : <MapPin size={15}/>} {presentation ? "Kajian PH1 · FS dan BPS" : isPort ? (portScenario ? "Skenario Pelabuhan Kendal" : "Contoh dari studi kelayakan") : "Skenario pengguna"}</div>
    <h3>{name}</h3>
    {isPort && <p className="sp-plan">Lokasi dermaga · <EvidenceValue evidence={{kind:"source",title:"Koordinat dermaga Pelabuhan Kendal",artifacts:[portSite]}}>
      {portExample.coordinate[1].toFixed(6)}, {portExample.coordinate[0].toFixed(6)}</EvidenceValue></p>}
    {year && snapshot && <>
      <div className="sp-year"><label>Tahun dampak <select aria-label="Tahun dampak proyek" value={year.year} onChange={event => (onYear ?? setPickedYear)(Number(event.target.value))}>{snapshot.years.map(item => <option key={item.year}>{item.year}</option>)}</select></label></div>
      {site && <p className="sp-plan">{site.name}{site.districtName && " · Kec. " + site.districtName}</p>}
      {isPort && snapshot.port && <p className="sp-plan"><EvidenceValue evidence={{kind:"scenario",title:"Jadwal dan kapasitas rencana",artifacts:[portSchedule]}}>Tahap 1 · konstruksi {snapshot.port.constructionStartYear}, operasi {snapshot.port.operationYear} · {money.format(snapshot.port.capacityTonnesPerYear)} ton/tahun</EvidenceValue>
        {snapshot.port.capexRealIdrBillion != null && <> · Investasi <EvidenceValue evidence={{kind:"scenario",title:"Investasi rencana PH1",artifacts:[portCapex]}}>Rp {format(snapshot.port.capexRealIdrBillion)} miliar (harga {snapshot.port.capexBaseYear})</EvidenceValue></>}</p>}
      {budget != null && Number.isFinite(budget) && <p className="sp-plan">Investasi <EvidenceValue evidence={{title:"Investasi proyek",kind:"scenario",note:"Nilai investasi diisi pengguna saat menyimpan proyek.",artifacts:[{title:name,locator:snapshot.runId}]}}>Rp {format(budget)} miliar · harga {snapshot.priceBaseYear}</EvidenceValue></p>}
      {isPort && <div className="sp-port-reference">
        <p><small>Realisasi operasional dan pemeliharaan · {actual.year}</small><br/>
          <EvidenceValue evidence={{kind:"source",title:"Realisasi operasional dan pemeliharaan",artifacts:[{title:"Renja Dishub Kendal 2025",href:actual.url,publisher:"Dinas Perhubungan Kabupaten Kendal",period:String(actual.year),locator:actual.locator}]}}>Rp{format(actual.realized_idr)}</EvidenceValue></p>
        <p><small>Proyeksi Atlas · tambahan nilai tambah Kendal, tahap 1–3</small><br/>
          <EvidenceValue evidence={{kind:"calculation",title:"Tambahan nilai tambah kumulatif Kabupaten Kendal",artifacts:[atlasRegional,portEvidenceSources.io],note:"Selisih nilai tambah dengan program dan tanpa program dalam kajian Atlas, kumulatif sepanjang periode."}}>Rp{format(regional.regionalImpact.kendal.totals.ntb.difference)} miliar · {regional.periode}</EvidenceValue></p>
      </div>}
      <div className="sp-kpis">
        <div><span>Perubahan PDRB Kendal</span><strong>{showMetric(pdrb,"Perubahan PDRB Kendal")}</strong><small>Rp miliar riil · neto</small></div>
        <div><span>{bestJobs === operations ? "Pekerjaan operasi" : "Pekerjaan konstruksi"}</span><strong>{showMetric(bestJobs,"Pekerjaan neto")}</strong><small>{bestJobs === operations ? "setara pekerja penuh waktu" : "setara pekerja penuh setahun"}</small></div>
      </div>
      {!!jobs?.value && !!operations?.value && <p>Pekerjaan konstruksi tambahan · {showMetric(jobs,"Pekerjaan konstruksi")} setara pekerja penuh setahun</p>}
      <div className="sp-flow-title"><b>Dampak ke ekonomi lokal</b><span>Rp miliar riil</span></div>
      <div className="sp-flows">{flows.map(({id, label}, i) => {
        const row = metric(id);
        return <div key={id}><div className="sp-flow-label"><span>{label}{row?.status === "recorded" && <small> · tercatat</small>}</span><strong>{showMetric(row,label)}</strong></div>
          {row?.value != null && <div className="sp-track" aria-hidden="true"><i style={{width: (scale ? 100 * Math.abs(row.value) / scale : 0) + "%", background: ["#2682a8", "#21a398", "#768bb6"][i]}}/></div>}
        </div>;
      })}</div>
      <p className="sp-footnote">{isPort && !portScenario ? "Studi menyediakan jadwal dan kapasitas. Nilai tambah, pengadaan dan upah masih memerlukan data." : "Proyeksi berdasarkan asumsi. Bagian UMKM sudah termasuk dalam penjualan pemasok."}</p>
      <details className="sp-method"><summary>Arti angka dan sebaran wilayah</summary>
        <p>Kartu ini menampilkan selisih untuk seluruh Kendal dengan dan tanpa proyek pada tahun yang sama. Peta menunjukkan bagian yang dapat ditempatkan di tiap wilayah. Pengurangan akibat kegiatan yang tergeser atau alternatif penggunaan anggaran dapat tercatat sebagai dampak belum teralokasi. Angka rupiah memakai harga konstan {snapshot.priceBaseYear}.</p>
        {year.localEffects.map(region => <div key={region.id}><b>{region.name}</b>{region.districtName && " · " + region.districtName}
          {region.metrics.filter(m => ["pdrbDelta", "supplierSales", "householdIncome"].includes(m.id) && m.value != null).map(m =>
            <p key={m.id}>{m.label} · {showMetric(m,m.label + " · " + region.name)} {m.unit}</p>)}</div>)}
        {!year.localEffects.length && <p>Sebaran per desa belum tersedia untuk tahun ini.</p>}
      </details>
    </>}
    {!year && <p role="status">{error || "Mengambil hasil perhitungan…"} {error && <button type="button" onClick={onRetry}>Coba lagi</button>}</p>}
    {basisControl}
    {onOpen && <button className="sp-text-action" type="button" onClick={onOpen}>{actionLabel}<ArrowUpRight size={14}/></button>}
  </div>;
}
