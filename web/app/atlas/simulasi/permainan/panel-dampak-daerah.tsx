"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import type { BarisDampakDaerah, DampakDaerah } from "./mesin/saran-dampak-tipe.ts";
import { DaftarPoin, PoinBerhitung } from "./panel-poin.tsx";
import { PETUNJUK_KETUK, awam, bagianBarisKosong, bagianRingkasBaris, bagiKalimat, hitungBarisDampak, kelompokkanBaris, keteranganStatus, statusDampak } from "./panel-ringkasan-bantu.ts";
import "./panel-tambahan.css";
import "./panel-saran-dampak.css";

/**
 * Satu butir angka dampak. Berangka: kalimat "nama angka — angka utama (rentang)"; diketuk → perkiraan lengkap, cara menghitung, dan status data.
 * Tanpa angka: butir biasa "nama angka: belum bisa dihitung. <alasan dari mesin>" (tidak ada angka karangan).
 */
function ButirAngka({ b }: { b: BarisDampakDaerah }) {
  const id = `dampak-${b.id}`, testid = `dampak-baris-${b.id}`;
  const bagian = bagianRingkasBaris(b);
  if (!bagian || !b.angka) {
    const kosong = bagianBarisKosong(b);
    return <PoinBerhitung id={id} testid={testid} ringkas={<><b>{kosong.label}</b>: {kosong.kalimat}</>} />;
  }
  return <PoinBerhitung id={id} testid={testid}
    ringkas={<>{bagian.label} — <b>{bagian.utama}</b>{bagian.rentang ? <span className="rsd-rentang"> ({bagian.rentang})</span> : null}</>}
    hitung={hitungBarisDampak(b.angka)} status={b.angka.status} />;
}

/**
 * "Dampak bagi Kendal": RUJUKAN LENGKAP yang dilipat. Angka utamanya sudah tampil sebagai poin di kartu keputusan; di sini ada seluruh angka dampak, dikelompokkan
 * (Permintaan, Ekonomi, Penerimaan daerah, Sosial), masing-masing sebagai butir yang bila diketuk menampilkan perkiraan dan cara menghitungnya.
 * Tertutup bawaan (<details>, tombol 44 px); di dalamnya: periode, kesimpulan, kelompok angka, catatan dan keterbatasan, sumber.
 * `dampak` null → kotak jujur "belum tersedia untuk jenis proyek ini" (tidak ada angka karangan). `jenisProyekLabel` (opsional) disebut di kotak itu.
 * Semua angka berasal dari mesin; panel hanya mengelompokkan, merapikan, dan menuliskan ulang. Kunci butir (`dampak-<id baris>`) tetap sama antarhitung ulang.
 * Pemakaian: <PanelDampakDaerah dampak={dampak} jenisProyekLabel={JENIS_LABEL[p.jenis]} />
 */
export function PanelDampakDaerah({ dampak, jenisProyekLabel }: { dampak: DampakDaerah | null; jenisProyekLabel?: string }) {
  const idH = `${useId()}-judul`;
  if (!dampak) {
    const jenis = awam(jenisProyekLabel);
    return <section className="rsd-kartu rsd-dampak-kosong" data-testid="dampak-daerah-kosong" aria-labelledby={idH}>
      <h3 id={idH}>Dampak bagi daerah</h3>
      <p className="rsd-kosong-isi">Perkiraan dampak ekonomi daerah belum tersedia untuk jenis proyek ini{jenis ? ` (${jenis})` : ""}.</p>
      <p className="rsd-kecil">Angka tidak ditampilkan bila belum ada dasar perhitungannya.</p>
    </section>;
  }
  const kelompok = kelompokkanBaris(dampak.baris);
  const arti = keteranganStatus(statusDampak(dampak));
  const catatan = dampak.catatan.map(awam).filter(Boolean);
  const sumber = dampak.sumber.map(s => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "")).filter(Boolean);
  const kesimpulan = bagiKalimat(dampak.kesimpulan);
  const periode = awam(dampak.periode);
  const judul = awam(dampak.judul);
  return <details className="rsc-detail rsd-dampak" data-testid="dampak-daerah" data-jenis={dampak.jenis}>
    <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Semua angka dampak bagi Kendal ({dampak.baris.length} angka)</summary>
    <div className="rsd-dampak-isi">
      {judul && <h4 className="rsd-dampak-judul">{judul}</h4>}
      {periode && <p className="rsd-periode" data-testid="dampak-periode"><b>Angka berlaku untuk:</b> {periode}</p>}
      {kesimpulan.length > 0 && <div className="rsd-kesimpulan" data-testid="dampak-kesimpulan">
        {kesimpulan.map((k, i) => <p key={i}>{k}</p>)}
      </div>}
      {kelompok.length > 0
        ? <>
            <p className="rsd-kecil" data-testid="dampak-legenda">{PETUNJUK_KETUK} Semua angka perkiraan, bukan angka pasti.{arti.length > 0 ? ` Arti status data: ${arti.join("; ")}.` : ""}</p>
            {kelompok.map(g => {
              const idG = `${idH}-${g.kunci}`;
              return <div key={g.kunci} className="rsd-kelompok" role="group" data-kelompok={g.kunci} aria-labelledby={idG}>
                <h4 id={idG}>{g.judul}</h4>
                {g.keterangan && <p className="rsd-kecil">{g.keterangan}</p>}
                <DaftarPoin label={g.judul} testid={`dampak-kelompok-${g.kunci}`}>
                  {g.baris.map((b, i) => <ButirAngka key={`${b.id}-${i}`} b={b} />)}
                </DaftarPoin>
              </div>;
            })}
          </>
        : <p className="rsd-kecil" data-testid="dampak-tanpa-baris">Belum ada angka dampak yang dapat ditampilkan.</p>}
      {catatan.length > 0 && <div className="rsd-blok" data-testid="dampak-catatan">
        <h4>Catatan dan keterbatasan</h4>
        <ul className="rsd-daftar">{catatan.map((c, i) => <li key={i}>{c}</li>)}</ul>
      </div>}
      {sumber.length > 0 && <div className="rsd-blok" data-testid="dampak-sumber">
        <h4>Sumber</h4>
        <ul className="rsd-daftar">{sumber.map((c, i) => <li key={i}>{c}</li>)}</ul>
      </div>}
    </div>
  </details>;
}
