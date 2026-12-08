"use client";

import { RegionalMap } from "./spatial";
import { number, type Amount, type Computed, type Draft, type Recommendation, type Snapshot } from "./contract";

function money(value?: Amount | null) {
  return value == null ? "Belum diketahui" : number(value) + " miliar rupiah";
}

export function PortfolioResults({ computed, members, mode, year, onYear, onChoose, snapshotChanged, snapshot }: {
  snapshot?: Snapshot; computed: Computed; members: Draft; mode: string; year: number | null;
  onYear: (y: number) => void; onChoose?: (r: Recommendation, y: number) => void; snapshotChanged: boolean;
}) {
  const years = computed.result.annual;
  const annual = years.find(row => row.year === year) ?? years.at(-1);
  if (!annual) return <section id="pf-results" className="pf-panel" aria-label="Hasil tahunan">
    <p className="pf-eyebrow">{mode}</p><h2>Hasil tahunan</h2><p>Belum ada tahun yang dapat dihitung untuk susunan proyek ini.</p>
  </section>;

  const capacities = annual.capacity ?? [];
  const recommendations = (annual.recommendations ?? []).filter(row => {
    const facility = members.facilities.find(f=>f.id===row.facility_id);
    if (facility && (annual.year<facility.start_year || annual.year>facility.end_year)) return false;
    return row.selected || Number(row.covered)>0;
  });
  const building = members.projects.filter(p=>p.construction?.some(b=>b.year===annual.year));
  const serviceSources = (serviceId: string) => [...new Set(members.projects.filter(project =>
    project.service?.id === serviceId && project.start_year <= annual.year && project.end_year >= annual.year
  ).map(project => project.service?.source).filter(Boolean))];
  const completeCapacity = capacities.length > 0 && capacities.every(row => row.unmet != null && Number(row.unmet) === 0);
  const comparison = computed.marginal_by_year?.[String(annual.year)];
  const facilityEffect = computed.facility_comparison?.[String(annual.year)]?.difference;
  const selectedFacilities = members.facilities.filter(f => f.selected && f.start_year<=annual.year && annual.year<=f.end_year);
  return <section className="pf-panel pf-results" aria-label="Hasil tahunan" id="pf-results">
    <header className="pf-section-head"><div><p className="pf-eyebrow">{mode}</p><h2>Apa yang berubah bagi Kendal?</h2></div>
      <label>Tahun hasil<select value={annual.year} onChange={event => onYear(Number(event.target.value))}>
        {years.map(row => <option key={row.year}>{row.year}</option>)}</select></label></header>
    <div className="pf-outcome">
      <p>Nilai ekonomi Kabupaten Kendal pada {annual.year}</p>
      <dl className={computed.parent_id ? "pf-four-metrics" : undefined}>{[["Tanpa proyek dalam portofolio", annual.baseline], ["Dengan proyek dalam portofolio", annual.scenario], [annual.delta_status === "partial" ? "Perubahan yang sudah terhitung" : "Perubahan menurut simulasi", annual.delta], ...(computed.parent_id ? [["Perubahan dari versi sebelumnya",comparison]] : [])].map(([title, value]) =>
        <div key={title}><dt>{title}</dt><dd>{value == null ? "Belum diketahui" : number(value)}</dd></div>)}</dl>
      <small>Dalam miliar rupiah, menggunakan harga tahun 2010.</small>
      {members.projects.length>0 && <small>Proyek yang dihitung · {members.projects.map(project=>project.name).join(" · ")}</small>}
    </div>
    {annual.baseline == null && <p className="pf-note">Nilai ekonomi tanpa proyek pada {annual.year} belum tersedia. Perubahan yang dapat dihitung ditampilkan terpisah.</p>}
    {snapshot && annual.baseline_method?.includes("dipertahankan konstan") && <p className="pf-note">Simulasi menganggap nilai ekonomi tanpa proyek tetap sebesar nilai tahun {snapshot.year}.</p>}
    {annual.delta_status === "partial" && <p className="pf-warning">Sebagian dampak masih memerlukan data. Perubahan yang ditampilkan hanya mencakup bagian yang sudah dapat dihitung.</p>}
    {selectedFacilities.length>0 && facilityEffect!=null ? <p><strong>{selectedFacilities.map(f=>f.name).join(", ")}</strong> membuat nilai ekonomi Kendal pada {annual.year} {Number(facilityEffect)===0 ? "sama dengan" : number(Math.abs(Number(facilityEffect)))+" miliar rupiah lebih "+(Number(facilityEffect)>0 ? "tinggi dari" : "rendah dari")} skenario proyek utama saja.</p> : snapshotChanged ? <p className="pf-note">Data atau asumsi pembanding berubah sejak versi sebelumnya. Selisih hasil juga dipengaruhi perubahan tersebut.</p>
      : null}
    <RegionalMap values={annual.va_by_area ?? {}} year={annual.year} projects={members.projects} snapshot={snapshot} annual={annual}
      previous={computed.parent_id ? {id:computed.parent_id,change:comparison} : undefined}/>
    {building.length>0 && annual.construction_va!=null && <p>Pada {annual.year}, kegiatan pembangunan diperkirakan menyumbang {money(annual.construction_va)} pada ekonomi Kendal.</p>}
    <section className="pf-impact-block"><h3>Kebutuhan fasilitas pendukung</h3>
      {capacities.length > 0 && <ul className="pf-service-list">{capacities.map(row => <li key={row.service_id}>
        <strong>{row.service_id==="penanganan-kargo-darat-ph1-kendal" ? "Penanganan muatan di sisi darat pelabuhan" : row.service_id.replace(/[_-]+/g, " ")}</strong><span>{number(row.served)} dari {number(row.demand)} {row.unit} dapat dilayani.
        {Number(row.unmet) > 0 && " Masih kurang " + number(row.unmet) + " " + row.unit + "."}</span>{serviceSources(row.service_id).length>0 && <details><summary>Sumber dan asumsi kapasitas</summary>{serviceSources(row.service_id).map(source => <p key={source} className="pf-note">{source}</p>)}</details>}</li>)}</ul>}
      {recommendations.length ? <><h4>Rekomendasi fasilitas dari sistem</h4><div className="pf-options">{recommendations.map(row => <article key={row.facility_id}>
        <h4>{row.name.replaceAll("_", " ")}</h4>{row.selected && <span className="pf-badge">Fasilitas terpilih</span>}<p>Dapat memenuhi kebutuhan sebesar {number(row.covered)} {row.unit} pada {annual.year}. Sisa kebutuhan sebesar {number(row.remaining_gap)} {row.unit}.</p>
        <dl><dt>Biaya pembangunan</dt><dd>{money(row.capex)}</dd><dt>Biaya operasi</dt><dd>{money(row.operating_cost)}</dd></dl>
        {(members.facilities.find(facility => facility.id === row.facility_id)?.source ?? row.source) && <p className="pf-note">{members.facilities.find(facility => facility.id === row.facility_id)?.source ?? row.source}</p>}
        {onChoose ? <button type="button" onClick={() => onChoose(row, annual.year)}>{row.selected ? "Tunda fasilitas" : "Pilih fasilitas"} · {row.name.replaceAll("_", " ")}</button>
          : <span className="pf-badge">{row.selected ? "Dipilih" : "Belum dipilih"}</span>}
      </article>)}</div></> : <p className="pf-note">{completeCapacity ? "Kapasitas yang dihitung mencukupi kebutuhan pada tahun ini." :
        capacities.length ? "Belum ada usulan fasilitas untuk kebutuhan ini." : "Belum ada perhitungan kebutuhan dan kapasitas layanan pada tahun ini."}</p>}
    </section>
  </section>;
}


