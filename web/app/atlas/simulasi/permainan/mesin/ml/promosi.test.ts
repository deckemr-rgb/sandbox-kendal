import test from "node:test";
import assert from "node:assert/strict";
import { AMBANG_PROMOSI, DAFTAR_SYARAT, SELISIH_F8_MAKS, putuskanPromosi, ringkasanAwam, terapkanKesesuaianF8, terapkanKestabilan, type IdSyarat, type KeputusanPromosi, type UlanganPromosi } from "./promosi.ts";
import { POLA_TITIK_DESIMAL } from "./format.ts";

const baik = { family: "pendidikan" as const, nFasilitas: 40, maeModel: 0.08, maeAturan: 0.2, cakupan: 0.8 };

test("memenuhi semua syarat → dipromosikan dengan alasan tertulis", () => {
  const k = putuskanPromosi(baik);
  assert.equal(k.status, "dipromosikan");
  assert.equal(k.sumber, "model");
  assert.ok(k.alasan.length >= 3 && k.alasan.every(a => a.length > 10));
});

test("n fasilitas < 20 → data_kurang, jatuh ke aturan ahli, walau skor sempurna", () => {
  for (const n of [0, 1, 19]) {
    const k = putuskanPromosi({ ...baik, nFasilitas: n, maeModel: 0.001 });
    assert.equal(k.status, "data_kurang");
    assert.equal(k.sumber, "aturan");
    assert.match(k.alasan[0], /Data kurang.*minimal 20/);
  }
  assert.equal(putuskanPromosi({ ...baik, nFasilitas: 20 }).status, "dipromosikan");
});

test("model yang tidak mengalahkan aturan ahli ditolak (ambang 0,95)", () => {
  const sama = putuskanPromosi({ ...baik, maeModel: 0.2 });
  assert.equal(sama.status, "aturan");
  assert.match(sama.alasan.join(" "), /tidak cukup mengalahkan/);
  assert.equal(putuskanPromosi({ ...baik, maeModel: 0.191 }).status, "aturan", "0,191 > 0,95×0,2 = 0,19");
  assert.equal(putuskanPromosi({ ...baik, maeModel: 0.19 }).status, "dipromosikan", "tepat di ambang lulus");
  assert.equal(putuskanPromosi({ ...baik, maeModel: 0.5 }).sumber, "aturan");
});

test("cakupan di luar [0,75; 0,85] ditolak, batas inklusif", () => {
  assert.equal(putuskanPromosi({ ...baik, cakupan: 0.74 }).status, "aturan");
  assert.equal(putuskanPromosi({ ...baik, cakupan: 0.86 }).status, "aturan");
  assert.equal(putuskanPromosi({ ...baik, cakupan: 0.75 }).status, "dipromosikan");
  assert.equal(putuskanPromosi({ ...baik, cakupan: 0.85 }).status, "dipromosikan");
  assert.match(putuskanPromosi({ ...baik, cakupan: 0.6 }).alasan.join(" "), /tidak terkalibrasi/);
});

test("skor tak lengkap (NaN) tidak pernah dipromosikan", () => {
  for (const ubah of [{ maeModel: NaN }, { maeAturan: NaN }, { cakupan: NaN }, { maeAturan: Infinity }]) {
    assert.equal(putuskanPromosi({ ...baik, ...ubah }).status, "aturan");
  }
});

test("aturan aturan ahli MAE 0 (penyebut nol): model tidak lolos kecuali ikut 0", () => {
  assert.equal(putuskanPromosi({ ...baik, maeAturan: 0, maeModel: 0.01 }).status, "aturan");
  assert.equal(putuskanPromosi({ ...baik, maeAturan: 0, maeModel: 0 }).status, "dipromosikan");
});

test("ambang sesuai spesifikasi", () => {
  assert.deepEqual({ ...AMBANG_PROMOSI }, { nFasilitasMin: 20, rasioMae: 0.95, cakupanMin: 0.75, cakupanMaks: 0.85 });
});

test("target degenerat (simpangan baku 0) tidak pernah dipromosikan, bahkan bila MAE tampak lebih baik", () => {
  const k = putuskanPromosi({ ...baik, maeModel: 0, maeAturan: 0.2, sdTarget: 0 });
  assert.equal(k.status, "data_kurang");
  assert.equal(k.sumber, "aturan");
  assert.ok(k.alasan.join(" ").includes("tidak bervariasi"));
});

test("unggul hanya pada skenario campuran tetapi tidak pada skenario dasar → tidak dipromosikan", () => {
  const k = putuskanPromosi({ ...baik, maeRataRata: 0.2, dasar: { maeModel: 0.121, maeAturan: 0.3, maeRataRata: 0.12, n: 40 } });
  assert.equal(k.status, "aturan");
  assert.ok(k.alasan.some(a => /skenario dasar saja/.test(a) && /bukan pada keadaan dasar/.test(a)));
  const ok = putuskanPromosi({ ...baik, maeRataRata: 0.2, dasar: { maeModel: 0.05, maeAturan: 0.3, maeRataRata: 0.12, n: 40 } });
  assert.equal(ok.status, "dipromosikan");
});

test("format angka: alasan promosi memakai koma desimal (0,95 dan [0,75; 0,85]), tidak pernah titik desimal", () => {
  const semua: string[] = [];
  const skenario = [
    baik, { ...baik, maeModel: 0.5 }, { ...baik, cakupan: 0.6 }, { ...baik, nFasilitas: 5 }, { ...baik, sdTarget: 0 }, { ...baik, maeModel: NaN },
    { ...baik, maeRataRata: 0.2, dasar: { maeModel: 0.121, maeAturan: 0.3, maeRataRata: 0.12, n: 40 } },
    { ...baik, maeRataRata: 0.2, dasar: { maeModel: 0.05, maeAturan: 0.3, maeRataRata: 0.12, n: 40 } },
  ];
  for (const k of skenario) semua.push(...putuskanPromosi(k).alasan);
  const t = putuskanPromosi({ ...baik, maeRataRata: 0.2 }).alasan.join(" ");
  assert.match(t, /0,95 ×/);
  assert.match(t, /\[0,75; 0,85\]/);
  for (const a of semua) assert.ok(!POLA_TITIK_DESIMAL.test(a), `titik desimal pada: ${a}`);
});

const utama = (ubah: Partial<Parameters<typeof putuskanPromosi>[0]> = {}): KeputusanPromosi => putuskanPromosi({ ...baik, ...ubah });
const ulangan = (jenis: UlanganPromosi["jenis"], label: string, k: KeputusanPromosi | undefined): UlanganPromosi => ({ jenis, label, keputusan: k });

test("kestabilan: dipromosikan hanya bila SEMUA ulangan (lipatan lain dan benih dunia lain) memilih model", () => {
  const ok = utama();
  const semua = terapkanKestabilan(ok, [ulangan("pembagian_lipatan", "lipatan +1", utama()), ulangan("benih_dunia", "benih dunia 31337", utama()), ulangan("benih_dunia", "benih dunia 99", utama())]);
  assert.equal(semua.keputusan.sumber, "model");
  assert.equal(semua.stabilitas.lulus, 4); assert.equal(semua.stabilitas.dari, 4);
  assert.match(semua.keputusan.alasan.at(-1)!, /Stabil: model dipilih pada 4 dari 4/);
  // satu benih dunia membalik → jatuh ke aturan, alasan menyebut benih itu
  const gagal = terapkanKestabilan(ok, [ulangan("pembagian_lipatan", "lipatan +1", utama()), ulangan("benih_dunia", "benih dunia 31337", utama({ maeModel: 0.5 })), ulangan("benih_dunia", "benih dunia 99", utama())]);
  assert.equal(gagal.keputusan.sumber, "aturan"); assert.equal(gagal.keputusan.status, "aturan");
  assert.equal(gagal.stabilitas.lulus, 3); assert.equal(gagal.stabilitas.dari, 4);
  assert.match(gagal.keputusan.alasan.join(" "), /Tidak stabil: model dipilih pada 3 dari 4.*benih dunia 31337/);
  assert.ok(!gagal.keputusan.alasan.some(a => /Semua syarat terpenuhi/.test(a)));
  assert.equal(gagal.keputusan.alasan.at(-1), "Memakai aturan ahli untuk keluarga ini.");
  // ulangan yang tidak memuat keluarga dihitung gagal
  assert.equal(terapkanKestabilan(ok, [ulangan("benih_dunia", "benih dunia 7", undefined)]).keputusan.sumber, "aturan");
  // data_kurang pada salah satu ulangan juga membatalkan
  assert.equal(terapkanKestabilan(ok, [ulangan("benih_dunia", "b", utama({ nFasilitas: 10 }))]).keputusan.sumber, "aturan");
});

test("kestabilan tidak pernah menaikkan: utama aturan tetap aturan walau semua ulangan memilih model; rincian dicatat per benih", () => {
  const aturan = utama({ maeModel: 0.5 });
  const r = terapkanKestabilan(aturan, [ulangan("benih_dunia", "benih dunia 1", utama()), ulangan("benih_dunia", "benih dunia 2", utama())]);
  assert.equal(r.keputusan.sumber, "aturan");
  assert.equal(r.keputusan.status, aturan.status); assert.equal(r.keputusan.sumber, aturan.sumber);
  assert.deepEqual(r.keputusan.alasan, aturan.alasan, "alasan keputusan tak diubah");
  assert.equal(r.stabilitas.lulus, 2); assert.equal(r.stabilitas.dari, 3);
  assert.deepEqual(r.stabilitas.rincian.map(x => x.status), ["aturan", "dipromosikan", "dipromosikan"]);
  assert.deepEqual(r.stabilitas.rincian.map(x => x.jenis), ["utama", "benih_dunia", "benih_dunia"]);
  assert.equal(r.stabilitas.rincian[1].maeModel, 0.08);
  for (const a of r.keputusan.alasan) assert.ok(!POLA_TITIK_DESIMAL.test(a));
});

test("kesesuaian F8: model yang bertentangan dengan F8 (selisih median > 0,15) diturunkan; yang sesuai lulus dengan alasan; tidak pernah menaikkan", () => {
  assert.equal(SELISIH_F8_MAKS, 0.15);
  const ok = utama();
  const sesuai = terapkanKesesuaianF8(ok, { n: 100, medianSelisih: 0.1, korelasi: 0.8, bagianSelisihBesar: 0.05 });
  assert.equal(sesuai.sumber, "model");
  assert.match(sesuai.alasan.at(-1)!, /Sesuai dengan F8.*0,1000 ≤ 0,15/);
  assert.equal(terapkanKesesuaianF8(ok, { n: 100, medianSelisih: 0.15, korelasi: 0.8, bagianSelisihBesar: 0 }).sumber, "model", "batas inklusif");
  const lawan = terapkanKesesuaianF8(ok, { n: 167, medianSelisih: 0.438, korelasi: 0.77, bagianSelisihBesar: 0.97 });
  assert.equal(lawan.sumber, "aturan"); assert.equal(lawan.status, "aturan");
  assert.match(lawan.alasan.join(" "), /bertentangan dengan F8.*0,4380 > 0,15/);
  assert.ok(!lawan.alasan.some(a => /Semua syarat terpenuhi/.test(a)));
  // tidak menaikkan keputusan aturan
  const aturan = utama({ maeModel: 0.5 });
  const tetap = terapkanKesesuaianF8(aturan, { n: 10, medianSelisih: 0, korelasi: 1, bagianSelisihBesar: 0 });
  assert.equal(tetap.sumber, "aturan"); assert.deepEqual(tetap.alasan, aturan.alasan);
  assert.equal(tetap.syarat.find(x => x.id === "kesesuaian_f8")!.lulus, null, "keluarga yang sudah gagal: syarat ini tidak dinilai, bukan lulus");
  // tak terhitung → dilewati dengan penjelasan, tetap model
  const tak = terapkanKesesuaianF8(ok, undefined);
  assert.equal(tak.sumber, "model"); assert.match(tak.alasan.at(-1)!, /tidak dapat dihitung/);
  for (const a of [...sesuai.alasan, ...lawan.alasan, ...tak.alasan]) assert.ok(!POLA_TITIK_DESIMAL.test(a), a);
});

// ---------------------------------------------------------------------------------------------------------------------
// Syarat terstruktur, lawan F8 teralokasi, dan pembuktian bahwa SETIAP syarat berperan (mutan yang mematikan satu syarat harus terdeteksi).

const lengkap = { ...baik, maeRataRata: 0.2, maeF8: 0.2, sdTarget: 0.2, dasar: { maeModel: 0.05, maeAturan: 0.3, maeRataRata: 0.12, maeF8: 0.12, n: 40 } };
const idSyarat = (k: KeputusanPromosi, id: IdSyarat) => k.syarat.find(x => x.id === id)!;

test("daftar syarat terstruktur: sebelas syarat, id unik, kalimat awam dan ambang tertulis, urutan sama dengan hasil per keluarga", () => {
  assert.equal(DAFTAR_SYARAT.length, 11);
  assert.equal(new Set(DAFTAR_SYARAT.map(s => s.id)).size, 11);
  for (const s of DAFTAR_SYARAT) {
    assert.ok(s.judul.length > 5 && s.kalimat.length > 40 && s.ambangTeks.length > 3, s.id);
    assert.ok(!POLA_TITIK_DESIMAL.test(s.kalimat) && !POLA_TITIK_DESIMAL.test(s.ambangTeks) && !POLA_TITIK_DESIMAL.test(s.judul), `titik desimal pada ${s.id}`);
  }
  assert.match(DAFTAR_SYARAT.find(s => s.id === "mae_vs_f8")!.ambangTeks, /0,95 × MAE F8 teralokasi/);
  const k = putuskanPromosi(lengkap);
  assert.deepEqual(k.syarat.map(x => x.id), DAFTAR_SYARAT.map(x => x.id));
  assert.equal(k.status, "dipromosikan");
  for (const s of k.syarat) assert.ok(s.alasan.length > 10, s.id);
  assert.equal(idSyarat(k, "rentang_fitur").lulus, null, "dinilai per fasilitas saat dipakai");
  assert.equal(idSyarat(k, "kestabilan").lulus, null, "belum dinilai pada tahap ini");
});

test("setiap syarat berperan: mematikan satu syarat akan meloloskan keluarga yang seharusnya gagal (mutasi terdeteksi)", () => {
  const gagal: Array<[IdSyarat, Parameters<typeof putuskanPromosi>[0], RegExp]> = [
    ["ukuran", { ...lengkap, nFasilitas: 19 }, /Data kurang/],
    ["target_bervariasi", { ...lengkap, sdTarget: 0 }, /tidak bervariasi/],
    ["mae_vs_f8", { ...lengkap, maeF8: 0.0801 / 0.95 - 0.01 }, /tidak cukup mengalahkan hitungan F8/],
    ["mae_vs_konstanta", { ...lengkap, maeRataRata: 0.08 }, /tanpa struktur/],
    ["mae_vs_aturan_ahli", { ...lengkap, maeAturan: 0.08 }, /mengalahkan aturan/],
    ["dasar_vs_f8", { ...lengkap, dasar: { ...lengkap.dasar, maeF8: 0.05 } }, /keunggulan atas F8 hanya muncul pada skenario gangguan/],
    ["dasar_vs_konstanta", { ...lengkap, dasar: { ...lengkap.dasar, maeRataRata: 0.05 } }, /bukan pada keadaan dasar/],
    ["cakupan", { ...lengkap, cakupan: 0.7 }, /tidak terkalibrasi/],
  ];
  assert.equal(putuskanPromosi(lengkap).status, "dipromosikan", "dasar: semua lulus");
  for (const [id, skor, pola] of gagal) {
    const k = putuskanPromosi(skor);
    assert.notEqual(k.status, "dipromosikan", id);
    assert.equal(k.sumber, "aturan", id);
    assert.equal(idSyarat(k, id).lulus, false, `${id} harus tercatat gagal`);
    assert.match(idSyarat(k, id).alasan, pola, id);
    // hanya syarat ini yang gagal (tidak ada syarat lain yang ikut menggagalkan secara kebetulan), kecuali syarat yang memang menggugurkan penilaian lain
    if (id !== "ukuran" && id !== "target_bervariasi") assert.deepEqual(k.syarat.filter(x => x.lulus === false).map(x => x.id), [id], id);
  }
  // stabilitas dan kesesuaian F8 juga mematikan promosi
  const ok = putuskanPromosi(lengkap);
  assert.equal(terapkanKestabilan(ok, [ulangan("benih_dunia", "b", utama({ maeModel: 0.5 }))]).keputusan.sumber, "aturan");
  assert.equal(terapkanKesesuaianF8(ok, { n: 9, medianSelisih: 0.16, korelasi: 0, bagianSelisihBesar: 0.5 }).sumber, "aturan");
});

test("lawan F8 teralokasi: ambang 0,95 inklusif pada keseluruhan dan pada skenario dasar; model yang hanya mengalahkan aturan ahli tidak cukup", () => {
  const f8 = (maeModel: number, maeF8: number) => putuskanPromosi({ ...lengkap, maeModel, maeF8, maeRataRata: 1, maeAturan: 1, dasar: { ...lengkap.dasar, maeModel: 0.01 } });
  assert.equal(f8(0.19, 0.2).status, "dipromosikan", "tepat 0,95 × 0,2 = 0,19 lulus");
  assert.equal(f8(0.1901, 0.2).status, "aturan");
  assert.equal(idSyarat(f8(0.1901, 0.2), "mae_vs_f8").lulus, false);
  // dasar: model menang di keseluruhan tetapi hanya seri dengan F8 pada keadaan dasar
  const dasarSeri = putuskanPromosi({ ...lengkap, dasar: { ...lengkap.dasar, maeModel: 0.12, maeF8: 0.12, maeRataRata: 0.5 } });
  assert.equal(dasarSeri.status, "aturan");
  assert.equal(idSyarat(dasarSeri, "dasar_vs_f8").lulus, false);
  assert.equal(idSyarat(dasarSeri, "mae_vs_f8").lulus, true);
  // kasus peninjau: model 0,109 vs F8 0,115 (selisih ~5 %) = 0,948 × lulus tipis; 0,110 ⇒ gagal
  assert.equal(idSyarat(putuskanPromosi({ ...lengkap, maeModel: 0.109, maeF8: 0.115 }), "mae_vs_f8").lulus, true);
  assert.equal(idSyarat(putuskanPromosi({ ...lengkap, maeModel: 0.110, maeF8: 0.115 }), "mae_vs_f8").lulus, false);
  // lawan F8 tidak tersedia: syarat tak dinilai (bukan lulus otomatis) tetapi keputusan tetap memerlukan syarat lain
  const tanpa = putuskanPromosi({ ...baik });
  assert.equal(idSyarat(tanpa, "mae_vs_f8").lulus, null);
  assert.match(idSyarat(tanpa, "mae_vs_f8").alasan, /Tidak dinilai/);
});

test("data_kurang: semua syarat lain tercatat 'tidak dinilai' dengan sebab, bukan lulus atau gagal diam-diam", () => {
  const k = putuskanPromosi({ ...lengkap, nFasilitas: 7 });
  assert.equal(k.status, "data_kurang");
  assert.equal(idSyarat(k, "ukuran").lulus, false);
  for (const s of k.syarat.filter(x => x.id !== "ukuran" && x.id !== "rentang_fitur")) { assert.equal(s.lulus, null, s.id); assert.match(s.alasan, /Tidak dinilai/, s.id); }
});

test("kestabilan dan kesesuaian F8 mengisi hasil syarat: gagal, lulus, dan tidak dinilai bila sudah gagal sebelumnya", () => {
  const ok = putuskanPromosi(lengkap);
  const stabil = terapkanKestabilan(ok, [ulangan("benih_dunia", "a", putuskanPromosi(lengkap)), ulangan("pembagian_lipatan", "b", putuskanPromosi(lengkap))]);
  assert.equal(idSyarat(stabil.keputusan, "kestabilan").lulus, true);
  const tak = terapkanKestabilan(ok, [ulangan("benih_dunia", "a", putuskanPromosi({ ...lengkap, maeModel: 0.5 }))]);
  assert.equal(idSyarat(tak.keputusan, "kestabilan").lulus, false);
  assert.match(idSyarat(tak.keputusan, "kestabilan").alasan, /Tidak stabil: model dipilih pada 1 dari 2/);
  const sudahGagal = terapkanKestabilan(putuskanPromosi({ ...lengkap, maeModel: 0.5 }), [ulangan("benih_dunia", "a", ok)]);
  assert.equal(idSyarat(sudahGagal.keputusan, "kestabilan").lulus, null);
  assert.match(idSyarat(sudahGagal.keputusan, "kestabilan").alasan, /Tidak dinilai/);
  const ses = terapkanKesesuaianF8(stabil.keputusan, { n: 20, medianSelisih: 0.05, korelasi: 0.9, bagianSelisihBesar: 0 });
  assert.equal(idSyarat(ses, "kesesuaian_f8").lulus, true);
  assert.equal(ses.syarat.filter(x => x.lulus === false).length, 0);
  const lawan = terapkanKesesuaianF8(stabil.keputusan, { n: 20, medianSelisih: 0.3, korelasi: 0.9, bagianSelisihBesar: 1 });
  assert.equal(idSyarat(lawan, "kesesuaian_f8").lulus, false);
  assert.equal(idSyarat(lawan, "kesesuaian_f8").nilai, 0.3);
});

test("ringkasan awam: diturunkan dari hasil syarat (menyebut syarat yang gagal), tanpa titik desimal, dan tidak mengklaim akurasi Kendal", () => {
  const model = ringkasanAwam(terapkanKesesuaianF8(terapkanKestabilan(putuskanPromosi(lengkap), [ulangan("benih_dunia", "a", putuskanPromosi(lengkap))]).keputusan, { n: 5, medianSelisih: 0.01, korelasi: 1, bagianSelisihBesar: 0 }));
  assert.match(model, /Model dipakai/); assert.match(model, /bukan akurasi pada pemakaian nyata di Kendal/);
  const gagal = ringkasanAwam(putuskanPromosi({ ...lengkap, maeModel: 0.5 }));
  assert.match(gagal, /gagal pada: .*lebih baik dari hitungan f8/);
  assert.match(gagal, /hitungan F8/);
  const kurang = ringkasanAwam(putuskanPromosi({ ...lengkap, nFasilitas: 6 }));
  assert.match(kurang, /Hanya 6 fasilitas \(model butuh sedikitnya 20\)/);
  assert.match(ringkasanAwam(putuskanPromosi({ ...lengkap, sdTarget: 0 })), /tidak bervariasi/);
  for (const t of [model, gagal, kurang]) { assert.ok(!POLA_TITIK_DESIMAL.test(t), t); assert.ok(t.length < 400); }
  // kesehatan pada tinjauan: model lebih baik dari aturan ahli tetapi tidak dipromosikan; alasan per syarat tertulis
  const kes = putuskanPromosi({ ...lengkap, maeModel: 0.108, maeAturan: 0.132, maeRataRata: 0.136, maeF8: 0.1 });
  assert.equal(kes.status, "aturan");
  assert.equal(idSyarat(kes, "mae_vs_aturan_ahli").lulus, true);
  assert.equal(idSyarat(kes, "mae_vs_f8").lulus, false);
  assert.match(idSyarat(kes, "mae_vs_f8").alasan, /0,1080 > 0,95 × MAE F8 teralokasi 0,1000/);
});
