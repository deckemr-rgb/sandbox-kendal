
"use client";

import { useState, type ReactNode } from "react";
import { ArrowDownToLine, Fingerprint, Scale } from "lucide-react";
import { codes, endpoint, formatMeasure, formatValue, read, statusLabel, type Json, type Measure, type Run } from "./contract";

const names: Record<string, string> = {
  fnpv: "FNPV Program", firr: "FIRR Program", equity_irr: "IRR ekuitas", equity_npv: "NPV ekuitas",
  enpv: "ENPV", eirr: "EIRR", bcr: "BCR", funding_gap: "Gap pendanaan",
  funding_gap_year: "Tahun gap", funding_peak: "Pendanaan puncak", funding_required_peak: "Kebutuhan dana puncak",
  funding_cumulative: "Komitmen kumulatif", minimum_dscr: "DSCR minimum", dscr: "DSCR minimum", public_npv: "NPV pemerintah",
  phase_npv: "Kontribusi NPV", incremental_npv: "NPV inkremental", incremental_irr: "IRR inkremental",
  throughput: "Arus peti kemas", throughput_bulk: "Arus muatan curah", market_demand: "Permintaan pasar",
  regional_ntb: "Nilai tambah wilayah", operation_fte: "Pekerjaan operasi", construction_fte_years: "Pekerjaan konstruksi",
  emissions_net: "Emisi bersih", dredging_volume: "Volume keruk", capacity: "Kapasitas efektif",
  project_cashflow: "Arus kas proyek", economic_cashflow: "Arus ekonomi", matched_schedule: "Jadwal sepadan",
  hold_phase3: "Penahanan Tahap 3", project_idr: "Arus proyek", equity_idr: "Arus ekuitas",
  public_idr: "Arus pemerintah", identified_economic_net_idr: "Manfaat ekonomi bersih teridentifikasi",
  funding_gap_idr: "Gap pendanaan", capex_idr: "Belanja modal",
};
const title = (key: string) => names[key] ?? key.replaceAll("_", " ");
const areaNames: Record<string, string> = {"33.24": "Kabupaten Kendal · 33.24", unallocated: "Belum teralokasi",
  "luar-kendal": "Luar Kendal", "luar-jateng": "Luar Jawa Tengah"};
const scope = (key?: string) => key ? areaNames[key] ?? key : "Cakupan belum tercatat";
const sourceList = (point: Measure) => [...new Set([...(point.source_ids ?? []),
  ...(point.evidence ?? []).map(row => row.source_id)])].filter(Boolean);
const evidenceLine = (point: Measure) => [point.method_id, ...sourceList(point)].filter(Boolean).join(" · ");
const priority = ["fnpv", "firr", "funding_gap", "funding_gap_year"];

function Table({caption, headings, children}: {caption: string; headings: string[]; children: ReactNode}) {
  return <div className="kd-table-wrap" role="region" aria-label={caption} tabIndex={0}><table>
    <caption>{caption}</caption><thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table></div>;
}

function percentiles(point: Measure, range = point.interval) {
  return [range?.p10 ?? range?.q10 ?? point.p10 ?? point.q10,
    range?.p50 ?? range?.q50 ?? point.p50 ?? point.q50,
    range?.p90 ?? range?.q90 ?? point.p90 ?? point.q90];
}

function PointStatus({point}: {point: Measure}) {
  const reasons = codes(point);
  const roots = point.roots_percent?.filter(root => root != null);
  const bounds = percentiles(point);
  return <>
    <span>{statusLabel(point.status)}</span>
    {reasons.length > 0 && <small className="kd-reason">{reasons.join(" · ")}</small>}
    {!!roots?.length && <small className="kd-reason">Akar IRR · {roots.map(root => formatMeasure(root, "%")).join(" · ")}</small>}
    {bounds.some(value => value != null) && <small className="kd-reason">{bounds.map((value, i) => value == null ? null :
      "P" + [10, 50, 90][i] + " " + formatMeasure(value, point.unit)).filter(Boolean).join(" · ")}
      {point.interval_kind ? " · " + point.interval_kind : ""}</small>}
  </>;
}

function ImpactSensitivity({run}: {run: Run}) {
  const regional = run.result?.regional?.sensitivity ?? [];
  const risk = run.result?.environment?.diagnostics?.risk;
  const stageRows = Object.entries(risk?.dredging_by_phase ?? {}).map(([phase, point]) =>
    ({label: phase, unit: point.unit ?? "m³", kind: point.interval_kind ?? point.engineering_stage_range?.kind ?? "Rentang rekayasa FS",
      bounds: percentiles(point, point.engineering_stage_range)}));
  const sedimentRows = Object.entries(risk?.sediment?.annual ?? {}).flatMap(([year, row]) => {
    const point = row.monte_carlo?.outcomes?.delta_m3;
    return point ? [{label: year + " · Delta sedimentasi", unit: point.unit ?? "m³",
      kind: point.interval_kind ?? point.interval?.kind ?? "Monte Carlo", bounds: percentiles(point)}] : [];
  });
  const riskRows = [...stageRows, ...sedimentRows].filter(row => row.bounds.some(value => value != null));
  return <>
    {regional.length > 0 && <details className="kd-details">
      <summary>Sensitivitas ekonomi wilayah</summary>
      <Table caption="Sensitivitas ekonomi wilayah" headings={["Metrik", "Rendah", "Tengah", "Tinggi", "Jenis / status"]}>
        {regional.map((row, index) => <tr key={index}>
          <th scope="row">{title(row.metric_id ?? "Metrik")}</th>
          <td>{formatMeasure(row.values?.rendah ?? row.values?.low, row.unit)}</td>
          <td>{formatMeasure(row.values?.tengah ?? row.values?.base, row.unit)}</td>
          <td>{formatMeasure(row.values?.tinggi ?? row.values?.high, row.unit)}</td>
          <td>{row.interval_kind && <small className="kd-reason">{row.interval_kind}</small>}<PointStatus point={row} /></td>
        </tr>)}
      </Table>
    </details>}
    {riskRows.length > 0 && <details className="kd-details">
      <summary>Persentil risiko pengerukan</summary>
      <Table caption="Persentil risiko pengerukan" headings={["Fase / tahun", "P10", "P50", "P90", "Jenis"]}>
        {riskRows.map(({label, bounds, unit, kind}) => <tr key={label}>
          <th scope="row">{label}</th>
          {bounds.map((value, i) => <td key={i}>{formatMeasure(value, unit === "m3" ? "m³" : unit)}</td>)}
          <td>{kind}</td>
        </tr>)}
      </Table>
    </details>}
  </>;
}

function MeasureRows({metrics}: {metrics: Record<string, Measure>}) {
  return <Table caption="Register metrik" headings={["Metrik", "Nilai", "Basis / status", "Metode / sumber"]}>
    {Object.entries(metrics).map(([id, point]) => <tr key={id}>
      <th scope="row">{title(id)}</th><td>{formatMeasure(point.value, point.unit)}</td>
      <td>{point.basis && <small className="kd-reason">{point.basis}</small>}<PointStatus point={point} /></td>
      <td>{evidenceLine(point) || "—"}</td>
    </tr>)}
  </Table>;
}

function AnnualImpacts({run, year, phase}: {run: Run; year: number; phase: number}) {
  const result = run.result;
  const rows = result?.annual_comparison ?? [];
  const [metric, setMetric] = useState("");
  const metrics = [...new Set(rows.map(row => row.metric_id))];
  const selected = metrics.includes(metric) ? metric : metrics.includes("throughput") ? "throughput" : metrics[0];
  const visible = rows.filter(row => row.metric_id === selected && row.year === year &&
    (!row.phase_id || row.phase_id === "PH" + phase));
  const sources = [
    {title: "Aktivitas", metrics: result?.activity?.metrics},
    {title: "Sosial dan ekonomi", metrics: result?.regional?.metrics},
    {title: "Lingkungan dan mobilitas", metrics: result?.environment?.metrics},
  ];
  return <>
    <h3 id="banding-tahunan">Perbandingan tahunan · {year} · Tahap {phase}</h3>
    <p className="kd-muted">Tahun dan fase mengikuti peta tapak. Baris agregat dipertahankan sesuai cakupan hasil.</p>
    {metrics.length > 0 && <label className="kd-select-limit">Metrik perbandingan
      <select value={selected} onChange={event => setMetric(event.target.value)}>
        {metrics.map(id => <option key={id} value={id}>{title(id)}</option>)}
      </select></label>}
    {visible.length === 0 ? <p className="kd-empty">Perbandingan belum tersedia untuk tahun dan fase ini.</p> :
      <Table caption="Perbandingan terhadap baseline dinamis" headings={["Cakupan", "Baseline", "Kasus", "Delta", "Status / sumber"]}>
        {visible.map((row, i) => <tr key={i}>
          <th scope="row">{scope(row.geography_id)} · {row.phase_id ?? "Agregat"}</th>
          <td>{formatMeasure(row.baseline, row.unit)}</td><td>{formatMeasure(row.scenario, row.unit)}</td>
          <td>{formatMeasure(row.delta, row.unit)}</td><td><PointStatus point={row} /><small className="kd-reason">{evidenceLine(row)}</small></td>
        </tr>)}
      </Table>}
    {sources.map(module => {
      const filtered = (module.metrics ?? []).filter(row => (row.year == null || row.year === year) &&
        (!row.phase_id || row.phase_id === "PH" + phase));
      return <details className="kd-details" key={module.title}>
        <summary>{module.title} · {filtered.length} metrik pada tampilan ini</summary>
        {filtered.length === 0 ? <p className="kd-empty">Metrik belum tersedia.</p> :
          <Table caption={module.title} headings={["Metrik", "Wilayah / penerima", "Nilai", "Status / sumber"]}>
            {filtered.map((row, i) => <tr key={i}><th scope="row">{title(row.metric_id ?? "")}</th>
              <td>{scope(row.geography_id)}{row.beneficiary_group_id ? " · " + row.beneficiary_group_id : ""}</td>
              <td>{formatMeasure(row.value, row.unit)}</td>
              <td><PointStatus point={row} /><small className="kd-reason">{evidenceLine(row)}</small></td>
            </tr>)}
          </Table>}
      </details>;
    })}
  </>;
}

function SensitivityRows({label, rows}: {label: string; rows: Record<string, Json>[]}) {
  const keys = [...new Set(rows.flatMap(row => Object.keys(row).filter(key => typeof row[key] !== "object" || row[key] === null)))];
  if (!keys.length) return null;
  return <Table caption={label} headings={keys.map(title)}>
    {rows.map((row, index) => <tr key={index}>{keys.map(key => <td key={key}>{formatValue(row[key])}</td>)}</tr>)}
  </Table>;
}

function FinanceDetails({run}: {run: Run}) {
  const finance = run.result?.finance;
  if (!finance) return null;
  const schedule = run.result?.phase_schedule ?? [];
  const sensitivity = finance.sensitivity;
  const references = finance.published_reference;
  const cashHeads = ["project_idr", "equity_idr", "public_idr", "identified_economic_net_idr", "funding_gap_idr"];
  const ledger = [
    {id: "capital_assets", label: "Register aset", rows: finance.capital_assets, fields: ["asset_id", "phase_id", "capex_real_idr", "deepening_shift"]},
    {id: "capital_transactions", label: "Transaksi modal", rows: finance.capital_transactions,
      status: finance.capital_transaction_status, fields: ["asset_id", "phase_id", "year", "capex_real_idr"]},
    {id: "cargo_slices", label: "Potongan kargo", rows: finance.cargo_slices, fields: ["cargo_slice_id", "phase_id", "year", "kendal", "unit"]},
  ];
  const inventory = run.result?.environment?.diagnostics?.private_audit_register?.inventory;
  return <>
    {(schedule.length > 0 || (finance.phases?.length ?? 0) > 0) && <div className="kd-table-wrap">
      <table><caption>Jadwal dan kontribusi tahap</caption>
        <thead><tr>{["Tahap", "Konstruksi", "Operasi", "Kontribusi NPV", "NPV inkremental", "IRR inkremental"].map(text =>
          <th key={text} scope="col">{text}</th>)}</tr></thead>
        <tbody>{[...new Set([...schedule, ...(finance.phases ?? [])].map(row => row.phase_id))].map(id => {
          const dated = schedule.find(row => row.phase_id === id);
          const stored = finance.phases?.find(row => row.phase_id === id);
          return <tr key={id}><th scope="row">{id}</th>
            <td>{dated?.construction_start_year ?? stored?.construction_start_year ?? "—"}</td>
            <td>{dated?.operation_year ?? stored?.operation_year ?? "—"}</td>
            {["phase_npv", "incremental_npv", "incremental_irr"].map(metric => {
              const cell = stored?.metrics?.[metric];
              return <td key={metric}>{formatMeasure(cell?.value, cell?.unit)}{cell && <small className="kd-reason"><PointStatus point={cell} /></small>}</td>;
            })}</tr>;
        })}</tbody>
      </table>
    </div>}
    <details className="kd-details"><summary>Metrik finansial dan ekonomi</summary>
      <MeasureRows metrics={finance.metrics ?? {}} />
    </details>
    {!!finance.annual?.length && <details className="kd-details"><summary>Arus kas tahunan</summary>
      <Table caption="Arus kas tahunan · IDR" headings={["Tahun", ...cashHeads.map(title)]}>
        {finance.annual.map(row => <tr key={row.year}><th scope="row">{row.year}</th>
          {cashHeads.map(field => <td key={field}>{formatMeasure(row[field], "IDR")}</td>)}</tr>)}
      </Table>
    </details>}
    <details className="kd-details"><summary>Register audit</summary>
      {ledger.map(({id, label, rows, fields, status}) => {
        const details = finance.private_audit_register?.[id];
        const withheld = ["withheld", "restricted", "not_disclosed", "blocked"].includes(details?.status ?? status ?? "") ||
          (!details && status === "imported" && !rows);
        const count = details?.count ?? rows?.length;
        return <div key={id}>
          <h3>{label}{count != null ? " · " + count + " baris" : ""}</h3>
          {status && <p>Status sumber · {statusLabel(status)}</p>}
          {withheld ? <p className="kd-empty">Rincian ditahan pada paket laporan.</p> :
            rows?.length ? <Table caption={label} headings={fields.map(title)}>
              {rows.slice(0, 40).map((row, index) => <tr key={index}>
                {fields.map((key, i) => i === 0 ? <th key={key} scope="row">{formatValue(row[key])}</th> :
                  <td key={key}>{formatMeasure(row[key], key.endsWith("_idr") ? "IDR" : undefined)}</td>)}
              </tr>)}
            </Table> : <p className="kd-empty">Rincian belum disertakan dalam paket laporan.</p>}
          {!withheld && !!rows && rows.length > 40 && <p>40 baris pertama dari {rows.length} baris pada paket.</p>}
        </div>;
      })}
      {inventory && <div>
        <h3>Inventaris lingkungan{inventory.count != null ? " · " + inventory.count + " baris" : ""}</h3>
        <p>Rincian · {statusLabel(inventory.status)}</p>
      </div>}
    </details>
    {references && (references.case_id || references.metrics) && <details className="kd-details">
      <summary>Angka rujukan publikasi FS{references.case_id ? " · " + references.case_id : ""}</summary>
      {references.metrics && Object.keys(references.metrics).length ? <MeasureRows metrics={references.metrics} /> :
        <p className="kd-empty">Register angka rujukan belum tersedia dalam hasil ini.</p>}
    </details>}
    <details className="kd-details"><summary>Sensitivitas dari paket FS</summary>
      {!sensitivity ? <p className="kd-empty">Rincian sensitivitas FS belum disertakan dalam hasil ini.</p> : <>
      <p>{sensitivity.scope}{sensitivity.rate_unit_in_curves ? " · Tingkat pada kurva dalam " + sensitivity.rate_unit_in_curves : ""}</p>
      {["matched_schedule", "hold_phase3"].map(option => {
        const metrics = option === "matched_schedule" ? sensitivity.matched_schedule : sensitivity.hold_phase3;
        return metrics && <div key={option}><h3>{title(option)}</h3><MeasureRows metrics={metrics} /></div>;
      })}
      {Object.entries(sensitivity.curves ?? {}).map(([factor, rows]) =>
        <SensitivityRows key={factor} label={title(factor)} rows={rows} />)}
      {sensitivity.tornado && <SensitivityRows label="Rentang sensitivitas per faktor" rows={sensitivity.tornado} />}
      {!sensitivity.matched_schedule && !sensitivity.hold_phase3 &&
        !sensitivity.tornado?.length && !Object.values(sensitivity.curves ?? {}).some(rows => rows.length > 0) &&
        <p className="kd-empty">Rincian variasi sensitivitas belum disertakan dalam hasil ini.</p>}
      </>}
    </details>
  </>;
}

function Audit({run}: {run: Run}) {
  const [replay, setReplay] = useState("");
  const [replaying, setReplaying] = useState(false);
  const [context, setContext] = useState<Record<string, Json>>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const path = "/runs/" + encodeURIComponent(run.run_id);
  const fields = ["contract_version", "model_version", "code_ref", "baseline_snapshot_id", "baseline_manifest_hash",
    "geography_version", "geography_hash", "project_cost_snapshot_id", "package_id", "package_hash", "seed",
    "input_hash", "result_hash", "replay_status"];
  async function replayRun() {
    setReplaying(true);
    setReplay("");
    setError("");
    try {
      const data = await read<{matches: boolean; stored_result_hash?: string; replayed_result_hash?: string; result_hash?: string}>(
        path + "/replay", {body: {}});
      const replayed = data.replayed_result_hash ?? data.result_hash;
      setReplay([data.matches ? "Hash hasil cocok." : "Hash hasil berbeda.",
        data.stored_result_hash && "Tersimpan " + data.stored_result_hash, replayed && "Replay " + replayed].filter(Boolean).join(" "));
    } catch (cause) {setError((cause as Error).message);}
    finally {setReplaying(false);}
  }
  async function openContext() {
    setLoading(true);
    setError("");
    try {setContext(await read<Record<string, Json>>(path + "/context"));}
    catch (cause) {setError((cause as Error).message);}
    finally {setLoading(false);}
  }
  return <>
    <div className="kd-actions">
      <button className="kd-button" type="button" onClick={openContext} disabled={loading}><Fingerprint size={16} /> Baca konteks run</button>
      <button className="kd-button" type="button" onClick={replayRun} disabled={replaying}>{replaying ? "Memeriksa hash…" : "Verifikasi replay"}</button>
      {["json", "csv", "html"].map(format => <a key={format} className="kd-button" href={endpoint + path + "/export/" + format}>
        <ArrowDownToLine size={15} />{format.toUpperCase()}</a>)}
    </div>
    {replay && <p className="kd-notice" role="status">{replay}</p>}
    {error && <p role="alert" className="kd-alert">{error}</p>}
    <details className="kd-details"><summary>Manifest, metode dan rekonsiliasi</summary>
      <dl className="kd-facts">
        <div><dt>Run</dt><dd><code>{run.run_id}</code></dd></div>
        <div><dt>Usulan</dt><dd><code>{run.proposal_ref}</code></dd></div>
        {fields.map(key => run.manifest?.[key] != null && <div key={key}><dt>{title(key)}</dt><dd><code>{formatValue(run.manifest[key])}</code></dd></div>)}
        {context && ["case_id", "method_id", ...fields].filter(key => context[key] != null && typeof context[key] !== "object")
          .map(key => <div key={"context-" + key}><dt>Konteks · {title(key)}</dt><dd>{formatValue(context[key])}</dd></div>)}
      </dl>
      {!!run.result?.finance?.reconciliation?.length && <Table caption="Rekonsiliasi sumber" headings={["Cek", "Status / alasan", "Sumber"]}>
        {run.result.finance.reconciliation.map((row, i) => <tr key={i}>
          <th scope="row">{row.check_id ?? row.check ?? row.item ?? "Cek hasil"}</th>
          <td><PointStatus point={row} /></td><td>{evidenceLine(row) || "—"}</td>
        </tr>)}
      </Table>}
    </details>
    {context && <p className="kd-muted" role="status">Konteks dimuat. Buka manifest untuk melihat identitas dan metode terkait.</p>}
  </>;
}

export function RunResults({run, year, phase}: {run: Run; year: number; phase: number}) {
  const result = run.result;
  if (!result) return null;
  return <>
    <section id="hasil" className="kd-card kd-padded" aria-labelledby="judul-hasil">
      <div className="kd-section-head"><div><h2 id="judul-hasil">Hasil simulasi tersimpan</h2>
        <p>{statusLabel(run.status)} · {run.proposal_ref}{result.end_year ? " · hingga " + result.end_year : ""}</p></div>
        <a className="kd-inline-link" href="#tapak">Lihat peta tapak</a></div>
      <div className="kd-finance-strip">{priority.map(id => {
        const point = result.finance?.metrics?.[id];
        return <div key={id}><small>{title(id)}</small><strong>{formatMeasure(point?.value, point?.unit)}</strong>
          <small>{point ? <PointStatus point={point} /> : "Data belum tersedia"}</small></div>;
      })}</div>
      <FinanceDetails run={run} />
    </section>
    <section id="dampak" className="kd-card kd-padded" aria-labelledby="judul-dampak">
      <div className="kd-section-head"><div><h2 id="judul-dampak">Dampak wilayah dan proyeksi</h2>
        <p>Baseline tanpa program dan kasus terpilih pada kalender yang sama.</p></div></div>
      <AnnualImpacts run={run} year={year} phase={phase} />
      <ImpactSensitivity run={run} />
      {result.horizons?.map(window => <details className="kd-details" key={window.years}>
        <summary>Horizon {window.years} tahun · {window.start_year}–{window.end_year} · {window.covered_years}/{window.years} tahun tercakup</summary>
        <p>Awal jendela mengikuti tonggak operasi Tahap 1. {codes(window).join(" · ")}</p>
        {window.metrics.length ? <Table caption={"Horizon " + window.years + " tahun"} headings={["Metrik", "Nilai", "Agregasi / status", "Sumber"]}>
          {window.metrics.map((point, i) => <tr key={i}><th scope="row">{title(point.metric_id ?? "")}</th>
            <td>{formatMeasure(point.value, point.unit)}</td>
            <td>{point.aggregation === "end_of_window" ? "Stok akhir periode" : "Jumlah tahunan"} <PointStatus point={point} /></td>
            <td>{evidenceLine(point) || "—"}</td></tr>)}
        </Table> : <p>Metrik belum tersedia untuk horizon ini.</p>}
      </details>)}
      {result.forecast && <details className="kd-details"><summary>Prakiraan pembanding · {result.forecast.facility ?? "fasilitas"}</summary>
        <p>{statusLabel(result.forecast.status)}</p>
        {Object.entries(result.forecast.series ?? {}).map(([key, value]) =>
          <p key={key}>{title(key)}{typeof value === "string" ? " · " + value : ""}</p>)}
      </details>}
    </section>
    <section id="bukti" className="kd-card kd-padded" aria-labelledby="judul-bukti">
      <div className="kd-section-head"><div><h2 id="judul-bukti"><Scale size={20} /> Kebijakan dan bukti</h2>
        <p>Dimensi keputusan, pihak terkait, pemantauan dan asal angka.</p></div></div>
      {result.policy?.length ? <div className="kd-policy-grid">{result.policy.map((row, i) =>
        <article key={row.dimension ?? i} className="kd-policy">
          <div><h3>{row.dimension ?? "Dimensi belum tersedia"}</h3><small><PointStatus point={row} /></small></div>
          {row.metric_id && <p>{title(row.metric_id)} · {formatMeasure(row.value, row.unit)}</p>}
          <dl className="kd-field-facts">
            <div><dt>Pihak terkait</dt><dd>{row.responsible_party ?? "Belum tercatat"}</dd></div>
            {row.beneficiary && <div><dt>Penerima</dt><dd>{row.beneficiary}</dd></div>}
            {row.burden && <div><dt>Penanggung beban</dt><dd>{row.burden}</dd></div>}
            <div><dt>Waktu</dt><dd>{row.timing ?? "Belum tercatat"}</dd></div>
            {row.threshold != null && <div><dt>Ambang</dt><dd>{formatValue(row.threshold)}</dd></div>}
            <div><dt>Pemantauan</dt><dd>{row.monitoring ?? "Belum tercatat"}</dd></div>
            {row.mitigation && <div><dt>Mitigasi</dt><dd>{row.mitigation}</dd></div>}
            <div><dt>Bukti</dt><dd>{evidenceLine(row) || "Belum tercatat"}</dd></div>
          </dl>
        </article>)}</div> : <p className="kd-empty">Aturan kebijakan belum tersedia pada hasil ini.</p>}
      <Audit run={run} key={run.run_id} />
    </section>
  </>;
}
