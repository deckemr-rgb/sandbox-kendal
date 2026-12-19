"use client";

import { useEffect, useId, useState } from "react";
import "./angka-kunci.css";

type Pembanding = { nilai: number; label: string; penerbit: string; locator: string };
type Titik = { periode: string; nilai: number; label: string; konflik: boolean };
type Terbaru = { periode: string; nilai: number; label: string; penerbit: string; locator: string; status_mesin: string; cara: string; konflik: boolean; pembanding: Pembanding[] };
type Indikator = { id: string; kelompok: string; judul: string; satuan: string; varian: string | null; catatan: string | null; titik: Titik[]; terbaru: Terbaru };
type Paket = { skema: string; paket: { id: string; jumlah_rekaman: number; jumlah_indikator: number; kelompok_bertentangan: number }; indikator: Indikator[] };

const SUMBER_DATA = "/data/ikhtisar/ikhtisar-arsip.v1.json";
const LABEL: Record<string, string> = { Resmi: "Data resmi", "Resmi-sementara": "Data resmi sementara", "Data-OPD": "Data OPD", "Olahan-Atlas": "Olahan Atlas", Lainnya: "Sumber lain" };
const CARA: Record<string, string> = { langsung: "dibaca langsung dari sel", teks_id: "diurai dari teks (Indonesia)", teks_en: "diurai dari teks (Inggris)" };
const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const ROMAWI = ["I", "II", "III", "IV"];

const desimal = (v: number, maks: number) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: maks }).format(v);

function nilaiTampil(v: number, satuan: string): { angka: string; unit: string } {
  if (satuan === "miliar Rp") return v >= 1000 ? { angka: `Rp${desimal(v / 1000, 2)}`, unit: "triliun" } : { angka: `Rp${desimal(v, 2)}`, unit: "miliar" };
  if (satuan === "jiwa" || satuan === "orang" || satuan === "proyek") return { angka: desimal(v, 0), unit: satuan };
  return { angka: desimal(v, 2), unit: satuan };
}

export function periodeTampil(p: string): string {
  const k = /^(\d{4})-T([1-4])$/.exec(p);
  if (k) return `Kuartal ${ROMAWI[Number(k[2]) - 1]} ${k[1]}`;
  const b = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(p);
  if (b) return `${BULAN[Number(b[2]) - 1]} ${b[1]}`;
  return p;
}

function perubahan(i: Indikator): string | null {
  if (i.titik.length < 2) return null;
  const a = i.titik[i.titik.length - 2], b = i.titik[i.titik.length - 1];
  // Dua periode dari penyedia berbeda tidak sebanding (definisi dan cakupan bisa berbeda): jangan hitung selisihnya.
  if (a.label !== b.label) return `Tidak dibandingkan dengan ${periodeTampil(a.periode)}: penyedia berbeda.`;
  const selisih = b.nilai - a.nilai;
  const mutlak = i.satuan === "indeks" || i.satuan === "tahun" || i.satuan.startsWith("per ");
  const pct = a.nilai === 0 ? null : (selisih / Math.abs(a.nilai)) * 100;
  const isi = mutlak ? desimal(selisih, 2) : pct === null ? null : desimal(pct, Math.abs(pct) < 1 ? 2 : 1) + "%";
  if (isi === null) return null;
  if (/^-?0(,0+)?%?$/.test(isi)) return `■ tidak berubah dari ${periodeTampil(a.periode)}`;
  return `${selisih > 0 ? "▲ +" : "▼ "}${isi} dari ${periodeTampil(a.periode)}`;
}

function Garis({ titik }: { titik: Titik[] }) {
  if (titik.length < 2) return null;
  const nilai = titik.map(t => t.nilai), min = Math.min(...nilai), maks = Math.max(...nilai), rentang = maks - min || 1;
  const poin = titik.map((t, n) => `${(n / (titik.length - 1)) * 70 + 1},${22 - ((t.nilai - min) / rentang) * 20}`).join(" ");
  return <svg className="ik-spark" viewBox="0 0 72 24" aria-hidden="true" focusable="false"><polyline points={poin} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function Kartu({ i }: { i: Indikator }) {
  const t = i.terbaru, tampil = nilaiTampil(t.nilai, i.satuan), delta = perubahan(i);
  const lain = t.label !== "Resmi" && t.label !== "Resmi-sementara" && t.label !== "Data-OPD" && t.label !== "Olahan-Atlas";
  return <article className="ik-kartu">
    <h4>{i.judul}</h4>
    <div className="ik-nilai">{tampil.angka}<small>{tampil.unit}</small></div>
    <div className="ik-baris"><span className="ik-periode">{periodeTampil(t.periode)}</span><Garis titik={i.titik} /></div>
    {delta && <div className="ik-delta">{delta}</div>}
    <div className="ik-baris">
      <span className={"ik-lencana" + (lain ? " ik-lain" : "")}>{LABEL[t.label] ?? t.label}</span>
      {t.konflik && <span className="ik-lencana ik-beda">Sumber berbeda</span>}
      {t.status_mesin !== "teramati" && <span className="ik-lencana ik-beda">Estimasi</span>}
    </div>
    {i.catatan && <p className="ik-catatan">{i.catatan}</p>}
    <details>
      <summary>Lihat sumber</summary>
      <dl>
        <dt>Penerbit</dt><dd>{t.penerbit}</dd>
        <dt>Asal sel</dt><dd><code>{t.locator}</code></dd>
        <dt>Cara baca</dt><dd>{CARA[t.cara] ?? t.cara}</dd>
      </dl>
      {t.pembanding.length > 0 && <><p className="ik-catatan">{t.konflik ? "Penyedia lain memberi nilai berbeda untuk periode yang sama:" : "Penyedia lain, selisih kecil (pembulatan):"}</p>
        <ul>{t.pembanding.map((p, n) => <li key={n}>{nilaiTampil(p.nilai, i.satuan).angka} {nilaiTampil(p.nilai, i.satuan).unit} · {LABEL[p.label] ?? p.label} · {p.penerbit}</li>)}</ul></>}
      <p className="ik-catatan">Riwayat: {i.titik.map(x => `${periodeTampil(x.periode)} ${nilaiTampil(x.nilai, i.satuan).angka} ${nilaiTampil(x.nilai, i.satuan).unit}`).join(" · ")}</p>
    </details>
  </article>;
}

export function AngkaKunci() {
  const idJudul = useId();
  const [data, setData] = useState<Paket>();
  const [galat, setGalat] = useState(false);
  const [percobaan, setPercobaan] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    setGalat(false);
    fetch(SUMBER_DATA, { signal: ctl.signal, cache: "no-cache" })
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Paket>; })
      .then(d => { if (d.skema !== "ikhtisar-arsip/1" || !Array.isArray(d.indikator)) throw new Error("skema"); setData(d); })
      .catch(() => { if (!ctl.signal.aborted) setGalat(true); });
    return () => ctl.abort();
  }, [percobaan]);

  const kelompok = data ? [...new Set(data.indikator.map(i => i.kelompok))] : [];
  const terdampak = data ? data.indikator.filter(i => i.terbaru.konflik).length : 0;

  return <section className="kd-card ik-kunci" role="region" aria-labelledby={idJudul} aria-busy={!data && !galat}>
    <header>
      <h2 id={idJudul}>Angka kunci Kendal</h2>
      <p className="ik-intro">Dikumpulkan dari arsip data lokal Atlas Kendal. Angka ini bukan data teramati langsung dari satu sumber: tiap kartu menyebut penerbit, periode, dan sel asalnya, dan nilai yang berbeda antar penyedia tidak digabung.</p>
    </header>
    {galat && <div className="ik-galat"><span>Angka kunci belum dapat dimuat.</span><button type="button" onClick={() => setPercobaan(n => n + 1)}>Coba lagi</button></div>}
    {!data && !galat && <p className="ik-meta">Memuat angka kunci…</p>}
    {data && <>
      <p className="ik-meta">
        {desimal(data.paket.jumlah_rekaman, 0)} nilai tervalidasi dari {desimal(data.paket.jumlah_indikator, 0)} indikator · paket <code>{data.paket.id}</code>.
        {" "}Paket ini memuat {desimal(data.paket.kelompok_bertentangan, 0)} kelompok nilai yang saling bertentangan antar sumber; {desimal(terdampak, 0)} dari {desimal(data.indikator.length, 0)} angka kunci di bawah terdampak (ditandai &ldquo;Sumber berbeda&rdquo;).
      </p>
      {kelompok.map(k => <div className="ik-kelompok" key={k}>
        <h3>{k}</h3>
        <div className="ik-grid">{data.indikator.filter(i => i.kelompok === k).map(i => <Kartu key={i.id + (i.varian ?? "")} i={i} />)}</div>
      </div>)}
    </>}
  </section>;
}
