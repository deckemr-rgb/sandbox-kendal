"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { STATUS_LABEL, idAngka } from "./format.ts";
import { TANDA_TERTAHAN, alasanNol, angkaSatuan, kalimatJalur, kelompokTetap, nilaiAtauNull, nilaiBaca, nilaiSatuan, pisahJalur, ringkasJalur, selisihAngka, selisihSatuan, susunRantai, tahunBerubahPertama, type DenganTanpaView, type DeretTahunan, type RingkasJalur } from "./dampak-view.ts";
import { ArtiIstilah } from "./panel-panduan.tsx";
import "./panel-tambahan.css";

const W = 220, H = 96, PL = 6, PR = 6, PT = 10, PB = 16;

/** Angka yang mungkin tertahan: "—" bagi mata dan "belum tersedia" bagi pembaca layar; tidak pernah ditulis sebagai 0. */
function AngkaAtauTertahan({ v, satuan }: { v: number | null; satuan: string }) {
  return v === null ? <><span aria-hidden="true">{TANDA_TERTAHAN}</span><span className="rs-sr">belum tersedia</span></> : <>{angkaSatuan(v, satuan).angka}</>;
}

/**
 * Dua garis (dengan, tanpa) satu jalur: dua lapisan tanpa saling menimpa, anotasi selisih di ujung kanan.
 * Tahun tertahan (null) memutus garis: tidak ada garis yang menyambung lewat angka yang tidak ada, dan tidak ada titik di nol.
 */
function GarisJalur({ d, id, tahunSel }: { d: DenganTanpaView; id: string; tahunSel: number }) {
  const dg = d.dengan[id] ?? [], tn = d.tanpa[id] ?? [];
  const meta = d.meta.find(m => m.id === id)!;
  const ada = (v: number | null | undefined): v is number => nilaiAtauNull(v) !== null;
  const semua = [...dg, ...tn].filter(ada);
  const i = Math.max(0, d.tahun.indexOf(tahunSel));
  if (semua.length === 0) return <p className="rsc-g-kosong" data-testid="grafik-tertahan">Belum tersedia: tidak ada angka untuk digambar pada tahun mana pun.</p>;
  const lo = Math.min(...semua, 0), hi = Math.max(...semua, lo + 1e-9);
  const x = (k: number) => PL + (k / Math.max(1, d.tahun.length - 1)) * (W - PL - PR);
  const y = (v: number) => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
  const jalur = (a: DeretTahunan) => a.flatMap((v, k) => (ada(v) ? [`${k > 0 && ada(a[k - 1]) ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`] : [])).join(" ");
  return <svg viewBox={`0 0 ${W} ${H}`} role="img" className="rsc-garis" aria-label={`${meta.label}: dengan proyek ${nilaiBaca(dg[i], meta.satuan)}, tanpa proyek ${nilaiBaca(tn[i], meta.satuan)} pada ${tahunSel}`}>
    <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} className="rsc-kisi" />
    <path d={jalur(tn)} className="rsc-g-tanpa" fill="none" />
    <path d={jalur(dg)} className="rsc-g-dengan" fill="none" />
    <line x1={x(i)} x2={x(i)} y1={PT} y2={H - PB} className="rsc-g-tahun" />
    <text x={PL} y={H - 3} className="rs-label rsc-g-teks">{d.tahun[0]}</text>
    <text x={W - PR} y={H - 3} textAnchor="end" className="rs-label rsc-g-teks">{d.tahun[d.tahun.length - 1]}</text>
  </svg>;
}

function Chip({ s }: { s: RingkasJalur["status"] }) { return <span className={`rsc-chip rsc-chip-${s}`} data-testid="status-jalur">{STATUS_LABEL[s]}</span>; }

const rentangTeks = (r: RingkasJalur) => r.akhir.p10 !== undefined && r.akhir.p90 !== undefined
  ? `${nilaiSatuan(Math.min(r.akhir.p10, r.akhir.p90), r.satuan)} sampai ${nilaiSatuan(Math.max(r.akhir.p10, r.akhir.p90), r.satuan)}` : "belum dihitung";

/**
 * Kartu satu jalur: nama + status data, tiga angka (tanpa, dengan, selisih), alasan bila nol, dan rincian yang dapat dibuka (rentang wajar, status, arti).
 * Tiga kolom menggantikan tabel enam kolom: muat dalam panel sempit tanpa gulir ke samping, dan tiap angka berlabel.
 */
function KartuJalur({ r, d, tahun }: { r: RingkasJalur; d: DenganTanpaView; tahun: number }) {
  // jalur tertahan (angka tak dapat dihitung) bukan jalur "nol": tidak diberi alasan nol atau keterangan "baru berubah nanti"
  const sebab = r.tertahan ? null : alasanNol(r, d);
  const mulaiNanti = !r.berubah && !r.tertahan ? tahunBerubahPertama(d, r.id) : undefined;
  const nanti = mulaiNanti !== undefined && mulaiNanti > tahun;
  const kelas = r.baik === null ? "" : r.baik ? "naik" : "turun";
  const satuan = angkaSatuan(0, r.satuan).satuan;
  return <li className={`rsc-jalur${r.berubah ? "" : " rsc-jalur-diam"}${r.tertahan ? " rsc-jalur-tertahan" : ""}`} data-jalur={r.id} data-berubah={r.berubah ? "ya" : "tidak"} data-tertahan={r.tertahan ? "ya" : "tidak"}>
    <div className="rsc-jalur-kepala"><b>{r.label}</b><Chip s={r.status} /></div>
    {satuan && <p className="rsc-jalur-satuan">Satuan: {satuan}</p>}
    <dl className="rsc-jalur-angka">
      <div><dt>Tanpa proyek</dt><dd><AngkaAtauTertahan v={r.akhir.tanpa} satuan={r.satuan} /></dd></div>
      <div><dt>Dengan proyek</dt><dd><AngkaAtauTertahan v={r.akhir.dengan} satuan={r.satuan} /></dd></div>
      <div className={`rsc-sel ${kelas}`}><dt>Selisih</dt><dd><b>{r.akhir.selisih === null ? <AngkaAtauTertahan v={null} satuan={r.satuan} /> : r.berubah ? selisihAngka(r.akhir.selisih, r.satuan) : "tidak berubah"}</b></dd></div>
    </dl>
    {r.tertahan && <p className="rsc-nol-sebab" data-testid="sebab-tertahan"><b>Belum tersedia pada {tahun}:</b> {idAngka(r.sebabTertahan ?? "mesin tidak menyertakan angka ini")}. Tanda “{TANDA_TERTAHAN}” berarti tidak dapat dihitung, bukan nol.</p>}
    {nanti && <p className="rsc-nol-sebab" data-testid="sebab-nol-jalur"><b>Belum berubah pada {tahun}:</b> perubahan baru terlihat mulai {mulaiNanti}.</p>}
    {!nanti && sebab && <p className="rsc-nol-sebab" data-testid="sebab-nol-jalur"><b>Mengapa nol:</b> {idAngka(sebab)}</p>}
    {!nanti && !sebab && !r.berubah && !r.tertahan && r.id === "manfaat_pengguna" && <p className="rsc-nol-sebab" data-testid="sebab-nol-jalur"><b>Mengapa nol:</b> mesin belum menyertakan penjelasan untuk angka nol ini.</p>}
    <details className="rsc-detail rsc-jalur-rinci" data-testid="rinci-jalur">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Rentang wajar dan arti</summary>
      <p><b>Rentang wajar (80% skenario):</b> {rentangTeks(r)}</p>
      <p><b>Status data:</b> {STATUS_LABEL[r.status]}</p>
      <p>{idAngka(r.awam)}</p>
    </details>
  </li>;
}

/**
 * Hasil dengan vs tanpa proyek per tahun. Urutan: ringkasan satu baris, bila perlu penjelasan angka nol, rantai sebab-akibat (hanya jalur yang berubah), kartu jalur yang berubah,
 * lalu jalur yang tidak berubah dilipat menjadi satu rincian ("N jalur tidak berubah"). Tahun awal = `tahunAcuan` (tahun di lini masa atau tahun pratinjau) bila ada, selain itu tahun terakhir.
 */
export function DampakTurunan({ data, judul = "Dampak turunan: dengan vs tanpa proyek", tahunAcuan }: { data: DenganTanpaView | null | undefined; judul?: string; tahunAcuan?: number }) {
  const [tampil, setTampil] = useState<"tabel" | "grafik">("tabel");
  const idTahun = useId();
  const [pilihan, setPilihan] = useState<number | undefined>(undefined);
  if (!data || data.meta.length === 0 || data.tahun.length === 0) {
    return <section className="rsc-dampak" data-testid="dampak-turunan" data-kosong="ya" aria-labelledby={`${idTahun}-h`}>
      <h3 id={`${idTahun}-h`}>{judul}</h3>
      <p className="rs-ok" data-testid="dampak-kosong">Belum ada proyek: pasang satu proyek untuk melihat dampak turunan.</p>
    </section>;
  }
  const akhir = data.tahun[data.tahun.length - 1];
  const dasar = tahunAcuan !== undefined && data.tahun.includes(tahunAcuan) ? tahunAcuan : akhir;
  const thn = pilihan !== undefined && data.tahun.includes(pilihan) ? pilihan : dasar;
  const rj = ringkasJalur(data, thn);
  const { utama, tetap } = pisahJalur(rj);
  const berubah = rj.filter(r => r.berubah);
  const tertahan = rj.filter(r => r.tertahan);
  const semuaNol = berubah.length === 0;
  // tahun lain tempat ada perubahan (mis. proyek baru beroperasi setelah tahun yang dipilih)
  const tahunBerubah = data.tahun.find(y => ringkasJalur(data, y).some(r => r.berubah));
  const ubahId = new Set(berubah.map(r => r.id));
  const rantai = susunRantai(data).filter(n => ubahId.has(n.id));
  const nilaiRantai = (id: string) => { const r = rj.find(x => x.id === id)!; return r.akhir.selisih === null ? TANDA_TERTAHAN : selisihSatuan(r.akhir.selisih, r.satuan); };
  const sebabUmum = data.sebabNol && data.sebabNol.kode !== "ada_manfaat" ? data.sebabNol : undefined;
  // kartu manfaat pengguna yang tidak berubah sudah memuat sebab umum yang sama ("Mengapa nol"); catatan di atas daftar hanya bila kartu itu tidak memuatnya
  const kartuManfaat = rj.find(r => r.id === "manfaat_pengguna");
  const manfaatMenjelaskan = !!kartuManfaat && !kartuManfaat.berubah && !!sebabUmum && alasanNol(kartuManfaat, data) === sebabUmum.kalimat
    && !((tahunBerubahPertama(data, kartuManfaat.id) ?? -Infinity) > thn);
  const ketTahun = thn === tahunAcuan ? "sama dengan tahun di lini masa" : thn === akhir ? "akhir simulasi" : pilihan !== undefined ? "pilihan Anda" : "tahun acuan";
  return <section className="rsc-dampak" data-testid="dampak-turunan" data-kosong="tidak" data-semua-nol={semuaNol ? "ya" : "tidak"} data-sumber={data.sumber ?? "mesin"} aria-labelledby={`${idTahun}-h`}>
    <header className="rsc-dampak-kepala">
      <h3 id={`${idTahun}-h`}>{judul}</h3>
      <div className="rsc-dampak-alat">
        <label className="rsc-dampak-tahun">Tahun
          <select value={thn} onChange={e => setPilihan(Number(e.target.value))} data-testid="dampak-tahun">{data.tahun.map(y => <option key={y} value={y}>{y}</option>)}</select>
        </label>
        <div role="group" aria-label="Bentuk tampilan" className="rsc-segmen">
          <button type="button" aria-pressed={tampil === "tabel"} onClick={() => setTampil("tabel")} data-testid="alih-tabel">Angka</button>
          <button type="button" aria-pressed={tampil === "grafik"} onClick={() => setTampil("grafik")} data-testid="alih-grafik">Grafik</button>
        </div>
      </div>
    </header>
    {data.sumber === "contoh" && <p className="rsc-catatan-contoh" data-testid="label-contoh">Data contoh: angka ini ilustrasi antarmuka, belum keluaran mesin simulasi.</p>}
    <p className="rs-ok rsc-konteks" data-testid="dampak-konteks">
      Tahun <b>{thn}</b> ({ketTahun}): <b data-testid="jumlah-berubah">{berubah.length} dari {rj.length}</b> jalur berubah dibanding tanpa proyek.
      {tertahan.length > 0 && <> <b data-testid="jumlah-tertahan">{tertahan.length}</b> jalur belum tersedia (tidak dapat dihitung pada tahun ini, bukan nol).</>}
      {pilihan !== undefined && tahunAcuan !== undefined && pilihan !== tahunAcuan && data.tahun.includes(tahunAcuan) && <> <button type="button" className="rsc-lagi" onClick={() => setPilihan(undefined)}>Kembali ke tahun {dasar}</button></>}
    </p>
    <p className="rs-ok">Setiap angka adalah selisih <b>dengan proyek dikurangi tanpa proyek</b>. Rentang wajar (mencakup 80% skenario) berasal dari ketidakpastian angka asumsi, bukan dari data historis.</p>

    {semuaNol && <div className="rsc-nol" data-testid="dampak-semua-nol" role="note">
      <p><b>Tidak ada jalur yang berubah pada {thn}.</b></p>
      {tahunBerubah !== undefined && tahunBerubah !== thn
        ? <p>Perubahan baru terlihat mulai {tahunBerubah} (proyek beroperasi bertahap setelah masa bangun). <button type="button" className="rsc-lagi" onClick={() => setPilihan(tahunBerubah)}>Lihat tahun {tahunBerubah}</button></p>
        : sebabUmum ? <p data-testid="sebab-nol">{idAngka(sebabUmum.kalimat)}</p>
          : <p data-testid="sebab-nol">Mesin belum memberi penyebab rinci untuk proyek ini. Periksa kalimat titik sempit di ringkasan keputusan: menambah kapasitas tahap yang bukan titik sempit tidak menaikkan hasil sistem.</p>}
    </div>}

    {!semuaNol && sebabUmum && !manfaatMenjelaskan && <p className="rsc-nol rsc-nol-ringkas" data-testid="sebab-nol"><b>Catatan:</b> {idAngka(sebabUmum.kalimat)}</p>}

    {rantai.length >= 2 && <ol className="rsc-rantai" data-testid="rantai-sebab" aria-label="Rantai sebab-akibat jalur yang berubah">
      {rantai.map((n, i) => <li key={n.id} data-id={n.id}><span className="rsc-simpul"><b>{n.label}</b><i>{nilaiRantai(n.id)}</i></span>{i < rantai.length - 1 && <span className="rsc-panah" aria-hidden="true">→</span>}</li>)}
    </ol>}

    {tampil === "tabel"
      ? <ul className="rsc-jalur-daftar" data-testid="dampak-tabel" aria-label={`Jalur dampak tahun ${thn}`}>{utama.map(r => <KartuJalur key={r.id} r={r} d={data} tahun={thn} />)}</ul>
      : <ul className="rsc-kartu-jalur" data-testid="dampak-grafik">{utama.map(r => <li key={r.id} data-jalur={r.id}>
        <b>{r.label}</b>
        <GarisJalur d={data} id={r.id} tahunSel={thn} />
        <p className="rsc-g-sel">{r.akhir.selisih === null ? "selisih tidak dapat dihitung" : r.berubah ? <>Δ {selisihSatuan(r.akhir.selisih, r.satuan)}</> : "tidak berubah"} <Chip s={r.status} /></p>
        <small>{idAngka(kalimatJalur(r, thn))}</small>
      </li>)}
      <li className="rsc-legenda" aria-hidden="true"><span><i className="rsc-l-dengan" />dengan proyek</span><span><i className="rsc-l-tanpa" />tanpa proyek</span></li></ul>}

    {tetap.length > 0 && <details className="rsc-detail rsc-jalur-tetap" data-testid="jalur-tidak-berubah">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> {tetap.length} jalur tidak berubah</summary>
      {kelompokTetap(tetap, data, thn).map(g => <div key={`${g.jenis}-${g.teks}`} className="rsc-tetap-grup" data-testid="grup-tetap" data-jenis={g.jenis}>
        <p className="rsc-tetap-alasan">{g.jenis === "sebab" ? <><b>Mengapa nol:</b> {idAngka(g.teks)}</> : idAngka(g.teks)}</p>
        <ul className="rsc-daftar">{g.jalur.map(r => <li key={r.id} data-jalur={r.id}><b>{r.label}</b>: {nilaiBaca(r.akhir.dengan, r.satuan)} <Chip s={r.status} /></li>)}</ul>
      </div>)}
    </details>}
    <ArtiIstilah id={["rentang_wajar", "status_data", "biaya_per_satuan"]} judul="Arti istilah di bagian ini" />
  </section>;
}
