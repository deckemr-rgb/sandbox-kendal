import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { normalisasiDunia } from "../dunia.ts";
import { buatKonteks } from "../simulasi.ts";
import { muatArtefak, type ArtefakModel, type KonformalArtefak } from "./model.ts";
import { prakiraanFasilitas } from "./prakiraan.ts";
import type { Project } from "../jenis.ts";

// PERMAINAN_MODEL: jalur artefak lain (mis. hasil pelatihan ke folder sementara) untuk memeriksa sebelum menimpa artefak di web/public/data.
const DUNIA = "web/public/data/permainan/dunia-kendal.v1.json", MODEL = process.env.PERMAINAN_MODEL ?? "web/public/data/permainan/model-pemakaian.v1.json";
const ada = existsSync(DUNIA) && existsSync(MODEL);

test("prakiraan pemakaian: terdefinisi, dalam batas, berubah bersama proyek dan waktu", { skip: !ada }, () => {
  const ctx = buatKonteks(normalisasiDunia(JSON.parse(readFileSync(DUNIA, "utf8"))));
  const art = muatArtefak(JSON.parse(readFileSync(MODEL, "utf8")));
  const fas = ctx.world.facilities.find(f => f.family === "kesehatan")!;
  const a = prakiraanFasilitas(ctx, [], "kesehatan", 2026, "motor", fas.id, art)!;
  assert.ok(a && Number.isFinite(a.rasio) && a.rasio >= 0 && a.rasio <= 1.1 + 1e-9);
  assert.ok(a.bawah <= a.rasio + 1e-9 && a.rasio <= a.atas + 1e-9);
  assert.ok(["model", "aturan"].includes(a.sumber));
  assert.ok(["model", "f8_teralokasi", "aturan_2sfca"].includes(a.asalAngka));
  assert.equal(a.kapasitas, fas.kapasitas);
  // deterministik
  assert.deepEqual(a, prakiraanFasilitas(ctx, [], "kesehatan", 2026, "motor", fas.id, art));
  // proyek kapasitas pada fasilitas yang sama mengubah kapasitas dan fitur
  const p: Project = { id: "k", nama: "k", jenis: "kapasitas", family: "kesehatan", fasilitasId: fas.id, kapasitas: 12000, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 3 };
  const b = prakiraanFasilitas(ctx, [p], "kesehatan", 2030, "motor", fas.id, art)!;
  assert.ok(b.kapasitas > a.kapasitas);
  // fasilitas tak dikenal
  assert.equal(prakiraanFasilitas(ctx, [], "kesehatan", 2026, "motor", "tidak-ada", art), null);
});

test("keluarga non-promosi: rasio mengikuti F8 teralokasi (min(1, beban)); interval aturan F8 bila artefak memuatnya (artefak lama: tanpa interval); tak terlayani konsisten", { skip: !ada }, () => {
  const ctx = buatKonteks(normalisasiDunia(JSON.parse(readFileSync(DUNIA, "utf8"))));
  const art = muatArtefak(JSON.parse(readFileSync(MODEL, "utf8")));
  let diuji = 0;
  for (const fas of ctx.world.facilities.filter(f => f.family === "kesehatan").slice(0, 12)) {
    const a = prakiraanFasilitas(ctx, [], "kesehatan", 2026, "motor", fas.id, art)!;
    if (a.sumber !== "aturan" || a.bebanCrowd === null) continue;
    diuji++;
    assert.ok(Math.abs(a.rasio - Math.min(1, a.bebanCrowd)) < 1e-9);
    if (art.konformal.f8) {
      const q = art.konformal.f8.perKeluarga.kesehatan!.q, batas = art.batasAmati ?? 1.1;
      assert.equal(a.tanpa_interval, undefined, "artefak berinterval F8: tidak ada lagi 'tanpa interval'");
      assert.equal(a.interval_sumber, "aturan_f8");
      assert.equal(a.bawah, Math.max(0, a.rasio - q)); assert.equal(a.atas, Math.min(batas, a.rasio + q));
      assert.ok(a.bawah < a.rasio || a.rasio === 0); assert.ok(a.atas > a.rasio || a.rasio >= batas);
      assert.match(a.interval_label ?? "", /Interval aturan F8 \(kalibrasi CV\)/);
      assert.equal(a.asalAngka, "f8_teralokasi");
    } else {
      assert.equal(a.tanpa_interval, true);
      assert.equal(a.bawah, a.rasio); assert.equal(a.atas, a.rasio);
      assert.equal(a.interval_status, "tanpa_interval");
    }
    assert.ok(Math.abs(a.tak_terlayani - Math.max(0, a.bebanCrowd - 1)) < 1e-9);
  }
  assert.ok(diuji > 0);
});

/** Salinan artefak dengan interval F8 buatan tangan (untuk menguji jalur interval F8 tanpa bergantung pada artefak di disk). */
function denganF8(a: ArtefakModel): ArtefakModel {
  const b = JSON.parse(JSON.stringify(a)) as ArtefakModel;
  const f8: KonformalArtefak = {
    alpha: 0.2, global: { n: 5000, q: 0.2, nFasilitas: 400, level: 0.8 },
    perKeluarga: {
      kesehatan: { n: 2232, q: 0.15, nFasilitas: 93, level: 0.8, status: "sendiri" },
      rth: { n: 408, q: 0.45, nFasilitas: 17, level: 0.9, status: "konservatif", jatuhKeGlobal: true },
    },
    cakupanKirim: { kesehatan: 0.8, rth: 0.8 }, cakupanSe: { kesehatan: 0.04, rth: 0.12 }, terkalibrasi: { kesehatan: true, rth: false },
  };
  b.konformal.f8 = f8; b.batasAmati = 1.199;
  b.promosi.kesehatan = { status: "aturan", sumber: "aturan", alasan: ["uji"] }; b.promosi.rth = { status: "data_kurang", sumber: "aturan", alasan: ["uji"] };
  return b;
}

test("interval aturan F8 dari artefak: lebar dari kuantil keluarga, dijepit ke [0, batasAmati]; keluarga kecil berlabel data kurang dan konservatif; semua keluarga punya interval", { skip: !ada }, () => {
  const ctx = buatKonteks(normalisasiDunia(JSON.parse(readFileSync(DUNIA, "utf8"))));
  const art = denganF8(muatArtefak(JSON.parse(readFileSync(MODEL, "utf8"))));
  const cek = (family: "kesehatan" | "rth", q: number, status: string, cakupanSe: number) => {
    let diuji = 0;
    for (const fas of ctx.world.facilities.filter(f => f.family === family).slice(0, 15)) {
      const a = prakiraanFasilitas(ctx, [], family, 2026, "motor", fas.id, art)!;
      if (a.sumber !== "aturan" || a.bebanCrowd === null || a.kapasitas <= 0) continue;
      diuji++;
      assert.equal(a.asalAngka, "f8_teralokasi");
      assert.equal(a.interval_sumber, "aturan_f8"); assert.equal(a.interval_status, status);
      assert.equal(a.tanpa_interval, undefined);
      assert.equal(a.bawah, Math.max(0, a.rasio - q)); assert.equal(a.atas, Math.min(1.199, a.rasio + q));
      assert.equal(a.batas_atas_interval, 1.199);
      assert.equal(a.cakupan_interval, 0.8); assert.equal(a.cakupan_se, cakupanSe);
      assert.equal(a.interval_terkalibrasi, status === "terkalibrasi");
      assert.equal(a.pemakaianBawah, a.bawah * a.kapasitas); assert.equal(a.pemakaianAtas, a.atas * a.kapasitas);
      assert.match(a.interval_label ?? "", /Interval aturan F8 \(kalibrasi CV\)/);
      if (status === "data_kurang") { assert.match(a.interval_label ?? "", /data kurang/); assert.equal(a.kuantil_global, true); assert.ok(a.atas - a.bawah > 0.5 || a.bawah === 0 || a.atas === 1.199, "lebar konservatif"); }
      else assert.equal(a.kuantil_global, false);
      assert.match(a.alasan, /bukan ketidakpastian pemakaian nyata/);
    }
    return diuji;
  };
  assert.ok(cek("kesehatan", 0.15, "terkalibrasi", 0.04) > 0);
  // keluarga kecil: pakai rth bila ada fasilitas terjangkau F8, selain itu lewati dengan terang-terangan
  const adaRth = ctx.world.facilities.some(f => f.family === "rth");
  if (adaRth) cek("rth", 0.45, "data_kurang", 0.12);
});

test("artefak lama tanpa konformal.f8: angka F8 tetap tanpa interval (kompatibel mundur)", { skip: !ada }, () => {
  const ctx = buatKonteks(normalisasiDunia(JSON.parse(readFileSync(DUNIA, "utf8"))));
  const lama = JSON.parse(JSON.stringify(muatArtefak(JSON.parse(readFileSync(MODEL, "utf8"))))) as ArtefakModel;
  delete lama.konformal.f8; delete lama.batasAmati;
  lama.promosi.kesehatan = { status: "aturan", sumber: "aturan", alasan: ["uji"] };
  const fas = ctx.world.facilities.find(f => f.family === "kesehatan")!;
  const a = prakiraanFasilitas(ctx, [], "kesehatan", 2026, "motor", fas.id, lama)!;
  if (a.bebanCrowd !== null) {
    assert.equal(a.asalAngka, "f8_teralokasi"); assert.equal(a.tanpa_interval, true);
    assert.equal(a.bawah, a.rasio); assert.equal(a.atas, a.rasio); assert.equal(a.interval_status, "tanpa_interval"); assert.equal(a.cakupan_interval, null);
  }
});

test("dunia dinormalisasi: indeks matriks sah dan catatan penyaringan/penggabungan tercatat (invarian rinci ada di dunia.test.ts)", { skip: !ada }, () => {
  const w = normalisasiDunia(JSON.parse(readFileSync(DUNIA, "utf8")));
  assert.ok(w.catatan.length > 0);
  for (const mode of Object.keys(w.waktu ?? {}) as Array<keyof NonNullable<typeof w.waktu>>) {
    for (const r of w.waktu![mode]!.rows) for (const fi of r.f) assert.ok(fi >= 0 && fi < w.facilities.length);
  }
});

test("angka F8 deterministik tidak membawa peringatan 'di luar rentang' milik model; model dipromosikan tetapi di luar rentang → jatuh ke F8 dan dijelaskan", { skip: !ada }, () => {
  const ctx = buatKonteks(normalisasiDunia(JSON.parse(readFileSync(DUNIA, "utf8"))));
  const asli = muatArtefak(JSON.parse(readFileSync(MODEL, "utf8")));
  const fas = ctx.world.facilities.find(f => f.family === "kesehatan")!;
  const sempit = (a: typeof asli, family: "kesehatan" | "pendidikan") => {
    const b = JSON.parse(JSON.stringify(a)) as typeof asli;
    const r = b.rentang[family]!;
    r.maks = r.maks.map(() => -1e9); r.min = r.min.map(() => -2e9); // semua fitur pasti di luar rentang
    return b;
  };
  // (a) keluarga tidak dipromosikan, fitur "di luar rentang": angka F8 → luar_cakupan false, tanpa model_luar_rentang
  const a1 = sempit(asli, "kesehatan");
  a1.promosi.kesehatan = { status: "aturan", sumber: "aturan", alasan: ["uji"] };
  const r1 = prakiraanFasilitas(ctx, [], "kesehatan", 2026, "motor", fas.id, a1)!;
  if (r1.bebanCrowd !== null) {
    assert.equal(r1.asalAngka, "f8_teralokasi");
    assert.equal(r1.luar_cakupan, false, "peringatan luar rentang tidak boleh tampil pada angka F8");
    assert.equal(r1.model_luar_rentang, undefined);
    assert.equal(r1.tanpa_interval, asli.konformal.f8 ? undefined : true);
    assert.ok(Math.abs(r1.rasio - Math.min(1, r1.bebanCrowd)) < 1e-9);
  }
  // (b) keluarga dipromosikan tetapi fitur di luar rentang: jatuh ke F8, luar_cakupan false, model_luar_rentang true, alasan menjelaskan
  const a2 = sempit(asli, "kesehatan");
  a2.promosi.kesehatan = { status: "dipromosikan", sumber: "model", alasan: ["uji"] };
  const r2 = prakiraanFasilitas(ctx, [], "kesehatan", 2026, "motor", fas.id, a2)!;
  if (r2.bebanCrowd !== null) {
    assert.equal(r2.asalAngka, "f8_teralokasi");
    assert.equal(r2.luar_cakupan, false);
    assert.equal(r2.model_luar_rentang, true);
    assert.equal(r2.sumber, "aturan");
    assert.match(r2.alasan, /dipromosikan.*di luar rentang latih.*jatuh ke aturan F8/);
    assert.ok(!/\d\.\d/.test(r2.alasan));
  }
  // (c) promosi model dan fitur dalam rentang (artefak asli, keluarga dipaksa model): sumber model, asal model
  const a3 = JSON.parse(JSON.stringify(asli)) as typeof asli;
  a3.promosi.kesehatan = { status: "dipromosikan", sumber: "model", alasan: ["uji"] };
  const r3 = prakiraanFasilitas(ctx, [], "kesehatan", 2026, "motor", fas.id, a3)!;
  if (!r3.luar_cakupan) { assert.equal(r3.asalAngka, "model"); assert.equal(r3.sumber, "model"); assert.equal(r3.model_luar_rentang, undefined); }
});
