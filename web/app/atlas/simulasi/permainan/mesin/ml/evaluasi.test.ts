import test from "node:test";
import assert from "node:assert/strict";
import { FAMILIES } from "../jenis.ts";
import { buatAcak } from "./acak.ts";
import { bangunDataset, BATAS_PAKAI, type Dataset } from "./dunia-sintetis.ts";
import { bagiFinal, bagiFold, hitungMetrik, jalankanEvaluasi, keluargaKuantilSendiri, kunciPartisi, putuskanPromosiSemua, tetapkanLipatanKecamatan, METODE_EVAL } from "./evaluasi.ts";
import { f8Teralokasi, f8TeralokasiTak } from "./pembanding.ts";
import { ALPHA_KONFORMAL } from "./konstanta.ts";
import { FAMILY_PARAMS } from "../parameter.ts";
import { carikBenihPartisiBerbeda } from "./latih.ts";
import { buatDuniaFixture } from "./fixture-dunia.ts";
import { haversineKm } from "../rumus.ts";
import { JARAK_PARTISI_MIN, MIN_FRAKSI_LATIH, blokTerdekat, geometriDataset, himpunanPenyangga, hitungJarakKeBlok, jarakPartisi, kekompakanPartisi, pilihPenyangga } from "./lipatan-spasial.ts";

const world = buatDuniaFixture();
const zonaKec = new Map(world.zones.map(z => [z.id, z.kecamatanId]));
const ds = bangunDataset(world);
const idFasZona = new Map(world.facilities.map(f => [f.id, f.zoneId]));

test("lipatan: latih, kalibrasi, uji saling lepas dan menutupi semua sampel", () => {
  const folds = bagiFold(ds.sampel, 5, 1);
  assert.equal(folds.length, 5);
  const jumlahUji = new Array<number>(ds.sampel.length).fill(0);
  for (const f of folds) {
    const a = new Set(f.latih), b = new Set(f.kalibrasi), c = new Set(f.uji);
    assert.equal(a.size + b.size + c.size, ds.sampel.length);
    for (const i of c) { assert.ok(!a.has(i) && !b.has(i)); jumlahUji[i]++; }
    for (const i of b) assert.ok(!a.has(i));
    assert.ok(f.uji.length > 0 && f.kalibrasi.length > 0 && f.latih.length > 0);
  }
  assert.ok(jumlahUji.every(v => v === 1), "tiap sampel jadi uji tepat sekali");
});

test("tanpa kebocoran: tidak ada fasilitas, kecamatan, atau zona sama di latih, kalibrasi, dan uji", () => {
  for (const f of bagiFold(ds.sampel, 5, 1)) {
    const peran = { latih: f.latih, kalibrasi: f.kalibrasi, uji: f.uji };
    const fas = Object.fromEntries(Object.entries(peran).map(([k, idx]) => [k, new Set(idx.map(i => ds.sampel[i].fasilitasId))]));
    const kec = Object.fromEntries(Object.entries(peran).map(([k, idx]) => [k, new Set(idx.map(i => ds.sampel[i].kecamatanId))]));
    const zona = Object.fromEntries(Object.entries(peran).map(([k, idx]) => [k, new Set(idx.map(i => idFasZona.get(ds.sampel[i].fasilitasId) as string))]));
    const pasangan: Array<[string, string]> = [["latih", "uji"], ["latih", "kalibrasi"], ["kalibrasi", "uji"]];
    for (const [a, b] of pasangan) {
      for (const himpunan of [fas, kec, zona]) assert.equal([...himpunan[a]].filter(x => himpunan[b].has(x)).length, 0, `${a}/${b} berbagi`);
    }
    // zona-zona satu kecamatan tidak terbagi: kecamatan zona fasilitas latih ∩ kecamatan zona fasilitas uji = ∅
    const kecZonaLatih = new Set([...zona.latih].map(z => zonaKec.get(z)));
    for (const z of zona.uji) assert.ok(!kecZonaLatih.has(zonaKec.get(z)), "zona uji berkecamatan sama dengan zona latih");
  }
});

test("semua sampel (semua skenario) satu fasilitas ada di lipatan yang sama", () => {
  const peta = tetapkanLipatanKecamatan(ds.sampel, 5, 1);
  const lipatanPerFasilitas = new Map<string, Set<number>>();
  for (const s of ds.sampel) {
    const k = `${s.family}|${s.fasilitasId}`;
    const set = lipatanPerFasilitas.get(k) ?? new Set<number>();
    set.add(peta.get(s.kecamatanId) as number);
    lipatanPerFasilitas.set(k, set);
  }
  assert.ok([...lipatanPerFasilitas.values()].every(s => s.size === 1));
  assert.equal(new Set(peta.values()).size, 5, "kelima lipatan terisi");
});

test("pembagian deterministik; bagiFinal menyisihkan lipatan 0 sebagai kalibrasi terpisah", () => {
  assert.deepEqual(bagiFold(ds.sampel, 5, 1), bagiFold(ds.sampel, 5, 1));
  const fin = bagiFinal(ds.sampel, 5, 1);
  assert.equal(fin.latih.length + fin.kalibrasi.length, ds.sampel.length);
  const kecKal = new Set(fin.kalibrasi.map(i => ds.sampel[i].kecamatanId));
  assert.ok(fin.latih.every(i => !kecKal.has(ds.sampel[i].kecamatanId)));
});

test("kasus tepi pembagian: kecamatan kurang dan lipatan < 3 ditolak", () => {
  const tiga = [{ kecamatanId: "a" }, { kecamatanId: "b" }, { kecamatanId: "c" }];
  assert.throws(() => bagiFold(tiga, 5, 1), /kecamatan kurang/);
  assert.throws(() => bagiFold(tiga, 2, 1), /minimal 3/);
  assert.equal(bagiFold(tiga, 3, 1).length, 3);
  assert.throws(() => bagiFold([], 3, 1), /kecamatan kurang/);
});

test("metrik: MAE, RMSE, cakupan dihitung benar pada angka tangan", () => {
  const m = hitungMetrik([1, 2, 3], [1, 1, 5], [0.5, 1, 2]);
  assert.equal(m.n, 3);
  assert.equal(m.mae, 1);
  assert.ok(Math.abs(m.rmse - Math.sqrt(5 / 3)) < 1e-12);
  assert.equal(m.cakupan, 1);
  assert.ok(Math.abs((m.lebarRata as number) - 7 / 3) < 1e-12); // lebar: [0,5; 1,5]=1, [0 (dijepit dari 0); 2]=2, [3; 7]=4
  assert.equal(hitungMetrik([1, 2, 3], [1, 1, 5], [0.5, 0.5, 0.5]).cakupan, 1 / 3);
  assert.ok(Number.isNaN(hitungMetrik([], []).mae));
  assert.equal(hitungMetrik([1], [1]).cakupan, null);
});

// Satu evaluasi lengkap pada fixture dipakai bersama beberapa pemeriksaan.
const h = jalankanEvaluasi(ds, { ablasi: true });

test("evaluasi: struktur lengkap, jumlah sampel konsisten, deterministik", () => {
  assert.equal(h.nSampel, ds.sampel.length);
  assert.equal(h.lipatan.length, 5);
  assert.equal(h.lipatan.reduce((s, l) => s + l.nUji, 0), ds.sampel.length);
  let n = 0;
  for (const f of FAMILIES) { const k = h.perKeluarga[f]; if (k) n += k.nSampel; }
  assert.equal(n, ds.sampel.length);
  for (const m of METODE_EVAL) {
    assert.equal(h.keseluruhan[m].n, ds.sampel.length);
    assert.ok(Number.isFinite(h.keseluruhan[m].mae) && Number.isFinite(h.keseluruhan[m].rmse));
    assert.ok((h.keseluruhan[m].cakupan as number) >= 0 && (h.keseluruhan[m].cakupan as number) <= 1);
  }
  const lagi = jalankanEvaluasi(ds, { ablasi: false });
  assert.deepEqual(lagi.keseluruhan, h.keseluruhan);
  assert.deepEqual(lagi.monotonisitas, h.monotonisitas);
  assert.equal(lagi.ablasi, null);
});

test("evaluasi: MAE keseluruhan sama dengan hitung ulang dari prediksi luar-lipatan; RMSE ≥ MAE", () => {
  for (const m of METODE_EVAL) {
    const p = h.mentah.prediksiY[m];
    let a = 0;
    for (let i = 0; i < p.length; i++) a += Math.abs(h.mentah.y[i] - p[i]);
    assert.ok(Math.abs(a / p.length - h.keseluruhan[m].mae) < 1e-12);
    assert.ok(h.keseluruhan[m].rmse >= h.keseluruhan[m].mae - 1e-12);
  }
  assert.ok(Array.from(h.mentah.lipatanUji).every(v => v >= 0 && v < 5));
});

test("evaluasi: GBDT lebih baik daripada prediktor rata-rata konstan (bukan sekadar menebak)", () => {
  const y = h.mentah.y;
  const rerata = Array.from(y).reduce((a, b) => a + b, 0) / y.length;
  const maeRerata = Array.from(y).reduce((a, v) => a + Math.abs(v - rerata), 0) / y.length;
  assert.ok(h.keseluruhan.gbdt_dasar_teori.mae < 0.95 * maeRerata, `${h.keseluruhan.gbdt_dasar_teori.mae} vs ${maeRerata}`);
});

test("kelayakan batas: semua prediksi dalam [0, 1,1], jumlah klip dilaporkan benar", () => {
  for (const m of METODE_EVAL) {
    const p = h.mentah.prediksiY[m];
    assert.ok(Array.from(p).every(v => v >= 0 && v <= BATAS_PAKAI + 1e-12), m);
    assert.equal(h.kelayakanBatas[m].nPrediksi, ds.sampel.length);
    assert.ok(h.kelayakanBatas[m].diklipAtas >= 0 && h.kelayakanBatas[m].diklipBawah >= 0);
  }
  // pembanding rasio penduduk (tanpa batas kapasitas) pasti melampaui 1,1 pada sebagian sampel; aturan ahli (min(1,·)) tidak
  assert.ok(h.kelayakanBatas.rasio_penduduk.diklipAtas > 0);
  assert.equal(h.kelayakanBatas.aturan_ahli.diklipAtas, 0);
});

test("monotonisitas: pembanding berbasis rumus tidak pernah turun; GBDT dilaporkan, bukan dijanjikan nol", () => {
  const t = h.monotonisitas.keseluruhan;
  assert.equal(t.aturan_ahli.turun, 0);
  assert.equal(t.rasio_penduduk.turun, 0);
  assert.equal(t.aturan_terkalibrasi.turun, 0);
  assert.equal(t.gbdt_dasar_teori.pasangan, h.nFasilitas * (h.konfig.pengaliMonotonisitas.length - 1));
  for (const m of METODE_EVAL) {
    assert.ok(t[m].persenTurun >= 0 && t[m].persenTurun <= 100);
    assert.equal(t[m].persenTurun, t[m].pasangan ? (100 * t[m].turun) / t[m].pasangan : 0);
  }
});

test("ablasi: satu baris per kelompok fitur, referensi = metode (4), tanpa-teori = metode (3)", () => {
  const a = h.ablasi!;
  assert.equal(a.hapusKelompok.length, 8);
  assert.equal(a.referensi.mae, h.keseluruhan.gbdt_dasar_teori.mae);
  assert.equal(a.tanpaTeori.mae, h.keseluruhan.gbdt_dasar.mae);
  for (const g of a.hapusKelompok) assert.ok(Math.abs(g.deltaMae - (g.metrik.mae - a.referensi.mae)) < 1e-12);
});

test("promosi fixture: keluarga n<20 berstatus data_kurang dan memakai aturan", () => {
  for (const f of FAMILIES) {
    const p = h.promosi[f];
    if (!p) continue;
    if (p.nFasilitas < 20) { assert.equal(p.status, "data_kurang"); assert.equal(p.sumber, "aturan"); assert.ok(p.alasan[0].includes("Data kurang")); }
    else assert.ok(["aturan", "dipromosikan"].includes(p.status));
  }
});

test("pemeriksaan kebocoran lewat label teracak: GBDT tidak lebih baik daripada rata-rata", () => {
  const r = buatAcak(5);
  const urut = r.kocok(Array.from({ length: ds.sampel.length }, (_, i) => i));
  const acak: Dataset = { ...ds, sampel: ds.sampel.map((s, i) => ({ ...s, y: ds.sampel[urut[i]].y, yTak: ds.sampel[urut[i]].yTak })) };
  const e = jalankanEvaluasi(acak, { ablasi: false, gbdt: { nPohon: 60 } });
  const y = e.mentah.y;
  const rerata = Array.from(y).reduce((a, b) => a + b, 0) / y.length;
  const maeRerata = Array.from(y).reduce((a, v) => a + Math.abs(v - rerata), 0) / y.length;
  assert.ok(e.keseluruhan.gbdt_dasar_teori.mae > 0.95 * maeRerata, `bocor? MAE ${e.keseluruhan.gbdt_dasar_teori.mae} vs rata-rata ${maeRerata}`);
});

test("keluargaKuantilSendiri: tepat keluarga dengan ≥ 20 fasilitas (bukan sekadar banyak sampel); satu aturan untuk validasi silang dan model akhir", () => {
  const sampel = [
    ...Array.from({ length: 20 }, (_, i) => ({ family: "pendidikan" as const, fasilitasId: `P${i}` })),
    ...Array.from({ length: 19 }, (_, i) => ({ family: "kesehatan" as const, fasilitasId: `K${i}` })),
    ...Array.from({ length: 500 }, () => ({ family: "rth" as const, fasilitasId: "R1" })), // banyak sampel, satu fasilitas
  ];
  assert.deepEqual([...keluargaKuantilSendiri(sampel)].sort(), ["pendidikan"]);
  assert.deepEqual([...keluargaKuantilSendiri(sampel, 19)].sort(), ["kesehatan", "pendidikan"]);
});

test("kuantil konformal validasi silang BERSARANG: keluarga besar punya kuantil sendiri; keluarga kecil konservatif (≥ kuantil global lipatan itu); q konstan per keluarga per lipatan", () => {
  const h = jalankanEvaluasi(ds, { ablasi: false });
  const bolehSendiri = keluargaKuantilSendiri(ds.sampel);
  assert.ok(bolehSendiri.has("pendidikan") && bolehSendiri.has("kesehatan") === false, "fixture: pendidikan 22 fasilitas, kesehatan 12");
  assert.equal(h.kalibrasiLipatan.length, h.konfig.nLipatan);
  const lip = h.mentah.lipatanUji;
  for (const m of METODE_EVAL) {
    h.kalibrasiLipatan.forEach((kal, l) => {
      assert.ok(Number.isFinite(kal[m].global.q) && kal[m].global.q > 0, `${m} lipatan ${l}: kuantil global hingga`);
      for (const f of FAMILIES) {
        const e = kal[m].perKelompok[f];
        assert.ok(e, `${m} lipatan ${l}: setiap keluarga punya entri (${f})`);
        assert.ok(Number.isFinite(e.q), `${m} lipatan ${l} ${f}: q hingga`);
        if (e.status === "tanpa_data") assert.equal(e.q, kal[m].global.q);
        else if (bolehSendiri.has(f)) assert.equal(e.status, "sendiri", `${f} berhak atas kuantil sendiri`);
        else { assert.equal(e.status, "konservatif", `${f} data kurang`); assert.ok(e.q >= kal[m].global.q, `${m} lipatan ${l} ${f}: konservatif tak pernah lebih sempit daripada global`); }
      }
    });
    // qY per sampel = kuantil lipatan uji sampel itu untuk keluarganya
    ds.sampel.forEach((s, i) => assert.equal(h.mentah.qY[m][i], h.kalibrasiLipatan[lip[i]][m].perKelompok[s.family]!.q, `${m} sampel ${i}`));
  }
  // kuantil sendiri keluarga besar memang berbeda dari global setidaknya pada satu lipatan (bukan salinan global)
  assert.ok(h.kalibrasiLipatan.some(kal => kal.gbdt_dasar.perKelompok.pendidikan!.q !== kal.gbdt_dasar.global.q));
});

test("kalibrasi bersarang: setiap lipatan memakai residu SEMUA lipatan lain (bukan satu lipatan); batas atas interval dari data di luar lipatan uji dan ≥ 1,1", () => {
  const h = jalankanEvaluasi(ds, { ablasi: false });
  const total = ds.sampel.length;
  h.lipatan.forEach(l => {
    assert.equal(l.nKalibrasiBersarang, total - l.nUji, `lipatan ${l.lipatan}: residu kalibrasi = semua sampel di luar lipatan uji`);
    assert.ok(l.nKalibrasiBersarang > l.nKalibrasi, "lebih banyak daripada satu lipatan kalibrasi lama");
    assert.ok(l.nFasilitasKalibrasi >= 4, "cukup fasilitas untuk kuantil hingga");
    assert.ok(l.batasAmati >= 1.1 - 1e-12 && l.batasAmati <= 1.5, `batas atas ${l.batasAmati}`);
    const diLuar = ds.sampel.filter((_, i) => h.mentah.lipatanUji[i] !== l.lipatan).reduce((m, s) => Math.max(m, s.y), 0);
    assert.ok(l.batasAmati >= diLuar - 1e-12 && l.batasAmati <= Math.max(1.1, diLuar) + 1e-3, `batas atas lipatan ${l.lipatan} = maksimum y di luar lipatan (dibulatkan ke atas): ${l.batasAmati} vs ${diLuar}`);
  });
  ds.sampel.forEach((s, i) => assert.equal(h.mentah.batasAtas[i], h.lipatan[h.mentah.lipatanUji[i]].batasAmati));
});

test("cakupan dilaporkan pada interval berbentuk SAMA dengan yang ditampilkan: [max(0, ŷ−q), min(batasAtas, ŷ+q)] dihitung ulang dari data mentah; disertai galat baku sadar-klaster", () => {
  const h = jalankanEvaluasi(ds, { ablasi: false });
  const { y, prediksiY, qY, batasAtas } = h.mentah;
  for (const m of METODE_EVAL) {
    let dalam = 0;
    for (let i = 0; i < y.length; i++) {
      const lo = Math.max(0, prediksiY[m][i] - qY[m][i]), hi = Math.min(batasAtas[i], prediksiY[m][i] + qY[m][i]);
      if (y[i] >= lo - 1e-12 && y[i] <= hi + 1e-12) dalam++;
    }
    assert.ok(Math.abs((h.keseluruhan[m].cakupan as number) - dalam / y.length) < 1e-12, `${m}: cakupan keseluruhan dihitung ulang`);
    const k = h.keseluruhan[m];
    assert.ok(typeof k.cakupanSe === "number" && k.cakupanSe > 0 && k.cakupanSe < 0.2, `${m}: galat baku cakupan ${k.cakupanSe}`);
    assert.ok(k.klasterSe === "kecamatan" && (k.nKlasterSe as number) >= 5, `${m}: klaster galat baku ${k.klasterSe}`);
    const [lo, hi] = k.cakupanCi95 as [number, number];
    assert.ok(lo <= (k.cakupan as number) && (k.cakupan as number) <= hi);
  }
  // melonggarkan batas atas ke 1,1 (interval lama) tidak mungkin menaikkan cakupan; sampel y > 1,1 hanya dapat dicakup bila batas atas ≥ y
  const lama = hitungMetrik(y, prediksiY.gbdt_dasar, qY.gbdt_dasar, { batasAtas: 1.1 });
  assert.ok((lama.cakupan as number) <= (h.keseluruhan.gbdt_dasar.cakupan as number) + 1e-12);
});

// ---------------------------------------------------------------------------------------------------------------------
// Pembanding f8_teralokasi, ulangan pembagian yang sungguh berbeda, dan pemilihan "model" pada promosi.

test("f8_teralokasi: rasio = min(1, τ·beban) dihitung per sampel dari fitur benchmark; null/0 → 0; tak-terlayani = max(0, τ·beban − 1)", () => {
  assert.equal(f8Teralokasi("pendidikan", null), 0);
  assert.equal(f8Teralokasi("pendidikan", 0), 0);
  assert.equal(f8Teralokasi("pendidikan", NaN), 0);
  assert.equal(f8Teralokasi("pendidikan", -0.5), 0, "beban negatif tak bermakna → 0");
  assert.equal(f8TeralokasiTak("pendidikan", -3), 0);
  assert.equal(f8Teralokasi("pendidikan", Infinity), 0);
  const tau = FAMILY_PARAMS.pendidikan.targetPerOrang;
  assert.ok(Math.abs(f8Teralokasi("pendidikan", 0.5 / tau) - 0.5) < 1e-12);
  assert.equal(f8Teralokasi("pendidikan", 3 / tau), 1, "dijepit di 1");
  assert.ok(Math.abs(f8TeralokasiTak("pendidikan", 3 / tau) - 2) < 1e-12);
  assert.equal(f8TeralokasiTak("pendidikan", 0.5 / tau), 0);
  // dari data: setiap sampel punya beban (null hanya bila tak ada kebutuhan terjangkau) dan prediksi luar-lipatan = rumus di atas, dijepit ke [0; 1,1]
  assert.ok(ds.sampel.every(s => s.beban === null || (Number.isFinite(s.beban) && s.beban > 0)));
  assert.ok(ds.sampel.some(s => s.beban !== null && s.beban > 0));
  const p = h.mentah.prediksiY.f8_teralokasi;
  ds.sampel.forEach((s, i) => assert.ok(Math.abs(p[i] - f8Teralokasi(s.family, s.beban)) < 1e-12, `sampel ${i}`));
  const tak = h.mentah.prediksiTak.f8_teralokasi;
  ds.sampel.forEach((s, i) => assert.ok(Math.abs(tak[i] - f8TeralokasiTak(s.family, s.beban)) < 1e-12));
});

test("f8_teralokasi tidak memakai label: nilainya tak berubah bila y diacak; MAE-nya dihitung dari y sebenarnya", () => {
  const acak: Dataset = { ...ds, sampel: ds.sampel.map((s, i) => ({ ...s, y: ds.sampel[(i * 7 + 3) % ds.sampel.length].y })) };
  const e = jalankanEvaluasi(acak, { ablasi: false, gbdt: { nPohon: 20 } });
  assert.deepEqual(Array.from(e.mentah.prediksiY.f8_teralokasi), Array.from(h.mentah.prediksiY.f8_teralokasi));
  assert.notEqual(e.keseluruhan.f8_teralokasi.mae, h.keseluruhan.f8_teralokasi.mae);
});

test("pembagian lipatan ACAK: partisi berbeda dari yang serakah dan antar-benih, tetap tanpa kebocoran dan menutup semua sampel", () => {
  const utama = kunciPartisi(ds.sampel, 5, 20261212, "serakah");
  const benih = carikBenihPartisiBerbeda(ds.sampel, { ...h.konfig }, 3);
  assert.equal(benih.length, 3, "dunia fixture cukup besar untuk tiga partisi baru");
  const kunci = benih.map(b => kunciPartisi(ds.sampel, 5, b, "acak"));
  assert.equal(new Set([utama, ...kunci]).size, 4, "semua partisi berbeda satu sama lain dan dari yang utama");
  for (const b of benih) for (const f of bagiFold(ds.sampel, 5, b, "acak")) {
    const a = new Set(f.latih), k = new Set(f.kalibrasi);
    assert.equal(f.latih.length + f.kalibrasi.length + f.uji.length, ds.sampel.length);
    for (const i of f.uji) assert.ok(!a.has(i) && !k.has(i));
    const kecUji = new Set(f.uji.map(i => ds.sampel[i].kecamatanId));
    for (const i of f.latih) assert.ok(!kecUji.has(ds.sampel[i].kecamatanId), "kecamatan uji tidak ikut latih");
    for (const i of f.kalibrasi) assert.ok(!kecUji.has(ds.sampel[i].kecamatanId));
  }
  // deterministik; kunci tidak peduli nomor lipatan
  assert.equal(kunciPartisi(ds.sampel, 5, benih[0], "acak"), kunci[0]);
  assert.equal(kunciPartisi(ds.sampel, 5, 20261212, "serakah"), utama);
});

test("ulangan pembagian: hasil validasi silang pada partisi lain memang berbeda dari utama (bukan salinan)", () => {
  const [b] = carikBenihPartisiBerbeda(ds.sampel, { ...h.konfig }, 1);
  const e = jalankanEvaluasi(ds, { ablasi: false, benih: b, strategiLipatan: "acak" });
  assert.notDeepEqual(Array.from(e.mentah.lipatanUji), Array.from(h.mentah.lipatanUji), "penugasan lipatan uji berbeda");
  assert.notEqual(e.keseluruhan.gbdt_dasar_teori.mae, h.keseluruhan.gbdt_dasar_teori.mae, "MAE berbeda karena partisi berbeda");
  assert.equal(e.nSampel, h.nSampel);
});

test("benih lain pada pembagian serakah BUKAN ulangan: partisi yang dihasilkan sama (alasan ulangan memakai strategi acak)", () => {
  const dasar = kunciPartisi(ds.sampel, 5, 1, "serakah");
  const sama = [2, 3, 7, 11, 20261212].filter(b => kunciPartisi(ds.sampel, 5, b, "serakah") === dasar).length;
  assert.ok(sama >= 3, `pembagian serakah hampir tidak bergantung benih (${sama} dari 5 identik)`);
});

test("putuskanPromosiSemua: 'model' = konfigurasi yang diminta (MAE dan cakupan per keluarga sesuai metodenya); lawan F8 ikut terbawa", () => {
  const p3 = putuskanPromosiSemua(ds, h, "gbdt_dasar"), p4 = putuskanPromosiSemua(ds, h, "gbdt_dasar_teori");
  for (const f of FAMILIES) {
    const k = h.perKeluarga[f];
    if (!k) continue;
    assert.equal(p3[f]!.maeModel, k.metode.gbdt_dasar.mae); assert.equal(p4[f]!.maeModel, k.metode.gbdt_dasar_teori.mae);
    assert.equal(p3[f]!.cakupan, k.metode.gbdt_dasar.cakupan); assert.equal(p4[f]!.cakupan, k.metode.gbdt_dasar_teori.cakupan);
    assert.equal(p3[f]!.maeF8, k.metode.f8_teralokasi.mae);
    assert.equal(p3[f]!.maeRataRata, k.metode.rata_rata_keluarga.mae);
    if (p3[f]!.dasar) assert.equal(typeof p3[f]!.dasar!.maeF8, "number");
  }
  assert.notEqual(p3.pendidikan!.maeModel, p4.pendidikan!.maeModel);
  // bawaan jalankanEvaluasi = konfigurasi dasar saja (yang sederhana)
  assert.equal(h.konfig.metodeModel, "gbdt_dasar");
  assert.equal(h.promosi.pendidikan!.maeModel, h.perKeluarga.pendidikan!.metode.gbdt_dasar.mae);
});

test("pemeriksaan kebocoran lewat label teracak juga untuk konfigurasi dasar; model hasil pelatihan pada uji TIDAK mengalahkan rata-rata", () => {
  const r = buatAcak(9);
  const urut = r.kocok(Array.from({ length: ds.sampel.length }, (_, i) => i));
  const acak: Dataset = { ...ds, sampel: ds.sampel.map((s, i) => ({ ...s, y: ds.sampel[urut[i]].y, yTak: ds.sampel[urut[i]].yTak })) };
  const e = jalankanEvaluasi(acak, { ablasi: false, gbdt: { nPohon: 60 } });
  const y = e.mentah.y;
  const rerata = Array.from(y).reduce((a, b) => a + b, 0) / y.length;
  const maeRerata = Array.from(y).reduce((a, v) => a + Math.abs(v - rerata), 0) / y.length;
  assert.ok(e.keseluruhan.gbdt_dasar.mae > 0.95 * maeRerata, `bocor (dasar)? MAE ${e.keseluruhan.gbdt_dasar.mae} vs rata-rata ${maeRerata}`);
  // dan tak satu pun keluarga berhasil dipromosikan pada label acak
  assert.ok(Object.values(e.promosi).every(p => p!.sumber === "aturan"), "label acak tidak boleh menghasilkan keluarga dipromosikan");
});

test("target interval 80 %: alpha konformal = 0,2 di konstanta, konfigurasi evaluasi, dan hasil; cakupan keseluruhan mendekati target, bukan target lain", () => {
  assert.equal(ALPHA_KONFORMAL, 0.2);
  assert.equal(h.konfig.alpha, 0.2);
  const g = h.keseluruhan.gbdt_dasar.cakupan as number;
  assert.ok(g > 0.65 && g < 0.92, `cakupan ${g} jauh dari target nominal 0,80`);
});

test("tanpa kebocoran label: mengubah label sebuah lipatan uji TIDAK mengubah prediksi maupun interval lipatan itu sendiri (hanya lipatan lain)", () => {
  const acuan = h;
  for (const lip of [0, 3]) {
    const gangguan: Dataset = { ...ds, sampel: ds.sampel.map((s, i) => acuan.mentah.lipatanUji[i] === lip ? { ...s, y: (s.y + 0.37) % 1.1, yTak: s.yTak + 0.5 } : s) };
    const e = jalankanEvaluasi(gangguan, { ablasi: false });
    let beda = 0;
    ds.sampel.forEach((_, i) => {
      for (const m of METODE_EVAL) {
        if (acuan.mentah.lipatanUji[i] === lip) {
          assert.equal(e.mentah.prediksiY[m][i], acuan.mentah.prediksiY[m][i], `prediksi ${m} #${i} (lipatan ${lip}) bergantung pada labelnya sendiri`);
          assert.equal(e.mentah.qY[m][i], acuan.mentah.qY[m][i], `interval ${m} #${i} (lipatan ${lip}) bergantung pada labelnya sendiri`);
          assert.equal(e.mentah.prediksiTak[m][i], acuan.mentah.prediksiTak[m][i]);
        } else if (e.mentah.qY[m][i] !== acuan.mentah.qY[m][i] || e.mentah.prediksiY[m][i] !== acuan.mentah.prediksiY[m][i]) beda++;
      }
    });
    assert.ok(beda > 0, "pengubahan label memang berdampak pada lipatan lain (uji ini peka)");
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Skema yang dikirim (T5): blok spasial menyatu + penyangga. Dunia uji "ubin": 8 kecamatan berbentuk ubin 4 × 2 (dua dimensi), supaya partisi spasial dapat berbeda antar putaran.

const duniaUbin = buatDuniaFixture(7, { tataLetak: "ubin", nKecamatan: 8 });
const zonaKecUbin = new Map(duniaUbin.zones.map(z => [z.id, z.kecamatanId]));
const dsUbin = bangunDataset(duniaUbin);
const geoUbin = geometriDataset(dsUbin);
const KONF_KIRIM = { ablasi: false, strategiLipatan: "spasial", penyanggaKm: "otomatis" } as const;
let _hUbin: ReturnType<typeof jalankanEvaluasi> | null = null;
const hUbin = () => (_hUbin ??= jalankanEvaluasi(dsUbin, KONF_KIRIM));
const petaUbin = () => tetapkanLipatanKecamatan(dsUbin.sampel, 5, hUbin().konfig.benih, "spasial", geoUbin);
const idFasUbin = dsUbin.sampel.map(s => `${s.family}|${s.fasilitasId}`);

/** Jarak minimum (km, haversine, dari koordinat mentah) dari sebuah fasilitas ke titik mana pun (zona atau fasilitas) milik kecamatan-kecamatan sebuah blok; hitung ulang brutal, tanpa kode geometri produksi. */
function jarakBrutalKeBlok(fas: { lon: number; lat: number }, kecBlok: ReadonlySet<string>): number {
  let m = Infinity;
  for (const z of duniaUbin.zones) if (kecBlok.has(z.kecamatanId)) m = Math.min(m, haversineKm(fas.lon, fas.lat, z.lon, z.lat));
  for (const g of duniaUbin.facilities) if (kecBlok.has(zonaKecUbin.get(g.zoneId) as string)) m = Math.min(m, haversineKm(fas.lon, fas.lat, g.lon, g.lat));
  return m;
}

test("skema spasial berpenyangga: lipatan uji menutup semua sampel tepat sekali, blok menyatu, penyangga otomatis = nilai terbesar di kisi yang menyisakan ≥ 20 % fasilitas (murni geometri), deterministik", () => {
  const e = hUbin();
  const sk = e.skemaLipatan;
  assert.equal(sk.strategi, "spasial"); assert.equal(sk.penyanggaDiminta, "otomatis");
  const peta = petaUbin(), jb = hitungJarakKeBlok(geoUbin, peta, 5);
  assert.equal(sk.penyanggaKm, pilihPenyangga(jb, 5).km, "penyangga otomatis dapat dihitung ulang tanpa model dan tanpa label");
  assert.ok(sk.penyanggaKm > 0, "dunia uji memberi penyangga bukan nol (kalau tidak, uji kebocoran penyangga kosong)");
  assert.ok(sk.retensi.fraksiMin >= MIN_FRAKSI_LATIH - 1e-12 && sk.minFraksiLatih === MIN_FRAKSI_LATIH);
  assert.equal(sk.kekompakan.semuaMenyatu, true); assert.equal(sk.kekompakan.pasanganKotakTumpangTindih, 0);
  // tiap sampel diuji tepat sekali; kecamatan tak terbelah antar lipatan
  const kecPerLipatan = new Map<string, number>();
  e.mentah.lipatanUji.forEach((l, i) => { assert.ok(l >= 0 && l < 5); const k = dsUbin.sampel[i].kecamatanId; assert.equal(kecPerLipatan.get(k) ?? l, l, `kecamatan ${k} terbelah`); kecPerLipatan.set(k, l); });
  assert.equal(e.nSampel, dsUbin.sampel.length);
  // pendamping = blok terdekat, bukan (f+1) mod L
  assert.deepEqual(e.skemaLipatan.blokPendamping, blokTerdekat(geoUbin, peta, 5));
  // hitung ulang BRUTAL jumlah fasilitas penyangga dan latih tiap lipatan dari koordinat mentah (haversine) dan bandingkan dengan yang dilaporkan
  const B = sk.penyanggaKm;
  e.lipatan.forEach((l, f) => {
    const kecBlok = new Set(l.kecamatanUji), kecPend = new Set(e.lipatan[l.blokPendamping].kecamatanUji);
    let nPen = 0, nLatih = 0, ambigu = 0;
    for (const g of duniaUbin.facilities) {
      const kec = zonaKecUbin.get(g.zoneId) as string;
      if (kecBlok.has(kec)) continue;
      const d = jarakBrutalKeBlok(g, kecBlok);
      if (Math.abs(d - B) < 0.03) { ambigu++; continue; }
      if (d < B) nPen++;
      else if (!kecPend.has(kec)) nLatih++;
    }
    assert.ok(Math.abs(l.nFasilitasPenyangga - nPen) <= ambigu, `lipatan ${f}: penyangga ${l.nFasilitasPenyangga} vs hitung ulang ${nPen} (±${ambigu} di batas)`);
    assert.ok(Math.abs(l.nFasilitasLatih - nLatih) <= ambigu, `lipatan ${f}: latih ${l.nFasilitasLatih} vs hitung ulang ${nLatih} (±${ambigu} di batas)`);
    assert.ok(l.nFasilitasPenyangga > 0, `lipatan ${f} punya fasilitas di zona penyangga`);
  });
  // deterministik
  const lagi = jalankanEvaluasi(dsUbin, KONF_KIRIM);
  assert.deepEqual(Array.from(lagi.mentah.prediksiY.gbdt_dasar), Array.from(e.mentah.prediksiY.gbdt_dasar));
  assert.deepEqual(Array.from(lagi.mentah.qY.f8_teralokasi), Array.from(e.mentah.qY.f8_teralokasi));
});

test("tanpa kebocoran dengan penyangga: label fasilitas di blok uji, blok pendamping, dan zona penyangga TIDAK memengaruhi prediksi lipatan uji; label fasilitas latih memengaruhinya (uji peka)", () => {
  const acuan = hUbin(), peta = petaUbin(), jb = hitungJarakKeBlok(geoUbin, peta, 5);
  const ganggu = (pilih: (i: number) => boolean): Dataset => ({ ...dsUbin, sampel: dsUbin.sampel.map((s, i) => (pilih(i) ? { ...s, y: (s.y + 0.37) % 1.1, yTak: s.yTak + 0.5 } : s)) });
  for (const lip of [0, 3]) {
    const pend = acuan.lipatan[lip].blokPendamping, penyangga = himpunanPenyangga(jb, lip, acuan.skemaLipatan.penyanggaKm);
    const terlarang = (i: number) => { const b = peta.get(dsUbin.sampel[i].kecamatanId); return b === lip || b === pend || penyangga.has(idFasUbin[i]); };
    assert.ok(penyangga.size > 0 && dsUbin.sampel.some((_, i) => terlarang(i) && peta.get(dsUbin.sampel[i].kecamatanId) !== lip && peta.get(dsUbin.sampel[i].kecamatanId) !== pend), "ada fasilitas penyangga di luar blok uji dan pendamping");
    const a = jalankanEvaluasi(ganggu(terlarang), KONF_KIRIM);
    assert.equal(a.skemaLipatan.penyanggaKm, acuan.skemaLipatan.penyanggaKm, "mengubah label tak mengubah penyangga (murni geometri)");
    let diperiksa = 0;
    dsUbin.sampel.forEach((_, i) => {
      if (acuan.mentah.lipatanUji[i] !== lip) return;
      diperiksa++;
      for (const m of METODE_EVAL) {
        assert.equal(a.mentah.prediksiY[m][i], acuan.mentah.prediksiY[m][i], `prediksi ${m} #${i} (lipatan ${lip}) bergantung pada label blok uji/pendamping/penyangga`);
        assert.equal(a.mentah.prediksiTak[m][i], acuan.mentah.prediksiTak[m][i], `prediksi tak-terlayani ${m} #${i} (lipatan ${lip})`);
      }
    });
    assert.ok(diperiksa > 0);
    // kontrol: mengganggu label fasilitas yang MEMANG ikut melatih model lipatan ini harus mengubah prediksinya (kalau tidak, uji di atas tak peka)
    const b = jalankanEvaluasi(ganggu(i => !terlarang(i)), KONF_KIRIM);
    assert.ok(dsUbin.sampel.some((_, i) => acuan.mentah.lipatanUji[i] === lip && b.mentah.prediksiY.gbdt_dasar[i] !== acuan.mentah.prediksiY.gbdt_dasar[i]), `lipatan ${lip}: label fasilitas latih memengaruhi prediksi (uji peka)`);
  }
});

test("tanpa kebocoran dengan penyangga: label lipatan uji tak mengubah prediksi maupun interval lipatan itu sendiri (kalibrasi bersarang pasangan terurut)", () => {
  const acuan = hUbin();
  for (const lip of [1, 4]) {
    const gangguan: Dataset = { ...dsUbin, sampel: dsUbin.sampel.map((s, i) => (acuan.mentah.lipatanUji[i] === lip ? { ...s, y: (s.y + 0.37) % 1.1, yTak: s.yTak + 0.5 } : s)) };
    const e = jalankanEvaluasi(gangguan, KONF_KIRIM);
    let beda = 0;
    dsUbin.sampel.forEach((_, i) => {
      for (const m of METODE_EVAL) {
        if (acuan.mentah.lipatanUji[i] === lip) {
          assert.equal(e.mentah.prediksiY[m][i], acuan.mentah.prediksiY[m][i], `prediksi ${m} #${i} (lipatan ${lip})`);
          assert.equal(e.mentah.qY[m][i], acuan.mentah.qY[m][i], `interval ${m} #${i} (lipatan ${lip}) bergantung pada labelnya sendiri`);
        } else if (e.mentah.qY[m][i] !== acuan.mentah.qY[m][i] || e.mentah.prediksiY[m][i] !== acuan.mentah.prediksiY[m][i]) beda++;
      }
    });
    assert.ok(beda > 0, "pengubahan label berdampak pada lipatan lain (uji peka)");
  }
});

test("skema lama tetap tersedia dan identik dengan bawaan: serakah + penyangga 0 memberi angka yang sama (pembanding 'sebelum' di kartu = hasil putaran sebelumnya); penyangga mustahil ditolak dengan pesan jelas", () => {
  const lama = jalankanEvaluasi(ds, { ablasi: false, strategiLipatan: "serakah", penyanggaKm: 0 });
  assert.deepEqual(lama.keseluruhan, h.keseluruhan);
  assert.deepEqual(Array.from(lama.mentah.prediksiY.gbdt_dasar), Array.from(h.mentah.prediksiY.gbdt_dasar));
  assert.equal(lama.skemaLipatan.penyanggaKm, 0); assert.equal(lama.skemaLipatan.strategi, "serakah");
  assert.deepEqual(lama.lipatan.map(l => l.nFasilitasPenyangga), [0, 0, 0, 0, 0]);
  assert.deepEqual(lama.skemaLipatan.blokPendamping, [1, 2, 3, 4, 0], "skema lama: pendamping = (f+1) mod L");
  assert.throws(() => jalankanEvaluasi(dsUbin, { ablasi: false, strategiLipatan: "spasial", penyanggaKm: 1000 }), /menyisakan 0 sampel latih/);
  assert.throws(() => jalankanEvaluasi(dsUbin, { ablasi: false, strategiLipatan: "spasial", penyanggaKm: -1 }), /tidak sah/);
});

test("penyangga mengubah hasil secara terukur: MAE model dengan penyangga ≠ tanpa penyangga pada blok yang sama, F8 teralokasi (tak dilatih) tak berubah, fasilitas latih berkurang", () => {
  const tanpa = jalankanEvaluasi(dsUbin, { ablasi: false, strategiLipatan: "spasial", penyanggaKm: 0 }), dengan = hUbin();
  assert.deepEqual(tanpa.lipatan.map(l => l.kecamatanUji), dengan.lipatan.map(l => l.kecamatanUji), "blok sama persis");
  assert.notEqual(tanpa.keseluruhan.gbdt_dasar.mae, dengan.keseluruhan.gbdt_dasar.mae);
  assert.equal(tanpa.keseluruhan.f8_teralokasi.mae, dengan.keseluruhan.f8_teralokasi.mae);
  assert.equal(tanpa.keseluruhan.aturan_ahli.mae, dengan.keseluruhan.aturan_ahli.mae);
  dengan.lipatan.forEach((l, f) => assert.ok(l.nFasilitasLatih < tanpa.lipatan[f].nFasilitasLatih, `lipatan ${f}: penyangga mengurangi fasilitas latih`));
});

test("ulangan partisi spasial: partisi diputar berbeda dari yang utama dan satu sama lain (jarak ≥ minimum), tetap menyatu dan tanpa kebocoran; tanpa geometri ditolak; dunia segaris melaporkan apa adanya", () => {
  const konf = hUbin().konfig;
  const benih = carikBenihPartisiBerbeda(dsUbin.sampel, konf, 2, geoUbin);
  assert.equal(benih.length, 2, "dunia ubin cukup untuk dua partisi spasial lain");
  const peta = [petaUbin(), ...benih.map(b => tetapkanLipatanKecamatan(dsUbin.sampel, 5, b, "spasial_putar", geoUbin))];
  for (let i = 0; i < peta.length; i++) for (let j = i + 1; j < peta.length; j++) assert.ok(jarakPartisi(peta[i], peta[j]) >= JARAK_PARTISI_MIN, `partisi ${i} dan ${j} cukup berbeda`);
  for (const p of peta) assert.equal(kekompakanPartisi(geoUbin, p, 5).semuaMenyatu, true, "setiap partisi ulangan tetap menyatu");
  for (const b of benih) for (const f of bagiFold(dsUbin.sampel, 5, b, "spasial_putar", geoUbin)) {
    const a = new Set(f.latih), k = new Set(f.kalibrasi);
    assert.equal(f.latih.length + f.kalibrasi.length + f.uji.length, dsUbin.sampel.length);
    for (const i of f.uji) assert.ok(!a.has(i) && !k.has(i));
    const kecUji = new Set(f.uji.map(i => dsUbin.sampel[i].kecamatanId));
    for (const i of [...f.latih, ...f.kalibrasi]) assert.ok(!kecUji.has(dsUbin.sampel[i].kecamatanId), "kecamatan uji tidak ikut latih/kalibrasi");
  }
  // deterministik dan tak bergantung urutan pemanggilan
  assert.deepEqual(carikBenihPartisiBerbeda(dsUbin.sampel, konf, 2, geoUbin), benih);
  assert.throws(() => carikBenihPartisiBerbeda(dsUbin.sampel, konf, 2), /butuh geometri/);
  assert.throws(() => bagiFold(dsUbin.sampel, 5, 1, "spasial_putar"), /butuh geometri/);
  // fixture bawaan: enam kecamatan hampir segaris, hanya satu partisi spasial yang mungkin → tak ada ulangan; jumlah yang tercapai dilaporkan, tidak dipalsukan
  assert.deepEqual(carikBenihPartisiBerbeda(ds.sampel, { ...konf }, 2, geometriDataset(ds)), []);
  // ulangan serakah/acak tetap berjalan seperti semula (skema lama)
  assert.equal(carikBenihPartisiBerbeda(ds.sampel, { ...h.konfig }, 2).length, 2);
});
