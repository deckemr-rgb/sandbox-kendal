"use client";

import { FAMILIES } from "./mesin/jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS, PARAMETER_VERSI } from "./mesin/parameter.ts";
import { DURASI_JAM_BAWAAN } from "./mesin/rumus.ts";
import { PENYUSUTAN_KAPASITAS } from "./mesin/dinamika.ts";
import { RADIUS_TAPAK } from "./mesin/layanan-akses.ts";
import { ELASTISITAS_BAWAAN } from "./mesin/dampak-turunan.ts";
import { nf0, nf2 } from "./format.ts";
import { ringkasLajuTeks, zonaKecamatanBps } from "./bantu.ts";
import { RUMUS, dk, dkMin, l } from "./rumus-teks.ts";
import { IstilahRingkas } from "./panel-panduan.tsx";
import "./panel-tambahan.css";

export function PanelRumus() {
  return <div className="rs-rumus">
    <p className="rs-peringatan">Paket parameter <b>{PARAMETER_VERSI}</b>: nilai di bawah berstatus <b>asumsi</b>, belum diputuskan pemilik, dan bukan fakta Kendal. Satu pengecualian: laju pertumbuhan penduduk tiap kecamatan <b>diestimasi</b> dari statistik BPS (lihat F3). Mengganti nilai tidak mengubah rumus.</p>
    <IstilahRingkas id={["2sfca", "kernel", "gaussian", "aliran", "moda", "kesenjangan", "poin_persentase", "jenis_layanan", "beban", "terlayani", "f8", "titik_sempit", "biaya_per_satuan", "rasio_mb", "rentang_wajar", "monte_carlo", "zona_pengaruh", "status_data"]} />
    <h3>Rumus</h3>
    <p className="rs-ok">Tiap rumus ditulis dua kali: penjelasan awam lebih dulu, lalu rumus teknisnya di bawahnya. Angka dalam rumus diambil dari kode yang sama dengan mesin hitung.</p>
    <dl>{RUMUS.map(r => <div key={r.id} data-rumus={r.id}><dt>{r.id} · {r.judul}</dt><dd className="rsc-awam">{r.awam}</dd><dd className="rsc-rumus-teks">{r.teks}</dd>{r.contoh && <dd className="rsc-contoh" data-testid="contoh-rumus"><b>Contoh hitung (angka contoh, bukan data Kendal):</b> {r.contoh}</dd>}</div>)}</dl>
    <h3>Asumsi umum</h3>
    <ul>
      <li>Kelokan κ = {dk.format(ASSUMPTIONS.kelokan)}; kecepatan km/jam: jalan {dk.format(ASSUMPTIONS.kecepatanKmJam.jalan)}, motor {dk.format(ASSUMPTIONS.kecepatanKmJam.motor)}, mobil {dk.format(ASSUMPTIONS.kecepatanKmJam.mobil)}, angkutan {dk.format(ASSUMPTIONS.kecepatanKmJam.angkutan)}.</li>
      <li>Waktu akses (berjalan ke kendaraan, menunggu, parkir; menit): jalan kaki {dk.format(ASSUMPTIONS.waktuAksesMenit.jalan)}, motor {dk.format(ASSUMPTIONS.waktuAksesMenit.motor)}, mobil {dk.format(ASSUMPTIONS.waktuAksesMenit.mobil)}, angkutan umum {dk.format(ASSUMPTIONS.waktuAksesMenit.angkutan)} (asumsi; ditambahkan sekali pada tiap perjalanan, lihat F1).</li>
      <li data-testid="laju-penduduk">Pertumbuhan penduduk {ringkasLajuTeks(zonaKecamatanBps(), ASSUMPTIONS.tahunDasar + 1)} pada {ASSUMPTIONS.tahunDasar + 1}, melambat mengikuti proyeksi penduduk kabupaten BPS (F3); cadangan {nf2.format(ASSUMPTIONS.pertumbuhanPendudukPerTahun * 100)}% per tahun (asumsi) hanya bila kecamatan tidak ada di tabel BPS.</li>
      <li>Masa naik kapasitas {dk.format(ASSUMPTIONS.rampTahun)} tahun; efek jam buka ε = {dk.format(ASSUMPTIONS.efekJam)}.</li>
      <li data-testid="asumsi-penyusutan">Penyusutan kapasitas tanpa pemeliharaan {nf2.format(PENYUSUTAN_KAPASITAS.rentang.dasar * 100)}% per tahun (asumsi; rentang {nf2.format(PENYUSUTAN_KAPASITAS.rentang.rendah * 100)}&ndash;{nf2.format(PENYUSUTAN_KAPASITAS.rentang.tinggi * 100)}%): berlaku pada fasilitas yang sudah ada dan tidak mendapat proyek kapasitas; proyek kapasitas menghentikannya (F4b). Tidak ada data umur atau kondisi fasilitas Kendal.</li>
      <li data-testid="asumsi-radius-tapak">Radius tapak proyek layanan {dk.format(RADIUS_TAPAK.rentang.dasar)} km (asumsi; rentang {dk.format(RADIUS_TAPAK.rentang.rendah)}&ndash;{dk.format(RADIUS_TAPAK.rentang.tinggi)} km): bila titik proyek berada dalam radius ini dari fasilitas sejenis, proyek dianggap memperluas fasilitas itu; bila lebih jauh, menjadi fasilitas baru di titik proyek (F22).</li>
      <li data-testid="asumsi-elastisitas">Kepekaan terhadap biaya (elastisitas) ε = {dkMin(ELASTISITAS_BAWAAN.rentang.dasar)} (asumsi; diuji dari {dkMin(ELASTISITAS_BAWAAN.rentang.rendah)} sampai {dkMin(ELASTISITAS_BAWAAN.rentang.tinggi)}): menentukan seberapa banyak pengguna tetap memakai sistem bila biayanya di atas biaya alternatif, sehingga indikator &ldquo;Layanan yang diserap&rdquo; dapat lebih kecil daripada &ldquo;Layanan yang tertangani&rdquo; (F18b). Tidak ada angka terukur untuk Kendal.</li>
      <li>Rantai belanja: λ {dk.format(l.kontrak)}, σ {dk.format(l.pemasok)}, ω {dk.format(l.upah)}, η {dk.format(l.belanja)}; {dk.format(ASSUMPTIONS.tahunOrangPerMiliar)} tahun-orang per Rp miliar.</li>
      <li>Jam buka fasilitas tidak tersedia pada satu pun fasilitas: basis {DURASI_JAM_BAWAAN} jam (asumsi) dipakai pada F4 dan batas 24 jam; karena itu penyebab "jadwal" belum pernah aktif pada data Kendal. Penghematan per kunjungan 0 untuk kebencanaan dan RTH berarti "belum ada asumsi", bukan nol terukur.</li>
      <li>Kapasitas fasilitas tidak tersedia dari sumber mana pun (0 dari {FAMILIES.length} jenis layanan): memakai nilai bawaan tiap jenis layanan di tabel di bawah.</li>
    </ul>
    <h3>Parameter jenis layanan</h3>
    <div className="rs-gulir-x" tabIndex={0} role="region" aria-label="Tabel parameter jenis layanan (dapat digulir ke samping)"><table data-testid="tabel-parameter">
      <caption>Semua nilai berstatus asumsi. τ = target per orang sasaran; s = bagian sasaran; φ = kunjungan per warga terlayani per tahun; m = penghematan rupiah per kunjungan pulang-pergi; opex = pemeliharaan per tahun sebagai bagian biaya proyek.</caption>
      <thead><tr><th scope="col">Jenis layanan</th><th scope="col">Satuan</th><th scope="col">τ (target/orang)</th><th scope="col">s (sasaran)</th><th scope="col">Jangkauan</th><th scope="col">Kapasitas bawaan (ada)</th><th scope="col">Proyek baru</th><th scope="col">Rp juta/unit</th><th scope="col">φ (kunjungan/th)</th><th scope="col">m (Rp/kunjungan)</th><th scope="col">opex (% biaya/th)</th></tr></thead>
      <tbody>{FAMILIES.map(f => { const p = FAMILY_PARAMS[f]; return <tr key={f} data-keluarga={f}>
        <th scope="row">{p.label}</th><td>{p.satuan}</td><td data-k="tau">{dk.format(p.targetPerOrang)}</td><td data-k="s">{dk.format(p.bagianSasaran)}</td>
        <td data-k="t0">{p.kernel.tipe} {p.kernel.t0Min} menit</td><td data-k="kap">{nf0.format(p.kapasitasBawaan)}</td><td data-k="proyek">{nf0.format(p.kapasitasProyek)}</td><td data-k="biaya">{dk.format(p.biayaPerUnitRpJuta)}</td>
        <td data-k="phi">{dk.format(p.kunjunganPerTerlayani)}</td><td data-k="m">{p.hematPerKunjunganRp === 0 ? "0 (belum ada asumsi)" : nf0.format(p.hematPerKunjunganRp)}</td><td data-k="opex">{dk.format(p.opexRasio * 100)}%</td></tr>; })}</tbody>
    </table></div>
  </div>;
}
