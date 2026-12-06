"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Anchor, ArrowDownToLine, ArrowRight, BookOpenText, ChartNoAxesCombined, CircleAlert, ClipboardList,
  GitCompareArrows, Globe2, Layers3, LoaderCircle, Play, RotateCw, ScanEye,
} from "lucide-react";
import { api, commonBasis, errorText, geoLabel, indexMetrics, phaseLabel, runPath, scenarioLabel, scenarioPrice, statusLabel,
  type Bundle, type Metric, type Point, type Project, type Run, type RunInput, type Scenario } from "./model";
import { Proposal } from "./proposal";
import { Results } from "./results";
import { Evidence, EvidenceDrawer, Exports, type EvidenceSelection } from "./evidence";

const navigation = [
  { key: "proposal", label: "Usulan", icon: ClipboardList, title: "Susun usulan", summary: "Atur lingkup investasi, jadwal tahap, pendanaan, dan asumsi per versi." },
  { key: "compare", label: "Bandingkan", icon: GitCompareArrows, title: "Bandingkan skenario", summary: "Uji opsi pengembangan pelabuhan terhadap kondisi tanpa proyek pada kalender yang sama." },
  { key: "impact", label: "Dampak", icon: ChartNoAxesCombined, title: "Telusuri dampak", summary: "Lihat lintasan tahunan, distribusi manfaat dan beban, serta bukti paparan pesisir." },
  { key: "evidence", label: "Bukti", icon: BookOpenText, title: "Periksa bukti", summary: "Telusuri sumber, asumsi, dan metode di balik indikator." },
  { key: "downloads", label: "Unduh", icon: ArrowDownToLine, title: "Unduh hasil", summary: "Ambil hasil tersimpan untuk ditelaah dan direproduksi." },
] as const;
type View = typeof navigation[number]["key"];
type Ticket = { run: Run; input: RunInput };
const storageKey = "kendal.v1.last-comparison";
const baselinesOf = (rows: Scenario[]) => rows.filter(s => !s.baseline_ref && !s.phase_schedule.length);
function optionsFor(rows: Scenario[], baseline: Scenario | undefined) {
  return baseline ? rows.filter(row => commonBasis(row, baseline)) : [];
}
function recommended(rows: Scenario[]) {
  const favorite = ["program-12@1", "program-14@1"].filter(ref => rows.some(s => s.scenario_version_id === ref));
  return favorite.length >= 2 ? favorite : rows.slice(0, 2).map(s => s.scenario_version_id);
}
function saveTicket(ticket: Ticket) {
  try { sessionStorage.setItem(storageKey, JSON.stringify(ticket)); } catch { /* The current tab still keeps the input in state. */ }
}

export default function Page() {
  const [view, setView] = useState<View>("compare");
  const [projects, setProjects] = useState<Project[]>([]);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadAgain, reload] = useState(0);
  const [baselineRef, setBaseline] = useState("");
  const [chosen, choose] = useState<string[]>([]);
  const [ticket, setTicket] = useState<Ticket>();
  const [status, setStatus] = useState<Run>();
  const [bundle, setBundle] = useState<Bundle>();
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [observeError, setObserveError] = useState("");
  const [checkAgain, check] = useState(0);
  const [selection, select] = useState<EvidenceSelection>();
  const heading = useRef<HTMLHeadingElement>(null);
  const shiftFocus = useRef(false);
  const config = navigation.find(item => item.key === view)!;
  const baseline = baselinesOf(scenarios).find(row => row.scenario_version_id === baselineRef);
  const project = projects.find(p => p.project_version === baseline?.project_version) ?? projects[0];
  const options = optionsFor(scenarios, baseline);
  const active = options.filter(row => chosen.includes(row.scenario_version_id));
  const busy = submitBusy || (!observeError && !!ticket && (!status || status.status === "queued" || status.status === "running" ||
    (["succeeded", "partial"].includes(status.status) && !bundle)));
  const catalog = indexMetrics(metrics);

  useEffect(() => {
    const controller = new AbortController();
    const get = (path: string) => api(path, undefined, controller.signal);
    Promise.allSettled([get("projects"), get("scenarios"), get("metrics")]).then(([p, s, m]) => {
      if (controller.signal.aborted) return;
      const projects = p.status === "fulfilled" && Array.isArray(p.value) ? p.value as Project[] : [];
      const rows = s.status === "fulfilled" && Array.isArray(s.value) ? s.value as Scenario[] : [];
      const all = [...new Map([...projects.flatMap(project => project.demo_scenarios ?? []), ...rows].map(row => [row.scenario_version_id, row])).values()];
      const baseline = baselinesOf(all).find(row => row.scenario_version_id === "tanpa-proyek@1") ?? baselinesOf(all)[0];
      setProjects(projects); setScenarios(all);
      setBaseline(baseline?.scenario_version_id ?? "");
      choose(recommended(optionsFor(all, baseline)));
      setMetrics(m.status === "fulfilled" && Array.isArray(m.value) ? m.value as Metric[] : []);
      const gaps = [!projects.length && "proyek", !all.length && "versi skenario", m.status === "rejected" && "katalog formula",
        s.status === "rejected" && all.length > 0 && "riwayat versi tersimpan"].filter(Boolean);
      setLoadError(gaps.length ? "Layanan belum memuat " + gaps.join(", ") + "." : "");
      setLoading(false);
    });
    return () => controller.abort();
  }, [loadAgain]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      const saved: Ticket | null = raw ? JSON.parse(raw) : null;
      if (saved && typeof saved.run?.run_id === "string" && Array.isArray(saved.input?.scenario_version_ids) && typeof saved.input.baseline_ref === "string") {
        setTicket(saved); setStatus(saved.run);
      }
    } catch { /* A stale tab record can be replaced by a new run. */ }
  }, []);

  useEffect(() => {
    if (!ticket) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const path = runPath(ticket.run.run_id);
    const started = Date.now();
    async function observe() {
      try {
        const state = await api<Run>(path, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setStatus(state); setObserveError("");
        if (state.status === "queued" || state.status === "running") {
          if (Date.now() - started >= 120000) {
            setObserveError("Komputasi masih berjalan. Periksa status kembali untuk melanjutkan pemantauan.");
            return;
          }
          timer = setTimeout(observe, 900);
        } else if (state.status === "succeeded" || state.status === "partial") {
          const result = await api<Bundle>(path + "/comparison", undefined, controller.signal);
          if (!controller.signal.aborted) setBundle(result);
        }
      } catch (error) {
        if (!controller.signal.aborted) setObserveError(errorText(error));
      }
    }
    timer = setTimeout(observe, 950);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [ticket, checkAgain]);

  useEffect(() => {
    if (!shiftFocus.current) return;
    heading.current?.focus();
    shiftFocus.current = false;
  }, [view]);

  function navigate(next: View) {
    if (next === view) return;
    shiftFocus.current = true;
    setView(next);
  }

  async function submit(input: RunInput) {
    if (submitBusy) return;
    setSubmitBusy(true); setSubmitError("");
    try {
      const run = await api<Run>("runs", input);
      const pinned = { baseline_ref: input.baseline_ref, scenario_version_ids: input.scenario_version_ids };
      const next = { run, input: pinned };
      setBundle(undefined); setObserveError(""); setStatus(run); setTicket(next); saveTicket(next);
    } catch (error) { setSubmitError(errorText(error)); }
    finally { setSubmitBusy(false); }
  }

  function inspect(point: Point, ref?: string) {
    const trigger = document.activeElement;
    select({ point, ref, trigger: trigger instanceof HTMLElement ? trigger : undefined });
  }

  const depthOptions = active.filter(row => row.option_depth_lws_m !== null).length;
  const changedSelection = !!ticket && (!!baseline && baseline.scenario_version_id !== ticket.input.baseline_ref ||
    active.length !== ticket.input.scenario_version_ids.length - 1 ||
    active.some(row => !ticket.input.scenario_version_ids.includes(row.scenario_version_id)));

  return <div className="app-shell">
    <a href="#main-content" className="skip-link">Langsung ke isi</a>
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Anchor aria-hidden="true" size={24}/></span>
        <div><span>Sandbox</span><strong>Kendal</strong></div></div>
      <nav aria-label="Alur analisis">
        <Link href="/kondisi" className="nav-item">Dashboard Kabupaten</Link><span className="nav-caption">STUDI KASUS PELABUHAN</span>
        {navigation.map(({ key, label, icon: Icon }) => <button key={key} onClick={() => navigate(key)}
          aria-current={view === key ? "page" : undefined} className="nav-item"><Icon aria-hidden="true" size={18}/><span>{label}</span></button>)}
      </nav>
      <div className="sidebar-foot"><span className="signal"/><div><strong>Lingkungan simulasi</strong><small>Kontrak data v1</small></div></div>
    </aside>
    <div className="app-body">
      <header className="topbar"><div><Globe2 aria-hidden="true" size={17}/><span>{project?.location_ids.map(geoLabel).join(", ") || "Kabupaten Kendal"}</span></div>
        <span className="pill caution"><span className="signal"/> Data sintetis</span></header>
      <main className="content" id="main-content" tabIndex={-1}>
        <div className="view-heading">
          <div><p className="eyebrow"><Anchor size={15} aria-hidden="true"/> PROGRAM PELABUHAN KENDAL</p>
            <h1 ref={heading} tabIndex={-1}>{config.title}</h1><p className="lede">{config.summary}</p></div>
          {view === "compare" && <div className="heading-context" aria-label="Basis kalender dan harga">
            <span className="context-icon"><Layers3 size={21} aria-hidden="true"/></span><div><strong>{baseline ? `${baseline.start_year}–${baseline.end_year}` : "Kalender belum tersedia"}</strong>
              <small>{baseline ? scenarioPrice(baseline) : "Harga dasar menunggu data"}</small></div>
          </div>}
        </div>
        {loading && <p className="notice" role="status"><LoaderCircle className="spin" size={17}/> Memuat skenario dan katalog…</p>}
        {loadError && <div className="notice danger" role="alert"><CircleAlert size={17}/><span>{loadError}</span>
          <button className="btn" onClick={() => { setLoading(true); setLoadError(""); reload(n => n + 1); }}>Muat ulang</button></div>}

        {view === "compare" && <>
          <section className="panel compare-setup" aria-labelledby="setup-title">
            <div className="section-pad section-heading">
              <div><p className="eyebrow"><GitCompareArrows size={15}/> SET PERBANDINGAN</p><h2 id="setup-title">Opsi investasi</h2></div>
              <button className="btn primary" disabled={active.length === 0 || busy} onClick={() => baseline && void submit({
                baseline_ref: baseline.scenario_version_id, scenario_version_ids: [baseline.scenario_version_id, ...active.map(row => row.scenario_version_id)],
              })}>{busy ? <LoaderCircle size={17} className="spin"/> : <Play size={17}/>} Jalankan perbandingan</button>
            </div>
            <div className="setup-body">
              <div className="baseline-card">
                <p className="eyebrow">PEMBANDING UTAMA</p>
                <label>Versi tanpa proyek<select value={baselineRef} disabled={loading || busy || !baselinesOf(scenarios).length} onChange={e => {
                  const key = e.target.value; setBaseline(key);
                  choose(recommended(optionsFor(scenarios, scenarios.find(row => row.scenario_version_id === key))));
                }}><option value="" disabled>Pilih versi pembanding</option>
                  {baselinesOf(scenarios).map(row => <option value={row.scenario_version_id} key={row.scenario_version_id}>{row.label} · {row.scenario_version_id}</option>)}
                </select></label>
                <p className="muted">{baseline ? `Snapshot ${baseline.snapshot_id} · Seed ${baseline.seed}` : "Versi tanpa proyek belum tersedia."}</p>
              </div>
              <fieldset className="bare option-block" disabled={busy}>
                <legend>Pilih satu atau lebih opsi yang sepadan</legend>
                <div className="option-grid">{options.map(row => {
                  const checked = chosen.includes(row.scenario_version_id);
                  return <label className={"option" + (checked ? " selected" : "")} key={row.scenario_version_id}>
                    <input type="checkbox" checked={checked} disabled={!checked && active.length >= 11}
                      onChange={() => choose(previous => checked ? previous.filter(id => id !== row.scenario_version_id) : [...previous, row.scenario_version_id])}/>
                    <span><strong>{row.label}</strong><small>{row.scenario_version_id}</small></span>
                  </label>;
                })}</div>
                {!options.length && <p className="muted">Opsi dengan versi pembanding, kalender, harga, snapshot, dan seed yang sama belum tersedia.</p>}
              </fieldset>
            </div>
            <div className="setup-footer"><strong>{active.length} opsi aktif</strong>{depthOptions > 0 && <span>{depthOptions} opsi dengan kedalaman Tahap 2</span>}
              {changedSelection && bundle && <span>Pilihan berubah. Hasil di bawah memakai input run terakhir.</span>}</div>
          </section>
          {!ticket && !loading && !submitError && <div className="ready-banner">
            <span className="context-icon"><ScanEye size={21}/></span><div><strong>Siap menelaah opsi terpilih</strong>
              <p>Hasil akan memuat deret kalender, gap pendanaan, dan lima dimensi keputusan.</p></div>
          </div>}
        </>}

        {submitError && <p className="notice danger" role="alert"><CircleAlert size={17}/> {submitError}</p>}
        {status && (view === "compare" || !bundle) && <RunNotice state={status} observeError={observeError} loadingResult={!bundle}
          retry={() => ticket && void submit({ ...ticket.input, retry_of: status.run_id })}
          recheck={() => { setObserveError(""); check(n => n + 1); }} busy={submitBusy}/>}
        {view === "proposal" && <Proposal projects={projects} scenarios={scenarios} onSave={row =>
          setScenarios(prior => [...prior.filter(p => p.scenario_version_id !== row.scenario_version_id), row])}/>}
        {view === "compare" && bundle && <Results key={bundle.run_id} bundle={bundle} catalog={catalog} inspect={inspect}/>}
        {view === "impact" && (bundle ? <Results key={bundle.run_id} bundle={bundle} catalog={catalog} inspect={inspect} impact/>
          : <Empty go={() => navigate("compare")}>Jalankan perbandingan untuk melihat seri dampak dan paparan.</Empty>)}
        {view === "evidence" && <Evidence bundle={bundle} catalog={catalog} scenarios={scenarios} inspect={inspect}/>}
        {view === "downloads" && <Exports bundle={bundle} run={status}/>}
        <footer className="main-footer"><span>Simulator Ekonomi Daerah Kabupaten Kendal</span><span>Hasil simulasi untuk pengujian dan telaah metode.</span></footer>
      </main>
    </div>
    {selection && <EvidenceDrawer selection={selection} catalog={catalog} scenarios={bundle?.scenarios ?? scenarios} onClose={() => select(undefined)}/>}
  </div>;
}

function Empty({ children, go }: { children: ReactNode; go: () => void }) {
  return <div className="empty"><p>{children}</p><button className="btn primary" onClick={go}>Buka perbandingan <ArrowRight size={16}/></button></div>;
}

function RunNotice({ state, observeError, loadingResult, retry, recheck, busy }: {
  state: Run; observeError: string; loadingResult: boolean; retry: () => void; recheck: () => void; busy: boolean;
}) {
  const inProgress = state.status === "queued" || state.status === "running";
  const requiresWait = ["succeeded", "partial"].includes(state.status) && loadingResult;
  return <div className={"run-notice notice " + (state.status === "failed" || observeError ? "danger" : state.status === "partial" ? "warning" : "")}>
    <div className="run-status" role={state.status === "failed" || observeError ? "alert" : "status"}>
      {inProgress && !observeError ? <LoaderCircle className="spin" size={19}/> : <CircleAlert size={19}/>}
      <div><strong>{statusLabel(state.status)}</strong><p>
        {observeError || (state.status === "failed" ? state.error?.message ?? "Layanan melaporkan pekerjaan gagal." :
          state.status === "partial" ? "Sebagian indikator masih memiliki kesenjangan bukti." : requiresWait ? "Memuat paket hasil…" :
          inProgress ? "Layanan sedang memproses versi yang dipatok." : "Paket hasil siap ditelaah.")}
      </p><small>{state.run_id} · Percobaan {state.attempt}</small></div>
    </div>
    {observeError && <button className="btn" onClick={recheck}><RotateCw size={17}/> Periksa status lagi</button>}
    {state.status === "failed" && <button className="btn" disabled={busy} onClick={retry}><RotateCw size={17}/> Coba ulang input yang sama</button>}
  </div>;
}
