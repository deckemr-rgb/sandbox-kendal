"use client";

import { ArrowDownToLine, ArrowRight, Database, FolderOpen, Layers3, MapPin, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { areaName, AssetForm, type Editing } from "./asset-form";
import { api, draftFrom, number, PortfolioError, post, request, short, vintageDate,
  type Computed, type Draft, type Facility, type Job, type Policy, type Project, type Recommendation, type Snapshot, type State, type Version } from "./contract";
import { draftKey, pendingKey } from "./scenario";
import { RegionalMap } from "./spatial";
import { PortfolioResults } from "./results";

const route = "/atlas/simulasi/portofolio";
const address = (id:string) => route + "?versi=" + encodeURIComponent(id);
const sections = [
  {id:"pf-impact",label:"Hasil dan peta"}, {id:"pf-projects",label:"Proyek dan fasilitas"},
  {id:"pf-baseline",label:"Data dasar"}, {id:"pf-history",label:"Riwayat"},
] as const;
type Section = typeof sections[number]["id"];
function sectionFromHash(fallback:Section):Section {
  const hash = window.location.hash.slice(1);
  if (hash==="peta-dampak" || hash==="pf-results" || hash==="pf-decision") return "pf-impact";
  return sections.find(item=>item.id===hash)?.id ?? fallback;
}
function errorText(error:unknown) { return error instanceof Error ? error.message : "Permintaan gagal. Periksa koneksi layanan."; }
function meta(value:unknown):string {
  if (Array.isArray(value)) return value.map(meta).join(", ");
  if (value && typeof value === "object") return Object.entries(value).map(([key,v])=>key+" · "+meta(v)).join(" / ");
  return String(value ?? "—");
}
function Source({snapshot}:{snapshot:Snapshot}) {
  const coverage = snapshot.coverage ?? {};
  return <div className="pf-source">
    <div className="pf-source-main"><Database size={20}/><div><strong>Produk domestik regional bruto Kendal {snapshot.year}</strong>
      <p>{number(snapshot.baseline)} miliar rupiah pada harga tahun 2010{snapshot.revision && " · "+snapshot.revision}</p></div></div>
    {snapshot.status && <p className="pf-note">Status cakupan · {snapshot.status}{snapshot.years?.length ? " · "+snapshot.years.join(", ") : ""}</p>}
    <details><summary>Bukti sumber dan cakupan</summary><dl>
      <dt>Wilayah · tahun observasi</dt><dd>{snapshot.region_code} · {snapshot.year}</dd>
      <dt>Rilis sumber</dt><dd>{vintageDate(snapshot.published_at)}</dd>
      <dt>Batas rilis yang dipakai</dt><dd>{snapshot.cutoff ? vintageDate(snapshot.cutoff) : "Seluruh edisi dalam paket"}</dd>
      {snapshot.source_title && <><dt>Judul sumber</dt><dd>{snapshot.source_title}</dd></>}
      {snapshot.pointer && <><dt>Letak observasi</dt><dd>{snapshot.pointer}</dd></>}
      <dt>Pengamatan dalam paket data</dt><dd>{number(snapshot.observations)}{snapshot.package_observations!=null && " dari "+number(snapshot.package_observations)+" pada paket sumber"}</dd>
      {([["filled","Sel terisi"],["partial","Sel parsial"],["missing","Sel kosong"],["total","Jumlah sel"]] as const).map(([key,name])=>coverage[key]!=null && <div className="pf-dl-row" key={key}><dt>{name}</dt><dd>{number(coverage[key])}</dd></div>)}
      {coverage.groups != null && <><dt>Kelompok indikator</dt><dd>{meta(coverage.groups)}</dd></>}
      {coverage.reason && <><dt>Keterangan cakupan</dt><dd>{coverage.reason}</dd></>}
      <dt>Pengenal data sumber</dt><dd><code>{snapshot.snapshot_id}</code></dd>
      <dt>Pengumpulan data oleh Opini</dt><dd><code>{snapshot.job_id}</code></dd>
      <dt>Sidik berkas sumber</dt><dd><code>{snapshot.manifest_sha256}</code></dd>
    </dl>{!!snapshot.revisions?.length && <div className="pf-scroll"><table><caption>Perubahan antaredisi (Rp miliar)</caption>
      <thead><tr><th>Tahun</th><th>Edisi awal</th><th>Edisi terpilih</th><th>Selisih</th></tr></thead><tbody>{snapshot.revisions.map(row=><tr key={row.year}>
        <th>{row.year}</th><td>{number(row.previous)} · {vintageDate(row.previous_release)}</td><td>{number(row.current)} · {vintageDate(row.current_release)}</td><td>{number(row.delta)}</td></tr>)}</tbody></table></div>}
      {!!snapshot.issues?.length && <details><summary>Masalah sumber per tabel ({snapshot.issues.length})</summary><ul className="pf-gaps">
        {snapshot.issues.map((issue,i)=><li key={i}>{issue.source} · {issue.status} · {issue.detail}</li>)}</ul></details>}
      {/^https?:\/\//i.test(snapshot.source_url) && <a href={snapshot.source_url} target="_blank" rel="noreferrer">Buka sumber Badan Pusat Statistik ↗</a>}
      <div className="pf-actions">{[["observasi.csv","Observasi"],["sumber.csv","Daftar sumber"],["cakupan.csv","Matriks cakupan"],["laporan.md","Laporan pengumpulan"],["manifest.json","Manifest"]].map(([file,title])=>
        <a key={file} href={api+"/snapshots/"+encodeURIComponent(snapshot.snapshot_id)+"/files/"+file} download={file}>{title}</a>)}</div></details>
  </div>;
}
export function PortfolioWorkspace() {
  const [state,setState] = useState<State|null>(null);
  const [draft,setDraft] = useState<Draft>(draftFrom(null));
  const [parent,setParent] = useState<Version|null>(null);
  const [archive,setArchive] = useState<Version|null>(null);
  const [editing,setEditing] = useState<Editing|null>(null);
  const [preview,setPreview] = useState<Computed|null>(null);
  const [section,setSection] = useState<Section>("pf-impact");
  const initialSection = useRef<Section>("pf-impact");
  const navigation = useRef<HTMLElement>(null);
  function go(target:Section) {
    if (window.location.hash!=="#"+target) window.history.pushState(null,"","#"+target);
    setSection(target);
    navigation.current?.scrollIntoView({block:"start"});
  }
  useEffect(()=>{
    const restore = ()=>setSection(sectionFromHash(initialSection.current));
    window.addEventListener("hashchange",restore);
    window.addEventListener("popstate",restore);
    return ()=>{window.removeEventListener("hashchange",restore);window.removeEventListener("popstate",restore);};
  },[]);
  useEffect(()=>{
    if (state && section==="pf-impact" && window.location.hash==="#peta-dampak") {
      document.getElementById("peta-dampak")?.scrollIntoView({block:"start"});
    }
  },[state,section]);
  const [job,setJob] = useState<Job|null>(null);
  const [jobError,setJobError] = useState("");
  const [starting,setStarting] = useState(false);
  const [cutoff,setCutoff] = useState("");
  const [loadError,setLoadError] = useState("");
  const [reload,setReload] = useState(0);
  const [jobRetry,setJobRetry] = useState(0);
  const [action,setAction] = useState<"preview"|"commit"|"replay"|null>(null);
  const [error,setError] = useState("");
  const [conflict,setConflict] = useState(false);
  const [notice,setNotice] = useState("");
  const [year,setYear] = useState<number|null>(null);
  const pending = useRef<AbortController|null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const setFresh = useCallback((fresh:State)=>{
    setState(fresh);setParent(fresh.head);setJob(fresh.collection ?? null);
    let next = draftFrom(fresh.head,fresh.snapshots[0]?.snapshot_id);
    if (!new URLSearchParams(window.location.search).has("versi")) {
      const stored = sessionStorage.getItem(draftKey);
      if (stored) {
        const saved = JSON.parse(stored);
        next = {...saved.draft, snapshot_id:saved.draft.snapshot_id || next.snapshot_id};
        if (saved.parent !== (fresh.head?.id ?? null)) {
          setConflict(true);
          setNotice("Versi aktif berubah sejak draf ini dibuat. Tinjau draf sebelum memulai lagi dari versi aktif.");
        }
      }
      const incoming = sessionStorage.getItem(pendingKey);
      if (incoming) {
        const selection: Project | {project:Project; facilities:Facility[]} = JSON.parse(incoming);
        const project = "project" in selection ? selection.project : selection;
        const observed = fresh.snapshots.find(s=>s.snapshot_id===next.snapshot_id);
        const assumeConstant = !stored && !fresh.head && observed && project.simulation!.selected_year>observed.year;
        if (assumeConstant) next = {...next, baseline_policy:"constant_real"};
        if ("project" in selection) {
          const known = new Set(next.facilities.map(item=>item.id));
          next = {...next, facilities:[...next.facilities,...selection.facilities.filter(item=>!known.has(item.id))]};
        }
        next = {...next, projects:[...next.projects.filter(row => row.id !== project.id), project]};
        sessionStorage.setItem(draftKey, JSON.stringify({parent: stored ? JSON.parse(stored).parent : fresh.head?.id ?? null, draft:next}));
        sessionStorage.removeItem(pendingKey);
        setYear(project.simulation!.selected_year);
        setNotice(project.name + " masuk ke draf portofolio." + (assumeConstant ? " Sebagai pembanding, simulasi menggunakan nilai ekonomi riil tahun "+observed.year+". Asumsi ini dapat diubah pada dasar perhitungan." : ""));
      }
    }
    const isArchive = new URLSearchParams(window.location.search).has("versi");
    initialSection.current = isArchive ? "pf-impact" : sessionStorage.getItem(draftKey) ? "pf-projects"
      : fresh.head ? "pf-impact" : "pf-baseline";
    setSection(sectionFromHash(initialSection.current));
    setDraft(next);
  },[]);
  useEffect(()=>{
    const controller = new AbortController();
    const id = new URLSearchParams(window.location.search).get("versi");
    setLoadError("");
    Promise.all([request<State>("/state",{signal:controller.signal}),id ? request<Version>("/versions/"+encodeURIComponent(id),{signal:controller.signal}) : Promise.resolve(null)])
      .then(([fresh,old])=>{if (!controller.signal.aborted) {setFresh(fresh);setArchive(old);}})
      .catch(err=>{if (!controller.signal.aborted) setLoadError(errorText(err));});
    return ()=>{controller.abort();pending.current?.abort();};
  },[reload,setFresh]);
  useEffect(()=>{
    if (!job || !["queued","running","pending"].includes(job.status)) return;
    const controller = new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function check(id:string) {
      try {
        const visited = await request<Job>("/collections/"+encodeURIComponent(id),{signal:controller.signal});
        if (controller.signal.aborted) return;
        if (["queued","running","pending"].includes(visited.status)) {timer=setTimeout(()=>void check(id),1500);return;}
        if (visited.snapshot_id) {
          const fresh = await request<State>("/state",{signal:controller.signal});
          if (controller.signal.aborted) return;
          setState(fresh);
          setDraft(prev=>prev.snapshot_id ? prev : {...prev,snapshot_id:visited.snapshot_id!});
        }
        setJob(visited);
      } catch (err) {if (!controller.signal.aborted) setJobError(errorText(err));}
    }
    timer=setTimeout(()=>void check(job.id),600);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[job,jobRetry]);
  useEffect(()=>{if (editing) {formRef.current?.scrollIntoView({block:"start"});formRef.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus({preventScroll:true});}},[editing]);

  function modify(next:Draft) {
    try {
      const previous = sessionStorage.getItem(draftKey);
      sessionStorage.setItem(draftKey, JSON.stringify({parent:previous ? JSON.parse(previous).parent : parent?.id ?? null, draft:next}));
    } catch { setError("Penyimpanan draf di tab ini gagal."); return; }
    pending.current?.abort(); setAction(null);setPreview(null);setNotice("");setError("");setDraft(next);
  }
  function openEditor(next:Editing) {
    go("pf-projects");
    pending.current?.abort();setAction(null);setNotice("");setError("");setEditing(next);
  }
  function saveAsset(asset:Project|Facility) {
    if (!editing) return;
    if (editing.kind === "project") {
      const project = asset as Project;
      modify({...draft,projects:editing.asset ? draft.projects.map(row=>row.id === asset.id ? project : row) : [...draft.projects,project]});
    } else {
      const facility = asset as Facility;
      modify({...draft,facilities:editing.asset ? draft.facilities.map(row=>row.id === asset.id ? facility : row) : [...draft.facilities,facility]});
    }
    setEditing(null);go("pf-projects");setNotice("Perubahan diterapkan ke draf. Hitung dampak untuk memeriksa hasilnya.");
  }
  function choose(row:Recommendation, selectedYear:number) {
    const existing = draft.facilities.find(item=>item.id === row.facility_id);
    if (existing) {
      const next = {...draft,facilities:draft.facilities.map(item=>item.id === existing.id ? {...item,selected:!item.selected} : item)};
      modify(next);
      void calculate("preview",next);
    } else {
      const receivers = draft.projects.filter(p=>p.service?.id===row.service_id && p.start_year<=selectedYear && p.end_year>=selectedYear);
      const catchment = receivers[0]?.service?.catchment_id;
      const proposal:Facility = {id:row.facility_id,name:row.name,service_id:row.service_id,unit:row.unit,
        added_capacity:row.added_capacity ?? row.covered, selected:true, start_year:selectedYear,end_year:selectedYear,
        location:{area_id:catchment ?? "33.24"},source:row.reason ?? row.source};
      const next = {...draft,facilities:[...draft.facilities,proposal]};
      modify(next);
      void calculate("preview",next);
    }
  }
  async function collect() {
    setStarting(true);setJobError("");
    try { setJob(await request<Job>("/collections"+(cutoff ? "?cutoff="+encodeURIComponent(cutoff) : ""),post())); } catch (err) {setJobError(errorText(err));} finally {setStarting(false);}
  }
  async function calculate(mode:"preview"|"commit", composition:Draft=draft) {
    pending.current?.abort();const controller = new AbortController();pending.current=controller;
    setError("");setNotice("");setAction(mode);
    try {
      const options = {...post({...composition,parent_id:parent?.id ?? null}),signal:controller.signal};
      if (mode === "preview") {
        const data = await request<Computed>("/preview",options);
        if (!controller.signal.aborted) {setPreview(data);go("pf-impact");setNotice("Pratinjau selesai. Periksa hasil sebelum menyimpan versi.");}
      } else {
        const record = await request<Version>("/versions",options);
        if (controller.signal.aborted) return;
        sessionStorage.removeItem(draftKey);
        setParent(record);setDraft(draftFrom(record));setPreview(null);setState(s=>s && {...s,head:record,versions:[record,...s.versions.filter(item=>item.id!==record.id)]});
        initialSection.current="pf-impact";go("pf-impact");setNotice("Versi tersimpan dan menjadi portofolio aktif.");
      }
    } catch (err) {if (!controller.signal.aborted) {setError(errorText(err));setConflict(err instanceof PortfolioError && err.status===409);}}
    finally {if (!controller.signal.aborted) setAction(null);}
  }
  async function replay(record:Version) {
    setError("");setNotice("");setAction("replay");
    try {
      const result = await request<{matches:boolean}>("/versions/"+encodeURIComponent(record.id)+"/replay",post());
      setNotice(result.matches ? "Hash hasil hitung ulang cocok dengan arsip versi ini." : "Hash hitung ulang berbeda dari arsip. Hasil tersimpan tetap dapat dibaca.");
    } catch (err) {setError(errorText(err));} finally {setAction(null);}
  }
  const archived = !!archive;
  const record = archive ?? parent;
  const shown = archive ?? draft;
  const snapshot = state?.snapshots.find(row=>row.snapshot_id === shown.snapshot_id);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftFrom(parent,state?.snapshots[0]?.snapshot_id));
  const computed = archive ?? preview ?? parent;
  const resultMembers = archive ?? (preview ? draft : parent);
  const rows = computed?.result.annual ?? [];
  const selectedYear = resultMembers?.projects.find(p=>p.simulation)?.simulation?.selected_year;
  const resultYear = rows.find(row=>row.year===year)?.year
    ?? rows.find(row=>row.year===selectedYear && row.delta!=null)?.year
    ?? rows.filter(row=>row.delta!=null).at(-1)?.year ?? rows.at(-1)?.year;
  const comparison = resultYear == null ? undefined : computed?.facility_comparison?.[String(resultYear)];
  const isCollecting = starting || !!job && ["queued","running","pending"].includes(job.status);
  const locked = action === "commit" || action === "replay";
  const canChoose = !archived && !editing && !locked && (!!preview || !dirty);
  const sourceChanged = !!computed && (preview && !archived ? !!parent && (parent.snapshot_id!==draft.snapshot_id || parent.baseline_policy!==draft.baseline_policy)
    : !!record?.parent_id && state?.versions.find(item=>item.id===record.parent_id)?.snapshot_id !== record.snapshot_id);
  const versionNumber = (id:string) => {
    const index = state?.versions.findIndex(v=>v.id===id) ?? -1;
    return index<0 ? short(id) : "Versi "+(state!.versions.length-index);
  };
  const selectedCount = shown.facilities.filter(f=>f.selected).length;
  const status = archived ? "Arsip keputusan" : conflict ? "Draf perlu ditinjau" : editing ? "Mengisi proyek atau fasilitas"
    : dirty ? preview ? "Pratinjau · belum disimpan" : "Draf berubah · perlu dihitung" : preview ? "Pratinjau tanpa perubahan" : parent ? "Versi aktif tersimpan" : "Portofolio baru";
  return <div className="pf-workspace">
    <header className="pf-hero"><div><h1>Portofolio pembangunan</h1>
      <p>{state ? shown.projects.length+" proyek · "+selectedCount+" fasilitas terpilih"+(record ? " · "+versionNumber(record.id) : "") : "Kabupaten Kendal"}</p></div>
      {archived && <a className="pf-history-link" href={route}>Ke portofolio aktif <ArrowRight size={16}/></a>}</header>
    {loadError ? <div role="alert" className="pf-error">{loadError} <button onClick={()=>setReload(n=>n+1)}>Coba lagi</button> <a href={route}>Buka portofolio aktif</a></div> :
      !state ? <p role="status">Memuat data dan versi portofolio…</p> : <>
    <nav ref={navigation} aria-label="Navigasi portofolio" className="pf-section-nav">{sections.map(item=>
      <a key={item.id} href={"#"+item.id} aria-current={section===item.id?"page":undefined} onClick={event=>{
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {event.preventDefault();go(item.id);}
      }}>{item.label}</a>)}</nav>
    <section id="pf-decision" className="pf-command" aria-label="Tindakan portofolio">
      <div><strong>{status}</strong>
        {archived ? <p>{vintageDate(archive!.created_at)} · {versionNumber(archive!.id)}</p>
          : dirty && !preview ? <p>{parent ? "Peta menampilkan hasil tersimpan sampai draf ini dihitung." : "Hitung draf untuk melihat hasil pertama di peta."}</p>
          : preview && dirty ? <p>Periksa perubahan di peta, lalu simpan pilihan ini.</p>
          : !record && !draft.snapshot_id ? <p>Ambil data dasar Kendal untuk memulai simulasi.</p> : null}</div>
      {!archived && <div className="pf-actions">
        {editing && section!=="pf-projects" && <button onClick={()=>go("pf-projects")}>Kembali ke formulir</button>}
        <button className={!dirty && !editing ? "pf-primary":""} onClick={()=>openEditor({kind:"project"})} disabled={!!editing || locked}><Plus size={16}/>Tambah proyek utama</button>
        <button className={dirty && !preview ? "pf-primary":""} disabled={!draft.snapshot_id || !!action || !!editing || conflict} onClick={()=>calculate("preview")}>{action==="preview"?"Menghitung…":"Pratinjau dampak"}</button>
        {(dirty || !parent) && <button className={preview?"pf-primary":""} disabled={!draft.snapshot_id || !!action || !!editing || conflict} onClick={()=>calculate("commit")}>{action==="commit"?"Menyimpan…":"Hitung dan simpan versi"}</button>}
      </div>}
    </section>
    <div className="pf-message" aria-live="polite">{notice && <p className="pf-status">{notice}</p>}</div>
    {conflict && !error && <p className="pf-error">Versi induk draf telah berubah. <a href={route} onClick={()=>sessionStorage.removeItem(draftKey)}>Mulai draf baru dari versi aktif</a></p>}
    {error && <div role="alert" className="pf-error">{error}{conflict && <p><a href={route} onClick={()=>sessionStorage.removeItem(draftKey)}>Muat versi aktif dan mulai draf baru</a></p>}</div>}
    <div id="pf-impact" hidden={section!=="pf-impact"}>
    {!computed && <section className="pf-panel"><h2>Dampak ekonomi Kendal</h2><p>{draft.projects.length ? "Hitung pratinjau untuk melihat dampak proyek pada peta." : "Tambahkan proyek utama untuk membandingkan ekonomi Kendal dengan dan tanpa proyek."}</p></section>}
    {snapshot && !computed && <RegionalMap values={{}} projects={draft.projects} year={snapshot.year} snapshot={snapshot}/>}
    {computed && resultMembers && <PortfolioResults snapshot={state.snapshots.find(s=>s.snapshot_id===resultMembers.snapshot_id)} computed={computed} members={resultMembers} mode={archived ? "Hasil arsip" : preview ? "Pratinjau draf" : dirty ? "Hasil versi aktif sebelum perubahan draf" : "Hasil versi aktif"}
      year={resultYear ?? null} onYear={setYear} onChoose={canChoose ? choose : undefined} snapshotChanged={!!sourceChanged}/>}
    {comparison && <section className="pf-panel pf-facility-impact" aria-label="Perbandingan fasilitas">
      <h2>Berapa pengaruh fasilitas pada ekonomi Kendal?</h2>
      <p>{resultMembers?.facilities.filter(f=>f.selected).map(f=>f.name).join(", ")} · Tahun {resultYear}</p>
      <table><caption>Perubahan ekonomi terhadap kondisi tanpa proyek, dalam miliar rupiah pada harga tahun 2010</caption>
        <tbody>{[["Proyek utama saja",comparison.projects_only],["Dengan fasilitas terpilih",comparison.with_facilities],["Perubahan akibat pilihan fasilitas",comparison.difference]].map(([name,v])=><tr key={String(name)}><th scope="row">{name}</th><td>{v==null?"Belum dapat dihitung":number(v)}</td></tr>)}</tbody></table>
    </section>}</div>
    <section id="pf-baseline" hidden={section!=="pf-baseline"} className="pf-panel"><header className="pf-section-head"><div><p className="pf-eyebrow">Dasar perhitungan</p><h2>Kondisi awal ekonomi Kendal</h2></div>
      {!archived && <div className="pf-actions"><label>Batas tanggal publikasi (opsional)<input type="date" value={cutoff} onChange={e=>setCutoff(e.target.value)} disabled={isCollecting || locked}/></label>
        <button type="button" onClick={collect} disabled={isCollecting || locked}><Database size={16}/>{isCollecting ? "Mengumpulkan data…" : "Ambil data Badan Pusat Statistik"}</button></div>}</header>
      {!archived && job && <p className={job.status==="failed" ? "pf-error" : "pf-note"} role="status">Pengumpulan {short(job.id)} · {({running:"sedang berjalan",completed:"selesai",failed:"gagal",partial:"parsial"} as Record<string,string>)[job.status] ?? job.status}{job.message && " · "+job.message}</p>}
      {!archived && jobError && <p role="alert" className="pf-error">{jobError}{isCollecting && <button onClick={()=>{setJobError("");setJobRetry(n=>n+1);}}>Periksa lagi</button>}</p>}
      {state.snapshots.length ? <>
        {archived ? <p className="pf-note">Data dasar dan asumsi yang dipakai untuk menghitung versi ini.</p> : <div className="pf-fields pf-two">
          <label>Data dasar untuk simulasi<select value={draft.snapshot_id} disabled={locked} onChange={e=>modify({...draft,snapshot_id:e.target.value})}>{state.snapshots.map(row=><option value={row.snapshot_id} key={row.snapshot_id}>{row.year} · {row.cutoff ? "terbit hingga "+vintageDate(row.cutoff) : vintageDate(row.published_at)} · {short(row.snapshot_id)}</option>)}</select></label>
          <label>Ekonomi tanpa proyek pada tahun simulasi<select value={draft.baseline_policy} disabled={locked} onChange={e=>modify({...draft,baseline_policy:e.target.value as Policy})}><option value="observed_only">Observasi pada tahun tersedia</option><option value="constant_real">Gunakan nilai ekonomi riil tahun pengamatan terakhir</option></select></label></div>}
        {snapshot && <Source snapshot={snapshot}/>}
        
      </> : <p className="pf-empty">Belum ada snapshot. Jalankan pengumpulan untuk memeriksa observasi Kendal dan memilih dasar simulasi.</p>}
    </section>
    <section id="pf-projects" hidden={section!=="pf-projects"} className="pf-panel" aria-label="Komposisi portofolio"><header className="pf-section-head"><div><p className="pf-eyebrow">{archived ? "Anggota versi tersimpan" : "Draf keputusan"}</p><h2>Komposisi portofolio</h2></div>
      <Layers3 size={21} aria-hidden="true"/></header>
      {!shown.projects.length && !shown.facilities.length && <div className="portfolio-empty"><div><h3>{archived ? "Portofolio kosong" : "Pilih proyek pertama"}</h3>
        <p>{archived ? "Versi ini tersimpan tanpa proyek atau fasilitas." : "Gunakan hasil skenario yang sudah dihitung di Simulasi, atau masukkan lokasi, jadwal dan asumsi proyek baru di sini."}</p>
        {!archived && <a className="portfolio-open" href="/atlas/simulasi/klasik">Pilih skenario di simulasi <ArrowRight size={16}/></a>}</div>
        <figure><img src="/wilayah-data/visual/pesisir.webp" alt="Citra satelit pesisir Kaliwungu, Kendal"/><figcaption>Pesisir Kaliwungu · Copernicus Sentinel 2024–2025</figcaption></figure></div>}
      <div className="pf-assets">{[...shown.projects.map(value=>({kind:"project" as const,value})),...shown.facilities.map(value=>({kind:"facility" as const,value}))].map(({kind,value})=><article key={value.id}>
        <div><p className="pf-eyebrow">{kind==="project" ? (value as Project).kind : (value as Facility).selected ? "Fasilitas aktif" : "Opsi fasilitas"}</p>
          <h3>{value.name}</h3><p className="pf-note"><MapPin size={14}/>{value.location.area_id ? areaName(value.location.area_id) : [value.location.latitude,value.location.longitude].join(", ")} · {value.start_year}–{value.end_year}</p>
          {kind==="project" && value.simulation && <p className="pf-import">Hasil simulasi · Tahun pilihan {value.simulation.selected_year}<br/>
            {value.simulation.valuation==="portfolio_inputs" ? "Perhitungan menggunakan jadwal pembangunan dan jumlah muatan yang dapat dilayani setiap tahun." : "Perubahan nilai ekonomi proyek · "+(value.simulation.annual_delta[value.simulation.selected_year] == null ? "Belum tersedia" : number(value.simulation.annual_delta[value.simulation.selected_year]) + " miliar rupiah pada harga tahun " + value.simulation.price_base_year)}</p>}</div>
        {archived ? <details><summary>Asumsi tersimpan</summary><pre>{JSON.stringify(value,null,2)}</pre></details> : <div className="pf-actions">
          {!(kind==="project" && value.simulation) && <button type="button" disabled={locked || !!editing} onClick={()=>openEditor(kind==="project" ? {kind,asset:value as Project} : {kind,asset:value as Facility})}>Ubah {value.name}</button>}
          <button type="button" className="pf-remove" disabled={locked || !!editing} aria-label={"Keluarkan "+value.name+" dari draf"} onClick={()=>modify(kind==="project" ? {...draft,projects:draft.projects.filter(p=>p.id!==value.id)} : {...draft,facilities:draft.facilities.filter(p=>p.id!==value.id)})}>Keluarkan</button></div>}</article>)}</div>
      {!archived && <><div className="pf-actions">{(shown.projects.length > 0 || shown.facilities.length > 0) && <a className="portfolio-open" href="/atlas/simulasi/klasik">Pilih skenario di simulasi <ArrowRight size={15}/></a>}
        </div>
        {editing && <div ref={formRef}><AssetForm key={editing.kind+(editing.asset?.id ?? "new")} editing={editing} year={year ?? resultYear ?? snapshot?.year ?? new Date().getFullYear()} onCancel={()=>setEditing(null)} onSave={saveAsset}/></div>}
        {!draft.snapshot_id && <p className="pf-note">Anda bisa menyiapkan draf sekarang. <a href="#pf-baseline">Siapkan data Badan Pusat Statistik</a> untuk menghitung dampaknya.</p>}
</>}
    </section>
    {record && section==="pf-history" && <section className="pf-panel pf-verification"><h2>Pemeriksaan versi tersimpan</h2>
      <p>{versionNumber(record.id)} · {vintageDate(record.created_at)}</p><div className="pf-actions">
      {!archived && <a href={address(record.id)}><FolderOpen size={15}/>Buka arsip versi</a>}
      <a download={"portofolio-"+record.id+".json"} href={api+"/versions/"+encodeURIComponent(record.id)+"/export/json"}><ArrowDownToLine size={15}/>Unduh data perhitungan</a>
      <button disabled={!!action || !!editing} onClick={()=>replay(record)}>Uji hitung ulang</button></div></section>}
    <section className="pf-panel" id="pf-history" hidden={section!=="pf-history"}><header className="pf-section-head"><h2>Riwayat versi</h2><span className="pf-badge">{state.versions.length} versi</span></header>
      {state.versions.length ? <div className="pf-scroll"><table><thead><tr><th>Versi</th><th>Versi pembanding</th><th>Perubahan ekonomi</th><th>Tanggal simpan</th></tr></thead>
        <tbody>{state.versions.map(row=><tr key={row.id}><th><a title={row.id} href={address(row.id)}>{versionNumber(row.id)}</a>{state.head?.id===row.id && <small>Aktif</small>}</th>
          <td>{row.parent_id ? <a href={address(row.parent_id)}>{versionNumber(row.parent_id)}</a> : "Keadaan awal"}</td><td>{row.marginal_delta==null?"Belum dapat dibandingkan":number(row.marginal_delta)+" miliar rupiah"}{row.marginal_year && <small>{row.marginal_year}</small>}</td><td>{vintageDate(row.created_at)}</td></tr>)}</tbody></table></div> :
        <p className="pf-note">Versi akan tercatat setelah keputusan pertama disimpan.</p>}</section>
    </>}</div>;
}
