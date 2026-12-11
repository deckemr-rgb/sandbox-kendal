"use client";
import { Fragment, useMemo, useState } from "react";
import { Info, Play } from "lucide-react";
import {
  CAUSE_LABEL, DEFAULT_POLICY_VERSION, DEFAULT_RULE_VERSION, DEFAULT_SNAPSHOT, DEFAULT_ZONE, WRITE_ROLES, KIND_LABEL, QUALITY_LABEL, RESULT_LABEL,
  apiGet, familyLabel, indicatorLabel, num, reasonLabel, rupiah, resolveSnapshot, runDiagnosis, useResource, withSnapshot,
  affectedText, type Alternative, type Cause, type Role, type DataQuality, type Diagnosis, type FacilitiesResponse, type Family, type Gap, type PriorityEntry,
} from "./v4-api";
import { Chip, ErrorBox, Loading, NotAvailable, PageHead, PartialNotice, RolePicker, Scroller, SyntheticBanner, type Tone } from "./parts";

type IndicatorId = "gap_pp" | "need" | "effective_access" | "target" | "score";
interface Indicator { id: IndicatorId; label: string; hint: string }
const INDICATORS: Indicator[] = [
  { id: "gap_pp", label: "Kesenjangan", hint: "selisih target dan akses efektif" },
  { id: "need", label: "Kebutuhan sasaran", hint: "besar kebutuhan penduduk sasaran" },
  { id: "effective_access", label: "Akses efektif", hint: "bagian kebutuhan yang terlayani" },
  { id: "target", label: "Target layanan", hint: "capaian yang dituju kebijakan" },
  { id: "score", label: "Skor prioritas", hint: "kesenjangan × bobot kebijakan" },
];
const FAMILIES: Family[] = ["pendidikan", "kesehatan", "pasar_rakyat", "pemerintahan", "pelayanan_sosial", "budaya", "olahraga", "keselamatan", "kebencanaan", "transportasi", "utilitas", "rth"];
const MODES = [["jalan_kaki", "Jalan kaki"], ["motor", "Motor"], ["mobil", "Mobil"], ["angkutan_umum", "Angkutan umum"]] as const;
const SHADES = ["#d6ebe8", "#8fcdc6", "#2f9a93", "#0b5a5c"];
const SHADE_TEXT = ["#13222a", "#13222a", "#ffffff", "#ffffff"];

interface Row { gap: Gap; entry: PriorityEntry | undefined; value: number | null; key: string }
interface Unit { text: string; assumed: boolean }
function unitOf(indicator: IndicatorId, gaps: Gap[]): Unit {
  const base = gaps[0]?.unit ?? "poin persen";
  if (indicator === "gap_pp") return { text: base, assumed: false };
  if (indicator === "score") return { text: "skor (kesenjangan × bobot)", assumed: false };
  return { text: "skala 0–100 (satuan belum dinyatakan kontrak)", assumed: true };
}
const valueOf = (indicator: IndicatorId, gap: Gap, entry: PriorityEntry | undefined): number | null =>
  indicator === "score" ? (entry?.score ?? null) : gap[indicator];
const dqTone = (q: DataQuality): Tone => (q === "terverifikasi" ? "ok" : q === "diestimasi" ? "warn" : q === "sintetis" ? "synthetic" : "na");

// Format kode administrasi Kendal; layanan tetap sumber kebenaran terakhir.
const zoneError = (zone: string) => (/^33\.24\.\d{2}(\.\d{4})?$/.test(zone.trim()) ? null : "Kode zona tidak sah. Gunakan format 33.24.KK (kecamatan) atau 33.24.KK.DDDD (desa), mis. 33.24.01.2001.");

function bins(values: number[]) {
  const empty = values.length === 0;
  const max = Math.max(1e-9, ...values);
  const edges = [0, max / 4, max / 2, (3 * max) / 4, max];
  return { empty, edges, index: (v: number) => Math.min(3, Math.max(0, Math.floor((v / max) * 4 - 1e-9))) };
}

export function DiagnosisWorkspace() {
  const [form, setForm] = useState({ zone: DEFAULT_ZONE, family: "kesehatan" as Family, access: "motor", mode: "demo" as "demo" | "keputusan", role: "analis" as Role });
  const [submitted, setSubmitted] = useState(form);
  const [indicator, setIndicator] = useState<IndicatorId>("gap_pp");
  const [zoneFilter, setZoneFilter] = useState("semua");
  const [selected, setSelected] = useState<string | null>(null);
  const [demoSnapshot, setDemoSnapshot] = useState(false);
  const [zoneTouched, setZoneTouched] = useState(false);

  // Snapshot nyata ditentukan server (coverage tanpa parameter). Snapshot sintetis hanya lewat pilihan demo yang berlabel.
  const snap = useResource(resolveSnapshot, "snapshot");
  const snapshotId = demoSnapshot ? DEFAULT_SNAPSHOT : snap.state.phase === "ok" ? snap.state.data : null;
  const key = JSON.stringify(submitted) + "|" + snapshotId;
  const diagnosis = useResource(snapshotId ? signal => runDiagnosis({
    snapshot_id: snapshotId, zone_ids: [submitted.zone], family_ids: [submitted.family], access_mode: submitted.access,
    rule_version: DEFAULT_RULE_VERSION, policy_version: DEFAULT_POLICY_VERSION, mode: submitted.mode, idempotency_key: "ui-" + key,
  }, signal, submitted.role) : null, "diagnosis:" + key);
  const facilities = useResource(snapshotId ? signal => apiGet<FacilitiesResponse>(withSnapshot("/facilities?limit=200&zone=" + encodeURIComponent(submitted.zone), snapshotId), signal) : null, "facilities:" + snapshotId + submitted.zone);
  const failed = [snap.state.phase === "error" && !demoSnapshot ? "snapshot data" : "", diagnosis.state.phase === "error" ? "diagnosis" : "", facilities.state.phase === "error" ? "titik fasilitas di peta" : ""].filter(Boolean);

  return (
    <div className="k4-root" id="k4-root" data-testid="halaman-diagnosis">
      <PageHead active="/atlas/simulasi/diagnosis" title="Diagnosis kesenjangan dan prioritas" lead="Peta dan tabel menampilkan indikator yang sama: pilih indikator dan legenda serta satuan ikut berubah. Penyebab, pilihan intervensi dan konsekuensi bila ditunda tercantum untuk tiap zona." />
      <PartialNotice failed={failed} />
      <form className="k4-panel" noValidate onSubmit={event => { event.preventDefault(); if (zoneError(form.zone)) { setZoneTouched(true); return; } setZoneTouched(false); setSubmitted(form); setSelected(null); setZoneFilter("semua"); }} aria-label="Parameter diagnosis">
        <div className="k4-form">
          <label>Zona (kode administrasi)<input value={form.zone} onChange={e => setForm({ ...form, zone: e.currentTarget.value })} aria-invalid={zoneTouched && zoneError(form.zone) !== null} aria-describedby="zona-bantuan" data-testid="zona" />
            <small id="zona-bantuan" className="k4-hint" role={zoneTouched && zoneError(form.zone) ? "alert" : undefined} data-testid="zona-bantuan">{zoneTouched && zoneError(form.zone) ? zoneError(form.zone) : "Format 33.24.KK (kecamatan) atau 33.24.KK.DDDD (desa), mis. 33.24.01.2001."}</small></label>
          <label>Keluarga layanan<select value={form.family} onChange={e => setForm({ ...form, family: e.currentTarget.value as Family })}>{FAMILIES.map(f => <option key={f} value={f}>{familyLabel(f)}</option>)}</select></label>
          <label>Moda akses<select value={form.access} onChange={e => setForm({ ...form, access: e.currentTarget.value })}>{MODES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
          <label>Mode<select value={form.mode} onChange={e => setForm({ ...form, mode: e.currentTarget.value as "demo" | "keputusan" })}><option value="demo">Demo (ilustratif)</option><option value="keputusan">Keputusan</option></select></label>
          <RolePicker value={form.role} roles={WRITE_ROLES} onChange={role => setForm({ ...form, role })} />
          <button type="submit" className="k4-primary" disabled={diagnosis.state.phase === "loading" || !snapshotId}><Play size={15} aria-hidden="true" /> Jalankan diagnosis</button>
        </div>
      </form>

      {snap.state.phase === "loading" && !demoSnapshot && <section className="k4-panel" data-state="loading"><Loading what="snapshot data fasilitas" /></section>}
      {snap.state.phase === "error" && !demoSnapshot && (
        <div className="k4-panel">
          <ErrorBox error={snap.state.error} onRetry={snap.reload} what="Snapshot data fasilitas" />
          <p className="k4-meta">Tanpa snapshot nyata, diagnosis tidak dijalankan. Sebagai pengganti hanya tersedia contoh demo berlabel ilustratif.</p>
          <button type="button" onClick={() => { setDemoSnapshot(true); setForm({ ...form, mode: "demo" }); setSubmitted({ ...submitted, mode: "demo" }); }}>Pakai snapshot sintetis (demo ilustratif)</button>
        </div>
      )}
      {demoSnapshot && <SyntheticBanner>Snapshot sintetis {DEFAULT_SNAPSHOT} dipakai sebagai contoh demo, bukan data Kendal nyata.</SyntheticBanner>}
      {snapshotId && diagnosis.state.phase === "loading" && <section className="k4-panel" data-state="loading" aria-label="Diagnosis"><Loading what="diagnosis (menunggu proses selesai)" /></section>}
      {snapshotId && diagnosis.state.phase === "error" && <ErrorBox error={diagnosis.state.error} onRetry={diagnosis.reload} what="Diagnosis" roles={WRITE_ROLES} />}
      {snapshotId && diagnosis.state.phase === "ok" && (
        <Result d={diagnosis.state.data} indicator={indicator} setIndicator={setIndicator} zoneFilter={zoneFilter} setZoneFilter={setZoneFilter}
          selected={selected} setSelected={setSelected} facilities={facilities.state.phase === "ok" ? facilities.state.data : null} />
      )}
    </div>
  );
}

function Result({ d, indicator, setIndicator, zoneFilter, setZoneFilter, selected, setSelected, facilities }: {
  d: Diagnosis; indicator: IndicatorId; setIndicator: (id: IndicatorId) => void; zoneFilter: string; setZoneFilter: (z: string) => void;
  selected: string | null; setSelected: (z: string | null) => void; facilities: FacilitiesResponse | null;
}) {
  const rows: Row[] = useMemo(() => d.gaps.map(gap => {
    const entry = d.priority_list.find(p => p.zone_id === gap.zone_id && p.family_id === gap.family_id);
    return { gap, entry, value: valueOf(indicator, gap, entry), key: gap.zone_id + "|" + gap.family_id + "|" + gap.group_id };
  }), [d, indicator]);
  const shown = rows.filter(r => zoneFilter === "semua" || r.gap.zone_id === zoneFilter);
  const zones = [...new Set(d.gaps.map(g => g.zone_id))];
  const unit = unitOf(indicator, d.gaps);
  const meta = INDICATORS.find(i => i.id === indicator)!;
  const scale = bins(rows.map(r => r.value).filter((v): v is number => v !== null));
  const synthetic = d.status === "illustrative" || d.data_quality === "sintetis" || d.mode === "demo";
  const selectedZone = selected ?? shown[0]?.gap.zone_id ?? null;

  const coords = useMemo(() => {
    const map = new Map<string, { lon: number; lat: number }>();
    for (const zone of zones) {
      const pts = (facilities?.items ?? []).filter(f => f.admin_code === zone).flatMap(f => f.entrance_points);
      if (pts.length) map.set(zone, { lon: pts.reduce((s, p) => s + p.lon, 0) / pts.length, lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length });
    }
    return map;
  }, [facilities, d]);

  return (
    <>
      {synthetic && <SyntheticBanner>{d.mode === "demo" ? "Mode demo. " : ""}Nyata: inventaris fasilitas dari snapshot {d.snapshot_id} (belum dicek di lapangan). Ilustratif: parameter, aturan dan hasil diagnosis ini (status {RESULT_LABEL[d.status]}; kualitas data {QUALITY_LABEL[d.data_quality]}). Jangan dipakai sebagai dasar keputusan.</SyntheticBanner>}
      {d.status === "missing_input" && (
        <div className="k4-partial" role="status" data-testid="belum-dihitung">
          <Info size={18} aria-hidden="true" />
          <p><strong>Belum ada aturan teori yang disetujui, hasil belum bisa dihitung.</strong> Tidak ada angka kesenjangan atau prioritas yang ditampilkan karena memang belum dihitung (bukan nol).
            {d.held_indicators.length > 0 && <> Indikator tertahan: {d.held_indicators.map(h => h.indicator_id + " (" + h.reason_codes.map(reasonLabel).join(", ") + ")").join("; ")}.</>}</p>
        </div>
      )}
      <section className="k4-panel" aria-labelledby="peta-h" data-state="ok">
        <div className="k4-panel-head">
          <h2 id="peta-h">Peta dan tabel kesenjangan</h2>
          <span className="k4-meta">Diagnosis {d.diagnosis_id} · aturan {d.rule_version} · kebijakan {d.policy_version}</span>
        </div>
        <fieldset className="k4-ind" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="k4-meta">Indikator peta dan tabel</legend>
          {INDICATORS.map(i => <button key={i.id} type="button" aria-pressed={indicator === i.id} onClick={() => setIndicator(i.id)} title={i.hint}>{i.label}</button>)}
        </fieldset>
        <label style={{ maxWidth: "18rem" }}>Zona
          <select value={zoneFilter} onChange={e => { setZoneFilter(e.currentTarget.value); setSelected(e.currentTarget.value === "semua" ? null : e.currentTarget.value); }}>
            <option value="semua">Semua zona ({zones.length})</option>{zones.map(z => <option key={z} value={z}>{z}</option>)}
          </select>
        </label>
        <p className="k4-meta" data-testid="satuan-aktif">Indikator: <strong>{meta.label}</strong> · satuan: <strong>{unit.text}</strong>{unit.assumed ? " (asumsi tampilan)" : ""}</p>
        <div className="k4-grid2">
          <div className="k4-map-wrap">
            <ZoneMap rows={shown} coords={coords} scale={scale} unit={unit.text} selected={selectedZone} onSelect={setSelected} label={meta.label} />
            <ul className="k4-legend" aria-label={"Legenda " + meta.label + ", satuan " + unit.text} data-testid="legenda">
              {scale.empty ? <li data-testid="legenda-kosong"><strong>Belum tersedia:</strong> tidak ada nilai terhitung untuk indikator ini (bukan nol).</li> : SHADES.map((color, i) => <li key={color}><span className="k4-swatch" style={{ background: color }} aria-hidden="true" />{num(scale.edges[i], 1)}–{num(scale.edges[i + 1], 1)}</li>)}
              <li><span className="k4-swatch k4-hatch" aria-hidden="true" />Belum tersedia (bukan nol)</li>
              <li>Satuan: {unit.text}</li>
            </ul>
            <p className="k4-meta">Peta skematik titik pintu masuk fasilitas per zona (tanpa peta dasar). Tabel di samping memuat semua nilai yang sama.</p>
          </div>
          <Scroller label="Tabel padanan peta (dapat digulir)">
            <table className="k4-table" data-testid="tabel-padanan">
              <caption>Tabel padanan peta · {meta.label} ({unit.text})</caption>
              <thead><tr><th scope="col">Zona</th><th scope="col">Keluarga</th><th scope="col">Kelompok</th><th scope="col" className="k4-num">{meta.label}</th><th scope="col">Status</th><th scope="col">Kualitas data</th></tr></thead>
              <tbody>
                {shown.map(r => (
                  <tr key={r.key} data-selected={selectedZone === r.gap.zone_id}>
                    <th scope="row"><button type="button" aria-pressed={selectedZone === r.gap.zone_id} onClick={() => setSelected(r.gap.zone_id)}>{r.gap.zone_id}</button></th>
                    <td>{familyLabel(r.gap.family_id)}</td><td>{r.gap.group_id}</td>
                    <td className="k4-num" data-testid="nilai-indikator">{r.value === null ? <NotAvailable>{indicator === "score" ? "tidak masuk daftar prioritas" : "nilai belum dihitung"}</NotAvailable> : num(r.value, 1) + " " + (indicator === "gap_pp" ? r.gap.unit : "")}</td>
                    <td><Chip tone={r.gap.status === "computed" ? "ok" : r.gap.status === "illustrative" ? "synthetic" : r.gap.status === "failed" ? "bad" : "na"}>{RESULT_LABEL[r.gap.status]}</Chip></td>
                    <td><Chip tone={dqTone(r.gap.data_quality)}>{QUALITY_LABEL[r.gap.data_quality]}</Chip></td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={6}><NotAvailable>{d.status === "missing_input" ? "kesenjangan belum dihitung (aturan teori belum disetujui)" : "tidak ada kesenjangan untuk zona ini"}</NotAvailable></td></tr>}
              </tbody>
            </table>
          </Scroller>
        </div>
      </section>

      <section className="k4-panel" aria-labelledby="prio-h">
        <h2 id="prio-h">Daftar prioritas, penyebab dan pilihan</h2>
        {d.priority_list.length === 0 ? <><p><NotAvailable>{d.status === "missing_input" ? "daftar prioritas belum dapat disusun karena kesenjangan belum dihitung" : "belum ada zona yang dapat diprioritaskan"}</NotAvailable></p>
          {d.causes.length > 0 && <ul className="k4-list" aria-label="Penyebab per zona">{d.causes.map(c => <li key={c.zone_id + c.family_id}>Zona {c.zone_id} · {familyLabel(c.family_id)}: <Chip tone="na">{CAUSE_LABEL[c.cause_code]}</Chip>{c.missing_fields.length > 0 && <> · data yang belum ada: {c.missing_fields.map(reasonLabel).join(", ")}</>}</li>)}</ul>}</> : (
          <ol className="k4-prio" aria-label="Daftar prioritas">
            {d.priority_list.map(p => <PriorityItem key={p.rank + p.zone_id} p={p} d={d} selected={selectedZone === p.zone_id} />)}
          </ol>
        )}
      </section>

      <section className="k4-panel" aria-labelledby="opsi-h">
        <h2 id="opsi-h">Semua pilihan intervensi</h2>
        {d.options.length === 0 ? <p><NotAvailable>belum ada pilihan intervensi</NotAvailable></p> : (
          <ul className="k4-cards" aria-label="Pilihan intervensi">{d.options.map(o => <li key={o.alt_id} className="k4-card"><OptionView o={o} /></li>)}</ul>
        )}
        {!d.options.some(o => o.kind === "tanpa_proyek") && <p className="k4-meta">Pembanding &ldquo;tanpa proyek&rdquo; belum termuat dalam respons ini; konsekuensi bila ditunda ditampilkan pada tiap prioritas.</p>}
      </section>

      <section className="k4-panel" aria-labelledby="tahan-h">
        <h2 id="tahan-h">Indikator tertahan</h2>
        {d.held_indicators.length === 0 ? <p className="k4-meta">Tidak ada indikator yang tertahan.</p> : (
          <ul className="k4-list">{d.held_indicators.map(h => <li key={h.indicator_id}><code>{h.indicator_id}</code>: <Chip tone="na">Belum tersedia</Chip> alasan: {h.reason_codes.map(reasonLabel).join(", ")}</li>)}</ul>
        )}
        <p className="k4-meta">Bukti: {d.evidence.length ? d.evidence.join(", ") : "belum ada"}</p>
      </section>
    </>
  );
}

function ZoneMap({ rows, coords, scale, unit, selected, onSelect, label }: {
  rows: Row[]; coords: Map<string, { lon: number; lat: number }>; scale: ReturnType<typeof bins>; unit: string; selected: string | null; onSelect: (z: string) => void; label: string;
}) {
  const W = 640, H = 340, pad = 70;
  const placed = rows.filter(r => coords.has(r.gap.zone_id));
  const unplaced = rows.filter(r => !coords.has(r.gap.zone_id));
  const pts = placed.map(r => coords.get(r.gap.zone_id)!);
  const lons = pts.map(p => p.lon), lats = pts.map(p => p.lat);
  const min = (a: number[]) => (a.length ? Math.min(...a) : 0), max = (a: number[]) => (a.length ? Math.max(...a) : 0);
  const span = (a: number[]) => Math.max(max(a) - min(a), 0.02);
  const x = (lon: number) => pad + ((lon - (min(lons) + max(lons)) / 2) / span(lons) + 0.5) * (W - 2 * pad);
  const y = (lat: number) => H - pad - ((lat - (min(lats) + max(lats)) / 2) / span(lats) + 0.5) * (H - 2 * pad);
  return (
    <>
      <svg className="k4-map" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Peta skematik ${label} per zona, satuan ${unit}. Nilai yang sama ada pada tabel padanan.`} data-testid="peta">
        <rect x="0" y="0" width={W} height={H} fill="none" />
        {[0.25, 0.5, 0.75].map(f => <line key={f} x1={W * f} x2={W * f} y1={0} y2={H} stroke="#cfdcd9" />)}
        {[0.33, 0.66].map(f => <line key={f} y1={H * f} y2={H * f} x1={0} x2={W} stroke="#cfdcd9" />)}
        {placed.length > 0 && <text className="k4-axis" x={8} y={H - 8}>{min(lats).toFixed(3)}°, {min(lons).toFixed(3)}° (skematik, tanpa peta dasar)</text>}
        {placed.map(r => {
          const c = coords.get(r.gap.zone_id)!;
          const cls = r.value === null ? -1 : scale.index(r.value);
          const text = r.value === null ? "belum tersedia" : num(r.value, 1) + " " + unit;
          const active = selected === r.gap.zone_id;
          return (
            <g key={r.key} transform={`translate(${x(c.lon)},${y(c.lat)})`}>
              <g role="button" tabIndex={0} aria-pressed={active} aria-label={`Zona ${r.gap.zone_id}, ${label}: ${text}`} data-testid="titik-zona"
                onClick={() => onSelect(r.gap.zone_id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(r.gap.zone_id); } }}>
                <circle className="k4-ring" r={26} fill={cls < 0 ? "url(#hatch)" : SHADES[cls]} stroke={active ? "#b45309" : "#13222a"} strokeWidth={active ? 4 : 2} />
              </g>
              {/* Teks pada peta hanya penanda visual; nama aksesibel ada pada tombol di atas, nilai lengkap di tabel padanan. */}
              <text aria-hidden="true" pointerEvents="none" x={0} y={5} textAnchor="middle" style={{ fill: cls < 0 ? "#13222a" : SHADE_TEXT[cls] }}>{r.value === null ? "n/a" : num(r.value, 0)}</text>
              <text aria-hidden="true" pointerEvents="none" x={0} y={46} textAnchor="middle">{r.gap.zone_id}</text>
            </g>
          );
        })}
        <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fff" /><rect width="2" height="6" fill="#5d6d75" /></pattern></defs>
        {placed.length === 0 && <text x={W / 2} y={H / 2} textAnchor="middle">Belum ada koordinat zona untuk digambar</text>}
      </svg>
      {unplaced.length > 0 && <p className="k4-meta" data-testid="tanpa-koordinat">Zona tanpa koordinat di peta (tetap ada di tabel): {unplaced.map(r => r.gap.zone_id).join(", ")}.</p>}
    </>
  );
}

function PriorityItem({ p, d, selected }: { p: PriorityEntry; d: Diagnosis; selected: boolean }) {
  const cause: Cause | undefined = d.causes.find(c => c.zone_id === p.zone_id && c.family_id === p.family_id);
  const options = p.options.map(id => d.options.find(o => o.alt_id === id)).filter((o): o is Alternative => Boolean(o));
  const missingOptions = p.options.filter(id => !d.options.some(o => o.alt_id === id));
  const c = p.consequence_if_delayed;
  return (
    <li data-selected={selected} data-testid="prioritas">
      <div className="k4-row"><span className="k4-rank" aria-label={"Peringkat " + p.rank}>{p.rank}</span><h3>{familyLabel(p.family_id)} · zona {p.zone_id}</h3><Chip tone={dqTone(p.data_quality)}>{QUALITY_LABEL[p.data_quality]}</Chip></div>
      <dl className="k4-dl">
        <dt>Kesenjangan</dt><dd>{p.gap_pp === null ? <NotAvailable>belum dihitung</NotAvailable> : num(p.gap_pp, 1) + " poin persen"} · bobot {num(p.weight, 1)} · skor {p.score === null ? "belum tersedia" : num(p.score, 1)}</dd>
        <dt>Penduduk sasaran</dt><dd>{p.target_population === null ? <NotAvailable>belum tersedia</NotAvailable> : num(p.target_population, 0)}</dd>
        <dt>Penyebab</dt>
        <dd><Chip tone={p.cause_code === "penyebab_belum_dapat_ditentukan" ? "na" : "info"}>{CAUSE_LABEL[p.cause_code]}</Chip>
          {cause && cause.missing_fields.length > 0 && <span> · data yang belum ada: {cause.missing_fields.join(", ")}</span>}
          {cause && <span> · pembanding: {cause.comparator ?? "belum tersedia"} · terukur: {cause.measured ? Object.entries(cause.measured).map(([k, v]) => k + " " + num(v, 1)).join(", ") : "belum tersedia"}</span>}
        </dd>
        <dt>Bila ditunda {c.horizon_years} tahun</dt>
        <dd data-testid="konsekuensi">{c.value === null ? <NotAvailable reasons={c.reason_codes}>{c.reason_codes.length ? c.reason_codes.map(reasonLabel).join(", ") : RESULT_LABEL[c.status]}</NotAvailable> : <>{c.value > 0 ? "+" : ""}{num(c.value, 1)} {c.unit}</>}</dd>
        <dt>Kelompok rentan</dt><dd>{p.vulnerable_groups.length ? p.vulnerable_groups.join(", ") : "Belum ada kelompok rentan tercatat"}</dd>
      </dl>
      <h4 style={{ margin: ".2rem 0 0" }}>Pilihan intervensi</h4>
      <ul className="k4-cards" aria-label={"Pilihan untuk peringkat " + p.rank}>
        {options.map(o => <li key={o.alt_id} className="k4-card"><OptionView o={o} /></li>)}
        {missingOptions.map(id => <li key={id} className="k4-card"><NotAvailable>pilihan {id} tidak ada dalam respons</NotAvailable></li>)}
      </ul>
    </li>
  );
}

function OptionView({ o }: { o: Alternative }) {
  return (
    <>
      <h3>{KIND_LABEL[o.kind]}</h3>
      {o.kind === "tanpa_proyek" && <p className="k4-meta" data-testid="catatan-baseline">Bernilai nol karena tanpa proyek (baseline), bukan data kosong.</p>}
      <p className="k4-meta">{o.alt_id}{o.site_candidate_id ? " · tapak " + o.site_candidate_id : ""}</p>
      <p><Chip tone={o.relocation === "tanpa" ? "ok" : "warn"}>{o.relocation === "tanpa" ? "Tanpa relokasi" : "Berpotensi relokasi"}</Chip></p>
      <dl className="k4-dl">
        {Object.entries(o.costs).map(([k, v]) => <Fragment key={"c" + k}><dt>{indicatorLabel(k)}</dt><dd>{rupiah(v) ?? <NotAvailable>belum tersedia</NotAvailable>}</dd></Fragment>)}
        {Object.entries(o.benefits).map(([k, v]) => <Fragment key={"b" + k}><dt>{indicatorLabel(k)}</dt><dd>{v === null ? <NotAvailable>belum tersedia</NotAvailable> : num(v, 1)}</dd></Fragment>)}
        {o.affected && <><dt>Terdampak</dt><dd>{affectedText(o.affected)}</dd></>}
      </dl>
      {o.excluded_reasons.length > 0 && <p className="k4-meta">Dikeluarkan karena: {o.excluded_reasons.map(reasonLabel).join(", ")}</p>}
    </>
  );
}
