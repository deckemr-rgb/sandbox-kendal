"use client";

import { ChevronDown, Menu, X, Map, Layers3 } from "lucide-react";
import localFont from "next/font/local";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import wilayahAtlas from "./wilayah-atlas.json";
import "./atlas-shell.css";

const judul = localFont({
  src: [
    { path: "./fonts/source-serif-4-latin-opsz-normal.woff2", weight: "200 900", style: "normal" },
    { path: "./fonts/source-serif-4-latin-opsz-italic.woff2", weight: "200 900", style: "italic" },
  ],
  variable: "--ff-judul",
  display: "swap",
});
const ui = localFont({
  src: "./fonts/ibm-plex-sans-latin-standard-normal.woff2",
  weight: "100 700",
  variable: "--ff-ui",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "75% 100%" }],
});

const menuAtlas = [
  { judul: "Ringkasan", rute: [["ikhtisar", "Ikhtisar"], ["peta", "Peta 3D Kendal"], ["simulasi", "Simulasi"], ["simulasi/klasik", "Simulasi klasik (peta proyek)"], ["simulasi/portofolio", "Portofolio pembangunan"]] },
  { judul: "Diagnosis wilayah", rute: [["simulasi/data", "Data dan cakupan"], ["simulasi/diagnosis", "Diagnosis dan prioritas"], ["simulasi/diagnosis/tapak", "Perbandingan tapak"], ["simulasi/diagnosis/hunian", "Pemeriksaan hunian"], ["simulasi/impor", "Impor proposal"], ["simulasi/versi", "Versi tapak dan penelusuran"], ["simulasi/lembar", "Lembar pertimbangan"]] },
  { judul: "Ekonomi", rute: [["momentum", "Momentum"], ["struktur", "Struktur & Spesialisasi"], ["investasi", "Investasi & Perizinan"], ["manufaktur", "Manufaktur & Kawasan"], ["perdagangan", "Perdagangan"], ["keuangan", "Keuangan & Perbankan"]] },
  { judul: "Manusia", rute: [["tenaga-kerja", "Tenaga Kerja & Upah"], ["penduduk-desa", "Penduduk & Desa"]] },
  { judul: "Sektor", rute: [["sektor-primer", "Sektor Primer"], ["umkm-pasar", "UMKM & Pasar"]] },
  { judul: "Ruang", rute: [["lahan", "Lahan & Tata Ruang"], ["konektivitas", "Konektivitas & Energi"]] },
  { judul: "Konteks", rute: [["daya-saing", "Daya Saing Regional"], ["catatan", "Catatan & Keberlanjutan"], ["sumber-data", "Sumber Data"]] },
] as const;

const pilihanPeriode = [
  ["mutakhir", "Terkini per indikator"],
  ["2026-T3", "TW III 2026"],
  ["2026-S1", "Semester I 2026"],
  ["2026-T2", "TW II 2026"],
  ["2026-T1", "TW I 2026"],
  ["2025", "2025"],
  ["2024", "2024"],
  ["2023", "2023"],
  ["2022", "2022"],
] as const;

const pilihanAwal = { wilayah: "33.24", periode: "mutakhir", uang: "IDR" };

function parameterAtlas(pilihan: typeof pilihanAwal, parameter = new URLSearchParams()) {
  for (const kunci of ["wilayah", "periode", "uang"] as const) {
    if (pilihan[kunci] === pilihanAwal[kunci]) parameter.delete(kunci);
    else parameter.set(kunci, pilihan[kunci]);
  }
  return parameter.toString();
}

function Merek({ query }: { query: string }) {
  return (
    <a className="merek" href={`/atlas/ikhtisar${query}`}>
      <span className="merek-ikon">
        <svg aria-hidden="true" width="36" height="32" viewBox="0 0 36 32" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="m2 17 10-5 9 4v10l-10 4-9-5z m0 0 9 4 10-5 m-10 5v9 M12 12V7l7-4 14 7v12l-12 5 m-9-20 14 7 7-4 m-7 4v11" />
        </svg>
      </span>
      <span><strong className="merek-nama">Sandbox Kendal</strong><small>Perencanaan wilayah</small></span>
    </a>
  );
}

type ActivePage = "ikhtisar" | "luar-sandbox" | "simulasi" | "simulasi/klasik" | "simulasi/portofolio" | "simulasi/data" | "simulasi/diagnosis" | "simulasi/diagnosis/tapak" | "simulasi/diagnosis/hunian" | "simulasi/impor" | "simulasi/versi" | "simulasi/lembar";

function Navigasi({ query, active, tutup }: { query: string; active: ActivePage; tutup?: () => void }) {
  return (
    <nav aria-label="Navigasi Atlas" className="navigasi">
      {menuAtlas.map((grup) => (
        <section key={grup.judul} className="grup-menu">
          <h2>{grup.judul}</h2>
          <ul>
            {grup.rute.map(([slug, nama]) => (
              <li key={slug}>
                <a href={`/atlas/${slug}${query}`} aria-current={slug === active ? "page" : undefined} onClick={tutup}>{nama}</a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

export function AtlasSandboxShell({ children, active = "simulasi" }: { children: ReactNode; active?: ActivePage }) {
  const [pilihan, setPilihan] = useState(pilihanAwal);
  const dialog = useRef<HTMLDialogElement>(null);
  const tombol = useRef<HTMLButtonElement>(null);
  const idMenu = useId();

  useEffect(() => {
    function bacaPilihan() {
      const parameter = new URLSearchParams(window.location.search);
      const wilayah = parameter.get("wilayah") ?? "";
      const periode = parameter.get("periode") ?? "";
      setPilihan({
        wilayah: wilayahAtlas.some(([id]) => id === wilayah) ? wilayah : pilihanAwal.wilayah,
        periode: pilihanPeriode.some(([id]) => id === periode) ? periode : pilihanAwal.periode,
        uang: parameter.get("uang") === "USD" ? "USD" : pilihanAwal.uang,
      });
    }
    bacaPilihan();
    window.addEventListener("popstate", bacaPilihan);
    return () => window.removeEventListener("popstate", bacaPilihan);
  }, []);

  function gantiPilihan(kunci: "wilayah" | "periode", nilai: string) {
    const berikut = { ...pilihan, [kunci]: nilai };
    const url = new URL(window.location.href);
    url.search = parameterAtlas(berikut, url.searchParams);
    window.history.replaceState(null, "", url);
    setPilihan(berikut);
  }

  const parameter = parameterAtlas(pilihan);
  const query = parameter ? `?${parameter}` : "";
  const tutup = () => dialog.current?.close();

  return (
    <div className={`atlas-sandbox ${judul.variable} ${ui.variable}`}>
      <a className="lewati" href="#isi-utama">Lewati ke isi utama</a>
      <div className="ruang-kerja">
        <div className="badan">
          <header className="studio-nav">
            <Merek query={query}/>
            <nav aria-label="Ruang kerja Kendal">
              <a aria-current={active === "simulasi" || active === "simulasi/klasik" ? "page" : undefined} href={`/atlas/simulasi${query}`}><Map size={17}/>Simulasi</a>
              <a aria-current={active === "simulasi/portofolio" ? "page" : undefined} href={`/atlas/simulasi/portofolio${query}`}><Layers3 size={17}/>Portofolio</a>
              <a aria-current={active.startsWith("simulasi/diagnosis") || active === "simulasi/data" ? "page" : undefined} href={`/atlas/simulasi/diagnosis${query}`}><Map size={17}/>Diagnosis</a>
              <a aria-current={active === "simulasi/lembar" ? "page" : undefined} href={`/atlas/simulasi/lembar${query}`}><Layers3 size={17}/>Lembar</a>
            </nav>
            <button className="studio-menu" ref={tombol} type="button" aria-label="Jelajahi Atlas, buka menu" aria-haspopup="dialog" aria-controls={idMenu} onClick={() => dialog.current?.showModal()}><Menu size={18}/><span>Jelajahi Atlas</span></button>
          </header>
          <main id="isi-utama" className="isi-utama" tabIndex={-1}>
            {children}
            <footer className="studio-foot">Sandbox Kendal · Data acuan per 30 November 2026. Simulasi menggunakan data pihak ketiga dan asumsi skenario.</footer>
          </main>
        </div>
      </div>
      <dialog id={idMenu} ref={dialog} className="drawer" aria-label="Menu Atlas" onClose={() => tombol.current?.focus()}>
        <div className="drawer-kepala">
          <Merek query={query} />
          <button type="button" onClick={tutup} className="silang" aria-label="Tutup menu"><X size={21} aria-hidden="true" /></button>
        </div>
            {active !== "simulasi/portofolio" && <div className="pilihan-global" title="Wilayah dan periode ini dibawa ke modul Atlas.">
              <label>
                <span>Wilayah</span>
                <span className="wadah-pilih">
                  <select aria-label="Wilayah" aria-description="Wilayah untuk penjelajahan modul Atlas. Atur wilayah simulasi di panel skenario." value={pilihan.wilayah} onChange={(event) => gantiPilihan("wilayah", event.currentTarget.value)}>
                    {wilayahAtlas.map(([id, nama]) => <option key={id} value={id}>{nama}</option>)}
                  </select>
                  <ChevronDown aria-hidden="true" size={16} />
                </span>
              </label>
              <label>
                <span>Periode</span>
                <span className="wadah-pilih">
                  <select aria-label="Periode" aria-description="Periode untuk penjelajahan modul Atlas. Hasil simulasi mengikuti asumsi skenario." value={pilihan.periode} onChange={(event) => gantiPilihan("periode", event.currentTarget.value)}>
                    {pilihanPeriode.map(([id, nama]) => <option key={id} value={id}>{nama}</option>)}
                  </select>
                  <ChevronDown aria-hidden="true" size={16} />
                </span>
              </label>
            </div>}
        <Navigasi query={query} active={active} tutup={tutup} />
      </dialog>
    </div>
  );
}
