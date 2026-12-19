"use client";

import { ChevronDown, X } from "lucide-react";
import type { Facility } from "./mesin/jenis.ts";
import { FAMILY_PARAMS } from "./mesin/parameter.ts";
import type { Prakiraan } from "./mesin/ml/prakiraan.ts";
import { STATUS_LABEL, idAngka, nf0, nf2 } from "./format.ts";
import { KATA_STATUS_RENTANG, awamkanLabelRentang, pesanRentang } from "./kartu-model-bantu.ts";
import { TautPanduan } from "./panel-panduan.tsx";

/** Kartu fasilitas: kapasitas (berstatus), tingkat pemakaian perkiraan model dan hitungan aturan tetap, dengan rentang, sumber, dan batasnya. */
export function KartuFasilitas({ fas, tahun, prakiraan, adaModel, onTutup }: { fas: Facility; tahun: number; prakiraan: Prakiraan | null; adaModel: boolean; onTutup: () => void }) {
  const p = FAMILY_PARAMS[fas.family];
  return <section className="rs-fas" aria-label={`Fasilitas ${fas.nama}`} data-testid="kartu-fasilitas">
    <header><h3>{p.label} · {fas.nama}</h3>
      <button type="button" className="rs-ikon" aria-label="Tutup kartu fasilitas" onClick={onTutup}><X size={14} aria-hidden="true" /></button></header>
    <p className="rs-ok">Kapasitas {nf0.format(fas.kapasitas)} {p.satuan} <em className="rs-badge">{STATUS_LABEL[fas.statusKapasitas]}</em></p>
    {!adaModel ? <p className="rs-ok">Model pemakaian belum dimuat; perkiraan tidak tersedia.</p> : !prakiraan ? <p className="rs-ok">Perkiraan tidak tersedia untuk fasilitas ini.</p> : <Prakiraan_ prakiraan={prakiraan} tahun={tahun} satuan={p.satuan} />}
  </section>;
}

type Pk = NonNullable<Parameters<typeof KartuFasilitas>[0]["prakiraan"]>;

/** Keluarga dipromosikan: dua angka berdampingan (model dan hitungan aturan tetap untuk Kendal). Keluarga lain: hanya hitungan aturan tetap. */
function Prakiraan_({ prakiraan, tahun, satuan }: { prakiraan: Pk; tahun: number; satuan: string }) {
  const model = prakiraan.asalAngka === "model";
  const f8Saja = prakiraan.asalAngka === "f8_teralokasi";
  const f8 = prakiraan.bebanCrowd === null ? null : Math.min(1, prakiraan.bebanCrowd);
  // satu pesan rentang yang koheren dan berlabel: terkalibrasi, tidak terkalibrasi, data kurang, tanpa data uji (atau tanpa rentang pada kartu model lama); tidak pernah dua pesan yang bertentangan
  const pesan = pesanRentang(prakiraan, model ? "model" : f8Saja ? "f8" : "aturan");
  const label = model ? "model belajar-mesin (data buatan)" : "hitungan aturan tetap";
  return <>
    <h4>Prakiraan pemakaian {tahun} <em className={`rs-badge ${model ? "model" : ""}`}>{label}</em></h4>
    <p className="rs-ok rsc-skala">Tingkat pemakaian 1,00 berarti kapasitas fasilitas terpakai penuh; di atas 1,00 berarti kebutuhan melebihi kapasitas.</p>
    {model ? <>
      <dl className="rsc-dua">
        <div className="rsc-model"><dt>Model belajar-mesin (data buatan)</dt><dd>{nf2.format(prakiraan.rasio)} <small>tingkat pemakaian</small></dd></div>
        <div className="rsc-f8"><dt>Hitungan aturan tetap untuk Kendal</dt><dd>{f8 === null ? "di luar jangkauan" : nf2.format(f8)} <small>tingkat pemakaian</small></dd></div>
      </dl>
      <p className="rs-ok rsc-pakai"><b>Untuk keputusan di Kendal pakai hitungan aturan tetap.</b> Angka model berasal dari dunia buatan dan hanya contoh cara kerja metode.</p>
    </> : <dl>
      <div><dt>Tingkat pemakaian</dt><dd>{nf2.format(prakiraan.rasio)} <small>{pesan.rentang ? `(rentang ${pesan.rentang}, ${KATA_STATUS_RENTANG[pesan.status]})` : "(hitungan pasti, tanpa rentang)"}</small></dd></div>
    </dl>}
    <p className={`rs-ok rsc-interval ${pesan.status === "terkalibrasi" ? "" : "rsc-interval-hati"}`} data-testid="pesan-interval" data-status={pesan.status} data-sumber={prakiraan.interval_sumber ?? "tanpa"}>
      {pesan.tebal ? <b>{pesan.tebal}</b> : null}{pesan.kalimat}{pesan.batas ? ` ${pesan.batas}` : ""}
    </p>
    <dl className="rsc-ukuran">
      <div><dt>Setara</dt><dd>{nf0.format(prakiraan.pemakaian)} {satuan}</dd></div>
      <div><dt>Kebutuhan tak tertampung</dt><dd>{nf0.format(prakiraan.takTerlayaniUnit)} {satuan}</dd></div>
    </dl>
    {prakiraan.luar_cakupan && <p className="rs-peringatan">Ciri fasilitas ini di luar yang pernah dilihat model: jangan dipercaya.</p>}
    <p className="rs-ok"><small>{model ? "Data buatan (dunia contoh), bukan perkiraan pemakaian nyata di Kendal" : "Bukan perkiraan pemakaian nyata di Kendal: hitungan dari kebutuhan warga dan kapasitas"} (kapasitas {nf0.format(prakiraan.kapasitas)}, asumsi). <TautPanduan /></small></p>
    <details className="rsc-detail rsc-teknis-kartu" data-testid="teknis-kartu">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Detail teknis</summary>
      <dl className="rsc-istilah-dl">
        <div><dt>{model ? "Beban teralokasi (F8)" : f8Saja ? "Tingkat pemakaian (F8)" : "Tingkat pemakaian (aturan 2SFCA benchmark)"}</dt><dd>{prakiraan.bebanCrowd === null ? "di luar jangkauan" : `${nf2.format(prakiraan.bebanCrowd)}× kapasitas`}{model ? ` (tingkat pemakaian = min(1; beban) = ${f8 === null ? "—" : nf2.format(f8)})` : ""}</dd></div>
        <div><dt>Sumber angka</dt><dd>{model ? "GBDT (pohon keputusan) dilatih pada dunia sintetis" + (prakiraan.kuantil_global ? "; lebar rentang memakai kuantil gabungan semua jenis layanan karena fasilitas keluarga ini sedikit" : "") : f8Saja ? "F8 teralokasi: kebutuhan yang dialokasikan ke fasilitas dibagi kapasitasnya" : "Aturan 2SFCA benchmark (fasilitas di luar jangkauan F8)"}.</dd></div>
        {prakiraan.interval_label && <div data-testid="rentang-teknis"><dt>Rentang</dt><dd>{awamkanLabelRentang(prakiraan.interval_label)}{prakiraan.kuantil_global ? " Lebar memakai sebaran gabungan semua jenis layanan karena fasilitas jenis ini sedikit." : ""}</dd></div>}
        <div><dt>Penjelasan mesin</dt><dd>{idAngka(prakiraan.alasan)}</dd></div>
      </dl>
    </details>
  </>;
}
