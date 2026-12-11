"use client";

import type { ReactNode } from "react";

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
  return <nav className="s2-subnav" aria-label="Alat Sistem 2">
    {TAUTAN.map(([id, href, nama]) => <a key={id} href={href} aria-current={id === aktif ? "page" : undefined}>{nama}</a>)}
  </nav>;
}
