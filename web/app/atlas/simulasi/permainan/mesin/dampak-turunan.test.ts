// Uji kerangka umum: katalog templat, validasi, dampak turunan, dengan/tanpa, Monte Carlo, tornado, keputusan, zona pengaruh, ruas jaringan.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { KanalDampak, MasukanSistem, ProyekUmum, TemplatProyek } from "./dampak-tipe.ts";
import { cariTemplat, daftarTemplat, templatKustomKosong, TEMPLAT_JALAN, TEMPLAT_RUMAH_SAKIT } from "./templat-proyek.ts";
import { validasiTemplat } from "./templat-validasi.ts";
import { FAKTOR_BIAYA_MIN, biayaBawaan, cekProyekUmum, daftarParameter, pengaliBiayaSkala, simulasiSistem, tambahKapasitas, ambilSkenario } from "./proyek-umum.ts";
import { ELASTISITAS_BAWAAN, KUNCI_DISKONTO, KUNCI_ELASTISITAS, bagianTerserap, bandingkanDenganTanpa, hitungDampak, hitungEkonomi, rantaiKanal, sebabManfaatNol } from "./dampak-turunan.ts";
import { ATURAN_KEPUTUSAN, hash01, monteCarlo, nilaiSampel, segitiga, tentukanKeyakinanData, tentukanRekomendasi, tornado } from "./ketidakpastian.ts";
import { faktorWaktuKoridor, hasilSistem, masukanDariDunia, zonaPengaruh } from "./hasil-sistem.ts";
import { duniaMini } from "./fixture.ts";
import { aksiMini, dekat, efekBiayaSatuan, efekKapasitas, kondisi, proyekMini, rentangNb, tetapNb, templatMini } from "./uji-bantu.ts";

const M: MasukanSistem = { tahunAwal: 2026, horizon: 25, skenario: "dasar" };
const dunia = duniaMini();
/** `aksi` = indeks (bawaan 0 = aksi bawaan katalog) atau ID aksi; memakai ID menjaga uji tetap benar bila urutan aksi katalog berubah */
const proyekBawaan = (t: TemplatProyek, aksi: number | string = 0, over: Partial<ProyekUmum> = {}): ProyekUmum => {
  const a = typeof aksi === "string" ? t.aksi.find(x => x.id === aksi)! : t.aksi[aksi];
  assert.ok(a, `aksi ${aksi} ada pada ${t.id}`);
  const lok = t.lokasiBawaan ?? { lon: 110.1, lat: -7.0 };
  return { id: `${t.id}-${a.id}`, nama: a.label, templatId: t.id, aksiId: a.id, besaran: a.besaranBawaan, biayaMiliar: biayaBawaan(t, a.id, a.besaranBawaan).miliar, statusBiaya: "asumsi",
    tahunMulai: 2027, durasiTahun: a.durasiBawaanTahun, lon: lok.lon, lat: lok.lat, ...over };
};
const semua = daftarTemplat();

test("katalog: ≥ 9 templat dan setiap templat lolos validasiTemplat", () => {
  assert.ok(semua.length >= 9);
  const ids = semua.map(t => t.id);
  for (const wajib of ["pelabuhan", "rumah_sakit", "terminal_bus", "bandara", "jalan_jembatan", "kawasan_industri", "pasar_rakyat", "air_bersih", "kustom"]) assert.ok(ids.includes(wajib), wajib);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of semua) { const v = validasiTemplat(t); assert.equal(v.ok, true, `${t.id}: ${v.galat.join("; ")}`); }
});

test("katalog: tiap aksi pada tiap templat menghasilkan simulasi terhingga, berlabel status, tanpa NaN", () => {
  for (const t of semua) for (let i = 0; i < t.aksi.length; i++) {
    const p = proyekBawaan(t, i);
    assert.equal(cekProyekUmum(t, p).ok, true, `${t.id}/${t.aksi[i].id}`);
    const m = masukanDariDunia(dunia, t, p.lon, p.lat, M);
    const s = simulasiSistem(t, [p], m);
    for (const k of s) {
      for (const v of [k.kapasitasSistem, k.permintaan, k.tertangani, k.utilisasi, k.antreanHari, k.biayaPerSatuanLayanan, k.kapasitasEfektifFaktor, k.faktorWaktuTempuh]) assert.ok(Number.isFinite(v), `${t.id}/${t.aksi[i].id} ${k.tahun}`);
      assert.ok(["teramati", "diestimasi", "asumsi", "belum_tersedia"].includes(k.status));
      assert.ok(k.kapasitasEfektifFaktor > 0 && k.kapasitasEfektifFaktor <= 1);
      assert.ok(k.tertangani <= k.permintaan + 1e-9 && k.tertangani <= k.kapasitasSistem + 1e-9);
    }
  }
});

test("validasiTemplat menolak templat cacat (id, rentang, tahap, efek, kanal, ruas, asumsi tanpa rentang)", () => {
  const dasar = () => structuredClone(cariTemplat("rumah_sakit")!) as TemplatProyek;
  const kasus: Array<[string, (t: TemplatProyek) => void, RegExp]> = [
    ["id tidak sah", t => { t.id = "RS Baru"; }, /id templat/],
    ["tanpa tahap", t => { t.tahap = []; }, /tahap/],
    ["rentang terbalik", t => { t.tahap[0].kapasitasAwal.rentang = { rendah: 10, dasar: 5, tinggi: 7 }; }, /rentang/],
    ["asumsi tanpa rentang", t => { t.tahap[0].kapasitasAwal.rentang = { rendah: 100, dasar: 100, tinggi: 100 }; }, /asumsi wajib berrentang/],
    ["sumber kosong", t => { t.tahap[0].kapasitasAwal.sumber = " "; }, /sumber kosong/],
    ["efek menunjuk tahap tak ada", t => { t.aksi[0].efek[0].tahap = "tidak_ada"; }, /tahap yang tidak ada/],
    ["tahap id ganda", t => { t.tahap[1].id = t.tahap[0].id; }, /id ganda/],
    ["kanal rujuk kanal belum ada", t => { t.dampakTurunan[0].basis = "kanal:belum_ada"; }, /belum didefinisikan/],
    ["efek kecepatan pada bukan ruas", t => { t.aksi[0].efek[0] = { jenis: "kecepatan", koefisien: { rendah: 1, dasar: 2, tinggi: 3 }, status: "asumsi", sumber: "x" }; }, /hanya untuk ruas_jaringan/],
    ["koefisien negatif", t => { t.aksi[0].efek[0].koefisien = { rendah: -1, dasar: 1, tinggi: 2 }; }, /negatif/],
    ["layanan_area tanpa area", t => { t.permintaan.areaLayanan = null; }, /areaLayanan/],
    ["biaya tak ada", t => { (t as { biaya?: unknown }).biaya = undefined; }, /biaya tidak ada/],
    ["besaran bawaan di luar batas", t => { t.aksi[0].besaranBawaan = t.aksi[0].besaranMaks + 1; }, /besaranBawaan/],
  ];
  for (const [nama, ubah, pola] of kasus) { const t = dasar(); ubah(t); const v = validasiTemplat(t); assert.equal(v.ok, false, nama); assert.ok(v.galat.some(g => pola.test(g)), `${nama}: ${v.galat.join(" | ")}`); }
  const j = structuredClone(TEMPLAT_JALAN) as TemplatProyek; j.ruas = undefined;
  assert.equal(validasiTemplat(j).ok, false);
  assert.equal(validasiTemplat(templatKustomKosong("kustom_baru")).ok, true);
});

test("tanpa proyek ⇒ semua selisih tepat 0, kumulatif 0, dampak 0, keputusan menyatakan belum ada proyek", () => {
  for (const t of semua) {
    const h = hasilSistem(dunia, t, [], M);
    for (const [id, s] of Object.entries(h.dampak.selisih)) assert.ok(s.every(x => x === 0), `${t.id}/${id}`);
    for (const v of Object.values(h.dampak.kumulatif)) assert.equal(v, 0);
    assert.equal(h.keputusan.rekomendasi, "data_kurang");
    assert.deepEqual(h.tornado, []);
    assert.deepEqual(h.kondisiDengan.map(k => k.tertangani), h.kondisiTanpa.map(k => k.tertangani));
  }
});

test("dampak turunan: rendah ≤ dasar ≤ tinggi, status & rantai & penjelasan terisi, jalur sebab-akibat konsisten", () => {
  for (const t of semua) {
    const p = proyekBawaan(t, 0);
    const m = masukanDariDunia(dunia, t, p.lon, p.lat, { ...M, skenario: "tinggi" });
    const dengan = simulasiSistem(t, [p], m), tanpa = simulasiSistem(t, [], m);
    const eko = hitungEkonomi(t, dengan, tanpa);
    const d = hitungDampak(t, dengan, tanpa, eko);
    for (const y of d) {
      assert.equal(y.kanal.length, t.dampakTurunan.length);
      for (const k of y.kanal) {
        assert.ok(k.rentang.rendah <= k.rentang.dasar + 1e-9 && k.rentang.dasar <= k.rentang.tinggi + 1e-9, `${t.id}/${k.id} ${y.tahun}`);
        assert.ok(k.penjelasanAwam.length > 10 && k.rantaiSebab.length >= 1);
        assert.ok(["teramati", "diestimasi", "asumsi", "belum_tersedia"].includes(k.status));
        assert.ok(Number.isFinite(k.nilai));
      }
    }
  }
  // rantai pelabuhan: investasi_t = koef × penghematan_{t-1}; pdrb = koef × stok investasi
  const t = cariTemplat("pelabuhan")!;
  const p = [proyekBawaan(t, "pengerukan_alur"), proyekBawaan(t, "pelebaran_terminal", { id: "lap" })];
  const dengan = simulasiSistem(t, p, M), tanpa = simulasiSistem(t, [], M);
  const eko = hitungEkonomi(t, dengan, tanpa);
  const d = hitungDampak(t, dengan, tanpa, eko);
  const nil = (id: string, i: number) => d[i].kanal.find(k => k.id === id)!.nilai;
  const koefInv = t.dampakTurunan.find(k => k.id === "investasi_industri")!.koefisien.rentang.dasar;
  for (let i = 1; i < d.length; i++) assert.ok(Math.abs(nil("investasi_industri", i) - koefInv * eko.penghematanMiliar[i - 1]) < 1e-9);
  assert.equal(nil("investasi_industri", 0), 0);
  let stok = 0; const koefP = t.dampakTurunan.find(k => k.id === "pdrb_tambahan")!.koefisien.rentang.dasar;
  for (let i = 0; i < d.length; i++) { stok += nil("investasi_industri", i); assert.ok(Math.abs(nil("pdrb_tambahan", i) - koefP * stok) < 1e-9); }
  const hemat = d[10].kanal.find(k => k.id === "penghematan_logistik")!;
  assert.ok(hemat.dariKanal.length === 0 && d[10].kanal.find(k => k.id === "investasi_industri")!.dariKanal[0] === "penghematan_logistik");
});

test("dengan/tanpa: indikator operasional mutlak di dua sisi, kanal tambahan tanpa=0, kumulatif hanya untuk aliran", () => {
  const t = cariTemplat("rumah_sakit")!;
  const p = proyekBawaan(t, 0);
  const m = masukanDariDunia(dunia, t, p.lon, p.lat, { ...M, skenario: "tinggi" });
  m.pendudukArea = 400_000; // area padat: tempat tidur menjadi titik sempit
  const h = hasilSistem(dunia, t, [p], m, { sampel: 60 });
  const b = h.dampak;
  assert.equal(b.tahun.length, M.horizon);
  for (const id of Object.keys(b.selisih)) {
    assert.equal(b.dengan[id].length, M.horizon);
    for (let i = 0; i < M.horizon; i++) assert.ok(Math.abs(b.selisih[id][i] - (b.dengan[id][i] - b.tanpa[id][i])) < 1e-9);
  }
  assert.ok(b.selisih.tertangani.at(-1)! > 0, "tempat tidur di titik sempit ⇒ layanan tertangani naik");
  assert.ok(b.kumulatif.tertangani > 0 && !("kapasitas_sistem" in b.kumulatif) && !("tenaga_kerja_langsung" in b.kumulatif));
  assert.ok(b.rentangPersentil.manfaat_pengguna && b.rentangPersentil.tertangani);
  for (const [id, r] of Object.entries(b.rentangPersentil)) for (let i = 0; i < M.horizon; i++) assert.ok(r.p10[i] <= r.p50[i] + 1e-9 && r.p50[i] <= r.p90[i] + 1e-9, `${id} ${i}`);
});

test("rumah sakit: tempat tidur di tahap non-sempit ≈ 0; di titik sempit naik; kapasitasEfektifFaktor memotong tempat tidur nominal", () => {
  const t = TEMPLAT_RUMAH_SAKIT;
  const m: MasukanSistem = { ...M, pendudukArea: 400_000, skenario: "dasar" };
  const tanpa = simulasiSistem(t, [], m);
  assert.equal(tanpa[0].titikSempit, "tempat_tidur");
  const asing = proyekBawaan(t, "perkuat_farmasi"); // farmasi
  assert.equal(simulasiSistem(t, [asing], m).at(-1)!.kapasitasSistem, tanpa.at(-1)!.kapasitasSistem, "farmasi bukan titik sempit ⇒ 0");
  const tt = simulasiSistem(t, [proyekBawaan(t, 0, { besaran: 100 })], m).at(-1)!;
  assert.ok(tt.kapasitasSistem > tanpa.at(-1)!.kapasitasSistem);
  assert.notEqual(tt.titikSempit, "tempat_tidur", "titik sempit bergeser setelah tempat tidur ditambah");
  assert.ok(tt.kapasitasEfektifFaktor < 1, "tempat tidur lebih besar dari yang dapat dilayani tenaga/IGD: efektif < nominal");
  // monotonisitas terhadap besaran pada tahap sempit
  let prev = -1;
  for (const b of [5, 20, 50, 100, 200]) { const k = simulasiSistem(t, [proyekBawaan(t, 0, { besaran: b })], m).at(-1)!; assert.ok(k.kapasitasSistem >= prev - 1e-9); prev = k.kapasitasSistem; }
});

test("Monte Carlo: deterministik, n≥300, persentil terurut, benih berbeda ⇒ hasil berbeda, waktu terlapor", () => {
  const t = cariTemplat("pelabuhan")!;
  const p = [proyekBawaan(t, "pengerukan_alur"), proyekBawaan(t, "pelebaran_terminal", { id: "lap" })];
  const a = monteCarlo(t, p, M), b = monteCarlo(t, p, M);
  assert.ok(a.sampel >= 300);
  assert.deepEqual(a.rasio, b.rasio);
  assert.deepEqual(a.persentilSeri, b.persentilSeri);
  assert.ok(a.rasio.p10 <= a.rasio.p50 && a.rasio.p50 <= a.rasio.p90);
  assert.ok(a.milidetik > 0 && a.milidetik < 3000, `waktu ${a.milidetik} ms`);
  const c = monteCarlo(t, p, M, { benih: 99 });
  assert.notDeepEqual(a.persentilSeri.manfaat_pengguna, c.persentilSeri.manfaat_pengguna);
  assert.ok(a.peluangRasioMinSatu >= 0 && a.peluangRasioMinSatu <= 1);
  console.log(`# Monte Carlo pelabuhan n=${a.sampel}: ${a.milidetik.toFixed(0)} ms`);
});

test("hash01 dan segitiga: seragam [0,1), rata-rata mendekati rumus segitiga, titik tegas tetap", () => {
  let jumlah = 0;
  const N = 4000;
  for (let i = 0; i < N; i++) { const u = hash01(7, i, "k"); assert.ok(u >= 0 && u < 1); jumlah += segitiga(u, 2, 3, 8); }
  assert.ok(Math.abs(jumlah / N - (2 + 3 + 8) / 3) < 0.12, `rata-rata ${jumlah / N}`);
  assert.equal(segitiga(0.4, 5, 5, 5), 5);
  assert.equal(hash01(1, 2, "x"), hash01(1, 2, "x"));
  assert.notEqual(hash01(1, 2, "x"), hash01(1, 3, "x"));
});

test("tornado: terurut menurun, pangsa berjumlah 1, parameter tak berefek tidak muncul sebagai pengaruh, semua berstatus", () => {
  const t = cariTemplat("rumah_sakit")!;
  const m: MasukanSistem = { ...M, pendudukArea: 400_000 };
  const T = tornado(t, [proyekBawaan(t, 0, { besaran: 60 })], m);
  assert.ok(T.length > 3);
  for (let i = 1; i < T.length; i++) assert.ok(T[i - 1].ayunan >= T[i].ayunan);
  assert.ok(Math.abs(T.reduce((a, x) => a + x.pangsaPengaruh, 0) - 1) < 1e-9);
  for (const x of T) { assert.ok(["teramati", "diestimasi", "asumsi"].includes(x.status)); assert.ok(x.hasilRendah !== undefined && x.hasilTinggi !== undefined); }
  assert.ok(!T.some(x => x.parameter.startsWith("kanal:")));
  assert.ok(T[0].ayunan > 0);
});

test("aturan keputusan tertulis (v2): urutan evaluasi sesuai ATURAN_KEPUTUSAN; uji batas lengkap ada di aturan-keputusan.test.ts", () => {
  assert.equal(tentukanRekomendasi({ p10: 1.2, p50: 2, p90: 3 }, 0.9), "layak");
  assert.equal(tentukanRekomendasi({ p10: 0.4, p50: 1.3, p90: 3 }, 0.5), "layak_bersyarat");
  assert.equal(tentukanRekomendasi({ p10: 0, p50: 1.3, p90: 3 }, 0.79), "layak_bersyarat");
  assert.equal(tentukanRekomendasi({ p10: 0.1, p50: 0.4, p90: 0.9 }, 0.99), "belum_layak");
  assert.equal(tentukanRekomendasi({ p10: 0.1, p50: 0.7, p90: 1.5 }, 0.1), "belum_layak");
  assert.match(ATURAN_KEPUTUSAN, /belum_layak/);
  assert.match(ATURAN_KEPUTUSAN, /layak_bersyarat/);
  assert.match(ATURAN_KEPUTUSAN, /data_kurang/);
  assert.match(ATURAN_KEPUTUSAN, /versi 2/);
  // batas tegas (mutan G5): P = 0,8 dan p50 = 1 memenuhi; P atau p50 di bawahnya tidak layak; p90 tepat 1 belum cukup untuk menolak; aturan lama "layak bila p10 ≥ 0,8" tidak berlaku
  assert.equal(tentukanRekomendasi({ p10: 0.5, p50: 1.5, p90: 3 }, 0.8), "layak");
  assert.equal(tentukanRekomendasi({ p10: 0.5, p50: 1, p90: 3 }, 0.9), "layak", "p50 = 1 memenuhi");
  assert.equal(tentukanRekomendasi({ p10: 0.5, p50: 1.5, p90: 3 }, 0.7999), "layak_bersyarat", "P tepat di bawah 0,8");
  assert.equal(tentukanRekomendasi({ p10: 0.5, p50: 0.999, p90: 3 }, 0.9), "layak_bersyarat", "p50 di bawah 1 tidak boleh layak walau P tinggi (mutan G5d)");
  assert.equal(tentukanRekomendasi({ p10: 0.9, p50: 0.95, p90: 1.2 }, 0.45), "layak_bersyarat", "p10 ≥ 0,8 tidak lagi menjadikan layak (mutan G5e)");
  assert.equal(tentukanRekomendasi({ p10: 0, p50: 0.5, p90: 1 }, 0.5), "layak_bersyarat", "p90 = 1 belum cukup untuk menolak (mutan G5f)");
  assert.equal(tentukanRekomendasi({ p10: 0, p50: 0.5, p90: 0.999 }, 0.5), "belum_layak", "p90 tepat di bawah 1");
  assert.equal(tentukanRekomendasi({ p10: 0, p50: 0.5, p90: 3 }, 0.1999), "belum_layak", "P tepat di bawah 0,2");
  assert.equal(tentukanRekomendasi({ p10: 0, p50: 0.5, p90: 3 }, 0.2), "layak_bersyarat", "P = 0,2 masih bersyarat");
  // keyakinan data: tinggi ≤ 20%, sedang sampai 50%, rendah di atasnya (mutan G5g: ambang rendah 0,6)
  assert.equal(tentukanKeyakinanData(0.2), "tinggi"); assert.equal(tentukanKeyakinanData(0.2001), "sedang");
  assert.equal(tentukanKeyakinanData(0.5), "sedang"); assert.equal(tentukanKeyakinanData(0.5001), "rendah");
});

test("keputusan pelabuhan jujur: pengerukan saja tidak layak dan alasan menyebut titik sempit", () => {
  const t = cariTemplat("pelabuhan")!;
  const h = hasilSistem(dunia, t, [proyekBawaan(t, "pengerukan_alur")], M, { sampel: 300 });
  assert.equal(h.keputusan.rekomendasi, "belum_layak");
  assert.ok(h.keputusan.alasan.length >= 2 && h.keputusan.risikoUtama.length >= 1);
  assert.equal(h.keputusan.titikSempitSebelum, "alur");
  assert.equal(h.keputusan.titikSempitSetelah, "lapangan");
  assert.match(h.keputusan.catatanJujur, /bukan prediksi/);
  assert.match(h.keputusan.catatanJujur, /bukan model pembelajaran mesin/);
  assert.ok(h.monteCarlo.sampel >= 300);
});

test("zonaPengaruh: bobot di (0,1], terurut, desa di lokasi proyek terbobot tertinggi, status asumsi", () => {
  const t = cariTemplat("kawasan_industri")!;
  const z0 = dunia.zones[14];
  const z = zonaPengaruh(dunia, t, z0.lon, z0.lat);
  assert.ok(z.length > 1);
  assert.equal(z[0].zoneId, z0.id);
  assert.ok(z[0].bobot > 0.99 && z[0].bobot <= 1);
  for (let i = 0; i < z.length; i++) { assert.ok(z[i].bobot > 0 && z[i].bobot <= 1); assert.equal(z[i].status, "asumsi"); if (i) assert.ok(z[i - 1].bobot >= z[i].bobot); }
  const kecil = zonaPengaruh(dunia, t, z0.lon, z0.lat, { menit: 8 });
  assert.ok(kecil.length < z.length, "radius lebih kecil ⇒ lebih sedikit desa");
});

test("ruas jaringan: waktu tempuh koridor turun, menjauh dari koridor = 1, monoton terhadap besaran, tanpa proyek = 1", () => {
  const t = TEMPLAT_JALAN;
  const a = dunia.zones[0], b = dunia.zones[2], jauh = dunia.zones[35];
  const km = 6.0;
  const pr = (besaran: number): ProyekUmum => ({ ...proyekBawaan(t, 0, { lon: a.lon, lat: a.lat, besaran }), parameterKustom: { lon2: b.lon, lat2: b.lat } });
  assert.equal(faktorWaktuKoridor(t, [], 2040)(a.lon, a.lat, b.lon, b.lat), 1);
  const f = (besaran: number, tahun = 2040) => faktorWaktuKoridor(t, [pr(besaran)], tahun)(a.lon, a.lat, b.lon, b.lat);
  assert.ok(f(km) < 1);
  assert.equal(faktorWaktuKoridor(t, [pr(km)], 2040)(jauh.lon, jauh.lat, dunia.zones[34].lon, dunia.zones[34].lat), 1);
  assert.ok(f(1) >= f(3) && f(3) >= f(km), "makin panjang ditingkatkan, makin cepat");
  assert.equal(f(km, 2026), 1, "belum beroperasi");
  const s = simulasiSistem(t, [pr(km)], M);
  assert.ok(s.at(-1)!.faktorWaktuTempuh < 1 && s.at(-1)!.kecepatanKmJam! > 30 - 1e-9);
  assert.ok(s.at(-1)!.kecepatanKmJam! <= t.ruas!.kecepatanMaksKmJam);
});

test("daftarParameter: kunci unik, rentang berurutan, dan penjelajah ambil menurut skenario", () => {
  for (const t of semua) {
    const d = daftarParameter(t);
    assert.equal(new Set(d.map(x => x.kunci)).size, d.length, t.id);
    for (const x of d) assert.ok(x.nb.rentang.rendah <= x.nb.rentang.dasar && x.nb.rentang.dasar <= x.nb.rentang.tinggi, `${t.id} ${x.kunci}`);
  }
  const t = cariTemplat("pelabuhan")!;
  const lo = simulasiSistem(t, [], M, ambilSkenario("rendah"))[5].permintaan, hi = simulasiSistem(t, [], M, ambilSkenario("tinggi"))[5].permintaan;
  assert.ok(lo < hi);
});

test("kekokohan kinerja hasilSistem: seluruh katalog dengan MC 300 dalam batas waktu", () => {
  const mulai = performance.now();
  for (const t of semua) { const p = proyekBawaan(t, 0); hasilSistem(dunia, t, [p], masukanDariDunia(dunia, t, p.lon, p.lat, M), { sampel: 300 }); }
  const ms = performance.now() - mulai;
  console.log(`# hasilSistem ${semua.length} templat × MC300: ${ms.toFixed(0)} ms`);
  assert.ok(ms < 15_000);
  void bandingkanDenganTanpa;
});

// ---- F18b elastisitas biaya (tinjauan: parameter lama tak terpakai; "tertangani" dihitung penuh meski biaya sistem > biaya alternatif) -----------------

/** Templat uji kecil dengan angka bulat sehingga setiap hasil dapat dihitung dengan tangan: satu tahap berkapasitas 600, permintaan tetap 1.000, tanpa antrean dan skala ekonomi. */
function templatElastis(biayaSistem: number, biayaAlternatif: number): TemplatProyek {
  const t = structuredClone(templatKustomKosong("uji_elastisitas")) as TemplatProyek;
  const tetap = (v: number) => ({ rendah: v, dasar: v, tinggi: v });
  t.tahap = [{ ...t.tahap[0], kapasitasAwal: { ...t.tahap[0].kapasitasAwal, rentang: tetap(600) } }];
  t.aksi = [{ ...t.aksi[0], tahapSasaran: t.tahap[0].id, efek: [{ ...t.aksi[0].efek[0], tahap: t.tahap[0].id, koefisien: tetap(1) }] }]; // 1 satuan besaran = +1 satuan kapasitas
  t.permintaan = { ...t.permintaan, areaLayanan: null, awal: { ...t.permintaan.awal, rentang: tetap(1000) }, pertumbuhanPerTahun: { ...t.permintaan.pertumbuhanPerTahun, rentang: tetap(0) } };
  t.biaya = { ...t.biaya, dasarPerSatuanRpRibu: { ...t.biaya.dasarPerSatuanRpRibu, rentang: tetap(biayaSistem) }, alternatifPerSatuanRpRibu: { ...t.biaya.alternatifPerSatuanRpRibu, rentang: tetap(biayaAlternatif) },
    nilaiTungguPerHariRpRibu: { ...t.biaya.nilaiTungguPerHariRpRibu, rentang: tetap(0) } };
  t.waktu = { rampaTahun: 1 };
  return t;
}
const proyekElastis = (t: TemplatProyek): ProyekUmum => ({ id: "e1", nama: "Tambah 200", templatId: t.id, aksiId: t.aksi[0].id, besaran: 200, biayaMiliar: 1, statusBiaya: "asumsi", tahunMulai: 2027, durasiTahun: 1, lon: 110.1, lat: -7.0 });
const ME: MasukanSistem = { tahunAwal: 2026, horizon: 6, skenario: "dasar" };

test("F18b bagianTerserap: nilai tertutup (hitung tangan), batas 0..1, tak naik terhadap biaya dan terhadap elastisitas yang lebih negatif, penjaga masukan", () => {
  assert.equal(bagianTerserap(838, 419, -1), 0.5, "(838/419)^−1");
  assert.equal(bagianTerserap(838, 419, -2), 0.25, "(838/419)^−2");
  assert.ok(Math.abs(bagianTerserap(424, 419, -1) - 0.988207547169811) < 1e-12, "kasus pelabuhan 424 vs 419: 419 ÷ 424");
  assert.ok(Math.abs(bagianTerserap(1257, 419, -0.5) - 0.5773502691896258) < 1e-12, "(3)^−0,5");
  for (const c of [0, 100, 418.99, 419]) assert.equal(bagianTerserap(c, 419, -1), 1, `c=${c} ≤ alternatif ⇒ semua diserap`);
  assert.equal(bagianTerserap(5000, 419, 0), 1, "ε = 0 tak peka");
  assert.equal(bagianTerserap(5000, 419, 3), 1, "ε positif tak sah dipaksa 0");
  assert.equal(bagianTerserap(NaN, 419, -1), 1); assert.equal(bagianTerserap(1000, 0, -1), 1); assert.equal(bagianTerserap(1000, -5, -1), 1); assert.equal(bagianTerserap(1000, 419, NaN), 1);
  assert.equal(bagianTerserap(Infinity, 419, -1), 0); assert.equal(bagianTerserap(Infinity, 419, 0), 1);
  for (const e of [-3, -2, -1, -0.5, -0.3, 0]) { let prev = 1; for (let c = 300; c <= 4000; c += 37) { const s = bagianTerserap(c, 419, e); assert.ok(s >= 0 && s <= 1 && s <= prev + 1e-15, `ε=${e} c=${c}`); prev = s; } }
  for (let c = 420; c <= 4000; c += 53) { let prev = 1.0000001; for (const e of [0, -0.3, -0.5, -1, -2, -3]) { const s = bagianTerserap(c, 419, e); assert.ok(s <= prev + 1e-15, `c=${c} ε=${e}`); prev = s; } }
});

test("F18b angka tangan: biaya sistem 100 > alternatif 80, kapasitas 600 → 800 (+200 pada 2028): terserap 480 → 640 (Δ160) bukan 600 → 800 (Δ200); manfaat pengguna 0", () => {
  const t = templatElastis(100, 80), p = proyekElastis(t);
  const dengan = simulasiSistem(t, [p], ME), tanpa = simulasiSistem(t, [], ME);
  assert.equal(tanpa[0].tertangani, 600); assert.equal(dengan[0].tertangani, 600);
  assert.equal(dengan[2].tertangani, 800, "2028: operasi tahun pertama, rampa 1 tahun ⇒ penuh");
  assert.equal(tanpa[2].biayaPerSatuanLayanan, 100, "tanpa antrean (nilai tunggu 0) dan tanpa skala ekonomi biaya = biaya dasar");
  const eko = hitungEkonomi(t, dengan, tanpa);
  assert.equal(eko.elastisitas, -1, "bawaan"); assert.equal(eko.statusElastisitas, "asumsi");
  assert.ok(Math.abs(eko.bagianTanpa[2] - 0.8) < 1e-15 && Math.abs(eko.bagianDengan[2] - 0.8) < 1e-15, "80 ÷ 100");
  assert.ok(Math.abs(eko.terserapTanpa[2] - 480) < 1e-9, `terserap tanpa ${eko.terserapTanpa[2]}`);
  assert.ok(Math.abs(eko.terserapDengan[2] - 640) < 1e-9, `terserap dengan ${eko.terserapDengan[2]}`);
  assert.ok(Math.abs(eko.terserapDengan[0] - eko.terserapTanpa[0]) === 0, "sebelum operasi tak ada beda");
  assert.ok(eko.penghematanMiliar.every(x => x === 0), "sistem lebih mahal dari alternatif ⇒ pengguna tetap membayar alternatif: manfaat pengguna 0");
  const b = bandingkanDenganTanpa(t, dengan, tanpa, hitungDampak(t, dengan, tanpa, eko), eko);
  assert.ok(Math.abs(b.selisih.terserap[2] - 160) < 1e-9 && b.selisih.tertangani[2] === 200, "indikator mentah tetap 200; yang diserap 160");
  assert.ok(Math.abs(b.dengan.layanan_tambahan[2] - 160) < 1e-9, "kanal turunan 'layanan_tambahan' (basis tertangani_tambahan) memakai selisih terserap");
  assert.deepEqual(b.meta.map(m => m.id).slice(0, 2), ["tertangani", "terserap"], "indikator terserap tepat setelah tertangani");
  assert.equal(b.meta.find(m => m.id === "terserap")!.status, "asumsi");
});

test("F18b ε = 0 mereproduksi perilaku lama; ε lebih negatif ⇒ terserap lebih kecil; templat boleh mengisi elastisitas sendiri; skenario rendah lebih peka daripada tinggi", () => {
  const t = templatElastis(100, 80), p = proyekElastis(t);
  const dengan = simulasiSistem(t, [p], ME), tanpa = simulasiSistem(t, [], ME);
  const dengan2 = (nilai: number) => { const u = structuredClone(t) as TemplatProyek; u.permintaan.elastisitasBiaya = { rentang: { rendah: nilai, dasar: nilai, tinggi: nilai }, status: "asumsi", sumber: "uji" }; return hitungEkonomi(u, dengan, tanpa); };
  const nol = dengan2(0);
  assert.deepEqual(nol.terserapDengan, dengan.map(k => k.tertangani)); assert.deepEqual(nol.terserapTanpa, tanpa.map(k => k.tertangani));
  const d = (e: number) => { const x = dengan2(e); return x.terserapDengan[2] - x.terserapTanpa[2]; };
  assert.ok(Math.abs(d(0) - 200) < 1e-9 && Math.abs(d(-0.5) - 200 * Math.sqrt(0.8)) < 1e-9 && Math.abs(d(-1) - 160) < 1e-9 && Math.abs(d(-2) - 128) < 1e-9, "200, 178,885, 160, 128 (0,64 × 200)");
  assert.equal(dengan2(-2).elastisitas, -2, "nilai templat dipakai, bukan bawaan");
  assert.ok(ELASTISITAS_BAWAAN.rentang.rendah < ELASTISITAS_BAWAAN.rentang.dasar && ELASTISITAS_BAWAAN.rentang.dasar < ELASTISITAS_BAWAAN.rentang.tinggi && ELASTISITAS_BAWAAN.rentang.tinggi <= 0, "rendah = paling peka, semua ≤ 0");
  assert.equal(ELASTISITAS_BAWAAN.status, "asumsi");
  assert.ok(KUNCI_ELASTISITAS.startsWith("permintaan:"), "mengikuti skenario permintaan");
  const lo = hitungEkonomi(t, dengan, tanpa, ambilSkenario("rendah")), hi = hitungEkonomi(t, dengan, tanpa, ambilSkenario("tinggi"));
  assert.equal(lo.elastisitas, ELASTISITAS_BAWAAN.rentang.rendah); assert.equal(hi.elastisitas, ELASTISITAS_BAWAAN.rentang.tinggi);
  assert.ok(lo.terserapDengan[2] < hi.terserapDengan[2], "skenario permintaan rendah ⇒ pengguna lebih peka ⇒ lebih sedikit diserap");
});

test("F18b sistem lebih murah dari alternatif: bagian 1, terserap = tertangani, manfaat pengguna tangan 10 ribu Rp/tahun (Rp0,01 miliar)", () => {
  const t = templatElastis(100, 150), p = proyekElastis(t);
  const dengan = simulasiSistem(t, [p], ME), tanpa = simulasiSistem(t, [], ME);
  const eko = hitungEkonomi(t, dengan, tanpa);
  assert.deepEqual(eko.bagianDengan, dengan.map(() => 1)); assert.deepEqual(eko.terserapDengan, dengan.map(k => k.tertangani));
  // tanpa: 600×100 + 400×150 = 120.000; dengan (2028+): 800×100 + 200×150 = 110.000 ⇒ 10.000 Rp ribu = 0,01 Rp miliar
  for (let i = 2; i < ME.horizon; i++) assert.ok(Math.abs(eko.penghematanMiliar[i] - 0.01) < 1e-12, `tahun ${2026 + i}: ${eko.penghematanMiliar[i]}`);
  assert.equal(eko.penghematanMiliar[1], 0);
  const b = bandingkanDenganTanpa(t, dengan, tanpa, hitungDampak(t, dengan, tanpa, eko), eko);
  assert.equal(b.selisih.terserap[2], 200); assert.equal(b.dengan.layanan_tambahan[2], 200, "bagian 1 ⇒ identik dengan perilaku lama");
});

test("F18b pelabuhan (biaya 424 > alternatif 419): terserap < tertangani pada setiap tahun berpermintaan, selisih diserap < selisih mentah, tanpa proyek selisih tepat 0", () => {
  const t = cariTemplat("pelabuhan")!;
  const p = [proyekBawaan(t, "pengerukan_alur"), proyekBawaan(t, "pelebaran_terminal", { id: "lap" })];
  const dengan = simulasiSistem(t, p, M), tanpa = simulasiSistem(t, [], M);
  const eko = hitungEkonomi(t, dengan, tanpa);
  for (let i = 0; i < dengan.length; i++) {
    assert.ok(dengan[i].biayaPerSatuanLayanan > t.biaya.alternatifPerSatuanRpRibu.rentang.dasar, "biaya sistem selalu di atas alternatif");
    assert.ok(eko.terserapDengan[i] < dengan[i].tertangani && eko.terserapTanpa[i] < tanpa[i].tertangani, `tahun ${2026 + i}`);
    assert.ok(eko.bagianDengan[i] > 0 && eko.bagianDengan[i] < 1);
  }
  const akhir = dengan.length - 1;
  assert.ok(eko.terserapDengan[akhir] - eko.terserapTanpa[akhir] < dengan[akhir].tertangani - tanpa[akhir].tertangani);
  const kosong = hitungEkonomi(t, tanpa, tanpa);
  assert.deepEqual(kosong.terserapDengan, kosong.terserapTanpa);
  const bk = bandingkanDenganTanpa(t, tanpa, tanpa, hitungDampak(t, tanpa, tanpa, kosong), kosong);
  assert.ok(bk.selisih.terserap.every(x => x === 0) && bk.kumulatif.terserap === 0);
});

test("sebabManfaatNol: nol karena bukan titik sempit, karena kapasitas tak terpakai, atau karena biaya sistem tetap di atas alternatif; ada manfaat bila sistem lebih murah (bukan galat)", () => {
  const sebab = (id: string, aksi: string) => {
    const t = cariTemplat(id)!, p = proyekBawaan(t, aksi), m = masukanDariDunia(dunia, t, p.lon, p.lat, M);
    return { t, s: sebabManfaatNol(t, simulasiSistem(t, [p], m), simulasiSistem(t, [], m)), eko: hitungEkonomi(t, simulasiSistem(t, [p], m), simulasiSistem(t, [], m)) };
  };
  // pelabuhan, pengerukan alur: kapasitas +150.000 ton dan biaya per ton turun, tetapi biaya sistem (≥ 424) tetap di atas alternatif 419 ⇒ manfaat pengguna 0 BENAR
  const pel = sebab("pelabuhan", "pengerukan_alur");
  assert.equal(pel.s.kode, "biaya_di_atas_alternatif");
  assert.ok(pel.eko.penghematanMiliar.every(x => x === 0), "manfaat pengguna tepat 0 menurut F17");
  assert.ok(pel.s.biayaDengan < pel.s.biayaTanpa && pel.s.biayaDengan > pel.s.alternatif, "biaya turun tetapi tetap di atas alternatif");
  assert.match(pel.s.kalimat, /tetap di atas biaya alternatif Rp419,00 ribu/); assert.match(pel.s.kalimat, /turun dari Rp/);
  // bandara, perpanjang landasan: titik sempit di terminal ⇒ kapasitas sistem tak berubah sama sekali
  const bnd = sebab("bandara", "perpanjang_landasan");
  assert.equal(bnd.s.kode, "kapasitas_tak_berubah"); assert.equal(bnd.s.titikSempitTanpa, "terminal"); assert.equal(bnd.s.titikSempitDengan, "terminal");
  assert.ok(bnd.s.kalimat.includes(bnd.t.tahap.find(h => h.id === "terminal")!.label) && /titik sempit/.test(bnd.s.kalimat));
  assert.ok(bnd.eko.penghematanMiliar.every(x => x === 0));
  // air bersih (tambah sumber) dan kawasan industri (matangkan kavling): tahap yang ditambah bukan titik sempit
  for (const [id, aksi] of [["air_bersih", "tambah_sumber"], ["kawasan_industri", "matangkan_kavling"]] as const) assert.equal(sebab(id, aksi).s.kode, "kapasitas_tak_berubah", id);
  // terminal bus: tambah bay menaikkan kapasitas dan sistem lebih murah dari alternatif ⇒ ada manfaat
  const bus = sebab("terminal_bus", "tambah_bay");
  assert.equal(bus.s.kode, "ada_manfaat"); assert.ok(bus.eko.penghematanMiliar.some(x => x > 0));
  // kapasitas naik tetapi permintaan di bawah kapasitas semula (angka tangan: D = 300 < C = 600 → 800; q = 300 di kedua keadaan)
  const t = templatElastis(100, 150); t.permintaan.awal.rentang = { rendah: 300, dasar: 300, tinggi: 300 };
  const dengan = simulasiSistem(t, [proyekElastis(t)], ME), tanpa = simulasiSistem(t, [], ME);
  const s = sebabManfaatNol(t, dengan, tanpa);
  assert.equal(s.kode, "kapasitas_tak_terpakai"); assert.match(s.kalimat, /600 .* 800/);
  assert.equal(hitungEkonomi(t, dengan, tanpa).penghematanMiliar.every(x => x === 0), true);
});

// ---- Pengait uji mutasi (R11) ----------------------------------------------------------------------------------------------------------------------------------------------------
// Uji mutasi mandiri peninjau independen menunjukkan mutan G1 (rampa k+1), G3 (diskonto i+1), G4 (cabang kiri segitiga), G5 (aturan keputusan), G6 (lantai skala 0,35 → 0,01), G7 (jeda kanal diabaikan),
// G11 (pangkat tanpa acuan^e) dan G12 (biaya operasi ÷2) selamat dari berkas ini, pelabuhan.test.ts, dan logistik.test.ts. Uji emas lengkap ada di ekonomi-golden.test.ts dan aturan-keputusan.test.ts;
// butir berikut mengulang inti hitungannya pada templat mini bernilai tetap (uji-bantu.ts, hitungan tangan, bukan data Kendal) di berkas kerangka umum ini, agar daftar uji lama peninjau pun membunuh mutan itu.
const MK: MasukanSistem = { tahunAwal: 2026, horizon: 8, skenario: "dasar" };
const dasarMini = ambilSkenario("dasar");

test("pengait G1/G12: kapasitas naik menurut rampa r(k) = min(1, (k+1)/R) sejak beroperasi; biaya konstruksi dibagi durasi; biaya operasi = rasio × investasi (hitung tangan templat mini)", () => {
  const t = templatMini(), p = proyekMini(t); // mulai 2027, durasi 2 ⇒ operasi 2029 (i = 3); +10.000 × 5 = 50.000 pada rampa penuh; R = 4; investasi Rp10 miliar; biaya operasi 10%
  const s = simulasiSistem(t, [p], MK, dasarMini);
  assert.deepEqual(s.map(k => k.kapasitasSistem), [100_000, 100_000, 100_000, 112_500, 125_000, 137_500, 150_000, 150_000], "r = 0,25; 0,5; 0,75; 1");
  assert.deepEqual(s.map(k => k.biayaKonstruksiMiliar), [0, 5, 5, 0, 0, 0, 0, 0], "Rp10 miliar dibagi 2 tahun");
  assert.deepEqual(s.map(k => k.biayaOperasiMiliar), [0, 0, 0, 1, 1, 1, 1, 1], "10% × Rp10 miliar sejak beroperasi");
});

test("pengait G6/G11: pengali skala biaya tak turun di bawah lantai 0,35; tambahan kapasitas berpangkat = koef × ((acuan+b)^e − acuan^e)", () => {
  assert.equal(FAKTOR_BIAYA_MIN, 0.35);
  const acuan = { eksponen: 1, acuan: 1 };
  assert.ok(dekat(pengaliBiayaSkala(efekBiayaSatuan(0.2, acuan), 9, 0.2), 0.6309573444801932), "10^-0,2 (di atas lantai)");
  const t = templatMini({ aksi: [aksiMini({ efek: [efekBiayaSatuan(2, acuan)] })] });
  const s = simulasiSistem(t, [proyekMini(t, { besaran: 9, durasiTahun: 1 })], MK, dasarMini); // ε = 2, besaran 9 (mentah 0,01); operasi 2028 (i = 2)
  const harapan = [50, 50, 37.625, 25.25, 17.5, 17.5, 17.5, 17.5]; // biaya = 50 × max(0,35; 1 − r(1 − 0,01)): r = 0,25 → 0,7525; 0,5 → 0,505; 0,75 dan 1 terjepit lantai 0,35
  s.forEach((k, i) => assert.ok(dekat(k.biayaPerSatuanLayanan, harapan[i]), `tahun ${k.tahun}: ${k.biayaPerSatuanLayanan} ≠ ${harapan[i]}`));
  const pangkat = efekKapasitas("t1", 1000, { eksponen: 2, acuan: 4 });
  assert.equal(tambahKapasitas(pangkat, 2.25, 1000), 23_062.5, "1000 × (6,25² − 4²)");
  assert.equal(tambahKapasitas(pangkat, 0, 1000), 0, "tanpa tambahan fisik tidak ada tambahan kapasitas");
});

test("pengait G3: nilai kini memakai (1+r)^-i — tahun 0 tidak didiskon (hitung tangan, r = 10%)", () => {
  // tanpa proyek tiap tahun: 1.000.000 tertangani + 1.000.000 tertahan pada biaya sistem 100 = alternatif 100; dengan proyek, tahun 1–2 menangani 2.000.000 pada biaya 50 ⇒ manfaat Rp100 miliar per tahun
  const tanpa = [0, 1, 2].map(i => kondisi(2026 + i, { tertangani: 1e6, tertahan: 1e6, biayaPerSatuanLayanan: 100 }));
  const dengan = [
    kondisi(2026, { tertangani: 1e6, tertahan: 1e6, biayaPerSatuanLayanan: 100, biayaKonstruksiMiliar: 50 }),
    kondisi(2027, { tertangani: 2e6, tertahan: 0, biayaPerSatuanLayanan: 50, biayaKonstruksiMiliar: 50 }),
    kondisi(2028, { tertangani: 2e6, tertahan: 0, biayaPerSatuanLayanan: 50, biayaOperasiMiliar: 10 }),
  ];
  const e = hitungEkonomi(templatMini(), dengan, tanpa, (k, nb) => (k === KUNCI_DISKONTO ? 0.1 : nb.rentang.dasar));
  assert.deepEqual(e.penghematanMiliar, [0, 100, 100]); assert.deepEqual(e.biayaMiliar, [50, 50, 10]);
  assert.ok(dekat(e.pvManfaat, 100 / 1.1 + 100 / 1.21), `pvManfaat ${e.pvManfaat}`);
  assert.ok(dekat(e.pvBiaya, 50 + 50 / 1.1 + 10 / 1.21), `pvBiaya ${e.pvBiaya}`);
});

test("pengait G7: kanal berjeda dua tahun bernilai dua tahun sesudah kanal sumbernya; stok = kumulatif (hitung tangan)", () => {
  const kanal = (id: string, basis: string, koef: number, lagTahun?: number): KanalDampak => ({ id, label: id, satuan: "u", basis, koefisien: tetapNb(koef), lagTahun, rantaiSebab: ["a", "b"], penjelasanAwam: "uji" });
  const t = templatMini({ dampakTurunan: [kanal("a", "penghematan_biaya", 2), kanal("b", "kanal:a", 3, 2), kanal("c", "stok:a", 1)] });
  const dengan = simulasiSistem(t, [proyekMini(t)], MK, dasarMini), tanpa = simulasiSistem(t, [], MK, dasarMini);
  const n = rantaiKanal(t, dengan, tanpa, hitungEkonomi(t, dengan, tanpa, dasarMini), dasarMini);
  const sama = (hasil: number[], harapan: number[], nama: string) => hasil.forEach((v, i) => assert.ok(dekat(v, harapan[i], 1e-9), `${nama}[${i}] = ${v} ≠ ${harapan[i]}`));
  sama(n.a, [0, 0, 0, 1.25, 2.5, 3.75, 5, 5], "a = 2 × penghematan manfaat");
  sama(n.b, [0, 0, 0, 0, 0, 3.75, 7.5, 11.25], "b = 3 × a dua tahun sebelumnya");
  sama(n.c, [0, 0, 0, 1.25, 3.75, 7.5, 12.5, 17.5], "c = kumulatif a");
});

test("pengait G4: persentil segitiga asimetris cocok dengan hitungan tangan di kedua cabang (a = 0, modus 1, b = 4)", () => {
  assert.equal(segitiga(0.0625, 0, 1, 4), 0.5, "kiri: √(u(b−a)(c−a)) = √0,25; mutan G4 memberi √0,75");
  assert.equal(segitiga(0.25, 0, 1, 4), 1, "u = F(modus)");
  assert.ok(dekat(segitiga(0.5, 0, 1, 4), 4 - Math.sqrt(6)), "kanan: b − √((1−u)(b−a)(b−c))");
  assert.ok(dekat(segitiga(0.1875, 0, 3, 4), 1.5), "segitiga miring ke kiri: cabang kiri √(12u)");
});

test("pengait N6: biaya per satuan aksi ikut diacak di Monte Carlo — rasio sampel × (capex tersampel ÷ dasar) = rasio dengan capex tetap", () => {
  const kunci = "aksi:a1:biayaPerSatuan";
  const tetapCapex = templatMini({ aksi: [aksiMini({ biayaPerSatuan: tetapNb(2) })] }), acakCapex = templatMini({ aksi: [aksiMini({ biayaPerSatuan: rentangNb(1, 2, 4) })] });
  const p = proyekMini(tetapCapex), n = 30, benih = 11;
  const tetap = monteCarlo(tetapCapex, [p], MK, { sampel: n, benih }), acak = monteCarlo(acakCapex, [p], MK, { sampel: n, benih });
  for (let s = 0; s < n; s++) assert.ok(dekat(acak.rasioSampel[s] * (nilaiSampel(benih, s, "dasar", kunci, acakCapex.aksi[0].biayaPerSatuan) / 2), tetap.rasioSampel[s], 1e-9), `sampel ${s}: rasio berbanding terbalik dengan capex tersampel`);
  assert.notDeepEqual(acak.rasioSampel, tetap.rasioSampel, "capex berrentang mengubah sebaran rasio");
});
