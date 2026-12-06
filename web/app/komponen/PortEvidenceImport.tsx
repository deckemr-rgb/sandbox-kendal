"use client";

import { useState } from "react";

export type ImportKind = "suppliers" | "sme" | "payroll";
export type PortImportSummary = {
  id: string;
  kind: ImportKind;
  format: "csv" | "xlsx";
  sha256: string;
  years: number[];
  records: number;
  documented: number;
};
export type PortImports = Partial<Record<ImportKind, PortImportSummary>>;

const prefix = "/api/v3/kendal/macro/port-import";
const kinds = {
  suppliers: ["Transaksi pemasok", "Transaksi terkait proyek, fase, kode pemasok, dan desa lokasi usaha."],
  sme: ["Register status UMKM", "Pencocokan menggunakan kode pemasok dan tahun transaksi."],
  payroll: ["Upah dan domisili", "Upah dari proyek atau pemasok terkait proyek, dengan kode desa domisili pekerja."],
} as const;
const mimeTypes = {csv: "text/csv", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"};
const nf = new Intl.NumberFormat("id-ID");

function ImportInput({kind, current, onChange}: {
  kind: ImportKind; current?: PortImportSummary; onChange: (summary?: PortImportSummary) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [title, description] = kinds[kind];

  async function upload(file: File) {
    const extension = file.name.split(".").pop()?.toLowerCase();
    setError("");
    if (extension !== "csv" && extension !== "xlsx") {
      setError("Gunakan berkas .csv atau .xlsx.");
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(prefix + "/" + kind + "/" + extension, {
        method: "POST", headers: {"Content-Type": mimeTypes[extension]}, body: file,
      });
      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        const fields = Object.entries(problem.fields ?? {}).map(([name, value]) => name + " · " + value);
        throw new Error([problem.message ?? "Impor gagal. Periksa berkas dan coba lagi.", ...fields].join(" "));
      }
      onChange(await response.json() as PortImportSummary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impor gagal.");
    } finally {
      setLoading(false);
    }
  }

  return <div className="km-import-item">
    <label>{title}<input type="file" accept=".csv,.xlsx" disabled={loading} onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void upload(file);
    }}/></label>
    <small>{description}</small>
    <a href={prefix + "/" + kind + "/template"} download>Unduh templat CSV · {title}</a>
    {loading && <p role="status">Memvalidasi berkas…</p>}
    {error && <p className="km-message" role="alert">{error}</p>}
    {current && <div>
      <p role="status">{nf.format(current.records)} baris diterima · {nf.format(current.documented)} berujukan · {current.years.join(", ")}</p>
      <details><summary>Identitas berkas sumber</summary><code>{current.sha256}</code></details>
      <button type="button" className="kd-button" disabled={loading} onClick={() => {setError(""); onChange();}}>Lepas data {title.toLowerCase()}</button>
    </div>}
  </div>;
}

export function PortEvidenceImport({imports, onChange}: {imports: PortImports; onChange: (kind: ImportKind, data?: PortImportSummary) => void}) {
  return <fieldset className="km-fieldset km-import">
    <legend>Impor bukti Pelabuhan Kendal</legend>
    <p className="km-explain">Unggah CSV UTF-8 atau Excel .xlsx, maksimal 5 MB dan 25.000 baris per berkas. Untuk Excel dengan beberapa lembar, gunakan nama Pemasok, UMKM, atau Upah sesuai jenis impor. Gunakan templat sebagai acuan kolom.</p>
    <div className="km-import-grid">
      {(Object.keys(kinds) as ImportKind[]).map(kind =>
        <ImportInput key={kind} kind={kind} current={imports[kind]} onChange={data => onChange(kind, data)}/>)}
    </div>
    <details className="km-sources">
      <summary>Petunjuk pengisian dan cakupan</summary>
      <ul>
        <li>Isi kode desa dari peta Kendal. Gunakan LUAR_KENDAL untuk lokasi di luar kabupaten atau TIDAK_DIKETAHUI untuk lokasi yang belum diketahui.</li>
        <li>Tuliskan YA, TIDAK, atau TIDAK_DIKETAHUI untuk status UMKM. Registrasi dan transaksi menggunakan kode pemasok yang sama pada tahun yang sama.</li>
        <li>Gunakan ADHK2010 untuk rupiah konstan. Untuk NOMINAL, isi deflator tahun transaksi dengan basis 2010 = 100. Gunakan angka tanpa pemisah ribuan.</li>
        <li>Gunakan kode rujukan bukti internal dan ID baris yang unik. Hindari nama pekerja, NIK, nomor rekening, dan alamat rumah.</li>
      </ul>
      <p>Impor terbaru menggantikan pilihan berkas sebelumnya untuk jenis yang sama. Siapkan satu berkas gabungan per jenis untuk beberapa tahun. Berkas asli dan identitas pekerja tidak disimpan.</p>
    </details>
  </fieldset>;
}
