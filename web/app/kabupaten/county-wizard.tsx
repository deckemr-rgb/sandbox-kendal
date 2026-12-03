
"use client";

import { MapPin } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { CountyError, errorText, inputGroups, kinds, type Inputs, type Kind, type Metadata, type Scenario, type ScenarioDraft } from "./county-contract";
import { sectors, type Geography } from "./projection";
import { statusText } from "./county-values";

const steps = ["Usulan dan tapak", "Jadwal dan kas", "Dampak dan sumber"];
const schedule = [
  ["start_year", "Awal investasi", 1900, 2150], ["operation_year", "Awal operasi", 1900, 2150],
  ["end_year", "Akhir kalender", 1900, 2150], ["life_years", "Umur operasi · tahun", 1, 50],
] as const;
const fieldStep: Record<string, number> = {
  label: 0, sector: 0, village_id: 0, baseline_ref: 0, start_year: 1, operation_year: 1, end_year: 1, life_years: 1,
  real_base_year: 1, currency: 1, price_mode: 1, source_ids: 2, input_evidence: 2,
  ...Object.fromEntries(Object.keys(inputGroups.finance).map(key => ["inputs." + key, 1])),
  ...Object.fromEntries(Object.keys(inputGroups.drivers).map(key => ["inputs." + key, 2])),
};
const fieldId = (name: string) => "county-field-" + name;
const blankInputs = Object.fromEntries([
  ...Object.keys(inputGroups.finance), ...Object.keys(inputGroups.drivers),
].map(key => [key, null])) as Inputs;

export function newDraft(): ScenarioDraft {
  const project_id = "proyek-" + crypto.randomUUID();
  return {
    project_id, scenario_id: project_id + "-baseline", kind: "baseline", label: "", sector: "agro", village_id: "", baseline_ref: null,
    start_year: 2027, operation_year: 2029, end_year: 2060, life_years: 25, real_base_year: 2026, currency: "IDR",
    price_mode: "real", inputs: { ...blankInputs }, source_ids: [],
  };
}

export function editDraft({ version: _version, scenario_ref: _ref, clone_from: _clone, ...draft }: Scenario): ScenarioDraft {
  return draft;
}

export function cloneDraft(scenario: Scenario, kind: Kind): ScenarioDraft {
  const creatingAlternative = scenario.kind === "baseline" && kind !== "baseline";
  const inputs = { ...scenario.inputs };
  if (creatingAlternative && (inputs.public_alternative_va_idr ?? 0) > 0
      && inputs.public_alternative_start_year == null && inputs.public_alternative_end_year == null) {
    inputs.public_alternative_start_year = scenario.operation_year;
    inputs.public_alternative_end_year = Math.min(scenario.end_year, scenario.operation_year + scenario.life_years - 1);
  }
  return {
    ...editDraft(scenario), scenario_id: kind + "-" + crypto.randomUUID(), kind, clone_from: scenario.scenario_ref,
    baseline_ref: creatingAlternative ? scenario.scenario_ref : scenario.baseline_ref,
    label: scenario.label.replace(/ · (Tanpa proyek|Kasus rencana|Uji tekanan)$/, "").slice(0, 99) + " · " + kinds[kind],
    inputs,
  };
}

type Props = {
  initial: ScenarioDraft;
  mode: "new" | "edit" | "clone";
  geo?: Geography;
  metadata?: Metadata;
  baselines: Scenario[];
  onSave: (draft: ScenarioDraft) => Promise<void>;
  onClose: () => void;
};

export function CountyWizard({ initial, mode, geo, metadata, baselines, onSave, onClose }: Props) {
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState(0);
  const [district, setDistrict] = useState(geo?.desa.find(row => row.id === initial.village_id)?.districtId ?? "");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [focus, setFocus] = useState({ id: "county-step" });

  useEffect(() => {
    document.getElementById(focus.id)?.focus();
  }, [focus, step]);

  const baselineOptions = baselines.filter(s => s.project_id === draft.project_id);
  const pinned = draft.kind !== "baseline";
  const inputChanged = JSON.stringify(draft) !== JSON.stringify(initial);

  function write<K extends keyof ScenarioDraft>(key: K, value: ScenarioDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    clearError(key);
  }

  function setInputEvidence(key: keyof Inputs, sourceId: string, evidenceDate: string) {
    const inputEvidence = { ...draft.input_evidence };
    const value = draft.inputs[key];
    if (sourceId && value != null) inputEvidence[key] = { source_id: sourceId, date: evidenceDate, value };
    else delete inputEvidence[key];
    write("input_evidence", inputEvidence);
  }

  function clearError(key: string) {
    setErrors(current => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function navigate(index: number) {
    setStep(index);
    setFocus({ id: "county-step" });
  }

  function showErrors(detail: Record<string, string>, text = "Periksa bidang yang ditandai.") {
    setErrors(detail);
    setMessage(text);
    const field = Object.keys(detail).find(key => fieldStep[key] !== undefined);
    if (field) setStep(fieldStep[field]);
    setFocus({ id: field && (field !== "source_ids") ? fieldId(field) : "county-wizard-error" });
  }

  function validation() {
    const fields: Record<string, string> = {};
    if (!draft.label.trim()) fields.label = "Isi nama skenario.";
    if (!draft.village_id) fields.village_id = "Pilih desa atau kelurahan tapak.";
    if (pinned && !draft.baseline_ref) fields.baseline_ref = "Pilih versi tanpa proyek.";
    for (const [key, , min, max] of schedule) {
      if (!Number.isInteger(draft[key]) || draft[key] < min || draft[key] > max) fields[key] = "Masukkan bilangan bulat " + min + "–" + max + ".";
    }
    if (!fields.operation_year && (draft.operation_year < draft.start_year || draft.operation_year > draft.end_year)) {
      fields.operation_year = "Awal operasi harus berada dalam kalender proyek.";
    }
    for (const group of Object.values(inputGroups)) {
      for (const [key, [, max, min = 0]] of Object.entries(group)) {
        const input = draft.inputs[key as keyof Inputs];
        if (input != null && (!Number.isFinite(input) || input < min || input > max || (key.endsWith("_year") && !Number.isInteger(input)))) {
          fields["inputs." + key] = "Periksa rentang dan satuan nilai ini.";
        }
      }
    }
    if (draft.inputs.committed_idr !== null && draft.inputs.funding_year === null) {
      fields["inputs.funding_year"] = "Isi tahun dana terkomitmen tersedia.";
    }
    const alternativeStart = draft.inputs.public_alternative_start_year;
    const alternativeEnd = draft.inputs.public_alternative_end_year;
    if (alternativeStart != null || alternativeEnd != null) {
      if (alternativeStart == null || alternativeStart < draft.start_year || alternativeStart > draft.end_year) {
        fields["inputs.public_alternative_start_year"] = "Isi awal manfaat dalam kalender skenario.";
      }
      if (alternativeEnd == null || alternativeEnd < (alternativeStart ?? draft.start_year) || alternativeEnd > draft.end_year) {
        fields["inputs.public_alternative_end_year"] = "Isi akhir manfaat dalam kalender dan sesudah awal manfaat.";
      }
    }
    if (!draft.source_ids.length) fields.source_ids = "Pilih sumber yang sesuai dengan asumsi.";
    return fields;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const invalid = Object.fromEntries(Object.entries(validation()).filter(([key]) => step === 2 || fieldStep[key] === step));
    if (Object.keys(invalid).length) return showErrors(invalid);
    setMessage("");
    if (step < 2) return navigate(step + 1);
    setSaving(true);
    try {
      const input_evidence = Object.fromEntries(Object.entries(draft.input_evidence ?? {}).filter(([key, item]) =>
        draft.inputs[key as keyof Inputs] != null && draft.source_ids.includes(item.source_id)));
      await onSave({ ...draft, label: draft.label.trim(),
        ...(draft.input_evidence && { input_evidence }) });
    } catch (error) {
      const fields = error instanceof CountyError ? error.fields : {};
      showErrors(Object.fromEntries(Object.entries(fields).map(([key, value]) => [
        key, Array.isArray(value) ? value.join(" · ") : String(value),
      ])), errorText(error));
    } finally {
      setSaving(false);
    }
  }

  function inputErrors(key: string) {
    return { "aria-invalid": Boolean(errors[key]), "aria-describedby": errors[key] ? fieldId(key) + "-error" : undefined };
  }

  function issue(key: string) {
    return errors[key] && <small id={fieldId(key) + "-error"} className="kw-field-error">{errors[key]}</small>;
  }

  function numericFields(group: "finance" | "drivers") {
    return <div className="kw-fields">{Object.entries(inputGroups[group])
      .map(([name, [label, max, min = 0]]) => {
      const key = name as keyof Inputs;
      const field = "inputs." + key;
      const value = draft.inputs[key];
      return <label key={key}>{label}
        <input id={fieldId(field)} type="number" min={min} max={max} step={key.endsWith("_year") ? 1 : "any"}
          placeholder="Belum ada" value={value ?? ""} {...inputErrors(field)}
          onChange={e => {
            const next = e.target.value === "" ? null : e.target.valueAsNumber;
            write("inputs", { ...draft.inputs, [key]: next });
            if (value !== next && draft.input_evidence?.[key]) setInputEvidence(key, "", "");
            clearError(field);
          }}/>
        {issue(field)}
      </label>;
    })}</div>;
  }

  function rebase(ref: string) {
    const base = baselineOptions.find(s => s.scenario_ref === ref);
    if (!base) return;
    setDraft(current => ({ ...current, baseline_ref: ref, sector: base.sector, village_id: base.village_id,
      start_year: base.start_year, end_year: base.end_year, real_base_year: base.real_base_year }));
    setDistrict(geo?.desa.find(row => row.id === base.village_id)?.districtId ?? "");
    clearError("baseline_ref");
  }

  return <form className="kw-form" onSubmit={submit} noValidate>
    <div className="kw-form-heading"><MapPin size={21}/><h2>{mode === "clone" ? "Klon skenario" : mode === "edit" ? "Sunting skenario" : "Usulan investasi"}</h2></div>
    <p className="kw-muted">{kinds[draft.kind]}{draft.clone_from && " · Salinan " + draft.clone_from}</p>
    <div className="kw-steps" role="group" aria-label="Langkah usulan">
      {steps.map((label, index) => <button className="kw-secondary" key={label} type="button" disabled={index > step || saving}
        aria-current={index === step ? "step" : undefined} onClick={() => navigate(index)}>{label}</button>)}
    </div>
    <h3 id="county-step" tabIndex={-1}>{steps[step]}</h3>
    <fieldset className="kw-form-fields" disabled={saving}>
      {step === 0 && <>
        <label>Nama skenario<input id={fieldId("label")} required maxLength={120} value={draft.label}
          {...inputErrors("label")} onChange={e => write("label", e.target.value)}/>{issue("label")}</label>
        {pinned && <label>Versi tanpa proyek<select id={fieldId("baseline_ref")} value={draft.baseline_ref ?? ""}
          {...inputErrors("baseline_ref")} onChange={e => rebase(e.target.value)}>
          {!baselineOptions.some(s => s.scenario_ref === draft.baseline_ref) && <option value={draft.baseline_ref ?? ""}>{draft.baseline_ref ?? "Pilih pembanding"}</option>}
          {baselineOptions.map(s => <option key={s.scenario_ref} value={s.scenario_ref}>{s.label} · v{s.version}</option>)}
        </select>{issue("baseline_ref")}</label>}
        <label>Sektor investasi<select id={fieldId("sector")} disabled={pinned} value={draft.sector} onChange={e => write("sector", e.target.value as ScenarioDraft["sector"])}>
          {Object.entries(sectors).map(([name, label]) => <option key={name} value={name}>{label}</option>)}</select></label>
        <label>Kecamatan tapak<select value={district} disabled={pinned || !geo} onChange={e => { setDistrict(e.target.value); write("village_id", ""); }}>
          <option value="">Pilih kecamatan</option>{geo?.kecamatan.map(row => <option key={row.id} value={row.id}>{row.nama}</option>)}</select></label>
        <label>Desa atau kelurahan tapak<select id={fieldId("village_id")} required disabled={pinned || !district} value={draft.village_id}
          {...inputErrors("village_id")} onChange={e => write("village_id", e.target.value)}>
          <option value={geo ? "" : draft.village_id}>{geo ? "Pilih desa/kelurahan" : draft.village_id || "Indeks belum tersedia"}</option>
          {geo?.desa.filter(row => row.districtId === district).map(row => <option key={row.id} value={row.id}>{row.nama}</option>)}</select>{issue("village_id")}</label>
        {pinned && <p className="kw-muted">Sektor, tapak dan rentang kalender mengikuti versi tanpa proyek.</p>}
      </>}
      {step === 1 && <>
        <label>Basis harga<select id={fieldId("real_base_year")} value={draft.real_base_year}
          onChange={e => write("real_base_year", Number(e.target.value))}><option value={2026}>IDR riil 2026</option></select>{issue("real_base_year")}</label>
        <div className="kw-fields">{schedule.map(([key, label, min, max]) => <label key={key}>{label}
          <input id={fieldId(key)} required type="number" min={min} max={max} step={1}
            readOnly={pinned && (key === "start_year" || key === "end_year")}
            value={Number.isNaN(draft[key]) ? "" : draft[key]} {...inputErrors(key)} onChange={e => write(key, e.target.valueAsNumber)}/>
          {issue(key)}
        </label>)}</div>
        <p className="kw-muted">Masukkan rupiah penuh. Kosong berarti data belum tersedia. Isi 0 untuk nilai nol.</p>
        {numericFields("finance")}
      </>}
      {step === 2 && <>
        <p className="kw-muted">Isi manfaat alternatif dana publik yang masih berlangsung pada skenario ini. Gunakan nol bila manfaat hilang seluruhnya. Jika kedua tahun kosong, periode mengikuti masa operasi skenario.</p>
        {numericFields("drivers")}
        <fieldset className="kw-source-select" aria-describedby={errors.source_ids ? fieldId("source_ids") + "-error" : undefined}>
          <legend>Sumber asumsi</legend>
          {metadata?.sources.length ? metadata.sources.map(source => <label key={source.source_id}>
            <input type="checkbox" aria-label={metadata.sources.length === 1 ? "Sumber asumsi" : source.title}
              checked={draft.source_ids.includes(source.source_id)} onChange={e => write("source_ids", e.target.checked ?
                [...draft.source_ids, source.source_id] : draft.source_ids.filter(id => id !== source.source_id))}/>
            {source.title} <small>({statusText(source.evidence_class)})</small>
          </label>) : <p className="kw-warning">Katalog sumber belum tersedia.</p>}
          {issue("source_ids")}
        </fieldset>
        <details className="kw-assumptions">
          <summary>Tautkan bukti ke angka</summary>
          <p className="kw-muted">Gunakan angka agregat yang boleh disimpan dan diekspor. Isian tanpa tautan memakai cakupan sumber skenario.</p>
          {Object.entries({ ...inputGroups.finance, ...inputGroups.drivers }).map(([name, [label]]) => {
            const key = name as keyof Inputs;
            if (draft.inputs[key] == null) return null;
            const linked = draft.input_evidence?.[key];
            const options = metadata?.sources.filter(source => draft.source_ids.includes(source.source_id)) ?? [];
            return <div className="kw-fields" key={key}>
              <label>Sumber · {label}<select value={linked?.source_id ?? ""} onChange={event => {
                const id = event.target.value;
                setInputEvidence(key, id, options.find(source => source.source_id === id)?.date ?? "");
              }}>
                <option value="">Sumber skenario</option>
                {options.map(source => <option key={source.source_id} value={source.source_id}>{source.title}</option>)}
              </select></label>
              {linked && <label>Tanggal bukti · {label}<input type="date" value={linked.date} required
                onChange={event => setInputEvidence(key, linked.source_id, event.target.value)}/></label>}
            </div>;
          })}
        </details>
      </>}
    </fieldset>
    {message && <div className="kw-warning" role="alert" id="county-wizard-error" tabIndex={-1}>
      {message}{Object.entries(errors).filter(([key]) => fieldStep[key] === undefined).map(([key, detail]) =>
        <p key={key}>{key} · {detail}</p>)}
    </div>}
    {inputChanged && <p className="kw-muted">Perubahan belum disimpan.</p>}
    <div className="kw-actions">
      {step > 0 && <button type="button" className="kw-secondary" disabled={saving} onClick={() => { setMessage(""); navigate(step - 1); }}>Kembali</button>}
      <button className="kw-primary" disabled={saving}>{saving ? "Menyimpan…" : step === 2 ? "Simpan versi" : "Lanjut"}</button>
      <button type="button" className="kw-secondary" disabled={saving} onClick={onClose}>Tutup wizard</button>
    </div>
  </form>;
}
