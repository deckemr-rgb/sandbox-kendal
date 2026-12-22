import { Activity, ArrowDown, BarChart3, ChevronRight, Factory, TrendingUp, Users } from "lucide-react";
import { EvidenceValue } from "../../komponen/SourceEvidence";
import { atlasRegister, calculated, laborRelease, laborRelease2026, perCapitaReference, populationReference,
  priceIndicators, snapshotSource, sourceArtifact, sourced, type Snapshot } from "./data";
import { format, Metrics, percentage, percentageFixed, SourceLine } from "./fields";
import { compareValues, pdrbStatus } from "./model";

export function ExecutiveOverview({ data }: { data: Snapshot }) {
  const { history, latest_year, sectors } = data.baseline;
  const baseline = history.find(row => row.year === latest_year)!;
  const previous = history.find(row => row.year === latest_year - 1);
  const growth = previous ? compareValues(previous.pdrb_real_idr_billion, baseline.pdrb_real_idr_billion).percent : null;
  const leadingSectors = sectors.flatMap(sector => {
    const row = sector.history.find(row => row.year === latest_year);
    return row ? [{ id: sector.id, name: sector.title, share: row.pdrb_nominal_idr_billion / baseline.pdrb_nominal_idr_billion * 100 }] : [];
  }).sort((first, second) => second.share - first.share).slice(0, 3);
  const population = populationReference.peopleByYear.get(latest_year);
  const perCapita = population ? baseline.pdrb_nominal_idr_billion * 1000 / population : null;
  const growthSource = snapshotSource(data, "bps-pdrb-brs-2025") ?? snapshotSource(data, data.baseline.source_id);
  const officialSource = snapshotSource(data, data.baseline.source_id);
  const employmentSource = snapshotSource(data, data.employment.source_id);
  const employmentContext = data.indicators.find(item => item.id === "employment_2026_report");
  const contextSource = snapshotSource(data, employmentContext?.source_id);
  const peak = Math.max(1, ...history.map(row => row.pdrb_real_idr_billion));
  const pdrbArtifacts = officialSource ? [sourceArtifact(officialSource), atlasRegister] : [atlasRegister];
  const laborArtifacts = [{ title: "Keadaan Ketenagakerjaan Kabupaten Kendal Agustus 2025", publisher: "BPS Kabupaten Kendal", href: laborRelease,
    period: data.employment.period }, atlasRegister];
  const perCapitaArtifacts = [...pdrbArtifacts, sourceArtifact(populationReference.source, String(latest_year))];
  if (latest_year === 2025) perCapitaArtifacts.unshift(sourceArtifact(perCapitaReference));

  return <section className="calc-executive" aria-labelledby="calc-executive-title">
    <div className="calc-executive-head">
      <div><h2 id="calc-executive-title">Ringkasan eksekutif</h2><p>Kabupaten Kendal</p></div>
      <a href="#pdrb">Buka kalkulator <ArrowDown size={15} aria-hidden="true"/></a>
    </div>
    <dl className="calc-executive-kpis">
      <div>
        <dt><TrendingUp aria-hidden="true"/> Pertumbuhan riil {latest_year}</dt>
        <dd><strong><EvidenceValue evidence={sourced(`Pertumbuhan riil Kendal ${latest_year}`, growthSource, { period: String(latest_year),
          note: "Perubahan tahunan PDRB ADHK. Nilai Kabupaten Kendal dihitung dari deret BPS dan diperiksa silang dengan Atlas Kendal.",
          additional: pdrbArtifacts.filter(artifact => artifact.title !== growthSource?.title) })}>{percentageFixed(growth)}</EvidenceValue></strong><small>terhadap {latest_year - 1}</small></dd>
        <dd className="calc-kpi-source">{growthSource?.url && <a href={growthSource.url}>Berita Resmi Statistik PDRB Kendal</a>}</dd>
      </div>
      <div>
        <dt><BarChart3 aria-hidden="true"/> PDRB nominal {latest_year}</dt>
        <dd><strong><EvidenceValue evidence={sourced(`PDRB nominal Kendal ${latest_year}`, officialSource, { period: String(latest_year),
          note: `${pdrbStatus(baseline.status)}. Nilai Rp miliar dibagi 1.000 menjadi Rp triliun.`, additional: [atlasRegister] })}>
          {format(baseline.pdrb_nominal_idr_billion / 1000)}</EvidenceValue></strong><small>Rp triliun · ADHB</small></dd>
        <dd className="calc-kpi-source">BPS Kendal · {pdrbStatus(baseline.status)}</dd>
      </div>
      <div>
        <dt><Users aria-hidden="true"/> Tingkat pengangguran terbuka</dt>
        <dd><strong><EvidenceValue evidence={sourced("Tingkat pengangguran terbuka Kendal", employmentSource, { additional: laborArtifacts })}>
          {percentageFixed(data.employment.unemployment_rate_pct)}</EvidenceValue></strong><small>{data.employment.period}</small></dd>
        <dd className="calc-kpi-source"><span>Sakernas · <EvidenceValue evidence={sourced("Penduduk bekerja di Kendal", employmentSource, { additional: laborArtifacts })}>
          {format(data.employment.employed)}</EvidenceValue> orang bekerja</span></dd>
      </div>
      <div>
        <dt><Activity aria-hidden="true"/> PDRB per kapita {latest_year}</dt>
        <dd><strong><EvidenceValue evidence={calculated(`PDRB nominal per kapita Kendal ${latest_year}`,
          "PDRB nominal dibagi proyeksi penduduk BPS pada tahun yang sama, dalam Rp juta per jiwa.", perCapitaArtifacts)}>{format(perCapita)}</EvidenceValue></strong><small>Rp juta per jiwa · ADHB</small></dd>
        <dd className="calc-kpi-source"><a href={populationReference.source.url}>Olahan PDRB dan proyeksi penduduk BPS</a></dd>
      </div>
    </dl>
    <div className="calc-overview-charts">
      <figure className="calc-chart" aria-labelledby="calc-chart-real">
        <figcaption id="calc-chart-real"><BarChart3 size={17} aria-hidden="true"/> Tren PDRB riil Kabupaten Kendal</figcaption>
        <p className="calc-meta">Rp triliun · ADHK {data.price_base_year}</p>
        <ol className="calc-trend">
          {history.map(row => <li key={row.year}>
            <EvidenceValue className="calc-trend-value" evidence={sourced(`PDRB riil Kendal ${row.year}`, officialSource, { period: String(row.year),
              note: `${pdrbStatus(row.status)}. ADHK ${data.price_base_year}, ditampilkan dalam Rp triliun.`, additional: [atlasRegister] })}>
              <span className="calc-trend-column" aria-hidden="true"><span className={row.year === latest_year ? "calc-trend-current" : undefined} style={{ height: `${row.pdrb_real_idr_billion / peak * 100}%` }}/></span>
              <strong>{format(row.pdrb_real_idr_billion / 1000)}</strong>
            </EvidenceValue><span>{row.year}</span>
          </li>)}
        </ol>
      </figure>
      <figure className="calc-chart" aria-labelledby="calc-chart-sector">
        <figcaption id="calc-chart-sector"><Factory size={17} aria-hidden="true"/> Tiga lapangan usaha terbesar</figcaption>
        <p className="calc-meta">Pangsa PDRB nominal {latest_year} · %</p>
        <ol className="calc-share">
          {leadingSectors.map(sector => <li key={sector.id}>
            <span>{sector.name}</span><strong><EvidenceValue evidence={calculated(`Pangsa ${sector.name} ${latest_year}`,
              "PDRB nominal sektor ÷ total PDRB nominal Kabupaten Kendal × 100%.", pdrbArtifacts)}>{percentage(sector.share)}</EvidenceValue></strong>
            <span className="calc-share-track" aria-hidden="true"><span style={{ width: `${sector.share}%` }}/></span>
          </li>)}
        </ol>
      </figure>
    </div>
    <SourceLine source={officialSource}/>
    {employmentContext?.unemployment_rate_pct != null && <p className="calc-meta calc-context">
      <strong><EvidenceValue evidence={sourced("Tingkat pengangguran terbuka Kendal 2026", laborRelease2026, {
        note: "Tabel BPS di Satu Data mengonfirmasi angka tahunan yang dipakai Atlas. Bulan survei belum terverifikasi.",
        additional: [...(contextSource ? [sourceArtifact(contextSource)] : []), atlasRegister],
      })}>{percentageFixed(employmentContext.unemployment_rate_pct)}</EvidenceValue></strong> TPT 2026. Bulan survei belum terverifikasi.
      {" "}<a href={laborRelease2026.url ?? undefined}>BPS Kendal · Satu Data</a>
    </p>}
    <aside className="calc-overview-prices" aria-label="Konteks nasional">
      {priceIndicators(data).map(indicator => <div key={indicator.id}>
        <span>{indicator.title}</span>
        <strong><EvidenceValue evidence={sourced(indicator.title, indicator.source)}>
          {indicator.value == null ? "Belum tersedia" : indicator.unit === "Rp/USD" ? `${format(indicator.value)} Rp/USD` : percentageFixed(indicator.value)}
          {indicator.value != null && indicator.unit === "% yoy" && <small> yoy</small>}
        </EvidenceValue></strong>
        {indicator.source?.url && <a href={indicator.source.url}>{indicator.source.observation_period} · BI</a>}
      </div>)}
      <a className="calc-open-prices" href="#harga-kurs">Hitung harga dan kurs <ChevronRight size={16} aria-hidden="true"/></a>
    </aside>
  </section>;
}

export function PortReference({ example }: { example?: Snapshot["example"] }) {
  const reference = (title: string) => calculated(title, "Parameter rencana aktivasi pada kajian F1.",
    example ? [sourceArtifact(example.source)] : [], "scenario");
  return <section className="calc-port" aria-labelledby="calc-port-title">
    <h3 id="calc-port-title">Acuan kajian Pelabuhan Kendal</h3>
    {example ? <>
      <p><strong className="calc-port-tag">F1</strong> Rencana aktivasi tahap 1 ({example.schedule.phase_id})</p>
      <Metrics values={[
        ["Rencana awal konstruksi", String(example.schedule.construction_start_year), reference("Rencana awal konstruksi")],
        ["Rencana awal operasi", String(example.schedule.operation_year), reference("Rencana awal operasi")],
        ["Kapasitas rencana · ton/tahun", format(example.capacity_tonnes_per_year), reference("Kapasitas rencana Pelabuhan Kendal")],
      ]}/>
      <SourceLine source={example.source} label="Metadata kajian"/>
    </> : <p className="calc-meta">Kalender dan kapasitas kajian belum tersedia.</p>}
    <p><a href="/atlas/simulasi/klasik#simulasi-makro">Buka simulasi makro Pelabuhan Kendal</a></p>
  </section>;
}
