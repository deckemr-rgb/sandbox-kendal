"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { decimalToString, mulDecimal, parseDecimal, percentToRatio, ratioToPercent } from "../desimal";
import { channelLabel, compactRupiah, errorText, esc, printHtml, rupiah, v4, type Flow, type Flows } from "../sistem2";
import { Disclaimer, Kosong, Pesan, TabelGulir, Uang } from "../sistem2-ui";

const ORDER = ["procurement", "user_saving", "operation"] as const;

/** Hitung ulang rantai dari akar ke hilir; porsi yang diubah memengaruhi semua arus di bawahnya. */
function recompute(flows: Flow[], pct: Record<string, string>) {
  const out = new Map<string, { base: bigint; ratio: bigint; value: bigint }>();
  for (const f of flows) {
    const parent = f.parent_flow_id ? out.get(f.parent_flow_id) : undefined;
    const base = parent ? parent.value : parseDecimal(f.base_value) ?? 0n;
    const ratio = pct[f.flow_id] !== undefined && !porsiError(pct[f.flow_id]) ? percentToRatio(pct[f.flow_id]) ?? parseDecimal(f.ratio) ?? 0n : parseDecimal(f.ratio) ?? 0n;
    out.set(f.flow_id, { base, ratio, value: mulDecimal(base, ratio) });
  }
  return out;
}

/** Porsi harus angka 0-100 (persen). Mengembalikan pesan galat atau "". */
function porsiError(text: string): string {
  if (text.trim() === "") return "Isi porsi antara 0 dan 100 persen.";
  const v = parseDecimal(text);
  if (v === null) return "Porsi harus berupa angka, misalnya 60.";
  if (v < 0n || v > 100n * 10n ** 18n) return "Porsi harus antara 0 dan 100 persen.";
  return "";
}

export function FlowPanel({ runId }: { runId: string }) {
  const [data, setData] = useState<Flows | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pct, setPct] = useState<Record<string, string>>({});
  const [payee, setPayee] = useState("");
  const [guard, setGuard] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError(""); setGuard("");
    try { setData(await v4<Flows>(`/runs/${encodeURIComponent(runId)}/flows`)); setPct({}); }
    catch (e) { setData(null); setError(errorText(e)); }
    finally { setLoading(false); }
  }, [runId]);
  useEffect(() => { void load(); }, [load]);

  const computed = useMemo(() => recompute(data?.flows ?? [], pct), [data, pct]);
  const payees = useMemo(() => [...new Set((data?.flows ?? []).map(f => f.payee))], [data]);
  const changed = Object.keys(pct).some(id => {
    const f = data?.flows.find(x => x.flow_id === id);
    return f && !porsiError(pct[id]) && ratioToPercent(f.ratio) !== pct[id];
  });

  async function tryTotal() {
    setGuard("");
    try {
      await v4(`/runs/${encodeURIComponent(runId)}/flows?aggregate=semua_tahap`);
      setGuard("Layanan tidak menjumlahkan tahap. Setiap tahap tetap ditampilkan sendiri-sendiri.");
    } catch (e) {
      setGuard(errorText(e));
    }
  }

  function summary() {
    if (!data) return;
    const rows = ORDER.map(ch => {
      const list = data.flows.filter(f => f.channel === ch);
      return `<h2>${esc(channelLabel(ch))}</h2>` + (list.length
        ? `<table border="1" cellpadding="4"><tr><th>Penerima</th><th>Dasar</th><th>Porsi</th><th>Nilai</th></tr>` +
          list.map(f => { const c = computed.get(f.flow_id)!; return `<tr><td>${esc(f.payee)}</td><td>${esc(rupiah(decimalToString(c.base)))}</td><td>${esc(decimalToString(c.ratio * 100n))}%</td><td>${esc(rupiah(decimalToString(c.value)))}</td></tr>`; }).join("") + "</table>"
        : "<p>Belum ada data untuk jalur ini (bukan nol).</p>");
    }).join("");
    printHtml(`<!doctype html><html lang="id"><meta charset="utf-8"><title>Ringkasan aliran dampak</title><body style="font:14px system-ui"><h1>Ringkasan aliran dampak</h1><p>Run ${esc(data.run_id)}${changed ? " — memuat porsi yang disimulasikan di layar" : ""}.</p>${rows}<p>Tiap tahap dan jalur ditampilkan terpisah, tidak dijumlahkan. Hasil ini bukan persetujuan resmi dan bukan pengganti kajian resmi.</p></body></html>`);
  }

  if (loading) return <Pesan jenis="info">Memuat aliran dampak…</Pesan>;
  if (error) return <Pesan jenis="galat">{error} <button type="button" onClick={() => void load()}>Coba lagi</button></Pesan>;
  if (!data) return null;

  const visible = (ch: string) => data.flows.filter(f => f.channel === ch && (!payee || f.payee === payee));
  return <section className="s2-panel" aria-labelledby="aliran-judul" data-testid="panel-aliran">
    <header className="s2-head">
      <div><h2 id="aliran-judul">Aliran dampak ekonomi</h2><p className="s2-muted">Run {data.run_id}. Setiap langkah memakai hasil langkah sebelumnya sebagai dasar.</p></div>
      <div className="s2-actions">
        <button type="button" onClick={summary}>Cetak ringkasan</button>
        <button type="button" onClick={() => void tryTotal()}>Jumlahkan semua tahap</button>
      </div>
    </header>
    {data.cross_stage_sum_forbidden && <Pesan jenis="peringatan"><strong>Tahap tidak boleh dijumlahkan.</strong> Belanja konstruksi, penggunaan layanan, dan operasi tahunan berbeda sifatnya, jadi tidak ada angka total lintas tahap.</Pesan>}
    {guard && <Pesan jenis="galat">{guard}</Pesan>}
    <label className="s2-field">Penerima
      <select value={payee} onChange={e => setPayee(e.target.value)}>
        <option value="">Semua penerima</option>
        {payees.map(p => <option key={p} value={p}>{p}</option>)}
      </select>
    </label>
    {ORDER.map(ch => {
      const rows = visible(ch);
      const any = data.flows.some(f => f.channel === ch);
      return <div key={ch} className="s2-flowgroup" data-channel={ch}>
        <h3>{channelLabel(ch)}</h3>
        {!any ? <p><Kosong alasan="belum ada aliran untuk jalur ini; ini bukan nol" /></p>
          : rows.length === 0 ? <p className="s2-muted">Tidak ada aliran untuk penerima yang dipilih.</p>
          : <TabelGulir nama={"Tabel " + channelLabel(ch)}>
            <table>
              <caption className="s2-sr">{channelLabel(ch)}: dasar, porsi, dan nilai tiap langkah</caption>
              <thead><tr><th scope="col">Penerima</th><th scope="col">Dari → ke</th><th scope="col">Dasar</th><th scope="col">Porsi (%)</th><th scope="col">Nilai</th><th scope="col">Rekonsiliasi</th></tr></thead>
              <tbody>{rows.map(f => {
                const c = computed.get(f.flow_id)!;
                const rec = data.reconciliation.find(r => r.flow_id === f.flow_id);
                const edited = pct[f.flow_id] !== undefined && ratioToPercent(f.ratio) !== pct[f.flow_id];
                const value = decimalToString(c.value);
                return <tr key={f.flow_id} data-flow={f.flow_id} className={edited || rupiah(value) !== rupiah(f.value) ? "s2-ubah" : undefined}>
                  <th scope="row">{f.payee}<small>{f.payer} membayar{f.parent_flow_id ? " · dari " + f.parent_flow_id : " · langkah awal"}</small></th>
                  <td>{f.from_geo} → {f.to_geo}<small>{f.period}</small></td>
                  <td><span className="s2-uang">{rupiah(decimalToString(c.base))}</span></td>
                  <td><input aria-label={`Porsi ${f.payee} (persen)`} inputMode="decimal" value={pct[f.flow_id] ?? ratioToPercent(f.ratio)}
                    aria-invalid={pct[f.flow_id] !== undefined && !!porsiError(pct[f.flow_id])} aria-describedby={pct[f.flow_id] !== undefined && porsiError(pct[f.flow_id]) ? "err-" + f.flow_id : undefined}
                    onChange={e => setPct(p => ({ ...p, [f.flow_id]: e.target.value }))} />
                    {pct[f.flow_id] !== undefined && porsiError(pct[f.flow_id]) && <small id={"err-" + f.flow_id} className="s2-inline-err" role="alert">{porsiError(pct[f.flow_id])} Angka lama tetap dipakai.</small>}</td>
                  <td><strong className="s2-uang">{rupiah(value)}</strong><small>{compactRupiah(value)}</small>
                    {c.value === 0n && <small>{c.ratio === 0n ? "Nol karena porsi 0%, bukan data kosong." : c.base === 0n ? "Nol karena langkah sebelumnya bernilai nol." : "Nol menurut hitungan, bukan data kosong."}</small>}
                    {rupiah(value) !== rupiah(f.value) && <small>Semula <span className="s2-uang">{rupiah(f.value)}</span></small>}</td>
                  <td>{!rec || rec.child_base_equals_parent_value === null ? "Langkah awal" : rec.child_base_equals_parent_value ? "Cocok dengan langkah induk" : "Tidak cocok"}</td>
                </tr>;
              })}</tbody>
            </table>
          </TabelGulir>}
      </div>;
    })}
    {changed && <Pesan jenis="info">Angka di atas disimulasikan di layar dari porsi yang Anda ubah. Ini bukan hasil resmi dari layanan.{" "}
      <button type="button" onClick={() => setPct({})}>Kembalikan porsi semula</button></Pesan>}
    <Disclaimer />
  </section>;
}
