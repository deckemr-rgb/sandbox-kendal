"use client";

import { useEffect, useState } from "react";
import { EvidenceValue } from "../../komponen/SourceEvidence";
import { compareValues, implicitDeflator, laborScenario, macroProjection, moneyScenario, pdrbStatus } from "./model";
import { AtlasComparison } from "./series";
import { dateLabel, format, Metrics, NumberField, numeric, percentage, SourceLine, type Metric } from "./fields";
import { atlasRegister, calculated, inputEvidence, laborRelease, laborRelease2026, nominalReference, populationReference,
  priceIndicators, snapshotSource, sourceArtifact, sourced, type Snapshot } from "./data";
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
  const official = snapshotSource(data, source_id);
  const pdrbArtifacts = official ? [sourceArtifact(official), atlasRegister] : [atlasRegister];
  const pdrbActual = (title: string) => sourced(title, official, { period: String(year), note: `Status angka BPS ${status}.`, additional: [atlasRegister] });
  const populationEvidence = inputEvidence("Penduduk pada tahun yang sama", population, populationDefault,
    sourced("Proyeksi penduduk Kendal", populationReference.source, { period: String(year) }));
  const perCapita: Metric[] = sectorId ? [] : [["PDRB nominal per kapita · Rp juta",
    Number.isSafeInteger(populationValue) && populationValue > 0 ? format(nominal * 1000 / populationValue) : "—",
    calculated(`PDRB nominal per kapita ${year}`, `PDRB nominal dibagi penduduk pada tahun yang sama. Penduduk dari ${populationEvidence.kind === "source" ? "proyeksi BPS." : "isian pengguna."}`,
      [...pdrbArtifacts, ...(populationEvidence.artifacts ?? [])])]];
  const growthEvidence = calculated("Pertumbuhan riil acuan", "Minimum, median, atau maksimum dari laju pertumbuhan tahunan PDRB riil pada deret BPS.", pdrbArtifacts);
  const scenarioEvidence = inputEvidence("Pertumbuhan riil skenario", scenarioGrowth, String(growth_rate_pct.base),
    calculated("Pertumbuhan riil skenario", "Asumsi awal mengambil median pertumbuhan PDRB riil tahunan pada deret BPS.", pdrbArtifacts, "scenario"));
  const pricesDefault = deflatorChange == null ? "" : String(Number(deflatorChange.toFixed(2)));
  const deflatorEvidence = inputEvidence("Perubahan deflator per tahun", prices, pricesDefault,
    calculated("Perubahan deflator per tahun", "Asumsi awal mengambil persentase perubahan terakhir dari rasio PDRB ADHB terhadap ADHK.", pdrbArtifacts, "scenario"));
  const horizonEvidence = inputEvidence("Horizon proyeksi", horizon, "5",
    calculated("Horizon proyeksi", "Horizon contoh lima tahun yang dapat diubah pengguna.", [], "scenario"));
  const projected = (title: string, formula: string) => calculated(title,
    `${formula} Basis PDRB ${latest_year} dan asumsi pertumbuhan, deflator serta horizon pada formulir.`, pdrbArtifacts, "scenario");
  const realBaseline = projected("Proyeksi PDRB riil acuan", "PDRB riil dasar × faktor pertumbuhan acuan majemuk.");
  const realScenario = projected("Proyeksi PDRB riil skenario", "PDRB riil dasar × faktor pertumbuhan skenario majemuk.");
  const realDifference = projected("Selisih proyeksi PDRB riil", "PDRB riil skenario dikurangi PDRB riil acuan pada tahun yang sama.");
  const nominalScenario = projected("Proyeksi PDRB nominal skenario", "PDRB nominal dasar × faktor pertumbuhan riil dan perubahan deflator majemuk.");
  const projectionDeflator = projected("Deflator skenario", "PDRB nominal skenario ÷ PDRB riil skenario × 100.");
  const annualGrowth = (title: string) => previous ? calculated(title, `Persentase perubahan dari ${year - 1} ke ${year}.`, pdrbArtifacts) :
    { title, kind: "missing" as const, note: "Observasi tahun sebelumnya belum tersedia dalam deret ini.", artifacts: pdrbArtifacts };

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
        evidence={populationEvidence} description={populationDefault === "" ? "Proyeksi untuk tahun ini belum tersedia." : population === populationDefault ? "Proyeksi BPS hasil SP2020 · dapat disunting" : "Nilai isian pengguna"}/>}
    </div>
    <p className="calc-meta">Observasi {year} · {status}. {sectorId ? "Pangsa sektor memakai total PDRB ADHB Kendal pada tahun yang sama." : "PDRB per kapita dihitung dari PDRB nominal dibagi penduduk."}
      {!previous && " Pertumbuhan tahunan memerlukan observasi tahun sebelumnya."}</p>
    <Metrics values={[
      ["PDRB riil · Rp miliar", format(real), pdrbActual(`PDRB riil ${year}`)],
      ["PDRB nominal · Rp miliar", format(nominal), pdrbActual(`PDRB nominal ${year}`)],
      ["Pertumbuhan riil tahunan", percentage(previous && compareValues(previous.pdrb_real_idr_billion, real).percent), annualGrowth("Pertumbuhan riil tahunan")],
      ["Pertumbuhan nominal tahunan", percentage(previous && compareValues(previous.pdrb_nominal_idr_billion, nominal).percent), annualGrowth("Pertumbuhan nominal tahunan")],
      sectorId ? ["Pangsa sektor nominal", percentage(nominal / county.pdrb_nominal_idr_billion * 100),
        calculated(`Pangsa sektor nominal ${year}`, "PDRB nominal sektor ÷ total PDRB nominal Kabupaten Kendal × 100%.", pdrbArtifacts)] :
        [`Deflator implisit · ${data.price_base_year} = 100`, format(implicitDeflator(current)),
          calculated(`Deflator implisit ${year}`, "PDRB nominal ÷ PDRB riil × 100.", pdrbArtifacts)],
      ...perCapita,
    ]}/>
    <SourceLine source={snapshotSource(data, source_id)}/>
    {!sectorId && populationDefault && <SourceLine source={populationReference.source} label={`Rujukan penduduk ${year}`}/>}
    <h3>Proyeksi PDRB Kabupaten Kendal</h3>
    <p>Simulasi berangkat dari data {latest_year}. Acuan memakai pertumbuhan riil tahunan historis. Skenario berawal dari median pertumbuhan riil, perubahan deflator terakhir, dan horizon contoh lima tahun.</p>
    <div className="calc-fields">
      <div className="calc-number-field"><label>Pertumbuhan riil acuan<select value={baselineGrowth} onChange={event => setBaselineGrowth(event.target.value as keyof typeof growth_rate_pct)}>
        <option value="low">Terendah · {percentage(growth_rate_pct.low)}</option><option value="base">Median · {percentage(growth_rate_pct.base)}</option>
        <option value="high">Tertinggi · {percentage(growth_rate_pct.high)}</option></select></label>
        <EvidenceValue className="calc-select-evidence" evidence={growthEvidence}>Sumber</EvidenceValue>
      </div>
      <NumberField label="Pertumbuhan riil skenario (%)" value={scenarioGrowth} onChange={setScenarioGrowth} min={-99} max={100}
        evidence={scenarioEvidence} description={scenarioEvidence.artifacts?.length ? "Asumsi awal · median pertumbuhan historis" : "Isian pengguna"}/>
      <NumberField label="Perubahan deflator per tahun (%)" value={prices} onChange={setPrices} min={-99} max={100}
        evidence={deflatorEvidence} description={deflatorEvidence.kind === "missing" ? "Perubahan deflator belum diisi." : deflatorEvidence.artifacts?.length ? "Asumsi awal · olahan perubahan terakhir" : "Isian pengguna"}/>
      <NumberField label="Horizon proyeksi (tahun)" value={horizon} onChange={setHorizon} min={1} max={30} step="1" evidence={horizonEvidence}
        description={horizon === "5" ? "Horizon contoh · dapat disunting" : "Isian pengguna"}/>
    </div>
    {last ? <>
      <p className="calc-result">Pada {last.year}, PDRB riil skenario <EvidenceValue evidence={realScenario}>{format(last.realScenario)}</EvidenceValue> Rp miliar dengan selisih <EvidenceValue evidence={realDifference}>{format(last.realDifference)}</EvidenceValue> Rp miliar terhadap jalur acuan.</p>
      <p><a href={`/atlas/simulasi/klasik?acuan=${baselineGrowth}&akhir=${last.year}#simulasi-makro`}>Pakai acuan dan horizon ini di Simulasi</a></p>
      <div className="calc-scroll" role="region" aria-label="Lintasan PDRB" tabIndex={0}><table>
        <caption>Hasil proyeksi skenario · Rp miliar. Deflator berupa indeks.</caption>
        <thead><tr>{["Tahun", "Riil acuan", "Riil skenario", "Selisih riil", "Nominal skenario", "Deflator skenario"].map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{projection.map(row => <tr key={row.year}><th scope="row">{row.year}</th>
          {([[row.realBaseline, realBaseline], [row.realScenario, realScenario], [row.realDifference, realDifference],
            [row.nominalScenario, nominalScenario], [row.deflator, projectionDeflator]] as const).map(([value, evidence]) =>
            <td key={evidence.title}><EvidenceValue evidence={{ ...evidence, title: `${evidence.title} ${row.year}` }}>{format(value)}</EvidenceValue></td>)}
        </tr>)}</tbody>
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
  const source = snapshotSource(data, base.source_id);
  const sectorSource = snapshotSource(data, data.employment.source_id);
  const baseArtifacts = [...(source ? [sourceArtifact(source)] : []), atlasRegister];
  const officialArtifacts = [{ title: "Keadaan Ketenagakerjaan Kabupaten Kendal Agustus 2025", href: laborRelease,
    publisher: "BPS Kabupaten Kendal", period: data.employment.period }, atlasRegister];
  const jobEvidence = inputEvidence("Perubahan penduduk bekerja", jobs, "0",
    calculated("Perubahan penduduk bekerja", "Asumsi awal tanpa penambahan atau pengurangan penduduk bekerja.", [], "scenario"));
  const forceEvidence = inputEvidence("Perubahan angkatan kerja", force, "0",
    calculated("Perubahan angkatan kerja", "Asumsi awal tanpa penambahan atau pengurangan angkatan kerja.", [], "scenario"));
  const laborBasis = (title: string) => sourced(title, source, { additional: alternate ? [atlasRegister] : officialArtifacts });
  const laborResult = (title: string, formula: string) => calculated(title, `${formula} Perubahan jumlah penduduk mengikuti isian skenario.`, baseArtifacts, "scenario");
  const tptEvidence = alternate ? sourced("Tingkat pengangguran terbuka 2026", laborRelease2026, { additional: baseArtifacts }) : laborBasis("Tingkat pengangguran terbuka");
  return <section id="tenaga-kerja" className="calc-card" aria-labelledby="calc-labor">
    <h2 id="calc-labor">Tenaga kerja dan pengangguran</h2>
    <p>Hitung penduduk bekerja, jumlah penganggur, dan tingkat pengangguran terbuka (TPT) setelah perubahan jumlah pekerja dan angkatan kerja.</p>
    <div className="calc-fields">
      <label>Data dasar tenaga kerja<select value={alternate ? "context" : "official"} onChange={event => setAlternate(event.target.value === "context")}>
        <option value="official">Sakernas · {data.employment.period}</option>{report && <option value="context">Paparan 2026 · konteks</option>}</select></label>
      <NumberField label="Perubahan penduduk bekerja (orang)" value={jobs} onChange={setJobs} step="1" evidence={jobEvidence}
        description={jobs === "0" ? "Asumsi awal · tanpa perubahan" : "Isian pengguna"}/>
      <NumberField label="Perubahan angkatan kerja (orang)" value={force} onChange={setForce} step="1" evidence={forceEvidence}
        description={force === "0" ? "Asumsi awal · tanpa perubahan" : "Isian pengguna"}/>
    </div>
    <p className="calc-meta">Dasar {base.period ?? base.year} · bekerja <EvidenceValue evidence={laborBasis("Penduduk bekerja pada periode acuan")}>{format(base.employed)}</EvidenceValue> orang · angkatan kerja <EvidenceValue evidence={alternate ?
      calculated("Angkatan kerja 2026", "Jumlah penduduk bekerja ditambah jumlah penganggur yang dilaporkan Pemkab Kendal.", baseArtifacts) : laborBasis("Angkatan kerja pada periode acuan")}>
      {format(base.labor_force)}</EvidenceValue> orang · TPT <EvidenceValue evidence={tptEvidence}>{percentage(base.unemployment_rate_pct)}</EvidenceValue>.
      {alternate && " Bulan survei paparan 2026 belum terverifikasi melalui tabel BPS."}</p>
    {result ? <Metrics values={[
      ["Penduduk bekerja", format(result.employed), laborResult("Penduduk bekerja pada skenario", "Penduduk bekerja dasar ditambah perubahan penduduk bekerja.")],
      ["Angkatan kerja", format(result.laborForce), laborResult("Angkatan kerja pada skenario", "Angkatan kerja dasar ditambah perubahan angkatan kerja.")],
      ["Penganggur", format(result.unemployed), laborResult("Penganggur pada skenario", "Angkatan kerja dikurangi penduduk bekerja pada skenario.")],
      ["TPT skenario", percentage(result.rate), laborResult("TPT skenario", "Jumlah penganggur ÷ angkatan kerja × 100%.")],
      ["Selisih TPT · poin persentase", format(result.rate - (base.labor_force - base.employed) / base.labor_force * 100),
        laborResult("Selisih tingkat pengangguran terbuka", "TPT skenario dikurangi TPT dasar yang dihitung dari jumlah penduduk bekerja dan angkatan kerja.")],
    ]}/>
      : <p className="calc-error" role="status">Isi perubahan dalam orang utuh. Angkatan kerja harus positif, dengan penduduk bekerja antara nol dan total angkatan kerja.</p>}
    <SourceLine source={snapshotSource(data, base.source_id)} label={alternate ? "Konteks paparan" : "Observasi Sakernas"}/>
    <details><summary>Pekerja menurut lapangan usaha · Sakernas {data.employment.year}</summary>
      <div className="calc-scroll" role="region" aria-label="Pekerja sektoral" tabIndex={0}><table>
        <thead><tr><th scope="col">Lapangan usaha</th><th scope="col">Bekerja</th><th scope="col">Bekerja 35+ jam</th><th scope="col">Pangsa pekerja</th></tr></thead>
        <tbody>{data.employment.by_sector.map(row => {
          const sector = data.baseline.sectors.find(s => s.id === row.sector_id)?.title ?? row.sector_id;
          return <tr key={row.sector_id}>
            <th scope="row">{sector}</th>
            <td><EvidenceValue evidence={sourced(`Penduduk bekerja · ${sector}`, sectorSource, { note: "Tabel 3.2.6, lapangan pekerjaan utama." })}>{format(row.employed)}</EvidenceValue></td>
            <td><EvidenceValue evidence={sourced(`Bekerja 35+ jam · ${sector}`, sectorSource, { note: "Tabel 3.2.6, jam kerja pada minggu referensi Sakernas." })}>{format(row.worked_35_plus)}</EvidenceValue></td>
            <td><EvidenceValue evidence={calculated(`Pangsa pekerja · ${sector}`, "Pekerja sektor ÷ jumlah penduduk bekerja di Kendal × 100%.",
              sectorSource ? [sourceArtifact(sectorSource)] : officialArtifacts)}>{percentage(row.employed / data.employment.employed * 100)}</EvidenceValue></td>
          </tr>;
        })}</tbody>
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
  const amountEvidence = inputEvidence("Nilai nominal", amount, String(nominalReference.amountBillion),
    sourced("Pembentukan modal tetap bruto Kendal", nominalReference.source));
  const observedInput = (title: string, value: string, observed: typeof observedInflation) =>
    inputEvidence(title, value, String(observed.value ?? ""), sourced(observed.title, observed.source));
  const inflationEvidence = observedInput("Inflasi konsumen", inflation, observedInflation);
  const rateEvidence = observedInput("Suku bunga nominal", rate, observedRate);
  const fxEvidence = observedInput("Kurs", fx, observedFx);
  const describe = (evidence: typeof amountEvidence) => evidence.kind === "scenario" ? "Isian pengguna" : evidence.artifacts?.[0]?.period ?? "Isian belum tersedia";
  const priceResult = (title: string, formula: string, first: typeof amountEvidence, second: typeof amountEvidence) =>
    calculated(title, `${formula} ${first.kind === "scenario" || second.kind === "scenario" ? "Hasil memakai isian pengguna." : "Hasil contoh memakai rujukan dengan periodenya masing-masing."}`,
      [...(first.artifacts ?? []), ...(second.artifacts ?? [])], "scenario");
  return <section id="harga-kurs" className="calc-card" aria-labelledby="calc-money">
    <h2 id="calc-money">Harga, suku bunga, dan kurs</h2>
    <p>Hitung daya beli satu periode, suku bunga riil dengan rumus Fisher, dan konversi rupiah ke USD. Contoh awal memakai pembentukan modal tetap bruto (PMTB) Kendal 2025 dan tiga indikator nasional dengan tanggal observasi masing-masing.</p>
    <div className="calc-fields">
      <NumberField label="Nilai nominal (Rp miliar)" value={amount} onChange={setAmount} min={0} max={1e12} evidence={amountEvidence} description={describe(amountEvidence)}/>
      <NumberField label="Inflasi konsumen satu periode (%)" value={inflation} onChange={setInflation} min={-99} max={1000}
        evidence={inflationEvidence} description={describe(inflationEvidence)}/>
      <NumberField label="Suku bunga nominal satu periode (%)" value={rate} onChange={setRate} min={-99} max={1000}
        evidence={rateEvidence} description={describe(rateEvidence)}/>
      <NumberField label="Kurs (Rp per USD)" value={fx} onChange={setFx} min={.01} max={1e9}
        evidence={fxEvidence} description={describe(fxEvidence)}/>
    </div>
    {result ? <Metrics values={[
      ["Daya beli awal periode · Rp miliar", format(result.purchasingPower), priceResult("Daya beli awal periode", "Nilai nominal ÷ (1 + inflasi).", amountEvidence, inflationEvidence)],
      ["Suku bunga riil", percentage(result.realRate), priceResult("Suku bunga riil", "Rumus Fisher: [(1 + bunga nominal) ÷ (1 + inflasi) − 1] × 100%.", rateEvidence, inflationEvidence)],
      ["Nilai ekuivalen · juta USD", format(result.usdMillion), priceResult("Nilai ekuivalen dalam juta USD", "Nilai Rp miliar × 1.000 ÷ kurs Rp per USD.", amountEvidence, fxEvidence)],
    ]}/>
      : <p className="calc-error" role="status">Isi nilai nominal nonnegatif, inflasi dan bunga dari −99% hingga 1.000%, serta kurs positif.</p>}
    <SourceLine source={nominalReference.source} label="Besaran contoh"/>
    {[observedInflation, observedRate, observedFx].map(row => <SourceLine key={row.id} source={row.source} label={row.title}/>)}
    {target && <><p className="calc-meta">RPJMN menargetkan pertumbuhan nasional <EvidenceValue evidence={sourced("Sasaran pertumbuhan nasional 2029", snapshotSource(data, target.source_id),
      { note: "Target kebijakan dalam RPJMN 2025–2029." })}>{percentage(target.value)}</EvidenceValue> pada 2029.</p>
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
