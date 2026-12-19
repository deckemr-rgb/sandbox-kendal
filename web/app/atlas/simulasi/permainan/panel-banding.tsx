"use client";

import type { HasilAB } from "./mesin/simulasi.ts";
import { FAMILY_PARAMS } from "./mesin/parameter.ts";
import { idAngka, nf0, nf1, nf2, rp } from "./format.ts";
import "./panel-tambahan.css";

type Sisi = HasilAB["A"];

const ang = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${nf0.format(Math.abs(v))}`;
const ang1 = (v: number) => (Math.abs(v) < 0.05 ? nf1.format(0) : `${v > 0 ? "+" : "−"}${nf1.format(Math.abs(v))}`);
// ukuran yang bisa tidak dikirim mesin (zonaBaru, dTerlayaniTertinggal): yang tidak ada ditulis "—", bukan 0 (tidak ada angka ≠ nol desa / nol warga)
const hitungAtau = (v: number | undefined) => (v === undefined ? "—" : nf0.format(v));
const angAtau = (v: number | undefined) => (v === undefined ? "—" : ang(v));
const selisihAtau = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined ? "—" : ang(b - a));
const rel = (v: number | null) => (v === null ? "belum diketahui" : `${nf0.format(v)} KK`);
const jumlahProyek = (x: Sisi) => x.rincian.perProyek.reduce((t, p) => t + p.dTerlayani, 0);
const efisiensi = (s: Sisi) => (s.biaya > 0 ? `${nf1.format(s.dTerlayani / s.biaya)} warga` : "—");

const JUDUL: Record<HasilAB["keputusan"], string> = {
  tanpa_relokasi_didahulukan: "Manfaat setara; yang relokasinya lebih sedikit didahulukan",
  unggul_tanpa_beban_lebih: "Satu rancangan lebih bermanfaat dan tidak menambah relokasi",
  keduanya_ditelaah: "Relokasi sama; manfaat selisih tipis",
  selisih_besar: "Selisih melebihi toleransi: telaah keduanya",
  perlu_ditelaah: "Belum bisa diputuskan: data relokasi belum lengkap",
  setara: "Kedua rancangan setara",
};

/** Kalimat kesimpulan perbandingan (sama dengan yang tampil di judul hasil); dibacakan lewat pengumuman tunggal, bukan wilayah status tersendiri. */
export function kalimatKesimpulanBanding(banding: Pick<HasilAB, "keputusan" | "didahulukan">): string {
  return `${banding.didahulukan ? `Didahulukan: ${banding.didahulukan}. ` : ""}${JUDUL[banding.keputusan]}.`;
}

/**
 * Hasil perbandingan A/B yang menjelaskan sumber selisih: tiap ukuran ditampilkan untuk A, B, dan B − A, sehingga selisih headline dapat dijumlahkan sendiri.
 * `tahun` adalah tahun pembanding (akhir horizon); pratinjau di formulir proyek memakai tahun lain, itu sebabnya angkanya berbeda.
 * Bila mesin menyediakan `komponen` (daftar { label, a, b } berisi angka bersatuan), baris tambahannya ikut ditampilkan.
 */
export function HasilBanding({ banding, tahun, tahunPratinjau, onPasang }: { banding: HasilAB; tahun?: number; tahunPratinjau?: number; onPasang?: (label: "A" | "B") => void }) {
  const { A, B } = banding;
  const thn = banding.tahun ?? tahun ?? 0;
  const komponen = banding.komponenSelisih;
  const baris: { k: string; a: string; b: string; sel: string; naik?: boolean }[] = [
    { k: "Warga terlayani tambahan", a: ang(A.dTerlayani), b: ang(B.dTerlayani), sel: ang(banding.selisihWarga), naik: banding.selisihWarga >= 0 },
    { k: "Waktu tempuh lebih singkat (menit)", a: nf2.format(A.dMenit), b: nf2.format(B.dMenit), sel: ang1(banding.selisihMenit), naik: banding.selisihMenit >= 0 },
    { k: "Kesenjangan turun (poin persentase)", a: nf2.format(A.dGapPp), b: nf2.format(B.dGapPp), sel: ang1(B.dGapPp - A.dGapPp), naik: B.dGapPp >= A.dGapPp },
    { k: "Desa baru terjangkau", a: hitungAtau(A.zonaBaru), b: hitungAtau(B.zonaBaru), sel: selisihAtau(A.zonaBaru, B.zonaBaru) },
    { k: "Warga tertinggal yang terlayani", a: angAtau(A.dTerlayaniTertinggal), b: angAtau(B.dTerlayaniTertinggal), sel: selisihAtau(A.dTerlayaniTertinggal, B.dTerlayaniTertinggal) },
    { k: "Biaya", a: rp(A.biaya), b: rp(B.biaya), sel: `${B.biaya - A.biaya >= 0 ? "+" : ""}${rp(B.biaya - A.biaya)}` },
    { k: "Warga terlayani per Rp miliar", a: efisiensi(A), b: efisiensi(B), sel: "" },
    { k: "Relokasi", a: rel(A.relokasi), b: rel(B.relokasi), sel: A.relokasi !== null && B.relokasi !== null ? ang(B.relokasi - A.relokasi) : "—" },
  ];
  const perluTelaah = banding.keputusan === "perlu_ditelaah";
  // kesimpulan dibacakan oleh pengumuman tunggal di ruang simulasi (bukan wilayah status tersendiri); tabel dan rincian tidak ikut dibacakan ulang
  return <div className="rsc-banding" role="group" aria-label="Hasil perbandingan A dan B" data-testid="hasil-banding" data-keputusan={banding.keputusan}>
    <p className="rsc-banding-judul" data-testid="kesimpulan-banding"><b>{banding.didahulukan ? `Didahulukan: ${banding.didahulukan}. ` : ""}</b>{JUDUL[banding.keputusan]}.</p>
    <div className="rs-gulir-x" tabIndex={0} role="region" aria-label="Tabel perbandingan A dan B (dapat digulir ke samping)">
      <table className="rsc-banding-tabel">
        <caption>Dihitung pada tahun {thn}, akhir horizon simulasi{tahunPratinjau !== undefined && tahunPratinjau !== thn ? `; pratinjau di formulir proyek memakai tahun ${tahunPratinjau}, jadi angkanya dapat berbeda` : ""}. Selisih = B dikurangi A.</caption>
        <thead><tr><th scope="col">Ukuran</th><th scope="col">A</th><th scope="col">B</th><th scope="col">Selisih B − A</th></tr></thead>
        <tbody>{baris.map(b => <tr key={b.k}><th scope="row">{b.k}</th><td>{b.a}</td><td>{b.b}</td><td className={b.naik === undefined ? undefined : b.naik ? "naik" : "turun"}>{b.sel}</td></tr>)}</tbody>
      </table>
    </div>
    {komponen && komponen.length > 0 && <section className="rsc-sumber" aria-label="Sumber selisih warga terlayani" data-testid="sumber-selisih">
      <p className="rs-ok"><b>Dari mana selisih {ang(banding.selisihWarga)} warga?</b> Dipecah per jenis layanan (jumlahnya sama dengan selisih di atas):</p>
      <ul className="rsc-daftar">
        {komponen.filter(c => Math.abs(c.A) >= 0.5 || Math.abs(c.B) >= 0.5).map(c => <li key={c.keluarga}>{FAMILY_PARAMS[c.keluarga]?.label ?? c.keluarga}: A {ang(c.A)}, B {ang(c.B)}, selisih <b>{ang(c.selisih)}</b></li>)}
      </ul>
      {banding.A.rincian && banding.B.rincian && typeof banding.selisihInteraksi === "number" && <p className="rs-ok" data-testid="rumus-selisih">Cara lain membaca: manfaat proyek B sendiri-sendiri {ang(jumlahProyek(banding.B))} dikurangi proyek A {ang(jumlahProyek(banding.A))}, ditambah selisih interaksi antarproyek {ang(banding.selisihInteraksi)}, sama dengan {ang(banding.selisihWarga)}.</p>}
    </section>}
    {banding.alasan.map(a => <p key={a} className="rs-ok">{idAngka(a)}</p>)}
    {perluTelaah && <p className="rs-ok rsc-banding-bantu" data-testid="bantu-telaah">Cara melanjutkan: di formulir proyek, isi jumlah rumah tangga yang direlokasi pada kedua rancangan (0 bila tidak ada), atau pilih “Belum diketahui: bandingkan tanpa relokasi” agar relokasi tidak ikut menentukan. Lalu simpan ulang sebagai A dan B.</p>}
    {A.relokasi === 0 && B.relokasi === 0 && !perluTelaah && <p className="rs-ok rsc-banding-asumsi">Relokasi dihitung 0 KK pada kedua rancangan (diisi atau dipilih “bandingkan tanpa relokasi”): perbandingan ini mengabaikan beban sosial relokasi.</p>}
    {banding.didahulukan && onPasang && <button type="button" className="rsc-banding-pasang" onClick={() => onPasang(banding.didahulukan!)}>Pasang {banding.didahulukan}</button>}
  </div>;
}
