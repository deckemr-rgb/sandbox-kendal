"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { FAMILIES } from "./mesin/jenis.ts";
import { FAMILY_PARAMS } from "./mesin/parameter.ts";
import { idAngka, nf0, nf1, nf2 } from "./format.ts";
import { KATA_STATUS_RENTANG, awamkan, daftarSyarat, hasilSyarat, metodeDikirim, rentangTampil, ringkasCakupan, type CakupanKeseluruhan, type HasilSyarat, type Kartu, type KejujuranBenchmark, type KalibrasiInterval, type StatusRentang } from "./kartu-model-bantu.ts";
import { IstilahRingkas } from "./panel-panduan.tsx";
import "./panel-tambahan.css";

const KATA_HASIL: Record<HasilSyarat, string> = { lulus: "lulus", gagal: "gagal", tidak_diperiksa: "belum diperiksa" };
const SIMBOL: Record<HasilSyarat, string> = { lulus: "✓", gagal: "✗", tidak_diperiksa: "–" };
const METODE = ["rasio_penduduk", "aturan_ahli", "rata_rata_keluarga", "f8_teralokasi", "gbdt_dasar", "gbdt_dasar_teori"] as const;
/** Nama metode berbahasa awam; teks asli artefak tersedia di lapisan detail teknis. */
const NAMA_METODE: Record<string, string> = {
  rasio_penduduk: "Rasio sederhana: penduduk sasaran per fasilitas",
  aturan_ahli: "Aturan ahli (pembanding): perhitungan akses dua langkah dengan asumsi jangkauan",
  rata_rata_keluarga: "Tebakan rata-rata per jenis layanan (tanpa struktur apa pun)",
  f8_teralokasi: "Hitungan aturan tetap F8 (yang dipakai di Kendal bila model tidak dipakai)",
  gbdt_dasar: "Model pohon keputusan, ciri dasar",
  gbdt_dasar_teori: "Model pohon keputusan, ciri dasar + ciri berpandu teori",
};
const STATUS: Record<string, string> = {
  dipromosikan: "Memakai model (lolos semua syarat)",
  aturan: "Memakai hitungan aturan tetap (model belum lolos syarat)",
  data_kurang: "Memakai hitungan aturan tetap (fasilitas terlalu sedikit)",
};

/** Kartu model: apa yang dilatih, pada data apa, seberapa baik dibanding aturan sederhana, dan kapan tidak boleh dipercaya. */
export function PanelModel() {
  const [kartu, setKartu] = useState<Kartu>();
  const [galat, setGalat] = useState<string>();
  useEffect(() => {
    const k = new AbortController();
    fetch("/data/permainan/kartu-model.v1.json", { signal: k.signal }).then(async r => {
      if (!r.ok) throw new Error(`Kartu model belum dibuat (${r.status}).`);
      setKartu(await r.json() as Kartu);
    }).catch(e => { if (!k.signal.aborted) setGalat(e instanceof Error ? e.message : "Gagal memuat kartu model."); });
    return () => k.abort();
  }, []);
  // keadaan muat dan galat sengaja bukan wilayah live: kartu ini dibuka dari dialog yang fokusnya sudah di dalam, jadi tidak ada percakapan paralel dengan pengumuman tunggal
  if (galat) return <p className="rs-ok" data-testid="model-galat">{galat}</p>;
  if (!kartu) return <p className="rs-ok" data-testid="model-memuat" aria-busy="true">Memuat kartu model…</p>;
  const m = kartu.perbandingan.keseluruhan;
  const per = kartu.promosi.per_keluarga;
  const label = (f: string) => FAMILY_PARAMS[f as keyof typeof FAMILY_PARAMS]?.label ?? f;
  const pakaiModel = FAMILIES.filter(f => per[f]?.status === "dipromosikan").map(f => label(f).toLowerCase());
  const pakaiAturan = FAMILIES.filter(f => per[f] && per[f].status !== "dipromosikan").map(f => label(f).toLowerCase());
  const amb = kartu.promosi.ambang;
  const d = kartu.data;
  const mae = (k: string) => m[k]?.mae;
  // model yang DIKIRIM (dibaca dari artefak, bukan ditebak): semua angka "model" di kartu ini berasal dari metode ini, bukan dari varian lain
  const dikirim: string = metodeDikirim(kartu.perbandingan);
  const terbaik = m[dikirim] ? dikirim : undefined;
  const terbaikKey: string = dikirim;
  const syarat = daftarSyarat(kartu.promosi);
  const tabelMae = ([["model", mae(terbaikKey)], ["hitungan aturan tetap F8", mae("f8_teralokasi")], ["tebakan rata-rata", mae("rata_rata_keluarga")], ["aturan ahli (pembanding)", mae("aturan_ahli")]] as [string, number | undefined][]).filter(x => x[1] !== undefined);

  const dTeori = m.gbdt_dasar && m.gbdt_dasar_teori ? (m.gbdt_dasar_teori.mae - m.gbdt_dasar.mae) / m.gbdt_dasar.mae * 100 : null;
  const jumlahLolos = pakaiModel.length, jumlahKurang = FAMILIES.filter(f => per[f]?.status === "data_kurang").length;
  const monoTurun = m[dikirim] && kartu.monotonisitas?.keseluruhan?.[dikirim];
  // bagian baru kartu (kalibrasi rentang untuk SEMUA jenis layanan dan kejujuran benchmark); kartu lama tidak memuatnya
  const ki = kartu.kalibrasi_interval, kj = kartu.kejujuran_benchmark;
  const [jLo, jHi] = ki?.jendela_terkalibrasi ?? [amb.cakupanMin ?? 0.75, amb.cakupanMaks ?? 0.85];
  const covModel = ki?.keseluruhan.model_terkirim, covF8 = ki?.keseluruhan.aturan_f8;
  // galat baku 0 atau tak ada tidak ditulis sebagai "± 0 poin": ketepatan yang tak terukur bukan ketepatan sempurna
  const plusMinus = (c: CakupanKeseluruhan | undefined) => c && typeof c.galat_baku === "number" && c.galat_baku > 0 ? ` ± ${nf1.format(100 * c.galat_baku)} poin` : "";
  return <div className="rs-model">
    <section className="rsc-ringkas" aria-label="Ringkasan awam" data-testid="ringkasan-awam-model">
      <h3>Apa yang dipelajari model, apa yang tidak</h3>
      <p><b>Yang dipelajari.</b> Model ini (kumpulan pohon keputusan) belajar menebak seberapa penuh sebuah fasilitas terpakai bila kapasitas, jam buka, atau jumlah penduduk sekitarnya berubah. Ia berlatih pada dunia buatan yang memakai peta, penduduk, dan letak fasilitas Kendal, tetapi perilaku pemakaiannya dibangkitkan komputer.</p>
      <p><b>Yang tidak.</b> Model ini bukan simulasi kebijakan: simulasi kebijakan (rantai sebab-akibat dengan rentang ketidakpastian Monte Carlo) ada di bagian Rumus, sedangkan model ini hanya pembelajaran mesin pada benchmark sintetis untuk pemakaian fasilitas dan tidak dilatih pada data nyata Kendal. Model tidak pernah melihat data kunjungan nyata di Kendal. Angkanya bukan perkiraan pemakaian nyata, dan bukan dasar keputusan anggaran.</p>
      <p><b>Jenis layanan mana memakai apa.</b> Memakai model: {pakaiModel.length ? pakaiModel.join(", ") : "belum ada"}. Memakai hitungan aturan tetap (disebut F8 di bagian Rumus): {pakaiAturan.length ? pakaiAturan.join(", ") : "tidak ada"}. Penyebabnya: fasilitasnya kurang dari {amb.nFasilitasMin}, atau model belum lolos salah satu dari {syarat.length} syarat di bawah. Hitungan aturan tetap menghitung pemakaian langsung dari kebutuhan warga dan kapasitas fasilitas; hasilnya dapat diperiksa{ki ? ". Di kartu fasilitas ia diberi rentang yang diuji pada dunia buatan (lihat “Seberapa tepat rentang 80%” di bawah)" : ", tanpa rentang ketidakpastian"}.</p>
      <p className="rs-ok" data-testid="ringkasan-jujur"><b>Ringkasan jujur.</b> {pakaiModel.length ? `Hanya ${pakaiModel.join(", ")} yang dipromosikan` : "Belum ada jenis layanan yang dipromosikan"}; sisanya memakai hitungan aturan tetap. Semua angka berasal dari benchmark sintetis (dunia buatan), bukan data nyata Kendal.{tabelMae.length > 1 && <> Rata-rata selisih pada uji: {tabelMae.map(([n, v], i) => <span key={n}>{i ? ", " : ""}{n} {nf2.format(v!)}</span>)} (makin kecil makin baik).</>}</p>
    <p className="rs-peringatan" role="note"><b>Untuk keputusan di Kendal pakai hitungan aturan tetap</b>: penyebab desa, kesenjangan, dan dampak proyek memang dihitung dengannya. Angka model hanya ditampilkan di kartu fasilitas sebagai contoh cara kerja metode.</p>
    </section>
    <p className="rs-peringatan" role="note"><b>Benchmark sintetis.</b> {awamkan(kartu.pernyataan_wajib)}</p>
    {kj ? <BuktiBenchmark kj={kj} /> : <p className="rs-ok" data-testid="kartu-lama-kejujuran">Kartu model yang terpasang belum memuat uraian &ldquo;seberapa kuat bukti dari data buatan&rdquo;; latih ulang model untuk memperbaruinya.</p>}

    <h3>Apa yang ditemukan</h3>
    <ul className="rsc-daftar" data-testid="temuan-awam">
      {terbaik && <li>Model pohon keputusan yang dikirim menebak lebih dekat daripada aturan ahli dan rasio sederhana: rata-rata selisih {nf2.format(mae(terbaik))}, dibanding {nf2.format(mae("aturan_ahli"))} untuk aturan ahli dan {nf2.format(mae("rasio_penduduk"))} untuk rasio sederhana (makin kecil makin baik). Ini pada dunia buatan, bukan Kendal.</li>}
      {dTeori !== null && <li>Menambah ciri berpandu teori {dTeori > -2 ? "tidak terbukti membantu" : "membantu"} ({dTeori >= 0 ? "selisih naik" : "selisih turun"} {nf1.format(Math.abs(dTeori))}%); jadi klaim bahwa teori membuat model lebih baik tidak dibuat.</li>}
      <li>Dari {FAMILIES.length} jenis layanan, {jumlahLolos} lolos untuk memakai model, {FAMILIES.length - jumlahLolos - jumlahKurang} gagal pada salah satu syarat, dan {jumlahKurang} terlalu sedikit fasilitasnya. Rincian per syarat ada di tabel keputusan di bawah.</li>
      {m[dikirim] && <li>Rentang perkiraan yang diklaim 80% benar-benar memuat nilai sebenarnya pada {nf1.format(100 * m[dikirim].cakupan)}%{plusMinus(covModel)} kasus uji secara keseluruhan (model yang dikirim){covModel ? ", diukur pada kecamatan yang tidak ikut melatih" : ""}.</li>}
      {ki && ki.ringkasan_interval_tampil && <li>Semua jenis layanan kini punya rentang, termasuk yang memakai hitungan aturan tetap{covF8 ? ` (${nf1.format(100 * covF8.cakupan)}%${plusMinus(covF8)} kasus uji jatuh di dalamnya)` : ""}: {nf0.format(ki.ringkasan_interval_tampil.terkalibrasi)} terkalibrasi, {nf0.format(ki.ringkasan_interval_tampil.data_kurang)} berstatus data kurang (fasilitasnya sedikit; rentang sengaja lebar dan tidak boleh dibaca sebagai 80%){ki.ringkasan_interval_tampil.tidak_terkalibrasi ? `, ${nf0.format(ki.ringkasan_interval_tampil.tidak_terkalibrasi)} tidak terkalibrasi` : ""}.</li>}
      {monoTurun && <li>Bila kapasitas dinaikkan, perkiraan pemakaian absolut seharusnya tidak turun; model melanggarnya pada {nf0.format(monoTurun.turun)} dari {nf0.format(monoTurun.pasangan)} pasangan uji ({nf2.format(100 * monoTurun.turun / monoTurun.pasangan)}%) karena pohon keputusan tidak dipaksa menurut aturan itu.</li>}
      <li>Semua kapasitas fasilitas Kendal berstatus asumsi ({nf0.format(d.kapasitas_asumsi)} dari {nf0.format(d.jumlah_fasilitas)} fasilitas): variasi yang dipelajari model berasal dari gangguan acak, bukan dari perbedaan kapasitas nyata.</li>
    </ul>

    <h3>Data</h3>
    <ul>
      <li>{nf0.format(d.jumlah_zona)} desa dan {nf0.format(d.jumlah_fasilitas)} fasilitas dari dunia Kendal; kapasitas yang tercatat di sumber data: {nf0.format(d.kapasitas_dari_data)}, kapasitas asumsi: {nf0.format(d.kapasitas_asumsi)}.</li>
      <li>{nf0.format(kartu.dunia_sintetis.jumlah_sampel)} contoh dari situasi buatan: komputer mengacak kapasitas, jam buka, dan penduduk untuk menghasilkan banyak kemungkinan.</li>
      <li>Uji adil: desa dibagi {kartu.validasi.jumlah_lipatan} kelompok kecamatan; model diuji pada kelompok yang tidak ikut melatihnya, bergiliran.</li>
    </ul>
    <details className="rsc-detail rsc-teknis" data-testid="data-teknis">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Detail teknis data dan dunia buatan</summary>
      <ul>
        <li>Pembangkit data buatan memakai benih acak tetap dan parameter tersembunyi (tingkat pemakaian dasar per jenis layanan, hambatan per kecamatan); ketiga perubahan sesudah tinjauan dicatat apa adanya: {awamkan(kartu.dunia_sintetis.penguncian)}</li>
        <li>Sidik berkas dunia: <code>{d.sha256.slice(0, 16)}…</code>.</li>
        <li>Skema validasi: {awamkan(kartu.validasi.skema)}</li>
      </ul>
    </details>

    <h3>Perbandingan metode (rata-rata selisih pada data uji, makin kecil makin baik)</h3>
    <div className="rs-gulir-x" tabIndex={0} role="region" aria-label="Tabel perbandingan metode (dapat digulir ke samping)"><table>
      <caption>Selisih diukur pada tingkat pemakaian fasilitas terhadap kapasitasnya. MAE = rata-rata selisih; RMSE = rata-rata selisih yang memberi bobot lebih pada selisih besar; cakupan = bagian kasus uji yang jatuh di dalam rentang 80% (sasaran 80%).</caption>
      <thead><tr><th scope="col">Metode</th><th scope="col">MAE</th><th scope="col">RMSE</th><th scope="col">Cakupan</th></tr></thead>
      <tbody>{METODE.map(k => m[k] && <tr key={k} title={kartu.perbandingan.nama_metode[k]}><th scope="row">{NAMA_METODE[k] ?? kartu.perbandingan.nama_metode[k]}</th><td>{nf2.format(m[k].mae)}</td><td>{nf2.format(m[k].rmse)}</td><td>{nf1.format(100 * m[k].cakupan)}%</td></tr>)}</tbody>
    </table></div>

    <h3>Keputusan per jenis layanan</h3>
    <p className="rs-ok">Model baru dipakai bila lolos <b>semua {syarat.length}</b> syarat berikut; satu saja gagal, permainan memakai hitungan aturan tetap dan menyebutnya. Aturan ahli di tabel hanyalah pembanding benchmark, bukan yang dipakai di permainan.</p>
    <ol className="rsc-daftar rsc-syarat" aria-label="Syarat promosi model" data-testid="syarat-promosi">{syarat.map(s => <li key={s.no}><b>Syarat {s.no}: {s.nama}.</b> {s.penjelasan}{s.ambangTeks ? <> <em>Ambang: {awamkan(s.ambangTeks)}.</em></> : null}{s.tahap === "saat_dipakai" ? " Dinilai saat fasilitas dipakai, bukan pada kartu." : ""}</li>)}</ol>
    <div className="rs-gulir-x" tabIndex={0} role="region" aria-label="Tabel keputusan per jenis layanan (dapat digulir ke samping)"><table data-testid="tabel-promosi">
      <caption>Hasil tiap syarat per jenis layanan: ✓ lulus, ✗ gagal, – belum diperiksa (syarat lain tidak diperiksa bila fasilitas terlalu sedikit).</caption>
      <thead><tr><th scope="col">Jenis layanan</th><th scope="col">Fasilitas</th><th scope="col">MAE model</th><th scope="col">MAE aturan ahli</th>{syarat.map(s => <th scope="col" key={s.no} title={`${s.nama}${s.ambangTeks ? ` (${s.ambangTeks})` : ""}`}>S{s.no}</th>)}<th scope="col">Keputusan</th></tr></thead>
      <tbody>{FAMILIES.map(f => { const r = per[f]; if (!r) return null; const h = hasilSyarat(r, syarat); return <tr key={f} data-keluarga={f} data-status={r.status}>
        <th scope="row">{FAMILY_PARAMS[f].label}</th><td>{nf0.format(r.n_fasilitas)}</td><td>{nf2.format(r.mae_model)}</td><td>{nf2.format(r.mae_aturan_ahli)}</td>
        {h.hasil.map((x, i) => <td key={i} className={`rsc-syarat-${x}`} data-syarat={x}><span aria-hidden="true">{SIMBOL[x]}</span><span className="rs-sr">{KATA_HASIL[x]}</span></td>)}
        <td>{STATUS[r.status] ?? r.status}</td></tr>; })}</tbody>
    </table></div>
    <details className="rsc-detail rsc-teknis" data-testid="alasan-promosi">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Alasan lengkap per jenis layanan</summary>
      {FAMILIES.map(f => { const r = per[f]; return r && <section key={f} className="rsc-alasan"><h4>{FAMILY_PARAMS[f].label}: {STATUS[r.status] ?? r.status}</h4>{r.ringkasan_awam && <p className="rs-ok">{awamkan(r.ringkasan_awam)}</p>}<ul>{r.alasan.map(a => <li key={a}>{awamkan(a)}</li>)}</ul>{(() => { const g = hasilSyarat(r, syarat); const gagal = g.hasil.map((x, i) => x === "gagal" ? `${syarat[i].nama}: ${awamkan(g.catatan[i] ?? "gagal")}` : null).filter(Boolean) as string[]; return gagal.length ? <p className="rs-ok"><b>Gagal pada:</b> {gagal.join(" • ")}</p> : null; })()}</section>; })}
    </details>

    {ki ? <KalibrasiRentang ki={ki} label={label} /> : <p className="rs-ok" data-testid="kartu-lama-kalibrasi">Kartu model yang terpasang belum memuat uji kalibrasi rentang untuk semua jenis layanan; rentang hanya ada untuk jenis layanan yang memakai model. Latih ulang model untuk memperbaruinya.</p>}

    <h3>Batas penggunaan (ringkas)</h3>
    <ul>
      <li>Hanya berlaku di dunia benchmark buatan ini; tidak boleh dikutip sebagai pemakaian, kunjungan, atau kebutuhan nyata di Kendal.</li>
      <li>Rentang 80% adalah sasaran. Pada jenis layanan dengan sedikit fasilitas, rentang sengaja dibuat lebar dan tidak boleh dibaca sebagai 80%; kartu fasilitas menandainya &ldquo;data kurang&rdquo;, atau &ldquo;tidak terkalibrasi&rdquo; bila cakupan terukur di luar {nf0.format(100 * jLo)}&ndash;{nf0.format(100 * jHi)}%.</li>
      <li>Model hanya dilatih pada moda perjalanan bawaan tiap jenis layanan. Masukan di luar rentang latih ditandai &ldquo;jangan dipercaya&rdquo;.</li>
    </ul>
    <details className="rsc-detail rsc-teknis" data-testid="temuan-teknis">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Detail teknis: temuan dan batas penggunaan lengkap dari artefak</summary>
      <h3>Temuan</h3>
      <ul>{kartu.temuan.map(t => <li key={t}>{idAngka(t)}</li>)}</ul>
      <h3>Batas penggunaan lengkap</h3>
      <ul>{kartu.batas_penggunaan.map(t => <li key={t}>{idAngka(t)}</li>)}</ul>
    </details>
    <IstilahRingkas id={["gbdt", "mae", "interval", "sintetis", "konformal", "silang", "kalibrasi", "benih", "ablasi", "promosi", "f8"]} judul="Istilah di halaman ini" />
  </div>;
}

const KATA_TOLERANSI = (v: boolean | null) => v === null ? "tidak diketahui" : v ? "ya" : "tidak";

/** Seberapa kuat bukti dari data buatan: apa yang dibuktikan, apa yang belum, dan apa yang perlu dari data pemakaian nyata sebelum model boleh dipercaya untuk Kendal. */
function BuktiBenchmark({ kj }: { kj: KejujuranBenchmark }) {
  const siap = Array.isArray(kj.yang_sudah_siap) ? kj.yang_sudah_siap : kj.yang_sudah_siap ? [kj.yang_sudah_siap] : [];
  return <section className="rsc-bukti" aria-labelledby="rsc-bukti-judul" data-testid="kejujuran-benchmark">
    <h3 id="rsc-bukti-judul">Seberapa kuat bukti dari data buatan</h3>
    <p className="rs-peringatan" role="note"><b>Bukti cara kerja, bukan bukti ketepatan di Kendal.</b> {awamkan(kj.ringkasan_awam)}</p>
    <div className="rsc-bukti-kolom">
      <div><h4>Yang sudah dibuktikan</h4><ul className="rsc-daftar" data-testid="bukti-diberikan">{kj.bukti_yang_diberikan.map(t => <li key={t}>{awamkan(t)}</li>)}</ul></div>
      <div><h4>Yang belum dibuktikan</h4><ul className="rsc-daftar" data-testid="bukti-tidak-diberikan">{kj.bukti_yang_tidak_diberikan.map(t => <li key={t}>{awamkan(t)}</li>)}</ul></div>
    </div>
    <h4>Cara memakainya untuk kebijakan</h4>
    <ul className="rsc-daftar" data-testid="bukti-kebijakan">{kj.penggunaan_untuk_kebijakan.map(t => <li key={t}>{awamkan(t)}</li>)}</ul>
    <h4>Yang diperlukan dari data nyata sebelum model boleh dipercaya untuk Kendal</h4>
    <ol className="rsc-daftar" data-testid="bukti-syarat-nyata">{kj.syarat_promosi_pada_data_nyata.map(t => <li key={t}>{awamkan(t)}</li>)}</ol>
    {siap.map(t => <p key={t} className="rs-ok"><b>Yang sudah siap.</b> {awamkan(t)}</p>)}
  </section>;
}

/** Seberapa tepat rentang 80%: cakupan terukur (dengan galat baku) per sumber dan per jenis layanan, serta arti statusnya. */
function KalibrasiRentang({ ki, label }: { ki: KalibrasiInterval; label: (f: string) => string }) {
  const [lo, hi] = ki.jendela_terkalibrasi;
  const r = ki.ringkasan_interval_tampil;
  const pct = (v: number | null | undefined) => v === null || v === undefined ? "–" : `${nf1.format(100 * v)}%`;
  const galat = (v: number | null | undefined) => v === null || v === undefined || v <= 0 ? "–" : nf1.format(100 * v);
  // jenis layanan yang rentang tampilnya tanpa angka cakupan (unit uji kurang dari ambang): dari ringkasan artefak bila ada, selain itu dihitung dari barisnya; kartu lama tak memuat bidangnya (hasil 0)
  const tanpaAngka = typeof r.cakupan_tak_terhitung === "number" ? r.cakupan_tak_terhitung : FAMILIES.filter(f => { const b = ki.per_keluarga[f]; return b ? rentangTampil(b).iv.cakupan_dapat_diklaim === false : false; }).length;
  const ambangUji = ki.ambang_n_min ?? FAMILIES.map(f => ki.per_keluarga[f] && rentangTampil(ki.per_keluarga[f]).iv.ambang_n_min).find((v): v is number => typeof v === "number");
  const sumber: [string, CakupanKeseluruhan][] = [["Model (yang dikirim)", ki.keseluruhan.model_terkirim], ["Hitungan aturan tetap (F8)", ki.keseluruhan.aturan_f8], ["Aturan ahli (pembanding)", ki.keseluruhan.aturan_ahli]];
  return <section className="rsc-kalibrasi" aria-labelledby="rsc-kalibrasi-judul" data-testid="kalibrasi-interval">
    <h3 id="rsc-kalibrasi-judul">Seberapa tepat rentang {nf0.format(100 * ki.cakupan_nominal)}%</h3>
    <p>Setiap perkiraan di kartu fasilitas disertai rentang yang diklaim memuat nilai sebenarnya pada {nf0.format(100 * ki.cakupan_nominal)}% kasus. Bagian ini mengukur klaim itu di dunia buatan, pada kecamatan yang tidak ikut melatih. Rentang disebut <b>terkalibrasi</b> hanya bila jenis layanan punya cukup fasilitas <b>dan</b> bagian kasus yang jatuh di dalamnya antara {nf0.format(100 * lo)}% dan {nf0.format(100 * hi)}%.</p>
    <p className="rs-ok" data-testid="ringkasan-rentang"><b>Ringkasan.</b> Dari {nf0.format(r.jumlah_keluarga)} jenis layanan: {nf0.format(r.terkalibrasi)} terkalibrasi, {nf0.format(r.tidak_terkalibrasi)} tidak terkalibrasi, {nf0.format(r.data_kurang)} data kurang (fasilitasnya sedikit; rentang sengaja lebar dan tanpa klaim {nf0.format(100 * ki.cakupan_nominal)}%){r.tanpa_data ? `, ${nf0.format(r.tanpa_data)} tanpa data uji` : ""}. Batas atas rentang adalah pemakaian tertinggi yang teramati di dunia buatan ({nf2.format(ki.batas_amati)}), bukan 1,10.{tanpaAngka > 0 && <> <b data-testid="ringkasan-tak-terhitung">{nf0.format(tanpaAngka)} jenis layanan tanpa angka cakupan</b>: fasilitas ujinya terlalu sedikit{ambangUji !== undefined ? ` (kurang dari ${nf0.format(ambangUji)})` : ""}, jadi cakupannya sengaja tidak dihitung. &ldquo;Tak terhitung&rdquo; bukan nol dan bukan 100%.</>}</p>
    <div className="rs-gulir-x" tabIndex={0} role="region" aria-label="Tabel cakupan rentang per sumber (dapat digulir ke samping)"><table data-testid="tabel-cakupan-sumber">
      <caption>Bagian kasus uji yang jatuh di dalam rentang, seluruh jenis layanan. Galat baku menunjukkan ketidakpastian pengukuran itu sendiri (dalam poin persentase).</caption>
      <thead><tr><th scope="col">Sumber rentang</th><th scope="col">Kasus uji</th><th scope="col">Cakupan</th><th scope="col">Galat baku (poin)</th><th scope="col">Sesuai sasaran dalam toleransi?</th></tr></thead>
      <tbody>{sumber.map(([n, c]) => <tr key={n}><th scope="row">{n}</th><td>{nf0.format(c.n)}</td><td>{pct(c.cakupan)}</td><td>{galat(c.galat_baku)}</td><td>{KATA_TOLERANSI(c.memenuhi_nominal_dalam_toleransi)}</td></tr>)}</tbody>
    </table></div>
    <div className="rs-gulir-x" tabIndex={0} role="region" aria-label="Tabel status rentang per jenis layanan (dapat digulir ke samping)"><table data-testid="tabel-rentang-keluarga">
      <caption>Rentang yang tampil di kartu fasilitas untuk tiap jenis layanan. Pada baris &ldquo;data kurang&rdquo; rentang sengaja dibuat lebar sehingga cakupannya tinggi; angka itu bukan bukti ketepatan. Tanda ± memberi galat baku pengukuran; &ldquo;selang 95%&rdquo; dipakai untuk jenis layanan dengan sedikit fasilitas; &ldquo;tak terhitung&rdquo; berarti fasilitas ujinya terlalu sedikit untuk menyebut angka cakupan.</caption>
      <thead><tr><th scope="col">Jenis layanan</th><th scope="col">Fasilitas</th><th scope="col">Rentang dari</th><th scope="col">Status</th><th scope="col">Cakupan terukur</th></tr></thead>
      <tbody>{FAMILIES.map(f => { const b = ki.per_keluarga[f]; if (!b) return null; const { sumber: asal, iv } = rentangTampil(b); const st = iv.status as StatusRentang; const rc = ringkasCakupan(iv);
        return <tr key={f} data-keluarga={f} data-status={st}>
          <th scope="row">{label(f)}</th><td>{nf0.format(b.n_fasilitas)}</td><td>{asal === "model" ? "model" : "hitungan aturan tetap"}</td>
          <td className={`rsc-rentang-${st}`}>{KATA_STATUS_RENTANG[st] ?? st}</td>
          <td data-cakupan={rc.jenis} data-dapat-dikutip={rc.dapatDikutip ? "ya" : "tidak"}>{rc.teks}{rc.jenis === "tak_terhitung" && iv.alasan_tak_terhitung ? <small className="rsc-cakupan-alasan" data-testid="alasan-tak-terhitung">{awamkan(iv.alasan_tak_terhitung)}</small> : null}</td></tr>; })}</tbody>
    </table></div>
    <details className="rsc-detail rsc-teknis" data-testid="kalibrasi-teknis">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Detail teknis kalibrasi rentang</summary>
      <ul>
        <li>{awamkan(ki.skema)}</li>
        <li>{awamkan(ki.aturan_data_kurang)}</li>
        <li>{awamkan(ki.toleransi_sampling)}</li>
        {ki.aturan_klaim_cakupan && <li data-testid="aturan-klaim-cakupan">{awamkan(ki.aturan_klaim_cakupan)}</li>}
        {ki.penjepitan && <li>{awamkan(ki.penjepitan.catatan)} Bagian sampel di atas batas pakai: {nf1.format(100 * ki.penjepitan.bagian_sampel_di_atas_batas_pakai)}%.{ki.penjepitan.cakupan_bila_dijepit_1_1 ? ` Bila rentang dijepit di 1,10, cakupan turun menjadi ${Object.entries(ki.penjepitan.cakupan_bila_dijepit_1_1).map(([k, v]) => `${k === "model" ? "model" : k === "f8_teralokasi" ? "hitungan aturan tetap" : "aturan ahli"} ${nf1.format(100 * v)}%`).join(", ")}.` : ""}</li>}
      </ul>
    </details>
  </section>;
}
