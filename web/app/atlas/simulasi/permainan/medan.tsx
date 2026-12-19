"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { KolomAngka, type KolomAngkaProps } from "./kolom-angka.tsx";
import { pesanIsiAngka } from "./format.ts";
import "./panel-tambahan.css";

export interface SifatMedan { id: string; "aria-describedby"?: string; "aria-invalid"?: true }

/**
 * Satu kolom isian dengan label, teks bantu, dan pesan galat DI SAMPINGNYA (bukan hanya saat Simpan). Label dan pesan berupa elemen terpisah:
 * nama aksesibel kolom tetap teks labelnya saja, pesan dibacakan lewat aria-describedby, dan kolom ditandai aria-invalid.
 * `id` dapat ditetapkan agar induk bisa memindahkan fokus ke kolom pertama yang salah.
 */
export function Medan({ label, galat, bantu, kelas, id, children }: { label: ReactNode; galat?: string | null; bantu?: ReactNode; kelas?: string; id?: string; children: (s: SifatMedan) => ReactNode }) {
  const auto = useId();
  const kid = id ?? auto, idG = `${kid}-galat`, idB = `${kid}-bantu`;
  const desc = [galat ? idG : null, bantu ? idB : null].filter(Boolean).join(" ") || undefined;
  return <div className={`rsc-medan${galat ? " rsc-medan-galat" : ""}${kelas ? ` ${kelas}` : ""}`}>
    <label htmlFor={kid}>{label}</label>
    {children({ id: kid, "aria-describedby": desc, "aria-invalid": galat ? true : undefined })}
    {bantu && <p id={idB} className="rsc-bantu-kolom">{bantu}</p>}
    {galat && <p id={idG} className="rsc-galat-kolom" data-testid="galat-kolom">{galat}</p>}
  </div>;
}

/** Medan untuk teks bebas (nama, satuan, penggerak): label, bantu, dan galat di samping kolom. */
export function MedanTeks({ label, galat, bantu, kelas, id, ...kolom }: { label: ReactNode; galat?: string | null; bantu?: ReactNode; kelas?: string; id?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type">) {
  return <Medan label={label} galat={galat} bantu={bantu} kelas={kelas} id={id}>{s => <input {...kolom} {...s} type="text" />}</Medan>;
}

/** Kalimat awam untuk teks yang diketik di luar rentang (disusun di format.ts agar dapat diuji tanpa React). */
export const pesanRentang = pesanIsiAngka;

/**
 * Medan untuk angka: KolomAngka (dapat dikosongkan saat mengetik) + pesan. Pesan datang dari `galat` (aturan induk, mis. antarkolom) atau,
 * bila tidak ada, dari teks yang sedang diketik tetapi tidak sah (nilai tersimpan tidak berubah sampai teksnya sah; pesan menjelaskan hal itu).
 */
export function MedanAngka({ label, galat, bantu, kelas, id, tahun, ...kolom }: { label: ReactNode; galat?: string | null; bantu?: ReactNode; kelas?: string; id?: string; /** kolom berisi tahun kalender: pesan menulis "2026", bukan "2.026" */ tahun?: boolean } & KolomAngkaProps) {
  const [tidakSah, setTidakSah] = useState(false);
  const pesan = galat ?? (tidakSah ? pesanRentang(kolom.min, kolom.max, kolom.bulat, tahun) : null);
  return <Medan label={label} galat={pesan} bantu={bantu} kelas={kelas} id={id}>{s => <KolomAngka {...kolom} {...s} onTidakSah={v => { setTidakSah(v); kolom.onTidakSah?.(v); }} />}</Medan>;
}
