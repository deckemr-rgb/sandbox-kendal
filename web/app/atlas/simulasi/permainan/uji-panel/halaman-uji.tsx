"use client";

import { useMemo, useState } from "react";
import { DampakTurunan } from "../panel-dampak-turunan.tsx";
import { ApaYangDiputuskan, KartuKeputusan } from "../panel-keputusan.tsx";
import { dariHasilSistem, dariMesin, dariTimeline, keputusanLayanan, labelTahapDari, type DenganTanpaView } from "../dampak-view.ts";
import { duniaMini, skenarioKosong } from "../mesin/fixture.ts";
import { biayaBawaan } from "../mesin/proyek-umum.ts";
import { hasilProyekUmum } from "../mesin/logistik.ts";
import { buatKonteks, simulasi } from "../mesin/simulasi.ts";
import { cariTemplat } from "../mesin/templat-proyek.ts";
import "../ruang-simulasi.css";
import "../panel-tambahan.css";

// Harness uji: menjalankan mesin nyata (dunia mini uji) untuk empat templat; bukan data Kendal.
const KASUS: Record<string, { templat: string; aksi: string }> = {
  rumah_sakit: { templat: "rumah_sakit", aksi: "tambah_tempat_tidur" }, bandara: { templat: "bandara", aksi: "tambah_apron" },
  terminal: { templat: "terminal_bus", aksi: "tambah_bay" }, pelabuhan: { templat: "pelabuhan", aksi: "pelebaran_terminal" },
};

// Angka tertahan (null dari mesin): lini masa nyata tanpa proyek. "tertahan_fasilitas": jenis layanan tanpa fasilitas sama sekali (waktu tempuh rata-rata tak terdefinisi);
// "tertahan_sasaran": dunia tanpa penduduk (kelompok sasaran kosong: kesenjangan dan waktu rata-rata tak terdefinisi). Keduanya harus tampil "belum tersedia", bukan nol.
const TERTAHAN: Record<string, () => DenganTanpaView> = {
  tertahan_fasilitas: () => dariTimeline(simulasi(buatKonteks(duniaMini()), skenarioKosong(2026, 6)), "utilitas"),
  tertahan_sasaran: () => { const w = duniaMini(); return dariTimeline(simulasi(buatKonteks({ ...w, zones: w.zones.map(z => ({ ...z, penduduk: 0 })) }), skenarioKosong(2026, 6)), "kesehatan"); },
};

export function HalamanUji() {
  const [kasus, setKasus] = useState<string>("kosong");
  const hasil = useMemo(() => {
    const k = KASUS[kasus]; if (!k) return null;
    const t = cariTemplat(k.templat); if (!t) return null;
    const a = t.aksi.find(x => x.id === k.aksi) ?? t.aksi[0];
    const w = duniaMini();
    const h = hasilProyekUmum({ world: w }, [{ id: "uji", nama: "Uji", templatId: t.id, aksiId: a.id, besaran: a.besaranBawaan, biayaMiliar: biayaBawaan(t, a.id, a.besaranBawaan).miliar, statusBiaya: "asumsi", tahunMulai: 2027, durasiTahun: a.durasiBawaanTahun, lon: w.zones[7].lon, lat: w.zones[7].lat }], "dasar", { tahunAwal: 2026, horizon: 10, sampel: 60 });
    return { sistem: h.sistem[0].hasil, t };
  }, [kasus]);
  const data = useMemo(() => hasil ? dariHasilSistem(hasil.sistem, hasil.t) : TERTAHAN[kasus]?.() ?? null, [hasil, kasus]);
  const kep = useMemo(() => hasil ? dariMesin(hasil.sistem.keputusan, labelTahapDari(hasil.t)) : kasus === "layanan" ? keputusanLayanan({ dTerlayani: 1200, dGapPp: 2.4, dMenit: 1.1, dTerlayaniTertinggal: 900, biayaMiliar: 12, anggaranOk: true }) : null, [hasil, kasus]);
  return <div className="rs" style={{ maxWidth: 1100, margin: "0 auto", padding: 12, background: "#0f2924", minHeight: "100vh" }}>
    <h1 style={{ fontSize: "1.1rem", color: "#eaf3ee" }}>Uji panel dampak turunan dan keputusan (mesin nyata, dunia mini uji)</h1>
    <div role="group" aria-label="Pilih kasus uji" className="rsc-tombol2">
      {["kosong", ...Object.keys(KASUS), "layanan", ...Object.keys(TERTAHAN)].map(k => <button key={k} type="button" aria-pressed={kasus === k} onClick={() => setKasus(k)} data-testid={`kasus-${k}`}>{k}</button>)}
    </div>
    <div style={{ display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 320px) minmax(0, 1fr)", alignItems: "start" }} className="uji-grid">
      <aside>{kep ? <KartuKeputusan k={kep} /> : <ApaYangDiputuskan />}</aside>
      <DampakTurunan data={data} />
    </div>
    <style>{`@media (max-width: 760px) { .uji-grid { grid-template-columns: minmax(0, 1fr) !important; } }`}</style>
  </div>;
}
