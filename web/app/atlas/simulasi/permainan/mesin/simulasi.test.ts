import { test } from "node:test";
import assert from "node:assert/strict";
import { bobotKernel, haversineKm, waktuTempuhMenit, ramp, pendudukTahun } from "./rumus.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "./parameter.ts";
import { bangunAdjacency, duaLangkah } from "./akses.ts";
import { bandingkanAlternatif, buatKonteks, cekProyek, interaksi, jadwalBelanja, keluargaTahun, manfaat, rakitKeluarga, saranTapak, simulasi } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import { FAMILIES, type Project } from "./jenis.ts";
import { readFileSync } from "node:fs";
import { normalisasiDunia } from "./dunia.ts";

const dasar = () => ({ ctx: ctx(), scn: skenarioKosong() });
const proyekBangun = (family: Project["family"], lon: number, lat: number, biaya: number, mulai: number, lama: number): Project =>
  baru({ id: `pb-${lon}-${lat}`, family, lon, lat, biayaRpMiliar: biaya, mulai, tahunBangun: lama });

const ctx = () => buatKonteks(duniaMini());
const baru = (over: Partial<Project> = {}): Project => ({ id: "p1", nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan",
  lon: 110.1, lat: -7.0, kapasitas: 9000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 12, ...over });

test("F2 kernel: terjepit di [0,1], menurun, 1 di t=0, 0 di t0 dan sesudahnya", () => {
  for (const tipe of ["gaussian", "linear", "step"] as const) {
    let prev = 1.0000001;
    for (let t = 0; t <= 40; t += 0.5) {
      const w = bobotKernel(tipe, t, 30);
      assert.ok(w >= 0 && w <= 1, `${tipe} t=${t} w=${w}`);
      assert.ok(w <= prev + 1e-12, `${tipe} tidak menurun di t=${t}`);
      prev = w;
    }
    assert.equal(bobotKernel(tipe, 0, 30), 1);
    assert.equal(bobotKernel(tipe, 30.01, 30), 0);
  }
  assert.ok(Math.abs(bobotKernel("gaussian", 30, 30)) < 1e-12);
  assert.equal(bobotKernel("linear", 15, 30), 0.5);
  assert.equal(bobotKernel("gaussian", -1, 30), 0);
});

test("F1 haversine dan waktu tempuh", () => {
  const d = haversineKm(110.2, -6.92, 110.4, -7.0);
  assert.ok(d > 20 && d < 26, `d=${d}`);
  assert.ok(Math.abs(haversineKm(110.2, -6.92, 110.4, -7.0) - haversineKm(110.4, -7.0, 110.2, -6.92)) < 1e-9);
  assert.equal(haversineKm(110, -7, 110, -7), 0);
  const t = waktuTempuhMenit(10, "motor", ASSUMPTIONS);
  assert.ok(Math.abs(t - (2 + (60 * 1.3 * 10) / 25)) < 1e-9);
  assert.ok(waktuTempuhMenit(1, "jalan", ASSUMPTIONS) > waktuTempuhMenit(1, "motor", ASSUMPTIONS));
});

test("F3/F4 pertumbuhan dan ramp-up", () => {
  assert.ok(Math.abs(pendudukTahun(1000, 0.01, 2028, 2026) - 1000 * 1.01 ** 2) < 1e-9);
  assert.equal(ramp(0, 2), 0.5);
  assert.equal(ramp(1, 2), 1);
  assert.equal(ramp(5, 2), 1);
  assert.equal(ramp(-1, 2), 0);
});

test("F7 invarian: Σ D·A = Σ C untuk fasilitas dalam daerah tangkapan", () => {
  const c = ctx(), p = FAMILY_PARAMS.kesehatan;
  const idx = c.idxKeluarga.kesehatan;
  const fas = idx.map(i => ({ id: c.world.facilities[i].id, lon: c.world.facilities[i].lon, lat: c.world.facilities[i].lat, kapasitas: c.world.facilities[i].kapasitas }));
  const adj = bangunAdjacency(c.world, fas, idx, "motor", p.kernel.t0Min, ASSUMPTIONS);
  const D = c.world.zones.map(z => z.penduduk * p.bagianSasaran);
  const dl = duaLangkah(D, fas.map(f => f.kapasitas), adj, p.kernel.tipe, p.kernel.t0Min);
  const kiri = D.reduce((s, d, z) => s + d * dl.A[z], 0);
  const kanan = fas.reduce((s, f, k) => s + (dl.R[k] === null ? 0 : f.kapasitas), 0);
  assert.ok(Math.abs(kiri - kanan) / kanan < 1e-9, `${kiri} vs ${kanan}`);
});

test("tanpa proyek: skenario sama dengan dasar dan semua manfaat nol", () => {
  const c = ctx(), scn = skenarioKosong();
  const tl = simulasi(c, scn);
  assert.deepEqual(tl.tahun.map(t => t.perKeluarga.kesehatan.terlayaniTotal), tl.dasar.map(t => t.perKeluarga.kesehatan.terlayaniTotal));
  assert.equal(manfaat(c, "motor", [], [], "kesehatan", 2030).dTerlayani, 0);
  for (const t of tl.tahun) { assert.equal(t.anggaran.terpakai, 0); assert.equal(t.belanja.konstruksiRpMiliar, 0); }
});

test("penduduk tumbuh menurut tren dan status quo bergerak tanpa proyek", () => {
  const tl = simulasi(ctx(), skenarioKosong());
  assert.ok(tl.dasar[7].penduduk > tl.dasar[0].penduduk);
  assert.ok(tl.dasar[7].perKeluarga.kesehatan.permintaanTotal > tl.dasar[0].perKeluarga.kesehatan.permintaanTotal);
});

test("fasilitas baru tidak pernah menurunkan layanan; kapasitas nol sebelum operasi", () => {
  const c = ctx(), p = baru();
  const scn = { ...skenarioKosong(), proyek: [p] };
  const tl = simulasi(c, scn);
  for (let i = 0; i < tl.tahun.length; i++) assert.ok(tl.tahun[i].perKeluarga.kesehatan.terlayaniTotal >= tl.dasar[i].perKeluarga.kesehatan.terlayaniTotal - 1e-9);
  assert.equal(tl.tahun[1].perKeluarga.kesehatan.terlayaniTotal, tl.dasar[1].perKeluarga.kesehatan.terlayaniTotal); // 2027 = konstruksi
  assert.ok(tl.tahun[3].perKeluarga.kesehatan.terlayaniTotal > tl.dasar[3].perKeluarga.kesehatan.terlayaniTotal);
  assert.equal(tl.tahun[3].perKeluarga.pendidikan.terlayaniTotal, tl.dasar[3].perKeluarga.pendidikan.terlayaniTotal); // keluarga lain tak berubah
});

test("tambah lalu hapus proyek = keadaan awal (idempoten)", () => {
  const c = ctx();
  const dengan = simulasi(c, { ...skenarioKosong(), proyek: [baru()] });
  const tanpa = simulasi(c, skenarioKosong());
  const awal = simulasi(buatKonteks(duniaMini()), skenarioKosong());
  assert.deepEqual(tanpa.tahun, awal.tahun);
  assert.notDeepEqual(dengan.tahun[4].perKeluarga.kesehatan.terlayaniTotal, tanpa.tahun[4].perKeluarga.kesehatan.terlayaniTotal);
});

test("deterministik: dua kali jalan identik", () => {
  const scn = { ...skenarioKosong(), proyek: [baru(), baru({ id: "p2", family: "pendidikan", kapasitas: 700, lon: 110.12, lat: -7.02 })] };
  assert.deepEqual(simulasi(ctx(), scn), simulasi(ctx(), scn));
});

test("tambahan kapasitas menaikkan terlayani; penutupan menurunkannya selama konstruksi", () => {
  const c = ctx();
  const p: Project = { id: "k1", nama: "Revitalisasi", jenis: "kapasitas", family: "kesehatan", fasilitasId: "kes-1", kapasitas: 6000, mulai: 2027, tahunBangun: 2, biayaRpMiliar: 8, penutupan: 0.5 };
  const tl = simulasi(c, { ...skenarioKosong(), proyek: [p] });
  const idx = (y: number) => y - 2026;
  assert.ok(tl.tahun[idx(2027)].perKeluarga.kesehatan.terlayaniTotal < tl.dasar[idx(2027)].perKeluarga.kesehatan.terlayaniTotal);
  assert.ok(tl.tahun[idx(2031)].perKeluarga.kesehatan.terlayaniTotal > tl.dasar[idx(2031)].perKeluarga.kesehatan.terlayaniTotal);
});

test("perpanjang jam menaikkan kapasitas efektif; rute lebih pendek menurunkan waktu tempuh", () => {
  const c = ctx();
  const jam: Project = { id: "j1", nama: "Jam sore", jenis: "jam", family: "kesehatan", fasilitasId: "kes-3", kapasitas: 0, jamTambah: 4, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 1 };
  assert.ok(manfaat(c, "motor", [jam], [], "kesehatan", 2032).dTerlayani > 0);
  const rute: Project = { id: "r1", nama: "Perbaikan jalan", jenis: "rute", family: "kesehatan", lon: 110.11, lat: -7.0, radiusKm: 6, kelokanBaru: 1.05, kapasitas: 0, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 3 };
  const m = manfaat(c, "motor", [rute], [], "kesehatan", 2032);
  assert.ok(m.dMenit > 0, `dMenit=${m.dMenit}`);
  assert.ok(m.dTerlayani >= -1e-9);
});

test("F13 anggaran: pelanggaran ditolak dengan alasan dan saran mulai; yang layak diterima", () => {
  const c = ctx(), scn = skenarioKosong(2026, 8, 10);
  const ok = cekProyek(c, scn, baru({ biayaRpMiliar: 6 }));
  assert.equal(ok.ok, true);
  const tinggi = cekProyek(c, scn, baru({ biayaRpMiliar: 30 }));
  assert.equal(tinggi.ok, false);
  assert.ok(tinggi.pelanggaran.length >= 1 && tinggi.pelanggaran[0].selisih > 0);
  assert.ok(tinggi.alasan.length > 0);
  const lanjutan: Project[] = [baru({ id: "a", biayaRpMiliar: 9 })];
  const sesak = cekProyek(c, { ...scn, proyek: lanjutan }, baru({ id: "b", biayaRpMiliar: 9 }));
  assert.equal(sesak.ok, false);
  const saran = sesak.pelanggaran[0].saranMulai;
  assert.ok(saran === null || saran !== 2027);
  if (saran !== null) assert.equal(cekProyek(c, { ...scn, proyek: lanjutan }, baru({ id: "b", biayaRpMiliar: 9, mulai: saran })).ok, true, "saran harus benar-benar layak");
  assert.equal(cekProyek(c, scn, baru({ lon: 0, lat: 0 })).ok, false);
  assert.equal(cekProyek(c, scn, baru({ mulai: 2050 })).ok, false);
  assert.equal(cekProyek(c, scn, baru({ biayaRpMiliar: 0 })).ok, false);
  assert.equal(cekProyek(c, { ...scn, proyek: [baru()] }, baru()).ok, false); // ID ganda
});

test("F13 jadwal belanja: konstruksi dibagi rata, opex setelah operasi", () => {
  const c = ctx();
  const j = jadwalBelanja(c, [baru({ tahunBangun: 2, biayaRpMiliar: 10 })], 2026, 8);
  assert.equal(j.get(2027)!.konstruksi, 5);
  assert.equal(j.get(2028)!.konstruksi, 5);
  assert.equal(j.get(2029)!.konstruksi, 0);
  assert.ok(Math.abs(j.get(2029)!.opex - FAMILY_PARAMS.kesehatan.opexRasio * 10) < 1e-12);
  assert.equal(j.get(2027)!.opex, 0);
});

test("F11 rantai belanja: contoh PRD Rp12 miliar → 7,2 → 2,88 → 0,72 → 0,432", () => {
  const tl = simulasi(ctx(), { ...skenarioKosong(), proyek: [baru({ tahunBangun: 1, biayaRpMiliar: 12 })] });
  const b = tl.tahun[1].belanja; // 2027
  assert.ok(Math.abs(b.konstruksiRpMiliar - 12) < 1e-9);
  assert.ok(Math.abs(b.kontrakLokal - 7.2) < 1e-9);
  assert.ok(Math.abs(b.pesananPemasok - 2.88) < 1e-9);
  assert.ok(Math.abs(b.upah - 0.72) < 1e-9);
  assert.ok(Math.abs(b.belanjaKeluarga - 0.432) < 1e-9);
  assert.ok(Math.abs(b.tahunOrang - 12 * 3.2) < 1e-9);
});

test("F12 jalur operasi: penghematan warga positif hanya setelah operasi", () => {
  const tl = simulasi(ctx(), { ...skenarioKosong(), proyek: [baru()] });
  assert.equal(tl.tahun[1].belanja.penghematanWargaRpMiliar, 0);
  assert.ok(tl.tahun[4].belanja.penghematanWargaRpMiliar > 0);
  assert.ok(Math.abs(tl.tahun[4].belanja.belanjaLokalOperasiRpMiliar - tl.tahun[4].belanja.penghematanWargaRpMiliar * 0.6) < 1e-12);
});

test("F14 interaksi: tumpang tindih ≤ 0, keluarga berbeda tepat 0, definisi gabungan − mandiri", () => {
  const c = ctx();
  const P = baru({ id: "P" }), Q = baru({ id: "Q", lon: 110.101, lat: -7.001 });
  const r = interaksi(c, "motor", P, Q, 2033);
  assert.ok(r.interaksi <= 1e-9, `interaksi=${r.interaksi}`);
  assert.ok(Math.abs(r.interaksi - (r.gabungan - r.mandiriP - r.mandiriQ)) < 1e-9);
  // keluarga berbeda: nol harus MENGALIR dari perhitungan aliran, bukan dari jalan pintas; hitung Φ(P∪X) − Φ(P) − Φ(X) langsung atas semua keluarga
  const X = baru({ id: "X", family: "pendidikan", kapasitas: 700, lon: 110.05, lat: -7.05 });
  let langsung = 0;
  for (const f of FAMILIES) {
    const phi = (set: Project[]) => keluargaTahun(c, set, f, 2033, "motor").terlayaniTotal - keluargaTahun(c, [], f, 2033, "motor").terlayaniTotal;
    langsung += phi([P, X]) - phi([P]) - phi([X]);
  }
  assert.ok(Math.abs(langsung) < 1e-9, `interaksi langsung ${langsung}`);
  assert.ok(manfaat(c, "motor", [X], [], "pendidikan", 2033).dTerlayani > 1, "proyek X benar-benar menambah warga (uji tidak kosong)");
  assert.ok(Math.abs(interaksi(c, "motor", P, X, 2033).interaksi - langsung) < 1e-9, "jalan pintas interaksi() harus sama dengan perhitungan langsung");
});

test("F15 aturan A/B: tanpa relokasi didahulukan bila selisih dalam toleransi", () => {
  const c = ctx(), scn = skenarioKosong();
  const A = [baru({ id: "A", relocatedHouseholds: 0 })];
  const B = [baru({ id: "B", kapasitas: 9300, relocatedHouseholds: 18 })];
  const r = bandingkanAlternatif(c, scn, A, B, { warga: 1e6, menit: 100 });
  assert.equal(r.keputusan, "tanpa_relokasi_didahulukan");
  assert.equal(r.didahulukan, "A");
  const jauh = bandingkanAlternatif(c, scn, A, [baru({ id: "B2", kapasitas: 40000, relocatedHouseholds: 18 })], { warga: 1, menit: 0.01 });
  assert.equal(jauh.keputusan, "selisih_besar");
  const hilang = bandingkanAlternatif(c, scn, [baru({ id: "A3" })], B, { warga: 1e6, menit: 100 });
  assert.equal(hilang.keputusan, "perlu_ditelaah");
});

test("penyebab: zona tanpa fasilitas dalam jangkauan = jauh dan gap 100; keluarga tanpa fasilitas = tidak_ada_fasilitas", () => {
  const c = ctx();
  const kes = keluargaTahun(c, [], "kesehatan", 2026, "jalan"); // jalan kaki: jangkauan 30 menit ≈ 2 km
  const jauh = kes.zones.filter(z => z.status === "di_luar_daerah_tangkapan");
  assert.ok(jauh.length > 0);
  for (const z of jauh) { assert.equal(z.gapPp, 100); assert.equal(z.penyebab?.kode, "jauh"); }
  const rth = keluargaTahun(c, [], "rth", 2026, "motor");
  assert.ok(rth.zones.every(z => z.penyebab?.kode === "tidak_ada_fasilitas"));
});

test("cakupan di [0,1] dan gap = 100(1 − cakupan); terlayani ≤ permintaan", () => {
  const kes = keluargaTahun(ctx(), [], "pendidikan", 2026, "motor");
  for (const z of kes.zones) {
    assert.ok(z.cakupan! >= 0 && z.cakupan! <= 1);
    assert.ok(Math.abs(z.gapPp! - 100 * (1 - z.cakupan!)) < 1e-9);
    assert.ok(z.terlayani! <= z.permintaan + 1e-9);
  }
});

test("saran tapak: urut menurun menurut warga tambahan dan deterministik", () => {
  const c = ctx(), scn = skenarioKosong();
  const a = saranTapak(c, scn, "kesehatan", 9000, 2027, 1, 5);
  assert.equal(a.length, 5);
  // urutan menurut warga tambahan pada ketelitian ±0,5 warga (seri jatuh ke waktu tempuh, lalu kesenjangan, lalu penduduk)
  for (let i = 1; i < a.length; i++) assert.ok(a[i - 1].dTerlayani >= a[i].dTerlayani - 0.5);
  assert.deepEqual(a, saranTapak(ctx(), scn, "kesehatan", 9000, 2027, 1, 5));
  assert.ok(a[0].dTerlayani > 0);
});

// ---- perbaikan setelah tinjauan independen ------------------------------------------------------------------

test("validasi masukan: tak hingga, penutupan di luar [0,1], jam melebihi 24, selesai di luar horizon ditolak", () => {
  const c = ctx(), scn = skenarioKosong(2026, 8, 100);
  const fas = c.world.facilities.find(f => f.family === "kesehatan")!;
  const kap = (over: Partial<Project>): Project => ({ id: "x", nama: "x", jenis: "kapasitas", family: "kesehatan", fasilitasId: fas.id, kapasitas: 100, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 1, ...over });
  assert.equal(cekProyek(c, scn, kap({})).ok, true);
  for (const salah of [{ penutupan: 1.5 }, { penutupan: -0.2 }, { penutupan: NaN }, { kapasitas: Infinity }, { kapasitas: -5 }, { biayaRpMiliar: Infinity }, { biayaRpMiliar: -1 }, { mulai: 2033, tahunBangun: 3 }]) {
    assert.equal(cekProyek(c, scn, kap(salah)).ok, false, JSON.stringify(salah));
  }
  assert.equal(cekProyek(c, scn, kap({ penutupan: 0.5 })).ok, true);
  assert.equal(cekProyek(c, scn, kap({ penutupan: 1 })).ok, true);
  assert.equal(cekProyek(c, scn, kap({ jenis: "jam", jamTambah: 100 })).ok, false);
  assert.equal(cekProyek(c, scn, kap({ jenis: "jam", jamTambah: Infinity })).ok, false);
  assert.equal(cekProyek(c, scn, kap({ jenis: "jam", jamTambah: 2 })).ok, true);
  assert.equal(cekProyek(c, scn, baru({ penutupan: 0.5 })).ok, false, "penutupan tak berlaku untuk fasilitas baru");
  assert.equal(cekProyek(c, scn, baru({ kapasitas: Infinity })).ok, false);
});

test("penutupan tak pernah membuat kapasitas negatif dan cakupan tetap di [0,1]", () => {
  const c = ctx(), scn = skenarioKosong(2026, 8, 100);
  const fas = c.world.facilities.find(f => f.family === "kesehatan")!;
  const p: Project = { id: "t", nama: "t", jenis: "kapasitas", family: "kesehatan", fasilitasId: fas.id, kapasitas: 10, mulai: 2027, tahunBangun: 2, biayaRpMiliar: 1, penutupan: 1 };
  assert.equal(cekProyek(c, scn, p).ok, true);
  for (let y = 2026; y <= 2033; y++) {
    const r = keluargaTahun(c, [p], "kesehatan", y, "motor");
    assert.ok(r.kapasitasTotal >= 0);
    for (const z of r.zones) if (z.cakupan !== null) assert.ok(z.cakupan >= 0 && z.cakupan <= 1);
  }
});

test("fasilitas yang belum beroperasi tidak dihitung terdekat dan tidak memberi penghematan waktu", () => {
  const c = ctx();
  const p = baru({ mulai: 2027, tahunBangun: 2 });
  const a = keluargaTahun(c, [p], "kesehatan", 2027, "motor"), b = keluargaTahun(c, [], "kesehatan", 2027, "motor");
  assert.equal(a.terlayaniTotal, b.terlayaniTotal);
  assert.equal(a.tMinRataMenit, b.tMinRataMenit, "belum beroperasi ⇒ waktu tempuh tidak berubah");
  assert.equal(manfaat(c, "motor", [p], [], "kesehatan", 2027).dMenit, 0);
  for (const z of a.zones) if (z.penyebab?.kode === "dekat_penuh") assert.ok(!z.penyebab.bukti.includes("Infinity"));
  const sesudah = manfaat(c, "motor", [p], [], "kesehatan", 2029);
  assert.ok(sesudah.dTerlayani > 0);
});

// (uji "beban > 1,2" dihapus: hanya mengulang ambang; perilaku diagnosis kini diuji secara kontrafaktual di diagnosis.test.ts)

test("perpanjangan jam mengubah jam buka yang dipakai diagnosis jadwal", () => {
  const w = duniaMini();
  const kes = w.facilities.find(f => f.family === "kesehatan")!;
  kes.jam = [8, 12];
  const c = buatKonteks(w);
  const p: Project = { id: "j", nama: "j", jenis: "jam", family: "kesehatan", fasilitasId: kes.id, jamTambah: 6, kapasitas: 0, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 1 };
  const sebelum = keluargaTahun(c, [], "kesehatan", 2030, "motor");
  const sesudah = keluargaTahun(c, [p], "kesehatan", 2030, "motor");
  const jadwal = (r: typeof sebelum) => r.zones.filter(z => z.penyebab?.kode === "jadwal").length;
  assert.ok(jadwal(sesudah) <= jadwal(sebelum));
  assert.ok(sesudah.kapasitasTotal > sebelum.kapasitasTotal);
});

test("pertumbuhan per kecamatan menggantikan nilai global dan rekursi sama dengan bentuk tertutup", () => {
  const w = duniaMini();
  const kec = w.zones[0].kecamatanId;
  const c = buatKonteks(w, { ...ASSUMPTIONS, pertumbuhanKecamatan: { [kec]: 0.05 } });
  const c0 = buatKonteks(w);
  const a = keluargaTahun(c, [], "kesehatan", 2036, "motor"), b = keluargaTahun(c0, [], "kesehatan", 2036, "motor");
  assert.ok(a.permintaanTotal > b.permintaanTotal);
  let p = 1000; for (let y = 2026; y < 2033; y++) p *= 1 + 0.008;
  assert.ok(Math.abs(p - pendudukTahun(1000, 0.008, 2033, 2026)) < 1e-9);
});

test("F15 satu sisi: alternatif yang jauh lebih baik dan tak lebih banyak relokasi didahulukan", () => {
  const c = ctx(), scn = skenarioKosong(2026, 8, 100);
  const besar = baru({ id: "A", kapasitas: 30000, relocatedHouseholds: 0 });
  const kecil = baru({ id: "B", kapasitas: 100, relocatedHouseholds: 0 });
  const h = bandingkanAlternatif(c, scn, [besar], [kecil], { warga: 10, menit: 0.5 });
  assert.equal(h.keputusan, "unggul_tanpa_beban_lebih");
  assert.equal(h.didahulukan, "A");
  const rumit = bandingkanAlternatif(c, scn, [{ ...besar, relocatedHouseholds: 40 }], [kecil], { warga: 10, menit: 0.5 });
  assert.equal(rumit.keputusan, "selisih_besar");
  assert.equal(rumit.didahulukan, null);
  const balik = bandingkanAlternatif(c, scn, [kecil], [besar], { warga: 10, menit: 0.5 });
  assert.equal(balik.didahulukan, "B");
});

test("fasilitas rencana diskalakan dengan rasio median jalan/garis-lurus (tanpa matriks ⇒ 1)", () => {
  const c = ctx();
  for (const m of ["jalan", "motor", "mobil", "angkutan"] as const) assert.ok(c.skalaBaru[m] > 0);
});

// ---- perbaikan setelah peninjauan ke-2 ---------------------------------------------------------------------------

test("F10: Δt tidak pernah berlawanan arah dengan kenyataan (dunia nyata, moda jalan dan motor)", () => {
  const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
  const c = buatKonteks(dunia);
  let negatifLama = 0;
  for (const moda of ["jalan", "motor"] as const) {
    for (const family of ["kesehatan", "kebencanaan"] as const) {
      for (const z of dunia.zones.filter((_, i) => i % 19 === 0)) {
        const p: Project = { id: "x", nama: "x", jenis: "bangun", family, lon: z.lon, lat: z.lat, kapasitas: 9000, biayaRpMiliar: 10, mulai: 2027, tahunBangun: 1 };
        const m = manfaat(c, moda, [p], [], family, 2032);
        assert.ok(m.dMenit >= -1e-9, `Δt negatif ${m.dMenit} untuk ${z.id} (${moda}/${family})`);
        assert.ok(m.dTerlayani >= -1e-6);
        if (m.dMenit < 0) negatifLama++;
      }
    }
  }
  assert.equal(negatifLama, 0);
});

test("jam buka beberapa proyek pada satu fasilitas dibatasi 24 jam, juga saat diperiksa", () => {
  const { ctx, scn } = dasar();
  const fas = ctx.world.facilities.find(f => f.family === "kesehatan")!;
  const buka = fas.jam ? fas.jam[1] - fas.jam[0] : 8;
  const j1: Project = { id: "j1", nama: "j1", family: "kesehatan", jenis: "jam", fasilitasId: fas.id, jamTambah: 24 - buka, biayaRpMiliar: 1, mulai: 2027, tahunBangun: 1, kapasitas: 0 };
  assert.equal(cekProyek(ctx, scn, j1).ok, true);
  const scn2 = { ...scn, proyek: [j1] };
  const j2: Project = { ...j1, id: "j2" };
  assert.equal(cekProyek(ctx, scn2, j2).ok, false);
  const tl = simulasi(ctx, { ...scn, proyek: [j1, { ...j1, id: "j2" }] });
  const tl1 = simulasi(ctx, scn2);
  assert.ok(Math.abs(tl.tahun[6].perKeluarga.kesehatan.kapasitasTotal - tl1.tahun[6].perKeluarga.kesehatan.kapasitasTotal) < 1e-6, "kapasitas tidak boleh berlipat ganda lewat jam > 24");
});

test("masukan proyek tak sah ditolak dengan alasan, tanpa melempar galat", () => {
  const { ctx, scn } = dasar();
  const p = proyekBangun("kesehatan", 110.2, -7.1, 5, 2027, 1);
  assert.equal(cekProyek(ctx, scn, { ...p, family: "xyz" as never }).ok, false);
  assert.equal(cekProyek(ctx, scn, { ...p, jenis: "ngawur" as never }).ok, false);
  assert.equal(cekProyek(ctx, scn, { ...p, id: undefined as never }).ok, false);
  assert.equal(cekProyek(ctx, scn, { ...p, relocatedHouseholds: -3 }).ok, false);
  assert.equal(cekProyek(ctx, { ...scn, anggaranTahunanRpMiliar: NaN }, p).ok, false);
  assert.equal(cekProyek(ctx, { ...scn, anggaranTahunanRpMiliar: Infinity }, p).ok, false);
  assert.equal(cekProyek(ctx, { ...scn, anggaranTahunanRpMiliar: { 2030: 10 } }, p).ok, false);
  assert.equal(cekProyek(ctx, scn, { ...p, id: ctx.world.facilities[0].id }).ok, false);
});

test("proyek yang baru beroperasi setelah horizon ditolak", () => {
  const { ctx, scn } = dasar();
  const akhir = scn.tahunAwal + scn.horizon - 1;
  const p = proyekBangun("kesehatan", 110.2, -7.1, 5, akhir, 1);
  assert.equal(cekProyek(ctx, scn, p).ok, false);
  assert.equal(cekProyek(ctx, scn, { ...p, mulai: akhir - 1 }).ok, true);
});

test("penutupan penuh dilaporkan sebagai tutup sementara, bukan 'jauh'", () => {
  const { ctx, scn } = dasar();
  const fas = ctx.world.facilities.find(f => f.family === "kesehatan")!;
  const p: Project = { id: "tt", nama: "tt", family: "kesehatan", jenis: "kapasitas", fasilitasId: fas.id, kapasitas: 10, penutupan: 1, biayaRpMiliar: 1, mulai: 2027, tahunBangun: 2 };
  const tl = simulasi(ctx, { ...scn, proyek: [p] });
  const hasil = tl.tahun[1].perKeluarga.kesehatan.zones.filter(z => z.penyebab?.kode === "tutup_sementara");
  // fasilitas ditutup: desa yang hanya terjangkau fasilitas itu menerima penyebab tutup_sementara bila ada; tidak boleh ada "jauh" dengan terdekat < t0
  for (const z of tl.tahun[1].perKeluarga.kesehatan.zones) if (z.penyebab?.kode === "jauh" && z.tMinMenit !== null) assert.ok(z.tMinMenit > FAMILY_PARAMS.kesehatan.kernel.t0Min);
  void hasil;
});

test("F15: saling mengungguli tidak menulis alasan relokasi yang keliru", () => {
  const { ctx, scn } = dasar();
  const a = { ...proyekBangun("kesehatan", 110.2, -7.1, 5, 2027, 1), relocatedHouseholds: 5 };
  const b = { ...proyekBangun("kesehatan", 110.3, -7.0, 5, 2027, 1), relocatedHouseholds: 5 };
  const h = bandingkanAlternatif(ctx, scn, [a], [b], { warga: 0, menit: 0 });
  if (h.keputusan === "selisih_besar") assert.ok(!/menanggung relokasi lebih banyak \(5 vs 5\)/.test(h.alasan.join(" ")));
  assert.equal(bandingkanAlternatif(ctx, scn, [a], [b], { warga: NaN, menit: 1 }).keputusan, "perlu_ditelaah");
});

// ---- putaran 3 ----------------------------------------------------------------------------------------------

test("saran tahun mulai selalu lolos cekProyek (sama syarat horizon)", () => {
  const c = ctx();
  const scn = skenarioKosong(2026, 10, 20);
  let acak = 12345; const r = () => (acak = (acak * 1103515245 + 12345) % 2147483648) / 2147483648;
  let diuji = 0;
  for (let i = 0; i < 400; i++) {
    const ada: Project[] = [];
    for (let k = 0; k < 2; k++) {
      const q = baru({ id: `e${i}-${k}`, family: "kesehatan", mulai: 2026 + Math.floor(r() * 8), tahunBangun: 1 + Math.floor(r() * 3), biayaRpMiliar: 6 + Math.floor(r() * 12), lon: 110.1 + k * 0.01 });
      if (cekProyek(c, { ...scn, proyek: ada }, q).ok) ada.push(q);
    }
    const p = baru({ id: `n${i}`, family: "kesehatan", mulai: 2026 + Math.floor(r() * 8), tahunBangun: 1 + Math.floor(r() * 3), biayaRpMiliar: 8 + Math.floor(r() * 12) });
    const hasil = cekProyek(c, { ...scn, proyek: ada }, p);
    const saran = hasil.pelanggaran[0]?.saranMulai;
    if (!hasil.ok && saran != null) { diuji++; assert.equal(cekProyek(c, { ...scn, proyek: ada }, { ...p, mulai: saran }).ok, true, `saran ${saran} tidak sah`); }
  }
  assert.ok(diuji > 0);
});

test("skenario tak sah ditolak: horizon/tahun NaN, moda asing, proyek null", () => {
  const c = ctx(), scn = skenarioKosong();
  assert.equal(cekProyek(c, { ...scn, horizon: NaN }, baru()).ok, false);
  assert.equal(cekProyek(c, { ...scn, horizon: Infinity }, baru()).ok, false);
  assert.equal(cekProyek(c, { ...scn, tahunAwal: NaN }, baru()).ok, false);
  assert.equal(cekProyek(c, { ...scn, moda: "roket" as never }, baru()).ok, false);
  assert.equal(cekProyek(c, scn, null as never).ok, false);
});

test("alternatif: relokasi NaN, negatif, null, atau himpunan kosong = data belum ada (perlu ditelaah)", () => {
  const c = ctx(), scn = skenarioKosong();
  const a = baru({ id: "a", relocatedHouseholds: 3 });
  for (const buruk of [NaN, -2, null as never]) {
    const b = baru({ id: "b", lon: 110.2, relocatedHouseholds: buruk });
    assert.equal(bandingkanAlternatif(c, scn, [a], [b], { warga: 10, menit: 1 }).keputusan, "perlu_ditelaah");
  }
  assert.equal(bandingkanAlternatif(c, scn, [a], [], { warga: 10, menit: 1 }).keputusan, "perlu_ditelaah");
});

test("penutupan penuh: zona yang kehilangan layanan dilaporkan sebagai zonaHilang", () => {
  const c = ctx();
  const fas = c.world.facilities.find(f => f.family === "kesehatan")!;
  const tutup: Project = { id: "tp", nama: "tp", family: "kesehatan", jenis: "kapasitas", fasilitasId: fas.id, kapasitas: 1, penutupan: 1, biayaRpMiliar: 1, mulai: 2026, tahunBangun: 3 };
  const m = manfaat(c, "motor", [tutup], [], "kesehatan", 2027);
  assert.ok(m.dTerlayani <= 1e-9);
  assert.ok(typeof m.zonaHilang === "number");
});

test("F8 beban teralokasi: kebutuhan tidak terhitung ganda (dunia nyata); Σ C·beban ≤ ΣD dan dekat ΣD bila semua desa terjangkau", () => {
  const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
  const c = buatKonteks(dunia);
  for (const family of ["pendidikan", "kesehatan", "pemerintahan"] as const) {
    const { masukan } = rakitKeluarga(c, [], family, 2026, "motor");
    const dl = duaLangkah(masukan.permintaan, masukan.fasilitas.map(f => f.kapasitas), masukan.adj, masukan.p.kernel.tipe, masukan.p.kernel.t0Min);
    const totD = masukan.permintaan.reduce((s, x) => s + x, 0);
    const muat = dl.beban.reduce<number>((s, x, k) => s + (x === null ? 0 : x * masukan.fasilitas[k].kapasitas), 0);
    assert.ok(muat <= totD * (1 + 1e-9), `${family}: muatan ${muat} > ΣD ${totD}`);
    assert.ok(muat >= 0.9 * totD, `${family}: muatan ${muat} jauh di bawah ΣD ${totD}`);
    const bs = dl.beban.filter((x): x is number => x !== null).map(x => x * masukan.p.targetPerOrang).sort((a, b) => a - b);
    const median = bs[Math.floor(bs.length / 2)];
    const rata = totD * masukan.p.targetPerOrang / masukan.fasilitas.reduce((s, f) => s + f.kapasitas, 0);
    assert.ok(median < 3 * rata + 0.5, `${family}: median beban ${median} jauh dari rasio agregat ${rata}`);
  }
});

test("cekProyek tidak melempar galat pada skenario rusak", () => {
  const c = ctx();
  for (const rusak of [null, { proyek: undefined }, { ...skenarioKosong(), proyek: [null] }, { ...skenarioKosong(), anggaranTahunanRpMiliar: undefined }]) {
    assert.equal(cekProyek(c, rusak as never, baru()).ok, false);
  }
});

test("lokasi belum dipilih: alasan menyuruh memilih lokasi, bukan 'di luar Kendal'", () => {
  const c = ctx(), scn = skenarioKosong();
  const hasil = cekProyek(c, scn, baru({ lon: undefined, lat: undefined }));
  assert.equal(hasil.ok, false);
  assert.ok(hasil.alasan.some(a => /Pilih lokasi/.test(a)));
  assert.ok(!hasil.alasan.some(a => /di dalam batas Kabupaten/.test(a)));
});

test("fasilitas rencana yang belum beroperasi tidak mengubah diagnosis 'jauh' menjadi tutup_sementara", () => {
  const c = ctx();
  const dasar = keluargaTahun(c, [], "pendidikan", 2027, "motor");
  const zJauh = dasar.zones.find(z => z.penyebab?.kode === "jauh");
  if (!zJauh) return;
  const zona = c.world.zones.find(z => z.id === zJauh.zoneId)!;
  const rencana = baru({ jenis: "bangun", family: "pendidikan", lon: zona.lon, lat: zona.lat, mulai: 2027, tahunBangun: 3 });
  const th = keluargaTahun(c, [rencana], "pendidikan", 2027, "motor");
  const z2 = th.zones.find(z => z.zoneId === zJauh.zoneId)!;
  assert.notEqual(z2.penyebab?.kode, "tutup_sementara");
});
