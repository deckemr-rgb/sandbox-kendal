import test from "node:test";
import assert from "node:assert/strict";
import type { Family } from "../jenis.ts";
import { buatDuniaFixture } from "./fixture-dunia.ts";
import { latihDanEvaluasi, teksArtefak } from "./latih.ts";
import { JENDELA_TERKALIBRASI, bangunInterval, batasAtasInterval, intervalTerkalibrasi, kolomKonfigurasi, muatArtefak, prediksiPemakaian, type ArtefakModel, type KonformalArtefak } from "./model.ts";
import { AMBANG_PROMOSI } from "./promosi.ts";
import { JENDELA_KALIBRASI } from "./konstanta.ts";
import { aturanAhli, aturanAhliTak } from "./pembanding.ts";
import { IDX_DASAR, IDX_TEORI } from "./fitur.ts";

const meta = { dunia: { nama: "fixture", sha256: "0".repeat(64) }, versiKode: { ml: "x", mesin: "y" } };
const hasil = latihDanEvaluasi(buatDuniaFixture(), meta);
const artefak = muatArtefak(teksArtefak(hasil.artefak));
const sampelDasar = (fam: Family) => hasil.dataset.sampel.find(s => s.family === fam && s.skenario === 0)!;

/** Salinan artefak dengan keluarga tertentu dipaksa dipromosikan (untuk menguji jalur model; promosi asli tergantung data). */
function dipromosikan(fam: Family): ArtefakModel {
  const a = JSON.parse(JSON.stringify(artefak)) as ArtefakModel;
  a.promosi[fam] = { status: "dipromosikan", sumber: "model", alasan: ["uji"] };
  return a;
}

test("artefak membawa konfigurasi fitur terpilih dan jumlah fitur pohon sesuai konfigurasi itu; konfigurasi tak dikenal ditolak lewat jumlah fitur", () => {
  assert.ok(artefak.konfigurasi === "dasar" || artefak.konfigurasi === "dasar_teori");
  assert.equal(artefak.pemakaian.nFitur, kolomKonfigurasi(artefak.konfigurasi!).length);
  const lawan = JSON.parse(JSON.stringify(artefak)); lawan.konfigurasi = artefak.konfigurasi === "dasar" ? "dasar_teori" : "dasar";
  assert.throws(() => muatArtefak(lawan), /tidak cocok dengan konfigurasi/);
  // artefak lama tanpa bidang konfigurasi dianggap dasar_teori
  const lama = JSON.parse(JSON.stringify(artefak)); delete lama.konfigurasi;
  if (artefak.konfigurasi === "dasar") assert.throws(() => muatArtefak(lama), /tidak cocok/);
  else assert.ok(muatArtefak(lama));
});

test("artefak termuat dari teks dan konsisten (pembulatan sudah di dalam model)", () => {
  assert.equal(JSON.stringify(artefak), JSON.stringify(hasil.artefak));
  assert.match(artefak.peringatan, /BENCHMARK SINTETIS/);
  assert.equal(artefak.batasPakai, 1.1);
  assert.throws(() => muatArtefak({ versi: 2 }), /tidak dikenali/);
  assert.throws(() => muatArtefak('{"versi":1,"jenis":"model-pemakaian","fitur":{"dasar":[],"teori":[]}}'), /fitur/);
});

test("keluarga tidak dipromosikan → sumber 'aturan', nilai = aturan ahli, alasan terisi", () => {
  const s = sampelDasar("pendidikan");
  const r = prediksiPemakaian(artefak, "pendidikan", s.dasar, s.teori);
  assert.equal(artefak.promosi.pendidikan!.sumber, "aturan");
  assert.equal(r.sumber, "aturan");
  assert.equal(r.rasio, Math.min(1.1, aturanAhli("pendidikan", s.teori)));
  assert.equal(r.tak_terlayani, aturanAhliTak("pendidikan", s.teori));
  assert.ok(r.alasan.length > 20);
  assert.ok(r.bawah <= r.rasio && r.rasio <= r.atas);
  const kecil = prediksiPemakaian(artefak, "kesehatan", sampelDasar("kesehatan").dasar, sampelDasar("kesehatan").teori);
  assert.equal(kecil.sumber, "aturan");
  assert.match(kecil.alasan, /data_kurang|Data kurang/);
});

test("keluarga dipromosikan → sumber 'model', rasio dalam [0;1,1], interval berurutan, tak-terlayani ≥ 0", () => {
  const a = dipromosikan("pendidikan");
  const dataLatih = hasil.dataset.sampel.filter(x => x.family === "pendidikan"); // model akhir dilatih pada semua sampel
  assert.ok(dataLatih.length > 100);
  for (const s of dataLatih.slice(0, 200)) {
    const r = prediksiPemakaian(a, "pendidikan", s.dasar, s.teori);
    assert.equal(r.sumber, "model");
    assert.ok(r.rasio >= 0 && r.rasio <= 1.1);
    assert.ok(r.bawah >= 0 && r.bawah <= r.rasio && r.rasio <= r.atas);
    assert.ok(r.tak_terlayani >= 0 && Number.isFinite(r.tak_terlayani));
    assert.equal(r.luar_cakupan, false, "sampel latih berada dalam rentang latih");
  }
  const s = sampelDasar("pendidikan");
  assert.match(prediksiPemakaian(a, "pendidikan", s.dasar, s.teori).alasan, /sintetis/);
});

test("di luar rentang fitur latih → luar_cakupan true, jatuh ke aturan ahli, dan dikatakan", () => {
  const a = dipromosikan("pendidikan");
  const s = sampelDasar("pendidikan");
  const rentang = a.rentang.pendidikan!;
  const dasarEkstrem = s.dasar.slice(); dasarEkstrem[IDX_DASAR.kapasitas] = rentang.maks[IDX_DASAR.kapasitas] * 50;
  const luar = prediksiPemakaian(a, "pendidikan", dasarEkstrem, s.teori);
  assert.equal(luar.luar_cakupan, true);
  assert.equal(luar.sumber, "aturan", "syarat promosi: di luar rentang ⇒ aturan ahli");
  assert.match(luar.alasan, /luar rentang|di luar rentang/i);
  const dasarBatas = s.dasar.slice(); dasarBatas[IDX_DASAR.kapasitas] = rentang.maks[IDX_DASAR.kapasitas];
  const dalam = prediksiPemakaian(a, "pendidikan", dasarBatas, s.teori);
  assert.equal(dalam.luar_cakupan, false);
  assert.equal(dalam.sumber, "model");
  const teoriEkstrem = s.teori.slice(); teoriEkstrem[IDX_TEORI.crowd] = 1e6;
  // fitur teori hanya diperiksa bila konfigurasi terkirim memakainya; angka aturan (tidak dipromosikan) selalu diperiksa pada semua fitur
  assert.equal(prediksiPemakaian(a, "pendidikan", s.dasar, teoriEkstrem).luar_cakupan, artefak.konfigurasi === "dasar_teori");
  assert.equal(prediksiPemakaian(artefak, "kesehatan", sampelDasar("kesehatan").dasar, (() => { const t = sampelDasar("kesehatan").teori.slice(); t[IDX_TEORI.crowd] = 1e6; return t; })()).luar_cakupan, true);
  // keluarga yang tak punya data latih sama sekali: selalu di luar cakupan
  assert.equal(prediksiPemakaian(artefak, "utilitas", s.dasar, s.teori).luar_cakupan, true);
});

test("kasus tepi: kapasitas 0, panjang fitur salah, NaN, keluarga tak dikenal", () => {
  const s = sampelDasar("pendidikan");
  const d0 = s.dasar.slice(); d0[IDX_DASAR.kapasitas] = 0;
  const r = prediksiPemakaian(dipromosikan("pendidikan"), "pendidikan", d0, s.teori);
  assert.deepEqual({ rasio: r.rasio, bawah: r.bawah, atas: r.atas, tak: r.tak_terlayani }, { rasio: 0, bawah: 0, atas: 0, tak: 0 });
  assert.equal(r.sumber, "aturan");
  assert.match(r.alasan, /Kapasitas 0/);
  assert.throws(() => prediksiPemakaian(artefak, "pendidikan", s.dasar.slice(1), s.teori), /Panjang fitur/);
  const nan = s.dasar.slice(); nan[2] = NaN;
  assert.throws(() => prediksiPemakaian(artefak, "pendidikan", nan, s.teori), /NaN/);
  assert.throws(() => prediksiPemakaian(artefak, "tidak_ada" as Family, s.dasar, s.teori), /tak dikenal/);
  // penyebut 0 (di luar daerah tangkapan): aturan ahli = 0
  const t0 = s.teori.slice(); t0[IDX_TEORI.penyebut] = 0; t0[IDX_TEORI.crowd] = 0; t0[IDX_TEORI.R] = 0;
  assert.equal(prediksiPemakaian(artefak, "pendidikan", s.dasar, t0).rasio, 0);
});

test("prediksi runtime sama dengan prediksi pada saat evaluasi (kontrak fitur tunggal)", () => {
  // mengisi ulang rasio dari artefak untuk sampel latih harus cocok dengan prediksi model akhir yang sama
  const a = dipromosikan("pendidikan");
  const rows = hasil.dataset.sampel.filter(x => x.family === "pendidikan");
  const mae = rows.reduce((t, s) => t + Math.abs(prediksiPemakaian(a, "pendidikan", s.dasar, s.teori).rasio - s.y), 0) / rows.length;
  assert.ok(mae < 0.12, `MAE dalam-sampel ${mae} wajar untuk model terlatih`);
});

test("interval_terkalibrasi bernilai benar HANYA bila cakupan validasi silang ∈ [0,75; 0,85] (batas inklusif; tidak diketahui → salah); jendela SAMA dengan syarat promosi", () => {
  assert.deepEqual([...JENDELA_TERKALIBRASI], [0.75, 0.85]);
  assert.deepEqual([...JENDELA_KALIBRASI], [0.75, 0.85]);
  assert.deepEqual([AMBANG_PROMOSI.cakupanMin, AMBANG_PROMOSI.cakupanMaks], [...JENDELA_TERKALIBRASI], "satu definisi jendela untuk promosi dan tanda saat dipakai");
  for (const [c, harap] of [[0.75, true], [0.85, true], [0.8, true], [0.7499, false], [0.8501, false], [0.7, false], [0.9, false], [0.5, false], [1, false], [0, false], [null, false], [NaN, false], [Infinity, false]] as Array<[number | null, boolean]>) {
    assert.equal(intervalTerkalibrasi(c), harap, `cakupan ${c}`);
  }
  // melalui prediksiPemakaian: ubah cakupanKirim keluarga dipromosikan dan periksa tanda
  const s = sampelDasar("pendidikan");
  for (const [c, harap] of [[0.74, false], [0.75, true], [0.84, true], [0.85, true], [0.86, false], [0.7, false], [0.9, false]] as Array<[number, boolean]>) {
    const a = dipromosikan("pendidikan");
    a.konformal.model.cakupanKirim = { ...a.konformal.model.cakupanKirim, pendidikan: c };
    const r = prediksiPemakaian(a, "pendidikan", s.dasar, s.teori);
    assert.equal(r.sumber, "model");
    assert.equal(r.cakupan_interval, c);
    assert.equal(r.interval_terkalibrasi, harap, `cakupan ${c}`);
    assert.equal(r.interval_status, harap ? "terkalibrasi" : "tidak_terkalibrasi", `status untuk cakupan ${c}`);
    assert.equal(r.interval_sumber, "model_gbdt");
  }
  // tanpa cakupanKirim: tidak diketahui → tidak terkalibrasi
  const tanpa = dipromosikan("pendidikan"); delete tanpa.konformal.model.cakupanKirim;
  const r0 = prediksiPemakaian(tanpa, "pendidikan", s.dasar, s.teori);
  assert.equal(r0.cakupan_interval, null);
  assert.equal(r0.interval_terkalibrasi, false);
});

test("keluarga data kurang tidak pernah 'terkalibrasi' walau cakupan terukurnya kebetulan di jendela; labelnya jujur (konservatif, tanpa klaim cakupan)", () => {
  const k: KonformalArtefak = {
    alpha: 0.2, global: { n: 100, q: 0.1 },
    perKeluarga: { pendidikan: { n: 500, q: 0.12, nFasilitas: 40, level: 0.82, status: "sendiri" }, rth: { n: 90, q: 0.3, nFasilitas: 6, level: 1, status: "konservatif", jatuhKeGlobal: true }, utilitas: { n: 100, q: 0.1, nFasilitas: 0, level: null, status: "tanpa_data", jatuhKeGlobal: true } },
    cakupanKirim: { pendidikan: 0.8, rth: 0.8, utilitas: 0.8 }, cakupanSe: { pendidikan: 0.03, rth: 0.1, utilitas: null },
  };
  const sendiri = bangunInterval(k, "pendidikan", 0.5, 1.2, "aturan_f8");
  assert.equal(sendiri.status, "terkalibrasi"); assert.equal(sendiri.terkalibrasi, true); assert.equal(sendiri.kuantilGlobal, false);
  assert.match(sendiri.label, /Interval aturan F8 \(kalibrasi CV\)/); assert.match(sendiri.label, /terkalibrasi/);
  const kecil = bangunInterval(k, "rth", 0.5, 1.2, "aturan_f8");
  assert.equal(kecil.status, "data_kurang"); assert.equal(kecil.terkalibrasi, false, "cakupan 80 % di jendela tetapi hanya 6 fasilitas");
  assert.match(kecil.label, /data kurang/); assert.match(kecil.label, /tanpa klaim cakupan/); assert.equal(kecil.kuantilGlobal, true);
  assert.equal(kecil.q, 0.3); assert.ok(Math.abs(kecil.bawah - 0.2) < 1e-12 && Math.abs(kecil.atas - 0.8) < 1e-12);
  const kosong = bangunInterval(k, "utilitas", 0.5, 1.2, "aturan_f8");
  assert.equal(kosong.status, "tanpa_data"); assert.equal(kosong.terkalibrasi, false);
  // di luar jendela: label menyebut jangan dibaca 80 %
  const luar = bangunInterval({ ...k, cakupanKirim: { ...k.cakupanKirim, pendidikan: 0.9 } }, "pendidikan", 0.5, 1.2, "model_gbdt");
  assert.equal(luar.status, "tidak_terkalibrasi"); assert.match(luar.label, /TIDAK terkalibrasi/);
  // keluarga tak ada di perKeluarga: kuantil global, bukan terkalibrasi
  const asing = bangunInterval({ ...k, perKeluarga: {} }, "pendidikan", 0.5, 1.2, "aturan_2sfca");
  assert.equal(asing.q, 0.1); assert.equal(asing.kuantilGlobal, true);
  // batas atas: interval dijepit ke batasAtas yang diberikan (bukan 1,1) dan ke 0 di bawah
  const dekatAtas = bangunInterval(k, "pendidikan", 1.1, 1.199, "aturan_f8");
  assert.equal(dekatAtas.atas, 1.199); assert.ok(dekatAtas.bawah > 0.9);
  assert.equal(bangunInterval(k, "pendidikan", 0.05, 1.2, "aturan_f8").bawah, 0);
  // artefak lama (tanpa status): tanda hanya dari jendela cakupan
  const lama = bangunInterval({ alpha: 0.2, global: { n: 1, q: 0.1 }, perKeluarga: { rth: { n: 90, q: 0.3 } }, cakupanKirim: { rth: 0.8 } }, "rth", 0.5, 1.1, "aturan_2sfca");
  assert.equal(lama.status, "terkalibrasi");
});

test("batasAtasInterval: artefak baru memakai batasAmati; artefak lama atau nilai tak sah memakai 1,1", () => {
  assert.equal(batasAtasInterval({ batasAmati: 1.199 }), 1.199);
  assert.equal(batasAtasInterval({}), 1.1);
  assert.equal(batasAtasInterval({ batasAmati: 1.0 }), 1.1);
  assert.equal(batasAtasInterval({ batasAmati: NaN }), 1.1);
});

test("artefak: batasAmati ≥ 1,1 = maksimum rasio teramati; interval tak pernah melampaui batas itu dan dapat melampaui 1,1", () => {
  const maks = Math.max(...hasil.dataset.sampel.map(s => s.y));
  assert.ok(typeof artefak.batasAmati === "number" && artefak.batasAmati >= 1.1);
  assert.ok(artefak.batasAmati >= maks - 1e-9 && artefak.batasAmati <= Math.max(1.1, maks) + 1e-3, `batasAmati ${artefak.batasAmati} vs maksimum y ${maks}`);
  const a = dipromosikan("pendidikan");
  let lewat11 = 0;
  for (const s of hasil.dataset.sampel.filter(x => x.family === "pendidikan")) {
    const r = prediksiPemakaian(a, "pendidikan", s.dasar, s.teori);
    assert.ok(r.atas <= artefak.batasAmati! + 1e-12 && r.rasio <= r.atas);
    assert.equal(r.batas_atas_interval, artefak.batasAmati);
    if (r.atas > 1.1 + 1e-12) lewat11++;
  }
  assert.ok(lewat11 > 0, "pada sampel padat, interval kini dapat memuat pemakaian teramati di atas 1,1");
});

test("artefak: tanda terkalibrasi per keluarga = (kuantil sendiri DAN cakupan ∈ jendela); keluarga < 20 fasilitas konservatif dan ditandai; SEMUA 12 keluarga punya interval F8", () => {
  const blok: Array<[string, KonformalArtefak]> = [["model", artefak.konformal.model], ["aturan", artefak.konformal.aturan], ["f8", artefak.konformal.f8!]];
  for (const [nama, kal] of blok) {
    assert.ok(kal, nama);
    for (const [f, c] of Object.entries(kal.cakupanKirim ?? {})) {
      const status = kal.perKeluarga[f as Family]!.status;
      assert.equal(kal.terkalibrasi?.[f as Family], status === "sendiri" && intervalTerkalibrasi(c), `${nama}/${f}: tanda terkalibrasi = sendiri dan cakupan di jendela`);
    }
    // jumlah fasilitas ≥ 20 ⇔ kuantil sendiri; selain itu konservatif dan jatuhKeGlobal
    for (const [f, v] of Object.entries(kal.perKeluarga)) {
      const nFas = new Set(hasil.dataset.sampel.filter(x => x.family === f).map(x => x.fasilitasId)).size;
      if (nFas === 0) { assert.equal(v!.status, "tanpa_data", f); assert.equal(v!.q, kal.global.q); }
      else assert.equal(v!.status, nFas >= 20 ? "sendiri" : "konservatif", `${nama}/${f}: ${nFas} fasilitas`);
      assert.equal(!!v!.jatuhKeGlobal, nFas < 20, `${nama}/${f}: ${nFas} fasilitas`);
      assert.ok(Number.isFinite(v!.q) && v!.q > 0, `${nama}/${f}: q hingga`);
      if (v!.status !== "sendiri") assert.ok(v!.q >= kal.global.q, `${nama}/${f}: keluarga data-kurang tak pernah lebih sempit daripada global`);
    }
  }
  const f8 = artefak.konformal.f8!;
  assert.equal(Object.keys(f8.perKeluarga).length, 12, "interval F8 ada untuk SEMUA keluarga (yang tak berdata: kuantil global, status tanpa_data)");
  assert.equal(f8.perKeluarga.utilitas!.status, "tanpa_data", "fixture tak punya fasilitas utilitas");
  assert.match(f8.skema ?? "", /F8/);
});

test("prediksi: kuantil_global menyala bagi keluarga yang memakai kuantil global; model_luar_rentang hanya bila dipromosikan dan di luar rentang", () => {
  const s = sampelDasar("pendidikan");
  const a = dipromosikan("pendidikan");
  a.konformal.model.perKeluarga.pendidikan = { n: 10, q: 0.3, jatuhKeGlobal: true };
  assert.equal(prediksiPemakaian(a, "pendidikan", s.dasar, s.teori).kuantil_global, true);
  a.konformal.model.perKeluarga.pendidikan = { n: 500, q: 0.1 };
  assert.equal(prediksiPemakaian(a, "pendidikan", s.dasar, s.teori).kuantil_global, false);
  const ekstrem = s.dasar.slice(); ekstrem[IDX_DASAR.kapasitas] = a.rentang.pendidikan!.maks[IDX_DASAR.kapasitas] * 50;
  const luar = prediksiPemakaian(a, "pendidikan", ekstrem, s.teori);
  assert.equal(luar.model_luar_rentang, true);
  assert.equal(luar.sumber, "aturan");
  // tidak dipromosikan + di luar rentang: tidak ada klaim "model dilewati"
  const bukan = prediksiPemakaian(artefak, "pendidikan", ekstrem, s.teori);
  if (artefak.promosi.pendidikan!.sumber === "aturan") assert.equal(bukan.model_luar_rentang, undefined);
});

// ---------------------------------------------------------------------------------------------------------------------
// Klaim cakupan (T3): cakupan dari unit uji yang terlalu sedikit tidak boleh tampil sebagai ukuran ketepatan ("100 % ± 0 poin").

const kecilKonservatif = (n: number, q: number) => ({ n: 72, q, nFasilitas: n, level: 1, status: "konservatif" as const, jatuhKeGlobal: true });

test("bangunInterval: cakupan tak terhitung (unit uji < ambang) → tanpa cakupan, galat baku, maupun selang; label menyebut sebabnya, bukan '100 % ± 0 poin'", () => {
  const k: KonformalArtefak = {
    alpha: 0.2, global: { n: 1000, q: 0.1 },
    perKeluarga: { kebencanaan: kecilKonservatif(3, 0.4), rth: kecilKonservatif(8, 0.3), pendidikan: { n: 500, q: 0.12, nFasilitas: 40, level: 0.82, status: "sendiri" } },
    // nilai basi sengaja ada untuk kebencanaan: penanda false harus menang
    cakupanKirim: { kebencanaan: 1, rth: 0.9, pendidikan: 0.8 }, cakupanSe: { kebencanaan: 0, rth: null, pendidikan: 0.004 }, cakupanCi95: { kebencanaan: [1, 1], rth: [0.6, 0.98], pendidikan: [0.79, 0.81] },
    cakupanDapatDiklaim: { kebencanaan: false, rth: true, pendidikan: true }, nUnitUji: { kebencanaan: 3, rth: 8, pendidikan: 20 }, ambangUnitUji: 5,
    metodeSelang: { kebencanaan: "wilson", rth: "wilson", pendidikan: "klaster_normal" },
  };
  const tak = bangunInterval(k, "kebencanaan", 0.5, 1.2, "aturan_f8");
  assert.equal(tak.status, "data_kurang"); assert.equal(tak.terkalibrasi, false);
  assert.equal(tak.cakupanDapatDiklaim, false);
  assert.deepEqual([tak.cakupan, tak.cakupanSe, tak.cakupanSelang], [null, null, null]);
  assert.match(tak.label, /tanpa klaim cakupan\. Cakupan uji silang tak terhitung: hanya 3 fasilitas uji \(minimal 5\)\.$/);
  assert.doesNotMatch(tak.label, /± 0|100 %/);
  // jumlah dan ambang dibaca dari artefak, bukan diketik
  const lain = bangunInterval({ ...k, nUnitUji: { kebencanaan: 2 }, ambangUnitUji: 9 }, "kebencanaan", 0.5, 1.2, "aturan_f8");
  assert.match(lain.label, /hanya 2 fasilitas uji \(minimal 9\)/);
  // keluarga kecil yang boleh diklaim: selang Wilson, tanpa "±"
  const wilson = bangunInterval(k, "rth", 0.5, 1.2, "aturan_f8");
  assert.equal(wilson.cakupanDapatDiklaim, true); assert.equal(wilson.cakupan, 0.9); assert.equal(wilson.cakupanSe, null); assert.deepEqual(wilson.cakupanSelang, [0.6, 0.98]);
  assert.match(wilson.label, /tanpa klaim cakupan\. Cakupan uji silang 90 % \(selang 95 % 60–98 %, dari 8 unit uji\)\.$/);
  assert.doesNotMatch(wilson.label, /±/);
  // keluarga besar: ± dengan galat baku; di bawah 1 poin ditulis 1 desimal supaya tidak terbaca "± 0 poin"
  const besar = bangunInterval(k, "pendidikan", 0.5, 1.2, "model_gbdt");
  assert.match(besar.label, /terkalibrasi\. Cakupan uji silang 80 % ± 0,4 poin\.$/);
  assert.match(bangunInterval({ ...k, cakupanSe: { pendidikan: 0.03 } }, "pendidikan", 0.5, 1.2, "model_gbdt").label, /± 3 poin\.$/);
  assert.match(bangunInterval({ ...k, cakupanSe: { pendidikan: 0.01 } }, "pendidikan", 0.5, 1.2, "model_gbdt").label, /± 1 poin\.$/, "tepat 1 poin: tanpa desimal");
  assert.match(bangunInterval({ ...k, cakupanSe: { pendidikan: 0.0099 } }, "pendidikan", 0.5, 1.2, "model_gbdt").label, /± 1,0 poin\.$/, "di bawah 1 poin: satu desimal");
  // artefak lama (tanpa penanda): cakupanKirim yang ada tetap diperlakukan dapat diklaim
  const lama = bangunInterval({ alpha: 0.2, global: { n: 1, q: 0.1 }, perKeluarga: { rth: { n: 90, q: 0.3 } }, cakupanKirim: { rth: 0.8 }, cakupanSe: { rth: 0.05 } }, "rth", 0.5, 1.1, "aturan_2sfca");
  assert.equal(lama.cakupanDapatDiklaim, true); assert.equal(lama.cakupan, 0.8); assert.match(lama.label, /Cakupan uji silang 80 % ± 5 poin\.$/);
  // keluarga besar yang cakupannya belum terukur: bukan "di luar [75 %; 85 %]"
  const belum = bangunInterval({ ...k, cakupanKirim: {}, cakupanSe: {}, cakupanCi95: {} }, "pendidikan", 0.5, 1.2, "model_gbdt");
  assert.equal(belum.status, "tidak_terkalibrasi"); assert.match(belum.label, /TIDAK terkalibrasi \(cakupan belum terukur\)/); assert.doesNotMatch(belum.label, /di luar \[/);
});

test("artefak hasil latih: cakupan tak terhitung tidak punya entri cakupanKirim/Se/Ci95, tidak pernah terkalibrasi, dan konsisten dengan jumlah unit uji; label tak pernah memuat '± 0 poin'", () => {
  const nFas = (f: Family) => new Set(hasil.dataset.sampel.filter(s => s.family === f).map(s => s.fasilitasId)).size;
  for (const [nama, kal] of [["model", artefak.konformal.model], ["aturan", artefak.konformal.aturan], ["f8", artefak.konformal.f8!]] as const) {
    assert.equal(kal.ambangUnitUji, 5, nama);
    let takTerhitung = 0, wilson = 0, normal = 0;
    for (const f of Object.keys(kal.cakupanDapatDiklaim ?? {}) as Family[]) {
      const diklaim = kal.cakupanDapatDiklaim![f]!, n = kal.nUnitUji?.[f] ?? 0, id = `${nama}/${f}`;
      assert.equal(diklaim, n >= 5, `${id}: dapat diklaim ⇔ unit uji ≥ 5 (n=${n})`);
      if (!diklaim) {
        takTerhitung++;
        for (const bag of [kal.cakupanKirim, kal.cakupanSe, kal.cakupanCi95, kal.metodeSelang] as Array<Record<string, unknown> | undefined>) assert.ok(bag?.[f] === undefined, `${id}: tak ada angka cakupan`);
        assert.equal(kal.terkalibrasi?.[f], false, id);
      } else {
        assert.ok(typeof kal.cakupanKirim?.[f] === "number", id);
        assert.ok(kal.cakupanCi95?.[f] && kal.cakupanCi95[f]![1] > kal.cakupanCi95[f]![0], `${id}: selang tidak selebar nol`);
        const m = kal.metodeSelang![f];
        const kecil = nFas(f) < 20;
        assert.equal(m, kecil || !(typeof kal.cakupanSe?.[f] === "number" && kal.cakupanSe![f]! > 0) ? "wilson" : "klaster_normal", id);
        if (m === "wilson") { wilson++; assert.equal(kal.cakupanSe![f], null, id); } else { normal++; assert.ok(kal.cakupanSe![f]! > 0, id); }
      }
      const iv = bangunInterval(kal, f, 0.5, artefak.batasAmati!, nama === "model" ? "model_gbdt" : nama === "f8" ? "aturan_f8" : "aturan_2sfca");
      assert.equal(iv.cakupanDapatDiklaim, diklaim, id);
      assert.doesNotMatch(iv.label, /± 0 poin|100 % ±/, `${id}: ${iv.label}`);
      if (!diklaim) { assert.equal(iv.cakupan, null, id); assert.match(iv.label, /tak terhitung: hanya \d+ fasilitas uji \(minimal 5\)/, id); }
    }
    // fixture: 7 keluarga dengan < 5 fasilitas (pelayanan_sosial 3, budaya 3, olahraga 4, keselamatan 2, kebencanaan 2, transportasi 1, rth 1); pendidikan (22) klaster normal; kesehatan (12) Wilson
    assert.equal(takTerhitung, FAMILIES_FIXTURE_KECIL.length, `${nama}: keluarga tak terhitung`);
    assert.ok(wilson >= 3 && normal >= 1, `${nama}: Wilson ${wilson}, normal ${normal}`);
    assert.equal(kal.metodeSelang!.pendidikan, "klaster_normal", nama); assert.equal(kal.metodeSelang!.kesehatan, "wilson", nama);
  }
  // keluarga yang tak punya fasilitas sama sekali (utilitas) tidak punya entri penanda: tanpa data, bukan "tak terhitung"
  assert.equal(artefak.konformal.f8!.cakupanDapatDiklaim?.utilitas, undefined);
  // melalui prediksiPemakaian: keluarga tak terhitung membawa cakupan_interval null dan cakupan_dapat_diklaim false
  const s = sampelDasar("kebencanaan");
  const r = prediksiPemakaian(artefak, "kebencanaan", s.dasar, s.teori);
  assert.equal(r.cakupan_dapat_diklaim, false); assert.equal(r.cakupan_interval, null); assert.equal(r.cakupan_se, null);
  assert.equal(r.interval_status, "data_kurang"); assert.match(r.interval_label ?? "", /tak terhitung: hanya 2 fasilitas uji \(minimal 5\)/);
});

/** Keluarga fixture dengan < 5 fasilitas yang punya data (JUMLAH_FIXTURE di fixture-dunia.ts). */
const FAMILIES_FIXTURE_KECIL: Family[] = ["pelayanan_sosial", "budaya", "olahraga", "keselamatan", "kebencanaan", "transportasi", "rth"];
