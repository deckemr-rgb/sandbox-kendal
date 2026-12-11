"use client";

import { useState } from "react";
import { PERAN_BOLEH, errorText, fieldLabel, reasonLabel, v4, type Field } from "../sistem2";
import { Kosong, NavSistem2, Pesan, TabelGulir } from "../sistem2-ui";

type Imported = { import_id: string; fields: Field[]; unconfirmed: string[] };
type Confirmed = { draft_ref: string; rejected: { field: string; reason: string }[] };
// CSV dikirim sebagai application/json: layanan membaca formulir JSON/CSV di bawah tipe itu.
const TYPES: Record<string, string> = {
  pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", json: "application/json", csv: "application/json",
};
const MAX_BYTES = 5 * 1024 * 1024; // batas layanan; diperiksa di klien agar pesannya jelas

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Berkas tidak dapat dibaca. Pilih ulang berkasnya."));
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.readAsDataURL(file);
  });
}
const THRESHOLD = 0.8; // ambang keyakinan bawaan (usulan, dapat dikonfigurasi di layanan)

export function ImportWorkspace() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<Imported | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);

  async function upload(e: React.FormEvent) {
    e.preventDefault(); if (!file) return;
    setError(""); setData(null); setConfirmed(null);
    const type = TYPES[file.name.split(".").pop()?.toLowerCase() ?? ""] ?? file.type;
    if (!Object.values(TYPES).includes(type)) { setError("Jenis berkas belum didukung. Gunakan PDF, DOCX, JSON, atau CSV."); return; }
    if (file.size === 0) { setError("Berkas kosong. Pilih berkas proposal yang berisi."); return; }
    if (file.size > MAX_BYTES) { setError(`Berkas terlalu besar (${(file.size / 1024 / 1024).toFixed(1)} MiB). Batasnya 5 MiB; kecilkan atau pecah berkasnya.`); return; }
    setBusy(true);
    try {
      const content_base64 = await toBase64(file);
      const r = await v4<Imported>("/proposals/import", { method: "POST", body: { filename: file.name, content_type: type, size_bytes: file.size, use_language_model: false, content_base64 } });
      setData(r);
      // Hanya nilai berkeyakinan cukup yang diusulkan; sisanya dibiarkan kosong untuk diisi manusia.
      setValues(Object.fromEntries(r.fields.map(f => [f.field, f.value !== null && f.confidence >= THRESHOLD ? f.value : ""])));
      setChecked({});
    } catch (err) { setError(errorText(err, PERAN_BOLEH.tulis)); } finally { setBusy(false); }
  }

  async function confirm() {
    if (!data) return;
    setError(""); setBusy(true);
    try {
      const list = data.fields.filter(f => checked[f.field] && values[f.field]?.trim()).map(f => ({ field: f.field, value: values[f.field].trim(), unit: f.unit }));
      setConfirmed(await v4<Confirmed>(`/proposals/${encodeURIComponent(data.import_id)}/confirm`, { method: "POST", body: { import_id: data.import_id, confirmed: list } }));
    } catch (err) { setError(errorText(err, PERAN_BOLEH.tulis)); } finally { setBusy(false); }
  }

  const ready = data?.fields.filter(f => checked[f.field] && values[f.field]?.trim()).length ?? 0;
  const waiting = data ? data.fields.filter(f => f.needs_confirmation && !(checked[f.field] && values[f.field]?.trim())) : [];

  return <div className="s2-page">
    <NavSistem2 aktif="impor" />
    <header className="s2-hero">
      <p className="s2-eyebrow">Sistem 2 · Simulasi proyek</p>
      <h1>Impor proposal</h1>
      <p>Unggah proposal untuk membaca angka kuncinya. Setiap angka ditampilkan dengan kutipan dan halaman asal, dan baru dipakai setelah Anda mengonfirmasinya.</p>
    </header>
    <form className="s2-panel s2-form" onSubmit={e => void upload(e)}>
      <label className="s2-field">Berkas proposal (PDF, DOCX, JSON, atau CSV; maksimal 5 MiB)
        <input type="file" accept=".pdf,.docx,.json,.csv" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
      <p className="s2-muted">Berkas dibaca dengan aturan, bukan model bahasa, dan tidak dikirim ke penyedia AI.</p>
      <div className="s2-actions"><button type="submit" className="s2-primary" disabled={!file || busy}>{busy && !data ? "Membaca…" : "Baca proposal"}</button></div>
    </form>
    {error && <Pesan jenis="galat">{error}</Pesan>}

    {data && <section className="s2-panel" aria-labelledby="hasil-impor" data-testid="hasil-impor">
      <h2 id="hasil-impor">Nilai yang terbaca</h2>
      {data.fields.length === 0 && <Pesan jenis="peringatan">Tidak ada angka yang terbaca dari berkas ini. Pastikan berkasnya proposal yang berisi tabel atau angka biaya dan kapasitas, atau coba berkas lain.</Pesan>}
      <Pesan jenis="peringatan">Nilai dengan keyakinan di bawah {THRESHOLD * 100}% tidak diisi otomatis. Isi sendiri setelah memeriksa dokumen, lalu centang konfirmasi. Tidak ada nilai yang dipakai sebelum dikonfirmasi.</Pesan>
      {data.fields.length > 0 && <TabelGulir nama="Tabel nilai hasil impor"><table>
        <caption className="s2-sr">Nilai hasil pembacaan proposal beserta kutipan dan halaman asal</caption>
        <thead><tr><th scope="col">Bidang</th><th scope="col">Nilai</th><th scope="col">Kutipan dan halaman</th><th scope="col">Keyakinan</th><th scope="col">Konfirmasi</th></tr></thead>
        <tbody>{data.fields.map(f => {
          const doubt = f.value === null || f.confidence < THRESHOLD;
          return <tr key={f.field} data-field={f.field} data-ragu={doubt ? "ya" : "tidak"}>
            <th scope="row">{fieldLabel(f.field)}{doubt && <small className="s2-ragu">Ragu</small>}</th>
            <td><input aria-label={`Nilai ${fieldLabel(f.field)}${f.unit ? " (" + f.unit + ")" : ""}`} value={values[f.field] ?? ""} placeholder={doubt ? "Isi setelah memeriksa" : ""}
              onChange={e => { setValues(v => ({ ...v, [f.field]: e.target.value })); setChecked(c => ({ ...c, [f.field]: false })); }} />
              {f.unit && <small>Satuan: {f.unit}</small>}
              {f.value === null && <small><Kosong alasan="tidak terbaca dari dokumen" /></small>}</td>
            <td>{f.quote ? <><q>{f.quote}</q><small>Halaman {f.page ?? "tidak diketahui"}</small></> : <Kosong alasan="tidak ada kutipan" />}</td>
            <td>{Math.round(f.confidence * 100)}%{f.reason_codes.map(c => <small key={c}>{reasonLabel(c)}</small>)}</td>
            <td><label className="s2-check"><input type="checkbox" checked={!!checked[f.field]} disabled={!values[f.field]?.trim()}
              onChange={e => setChecked(c => ({ ...c, [f.field]: e.target.checked }))} /> Nilai ini sudah saya periksa</label></td>
          </tr>;
        })}</tbody></table></TabelGulir>}
      {waiting.length > 0 && <p className="s2-muted" data-testid="menunggu">Menunggu konfirmasi: {waiting.map(f => fieldLabel(f.field)).join(", ")}.</p>}
      <div className="s2-actions"><button type="button" className="s2-primary" disabled={busy || ready === 0} onClick={() => void confirm()}>Konfirmasi {ready} nilai</button></div>
    </section>}

    {confirmed && <section className="s2-panel" aria-labelledby="hasil-konfirmasi" data-testid="hasil-konfirmasi">
      <h2 id="hasil-konfirmasi">Draf usulan dibuat</h2>
      <p>Rujukan draf: <strong>{confirmed.draft_ref}</strong></p>
      {confirmed.rejected.length > 0 ? <><h3>Ditolak</h3><ul>{confirmed.rejected.map(r => <li key={r.field}>{fieldLabel(r.field)}: {r.reason}</li>)}</ul></> : <p className="s2-muted">Tidak ada nilai yang ditolak.</p>}
      <p>Langkah berikutnya: <a href="/atlas/simulasi/lembar">susun lembar pertimbangan</a> dari run hasil simulasi, atau <a href="/atlas/simulasi/aliran">lihat aliran dampaknya</a>. Draf ini belum dipakai sebelum Anda memasukkannya ke simulasi.</p>
    </section>}
  </div>;
}
