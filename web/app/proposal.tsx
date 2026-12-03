"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Copy, FilePlus2, GitCompareArrows, PencilLine, Save } from "lucide-react";
import { ApiError, amount, api, assumptionNames, display, errorText, geoLabel, object, phaseLabel, phaseNames, phases, priceLabel, scenarioLabel, scenarioPrice, versionPath,
  type Assumption, type Project, type Scenario } from "./model";

type Errors = Record<string, string>;
type Draft = { mode: "new" | "copy" | "version"; source: Scenario; scenario: Scenario };
const steps = ["Identitas", "Tahap & aset", "Asumsi & dana"];
const identityNames: Record<string, string> = {
  label: "Nama usulan", scenario_id: "ID skenario", project_version: "Versi proyek", baseline_ref: "Versi tanpa proyek",
  snapshot_id: "Snapshot", start_year: "Awal horizon", end_year: "Akhir horizon", real_base_year: "Tahun harga dasar",
  seed: "Seed", option_depth_lws_m: "Kedalaman Tahap 2", phase_schedule: "Tahap aktif",
};
const niceName = (a: Assumption) => assumptionNames[a.variable_id] ?? a.variable_id;
const numText = (x: unknown) => {
  const value = display(x);
  return typeof x === "number" || (typeof x === "string" && /^-?\d+\.\d+$/.test(x)) ? value.replace(".", ",") : value;
};
const fid = (path: string) => "field-" + path;
const stepFor = (key: string) => /^(assumptions|shocks)/.test(key) ? 2 : /^(phase_schedule|option_depth_lws_m)/.test(key) ? 1 : 0;
function fieldName(key: string, scenario: Scenario) {
  if (key in identityNames) return identityNames[key];
  const parts = key.split(".");
  if (parts[0] === "phase_schedule" && parts[1] !== undefined) return `${parts[2] === "construction_start_year" ? "Konstruksi" : "Operasi"} Tahap ${Number(parts[1]) + 1}`;
  if (parts[0] === "shocks") return "Guncangan · " + (assumptionNames[parts[1]] ?? parts[1]);
  const a = parts[0] === "assumptions" ? scenario.assumptions[Number(parts[1])] : null;
  return a ? niceName(a) : key;
}

function validate(s: Scenario, mode: Draft["mode"], scenarios: Scenario[]): Errors {
  const fields: Errors = {};
  if (!s.label.trim()) fields.label = "Isi nama usulan.";
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:/@-]*$/.test(s.scenario_id) || s.scenario_id.length > 178) fields.scenario_id = "Mulai dengan huruf atau angka. Gunakan karakter yang didukung kontrak dan sisakan ruang untuk nomor versi.";
  else if (mode !== "version" && scenarios.some(row => row.scenario_id === s.scenario_id)) fields.scenario_id = "ID ini sudah dipakai. Pilih ID baru untuk membuat usulan atau klon.";
  for (const key of ["start_year", "end_year", "real_base_year"] as const) {
    if (!Number.isInteger(s[key]) || s[key] < 1900 || s[key] > 2150) fields[key] = "Isi tahun antara 1900 dan 2150.";
  }
  if (!fields.end_year && (s.end_year <= s.start_year || s.end_year - s.start_year > 75)) fields.end_year = "Horizon harus 1–75 tahun sesudah tahun awal.";
  if (!fields.real_base_year && s.real_base_year > s.start_year) fields.real_base_year = "Tahun harga dasar harus sama dengan atau sebelum tahun awal.";
  if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > 2147483647) fields.seed = "Isi seed bilangan bulat antara 0 dan 2147483647.";
  if (s.phase_schedule.length && !s.baseline_ref) fields.baseline_ref = "Pilih versi tanpa proyek.";
  if (s.phase_schedule.length >= 2 && ![-12, -14].includes(s.option_depth_lws_m ?? 0)) fields.option_depth_lws_m = "Pilih −12 atau −14 m LWS.";
  let previous = s.start_year;
  s.phase_schedule.forEach((row, i) => {
    if (!Number.isInteger(row.construction_start_year) || row.construction_start_year < previous) {
      fields[`phase_schedule.${i}.construction_start_year`] = "Konstruksi dimulai setelah tahap sebelumnya beroperasi dan di dalam horizon.";
    }
    if (!Number.isInteger(row.operation_year) || row.operation_year <= row.construction_start_year || row.operation_year > s.end_year) {
      fields[`phase_schedule.${i}.operation_year`] = "Operasi harus sesudah awal konstruksi dan di dalam horizon.";
    }
    previous = row.operation_year;
  });
  s.assumptions.forEach((a, i) => {
    for (const key of ["value", "lower", "upper"] as const) {
      const raw = a[key];
      if (raw !== null && !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(String(raw))) fields[`assumptions.${i}.${key}`] = "Isi bilangan desimal atau biarkan kosong.";
    }
    if (a.unit.startsWith("IDR") && a.price_basis !== "IDR real " + s.real_base_year) {
      fields[`assumptions.${i}.price_basis`] = "Basis harga harus sesuai tahun dasar. Rekonsiliasi nilai dan rentang sebelum mengubah basis.";
    }
    if ((a.lower !== null && a.upper !== null && Number(a.lower) > Number(a.upper)) ||
      (a.value !== null && ((a.lower !== null && Number(a.value) < Number(a.lower)) || (a.upper !== null && Number(a.value) > Number(a.upper))))) {
      fields[`assumptions.${i}.value`] ??= "Nilai harus berada di antara batas bawah dan atas.";
    }
    for (const key of ["range_position", "rationale"] as const) {
      if (!a[key].trim()) fields[`assumptions.${i}.${key}`] = "Isi asal perubahan asumsi.";
    }
  });
  for (const [key, value] of Object.entries(s.shocks)) {
    if (!Number.isFinite(value)) fields["shocks." + key] = "Isi nilai guncangan dengan angka.";
  }
  return fields;
}

function diff(before: Scenario, after: Scenario) {
  const rows: { key: string; label: string; before: unknown; after: unknown }[] = [];
  function add(key: string, label: string, oldValue: unknown, newValue: unknown) {
    if (numText(oldValue) !== numText(newValue)) rows.push({ key, label, before: oldValue, after: newValue });
  }
  for (const [key, name] of Object.entries(identityNames)) {
    if (key === "phase_schedule") continue;
    add(key, name, before[key as keyof Scenario], after[key as keyof Scenario]);
  }
  phases.forEach((_, i) => {
    for (const key of ["construction_start_year", "operation_year"] as const) {
      const path = `phase_schedule.${i}.${key}`;
      add(path, fieldName(path, after), before.phase_schedule[i]?.[key], after.phase_schedule[i]?.[key]);
    }
  });
  const prior = new Map(before.assumptions.map(row => [row.assumption_id, row]));
  const current = new Map(after.assumptions.map(row => [row.assumption_id, row]));
  for (const key of new Set([...prior.keys(), ...current.keys()])) {
    const a = current.get(key) ?? prior.get(key)!;
    const fields = { value: "", lower: " · batas bawah", upper: " · batas atas", rationale: " · alasan",
      range_position: " · posisi rentang", source_ids: " · sumber", price_basis: " · basis harga",
      verification_status: " · verifikasi", valid_period: " · periode" } as const;
    for (const [field, suffix] of Object.entries(fields)) {
      add(key + "." + field, niceName(a) + suffix, prior.get(key)?.[field as keyof Assumption], current.get(key)?.[field as keyof Assumption]);
    }
  }
  for (const key of new Set([...Object.keys(before.shocks), ...Object.keys(after.shocks)])) {
    add("shocks." + key, "Guncangan · " + key, before.shocks[key], after.shocks[key]);
  }
  return rows;
}

export function Proposal({ projects, scenarios, onSave }: {
  projects: Project[]; scenarios: Scenario[]; onSave: (row: Scenario) => void;
}) {
  const [ref, select] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [origin, setOrigin] = useState<Scenario | null>(null);
  const [originError, setOriginError] = useState("");
  const row = scenarios.find(s => s.scenario_version_id === ref) ??
    scenarios.find(s => s.scenario_version_id === "program-12@1") ?? scenarios[0];
  const project = projects.find(p => p.project_version === (draft?.scenario ?? row)?.project_version);
  const priorClone = scenarios.filter(version => version.scenario_id === row?.scenario_id &&
    version.scenario_version < row.scenario_version && version.cloned_from)
    .sort((a, b) => b.scenario_version - a.scenario_version)[0];
  const cloneRef = row?.cloned_from ?? priorClone?.cloned_from;
  const knownOrigin = cloneRef ? scenarios.find(s => s.scenario_version_id === cloneRef) : null;
  const original = knownOrigin ?? (origin?.scenario_version_id === cloneRef ? origin : null);

  useEffect(() => {
    if (!cloneRef || knownOrigin) return;
    const request = new AbortController();
    api<Scenario>(versionPath(cloneRef), undefined, request.signal).then(setOrigin).catch(error => {
      if (!request.signal.aborted) setOriginError(errorText(error));
    });
    return () => request.abort();
  }, [cloneRef, knownOrigin]);

  useEffect(() => {
    if (!focusKey) return;
    const target = document.getElementById(fid(focusKey)) ?? document.getElementById("form-errors");
    const details = target?.closest("details");
    if (details) details.open = true;
    target?.focus();
    setFocusKey(null);
  }, [focusKey, step]);

  function begin(mode: Draft["mode"]) {
    if (!row) return;
    const scenario = structuredClone(row);
    delete scenario.cloned_from;
    if (mode !== "version") {
      scenario.scenario_id = "";
      scenario.label = mode === "copy" ? row.label + " (klon)" : "";
    }
    setDraft({ scenario, mode, source: row });
    setMessage(""); setErrors({}); setStep(0); setFocusKey("label");
  }

  function update<K extends keyof Scenario>(key: K, value: Scenario[K], path: string = key) {
    if (!draft) return;
    setDraft({ ...draft, scenario: { ...draft.scenario, [key]: value } });
    setErrors(previous => Object.fromEntries(Object.entries(previous).filter(([name]) => name !== path)));
  }

  function goTo(index: number) {
    setStep(index);
    setFocusKey(["label", "phase_schedule", "assumptions.0.value"][index]);
  }

  function showErrors(nextErrors: Errors, summary: string) {
    const [field] = Object.keys(nextErrors);
    setErrors(nextErrors); setMessage(summary);
    if (field) { setStep(stepFor(field)); setFocusKey(field); }
    else setFocusKey("$");
  }

  async function save() {
    if (!draft || saving) return;
    const scenario = { ...draft.scenario, label: draft.scenario.label.trim(), scenario_id: draft.scenario.scenario_id.trim() };
    const validation = validate(scenario, draft.mode, scenarios);
    if (Object.keys(validation).length) { showErrors(validation, "Periksa isian yang ditandai."); return; }
    scenario.scenario_version = draft.mode === "version" ? draft.source.scenario_version : 1;
    scenario.scenario_version_id = scenario.scenario_id + "@" + scenario.scenario_version;
    setSaving(true); setMessage(""); setErrors({});
    try {
      const saved = await api<Scenario>("scenarios", { scenario, ...(draft.mode === "copy" ? { clone_from: draft.source.scenario_version_id } : {}) });
      onSave(saved); select(saved.scenario_version_id); setDraft(null);
      setMessage("Tersimpan sebagai " + saved.scenario_version_id + ".");
      setFocusKey("versions");
    } catch (error) {
      showErrors(error instanceof ApiError ? error.details.fields : {}, errorText(error));
    } finally { setSaving(false); }
  }

  const s = draft?.scenario;
  function field(path: string, label: string, render: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode, help?: string) {
    const message = errors[path];
    const id = fid(path);
    return <div className="field" key={path}><label htmlFor={id}>{label}</label>{render({
      id, "aria-invalid": message ? true : undefined, "aria-describedby": message || help ? id + "-help" : undefined,
    })}{(message || help) && <span id={id + "-help"} className={message ? "invalid-text" : "muted"}>{message || help}</span>}</div>;
  }

  if (!row) return <div className="empty">Versi proyek belum tersedia dari layanan.</div>;
  return <>
    <section className="panel section-pad" aria-labelledby="version-title">
      <div className="section-heading"><div><h2 id="version-title">Pustaka versi</h2><p className="muted">Pilih versi untuk melihat rincian, menyunting sebagai versi berikutnya, atau membuat klon.</p></div><span className="pill">{scenarios.length} versi</span></div>
      <div className="proposal-toolbar">
        {field("versions", "Versi tersimpan", props => <select {...props} value={row.scenario_version_id} disabled={!!draft} onChange={event => { select(event.target.value); setOriginError(""); setMessage(""); }}>
          {scenarios.map(item => <option value={item.scenario_version_id} key={item.scenario_version_id}>{item.label} · {item.scenario_version_id}</option>)}
        </select>)}
        <div className="button-row">
          <button className="btn" disabled={!!draft} onClick={() => begin("version")}><PencilLine size={16}/> Versi baru</button>
          <button className="btn" disabled={!!draft} onClick={() => begin("copy")}><Copy size={16}/> Klon versi</button>
          <button className="btn primary" disabled={!!draft} onClick={() => begin("new")}><FilePlus2 size={16}/> Buat usulan</button>
        </div>
      </div>
      {!s && message && <p className="notice success" role="status">{message}</p>}
    </section>

    {s && draft ? <section className="panel section-pad proposal-editor">
      <div className="section-heading"><div><h2>{draft.mode === "copy" ? "Klon usulan" : draft.mode === "version" ? "Versi berikutnya" : "Usulan baru"}</h2>
        <p className="muted">Bermula dari {draft.source.scenario_version_id}.</p></div></div>
      <ol className="steps" aria-label="Langkah usulan">{steps.map((label, index) =>
        <li key={label}><button className="btn" aria-current={step === index ? "step" : undefined} onClick={() => goTo(index)}>{index + 1}. {label}</button></li>)}</ol>
      <form noValidate onSubmit={event => { event.preventDefault(); if (step === 2) void save(); else goTo(step + 1); }}>
        {message && <div className="notice danger" role="alert" tabIndex={-1} id="form-errors">
          {message}
          {Object.entries(errors).length > 0 && <ul className="error-list">{Object.entries(errors).map(([key, error]) =>
            <li key={key}><button type="button" className="text-link" onClick={() => { setStep(stepFor(key)); setFocusKey(key); }}>{fieldName(key, s)}</button> · {error}</li>)}</ul>}
        </div>}
        <fieldset disabled={saving} className="bare">
          <legend className="sr-only">{steps[step]}</legend>
          {step === 0 && <div className="form-grid">
            {field("label", "Nama usulan", props => <input {...props} value={s.label} required maxLength={100} onChange={e => update("label", e.target.value)}/>)}
            {field("scenario_id", "ID skenario", props => <input {...props} value={s.scenario_id} readOnly={draft.mode === "version"} required maxLength={178} onChange={e => update("scenario_id", e.target.value)}/>)}
            {field("baseline_ref", "Versi tanpa proyek", props => <select {...props} value={s.baseline_ref ?? ""} onChange={e => update("baseline_ref", e.target.value || null)}>
              <option value="">Tanpa referensi</option>{scenarios.filter(candidate => candidate.phase_schedule.length === 0 && !candidate.baseline_ref && candidate.scenario_id !== s.scenario_id)
                .map(candidate => <option key={candidate.scenario_version_id} value={candidate.scenario_version_id}>{candidate.label} · {candidate.scenario_version_id}</option>)}
            </select>)}
            {(["start_year", "end_year", "real_base_year", "seed"] as const).map(key => field(key, identityNames[key], props =>
              <input {...props} type="number" value={Number.isFinite(s[key]) ? s[key] : ""} required onChange={e => update(key, e.target.valueAsNumber)}/>))}
            <dl className="metadata"><div><dt>Wilayah proyek</dt><dd>{project?.location_ids.map(geoLabel).join(", ") || "—"}</dd></div><div><dt>Snapshot</dt><dd>{s.snapshot_id}</dd></div><div><dt>Versi proyek</dt><dd>{s.project_version}</dd></div><div><dt>Mode harga</dt><dd>{scenarioPrice(s)}</dd></div></dl>
          </div>}
          {step === 1 && <>
            <div className="form-grid">
              {field("phase_schedule", "Tahap aktif", props => <select {...props} value={s.phase_schedule.length} onChange={e => {
                const count = Number(e.target.value);
                const schedule = phases.slice(0, count).map((phase, index) => s.phase_schedule[index] ?? project?.demo_scenarios?.find(candidate => candidate.phase_schedule[index])?.phase_schedule[index] ??
                  { phase_id: phase, construction_start_year: s.start_year + index * 3, operation_year: s.start_year + index * 3 + 2 });
                if (!draft) return;
                setDraft({ ...draft, scenario: { ...s, phase_schedule: schedule, option_depth_lws_m: count >= 2 ? s.option_depth_lws_m ?? -12 : null } });
                setErrors({});
              }}><option value={0}>Tanpa proyek</option><option value={1}>Aktivasi · −7 m LWS</option><option value={2}>Tahap 1–2</option><option value={3}>Program 1–3</option></select>)}
              {s.phase_schedule.length >= 2 && field("option_depth_lws_m", "Kedalaman Tahap 2", props =>
                <select {...props} value={s.option_depth_lws_m ?? ""} onChange={e => update("option_depth_lws_m", e.target.value ? +e.target.value : null)}>
                  <option value="">Pilih kedalaman</option><option value="-12">−12 m LWS</option><option value="-14">−14 m LWS</option>
                </select>)}
            </div>
            <div className="phase-grid">{s.phase_schedule.map((phase, i) => <fieldset key={phase.phase_id} className="mini-panel">
              <legend>{phaseLabel(phase.phase_id)} · {phaseNames[phase.phase_id]}</legend>
              {(["construction_start_year", "operation_year"] as const).map(key => {
                const path = `phase_schedule.${i}.${key}`;
                return field(path, fieldName(path, s), props => <input type="number" required {...props} value={Number.isFinite(phase[key]) ? phase[key] : ""}
                  onChange={e => update("phase_schedule", s.phase_schedule.map((item, idx) => idx === i ? { ...item, [key]: e.target.valueAsNumber } : item), path)}/>);
              })}
            </fieldset>)}</div>
            {project && <Assets project={project} scenario={s}/>}
          </>}
          {step === 2 && <>
            {Object.keys(s.shocks).length > 0 && <div className="mini-panel stack-sm shock-panel">
              <h3>Guncangan skenario</h3><p className="muted">Guncangan yang tersimpan dapat menggantikan nilai asumsi dengan nama variabel yang sama.</p>
              {Object.entries(s.shocks).map(([key, value]) => <div key={key} className="shock-row">
                {field("shocks." + key, fieldName("shocks." + key, s), props =>
                  <input {...props} type="number" step="any" value={Number.isFinite(value) ? value : ""}
                    onChange={e => update("shocks", { ...s.shocks, [key]: e.target.valueAsNumber }, "shocks." + key)}/>)}
                <button type="button" className="btn" onClick={() => update("shocks", Object.fromEntries(Object.entries(s.shocks).filter(([name]) => name !== key)), "shocks." + key)}>Hapus guncangan</button>
              </div>)}
            </div>}
            <div className="assumption-grid">
            {!s.assumptions.length && <p className="muted">Template ini belum menyediakan asumsi.</p>}
            {s.assumptions.map((a, index) => {
              const edit = (key: keyof Assumption, value: string | null) =>
                update("assumptions", s.assumptions.map((item, i) => i === index ? { ...item, [key]: value, verification_status: item.verification_status === "synthetic" ? "synthetic" : "needs_review" } : item), `assumptions.${index}.${key}`);
              const numeric = (key: "value" | "lower" | "upper", label: string, help?: string) => field(`assumptions.${index}.${key}`, label, props =>
                <input {...props} inputMode="decimal" maxLength={80} value={a[key] ?? ""} onChange={e => edit(key, e.target.value.replace(",", ".") || null)}/>, help);
              return <div className="mini-panel" key={a.assumption_id}>
                {numeric("value", niceName(a), `${a.unit} · rentang ${numText(a.lower)} hingga ${numText(a.upper)}`)}
                <details><summary>Rentang & sumber</summary><div className="detail-body stack-sm">
                  <div className="form-grid">{numeric("lower", "Batas bawah")}{numeric("upper", "Batas atas")}</div>
                  {a.unit.startsWith("IDR") && field(`assumptions.${index}.price_basis`, "Basis harga asumsi", props =>
                    <input {...props} maxLength={2000} value={a.price_basis ?? ""} onChange={e => edit("price_basis", e.target.value)}/>,
                    `Basis kontrak yang diperlukan: IDR real ${s.real_base_year}`)}
                  {(["range_position", "rationale"] as const).map(key => field(`assumptions.${index}.${key}`, key === "rationale" ? "Alasan" : "Posisi dalam rentang", props =>
                    <input {...props} maxLength={2000} value={a[key]} onChange={e => edit(key, e.target.value)}/>))}
                  <p className="muted">{a.source_ids.join(", ") || "Sumber belum tercatat"} · {priceLabel(a.price_basis)} · {a.valid_period}</p>
                </div></details>
              </div>;
            })}
          </div></>}
        </fieldset>
        <div className="form-actions">
          <button type="button" className="btn" disabled={saving} onClick={() => { setDraft(null); setMessage(""); setErrors({}); setFocusKey("versions"); }}>Batal</button>
          {step > 0 && <button type="button" disabled={saving} className="btn" onClick={() => goTo(step - 1)}>Kembali</button>}
          <button type="submit" className="btn primary" disabled={saving}>{step === 2 ? <><Save size={16}/> {saving ? "Menyimpan…" : "Simpan versi"}</> : <>Lanjut <ArrowRight size={16}/></>}</button>
        </div>
      </form>
      {draft.mode === "copy" && <Diff before={draft.source} after={s}/>}
    </section> : <section className="panel section-pad">
      <div className="section-heading"><div><h2>{row.label}</h2><p className="muted">{row.scenario_version_id} · Versi {row.scenario_version}</p></div><span className="pill">{row.phase_schedule.length} tahap</span></div>
      <dl className="metadata horizontal">
        <div><dt>Wilayah</dt><dd>{project?.location_ids.map(geoLabel).join(", ") || "—"}</dd></div><div><dt>Harga dasar</dt><dd>{scenarioPrice(row)}</dd></div>
        <div><dt>Horizon</dt><dd>{row.start_year}–{row.end_year}</dd></div>
        <div><dt>Pembanding</dt><dd>{row.baseline_ref ? scenarioLabel(scenarios, row.baseline_ref) : "Tanpa referensi"}</dd></div>
      </dl>
      {cloneRef && (original ? <Diff before={original} after={row}/> : <p className="notice">{originError || "Memuat versi asal " + cloneRef + "…"}</p>)}
      <div className="scroll-table"><table aria-label="Jadwal usulan"><thead><tr><th>Tahap</th><th>Konstruksi</th><th>Operasi rencana</th><th>Kedalaman</th></tr></thead><tbody>
        {row.phase_schedule.map(phase => <tr key={phase.phase_id}><th>{phaseLabel(phase.phase_id)} · {phaseNames[phase.phase_id]}</th><td>{phase.construction_start_year}</td><td>{phase.operation_year}</td>
          <td>{phase.phase_id === "PH1" ? "−7 m LWS" : phase.phase_id === "PH2" ? (row.option_depth_lws_m ?? "—") + " m LWS" : "—"}</td></tr>)}
        {!row.phase_schedule.length && <tr><td colSpan={4}>Tidak ada tahap konstruksi.</td></tr>}
      </tbody></table></div>
      {project && <Assets project={project} scenario={row}/>}
      {Object.keys(row.shocks).length > 0 && <details className="asset-list"><summary>Guncangan skenario</summary><div className="detail-body">
        <p className="muted">Guncangan dapat menggantikan nilai asumsi dengan nama variabel yang sama.</p>
        <dl className="metadata compact">{Object.entries(row.shocks).map(([key, value]) => <div key={key}><dt>{assumptionNames[key] ?? key}</dt><dd>{numText(value)}</dd></div>)}</dl>
      </div></details>}
      <h3 className="subhead">Asumsi tersimpan</h3>
      <div className="scroll-table"><table aria-label="Asumsi tersimpan"><thead><tr><th>Asumsi</th><th>Nilai</th><th>Rentang & alasan</th></tr></thead><tbody>
        {row.assumptions.map(a => <tr key={a.assumption_id}><th>{niceName(a)}</th><td>{numText(a.value)} {a.unit}</td><td>{numText(a.lower)}–{numText(a.upper)} · {a.range_position}<small>{a.rationale}</small></td></tr>)}
        {!row.assumptions.length && <tr><td colSpan={3}>Asumsi belum tersedia.</td></tr>}
      </tbody></table></div>
    </section>}
  </>;
}

function Diff({ before, after }: { before: Scenario; after: Scenario }) {
  const rows = diff(before, after);
  return <div className="diff"><h3><GitCompareArrows size={18}/> Perubahan dari versi asal</h3><p className="muted">Asal {before.scenario_version_id}</p>
    <div className="scroll-table"><table aria-label="Perubahan dari versi asal"><thead><tr><th>Bidang</th><th>Asal</th><th>Usulan</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.key}><th>{row.label}</th><td>{numText(row.before)}</td><td>{numText(row.after)}</td></tr>)}
      {!rows.length && <tr><td colSpan={3}>Semua isian masih sama.</td></tr>}
    </tbody></table></div></div>;
}

function Assets({ project, scenario }: { project: Project; scenario: Scenario }) {
  const phases = new Set(scenario.phase_schedule.map(row => row.phase_id));
  const raw = project.annual_cashflow_inputs.assets;
  const assets = Array.isArray(raw) ? raw.map(object).filter(row => phases.has(String(row.phase_id)) &&
    (row.depth_path == null || row.depth_path === scenario.option_depth_lws_m)) : [];
  return <details className="asset-list"><summary>Aset, biaya dasar & potongan kargo</summary><div className="detail-body">
    {assets.length ? <div className="scroll-table"><table aria-label="Aset aktif"><thead><tr><th>ID aset</th><th>Tahap</th><th>Belanja modal sumber (IDR)</th></tr></thead>
      <tbody>{assets.map(row => <tr key={String(row.asset_id)}><th>{display(row.asset_id)}</th><td>{phaseLabel(String(row.phase_id))}</td><td>{amount(row.capex_idr as string | number | null)}</td></tr>)}</tbody></table></div>
      : <p className="muted">Rincian biaya aset aktif belum tersedia untuk versi ini.</p>}
    <p><strong>Potongan kargo proyek</strong> {project.cargo_slice_ids.join(", ") || "—"}</p>
    {project.permit_constraints.length > 0 && <p><strong>Kendala proyek</strong> {project.permit_constraints.join(" · ")}</p>}
  </div></details>;
}
