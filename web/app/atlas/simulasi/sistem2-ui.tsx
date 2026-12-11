"use client";

import { useEffect, useState, type ReactNode } from "react";
import { DEFAULT_PERAN, ROLES, readPeran, rupiah, writePeran } from "./sistem2";

/** Nilai kosong: selalu dengan alasan, tidak pernah ditampilkan sebagai angka nol. */
export function Kosong({ alasan }: { alasan?: string }) {
  return <span className="s2-kosong" data-status="missing_input">Belum ada data{alasan ? " — " + alasan : ""}</span>;
}

export function Disclaimer({ extra }: { extra?: string }) {
  return <p className="s2-disclaimer" data-testid="penafian">
    Hasil ini bukan persetujuan resmi dan bukan pengganti kajian resmi.{extra ? " " + extra : ""}
  </p>;
}

export function Ilustratif({ alasan }: { alasan: string[] }) {
  return <div className="s2-banner" role="note" data-testid="banner-ilustratif">
    <strong>ILUSTRATIF (illustrative)</strong>
    <span> — hasil ini memakai bukti sintetis atau perkiraan, jadi belum boleh dipakai sebagai bukti penentu.</span>
    {alasan.length > 0 && <ul>{alasan.map(a => <li key={a}>{a}</li>)}</ul>}
  </div>;
}

export function Pesan({ jenis, children }: { jenis: "galat" | "info" | "peringatan"; children: ReactNode }) {
  return <div className={"s2-pesan s2-" + jenis} role={jenis === "galat" ? "alert" : "status"}>{children}</div>;
}

export function TabelGulir({ nama, children }: { nama: string; children: ReactNode }) {
  return <div className="s2-gulir" role="region" aria-label={nama} tabIndex={0}>{children}</div>;
}

const TAUTAN = [
  ["lembar", "/atlas/simulasi/lembar", "Lembar pertimbangan"], ["aliran", "/atlas/simulasi/aliran", "Aliran dampak"],
  ["versi", "/atlas/simulasi/versi", "Versi tapak dan asal angka"], ["impor", "/atlas/simulasi/impor", "Impor proposal"],
] as const;
/** Tautan antar halaman Sistem 2 (dari berkas milik KS-33, tanpa menyentuh workspace.tsx). */
export function NavSistem2({ aktif }: { aktif: "lembar" | "aliran" | "versi" | "impor" }) {
  return <>
    <nav className="s2-subnav" aria-label="Alat Sistem 2">
      {TAUTAN.map(([id, href, nama]) => <a key={id} href={href} aria-current={id === aktif ? "page" : undefined}>{nama}</a>)}
    </nav>
    <PilihPeran />
  </>;
}

/** Pemilih peran sesi: dikirim sebagai X-Sandbox-Role pada semua aksi tulis. Label MVP, bukan kontrol akses. */
export function PilihPeran() {
  const [role, setRole] = useState(DEFAULT_PERAN);
  useEffect(() => setRole(readPeran()), []);
  return <label className="s2-field s2-peran">Peran sesi Anda
    <select value={role} onChange={e => { setRole(e.target.value); writePeran(e.target.value); }}>
      {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
    <small>Hanya label sesi lokal untuk uji, bukan kontrol akses. Dipakai pada semua aksi simpan di halaman ini.</small>
  </label>;
}

/** Rupiah yang tidak patah di tengah angka. */
export function Uang({ value }: { value: string | null | undefined }) {
  return <span className="s2-uang">{rupiah(value)}</span>;
}
