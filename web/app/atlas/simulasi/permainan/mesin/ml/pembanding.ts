// Empat pembanding (PRD §3.3) untuk target rasio pemakaian y = O/C dan rasio tak-terlayani U/C.
//  (1) rasio_penduduk    : penduduk sasaran per fasilitas aktif di kecamatan, dikali τ_f, dibagi kapasitas.
//  (2) aturan_ahli       : 2SFCA dengan kernel asumsi (parameter.ts). Pemakaian = min(C, τ_f · permintaan terbobot kernel)
//                          ⇔ rasio = min(1, τ_f / R_j) = min(1, τ_f · crowd_j) karena R_j = C_j / penyebut_j dan crowd_j = penyebut_j / C_j.
//  (3) gbdt_dasar        : GBDT pada fitur dasar.
//  (4) gbdt_dasar_teori  : GBDT pada fitur dasar + berpandu teori.
// Ditambah DIAGNOSTIK di luar empat pembanding: aturan ahli dengan satu skala per keluarga yang dicocokkan di data latih, konstanta rata-rata keluarga,
// dan f8_teralokasi = ANGKA YANG SEBENARNYA DITAMPILKAN aplikasi untuk keluarga yang tidak dipromosikan (rasio = min(1, τ·beban F8 teralokasi), prakiraan.ts).
// Aturan ahli (2) menghitung kebutuhan zona utuh di tiap fasilitas terjangkau (ganda) dan bukan fallback yang dikirim; f8_teralokasi-lah lawan yang bermakna.
import type { Family } from "../jenis.ts";
import { FAMILY_PARAMS } from "../parameter.ts";
import type { Sampel } from "./dunia-sintetis.ts";
import { BATAS_PAKAI } from "./konstanta.ts";
import { IDX_TEORI, NAMA_DASAR } from "./fitur.ts";
import { latihGBDT, prediksi, type ModelGBDT, type OpsiGBDT } from "./pohon.ts";

export const METODE = ["rasio_penduduk", "aturan_ahli", "gbdt_dasar", "gbdt_dasar_teori"] as const;
export type Metode = (typeof METODE)[number];
/** Dua konfigurasi fitur yang bersaing untuk menjadi model yang dikirim (dipilih lewat validasi silang; lihat konfigurasi.ts). */
export type MetodeModel = "gbdt_dasar" | "gbdt_dasar_teori";

export const NAMA_METODE: Record<Metode, string> = {
  rasio_penduduk: "(1) Rasio penduduk sasaran terhadap fasilitas",
  aturan_ahli: "(2) Aturan ahli (2SFCA, kernel asumsi)",
  gbdt_dasar: "(3) GBDT fitur dasar",
  gbdt_dasar_teori: "(4) GBDT fitur dasar + berpandu teori",
};

const tau = (f: Family) => FAMILY_PARAMS[f].targetPerOrang;

/** Pembanding (1): rasio mentah (belum dijepit). Kapasitas ≤ 0 → 0. */
export function rasioPendudukFasilitas(family: Family, kapasitas: number, pendudukPerFasilitas: number): number {
  return kapasitas > 0 ? (tau(family) * pendudukPerFasilitas) / kapasitas : 0;
}

/** Pembanding (2): rasio pemakaian aturan ahli. `teori` = vektor fitur berpandu teori (crowd = penyebut/C). Penyebut 0 → 0. */
export function aturanAhli(family: Family, teori: ArrayLike<number>, skala = 1): number {
  const crowd = teori[IDX_TEORI.crowd];
  if (!(crowd > 0) || !(teori[IDX_TEORI.penyebut] > 0)) return 0;
  return Math.min(1, skala * tau(family) * crowd);
}

/** Rasio tak-terlayani menurut aturan ahli: max(0, τ·crowd − 1). */
export function aturanAhliTak(family: Family, teori: ArrayLike<number>, skala = 1): number {
  const crowd = teori[IDX_TEORI.crowd];
  if (!(crowd > 0) || !(teori[IDX_TEORI.penyebut] > 0)) return 0;
  return Math.max(0, skala * tau(family) * crowd - 1);
}

/**
 * Pembanding f8_teralokasi: rasio = min(1, τ·beban), beban = F8 teralokasi (kebutuhan dibagi antarfasilitas terjangkau, per kapasitas; akses.ts).
 * Beban null (tak ada kebutuhan terjangkau) → 0, sama dengan yang ditampilkan aplikasi (tidak ada kebutuhan, tidak ada pemakaian).
 * Hitungan deterministik dari kebutuhan dan kapasitas; "kebenaran" benchmark SINTETIS, jadi ini bukan akurasi terhadap pemakaian nyata.
 */
export function f8Teralokasi(family: Family, beban: number | null | undefined): number {
  return typeof beban === "number" && Number.isFinite(beban) && beban > 0 ? Math.min(1, tau(family) * beban) : 0;
}
/** Rasio tak-terlayani menurut F8 teralokasi: max(0, τ·beban − 1) (sama dengan prakiraan.ts). */
export function f8TeralokasiTak(family: Family, beban: number | null | undefined): number {
  return typeof beban === "number" && Number.isFinite(beban) && beban > 0 ? Math.max(0, tau(family) * beban - 1) : 0;
}

/** Jepit prediksi pemakaian ke [0, 1,1·C] (rasio ∈ [0, 1,1]); melaporkan apakah dijepit. */
export function jepitRasio(r: number): { nilai: number; atas: boolean; bawah: boolean } {
  if (!Number.isFinite(r)) return { nilai: 0, atas: false, bawah: true };
  if (r > BATAS_PAKAI) return { nilai: BATAS_PAKAI, atas: true, bawah: false };
  if (r < 0) return { nilai: 0, atas: false, bawah: true };
  return { nilai: r, atas: false, bawah: false };
}

/** Kolom pada vektor gabungan [dasar..., teori...] yang dipakai tiap metode berbasis pohon. */
export function kolomMetode(metode: "gbdt_dasar" | "gbdt_dasar_teori", nTeori = 4): number[] {
  const nDasar = NAMA_DASAR.length;
  const dasar = Array.from({ length: nDasar }, (_, i) => i);
  return metode === "gbdt_dasar" ? dasar : [...dasar, ...Array.from({ length: nTeori }, (_, i) => nDasar + i)];
}

export function vektor(s: { dasar: number[]; teori: number[] }, kolom: number[]): number[] {
  const g = [...s.dasar, ...s.teori];
  return kolom.map(k => g[k]);
}

export type Target = "y" | "yTak";

export interface ModelKolom { model: ModelGBDT; kolom: number[] }

export function latihPadaKolom(sampel: Sampel[], kolom: number[], target: Target, opsi: Partial<OpsiGBDT>): ModelKolom {
  const X = sampel.map(s => vektor(s, kolom));
  const y = sampel.map(s => s[target]);
  return { model: latihGBDT(X, y, opsi), kolom };
}

export function prediksiKolom(m: ModelKolom, s: { dasar: number[]; teori: number[] }): number {
  return prediksi(m.model, vektor(s, m.kolom));
}

/** Skala aturan ahli per keluarga yang meminimalkan MAE pada sampel latih (kisi log 10^-2,5…10^2,5). DIAGNOSTIK saja. */
export function cocokkanSkalaAturan(sampel: Sampel[]): Partial<Record<Family, number>> {
  const per = new Map<Family, Sampel[]>();
  for (const s of sampel) { const a = per.get(s.family); if (a) a.push(s); else per.set(s.family, [s]); }
  const hasil: Partial<Record<Family, number>> = {};
  const kisi = Array.from({ length: 161 }, (_, i) => Math.pow(10, -2.5 + (5 * i) / 160));
  for (const [f, rows] of [...per.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    let terbaik = 1, mae = Infinity;
    for (const sk of kisi) {
      let e = 0;
      for (const s of rows) e += Math.abs(s.y - jepitRasio(aturanAhli(f, s.teori, sk)).nilai);
      if (e < mae) { mae = e; terbaik = sk; }
    }
    hasil[f] = terbaik;
  }
  return hasil;
}
