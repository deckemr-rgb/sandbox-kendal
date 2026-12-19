"use client";

import { useId, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, CircleHelp, XCircle } from "lucide-react";
import type { Manfaat } from "./mesin/simulasi.ts";
import { LANGKAH_KEPUTUSAN, REKOMENDASI_LABEL, aturanMesinAwam, bagianLensa, barisBiayaImpas, blokKartu, kalimatSebabPratinjau, keputusanLayanan, labelPratinjau, pisahVonisPoin, susunPoinKartu, tampilanPeluang, type KeputusanView, type MasukanLayanan, type RekomendasiView } from "./dampak-view.ts";
import type { KesimpulanAwam, PoinKesimpulan } from "./mesin/saran-dampak-tipe.ts";
import { STATUS_LABEL, idAngka, nf0, nf1, nf2 } from "./format.ts";
import { ArtiIstilah, Istilah, KalimatIstilah } from "./panel-panduan.tsx";
import { DaftarPoin, PoinBerhitung } from "./panel-poin.tsx";
import "./panel-tambahan.css";

const IKON: Record<RekomendasiView, typeof CheckCircle2> = { layak: CheckCircle2, layak_bersyarat: AlertTriangle, belum_layak: XCircle, data_kurang: CircleHelp };

/** Tampilan awam kartu (tata letak butir-butir): kesimpulan dari mesin (kesimpulanAwam) berbentuk poin yang bila diketuk memperlihatkan perhitungannya, saran agar layak dan dampak bagi daerah (komponen terpisah, dipasang pemanggil), lalu "Rincian teknis" yang dilipat. */
export interface TampilanAwamKartu {
  kesimpulan: KesimpulanAwam;
  /** panel dampak bagi daerah */ dampak?: ReactNode;
  /** panel dampak ekonomi makro dengan dan tanpa proyek (tampil sesudah saran, sebelum angka dampak bagi daerah) */ makro?: ReactNode;
  /** panel saran agar layak */ saran?: ReactNode;
  /** isi tambahan di dalam "Rincian teknis": titik sempit dan catatan perhitungan */ rincianTambahan?: ReactNode;
}

/**
 * Kartu ringkas di bagian atas hasil proyek. Dengan `awam` (tata letak untuk perencana non-teknis), dari atas ke bawah: judul proyek (netral, tanpa vonis besar), satu baris petunjuk, butir-butir "Yang didapat bila terwujud",
 * butir-butir "Penilaian kelayakan" (vonis hanya salah satu butir, kata vonisnya ditebalkan; tiap butir satu kalimat berangka dan bila diketuk membuka perhitungannya), saran agar layak, dampak bagi daerah,
 * "Yang perlu diperhatikan" (lipatan), lalu SATU lipatan "Rincian teknis" (tertutup bawaan) berisi semua angka dan istilah teknis lama. Tanpa poin dari mesin: butir vonis cadangan dan blok bahasa sehari-hari seperti semula.
 * Tanpa `awam` (pratinjau katalog, halaman uji): tampilan teknis lama. Di tampilan lama, tiga alasan dan titik sempit ada dalam satu rincian yang dapat dibuka (tetap terbaca pembaca layar);
 * risiko utama, pembanding 10 tahun, dan data yang perlu dilengkapi ada dalam rincian bersarang yang tertutup bawaan. `ringkas` menutup rincian luar (pratinjau katalog), selain itu terbuka.
 * Judul bertanda unik per kartu (useId), bukan id tetap.
 */
export function KartuKeputusan({ k, judul = "Ringkasan keputusan", ringkas = false, awam }: { k: KeputusanView; judul?: string; ringkas?: boolean; awam?: TampilanAwamKartu }) {
  const Ikon = IKON[k.rekomendasi];
  const r = k.rasio;
  const idH = `${useId()}-judul`;
  const alasan = k.alasan.slice(0, 3);
  const bandingH10 = k.rasioH10 && k.horizonTahun !== undefined && k.horizonTahun !== 10 ? k.rasioH10 : null;
  // alasan dan titik sempit tampil terbuka; risiko, pembanding, dan data yang perlu dilengkapi dilipat lagi agar hasil dampak tidak terdorong jauh ke bawah
  const nLain = k.risikoUtama.length + k.syaratData.length + (bandingH10 ? 1 : 0);
  const jumlahRincian = alasan.length + k.risikoUtama.length + k.syaratData.length;
  // horizon = jeda sampai proyek pertama beroperasi + umur ekonomis dasar (aturan mesin); jeda hanya disebut bila bisa diturunkan dari keduanya
  const jeda = k.dariUmurEkonomis && k.horizonTahun && k.umurEkonomis ? Math.max(0, Math.round(k.horizonTahun - k.umurEkonomis.dasar)) : 0;
  const aturan = aturanMesinAwam();
  // dua cara menilai manfaat, selisih hitungan peluang, label pratinjau, dan biaya impas: semuanya dari mesin, lewat penyaring istilah yang sama (idAngka)
  const lensa = bagianLensa(k.lensa);
  const pel = k.peluang !== undefined || k.peluangTeks ? tampilanPeluang(k) : null;
  const pratinjau = labelPratinjau(k);
  const impas = barisBiayaImpas(k.biayaImpas);
  const belumPasti = Boolean(lensa?.bertentangan);
  const penandaBelumPasti = belumPasti && <span className="rsc-chip rsc-chip-belum-pasti" data-testid="penanda-belum-pasti" title="Dua cara menghitung manfaat memberi kesimpulan yang bertentangan">belum pasti</span>;
  const labelPratinjauJsx = pratinjau && <p className="rs-peringatan rsc-kep-pratinjau" role="note" data-testid="label-pratinjau"><b>{pratinjau.split(": ")[0]}</b>{pratinjau.includes(": ") ? `: ${pratinjau.split(": ").slice(1).join(": ")}` : ""}</p>;
  const barisRasio = r && <KalimatIstilah className="rs-ok" data-testid="rasio-mb"><Istilah id="rasio_mb">Perbandingan manfaat dan biaya</Istilah>: <b>{nf2.format(r.p50)}</b> (<Istilah id="rentang_wajar">kisaran wajar, mencakup 8 dari 10 kemungkinan</Istilah>: {nf2.format(r.p10)} sampai {nf2.format(r.p90)}). Di atas 1: manfaat melebihi biaya.{k.horizonTahun ? <span data-testid="horizon-keputusan"> Dinilai selama {nf0.format(k.horizonTahun)} tahun{k.dariUmurEkonomis ? <> ({jeda > 0 ? `${nf0.format(jeda)} tahun sampai beroperasi ditambah ` : ""}<Istilah id="umur_ekonomis">masa pakai aset</Istilah> {k.umurEkonomis ? `${nf0.format(k.umurEkonomis.dasar)} tahun, ${STATUS_LABEL[k.umurEkonomis.status]}` : "dari templat"})</> : null}.</span> : null}</KalimatIstilah>;
  const barisPeluang = pel && <KalimatIstilah className="rs-ok" data-testid="peluang-keputusan"><Istilah id="peluang_mb">Kemungkinan manfaat menutup biaya</Istilah>: {pel.tanpaSimulasi ? <b data-testid="peluang-angka">belum dapat dihitung (tanpa simulasi)</b> : <>
    <b data-testid="peluang-angka">{pel.persen}</b>{pel.keterangan ? <> <span data-testid="galat-peluang"><Istilah id="galat_peluang">{pel.keterangan}</Istilah></span></> : null} dari {pel.simulasi ?? "simulasi"}</>}.{k.keyakinanData ? <> <Istilah id="keyakinan_data">Kepercayaan pada data</Istilah>: <b data-testid="keyakinan-data">{k.keyakinanData}</b>.</> : null}</KalimatIstilah>;
  const barisImpas = impas && <KalimatIstilah className="rs-ok rsc-kep-impas" data-testid="biaya-impas" data-keadaan={impas.keadaan}><Istilah id="biaya_impas">{impas.label}</Istilah>{impas.labelDalamKalimat ? " " : ": "}{impas.teks}{impas.bersyarat ? <span className="rsc-impas-bersyarat" data-testid="biaya-impas-bersyarat">{impas.bersyarat}</span> : null}</KalimatIstilah>;
  const bagianLensaJsx = lensa && <section className="rsc-lensa" data-testid="cara-menilai-lain" data-sepakat={lensa.sepakat ? "ya" : "tidak"} data-bertentangan={lensa.bertentangan ? "ya" : "tidak"} aria-label="Cara menilai lain">
    <h4>Cara menilai lain{lensa.bertentangan && <> <span className="rsc-chip rsc-chip-belum-pasti" data-testid="belum-pasti">belum pasti</span></>}</h4>
    <ul className="rsc-lensa-daftar" data-testid="lensa-daftar">
      {lensa.baris.map(b => <li key={b.peran} data-peran={b.peran} data-rekomendasi={b.rekomendasi}>
        <span className="rsc-lensa-peran">{b.peran === "utama" ? "Cara utama (menentukan kartu ini)" : "Cara kedua (pembanding, tidak dijumlahkan)"}</span>
        <span className="rsc-lensa-isi">{b.label}: <b>{REKOMENDASI_LABEL[b.rekomendasi]}</b></span>
      </li>)}
    </ul>
    <p className="rs-ok rsc-lensa-kalimat" data-testid="lensa-kalimat">{lensa.kalimat}</p>
    {lensa.rincian.length > 0
      ? <details className="rsc-detail rsc-lensa-rincian" data-testid="lensa-rincian"><summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Rincian cara menilai ({lensa.rincian.length})</summary>
        <ul className="rsc-daftar" data-testid="lensa-rincian-daftar">{lensa.rincian.map((t, i) => <li key={i}>{t}</li>)}</ul>
      </details>
      : lensa.alasanUtama ? <details className="rsc-detail" data-testid="lensa-alasan-utama"><summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Mengapa cara utama yang dipakai</summary><p className="rs-ok">{lensa.alasanUtama}</p></details> : null}
  </section>;
  const barisSempit = k.peringatanTitikSempit && <p className="rs-peringatan" role="note" data-testid="peringatan-titik-sempit">{idAngka(k.peringatanTitikSempit)}</p>;
  const bagianRincian = jumlahRincian > 0 && <details className="rsc-detail" data-testid="rincian-keputusan" open={!ringkas}>
    <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Alasan utama dan rincian ({jumlahRincian})</summary>
    {alasan.length > 0 && <div><h4>{alasan.length === 3 ? "Tiga alasan utama" : "Alasan utama"}</h4><ol className="rsc-kep-alasan" data-testid="alasan-keputusan">{alasan.map(a => <li key={a}>{idAngka(a)}</li>)}</ol></div>}
    {(k.titikSempitSebelum || k.titikSempitSetelah) && <KalimatIstilah className="rs-ok" data-testid="titik-sempit-keputusan"><Istilah id="titik_sempit">Penghambat</Istilah> (tahap yang paling membatasi hasil): <b>{k.titikSempitSebelum ?? "?"}</b> sebelum proyek{k.titikSempitSetelah ? <>, <b>{k.titikSempitSetelah}</b> setelah proyek</> : ""}.{k.pangsaKapasitasTerpakai !== undefined && k.pangsaKapasitasTerpakai !== null && <span data-testid="pangsa-kapasitas"> Dari kapasitas yang ditambahkan proyek, <b>{nf0.format(Math.round(100 * k.pangsaKapasitasTerpakai))}%</b> benar-benar menaikkan layanan sistem{k.pangsaKapasitasTerpakai < 0.995 ? "; sisanya menganggur karena tahap berikutnya membatasi" : ""}.</span>}</KalimatIstilah>}
    {nLain > 0 && <details className="rsc-detail rsc-rincian-lain" data-testid="rincian-lain-keputusan">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Risiko, pembanding 10 tahun, dan data yang perlu dilengkapi ({nLain})</summary>
      {bandingH10 && <p className="rs-ok" data-testid="rasio-h10">Pembanding cara lama (hanya 10 tahun pertama, memotong manfaat jauh sebelum aset habis dipakai): rasio tengah <b>{nf2.format(bandingH10.p50)}</b> ({nf2.format(bandingH10.p10)} sampai {nf2.format(bandingH10.p90)}). Tidak dipakai untuk keputusan.</p>}
      {k.risikoUtama.length > 0 && <div><h4>Risiko utama</h4><ul className="rsc-daftar" data-testid="risiko-keputusan">{k.risikoUtama.map(x => <li key={x}>{idAngka(x)}</li>)}</ul></div>}
      {k.syaratData.length > 0 && <div><h4>Data yang perlu dilengkapi</h4><ul className="rsc-daftar" data-testid="syarat-data-keputusan">{k.syaratData.map(x => <li key={x}>{idAngka(x)}</li>)}</ul></div>}
    </details>}
  </details>;
  const catatanJujur = <p className="rsc-kep-jujur" data-testid="catatan-jujur">{k.catatanJujur}</p>;
  const bagianAturan = <details className="rsc-detail" data-testid="aturan-keputusan"><summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Aturan keputusan dan arti istilah</summary>
    {k.sumber === "mesin" && <div data-testid="aturan-awam"><h4>Aturan dalam kalimat sehari-hari (versi {aturan.versi})</h4><ul className="rsc-daftar">{aturan.butir.map(b => <li key={b}>{b}</li>)}</ul></div>}
    {k.aturan && <><h4>{k.sumber === "mesin" ? "Teks aturan lengkap dari mesin" : "Aturan yang dipakai"}</h4><p className="rs-ok" data-testid="aturan-teks">{idAngka(k.aturan)}</p></>}
    <ArtiIstilah id={["rasio_mb", "rentang_wajar", "peluang_mb", "galat_peluang", "keyakinan_data", "umur_ekonomis", "titik_sempit", "biaya_impas", "cara_menilai"]} judul="Arti istilah di kartu ini" datar />
  </details>;

  if (awam) {
    const ka = awam.kesimpulan;
    // urutan menurut kebutuhan perencana: butir yang didapat dan penilaian, LANGSUNG saran agar layak, baru dampak bagi daerah (tabel panjang), lalu "Yang perlu diperhatikan"
    const poinKartu = susunPoinKartu(ka);
    const { awal: blokAwal, akhir: blokAkhir } = blokKartu(ka, poinKartu.cadangan);
    const adaPoinDapatDibuka = poinKartu.didapat.some(p => p.hitung.length > 0) || poinKartu.penilaian.some(p => p.hitung.length > 0);
    // satu butir = satu kalimat berangka; hanya butir vonis yang memuat kata vonis (ditebalkan, penanda `rekomendasi`) dan chip "belum pasti"; ikon vonis digambar oleh komponen butir
    const tampilPoin = (p: PoinKesimpulan) => {
      let ringkasPoin: ReactNode = p.ringkas;
      if (p.id === poinKartu.idVonis) {
        const { tebal, sisa } = pisahVonisPoin(p.ringkas, ka.judulVonis);
        ringkasPoin = <><b data-testid="rekomendasi">{tebal}</b>{sisa}{penandaBelumPasti ? <> {penandaBelumPasti}</> : null}</>;
      }
      return <PoinBerhitung key={p.id} id={p.id} ringkas={ringkasPoin} tanda={p.tanda} hitung={p.hitung} status={p.status} />;
    };
    const tampilBlok = (b: KesimpulanAwam["blok"][number], i: number) => <div key={`${i}-${b.judul}`} className="rsc-awam-blok" data-testid="blok-awam">
      <h4>{b.judul}</h4>
      {b.isi.length === 1 ? <p>{b.isi[0]}</p> : <ul className="rsc-awam-daftar">{b.isi.map((t, j) => <li key={j}>{t}</li>)}</ul>}
    </div>;
    // "Yang perlu diperhatikan": lipatan tertutup berjumlah butir (kartu tetap pendek di kolom sempit; isinya tetap terbaca pembaca layar)
    const tampilBlokLipat = (b: KesimpulanAwam["blok"][number], i: number) => <details key={`${i}-${b.judul}`} className="rsc-detail rsc-awam-perhatian" data-testid="blok-perhatian">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> {b.judul} ({b.isi.length})</summary>
      <ul className="rsc-awam-daftar">{b.isi.map((t, j) => <li key={j}>{t}</li>)}</ul>
    </details>;
    return <section className="rsc-keputusan rsc-awam" data-testid="ringkasan-keputusan" data-tampilan="awam" data-rekomendasi={k.rekomendasi} data-sumber={k.sumber} data-pratinjau={pratinjau ? "ya" : "tidak"} data-belum-pasti={belumPasti ? "ya" : "tidak"} aria-labelledby={idH}>
      <h3 id={idH}>{judul}</h3>
      {adaPoinDapatDibuka && <p className="rsc-awam-petunjuk" data-testid="petunjuk-poin">Ketuk satu poin untuk melihat cara menghitungnya.</p>}
      {labelPratinjauJsx}
      {poinKartu.didapat.length > 0 && <div className="rsc-awam-kelompok">
        <h4>Yang didapat bila terwujud</h4>
        <DaftarPoin label="Yang didapat bila terwujud" testid="poin-didapat">{poinKartu.didapat.map(tampilPoin)}</DaftarPoin>
      </div>}
      <div className="rsc-awam-kelompok">
        <h4>Penilaian kelayakan</h4>
        <DaftarPoin label="Penilaian kelayakan" testid="poin-penilaian">{poinKartu.penilaian.map(tampilPoin)}</DaftarPoin>
      </div>
      {blokAwal.map(tampilBlok)}
      {awam.saran}
      {awam.makro}
      {awam.dampak}
      {blokAkhir.map(tampilBlokLipat)}
      <details className="rsc-detail rsc-rincian-teknis" data-testid="rincian-teknis">
        <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Rincian teknis: angka dan cara menghitungnya</summary>
        <p className="rsc-kep-judul">{idAngka(k.judul)}</p>
        {ka.rincianTeknis.length > 0 && <dl className="rsc-rincian-dl" data-testid="rincian-teknis-daftar">{ka.rincianTeknis.map((x, i) => <div key={`${i}-${x.label}`}><dt>{x.label}</dt><dd>{x.teks}</dd></div>)}</dl>}
        {barisRasio}
        {barisPeluang}
        {barisImpas}
        {bagianLensaJsx}
        {barisSempit}
        {bagianRincian}
        {awam.rincianTambahan}
        {bagianAturan}
      </details>
      {catatanJujur}
    </section>;
  }

  return <section className="rsc-keputusan" data-testid="ringkasan-keputusan" data-rekomendasi={k.rekomendasi} data-sumber={k.sumber} data-pratinjau={pratinjau ? "ya" : "tidak"} data-belum-pasti={belumPasti ? "ya" : "tidak"} aria-labelledby={idH}>
    <h3 id={idH}>{judul}</h3>
    <p className="rsc-kep-rek"><Ikon size={18} aria-hidden="true" /><b data-testid="rekomendasi">{REKOMENDASI_LABEL[k.rekomendasi]}</b>{penandaBelumPasti}</p>
    <p className="rsc-kep-judul">{idAngka(k.judul)}</p>
    {labelPratinjauJsx}
    {barisRasio}
    {barisPeluang}
    {barisImpas}
    {bagianLensaJsx}
    {barisSempit}
    {bagianRincian}
    {catatanJujur}
    {bagianAturan}
  </section>;
}

/**
 * Pratinjau di formulir "Rancang proyek" (sebelum proyek dipasang): vonis dan SATU kalimat sebab, tanpa angka teknis, dampak, atau saran.
 * Dihitung cepat dari sedikit kali hitung, jadi selalu berlabel pratinjau; angka akhir keluar setelah proyek dipasang.
 */
export function PratinjauKeputusan({ k, judul = "Perkiraan cepat" }: { k: KeputusanView; judul?: string }) {
  const Ikon = IKON[k.rekomendasi];
  const idH = `${useId()}-judul`;
  const sebab = kalimatSebabPratinjau(k);
  return <section className="rsc-keputusan rsc-pratinjau-awam" data-testid="ringkasan-keputusan" data-tampilan="pratinjau" data-rekomendasi={k.rekomendasi} data-sumber={k.sumber} data-pratinjau="ya" aria-labelledby={idH}>
    <h3 id={idH}>{judul}</h3>
    <p className="rsc-kep-rek"><Ikon size={20} aria-hidden="true" /><b data-testid="rekomendasi">{REKOMENDASI_LABEL[k.rekomendasi]}</b></p>
    {sebab && <p className="rsc-kep-judul" data-testid="sebab-pratinjau">{sebab}</p>}
    <p className="rs-peringatan rsc-kep-pratinjau" role="note" data-testid="label-pratinjau"><b>Pratinjau cepat, bukan dasar keputusan.</b> Dihitung cepat dari {k.sampel ? nf0.format(k.sampel) : "sedikit"} kali hitung; angka akhir keluar setelah proyek dipasang.</p>
  </section>;
}

/** Setelah ada proyek: apa yang harus diputuskan, dalam tiga langkah (rincian yang dapat dibuka, supaya hasil proyek tidak terdorong ke bawah). */
export function ApaYangDiputuskan() {
  const idH = `${useId()}-judul`;
  return <section className="rsc-keputusan rsc-kep-awal" data-testid="apa-diputuskan" aria-labelledby={idH}>
    <details className="rsc-detail">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> <span id={idH}>Apa yang harus diputuskan</span></summary>
      <p className="rs-ok">Di mana dan seberapa besar proyek akan dipasang, agar warga yang paling tertinggal lebih terlayani dalam anggaran yang ada.</p>
      <ol className="rsc-kep-alasan">{LANGKAH_KEPUTUSAN.map(l => <li key={l}>{l}</li>)}</ol>
    </details>
  </section>;
}

/** Ringkasan keputusan proyek layanan publik dari `Manfaat` mesin; aturan eksplisit (lihat ATURAN_LAYANAN). */
export function masukanDariManfaat(m: Manfaat, ekstra: Pick<MasukanLayanan, "biayaMiliar" | "anggaranOk"> & Partial<MasukanLayanan>): MasukanLayanan {
  return { dTerlayani: m.dTerlayani, dGapPp: m.dGapPp, dMenit: m.dMenit, dTerlayaniTertinggal: m.dTerlayaniTertinggal, penurunanGini: m.penurunanGini, utilisasiBersih: m.utilisasiBersih, ...ekstra };
}
export function KeputusanLayanan({ manfaat, ...ekstra }: { manfaat: Manfaat } & Pick<MasukanLayanan, "biayaMiliar" | "anggaranOk"> & Partial<MasukanLayanan>) {
  return <KartuKeputusan k={keputusanLayanan(masukanDariManfaat(manfaat, ekstra))} />;
}

/** Baris metrik peka-lokasi untuk pratinjau (warga di desa tertinggal, penurunan Gini, pemakaian kapasitas tambahan); kosong bila mesin belum mengisinya. */
export function metrikLokasi(m: Manfaat): { k: string; v: string }[] {
  const baris: { k: string; v: string }[] = [];
  if (m.dTerlayaniTertinggal !== undefined) baris.push({ k: "Warga tambahan di desa tertinggal", v: `${Math.round(m.dTerlayaniTertinggal).toLocaleString("id-ID")} warga` });
  if (m.penurunanGini !== undefined) baris.push({ k: "Pemerataan antardesa (Gini)", v: Math.abs(m.penurunanGini) < 0.05 ? "tidak berubah" : `${m.penurunanGini > 0 ? "lebih merata" : "kurang merata"} ${nf1.format(Math.abs(m.penurunanGini))} poin` });
  if (m.utilisasiBersih !== undefined && m.utilisasiBersih !== null) baris.push({ k: "Kapasitas tambahan yang terpakai", v: `${Math.round(m.utilisasiBersih * 100)} %` });
  return baris;
}
