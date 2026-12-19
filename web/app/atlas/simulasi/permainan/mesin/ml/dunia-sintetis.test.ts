import test from "node:test";
import assert from "node:assert/strict";
import { FAMILIES } from "../jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "../parameter.ts";
import { bangunAdjacency, duaLangkah } from "../akses.ts";
import { BATAS_PAKAI, bangunDataset, bangkitkanParameter, fiturKontrafaktual, jepit, KONFIG_SINTETIS_BAWAAN, pemakaianDariV, permintaanGravitasi, rhoJangkarF8 } from "./dunia-sintetis.ts";
import { IDX_DASAR, IDX_TEORI, NAMA_DASAR, NAMA_TEORI } from "./fitur.ts";
import { buatDuniaFixture } from "./fixture-dunia.ts";

const world = buatDuniaFixture();
const ds = bangunDataset(world);

test("deterministik: dua kali bangun identik", () => {
  assert.equal(JSON.stringify(bangunDataset(world).sampel), JSON.stringify(ds.sampel));
  assert.equal(JSON.stringify(bangkitkanParameter(world, KONFIG_SINTETIS_BAWAAN)), JSON.stringify(bangkitkanParameter(world, KONFIG_SINTETIS_BAWAAN)));
});

test("jumlah sampel = fasilitas aktif × K; skenario 0 memakai kapasitas dunia apa adanya", () => {
  const K = KONFIG_SINTETIS_BAWAAN.nSkenario;
  assert.equal(K, 24);
  assert.equal(ds.ringkasan.nSampel, world.facilities.length * K);
  const dasar = ds.sampel.filter(s => s.skenario === 0);
  assert.equal(dasar.length, world.facilities.length);
  for (const s of dasar) {
    const f = world.facilities.find(x => x.id === s.fasilitasId)!;
    assert.equal(s.kapasitas, f.kapasitas);
    assert.equal(s.dasar[IDX_DASAR.kapasitas], f.kapasitas);
  }
  const per = new Map<string, number>();
  for (const s of ds.sampel) per.set(s.fasilitasId, (per.get(s.fasilitasId) ?? 0) + 1);
  assert.ok([...per.values()].every(v => v === K));
});

test("skenario gangguan: pengali kapasitas ≥ 0,5; permintaan dan jam bervariasi; dasar tanpa gangguan", () => {
  const ratio = ds.sampel.filter(s => s.skenario > 0).map(s => s.kapasitas / world.facilities.find(f => f.id === s.fasilitasId)!.kapasitas);
  assert.ok(Math.min(...ratio) >= 0.5 - 1e-9);
  assert.ok(Math.max(...ratio) > 1.5 && Math.min(...ratio) < 0.8, "rentang pengali terpakai");
  const pend = ds.sampel.filter(s => s.fasilitasId === "F001");
  const kap = new Set(pend.map(s => s.dasar[IDX_DASAR.kapasitas]));
  assert.ok(kap.size > 10, "kapasitas efektif (termasuk efek tambahan jam) bervariasi antar skenario");
  const demand = new Set(pend.map(s => s.teori[IDX_TEORI.penyebut]));
  assert.ok(demand.size > 10, "permintaan terbobot bervariasi antar skenario");
});

test("target: y ≥ 0 dan ≤ 1,1·(1+3sd); yTak ≥ 0; tak ada NaN", () => {
  const batas = BATAS_PAKAI * (1 + 3 * KONFIG_SINTETIS_BAWAAN.sdNoise) + 1e-9;
  for (const s of ds.sampel) {
    assert.ok(Number.isFinite(s.y) && s.y >= 0 && s.y <= batas, `y=${s.y}`);
    assert.ok(Number.isFinite(s.yTak) && s.yTak >= 0);
    assert.ok([...s.dasar, ...s.teori].every(Number.isFinite));
  }
  // campuran jenuh dan tak jenuh: benchmark tidak trivial
  const jenuh = ds.sampel.filter(s => s.y > 1.0).length / ds.sampel.length;
  assert.ok(jenuh > 0.05 && jenuh < 0.95, `bagian jenuh ${jenuh}`);
});

test("tidak ada kebocoran parameter tersembunyi ke fitur: mengubah prior tersembunyi mengubah y tetapi tidak fitur", () => {
  const lain = bangunDataset(world, { prior: { ...KONFIG_SINTETIS_BAWAAN.prior, alpha: [0.9, 0.95], skalaBeta: 0.9 } });
  assert.equal(lain.sampel.length, ds.sampel.length);
  let beda = 0;
  lain.sampel.forEach((s, i) => {
    assert.deepEqual(s.dasar, ds.sampel[i].dasar);
    assert.deepEqual(s.teori, ds.sampel[i].teori);
    assert.equal(s.kapasitas, ds.sampel[i].kapasitas);
    if (Math.abs(s.y - ds.sampel[i].y) > 1e-6) beda++;
  });
  assert.ok(beda > ds.sampel.length * 0.5, "prior tersembunyi memang mengubah target");
  for (const nama of [...NAMA_DASAR, ...NAMA_TEORI]) assert.ok(!/alpha|beta|hambatan|rho|gamma|^u$/i.test(nama), nama);
  // beban F8 hanya bergantung pada kebutuhan, kapasitas, dan jalan: sama persis walau prior tersembunyi berubah (bukan bocoran dan bukan kunci jawaban)
  lain.sampel.forEach((s, i) => assert.equal(s.beban, ds.sampel[i].beban));
  assert.deepEqual(Object.keys(ds.sampel[0]).sort(), ["beban", "dasar", "family", "fasilitasId", "kapasitas", "kecamatanId", "pendudukPerFasilitas", "skenario", "teori", "y", "yTak"]);
});

test("kebenaran gravitasi: konservasi permintaan dan monotonisitas pemakaian terhadap kapasitas (tanpa noise)", () => {
  const p = FAMILY_PARAMS.pendidikan;
  const idx: number[] = [];
  world.facilities.forEach((f, i) => { if (f.family === "pendidikan") idx.push(i); });
  const fas = idx.map(i => world.facilities[i]);
  const adj = bangunAdjacency(world, fas, idx, p.modeBawaan, 60, ASSUMPTIONS);
  const D = world.zones.map(z => z.penduduk * p.bagianSasaran);
  const C = fas.map(f => f.kapasitas), H = fas.map(() => 8);
  const b = world.zones.map(() => 1);
  const param = { alpha: 0.6, gamma: 0.3, betaStar: 12 };
  const V = permintaanGravitasi({ adj, D, C, H, hambatanZona: b, ...param });
  const tercakup = D.reduce((s, d, z) => s + (adj[z].f.length ? d : 0), 0);
  assert.ok(Math.abs(V.reduce((a, c) => a + c, 0) - tercakup) < 1e-6 * tercakup, "Σ V = permintaan zona yang punya pilihan");
  for (const j of [0, 4, 9, 15]) {
    let sebelum = -Infinity;
    for (const m of [0.5, 0.8, 1, 1.5, 2, 3]) {
      const C2 = C.slice(); C2[j] = C[j] * m;
      const Vj = permintaanGravitasi({ adj, D, C: C2, H, hambatanZona: b, ...param })[j];
      const O = pemakaianDariV(Vj, C2[j], 0).O;
      assert.ok(O >= sebelum - 1e-9, `fasilitas ${j}: pemakaian turun saat kapasitas naik`);
      sebelum = O;
    }
  }
});

test("pemakaianDariV: batas 1,1·C, tak-terlayani = max(0, V−C), noise multiplikatif", () => {
  assert.deepEqual(pemakaianDariV(50, 100, 0), { O: 50, U: 0 });
  const jenuh = pemakaianDariV(500, 100, 0);
  assert.ok(Math.abs(jenuh.O - 110) < 1e-9 && jenuh.U === 400);
  assert.ok(Math.abs(pemakaianDariV(500, 100, 0.02).O - 112.2) < 1e-9);
  assert.equal(pemakaianDariV(105, 100, 0).U, 5);
  assert.equal(pemakaianDariV(0, 100, 0).O, 0);
});

test("kapasitas 0 dikecualikan dari sampel dan dilaporkan; satu fasilitas tetap diproses", () => {
  const w = buatDuniaFixture();
  w.facilities[0] = { ...w.facilities[0], kapasitas: 0 };
  const d = bangunDataset(w, { nSkenario: 4 });
  assert.ok(!d.sampel.some(s => s.fasilitasId === w.facilities[0].id));
  assert.equal(d.ringkasan.perKeluarga[w.facilities[0].family]!.dikecualikanKapasitasNol, 1);
  assert.ok(d.sampel.every(s => Number.isFinite(s.y)));
  // satu fasilitas saja di seluruh dunia
  const satu = buatDuniaFixture();
  satu.facilities = satu.facilities.filter(f => f.family === "transportasi");
  const d1 = bangunDataset(satu, { nSkenario: 6 });
  assert.equal(d1.sampel.length, 6);
  assert.ok(d1.sampel.every(s => Number.isFinite(s.y) && s.y >= 0));
  assert.throws(() => bangunDataset(world, { nSkenario: 0 }), /nSkenario/);
});

test("parameter tersembunyi: ada untuk keluarga berdata, u terkalibrasi (ρ·ΣC = ΣV skenario dasar)", () => {
  for (const f of FAMILIES) {
    const k = ds.parameter.keluarga[f];
    if (!world.facilities.some(x => x.family === f)) { assert.equal(k, undefined); continue; }
    const [lo, hi] = KONFIG_SINTETIS_BAWAAN.prior.rhoJepit;
    assert.ok(k && k.alpha >= 0.4 && k.alpha <= 0.8 && k.rho >= lo - 1e-12 && k.rho <= hi + 1e-12 && k.u > 0 && k.betaStar > 0);
    assert.ok(Math.abs(k.rho - jepit(k.rhoJangkar * k.jitterRho, [lo, hi])) < 1e-12, `ρ = jepit(jangkar × jitter) untuk ${f}`);
    assert.ok(k.rhoJangkar > 0 && k.jitterRho > 0);
  }
  assert.equal(Object.keys(ds.parameter.hambatanKecamatan).length, 6);
});

test("kontrafaktual: pengali 1 = fitur skenario dasar; pengali 2 menggandakan C dan R, menyetengahkan crowd", () => {
  const s0 = ds.sampel.find(s => s.skenario === 0 && s.family === "pendidikan" && s.fasilitasId === "F003")!;
  const a = fiturKontrafaktual(ds, "pendidikan", "F003", 1);
  assert.deepEqual(a.dasar, s0.dasar);
  assert.deepEqual(a.teori, s0.teori);
  const b = fiturKontrafaktual(ds, "pendidikan", "F003", 2);
  assert.equal(b.kapasitas, 2 * s0.kapasitas);
  assert.ok(Math.abs(b.teori[IDX_TEORI.R] - 2 * s0.teori[IDX_TEORI.R]) < 1e-9 * Math.max(1, s0.teori[IDX_TEORI.R]));
  assert.ok(Math.abs(b.teori[IDX_TEORI.crowd] - s0.teori[IDX_TEORI.crowd] / 2) < 1e-9);
  assert.equal(b.teori[IDX_TEORI.penyebut], s0.teori[IDX_TEORI.penyebut]);
  assert.throws(() => fiturKontrafaktual(ds, "pendidikan", "TIDAK-ADA", 1), /tidak ada/);
  assert.throws(() => fiturKontrafaktual(ds, "utilitas", "F003", 1), /tidak ada/);
});

test("rhoJangkarF8: τ·ΣD tercakup / ΣC (hitungan tangan), zona tanpa fasilitas terjangkau tidak dihitung", () => {
  // 3 zona, 2 fasilitas, kernel step: zona 0 dan 1 dapat mencapai keduanya, zona 2 tidak mencapai siapa pun
  const adj = [{ f: [0, 1], t: [5, 8], tMin: 5 }, { f: [0, 1], t: [6, 3], tMin: 3 }, { f: [], t: [], tMin: Infinity }];
  const D = [100, 50, 400], C = [30, 20];
  // Σ_j C_j·beban_j = ΣD tercakup = 150; ΣC = 50; ρ̂ = τ·150/50
  assert.ok(Math.abs(rhoJangkarF8(D, C, adj, { tipe: "step", t0Min: 20 }, 0.5) - 1.5) < 1e-12);
  // kapasitas ×2 → jangkar separuh; kebutuhan ×2 → jangkar dua kali (linear)
  assert.ok(Math.abs(rhoJangkarF8(D, C.map(c => 2 * c), adj, { tipe: "step", t0Min: 20 }, 0.5) - 0.75) < 1e-12);
  assert.ok(Math.abs(rhoJangkarF8(D.map(d => 2 * d), C, adj, { tipe: "step", t0Min: 20 }, 0.5) - 3) < 1e-12);
  // fasilitas berkapasitas 0 tidak masuk penyebut
  assert.ok(Math.abs(rhoJangkarF8(D, [30, 0], adj, { tipe: "step", t0Min: 20 }, 0.5) - 0.5 * 150 / 30) < 1e-12);
  assert.equal(rhoJangkarF8(D, [0, 0], adj, { tipe: "step", t0Min: 20 }, 0.5), 0);
});

test("tingkat pemakaian benchmark mengikuti kebutuhan/kapasitas dunia: kapasitas ×2 satu keluarga → jangkar ½, bukan acak", () => {
  const w2 = buatDuniaFixture();
  w2.facilities = w2.facilities.map(f => (f.family === "pendidikan" ? { ...f, kapasitas: f.kapasitas * 2 } : f));
  const d2 = bangunDataset(w2);
  const a = ds.parameter.keluarga.pendidikan!, b = d2.parameter.keluarga.pendidikan!;
  assert.ok(Math.abs(b.rhoJangkar / a.rhoJangkar - 0.5) < 1e-9, `${b.rhoJangkar} vs ${a.rhoJangkar}`);
  // jitter tersembunyi tidak bergantung pada dunia (hanya benih dan keluarga)
  assert.equal(a.jitterRho, b.jitterRho);
  // keluarga lain tidak berubah
  assert.equal(ds.parameter.keluarga.kesehatan!.rhoJangkar, d2.parameter.keluarga.kesehatan!.rhoJangkar);
});

test("ρ, jitter, dan pengali skenario tidak bocor ke fitur: mengubah sdLogRho mengubah y tetapi tidak fitur/kapasitas", () => {
  const lain = bangunDataset(world, { prior: { ...KONFIG_SINTETIS_BAWAAN.prior, sdLogRho: 0.4, rhoJepit: [0.5, 1.2], sdLogRhoSkenario: 0.2 } });
  let beda = 0;
  lain.sampel.forEach((s, i) => {
    assert.deepEqual(s.dasar, ds.sampel[i].dasar);
    assert.deepEqual(s.teori, ds.sampel[i].teori);
    if (Math.abs(s.y - ds.sampel[i].y) > 1e-6) beda++;
  });
  assert.ok(beda > ds.sampel.length * 0.3, "tingkat tersembunyi memang mengubah target");
  // pengali per skenario hanya berlaku pada skenario gangguan: skenario 0 memakai tepat ρ_f
  for (const f of FAMILIES) {
    const k = lain.parameter.keluarga[f]; if (!k) continue;
    assert.ok(k.rho >= 0.5 - 1e-12 && k.rho <= 1.2 + 1e-12);
  }
});

test("beban F8 tersimpan per sampel: skenario dasar = beban duaLangkah pada kapasitas dan kebutuhan dunia; kontrafaktual ikut membawa beban", () => {
  for (const f of FAMILIES) {
    const c = ds.konteks[f];
    if (!c) continue;
    const m = c.masukan;
    const dl = duaLangkah(m.permintaan, m.fasilitas.map(x => x.kapasitas), m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
    for (const s of ds.sampel.filter(x => x.family === f && x.skenario === 0)) {
      const j: number = c.indeksLokal.get(s.fasilitasId)!;
      assert.equal(s.beban, dl.beban[j], `${f}/${s.fasilitasId}`);
    }
  }
  const s0 = ds.sampel.find(s => s.skenario === 0 && s.beban !== null)!;
  const kf1 = fiturKontrafaktual(ds, s0.family, s0.fasilitasId, 1);
  assert.equal(kf1.beban, s0.beban, "pengali 1 = skenario dasar");
  const kf2 = fiturKontrafaktual(ds, s0.family, s0.fasilitasId, 2);
  assert.ok(kf2.beban !== null && kf2.beban < (s0.beban as number), "kapasitas dua kali lipat → beban per kapasitas turun");
  // beban bukan fitur model: tidak ada di vektor fitur
  assert.ok(![...NAMA_DASAR, ...NAMA_TEORI].includes("beban"));
});
