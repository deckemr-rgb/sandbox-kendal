// Uji ATURAN KEPUTUSAN v2 dan ketidakpastian (F19): persentil segitiga, Monte Carlo, ambang tangga keputusan, keyakinan data, syarat bersyarat, dan keterjangkauan tiap anak tangga.
// Ditulis setelah uji mutasi mandiri peninjau independen (R11) menunjukkan mutan yang selamat:
//   G4 (cabang kiri segitiga memakai (b−c), bukan (c−a)) dan G5 (aturan lama "layak bila p10 ≥ 0,8"; aturan v2 memakai peluang P dan p50, jadi ambangnya diikat di sini).
// Tiap uji menyebut mutan yang dibunuhnya. Templat sintetis bernilai tegas atau berrentang sempit dari uji-bantu.ts; tidak ada angka yang dianggap data Kendal.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ItemTornado, MasukanSistem } from "./dampak-tipe.ts";
import { KUNCI_ELASTISITAS } from "./dampak-turunan.ts";
import { hasilSistem } from "./hasil-sistem.ts";
import {
  AMBANG_KEYAKINAN_RENDAH, AMBANG_KEYAKINAN_TINGGI, AMBANG_PELUANG_BELUM, AMBANG_PELUANG_LAYAK, AMBANG_RASIO, ATURAN_KEPUTUSAN, BENIH_BAWAAN, CATATAN_JUJUR, JUDUL_REKOMENDASI, SAMPEL_BAWAAN,
  VERSI_ATURAN_KEPUTUSAN, bagianRasioMencapai, hash01, kondisiDariParameter, kondisiDariTahap, monteCarlo, nilaiSampel, p103090, pangsaAsumsiTornado, persentil, segitiga, susunKeputusan, tentukanKeyakinanData, tentukanRekomendasi, tornado,
} from "./ketidakpastian.ts";
import { aksiMini, dekat, efekKapasitas, proyekMini, rentangNb, tetapNb, templatMini } from "./uji-bantu.ts";

const M: MasukanSistem = { tahunAwal: 2026, horizon: 10, skenario: "dasar" };
const DUNIA = { zones: [] as Array<{ id: string; lon: number; lat: number; penduduk: number; nama: string; kecamatanId: string; kecamatan: string; statusPenduduk: "diestimasi" }> };

// ---- G4: persentil segitiga ------------------------------------------------------------------------------------------------------------------------------------------------------

test("segitiga: persentil pada segitiga asimetris cocok dengan hitungan tangan di kedua cabang (mutan G4: cabang kiri memakai (b−c))", () => {
  // a = 0, c (modus) = 1, b = 4 ⇒ F(c) = 0,25. Kiri: a + √(u(b−a)(c−a)) = √(4u); kanan: b − √((1−u)(b−a)(b−c)) = 4 − √(12(1−u))
  assert.equal(segitiga(0, 0, 1, 4), 0);
  assert.equal(segitiga(0.0625, 0, 1, 4), 0.5, "√(4 × 0,0625) = 0,5; mutan G4 memberi √(0,75) = 0,866");
  assert.equal(segitiga(0.25, 0, 1, 4), 1, "u = F(c) ⇒ modus");
  assert.ok(dekat(segitiga(0.5, 0, 1, 4), 4 - Math.sqrt(6)), `median ${segitiga(0.5, 0, 1, 4)}`);
  assert.ok(dekat(segitiga(0.9375, 0, 1, 4), 4 - Math.sqrt(0.75)), "cabang kanan");
  assert.ok(dekat(segitiga(1, 0, 1, 4), 4));
  // segitiga miring ke kiri (modus dekat batas atas): a = 0, c = 3, b = 4 ⇒ F(c) = 0,75; kiri √(12u)
  assert.ok(dekat(segitiga(0.1875, 0, 3, 4), Math.sqrt(0.1875 * 12)) && dekat(segitiga(0.1875, 0, 3, 4), 1.5));
  assert.ok(dekat(segitiga(0.75, 0, 3, 4), 3) && dekat(segitiga(0.9375, 0, 3, 4), 4 - Math.sqrt(0.0625 * 4 * 1)));
});

test("segitiga: invers fungsi sebaran, rata-rata (a+b+c)/3, monoton, dan kasus tepi (modus di ujung, rentang nol)", () => {
  const F = (x: number, a: number, c: number, b: number) => (x <= c ? ((x - a) ** 2) / ((b - a) * (c - a)) : 1 - ((b - x) ** 2) / ((b - a) * (b - c)));
  for (const [a, c, b] of [[0, 1, 4], [2, 5, 6], [10, 10.5, 20], [0, 3, 4]] as const) {
    let rata = 0, prev = -Infinity;
    const N = 20_000;
    for (let k = 0; k < N; k++) {
      const u = (k + 0.5) / N, x = segitiga(u, a, c, b);
      assert.ok(x >= prev - 1e-12 && x >= a && x <= b, "monoton dan di dalam [a, b]"); prev = x;
      if (k % 997 === 0) assert.ok(dekat(F(x, a, c, b), u, 1e-9), `F(Q(u)) = u pada (${a}, ${c}, ${b}), u = ${u}`);
      rata += x / N;
    }
    assert.ok(Math.abs(rata - (a + b + c) / 3) < 1e-3, `rata-rata (${a}, ${c}, ${b}) = ${rata}`);
  }
  assert.equal(segitiga(0.3, 5, 5, 5), 5, "a = b ⇒ nilai tegas"); assert.equal(segitiga(0.3, 7, 7, 3), 7, "b < a dianggap tegas pada a");
  assert.ok(dekat(segitiga(0.4, 0, 0, 4), 4 - Math.sqrt(0.6 * 16)), "modus di batas bawah ⇒ hanya cabang kanan");
  assert.ok(dekat(segitiga(0.4, 0, 4, 4), Math.sqrt(0.4 * 16)), "modus di batas atas ⇒ hanya cabang kiri");
});

test("hash01 dan nilaiSampel: deterministik, di [0,1), merata, tak bergantung urutan; parameter permintaan terkunci pada skenario, lainnya disampel di dalam rentang", () => {
  assert.equal(hash01(1, 2, "x"), hash01(1, 2, "x")); assert.notEqual(hash01(1, 2, "x"), hash01(1, 3, "x")); assert.notEqual(hash01(1, 2, "x"), hash01(2, 2, "x")); assert.notEqual(hash01(1, 2, "x"), hash01(1, 2, "y"));
  let jumlah = 0; const N = 4000;
  for (let i = 0; i < N; i++) { const h = hash01(BENIH_BAWAAN, i, "k"); assert.ok(h >= 0 && h < 1); jumlah += h; }
  assert.ok(Math.abs(jumlah / N - 0.5) < 0.03, `rata-rata hash ${jumlah / N}`);
  const nb = rentangNb(10, 20, 50);
  assert.equal(nilaiSampel(1, 5, "rendah", "permintaan:awal", nb), 10); assert.equal(nilaiSampel(1, 9, "tinggi", "permintaan:awal", nb), 50);
  for (let i = 0; i < 200; i++) { const v = nilaiSampel(BENIH_BAWAAN, i, "dasar", "biaya:dasar", nb); assert.ok(v >= 10 && v <= 50); }
  assert.equal(nilaiSampel(1, 1, "dasar", "biaya:dasar", rentangNb(7, 7, 7)), 7, "rentang nol ⇒ nilai tegas");
  assert.deepEqual([0, 1, 2, 3, 4].map(u => persentil([1, 2, 3, 4, 5], u / 4)), [1, 2, 3, 4, 5]);
  assert.equal(persentil([], 0.5), 0);
  assert.deepEqual(p103090([5, 1, 3, 2, 4, 9, 7, 8, 6, 10]), { p10: 1.9, p50: 5.5, p90: 9.1 });
});

// ---- G5: tangga keputusan v2 -----------------------------------------------------------------------------------------------------------------------------------------------------

test("tentukanRekomendasi v2: ambang tegas pada peluang P (0,2 dan 0,8), p50 ≥ 1, dan p90 < 1; kualitas data tidak memengaruhi status (mutan G5: ambang lama atau berubah)", () => {
  assert.equal(VERSI_ATURAN_KEPUTUSAN, 2); assert.equal(AMBANG_PELUANG_LAYAK, 0.8); assert.equal(AMBANG_PELUANG_BELUM, 0.2); assert.equal(AMBANG_RASIO, 1);
  const r = (p10: number, p50: number, p90: number) => ({ p10, p50, p90 });
  // layak: P ≥ 0,8 DAN p50 ≥ 1
  assert.equal(tentukanRekomendasi(r(0.5, 1.5, 3), 0.8), "layak");
  assert.equal(tentukanRekomendasi(r(0.5, 1.5, 3), 0.7999), "layak_bersyarat", "tepat di bawah 0,8");
  assert.equal(tentukanRekomendasi(r(0.5, 1, 3), 0.9), "layak", "p50 = 1 memenuhi");
  assert.equal(tentukanRekomendasi(r(0.5, 0.999, 3), 0.9), "layak_bersyarat", "p50 di bawah 1 tidak boleh layak walau P tinggi");
  assert.equal(tentukanRekomendasi(r(1.2, 2, 3), 1), "layak");
  // belum layak: p90 < 1 ATAU P < 0,2
  assert.equal(tentukanRekomendasi(r(0, 0.5, 0.999), 0.5), "belum_layak", "p90 tepat di bawah 1");
  assert.equal(tentukanRekomendasi(r(0, 0.5, 1), 0.5), "layak_bersyarat", "p90 = 1 belum cukup untuk menolak");
  assert.equal(tentukanRekomendasi(r(0, 0.5, 3), 0.1999), "belum_layak", "P tepat di bawah 0,2");
  assert.equal(tentukanRekomendasi(r(0, 0.5, 3), 0.2), "layak_bersyarat", "P = 0,2 masih bersyarat");
  assert.equal(tentukanRekomendasi(r(0, 0, 0), 0), "belum_layak");
  // aturan lama (v1: layak bila p10 ≥ 0,8; bersyarat bila p10 ≥ 0,3 dan seterusnya) tidak berlaku: p10 tinggi tanpa peluang tinggi bukan layak
  assert.equal(tentukanRekomendasi(r(0.9, 0.95, 1.2), 0.45), "layak_bersyarat", "p10 ≥ 0,8 TIDAK lagi menjadikan layak");
  assert.equal(tentukanRekomendasi(r(0, 3, 9), 0.79), "layak_bersyarat", "p10 = 0 tidak menutup jalan menuju bersyarat");
  // teks aturan tertulis memuat ambang yang sama (tidak boleh menyimpang dari kode)
  for (const s of ["versi 2", "belum_layak", "layak_bersyarat", "data_kurang", "p90 < 1", `P < ${100 * AMBANG_PELUANG_BELUM}%`, `P ≥ ${100 * AMBANG_PELUANG_LAYAK}%`, "p50 ≥ 1", `${100 * AMBANG_KEYAKINAN_RENDAH}%`, `${100 * AMBANG_KEYAKINAN_TINGGI}%`, "umur ekonomis"]) {
    assert.ok(ATURAN_KEPUTUSAN.includes(s), `aturan memuat "${s}"`);
  }
  assert.match(CATATAN_JUJUR, /bukan prediksi/); assert.match(CATATAN_JUJUR, /bukan model pembelajaran mesin/);
  for (const k of ["layak", "layak_bersyarat", "belum_layak", "data_kurang"] as const) assert.ok(JUDUL_REKOMENDASI[k].length > 10);
});

test("keyakinan data: tinggi ≤ 0,2, sedang di antaranya, rendah > 0,5 dari ayunan hasil berasal dari angka tak bersumber; pangsa asumsi dari tornado", () => {
  assert.equal(tentukanKeyakinanData(0), "tinggi"); assert.equal(tentukanKeyakinanData(0.2), "tinggi"); assert.equal(tentukanKeyakinanData(0.2001), "sedang");
  assert.equal(tentukanKeyakinanData(0.5), "sedang"); assert.equal(tentukanKeyakinanData(0.5001), "rendah"); assert.equal(tentukanKeyakinanData(1), "rendah");
  const item = (parameter: string, ayunan: number, status: ItemTornado["status"]): ItemTornado => ({ parameter, label: parameter, hasilRendah: 0, hasilDasar: 0, hasilTinggi: ayunan, ayunan, pangsaPengaruh: 0, status });
  assert.ok(dekat(pangsaAsumsiTornado([item("a", 3, "asumsi"), item("b", 1, "diestimasi")]), 0.75));
  assert.equal(pangsaAsumsiTornado([item("a", 2, "teramati"), item("b", 2, "diestimasi")]), 0);
  assert.equal(pangsaAsumsiTornado([item("a", 0, "asumsi"), item("b", 0, "teramati")]), 0.5, "tanpa ayunan: menurut jumlah parameter");
  assert.equal(pangsaAsumsiTornado([]), 1, "tanpa parameter: tak diketahui dianggap tak bersumber (jujur ke sisi rendah)");
});

test("syarat bersyarat: peluang kondisional dihitung tepat dari sampel; tidak informatif (selalu atau tak pernah terpenuhi) ⇒ null", () => {
  const rasio = [2, 0.5, 3, 0.1, 1.5, 0.2];
  const k = kondisiDariTahap(rasio, [true, false, true, false, true, false], [{ id: "t1", label: "Terminal" }])!;
  assert.equal(k.jenis, "titik_sempit"); assert.deepEqual(k.rujukan, ["t1"]);
  assert.equal(k.peluangSyarat, 0.5); assert.equal(k.peluangLayakBilaTerpenuhi, 1, "3 dari 3 sampel bersyarat ≥ 1"); assert.equal(k.peluangLayakBilaTidak, 0);
  assert.match(k.kalimat, /Terminal/); assert.match(k.kalimat, /50%/); assert.match(k.kalimat, /100%/);
  assert.equal(kondisiDariTahap(rasio, rasio.map(() => true), [{ id: "t1", label: "T" }]), null, "selalu terpenuhi");
  assert.equal(kondisiDariTahap(rasio, rasio.map(() => false), [{ id: "t1", label: "T" }]), null, "tak pernah terpenuhi");
  assert.equal(kondisiDariTahap(rasio, [true, false], [{ id: "t1", label: "T" }]), null, "larik tak sejajar");
  // syarat parameter: arah "tinggi" ⇒ nilai ≥ dasar; "rendah" ⇒ ≤ dasar
  const nilai = [10, 4, 12, 3, 11, 2];
  const p = kondisiDariParameter(rasio, nilai, { kunci: "x", label: "Permintaan", dasar: 5, arah: "tinggi" })!;
  assert.equal(p.jenis, "parameter"); assert.equal(p.peluangSyarat, 0.5); assert.equal(p.peluangLayakBilaTerpenuhi, 1); assert.equal(p.peluangLayakBilaTidak, 0); assert.match(p.kalimat, /Permintaan/);
  const q = kondisiDariParameter(rasio, nilai, { kunci: "x", label: "Biaya", dasar: 5, arah: "rendah" })!;
  assert.equal(q.peluangSyarat, 0.5); assert.equal(q.peluangLayakBilaTerpenuhi, 0); assert.equal(q.peluangLayakBilaTidak, 1);
  assert.equal(kondisiDariParameter(rasio, nilai, { kunci: "x", label: "L", dasar: 0, arah: "tinggi" }), null);
});

// ---- Monte Carlo -----------------------------------------------------------------------------------------------------------------------------------------------------------------

test("monteCarlo: deterministik pada benih tetap, benih lain berbeda, P = pangsa sampel dengan rasio ≥ 1, persentil dari sampel terurut, sampel di dalam rentang", () => {
  const t = templatMini({ tahap: [{ id: "t1", label: "Tahap 1", satuanFisik: "unit", urutan: 1, kapasitasAwal: rentangNb(80_000, 100_000, 120_000), deskripsiAwam: "uji" }],
    aksi: [aksiMini({ efek: [efekKapasitas("t1", { rendah: 4_000, dasar: 10_000, tinggi: 14_000 })], biayaPerSatuan: rentangNb(2, 4, 8) })], opexRasio: rentangNb(0.05, 0.1, 0.15), umurEkonomisTahun: rentangNb(15, 25, 35) });
  const p = proyekMini(t, { biayaMiliar: 8 }); // biaya dipilih agar sebaran rasio melintasi 1 (uji sintetis, bukan data)
  const a = monteCarlo(t, [p], M, { sampel: 120, benih: 5 }), b = monteCarlo(t, [p], M, { sampel: 120, benih: 5 }), c = monteCarlo(t, [p], M, { sampel: 120, benih: 6 });
  assert.deepEqual(a.rasioSampel, b.rasioSampel); assert.notDeepEqual(a.rasioSampel, c.rasioSampel);
  assert.equal(a.sampel, 120); assert.equal(a.rasioSampel.length, 120); assert.equal(a.benih, 5);
  assert.equal(a.peluangRasioMinSatu, a.rasioSampel.filter(r => r >= 1).length / 120);
  const urut = [...a.rasioSampel].sort((x, y) => x - y);
  assert.deepEqual(a.rasio, { p10: persentil(urut, 0.1), p50: persentil(urut, 0.5), p90: persentil(urut, 0.9) });
  assert.ok(a.rasio.p10 <= a.rasio.p50 && a.rasio.p50 <= a.rasio.p90 && a.rasio.p90 > a.rasio.p10, "rentang parameter menghasilkan sebaran rasio");
  assert.ok(a.rasioH10.p50 <= a.rasio.p50 + 1e-9 || a.rasioH10.p50 > 0, "pembanding 10 tahun dilaporkan");
  assert.ok(a.peluangRasioMinSatu > 0 && a.peluangRasioMinSatu < 1, `sebaran melintasi 1: P = ${a.peluangRasioMinSatu}`);
  assert.equal(a.tanpaBiaya, false); assert.deepEqual(a.tahapSasaran, ["t1"]); assert.equal(a.sasaranSempit!.length, 120);
  assert.equal(SAMPEL_BAWAAN, 400);
  // tanpa proyek: tidak ada tahap sasaran dan rasio 0
  const kosong = monteCarlo(t, [], M, { sampel: 20 });
  assert.equal(kosong.sasaranSempit, null); assert.ok(kosong.rasioSampel.every(r => r === 0)); assert.equal(kosong.tanpaBiaya, true);
});

test("capex ikut Monte Carlo dan tornado: rasio sampel × (capex sampel ÷ dasar) = rasio dengan capex tetap, dan biaya per satuan aksi muncul di tornado dengan ayunan tepat (mutan N6: capex tak diacak)", () => {
  const kunci = "aksi:a1:biayaPerSatuan";
  const tetapCapex = templatMini({ aksi: [aksiMini({ biayaPerSatuan: tetapNb(2) })] }), acakCapex = templatMini({ aksi: [aksiMini({ biayaPerSatuan: rentangNb(1, 2, 4) })] });
  const p = proyekMini(tetapCapex);
  const n = 60, benih = 11;
  const tetap = monteCarlo(tetapCapex, [p], M, { sampel: n, benih }), acak = monteCarlo(acakCapex, [p], M, { sampel: n, benih });
  const nilai = Array.from({ length: n }, (_, s) => nilaiSampel(benih, s, "dasar", kunci, acakCapex.aksi[0].biayaPerSatuan));
  assert.ok(nilai.every(c => c >= 1 && c <= 4) && new Set(nilai).size > n / 2, "capex tersampel dalam rentang dan bervariasi");
  for (let s = 0; s < n; s++) assert.ok(dekat(acak.rasioSampel[s] * (nilai[s] / 2), tetap.rasioSampel[s], 1e-9), `sampel ${s}: rasio berbanding terbalik dengan capex tersampel`);
  assert.notDeepEqual(acak.rasioSampel, tetap.rasioSampel);
  // tornado: parameter capex hadir hanya bila berrentang; pada capex 1 (0,5×) rasio 2× dasar, pada capex 4 (2×) rasio 0,5× dasar
  const torn = tornado(acakCapex, [p], M), item = torn.find(x => x.parameter === kunci);
  assert.ok(item, "capex berrentang masuk tornado");
  assert.ok(dekat(item.hasilRendah, 2 * item.hasilDasar, 1e-12) && dekat(item.hasilTinggi, 0.5 * item.hasilDasar, 1e-12), "capex rendah menggandakan rasio, capex tinggi menyetengahkannya");
  assert.ok(dekat(item.ayunan, 1.5 * item.hasilDasar, 1e-12) && item.status === "asumsi");
  assert.equal(tornado(tetapCapex, [p], M).some(x => x.parameter === kunci), false, "capex tetap tidak masuk tornado");
});

test("elastisitas biaya (F18b): terdaftar di tornado dengan ayunan nol pada rasio, terkunci pada skenario (bukan disampel), dan seri MC `terserap` mengikutinya", () => {
  const dasarT = templatMini();
  const t = templatMini({
    biaya: { ...dasarT.biaya, dasarPerSatuanRpRibu: tetapNb(150) }, // biaya sistem 150 > alternatif 100 ⇒ hanya bagian (150/100)^ε yang tetap memakai sistem
    permintaan: { ...dasarT.permintaan, elastisitasBiaya: rentangNb(-2, -1, -0.3) },
    aksi: [aksiMini({ biayaPerSatuan: rentangNb(1, 2, 4) })],
  });
  const p = proyekMini(t);
  // tornado (biaya sistem 50 < alternatif 100 ⇒ ada manfaat): elastisitas ikut tercatat (status asumsi) tetapi rasio manfaat-biaya tidak bergantung padanya; pangsa tetap berjumlah 1 dan item lain tetap berayun
  const tManfaat = templatMini({ permintaan: t.permintaan, aksi: t.aksi });
  const torn = tornado(tManfaat, [proyekMini(tManfaat)], M), e = torn.find(x => x.parameter === KUNCI_ELASTISITAS);
  assert.ok(e, "elastisitas terdaftar di tornado");
  assert.equal(e.ayunan, 0); assert.equal(e.hasilRendah, e.hasilTinggi); assert.equal(e.hasilRendah, e.hasilDasar); assert.equal(e.pangsaPengaruh, 0); assert.equal(e.status, "asumsi");
  assert.ok(torn.some(x => x.ayunan > 0) && dekat(torn.reduce((a, x) => a + x.pangsaPengaruh, 0), 1, 1e-12));
  for (let i = 1; i < torn.length; i++) assert.ok(torn[i - 1].ayunan >= torn[i].ayunan, "urut menurun menurut ayunan");
  // MC: seri terserap ada; dalam satu skenario ε tidak disampel (semua persentil sama), antar skenario mengikuti ε = −2 / −1 / −0,3
  const akhir = (skenario: "rendah" | "dasar" | "tinggi") => {
    const mc = monteCarlo(t, [p], { ...M, skenario }, { sampel: 40, benih: 5 }), r = mc.persentilSeri.terserap;
    assert.ok(r && r.p50.length === M.horizon, `seri terserap (${skenario})`);
    for (let i = 0; i < M.horizon; i++) assert.ok(dekat(r.p10[i], r.p90[i], 1e-9), `ε tak disampel: p10 = p90 pada tahun ${i} (${skenario})`);
    return r.p50[M.horizon - 1];
  };
  // kapasitas penuh sejak rampa 4 tahun: +10.000 × 5 = 50.000 satuan tertangani tambahan; terserap = tertangani × (150/100)^ε
  assert.ok(dekat(akhir("rendah"), 50_000 * Math.pow(1.5, -2), 1e-6), `ε = −2: ${akhir("rendah")}`);
  assert.ok(dekat(akhir("dasar"), 50_000 * Math.pow(1.5, -1), 1e-6), `ε = −1: ${akhir("dasar")}`);
  assert.ok(dekat(akhir("tinggi"), 50_000 * Math.pow(1.5, -0.3), 1e-6), `ε = −0,3: ${akhir("tinggi")}`);
  assert.ok(akhir("rendah") < akhir("dasar") && akhir("dasar") < akhir("tinggi"), "makin peka (ε makin negatif) makin sedikit layanan terserap");
  // manfaat pengguna (dan rasio) tak berubah oleh ε: seri manfaat_pengguna identik pada ε lain
  const lain = templatMini({ biaya: t.biaya, permintaan: { ...t.permintaan, elastisitasBiaya: tetapNb(-0.3, "asumsi") }, aksi: t.aksi });
  const a = monteCarlo(t, [p], M, { sampel: 40, benih: 5 }), b = monteCarlo(lain, [p], M, { sampel: 40, benih: 5 });
  assert.deepEqual(a.rasioSampel, b.rasioSampel); assert.deepEqual(a.persentilSeri.manfaat_pengguna, b.persentilSeri.manfaat_pengguna);
});

// ---- keterjangkauan tangga keputusan dengan simulasi sungguhan (templat sintetis) -------------------------------------------------------------------------------------------

const kuat = () => templatMini({
  tahap: [{ id: "t1", label: "Tahap 1", satuanFisik: "unit", urutan: 1, kapasitasAwal: rentangNb(95_000, 100_000, 105_000), deskripsiAwam: "uji" }],
  aksi: [aksiMini({ efek: [efekKapasitas("t1", { rendah: 9_500, dasar: 10_000, tinggi: 10_500 })], biayaPerSatuan: rentangNb(0.18, 0.2, 0.22) })],
  opexRasio: rentangNb(0.08, 0.1, 0.12), umurEkonomisTahun: rentangNb(18, 20, 22),
});

test("tangga: proyek kokoh ⇒ layak (P ≥ 80% dan p50 ≥ 1), tanpa syarat; keyakinan data mengikuti status angka, bukan hasil", () => {
  const t = kuat(), p = proyekMini(t, { biayaMiliar: 1 });
  const h = hasilSistem(DUNIA, t, [p], M, { sampel: 150, benih: 9 });
  const k = h.keputusan;
  assert.equal(k.rekomendasi, "layak"); assert.ok(k.peluangRasioMinSatu >= AMBANG_PELUANG_LAYAK && k.rasioManfaatBiaya.p50 >= 1, `${k.peluangRasioMinSatu} ${k.rasioManfaatBiaya.p50}`);
  assert.equal(k.kondisi, null, "layak tidak membutuhkan syarat tertulis");
  assert.equal(k.versiAturan, 2); assert.match(k.judul, /^Layak:/);
  assert.equal(k.keyakinanData, "rendah", "semua parameter berstatus asumsi ⇒ keyakinan rendah walau rasio tinggi");
  assert.match(k.alasan[2], /berdasarkan asumsi, belum terverifikasi data/);
  assert.match(k.alasan[0], /peluang manfaat ≥ biaya \d+%/);
  assert.ok(k.rasioManfaatBiayaH10.p50 <= k.rasioManfaatBiaya.p50 + 1e-9 || k.rasioManfaatBiayaH10.p50 > 0);
  assert.equal(k.horizonDariUmurEkonomis, true); assert.equal(k.horizonEkonomiTahun, 3 + 20, "jeda 3 tahun + umur dasar 20");
});

test("tangga: proyek yang gagal di hampir semua simulasi ⇒ belum_layak; tanpa proyek, tanpa simulasi, atau tanpa biaya ⇒ data_kurang (hanya bila tak dapat dihitung)", () => {
  const t = kuat(), mahal = proyekMini(t, { biayaMiliar: 5_000 });
  const h = hasilSistem(DUNIA, t, [mahal], M, { sampel: 120, benih: 9 });
  assert.equal(h.keputusan.rekomendasi, "belum_layak"); assert.ok(h.keputusan.peluangRasioMinSatu < AMBANG_PELUANG_BELUM); assert.match(h.keputusan.judul, /^Belum layak:/);
  assert.equal(h.keputusan.kondisi, null, "belum layak tidak membawa syarat");
  assert.equal(hasilSistem(DUNIA, t, [], M).keputusan.rekomendasi, "data_kurang");
  assert.equal(hasilSistem(DUNIA, t, [proyekMini(t)], M, { mc: false }).keputusan.rekomendasi, "data_kurang");
  const gratis = templatMini({ opexRasio: rentangNb(0, 0, 0.0000001), aksi: [aksiMini({ biayaPerSatuan: rentangNb(0.5, 1, 1.5) })] });
  const tanpaBiaya = hasilSistem(DUNIA, gratis, [proyekMini(gratis, { biayaMiliar: 0 })], M, { sampel: 30 });
  assert.equal(tanpaBiaya.keputusan.rekomendasi, "data_kurang", "biaya nol ⇒ rasio tak terdefinisi");
  assert.match(tanpaBiaya.keputusan.alasan[0], /nol/);
});

test("tangga: bila hasil bergantung pada tahap mana yang menjadi titik sempit ⇒ layak_bersyarat dengan syarat tertulis, peluang, dan peluang kondisional yang konsisten", () => {
  // t1 dan t2 berkapasitas awal tak pasti dan saling menutupi: tambahan pada t1 hanya berguna bila t1 yang menjadi titik sempit (peluang ≈ 45%)
  const t = templatMini({
    tahap: [
      { id: "t1", label: "Tahap 1", satuanFisik: "unit", urutan: 1, kapasitasAwal: rentangNb(70_000, 100_000, 130_000), deskripsiAwam: "uji" },
      { id: "t2", label: "Tahap 2", satuanFisik: "unit", urutan: 2, kapasitasAwal: rentangNb(80_000, 105_000, 130_000), deskripsiAwam: "uji" },
    ],
    aksi: [aksiMini({ efek: [efekKapasitas("t1", 10_000)], biayaPerSatuan: rentangNb(0.18, 0.2, 0.22) })],
    opexRasio: rentangNb(0.08, 0.1, 0.12), umurEkonomisTahun: rentangNb(18, 20, 22),
  });
  const p = proyekMini(t, { biayaMiliar: 0.25 });
  const h = hasilSistem(DUNIA, t, [p], M, { sampel: 300, benih: 21 });
  const k = h.keputusan;
  assert.equal(k.rekomendasi, "layak_bersyarat", `P = ${k.peluangRasioMinSatu}, p50 = ${k.rasioManfaatBiaya.p50}`);
  assert.ok(k.peluangRasioMinSatu >= AMBANG_PELUANG_BELUM && k.peluangRasioMinSatu < AMBANG_PELUANG_LAYAK);
  const c = k.kondisi!;
  assert.ok(c, "layak_bersyarat harus membawa syarat tertulis"); assert.equal(c.jenis, "titik_sempit"); assert.deepEqual(c.rujukan, ["t1"]);
  assert.ok(c.peluangSyarat > 0.2 && c.peluangSyarat < 0.8, `peluang syarat ${c.peluangSyarat}`);
  assert.ok(c.peluangLayakBilaTerpenuhi > 0.9, "bila t1 titik sempit, proyek hampir pasti layak"); assert.equal(c.peluangLayakBilaTidak, 0, "bila bukan, manfaat nol");
  // hukum peluang total: P = P(syarat)·P(layak|ya) + (1 − P(syarat))·P(layak|tidak)
  assert.ok(Math.abs(k.peluangRasioMinSatu - (c.peluangSyarat * c.peluangLayakBilaTerpenuhi + (1 - c.peluangSyarat) * c.peluangLayakBilaTidak)) < 1e-9);
  assert.match(k.alasan[1], /Layak bila tahap Tahap 1 menjadi titik sempit/); assert.match(k.alasan[2], /Keyakinan data/);
  assert.match(k.judul, /^Layak bersyarat:/);
  assert.ok(k.alasan[0].includes(`${Math.round(100 * k.peluangRasioMinSatu)}%`), "kalimat pertama menyebut peluangnya");
});

test("susunKeputusan: tiga alasan pertama tetap berurutan (angka, syarat atau sebab, keyakinan jujur) dan semua bidang aturan v2 terisi", () => {
  const torn: ItemTornado[] = [{ parameter: "tahap:t1:kapasitasAwal", label: "Kapasitas awal Tahap 1", hasilRendah: 0, hasilDasar: 1, hasilTinggi: 3, ayunan: 3, pangsaPengaruh: 1, status: "asumsi" }];
  const k = susunKeputusan({
    ada: true, rasio: { p10: 0, p50: 0.9, p90: 2.5 }, rasioH10: { p10: 0, p50: 0.5, p90: 1.5 }, peluang: 0.45, torn, kondisi: () => null, sebab: ["Titik sempit tetap di Tahap 1 pada akhir horizon."], catatanSyarat: ["Catatan templat."],
    peringatanTitikSempit: null, titikSempitSetelah: "t2", titikSempitSebelum: "t1", horizonEkonomi: 33, horizonDariUmur: true, umurEkonomis: rentangNb(20, 30, 40), tahunAwal: 2026, subjek: "pengguna", sampel: SAMPEL_BAWAAN,
  });
  assert.equal(k.rekomendasi, "layak_bersyarat"); assert.equal(k.versiAturan, 2); assert.equal(k.peluangRasioMinSatu, 0.45); assert.equal(k.keyakinanData, "rendah"); assert.equal(k.pangsaAsumsiTakBersumber, 1);
  assert.match(k.alasan[0], /0,90 kali biaya/); assert.match(k.alasan[0], /45%/); assert.match(k.alasan[0], /umur ekonomis aset/);
  assert.match(k.alasan[1], /Syarat khusus|Titik sempit tetap/); assert.match(k.alasan[2], /belum terverifikasi data/);
  assert.match(k.alasan[k.alasan.length - 1], /Pembanding 10 tahun pertama sejak 2026: rasio tengah 0,50/);
  assert.equal(k.horizonEkonomiTahun, 33); assert.equal(k.horizonDariUmurEkonomis, true); assert.equal(k.umurEkonomis.rentang.dasar, 30); assert.deepEqual(k.rasioManfaatBiayaH10, { p10: 0, p50: 0.5, p90: 1.5 });
  assert.equal(k.aturan, ATURAN_KEPUTUSAN); assert.equal(k.catatanJujur, CATATAN_JUJUR);
  assert.ok(k.syaratData.some(s => s.includes("Kapasitas awal Tahap 1")), "angka tak bersumber ditagih datanya");
  // tak dapat dihitung ⇒ data_kurang dengan alasan tertulis (bukan status data buruk)
  const x = susunKeputusan({ ada: false, alasanTakAda: "Tidak ada proyek.", rasio: { p10: 0, p50: 0, p90: 0 }, rasioH10: { p10: 0, p50: 0, p90: 0 }, peluang: 0, torn: [], kondisi: () => null, sebab: [], catatanSyarat: [],
    peringatanTitikSempit: null, titikSempitSetelah: "-", titikSempitSebelum: "-", horizonEkonomi: 0, horizonDariUmur: false, umurEkonomis: rentangNb(20, 30, 40), tahunAwal: 2026, subjek: "warga", sampel: 0 });
  assert.equal(x.rekomendasi, "data_kurang"); assert.deepEqual(x.alasan, ["Tidak ada proyek."]);
  assert.equal(x.sampel, 0); assert.equal(x.peluangGalatBaku, 0); assert.equal(x.pratinjau, false, "tanpa simulasi tidak ada yang dipratinjau"); assert.equal(x.biayaImpas, null);
});

test("peluang P (mutan K6: r > 1 bukan r ≥ 1): rasio PERSIS sama dengan ambang dihitung berhasil; 4 dari 5 simulasi ≥ 1 ⇒ P = 0,8 tepat ambang layak ⇒ layak; Monte Carlo memakai definisi yang sama", () => {
  assert.equal(bagianRasioMencapai([0.5, 1, 1, 2]), 0.75, "dua rasio tepat 1 dihitung berhasil");
  assert.equal(bagianRasioMencapai([1]), 1); assert.equal(bagianRasioMencapai([0.9999999999999999]), 0, "satu ulp di bawah 1 gagal"); assert.equal(bagianRasioMencapai([]), 0, "tanpa simulasi ⇒ 0, bukan NaN");
  assert.equal(bagianRasioMencapai([2, 3, 4], 3), 2 / 3, "ambang lain: 3 dan 4 mencapai 3");
  const lima = [0.5, 1, 1.5, 2, 3];
  assert.equal(bagianRasioMencapai(lima), AMBANG_PELUANG_LAYAK, "tepat 80%");
  assert.equal(tentukanRekomendasi(p103090(lima), bagianRasioMencapai(lima)), "layak", "P = 0,8 tepat ambang ⇒ layak (≥), asalkan rasio tengah ≥ 1");
  const t = templatMini(), mc = monteCarlo(t, [proyekMini(t)], M, { sampel: 30 });
  assert.equal(mc.peluangRasioMinSatu, bagianRasioMencapai(mc.rasioSampel));
  assert.equal(monteCarlo(t, [], M, { sampel: 0 }).peluangRasioMinSatu, 0, "tanpa simulasi ⇒ 0");
});
