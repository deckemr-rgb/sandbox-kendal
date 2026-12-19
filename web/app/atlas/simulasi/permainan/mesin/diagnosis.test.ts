// Uji F8 (penyebab dari dekomposisi kontrafaktual aliran F6), K = 4, metrik peka-lokasi, A/B, dan penolakan anggaran.
// Setiap uji dirancang mati bila perbaikannya dicabut: yang diperiksa adalah PERILAKU kontrafaktual (apa yang terjadi bila kapasitas diubah), bukan pengulangan ambang.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alirkanKebutuhan, bobotAdjacency, hitungKeluarga, LAPISAN_KESEDIAAN, tingkatKesediaan, type Adjacency, type MasukanKeluarga } from "./akses.ts";
import { bandingkanAlternatif, buatKonteks, cekProyek, keluargaTahun, manfaat, manfaatGabungan, METRIK_UTAMA, rakitKeluarga, saranTapak, tahunEvaluasi, type Konteks } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import { normalisasiDunia } from "./dunia.ts";
import { FAMILIES, type Cause, type CauseCode, type Facility, type Family, type FamilyParam, type Project, type World, type Zone } from "./jenis.ts";
import { FAMILY_PARAMS } from "./parameter.ts";
import { dkOrang } from "./rumus.ts";

// ---- dunia nyata (dibaca sekali) -------------------------------------------------------------------------------------
let duniaNyata: { world: World; ctx: Konteks; idAda: Set<string> } | null = null;
function nyata() {
  if (!duniaNyata) {
    const world = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
    duniaNyata = { world, ctx: buatKonteks(world), idAda: new Set(world.facilities.map(f => f.id)) };
  }
  return duniaNyata;
}
const CAUSE_KAPASITAS: CauseCode[] = ["kapasitas_kurang", "dekat_penuh", "jadwal", "jauh_dan_penuh"];
const contoh = <T,>(a: T[], n: number) => (a.length <= n ? a : a.filter((_, i) => i % Math.floor(a.length / n) === 0).slice(0, n));
const kapProyek = (id: string, family: Family, fasilitasId: string, tambah: number, tahun: number): Project =>
  ({ id, nama: id, jenis: "kapasitas", family, fasilitasId, kapasitas: tambah, mulai: tahun - 5, tahunBangun: 1, biayaRpMiliar: 1 });

// ---- dunia mini buatan tangan: tiap zona dan fasilitas diberi waktu tempuh langsung -----------------------------------
interface Mini { D: number[]; kap: number[]; t: (number | null)[][]; kernel: FamilyParam["kernel"]; jam?: ([number, number] | undefined)[]; rencana?: boolean[] }
function jalankan(mini: Mini, kapMultiplier = 1) {
  const family: Family = "pendidikan";
  const zones: Zone[] = mini.D.map((_, i) => ({ id: `z${i}`, nama: `z${i}`, kecamatanId: "k", kecamatan: "k", lon: 110, lat: -7, penduduk: mini.D[i], statusPenduduk: "asumsi" }));
  const fasilitas = mini.kap.map((c, j) => ({ id: mini.rencana?.[j] ? `rencana${j}` : `f${j}`, lon: 110, lat: -7, kapasitas: c * kapMultiplier, jam: mini.jam?.[j] }));
  // fasilitas yang ADA di dunia; fasilitas rencana tidak
  const facilities: Facility[] = fasilitas.filter((_, j) => !mini.rencana?.[j]).map(f => ({ id: f.id, nama: f.id, family, lon: f.lon, lat: f.lat, zoneId: "z0", kapasitas: 1, statusKapasitas: "asumsi" }));
  const world: World = { versi: "mini", tahunDasar: 2026, zones, facilities, catatan: [] };
  const p: FamilyParam = { ...FAMILY_PARAMS[family], targetPerOrang: 1, kernel: mini.kernel };
  const adj: Adjacency[] = mini.t.map(baris => {
    const f: number[] = [], t: number[] = []; let tMin = Infinity;
    baris.forEach((menit, j) => { if (menit === null) return; if (fasilitas[j].kapasitas > 0 && menit < tMin) tMin = menit; if (menit <= mini.kernel.t0Min) { f.push(j); t.push(menit); } });
    return { f, t, tMin };
  });
  const m: MasukanKeluarga = { world, family, p, permintaan: mini.D, penduduk: mini.D, fasilitas, adj };
  return hitungKeluarga(m);
}
const linear30 = { tipe: "linear" as const, t0Min: 30 };
const langkah30 = { tipe: "step" as const, t0Min: 30 };

// ---- K = 4 dan pembulatan titik tengah -----------------------------------------------------------------------------------
test("K = 4 lapisan kesediaan: tingkat dan cakupan zona tunggal untuk bobot w = 0,1…0,9 (mati bila K diubah)", () => {
  assert.equal(LAPISAN_KESEDIAAN, 4);
  const harap: [number, number][] = [[0.1, 0], [0.124, 0], [0.125, 1], [0.37, 1], [0.38, 2], [0.5, 2], [0.62, 2], [0.63, 3], [0.87, 3], [0.88, 4], [1, 4]];
  for (const [w, m] of harap) assert.equal(tingkatKesediaan(w), m, `w=${w}`);
  // satu zona 1000 warga, satu fasilitas berkapasitas melimpah: cakupan = tingkat/4 persis (linear t0=30 ⇒ w = 1 − t/30)
  for (const [w, cov] of [[0.1, 0], [0.2, 0.25], [0.4, 0.5], [0.5, 0.5], [0.6, 0.5], [0.9, 1]] as const) {
    const r = jalankan({ D: [1000], kap: [1e6], t: [[30 * (1 - w)]], kernel: linear30 });
    assert.ok(Math.abs(r.zones[0].cakupan! - cov) < 1e-9, `w=${w}: cakupan ${r.zones[0].cakupan} ≠ ${cov}`);
  }
});

// ---- cabang diagnosis pada dunia mini: perilaku kontrafaktual -----------------------------------------------------------
test("jauh murni: kesediaan menahan, kapasitas ×21 tidak mengubah apa pun; menambah kapasitas bukan jawabannya", () => {
  const mini: Mini = { D: [1000], kap: [1e5], t: [[15]], kernel: linear30 };
  const r = jalankan(mini).zones[0], r21 = jalankan(mini, 21).zones[0];
  assert.equal(r.cakupan, 0.5);
  assert.equal(r.penyebab?.kode, "jauh");
  assert.equal(r.penyebab?.dekomposisi?.hilangKesediaan, 500);
  assert.equal(r.penyebab?.dekomposisi?.hilangKapasitas, 0);
  assert.ok(Math.abs(r21.cakupan! - r.cakupan!) <= 1e-9, "kapasitas ×21 tak boleh mengubah zona berlabel jauh");
});

test("kapasitas_kurang: kapasitas semua fasilitas dalam jangkauan tak cukup walau dipakai sendirian; menggandakannya menaikkan cakupan", () => {
  const mini: Mini = { D: [1000], kap: [400], t: [[5]], kernel: langkah30 };
  const r = jalankan(mini).zones[0], r2 = jalankan(mini, 2).zones[0];
  assert.equal(r.cakupan, 0.4);
  assert.equal(r.penyebab?.kode, "kapasitas_kurang");
  assert.equal(r.penyebab?.dekomposisi?.hilangKapasitas, 600);
  assert.equal(r.penyebab?.dekomposisi?.hilangKesediaan, 0);
  assert.equal(r.penyebab?.dekomposisi?.kapasitasSendiri, 400);
  assert.ok(Math.abs(r2.cakupan! - 0.8) < 1e-9);
});

test("dekat_penuh: kapasitas cukup untuk desa ini sendirian tetapi dibagi dengan desa lain", () => {
  // dua desa memakai satu fasilitas berkapasitas 1200 untuk 2×1000 warga: masing-masing ±0,6; untuk satu desa sendirian 1200 ≥ 1000
  const mini: Mini = { D: [1000, 1000], kap: [1200], t: [[5], [5]], kernel: langkah30 };
  const r = jalankan(mini);
  for (const z of r.zones) {
    assert.equal(z.penyebab?.kode, "dekat_penuh");
    assert.ok(z.penyebab!.dekomposisi!.kapasitasSendiri >= 1000 - 1e-6);
    assert.ok(Math.abs(z.cakupan! - 0.6) < 1e-9);
  }
  const r2 = jalankan(mini, 2);
  for (const z of r2.zones) assert.ok(Math.abs(z.cakupan! - 1) < 1e-9, "menggandakan kapasitas fasilitas itu menuntaskan keduanya");
});

test("jauh_dan_penuh: kesediaan menahan terbanyak, tetapi kapasitas juga menahan (kapasitas ×21 menaikkan cakupan hanya sampai batas kesediaan)", () => {
  // dua desa w = 0,5 (bersedia 500 each), satu fasilitas berkapasitas 600 ⇒ masing-masing 300; kehilangan kesediaan 500 > kapasitas 200
  const mini: Mini = { D: [1000, 1000], kap: [600], t: [[15], [15]], kernel: linear30 };
  const z = jalankan(mini).zones[0], z21 = jalankan(mini, 21).zones[0];
  assert.ok(Math.abs(z.cakupan! - 0.3) < 1e-9);
  assert.equal(z.penyebab?.kode, "jauh_dan_penuh");
  const d = z.penyebab!.dekomposisi!;
  assert.ok(d.hilangKesediaan > d.hilangKapasitas && d.hilangKapasitas > 1);
  assert.ok(Math.abs(z21.cakupan! - 0.5) < 1e-9, "dengan kapasitas melimpah cakupan naik ke batas kesediaan 0,5, tidak lebih");
  assert.ok(z21.cakupan! > z.cakupan!);
  // kasus kapasitas lebih dominan daripada kesediaan: bobot 0,75 (bersedia 750), fasilitas hanya 300 ⇒ hilang kapasitas 450 > kesediaan 250
  const kap = jalankan({ D: [1000], kap: [300], t: [[7.5]], kernel: linear30 }).zones[0];
  assert.ok(Math.abs(kap.cakupan! - 0.3) < 1e-9);
  assert.equal(kap.penyebab?.kode, "kapasitas_kurang");
  assert.ok(kap.penyebab!.dekomposisi!.hilangKapasitas > kap.penyebab!.dekomposisi!.hilangKesediaan);
});

test("jadwal: hanya bila penyebab dominan kapasitas dan irisan jam fasilitas terdekat < 6 jam (batas tepat 6 jam bukan jadwal)", () => {
  const dasar: Mini = { D: [1000], kap: [300], t: [[5]], kernel: langkah30 };
  assert.equal(jalankan({ ...dasar, jam: [[8, 12]] }).zones[0].penyebab?.kode, "jadwal");
  assert.equal(jalankan({ ...dasar, jam: [[7, 12.9]] }).zones[0].penyebab?.kode, "jadwal");
  assert.equal(jalankan({ ...dasar, jam: [[7, 13]] }).zones[0].penyebab?.kode, "kapasitas_kurang", "irisan tepat 6 jam bukan jadwal");
  assert.equal(jalankan({ ...dasar, jam: [undefined] }).zones[0].penyebab?.kode, "kapasitas_kurang", "jam tak diketahui bukan tutup");
  // bila kesediaan yang menahan, jam pendek tidak relevan: tetap jauh
  assert.equal(jalankan({ D: [1000], kap: [1e6], t: [[15]], kernel: linear30, jam: [[8, 10]] }).zones[0].penyebab?.kode, "jauh");
});

test("tutup_sementara hanya untuk fasilitas yang ADA; fasilitas rencana belum beroperasi dilaporkan jauh; tanpa fasilitas = tidak_ada_fasilitas", () => {
  const tutup = jalankan({ D: [1000], kap: [0], t: [[5]], kernel: langkah30 }).zones[0];
  assert.equal(tutup.penyebab?.kode, "tutup_sementara");
  assert.equal(tutup.penyebab?.dekomposisi?.hilangFasilitas, 1000);
  assert.equal(tutup.cakupan, 0);
  const rencana = jalankan({ D: [1000], kap: [0], t: [[5]], kernel: langkah30, rencana: [true] }).zones[0];
  assert.notEqual(rencana.penyebab?.kode, "tutup_sementara");
  assert.equal(rencana.penyebab?.kode, "jauh");
  const tanpa = jalankan({ D: [1000], kap: [], t: [[]], kernel: langkah30 }).zones[0];
  assert.equal(tanpa.penyebab?.kode, "tidak_ada_fasilitas");
  assert.equal(tanpa.penyebab?.dekomposisi?.hilangFasilitas, 1000);
  // di luar jangkauan: fasilitas beroperasi ada tetapi 40 menit > t0 = 30
  const luar = jalankan({ D: [1000], kap: [1e5], t: [[40]], kernel: linear30 }).zones[0];
  assert.equal(luar.penyebab?.kode, "jauh");
  assert.equal(luar.status, "di_luar_daerah_tangkapan");
  assert.match(luar.penyebab!.bukti, /40,0 menit.*30,0 menit/);
});

test("pecahan kehilangan selalu berjumlah D: terlayani + kesediaan + kapasitas + fasilitas = permintaan (dunia mini, kombinasi acak)", () => {
  let a = 7; const r = () => (a = (a * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 200; i++) {
    const nz = 1 + Math.floor(r() * 4), nf = 1 + Math.floor(r() * 3);
    const mini: Mini = { D: Array.from({ length: nz }, () => 100 + Math.floor(r() * 2000)), kap: Array.from({ length: nf }, () => (r() < 0.15 ? 0 : Math.floor(r() * 3000))),
      t: Array.from({ length: nz }, () => Array.from({ length: nf }, () => (r() < 0.2 ? null : Math.floor(r() * 35)))), kernel: r() < 0.5 ? linear30 : { tipe: "gaussian", t0Min: 30 } };
    for (const z of jalankan(mini).zones) {
      if (!z.penyebab) continue;
      const d = z.penyebab.dekomposisi!;
      assert.ok(Math.abs(d.terlayani + d.hilangKesediaan + d.hilangKapasitas + d.hilangFasilitas - d.permintaan) < 1e-6 * d.permintaan, JSON.stringify(mini));
      assert.ok(d.hilangKesediaan >= -1e-9 && d.hilangKapasitas >= -1e-9);
      assert.ok(Math.abs(d.pangsaKesediaan + d.pangsaKapasitas + d.pangsaFasilitas - 1) < 1e-9);
    }
  }
});

// ---- dunia nyata: kontrafaktual ------------------------------------------------------------------------------------------
test("dekomposisi = pengukuran: hilangKesediaan = D − aliran dengan kapasitas tak terbatas, hilangKapasitas = selisih aliran itu dan aliran nyata (12 keluarga × 2 moda × 2 tahun)", () => {
  const { ctx } = nyata();
  let diperiksa = 0;
  for (const moda of ["motor", "jalan"] as const) for (const tahun of [2026, 2034]) for (const f of FAMILIES) {
    const { masukan: m } = rakitKeluarga(ctx, [], f, tahun, moda);
    const bobot = bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
    const tak = alirkanKebutuhan(m.permintaan, m.fasilitas.map(x => (x.kapasitas > 0 ? 1e12 : 0)), m.adj, bobot).perZona;
    const r = keluargaTahun(ctx, [], f, tahun, moda);
    r.zones.forEach((z, i) => {
      if (!z.penyebab?.dekomposisi || z.penyebab.kode === "tidak_ada_fasilitas" || z.penyebab.kode === "tutup_sementara") return;
      const d = z.penyebab.dekomposisi, tol = 1e-6 * Math.max(1, z.permintaan);
      assert.ok(Math.abs(d.hilangKesediaan - (z.permintaan - tak[i])) < tol, `${f}/${z.zoneId}: kesediaan ${d.hilangKesediaan} vs ${z.permintaan - tak[i]}`);
      assert.ok(Math.abs(d.hilangKapasitas - (tak[i] - z.terlayani!)) < tol, `${f}/${z.zoneId}: kapasitas ${d.hilangKapasitas} vs ${tak[i] - z.terlayani!}`);
      assert.equal(d.terlayani, z.terlayani);
      diperiksa++;
    });
  }
  assert.ok(diperiksa > 3000, `diperiksa ${diperiksa}`);
});

test("zona berlabel kapasitas: menggandakan kapasitas fasilitas dalam jangkauannya menaikkan cakupan zona itu pada ≥ 95 % sampel (12 keluarga × 2 moda × 2 tahun)", () => {
  const { ctx, idAda } = nyata();
  let n = 0, naik = 0; const gagal: string[] = [];
  for (const moda of ["motor", "jalan"] as const) for (const tahun of [2026, 2034]) for (const f of FAMILIES) {
    const { masukan: m } = rakitKeluarga(ctx, [], f, tahun, moda);
    const r = keluargaTahun(ctx, [], f, tahun, moda);
    const idx = r.zones.map((z, i) => ({ z, i })).filter(x => x.z.penyebab && CAUSE_KAPASITAS.includes(x.z.penyebab.kode));
    for (const { z, i } of contoh(idx, 8)) {
      const P = m.adj[i].f.filter(k => m.fasilitas[k].kapasitas > 0 && idAda.has(m.fasilitas[k].id)).map((k, q) => kapProyek(`k${q}`, f, m.fasilitas[k].id, m.fasilitas[k].kapasitas, tahun));
      const d = keluargaTahun(ctx, P, f, tahun, moda, { simpan: false, penyebab: false }).zones[i].terlayani! - z.terlayani!;
      n++; if (d >= 1e-6 || d >= 0.01 * z.penyebab!.dekomposisi!.hilangKapasitas) naik++; else gagal.push(`${f}/${z.zoneId}/${moda}/${tahun}: ${z.penyebab!.kode} Δ=${d}`);
    }
  }
  assert.ok(n >= 100, `sampel terlalu kecil: ${n}`);
  assert.ok(naik / n >= 0.95, `hanya ${naik}/${n} zona berlabel kapasitas yang membaik: ${gagal.slice(0, 5).join(" ; ")}`);
});

test("zona berlabel jauh: kapasitas ×21 pada semua fasilitas dalam jangkauan TIDAK mengubah cakupan (≤ 10⁻⁶), tanpa kecuali", () => {
  const { ctx, idAda } = nyata();
  let n = 0;
  for (const moda of ["motor", "jalan"] as const) for (const tahun of [2026, 2034]) for (const f of FAMILIES) {
    const { masukan: m } = rakitKeluarga(ctx, [], f, tahun, moda);
    const r = keluargaTahun(ctx, [], f, tahun, moda);
    const idx = r.zones.map((z, i) => ({ z, i })).filter(x => x.z.penyebab?.kode === "jauh");
    for (const { z, i } of contoh(idx, 8)) {
      const P = m.adj[i].f.filter(k => m.fasilitas[k].kapasitas > 0 && idAda.has(m.fasilitas[k].id)).map((k, q) => kapProyek(`k${q}`, f, m.fasilitas[k].id, 20 * m.fasilitas[k].kapasitas, tahun));
      const r21 = keluargaTahun(ctx, P, f, tahun, moda, { simpan: false, penyebab: false }).zones[i];
      assert.ok(Math.abs(r21.terlayani! - z.terlayani!) <= 1e-6 * z.permintaan, `${f}/${z.zoneId}/${moda}/${tahun}: ${z.terlayani} → ${r21.terlayani}`);
      n++;
    }
  }
  assert.ok(n >= 300, `sampel terlalu kecil: ${n}`);
});

test("konsistensi dengan proyek: 'tambah kapasitas' pada fasilitas yang disebut diagnosis menaikkan cakupan desa itu (ΔΦ desa > 0)", () => {
  const { ctx, idAda } = nyata();
  let n = 0;
  for (const tahun of [2026, 2034]) for (const f of FAMILIES) {
    const { masukan: m } = rakitKeluarga(ctx, [], f, tahun, "motor");
    const r = keluargaTahun(ctx, [], f, tahun, "motor");
    const idx = r.zones.map((z, i) => ({ z, i })).filter(x => x.z.penyebab && CAUSE_KAPASITAS.includes(x.z.penyebab.kode) && x.z.penyebab.fasilitasId && idAda.has(x.z.penyebab.fasilitasId));
    for (const { z, i } of contoh(idx, 8)) {
      const fas = m.fasilitas.find(x => x.id === z.penyebab!.fasilitasId)!;
      const p = kapProyek("e", f, fas.id, 3 * fas.kapasitas, tahun);
      const sesudah = keluargaTahun(ctx, [p], f, tahun, "motor", { simpan: false, penyebab: false });
      assert.ok(sesudah.zones[i].terlayani! > z.terlayani! + 1e-6, `${f}/${z.zoneId}: ${z.penyebab!.kode} lewat ${fas.id} tidak membaik`);
      assert.ok(sesudah.terlayaniTotal > r.terlayaniTotal, "ΔΦ keluarga harus positif");
      n++;
    }
  }
  assert.ok(n >= 40, `sampel terlalu kecil: ${n}`);
});

test("arah dominasi: pangsa kehilangan sesuai kode (jauh: kapasitas ≈ 0; jauh_dan_penuh: kesediaan > kapasitas > 0; penyebab kapasitas: kapasitas ≥ kesediaan)", () => {
  const { ctx } = nyata();
  const hitung: Record<string, number> = {};
  for (const f of FAMILIES) for (const z of keluargaTahun(ctx, [], f, 2030, "motor").zones) {
    const c = z.penyebab; if (!c?.dekomposisi) continue;
    const d = c.dekomposisi; hitung[c.kode] = (hitung[c.kode] ?? 0) + 1;
    if (c.kode === "jauh") assert.ok(d.hilangKapasitas <= 1e-6 * Math.max(1, d.permintaan), `${f}/${z.zoneId} jauh dengan kapasitas ${d.hilangKapasitas}`);
    else if (c.kode === "jauh_dan_penuh") assert.ok(d.hilangKapasitas > 1e-6 * d.permintaan && d.hilangKesediaan > d.hilangKapasitas);
    else if (CAUSE_KAPASITAS.includes(c.kode)) assert.ok(d.hilangKapasitas >= d.hilangKesediaan && d.hilangKapasitas > 0);
  }
  assert.ok((hitung.jauh ?? 0) > 500 && (hitung.jauh_dan_penuh ?? 0) > 10 && (hitung.dekat_penuh ?? 0) > 10, JSON.stringify(hitung));
});

test("kasus yang dilaporkan peninjau: Parakansebaran (pendidikan) dan Sumberejo (pasar) tidak lagi didiagnosis 'kapasitas kurang' atau 'penuh'", () => {
  const { ctx } = nyata();
  for (const [f, id] of [["pendidikan", "33.24.02.2003"], ["pasar_rakyat", "33.24.08.2003"]] as const) {
    const z = keluargaTahun(ctx, [], f, 2026, "motor").zones.find(x => x.zoneId === id)!;
    assert.ok(Math.abs(z.cakupan! - 0.75) < 1e-9, `${id}: cakupan ${z.cakupan}`);
    assert.equal(z.penyebab?.kode, "jauh", `${id}: ${z.penyebab?.bukti}`);
    assert.match(z.penyebab!.bukti, /75% warga sasaran bersedia/);
  }
});

test("angka bukti = angka aliran yang sama: bilangan pada teks berjumlah D dan sama dengan dekomposisi (dibulatkan), dengan format satu aturan", () => {
  const { ctx } = nyata();
  let n = 0;
  for (const f of FAMILIES) for (const tahun of [2026, 2034]) for (const z of keluargaTahun(ctx, [], f, tahun, "motor").zones) {
    const c: Cause | undefined = z.penyebab; if (!c?.dekomposisi || !/Dari [\d.]+ warga sasaran/.test(c.bukti)) continue;
    const mm = c.bukti.match(/Dari ([\d.]+) warga sasaran: ([\d.]+) terlayani, ([\d.]+) tak bersedia menempuh jarak, ([\d.]+) tak tertampung kapasitas\./)!;
    assert.ok(mm, c.bukti);
    const [D, t, k, p] = mm.slice(1).map(s => Number(s.replace(/\./g, "")));
    const d = c.dekomposisi;
    assert.equal(D, Math.round(d.permintaan));
    assert.equal(t + k + p, D, `pecahan tidak berjumlah D: ${c.bukti}`);
    assert.ok(Math.abs(t - d.terlayani) <= 1.5 && Math.abs(k - d.hilangKesediaan) <= 1.5 && Math.abs(p - d.hilangKapasitas) <= 1.5, c.bukti);
    assert.equal(d.terlayani, z.terlayani);
    assert.equal(dkOrang(1234567), "1.234.567");
    const tanpaRibuan = c.bukti.replace(/\d{1,3}(\.\d{3})+/g, "");
    assert.ok(!/(?<![\d,])[1-9]\d*,\d{3}/.test(tanpaRibuan) && !/(?<![\d,])0,[1-9]\d{2}/.test(tanpaRibuan), `presisi tak seragam: ${c.bukti}`);
    n++;
  }
  assert.ok(n > 2000, `diperiksa ${n}`);
});

test("ΔΦ ≥ −10⁻⁶ untuk proyek tanpa penutupan: 150 kombinasi acak kapasitas/jam/bangun × 12 keluarga (dunia nyata)", () => {
  const { world, ctx } = nyata();
  let a = 99; const r = () => (a = (a * 48271) % 2147483647) / 2147483647;
  let n = 0;
  for (let i = 0; i < 150; i++) {
    const f = FAMILIES[i % FAMILIES.length], pr = FAMILY_PARAMS[f];
    const z = world.zones[Math.floor(r() * world.zones.length)], fas = world.facilities.filter(x => x.family === f);
    const jenis = (["bangun", "kapasitas", "jam"] as const)[Math.floor(r() * 3)];
    const base = { id: `x${i}`, nama: `x${i}`, family: f, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 2 };
    const p: Project = jenis === "bangun" ? { ...base, jenis, lon: z.lon, lat: z.lat, kapasitas: pr.kapasitasProyek * (0.2 + r()) }
      : fas.length === 0 ? { ...base, jenis: "bangun", lon: z.lon, lat: z.lat, kapasitas: pr.kapasitasProyek }
      : jenis === "kapasitas" ? { ...base, jenis, fasilitasId: fas[Math.floor(r() * fas.length)].id, kapasitas: pr.kapasitasProyek * (0.2 + r()) }
      : { ...base, jenis, fasilitasId: fas[Math.floor(r() * fas.length)].id, kapasitas: 0, jamTambah: 1 + Math.floor(r() * 3) };
    const m = manfaat(ctx, "motor", [p], [], f, 2032);
    assert.ok(m.dTerlayani >= -1e-6, `${f}/${p.jenis}: ΔΦ=${m.dTerlayani}`); n++;
  }
  assert.equal(n, 150);
});

// ---- lokasi mengubah hasil utama -------------------------------------------------------------------------------------------
const desa = (world: World, nama: string) => world.zones.find(z => z.nama.toLowerCase().startsWith(nama.toLowerCase()))!;

test("proyek taman default 60.000 m² di lima desa berbeda: metrik utama ≥ 3 nilai berbeda, dan warga baru terjangkau serta Gini pun berbeda", () => {
  const { world, ctx } = nyata();
  const pr = FAMILY_PARAMS.rth;
  const hasil = ["Curugsewu", "Kalices", "Boja", "Meteseh", "Merbuh"].map(n => {
    const z = desa(world, n);
    const p: Project = { id: "t", nama: "t", jenis: "bangun", family: "rth", lon: z.lon, lat: z.lat, kapasitas: pr.kapasitasProyek, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 5 };
    return manfaat(ctx, "motor", [p], [], "rth", 2031);
  });
  const kunci = METRIK_UTAMA.kunci;
  const nilai = new Set(hasil.map(m => Math.round(m[kunci]!)));
  assert.ok(nilai.size >= 3, `metrik utama hanya ${nilai.size} nilai: ${[...nilai].join(", ")}`);
  assert.ok(new Set(hasil.map(m => Math.round(m.wargaBaruTerjangkau!))).size >= 4);
  assert.ok(new Set(hasil.map(m => m.penurunanGini!.toFixed(2))).size >= 3);
  // ΔΦ mentah sama (kapasitas tapak habis terpakai): inilah sebabnya ΔΦ saja tak membedakan lokasi
  assert.ok(Math.max(...hasil.map(m => m.dTerlayani)) - Math.min(...hasil.map(m => m.dTerlayani)) < 1e-6 * Math.max(1, hasil[0].dTerlayani) + 1);
  for (const m of hasil) { assert.ok(m.dTerlayaniTertimbang! <= m.dTerlayani + 1e-6, "bobot (1 − cov) ≤ 1"); assert.ok(m.utilisasiBersih! > 0.99 && m.utilisasiBersih! <= 1 + 1e-9); }
});

test("saran tapak: urutan peka-lokasi, top-5 tidak semuanya setara, deterministik, dan ΔΦ per miliar mengikuti biaya", () => {
  const { world, ctx } = nyata();
  const scn = skenarioKosong(2027, 10, 100);
  const kandidat = world.zones.filter((_, i) => i % 4 === 0).map(z => z.id);   // 60 calon (seperti antarmuka), agar uji tetap cepat
  for (const f of ["kesehatan", "pendidikan", "pasar_rakyat", "rth"] as const) {
    const pr = FAMILY_PARAMS[f];
    const a = saranTapak(ctx, scn, f, pr.kapasitasProyek, 2027, 1, 5, 2031, kandidat, 20);
    assert.deepEqual(a, saranTapak(ctx, scn, f, pr.kapasitasProyek, 2027, 1, 5, 2031, kandidat, 20));
    assert.equal(a.length, 5);
    assert.equal(a[0].setaraDenganTerbaik, true);
    assert.ok(a.slice(1).some(s => !s.setaraDenganTerbaik), `${f}: lima saran semuanya "setara"`);
    for (let i = 1; i < a.length; i++) assert.ok(a[i].dTerlayaniTertimbang <= a[i - 1].dTerlayaniTertimbang * 1.011 + 1, `${f}: urutan menurut metrik utama`);
    for (const s of a) { assert.ok(Math.abs(s.biayaPerWargaTerlayani! - 20000 / s.dTerlayani) < 1e-9, "Rp juta per warga = biaya × 1000 / ΔΦ"); assert.ok(s.alasan.length > 20 && !/\d\.\d/.test(s.alasan.replace(/\d{1,3}(\.\d{3})+/g, ""))); assert.ok(Math.abs(s.dTerlayaniPerMiliar! - s.dTerlayani / 20) < 1e-9); }
    assert.equal(saranTapak(ctx, scn, f, pr.kapasitasProyek, 2027, 1, 1, 2031, kandidat)[0].dTerlayaniPerMiliar, null);
  }
});

// ---- A/B konsisten --------------------------------------------------------------------------------------------------------
test("A/B: B − A = Σ komponen yang ditampilkan (per keluarga, dan per proyek + interaksi), pada tahun penilaian yang sama", () => {
  const { world, ctx } = nyata();
  const scn = skenarioKosong(2027, 10, 500);
  const z1 = desa(world, "Kalices"), z2 = desa(world, "Boja"), z3 = desa(world, "Merbuh");
  const A: Project[] = [{ id: "A1", nama: "A1", jenis: "bangun", family: "rth", lon: z1.lon, lat: z1.lat, kapasitas: 60000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 5, relocatedHouseholds: 0 }];
  const B: Project[] = [{ id: "B1", nama: "B1", jenis: "bangun", family: "kesehatan", lon: z2.lon, lat: z2.lat, kapasitas: 36000, mulai: 2029, tahunBangun: 2, biayaRpMiliar: 12, relocatedHouseholds: 0 },
    { id: "B2", nama: "B2", jenis: "bangun", family: "kesehatan", lon: z3.lon, lat: z3.lat, kapasitas: 36000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 12, relocatedHouseholds: 0 }];
  const h = bandingkanAlternatif(ctx, scn, A, B, { warga: 10, menit: 0.1 });
  assert.equal(h.tahun, tahunEvaluasi(ctx, scn, [...A, ...B]));
  assert.equal(h.tahun, 2033, "operasi terakhir 2031 (mulai 2029 + 2 tahun) + ramp-up 2 tahun, dibatasi akhir horizon 2036");
  const sumKel = h.komponenSelisih.reduce((s, k) => s + k.selisih, 0);
  assert.ok(Math.abs(sumKel - h.selisihWarga) < 1e-6, `Σ per keluarga ${sumKel} ≠ selisih ${h.selisihWarga}`);
  const sumProyek = (r: typeof h.A.rincian) => r.perProyek.reduce((s, x) => s + x.dTerlayani, 0);
  assert.ok(Math.abs(sumProyek(h.B.rincian) - sumProyek(h.A.rincian) + h.selisihInteraksi - h.selisihWarga) < 1e-6, "Σ proyek + interaksi = selisih");
  assert.ok(Math.abs(h.A.dTerlayani - Object.values(h.A.rincian.perKeluarga).reduce((s, x) => s + x!, 0)) < 1e-6);
  assert.ok(h.B.rincian.interaksi < -1, "dua puskesmas berdekatan saling tumpang tindih: interaksi negatif");
  // pratinjau keluarga yang sama pada tahun yang sama = angka A/B (selisih 5.761 vs 5.275 yang dilaporkan berasal dari tahun penilaian yang berbeda)
  assert.ok(Math.abs(manfaat(ctx, "motor", B, [], "kesehatan", h.tahun).dTerlayani - h.B.rincian.perKeluarga.kesehatan!) < 1e-6);
  const awal = bandingkanAlternatif(ctx, scn, A, B, { warga: 10, menit: 0.1 }, 2036), tengah = bandingkanAlternatif(ctx, scn, A, B, { warga: 10, menit: 0.1 }, 2031);
  assert.ok(Math.abs(awal.selisihWarga - tengah.selisihWarga) > 1, "tahun penilaian memang mengubah selisih (pertumbuhan penduduk), dan harus disebut");
  assert.ok(h.alasan.some(s => s.includes(`tahun ${h.tahun}`)), "alasan menyebut tahun penilaian");
});

// ---- penolakan anggaran ----------------------------------------------------------------------------------------------------
const kata = (t: string) => t.trim().split(/\s+/).length;
test("cekProyek: ringkas ≤ 40 kata dengan solusi pertama terstruktur; ada tahun layak → disebut, tidak ada → dikatakan jelas", () => {
  const c = buatKonteks(duniaMini());
  const scn = skenarioKosong(2026, 8, 10);
  const baru = (o: Partial<Project> = {}): Project => ({ id: "p1", nama: "Puskesmas", jenis: "bangun", family: "kesehatan", lon: 110.1, lat: -7.0, kapasitas: 9000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 12, ...o });
  const ok = cekProyek(c, scn, baru({ biayaRpMiliar: 6 }));
  assert.equal(ok.ok, true); assert.equal(ok.solusi, undefined); assert.deepEqual(ok.terlampauiTerpasang, []);
  // ada tahun layak: sesak karena proyek terpasang pada 2027, tetapi tahun mulai lain muat
  const pasang = baru({ id: "a", biayaRpMiliar: 9 });
  const sesak = cekProyek(c, { ...scn, proyek: [pasang] }, baru({ id: "b", biayaRpMiliar: 9 }));
  assert.equal(sesak.ok, false);
  assert.ok(sesak.ringkas && kata(sesak.ringkas) <= 40, sesak.ringkas);
  const saran = sesak.pelanggaran[0].saranMulai;
  if (saran !== null) { assert.equal(sesak.solusi, `Tahun mulai paling awal yang layak: ${saran}.`); assert.ok(sesak.alasan.includes(sesak.solusi!)); }
  assert.match(sesak.ringkas!, /Anggaran 2027 terlampaui Rp\d+,\d\d miliar \(terpakai Rp18,00 miliar dari batas Rp10,00 miliar\)/);
  // tak ada tahun layak: biaya melampaui batas di tahun mana pun
  const mustahil = cekProyek(c, scn, baru({ biayaRpMiliar: 30 }));
  assert.equal(mustahil.ok, false);
  assert.match(mustahil.solusi!, /Tidak ada tahun mulai yang layak/);
  assert.ok(kata(mustahil.ringkas!) <= 40);
  // banyak tahun terlampaui tetap satu kalimat ringkas
  const lama = cekProyek(c, scn, baru({ biayaRpMiliar: 60, tahunBangun: 5 }));
  assert.equal(lama.ok, false); assert.ok(kata(lama.ringkas!) <= 40, lama.ringkas);
  // penolakan bentuk masukan juga berstruktur
  const bentuk = cekProyek(c, scn, baru({ biayaRpMiliar: -1, kapasitas: 0 }));
  assert.equal(bentuk.ok, false); assert.ok(bentuk.ringkas!.length > 0 && kata(bentuk.ringkas!) <= 40);
});

test("anggaran diturunkan di bawah proyek terpasang: hasil menyertakan tahun-tahun yang sudah terlampaui secara terstruktur", () => {
  const c = buatKonteks(duniaMini());
  const pasang: Project = { id: "a", nama: "a", jenis: "bangun", family: "kesehatan", lon: 110.1, lat: -7.0, kapasitas: 9000, mulai: 2027, tahunBangun: 2, biayaRpMiliar: 18 };
  const scn = { ...skenarioKosong(2026, 8, 5), proyek: [pasang] };   // 9 miliar/tahun pada 2027–2028 > 5
  const kecil: Project = { id: "b", nama: "b", jenis: "bangun", family: "pendidikan", lon: 110.12, lat: -7.02, kapasitas: 300, mulai: 2031, tahunBangun: 1, biayaRpMiliar: 1 };
  const hasil = cekProyek(c, scn, kecil);
  assert.deepEqual(hasil.terlampauiTerpasang!.map(v => v.tahun), [2027, 2028]);
  for (const v of hasil.terlampauiTerpasang!) { assert.equal(v.batas, 5); assert.ok(Math.abs(v.selisih - (v.terpakai - 5)) < 1e-9 && v.selisih > 0); }
  assert.match(hasil.ringkas!, /Proyek terpasang sudah melampaui anggaran pada 2027–2028/);
  assert.ok(kata(hasil.ringkas!) <= 40, hasil.ringkas);
  // proyek baru di tahun yang sudah terlampaui ditolak dan tahun lamanya tetap dilaporkan
  const ditolak = cekProyek(c, scn, { ...kecil, mulai: 2027 });
  assert.equal(ditolak.ok, false);
  assert.deepEqual(ditolak.terlampauiTerpasang!.map(v => v.tahun), [2027, 2028]);
  assert.ok(kata(ditolak.ringkas!) <= 40, ditolak.ringkas);
});

test("manfaatGabungan: metrik peka-lokasi dijumlahkan (kecuali Gini dan utilisasi) dan rute tak menambah kapasitas", () => {
  const { world, ctx } = nyata();
  const z = desa(world, "Kalices");
  const rute: Project = { id: "r", nama: "r", jenis: "rute", family: "kesehatan", lon: z.lon, lat: z.lat, kelokanBaru: 1.05, radiusKm: 6, kapasitas: 0, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 3 };
  const g = manfaatGabungan(ctx, "motor", [rute], [], 2031);
  assert.equal(g.kapasitasTambahanOrang, 0); assert.equal(g.utilisasiBersih, null);
  const jum = (k: "dTerlayaniTertimbang" | "dTerlayaniKuintil" | "wargaBaruTerjangkau") => Object.values(g.perKeluarga).reduce((s, m) => s + (m![k] ?? 0), 0);
  assert.ok(Math.abs(g.dTerlayaniTertimbang! - jum("dTerlayaniTertimbang")) < 1e-6 && Math.abs(g.dTerlayaniKuintil! - jum("dTerlayaniKuintil")) < 1e-6);
});
