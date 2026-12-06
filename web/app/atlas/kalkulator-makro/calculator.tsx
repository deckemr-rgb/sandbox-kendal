"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { compareValues, implicitDeflator, laborScenario, macroProjection, moneyScenario, pdrbStatus } from "./model";
import { AtlasComparison } from "./series";
import { dateLabel, format, Metrics, NumberField, numeric, percentage, SourceLine } from "./fields";
import { nominalReference, populationReference, priceIndicators, snapshotSource, type Snapshot } from "./data";
import { ExecutiveOverview, PortReference } from "./overview";
import { LinkedMacroImpact } from "../../komponen/LiveMacroImpact";

const endpoint = "/api/v3/kendal/macro/snapshot";
const inRange = (value: number, minimum: number, maximum: number) => Number.isFinite(value) && value >= minimum && value <= maximum;
const initialPopulation = (year: number) => String(populationReference.peopleByYear.get(year) ?? "");
const loadPortExample = (signal: AbortSignal) => import("../simulasi/project-calculation").then(module => module.previewPortPresentation(signal));

function RegionalProduct({ data }: { data: Snapshot }) {
  const { history, sectors, growth_rate_pct, latest_year, source_id } = data.baseline;
  const latest = history.find(item => item.year === latest_year)!;
  const priorYear = history.find(item => item.year === latest_year - 1);
  const latestDeflator = implicitDeflator(latest);
  const previousDeflator = priorYear ? implicitDeflator(priorYear) : null;
  const deflatorChange = latestDeflator == null || previousDeflator == null
    ? null : compareValues(previousDeflator, latestDeflator).percent;
  const [year, setYear] = useState(latest_year);
  const [sectorId, setSectorId] = useState("");
  const [population, setPopulation] = useState(() => initialPopulation(latest_year));
  const [baselineGrowth, setBaselineGrowth] = useState<keyof typeof growth_rate_pct>("base");
  const [scenarioGrowth, setScenarioGrowth] = useState(String(growth_rate_pct.base));
  const [prices, setPrices] = useState(() => deflatorChange == null ? "" : String(Number(deflatorChange.toFixed(2))));
  const [horizon, setHorizon] = useState("5");
  const yearSectors = sectors.filter(sector => sector.history.some(row => row.year === year));
  const series = yearSectors.find(item => item.id === sectorId)?.history ?? history;
  const current = series.find(item => item.year === year)!;
  const county = history.find(item => item.year === year)!;
  const previous = series.find(item => item.year === year - 1);
  const nominal = current.pdrb_nominal_idr_billion;
  const real = current.pdrb_real_idr_billion;
  const validProjection = inRange(numeric(scenarioGrowth), -99, 100) && inRange(numeric(prices), -99, 100)
    && Number.isInteger(numeric(horizon)) && inRange(numeric(horizon), 1, 30);
  const projection = validProjection ? macroProjection(latest, growth_rate_pct[baselineGrowth], numeric(scenarioGrowth), numeric(prices), numeric(horizon)) : [];
  const last = projection.at(-1);
  const status = pdrbStatus(current.status);
  const populationValue = numeric(population);
  const populationDefault = initialPopulation(year);
  const perCapita: [string, ReactNode][] = sectorId ? [] : [["PDRB nominal per kapita · Rp juta",
    Number.isSafeInteger(populationValue) && populationValue > 0 ? format(nominal * 1000 / populationValue) : "—"]];

  return <section id="pdrb" className="calc-card" aria-labelledby="calc-pdrb">
    <h2 id="calc-pdrb">PDRB, pertumbuhan, dan struktur sektor</h2>
    <p>Gunakan deret tahunan kabupaten dan 17 lapangan usaha. Basis harga riil ADHK {data.price_base_year}.</p>
    <div className="calc-fields">
      <label>Tahun observasi<select value={year} onChange={event => {
        const nextYear = Number(event.target.value);
        setYear(nextYear);
        setPopulation(initialPopulation(nextYear));
        if (sectorId && !sectors.find(item => item.id === sectorId)?.history.some(item => item.year === nextYear)) setSectorId("");
      }}>
        {history.map(item => <option key={item.year}>{item.year}</option>)}</select></label>
      <label>Lapangan usaha<select value={sectorId} onChange={event => setSectorId(event.target.value)}>
        <option value="">Seluruh Kabupaten Kendal</option>{yearSectors.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
      {!sectorId && <NumberField label="Penduduk pada tahun yang sama (jiwa)" value={population} onChange={setPopulation} min={1} step="1"
        description={populationDefault === "" ? "Proyeksi untuk tahun ini belum tersedia." : population === populationDefault ? "Proyeksi BPS hasil SP2020 · dapat disunting" : "Nilai isian pengguna"}/>}
    </div>
    <p className="calc-meta">Observasi {year} · {status}. {sectorId ? "Pangsa sektor memakai total PDRB ADHB Kendal pada tahun yang sama." : "PDRB per kapita dihitung dari PDRB nominal dibagi penduduk."}
      {!previous && " Pertumbuhan tahunan memerlukan observasi tahun sebelumnya."}</p>
    <Metrics values={[
      ["PDRB riil · Rp miliar", format(real)], ["PDRB nominal · Rp miliar", format(nominal)],
      ["Pertumbuhan riil tahunan", percentage(previous && compareValues(previous.pdrb_real_idr_billion, real).percent)],
      ["Pertumbuhan nominal tahunan", percentage(previous && compareValues(previous.pdrb_nominal_idr_billion, nominal).percent)],
      [sectorId ? "Pangsa sektor nominal" : `Deflator implisit · ${data.price_base_year} = 100`, sectorId ? percentage(nominal / county.pdrb_nominal_idr_billion * 100) : format(implicitDeflator(current))],
      ...perCapita,
    ]}/>
    <SourceLine source={snapshotSource(data, source_id)}/>
    {!sectorId && populationDefault && <SourceLine source={populationReference.source} label={`Rujukan penduduk ${year}`}/>}
    <h3>Proyeksi PDRB Kabupaten Kendal</h3>
    <p>Simulasi berangkat dari data {latest_year}. Acuan memakai pertumbuhan riil tahunan historis. Skenario berawal dari median pertumbuhan riil, perubahan deflator terakhir, dan horizon contoh lima tahun.</p>
    <div className="calc-fields">
      <label>Pertumbuhan riil acuan<select value={baselineGrowth} onChange={event => setBaselineGrowth(event.target.value as keyof typeof growth_rate_pct)}>
        <option value="low">Terendah · {percentage(growth_rate_pct.low)}</option><option value="base">Median · {percentage(growth_rate_pct.base)}</option>
        <option value="high">Tertinggi · {percentage(growth_rate_pct.high)}</option></select></label>
      <NumberField label="Pertumbuhan riil skenario (%)" value={scenarioGrowth} onChange={setScenarioGrowth} min={-99} max={100}
        description={`Asumsi awal · median ${percentage(growth_rate_pct.base)}`}/>
      <NumberField label="Perubahan deflator per tahun (%)" value={prices} onChange={setPrices} min={-99} max={100}
        description={deflatorChange == null ? "Perubahan deflator dari data dasar belum tersedia." : `Asumsi awal · olahan ${latest_year - 1}–${latest_year} (${percentage(deflatorChange)})`}/>
      <NumberField label="Horizon proyeksi (tahun)" value={horizon} onChange={setHorizon} min={1} max={30} step="1" description="Asumsi awal · 5 tahun"/>
    </div>
    {last ? <>
      <p className="calc-result" role="status">Pada {last.year}, PDRB riil skenario {format(last.realScenario)} Rp miliar dengan selisih {format(last.realDifference)} Rp miliar terhadap jalur acuan.</p>
      <p><a href={`/atlas/simulasi?acuan=${baselineGrowth}&akhir=${last.year}#simulasi-makro`}>Pakai acuan dan horizon ini di Simulasi</a></p>
      <div className="calc-scroll" role="region" aria-label="Lintasan PDRB" tabIndex={0}><table>
        <caption>Hasil proyeksi skenario · Rp miliar. Deflator berupa indeks.</caption>
        <thead><tr>{["Tahun", "Riil acuan", "Riil skenario", "Selisih riil", "Nominal skenario", "Deflator skenario"].map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{projection.map(row => <tr key={row.year}><th scope="row">{row.year}</th><td>{format(row.realBaseline)}</td><td>{format(row.realScenario)}</td>
          <td>{format(row.realDifference)}</td><td>{format(row.nominalScenario)}</td><td>{format(row.deflator)}</td></tr>)}</tbody>
      </table></div>
    </> : <p className="calc-error" role="status">Isi pertumbuhan dan perubahan deflator dari −99% hingga 100% serta horizon 1–30 tahun.</p>}
  </section>;
}

function Employment({ data }: { data: Snapshot }) {
  const [alternate, setAlternate] = useState(false);
  const [jobs, setJobs] = useState("0");
  const [force, setForce] = useState("0");
  const report = data.indicators.find(item => item.id === "employment_2026_report");
  const base = alternate && report?.employed != null && report.labor_force != null
    ? { ...report, employed: report.employed, labor_force: report.labor_force } : data.employment;
  const result = laborScenario(base.employed, base.labor_force, numeric(jobs), numeric(force));
  return <section id="tenaga-kerja" className="calc-card" aria-labelledby="calc-labor">
    <h2 id="calc-labor">Tenaga kerja dan pengangguran</h2>
    <p>Hitung penduduk bekerja, jumlah penganggur, dan tingkat pengangguran terbuka (TPT) setelah perubahan jumlah pekerja dan angkatan kerja.</p>
    <div className="calc-fields">
      <label>Data dasar tenaga kerja<select value={alternate ? "context" : "official"} onChange={event => setAlternate(event.target.value === "context")}>
        <option value="official">Sakernas · {data.employment.period}</option>{report && <option value="context">Paparan 2026 · konteks</option>}</select></label>
      <NumberField label="Perubahan penduduk bekerja (orang)" value={jobs} onChange={setJobs} step="1" description="Asumsi awal · 0 orang"/>
      <NumberField label="Perubahan angkatan kerja (orang)" value={force} onChange={setForce} step="1" description="Asumsi awal · 0 orang"/>
    </div>
    <p className="calc-meta">Dasar {base.period ?? base.year} · bekerja {format(base.employed)} orang · angkatan kerja {format(base.labor_force)} orang · TPT {percentage(base.unemployment_rate_pct)}.
      {alternate && " Bulan survei paparan 2026 belum terverifikasi melalui tabel BPS."}</p>
    {result ? <Metrics values={[["Penduduk bekerja", format(result.employed)], ["Angkatan kerja", format(result.laborForce)],
      ["Penganggur", format(result.unemployed)], ["TPT skenario", percentage(result.rate)],
      ["Selisih TPT · poin persentase", format(result.rate - (base.labor_force - base.employed) / base.labor_force * 100)]]}/>
      : <p className="calc-error" role="status">Isi perubahan dalam orang utuh. Angkatan kerja harus positif, dengan penduduk bekerja antara nol dan total angkatan kerja.</p>}
    <SourceLine source={snapshotSource(data, base.source_id)} label={alternate ? "Konteks paparan" : "Observasi Sakernas"}/>
    <details><summary>Pekerja menurut lapangan usaha · Sakernas {data.employment.year}</summary>
      <div className="calc-scroll" role="region" aria-label="Pekerja sektoral" tabIndex={0}><table>
        <thead><tr><th scope="col">Lapangan usaha</th><th scope="col">Bekerja</th><th scope="col">Bekerja 35+ jam</th><th scope="col">Pangsa pekerja</th></tr></thead>
        <tbody>{data.employment.by_sector.map(row => <tr key={row.sector_id}>
          <th scope="row">{data.baseline.sectors.find(s => s.id === row.sector_id)?.title ?? row.sector_id}</th>
          <td>{format(row.employed)}</td><td>{format(row.worked_35_plus)}</td><td>{percentage(row.employed / data.employment.employed * 100)}</td>
        </tr>)}</tbody>
      </table></div>
    </details>
  </section>;
}

function Prices({ data }: { data: Snapshot }) {
  const [observedInflation, observedRate, observedFx] = priceIndicators(data);
  const target = data.indicators.find(item => item.id === "national_growth_target_2029");
  const [amount, setAmount] = useState(String(nominalReference.amountBillion));
  const [inflation, setInflation] = useState(String(observedInflation?.value ?? ""));
  const [rate, setRate] = useState(String(observedRate?.value ?? ""));
  const [fx, setFx] = useState(String(observedFx?.value ?? ""));
  const valid = inRange(numeric(amount), 0, 1e12) && inRange(numeric(inflation), -99, 1000)
    && inRange(numeric(rate), -99, 1000) && inRange(numeric(fx), .01, 1e9);
  const result = valid ? moneyScenario(numeric(amount), numeric(inflation), numeric(rate), numeric(fx)) : null;
  return <section id="harga-kurs" className="calc-card" aria-labelledby="calc-money">
    <h2 id="calc-money">Harga, suku bunga, dan kurs</h2>
    <p>Hitung daya beli satu periode, suku bunga riil dengan rumus Fisher, dan konversi rupiah ke USD. Contoh awal memakai pembentukan modal tetap bruto (PMTB) Kendal 2025 dan tiga indikator nasional dengan tanggal observasi masing-masing.</p>
    <div className="calc-fields">
      <NumberField label="Nilai nominal (Rp miliar)" value={amount} onChange={setAmount} min={0} max={1e12} description="Referensi awal · PMTB ADHB 2025"/>
      <NumberField label="Inflasi konsumen satu periode (%)" value={inflation} onChange={setInflation} min={-99} max={1000}
        description={observedInflation.source?.observation_period ?? "Rujukan inflasi belum tersedia"}/>
      <NumberField label="Suku bunga nominal satu periode (%)" value={rate} onChange={setRate} min={-99} max={1000}
        description={observedRate.source?.observation_period ?? "Rujukan bunga belum tersedia"}/>
      <NumberField label="Kurs (Rp per USD)" value={fx} onChange={setFx} min={.01} max={1e9}
        description={observedFx.source?.observation_period ?? "Rujukan kurs belum tersedia"}/>
    </div>
    {result ? <Metrics values={[["Daya beli awal periode · Rp miliar", format(result.purchasingPower)],
      ["Suku bunga riil", percentage(result.realRate)], ["Nilai ekuivalen · juta USD", format(result.usdMillion)]]}/>
      : <p className="calc-error" role="status">Isi nilai nominal nonnegatif, inflasi dan bunga dari −99% hingga 1.000%, serta kurs positif.</p>}
    <SourceLine source={nominalReference.source} label="Besaran contoh"/>
    {[observedInflation, observedRate, observedFx].map(row => <SourceLine key={row.id} source={row.source} label={row.title}/>)}
    {target && <><p className="calc-meta">RPJMN menargetkan pertumbuhan nasional {percentage(target.value)} pada 2029. Target ini tampil sebagai konteks kebijakan.</p>
      <SourceLine source={snapshotSource(data, target.source_id)}/></>}
  </section>;
}

export function Calculator() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error("Data dasar belum tersedia.");
      return response.json() as Promise<Snapshot>;
    }).then(result => {
      if (!result.baseline?.history?.some(row => row.year === result.baseline.latest_year) || !result.employment || !result.sources || !result.indicators) {
        throw new Error("Data dasar belum lengkap.");
      }
      if (!controller.signal.aborted) setSnapshot(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  return <div className="calc-page">
    <header className="calc-intro"><div><h1>Kalkulator Makro</h1>
      <p>Indikator utama Kabupaten Kendal dan simulasi PDRB, tenaga kerja, serta daya beli.</p></div>
      {snapshot && <p className="calc-snapshot"><span>Batas rilis data makro</span>
        <time dateTime={snapshot.cutoff.slice(0, 10)}>{dateLabel(snapshot.cutoff)}</time></p>}
    </header>
    {snapshot ? <>
      <ExecutiveOverview data={snapshot}/>
      <nav className="calc-section-menu" aria-label="Bagian kalkulator"><a href="#pdrb">PDRB dan sektor</a><a href="#tenaga-kerja">Tenaga kerja</a>
        <a href="#harga-kurs">Harga dan kurs</a><a href="#indikator-atlas">Indikator Atlas</a><a href="#simulasi-terakhir">Hasil simulasi</a></nav>
      <RegionalProduct data={snapshot}/><Employment data={snapshot}/><Prices data={snapshot}/><AtlasComparison/>
      <section className="calc-card" aria-labelledby="calc-simulation-title">
        <h2 id="calc-simulation-title">Hasil simulasi dan acuan kajian</h2>
        <PortReference example={snapshot.example}/><LinkedMacroImpact loadExample={loadPortExample}/>
      </section>
    </> : <p role="status">{failed ? <>Data dasar belum tersedia. <button type="button" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>Muat ulang</button></> : "Memuat data ekonomi…"}</p>}
  </div>;
}
