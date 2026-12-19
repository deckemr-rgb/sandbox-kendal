"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import "./panel-tambahan.css";

import { saringDesa, type OpsiDesa } from "./bantu.ts";
export type { OpsiDesa };
const BATAS_TAMPIL = 40;

/**
 * Pemilih desa (pola combobox ARIA dengan listbox): ketik untuk mencari, panah atas/bawah untuk menyorot, Enter memilih, Esc menutup.
 * Daftar tampil di alur dokumen (bukan melayang) agar tidak terpotong panel yang bisa digulir.
 */
export function PemilihDesa({ zonas, value, onPilih, label = "Cari desa" }: { zonas: OpsiDesa[]; value: string | null; onPilih: (id: string) => void; label?: string }) {
  const uid = useId();
  const idInput = `${uid}-in`, idList = `${uid}-list`, idLive = `${uid}-live`, idBantu = `${uid}-bantu`;
  const terpilih = value ? zonas.find(z => z.id === value) : undefined;
  const [buka, setBuka] = useState(false);
  const [kueri, setKueri] = useState("");
  const [mengetik, setMengetik] = useState(false);
  const [aktif, setAktif] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const hasil = useMemo(() => saringDesa(zonas, mengetik ? kueri : ""), [zonas, kueri, mengetik]);
  const tampil = hasil.slice(0, BATAS_TAMPIL);
  const teks = mengetik ? kueri : terpilih?.nama ?? "";
  const idOpsi = (i: number) => `${uid}-o${i}`;
  const adaAktif = buka && tampil.length > 0 && aktif >= 0 && aktif < tampil.length;

  useEffect(() => { setAktif(0); }, [kueri, mengetik]);
  useEffect(() => { if (adaAktif) document.getElementById(idOpsi(aktif))?.scrollIntoView?.({ block: "nearest" }); }, [aktif, adaAktif]); // eslint-disable-line react-hooks/exhaustive-deps

  const pilih = (z: OpsiDesa) => { onPilih(z.id); setBuka(false); setMengetik(false); setKueri(""); };
  const tutup = () => { setBuka(false); setMengetik(false); setKueri(""); };
  const umum = !mengetik || !kueri.trim();
  const pengumuman = !buka ? "" : tampil.length === 0 ? "Tidak ada desa yang cocok." : `${hasil.length} desa${umum ? " tersedia" : " cocok"}${hasil.length > tampil.length ? `, menampilkan ${tampil.length} teratas` : ""}.`;

  return <div className="rsc-pemilih" data-testid="pemilih-desa">
    <label className="rsc-pemilih-label" htmlFor={idInput}>{label}</label>
    <div className="rsc-pemilih-kotak">
      <Search size={15} aria-hidden="true" />
      <input id={idInput} type="text" role="combobox" autoComplete="off" spellCheck={false} value={teks} placeholder="Ketik nama desa atau kecamatan"
        aria-expanded={buka} aria-controls={idList} aria-autocomplete="list" aria-describedby={idBantu}
        aria-activedescendant={adaAktif ? idOpsi(aktif) : undefined}
        onFocus={() => setBuka(true)}
        onBlur={() => { setBuka(false); setMengetik(false); setKueri(""); }}
        onChange={e => { setKueri(e.target.value); setMengetik(true); setBuka(true); }}
        onKeyDown={e => {
          if (e.key === "ArrowDown") { e.preventDefault(); if (!buka) { setBuka(true); return; } setAktif(a => Math.min(tampil.length - 1, a + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAktif(a => Math.max(0, a - 1)); }
          else if (e.key === "Home" && buka) { e.preventDefault(); setAktif(0); }
          else if (e.key === "End" && buka) { e.preventDefault(); setAktif(Math.max(0, tampil.length - 1)); }
          else if (e.key === "Enter") { if (buka && adaAktif) { e.preventDefault(); pilih(tampil[aktif]); } }
          else if (e.key === "Escape") { if (buka || mengetik) { e.preventDefault(); e.stopPropagation(); tutup(); } }
        }} />
    </div>
    <span id={idBantu} className="rs-sr">Ketik untuk menyaring. Panah atas dan bawah memilih, Enter memastikan, Esc menutup daftar.</span>
    <span id={idLive} className="rs-sr" role="status" aria-live="polite" data-testid="pemilih-hasil">{pengumuman}</span>
    {/* tabIndex -1: daftar yang dapat digulir tidak menjadi perhentian Tab (pola combobox: fokus tetap di kolom; Tab melanjutkan ke kontrol berikutnya, bukan ke daftar yang lalu menutup) */}
    {buka && <ul id={idList} role="listbox" aria-label="Daftar desa" className="rsc-pemilih-daftar" ref={listRef} tabIndex={-1}
      onMouseDown={e => e.preventDefault()}>
      {tampil.length === 0 ? <li role="presentation" className="rsc-pemilih-kosong">Tidak ada desa yang cocok.</li> : tampil.map((z, i) =>
        <li key={z.id} id={idOpsi(i)} role="option" aria-selected={z.id === value} data-aktif={i === aktif ? "ya" : undefined}
          onMouseEnter={() => setAktif(i)} onClick={() => pilih(z)}>
          <span>{z.nama}</span>{z.kecamatan && <small>{z.kecamatan}</small>}
        </li>)}
      {hasil.length > tampil.length && <li role="presentation" className="rsc-pemilih-kosong">+{hasil.length - tampil.length} desa lain: ketik lebih banyak untuk menyaring.</li>}
    </ul>}
  </div>;
}
