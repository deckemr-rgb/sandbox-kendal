import {
  buildPortPresentation, portEvidenceSources as sources, portPhaseOne, portPresentationAllocationNote,
  portPresentationBenchmarks as reference, portPresentationLocalities,
} from "../atlas/simulasi/port-presentation";
import audit from "../../../contracts/kendal/port-actuals-audit-2026-12-06.json";
import { EvidenceValue, type SourceArtifact, type SourceEvidence } from "./SourceEvidence";

const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
const format = (value: number) => formatter.format(value);
const percent = (value: number) => `${format(value * 100)}%`;
const presentation = buildPortPresentation();
const { operations, staff } = audit.reported;
const latestBudget = audit.budget.rows.at(-1)!;
const capex = portPhaseOne.construction.reduce((sum, row) => sum + row.capex, 0);

function source(title: string, artifact: SourceArtifact): SourceEvidence {
  return { title, kind: "source", artifacts: [artifact] };
}

function projection(title: string, artifact: SourceArtifact): SourceEvidence {
  return { title, kind: "scenario", artifacts: [artifact], note: "Kasus rencana kajian FS. Realisasi, kontrak dan persetujuan anggaran memerlukan bukti tersendiri." };
}

const capexEvidence = projection("CAPEX dan kalender konstruksi rencana PH1", sources.capex);
const operationEvidence = projection("Volume, kapasitas dan tarif rencana PH1", sources.operation);
const investmentEvidence: SourceEvidence = {
  title: "Jumlah CAPEX rencana PH1",
  kind: "calculation",
  artifacts: [sources.capex],
  note: "Jumlah belanja konstruksi dalam dua tahun kalender FS, pada harga konstan kajian.",
};
const constructionPriceEvidence: SourceEvidence = {
  title: "Konversi CAPEX ke rupiah ADHK 2010",
  kind: "calculation",
  artifacts: [sources.capex, sources.pdrb, sources.escalation],
  note: "CAPEX harga 2026 dibagi proksi deflator. Proksi memakai ADHB ÷ ADHK 2010 sektor konstruksi tahun 2025, lalu dinaikkan dengan eskalasi setahun dari model finansial FS.",
};
const operatorOutputEvidence: SourceEvidence = {
  title: "Proyeksi pendapatan kotor operator dalam rupiah ADHK 2010",
  kind: "calculation",
  artifacts: [sources.operation, sources.pdrb, sources.escalation],
  note: "Tonase proyeksi × tarif model FS, dibagi proksi deflator. Proksi memakai ADHB ÷ ADHK 2010 sektor transportasi/pergudangan tahun 2025, lalu dinaikkan dengan eskalasi setahun dari model FS.",
};
const pdrbEvidence = source("PDRB Kabupaten Kendal", sources.pdrb);
const labourEvidence = source("Jumlah penduduk bekerja dan pengangguran di Kendal", sources.labour);
const valueAddedEvidence: SourceEvidence = {
  title: "Rasio nilai tambah sektor di Jawa Tengah",
  kind: "calculation",
  artifacts: [sources.io],
  note: "Nilai tambah bruto sektor dibagi total output sektor. Rasio ini berlaku sebagai pembanding regional.",
};
const budgetEvidence = source("Anggaran operasional Pelabuhan Kendal", { title: audit.budget.locator, href: audit.budget.url,
  publisher: audit.budget.publisher, period: String(latestBudget.year) });
const operationsEvidence = source("Anggaran dan realisasi pengoperasian serta pemeliharaan", {
  title: operations.locator, href: operations.url, publisher: "Dinas Perhubungan Kabupaten Kendal", period: String(operations.year) });
const staffEvidence = source("ASN UPTD Pelabuhan", {
  title: staff.locator, href: staff.url, publisher: "Dinas Perhubungan Kabupaten Kendal", period: String(staff.year) });

export function PortPresentationEvidence({ active, running, onLoad, onPreview }: {
  active: boolean; running: boolean; onLoad: () => void; onPreview?: () => void;
}) {
  const { county2025, employment2025 } = reference;
  return <section className="km-port-evidence" aria-label="Data dan asumsi Pelabuhan Kendal PH1">
    <div className="km-port-header">
      <div><h3>Aktivasi Pelabuhan Kendal · PH1</h3>
        <p className="km-explain">Statistik makro memakai rilis hingga 30 November 2026. Jadwal, investasi, dan pendapatan operator mengikuti skenario kajian FS Desember 2026.</p></div>
      <div className="km-result-actions">
        {onPreview && <button className="kd-button kd-primary" type="button" onClick={onPreview}>Lihat pratinjau dampak</button>}
        <button className="kd-button" type="button" disabled={running} onClick={onLoad}>{active ? "Pulihkan acuan kajian PH1" : "Muat acuan kajian PH1"}</button>
      </div>
    </div>
    <dl className="km-port-highlights">
      <div><dt>Investasi rencana PH1</dt>
        <dd><EvidenceValue evidence={investmentEvidence}>Rp{format(capex)} miliar</EvidenceValue></dd>
        <small><EvidenceValue evidence={capexEvidence}>Harga 2026 · konstruksi 2027–2028</EvidenceValue></small></div>
      <div><dt>Proyeksi volume kargo PH1</dt>
        <dd><EvidenceValue evidence={operationEvidence}>{format(portPhaseOne.operation[0].tonnes)}–{format(portPhaseOne.operation.at(-1)!.tonnes)} ton/tahun</EvidenceValue></dd>
        <small><EvidenceValue evidence={operationEvidence}>Operasi 2029 sampai stabil 2033</EvidenceValue></small></div>
      <div><dt><EvidenceValue evidence={pdrbEvidence}>PDRB Kendal 2025 · ADHK 2010</EvidenceValue></dt>
        <dd><EvidenceValue evidence={pdrbEvidence}>Rp{format(county2025.pdrb_real_idr_billion)} miliar</EvidenceValue></dd>
        <small><EvidenceValue evidence={pdrbEvidence}>Rp{format(county2025.pdrb_nominal_idr_billion)} miliar ADHB</EvidenceValue> · angka sangat sementara</small></div>
      <div><dt>Penduduk Kendal bekerja</dt>
        <dd><EvidenceValue evidence={labourEvidence}>{format(employment2025.employed)} orang</EvidenceValue></dd>
        <small><EvidenceValue evidence={labourEvidence}>{format(employment2025.unemployed)} penganggur · Agustus 2025</EvidenceValue></small></div>
    </dl>
    <details className="km-sources" open>
      <summary>Jadwal dan konversi harga</summary>
      <div className="km-scroll km-port-table" tabIndex={0} role="region" aria-label="Jadwal PH1 dan konversi harga">
        <table><caption>Kasus rencana PH1 per tahun</caption>
          <thead><tr><th scope="col">Tahun</th><th scope="col">CAPEX · Rp miliar harga 2026</th>
            <th scope="col">CAPEX · Rp miliar ADHK 2010</th><th scope="col">Kargo · ton/tahun</th>
            <th scope="col">Pendapatan kotor operator · Rp miliar ADHK 2010</th></tr></thead>
          <tbody>
            {portPhaseOne.construction.map(({ year, capex: annualCapex }, index) => <tr key={year}>
              <th scope="row"><EvidenceValue evidence={capexEvidence}>{year}</EvidenceValue></th>
              <td><EvidenceValue evidence={capexEvidence}>{format(annualCapex)}</EvidenceValue></td>
              <td><EvidenceValue evidence={constructionPriceEvidence}>{format(presentation.construction[index].spend_real_idr_billion)}</EvidenceValue></td>
              <td>—</td><td>—</td>
            </tr>)}
            {presentation.operationYears.map(row => <tr key={row.year}>
              <th scope="row"><EvidenceValue evidence={operationEvidence}>{row.year}</EvidenceValue></th><td>—</td><td>—</td>
              <td><EvidenceValue evidence={operationEvidence}>{format(row.tonnes)}</EvidenceValue></td>
              <td><EvidenceValue evidence={operatorOutputEvidence}>{format(row.output)}</EvidenceValue></td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <ul className="km-port-notes">
        <li>Kapasitas kerja <EvidenceValue evidence={operationEvidence}>{format(portPhaseOne.berthCapacity)} ton/tahun</EvidenceValue>. Tarif model operator <EvidenceValue evidence={operationEvidence}>Rp{format(portPhaseOne.operatorTariff)}/ton</EvidenceValue>, dengan rentang uji <EvidenceValue evidence={operationEvidence}>Rp{format(portPhaseOne.operatorTariffRange[0])}–{format(portPhaseOne.operatorTariffRange[1])}/ton</EvidenceValue>.</li>
        <li>Arus kas FS memakai OPEX tetap <EvidenceValue evidence={operationEvidence}>Rp{format(portPhaseOne.fixedOpex)} miliar/tahun</EvidenceValue>, biaya variabel <EvidenceValue evidence={operationEvidence}>Rp{format(portPhaseOne.variableOpex)}/ton</EvidenceValue>, dan keruk <EvidenceValue evidence={operationEvidence}>Rp{format(portPhaseOne.maintenance)} miliar/tahun</EvidenceValue> pada harga kajian.</li>
      </ul>
    </details>
    <details className="km-sources" open>
      <summary>Statistik wilayah, pengadaan, dan tenaga kerja</summary>
      <ul className="km-port-notes">
        <li>Rasio nilai tambah regional BPS Jawa Tengah sebesar <EvidenceValue evidence={valueAddedEvidence}>{percent(reference.benchmarks.construction.direct_va_share)}</EvidenceValue> untuk konstruksi dan <EvidenceValue evidence={valueAddedEvidence}>{percent(reference.benchmarks.operation.direct_va_share)}</EvidenceValue> untuk jasa penunjang angkutan. Rasio ini tersedia sebagai pembanding sektoral.</li>
        <li>Rata-rata upah bersih pekerja formal Kendal <EvidenceValue evidence={source("Rata-rata upah bersih pekerja formal Kendal", sources.wage)}>Rp{format(reference.context.formal_net_monthly_wage_2025_idr)}/bulan</EvidenceValue>. RKPD mencatat <EvidenceValue evidence={source("Jumlah UMKM Kabupaten Kendal", sources.sme)}>{format(reference.context.kendal_umkm_2024)} unit UMKM Kendal pada 2024</EvidenceValue>.</li>
        <li>{portPresentationAllocationNote}</li>
      </ul>
      <div className="km-scroll km-port-table" tabIndex={0} role="region" aria-label="Data penduduk sekitar pelabuhan">
        <table><caption>Penduduk desa sekitar tapak · DKB 2024</caption>
          <thead><tr><th scope="col">Desa / kecamatan</th><th scope="col">Penduduk · orang</th></tr></thead>
          <tbody>{portPresentationLocalities.map(row => <tr key={row.id}><th scope="row">{row.name} · {row.districtName}</th>
            <td><EvidenceValue evidence={source("Penduduk " + row.name, sources.population)}>{format(row.population)}</EvidenceValue></td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
    <details className="km-sources" open>
      <summary>Catatan historis pelabuhan eksisting</summary>
      <ul className="km-port-notes">
        <li>Anggaran operasional <EvidenceValue evidence={budgetEvidence}>{latestBudget.year}</EvidenceValue> sebesar <EvidenceValue evidence={budgetEvidence}>Rp{format(latestBudget.total_idr)}</EvidenceValue> nominal, termasuk <EvidenceValue evidence={budgetEvidence}>Rp{format(latestBudget.procurement_idr)}</EvidenceValue> pengadaan barang dan jasa.</li>
        <li>Realisasi pengoperasian dan pemeliharaan <EvidenceValue evidence={operationsEvidence}>{operations.year}</EvidenceValue> mencapai <EvidenceValue evidence={operationsEvidence}>Rp{format(operations.realized_idr)}</EvidenceValue> nominal dari anggaran <EvidenceValue evidence={operationsEvidence}>Rp{format(operations.planned_idr)}</EvidenceValue>.</li>
        <li>UPTD Pelabuhan mencatat <EvidenceValue evidence={staffEvidence}>{staff.civil_servants} ASN</EvidenceValue> pada <EvidenceValue evidence={staffEvidence}>{staff.year}</EvidenceValue>.</li>
      </ul>
    </details>
    <p className="km-message"><strong>Bukti proyek yang masih diperlukan.</strong> Porsi belanja lokal, nilai tambah proyek, FTE, upah, omzet pemasok dan UMKM, serta domisili penerima menunggu kontrak, catatan transaksi, dan payroll. Dampak neto juga memerlukan data kegiatan yang berpindah dan alternatif penggunaan anggaran.</p>
  </section>;
}
