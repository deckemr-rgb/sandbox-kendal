import test from "node:test";
import assert from "node:assert/strict";
import { ASSUMPTIONS } from "../parameter.ts";
import { haversineKm, waktuTempuhMenit } from "../rumus.ts";
import { bangunDataset } from "./dunia-sintetis.ts";
import { buatDuniaFixture } from "./fixture-dunia.ts";
import { RADIUS_FITUR_MENIT } from "./fitur.ts";
import {
  KANDIDAT_PENYANGGA_KM, MIN_FRAKSI_LATIH, PENYANGGA_KM_ACUAN, PENYANGGA_KM_MAKS,
  atomKecamatan, blokSpasial, blokTerdekat, geometriDataset, himpunanPenyangga, hitungJarakKeBlok, jarakLurusKm, jarakPartisi, kekompakanPartisi, pilihPenyangga, retensiPenyangga, sudutPutar,
  type AtomKecamatan, type GeometriDataset, type TitikKm,
} from "./lipatan-spasial.ts";

// ---- penyangga turunan parameter dunia ----

test("jarakLurusKm: kebalikan F1 (waktu tempuh); penyangga acuan = jangkauan fitur 30 menit pada moda motor ≈ 8,97 km, bukan angka yang dipilih menurut hasil", () => {
  for (const mode of ["jalan", "motor", "mobil", "angkutan"] as const) for (const menit of [10, 30, 45, 60]) {
    const d = jarakLurusKm(menit, mode);
    if (menit >= ASSUMPTIONS.waktuAksesMenit[mode]) assert.ok(Math.abs(waktuTempuhMenit(d, mode, ASSUMPTIONS) - menit) < 1e-9, `${mode} ${menit} menit`);
  }
  assert.equal(jarakLurusKm(0), 0);
  assert.equal(jarakLurusKm(1), 0, "waktu di bawah waktu akses → 0 km, tak negatif");
  assert.ok(Math.abs(PENYANGGA_KM_ACUAN - (28 * 25) / (60 * 1.3)) < 1e-12);
  assert.equal(PENYANGGA_KM_ACUAN, jarakLurusKm(RADIUS_FITUR_MENIT, "motor"));
  assert.ok(PENYANGGA_KM_ACUAN > 8.9 && PENYANGGA_KM_ACUAN < 9.0);
  assert.equal(PENYANGGA_KM_MAKS, 9);
  assert.deepEqual([...KANDIDAT_PENYANGGA_KM], [0, 1.5, 3, 4.5, 6, 7.5, 9]);
  assert.equal(MIN_FRAKSI_LATIH, 0.2);
  // jangkauan pilihan generator (60 menit) jauh lebih lebar daripada jangkauan fitur
  assert.ok(jarakLurusKm(60) > 2 * PENYANGGA_KM_ACUAN - 0.5);
});

// ---- blok spasial ----

/** Kisi n × n kecamatan berjarak 6 km dengan sedikit simpangan deterministik (tanpa simpangan, koordinat kembar membuat garis pemisah melewati titik, dan "kotak pembatas" saling menyentuh); bobot bisa diatur. */
function kisi(n: number, bobot: (i: number, j: number) => number = () => 10): AtomKecamatan[] {
  const hasil: AtomKecamatan[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) hasil.push({ id: `k${String(i).padStart(2, "0")}${String(j).padStart(2, "0")}`, x: 6 * i + 0.013 * ((i * 5 + j * 3) % 7), y: 6 * j + 0.017 * ((i * 3 + j * 5) % 7), bobot: bobot(i, j) });
  return hasil;
}

test("blokSpasial: kisi 4 × 4 berbobot sama menjadi empat kuadran 2 × 2 (menyatu dan seimbang)", () => {
  const atom = kisi(4);
  const peta = blokSpasial(atom, 4);
  assert.equal(peta.size, 16);
  const blok = new Map<number, AtomKecamatan[]>();
  for (const a of atom) { const e = peta.get(a.id) as number; blok.set(e, [...(blok.get(e) ?? []), a]); }
  assert.equal(blok.size, 4);
  for (const [, b] of blok) {
    assert.equal(b.length, 4);
    const lebarX = Math.max(...b.map(a => a.x)) - Math.min(...b.map(a => a.x)), lebarY = Math.max(...b.map(a => a.y)) - Math.min(...b.map(a => a.y));
    assert.ok(lebarX < 6.5 && lebarY < 6.5, `kuadran 2 × 2 yang rapat, bukan potongan tersebar (${lebarX.toFixed(2)} × ${lebarY.toFixed(2)})`);
  }
});

test("blokSpasial: tiap blok tak kosong, semua kecamatan terpakai, bobot kira-kira seimbang; tak bergantung urutan masukan; deterministik", () => {
  const atom = kisi(5, (i, j) => 1 + ((i * 7 + j * 3) % 5)); // bobot 1..5
  for (const nBlok of [2, 3, 5, 7]) {
    const peta = blokSpasial(atom, nBlok);
    assert.equal(peta.size, atom.length);
    const jumlah = new Array<number>(nBlok).fill(0), bobot = new Array<number>(nBlok).fill(0);
    for (const a of atom) { const e = peta.get(a.id) as number; assert.ok(e >= 0 && e < nBlok); jumlah[e]++; bobot[e] += a.bobot; }
    assert.ok(jumlah.every(v => v >= 1), `semua ${nBlok} blok terisi`);
    const total = bobot.reduce((a, b) => a + b, 0);
    assert.ok(Math.max(...bobot) <= 1.8 * (total / nBlok), `bobot blok seimbang (maks ${Math.max(...bobot)} dari rata-rata ${total / nBlok})`);
    const terbalik = blokSpasial([...atom].reverse(), nBlok);
    assert.deepEqual([...terbalik].sort(), [...peta].sort(), "urutan masukan tak memengaruhi hasil");
    assert.deepEqual([...blokSpasial(atom, nBlok)], [...peta]);
  }
  assert.throws(() => blokSpasial(atom.slice(0, 3), 5), /kecamatan kurang/);
  assert.throws(() => blokSpasial(atom, 0), /minimal 1/);
  assert.deepEqual([...new Set(blokSpasial(atom, 1).values())], [0]);
});

test("blokSpasial: dua blok mana pun terpisah oleh garis lurus sejajar sumbu pada partisi kanonik (kotak pembatas tak menimpa); putaran menghasilkan partisi lain yang tetap rapat", () => {
  const atom = kisi(6, (i, j) => 1 + ((i + 2 * j) % 3));
  const geo = geometriSintetis(atom, []);
  const peta = blokSpasial(atom, 5);
  const kk = kekompakanPartisi(geo, peta, 5);
  assert.equal(kk.pasanganKotakTumpangTindih, 0, "partisi kanonik: kotak pembatas pusat kecamatan saling lepas");
  assert.equal(kk.semuaMenyatu, true);
  const kunci = (p: Map<string, number>) => { const g = Array.from({ length: 5 }, () => [] as string[]); for (const [k, e] of p) g[e].push(k); return g.map(x => x.sort().join(",")).sort().join("|"); };
  const putar = [20261213, 20261214, 20261215, 20261216].map(b => blokSpasial(atom, 5, sudutPutar(b)));
  const kunciSemua = new Set([kunci(peta), ...putar.map(kunci)]);
  assert.ok(kunciSemua.size >= 3, `putaran menghasilkan partisi berbeda (${kunciSemua.size} dari 5)`);
  for (const p of putar) {
    assert.equal(p.size, atom.length);
    const kp = kekompakanPartisi(geo, p, 5);
    // blok pada partisi yang diputar tetap kompak: diameter jauh di bawah diameter seluruh kisi
    assert.ok(kp.diameterRataKm < 0.8 * Math.hypot(30, 30), `diameter rata-rata ${kp.diameterRataKm}`);
  }
  for (const b of [1, 2, 3, 99, 123456]) { const t = sudutPutar(b); assert.ok(t >= 0 && t < Math.PI / 2); assert.equal(sudutPutar(b), t); }
});

test("jarakPartisi: 0 untuk partisi identik (tak peduli penomoran), simetris, sama sekali berbeda > 0; syarat ulangan JARAK_PARTISI_MIN", () => {
  const a = new Map([["a", 0], ["b", 0], ["c", 1], ["d", 1]]);
  const b = new Map([["a", 1], ["b", 1], ["c", 0], ["d", 0]]);
  const c = new Map([["a", 0], ["b", 1], ["c", 0], ["d", 1]]);
  assert.equal(jarakPartisi(a, a), 0);
  assert.equal(jarakPartisi(a, b), 0, "penomoran lipatan tak berarti");
  assert.equal(jarakPartisi(a, c), jarakPartisi(c, a));
  assert.ok(jarakPartisi(a, c) > 0.5);
  assert.equal(jarakPartisi(new Map(), new Map()), 0);
});

// ---- penyangga ----

/** Geometri buatan: kecamatan dengan zona dan fasilitas pada koordinat km yang ditentukan. */
function geometriSintetis(atom: AtomKecamatan[], fasilitas: Array<{ kunci: string; kec: string; x: number; y: number }>): GeometriDataset {
  const geo: GeometriDataset = { pusat: new Map(), zona: new Map(), titik: new Map(), fasilitas: new Map() };
  for (const a of atom) {
    geo.pusat.set(a.id, { x: a.x, y: a.y });
    const zona: TitikKm[] = [{ x: a.x - 1, y: a.y }, { x: a.x + 1, y: a.y }, { x: a.x, y: a.y - 1 }, { x: a.x, y: a.y + 1 }];
    geo.zona.set(a.id, zona); geo.titik.set(a.id, [...zona]);
  }
  for (const f of fasilitas) { geo.fasilitas.set(f.kunci, { x: f.x, y: f.y, kecamatanId: f.kec }); geo.titik.get(f.kec)?.push({ x: f.x, y: f.y }); }
  return geo;
}

test("penyangga: jarak ke blok = jarak terdekat ke titik blok mana pun; batas tegas (< km); fasilitas blok sendiri dan km = 0 tak masuk himpunan", () => {
  const atom: AtomKecamatan[] = [{ id: "A", x: 0, y: 0, bobot: 1 }, { id: "B", x: 100, y: 0, bobot: 1 }, { id: "C", x: 200, y: 0, bobot: 1 }];
  // titik blok A: zona (−1,0), (1,0), (0,−1), (0,1) dan fasilitas di (0,0); fasilitas lain berjarak tepat 3 km dari titik terdekat (1,0)
  const fas = [
    { kunci: "x|a1", kec: "A", x: 0, y: 0 },
    { kunci: "x|b1", kec: "B", x: 4, y: 0 },      // 3 km dari (1,0)
    { kunci: "x|b2", kec: "B", x: 5.5, y: 0 },    // 4,5 km
    { kunci: "x|c1", kec: "C", x: 150, y: 0 },    // jauh
  ];
  const geo = geometriSintetis(atom, fas);
  const peta = new Map([["A", 0], ["B", 1], ["C", 2]]);
  const jb = hitungJarakKeBlok(geo, peta, 3);
  const idx = (k: string) => jb.kunci.indexOf(k);
  assert.deepEqual(jb.kunci, [...jb.kunci].sort());
  assert.equal(jb.jarak[0][idx("x|a1")], 0);
  assert.ok(Math.abs(jb.jarak[0][idx("x|b1")] - 3) < 1e-12);
  assert.ok(Math.abs(jb.jarak[0][idx("x|b2")] - 4.5) < 1e-12);
  assert.deepEqual([...himpunanPenyangga(jb, 0, 3)], [], "tepat 3 km bukan < 3 km");
  assert.deepEqual([...himpunanPenyangga(jb, 0, 3.0001)], ["x|b1"]);
  assert.deepEqual([...himpunanPenyangga(jb, 0, 5)].sort(), ["x|b1", "x|b2"]);
  assert.ok(!himpunanPenyangga(jb, 0, 1000).has("x|a1"), "fasilitas blok sendiri tak masuk penyangga (sudah di luar latih karena blok uji)");
  assert.equal(himpunanPenyangga(jb, 0, 0).size, 0);
  assert.equal(himpunanPenyangga(jb, 0, -1).size, 0);
});

test("retensi dan pilihPenyangga: retensi tak naik bila penyangga membesar; pilihan = nilai terbesar di kisi yang masih memenuhi minFraksi; murni geometri", () => {
  // 6 kecamatan sebaris, jarak 6 km; 10 fasilitas di tiap pusat
  const atom: AtomKecamatan[] = Array.from({ length: 6 }, (_, i) => ({ id: `K${i}`, x: 6 * i, y: 0, bobot: 10 }));
  const fas = atom.flatMap(a => Array.from({ length: 10 }, (_, j) => ({ kunci: `x|${a.id}-${j}`, kec: a.id, x: a.x + (j % 3) * 0.1, y: a.y })));
  const geo = geometriSintetis(atom, fas);
  const peta = blokSpasial(atom, 3);
  const jb = hitungJarakKeBlok(geo, peta, 3);
  const tabel = [...KANDIDAT_PENYANGGA_KM].map(km => retensiPenyangga(jb, 3, km));
  for (let i = 1; i < tabel.length; i++) { assert.ok(tabel[i].fraksiMin <= tabel[i - 1].fraksiMin + 1e-12, `retensi min tak naik di ${tabel[i].km} km`); assert.ok(tabel[i].fraksiMedian <= tabel[i - 1].fraksiMedian + 1e-12); }
  assert.equal(tabel[0].nFasilitasTotal, 60);
  assert.equal(tabel[0].nFasilitasMin, 20, "tanpa penyangga: sisa = 60 − 2 blok × 20");
  assert.equal(tabel[0].fraksiMin, 1 / 3);
  const p0 = pilihPenyangga(jb, 3, { minFraksi: 0 });
  assert.equal(p0.km, KANDIDAT_PENYANGGA_KM[KANDIDAT_PENYANGGA_KM.length - 1], "tanpa syarat → kisi terbesar");
  assert.equal(pilihPenyangga(jb, 3, { minFraksi: 1 }).km, 0, "syarat mustahil → 0, bukan galat");
  const p = pilihPenyangga(jb, 3);
  assert.ok(p.km >= 0 && p.km <= PENYANGGA_KM_MAKS);
  const sisa = retensiPenyangga(jb, 3, p.km).fraksiMin;
  assert.ok(sisa >= MIN_FRAKSI_LATIH - 1e-12, "pilihan memenuhi syarat");
  const berikut = KANDIDAT_PENYANGGA_KM.find(k => k > p.km);
  if (berikut !== undefined) assert.ok(retensiPenyangga(jb, 3, berikut).fraksiMin < MIN_FRAKSI_LATIH, "nilai kisi berikutnya melanggar syarat");
  assert.deepEqual(pilihPenyangga(jb, 3), p, "deterministik");
});

test("blokTerdekat: pendamping model uji = blok yang pusat bobotnya paling dekat (bukan sekadar nomor berikutnya)", () => {
  const atom: AtomKecamatan[] = [{ id: "A", x: 0, y: 0, bobot: 1 }, { id: "B", x: 50, y: 0, bobot: 1 }, { id: "C", x: 52, y: 0, bobot: 1 }, { id: "D", x: 100, y: 0, bobot: 1 }];
  const geo = geometriSintetis(atom, []);
  const peta = new Map([["A", 0], ["B", 1], ["C", 2], ["D", 3]]);
  assert.deepEqual(blokTerdekat(geo, peta, 4), [1, 2, 1, 2]);
});

test("kekompakanPartisi: partisi serakah (kecamatan berjauhan satu lipatan) terdeteksi tak menyatu; blok spasial menyatu", () => {
  const atom = kisi(4);
  const geo = geometriSintetis(atom, []);
  const spasial = blokSpasial(atom, 4);
  const ks = kekompakanPartisi(geo, spasial, 4);
  assert.deepEqual(ks.komponen, [1, 1, 1, 1]); assert.equal(ks.semuaMenyatu, true); assert.equal(ks.pasanganKotakTumpangTindih, 0);
  // papan catur: tiap blok berisi kecamatan yang tak pernah bersebelahan
  const catur = new Map(atom.map(a => [a.id, (Number(a.id.slice(1, 3)) % 2) * 2 + (Number(a.id.slice(3, 5)) % 2)] as [string, number]));
  const kc = kekompakanPartisi(geo, catur, 4);
  assert.ok(kc.komponen.every(v => v >= 2), `papan catur terpecah: ${kc.komponen}`);
  assert.equal(kc.semuaMenyatu, false);
  assert.ok(kc.diameterRataKm > ks.diameterRataKm, "blok tersebar punya diameter lebih besar");
  assert.ok(kc.pasanganKotakTumpangTindih > 0);
});

// ---- geometri dataset (fixture) ----

const world = buatDuniaFixture();
const ds = bangunDataset(world);

test("geometriDataset (fixture): pusat tiap kecamatan di dalam kotak zonanya; setiap fasilitas bersampel punya posisi; jarak km konsisten dengan haversine (selisih < 0,5 %)", () => {
  const geo = geometriDataset(ds);
  const idKec = [...new Set(ds.sampel.map(s => s.kecamatanId))].sort();
  assert.deepEqual([...geo.pusat.keys()].sort(), idKec);
  for (const id of idKec) {
    const z = geo.zona.get(id) as TitikKm[];
    const p = geo.pusat.get(id) as TitikKm;
    assert.ok(p.x >= Math.min(...z.map(v => v.x)) - 1e-9 && p.x <= Math.max(...z.map(v => v.x)) + 1e-9);
    assert.ok(p.y >= Math.min(...z.map(v => v.y)) - 1e-9 && p.y <= Math.max(...z.map(v => v.y)) + 1e-9);
  }
  const kunciFas = new Set(ds.sampel.map(s => `${s.family}|${s.fasilitasId}`));
  assert.deepEqual([...geo.fasilitas.keys()].sort(), [...kunciFas].sort());
  const fas = world.facilities.slice(0, 12);
  const posisi = (id: string, family: string) => geo.fasilitas.get(`${family}|${id}`);
  let dicek = 0;
  for (let i = 0; i < fas.length; i++) for (let j = i + 1; j < fas.length; j++) {
    const a = posisi(fas[i].id, fas[i].family), b = posisi(fas[j].id, fas[j].family);
    if (!a || !b) continue;
    const planar = Math.hypot(a.x - b.x, a.y - b.y), bumi = haversineKm(fas[i].lon, fas[i].lat, fas[j].lon, fas[j].lat);
    if (bumi > 1) { assert.ok(Math.abs(planar - bumi) / bumi < 0.005, `${planar} vs ${bumi}`); dicek++; }
  }
  assert.ok(dicek >= 20, `pasangan diperiksa: ${dicek}`);
  // atomKecamatan menolak kecamatan tanpa koordinat, bukan menebak
  assert.throws(() => atomKecamatan([{ kecamatanId: "XX" }], geo), /tidak punya koordinat/);
  const atom = atomKecamatan(ds.sampel, geo);
  assert.equal(atom.reduce((a, v) => a + v.bobot, 0), ds.sampel.length);
});
