// Uji analisis ekonomi makro dengan dan tanpa proyek (dampak-makro.ts). Memakai parameter Kendal yang sebenarnya (hanya dibaca), tidak memasang nilai uji.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Scenario } from "./jenis.ts";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks } from "./simulasi.ts";
import { skenarioKosong } from "./fixture.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { cariTemplat } from "./templat-proyek.ts";
import { dampakDaerah } from "./dampak-daerah.ts";
import { dampakMakro, type DampakMakro } from "./dampak-makro.ts";

const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(dunia);
const KOTA = { lon: 110.2, lat: -6.925 };
const TEMPLAT = ["pelabuhan", "pasar_rakyat", "pusat_perbelanjaan", "kawasan_industri", "bandara", "rumah_sakit", "terminal_bus", "jalan_jembatan", "air_bersih"];

function kasus(templatId: string, aksiId: string): { scn: Scenario; id: string } {
  const p = buatProyekLogistik({ templatId, aksiId, mulai: 2027, id: "u", lon: KOTA.lon, lat: KOTA.lat });
  return { scn: { ...skenarioKosong(2026, 12, 4000), proyek: [p] }, id: "u" };
}
function semua(): Array<{ nama: string; m: DampakMakro }> {
  const hasil: Array<{ nama: string; m: DampakMakro }> = [];
  for (const tid of TEMPLAT) {
    const t = cariTemplat(tid);
    if (!t) continue;
    for (const a of t.aksi) {
      const { scn, id } = kasus(tid, a.id);
      const d = dampakDaerah(ctx, scn, id);
      const m = dampakMakro(ctx, scn, id, d);
      if (m) hasil.push({ nama: `${tid}/${a.id}`, m });
    }
  }
  return hasil;
}
const angkaWajar = (x: number) => Number.isFinite(x);

test("dampak makro: tersedia untuk jenis proyek yang punya dampak bagi daerah, null bila tanpa dampak daerah", () => {
  const h = semua();
  assert.ok(h.length >= 8, `jumlah kasus berangka ${h.length}`);
  const { scn, id } = kasus("bandara", "perluas_terminal_bandara");
  assert.equal(dampakMakro(ctx, scn, id, null), null);
  assert.equal(dampakMakro(ctx, scn, "tidak-ada", dampakDaerah(ctx, scn, id)), null);
});

test("dampak makro: tiap tahun dengan − tanpa = langsung + tak langsung + induced; semua angka terhingga; urutan fase benar", () => {
  for (const { nama, m } of semua()) {
    assert.ok(m.seri.length >= 6, `${nama}: panjang seri`);
    let fasePrev = -1; const URUT = ["persiapan", "pembangunan", "masa_naik", "operasi"];
    for (const t of m.seri) {
      for (const [k, v] of Object.entries(t)) if (typeof v === "number") assert.ok(angkaWajar(v), `${nama} ${t.tahun} ${k}`);
      assert.ok(Math.abs(t.pdrbDengan - t.pdrbTanpa - (t.langsung + t.takLangsung + t.induced)) < 1e-6, `${nama} ${t.tahun}: rincian jumlah`);
      assert.ok(t.pdrbDengan >= t.pdrbTanpa - 1e-9, `${nama}: dampak PDRB tidak negatif`);
      assert.ok(t.tptDengan <= t.tptTanpa + 1e-9 && t.tptDengan >= 0, `${nama}: pengangguran tidak naik`);
      const f = URUT.indexOf(t.fase); assert.ok(f >= fasePrev, `${nama}: fase berurutan`); fasePrev = f;
    }
    assert.equal(m.seri.find(t => t.tahun === m.tahunAcuan)?.fase === "operasi" || m.tahunAcuan <= m.tahunOperasi + 5, true);
  }
});

test("dampak makro: tanpa proyek = garis dasar sama di semua skenario sumber; sebelum-sesudah memasukkan pertumbuhan alami, dengan-tanpa tidak", () => {
  for (const { nama, m } of semua()) {
    const p = m.pembeda;
    assert.ok(p.sebelumSesudah >= p.denganTanpa - 1e-9, `${nama}: sebelum-sesudah ≥ dengan-tanpa`);
    assert.ok(p.sebelumSesudah - p.denganTanpa > 1, `${nama}: selisih = pertumbuhan alami (> Rp1 miliar)`);
    assert.ok(Math.abs(p.dengan - p.tanpa - p.denganTanpa) < 1e-6, `${nama}: dengan − tanpa`);
  }
});

test("dampak makro: skenario pesimis ≤ dasar ≤ optimis pada PDRB kumulatif, pekerja tetap, dan PAD", () => {
  for (const { nama, m } of semua()) {
    const { pesimis: a, dasar: b, optimis: c } = m.skenario;
    assert.ok(a.pdrbKumulatif <= b.pdrbKumulatif + 1e-6 && b.pdrbKumulatif <= c.pdrbKumulatif + 1e-6, `${nama}: PDRB kumulatif`);
    assert.ok(a.kerjaTetapAcuan <= b.kerjaTetapAcuan + 1e-6 && b.kerjaTetapAcuan <= c.kerjaTetapAcuan + 1e-6, `${nama}: pekerja tetap`);
    assert.ok(a.padKumulatif <= b.padKumulatif + 1e-6 && b.padKumulatif <= c.padKumulatif + 1e-6, `${nama}: PAD kumulatif`);
  }
});

test("dampak makro: bentuk keluaran lengkap, jujur (aspek pelengkap tanpa angka), bahasa awam", () => {
  const TERLARANG = [/[ΦφΔ]/, /(?<![A-Za-z0-9])p(10|50|90)(?![0-9])/i, /NaN|undefined|Infinity|\$\{/, /(?<![A-Za-z])null(?![A-Za-z])/];
  for (const { nama, m } of semua()) {
    assert.deepEqual(m.aspek.filter(a => a.kelompok === "inti").map(a => a.id), ["pdrb", "kerja", "pmtb", "konsumsi", "harga", "fiskal", "kebocoran"], `${nama}: tujuh aspek inti`);
    assert.deepEqual(m.aspek.filter(a => a.kelompok === "pelengkap").map(a => a.id), ["distribusi", "spillover", "jangka_panjang"], `${nama}: tiga aspek pelengkap`);
    for (const a of m.aspek.filter(x => x.kelompok === "pelengkap")) assert.equal(a.tanpaAngka, true);
    assert.ok(m.eksekutif.length >= 3 && m.eksekutif.length <= 5, `${nama}: 3–5 poin eksekutif`);
    assert.equal(m.perFase.length, 2);
    assert.deepEqual(m.tabel.map(b => b.id), ["pdrb", "pekerja", "tpt", "pad", "inflasi"]);
    const inflasi = m.tabel.find(b => b.id === "inflasi")!; assert.equal(inflasi.status, "belum_tersedia"); assert.equal(inflasi.dampak, null);
    assert.ok(m.asumsiGarisDasar.length >= 5 && m.asumsiProyek.length >= 4);
    assert.ok(m.asumsiGarisDasar.every(x => ["teramati", "diestimasi", "asumsi", "belum_tersedia"].includes(x.status)));
    const teks = JSON.stringify([m.judul, m.kesimpulan, m.catatan, m.eksekutif, m.aspek, m.perFase, m.asumsiGarisDasar, m.asumsiProyek, m.tabel.map(b => [b.teksTanpa, b.teksDengan, b.teksDampak, b.teksPersen]), m.pembeda]);
    for (const r of TERLARANG) assert.ok(!r.test(teks), `${nama}: istilah terlarang ${r}`);
  }
});

test("dampak makro: deterministik dan tidak mengubah skenario masukan", () => {
  const { scn, id } = kasus("kawasan_industri", cariTemplat("kawasan_industri")!.aksi[0].id), snap = JSON.stringify(scn);
  const d = dampakDaerah(ctx, scn, id);
  assert.deepEqual(dampakMakro(ctx, scn, id, d), dampakMakro(ctx, scn, id, d));
  assert.equal(JSON.stringify(scn), snap);
});
