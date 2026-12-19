"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import type { AsumsiMakro, DampakMakro, FaseMakro, TahunMakro } from "./mesin/dampak-makro.ts";
import { STATUS_LABEL } from "./format.ts";
import { DaftarPoin, PoinBerhitung } from "./panel-poin.tsx";
import "./panel-tambahan.css";
import "./panel-makro.css";

const FASE_LABEL: Record<FaseMakro, string> = { persiapan: "persiapan", pembangunan: "pembangunan (sementara)", masa_naik: "masa naik", operasi: "operasi (menetap)" };
const nf0 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** rupiah awam pendek dari Rp miliar: Rp98,9 triliun / Rp480 miliar */
const rpPendek = (m: number): string => (Math.abs(m) >= 1000 ? `Rp${nf1.format(m / 1000)} triliun` : `Rp${nf0.format(m)} miliar`);
const rpSelisih = (m: number): string => (Math.abs(m) < 0.05 ? "Rp0" : Math.abs(m) >= 1000 ? `${m < 0 ? "−" : ""}Rp${nf1.format(Math.abs(m) / 1000)} triliun` : Math.abs(m) >= 1 ? `${m < 0 ? "−" : ""}Rp${nf0.format(Math.abs(m))} miliar` : `${m < 0 ? "−" : ""}Rp${nf1.format(Math.abs(m) * 1000)} juta`);

/** Dua grafik: (1) garis PDRB tanpa dan dengan proyek, selisih diarsir; (2) batang selisih per tahun menurut fase. Bila semua selisih nol, hanya kalimat. */
function Grafik({ seri, tahunAcuan }: { seri: TahunMakro[]; tahunAcuan: number }) {
  const idT = useId();
  const L = 340, T1 = 8, H1 = 96, T2 = 126, H2 = 56, kiri = 10, kanan = 330;
  const n = seri.length, x = (i: number) => kiri + (n <= 1 ? 0 : ((kanan - kiri) * i) / (n - 1));
  // indeks: tanpa proyek = 100 pada tiap tahun, supaya selisih (yang kecil dibanding seluruh ekonomi yang tumbuh sendiri) terlihat; nilai sebenarnya ada di tabel per tahun
  const idx = (t: TahunMakro) => (t.pdrbTanpa > 0 ? (100 * t.pdrbDengan) / t.pdrbTanpa : 100);
  const lo = 100 - 0.12 * Math.max(1e-9, Math.max(...seri.map(idx)) - 100), hi = Math.max(...seri.map(idx)), sp = Math.max(1e-9, hi - lo);
  const y1 = (v: number) => T1 + H1 - ((v - lo) / sp) * H1;
  const selisih = seri.map(t => t.pdrbDengan - t.pdrbTanpa), mks = Math.max(1e-9, ...selisih);
  if (!(mks > 1e-6)) return <p className="rsm-kecil" data-testid="makro-grafik-kosong">Tidak ada selisih ekonomi yang dapat digambarkan: garis dengan dan tanpa proyek berimpit.</p>;
  const garis = (f: (t: TahunMakro) => number) => seri.map((t, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y1(f(t)).toFixed(1)}`).join(" ");
  const area = `${garis(idx)} ${seri.slice().reverse().map((_, k) => `L${x(n - 1 - k).toFixed(1)} ${y1(100).toFixed(1)}`).join(" ")} Z`;
  const lebar = Math.max(3, ((kanan - kiri) / Math.max(1, n)) * 0.7);
  const iAcuan = seri.findIndex(t => t.tahun === tahunAcuan);
  const ringkasAlt = `Grafik PDRB Kendal ${seri[0].tahun} sampai ${seri[n - 1].tahun}, tanpa dan dengan proyek. Selisih terbesar ${rpSelisih(mks)} per tahun.`;
  return <figure className="rsm-grafik" data-testid="makro-grafik">
    <svg viewBox={`0 0 ${L} 196`} role="img" aria-labelledby={`${idT}-j`} className="rsm-svg">
      <title id={`${idT}-j`}>{ringkasAlt}</title>
      <path d={area} className="rsm-area" />
      <path d={garis(() => 100)} className="rsm-garis-tanpa" fill="none" />
      <path d={garis(idx)} className="rsm-garis-dengan" fill="none" />
      <text x={kiri} y={T1 + 8} className="rsm-teks">indeks {nf2.format(hi)} (tanpa proyek = 100)</text>
      <text x={kiri} y={y1(100) - 4} className="rsm-teks">tanpa proyek = 100</text>
      {seri.map((t, i) => { const h = Math.max(0.5, (Math.max(0, selisih[i]) / mks) * H2); return <rect key={t.tahun} x={x(i) - lebar / 2} y={T2 + H2 - h} width={lebar} height={h} className={`rsm-batang rsm-fase-${t.fase}`}><title>{`${t.tahun}: selisih ${rpSelisih(selisih[i])} (${FASE_LABEL[t.fase]})`}</title></rect>; })}
      <line x1={kiri} x2={kanan} y1={T2 + H2} y2={T2 + H2} className="rsm-sumbu" />
      <text x={kiri} y={T2 + H2 + 14} className="rsm-teks">{seri[0].tahun}</text>
      <text x={kanan} y={T2 + H2 + 14} textAnchor="end" className="rsm-teks">{seri[n - 1].tahun}</text>
      {iAcuan >= 0 && <text x={x(iAcuan)} y={T2 + H2 + 14} textAnchor="middle" className="rsm-teks rsm-teks-tebal">{tahunAcuan}</text>}
      <text x={kanan} y={T2 - 6} textAnchor="end" className="rsm-teks">selisih per tahun (tertinggi {rpSelisih(mks)})</text>
    </svg>
    <figcaption className="rsm-kecil">
      <b>Dampak = jarak antara dua garis.</b> Garis putus-putus: Kendal tanpa proyek (dijadikan 100 pada tiap tahun, supaya selisih terlihat); garis tebal: dengan proyek; bagian arsiran: selisihnya. PDRB Kendal sendiri tumbuh dari {rpPendek(seri[0].pdrbTanpa)} ke {rpPendek(seri[n - 1].pdrbTanpa)} tanpa proyek; selisih proyek ini kecil dibanding itu. Batang di bawah: selisih per tahun dalam rupiah.
      <span className="rsm-legenda"><i className="rsm-kotak rsm-fase-pembangunan" /> pembangunan (sementara) <i className="rsm-kotak rsm-fase-masa_naik" /> masa naik <i className="rsm-kotak rsm-fase-operasi" /> operasi (menetap)</span>
    </figcaption>
  </figure>;
}

function DaftarAsumsi({ judul, a }: { judul: string; a: AsumsiMakro[] }) {
  return <div className="rsm-blok"><h5>{judul}</h5>
    <ul className="rsm-daftar">{a.map(x => <li key={x.label}><b>{x.label}</b>: {x.teks} <span className="rsm-status" data-status={x.status}>{STATUS_LABEL[x.status]}</span> <span className="rsm-kecil">({x.sumber})</span></li>)}</ul>
  </div>;
}

/**
 * "Dampak ekonomi makro: dengan dan tanpa proyek" (permintaan pengguna 13 Des 2026; kerangka dari berkas "Analisis With and Without Dampak Ekonomi Makro Proyek").
 * Urutan paparan mengikuti kerangka: ringkasan eksekutif, proyek dan dua skenario, asumsi garis dasar dan proyek, grafik dua garis, tabel per indikator dan per fase,
 * sensitivitas (pesimis, dasar, optimis), kesimpulan. Aspek inti dan pelengkap berupa poin yang bila diketuk menampilkan perhitungannya. `makro` null → kotak jujur.
 */
export function PanelMakro({ makro, jenisProyekLabel }: { makro: DampakMakro | null; jenisProyekLabel?: string }) {
  const idH = `${useId()}-judul`;
  if (!makro) {
    return <section className="rsm-kartu rsm-kosong" data-testid="makro-kosong" aria-labelledby={idH}>
      <h3 id={idH}>Dampak ekonomi makro: dengan dan tanpa proyek</h3>
      <p>Analisis dengan dan tanpa proyek belum tersedia untuk jenis proyek ini{jenisProyekLabel ? ` (${jenisProyekLabel})` : ""}: belum ada model dampak bagi daerah yang dapat dijadikan dasarnya.</p>
      <p className="rsm-kecil">Angka tidak ditampilkan bila belum ada dasar perhitungannya.</p>
    </section>;
  }
  const m = makro, s = m.skenario, d = m.pembeda;
  const lama = m.tahunOperasi - m.tahunMulai;
  const inti = m.aspek.filter(a => a.kelompok === "inti"), pelengkap = m.aspek.filter(a => a.kelompok === "pelengkap");
  return <section className="rsm-kartu" data-testid="makro" data-bersyarat={m.operasiBersyarat ? "ya" : "tidak"} aria-labelledby={idH}>
    <h3 id={idH}>{m.judul}</h3>
    <p className="rsm-kecil" data-testid="makro-rumus"><b>Dampak proyek = Kendal dengan proyek − Kendal tanpa proyek</b>, pada tahun yang sama. Angka dalam {m.satuan}; ketuk satu poin untuk melihat cara menghitungnya.</p>

    <div className="rsm-bagian"><h4>Ringkasan: angka utama</h4>
      <DaftarPoin label="Ringkasan dampak ekonomi makro" testid="makro-eksekutif">
        {m.eksekutif.map(e => <PoinBerhitung key={e.id} id={`makro-${e.id}`} testid={`makro-eksekutif-${e.id}`} ringkas={e.ringkas} hitung={e.hitung} status={e.status} />)}
      </DaftarPoin>
      <p className="rs-ok rsm-kesimpulan" data-testid="makro-kesimpulan">{m.kesimpulan}</p>
      <p className="rsm-kecil" data-testid="makro-asumsi-kunci"><b>Asumsi kunci (selengkapnya di bawah):</b> {m.asumsiProyek.slice(1, 4).map(x => `${x.label.toLowerCase()} ${x.teks}`).join("; ")}.</p>
    </div>

    <div className="rsm-bagian" data-testid="makro-dua-skenario"><h4>Dua keadaan Kendal yang dibandingkan</h4>
      <table className="rsm-tabel rsm-tabel-rapat"><thead><tr><th scope="col">&nbsp;</th><th scope="col">Tanpa proyek (garis dasar)</th><th scope="col">Dengan proyek</th></tr></thead>
        <tbody>
          <tr><th scope="row">Apa itu</th><td>Kendal mengikuti tren dan rencana yang sudah pasti</td><td>Kendal yang sama, proyek dibangun lalu beroperasi</td></tr>
          <tr><th scope="row">Jadwal</th><td>tidak ada proyek ini</td><td>mulai {m.tahunMulai}, {lama} tahun pembangunan, beroperasi {m.tahunOperasi}, penuh {m.tahunPenuh}</td></tr>
          <tr><th scope="row">PDRB {m.tahunAcuan}</th><td>{d.teksTanpa}</td><td>{d.teksDengan}</td></tr>
        </tbody></table>
    </div>

    <div className="rsm-bagian"><h4>Hasil utama: dua garis</h4><Grafik seri={m.seri} tahunAcuan={m.tahunAcuan} />
      <details className="rsc-detail rsm-lipat" data-testid="makro-angka-tahunan"><summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Angka per tahun (tabel)</summary>
        <div className="rsm-gulir"><table className="rsm-tabel"><thead><tr><th scope="col">Tahun</th><th scope="col">Fase</th><th scope="col">PDRB tanpa</th><th scope="col">PDRB dengan</th><th scope="col">Selisih</th></tr></thead>
          <tbody>{m.seri.map(t => <tr key={t.tahun} data-fase={t.fase}><th scope="row">{t.tahun}</th><td>{FASE_LABEL[t.fase]}</td><td>{nf0.format(t.pdrbTanpa)}</td><td>{nf0.format(t.pdrbDengan)}</td><td>{rpSelisih(t.pdrbDengan - t.pdrbTanpa)}</td></tr>)}</tbody></table></div>
      </details>
    </div>

    <div className="rsm-bagian" data-testid="makro-tabel"><h4>Tabel per indikator (tahun {m.tahunAcuan}, operasi penuh)</h4>
      <div className="rsm-gulir"><table className="rsm-tabel rsm-tabel-kartu"><thead><tr><th scope="col">Indikator</th><th scope="col">Tanpa</th><th scope="col">Dengan</th><th scope="col">Dampak (%)</th><th scope="col">Status data</th></tr></thead>
        <tbody>{m.tabel.map(b => <tr key={b.id} data-indikator={b.id}><th scope="row">{b.label}</th><td data-l="Tanpa proyek">{b.teksTanpa}</td><td data-l="Dengan proyek">{b.teksDengan}</td><td data-l="Dampak"><b>{b.teksDampak}</b> <span className="rsm-persen">({b.teksPersen})</span></td><td data-l="Status data" className="rsm-td-status"><span className="rsm-status" data-status={b.status}>{STATUS_LABEL[b.status]}</span></td></tr>)}</tbody></table></div>
      <p className="rsm-kecil">Inflasi lokal belum dapat dihitung (tidak ada data inflasi Kendal dan elastisitas harga); tekanan pada harga dinilai pada poin aspek di bawah.</p>
    </div>

    <div className="rsm-bagian" data-testid="makro-per-fase"><h4>Sementara dan menetap dipisahkan</h4>
      <div className="rsm-dua">{m.perFase.map(f => <div key={f.fase} className={`rsm-fase-panel rsm-fase-panel-${f.fase}`} data-fase={f.fase}><h5>{f.label}</h5>
        <dl className="rsm-dl">{f.baris.map(b => <div key={b.label}><dt>{b.label}</dt><dd>{b.teks}</dd></div>)}</dl></div>)}</div>
    </div>

    <div className="rsm-bagian" data-testid="makro-sensitivitas"><h4>Kisaran, bukan satu angka</h4>
      <div className="rsm-gulir"><table className="rsm-tabel"><thead><tr><th scope="col">Hasil</th><th scope="col">Pesimis</th><th scope="col">Dasar</th><th scope="col">Optimis</th></tr></thead>
        <tbody>
          <tr><th scope="row">PDRB tambahan kumulatif sampai {m.seri[m.seri.length - 1].tahun}</th><td>{rpSelisih(s.pesimis.pdrbKumulatif)}</td><td>{rpSelisih(s.dasar.pdrbKumulatif)}</td><td>{rpSelisih(s.optimis.pdrbKumulatif)}</td></tr>
          <tr><th scope="row">PDRB tambahan per tahun ({m.tahunAcuan})</th><td>{rpSelisih(s.pesimis.pdrbTahunAcuan)}</td><td>{rpSelisih(s.dasar.pdrbTahunAcuan)}</td><td>{rpSelisih(s.optimis.pdrbTahunAcuan)}</td></tr>
          <tr><th scope="row">Pekerjaan sementara (puncak)</th><td>{nf0.format(s.pesimis.kerjaSementaraPuncak)}</td><td>{nf0.format(s.dasar.kerjaSementaraPuncak)}</td><td>{nf0.format(s.optimis.kerjaSementaraPuncak)}</td></tr>
          <tr><th scope="row">Pekerjaan menetap ({m.tahunAcuan})</th><td>{nf0.format(s.pesimis.kerjaTetapAcuan)}</td><td>{nf0.format(s.dasar.kerjaTetapAcuan)}</td><td>{nf0.format(s.optimis.kerjaTetapAcuan)}</td></tr>
          <tr><th scope="row">PAD tambahan per tahun ({m.tahunAcuan})</th><td>{rpSelisih(s.pesimis.padTahunAcuan)}</td><td>{rpSelisih(s.dasar.padTahunAcuan)}</td><td>{rpSelisih(s.optimis.padTahunAcuan)}</td></tr>
        </tbody></table></div>
      <p className="rsm-kecil">Yang paling goyah: bagian belanja pembangunan yang beredar di Kendal, pengganda (proksi tabel input-output Jawa Tengah 2016), dan bagian dampak yang benar-benar tambahan. Pesimis memakai batas bawah tiap sumber, optimis batas atasnya.</p>
    </div>

    <div className="rsm-bagian" data-testid="makro-aspek"><h4>Aspek yang dianalisis</h4>
      <DaftarPoin label="Aspek inti ekonomi makro" testid="makro-aspek-inti">
        {inti.map(a => <PoinBerhitung key={a.id} id={`makro-aspek-${a.id}`} testid={`makro-aspek-${a.id}`} ringkas={<><b>{a.judul}</b>: {a.ringkas}</>} hitung={a.hitung} status={a.status} />)}
      </DaftarPoin>
      <details className="rsc-detail rsm-lipat" data-testid="makro-pelengkap"><summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Aspek pelengkap yang belum dapat dihitung ({pelengkap.length})</summary>
        <DaftarPoin label="Aspek pelengkap" testid="makro-aspek-pelengkap">
          {pelengkap.map(a => <PoinBerhitung key={a.id} id={`makro-aspek-${a.id}`} testid={`makro-aspek-${a.id}`} ringkas={<><b>{a.judul}</b>: {a.ringkas}</>} hitung={a.hitung} status={a.status} />)}
        </DaftarPoin>
      </details>
    </div>

    <details className="rsc-detail rsm-lipat" data-testid="makro-asumsi"><summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Asumsi garis dasar dan asumsi proyek ({m.asumsiGarisDasar.length + m.asumsiProyek.length})</summary>
      <DaftarAsumsi judul="Garis dasar (tanpa proyek)" a={m.asumsiGarisDasar} />
      <DaftarAsumsi judul="Proyek (dengan proyek)" a={m.asumsiProyek} />
    </details>

    <details className="rsc-detail rsm-lipat" data-testid="makro-kerangka"><summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Kerangka berpikir: mengapa dengan dan tanpa, bukan sebelum dan sesudah</summary>
      <div className="rsm-blok">
        <p>Kendal tetap tumbuh walau tidak ada proyek. Membandingkan <b>sebelum dan sesudah</b> memasukkan pertumbuhan alami itu sebagai jasa proyek; <b>dengan dan tanpa</b> memisahkannya.</p>
        <table className="rsm-tabel rsm-tabel-rapat" data-testid="makro-pembeda"><caption className="rsm-kecil">Contoh dari proyek ini: PDRB Kendal tahun {m.tahunAcuan}</caption><tbody>
          <tr><th scope="row">Tahun dasar 2025 (sebelum proyek)</th><td>{d.teksDasar}</td></tr>
          <tr><th scope="row">{m.tahunAcuan} tanpa proyek</th><td>{d.teksTanpa}</td></tr>
          <tr><th scope="row">{m.tahunAcuan} dengan proyek</th><td>{d.teksDengan}</td></tr>
          <tr><th scope="row">Sebelum−sesudah (menyesatkan)</th><td>{d.teksSebelumSesudah}</td></tr>
          <tr><th scope="row"><b>Dengan−tanpa (dampak sebenarnya)</b></th><td><b>{d.teksDenganTanpa}</b></td></tr>
        </tbody></table>
        <h5>Enam langkah yang dipakai</h5>
        <ol className="rsm-daftar">
          <li><b>Susun garis dasar (tanpa proyek)</b>: PDRB, pekerja, pengangguran, dan PAD diproyeksikan dari tren; kualitasnya menentukan kredibilitas hasil (garis dasar terlalu rendah membuat dampak membengkak).</li>
          <li><b>Tentukan kejutan proyek (dengan)</b>: belanja pembangunan per tahun, bagian yang beredar di Kendal, pekerja yang terserap, dan aktivitas saat operasi.</li>
          <li><b>Jalankan model</b>: efek langsung, tak langsung (rantai pasok, pengganda tabel input-output), dan induced (belanja rumah tangga dari tambahan pendapatan).</li>
          <li><b>Hitung selisih</b> dengan − tanpa untuk tiap indikator dan tiap tahun.</li>
          <li><b>Bersihkan menjadi dampak bersih</b>: kurangi kebocoran (belanja dan pekerja dari luar kota) dan pindahan aktivitas yang hanya berpindah di dalam Kendal.</li>
          <li><b>Uji sensitivitas</b>: skenario pesimis, dasar, dan optimis pada asumsi paling goyah.</li>
        </ol>
        <h5>Yang dijaga</h5>
        <ul className="rsm-daftar"><li>Garis dasar wajar dan dapat diperiksa (asumsi di atas).</li><li>Tidak ada hitung ganda antara efek langsung, tak langsung, dan induced.</li><li>Dampak sementara (pembangunan) dipisahkan dari menetap (operasi).</li><li>Semua angka harga 2025, tahun dasar yang sama untuk kedua keadaan.</li></ul>
        <p className="rsm-kecil">Metode di sini ringan (rantai pengganda gaya input-output). Untuk distribusi pendapatan antarkelompok perlu SAM, untuk efek harga dan keterbatasan sumber daya perlu CGE, untuk efek jangka panjang perlu model dinamik; ketiganya belum ada. Kebijakan moneter, suku bunga, dan nilai tukar ditentukan nasional dan hanya masuk sebagai asumsi tetap.</p>
      </div>
    </details>

    <details className="rsc-detail rsm-lipat" data-testid="makro-catatan"><summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Catatan dan sumber ({m.catatan.length + m.sumber.length})</summary>
      <div className="rsm-blok"><h5>Catatan</h5><ul className="rsm-daftar">{m.catatan.map(c => <li key={c}>{c}</li>)}</ul><h5>Sumber</h5><ul className="rsm-daftar">{m.sumber.map(c => <li key={c}>{c}</li>)}</ul></div>
    </details>
  </section>;
}
