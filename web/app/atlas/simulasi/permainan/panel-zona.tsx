"use client";

import { ChevronDown, MapPin, Plus } from "lucide-react";
import type { Cause, Facility, Family, Mode, Zone, ZoneFamilyResult } from "./mesin/jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "./mesin/parameter.ts";
import { faktorPenduduk, lajuPendudukTahun } from "./mesin/dinamika.ts";
import { CAUSE_LABEL, STATUS_LABEL, gapColor, gapTeks, idAngka, mnt, nf0, nf1, nf2, nfn, selisihTeks } from "./format.ts";
import { TautPanduan } from "./panel-panduan.tsx";
import type { Terdekat } from "./bantu.ts";

interface Props {
  zona: Zone; family: Family; mode: Mode; tahun: number;
  skenario?: ZoneFamilyResult; dasar?: ZoneFamilyResult;
  tetangga: Terdekat[];
  onPasang: () => void;
  onFasilitas: (id: string) => void;
  /** Loncat ke desa dengan kesenjangan terbesar untuk keluarga terpilih. */
  onDesaTerburuk?: () => void;
}

/** Arti penyebab dalam bahasa awam, memakai dekomposisi aliran (karena kesediaan menempuh jarak vs karena kapasitas) bila mesin menyediakannya. */
export function artiPenyebab(c: Cause): string {
  const d = c.dekomposisi;
  const pct = (v: number) => `${nf0.format(Math.round(v * 100))}%`;
  switch (c.kode) {
    case "jauh": return d && d.lapisanBersedia === 0
      ? "Artinya: tidak ada warga desa ini yang bersedia menempuh jarak ke fasilitas terdekat. Fasilitas yang lebih dekat atau jalan yang lebih baik akan membantu; menambah kapasitas tidak."
      : d ? `Artinya: fasilitas ada, tetapi hanya ${pct(d.bersedia)} warga sasaran yang bersedia menempuh jarak itu; kapasitas bukan penghambatnya. Fasilitas yang lebih dekat atau jalan yang lebih baik akan membantu; menambah kapasitas tidak.`
      : "Artinya: sebagian warga tidak bersedia menempuh jarak sejauh itu, sehingga sebagian kebutuhan tak terlayani.";
    case "jauh_dan_penuh": return `Artinya: dua hambatan sekaligus. Jarak yang terbesar (hanya ${d ? pct(d.bersedia) : "sebagian"} warga bersedia menempuhnya), dan dari yang bersedia pun sebagian tak tertampung karena kapasitas penuh.`;
    case "dekat_penuh": return "Artinya: fasilitas terdekat terjangkau, tetapi kapasitas di sekitarnya cukup untuk desa ini sendirian dan terpakai oleh desa-desa lain.";
    case "jadwal": return "Artinya: jam buka fasilitas terdekat tidak cukup bertepatan dengan jam warga membutuhkannya.";
    case "kapasitas_kurang": return "Artinya: warga bersedia menempuh jarak itu, tetapi kapasitas seluruh fasilitas di sekitar memang kurang walau desa ini memakainya sendirian.";
    case "tutup_sementara": return "Artinya: fasilitas dalam jangkauan sedang ditutup selama pembangunan.";
    case "tidak_ada_fasilitas": return "Artinya: belum ada fasilitas jenis layanan ini di Kendal.";
    default: return "";
  }
}

/** Dekomposisi warga sasaran satu desa: terlayani, tak bersedia menempuh jarak, tak tertampung kapasitas, fasilitas tutup. Bilangan bulat berjumlah tepat. */
export function bagiWarga(d: NonNullable<Cause["dekomposisi"]>) {
  const D = Math.round(d.permintaan), t = Math.min(D, Math.round(d.terlayani));
  const kes = Math.min(D - t, Math.round(d.hilangKesediaan)), fas = Math.min(D - t - kes, Math.round(d.hilangFasilitas));
  return { permintaan: D, terlayani: t, kesediaan: kes, fasilitas: fas, kapasitas: D - t - kes - fas };
}

function Dekomposisi({ d }: { d: NonNullable<Cause["dekomposisi"]> }) {
  const w = bagiWarga(d);
  const bagian = [
    { k: "Terlayani", v: w.terlayani, c: "rsc-dk-ok" }, { k: "Tak bersedia menempuh jarak", v: w.kesediaan, c: "rsc-dk-jarak" },
    { k: "Tak tertampung kapasitas", v: w.kapasitas, c: "rsc-dk-kap" }, ...(w.fasilitas > 0 ? [{ k: "Fasilitas tutup", v: w.fasilitas, c: "rsc-dk-tutup" }] : []),
  ];
  return <div className="rsc-dekomposisi" data-testid="dekomposisi">
    <p className="rs-ok rsc-dk-judul">Dari {nf0.format(w.permintaan)} warga sasaran desa ini:</p>
    <div className="rsc-dk-bar" aria-hidden="true">{bagian.filter(x => x.v > 0).map(x => <i key={x.k} className={x.c} style={{ flexGrow: x.v }} />)}</div>
    <ul className="rsc-dk-daftar">{bagian.map(x => <li key={x.k} className={x.c}><i aria-hidden="true" /><span>{x.k}</span><b>{nf0.format(x.v)}</b></li>)}</ul>
  </div>;
}

/** Rantai sebab-akibat satu desa: permintaan → fasilitas dalam jangkauan → akses → cakupan → kesenjangan → penyebab. */
export function PanelZona({ zona, family, mode, tahun, skenario, dasar, tetangga, onPasang, onFasilitas, onDesaTerburuk }: Props) {
  const p = FAMILY_PARAMS[family];
  const r = skenario;
  const lewatBatas = r?.tMinMenit != null && r.tMinMenit > p.kernel.t0Min;
  const langkah: { k: string; v: string; awam: string; teknis: string }[] = r ? [
    { k: "Kebutuhan warga sasaran", v: `${nf0.format(r.permintaan)} warga sasaran`,
      awam: `Penduduk desa yang menjadi sasaran layanan ${p.label.toLowerCase()} pada ${tahun}; ikut tumbuh bersama penduduk.`,
      teknis: `D = penduduk ${nf0.format(zona.penduduk)} × faktor pertumbuhan sampai ${tahun} (${nf2.format(faktorPenduduk(ASSUMPTIONS, zona.kecamatanId, tahun))}; laju kecamatan ${zona.kecamatan} ${nf2.format(100 * lajuPendudukTahun(ASSUMPTIONS, zona.kecamatanId, tahun))}%/th pada ${tahun}, ${ASSUMPTIONS.pertumbuhanKecamatan?.[zona.kecamatanId] === undefined && ASSUMPTIONS.jalurPenduduk?.laju[zona.kecamatanId] !== undefined ? "diestimasi dari statistik BPS" : "asumsi"}) × bagian sasaran ${nfn.format(p.bagianSasaran)} (asumsi)` },
    { k: "Fasilitas terdekat", v: r.tMinMenit === null ? "tidak ada" : mnt(r.tMinMenit),
      awam: r.tMinMenit === null ? "Tidak ada fasilitas yang beroperasi dalam jangkauan data." : lewatBatas ? `Melewati batas ${nf0.format(p.kernel.t0Min)} menit: warga desa ini dianggap tidak bersedia menempuhnya.` : `Waktu tempuh dengan ${mode} ke fasilitas yang beroperasi terdekat; makin jauh, makin sedikit warga yang bersedia menempuhnya (batas ${nf0.format(p.kernel.t0Min)} menit).`,
      teknis: `Batas jangkauan t0 = ${nf0.format(p.kernel.t0Min)} menit; pola penurunan manfaat (kernel) ${p.kernel.tipe}; moda ${mode}${lewatBatas ? "; terdekat di luar batas: bobot 0" : ""}.` },
    { k: "Layanan tersedia per warga sasaran", v: r.aksesA === null ? "—" : `${nf2.format(r.aksesA)} ${p.satuan}`,
      awam: `Banyaknya ${p.satuan} yang kebagian tiap warga sasaran dari fasilitas di sekitarnya (target ${nfn.format(p.targetPerOrang)}). Dipakai untuk membaca penyebab, bukan untuk menghitung cakupan.`,
      teknis: "Akses dua langkah (2SFCA): tiap fasilitas membagi kapasitasnya ke warga di sekitarnya menurut jarak, lalu bagian itu dijumlahkan per desa (A_z)." },
    { k: "Cakupan", v: r.cakupan === null ? "—" : `${nf1.format(100 * r.cakupan)}%`,
      awam: r.terlayani === null ? "—" : `${nf0.format(r.terlayani)} dari ${nf0.format(r.permintaan)} warga sasaran tertampung fasilitas. Tiap fasilitas hanya menampung sebanyak kapasitasnya.`,
      teknis: `Aliran maksimum (jumlah warga terlayani) dari desa ke fasilitas menurut kesediaan menempuh jarak dan kapasitas; cakupan = terlayani / kebutuhan; target ${nfn.format(p.targetPerOrang)} ${p.satuan} per orang sasaran.` },
    { k: "Kesenjangan", v: r.gapPp === null ? "—" : `${nf1.format(r.gapPp)} poin persentase`,
      awam: "Bagian kebutuhan yang belum terlayani, dalam poin persentase: 100 dikurangi cakupan (dalam %). Contoh: cakupan 60% berarti kesenjangan 40 poin persentase.",
      teknis: "kesenjangan = 100 × (1 − cakupan), satuan poin persentase" },
  ] : [];
  const selisih = r?.gapPp != null && dasar?.gapPp != null ? dasar.gapPp - r.gapPp : null;
  return <div className="rs-zona" data-testid="panel-zona">
    <header>
      <h2>{zona.nama}</h2>
      <p>{zona.kecamatan} · {nf0.format(zona.penduduk)} jiwa <em className="rs-badge">{STATUS_LABEL[zona.statusPenduduk]}</em></p>
    </header>
    <button type="button" className="rs-primer" onClick={onPasang}><Plus size={16} aria-hidden="true" /> Pasang proyek di sini</button>
    {r ? <>
      <div className="rs-gap" style={{ borderColor: gapColor(r.gapPp) }}>
        <span>Kesenjangan {p.label.toLowerCase()} · {tahun}</span>
        <strong style={{ color: gapTeks(r.gapPp) }}>{r.gapPp === null ? "—" : <>{nf1.format(r.gapPp)} <span className="rsc-satuan-gap">poin persentase</span></>}</strong>
        {selisih !== null && Math.abs(selisih) >= 0.05 && <small>{selisihTeks(selisih, nf1, "poin persentase")} dibanding tanpa proyek</small>}
      </div>
      {/* bukan wilayah live: berganti setiap desa/tahun berganti; pengumuman perubahan hanya lewat pengumum tunggal di ruang-simulasi.tsx */}
      {r.penyebab && <div className="rs-sebab" data-testid="sebab-zona">
        <strong>{CAUSE_LABEL[r.penyebab.kode] ?? r.penyebab.kode}</strong>
        <span>{idAngka(r.penyebab.bukti)}</span>
        <small className="rsc-arti" data-testid="arti-penyebab">{artiPenyebab(r.penyebab)}</small>
        {r.penyebab.dekomposisi && <Dekomposisi d={r.penyebab.dekomposisi} />}
      </div>}
      {!r.penyebab && r.status === "computed" && <div className="rs-ok" data-testid="desa-terlayani">
        <p className="rs-ok">Kebutuhan sasaran desa ini sudah terlayani penuh pada {tahun}. Proyek di sini tidak menurunkan kesenjangan desa ini sendiri; manfaatnya hanya terasa bagi desa sekitar.</p>
        {onDesaTerburuk && <button type="button" className="rs-sekunder" onClick={onDesaTerburuk}>Lihat desa dengan kesenjangan terbesar</button>}
      </div>}
      <ol className="rs-rantai" aria-label="Rantai sebab-akibat">
        {langkah.map(s => <li key={s.k}><span>{s.k}</span><b>{s.v}</b><small>{s.awam}</small></li>)}
      </ol>
      <details className="rsc-detail rsc-teknis-zona" data-testid="teknis-zona">
        <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Detail teknis perhitungan</summary>
        <dl className="rsc-istilah-dl">{langkah.map(s => <div key={s.k}><dt>{s.k}</dt><dd>{s.teknis}</dd></div>)}</dl>
      </details>
    </> : <p className="rs-ok">Desa ini belum punya hasil untuk jenis layanan terpilih.</p>}
    <p className="rs-ok rsc-istilah-taut"><small>Arti akses, jangkauan, dan poin persentase ada di Panduan.</small><TautPanduan /></p>
    <h3>Fasilitas terdekat ({p.label.toLowerCase()})</h3>
    {tetangga.length ? <ul className="rs-dekat">
      {tetangga.map(t => <li key={t.fas.id}>
        <button type="button" onClick={() => onFasilitas(t.fas.id)}>
          <MapPin size={13} aria-hidden="true" /> <span>{t.fas.nama}</span>
          <b>{mnt(t.menit)}</b>
        </button>
        <small>kapasitas {nf0.format(t.fas.kapasitas)} {p.satuan} · {STATUS_LABEL[t.fas.statusKapasitas]}</small>
      </li>)}
    </ul> : <p className="rs-ok">Tidak ada fasilitas jenis layanan ini dalam jangkauan data untuk moda {mode}.</p>}
  </div>;
}

export type { Facility };
