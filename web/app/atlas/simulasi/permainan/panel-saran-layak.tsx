"use client";

import { useId, useState } from "react";
import type { SaranLayak } from "./mesin/saran-dampak-tipe.ts";
import { DaftarPoin, PoinBerhitung } from "./panel-poin.tsx";
import { PETUNJUK_KETUK, alasanTanpaJalan, awam, bagiPoin, catatanKakiSaran, hitungLangkah, judulDaftarLangkah, judulLangkah, keteranganStatus, ringkasLangkah, statusSaran } from "./panel-ringkasan-bantu.ts";
import "./panel-saran-dampak.css";

/**
 * Kartu "Agar bisa layak" berbentuk POIN: kalimat pembuka (`saran.ringkas`), lalu tiap langkah satu butir berisi judul tebal dan satu kalimat berangka.
 * Butir langkah diketuk → muncul perhitungannya (sekarang → target, hasil bila hanya langkah itu dilakukan, peluang, catatan, status data), semuanya dari data langkah yang dihitung mesin; panel tidak menebak.
 * Bila tak ada jalan yang cukup, alasannya ditulis sebagai butir-butir biasa (selalu tampak), dan langkah yang tetap membantu tetap dicantumkan.
 * `memuat`: saran dihitung SETELAH kartu keputusan tampil, jadi selama menunggu tampil "Menyusun saran…" dengan tinggi tetap (tanpa pergeseran tata letak, tanpa wilayah pengumuman otomatis).
 * saran null dan tidak memuat → tidak menampilkan apa pun.
 * `kunci` (opsional, mis. id proyek): bila saran dihitung ulang untuk kunci yang SAMA (saran null lagi, memuat true), saran terakhir tetap tampil dengan catatan "Memperbarui saran…"
 * sehingga kartu tidak menciut lalu membesar lagi (lompatan tata letak). Kunci berbeda atau tanpa kunci → pengganti "Menyusun saran…" seperti biasa; saran proyek lain tidak pernah dipinjam.
 * Kunci butir (`saran-<urutan>-<tuas>`) tetap sama antarhitung ulang, sehingga butir yang sedang dibuka tidak menutup sendiri.
 * Pemakaian: <PanelSaranLayak saran={saran} memuat={memuat} kunci={proyek.id} />
 */
export function PanelSaranLayak({ saran: saranMasuk, memuat, kunci }: { saran: SaranLayak | null; memuat: boolean; kunci?: string }) {
  const idH = `${useId()}-judul`;
  // saran terakhir per kunci (pola resmi React: menyimpan keadaan dari render sebelumnya)
  const [simpan, setSimpan] = useState<{ kunci: string; saran: SaranLayak } | null>(null);
  if (saranMasuk && kunci !== undefined && (simpan?.saran !== saranMasuk || simpan.kunci !== kunci)) setSimpan({ kunci, saran: saranMasuk });
  const saran = saranMasuk ?? (memuat && kunci !== undefined && simpan?.kunci === kunci ? simpan.saran : null);
  if (!saran) {
    if (!memuat) return null;
    return <section className="rsd-kartu rsd-saran rsd-saran-memuat" data-testid="saran-layak-memuat" data-ada-jalan="belum" aria-labelledby={idH}>
      <h3 id={idH}>Agar bisa layak</h3>
      <p className="rsd-memuat-teks">Menyusun saran…</p>
      <p className="rsd-kecil">Mesin menghitung ulang beberapa kemungkinan langkah; ini dapat memakan beberapa detik.</p>
      <div className="rsd-rangka" aria-hidden="true"><i /><i /><i /></div>
    </section>;
  }
  const daftarJudul = judulDaftarLangkah(saran);
  const ringkas = awam(saran.ringkas);
  const alasan = saran.adaJalan ? [] : bagiPoin(alasanTanpaJalan(saran));
  const arti = keteranganStatus(statusSaran(saran));
  return <section className="rsd-kartu rsd-saran" data-testid="saran-layak" data-ada-jalan={saran.adaJalan ? "ya" : "tidak"} data-memuat={memuat ? "ya" : "tidak"} aria-labelledby={idH}>
    <h3 id={idH}>Agar bisa layak</h3>
    {ringkas && <p className="rsd-saran-ringkas" data-testid="saran-ringkas">{ringkas}</p>}
    {alasan.length > 0 && <div className="rsd-tanpa-jalan" data-testid="saran-tak-ada-jalan">
      <h4>Mengapa belum ada jalan yang cukup</h4>
      <DaftarPoin label="Mengapa belum ada jalan yang cukup">
        {alasan.map((k, i) => <PoinBerhitung key={`saran-alasan-${i}`} id={`saran-alasan-${i}`} testid={`saran-alasan-${i + 1}`} ringkas={k} />)}
      </DaftarPoin>
    </div>}
    {saran.langkah.length > 0 && <div className="rsd-langkah-blok">
      {daftarJudul && <h4>{daftarJudul}</h4>}
      <p className="rsd-kecil" data-testid="saran-petunjuk">{PETUNJUK_KETUK}</p>
      <DaftarPoin label={daftarJudul ?? "Langkah"} testid="saran-langkah">
        {saran.langkah.map((l, i) => <PoinBerhitung key={`saran-${i}-${l.tuas}`} id={`saran-${i}-${l.tuas}`} testid={`saran-langkah-${i + 1}`}
          ringkas={<><b>{judulLangkah(l.judul)}</b> {ringkasLangkah(l)}</>}
          hitung={hitungLangkah(l, saran.sampel)} status={l.status} judulHitung="Perhitungan langkah ini" />)}
      </DaftarPoin>
    </div>}
    <p className="rsd-kecil rsd-saran-kaki" data-testid="saran-catatan-kaki">{memuat ? "Memperbarui saran…" : `${catatanKakiSaran(saran)}${arti.length > 0 ? ` Arti status data: ${arti.join("; ")}.` : ""}`}</p>
  </section>;
}
