
"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Anchor, ArrowRight, CalendarDays, ChartNoAxesColumnIncreasing, Database, Layers, MapPinned } from "lucide-react";
import { CountySpatialMap } from "../kabupaten/map-county";
import type { Geography } from "../kabupaten/projection";
import type { MapFocus } from "../kabupaten/map";
import { KendalShell } from "./shell";
import { checkedUrl, codes, cutoffLabel, formatValue, number, read, statusLabel, type Snapshot, type SnapshotSeries } from "./contract";

function PdrbTrend({series}: {series?: SnapshotSeries}) {
  const points = series?.points.toSorted((a, b) => a.year - b.year) ?? [];
  const observed = points.filter(point => point.value !== null && Number.isFinite(Number(point.value)));
  const highest = Math.max(0, ...observed.map(point => Number(point.value)));
  const scale = Math.max(10000, Math.ceil(highest / 10000) * 10000);
  return <section className="kd-card kd-trend" aria-labelledby="tren-pdrb">
    <div className="kd-section-head">
      <div><h2 id="tren-pdrb"><ChartNoAxesColumnIncreasing size={19} /> Tren PDRB Kendal</h2>
        <p>Harga konstan 2010 · miliar rupiah</p></div>
      {points.length > 0 && <strong className="kd-period">{points[0].year}–{points.at(-1)?.year}</strong>}
    </div>
    {observed.length ? <>
      <div className="kd-chart" aria-hidden="true">
        <div className="kd-chart-scale">{[scale, scale / 2, 0].map(tick => <span key={tick}>{number.format(tick)}</span>)}</div>
        <div className="kd-chart-plot">
          {points.map((point, index) => <div className="kd-chart-slot" key={point.year}>
            {point.value !== null && <span className={"kd-bar" + (index === points.length - 1 ? " kd-bar-latest" : "")}
              style={{height: Math.max(0, Number(point.value) / scale * 100) + "%"}}
              title={String(point.year) + " · " + formatValue(point.value) + " · " + point.status} />}
            <span className="kd-chart-year">{point.year}</span>
          </div>)}
        </div>
      </div>
      <p className="kd-chart-caption">{series?.publisher ?? "Sumber tercatat pada snapshot"}
        {points.at(-1)?.status ? " · " + points.at(-1)?.year + " " + points.at(-1)?.status : ""}</p>
      <details className="kd-details">
        <summary>Lihat angka dan sumber</summary>
        <div className="kd-table-wrap"><table><caption>{series?.label}</caption>
          <thead><tr><th scope="col">Tahun</th><th scope="col">{series?.unit}</th><th scope="col">Status</th></tr></thead>
          <tbody>{points.map(row => <tr key={row.year}><th scope="row">{row.year}</th>
            <td>{formatValue(row.value)}</td><td>{row.status}</td></tr>)}</tbody>
        </table></div>
        <p>{[series?.locator, series?.released_at && "Rilis " + series.released_at, series?.coverage, series?.rights].filter(Boolean).join(" · ")}</p>
        {series?.sha256 && <code>{series.sha256}</code>}
        {checkedUrl(series?.url) && <p><a href={checkedUrl(series?.url)}>Publikasi BPS Kabupaten Kendal</a></p>}
      </details>
    </> : <p className="kd-empty">Seri PDRB belum tersedia pada snapshot{series?.status ? " · " + statusLabel(series.status) : ""}.</p>}
  </section>;
}

function SnapshotEvidence({snapshot}: {snapshot: Snapshot}) {
  const sourceById = new Map(snapshot.sources.map(source => [source.source_id, source]));
  return <>
    <dl className="kd-facts">
      <div><dt>Cutoff WIB</dt><dd>{snapshot.cutoff_at}</dd></div>
      <div><dt>Versi geografi</dt><dd>{snapshot.geography_version ?? "—"}</dd></div>
      <div><dt>Snapshot</dt><dd><code>{snapshot.snapshot_id}</code></dd></div>
      <div><dt>Hash manifest</dt><dd><code>{snapshot.manifest_hash}</code></dd></div>
    </dl>
    {snapshot.layers.length === 0 && <p className="kd-empty">Metadata lapisan belum tercantum dalam snapshot.</p>}
    {snapshot.layers.map(layer => <details className="kd-details" key={layer.layer_id}>
      <summary>{layer.title ?? layer.layer_id} <small>{statusLabel(layer.status)}</small></summary>
      <p>{[layer.geography_scope, layer.service_health && "Layanan " + statusLabel(layer.service_health),
        layer.precision?.resolution_m && "Resolusi " + layer.precision.resolution_m + " m", layer.attribution].filter(Boolean).join(" · ")}</p>
      <p>Cakupan {layer.coverage_count_or_status == null ? "belum terukur" :
        formatValue(layer.coverage_count_or_status) + (layer.coverage_denominator != null ? " / " + formatValue(layer.coverage_denominator) : "")}
        {layer.coverage_unit ? " " + layer.coverage_unit : ""}</p>
      {(layer.missing_reason || codes(layer).length > 0) && <p>{layer.missing_reason || codes(layer).join(" · ")}</p>}
      {(layer.source_ids ?? []).map(id => {
        const source = sourceById.get(id);
        const period = layer.observed_period?.find(row => row.source_id === id);
        return <div className="kd-source" key={id}>
          <strong>{source?.title ?? id}</strong>
          <p>Observasi {[period?.observed_from ?? source?.observed_from,
            period?.observed_to ?? source?.observed_to].filter(Boolean).join(" – ") || "belum tercatat"}
            {" · "}Rilis {source?.released_at ?? "belum tercatat"} · Akses {source?.accessed_at ?? "belum tercatat"}</p>
          <p>{[source?.spatial_scope, source?.resolution_or_scale, source?.availability && statusLabel(source.availability),
            source?.evidence_class && statusLabel(source.evidence_class), source?.rights && statusLabel(source.rights), source?.license].filter(Boolean).join(" · ")}</p>
          {checkedUrl(source?.uri) && <p><a href={checkedUrl(source?.uri)}>{source?.publisher ?? "Lihat sumber"}</a></p>}
        </div>;
      })}
    </details>)}
  </>;
}

export function KondisiKendal({sisipan}: {sisipan?: ReactNode} = {}) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [geography, setGeography] = useState<Geography>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [focus, setFocus] = useState<MapFocus>();
  const focusSequence = useRef(0);
  const releaseFocus = useCallback(() => setFocus(undefined), []);

  useEffect(() => {
    const controller = new AbortController();
    read<Snapshot>("/snapshot", {signal: controller.signal}).then(data => {
      setSnapshot(data);
      setError("");
    }).catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/wilayah-data/indeks", {signal: controller.signal}).then(response => {
      if (response.ok) return response.json() as Promise<Geography>;
    }).then(setGeography).catch(() => {});
    return () => controller.abort();
  }, []);
  const series = snapshot?.series?.find(row => row.metric_id === "pdrb_adhk_2010");
  const latest = series?.points.filter(row => row.value !== null).toSorted((a, b) => b.year - a.year)[0];
  const labeledDistricts = ["Kendal", "Kaliwungu", "Sukorejo"].flatMap(name =>
    geography?.kecamatan.find(row => row.nama === name) ?? []);

  return <KendalShell area="kondisi">
    <header className="kd-heading">
      <div><h1>Kondisi Kendal</h1><p>Peta wilayah, objek terpetakan, dan indikator ekonomi kabupaten.</p></div>
      <div className="kd-date"><CalendarDays size={19} /><div><small>Snapshot kondisi awal</small><strong>{cutoffLabel}</strong></div></div>
    </header>
    {sisipan}
    <div className="kd-overview">
      <div className="kd-kpi-strip" aria-label="Ringkasan kondisi">
        <div className="kd-kpi"><span className="kd-icon"><MapPinned size={18} /></span><div>
          <small>Kecamatan</small><strong>{formatValue(geography?.kecamatan.length)}</strong><small>Indeks batas BIG</small>
        </div></div>
        <div className="kd-kpi"><span className="kd-icon"><Layers size={18} /></span><div>
          <small>Desa / kelurahan</small><strong>{formatValue(geography?.desa.length)}</strong><small>Indeks batas BIG</small>
        </div></div>
        <div className="kd-kpi"><span className="kd-icon"><ChartNoAxesColumnIncreasing size={18} /></span><div>
          <small>PDRB riil {latest?.year ?? ""}</small><strong>{formatValue(latest?.value)}</strong><small>miliar rupiah · ADHK 2010</small>
        </div></div>
      </div>
      <section className="kd-card kd-map-card" aria-labelledby="peta-kendal">
        <div className="kd-section-head"><div><h2 id="peta-kendal">Peta Kabupaten Kendal</h2><p>Batas BIG dan relief Atlas memberi konteks navigasi. Inventaris bertanggal cutoff {cutoffLabel} disajikan terpisah.</p></div>
          <a className="kd-inline-link" href="#sumber"><Database size={15} /> Sumber</a></div>
        {labeledDistricts.length > 0 && <div className="kd-map-labels" aria-label="Fokus peta menurut lokasi">
          {labeledDistricts.map(district => <button className="kd-map-label" key={district.id} type="button"
            onClick={() => setFocus({key: "lokasi-" + ++focusSequence.current,
              center: [district.centroidLon, district.centroidLat], zoom: 11.2})}>
            <MapPinned size={13} /> {district.nama}
          </button>)}
        </div>}
        <CountySpatialMap className="kd-county-map" focus={focus}
          onRegionSelect={releaseFocus} onFeatureSelect={releaseFocus} />
      </section>
    </div>
    {error && <div className="kd-alert" role="status"><span>Snapshot API · {error}</span>
      <button className="kd-button" onClick={() => {setError(""); setAttempt(value => value + 1);}}>Muat ulang snapshot</button></div>}
    <div className="kd-lower">
      <PdrbTrend series={series} />
      <section className="kd-card kd-example" id="usulan" aria-labelledby="contoh-pelabuhan">
        <div className="kd-icon"><Anchor size={21} /></div>
        <div><small>Program investasi</small><h2 id="contoh-pelabuhan">Pelabuhan Kendal</h2></div>
        <p>Aktivasi −7 LWS, opsi −12 atau −14 LWS untuk Terminal Peti Kemas I, dan pengembangan Terminal Peti Kemas II.</p>
        <a className="kd-button kd-primary" href="/pelabuhan">Buka simulasi Pelabuhan Kendal <ArrowRight size={17} /></a>
      </section>
    </div>
    <section className="kd-card kd-padded" id="sumber" aria-labelledby="judul-sumber">
      <div className="kd-section-head"><div><h2 id="judul-sumber">Katalog sumber kondisi awal</h2>
        <p>{snapshot ? statusLabel(snapshot.status) : error ? "Metadata layanan belum tersedia" : "Memuat manifest snapshot…"}</p></div></div>
      {snapshot && <SnapshotEvidence snapshot={snapshot} />}
    </section>
  </KendalShell>;
}
