
"use client";

import Link from "next/link";
import { ArrowUpRight, Building2, Compass, Play } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CountyError, compatible, countyGet, errorText, kinds, latestVersions, placeName, requestBody, runPath,
  type Kind, type Metadata, type RunBundle, type RunContext, type Scenario, type ScenarioDraft,
} from "./county-contract";
import { CountyResults } from "./county-results";
import { cloneDraft, CountyWizard, editDraft, newDraft } from "./county-wizard";
import type { Geography } from "./projection";

type Selection = { project: string; baseline: string; alternatives: string[] };
type Wizard = { mode: "new" | "edit" | "clone"; draft: ScenarioDraft };
const emptySelection: Selection = { project: "", baseline: "", alternatives: [] };
const baselineSort = (a: Scenario, b: Scenario) => b.version - a.version || a.label.localeCompare(b.label, "id");
const listLabel = (s: Scenario) => s.label + " · " + s.scenario_ref;
async function readContext(bundle: RunBundle, options?: RequestInit) {
  const context = await countyGet<RunContext>(runPath(bundle.run_id) + "/context", options);
  if (context.run_id !== bundle.run_id || context.geography_hash !== bundle.manifest.geography_hash
      || context.geography_version !== bundle.manifest.geography_version) {
    throw new CountyError("Referensi tersimpan berbeda dari manifest run.");
  }
  return context;
}

async function readRun(id: string, options?: RequestInit) {
  const bundle = await countyGet<RunBundle>(runPath(id), options);
  if (bundle.run_id !== id) throw new CountyError("ID yang dikembalikan berbeda dari run yang diminta.");
  return { bundle, context: await readContext(bundle, options) };
}

function supportsBoundaries(pinned?: Geography, live?: Geography) {
  const stored = pinned?.source;
  const active = live?.source;
  return !!stored && !!active && stored.version === active.version && stored.sha256 === active.sha256
    && stored.boundaries.kecamatan.sha256 === active.boundaries.kecamatan.sha256
    && stored.boundaries.desa.sha256 === active.boundaries.desa.sha256;
}

function chooseComparison(scenarios: Scenario[], project: string, exactBaseline?: string): Selection {
  const versions = scenarios.filter(s => s.project_id === project && s.kind === "baseline").sort(baselineSort);
  const base = exactBaseline ? versions.find(s => s.scenario_ref === exactBaseline) : versions[0];
  const options = base ? latestVersions(scenarios.filter(s => compatible(base, s))) : [];
  return {
    project, baseline: base?.scenario_ref ?? "",
    alternatives: (["plan", "stress"] as const).flatMap(kind => options.find(s => s.kind === kind)?.scenario_ref ?? []),
  };
}

export function Kabupaten() {
  const [geo, setGeo] = useState<Geography>();
  const [metadata, setMetadata] = useState<Metadata>();
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<Selection>(emptySelection);
  const [editRef, setEditRef] = useState("");
  const [wizard, setWizard] = useState<Wizard>();
  const [saved, setSaved] = useState("");
  const [formError, setFormError] = useState("");
  const [runError, setRunError] = useState("");
  const [result, setResult] = useState<{ bundle: RunBundle; context: RunContext }>();
  const bundle = result?.bundle;
  const [openId, setOpenId] = useState("");
  const [pending, setPending] = useState("");
  const job = useRef(false);
  const focusResult = useRef(false);
  useEffect(() => {
    if (!bundle || !focusResult.current) return;
    focusResult.current = false;
    document.getElementById("county-result-title")?.focus();
  }, [bundle]);
  const focusAfterWizard = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setLoading(true);
    const stored = new URLSearchParams(window.location.search).get("run");
    const getGeo = fetch("/wilayah-data/indeks", options).then(res => {
      if (!res.ok) throw new Error("Indeks wilayah belum tersedia.");
      return res.json() as Promise<Geography>;
    });
    void Promise.allSettled([
      getGeo, countyGet<Metadata>("/metadata", options), countyGet<Scenario[]>("/scenarios", options),
      stored ? readRun(stored, options) : Promise.resolve(undefined),
    ]).then(([geoResult, metaResult, scenarioResult, runResult]) => {
      if (controller.signal.aborted) return;
      const errors: string[] = [];
      if (geoResult.status === "fulfilled") setGeo(geoResult.value);
      else errors.push("Indeks wilayah belum tersedia.");
      if (metaResult.status === "fulfilled") setMetadata(metaResult.value);
      else errors.push("Katalog indikator dan sumber belum tersedia. " + errorText(metaResult.reason));
      if (runResult.status === "fulfilled" && runResult.value) {
        setResult(runResult.value);
        setOpenId(runResult.value.bundle.run_id);
      } else if (runResult.status === "rejected") {
        setOpenId(stored ?? "");
        setRunError(errorText(runResult.reason));
      }
      const storedRun = runResult.status === "fulfilled" ? runResult.value?.bundle : undefined;
      const entries = new Map(storedRun?.scenarios.map(s => [s.scenario_ref, s]));
      if (scenarioResult.status === "fulfilled") {
        for (const scenario of scenarioResult.value) entries.set(scenario.scenario_ref, scenario);
      } else errors.push("Daftar skenario belum tersedia. " + errorText(scenarioResult.reason));
      if (entries.size) {
        const available = [...entries.values()];
        const runBaseline = storedRun?.scenarios.find(s => s.scenario_ref === storedRun.baseline_ref);
        setScenarios(available);
        setSelection(current => current.project ? current : runBaseline && storedRun ? {
          project: runBaseline.project_id, baseline: runBaseline.scenario_ref, alternatives: storedRun.comparisons.map(row => row.scenario_ref),
        } : chooseComparison(available, available[0].project_id));
        setEditRef(current => current || available[0].scenario_ref);
      }
      setLoadErrors(errors);
      setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  const projects = [...new Map(scenarios.filter(row => row.kind === "baseline").sort((a, b) => -baselineSort(a, b))
    .map(row => [row.project_id, row])).values()];
  const baselines = scenarios.filter(s => s.kind === "baseline").sort(baselineSort);
  const base = baselines.find(s => s.scenario_ref === selection.baseline);
  const available = base ? scenarios.filter(s => compatible(base, s)).sort(baselineSort) : [];
  const editing = scenarios.find(s => s.scenario_ref === editRef);
  const runDiffers = !!bundle && (bundle.baseline_ref !== selection.baseline ||
    bundle.comparisons.length !== selection.alternatives.length ||
    bundle.comparisons.some(row => !selection.alternatives.includes(row.scenario_ref)));
  const incompleteCoverage = !!geo && (geo.kecamatan.length !== 20 || geo.desa.length !== 286);
  const canRun = !!base && !!selection.alternatives.length && !pending && !loading;
  const busy = !!pending || loading;

  function announceRun(run: RunBundle, context: RunContext) {
    setResult({ bundle: run, context });
    setOpenId(run.run_id);
    const url = new URL(window.location.href);
    url.searchParams.set("run", run.run_id);
    window.history.replaceState(window.history.state, "", url);
  }

  async function createRun() {
    const bundle = await countyGet<RunBundle>("/runs", requestBody({ baseline_ref: selection.baseline, scenario_refs: selection.alternatives }));
    return { bundle, context: await readContext(bundle) };
  }

  async function runAction(event: FormEvent, mode: "create" | "open") {
    event.preventDefault();
    if (job.current || loading || (mode === "create" && !canRun)) return;
    const id = openId.trim();
    if (mode === "open" && !id) return;
    job.current = true;
    setPending(mode);
    setRunError("");
    try {
      const next = mode === "open" ? await readRun(id) : await createRun();
      const run = next.bundle;
      focusResult.current = true;
      announceRun(run, next.context);
      if (mode === "open") {
        setScenarios(current => [...new Map([...current, ...run.scenarios].map(s => [s.scenario_ref, s])).values()]);
        const loadedBase = run.scenarios.find(item => item.scenario_ref === run.baseline_ref);
        if (loadedBase) setSelection({
          project: loadedBase.project_id, baseline: loadedBase.scenario_ref, alternatives: run.comparisons.map(item => item.scenario_ref),
        });
      }
    } catch (error) {
      setRunError(errorText(error));
    } finally {
      setPending("");
      job.current = false;
    }
  }

  async function openEditor(kind?: Kind) {
    if (!editing || job.current) return;
    job.current = true;
    setPending("scenario");
    setSaved("");
    setFormError("");
    try {
      const scenario = await countyGet<Scenario>("/scenarios/" + encodeURIComponent(editing.scenario_ref));
      if (scenario.scenario_ref !== editing.scenario_ref) throw new CountyError("Versi skenario yang dikembalikan berbeda.");
      setWizard(kind ? { mode: "clone", draft: cloneDraft(scenario, kind) } : { mode: "edit", draft: editDraft(scenario) });
    } catch (error) {
      setFormError(errorText(error));
    } finally {
      setPending("");
      job.current = false;
    }
  }

  function closeWizard() {
    setWizard(undefined);
    requestAnimationFrame(() => focusAfterWizard.current?.focus());
  }

  async function saveScenario(draft: ScenarioDraft) {
    const scenario = await countyGet<Scenario>("/scenarios", requestBody(draft));
    const next = [...scenarios.filter(row => row.scenario_ref !== scenario.scenario_ref), scenario];
    setScenarios(next);
    setEditRef(scenario.scenario_ref);
    setSaved("Versi tersimpan · " + scenario.scenario_ref);
    setSelection(current => {
      if (scenario.kind === "baseline") return chooseComparison(next, scenario.project_id, scenario.scenario_ref);
      const target = chooseComparison(next, scenario.project_id, scenario.baseline_ref ?? undefined);
      const prior = current.baseline === scenario.baseline_ref ? current.alternatives : target.alternatives;
      const siblings = new Set(next.filter(row => row.scenario_id === scenario.scenario_id).map(row => row.scenario_ref));
      const other = prior.filter(ref => !siblings.has(ref));
      if (other.length >= 4) return { ...target, alternatives: other };
      const alternatives = [...other, scenario.scenario_ref];
      alternatives.sort((a, b) => (next.find(s => s.scenario_ref === a)?.kind ?? "").localeCompare(next.find(s => s.scenario_ref === b)?.kind ?? ""));
      return { ...target, alternatives };
    });
    closeWizard();
  }

  function toggleAlternative(ref: string, on: boolean) {
    setSelection(current => ({
      ...current, alternatives: on ? [...current.alternatives, ref].slice(0, 4) : current.alternatives.filter(item => item !== ref),
    }));
  }

  return <div className="kw">
    <header className="kw-top"><div className="kw-brand"><span><Compass size={24}/></span><div><strong>Simulator Ekonomi Daerah</strong><small>Kabupaten Kendal</small></div></div>
      <Link href="/pelabuhan" prefetch={false} className="kw-case">Studi kasus pelabuhan <ArrowUpRight size={15}/></Link>
    </header>
    <main className="kw-main" id="main-content">
      <section className="kw-hero">
        <div><h1>Dampak investasi Kendal</h1><p>Bandingkan kondisi dengan dan tanpa proyek. Telusuri lokasi manfaat dan beban dari tingkat kabupaten hingga desa.</p></div>
        <div className="kw-coverage"><Building2 size={21}/><span><strong>{geo?.kecamatan.length ?? "–"}</strong> kecamatan</span>
          <span><strong>{geo?.desa.length ?? "–"}</strong> desa/kelurahan</span></div>
      </section>
      {loadErrors.length > 0 && <div className="kw-warning kw-notice" role="alert">
        {loadErrors.map(error => <p key={error}>{error}</p>)}
        <button type="button" className="kw-secondary" onClick={() => setRevision(value => value + 1)} disabled={busy}>Muat ulang data</button>
      </div>}
      {incompleteCoverage && <p className="kw-warning kw-notice" role="status">Indeks wilayah belum mencakup seluruh 20 kecamatan dan 286 desa/kelurahan.</p>}
      {loading && <p className="kw-notice" role="status">Memuat skenario dan indeks Kendal…</p>}
      <nav className="kw-local-nav kw-actions" aria-label="Alur Pemda">
        <a href="#usulan">Usulan</a><a href="#bandingkan">Bandingkan</a>
        {bundle && <><a href="#dampak">Dampak</a><a href="#bukti">Bukti</a><a href="#unduh">Unduh</a></>}
      </nav>
      <div className="kw-layout">
        <aside className="kw-results" aria-label="Usulan dan perbandingan">
          <section id="usulan" className="kw-panel kw-form">
            {wizard ? <CountyWizard key={wizard.draft.scenario_id + wizard.mode} initial={wizard.draft} mode={wizard.mode} geo={geo}
              metadata={metadata} baselines={baselines} onSave={saveScenario} onClose={closeWizard}/> : <>
              <h2>Usulan investasi</h2>
              <button className="kw-primary" type="button" disabled={busy || !geo || !metadata} onClick={() => {
                setSaved(""); setFormError(""); setWizard({ mode: "new", draft: newDraft() });
              }}>Usulan baru</button>
              <label>Versi skenario tersimpan<select ref={focusAfterWizard} value={editRef} onChange={e => { setEditRef(e.target.value); setSaved(""); }}
                disabled={!scenarios.length || busy}>
                {!scenarios.length && <option value="">Belum ada versi</option>}
                {scenarios.map(s => <option key={s.scenario_ref} value={s.scenario_ref}>{listLabel(s)}</option>)}
              </select></label>
              {editing && <div className="kw-actions">
                <button className="kw-secondary" type="button" disabled={busy} onClick={() => void openEditor()}>Edit versi terpilih</button>
                <button className="kw-secondary" type="button" disabled={busy} onClick={() => void openEditor(editing.kind)}>Klon versi terpilih</button>
                {editing.kind === "baseline" && <button className="kw-secondary" type="button" disabled={busy}
                  onClick={() => void openEditor("plan")}>Klon sebagai kasus rencana</button>}
                {editing.kind === "plan" && <button className="kw-secondary" type="button" disabled={busy}
                  onClick={() => void openEditor("stress")}>Klon sebagai uji tekanan</button>}
              </div>}
              {pending === "scenario" && <p role="status">Membuka versi skenario…</p>}
              {saved && <p className="kw-highlight" role="status">{saved}</p>}
              {formError && <p className="kw-warning" role="alert">{formError}</p>}
            </>}
          </section>
          <section id="bandingkan" className="kw-panel kw-form">
            <h2>Bandingkan skenario</h2>
            <form className="kw-form" onSubmit={event => void runAction(event, "create")}>
              <fieldset className="kw-form-fields" disabled={busy || !!wizard}>
                <label>Proyek pembanding<select value={selection.project} onChange={e => setSelection(chooseComparison(scenarios, e.target.value))}>
                  {!projects.length && <option value="">Belum ada proyek</option>}
                  {projects.map(s => <option value={s.project_id} key={s.project_id}>{s.label.replace(/ · Tanpa proyek$/, "")}</option>)}
                </select></label>
                <label>Versi tanpa proyek<select value={selection.baseline}
                  onChange={e => setSelection(chooseComparison(scenarios, selection.project, e.target.value))}>
                  {!base && <option value="">Pilih pembanding</option>}
                  {baselines.filter(s => s.project_id === selection.project).map(s =>
                    <option key={s.scenario_ref} value={s.scenario_ref}>{listLabel(s)}</option>)}
                </select></label>
                {base && <p className="kw-muted">{placeName(base.village_id, geo)} · {base.start_year}–{base.end_year} · IDR riil {base.real_base_year}</p>}
                {(["plan", "stress"] as const).map(kind => <fieldset className="kw-source-select" key={kind}>
                  <legend>{kinds[kind]}</legend>
                  {available.filter(s => s.kind === kind).map(s => <label key={s.scenario_ref}>
                    <input type="checkbox" checked={selection.alternatives.includes(s.scenario_ref)}
                      disabled={!selection.alternatives.includes(s.scenario_ref) && selection.alternatives.length >= 4}
                      onChange={e => toggleAlternative(s.scenario_ref, e.target.checked)}/>
                    <span>{s.label} · v{s.version}</span>
                  </label>)}
                  {!available.some(s => s.kind === kind) && <p className="kw-muted">Belum ada versi yang sepadan.</p>}
                </fieldset>)}
                <button className="kw-primary" disabled={!canRun}><Play size={16}/>{pending === "create" ? "Menjalankan…" : "Jalankan perbandingan"}</button>
              </fieldset>
            </form>
            {runDiffers && <p className="kw-warning" role="status">Pilihan berubah. Hasil masih mengikuti run {bundle.run_id}.</p>}
            <form className="kw-form" onSubmit={event => void runAction(event, "open")}>
              <label>ID run tersimpan<input value={openId} onChange={e => setOpenId(e.target.value)} maxLength={160}/></label>
              <button type="submit" className="kw-secondary" disabled={busy || !!wizard || !openId.trim()}>
                {pending === "open" ? "Membuka…" : "Buka run tersimpan"}
              </button>
            </form>
            {runError && <p className="kw-warning" role="alert">{runError}</p>}
          </section>
        </aside>
        {result ? <CountyResults key={result.bundle.run_id} bundle={result.bundle} geo={result.context.geography}
          catalog={result.context.metrics} showMap={supportsBoundaries(result.context.geography, geo)}/>
          : <section className="kw-panel kw-await"><h2>Peta dampak investasi</h2>
            <p>Pilih versi tanpa proyek dan alternatif, lalu jalankan perbandingan untuk membuka peta, pendanaan, dan bukti dampak.</p>
            <p className="kw-muted">Untuk usulan baru, simpan kondisi tanpa proyek terlebih dahulu. Klon versi tersebut sebagai kasus rencana, lalu klon kasus rencana untuk menguji tekanan.</p>
          </section>}
      </div>
    </main>
  </div>;
}
