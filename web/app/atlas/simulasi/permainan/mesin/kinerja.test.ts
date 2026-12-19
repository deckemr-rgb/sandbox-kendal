// Uji kesetaraan numerik jalur cepat (memo hasil, proyek tanpa efek, cache bobot/adjacency) terhadap perhitungan langsung tanpa cache.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as akses from "./akses.ts";
import { bobotAdjacency, hitungKeluarga } from "./akses.ts";
import { bangunAdjacencyCepat } from "./aliran-adjacency.ts";
import { alirkanKebutuhan } from "./aliran.ts";
import { panaskan, panaskanSemua } from "./cache.ts";
import { berefekPada, buatKonteks, keluargaTahun, manfaatGabungan, proyekRelevan, rakitKeluarga, simulasi } from "./simulasi.ts";
import { normalisasiDunia } from "./dunia.ts";
import { FAMILIES, type Family, type FamilyYear, type Mode, type Project, type Scenario } from "./jenis.ts";
import { FAMILY_PARAMS } from "./parameter.ts";

const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));

function acak(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function skenarioAcak(rnd: () => number, n: number): Project[] {
  const hasil: Project[] = [];
  for (let i = 0; i < n; i++) {
    const f = FAMILIES[Math.floor(rnd() * FAMILIES.length)], z = dunia.zones[Math.floor(rnd() * dunia.zones.length)];
    const jenis = (["bangun", "kapasitas", "jam", "rute"] as const)[Math.floor(rnd() * 4)];
    const fasDef = dunia.facilities.filter(x => x.family === f);
    const fas = fasDef[Math.floor(rnd() * fasDef.length)];
    const dasar = { id: `p${i}`, nama: `p${i}`, family: f, mulai: 2027 + Math.floor(rnd() * 4), tahunBangun: 1 + Math.floor(rnd() * 3), biayaRpMiliar: 3 };
    if (jenis === "bangun") hasil.push({ ...dasar, jenis, lon: z.lon, lat: z.lat, kapasitas: FAMILY_PARAMS[f].kapasitasProyek * (0.3 + rnd()) });
    else if (jenis === "kapasitas") hasil.push({ ...dasar, jenis, fasilitasId: fas?.id, family: fas?.family ?? f, kapasitas: FAMILY_PARAMS[fas?.family ?? f].kapasitasProyek * (0.3 + rnd()), ...(rnd() < 0.5 ? { penutupan: 0.2 + 0.6 * rnd() } : {}) });
    else if (jenis === "jam") hasil.push({ ...dasar, jenis, fasilitasId: fas?.id, family: fas?.family ?? f, kapasitas: 0, jamTambah: 1 + Math.floor(rnd() * 3), ...(rnd() < 0.3 ? { penutupan: 0.5 } : {}) });
    else hasil.push({ ...dasar, jenis, lon: z.lon, lat: z.lat, kapasitas: 0, kelokanBaru: 1 + rnd() * 0.25, radiusKm: 1 + rnd() * 6 });
  }
  // id proyek unik per skenario, jam tak melebihi 24
  return hasil;
}

function samaPersis(a: FamilyYear, b: FamilyYear, label: string) {
  assert.equal(a.terlayaniTotal, b.terlayaniTotal, `${label}: Φ`);
  assert.equal(a.permintaanTotal, b.permintaanTotal, `${label}: ΣD`);
  assert.equal(a.tMinRataMenit, b.tMinRataMenit, `${label}: t̄`);
  assert.equal(a.gapRataPp, b.gapRataPp, `${label}: gap`);
  assert.equal(a.kapasitasTotal, b.kapasitasTotal, `${label}: ΣC`);
  assert.equal(a.fasilitasAktif, b.fasilitasAktif, `${label}: aktif`);
  assert.equal(a.zones.length, b.zones.length);
  a.zones.forEach((za, i) => {
    const zb = b.zones[i];
    assert.equal(za.terlayani, zb.terlayani, `${label}: zona ${i} terlayani`);
    assert.equal(za.cakupan, zb.cakupan);
    assert.equal(za.aksesA, zb.aksesA);
    assert.equal(za.tMinMenit, zb.tMinMenit);
    assert.equal(za.status, zb.status);
    assert.equal(za.penyebab?.kode, zb.penyebab?.kode, `${label}: penyebab zona ${i}`);
  });
}

test("jalur cepat (memo, proyek tanpa efek, cache) identik dengan perhitungan langsung tanpa cache: 10 skenario acak × 12 keluarga × beberapa tahun", () => {
  const rnd = acak(424242);
  const ctxCepat = buatKonteks(dunia);
  let dibandingkan = 0;
  for (let s = 0; s < 10; s++) {
    const proyek = skenarioAcak(rnd, 1 + (s % 8));
    const mode: Mode = s % 3 === 0 ? "jalan" : "motor";
    for (const tahun of [2027, 2028, 2030, 2033]) for (const f of FAMILIES) {
      const cepat = keluargaTahun(ctxCepat, proyek, f, tahun, mode);
      // acuan: konteks baru tanpa cache sama sekali, semua proyek relevan masuk (termasuk yang belum berefek), langsung ke rakit + hitung
      const acuan = hitungKeluarga(rakitKeluarga({ ...ctxCepat, cache: { adj: new Map(), dasar: new Map() } }, proyekRelevan(proyek, f), f, tahun, mode).masukan);
      samaPersis(cepat, acuan, `skenario ${s} ${f} ${tahun}`);
      dibandingkan++;
    }
  }
  assert.equal(dibandingkan, 480);
});

test("memo: panggilan kedua mengembalikan objek yang sama, simpan:false tidak menambah memo, tanpa penyebab hasilnya sama kecuali diagnosis", () => {
  const ctx = buatKonteks(dunia), z = dunia.zones[10];
  const p: Project = { id: "b", nama: "b", jenis: "bangun", family: "pendidikan", lon: z.lon, lat: z.lat, kapasitas: 400, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 1 };
  const a = keluargaTahun(ctx, [p], "pendidikan", 2030, "motor");
  assert.equal(keluargaTahun(ctx, [{ ...p }], "pendidikan", 2030, "motor"), a);
  const ukuran = ctx.cache.hasil!.size;
  const r = keluargaTahun(ctx, [{ ...p, id: "lain", kapasitas: 123 }], "pendidikan", 2030, "motor", { simpan: false, penyebab: false });
  assert.equal(ctx.cache.hasil!.size, ukuran);
  assert.ok(r.zones.every(zz => zz.penyebab === undefined));
  const lengkap = keluargaTahun(ctx, [{ ...p, id: "lain", kapasitas: 123 }], "pendidikan", 2030, "motor");
  assert.equal(r.terlayaniTotal, lengkap.terlayaniTotal);
  // proyek yang belum berefek pada tahun itu = kondisi tanpa proyek (objek yang sama dari cache dasar)
  assert.equal(berefekPada(p, 2027), false);
  assert.equal(keluargaTahun(ctx, [p], "pendidikan", 2027, "motor"), keluargaTahun(ctx, [], "pendidikan", 2027, "motor"));
  // mengubah proyek keluarga lain tidak membatalkan hasil keluarga ini
  const q: Project = { ...p, id: "k", family: "kesehatan", kapasitas: 9000 };
  assert.equal(keluargaTahun(ctx, [p, q], "pendidikan", 2030, "motor"), a);
});

test("simulasi: konteks hangat (memo terisi) dan konteks baru memberi hasil persis sama", () => {
  const rnd = acak(777);
  const proyek = skenarioAcak(rnd, 6);
  const scn: Scenario = { proyek, anggaranTahunanRpMiliar: 1000, moda: "motor", tahunAwal: 2027, horizon: 8 };
  const hangat = buatKonteks(dunia);
  simulasi(hangat, scn);
  const a = simulasi(hangat, scn), b = simulasi(buatKonteks(dunia), scn);
  a.tahun.forEach((ta, i) => { for (const f of FAMILIES as readonly Family[]) { samaPersis(ta.perKeluarga[f], b.tahun[i].perKeluarga[f], `tahun ${i} ${f}`); samaPersis(a.dasar[i].perKeluarga[f], b.dasar[i].perKeluarga[f], `dasar ${i} ${f}`); } assert.equal(ta.belanja.penghematanWargaRpMiliar, b.tahun[i].belanja.penghematanWargaRpMiliar); });
});

// ---- anggaran waktu ("tick" = hitung ulang setelah ubah proyek/tahun/moda) --------------------------------------------------------------
// Target spesifikasi: < 250 ms per tick. Uji di bawah hanya menangkap regresi BESAR: batasnya 3× target (CPU uji dibagi dengan proses lain, jadi
// yang diukur adalah median/minimum dari beberapa ulangan setelah pemanasan, bukan satu pengukuran).
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const waktu = (fn: () => void): number => { const t = performance.now(); fn(); return performance.now() - t; };
const kosong = (): Scenario => ({ proyek: [], anggaranTahunanRpMiliar: 1000, moda: "motor", tahunAwal: 2026, horizon: 10 });
const ruteUji = (i: number): Project => { const z = dunia.zones[(i * 29) % dunia.zones.length]; return { id: `r${i}`, nama: `r${i}`, jenis: "rute", family: "pendidikan", lon: z.lon + i * 1e-5, lat: z.lat, kelokanBaru: 1.05, radiusKm: 4 + i * 0.01, kapasitas: 0, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 5 }; };
const bangunUji = (i: number, r: number): Project => { const f = FAMILIES[i], z = dunia.zones[(i * 37 + r * 11) % dunia.zones.length]; return { id: `b${i}_${r}`, nama: `b${i}`, jenis: "bangun", family: f, lon: z.lon, lat: z.lat, kapasitas: FAMILY_PARAMS[f].kapasitasProyek, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 1 }; };

test("kinerja aliran maksimum: 120 aliran dasar (12 keluarga × 10 tahun) di bawah 3× target (target 100 ms)", () => {
  const ctx = buatKonteks(dunia);
  const masuk = FAMILIES.flatMap(f => Array.from({ length: 10 }, (_, k) => {
    const { masukan: m } = rakitKeluarga(ctx, [], f, 2026 + k, "motor");
    return { m, kap: m.fasilitas.map(x => x.kapasitas / m.p.targetPerOrang), bobot: bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min) };
  }));
  const jalan = () => waktu(() => { for (const i of masuk) alirkanKebutuhan(i.m.permintaan, i.kap, i.m.adj, i.bobot); });
  jalan(); jalan();
  const t = Array.from({ length: 5 }, jalan);
  assert.ok(Math.min(...t) < 300, `120 aliran: ${t.map(v => v.toFixed(0)).join(", ")} ms`);
});

// Anggaran tick hanya dapat dicapai bila akses.ts memakai penyelesai aliran dan pembangun adjacency cepat (aliran.ts, aliran-adjacency.ts). Selama akses.ts
// masih memuat salinan lamanya, uji ini dilewati (tidak diam-diam lulus: alasannya tercetak) dan uji kinerja aliran di atas tetap berlaku.
const tersambung = akses.alirkanKebutuhan === alirkanKebutuhan && akses.bangunAdjacency === bangunAdjacencyCepat;
test("kinerja tick: hitungan dingin (konteks baru), pasang proyek rute, 8 proyek di 8 keluarga, dan pratinjau rute di bawah 3× target", { skip: tersambung ? false : "akses.ts belum memakai aliran.ts dan aliran-adjacency.ts" }, () => {
  const siap = () => { const c = buatKonteks(dunia); simulasi(c, kosong()); return c; };
  // hitungan dingin = konteks baru tanpa memo (JIT sudah hangat oleh pengujian sebelumnya); target 250 ms
  const dingin = Array.from({ length: 3 }, () => { const c = buatKonteks(dunia); return waktu(() => simulasi(c, kosong())); });
  assert.ok(Math.min(...dingin) < 750, `hitungan dingin: ${dingin.map(v => v.toFixed(0)).join(", ")} ms`);
  // pasang proyek rute (menyentuh 12 keluarga); target 250 ms
  let c = siap();
  const rute = Array.from({ length: 5 }, (_, i) => waktu(() => simulasi(c, { ...kosong(), proyek: [ruteUji(i + 1)] })));
  assert.ok(median(rute) < 750, `rute: ${rute.map(v => v.toFixed(0)).join(", ")} ms`);
  // 8 proyek di 8 keluarga; target 180 ms
  c = siap();
  const delapan = Array.from({ length: 5 }, (_, r) => waktu(() => simulasi(c, { ...kosong(), proyek: Array.from({ length: 8 }, (_, i) => bangunUji(i, r + 1)) })));
  assert.ok(median(delapan) < 540, `8 proyek: ${delapan.map(v => v.toFixed(0)).join(", ")} ms`);
  // pratinjau rute di panel (ΔΦ lintas 12 keluarga untuk satu tahun); target 120 ms
  c = siap();
  const prat = Array.from({ length: 7 }, (_, i) => waktu(() => manfaatGabungan(c, "motor", [ruteUji(i + 1)], [], 2031)));
  assert.ok(median(prat) < 360, `pratinjau: ${prat.map(v => v.toFixed(0)).join(", ")} ms`);
});

test("panaskan: pemanasan bertahap mengisi cache dasar, setiap langkah maju, hasil simulasi sama dengan konteks tanpa pemanasan, dan simulasi sesudahnya cepat", () => {
  const ctx = buatKonteks(dunia), scn = kosong();
  const p = panaskan(ctx, FAMILIES, { tahunAwal: scn.tahunAwal, horizon: scn.horizon, moda: scn.moda });
  assert.equal(p.total, FAMILIES.length * scn.horizon);
  assert.equal(p.selesai, 0);
  let langkah = 0, sisa = true;
  while (sisa) { const sebelum = p.selesai; sisa = p.langkah(0); assert.ok(p.selesai >= sebelum + 1, "setiap panggilan harus mengerjakan paling sedikit satu langkah"); langkah++; }
  assert.equal(p.selesai, p.total);
  assert.equal(langkah, p.total);
  assert.equal(ctx.cache.dasar.size, p.total);
  // langkah dengan anggaran besar menyelesaikan sisa sekaligus dan idempoten
  assert.equal(p.langkah(1e6), false);
  const baru = buatKonteks(dunia);
  const a = simulasi(ctx, scn), b = simulasi(baru, scn);
  a.dasar.forEach((d, i) => { for (const f of FAMILIES as readonly Family[]) { samaPersis(d.perKeluarga[f], b.dasar[i].perKeluarga[f], `dasar ${i} ${f}`); samaPersis(a.tahun[i].perKeluarga[f], b.tahun[i].perKeluarga[f], `tahun ${i} ${f}`); } });
  assert.equal(ctx.cache.dasar.size, p.total, "simulasi tidak boleh menambah entri dasar sesudah dipanaskan");
  const panas = Array.from({ length: 5 }, () => waktu(() => simulasi(ctx, scn)));
  assert.ok(Math.min(...panas) < 100, `simulasi sesudah pemanasan: ${panas.map(v => v.toFixed(0)).join(", ")} ms`);
  // panaskanSemua setara dengan langkah bertahap
  const c3 = buatKonteks(dunia); panaskanSemua(c3, FAMILIES, { tahunAwal: scn.tahunAwal, horizon: scn.horizon, moda: scn.moda });
  assert.equal(c3.cache.dasar.size, p.total);
});
