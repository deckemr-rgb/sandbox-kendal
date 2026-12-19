// Kesesuaian model dengan F8 pada fasilitas dunia dasar: untuk tiap keluarga, bandingkan prakiraan model dengan min(1, τ·beban F8 teralokasi) pada
// kapasitas, kebutuhan, dan jalan dunia ASLI (skenario dasar). Dua angka itu menggambarkan hal yang sama (keterisian fasilitas), jadi tidak boleh bertentangan
// bagi pengguna. Dihitung terhadap model akhir (sebagian sampel dasar ikut melatihnya): ini ukuran KONSISTENSI antar-angka, bukan akurasi.
import { FAMILIES, type Family } from "../jenis.ts";
import { duaLangkah } from "../akses.ts";
import type { Dataset } from "./dunia-sintetis.ts";
import { fiturFasilitas } from "./fitur.ts";
import { prediksiPemakaian, type ArtefakModel } from "./model.ts";
import type { KesesuaianF8 } from "./promosi.ts";

export function korelasi(a: number[], b: number[]): number | null {
  const n = a.length;
  if (n < 3) return null;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return saa > 1e-18 && sbb > 1e-18 ? sab / Math.sqrt(saa * sbb) : null;
}

export function median(x: number[]): number {
  if (!x.length) return NaN;
  const s = [...x].sort((p, q) => p - q), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Prakiraan MODEL MURNI (promosi dipaksa model) vs F8 per fasilitas pada masukan dasar. Fasilitas yang fiturnya di luar rentang latih atau tak terjangkau
 * (beban F8 null) dilewati dan dihitung. Keluaran per keluarga; keluarga tanpa fasilitas yang terbandingkan tidak ada.
 */
export function kesesuaianDenganF8(ds: Dataset, artefak: ArtefakModel): Partial<Record<Family, KesesuaianF8 & { dilewati: number }>> {
  const hasil: Partial<Record<Family, KesesuaianF8 & { dilewati: number }>> = {};
  for (const f of FAMILIES) {
    const c = ds.konteks[f];
    if (!c) continue;
    const m = c.masukan;
    const dl = duaLangkah(m.permintaan, m.fasilitas.map(x => x.kapasitas), m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
    const fit = fiturFasilitas(m, dl);
    const paksa: ArtefakModel = { ...artefak, promosi: { ...artefak.promosi, [f]: { status: "dipromosikan", sumber: "model", alasan: [] } } };
    const model: number[] = [], f8: number[] = [];
    let lewat = 0;
    m.fasilitas.forEach((fa, k) => {
      const b = dl.beban[k];
      if (b === null || !(fa.kapasitas > 0)) return;
      const h = prediksiPemakaian(paksa, f, fit[k].dasar, fit[k].teori);
      if (h.sumber !== "model" || h.luar_cakupan) { lewat++; return; }
      model.push(h.rasio); f8.push(Math.min(1, b * m.p.targetPerOrang));
    });
    if (!model.length) continue;
    const d = model.map((x, i) => Math.abs(x - f8[i]));
    hasil[f] = { n: model.length, medianSelisih: median(d), korelasi: korelasi(model, f8), bagianSelisihBesar: d.filter(x => x > 0.25).length / d.length, dilewati: lewat };
  }
  return hasil;
}
