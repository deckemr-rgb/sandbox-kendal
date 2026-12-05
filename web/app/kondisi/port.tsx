
"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Activity, Anchor, ArrowDownRight, CalendarDays, Copy, Gauge, Play, Save } from "lucide-react";
import { SiteEditor, type SiteComparison } from "../kabupaten/site-editor";
import type { SitePatch, SiteVersion } from "../kabupaten/site-editor-model";
import { coordinate } from "../wilayah-data/map-revc-contract";
import { caseLabel, cutoffLabel, read, statusLabel, type Program, type ProgramCase, type Proposal, type ProposalInput, type Run, type ScheduledPhase } from "./contract";
import { changedGroups, editValues, ProposalFields, type Edits } from "./proposal-fields";
import { RunResults } from "./run-results";
import { KendalShell } from "./shell";

const draftId = "pelabuhan-kendal-draf";
const initView: SiteComparison = {year: 2026, phase: 1, variant: "after", depthLws: -7};
const phases = [
  {id: "PH1", title: "Aktivasi", depth: "−7 m LWS"},
  {id: "PH2", title: "Terminal Peti Kemas I", depth: "−12 / −14 m LWS"},
  {id: "PH3", title: "Terminal Peti Kemas II", depth: "Pengembangan kapasitas"},
];
const shockFields = [
  {id: "demand_multiplier", label: "Pengali permintaan", max: 100, normal: "1"},
  {id: "operation_delay_years", label: "Tunda operasi (tahun)", max: 100, normal: "0", integer: true},
  {id: "capex_multiplier", label: "Pengali CAPEX", max: 100, normal: "1"},
  {id: "fx_multiplier", label: "Pengali kurs", max: 100, normal: "1"},
  {id: "sedimentation_multiplier", label: "Pengali sedimentasi", max: 100, normal: "1"},
  {id: "local_content", label: "Porsi lokal (fraksi)", max: 1, normal: ""},
  {id: "coastal_risk_multiplier", label: "Pengali risiko pesisir", max: 100, normal: "1"},
];

function shockValues(draft: Record<string, string>): ProposalInput["shocks"] {
  const result: ProposalInput["shocks"] = {};
  for (const {id, label, max, normal, integer} of shockFields) {
    const text = draft[id]?.trim().replace(",", ".");
    if (!text) continue;
    const value = Number(text);
    if (!/^\d+(\.\d+)?$/.test(text) || text.length > 96 || !Number.isFinite(value) || value > max || (integer && !Number.isInteger(value))) {
      throw new Error(label + " harus " + (integer ? "bulat " : "") + "antara 0 dan " + max + ".");
    }
    if (normal !== "" && value === Number(normal)) continue;
    result[id] = integer ? value : text;
  }
  return result;
}

function scopeView(view: SiteComparison, choice?: ProgramCase): SiteComparison {
  const {phase} = view;
  const depthLws = !choice?.phase_ids.includes("PH" + phase) ? undefined :
    phase === 1 ? -7 : phase === 3 ? -14 : choice.depth_lws ?? undefined;
  return {...view, depthLws};
}

function patchCalendarError(caseChoice: ProgramCase, schedule: ScheduledPhase[], phaseNumber: number, year: number, delay: number) {
  const phase = "PH" + phaseNumber;
  if (!caseChoice.phase_ids.includes(phase)) return phase + " di luar kasus terpilih.";
  const entry = schedule.find(row => row.phase_id === phase);
  if (!entry || !Number.isInteger(entry.construction_start_year)) {
    return "Kalender konstruksi " + phase + " belum tersedia pada katalog kasus ini.";
  }
  const earliest = entry.construction_start_year + delay;
  if (year < earliest) return "Tahun patch " + year + " lebih awal dari konstruksi efektif " + phase + " pada " + earliest + ".";
  return "";
}

function toSite(proposal: Proposal): SiteVersion {
  const count = proposal.patches.length;
  return {proposalId: proposal.proposal_id, scenarioRef: "pelabuhan-kendal", horizontalCrs: "EPSG:4326",
    parentVersion: count || null, version: count + 1, patches: proposal.patches};
}

function writeUrl(proposal?: string, run?: string) {
  const address = new URL(window.location.href);
  if (proposal) address.searchParams.set("proposal", proposal); else address.searchParams.delete("proposal");
  if (run) address.searchParams.set("run", run); else address.searchParams.delete("run");
  window.history.replaceState(null, "", address);
}

export function PelabuhanKendal({proposalRef, runId}: {proposalRef?: string; runId?: string}) {
  const [program, setProgram] = useState<Program>();
  const [attempt, setAttempt] = useState(0);
  const [initializing, setInitializing] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [caseId, setCaseId] = useState("program-12");
  const [proposal, setProposal] = useState<Proposal>();
  const [edits, setEdits] = useState<Edits>({});
  const [shocks, setShocks] = useState<Record<string, string>>({});
  const [patches, setPatches] = useState<SitePatch[]>([]);
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState(initView);
  const [seed, setSeed] = useState("42");
  const [targetRef, setTargetRef] = useState("");
  const [run, setRun] = useState<Run>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [siteError, setSiteError] = useState("");
  const [busy, setBusy] = useState<"save" | "clone" | "open" | "run">();
  const [editorMounted, setEditorMounted] = useState(false);
  const tapak = useRef<HTMLDetailsElement>(null);
  const siteAlert = useRef<HTMLParagraphElement>(null);

  const hydrateProps = useRef({proposalRef, runId});
  const selection = program?.scenario_matrix.find(row => row.id === caseId);
  const schedule = program?.schedules?.[caseId] ?? [];
  const delayDraft = shocks.operation_delay_years?.trim().replace(",", ".") || "0";
  const delay = Number(delayDraft);
  const showEffectiveYears = /^\d+(\.\d+)?$/.test(delayDraft) && Number.isInteger(delay) && delay <= 100 && delay > 0;
  const proposalId = proposal?.proposal_id ?? draftId;
  const scope = useMemo(() => scopeView(view, selection), [view, selection]);
  const editorVersion = useMemo(() => proposal ? toSite(proposal) : undefined, [proposal]);
  const siteValue = program?.prefill?.site?.value;
  const site = coordinate(siteValue) ? siteValue : undefined;

  function restore(saved: Proposal) {
    setSiteError("");
    setProposal(saved);
    setCaseId(saved.case_id);
    setEdits(editValues(saved.groups));
    setShocks(Object.fromEntries(Object.entries(saved.shocks).map(([id, value]) => [id, String(value)])));
    setPatches(saved.patches);
    setDirty(false);
    setTargetRef(saved.proposal_ref);
    const lastPatch = saved.patches.at(-1);
    setView(lastPatch ? {...initView, year: lastPatch.startYear, phase: lastPatch.phaseId} : initView);
  }

  function showRun(value: Run) {
    setRun(value);
    const activitySchedule = value.result?.activity?.diagnostics?.schedule;
    const actualFirst = Array.isArray(activitySchedule) && activitySchedule.find(row =>
      row != null && typeof row === "object" && !Array.isArray(row) && row.phase_id === "PH1");
    const actualYear = actualFirst && typeof actualFirst === "object" && !Array.isArray(actualFirst) ? actualFirst.operation_year : undefined;
    const year = typeof actualYear === "number" ? actualYear : value.result?.phase_schedule?.[0]?.operation_year;
    if (year !== undefined) setView(current => ({...current, year}));
  }

  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    const initial = hydrateProps.current;
    const load = async () => {
      setInitializing(true);
      setCatalogError("");
      try {
        const catalog = await read<Program>("/program", {signal});
        if (signal.aborted) return;
        setProgram(catalog);
        setCaseId((catalog.scenario_matrix.find(row => row.id === "program-12") ?? catalog.scenario_matrix[0])?.id ?? "");
      } catch (cause) {
        if (!signal.aborted) {setCatalogError((cause as Error).message); setInitializing(false);}
        return;
      }
      try {
        const storedRun = initial.runId ? await read<Run>("/runs/" + encodeURIComponent(initial.runId), {signal})
          .catch((cause: Error) => {if (!signal.aborted) setError(cause.message); return undefined;}) : undefined;
        const ref = storedRun?.proposal_ref ?? initial.proposalRef;
        if (ref) {
          const saved = await read<Proposal>("/proposals/" + encodeURIComponent(ref), {signal});
          if (signal.aborted) return;
          restore(saved);

        }
        if (storedRun) {
          showRun(storedRun);
          if (typeof storedRun.manifest?.seed === "number") setSeed(String(storedRun.manifest.seed));
        }
      } catch (cause) {
        if (!signal.aborted) setError((cause as Error).message);
      } finally {if (!signal.aborted) setInitializing(false);}
    };
    void load();
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!initializing && proposal?.patches.length && tapak.current) {
      tapak.current.open = true;
      setEditorMounted(true);
    }
  }, [initializing, proposal]);

  useEffect(() => {
    if (!run || run.result || !["queued", "running", "pending"].includes(run.status)) return;
    const controller = new AbortController();
    let count = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await read<Run>("/runs/" + encodeURIComponent(run.run_id), {signal: controller.signal});
        if (next.result || !["queued", "running", "pending"].includes(next.status)) {
          showRun(next);
          return;
        }
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (count === 29) setError((cause as Error).message);
      }
      if (++count < 30) timer = setTimeout(poll, 2200);
      else setNotice("Run belum selesai. Gunakan Periksa status untuk memuat hasil tersimpan.");
    };
    timer = setTimeout(poll, 2200);
    return () => {controller.abort(); clearTimeout(timer);};
  }, [run]);

  function updateField(group: string, key: string, value: string) {
    setEdits(current => ({...current, [group]: {...current[group], [key]: value}}));
    setDirty(true);
  }

  useEffect(() => {
    if (siteError) siteAlert.current?.focus();
  }, [siteError]);

  function validateEditorSave(event: FormEvent<HTMLDivElement>) {
    if (!selection) return;
    try {
      const scenarioDelay = Number(shockValues({operation_delay_years: delayDraft}).operation_delay_years ?? 0);
      const issue = patchCalendarError(selection, schedule, scope.phase, scope.year, scenarioDelay);
      if (issue) throw new Error(issue);
      setSiteError("");
    } catch (cause) {
      event.preventDefault();
      event.stopPropagation();
      const message = (cause as Error).message;
      if (message === siteError) siteAlert.current?.focus();
      else setSiteError(message);
    }
  }

  async function save(clone: boolean) {
    if (!program || !selection || busy || (clone && !proposal)) return;
    setBusy(clone ? "clone" : "save");
    setError("");
    setNotice("");
    try {
      const submittedShocks = shockValues(shocks);
      const scenarioDelay = Number(submittedShocks.operation_delay_years ?? 0);
      for (const patch of patches) {
        const issue = patchCalendarError(selection, schedule, patch.phaseId, patch.startYear, scenarioDelay);
        if (issue) throw new Error(issue);
      }
      const body: ProposalInput = {
        proposal_id: clone || !proposal ? "pelabuhan-" + crypto.randomUUID() : proposal.proposal_id,
        parent_version: clone ? null : proposal?.version ?? null, case_id: selection.id,
        groups: changedGroups(program, selection, edits), patches, shocks: submittedShocks,
        ...(clone && proposal ? {clone_from: proposal.proposal_ref} : {}),
      };
      const saved = await read<Proposal>("/proposals", {body});
      const previousView = view;
      restore(saved);
      setView(previousView);
      setRun(undefined);
      writeUrl(saved.proposal_ref);
      setNotice("Versi " + saved.version + " tersimpan" + (clone ? " sebagai klon." : "."));
    } catch (cause) {setError((cause as Error).message);}
    finally {setBusy(undefined);}
  }

  async function openSaved() {
    if (!targetRef.trim() || busy) return;
    setBusy("open");
    setError("");
    setNotice("");
    try {
      const saved = await read<Proposal>("/proposals/" + encodeURIComponent(targetRef.trim()));
      restore(saved);
      setRun(undefined);
      writeUrl(saved.proposal_ref);
      if (saved.patches.length > 0 && tapak.current) tapak.current.open = true;
      setNotice("Versi " + saved.version + " dibuka.");
    } catch (cause) {setError((cause as Error).message);}
    finally {setBusy(undefined);}
  }

  async function startRun() {
    if (!proposal || dirty || busy) return;
    setBusy("run");
    setError("");
    setNotice("");
    try {
      if (!/^\d+$/.test(seed) || !Number.isSafeInteger(Number(seed))) throw new Error("Seed harus bilangan bulat nonnegatif.");
      const next = await read<Run>("/runs", {body: {proposal_ref: proposal.proposal_ref, seed: Number(seed)}});
      showRun(next);
      writeUrl(proposal.proposal_ref, next.run_id);
      if (next.result) setNotice("Hasil tersimpan. Buka hasil simulasi.");
    } catch (cause) {setError((cause as Error).message);}
    finally {setBusy(undefined);}
  }

  async function refreshRun() {
    if (!run || busy) return;
    setBusy("run");
    setError("");
    try {
      showRun(await read<Run>("/runs/" + encodeURIComponent(run.run_id)));
    } catch (cause) {setError((cause as Error).message);}
    finally {setBusy(undefined);}
  }

  const activeResult = run?.result && run.proposal_ref === proposal?.proposal_ref;
  return <KendalShell area="pelabuhan">
    <header className="kd-heading kd-port-heading">
      <div><h1>Pelabuhan Kendal</h1><p>Usulan dan simulasi program pengembangan tiga tahap.</p></div>
      <a className="kd-button" href="/kondisi"><CalendarDays size={17} /> Kondisi {cutoffLabel}</a>
    </header>
    <nav className="kd-stepnav" aria-label="Alur penilaian pelabuhan">
      <a href="#program">Kasus program</a>
      <a href="#tapak" onClick={() => {if (tapak.current) tapak.current.open = true;}}>Tapak dan desain</a>
      <a href="#input">Input</a>
      <a href="#bandingkan">Bandingkan</a>
      {activeResult && <><a href="#dampak">Dampak</a><a href="#bukti">Kebijakan dan bukti</a></>}
    </nav>
    {catalogError && <div className="kd-alert" role="alert"><span>Katalog program · {catalogError}</span>
      <button className="kd-button" onClick={() => setAttempt(value => value + 1)}>Muat ulang katalog</button></div>}
    {initializing && <p className="kd-muted" role="status">Memuat katalog dan versi usulan…</p>}
    {program && selection && !initializing && <>
      <fieldset className="kd-workflow" disabled={!!busy} aria-label="Usulan program">
        <section id="program" className="kd-card kd-padded" aria-labelledby="judul-program">
          <div className="kd-section-head"><div><h2 id="judul-program"><Anchor size={20} /> Kasus dan tahap program</h2>
            <p>Baseline pembanding mengikuti kondisi dinamis tanpa program.</p></div></div>
          <label className="kd-select-limit">Kasus program<select value={selection.id} onChange={event => {
            setCaseId(event.target.value);
            setSiteError("");
            setDirty(true);
          }}>{program.scenario_matrix.map(row =>
            <option key={row.id} value={row.id}>{caseLabel(row.id)}</option>)}</select></label>
          <ol className="kd-phases" aria-label="Tahap pengembangan">{phases.map((phase, index) => {
            const active = selection.phase_ids.includes(phase.id);
            const dates = active ? schedule.find(row => row.phase_id === phase.id) : undefined;
            return <li key={phase.id} data-active={active}>
              <small>Tahap {index + 1}{active ? " · Aktif" : " · Di luar kasus"}</small><strong>{phase.title}</strong>
              <span>{phase.id === "PH2" && selection.depth_lws != null ? String(selection.depth_lws).replace("-", "−") + " m LWS" : phase.depth}</span>
              {dates && <small className="kd-phase-dates">
                FS · Konstruksi {dates.construction_start_year} · Operasi {dates.operation_year}
                {showEffectiveYears && <><br />Simulasi · Konstruksi {dates.construction_start_year + delay} · Operasi {dates.operation_year + delay}</>}
              </small>}
            </li>;
          })}</ol>
          {selection.phase_ids.length > 0 && schedule.length === 0 &&
            <p className="kd-muted">Kalender kasus belum tersedia. Penyimpanan patch memerlukan kalender konstruksi dari katalog.</p>}
          {selection.phase_ids.includes("PH3") && <p className="kd-muted">{selection.depth_lws === -12 ?
            "Jalur −12 LWS mencantumkan pendalaman sisa pada Tahap 3." : "Jalur −14 LWS mencapai kedalaman rencana pada Tahap 2."}
            {" Pemicu utilisasi PH3 hanya untuk skrining. Perubahan utilisasi tidak menggeser tanggal FS. Delay menggeser kalender simulasi."}</p>}
          <details className="kd-details">
            <summary><Gauge size={17} /> Pengaturan tekanan</summary>
            <p>Isian kosong mengikuti rencana sumber. Perubahan yang belum bisa dihitung akan diberi status oleh model.</p>
            <div className="kd-shock-grid">{shockFields.map(({id, label, normal, integer}) =>
              <label key={id}>{label}<input inputMode={integer ? "numeric" : "decimal"}
                value={shocks[id] ?? ""} placeholder={normal || "Ikuti sumber"} maxLength={96}
                onChange={event => {setShocks(current => ({...current, [id]: event.target.value})); setSiteError(""); setDirty(true);}} /></label>)}</div>
          </details>
        </section>

        <details ref={tapak} className="kd-card kd-section-fold" id="tapak" onToggle={event => {
          if (event.currentTarget.open) setEditorMounted(true);
        }}>
          <summary><div><h2>Tapak dan desain</h2><small>Bandingkan adegan, ubah objek, dan periksa akses perjalanan.</small></div>
            <span className="kd-period">{patches.length} perubahan</span></summary>
          {selection.phase_ids.length === 0 ? <div className="kd-fold-body"><p className="kd-empty">Kasus tanpa program memakai kondisi dasar tanpa perubahan tapak.</p></div> : null}
          {editorMounted && <div className="kd-fold-body" hidden={selection.phase_ids.length === 0} onSubmitCapture={validateEditorSave}>
            <p className="kd-muted">Tahun dan fase mengatur peta dan tabel. Patch dapat dimulai sejak konstruksi efektif kasus ini. Tekan Simpan versi usulan setelah menyimpan perubahan editor.</p>
            <p className="kd-muted">LWS adalah datum kedalaman teknis. Elevasi di peta mengikuti datum yang dipilih di editor. Konfirmasi datum survei, izin data, dan perizinan tapak pada instansi berwenang.</p>
            {siteError && <p className="kd-alert" role="alert" tabIndex={-1} ref={siteAlert}>{siteError}</p>}
            <SiteEditor proposalId={proposalId} scenarioRef="pelabuhan-kendal" initialVersion={editorVersion} storage="none"
              comparison={scope} onComparisonChange={value => {setView(value); setSiteError("");}}
              site={site} onVersionChange={version => {setPatches(version.patches); setDirty(true);}} />
          </div>}
        </details>

        <section id="input" className="kd-card kd-padded" aria-labelledby="judul-input">
          <div className="kd-section-head"><div><h2 id="judul-input">Input dan bukti usulan</h2>
            <p>Nilai sumber terkunci. Isi nilai usulan untuk mencatat perubahan.</p></div>
            <span className="kd-period">{program.groups.length} kelompok</span></div>
          <ProposalFields program={program} selection={selection} edits={edits} update={updateField} />
          <details className="kd-details"><summary>Identitas paket model</summary>
            <dl className="kd-facts">
              <div><dt>Paket</dt><dd><code>{program.package_id}</code></dd></div>
              <div><dt>Versi katalog</dt><dd>{program.version}</dd></div>
              <div><dt>Tanggal model</dt><dd>{program.model_base_date}</dd></div>
              <div><dt>Persetujuan ruang lingkup</dt><dd>{program.scope_approved_at}</dd></div>
              <div><dt>Basis program</dt><dd>{program.price_basis}</dd></div>
            </dl>
          </details>
        </section>

        <section id="bandingkan" className="kd-card kd-padded" aria-labelledby="judul-simulasi">
          <div className="kd-section-head"><div><h2 id="judul-simulasi"><Activity size={20} /> Versi dan simulasi</h2>
            <p>{proposal ? proposal.proposal_ref : "Draf usulan baru"}{dirty ? " · Ada perubahan yang belum tersimpan" : ""}</p></div></div>
          <div className="kd-actions">
            <button className="kd-button kd-primary" type="button" onClick={() => save(false)}><Save size={16} /> {busy === "save" ? "Menyimpan…" : "Simpan versi usulan"}</button>
            <button className="kd-button" type="button" onClick={() => save(true)} disabled={!proposal}><Copy size={16} /> Klon versi</button>
          </div>
          <div className="kd-open-row">
            <label>Referensi versi tersimpan<input value={targetRef} onChange={event => setTargetRef(event.target.value)}
              maxLength={120} placeholder="id-usulan@versi" /></label>
            <button className="kd-button" type="button" onClick={openSaved} disabled={!targetRef.trim() || dirty}>Buka versi</button>
          </div>
          <hr />
          <div className="kd-open-row">
            <label>Seed simulasi<input inputMode="numeric" value={seed} maxLength={16} onChange={event => setSeed(event.target.value)} /></label>
            <button className="kd-button kd-primary" type="button" disabled={!proposal || dirty} onClick={startRun}>
              <Play size={16} /> {busy === "run" ? "Meminta hasil…" : "Jalankan simulasi"}</button>
            {run && !run.result && <button className="kd-button" type="button" onClick={refreshRun}>Periksa status</button>}
            {activeResult && <a className="kd-inline-link" href="#hasil">Buka hasil <ArrowDownRight size={16} /></a>}
          </div>
          {run && !run.result && <p className="kd-muted" role="status">{statusLabel(run.status)} · {run.run_id}</p>}
          {!activeResult && <p className="kd-muted">Simpan versi sebelum menjalankan simulasi kasus ini.</p>}
        </section>
      </fieldset>
      {notice && <div className="kd-notice" role="status">{notice}</div>}
      {activeResult && run && <>
        {dirty && <p className="kd-notice">Angka berikut berasal dari versi tersimpan {run.proposal_ref}. Peta editor dapat memuat perubahan draf.</p>}
        <RunResults run={run} key={run.run_id} year={scope.year} phase={scope.phase} />
      </>}
    </>}
    {error && <div className="kd-alert" role="alert">{error}</div>}
  </KendalShell>;
}
