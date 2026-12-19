import test from "node:test";
import assert from "node:assert/strict";
import { buatAcak } from "./acak.ts";
import { Z95, cakupanEmpiris, cakupanKlaster, intervalKonformal, kalibrasiKlaster, kalibrasiPerKelompok, klaimCakupan, kuantilKlaster, kuantilKonformal, levelKlaster, memenuhiNominal, memenuhiNominalKlaim, qKelompok, qKelompokKlaster, selangWilson } from "./konformal.ts";
import { AMBANG_UNIT_UJI_MIN } from "./konstanta.ts";

test("kuantil konformal: indeks ⌈(n+1)(1−α)⌉ dan batas kecil", () => {
  const r = Array.from({ length: 10 }, (_, i) => 10 - i); // tak terurut
  assert.equal(kuantilKonformal(r, 0.2), 9); // ⌈11·0,8⌉ = 9
  assert.equal(kuantilKonformal(r, 0.1), 10); // ⌈9,9⌉ = 10
  assert.equal(kuantilKonformal([1, 2, 3, 4], 0.2), 4); // ⌈5·0,8⌉ = 4 = n
  assert.equal(kuantilKonformal([1, 2, 3], 0.2), Infinity); // ⌈3,2⌉ = 4 > n
  assert.equal(kuantilKonformal([], 0.2), Infinity);
  assert.throws(() => kuantilKonformal([1, 2], 0), /alpha/);
  assert.throws(() => kuantilKonformal([1, 2], 1), /alpha/);
});

test("interval: simetris, batas bawah dapat dijepit", () => {
  assert.deepEqual(intervalKonformal(0.5, 0.2), { bawah: 0.3, atas: 0.7 });
  assert.deepEqual(intervalKonformal(0.1, 0.3, 0), { bawah: 0, atas: 0.4 });
});

/** Data mainan eksak: y = f(x) + N(0, 0,3) i.i.d.; prediktor = f (tanpa galat model) sehingga residu dapat dipertukarkan. */
function mainan(n: number, seed: number) {
  const r = buatAcak(seed);
  const yHat: number[] = [], y: number[] = [];
  for (let i = 0; i < n; i++) { const x = r.seragam(0, 1); const f = Math.sin(6 * x) + x; yHat.push(f); y.push(f + r.normal(0, 0.3)); }
  return { y, yHat };
}

test("cakupan pada data uji mainan ∈ [0,75; 0,88] untuk beberapa benih (kalibrasi terpisah dari uji)", () => {
  const rataan: number[] = [];
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const cal = mainan(1000, seed * 10), uji = mainan(20000, seed * 10 + 1);
    const q = kuantilKonformal(cal.y.map((v, i) => Math.abs(v - cal.yHat[i])), 0.2);
    const c = cakupanEmpiris(uji.y, uji.yHat, q);
    assert.ok(c >= 0.75 && c <= 0.88, `seed ${seed}: cakupan ${c}`);
    rataan.push(c);
  }
  const m = rataan.reduce((a, b) => a + b, 0) / rataan.length;
  assert.ok(Math.abs(m - 0.8) < 0.015, `rataan cakupan ${m}`);
});

test("cakupan dihitung terhadap interval (dengan batas bawah dijepit) dan NaN bila kosong", () => {
  assert.equal(cakupanEmpiris([1, 5], [1.1, 1.0], 0.2), 0.5);
  assert.ok(Number.isNaN(cakupanEmpiris([], [], 1)));
});

test("Mondrian: tiap kelompok mendekati 80 %, kelompok kecil jatuh ke global", () => {
  const r = buatAcak(77);
  const res: number[] = [], kel: string[] = [];
  for (let i = 0; i < 600; i++) { res.push(Math.abs(r.normal(0, 0.1))); kel.push("rapi"); }
  for (let i = 0; i < 600; i++) { res.push(Math.abs(r.normal(0, 1))); kel.push("berisik"); }
  for (let i = 0; i < 5; i++) { res.push(Math.abs(r.normal(0, 1))); kel.push("kecil"); }
  const k = kalibrasiPerKelompok(res, kel, 0.2, 20);
  assert.ok(k.perKelompok.rapi.q < 0.2 && k.perKelompok.berisik.q > 1);
  assert.equal(k.perKelompok.kecil.jatuhKeGlobal, true);
  assert.equal(qKelompok(k, "kecil"), k.global.q);
  assert.equal(qKelompok(k, "tak-dikenal"), k.global.q);
  // sebuah kelompok sendiri: cakupan uji ≈ 0,8
  const u = buatAcak(78);
  const uji = Array.from({ length: 20000 }, () => Math.abs(u.normal(0, 0.1)));
  const c = uji.filter(v => v <= k.perKelompok.rapi.q).length / uji.length;
  assert.ok(c > 0.77 && c < 0.84, `cakupan kelompok rapi ${c}`);
  assert.throws(() => kalibrasiPerKelompok([1, 2], ["a"], 0.2), /berbeda panjang/);
});

test("kalibrasiPerKelompok: kelompok di luar `izinkan` memakai kuantil global walau sampelnya banyak", () => {
  const res = Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? 0.01 + (i % 10) * 0.001 : 0.3 + (i % 10) * 0.01));
  const kel = res.map((_, i) => (i % 2 === 0 ? "kecil" : "besar"));
  const bebas = kalibrasiPerKelompok(res, kel, 0.2, 20);
  assert.ok(!bebas.perKelompok.kecil.jatuhKeGlobal && bebas.perKelompok.kecil.q < bebas.global.q);
  const dibatasi = kalibrasiPerKelompok(res, kel, 0.2, 20, new Set(["besar"]));
  assert.equal(dibatasi.perKelompok.kecil.jatuhKeGlobal, true);
  assert.equal(dibatasi.perKelompok.kecil.q, dibatasi.global.q);
  assert.equal(dibatasi.perKelompok.kecil.n, 100, "n tetap dilaporkan");
  assert.equal(dibatasi.perKelompok.besar.jatuhKeGlobal, false);
  assert.equal(dibatasi.perKelompok.besar.q, bebas.perKelompok.besar.q);
});

// ---------------------------------------------------------------------------------------------------------------------
// Kalibrasi sadar-klaster (unit = fasilitas) dan galat baku cakupan sadar-klaster.

test("levelKlaster: ⌈(nc+1)(1−α)⌉/nc dengan nilai hitung tangan; tak hingga bila fasilitas < 4 (α = 0,2); batas bawah tepat", () => {
  const harap: Array<[number, number]> = [[0, Infinity], [1, Infinity], [2, Infinity], [3, Infinity], [4, 1], [5, 1], [6, 1], [9, 8 / 9], [10, 0.9], [12, 11 / 12], [17, 15 / 17], [20, 0.85], [34, 28 / 34], [100, 0.81], [291, 234 / 291]];
  for (const [nc, p] of harap) assert.equal(levelKlaster(nc, 0.2), p, `nc=${nc}`);
  assert.equal(levelKlaster(10, 0.1), 1, "⌈11·0,9⌉ = 10 = nc");
  assert.throws(() => levelKlaster(10, 0), /alpha/);
  assert.throws(() => levelKlaster(10, 1), /alpha/);
});

test("kuantilKlaster: indeks ⌈k·N/nc⌉ pada residu terurut; lebih konservatif daripada kuantil sampel biasa; tak hingga bila fasilitas < 4", () => {
  const r = Array.from({ length: 30 }, (_, i) => 30 - i); // 1..30 tak terurut; 10 fasilitas × 3 sampel
  const a = kuantilKlaster(r, 10, 0.2);
  assert.equal(a.level, 0.9);
  assert.equal(a.q, 27, "⌈9·30/10⌉ = 27");
  assert.equal(kuantilKonformal(r, 0.2), 25, "kuantil sampel biasa ⌈31·0,8⌉ = 25");
  assert.ok(a.q > kuantilKonformal(r, 0.2));
  assert.deepEqual({ n: a.n, nKlaster: a.nKlaster }, { n: 30, nKlaster: 10 });
  // indeks tak bulat dibulatkan KE ATAS (konservatif): 25 residu dari 10 fasilitas → ⌈9·25/10⌉ = ⌈22,5⌉ = 23, bukan 22
  assert.equal(kuantilKlaster(Array.from({ length: 25 }, (_, i) => i + 1), 10, 0.2).q, 23);
  assert.equal(kuantilKlaster([5, 1, 3, 2, 4, 9, 8, 7, 6], 6, 0.2).q, 9, "6 fasilitas: level 1 → residu terbesar");
  assert.equal(kuantilKlaster([1, 2, 3, 4, 5, 6, 7, 8], 4, 0.2).q, 8, "4 fasilitas → residu terbesar");
  assert.equal(kuantilKlaster([1, 2, 3, 4, 5, 6], 3, 0.2).q, Infinity);
  assert.equal(kuantilKlaster([1, 2, 3, 4, 5, 6], 3, 0.2).level, null);
  assert.equal(kuantilKlaster([], 30, 0.2).q, Infinity);
  // keluarga besar: level ≈ 1−α, indeks sama dengan hitung tangan (234·24 = 5616 dari 6984)
  const besar = Array.from({ length: 6984 }, (_, i) => i + 1);
  assert.equal(kuantilKlaster(besar, 291, 0.2).q, 5616);
  assert.throws(() => kuantilKlaster([1], 5, 0), /alpha/);
});

test("kalibrasiKlaster: keluarga ≥ minimum fasilitas memakai kuantil sendiri; keluarga kecil konservatif (tidak pernah lebih sempit daripada global); tanpa data memakai global", () => {
  const res: number[] = [], kel: string[] = [], fas: string[] = [];
  const tambah = (k: string, nFas: number, perFas: number, nilai: (i: number, j: number) => number) => {
    for (let i = 0; i < nFas; i++) for (let j = 0; j < perFas; j++) { res.push(nilai(i, j)); kel.push(k); fas.push(`${k}${i}`); }
  };
  tambah("besar", 25, 4, (i, j) => 0.01 * ((i * 4 + j) % 10 + 1));          // 100 sampel, residu 0,01..0,10
  tambah("kecilLebar", 5, 4, (i, j) => 0.2 + 0.01 * (i * 4 + j));           // residu besar, 5 fasilitas
  tambah("kecilSempit", 6, 4, () => 0.001);                                 // residu sangat kecil, 6 fasilitas
  tambah("kosong0", 0, 0, () => 0);
  const k = kalibrasiKlaster(res, kel, fas, 0.2, new Set(["besar"]), ["besar", "kecilLebar", "kecilSempit", "tanpaData"]);
  assert.equal(k.global.n, 144); assert.equal(k.global.nKlaster, 36);
  assert.equal(k.global.level, levelKlaster(36, 0.2), "level global dari jumlah FASILITAS (36), bukan sampel (144)");
  assert.equal(k.perKelompok.besar.status, "sendiri");
  assert.equal(k.perKelompok.besar.nKlaster, 25);
  assert.equal(k.perKelompok.kecilLebar.status, "konservatif");
  assert.equal(k.perKelompok.kecilSempit.status, "konservatif");
  assert.equal(k.perKelompok.tanpaData.status, "tanpa_data");
  assert.equal(k.perKelompok.tanpaData.q, k.global.q);
  assert.equal(k.perKelompok.kecilSempit.q, k.global.q, "residu keluarga kecil lebih kecil daripada global → lebar tak boleh di bawah global");
  assert.ok(k.perKelompok.kecilLebar.q > k.global.q, "residu keluarga kecil lebih besar → lebar mengikuti keluarga itu (konservatif)");
  assert.equal(k.perKelompok.kecilLebar.q, 0.39, "5 fasilitas → level 1,0 → residu terbesar 0,2 + 0,19");
  // kuantil sendiri keluarga besar sama dengan hitungan langsung pada residunya
  const langsung = kuantilKlaster(res.filter((_, i) => kel[i] === "besar"), 25, 0.2);
  assert.equal(k.perKelompok.besar.q, langsung.q);
  // ambang minimum dapat diturunkan: keluarga 5 fasilitas menjadi 'sendiri'
  assert.equal(kalibrasiKlaster(res, kel, fas, 0.2, new Set(["besar", "kecilLebar"])).perKelompok.kecilLebar.status, "sendiri");
  assert.equal(kalibrasiKlaster(res, kel, fas, 0.2, new Set(["kecilLebar"])).perKelompok.kecilSempit.status, "konservatif", "tak diizinkan → konservatif walau fasilitasnya cukup");
  assert.throws(() => kalibrasiKlaster([1, 2], ["a"], ["x", "y"], 0.2, new Set()), /berbeda panjang/);
  assert.equal(qKelompokKlaster(k, "besar"), k.perKelompok.besar.q);
  assert.equal(qKelompokKlaster(k, "tak-dikenal"), k.global.q);
});

test("kalibrasiKlaster: keluarga dengan < 4 fasilitas (kuantil tak hingga) memakai residu terbesar keluarga itu bila melampaui global, selain itu tepat global", () => {
  // 30 fasilitas keluarga "a" dengan residu kecil membuat kuantil global JAUH di bawah residu terbesar keluarga kecil (tanpa itu, global sendiri sudah residu terbesar dan uji tak membedakan)
  const res: number[] = [], kel: string[] = [], fas: string[] = [];
  const tambah = (k: string, f: string, r: number) => { res.push(r); kel.push(k); fas.push(f); };
  for (let i = 0; i < 30; i++) { tambah("a", `a${i}`, 0.05); tambah("a", `a${i}`, 0.06); }
  for (const [f, r] of [["k1", 0.9], ["k1", 0.8], ["k2", 0.7], ["k2", 0.8], ["k3", 0.7], ["k3", 0.9]] as const) tambah("kecil", f, r);
  for (const [f, r] of [["m1", 0.001], ["m1", 0.002], ["m2", 0.001], ["m2", 0.002]] as const) tambah("mungil", f, r);
  const k = kalibrasiKlaster(res, kel, fas, 0.2, new Set(["a", "kecil", "mungil"]));
  assert.equal(k.global.nKlaster, 35); assert.equal(k.global.n, 70);
  assert.equal(k.global.q, 0.06, "70 residu, 35 fasilitas: level 29/35, indeks ⌈29·70/35⌉ = 58 → 0,06");
  assert.equal(k.perKelompok.kecil.nKlaster, 3);
  assert.equal(k.perKelompok.kecil.q, 0.9, "3 fasilitas: kuantil sendiri tak hingga → residu terbesar 0,9 (> global 0,06)");
  assert.equal(k.perKelompok.kecil.status, "konservatif");
  assert.equal(k.perKelompok.mungil.nKlaster, 2);
  assert.equal(k.perKelompok.mungil.q, k.global.q, "residu terbesar 0,002 < global: lebar tak boleh di bawah global");
  assert.equal(k.perKelompok.mungil.status, "konservatif");
  assert.equal(k.perKelompok.a.status, "sendiri");
});

test("cakupanKlaster: galat baku sadar-klaster dihitung tangan; lebih besar daripada galat baku sampel-independen bila klaster berkorelasi", () => {
  const dalam = [1, 1, 1, 0, 0, 0], klaster = ["a", "a", "b", "b", "c", "c"];
  const c = cakupanKlaster(dalam, klaster);
  assert.equal(c.n, 6); assert.equal(c.nKlaster, 3);
  assert.equal(c.cakupan, 0.5);
  // S_g − p·n_g = [1,0,−1]: Σ² = 2; G/(G−1) = 1,5 → 3; SE = √3 / 6
  assert.ok(Math.abs(c.se! - Math.sqrt(3) / 6) < 1e-12, `se ${c.se}`);
  assert.ok(c.se! > Math.sqrt(0.5 * 0.5 / 6), "lebih besar daripada √(p(1−p)/n)");
  assert.ok(Math.abs(c.ci95![0] - Math.max(0, 0.5 - 1.96 * c.se!)) < 1e-12 && Math.abs(c.ci95![1] - Math.min(1, 0.5 + 1.96 * c.se!)) < 1e-12);
  // klaster berukuran tak sama: n_g = [4, 2, 2], S_g = [4, 0, 2], p = 0,75; S_g − p·n_g = [1; −1,5; 0,5]; jumlah KUADRAT 3,5 (bukan jumlah mutlak 3); G/(G−1) = 1,5 → SE = √(1,5·3,5)/8
  const taksama = cakupanKlaster([1, 1, 1, 1, 0, 0, 1, 1], ["a", "a", "a", "a", "b", "b", "c", "c"]);
  assert.equal(taksama.cakupan, 0.75); assert.equal(taksama.nKlaster, 3);
  assert.ok(Math.abs(taksama.se! - Math.sqrt(1.5 * 3.5) / 8) < 1e-12, `se ${taksama.se}`);
  // klaster seragam (tiap klaster tepat p) → SE 0; satu klaster → tak dapat dihitung; boolean diterima; kosong NaN
  assert.equal(cakupanKlaster([1, 0, 1, 0], ["a", "a", "b", "b"]).se, 0);
  assert.equal(cakupanKlaster([1, 0, 1], ["a", "a", "a"]).se, null);
  assert.equal(cakupanKlaster([true, false], ["a", "b"]).cakupan, 0.5);
  assert.ok(Number.isNaN(cakupanKlaster([], []).cakupan));
  assert.throws(() => cakupanKlaster([1], ["a", "b"]), /berbeda panjang/);
  // ci terpotong ke [0,1]
  assert.deepEqual(cakupanKlaster([1, 1, 1, 1], ["a", "b", "c", "d"]).ci95, [1, 1]);
});

test("memenuhiNominal: cakupan + 1,96 × galat baku ≥ nominal; null bila cakupan atau galat baku tak diketahui", () => {
  assert.equal(Z95, 1.96);
  assert.equal(memenuhiNominal(0.75, 0.04, 0.8), true, "0,75 + 0,0784 = 0,8284 ≥ 0,8");
  assert.equal(memenuhiNominal(0.75, 0.02, 0.8), false, "0,75 + 0,0392 = 0,7892 < 0,8");
  assert.equal(memenuhiNominal(0.85, 0, 0.8), true);
  assert.equal(memenuhiNominal(0.79, 0, 0.8), false, "tanpa galat baku, di bawah nominal → tidak memenuhi");
  assert.equal(memenuhiNominal(0.8, 0, 0.8), true, "tepat nominal memenuhi");
  assert.equal(memenuhiNominal(0.6, 0.1, 0.8), false, "0,6 + 0,196 = 0,796 < 0,8");
  assert.equal(memenuhiNominal(0.6, 0.103, 0.8), true, "0,6 + 0,20188 ≥ 0,8");
  assert.equal(memenuhiNominal(0.7, null, 0.8), null);
  assert.equal(memenuhiNominal(0.7, undefined, 0.8), null);
  assert.equal(memenuhiNominal(null, 0.1, 0.8), null);
  assert.equal(memenuhiNominal(NaN, 0.1, 0.8), null);
  assert.equal(memenuhiNominal(0.7, Infinity, 0.8), null);
});

/**
 * Simulasi bergrup: fasilitas punya skala galat sendiri (lognormal), 24 sampel per fasilitas (berkorelasi lewat skala bersama). Kalibrasi memakai nFas fasilitas;
 * uji memakai 40 fasilitas BARU. Temuan: kuantil sampel biasa tepat 80 % RATA-RATA, tetapi karena sampel satu fasilitas tidak independen, kalibrasi tertentu
 * sering menghasilkan cakupan jauh di bawah 80 % pada fasilitas baru (ekor kiri tebal, bahkan pada 40 fasilitas); kuantil terkoreksi-klaster menutup ekor itu.
 */
function simulasiBergrup(nFas: number, benih: number, ulang: number) {
  const r = buatAcak(benih);
  const biasa: number[] = [], klaster: number[] = [];
  for (let u = 0; u < ulang; u++) {
    const res: number[] = [];
    for (let i = 0; i < nFas; i++) { const s = r.lognormal(0, 0.7); for (let j = 0; j < 24; j++) res.push(Math.abs(r.normal(0, s))); }
    const qb = kuantilKonformal(res, 0.2), qk = kuantilKlaster(res, nFas, 0.2).q;
    let db = 0, dk = 0, tot = 0;
    for (let i = 0; i < 40; i++) { const s = r.lognormal(0, 0.7); for (let j = 0; j < 24; j++) { const e = Math.abs(r.normal(0, s)); if (e <= qb) db++; if (e <= qk) dk++; tot++; } }
    biasa.push(db / tot); klaster.push(dk / tot);
  }
  const rata = (x: number[]) => x.reduce((a, c) => a + c, 0) / x.length;
  const ekor = (x: number[], t: number) => x.filter(v => v < t).length / x.length;
  return { biasa: { rata: rata(biasa), ekor: ekor(biasa, 0.75) }, klaster: { rata: rata(klaster), ekor: ekor(klaster, 0.75) } };
}

test("simulasi bergrup: kuantil sampel biasa tepat 80 % rata-rata tetapi sering < 75 % pada fasilitas baru; kuantil terkoreksi-klaster menutup ekor kiri itu", () => {
  for (const nFas of [5, 8, 12, 25]) {
    const s = simulasiBergrup(nFas, 1000 + nFas, 400);
    assert.ok(Math.abs(s.biasa.rata - 0.8) < 0.03, `nFas=${nFas}: rata-rata biasa ${s.biasa.rata}`);
    assert.ok(s.biasa.ekor >= 0.15, `nFas=${nFas}: peluang cakupan < 75 % dengan kuantil biasa ${s.biasa.ekor} (masalah yang dibenahi)`);
    assert.ok(s.klaster.rata >= 0.8, `nFas=${nFas}: rata-rata klaster ${s.klaster.rata}`);
    assert.ok(s.klaster.ekor <= 0.08 && s.klaster.ekor < s.biasa.ekor, `nFas=${nFas}: ekor klaster ${s.klaster.ekor} vs biasa ${s.biasa.ekor}`);
  }
  // fasilitas sedikit → sengaja konservatif (cakupan jauh di atas 80 %): itulah arti "data kurang"
  assert.ok(simulasiBergrup(5, 1005, 400).klaster.rata > 0.9);
});

// ---------------------------------------------------------------------------------------------------------------------
// Klaim cakupan per keluarga (T3): cakupan dari klaster sedikit tidak boleh tampil sebagai "100 % ± 0 poin".

test("selangWilson: nilai acuan (3 dari 3 → bawah 0,4385), simetri, selalu memuat p, dan menyempit bersama n", () => {
  const [lo3, hi3] = selangWilson(1, 3);
  assert.ok(Math.abs(lo3 - 0.43847) < 1e-4, `bawah ${lo3}`); assert.ok(hi3 > 0.999999 && hi3 <= 1, `atas ${hi3}`);
  const [lo0, hi0] = selangWilson(0, 3);
  assert.equal(lo0, 0); assert.ok(Math.abs(hi0 - (1 - 0.43847)) < 1e-4, `atas ${hi0}`);
  const [a, b] = selangWilson(0.5, 10);
  assert.ok(Math.abs(a - 0.2366) < 5e-4 && Math.abs(b - 0.7634) < 5e-4, `${a}, ${b}`);
  for (const [p, n] of [[0.8, 7], [0.2, 12], [0.95, 30]] as const) {
    const [l, u] = selangWilson(p, n), [l2, u2] = selangWilson(1 - p, n);
    assert.ok(Math.abs(l - (1 - u2)) < 1e-12 && Math.abs(u - (1 - l2)) < 1e-12, `simetri p=${p}, n=${n}`);
    assert.ok(l < p && p < u, `memuat p (${p}, ${n})`);
  }
  let lebarLama = Infinity;
  for (const n of [5, 10, 20, 50, 200, 2000]) { const [l, u] = selangWilson(0.8, n); assert.ok(u - l < lebarLama, `n=${n}`); lebarLama = u - l; }
  const [ln, un] = selangWilson(0.8, 10000);
  assert.ok(Math.abs((un - ln) / 2 - Z95 * Math.sqrt(0.16 / 10000)) < 2e-4, "n besar: mendekati selang normal");
  assert.throws(() => selangWilson(0.5, 0), /n ≥ 1/); assert.throws(() => selangWilson(1.1, 5), /p di/); assert.throws(() => selangWilson(-0.1, 5), /p di/); assert.throws(() => selangWilson(NaN, 5), /p di/);
});

test("klaimCakupan: unit uji < ambang → tak terhitung (tanpa cakupan, galat baku, selang) beserta alasan; tepat di ambang → dapat diklaim", () => {
  assert.equal(AMBANG_UNIT_UJI_MIN, 5);
  for (const n of [0, 1, 2, 3, 4]) {
    const k = klaimCakupan({ cakupan: 1, se: 0, ci95: [1, 1], nUnit: n }, { keluargaKecil: true });
    assert.equal(k.dapatDiklaim, false, `n=${n}`);
    assert.deepEqual([k.cakupan, k.se, k.ci95, k.metode], [null, null, null, null]);
    assert.equal(k.nUnit, n);
    assert.match(k.alasan ?? "", new RegExp(`^Hanya ${n} fasilitas uji; cakupan baru dihitung bila ada sedikitnya 5 unit uji independen`));
  }
  // keluarga besar pun tak terhitung bila klasternya kurang (mis. 20 fasilitas di 3 kecamatan dianggap 3 klaster oleh pemanggil)
  assert.equal(klaimCakupan({ cakupan: 0.8, se: 0.05, ci95: [0.7, 0.9], nUnit: 4 }, { keluargaKecil: false }).dapatDiklaim, false);
  const tepat = klaimCakupan({ cakupan: 1, se: 0, ci95: [1, 1], nUnit: 5 }, { keluargaKecil: true });
  assert.equal(tepat.dapatDiklaim, true); assert.equal(tepat.alasan, null); assert.equal(tepat.cakupan, 1);
  assert.equal(klaimCakupan({ cakupan: 0.9, se: 0.04, ci95: [0.8, 0.95], nUnit: 6 }, { keluargaKecil: false }).dapatDiklaim, true);
  // ambang dapat diubah; jenis unit masuk ke alasan
  assert.equal(klaimCakupan({ cakupan: 0.8, se: 0.05, ci95: null, nUnit: 7 }, { keluargaKecil: false, nMin: 8 }).dapatDiklaim, false);
  assert.equal(klaimCakupan({ cakupan: 0.8, se: 0.05, ci95: null, nUnit: 8 }, { keluargaKecil: false, nMin: 8 }).dapatDiklaim, true);
  assert.match(klaimCakupan({ cakupan: 0.8, se: 0.05, ci95: null, nUnit: 2, unit: "kecamatan" }, { keluargaKecil: false }).alasan ?? "", /^Hanya 2 kecamatan uji/);
  // tanpa kasus uji, atau jumlah unit tak diketahui
  assert.match(klaimCakupan({ cakupan: NaN, se: null, ci95: null, nUnit: 9 }, { keluargaKecil: true }).alasan ?? "", /Tidak ada kasus uji/);
  assert.match(klaimCakupan({ cakupan: null, se: null, ci95: null, nUnit: 9 }, { keluargaKecil: false }).alasan ?? "", /Tidak ada kasus uji/);
  const takTahu = klaimCakupan({ cakupan: 0.9, se: 0.1, ci95: null, nUnit: undefined }, { keluargaKecil: false });
  assert.equal(takTahu.dapatDiklaim, false); assert.equal(takTahu.nUnit, null); assert.match(takTahu.alasan ?? "", /^Hanya 0 fasilitas uji/);
});

test("klaimCakupan: keluarga kecil memakai selang Wilson pada jumlah unit (galat baku null); keluarga besar memakai galat baku klaster; galat baku 0 atau tak terdefinisi jatuh ke Wilson", () => {
  const kecil = klaimCakupan({ cakupan: 0.99, se: 0.004, ci95: [0.98, 1], nUnit: 6 }, { keluargaKecil: true });
  assert.equal(kecil.metode, "wilson"); assert.equal(kecil.se, null);
  const w = selangWilson(0.99, 6);
  assert.deepEqual(kecil.ci95, w, "selang = Wilson pada n = 6, bukan selang normal dari galat baku 0,4 poin");
  assert.ok(w[0] < 0.6, `selang jujur lebar: ${w[0]}`);
  // keluarga besar: galat baku dan selang normal diteruskan apa adanya
  const besar = klaimCakupan({ cakupan: 0.786, se: 0.038, ci95: [0.71, 0.86], nUnit: 20 }, { keluargaKecil: false });
  assert.equal(besar.metode, "klaster_normal"); assert.equal(besar.se, 0.038); assert.deepEqual(besar.ci95, [0.71, 0.86]); assert.equal(besar.cakupan, 0.786);
  // galat baku 0 / null / negatif / NaN pada keluarga besar: tak boleh menjadi "± 0"
  for (const se of [0, null, undefined, NaN, -0.01, Infinity]) {
    const k = klaimCakupan({ cakupan: 1, se, ci95: [1, 1], nUnit: 20 }, { keluargaKecil: false });
    assert.equal(k.metode, "wilson", `se=${se}`); assert.equal(k.se, null); assert.ok(k.ci95![1] - k.ci95![0] > 0.05, `se=${se}: selang tidak runtuh`);
  }
});

test("klaimCakupan (sifat): hasil yang dapat diklaim tak pernah membawa galat baku 0 atau selang selebar nol; yang tak terhitung tak membawa angka apa pun", () => {
  for (const n of [0, 1, 3, 4, 5, 6, 12, 19, 20, 40]) for (const kecil of [true, false]) for (const p of [0, 0.4, 0.8, 1]) for (const se of [null, 0, 0.02, 0.2]) {
    const k = klaimCakupan({ cakupan: p, se, ci95: se === null ? null : [Math.max(0, p - 0.04), Math.min(1, p + 0.04)], nUnit: n }, { keluargaKecil: kecil });
    const id = `n=${n}, kecil=${kecil}, p=${p}, se=${se}`;
    if (!k.dapatDiklaim) { assert.deepEqual([k.cakupan, k.se, k.ci95, k.metode], [null, null, null, null], id); assert.ok(typeof k.alasan === "string" && k.alasan.length > 20, id); assert.ok(n < 5, id); continue; }
    assert.ok(n >= 5, id); assert.equal(k.alasan, null, id); assert.equal(k.cakupan, p, id);
    assert.ok(k.se === null || k.se > 0, `${id}: galat baku ${k.se}`);
    assert.ok(k.ci95 !== null && k.ci95[1] - k.ci95[0] > 0, `${id}: selang`);
    assert.equal(k.metode, kecil || se === null || se === 0 ? "wilson" : "klaster_normal", id);
  }
});

test("memenuhiNominalKlaim: tak terhitung → null; klaster normal mengikuti memenuhiNominal; Wilson memakai batas atas selang (batas inklusif)", () => {
  const tak = klaimCakupan({ cakupan: 1, se: 0, ci95: null, nUnit: 3 }, { keluargaKecil: true });
  assert.equal(memenuhiNominalKlaim(tak, 0.8), null);
  const normal = klaimCakupan({ cakupan: 0.7, se: 0.06, ci95: [0.58, 0.82], nUnit: 20 }, { keluargaKecil: false });
  assert.equal(memenuhiNominalKlaim(normal, 0.8), memenuhiNominal(0.7, 0.06, 0.8)); assert.equal(memenuhiNominalKlaim(normal, 0.8), true, "0,7 + 1,96 × 0,06 = 0,8176");
  assert.equal(memenuhiNominalKlaim({ ...normal, cakupan: 0.6, se: 0.05 }, 0.8), false, "0,6 + 0,098 < 0,8");
  const wilson = (ci: [number, number] | null) => ({ dapatDiklaim: true, metode: "wilson" as const, cakupan: 0.7, se: null, ci95: ci });
  assert.equal(memenuhiNominalKlaim(wilson([0.4, 0.8]), 0.8), true, "batas atas = nominal: dapat diterima");
  assert.equal(memenuhiNominalKlaim(wilson([0.4, 0.79]), 0.8), false);
  assert.equal(memenuhiNominalKlaim(wilson(null), 0.8), null);
});
