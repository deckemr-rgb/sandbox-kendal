"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";

type Sifat = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "min" | "max" | "step" | "defaultValue">;

export interface KolomAngkaProps extends Sifat {
  /** nilai tersimpan (sumber kebenaran di induk); undefined = belum diisi */
  value: number | undefined;
  /** dipanggil dengan angka sah (dalam rentang) saat diketik dan saat blur/Enter */
  onUbah: (v: number) => void;
  min?: number; max?: number; step?: number | "any";
  /** bulatkan ke bilangan bulat saat diterapkan */
  bulat?: boolean;
  /** nilai 0 ditampilkan kosong (mis. kapasitas yang belum diisi) */
  nolKosong?: boolean;
  /** dipanggil bila pengguna mengosongkan kolom; tanpa ini, kolom kosong hanya sementara dan nilai tersimpan tidak berubah */
  onKosong?: () => void;
  /** transformasi tampilan ⇄ nilai (mis. persen): tampilan = nilai × skala */
  skala?: number;
  /** dilaporkan tiap kali status "teks yang diketik tidak sah" (bukan angka atau di luar rentang) berubah, agar induk dapat menampilkan pesan di samping kolom */
  onTidakSah?: (tidakSah: boolean) => void;
}

const tampilkan = (v: number | undefined, nolKosong: boolean | undefined, skala: number) => v === undefined || !Number.isFinite(v) || (nolKosong && v === 0) ? "" : String(Math.round(v * skala * 1e6) / 1e6);

/**
 * Kolom angka yang boleh dikosongkan saat mengetik: teks disimpan lokal dan divalidasi saat blur atau Enter.
 * Angka sah dalam rentang langsung diteruskan agar pratinjau ikut berubah; teks kosong atau di luar rentang tidak menimpa nilai tersimpan
 * (kolom ditandai aria-invalid), dan saat blur teks dikembalikan ke nilai sah terakhir, atau dijepit ke rentang.
 */
export function KolomAngka({ value, onUbah, min, max, step, bulat, nolKosong, onKosong, skala = 1, onTidakSah, onBlur, onKeyDown, ...sifat }: KolomAngkaProps) {
  const [teks, setTeks] = useState(() => tampilkan(value, nolKosong, skala));
  const fokus = useRef(false);
  // sinkron dari induk hanya saat tidak sedang diketik (mis. nilai bawaan berubah karena jenis proyek diganti)
  useEffect(() => { if (!fokus.current) setTeks(tampilkan(value, nolKosong, skala)); }, [value, nolKosong, skala]);
  const urai = (t: string): number | null => { const n = Number(t.replace(",", ".")); return t.trim() !== "" && Number.isFinite(n) ? n : null; };
  const jepit = (n: number) => { let v = n / skala; if (bulat) v = Math.round(v); if (min !== undefined) v = Math.max(min, v); if (max !== undefined) v = Math.min(max, v); return v; };
  const sah = (n: number) => { const v = n / skala; return (min === undefined || v >= min - 1e-9) && (max === undefined || v <= max + 1e-9); };
  const n = urai(teks);
  const tidakSah = teks.trim() !== "" && (n === null || !sah(n));
  const laporRef = useRef(onTidakSah);
  laporRef.current = onTidakSah;
  useEffect(() => { laporRef.current?.(tidakSah); }, [tidakSah]);
  const terapkan = () => {
    const n2 = urai(teks);
    if (n2 === null) { setTeks(tampilkan(value, nolKosong, skala)); return; }
    const v = jepit(n2);
    setTeks(tampilkan(v, nolKosong, skala));
    if (v !== value) onUbah(v);
  };
  return <input {...sifat} type="number" min={min !== undefined ? min * skala : undefined} max={max !== undefined ? max * skala : undefined} step={step} value={teks}
    aria-invalid={tidakSah ? true : sifat["aria-invalid"]}
    onFocus={e => { fokus.current = true; sifat.onFocus?.(e); }}
    onChange={e => {
      const t = e.target.value; setTeks(t);
      if (t.trim() === "") { onKosong?.(); return; }
      const x = urai(t);
      if (x !== null && sah(x)) onUbah(bulat ? Math.round(x / skala) : x / skala);
    }}
    onBlur={e => { fokus.current = false; terapkan(); onBlur?.(e); }}
    onKeyDown={e => { if (e.key === "Enter" && !e.defaultPrevented) { terapkan(); } onKeyDown?.(e); }} />;
}
