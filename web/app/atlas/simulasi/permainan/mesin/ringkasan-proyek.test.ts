// Uji ringkasanProyek (F23): satu jalur untuk proyek akses, layanan area, ruas jaringan, dan simpul; angka harus identik dengan mesin akses dan dampak turunan tetap tersedia.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buatKonteks, keluargaTahun, simulasi } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import { FAMILIES, type Project, type World, type Zone } from "./jenis.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { ringkasanProyek } from "./ringkasan-proyek.ts";

const padat = (): World => { const w = duniaMini(); return { ...w, zones: w.zones.map((z: Zone) => ({ ...z, penduduk: z.penduduk * 40 })) }; };
const longgar = (): World => { const w = duniaMini(); return { ...w, facilities: w.facilities.map(f => ({ ...f, kapasitas: f.kapasitas * 100 })) }; };
const AWAL = { tempat_tidur: 80_000, tenaga_medis: 20_000, igd_tindakan: 85_000, penunjang: 110_000, farmasi: 150_000, akses: 200_000 };
const rs = (w: World, aksiId: string, besaran: number, id: string): Project => {
  const p = buatProyekLogistik({ templatId: "rumah_sakit", aksiId, mulai: 2027, besaran, lon: w.zones[0].lon, lat: w.zones[0].lat, id });
  return { ...p, umum: { ...p.umum!, kapasitasAwalSetempat: AWAL } };
};
const skn = (proyek: Project[]) => ({ ...skenarioKosong(2026, 12, 400), proyek });

test("ringkasanProyek RS: dokter titik sempit ⇒ tempat tidur ΔΦ=0, rasio 0, kalimat 'cukup tetapi ... titik sempit'; tambah dokter ⇒ ΔΦ>0, faktor naik; dampak turunan tetap ada", () => {
  const w = padat(), ctx = buatKonteks(w);
  const bed = rs(w, "tambah_tempat_tidur", 50, "rs-bed"), dok = rs(w, "tambah_tenaga_medis", 3, "rs-dok");
  const rb = ringkasanProyek(ctx, skn([bed]), "rs-bed")!, rd = ringkasanProyek(ctx, skn([dok]), "rs-dok")!;
  assert.equal(rb.jenis, "layanan"); assert.deepEqual(rb.keluarga, ["kesehatan"]);
  assert.ok(Math.abs(rb.ringkasanKeputusan.akses!.dTerlayani) < 1e-6);
  assert.equal(rb.ringkasanKeputusan.akses!.biayaPerWargaTerlayaniRpJuta, null, "ΔΦ = 0 ⇒ biaya per warga tak bermakna");
  assert.ok(rb.ringkasanKeputusan.akses!.rasioManfaatBiaya.p90 < 1e-6);
  assert.equal(rb.titikSempit!.tahapId, "tenaga_medis"); assert.equal(rb.titikSempit!.sasaranAdalahTitikSempit, false);
  assert.match(rb.titikSempit!.kalimat, /cukup, tetapi .* jadi titik sempit/);
  assert.ok(rb.titikSempit!.kapasitasEfektifFaktor < rb.titikSempit!.kapasitasEfektifFaktorTanpa);
  assert.ok(rb.perubahanPerDesa.every(z => Math.abs(z.delta) < 1e-6));
  const a = rd.ringkasanKeputusan.akses!;
  assert.ok(a.dTerlayani > 100 && a.dTerlayaniTertimbang > 0 && a.utilisasiBersih! > 0 && a.utilisasiBersih! <= 1 + 1e-9);
  assert.ok(rd.titikSempit!.kapasitasEfektifFaktor > rd.titikSempit!.kapasitasEfektifFaktorTanpa);
  assert.ok(a.rentangDeltaPhi.p10 <= a.rentangDeltaPhi.p50 && a.rentangDeltaPhi.p50 <= a.rentangDeltaPhi.p90 && a.rentangDeltaPhi.p90 > a.rentangDeltaPhi.p10, "rentang ΔΦ berasal dari ketidakpastian koefisien kapasitas");
  assert.ok(a.rasioManfaatBiaya.p10 <= a.rasioManfaatBiaya.p50 && a.rasioManfaatBiaya.p50 <= a.rasioManfaatBiaya.p90 && a.rasioManfaatBiaya.p50 > 0);
  assert.ok(a.biayaPerWargaTerlayaniRpJuta! > 0 && Math.abs(a.biayaPerWargaTerlayaniRpJuta! - (dok.biayaRpMiliar * 1000) / a.dTerlayani) < 1e-9, "biaya per warga = A1");
  assert.ok(a.asumsi.every(x => x.status === "asumsi" || x.status === "diestimasi" || x.status === "teramati") && a.asumsi.some(x => x.status === "asumsi"));
  assert.ok(rd.dampakDenganTanpa.turunan && rd.dampakDenganTanpa.akses, "dampak turunan hasilLogistik tetap tersedia");
  assert.ok(rd.ringkasanKeputusan.alasan.length > 0 && rd.penjelasan.length >= 2);
  // perubahan per desa = selisih mesin akses (jumlah = ΔΦ), dan desa jauh tak berubah
  assert.ok(Math.abs(rd.perubahanPerDesa.reduce((s, z) => s + z.delta, 0) - a.dTerlayani) < 1e-6);
  assert.equal(rd.satuanDelta, "warga_terlayani");
  assert.ok(rd.perubahanPerDesa.some(z => z.delta > 1) && rd.perubahanPerDesa.every(z => z.delta >= -1e-6));
});

test("ringkasanProyek deterministik, id tak dikenal ⇒ null, proyek lain di skenario tetap terpasang (selisih marginal)", () => {
  const w = padat(), ctx = buatKonteks(w);
  const dok = rs(w, "tambah_tenaga_medis", 3, "rs-dok"), bed = rs(w, "tambah_tempat_tidur", 40, "rs-bed2");
  assert.equal(ringkasanProyek(ctx, skn([dok]), "tidak-ada"), null);
  const a = ringkasanProyek(ctx, skn([dok]), "rs-dok"), b = ringkasanProyek(buatKonteks(w), skn([dok]), "rs-dok");
  assert.deepEqual(a, b);
  // dokter dan tempat tidur satu sistem: marginal dokter bila tempat tidur sudah ada ≥ marginal dokter sendirian (sistem satu rantai)
  const sendiri = ringkasanProyek(ctx, skn([dok]), "rs-dok")!.ringkasanKeputusan.akses!.dTerlayani;
  const bersama = ringkasanProyek(ctx, skn([dok, bed]), "rs-dok")!.ringkasanKeputusan.akses!.dTerlayani;
  assert.ok(Math.abs(sendiri - bersama) > 1e-6 || sendiri > 0, "marginal dihitung terhadap skenario tanpa proyek ini");
});

test("ringkasanProyek ruas jaringan: struktur sama, ΔΦ = Σ perubahan desa, waktu tempuh dihemat, dampak turunan ada", () => {
  const w = longgar(), ctx = buatKonteks(w);
  const jl = buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: "peningkatan_jalan", mulai: 2027, besaran: 30, lon: w.zones[0].lon, lat: w.zones[0].lat + 0.015, lon2: w.zones[5].lon, lat2: w.zones[5].lat + 0.015, id: "jl", tahunBangun: 1 });
  const r = ringkasanProyek(ctx, skn([jl]), "jl")!;
  assert.equal(r.jenis, "ruas"); assert.equal(r.keluarga.length, FAMILIES.length);
  const a = r.ringkasanKeputusan.akses!;
  assert.ok(a.dTerlayani > 10 && a.dMenit > 0, `ΔΦ ${a.dTerlayani}, Δmenit ${a.dMenit}`);
  assert.equal(a.utilisasiBersih, null, "ruas tak menambah kapasitas fasilitas");
  assert.ok(Math.abs(r.perubahanPerDesa.reduce((s, z) => s + z.delta, 0) - a.dTerlayani) < 1e-6);
  assert.ok(r.perubahanPerDesa.slice(18).every(z => z.delta === 0), "desa baris 3–5 di luar radius koridor");
  assert.ok(r.dampakDenganTanpa.turunan);
});

test("ringkasanProyek simpul (pelabuhan) tak mengubah Φ: akses null, delta = bobot zona pengaruh (0–1), turunan ada; proyek akses murni (bangun) tanpa turunan", () => {
  const w = padat(), ctx = buatKonteks(w);
  const pel = buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pengerukan_alur", mulai: 2027, id: "pel" });
  const r = ringkasanProyek(ctx, skn([pel]), "pel")!;
  assert.equal(r.jenis, "simpul"); assert.equal(r.ringkasanKeputusan.akses, null); assert.equal(r.dampakDenganTanpa.akses, null);
  assert.equal(r.satuanDelta, "bobot_pengaruh"); assert.ok(r.dampakDenganTanpa.turunan);
  assert.ok(r.perubahanPerDesa.every(z => z.delta >= 0 && z.delta <= 1) && r.perubahanPerDesa.length === w.zones.length);
  assert.ok(r.ringkasanKeputusan.rekomendasi.length > 0);
  const bangun: Project = { id: "b1", nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan", lon: w.zones[20].lon, lat: w.zones[20].lat, kapasitas: 12000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 30 };
  const rb = ringkasanProyek(ctx, skn([bangun]), "b1")!;
  assert.equal(rb.jenis, "akses"); assert.equal(rb.dampakDenganTanpa.turunan, null);
  const a = rb.ringkasanKeputusan.akses!;
  const mesin = simulasi(ctx, skn([bangun]));
  const dPhi = mesin.tahun[rb.tahunEvaluasi - 2026].perKeluarga.kesehatan.terlayaniTotal - mesin.dasar[rb.tahunEvaluasi - 2026].perKeluarga.kesehatan.terlayaniTotal;
  assert.ok(Math.abs(a.dTerlayani - dPhi) < 1e-6, "ΔΦ sama dengan Timeline mesin akses");
  assert.ok(Math.abs(a.biayaPerWargaTerlayaniRpJuta! - 30 * 1000 / dPhi) < 1e-9);
  assert.ok(a.utilisasiBersih! > 0 && a.utilisasiBersih! <= 1 + 1e-9);
  assert.ok(["layak", "layak_bersyarat", "belum_layak", "data_kurang"].includes(rb.ringkasanKeputusan.rekomendasi));
  assert.ok(a.sampel > 0 && a.benih > 0);
});

test("jumlah desa terdampak: nDesaBerubah dari mesin akses (bukan seluruh desa dunia), nDesaDalamZona = desa berdelta > 0, simpul tanpa nDesaBerubah", () => {
  const w = longgar(), ctx = buatKonteks(w);
  const jl = buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: "peningkatan_jalan", mulai: 2027, besaran: 30, lon: w.zones[0].lon, lat: w.zones[0].lat + 0.015, lon2: w.zones[5].lon, lat2: w.zones[5].lat + 0.015, id: "jl", tahunBangun: 1 });
  const r = ringkasanProyek(ctx, skn([jl]), "jl")!;
  assert.equal(r.perubahanPerDesa.length, w.zones.length, "perubahanPerDesa tetap memuat semua desa dunia");
  assert.equal(r.nDesaDalamZona, r.perubahanPerDesa.filter(z => z.delta > 0).length);
  assert.ok(r.nDesaBerubah !== null && r.indeksDesaBerubah !== null && r.nDesaBerubah === r.indeksDesaBerubah.length, "hitungan = panjang indeks");
  assert.ok(r.nDesaBerubah! > 0 && r.nDesaBerubah! < r.perubahanPerDesa.length, `desa berubah ${r.nDesaBerubah} dari ${r.perubahanPerDesa.length}: bukan semua desa dunia`);
  assert.deepEqual(r.indeksDesaBerubah, [...new Set(r.indeksDesaBerubah)].sort((a, b) => a - b), "indeks unik dan terurut");
  assert.ok(r.indeksDesaBerubah!.every(i => i >= 0 && i < w.zones.length));
  // desa yang warga terlayaninya bertambah ≥ ambang mesin akses (0,5 warga) pasti ikut dihitung berubah
  r.perubahanPerDesa.forEach((z, i) => { if (z.delta >= 0.5) assert.ok(r.indeksDesaBerubah!.includes(i), `desa ${z.zoneId} bertambah ${z.delta} warga tetapi tak dihitung berubah`); });
  assert.equal(r.nDesaBerubah, r.dampakDenganTanpa.akses!.nDesaBerubah, "angka sama dengan ManfaatGabungan mesin akses");
  // layanan: kalimat tempat dari mesin akses (radius tapak), bukan lagi klaim "≤ 5 km"
  const rw = padat(), cw = buatKonteks(rw), dok = rs(rw, "tambah_tenaga_medis", 3, "rs-dok");
  const rd = ringkasanProyek(cw, skn([dok]), "rs-dok")!;
  const baris = rd.penjelasan.find(l => l.includes("ditambahkan ke mesin akses"))!;
  assert.match(baris, /sebagai (perluasan fasilitas \S+ \(.* km dari titik proyek, satu tapak dalam radius 0,5 km\)|fasilitas baru di titik proyek \()/);
  assert.ok(!baris.includes("≤ 5 km"), "radius 5 km bukan lagi dasar penempatan");
  assert.ok(rd.nDesaBerubah! >= 1 && rd.nDesaBerubah! < rw.zones.length);
  // simpul: tak mengubah Φ ⇒ tak ada hitungan desa berubah; zona pengaruh dilaporkan terpisah
  const pel = buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pengerukan_alur", mulai: 2027, id: "pel" });
  const rp = ringkasanProyek(cw, skn([pel]), "pel")!;
  assert.equal(rp.nDesaBerubah, null); assert.equal(rp.indeksDesaBerubah, null);
  assert.equal(rp.nDesaDalamZona, rp.perubahanPerDesa.filter(z => z.delta > 0).length);
  assert.ok(rp.nDesaDalamZona <= rw.zones.length);
});

test("ΔΦ tertimbang = Σ Δterlayani × (1 − cakupan awal desa), dihitung mandiri dari keadaan zona; rasio UTAMA berbasis ΔΦ mentah (pengait mutan A1: bobot dari keadaan 'dengan')", () => {
  const w0 = duniaMini(), w: World = { ...w0, facilities: w0.facilities.map(f => (f.family === "kesehatan" ? { ...f, kapasitas: f.kapasitas * 5 } : f)) }; // cakupan awal sedang ⇒ bobot (1 − cakupan) jauh dari 1
  const ctx = buatKonteks(w);
  const p: Project = { id: "b1", nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan", lon: w.zones[20].lon, lat: w.zones[20].lat, kapasitas: 12000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 30 };
  const r = ringkasanProyek(ctx, skn([p]), "b1", { sampel: 40 })!, a = r.ringkasanKeputusan.akses!;
  const dengan = keluargaTahun(ctx, [p], "kesehatan", r.tahunEvaluasi, "motor"), tanpa = keluargaTahun(ctx, [], "kesehatan", r.tahunEvaluasi, "motor");
  let tertimbang = 0, salah = 0;
  dengan.zones.forEach((za, i) => {
    const zb = tanpa.zones[i];
    if (za.terlayani === null || zb.terlayani === null) return;
    if (zb.cakupan !== null) tertimbang += (za.terlayani - zb.terlayani) * (1 - zb.cakupan);
    if (za.cakupan !== null) salah += (za.terlayani - zb.terlayani) * (1 - za.cakupan); // bobot dari keadaan DENGAN proyek = mutan A1
  });
  assert.ok(Math.abs(salah - tertimbang) > 5, `uji bermakna: bobot keadaan 'dengan' memberi ${salah}, bobot yang benar ${tertimbang}`);
  assert.ok(Math.abs(a.dTerlayani - (dengan.terlayaniTotal - tanpa.terlayaniTotal)) < 1e-6, "ΔΦ mentah = selisih terlayani total");
  assert.ok(Math.abs(a.dTerlayaniTertimbang - tertimbang) < 1e-6, `ΔΦ tertimbang ${a.dTerlayaniTertimbang} vs hitungan mandiri ${tertimbang}`);
  assert.ok(a.dTerlayaniTertimbang < a.dTerlayani && a.dTerlayaniTertimbang > 0.3 * a.dTerlayani, "bobot kesenjangan mengecilkan, tidak menghapus");
  // rasio utama memakai ΔΦ MENTAH; versi berbobot kesenjangan dilaporkan terpisah dan lebih kecil
  assert.ok(a.rasioManfaatBiaya.p50 > a.rasioTertimbangKesetaraan.p50, "utama (ΔΦ mentah) lebih besar dari versi berbobot");
  for (const k of ["p10", "p50", "p90"] as const) assert.ok(Math.abs(a.rasioTertimbangKesetaraan[k] - a.rasioManfaatBiaya[k] * (a.dTerlayaniTertimbang / a.dTerlayani)) < 1e-9 * Math.max(1, a.rasioManfaatBiaya[k]), `${k}: berbobot = utama × (ΔΦ tertimbang ÷ ΔΦ mentah)`);
});
