"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ExternalLink, FileBraces, FileSpreadsheet, Printer, X } from "lucide-react";
import { amount, api, assumptionNames, display, errorText, geoLabel, id, object, phaseLabel, priceLabel, publicWebLink, runPath, scenarioLabel, scenarioPrice, statusLabel,
  type Assumption, type Bundle, type Catalog, type Point, type Run, type Scenario, type Snapshot, type Source } from "./model";
import { metricValue, pointStatus, readInterval, type Inspect } from "./series";

export type EvidenceSelection = { point: Point; ref?: string; trigger?: HTMLElement };
const sourceFields: [keyof Source, string][] = [
  ["publisher", "Penerbit"], ["access", "Akses"], ["locator", "Penanda dokumen"], ["observed_period", "Periode sumber"],
  ["release_date", "Tanggal rilis"], ["accessed_date", "Tanggal akses"], ["original_unit", "Satuan asal"], ["version", "Versi"],
  ["license", "Lisensi"], ["transformation", "Transformasi"], ["sha256", "SHA-256"],
];

function SourceCard({ source }: { source: Source }) {
  const url = publicWebLink(source.source_uri);
  return <article className="mini-panel source-card">
    <div><h3>{source.title}</h3><p className="mono muted">{source.source_id}</p></div>
    <div className="button-row">
      <span className="pill">{statusLabel(source.evidence_class)}</span>
      {source.verification_status !== source.evidence_class && <span className="pill">{statusLabel(source.verification_status)}</span>}
    </div>
    <dl className="metadata compact">
      <div><dt>Wilayah</dt><dd>{geoLabel(source.geography_id)}</dd></div>
      {sourceFields.map(([key, label]) => source[key] ? <div key={key}><dt>{label}</dt><dd>{source[key]}</dd></div> : null)}
    </dl>
    {url ? <a href={url} target="_blank" rel="noreferrer" className="text-link">Buka sumber <ExternalLink size={14}/></a> : <p className="muted mono">{source.source_uri}</p>}
  </article>;
}

function AssumptionCard({ row }: { row: Assumption }) {
  return <article className="mini-panel source-card">
    <h3>{assumptionNames[row.variable_id] ?? row.variable_id}</h3><p className="mono muted">{row.assumption_id}</p>
    <dl className="metadata compact">
      <div><dt>Nilai</dt><dd>{display(row.value)} {row.unit}</dd></div>
      <div><dt>Rentang</dt><dd>{display(row.lower)} – {display(row.upper)}</dd></div>
      <div><dt>Posisi</dt><dd>{row.range_position}</dd></div>
      <div><dt>Periode</dt><dd>{row.valid_period}</dd></div>
      {row.price_basis && <div><dt>Basis harga</dt><dd>{priceLabel(row.price_basis)}</dd></div>}
      <div><dt>Verifikasi</dt><dd>{statusLabel(row.verification_status)}</dd></div>
      <div><dt>Sumber</dt><dd>{row.source_ids.join(", ") || "Belum tercatat"}</dd></div>
    </dl><p>{row.rationale}</p>
  </article>;
}

function useSnapshot(ref?: string) {
  const [request, retry] = useState(0);
  const [state, setState] = useState<{ ref: string; snapshot?: Snapshot; message?: string }>({ ref: "" });
  useEffect(() => {
    if (!ref) return;
    const controller = new AbortController();
    api<Snapshot>("snapshots/" + id(ref), undefined, controller.signal).then(snapshot => setState({ ref, snapshot })).catch(error => {
      if (!controller.signal.aborted) setState({ ref, message: errorText(error) });
    });
    return () => controller.abort();
  }, [ref, request]);
  return {
    snapshot: state.ref === ref ? state.snapshot : undefined,
    message: state.ref === ref ? state.message : undefined,
    retry: () => { setState({ ref: "" }); retry(n => n + 1); },
  };
}

export function EvidenceDrawer({ selection, catalog, scenarios, onClose }: {
  selection: EvidenceSelection; catalog: Catalog; scenarios: Scenario[]; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { point, ref, trigger } = selection;
  const pinned = scenarios.find(s => s.scenario_version_id === (ref ?? point.scenario_version_id));
  const snapshotId = pinned?.snapshot_id;
  const { snapshot, message, retry } = useSnapshot(snapshotId);
  const indexed = catalog[point.metric_id];
  const title = indexed?.label ?? point.metric_id;
  const visible = snapshot?.source_records.filter(source => source.access !== "restricted") ?? [];
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    closeButton.current?.focus();
    return () => { if (element?.open) element.close(); };
  }, []);
  function dismiss() {
    const focused = trigger;
    onClose();
    requestAnimationFrame(() => focused?.focus());
  }
  return <dialog ref={dialog} className="evidence-drawer" aria-labelledby="drawer-title"
    onCancel={event => { event.preventDefault(); dismiss(); }}>
    <div className="drawer-header"><div><p className="eyebrow">JEJAK METRIK</p><h2 id="drawer-title">{title}</h2></div>
      <button ref={closeButton} type="button" className="btn icon-btn" aria-label="Tutup jejak metrik" onClick={dismiss}><X size={21}/></button>
    </div>
    <div className="drawer-body">
      <div className="notice">
        <strong>{metricValue(point, catalog)} {point.unit}</strong><div>{pointStatus(point)}</div>
        <div>{geoLabel(point.geography_id)} · {point.year ?? point.period ?? "Periode menurut paket"} · {phaseLabel(point.phase_id)}{point.price_basis && " · " + priceLabel(point.price_basis)}</div>
        {pinned && <div>Versi {pinned.scenario_version_id}</div>}
        {point.interval && <div>{readInterval(point, catalog)}</div>}
      </div>
      <section><h3>Rumus katalog</h3><p>{indexed?.formula ?? "Rumus belum didaftarkan dalam katalog."}</p>
        <dl className="metadata compact"><div><dt>Metode hasil</dt><dd>{point.method_id}</dd></div>
          {indexed && <><div><dt>Basis pembanding</dt><dd>{indexed.comparison_basis}</dd></div><div><dt>Agregasi</dt><dd>{indexed.aggregation}</dd></div></>}</dl>
      </section>
      <section className="stack-sm"><h3>Sumber</h3>
        <p className="muted">Snapshot {snapshotId ?? "belum tersedia"}</p>
        {message && <p role="alert" className="notice danger">{message} <button className="btn" onClick={retry}>Muat ulang snapshot</button></p>}
        {snapshotId && !message && !snapshot && <p role="status">Memuat snapshot…</p>}
        {point.source_ids.map(key => { const source = visible.find(item => item.source_id === key);
          if (snapshot?.source_records.some(item => item.source_id === key && item.access === "restricted")) {
            return <p className="muted" key={key}>Rincian rujukan dibatasi oleh izin sumber.</p>;
          }
          return source ? <SourceCard key={key} source={source}/> : <p className="mono muted" key={key}>{key} · rincian sumber belum tersedia</p>; })}
        {!point.source_ids.length && <p className="muted">Metrik ini belum merujuk sumber.</p>}
      </section>
      <section className="stack-sm"><h3>Asumsi versi</h3>
        {point.assumption_ids.map(key => { const row = pinned?.assumptions.find(item => item.assumption_id === key);
          return row ? <AssumptionCard key={key} row={row}/> : <p className="mono muted" key={key}>{key} · rincian asumsi belum tersedia</p>; })}
        {!point.assumption_ids.length && <p className="muted">Metrik ini belum merujuk asumsi.</p>}
      </section>
    </div>
  </dialog>;
}

export function Evidence({ bundle, catalog, scenarios, inspect }: {
  bundle?: Bundle; catalog: Catalog; scenarios: Scenario[]; inspect: Inspect;
}) {
  const refs = [...new Set((bundle?.scenarios ?? scenarios).map(s => s.snapshot_id))];
  const [ref, setRef] = useState("");
  const [query, setQuery] = useState("");
  const snapshotId = refs.includes(ref) ? ref : refs[0];
  const { snapshot, message, retry } = useSnapshot(snapshotId);
  const points = bundle?.comparisons.flatMap(c => [...c.decision_metrics, ...c.series]) ?? [];
  const missing = [...new Set(bundle?.comparisons.flatMap(c => c.missing_evidence) ?? [])];
  const metrics = Object.values(catalog).filter(m => `${m.label} ${m.metric_id} ${m.method_id}`.toLowerCase().includes(query.toLowerCase().trim()));
  return <>
    <section className="panel section-pad">
      <div className="section-heading"><div><p className="eyebrow">SNAPSHOT & IZIN</p><h2>Daftar sumber</h2></div>
        {refs.length > 0 && <label>Snapshot<select value={snapshotId} onChange={e => setRef(e.target.value)}>{refs.map(key => <option key={key}>{key}</option>)}</select></label>}</div>
      {message && <div className="notice danger" role="alert">{message} <button className="btn" onClick={retry}>Muat ulang snapshot</button></div>}
      {!snapshotId && <p className="muted">Versi sumber belum tersedia.</p>}
      {snapshotId && !message && !snapshot && <p role="status">Memuat snapshot…</p>}
      {snapshot && <>
        <dl className="metadata horizontal"><div><dt>Lingkup lisensi</dt><dd>{statusLabel(snapshot.license_scope)}</dd></div>
          <div><dt>Versi wilayah</dt><dd>{snapshot.geography_version}</dd></div><div><dt>Batas publikasi sumber</dt><dd>{snapshot.publication_cutoff}</dd></div>
          <div><dt>Tanggal akuisisi</dt><dd>{snapshot.acquired_at}</dd></div><div><dt>Hash manifest</dt><dd className="mono">{snapshot.manifest_hash}</dd></div></dl>
        <div className="source-grid">{snapshot.source_records.filter(source => source.access !== "restricted").map(source => <SourceCard source={source} key={source.source_id}/>)}</div>
        {!snapshot.source_records.some(source => source.access !== "restricted") && <p className="muted">Snapshot ini belum menyediakan sumber yang dapat ditampilkan.</p>}
      </>}
    </section>
    <section className="panel section-pad"><h2>Kesenjangan bukti</h2>
      {missing.length ? <ul className="gaps">{missing.map(value => <li key={value}>{value}</li>)}</ul> : <p className="muted">{bundle ? "Paket hasil belum mencatat kesenjangan tambahan." : "Jalankan perbandingan untuk mengambil kesenjangan bukti."}</p>}
    </section>
    <section className="panel section-pad"><div className="section-heading"><div><p className="eyebrow">DEFINISI & PERHITUNGAN</p><h2>Katalog formula</h2></div>
      <label>Cari metrik <input type="search" value={query} onChange={e => setQuery(e.target.value)}/></label></div>
      <div className="catalog-list">{metrics.map(m => {
        const p = points.find(row => row.metric_id === m.metric_id);
        return <details key={m.metric_id}><summary>{m.label} <span className="muted">· {m.unit} · {m.method_id}</span></summary>
          <div className="detail-body stack-sm"><p>{m.formula ?? "Rumus belum tersedia."}</p><p className="muted">{m.comparison_basis} · {m.aggregation}</p>
            {p && <button className="btn" onClick={() => inspect(p, p.scenario_version_id)}>Buka jejak hasil <ExternalLink size={14}/></button>}</div>
        </details>;
      })}{!metrics.length && <p className="muted">{Object.keys(catalog).length ? "Metrik tidak ditemukan." : "Katalog belum tersedia."}</p>}</div>
    </section>
    {bundle && <section className="panel section-pad"><h2>Kartu model prakiraan</h2>
      {bundle.comparisons.map(c => {
        const models = object(c.provenance.forecast_model_card);
        const legacy = object(c.provenance.model_card ?? c.reconciliation.model_card);
        const cards = Object.entries(models).flatMap(([side, series]) =>
          Object.entries(object(series)).map(([unit, raw]) => ({ side, unit, card: object(raw) })));
        return <details className="asset-list" key={c.scenario_ref}><summary>{scenarioLabel(bundle.scenarios, c.scenario_ref)}</summary><div className="detail-body stack-sm">
          {cards.map(({ side, unit, card }) => {
            const selected = typeof card.selected_model === "string" ? card.selected_model : "";
            const score = object(object(card.scores)[selected]);
            const percent = typeof score.coverage === "number" ? amount(score.coverage * 100, 1) + "%" : "?";
            return <article className="mini-panel" key={side + unit}>
              <h3>{side === "case" ? "Kasus proyek" : "Pembanding"} ? {unit}</h3>
              <dl className="metadata compact">
                <div><dt>Model terpilih</dt><dd>{display(card.selected_model)}</dd></div>
                <div><dt>Pembanding backtest</dt><dd>{display(card.benchmark)}</dd></div>
                <div><dt>Origin prakiraan</dt><dd>{display(card.forecast_origin)}</dd></div>
                <div><dt>Observasi dan lipatan</dt><dd>{display(card.observations)} observasi ? {display(score.folds)} lipatan</dd></div>
                <div><dt>MAE dan bias</dt><dd>{amount(typeof score.mae === "number" ? score.mae : null, 2)} ? {amount(typeof score.bias === "number" ? score.bias : null, 2)} {unit}</dd></div>
                <div><dt>Cakupan interval</dt><dd>{percent}</dd></div>
                <div><dt>Validasi antarwilayah</dt><dd>{card.geographic_holdout === "unavailable" ? "Belum tersedia" : display(card.geographic_holdout)}</dd></div>
                {card.fallback_reason != null && <div><dt>Alasan fallback</dt><dd>{display(card.fallback_reason)}</dd></div>}
              </dl>
            </article>;
          })}
          {cards.length === 0 && (Object.keys(legacy).length > 0
            ? <dl className="metadata compact">{Object.entries(legacy).map(([key, value]) => <div key={key}><dt>{statusLabel(key)}</dt><dd>{display(value)}</dd></div>)}</dl>
            : <p className="muted">Paket hasil ini belum menyertakan kartu model prakiraan.</p>)}
        </div></details>;
      })}
    </section>}
  </>;
}

const formats = [
  { key: "json", name: "JSON", summary: "Paket hasil lengkap dan nilai presisi dari layanan.", icon: FileBraces },
  { key: "csv", name: "CSV", summary: "Baris indikator dan seri tahunan untuk rekonsiliasi.", icon: FileSpreadsheet },
  { key: "html", name: "HTML cetak", summary: "Ringkasan keputusan dan metadata yang siap dicetak.", icon: Printer },
];
export function Exports({ bundle, run }: { bundle?: Bundle; run?: Run }) {
  if (!bundle) return <p className="empty">Jalankan perbandingan untuk membuka paket unduhan.</p>;
  const provenance = bundle.provenance;
  return <>
    <section className="panel section-pad">
      <div className="section-heading"><div><p className="eyebrow">HASIL TERSIMPAN</p><h2>Format unduhan</h2></div><span className="pill caution">{statusLabel(bundle.status)}</span></div>
      <div className="export-grid">{formats.map(({ key, name, summary, icon: Icon }) => <article className="mini-panel" key={key}>
        <Icon size={24} aria-hidden="true"/><h3>{name}</h3><p className="muted">{summary}</p>
        <a className="btn primary" href={`/api/v1/${runPath(bundle.run_id)}/export/${key}`} {...(key === "html" ? { target: "_blank", rel: "noopener" } : { download: true })}>
          {key === "html" ? <ExternalLink size={17}/> : <ArrowDownToLine size={17}/>}
          {key === "html" ? "Buka " : "Unduh "}{name}
        </a>
      </article>)}</div>
    </section>
    <section className="panel section-pad"><div className="section-heading"><div><h2>Manifest perbandingan</h2><p className="muted">{bundle.run_id}</p></div></div>
      <dl className="metadata horizontal">
        <div><dt>Snapshot</dt><dd>{display(provenance.snapshot_id ?? bundle.scenarios[0]?.snapshot_id)}</dd></div>
        <div><dt>Seed</dt><dd>{display(provenance.seed ?? bundle.scenarios[0]?.seed)}</dd></div>
        <div><dt>Versi metode</dt><dd>{display(provenance.method_version)}</dd></div>
        <div><dt>Referensi kode</dt><dd>{display(provenance.code_ref)}</dd></div>
        <div><dt>Mode data</dt><dd>{typeof provenance.mode === "string" ? statusLabel(provenance.mode) : "Sintetis"}</dd></div>
        <div><dt>Hash input</dt><dd className="mono">{display(run?.input_hash ?? provenance.input_hash)}</dd></div>
      </dl>
      <div className="scroll-table" tabIndex={0} role="region" aria-label="Gulir versi dalam paket"><table aria-label="Versi dalam paket">
        <thead><tr><th>Versi skenario</th><th>Peran</th><th>Harga dasar</th><th>Kalender</th></tr></thead>
        <tbody>{bundle.scenarios.map(s => <tr key={s.scenario_version_id}><th>{s.label}<small>{s.scenario_version_id}</small></th>
          <td>{s.scenario_version_id === bundle.baseline_ref ? "Tanpa proyek utama" : "Opsi"}</td><td>{scenarioPrice(s)}</td><td>{s.start_year}–{s.end_year}</td></tr>)}</tbody>
      </table></div>
    </section>
  </>;
}
