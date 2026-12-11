"use client";

import { useEffect, useState } from "react";
import { errorText, fieldLabel, kindLabel, rupiah, smallCell, v4, type Alternative, type Metric } from "../sistem2";
import { Kosong, Pesan, TabelGulir } from "../sistem2-ui";

type Preference = {
  result: string; a_shown: boolean; b_shown: boolean; label: string | null; uncapped_result: string | null; reason_codes: string[];
  social_burden: { households: number } | null; deltas: { indicator_id: string; lo: number; hi: number }[];
};
type Comparison = { a_group: Alternative[]; b_group: Alternative[]; preference: Preference; panel_b_reason: string | null };

const RESULT: Record<string, string> = {
  DAHULUKAN_A: "Dahulukan opsi A (tanpa relokasi): selisih manfaat B tidak melampaui toleransi.",
  TAMPILKAN_KEDUANYA: "Tampilkan kedua opsi: B memberi manfaat tambahan di luar toleransi.",
  TELAAH: "Perlu ditelaah manusia sebelum memilih.",
  A_TUNGGAL: "Hanya opsi A yang tersedia.",
  DITOLAK: "Perbandingan ditolak: toleransi belum ada atau belum sah.",
};

function Group({ title, items }: { title: string; items: Alternative[] }) {
  return <section className="s2-subpanel" aria-label={title}>
    <h3>{title}</h3>
    {items.length === 0 ? <p><Kosong alasan="tidak ada opsi pada kelompok ini" /></p> : <TabelGulir nama={"Tabel " + title}>
      <table><caption className="s2-sr">{title}</caption>
        <thead><tr><th scope="col">Opsi</th><th scope="col">Versi tapak</th><th scope="col">Biaya</th><th scope="col">Manfaat</th><th scope="col">Rumah tangga terdampak</th></tr></thead>
        <tbody>{items.map(o => <tr key={o.alt_id}>
          <th scope="row">{kindLabel(o.kind)}<small>{o.alt_id}</small></th>
          <td>{o.site_candidate_id ?? "Tanpa tapak baru"}</td>
          <td>{Object.entries(o.costs).map(([k, v]) => <div key={k}>{fieldLabel(k)}: {v === null ? <Kosong /> : rupiah(v)}</div>)}</td>
          <td>{Object.entries(o.benefits).map(([k, v]) => <div key={k}>{fieldLabel(k)}: {v === null ? <Kosong /> : v.toLocaleString("id-ID")}</div>)}</td>
          <td>{o.affected ? smallCell(o.affected.households) : "Tidak ada relokasi"}</td>
        </tr>)}</tbody></table></TabelGulir>}
  </section>;
}

function SiteComparison() {
  const [a, setA] = useState(""); const [b, setB] = useState("");
  const [tolPeople, setTolPeople] = useState(""); const [tolTime, setTolTime] = useState("");
  const [agreed, setAgreed] = useState(false); const [by, setBy] = useState(""); const [at, setAt] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [result, setResult] = useState<Comparison | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault(); setError(""); setBusy(true);
    try {
      setResult(await v4<Comparison>("/site-comparisons", { method: "POST", body: {
        alt_ids: [a.trim(), b.trim()],
        tolerance_set: {
          set_id: "tol-ui", version: "1",
          items: [
            { indicator_id: "additional_people_served", tolerance: Number(tolPeople), unit: "warga" },
            { indicator_id: "travel_time_saving_min", tolerance: Number(tolTime), unit: "menit" },
          ],
          group_limits: [],
          agreed_by: agreed ? by.trim() : null, agreed_at: agreed ? at : null, label: agreed ? "disepakati" : "usulan",
        },
      } }));
    } catch (err) { setResult(null); setError(errorText(err)); } finally { setBusy(false); }
  }

  return <section className="s2-panel" aria-labelledby="selisih" data-testid="pembandingan-tapak">
    <h2 id="selisih">Selisih antar versi tapak</h2>
    <p className="s2-muted">Membandingkan dua alternatif: A tanpa relokasi dan B yang berpotensi menggusur. Selisih di bawah toleransi dianggap sama.</p>
    <form onSubmit={e => void run(e)} className="s2-form">
      <div className="s2-fields">
        <label className="s2-field">ID alternatif A<input required value={a} onChange={e => setA(e.target.value)} autoComplete="off" /></label>
        <label className="s2-field">ID alternatif B<input required value={b} onChange={e => setB(e.target.value)} autoComplete="off" /></label>
        <label className="s2-field">Toleransi tambahan warga terlayani (warga)<input required inputMode="decimal" value={tolPeople} onChange={e => setTolPeople(e.target.value)} /></label>
        <label className="s2-field">Toleransi penghematan waktu (menit)<input required inputMode="decimal" value={tolTime} onChange={e => setTolTime(e.target.value)} /></label>
      </div>
      <label className="s2-check"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> Toleransi ini sudah disepakati</label>
      {agreed && <div className="s2-fields">
        <label className="s2-field">Disepakati oleh<input required value={by} onChange={e => setBy(e.target.value)} /></label>
        <label className="s2-field">Tanggal kesepakatan<input type="date" required value={at} onChange={e => setAt(e.target.value)} /></label>
      </div>}
      {!agreed && <p className="s2-muted">Tanpa kesepakatan, toleransi berlabel <strong>usulan</strong> dan hasilnya tidak melampaui tahap telaah.</p>}
      {error && <Pesan jenis="galat">{error}</Pesan>}
      <div className="s2-actions"><button type="submit" className="s2-primary" disabled={busy}>{busy ? "Membandingkan…" : "Bandingkan versi"}</button></div>
    </form>
    {result && <div data-testid="hasil-selisih">
      <h3>Hasil perbandingan</h3>
      <p className="s2-status"><span className="s2-chip">{RESULT[result.preference.result] ?? result.preference.result}</span></p>
      {result.preference.label && <Pesan jenis="peringatan">Label: {result.preference.label}</Pesan>}
      {result.panel_b_reason && <p>Alasan opsi B: {result.panel_b_reason}</p>}
      {result.preference.social_burden && <p>Beban sosial: {smallCell(result.preference.social_burden.households)} rumah tangga.</p>}
      <TabelGulir nama="Selisih manfaat"><table><caption className="s2-sr">Rentang selisih manfaat antara B dan A</caption>
        <thead><tr><th scope="col">Indikator</th><th scope="col">Selisih terendah</th><th scope="col">Selisih tertinggi</th></tr></thead>
        <tbody>{result.preference.deltas.length === 0 ? <tr><td colSpan={3}><Kosong alasan="selisih belum dapat dihitung" /></td></tr>
          : result.preference.deltas.map(d => <tr key={d.indicator_id}><th scope="row">{fieldLabel(d.indicator_id)}</th><td>{d.lo}</td><td>{d.hi}</td></tr>)}</tbody></table></TabelGulir>
      <div className="s2-cols"><Group title="Kelompok A (tanpa relokasi)" items={result.a_group} /><Group title="Kelompok B (berpotensi relokasi)" items={result.b_group} /></div>
    </div>}
  </section>;
}

function HeightLegend() {
  return <section className="s2-panel" aria-labelledby="legenda" data-testid="legenda-tinggi">
    <h2 id="legenda">Legenda peta dan 3D</h2>
    <p className="s2-muted">Peta, massa bangunan, dan hitungan memakai ID versi yang sama. Tiga jenis objek dibedakan dengan warna, pola, dan teks.</p>
    <ul className="s2-legend">
      <li><span className="s2-swatch s2-teramati" aria-hidden="true" /><div><strong>Teramati</strong><span>Bangunan atau tapak yang sudah ada dan tercatat dari sumber.</span></div></li>
      <li><span className="s2-swatch s2-rencana" aria-hidden="true" /><div><strong>Rencana</strong><span>Bagian usulan yang belum dibangun; garis putus-putus.</span></div></li>
      <li><span className="s2-swatch s2-asumsi" aria-hidden="true" /><div><strong>Tinggi asumsi</strong><span>Tinggi bangunan diperkirakan, belum diukur. Berpola garis miring dan berlabel “asumsi tinggi”.</span></div></li>
    </ul>
    <p>Indikator yang tidak bergantung pada tinggi tetap dihitung tanpa data tinggi. Mengubah tapak atau kapasitas membuat versi baru.</p>
  </section>;
}

function Trace() {
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [metricsError, setMetricsError] = useState("");
  const [run, setRun] = useState(""); const [metric, setMetric] = useState("");
  const [busy, setBusy] = useState(false);
  const [trace, setTrace] = useState<Record<string, unknown> | null>(null);
  const [traceError, setTraceError] = useState("");

  useEffect(() => { v4<{ metrics: Metric[] }>("/metrics").then(r => setMetrics(r.metrics)).catch(e => setMetricsError(errorText(e))); }, []);
  const def = metrics.find(m => m.metric_id === metric);

  async function go(e: React.FormEvent) {
    e.preventDefault(); setTrace(null); setTraceError(""); setBusy(true);
    try { setTrace(await v4<Record<string, unknown>>(`/runs/${encodeURIComponent(run.trim())}/numbers/${encodeURIComponent(metric)}/trace`)); }
    catch (err) { setTraceError(errorText(err)); } finally { setBusy(false); }
  }

  return <section className="s2-panel" aria-labelledby="telusur" data-testid="penelusuran-angka">
    <h2 id="telusur">Penelusuran angka</h2>
    <p className="s2-muted">Pilih sebuah angka untuk melihat dari mana asalnya: masukan, aturan hitung, sumber, dan versi.</p>
    {metricsError && <Pesan jenis="galat">Daftar angka tidak dapat dimuat. {metricsError}</Pesan>}
    <form onSubmit={e => void go(e)} className="s2-form">
      <div className="s2-fields">
        <label className="s2-field">ID run<input required value={run} onChange={e => setRun(e.target.value)} autoComplete="off" /></label>
        <label className="s2-field">Angka yang ditelusuri
          <select required value={metric} onChange={e => setMetric(e.target.value)}>
            <option value="">Pilih angka…</option>{metrics.map(m => <option key={m.metric_id} value={m.metric_id}>{m.label}</option>)}
          </select></label>
      </div>
      <div className="s2-actions"><button type="submit" className="s2-primary" disabled={busy || !run.trim() || !metric}>{busy ? "Menelusuri…" : "Telusuri angka"}</button></div>
    </form>
    {def && <dl className="s2-dl s2-def" data-testid="definisi-angka">
      <div><dt>Satuan</dt><dd>{def.unit}</dd></div><div><dt>Rumus</dt><dd>{def.formula}</dd></div>
      <div><dt>Pembanding</dt><dd>{def.comparator}</dd></div><div><dt>Cara agregasi</dt><dd>{def.aggregation}</dd></div>
      <div><dt>Metode</dt><dd>{def.method_id}</dd></div>
    </dl>}
    {traceError && <Pesan jenis="peringatan">Jejak untuk angka ini belum tersedia dari layanan ({traceError}). Definisi di atas tetap berlaku.</Pesan>}
    {trace && <dl className="s2-dl" data-testid="jejak-angka">{Object.entries(trace).map(([k, v]) => <div key={k}><dt>{k.replace(/_/g, " ")}</dt><dd>{typeof v === "string" ? v : JSON.stringify(v)}</dd></div>)}</dl>}
  </section>;
}

export function VersionWorkspace() {
  return <div className="s2-page">
    <header className="s2-hero">
      <p className="s2-eyebrow">Sistem 2 · Simulasi proyek</p>
      <h1>Versi tapak dan asal angka</h1>
      <p>Bandingkan versi tapak, pahami legenda tinggi bangunan, dan telusuri asal setiap angka.</p>
    </header>
    <SiteComparison />
    <HeightLegend />
    <Trace />
  </div>;
}
