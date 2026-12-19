"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, CircleHelp, XCircle } from "lucide-react";
import type { Status } from "./mesin/jenis.ts";
import type { BarisHitungPoin, VonisAwam } from "./mesin/saran-dampak-tipe.ts";
import { STATUS_LABEL } from "./format.ts";
import "./panel-poin.css";

/**
 * POIN YANG DAPAT DIBUKA (permintaan pengguna 13 Des 2026): satu kalimat per butir; diketuk, muncul perhitungannya.
 * Dipakai bersama oleh kartu keputusan (kesimpulan), "Agar bisa layak" (langkah), dan "Dampak bagi Kendal" (angka dampak), supaya satu pola di semua bagian.
 *
 * Bentuk: <ul> berisi <li>; tiap <li> memuat <details><summary>kalimat poin</summary>perhitungan</details> (bawaan peramban: Enter dan Spasi membuka, keadaan terbuka terbaca pembaca layar,
 * tidak butuh JavaScript untuk berfungsi). Baris kalimat berukuran sentuh minimal 44 px dan seluruhnya dapat diketuk. Poin tanpa perhitungan menjadi butir biasa (tidak dapat dibuka).
 * Keadaan buka-tutup dipegang peramban (tak terkendali): selama `id` (kunci) tetap sama, poin yang dibuka tidak menutup sendiri saat kartu dihitung ulang.
 */
const IKON_TANDA: Record<VonisAwam, typeof CheckCircle2> = { layak: CheckCircle2, layak_bersyarat: AlertTriangle, belum_layak: XCircle, data_kurang: CircleHelp };

export interface PropsPoinBerhitung {
  /** kunci stabil; menjadi data-testid="poin-<id>" bila `testid` tidak diberikan */
  id: string;
  /** kalimat poin yang selalu tampil (boleh JSX, mis. judul tebal lalu kalimat) */
  ringkas: ReactNode;
  /** hanya untuk poin vonis: ikon vonis di depan kalimat (arti tetap ada pada kata di kalimat, bukan hanya warna) */
  tanda?: VonisAwam;
  /** baris perhitungan label–teks; urut dari bahan ke hasil */
  hitung?: BarisHitungPoin[];
  /** status data angka utama poin ini; ditulis sebagai kata ("Status data: diestimasi") di bawah perhitungan */
  status?: Status;
  /** isi tambahan bebas di bawah baris perhitungan (mis. daftar komponen langkah gabungan) */
  children?: ReactNode;
  /** terbuka sejak awal (bawaan tertutup) */
  buka?: boolean;
  testid?: string;
  /** judul kecil di atas perhitungan; bawaan "Cara menghitungnya" */
  judulHitung?: string;
}

/** Daftar poin: <ul> agar pembaca layar mengumumkan "daftar, n butir". */
export function DaftarPoin({ children, label, testid, className }: { children: ReactNode; label?: string; testid?: string; className?: string }) {
  return <ul className={`rsc-poin-daftar${className ? ` ${className}` : ""}`} aria-label={label} data-testid={testid}>{children}</ul>;
}

export function PoinBerhitung({ id, ringkas, tanda, hitung = [], status, children, buka, testid, judulHitung = "Cara menghitungnya" }: PropsPoinBerhitung) {
  const Tanda = tanda ? IKON_TANDA[tanda] : null;
  const penanda = Tanda ? <Tanda className="rsc-poin-ikon" size={20} aria-hidden="true" /> : <span className="rsc-poin-titik" aria-hidden="true" />;
  const adaIsi = hitung.length > 0 || Boolean(children);
  const tid = testid ?? `poin-${id}`;
  if (!adaIsi) {
    return <li className="rsc-poin rsc-poin-biasa" data-testid={tid} data-tanda={tanda}>
      <div className="rsc-poin-baris">{penanda}<span className="rsc-poin-teks" data-testid="poin-ringkas">{ringkas}</span></div>
    </li>;
  }
  return <li className="rsc-poin" data-testid={tid} data-tanda={tanda}>
    <details className="rsc-poin-detail" open={buka ? true : undefined}>
      <summary className="rsc-poin-baris">
        {penanda}<span className="rsc-poin-teks" data-testid="poin-ringkas">{ringkas}</span>
        <ChevronDown className="rsc-poin-chev" size={18} aria-hidden="true" />
      </summary>
      <div className="rsc-poin-hitung" data-testid="poin-hitung">
        <p className="rsc-poin-judul">{judulHitung}</p>
        {hitung.length > 0 && <dl className="rsc-poin-dl">{hitung.map((b, i) => <div key={`${i}-${b.label}`}><dt>{b.label}</dt><dd>{b.teks}</dd></div>)}</dl>}
        {status && <p className="rsc-poin-status" data-testid="poin-status">Status data: <b>{STATUS_LABEL[status]}</b></p>}
        {children}
      </div>
    </details>
  </li>;
}
