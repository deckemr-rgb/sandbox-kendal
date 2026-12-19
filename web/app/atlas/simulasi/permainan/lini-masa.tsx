"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { nf1, rp } from "./format.ts";
import "./panel-tambahan.css";

interface Props {
  tahunAwal: number; horizon: number; tahun: number;
  onTahun: (y: number) => void;
  playing: boolean; onPlay: () => void;
  /** prefers-reduced-motion: tombol maju satu tahun per klik, tanpa putar otomatis. */
  reduksi?: boolean;
  gapDasar: (number | null)[]; gapSkenario: (number | null)[];
  anggaran: { terpakai: number; batas: number }[];
  peristiwa: string[];
  labelKeluarga: string;
}

// Dua lapisan terpisah dalam satu grafik: kesenjangan (atas) dan anggaran (bawah), dengan sumbu tahun bersama di dasar.
const H_GARIS = 88, H_BAR = 34, CELAH = 12, PL = 56, PR = 52, PY = 10, H_LABEL = 20;
const Y_BAR0 = PY + H_GARIS + CELAH;
const H = Y_BAR0 + H_BAR;
const TINGGI = H + H_LABEL;

/** Lebar grafik diukur agar satu unit viewBox = satu piksel layar: teks tetap terbaca pada layar sempit. */
function useLebar(awal = 520) {
  const ref = useRef<HTMLElement>(null);
  const [w, setW] = useState(awal);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}

export function LiniMasa({ tahunAwal, horizon, tahun, onTahun, playing, reduksi, onPlay, gapDasar, gapSkenario, anggaran, peristiwa, labelKeluarga }: Props) {
  const n = horizon;
  const [figRef, W] = useLebar();
  const x = (i: number) => PL + (i * (W - PL - PR)) / Math.max(1, n - 1);
  const nilai = [...gapDasar, ...gapSkenario].filter((v): v is number => v !== null);
  const vMin = nilai.length ? Math.min(...nilai) : 0, vMaks = nilai.length ? Math.max(...nilai) : 1;
  const pad = Math.max(0.4, (vMaks - vMin) * 0.18);
  const lo = Math.max(0, vMin - pad), hi = Math.min(100, vMaks + pad);
  const y = (v: number) => PY + H_GARIS * (1 - (v - lo) / Math.max(0.5, hi - lo));
  const garis = (seri: (number | null)[]) => seri.map((v, i) => v === null ? "" : `${i === 0 || seri[i - 1] === null ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const i = tahun - tahunAwal;
  const maks = Math.max(1, ...anggaran.map(a => Math.max(a.batas, a.terpakai)));
  const fmt = (v: number | null) => v === null ? "tanpa sasaran" : `${nf1.format(v)} poin persentase`;
  const awal = 0, akhir = n - 1;
  const ringkas = `Kesenjangan ${labelKeluarga}: ${tahunAwal} ${fmt(gapDasar[awal] ?? null)} tanpa proyek dan ${fmt(gapSkenario[awal] ?? null)} dengan proyek; ${tahunAwal + akhir} ${fmt(gapDasar[akhir] ?? null)} tanpa proyek dan ${fmt(gapSkenario[akhir] ?? null)} dengan proyek. Tahun terpilih ${tahun}.`;
  // selisih dengan − tanpa proyek: negatif = kesenjangan turun (membaik)
  const sel = (k: number) => { const s = gapSkenario[k], d = gapDasar[k]; return s === null || s === undefined || d === null || d === undefined ? null : s - d; };
  const selTeks = (v: number | null) => v === null ? "tanpa sasaran" : Math.abs(v) < 0.05 ? "sama dengan tanpa proyek" : `${v < 0 ? "−" : "+"}${nf1.format(Math.abs(v))} poin persentase (${v < 0 ? "membaik" : "memburuk"})`;
  // area di antara dua garis: memperlihatkan selisih walau garisnya berdekatan
  const area = (() => {
    const t: string[] = [], u: string[] = [];
    for (let k = 0; k < n; k++) { const a1 = gapDasar[k], b1 = gapSkenario[k]; if (a1 == null || b1 == null) continue; t.push(`${x(k).toFixed(1)},${y(a1).toFixed(1)}`); u.unshift(`${x(k).toFixed(1)},${y(b1).toFixed(1)}`); }
    return t.length > 1 ? `M${t.join(" L")} L${u.join(" L")} Z` : "";
  })();
  const selAkhir = sel(akhir);
  const yAkhir = gapDasar[akhir] != null && gapSkenario[akhir] != null ? (y(gapDasar[akhir] as number) + y(gapSkenario[akhir] as number)) / 2 : null;
  const langkahTahun = W < 420 ? 2 : (W - PL - PR) / Math.max(1, n - 1) < 40 ? 2 : 1;
  const yBatas = anggaran.length ? Y_BAR0 + H_BAR * (1 - Math.min(1, Math.max(...anggaran.map(a => a.batas)) / maks)) : Y_BAR0;
  const selTahun = sel(i);
  return <div className="rs-lini" data-testid="lini-masa">
    <div className="rs-ctrl">
      {/* aria-disabled (bukan disabled): fokus papan ketik tidak hilang ke body saat tombol mencapai ujung rentang tahun; klik di ujung diabaikan */}
      <button type="button" className="rs-ikon" aria-label="Tahun sebelumnya" aria-disabled={i <= 0 ? "true" : undefined} onClick={() => { if (i > 0) onTahun(Math.max(tahunAwal, tahun - 1)); }}><SkipBack size={16} aria-hidden="true" /></button>
      {/* label tetap "Putar waktu" + aria-pressed (tombol sakelar); keadaan terlihat dari ikon Putar/Jeda dan gaya tertekan, bukan dari pergantian nama */}
      <button type="button" className="rs-play" aria-pressed={reduksi ? undefined : playing} onClick={onPlay} data-testid="tombol-putar">
        {reduksi ? <SkipForward size={16} aria-hidden="true" /> : playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{reduksi ? "Maju 1 tahun" : "Putar waktu"}
      </button>
      <button type="button" className="rs-ikon" aria-label="Tahun berikutnya" aria-disabled={i >= n - 1 ? "true" : undefined} onClick={() => { if (i < n - 1) onTahun(Math.min(tahunAwal + n - 1, tahun + 1)); }}><SkipForward size={16} aria-hidden="true" /></button>
      <label className="rs-tahun">Tahun <b data-testid="tahun-aktif">{tahun}</b>
        <input type="range" min={tahunAwal} max={tahunAwal + n - 1} step={1} value={tahun} onChange={e => onTahun(Number(e.target.value))} aria-label="Tahun simulasi" />
      </label>
    </div>
    <figure className="rs-grafik rsc-grafik" ref={figRef}>
      <svg viewBox={`0 0 ${W} ${TINGGI}`} width={W} height={TINGGI} role="img" aria-label={ringkas}>
        {/* lapisan kesenjangan */}
        <line x1={PL} x2={W - PR} y1={PY + H_GARIS} y2={PY + H_GARIS} className="rs-sumbu" />
        <line x1={PL} x2={W - PR} y1={PY} y2={PY} className="rsc-kisi" />
        <line x1={PL} x2={W - PR} y1={PY + H_GARIS / 2} y2={PY + H_GARIS / 2} className="rsc-kisi" />
        {area && <path d={area} className="rsc-selisih-area" />}
        <path d={garis(gapDasar)} className="rs-garis-dasar" />
        <path d={garis(gapSkenario)} className="rs-garis-skenario" />
        {gapDasar[i] != null && <circle cx={x(i)} cy={y(gapDasar[i] as number)} r={3.5} className="rsc-titik dasar" />}
        {gapSkenario[i] != null && <circle cx={x(i)} cy={y(gapSkenario[i] as number)} r={3.5} className="rsc-titik skenario" />}
        {yAkhir !== null && selAkhir !== null && <text x={W - PR + 6} y={yAkhir + 4} className="rs-label rsc-anotasi" data-testid="anotasi-selisih">{Math.abs(selAkhir) < 0.05 ? "Δ 0" : `Δ ${selAkhir < 0 ? "−" : "+"}${nf1.format(Math.abs(selAkhir))}`}</text>}
        <text x={PL - 6} y={PY + 4} textAnchor="end" className="rs-label">{nf1.format(hi)}</text>
        <text x={PL - 6} y={PY + H_GARIS / 2 + 4} textAnchor="end" className="rs-label">{nf1.format((hi + lo) / 2)}</text>
        <text x={PL - 6} y={PY + H_GARIS + 4} textAnchor="end" className="rs-label">{nf1.format(lo)}</text>
        {/* lapisan anggaran (terpisah di bawah) */}
        <line x1={PL} x2={W - PR} y1={Y_BAR0 + H_BAR} y2={Y_BAR0 + H_BAR} className="rs-sumbu" />
        <line x1={PL} x2={W - PR} y1={yBatas} y2={yBatas} className="rsc-batas" />
        {anggaran.map((a, k) => { const t = Math.max(0.5, H_BAR * Math.min(1, a.terpakai / maks)); return <rect key={k} x={x(k) - 7} width={14} y={Y_BAR0 + H_BAR - t} height={t}
          className={a.terpakai > a.batas + 1e-9 ? "rs-bar lebih" : "rs-bar"}><title>{tahunAwal + k}: {rp(a.terpakai)} dari batas {rp(a.batas)}</title></rect>; })}
        <text x={PL - 6} y={Y_BAR0 + H_BAR / 2 + 4} textAnchor="end" className="rs-label">anggaran</text>
        <line x1={x(i)} x2={x(i)} y1={PY - 4} y2={Y_BAR0 + H_BAR + 2} className="rs-penanda" />
        {anggaran.map((_, k) => <text key={k} x={x(k)} y={H + 15} textAnchor="middle" className="rs-label">{k % langkahTahun !== 0 && k !== i ? "" : String(tahunAwal + k)}</text>)}
      </svg>
      <figcaption>
        <span className="rsc-legenda-item"><i className="rs-k dasar" /> tanpa proyek</span>
        <span className="rsc-legenda-item"><i className="rs-k skenario" /> dengan proyek</span>
        <span className="rsc-legenda-item"><i className="rs-k bar" /> anggaran terpakai (garis putus = batas)</span>
        <span className="rsc-sumbu">Sumbu tegak grafik: kesenjangan dalam poin persentase (selisih dua persentase).</span>
        <span className="rsc-sumbu" data-testid="selisih-tahun">Tahun {tahun}: {selTeks(selTahun)}.</span>
      </figcaption>
      <table className="rs-sr" data-testid="tabel-lini-masa">
        <caption>{ringkas} Tabel kesenjangan dan anggaran per tahun.</caption>
        <thead><tr><th scope="col">Tahun</th><th scope="col">Tanpa proyek (poin persentase)</th><th scope="col">Dengan proyek (poin persentase)</th><th scope="col">Anggaran terpakai</th><th scope="col">Batas anggaran</th></tr></thead>
        <tbody>{anggaran.map((a, k) => <tr key={k}><th scope="row">{tahunAwal + k}</th><td>{gapDasar[k] === null || gapDasar[k] === undefined ? "—" : nf1.format(gapDasar[k] as number)}</td><td>{gapSkenario[k] === null || gapSkenario[k] === undefined ? "—" : nf1.format(gapSkenario[k] as number)}</td><td>{rp(a.terpakai)}</td><td>{rp(a.batas)}</td></tr>)}</tbody>
      </table>
    </figure>
    {/* bukan wilayah live: pengumuman perubahan tahun hanya lewat satu pengumum di ruang-simulasi.tsx */}
    <ul className="rs-peristiwa" aria-label={`Peristiwa tahun ${tahun}`}>
      {peristiwa.length ? peristiwa.map(p => <li key={p}>{p}</li>) : <li>Tidak ada peristiwa khusus.</li>}
    </ul>
  </div>;
}
