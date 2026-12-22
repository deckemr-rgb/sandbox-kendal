"use client";

import { useEffect, useState } from "react";
import { PERAN_BOLEH, errorText, statusLabel, v4, type Sheet } from "../sistem2";
import { Disclaimer, NavSistem2, Pesan } from "../sistem2-ui";
import { listEntries, saveEntry } from "./arsip";

export function SheetList() {
  const [entries, setEntries] = useState<ReturnType<typeof listEntries>>([]);
  const [runId, setRunId] = useState("");
  const [decision, setDecision] = useState("");
  const [ceiling, setCeiling] = useState("");
  const [priceYear, setPriceYear] = useState("");
  const [ceilingSource, setCeilingSource] = useState("");
  const [feasibility, setFeasibility] = useState<"missing_input" | "computed">("missing_input");
  const [route, setRoute] = useState(false);
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");
  const [openId, setOpenId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setEntries(listEntries()), []);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (!runId.trim()) { setError("Isi ID run hasil simulasi. ID ini didapat dari hasil simulasi proyek (halaman Simulasi) dan berbentuk kode, bukan nama proyek."); return; }
    if (!decision.trim()) { setError("Tuliskan keputusan yang diminta, misalnya apakah usulan dilanjutkan ke studi kelayakan."); return; }
    const hasCeiling = ceiling.trim() !== "";
    if (hasCeiling && (!priceYear.trim() || !ceilingSource.trim())) { setError("Pagu perlu disertai tahun harga dan sumbernya, atau kosongkan pagu bila belum diketahui."); return; }
    setBusy(true);
    try {
      const sheet = await v4<Sheet>("/decision-sheets", { method: "POST", body: {
        run_id: runId.trim(), requested_decision: decision.trim(),
        inputs: {
          budget_ceiling: hasCeiling ? { value: ceiling.trim(), price_year: Number(priceYear), source: ceilingSource.trim() } : null,
          financial_feasibility: feasibility, vulnerable_route_verified: route,
        },
        follow_ups: owner.trim() && due ? [{ owner: owner.trim(), due }] : [],
      } });
      saveEntry(sheet);
      window.location.assign("/atlas/simulasi/lembar/" + encodeURIComponent(sheet.sheet_id));
    } catch (err) { setError(errorText(err, PERAN_BOLEH.lembar)); setBusy(false); }
  }

  return <div className="s2-page">
    <NavSistem2 aktif="lembar" />
    <header className="s2-hero">
      <p className="s2-eyebrow">Sistem 2 · Simulasi proyek</p>
      <h1>Lembar pertimbangan</h1>
      <p>Ringkasan untuk membantu penelaah menimbang sebuah usulan: apa statusnya, apa dasarnya, apa yang menghambat, dan langkah aman berikutnya.</p>
    </header>

    <section className="s2-panel" aria-labelledby="lembar-baru">
      <h2 id="lembar-baru">Susun lembar baru</h2>
      <p className="s2-muted">Lembar disusun dari sebuah run hasil simulasi. Belum punya ID run? Jalankan simulasi di <a href="/atlas/simulasi/klasik">halaman Simulasi</a>, lalu salin ID run-nya ke sini. Peran yang boleh menyusun lembar: perencana, analis, penelaah, wali data, dan fasilitator.</p>
      <form onSubmit={e => void submit(e)} className="s2-form" noValidate>
        <label className="s2-field">ID run hasil simulasi<input aria-required="true" aria-invalid={!!error && !runId.trim()} value={runId} onChange={e => setRunId(e.target.value)} autoComplete="off" /></label>
        <label className="s2-field">Keputusan yang diminta<input aria-required="true" value={decision} onChange={e => setDecision(e.target.value)} placeholder="Contoh: apakah usulan dilanjutkan ke studi kelayakan?" /></label>
        <fieldset className="s2-fieldset">
          <legend>Pagu anggaran (boleh dikosongkan bila belum diketahui)</legend>
          <label className="s2-field">Nilai pagu (rupiah)<input inputMode="numeric" value={ceiling} onChange={e => setCeiling(e.target.value)} /></label>
          <label className="s2-field">Tahun harga<input inputMode="numeric" value={priceYear} onChange={e => setPriceYear(e.target.value)} /></label>
          <label className="s2-field">Sumber pagu<input value={ceilingSource} onChange={e => setCeilingSource(e.target.value)} /></label>
        </fieldset>
        <label className="s2-field">Kelayakan keuangan
          <select value={feasibility} onChange={e => setFeasibility(e.target.value as "computed" | "missing_input")}>
            <option value="missing_input">Belum dihitung</option>
            <option value="computed">Sudah dihitung</option>
          </select>
        </label>
        <label className="s2-check"><input type="checkbox" checked={route} onChange={e => setRoute(e.target.checked)} /> Rute kelompok rentan sudah diverifikasi di lapangan</label>
        <fieldset className="s2-fieldset">
          <legend>Tindak lanjut (opsional)</legend>
          <label className="s2-field">Penanggung jawab<input value={owner} onChange={e => setOwner(e.target.value)} /></label>
          <label className="s2-field">Tenggat<input type="date" value={due} onChange={e => setDue(e.target.value)} /></label>
        </fieldset>
        {error && <Pesan jenis="galat">{error}</Pesan>}
        <div className="s2-actions"><button type="submit" className="s2-primary" disabled={busy}>{busy ? "Menyusun…" : "Susun lembar"}</button></div>
      </form>
    </section>

    <section className="s2-panel" aria-labelledby="lembar-daftar">
      <h2 id="lembar-daftar">Lembar di peramban ini</h2>
      <p className="s2-muted">Daftar ini hanya memuat lembar yang Anda susun atau buka di peramban ini; layanan belum menyediakan daftar bersama. Untuk lembar lain, tempel ID lembarnya pada kolom di bawah.</p>
      {entries.length === 0 ? <p className="s2-muted">Belum ada lembar yang disusun atau dibuka di peramban ini.</p>
        : <ul className="s2-list">{entries.map(({ sheet }) => <li key={sheet.sheet_id}>
          <a href={"/atlas/simulasi/lembar/" + encodeURIComponent(sheet.sheet_id)}>{sheet.requested_decision}</a>
          <small>{statusLabel(sheet.status)} · revisi {sheet.revision}{sheet.mode === "illustrative" ? " · ILUSTRATIF" : ""}</small>
        </li>)}</ul>}
      <form className="s2-inline" onSubmit={e => { e.preventDefault(); if (openId.trim()) window.location.assign("/atlas/simulasi/lembar/" + encodeURIComponent(openId.trim())); }}>
        <label className="s2-field">Buka lembar dengan ID<input value={openId} onChange={e => setOpenId(e.target.value)} autoComplete="off" /></label>
        <button type="submit" disabled={!openId.trim()}>Buka</button>
      </form>
    </section>
    <Disclaimer />
  </div>;
}
