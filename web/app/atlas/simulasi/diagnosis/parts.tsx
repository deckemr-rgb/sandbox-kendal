"use client";
import type { ReactNode } from "react";
import { AlertTriangle, Info, Loader2, RefreshCw } from "lucide-react";
import type { ApiError, Resource } from "./v4-api";
import { ROLE_LABEL, reasonLabel, type Role } from "./v4-api";
import "./v4.css";

const TABS = [
  ["/atlas/simulasi/data", "Data dan cakupan"],
  ["/atlas/simulasi/diagnosis", "Diagnosis dan prioritas"],
  ["/atlas/simulasi/diagnosis/tapak", "Perbandingan tapak"],
  ["/atlas/simulasi/diagnosis/hunian", "Pemeriksaan hunian"],
] as const;

export function PageHead({ active, title, lead }: { active: string; title: string; lead: string }) {
  return (
    <header className="k4-head">
      <p className="k4-eyebrow">Diagnosis wilayah · Sistem 1</p>
      <h1>{title}</h1>
      <p className="k4-lead">{lead}</p>
      <nav aria-label="Halaman diagnosis wilayah" className="k4-tabs">
        {TABS.map(([href, label]) => <a key={href} href={href} aria-current={href === active ? "page" : undefined}>{label}</a>)}
      </nav>
    </header>
  );
}

export type Tone = "ok" | "warn" | "bad" | "na" | "info" | "synthetic";
const GLYPH: Record<Tone, string> = { ok: "✔", warn: "▲", bad: "✖", na: "○", info: "ℹ", synthetic: "◇" };
// Status selalu berupa teks; warna dan simbol hanya penguat.
export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={"k4-chip k4-" + tone}><span aria-hidden="true">{GLYPH[tone]}</span> {children}</span>;
}

export function SyntheticBanner({ children }: { children?: ReactNode }) {
  return (
    <div className="k4-banner" role="note" data-testid="banner-ilustratif">
      <AlertTriangle size={18} aria-hidden="true" />
      <p><strong>Ilustratif · data sintetis.</strong> {children ?? "Hasil ini memakai contoh sintetis dan bukan bukti penentu keputusan."}</p>
    </div>
  );
}

// Nilai kosong ditulis "belum tersedia" beserta alasannya, tidak pernah sebagai angka nol.
export function NotAvailable({ reasons, children }: { reasons?: string[]; children?: ReactNode }) {
  return (
    <span className="k4-na">
      <strong>Belum tersedia</strong>
      {(reasons?.length || children) ? <span className="k4-why"> · alasan: {children ?? reasons!.map(reasonLabel).join(", ")}</span> : null}
    </span>
  );
}

export function ErrorBox({ error, onRetry, what, roles }: { error: ApiError; onRetry?: () => void; what: string; roles?: Role[] }) {
  const fields = Object.entries(error.fields);
  return (
    <div className="k4-error" role="alert">
      <p><strong>{what} gagal dimuat.</strong> {error.message}</p>
      {fields.length > 0 && <ul>{fields.map(([name, text]) => <li key={name}><code>{name}</code>: {text}</li>)}</ul>}
      {error.httpStatus === 403 && <p data-testid="saran-peran">Peran sesi ini tidak boleh melakukan aksi tersebut.{roles?.length ? " Peran yang boleh: " + roles.map(r => ROLE_LABEL[r]).join(", ") + "." : ""} Ganti peran sesi pada formulir lalu jalankan lagi.</p>}
      <p className="k4-meta">Kode: {error.code}{error.httpStatus ? " · HTTP " + error.httpStatus : ""}{error.runId ? " · run " + error.runId : ""}</p>
      {onRetry && <button type="button" onClick={onRetry}><RefreshCw size={15} aria-hidden="true" /> Coba lagi</button>}
    </div>
  );
}

export function Loading({ what }: { what: string }) {
  return <p className="k4-loading" role="status"><Loader2 size={16} aria-hidden="true" className="k4-spin" /> Memuat {what}…</p>;
}

export function Section<T>({ title, state, reload, children, id, aside }: {
  title: string; state: Resource<T>; reload?: () => void; id: string; aside?: ReactNode; children: (data: T) => ReactNode;
}) {
  return (
    <section className="k4-panel" aria-labelledby={id + "-h"} data-state={state.phase}>
      <div className="k4-panel-head"><h2 id={id + "-h"}>{title}</h2>{aside}</div>
      {state.phase === "loading" && <Loading what={title.toLowerCase()} />}
      {state.phase === "error" && <ErrorBox error={state.error} onRetry={reload} what={title} />}
      {state.phase === "ok" && children(state.data)}
    </section>
  );
}

// Ringkasan keadaan sebagian: daftar bagian yang gagal tanpa menyembunyikan bagian yang berhasil.
export function PartialNotice({ failed }: { failed: string[] }) {
  if (!failed.length) return null;
  return (
    <div className="k4-partial" role="status" data-testid="sebagian">
      <Info size={18} aria-hidden="true" />
      <p><strong>Sebagian data belum termuat.</strong> Bagian yang gagal: {failed.join(", ")}. Bagian lain tetap dapat dibaca.</p>
    </div>
  );
}

export function Scroller({ label, children }: { label: string; children: ReactNode }) {
  return <><div className="k4-scroll" role="region" aria-label={label} tabIndex={0}>{children}</div><p className="k4-scrollnote">Tabel dapat digulir ke samping untuk melihat semua kolom.</p></>;
}

// Pemilih peran sesi (label MVP; header X-Sandbox-Role, bukan kontrol akses).
export function RolePicker({ value, roles, onChange }: { value: Role; roles: Role[]; onChange: (role: Role) => void }) {
  return (
    <label>Peran sesi (label MVP, bukan keamanan)
      <select value={value} onChange={event => onChange(event.currentTarget.value as Role)} data-testid="peran">
        {roles.map(role => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
      </select>
    </label>
  );
}

export function InfoNote({ children, testId }: { children: ReactNode; testId?: string }) {
  return <div className="k4-partial" role="note" data-testid={testId}><Info size={18} aria-hidden="true" /><p>{children}</p></div>;
}
