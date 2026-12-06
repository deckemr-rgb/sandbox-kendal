import {
  buildPortPresentation, portPhaseOne, portPresentationAllocationNote, portPresentationAssumptions as assumptions,
  portPresentationBenchmarks as reference, portPresentationLocalities,
} from "../atlas/simulasi/port-presentation";
import audit from "../../../contracts/kendal/port-actuals-audit-2026-12-06.json";

const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
const format = (value: number) => formatter.format(value);
const percent = (value: number) => `${format(value * 100)}%`;
const presentation = buildPortPresentation();
const { operations: historicalOperations, staff: historicalStaff } = audit.reported;
const latestBudget = audit.budget.rows.at(-1)!;

export function PortPresentationEvidence({ active, running, onLoad, onPreview }: {
  active: boolean; running: boolean; onLoad: () => void; onPreview?: () => void;
}) {
  const { county2025, construction2025, operation2025, constructionLabor, employment2025, source } = reference;
  const capex = portPhaseOne.construction.reduce((sum, row) => sum + row.capex, 0);
  return <section className="km-port-evidence" aria-label="Data dan asumsi Pelabuhan Kendal PH1">
    <div className="km-port-header">
      <div><h3>Aktivasi Pelabuhan Kendal · PH1</h3>
        <p className="km-explain">{active ? "Acuan presentasi terisi dari kajian FS, statistik resmi, dan asumsi yang dapat diubah." :
          "Muat acuan presentasi untuk menghitung ekonomi proyek dengan kalender PH1."}</p>
        <p className="km-explain">Batas data statistik makro 30 November 2026. Skenario PH1 memakai kajian FS Desember 2026.</p></div>
      <div className="km-result-actions">
        {onPreview && <button className="kd-button kd-primary" type="button" onClick={onPreview}>Lihat pratinjau dampak</button>}
        <button className="kd-button" type="button" disabled={running} onClick={onLoad}>{active ? "Pulihkan asumsi presentasi PH1" : "Isi asumsi presentasi PH1"}</button>
      </div>
    </div>
    <dl className="km-port-highlights">
      <div><dt>Investasi rencana PH1</dt><dd>Rp{format(capex)} miliar</dd><small>Harga 2026 · konstruksi 2027–2028</small></div>
      <div><dt>Proyeksi volume kargo PH1</dt><dd>99.912–333.040 ton/tahun</dd><small>Operasi 2029 sampai stabil 2033</small></div>
      <div><dt>PDRB Kendal 2025 · ADHK 2010</dt><dd>Rp{format(county2025.pdrb_real_idr_billion)} miliar</dd><small>Rp{format(county2025.pdrb_nominal_idr_billion)} miliar ADHB · angka sangat sementara</small></div>
      <div><dt>Penduduk Kendal bekerja</dt><dd>{format(employment2025.employed)} orang</dd><small>{format(employment2025.unemployed)} pengangguran · Sakernas Agustus 2025</small></div>
    </dl>
    <details className="km-sources" open>
      <summary>Jadwal, satuan, dan dasar pembanding</summary>
      <div className="km-scroll km-port-table" tabIndex={0} role="region" aria-label="Jadwal PH1 dan konversi harga">
        <table><caption>Pengeluaran konstruksi dan keluaran operator per tahun</caption>
          <thead><tr><th scope="col">Tahun</th><th scope="col">CAPEX · Rp miliar harga 2026</th>
            <th scope="col">CAPEX · Rp miliar ADHK 2010</th><th scope="col">Kargo · ton/tahun</th>
            <th scope="col">Keluaran operator · Rp miliar ADHK 2010</th></tr></thead>
          <tbody>{portPhaseOne.construction.map(({ year, capex }, index) => <tr key={year}>
            <th scope="row">{year}</th><td>{format(capex)}</td><td>{format(presentation.construction[index].spend_real_idr_billion)}</td><td>—</td><td>—</td>
          </tr>)}{presentation.operationYears.map(row => <tr key={row.year}>
            <th scope="row">{row.year}</th><td>—</td><td>—</td><td>{format(row.tonnes)}</td><td>{format(row.output)}</td>
          </tr>)}</tbody></table>
      </div>
      <ul className="km-port-notes">
        <li><strong>Kajian FS.</strong> F2 §4 dan F3 §§1, 4, Desember 2026. CAPEX 40% pada 2027 dan 60% pada 2028. Kapasitas kerja {format(portPhaseOne.berthCapacity)} ton/tahun. Tarif uji operator Rp{format(portPhaseOne.operatorTariff)}/ton harga 2026, dalam rentang Rp{format(portPhaseOne.operatorTariffRange[0])}–{format(portPhaseOne.operatorTariffRange[1])}/ton.</li>
        <li><strong>Konversi harga.</strong> Indeks proksi 2026 ialah ADHB 2025 ÷ ADHK 2010 tahun 2025 × 1,025, dengan eskalasi satu tahun dari model FS. Konstruksi memakai Rp{format(construction2025.pdrb_nominal_idr_billion)} ÷ Rp{format(construction2025.pdrb_real_idr_billion)} miliar. Transportasi/pergudangan memakai Rp{format(operation2025.pdrb_nominal_idr_billion)} ÷ Rp{format(operation2025.pdrb_real_idr_billion)} miliar. Bagi nilai FS harga 2026 dengan indeks masing-masing ({format(reference.constructionPriceIndex2026)} dan {format(reference.operationPriceIndex2026)}). <a href={source.county.url ?? undefined} target="_blank" rel="noreferrer">BPS Kendal Dalam Angka 2026, Tabel 12.1–12.2, hlm. 388–391</a></li>
        <li><strong>Tanpa PH1.</strong> Tahun konstruksi menguji seluruh porsi CAPEX publik dari struktur S-B ({percent(portPhaseOne.publicFundingShare)}) untuk alternatif konstruksi pada tahun yang sama, dengan porsi Kendal {percent(assumptions.alternativeConstructionLocalShare)}. Pada operasi, PH1 mulai dari nol layanan tambahan. Untuk PDRB dan FTE neto, kurangi kegiatan Kendal lain sebesar {percent(assumptions.displacedOperationShare)} dari NTB dan FTE bruto PH1. Sumber skema pendanaan ialah model finansial FS S-B. Porsi belanja alternatif dan pengalihan adalah asumsi skenario.</li>
      </ul>
    </details>
    <details className="km-sources" open>
      <summary>Pengadaan, upah, UMKM, dan data wilayah</summary>
      <ul className="km-port-notes">
        <li><strong>Nilai tambah.</strong> NTB/output memakai I-31 konstruksi ({percent(reference.benchmarks.construction.direct_va_share)}) dan I-39 jasa penunjang angkutan ({percent(reference.benchmarks.operation.direct_va_share)}). Pangsa pengeluaran konstruksi di Kendal {percent(assumptions.constructionLocalShare)} dan pangsa pembelian input operasi di Kendal {percent(assumptions.operationLocalInputShare)} adalah asumsi. <a href={source.io.url ?? undefined} target="_blank" rel="noreferrer">I-O domestik Jawa Tengah 2016, baris 2090 dan 2100</a></li>
        <li><strong>Mikro dan biaya.</strong> Tahun 2029 memakai volume × tarif = keluaran operator dan I-O untuk memisahkan input antara serta NTB. Tahun 2030–2033 menjaga pembagian yang sama lewat baris keluaran operasi. Arus kas FS memakai OPEX tetap Rp{format(portPhaseOne.fixedOpex)} miliar/tahun, Rp{format(portPhaseOne.variableOpex)}/ton variabel dan Rp{format(portPhaseOne.maintenance)} miliar/tahun keruk, seluruhnya harga 2026. Rujuk arus kas FS untuk laba/rugi dan kebutuhan subsidi.</li>
        <li><strong>Upah dan tenaga kerja.</strong> Proksi {format(reference.constructionStaffPerBillion)} pekerja setara penuh per Rp1 miliar NTB memakai {format(constructionLabor.worked_35_plus)} pekerja konstruksi dengan 35+ jam per minggu. Upah acuan formal Rp{format(reference.context.formal_net_monthly_wage_2025_idr)}/bulan nominal 2025 dibagi deflator PDRB total 2025. Hasilnya setara Rp{format(reference.realWagePerYear * 1_000)} juta/tahun ADHK 2010 dan {percent(reference.projectWageShare)} NTB untuk proksi upah langsung. FTE operasi memakai porsi upah dan acuan upah yang sama. <a href={source.county.url ?? undefined} target="_blank" rel="noreferrer">Sakernas Agustus 2025, Tabel 3.2.6, hlm. 70–72</a> · <a href={source.wage.url ?? undefined} target="_blank" rel="noreferrer">BPS Jateng, tabel upah bersih pekerja formal 2025</a></li>
        <li><strong>Satu putaran transaksi.</strong> Porsi NTB pemasok menurut I-O ialah {percent(reference.benchmarks.construction.supplier_va_share)} untuk konstruksi dan {percent(reference.benchmarks.operation.supplier_va_share)} untuk operasi. Model mengasumsikan {percent(assumptions.smePurchaseShare)} pengadaan lokal ke UMKM, {percent(assumptions.supplierWageShare)} NTB pemasok menjadi upah, dan {percent(assumptions.householdLocalSpendShare)} pendapatan upah dibelanjakan kembali di Kendal. RKPD mencatat {format(reference.context.kendal_umkm_2024)} unit UMKM Kendal 2024 sebagai konteks. Omzet UMKM termasuk dalam omzet pemasok. Upah masuk dalam NTB dan potensi belanja ditampilkan sebagai arus pengeluaran. <a href={source.sme.url ?? undefined} target="_blank" rel="noreferrer">RKPD Kendal 2026, urusan koperasi dan UKM, hlm. PDF 127</a></li>
        <li><strong>Bobot wilayah.</strong> {portPresentationAllocationNote} <a href={source.industries.url ?? undefined} target="_blank" rel="noreferrer">Dinas Kendal, tabel industri kecil per kecamatan 2019, kolom H</a> · {source.population.title}, {source.population.publisher}.</li>
      </ul>
      <div className="km-scroll km-port-table" tabIndex={0} role="region" aria-label="Data wilayah dan bobot presentasi">
        <table><caption>Data wilayah dan asumsi bagian arus Kendal per desa</caption>
          <thead><tr><th scope="col">Desa / kecamatan</th><th scope="col">Penduduk 2024 · orang</th>
            <th scope="col">Industri kecil kecamatan 2019 · unit</th><th scope="col">Pemasok</th><th scope="col">Rumah tangga</th></tr></thead>
          <tbody>{portPresentationLocalities.map(row => <tr key={row.id}><th scope="row">{row.name} · {row.districtName}</th>
            <td>{format(row.population)}</td><td>{format(row.industries)}</td><td>{percent(row.supplierShare)}</td><td>{percent(row.householdShare)}</td>
          </tr>)}</tbody></table>
      </div>
    </details>
    <details className="km-sources" open>
      <summary>Catatan historis pelabuhan eksisting</summary>
      <ul className="km-port-notes">
        <li>Anggaran operasional {latestBudget.year} Rp{format(latestBudget.total_idr)} nominal, termasuk Rp{format(latestBudget.procurement_idr)} pengadaan barang dan jasa. <a href={audit.budget.url} target="_blank" rel="noreferrer">{audit.budget.locator}</a></li>
        <li>Realisasi pengoperasian dan pemeliharaan {historicalOperations.year} mencapai Rp{format(historicalOperations.realized_idr)} nominal dari anggaran Rp{format(historicalOperations.planned_idr)}. <a href={historicalOperations.url} target="_blank" rel="noreferrer">{historicalOperations.locator}</a></li>
        <li>UPTD Pelabuhan mencatat {historicalStaff.civil_servants} ASN pada {historicalStaff.year}. <a href={historicalStaff.url} target="_blank" rel="noreferrer">{historicalStaff.locator}</a></li>
      </ul>
      <p className="km-explain">Angka ini memberi konteks operasi eksisting. Perhitungan memakai perubahan layanan dan pengadaan tambahan PH1.</p>
    </details>
    <p className="km-message"><strong>Bukti proyek yang masih diperlukan.</strong> Manifes dan faktur jasa untuk operasi. Kontrak, invoice pemasok dan register UMKM untuk realisasi pengadaan. Catatan jam kerja, rekrutmen, upah dan domisili untuk FTE terukur serta sebaran pendapatan. Alternatif dana publik memerlukan rincian program dan anggaran pembanding.</p>
  </section>;
}
