import test from "node:test";
import assert from "node:assert/strict";
import { FAMILIES, type Family, type World } from "../jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "../parameter.ts";
import { bangunAdjacency, duaLangkah, type FasilitasMasuk, type MasukanKeluarga } from "../akses.ts";
import { haversineKm, waktuTempuhMenit } from "../rumus.ts";
import {
  BATAS_TETANGGA_MENIT, CROWD_MAKS, DURASI_JAM_BAWAAN, GRUP_FITUR, IDX_DASAR, IDX_TEORI, NAMA_DASAR, NAMA_TEORI,
  adjacencyFitur, fiturFasilitas, vektorGabungan,
} from "./fitur.ts";
import { buatDuniaFixture } from "./fixture-dunia.ts";

const world = buatDuniaFixture();

function masukanKeluarga(w: World, family: Family, ubah: { kapasitas?: (k: number, c: number) => number; demand?: (z: number, d: number) => number; lebar?: boolean } = {}) {
  const p = FAMILY_PARAMS[family];
  const idx: number[] = [];
  w.facilities.forEach((f, i) => { if (f.family === family) idx.push(i); });
  const fasilitas: FasilitasMasuk[] = idx.map((i, k) => {
    const f = w.facilities[i];
    return { id: f.id, lon: f.lon, lat: f.lat, kapasitas: ubah.kapasitas ? ubah.kapasitas(k, f.kapasitas) : f.kapasitas, ...(f.jam ? { jam: f.jam } : {}) };
  });
  const adj = (ubah.lebar === false ? bangunAdjacency : adjacencyFitur)(w, fasilitas, idx, p.modeBawaan, p.kernel.t0Min, ASSUMPTIONS);
  const permintaan = w.zones.map((z, i) => (ubah.demand ? ubah.demand(i, z.penduduk * p.bagianSasaran) : z.penduduk * p.bagianSasaran));
  const m: MasukanKeluarga = { world: w, family, p, permintaan, penduduk: w.zones.map(z => z.penduduk), fasilitas, adj };
  const dl = duaLangkah(permintaan, fasilitas.map(f => f.kapasitas), adj, p.kernel.tipe, p.kernel.t0Min);
  return { m, dl, idx };
}

test("bentuk fitur: panjang dan nama konsisten, one-hot keluarga tepat satu", () => {
  for (const fam of ["pendidikan", "kesehatan", "rth"] as Family[]) {
    const { m, dl } = masukanKeluarga(world, fam);
    const out = fiturFasilitas(m, dl);
    assert.equal(out.length, m.fasilitas.length);
    for (const o of out) {
      assert.equal(o.dasar.length, NAMA_DASAR.length);
      assert.equal(o.teori.length, NAMA_TEORI.length);
      assert.deepEqual(o.nama, { dasar: [...NAMA_DASAR], teori: [...NAMA_TEORI] });
      assert.ok([...o.dasar, ...o.teori].every(Number.isFinite));
      const satu = o.dasar.slice(IDX_DASAR.keluarga, IDX_DASAR.keluarga + FAMILIES.length);
      assert.equal(satu.reduce((a, b) => a + b, 0), 1);
      assert.equal(satu[FAMILIES.indexOf(fam)], 1);
    }
  }
  assert.equal(vektorGabungan({ dasar: [1, 2], teori: [3] }).join(), "1,2,3");
});

test("R_j, crowd_j, penyebut identik dengan duaLangkah mesin game", () => {
  const { m, dl } = masukanKeluarga(world, "pendidikan");
  const out = fiturFasilitas(m, dl);
  out.forEach((o, k) => {
    assert.equal(o.teori[IDX_TEORI.R], dl.R[k] ?? 0);
    assert.equal(o.teori[IDX_TEORI.crowd], dl.crowd[k] === null ? 0 : Math.min(CROWD_MAKS, dl.crowd[k] as number));
    assert.equal(o.teori[IDX_TEORI.penyebut], dl.penyebut[k]);
    assert.equal(o.dasar[IDX_DASAR.kapasitas], m.fasilitas[k].kapasitas);
  });
});

test("adjacency lebar (≥30 menit) dan sempit (t0) memberi R, crowd, A yang sama (kernel nol di luar t0)", () => {
  for (const fam of ["rth", "keselamatan", "pendidikan"] as Family[]) { // rth/keselamatan: t0 = 15 < 30
    const sempit = masukanKeluarga(world, fam, { lebar: false }), lebar = masukanKeluarga(world, fam, { lebar: true });
    assert.deepEqual(lebar.dl.R, sempit.dl.R);
    assert.deepEqual(lebar.dl.crowd, sempit.dl.crowd);
    assert.deepEqual(lebar.dl.A, sempit.dl.A);
    assert.deepEqual(lebar.dl.penyebut, sempit.dl.penyebut);
  }
});

test("penduduk per pita waktu cocok dengan hitung manual dan menjumlah ≤ penyebut tak berbobot", () => {
  const { m, dl } = masukanKeluarga(world, "pendidikan");
  const out = fiturFasilitas(m, dl);
  const pita: Array<[number, number]> = [[0, 5], [5, 10], [10, 20], [20, 30]];
  for (const k of [0, 5, 10]) {
    const manual = pita.map(([lo, hi], b) => {
      let s = 0;
      m.adj.forEach((row, z) => row.f.forEach((kk, n) => { const t = row.t[n]; if (kk === k && t >= lo && (t < hi || (b === 3 && t <= hi))) s += m.permintaan[z]; }));
      return s;
    });
    manual.forEach((v, b) => assert.ok(Math.abs(out[k].dasar[IDX_DASAR.pita + b] - v) < 1e-9, `pita ${b} fasilitas ${k}`));
  }
  // setiap zona dihitung di paling banyak satu pita per fasilitas
  const totalPita = out[0].dasar.slice(IDX_DASAR.pita, IDX_DASAR.pita + 4).reduce((a, b) => a + b, 0);
  let semua = 0;
  m.adj.forEach((row, z) => row.f.forEach((kk, n) => { if (kk === 0 && row.t[n] <= 30) semua += m.permintaan[z]; }));
  assert.ok(Math.abs(totalPita - semua) < 1e-9);
});

test("pesaing ≤ 10 menit dan tetangga terdekat dihitung dari F1 antar-fasilitas aktif", () => {
  const { m, dl } = masukanKeluarga(world, "pendidikan");
  const out = fiturFasilitas(m, dl);
  const t = (a: number, b: number) => waktuTempuhMenit(haversineKm(m.fasilitas[a].lon, m.fasilitas[a].lat, m.fasilitas[b].lon, m.fasilitas[b].lat), "motor", ASSUMPTIONS);
  for (const j of [0, 3, 7]) {
    let pesaing = 0, nn = BATAS_TETANGGA_MENIT;
    m.fasilitas.forEach((_, k) => { if (k !== j) { const x = t(j, k); if (x <= 10) pesaing++; if (x < nn) nn = x; } });
    assert.equal(out[j].dasar[IDX_DASAR.pesaing], pesaing);
    assert.ok(Math.abs(out[j].teori[IDX_TEORI.tetangga] - nn) < 1e-9);
  }
});

test("opsi.indeks menghitung subset identik dengan hitungan penuh", () => {
  const { m, dl } = masukanKeluarga(world, "kesehatan");
  const penuh = fiturFasilitas(m, dl);
  const sub = fiturFasilitas(m, dl, { indeks: [3, 1] });
  assert.deepEqual(sub[0].dasar, penuh[3].dasar);
  assert.deepEqual(sub[1].teori, penuh[1].teori);
  assert.equal(sub.length, 2);
});

test("kasus tepi: kapasitas 0 (tanpa NaN/Infinity, bukan pesaing), jam tak diketahui, penyebut 0", () => {
  const nol = masukanKeluarga(world, "pendidikan", { kapasitas: k => (k === 0 ? 0 : 300) });
  const out = fiturFasilitas(nol.m, nol.dl);
  assert.ok(out.every(o => [...o.dasar, ...o.teori].every(Number.isFinite)));
  assert.equal(out[0].teori[IDX_TEORI.R], 0);
  assert.ok(out[0].teori[IDX_TEORI.crowd] <= CROWD_MAKS && out[0].teori[IDX_TEORI.crowd] > 0, "crowd tak hingga dijepit");
  const tanpa0 = masukanKeluarga(world, "pendidikan", { kapasitas: k => (k === 0 ? 0 : 300) });
  const adaF0 = fiturFasilitas(tanpa0.m, tanpa0.dl)[1].dasar[IDX_DASAR.pesaing];
  const semuaAktif = masukanKeluarga(world, "pendidikan", { kapasitas: () => 300 });
  assert.ok(adaF0 <= fiturFasilitas(semuaAktif.m, semuaAktif.dl)[1].dasar[IDX_DASAR.pesaing], "fasilitas berkapasitas 0 tidak dihitung pesaing");

  // jam buka tidak menjadi fitur: ada atau tidak ada data jam, vektor fitur sama persis (data Kendal tak punya jam; fitur itu akan konstan 8)
  const denganJam = masukanKeluarga(world, "pendidikan");
  denganJam.m.fasilitas.forEach(f => { f.jam = [6, 20]; });
  const tanpaJam = masukanKeluarga(world, "pendidikan");
  tanpaJam.m.fasilitas.forEach(f => { delete f.jam; });
  assert.deepEqual(fiturFasilitas(denganJam.m, denganJam.dl), fiturFasilitas(tanpaJam.m, tanpaJam.dl));
  assert.ok(!NAMA_DASAR.some(n => /jam|durasi/i.test(n)), "tidak ada fitur nol-varians durasi jam");
  assert.ok(!GRUP_FITUR.some(g => /jam/i.test(g.nama)));
  assert.equal(DURASI_JAM_BAWAAN, 8);

  const kosongDemand = masukanKeluarga(world, "pendidikan", { demand: () => 0 });
  const o0 = fiturFasilitas(kosongDemand.m, kosongDemand.dl);
  assert.ok(o0.every(o => o.teori[IDX_TEORI.penyebut] === 0 && o.teori[IDX_TEORI.R] === 0 && o.teori[IDX_TEORI.crowd] === 0));
  assert.ok(o0.every(o => o.dasar.slice(IDX_DASAR.pita, IDX_DASAR.pita + 4).every(v => v === 0)));
});

test("satu-satunya fasilitas keluarga: tetangga = batas 60, pesaing 0", () => {
  const { m, dl } = masukanKeluarga(world, "transportasi"); // fixture: tepat 1 fasilitas
  assert.equal(m.fasilitas.length, 1);
  const [o] = fiturFasilitas(m, dl);
  assert.equal(o.teori[IDX_TEORI.tetangga], BATAS_TETANGGA_MENIT);
  assert.equal(o.dasar[IDX_DASAR.pesaing], 0);
  assert.ok([...o.dasar, ...o.teori].every(Number.isFinite));
});

test("kelompok fitur ablasi menutupi seluruh kolom tepat sekali", () => {
  const semua = GRUP_FITUR.flatMap(g => g.kolom).sort((a, b) => a - b);
  assert.deepEqual(semua, Array.from({ length: NAMA_DASAR.length + NAMA_TEORI.length }, (_, i) => i));
});
