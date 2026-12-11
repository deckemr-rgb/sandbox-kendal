"use client";

import { useCallback, useEffect, useState } from "react";
import { FlowPanel } from "../aliran/flow-panel";
import {
  ApiError, PERAN_BOLEH, ROLES, basisSentence, blockerSentence, dateId, download, errorText, fieldLabel, kindLabel, parseBasis, plainEvidence, plainReason, printHtml, ruleLabel, smallCell, statusLabel, v4, type BasisItem,
  type Alternative, type Review, type Sheet,
} from "../sistem2";
import { Disclaimer, Ilustratif, Kosong, NavSistem2, Pesan, TabelGulir, Uang } from "../sistem2-ui";
import { readEntry, saveEntry } from "./arsip";

type ExportBody = { body?: string; content_type?: string; illustrative_banner?: string | null };

const basisItems = (sheet: Sheet): BasisItem[] => sheet.status_basis.map(b => parseBasis(b.detail)).filter((x): x is BasisItem => x !== null);

/** Dasar status: butir dengan aturan yang sama digabung di bawah satu judul; teks mentah mesin dipetakan ke bahasa awam. */
function BasisList({ sheet }: { sheet: Sheet }) {
  const groups = new Map<string, Sheet["status_basis"]>();
  for (const b of sheet.status_basis) groups.set(b.rule, [...(groups.get(b.rule) ?? []), b]);
  return <ul className="s2-list" data-testid="dasar-status">{[...groups].map(([rule, items]) => <li key={rule}>
    <strong>{ruleLabel(rule)}</strong>
    <ul>{items.map((b, i) => { const parsed = parseBasis(b.detail); return <li key={i}>{parsed ? basisSentence(parsed) : b.detail}</li>; })}</ul>
    <small>Kebijakan {sheet.policy_version}; nilai ambang berlabel usulan sampai disetujui.</small>
  </li>)}</ul>;
}

function Options({ options }: { options: Alternative[] }) {
  if (!options.length) return <p><Kosong alasan="belum ada opsi dalam lembar ini" /></p>;
  return <TabelGulir nama="Tabel opsi dan biaya">
    <table>
      <caption className="s2-sr">Opsi yang dipertimbangkan, biaya, manfaat, dan pihak terdampak</caption>
      <thead><tr><th scope="col">Opsi</th><th scope="col">Relokasi</th><th scope="col">Biaya</th><th scope="col">Manfaat</th><th scope="col">Pihak terdampak (agregat)</th></tr></thead>
      <tbody>{options.map(o => <tr key={o.alt_id}>
        <th scope="row">{kindLabel(o.kind)}<small>{o.alt_id}{o.site_candidate_id ? " · tapak " + o.site_candidate_id : ""}</small>
          {o.excluded_reasons.length > 0 && <small>Dikecualikan: {o.excluded_reasons.join("; ")}</small>}</th>
        <td>{o.relocation === "tanpa" ? "Tanpa relokasi" : "Berpotensi ada relokasi"}</td>
        <td><dl className="s2-dl">{Object.entries(o.costs).map(([k, v]) => <div key={k}><dt>{fieldLabel(k)}</dt><dd>{v === null ? <Kosong /> : <Uang value={v} />}</dd></div>)}</dl></td>
        <td><dl className="s2-dl">{Object.entries(o.benefits).map(([k, v]) => <div key={k}><dt>{fieldLabel(k)}</dt><dd>{v === null ? <Kosong /> : v.toLocaleString("id-ID")}</dd></div>)}</dl></td>
        <td>{o.affected ? <dl className="s2-dl" data-testid="terdampak">
          <div><dt>Rumah tangga</dt><dd>{smallCell(o.affected.households)}</dd></div>
          <div><dt>Penyewa</dt><dd>{smallCell(o.affected.tenants)}</dd></div>
          <div><dt>Pemilik</dt><dd>{smallCell(o.affected.owners)}</dd></div>
          <div><dt>Usaha</dt><dd>{smallCell(o.affected.businesses)}</dd></div>
          <div><dt>Layanan lokal</dt><dd>{smallCell(o.affected.local_services)}</dd></div>
          <div><dt>Jejaring nafkah</dt><dd>{smallCell(o.affected.livelihood_networks)}</dd></div>
          <div><dt>Per tanggal</dt><dd>{o.affected.as_of}</dd></div>
        </dl> : <Kosong alasan="tidak ada relokasi atau data terdampak belum tersedia" />}</td>
      </tr>)}</tbody>
    </table>
  </TabelGulir>;
}

export function SheetView({ sheetId }: { sheetId: string }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [role, setRole] = useState("penelaah");
  const [decision, setDecision] = useState("tetap");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState("");
  const [exported, setExported] = useState("");
  const [formError, setFormError] = useState("");

  const load = useCallback(async (): Promise<boolean> => {
    const cached = readEntry(sheetId);
    try {
      const fresh = await v4<Sheet>("/decision-sheets/" + encodeURIComponent(sheetId));
      setSheet(fresh); saveEntry(fresh); setReviews(cached?.reviews ?? []); setNotice(""); setError("");
      return true;
    } catch (e) {
      if (cached) {
        setSheet(cached.sheet); setReviews(cached.reviews);
        setNotice("Layanan belum mengirim ulang lembar ini, jadi yang tampil adalah salinan tersimpan di peramban ini. Alasan: " + errorText(e));
        setError("");
        return false;
      }
      setSheet(null); setError(errorText(e));
      return false;
    }
  }, [sheetId]);
  useEffect(() => { setLoading(true); void load().finally(() => setLoading(false)); }, [load]);

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!sheet) return;
    setFormError(""); setConflict("");
    if (!reason.trim()) { setFormError("Tuliskan alasan tinjauan. Alasan wajib dicatat."); return; }
    setBusy(true);
    try {
      const rec = await v4<Review>(`/decision-sheets/${encodeURIComponent(sheet.sheet_id)}/reviews`, {
        method: "POST", role, body: { role, decision: decision.trim(), reason: reason.trim(), expected_revision: sheet.revision },
      });
      const next = [rec, ...reviews];
      setReviews(next); saveEntry(sheet, next); setReason("");
      setNotice(`Tinjauan tercatat pada revisi ${rec.revision}.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflict(errorText(err));
        await load();
      } else setFormError(errorText(err));
    } finally { setBusy(false); }
  }

  async function exportAs(format: "json" | "csv" | "html", print = false) {
    if (!sheet) return;
    setExported("");
    try {
      const res = await fetch(`/api/v4/kendal/decision-sheets/${encodeURIComponent(sheet.sheet_id)}/export/${format}`, { headers: { Accept: "application/json, text/*" } });
      const text = await res.text();
      if (!res.ok) { let m = "Ekspor gagal."; try { m = JSON.parse(text).message ?? m; } catch { /* teks biasa */ } throw new ApiError(res.status, "ekspor", m); }
      let body = text, mime = format === "json" ? "application/json" : format === "csv" ? "text/csv" : "text/html";
      try { const j = JSON.parse(text) as ExportBody; if (typeof j.body === "string") { body = j.body; mime = j.content_type ?? mime; if (j.illustrative_banner) setExported(j.illustrative_banner); } } catch { /* respons teks mentah */ }
      if (print) printHtml(body);
      else download(`lembar-${sheet.sheet_id}-r${sheet.revision}.${format}`, mime, body);
    } catch (err) { setFormError(errorText(err)); }
  }

  if (loading) return <div className="s2-page"><Pesan jenis="info">Memuat lembar…</Pesan></div>;
  if (!sheet) return <div className="s2-page"><Pesan jenis="galat">Lembar tidak dapat dibuka. {error} <a href="/atlas/simulasi/lembar">Kembali ke daftar lembar</a></Pesan></div>;

  const lastReview = reviews[0];
  return <div className="s2-page" data-sheet={sheet.sheet_id}>
    <NavSistem2 aktif="lembar" />
    <p><a href="/atlas/simulasi/lembar">← Daftar lembar</a> · <a href={"/atlas/simulasi/aliran?run=" + encodeURIComponent(sheet.run_id)}>Aliran dampak run ini</a></p>
    <header className="s2-hero">
      <p className="s2-eyebrow">Lembar pertimbangan · revisi {sheet.revision}</p>
      <h1>{sheet.requested_decision}</h1>
      <p className="s2-status" data-testid="status-lembar"><span className="s2-chip">{statusLabel(sheet.status)}</span> <span>Rekomendasi sistem, bukan keputusan resmi.</span></p>
    </header>
    {sheet.mode === "illustrative" && <Ilustratif alasan={sheet.illustrative_reasons.map(plainReason)} />}
    {notice && <Pesan jenis="info">{notice}</Pesan>}

    <section className="s2-panel" aria-labelledby="dasar"><h2 id="dasar">Dasar status</h2>
      <BasisList sheet={sheet} />
    </section>

    <div className="s2-cols">
      <section className="s2-panel" aria-labelledby="hambatan"><h2 id="hambatan">Yang masih menghambat</h2>
        {sheet.blockers.length ? <ul>{sheet.blockers.map(b => <li key={b}>{blockerSentence(b, basisItems(sheet))}</li>)}</ul> : <p className="s2-muted">Tidak ada penghambat tercatat.</p>}</section>
      <section className="s2-panel" aria-labelledby="langkah"><h2 id="langkah">Langkah aman berikutnya</h2>
        {sheet.safe_next_steps.length ? <ul>{sheet.safe_next_steps.map(b => <li key={b}>{b}</li>)}</ul> : <p><Kosong alasan="belum ada langkah aman yang disarankan" /></p>}</section>
    </div>

    <section className="s2-panel" aria-labelledby="opsi"><h2 id="opsi">Opsi, biaya, dan manfaat</h2><Options options={sheet.options} /></section>

    <div className="s2-cols">
      <section className="s2-panel" aria-labelledby="pihak"><h2 id="pihak">Pihak yang terdampak</h2>
        {sheet.affected_parties.length ? <ul>{sheet.affected_parties.map(p => <li key={p}>{p}</li>)}</ul> : <p><Kosong alasan="belum ada pihak terdampak yang tercatat" /></p>}
        <p className="s2-muted">Hanya agregat yang ditampilkan. Rincian alamat dan hunian dibatasi untuk peran berwenang.</p></section>
      <section className="s2-panel" aria-labelledby="pembalik"><h2 id="pembalik">Bukti yang dapat membalik status</h2>
        {sheet.reversal_evidence.length ? <ul>{sheet.reversal_evidence.map(p => <li key={p}>{plainEvidence(p)}</li>)}</ul> : <p><Kosong /></p>}
        <p><strong>Kewenangan:</strong> {sheet.authority}</p></section>
    </div>

    <section className="s2-panel" aria-labelledby="forum"><h2 id="forum">Rekomendasi dan keputusan forum</h2>
      <div className="s2-cols">
        <div><h3>Rekomendasi sistem</h3><p>{statusLabel(sheet.status)}</p></div>
        <div><h3>Keputusan forum</h3>{lastReview
          ? <p>Tinjauan terakhir ({ROLES.find(r => r[0] === lastReview.role)?.[1] ?? lastReview.role}): <strong>{lastReview.decision}</strong>. Ini catatan penelaah, belum tentu keputusan forum.</p>
          : <p><Kosong alasan="keputusan forum belum dicatat" /></p>}</div>
      </div>
    </section>

    <section className="s2-panel" aria-labelledby="tindak"><h2 id="tindak">Tindak lanjut, keberatan, dan rencana realisasi</h2>
      <h3>Tindak lanjut</h3>
      {sheet.follow_ups.length ? <ul>{sheet.follow_ups.map((f, i) => <li key={i}>{f.owner} · tenggat {f.due}</li>)}</ul> : <p><Kosong alasan="belum ada tindak lanjut" /></p>}
      <h3>Keberatan</h3>
      {sheet.objections.length ? <ul>{sheet.objections.map((o, i) => <li key={i}>{o.by}: {o.text} <small>({dateId(o.at)})</small></li>)}</ul> : <p className="s2-muted">Belum ada keberatan tercatat.</p>}
      <h3>Rencana pembandingan realisasi</h3>
      {sheet.realization_plan ? <p>{sheet.realization_plan}</p> : <p><Kosong alasan="belum ada rencana realisasi" /></p>}
    </section>

    <section className="s2-panel" aria-labelledby="riwayat"><h2 id="riwayat">Riwayat revisi dan tinjauan</h2>
      <p>Revisi saat ini: <strong>{sheet.revision}</strong></p>
      {reviews.length === 0 ? <p className="s2-muted">Belum ada tinjauan pada lembar ini.</p>
        : <TabelGulir nama="Riwayat tinjauan"><table><caption className="s2-sr">Riwayat tinjauan</caption>
          <thead><tr><th scope="col">Waktu</th><th scope="col">Revisi</th><th scope="col">Peran</th><th scope="col">Keputusan</th><th scope="col">Alasan</th></tr></thead>
          <tbody>{reviews.map(r => <tr key={r.review_id}><td>{dateId(r.at)}</td><td>{r.revision}</td><td>{ROLES.find(x => x[0] === r.role)?.[1] ?? r.role}</td><td>{r.decision}</td><td>{r.reason}</td></tr>)}</tbody></table></TabelGulir>}

      <form onSubmit={e => void submitReview(e)} className="s2-form" aria-label="Kirim tinjauan">
        <h3>Kirim tinjauan</h3>
        <p className="s2-muted">Tinjauan dikaitkan dengan revisi {sheet.revision}. Peran di sini hanya label sesi, bukan kontrol akses.</p>
        <label className="s2-field">Peran
          <select value={role} onChange={e => setRole(e.target.value)}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="s2-field">Keputusan penelaah<input required value={decision} onChange={e => setDecision(e.target.value)} /></label>
        <label className="s2-field">Alasan<textarea aria-required="true" rows={3} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <p className="s2-muted">Jangan menuliskan nomor KTP, telepon, atau email. Teks seperti itu akan ditolak.</p>
        {conflict && <Pesan jenis="galat">{conflict}</Pesan>}
        {formError && <Pesan jenis="galat">{formError}</Pesan>}
        <div className="s2-actions"><button type="submit" className="s2-primary" disabled={busy}>{busy ? "Mengirim…" : "Kirim tinjauan"}</button></div>
      </form>
    </section>

    <section className="s2-panel" aria-labelledby="ekspor"><h2 id="ekspor">Ekspor dan cetak</h2>
      <div className="s2-actions">
        <button type="button" onClick={() => void exportAs("json")}>Unduh JSON</button>
        <button type="button" onClick={() => void exportAs("csv")}>Unduh CSV</button>
        <button type="button" onClick={() => void exportAs("html")}>Unduh HTML</button>
        <button type="button" onClick={() => void exportAs("html", true)}>Cetak atau simpan PDF</button>
      </div>
      {exported && <Pesan jenis="peringatan" ><span data-testid="banner-ekspor">{exported}</span></Pesan>}
    </section>

    <FlowPanel runId={sheet.run_id} />
    <Disclaimer extra={`Versi kebijakan ${sheet.policy_version}. Inventaris OSM bisa tidak lengkap.`} />
  </div>;
}
