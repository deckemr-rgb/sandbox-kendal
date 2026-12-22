"use client";

import { useEffect, useState } from "react";
import { NavSistem2 } from "../sistem2-ui";
import { FlowPanel } from "./flow-panel";

export function FlowWorkspace() {
  const [input, setInput] = useState("");
  const [runId, setRunId] = useState("");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("run") ?? "";
    setInput(q); setRunId(q);
  }, []);
  return <div className="s2-page">
    <NavSistem2 aktif="aliran" />
    <header className="s2-hero">
      <p className="s2-eyebrow">Sistem 2 · Simulasi proyek</p>
      <h1>Aliran dampak</h1>
      <p>Lihat ke mana uang proyek mengalir, langkah demi langkah, dan ubah porsi untuk melihat pengaruhnya ke hilir.</p>
    </header>
    <form className="s2-panel s2-inline" onSubmit={e => { e.preventDefault(); const v = input.trim(); setRunId(v); history.replaceState(null, "", v ? "?run=" + encodeURIComponent(v) : location.pathname); }}>
      <label className="s2-field">ID run hasil simulasi
        <input value={input} onChange={e => setInput(e.target.value)} placeholder="Tempel ID run" autoComplete="off" />
      </label>
      <button type="submit" className="s2-primary" disabled={!input.trim()}>Tampilkan aliran</button>
    </form>
    {runId ? <FlowPanel key={runId} runId={runId} /> : <p className="s2-muted">Masukkan ID run untuk menampilkan aliran dampaknya. ID run didapat dari hasil simulasi proyek di <a href="/atlas/simulasi/klasik">halaman Simulasi</a>, atau dari lembar pertimbangan (<a href="/atlas/simulasi/lembar">daftar lembar</a>), dan berbentuk kode.</p>}
  </div>;
}
