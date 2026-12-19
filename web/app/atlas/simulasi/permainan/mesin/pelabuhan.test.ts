// Uji kausal templat pelabuhan pada mesin umum: titik sempit, monotonisitas, konservasi, determinisme, dan angka bersumber FS pelabuhan.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { MasukanSistem, ProyekUmum } from "./dampak-tipe.ts";
import { TEMPLAT_PELABUHAN as T } from "./templat-proyek.ts";
import { ambilSkenario, biayaBawaan, cekProyekUmum, simulasiSistem } from "./proyek-umum.ts";
import { hitungEkonomi } from "./dampak-turunan.ts";

const M: MasukanSistem = { tahunAwal: 2026, horizon: 30, skenario: "dasar" };
const lokasi = T.lokasiBawaan!;
const proyek = (aksiId: string, besaran: number, over: Partial<ProyekUmum> = {}): ProyekUmum => ({
  id: `p-${aksiId}`, nama: aksiId, templatId: "pelabuhan", aksiId, besaran, biayaMiliar: biayaBawaan(T, aksiId, besaran).miliar, statusBiaya: "diestimasi",
  tahunMulai: 2027, durasiTahun: 2, lon: lokasi.lon, lat: lokasi.lat, ...over,
});
const akhir = (p: ProyekUmum[], m: MasukanSistem = M, a = ambilSkenario(m.skenario)) => { const s = simulasiSistem(T, p, m, a); return s[s.length - 1]; };

test("Pelabuhan: lokasi bawaan dan parameter bersumber FS tercatat dengan rujukan berkas", () => {
  assert.ok(Math.abs(lokasi.lat - -6.9182483) < 1e-9 && Math.abs(lokasi.lon - 110.2874144) < 1e-9);
  const dermaga = T.aksi.find(a => a.id === "perluasan_dermaga")!;
  assert.equal(dermaga.biayaPerSatuan.status, "diestimasi");
  assert.match(dermaga.biayaPerSatuan.sumber, /fs-pelabuhan-kendal/);
  assert.ok(dermaga.biayaPerSatuan.rentang.dasar > 4.5 && dermaga.biayaPerSatuan.rentang.dasar < 5.5, "≈ Rp2.600 miliar / 500 m");
  const diskonto = T.biaya.alternatifPerSatuanRpRibu;
  assert.match(diskonto.sumber, /biaya_umum_pengguna/);
  assert.ok(T.biaya.utilisasiFisikPadaKapasitas.rentang.dasar === 0.65, "BOR 0,65 dari teknis.yaml");
  for (const h of T.tahap) assert.equal(h.kapasitasAwal.status, "asumsi", `${h.id}: kapasitas awal tidak ada di FS ⇒ asumsi`);
});

test("Pelabuhan: tanpa proyek, titik sempit awal = alur (pelabuhan hanya muat kapal kecil) dan kapasitas sistem = min tahap", () => {
  const s = simulasiSistem(T, [], M);
  for (const k of s) {
    assert.equal(k.kapasitasSistem, Math.min(...Object.values(k.kapasitasTahap)));
    assert.equal(k.titikSempit, "alur");
    assert.ok(k.tertangani <= Math.min(k.permintaan, k.kapasitasSistem) + 1e-9);
    assert.ok(k.utilisasi >= 0 && k.utilisasi <= 1);
  }
});

test("Pelabuhan kausal: pengerukan menaikkan kapasitas hanya sampai titik sempit berikutnya; proyek di tahap non-sempit ≈ 0", () => {
  const dasar = akhir([]);
  // pengerukan 4,25 m (−7 LWS): alur naik jauh, tetapi lapangan (250.000) menjadi titik sempit baru
  const kruk = akhir([proyek("pengerukan_alur", 4.25)]);
  assert.equal(kruk.titikSempit, "lapangan");
  assert.equal(kruk.kapasitasSistem, 250_000, "naik tepat sampai titik sempit berikutnya");
  assert.ok(kruk.kapasitasSistem > dasar.kapasitasSistem * 2);
  // perluasan dermaga saja, saat alur masih sempit: kapasitas sistem tidak berubah
  const derm = akhir([proyek("perluasan_dermaga", 300)]);
  assert.equal(derm.kapasitasSistem, dasar.kapasitasSistem, "dermaga bukan titik sempit ⇒ dampak 0");
  assert.match(derm.penjelasan, /bukan titik sempit/);
  assert.match(derm.penjelasan, /Alur dan kolam/, "penjelasan menyebut titik sempit");
  // setelah alur dikeruk, tambah dermaga masih nol (lapangan sempit); lapangan dilebarkan ⇒ naik sampai tahap sempit berikutnya
  const keruk_derm = akhir([proyek("pengerukan_alur", 4.25), proyek("perluasan_dermaga", 300)]);
  assert.equal(keruk_derm.kapasitasSistem, kruk.kapasitasSistem);
  const lap = akhir([proyek("pengerukan_alur", 4.25), proyek("pelebaran_terminal", 14)]);
  assert.ok(lap.kapasitasSistem > kruk.kapasitasSistem, "melebarkan titik sempit baru menambah hasil");
  assert.equal(lap.kapasitasSistem, Math.min(...Object.values(lap.kapasitasTahap)));
});

test("Pelabuhan: kapasitas sistem monoton terhadap besaran (properti) dan efek ramp", () => {
  for (const [aksiId, besaran] of [["pengerukan_alur", [0.5, 1, 2, 4, 8]], ["perluasan_dermaga", [50, 100, 300, 800]], ["pelebaran_terminal", [2, 5, 14, 40]], ["peralatan_bongkar_muat", [1, 2, 4]], ["akses_darat", [1, 2, 3]]] as const) {
    let prev = -1;
    for (const b of besaran) {
      const sendiri = akhir([proyek(aksiId, b)]);
      assert.ok(sendiri.kapasitasSistem >= prev - 1e-6, `${aksiId} ${b}: ${sendiri.kapasitasSistem} < ${prev}`);
      assert.ok(sendiri.kapasitasTahap[T.aksi.find(a => a.id === aksiId)!.tahapSasaran] >= prev - 1e-6);
      prev = sendiri.kapasitasSistem;
    }
  }
  // kapasitas tahap sasaran naik monoton pada besaran, meski tahap lain menahan
  const tahun = (p: ProyekUmum[]) => simulasiSistem(T, p, M);
  const s = tahun([proyek("pengerukan_alur", 4.25)]);
  assert.equal(s[0].kapasitasTahap.alur, tahun([])[0].kapasitasTahap.alur, "belum beroperasi pada awal");
  assert.ok(s[3].kapasitasTahap.alur > s[1].kapasitasTahap.alur, "rampa naik bertahap");
  assert.ok(s[10].kapasitasTahap.alur >= s[5].kapasitasTahap.alur);
});

test("Pelabuhan: konservasi tertangani ≤ min(permintaan, kapasitas), tertahan = selisih, determinisme", () => {
  const p = [proyek("pengerukan_alur", 4.25), proyek("pelebaran_terminal", 14), proyek("perluasan_dermaga", 200)];
  const a = simulasiSistem(T, p, M), b = simulasiSistem(T, p, M);
  assert.deepEqual(a, b);
  for (const k of a) {
    assert.ok(k.tertangani <= k.permintaan + 1e-9 && k.tertangani <= k.kapasitasSistem + 1e-9);
    assert.ok(Math.abs(k.tertangani + k.tertahan - k.permintaan) < 1e-6);
    assert.ok(k.antreanHari >= 0 && Number.isFinite(k.antreanHari));
  }
});

test("Pelabuhan: antrean naik konveks terhadap utilisasi (selisih kedua > 0) dan utilisasi 1 saat permintaan ≥ kapasitas", () => {
  const w = (d: number) => simulasiSistem(T, [], { ...M, horizon: 1 }, (k, nb) => (k === "permintaan:awal" ? d : nb.rentang.dasar))[0];
  const nilai = [20_000, 40_000, 60_000, 80_000, 100_000].map(w);
  const W = nilai.map(k => k.antreanHari);
  for (let i = 1; i < W.length; i++) assert.ok(W[i] > W[i - 1], "antrean naik");
  for (let i = 2; i < W.length; i++) assert.ok(W[i] - W[i - 1] > W[i - 1] - W[i - 2] - 1e-12, `konveks pada i=${i}`);
  assert.equal(w(500_000).utilisasi, 1);
  assert.ok(w(500_000).antreanHari < 10, "antrean terbatas (ρ' ≤ 0,65 pada kapasitas penuh sesuai BOR FS)");
});

test("Pelabuhan jujur: manfaat pengguna kecil sesuai FS (biaya umum Kendal ≈ alternatif); tanpa proyek ⇒ selisih tepat 0", () => {
  const p = [proyek("pengerukan_alur", 4.25), proyek("pelebaran_terminal", 14)];
  const dengan = simulasiSistem(T, p, M), tanpa = simulasiSistem(T, [], M);
  const eko = hitungEkonomi(T, dengan, tanpa);
  assert.ok(eko.rasio < 0.2, `rasio manfaat-biaya dasar ${eko.rasio} harus kecil (FS: ENPV parsial negatif)`);
  const kosong = hitungEkonomi(T, tanpa, tanpa);
  assert.ok(kosong.penghematanMiliar.every(x => x === 0) && kosong.rasio === 0);
});

test("cekProyekUmum: besaran di luar batas, aksi tak dikenal, durasi tak sah ditolak", () => {
  assert.equal(cekProyekUmum(T, proyek("pengerukan_alur", 4.25)).ok, true);
  assert.equal(cekProyekUmum(T, proyek("pengerukan_alur", 40)).ok, false);
  assert.equal(cekProyekUmum(T, { ...proyek("pengerukan_alur", 4), aksiId: "tidak_ada" }).ok, false);
  assert.equal(cekProyekUmum(T, proyek("pengerukan_alur", 4, { durasiTahun: 0 })).ok, false);
  assert.equal(cekProyekUmum(T, proyek("pengerukan_alur", 0)).ok, false);
});
