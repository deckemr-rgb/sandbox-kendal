"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { Activity, ArrowDownToLine, ArrowUpRight, Building2, ChartNoAxesCombined, Compass, GitFork, Leaf, MapPin, Play, UsersRound } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { horizons, initial, metrics, project, sectors, validate, zero, type Dimension, type Geography, type ProjectInput } from "./projection";

const WilayahMap = dynamic(() => import("./map").then(module => module.WilayahMap), { ssr: false,
  loading: () => <div className="kw-map-frame"><p className="kw-map-message">Memuat peta wilayah…</p></div> });
const icons = { social: UsersRound, economy: ChartNoAxesCombined, environment: Leaf, spillover: GitFork };
const storageKey = "kendal.county.simulation.v1";
const dimensions = Object.keys(metrics) as Dimension[];
const idFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const numbers = [
  ["capex", "Investasi awal · Rp miliar", 0, 1e9],
  ["jobs", "Pekerja operasi lokal · FTE", 0, 1e9],
  ["valueAdded", "Nilai tambah langsung per tahun · Rp miliar", 0, 1e9],
  ["procurement", "Belanja pemasok per tahun · Rp miliar", 0, 1e9],
  ["localSpend", "Belanja ke pemasok Kendal · %", 0, 100],
  ["supplierValueAdded", "Porsi nilai tambah pemasok · %", 0, 100],
  ["emissions", "Emisi operasi kotor per tahun · tCO₂e", 0, 1e9],
  ["mitigation", "Pengurangan emisi · %", 0, 100],
  ["area", "Luas tapak · ha", 0, 1e9],
  ["radius", "Radius interaksi · km", 1, 80],
] as const;
const labels = { social: "FTE-tahun", economy: "Rp miliar", environment: "tCO₂e", spillover: "Rp miliar" };
const format = (n: number) => n !== 0 && Math.abs(n) < .01 ? "<0,01" : idFormat.format(n);

export function Kabupaten() {
  const [geo, setGeo] = useState<Geography>();
  const [geoError, setGeoError] = useState("");
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState(initial);
  const [pinned, setPinned] = useState<ProjectInput>();
  const [example, setExample] = useState(true);
  const [siteDistrict, setSiteDistrict] = useState("");
  const [level, setLevel] = useState<"kecamatan" | "desa">("kecamatan");
  const [filterDistrict, setFilterDistrict] = useState("");
  const [selected, setSelected] = useState("");
  const [dimension, setDimension] = useState<Dimension>("social");
  const [horizon, setHorizon] = useState(5);
  const [formError, setFormError] = useState("");
  const [selectedBand, setSelectedBand] = useState<"dasar" | "tahan">("dasar");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/wilayah-data/indeks", { signal: controller.signal }).then(async resp => {
      if (!resp.ok) throw new Error("Indeks wilayah Kendal belum tersedia. Periksa Atlas lokal.");
      const data = await resp.json() as Geography;
      if (controller.signal.aborted) return;
      const fallback = data.desa.find(row => row.districtId === data.kecamatan.find(district => district.nama === "Sukorejo")?.id) ?? data.desa[0];
      let starting = { ...initial, villageId: fallback.id };
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved) {
          const value = JSON.parse(saved) as ProjectInput;
          if (!validate(value, data)) {
            starting = value;
            setExample(false);
          }
        }
      } catch { /* A new example can still be opened. */ }
      const site = data.desa.find(row => row.id === starting.villageId)!;
      setGeo(data);
      setDraft(starting);
      setPinned(starting);
      setSiteDistrict(site.districtId);
      setFilterDistrict(site.districtId);
      setSelected(site.districtId);
      setGeoError("");
    }).catch(error => {
      if (!controller.signal.aborted) setGeoError(error instanceof Error ? error.message : "Indeks wilayah gagal dimuat.");
    });
    return () => controller.abort();
  }, [reload]);

  const run = useMemo(() => {
    if (!geo || !pinned) return undefined;
    const model = selectedBand === "dasar" ? pinned : {
      ...pinned, jobs: pinned.jobs * .8, valueAdded: pinned.valueAdded * .8,
      localSpend: pinned.localSpend * .8, mitigation: pinned.mitigation * .5,
    };
    return project(model, geo, pinned.startYear + horizon - 1);
  }, [geo, pinned, horizon, selectedBand]);
  const site = useMemo<[number, number] | undefined>(() => run && [run.site.centroidLon, run.site.centroidLat], [run]);
  const rows = level === "kecamatan" ? run?.districts : run?.villages;
  const table = (rows ?? []).filter(row => level === "kecamatan" || !filterDistrict || ("districtId" in row && row.districtId === filterDistrict))
    .sort((a, b) => b.values[dimension] - a.values[dimension] || a.nama.localeCompare(b.nama, "id"));
  const picked = rows?.find(row => row.id === selected);
  const selectedMetric = metrics[dimension];
  const unsaved = pinned && Object.keys(draft).some(key => draft[key as keyof ProjectInput] !== pinned[key as keyof ProjectInput]);

  function write<K extends keyof ProjectInput>(key: K, value: ProjectInput[K]) {
    setDraft(prior => ({ ...prior, [key]: value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!geo) return;
    const error = validate(draft, geo);
    setFormError(error ?? "");
    if (error) return;
    const next = { ...draft, name: draft.name.trim() };
    const point = geo.desa.find(row => row.id === next.villageId)!;
    setExample(false);
    setPinned(next);
    setDraft(next);
    setSelectedBand("dasar");
    setFilterDistrict(point.districtId);
    setSelected(level === "desa" ? point.id : point.districtId);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Run remains visible in this tab. */ }
  }

  function chooseRegion(id: string) {
    setSelected(id);
    if (level === "desa" && geo) setFilterDistrict(geo.desa.find(row => row.id === id)?.districtId ?? "");
    if (level === "kecamatan") setFilterDistrict(id);
  }

  function changeLevel(next: "kecamatan" | "desa") {
    setLevel(next);
    if (next === "desa") {
      const district = filterDistrict || run?.site.districtId || "";
      setFilterDistrict(district);
      setSelected(run?.site.districtId === district ? run.site.id : geo?.desa.find(row => row.districtId === district)?.id ?? "");
    } else {
      setSelected(filterDistrict || run?.site.districtId || "");
    }
  }

  function download() {
    if (!run || !pinned) return;
    const output = {
      status: example ? "contoh_sintetis" : "simulasi_berdasarkan_input",
      method: "kendal-county-screening-v1", variant: selectedBand, horizon,
      geography: "Batas BIG 2026, disajikan melalui Atlas Kendal",
      counterfactual: "Tanpa tambahan aktivitas dari proyek pada kalender yang sama",
      baselineIncrement: zero(), units: Object.fromEntries(dimensions.map(key => [key, metrics[key].unit])),
      assumptions: pinned, results: run,
      limitations: ["Bobot jarak lurus, tanpa data arus komuter dan jaringan pemasok.",
        "Dampak di luar Kendal, efek terinduksi, kualitas air/udara, paparan dan penggusuran belum dihitung."],
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "simulasi-investasi-kendal-" + run.year + ".json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <div className="kw">
    <header className="kw-top"><div className="kw-brand"><span><Compass size={24}/></span><div><strong>Sandbox Kendal</strong><small>Dashboard investasi Pemda</small></div></div>
      <Link href="/pelabuhan" className="kw-case">Studi kasus pelabuhan <ArrowUpRight size={15}/></Link>
    </header>
    <main className="kw-main" id="main-content">
      <section className="kw-hero">
        <div><h1>Dampak investasi Kendal</h1><p>Bandingkan kondisi dengan dan tanpa proyek. Telusuri lokasi manfaat dan beban dari tingkat kabupaten hingga desa.</p></div>
        <div className="kw-coverage"><Building2 size={21}/><span><strong>{geo?.kecamatan.length ?? "–"}</strong> kecamatan</span><span><strong>{geo?.desa.length ?? "–"}</strong> desa/kelurahan</span></div>
      </section>
      <div className="kw-layout">
        <form className="kw-panel kw-form" onSubmit={submit}>
          <div className="kw-form-heading"><MapPin size={21}/><h2>Usulan investasi</h2></div>
          <fieldset className="kw-form-fields" disabled={!geo}>
          <label>Nama proyek<input value={draft.name} maxLength={120} required onChange={e => write("name", e.target.value)}/></label>
          <label>Sektor investasi<select value={draft.sector} onChange={e => write("sector", e.target.value as ProjectInput["sector"])}>
            {Object.entries(sectors).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
          <label>Kecamatan tapak<select disabled={!geo} value={siteDistrict} onChange={e => { setSiteDistrict(e.target.value); write("villageId", ""); }}>
            <option value="">Pilih kecamatan</option>{geo?.kecamatan.map(row => <option key={row.id} value={row.id}>{row.nama}</option>)}</select></label>
          <label>Desa atau kelurahan tapak<select required disabled={!siteDistrict} value={draft.villageId} onChange={e => write("villageId", e.target.value)}>
            <option value="">Pilih desa/kelurahan</option>{geo?.desa.filter(row => row.districtId === siteDistrict)
              .map(row => <option key={row.id} value={row.id}>{row.nama}</option>)}</select></label>
          <div className="kw-fields">
            <label>Awal operasi<input type="number" min={2026} max={2100} required value={Number.isNaN(draft.startYear) ? "" : draft.startYear} onChange={e => write("startYear", e.target.valueAsNumber)}/></label>
            <label>Umur operasi · tahun<input type="number" min={1} max={50} required value={Number.isNaN(draft.life) ? "" : draft.life} onChange={e => write("life", e.target.valueAsNumber)}/></label>
          </div>
          <details className="kw-assumptions"><summary>Asumsi proyek</summary>
            <div className="kw-fields">{numbers.map(([key, label, min, max]) => <label key={key}>{label}
              <input type="number" min={min} max={max} step="any" required value={Number.isNaN(draft[key]) ? "" : draft[key]} onChange={e => write(key, e.target.valueAsNumber)}/>
            </label>)}</div>
            <p>Nilai awal adalah contoh. Ganti dengan data usulan dan gunakan basis harga yang sama.</p>
          </details>
          </fieldset>
          {unsaved && <p className="kw-warning" role="status">Input berubah. Peta dan tabel masih menampilkan simulasi terakhir.</p>}
          {formError && <p className="kw-warning" role="alert">{formError}</p>}
          {geoError && <div className="kw-warning" role="alert">{geoError} <button type="button" onClick={() => setReload(value => value + 1)}>Muat ulang</button></div>}
          <button className="kw-primary" disabled={!geo}><Play size={16}/> Proyeksikan dampak</button>
        </form>
        <div className="kw-results">
          <section className="kw-panel kw-report">
            <div className="kw-result-heading"><div><span className="kw-state">{example ? "Contoh sintetis" : "Simulasi berdasarkan input"}</span>
              <h2>{pinned?.name ?? "Peta dampak investasi"}</h2>
              {pinned && run && <p>{sectors[pinned.sector]} · {run.site.kind} {run.site.nama} · {run.year}</p>}</div>
              <button className="kw-secondary" type="button" disabled={!run} onClick={download}><ArrowDownToLine size={16}/> Unduh JSON</button>
            </div>
            <div className="kw-metrics" aria-label="Dimensi dampak">{dimensions.map(key => {
              const Icon = icons[key];
              return <button key={key} type="button" aria-pressed={key === dimension} aria-label={metrics[key].label} onClick={() => setDimension(key)}>
                <span><Icon size={16} style={{ color: metrics[key].color }}/>{metrics[key].label}</span>
                <strong>{run ? format(run.county[key]) : "—"}</strong><small>{metrics[key].unit}</small>
              </button>;
            })}</div>
            <div className="kw-map-options">
              <label>Cakupan peta<select value={level} onChange={e => changeLevel(e.target.value as typeof level)}>
                <option value="kecamatan">Kecamatan</option><option value="desa">Desa dan kelurahan</option></select></label>
              <label>Tahun operasi<select value={horizon} onChange={e => setHorizon(Number(e.target.value))}>
                {horizons.map(year => <option key={year} value={year}>Tahun ke-{year}</option>)}</select></label>
              <label>Kondisi uji<select value={selectedBand} onChange={e => setSelectedBand(e.target.value as typeof selectedBand)}>
                <option value="dasar">Sesuai input</option><option value="tahan">Penyerapan lokal dan mitigasi melemah</option></select></label>
            </div>
            <WilayahMap level={level} rows={rows ?? []} dimension={dimension} chosen={selected} site={site} onSelect={chooseRegion}/>
            <div className="kw-map-note">Warna menunjukkan perubahan yang diproyeksikan pada tahun terpilih. Ketinggian peta mengikuti relief medan.</div>
          </section>
          {run && <section className="kw-panel kw-breakdown" aria-labelledby="kw-breakdown">
            <div className="kw-result-heading"><div><h2 id="kw-breakdown">{selectedMetric.title}</h2><p>Perubahan dibanding kondisi tanpa proyek · {selectedMetric.unit} · {run.year}</p></div>
              {level === "desa" && <label>Filter kecamatan<select value={filterDistrict} onChange={e => { setFilterDistrict(e.target.value); setSelected(""); }}>
                <option value="">Semua kecamatan</option>{geo?.kecamatan.map(row => <option key={row.id} value={row.id}>{row.nama}</option>)}</select></label>}</div>
            <div className="kw-highlight"><span>{picked?.nama ?? "Kabupaten Kendal"}</span><strong>{format(picked?.values[dimension] ?? run.county[dimension])} {selectedMetric.unit}</strong>
              <small>Akumulasi kabupaten sampai tahun terpilih: {format(run.cumulative[dimension])} {labels[dimension]}</small></div>
            <div className="kw-table"><table><thead><tr><th scope="col">Wilayah</th><th scope="col">Delta ({selectedMetric.unit})</th></tr></thead>
              <tbody>{table.map(row => <tr key={row.id} data-selected={row.id === selected}>
                <td><button type="button" aria-pressed={row.id === selected} onClick={() => chooseRegion(row.id)}>{row.nama}</button></td><td>{format(row.values[dimension])}</td>
              </tr>)}</tbody></table></div>
          </section>}
          {pinned && run && <section className="kw-panel kw-policy">
            <div className="kw-form-heading"><Activity size={21}/><h2>Pertimbangan kebijakan</h2></div>
            <ul><li><strong>Tenaga kerja dan pemasok.</strong> Verifikasi target {format(pinned.jobs)} FTE lokal serta pembelian dari pemasok Kendal. Gunakan data komuter dan daftar pemasok untuk memeriksa sebaran manfaat.</li>
              <li><strong>Tapak dan beban lingkungan.</strong> Tinjau kesesuaian ruang untuk {format(pinned.area)} ha di {run.site.nama}. Konfirmasi inventaris emisi, pengendalian, risiko kawasan dan dokumen lingkungan berdasarkan data tapak.</li>
              <li><strong>Pembiayaan.</strong> Usulan mencatat investasi awal Rp {format(pinned.capex)} miliar. Pemeriksaan pembiayaan memerlukan jadwal kas serta sumber dana yang terverifikasi.</li></ul>
            {selectedBand === "tahan" && <p className="kw-warning">Uji ini menurunkan pekerjaan, nilai tambah langsung dan porsi belanja lokal masing-masing 20% dari input. Efektivitas mitigasi emisi menjadi separuh.</p>}
            <details><summary>Metode, sumber, dan batas proyeksi</summary>
              <p>Pembanding mengikuti kalender yang sama dengan tambahan aktivitas proyek nol. Pekerjaan dan manfaat pemasok dialokasikan dengan bobot jarak lurus ke titik perwakilan desa dalam radius input. Nilai tambah langsung dan total emisi operasi ditempatkan di tapak. Penempatan emisi menunjukkan sumber pelepasan. Pemetaan paparan kesehatan, kualitas air, banjir dan habitat memerlukan data serta pemodelan tersendiri.</p>
              <p>Nilai tambah pemasok = belanja pemasok × porsi lokal × rasio nilai tambah. Dampak terinduksi dari konsumsi rumah tangga dan kebocoran lintas kabupaten belum dihitung. Proyeksi operasi memakai parameter tetap selama umur proyek. Mesin berbasis asumsi ini belum memakai ML terkalibrasi untuk inferensi desa.</p>
              <p>Batas dan kode BIG melalui Atlas Kendal. Medan GEDTM30 v1.2 OpenGeoHub · CC BY 4.0. Statistik pembanding yang dapat dipakai untuk kalibrasi tersedia di <a href="https://kendalkab.bps.go.id/id/publication/2026/02/27/61419e6430e382c6572419d2/kabupaten-kendal-dalam-angka-2026.html">BPS Kendal</a>.</p>
            </details>
          </section>}
        </div>
      </div>
    </main>
  </div>;
}
