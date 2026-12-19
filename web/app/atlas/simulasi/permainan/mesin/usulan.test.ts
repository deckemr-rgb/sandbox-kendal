// Uji pengusul proyek: determinisme, ketaatan anggaran, bottleneck-first (tidak lebih dari yang menutup titik sempit), peringkat, validitas usulan.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { World, Zone } from "./jenis.ts";
import { usulkanProyek, usulanKeProyek, besaranUntukKapasitas, skorUsulan, BENIH_USULAN, JARAK_MIN_USULAN_KM } from "./usulan.ts";
import { hasilSistem, masukanDariDunia } from "./hasil-sistem.ts";
import { AMBANG_PELUANG_LAYAK, tentukanRekomendasi } from "./ketidakpastian.ts";
import { cariTemplat, TEMPLAT_RUMAH_SAKIT } from "./templat-proyek.ts";
import { cekProyekUmum, simulasiSistem, belanjaTahunan, tambahKapasitas } from "./proyek-umum.ts";
import { duniaMini } from "./fixture.ts";
import { haversineKm } from "./rumus.ts";
import { dekat } from "./uji-bantu.ts";

const dunia = duniaMini();
/** dunia padat: penduduk dikali 40 agar rumah sakit, pasar, air bersih menjadi relevan */
const duniaPadat = (): World => ({ ...dunia, zones: dunia.zones.map((z: Zone) => ({ ...z, penduduk: z.penduduk * 40 })) });
const K = { tahunAwal: 2026, horizon: 25 };

test("usulkanProyek: deterministik (dua panggilan identik), peringkat berurutan, skor menurun", () => {
  const w = duniaPadat();
  const a = usulkanProyek({ world: w }, K, { anggaranTahunan: 200, tahun: 2027, n: 10 });
  const b = usulkanProyek({ world: w }, K, { anggaranTahunan: 200, tahun: 2027, n: 10 });
  assert.deepEqual(a, b);
  assert.ok(a.length > 0 && a.length <= 10);
  a.forEach((u, i) => assert.equal(u.peringkat, i + 1));
  for (let i = 1; i < a.length; i++) assert.ok(a[i - 1].skor >= a[i].skor - 1e-12);
  for (const u of a) {
    assert.ok(u.alasan.length >= 3 && u.alasan.every(x => x.length > 10));
    assert.ok(u.rasioManfaatBiaya.p10 <= u.rasioManfaatBiaya.p50 + 1e-9 && u.rasioManfaatBiaya.p50 <= u.rasioManfaatBiaya.p90 + 1e-9);
    assert.equal(u.taatAnggaran, true);
  }
});

test("usulkanProyek: usulan memuat banyak templat dan setiap usulan lolos cekProyekUmum", () => {
  const w = duniaPadat();
  const a = usulkanProyek({ world: w }, K, { anggaranTahunan: 400, tahun: 2027, n: 40 });
  const templat = new Set(a.map(u => u.templatId));
  assert.ok(templat.size >= 3, `templat: ${[...templat].join(",")}`);
  for (const u of a) {
    const t = cariTemplat(u.templatId)!;
    const p = usulanKeProyek(u);
    assert.equal(cekProyekUmum(t, p).ok, true, `${u.templatId}/${u.aksiId}: ${cekProyekUmum(t, p).galat.join(";")}`);
  }
});

test("usulkanProyek taat anggaran tahunan (biaya÷durasi ≤ batas, juga bila ada proyek terpasang) dan membuang yang tak muat", () => {
  const w = duniaPadat();
  for (const batas of [5, 20, 60]) {
    const a = usulkanProyek({ world: w }, K, { anggaranTahunan: batas, tahun: 2027, n: 40 });
    for (const u of a) { assert.ok(u.biayaMiliar / u.durasiTahun <= batas + 1e-9, `${u.templatId}/${u.aksiId} ${u.biayaMiliar}/${u.durasiTahun} > ${batas}`); }
  }
  assert.deepEqual(usulkanProyek({ world: w }, K, { anggaranTahunan: 0, tahun: 2027, n: 10 }), []);
  // anggaran per tahun: 2027 nol, 2028 besar ⇒ proyek mulai 2027 dengan durasi ≥ 1 tidak muat
  assert.deepEqual(usulkanProyek({ world: w }, K, { anggaranTahunan: { 2026: 0, 2028: 500 }, tahun: 2027, n: 10 }), []);
  // proyek terpasang memakai habis anggaran 2027
  const t = TEMPLAT_RUMAH_SAKIT;
  const terpasang = [{ id: "x", nama: "x", templatId: t.id, aksiId: t.aksi[0].id, besaran: 50, biayaMiliar: 100, statusBiaya: "asumsi" as const, tahunMulai: 2027, durasiTahun: 1, lon: 110.1, lat: -7, }];
  assert.deepEqual(belanjaTahunan(terpasang, 2026, 25)[1], 100);
  const sisa = usulkanProyek({ world: w }, { ...K, terpasang }, { anggaranTahunan: 100, tahun: 2027, n: 10 });
  assert.deepEqual(sisa, [], "anggaran habis oleh proyek terpasang");
});

test("usulkanProyek bottleneck-first: besaran menutup titik sempit sampai tahap berikutnya/permintaan, tidak lebih dari satu langkah pembulatan", () => {
  const w = duniaPadat();
  const t = cariTemplat("pelabuhan")!;
  const u = usulkanProyek({ world: w }, K, { anggaranTahunan: 1000, tahun: 2027, n: 5, templat: ["pelabuhan"] })[0];
  const m = { tahunAwal: 2026, horizon: 25, skenario: "dasar" as const };
  const s = simulasiSistem(t, [], m)[2027 - 2026 + 5];
  const aksi = t.aksi.find(x => x.id === u.aksiId)!;
  const e = aksi.efek.find(x => x.jenis === "kapasitas")!;
  assert.equal(u.titikSempitYangDisasar, s.titikSempit);
  const sasaran = Math.min(s.permintaan, s.kapasitasTahap[s.titikSempitBerikut]);
  const setelah = s.kapasitasTahap[s.titikSempit] + tambahKapasitas(e, u.besaran, e.koefisien.dasar);
  const langkah = aksi.besaranMaks > 20 ? 0.5 : 0.25;
  const satuLangkah = tambahKapasitas(e, u.besaran, e.koefisien.dasar) - tambahKapasitas(e, u.besaran - langkah, e.koefisien.dasar);
  assert.ok(setelah >= sasaran - 1e-6, "menutup sampai sasaran");
  assert.ok(setelah <= sasaran + satuLangkah + 1e-6, `tidak lebih dari satu langkah: ${setelah} vs ${sasaran}+${satuLangkah}`);
  assert.ok(u.alasan.some(x => /titik sempit berikutnya/.test(x) && /tidak lebih/.test(x)));
  // bagi templat lain yang menyasar titik sempit, alasan menyebutnya
  for (const x of usulkanProyek({ world: w }, K, { anggaranTahunan: 1000, tahun: 2027, n: 40, templat: ["rumah_sakit", "air_bersih", "pasar_rakyat"] })) {
    assert.equal(cariTemplat(x.templatId)!.aksi.find(y => y.id === x.aksiId)!.tahapSasaran, x.titikSempitYangDisasar);
    assert.ok(x.alasan.some(y => /titik sempit/.test(y)));
  }
  // kebalikan tambahKapasitas konsisten
  const d = t.aksi.find(x => x.id === "pengerukan_alur")!;
  const b = besaranUntukKapasitas(d, "alur", 100_000, 250_000)!;
  assert.ok(Math.abs(tambahKapasitas(d.efek[0], b, d.efek[0].koefisien.dasar) - 150_000) < 1, "pangkat terbalik");
  assert.equal(besaranUntukKapasitas(d, "alur", 300, 200), 0);
  assert.equal(besaranUntukKapasitas(d, "dermaga", 1, 2), null);
});

test("usulkanProyek: tidak ada usulan tanpa kesenjangan (dunia kecil ⇒ layanan_area tak diusulkan), jarak minimum antar-usulan per templat, tanpa duplikat", () => {
  const kecil = usulkanProyek({ world: dunia }, K, { anggaranTahunan: 300, tahun: 2027, n: 40, templat: ["rumah_sakit", "pasar_rakyat", "air_bersih"] });
  assert.deepEqual(kecil, [], "kapasitas tipikal templat sudah memadai bagi penduduk dunia mini");
  const w = duniaPadat();
  const a = usulkanProyek({ world: w }, K, { anggaranTahunan: 1000, tahun: 2027, n: 60 });
  const ids = a.map(u => `${u.templatId}/${u.aksiId}/${u.lokasi.zoneId}`);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of new Set(a.map(u => u.templatId))) {
    const s = a.filter(u => u.templatId === t && u.lokasi.zoneId);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) assert.ok(haversineKm(s[i].lokasi.lon, s[i].lokasi.lat, s[j].lokasi.lon, s[j].lokasi.lat) >= JARAK_MIN_USULAN_KM - 1e-9, `${t} terlalu dekat`);
  }
});

test("usulkanProyek memakai gapPp: desa dengan kesenjangan terbesar diprioritaskan, desa tanpa kesenjangan dikecualikan", () => {
  const w = duniaPadat();
  const gap: Record<string, number> = {};
  for (const z of w.zones) gap[z.id] = 0;
  const target = w.zones[20]; gap[target.id] = 80;
  const a = usulkanProyek({ world: w }, { ...K, gapPp: { kesehatan: gap } }, { anggaranTahunan: 1000, tahun: 2027, n: 10, templat: ["rumah_sakit"] });
  assert.ok(a.length >= 1 && a.every(u => u.lokasi.zoneId === target.id));
  assert.ok(a[0].alasan[0].includes("80"), "alasan memuat besar kesenjangan");
});

test("usulan menaikkan kapasitas sistem sungguhan: titik sempit target naik setelah usulan dipasang", () => {
  const w = duniaPadat();
  const a = usulkanProyek({ world: w }, K, { anggaranTahunan: 1000, tahun: 2027, n: 10, templat: ["pelabuhan"] });
  assert.equal(a.length, 1);
  const u = a[0], t = cariTemplat("pelabuhan")!;
  assert.equal(u.titikSempitYangDisasar, "alur");
  const m = { tahunAwal: 2026, horizon: 25, skenario: "dasar" as const };
  const sebelum = simulasiSistem(t, [], m).at(-1)!, sesudah = simulasiSistem(t, [usulanKeProyek(u)], m).at(-1)!;
  assert.ok(sesudah.kapasitasSistem > sebelum.kapasitasSistem);
  assert.ok(sesudah.kapasitasTahap.alur >= sebelum.kapasitasTahap.dermaga || sesudah.kapasitasSistem === Math.min(...Object.values(sesudah.kapasitasTahap)));
});

test("skorUsulan: rasio tengah × diskon peluang (penuh pada P ≥ 80%) × keselarasan titik sempit (0,5 bila tak menyasar); rapuh kalah dari kokoh", () => {
  assert.equal(AMBANG_PELUANG_LAYAK, 0.8);
  assert.equal(skorUsulan({ p50: 1.5 }, 0.8, true), 1.5); assert.equal(skorUsulan({ p50: 1.5 }, 1, true), 1.5, "P di atas ambang tidak menambah skor");
  assert.equal(skorUsulan({ p50: 1.5 }, 0.4, true), 0.75); assert.ok(dekat(skorUsulan({ p50: 1.5 }, 0.7999, true), (1.5 * 0.7999) / 0.8, 1e-12), "diskon tepat di bawah ambang");
  assert.equal(skorUsulan({ p50: 2 }, 0.9, false), 1, "tak menyasar titik sempit: separuh"); assert.equal(skorUsulan({ p50: 0 }, 1, true), 0); assert.equal(skorUsulan({ p50: 2 }, 0, true), 0, "peluang nol ⇒ skor nol");
  assert.ok(skorUsulan({ p50: 1.2 }, 0.9, true) > skorUsulan({ p50: 2.0 }, 0.3, true), "rasio tengah tinggi yang rapuh kalah dari rasio sedang yang kokoh");
});

test("setiap usulan memuat peluang, rekomendasi, keyakinan data yang konsisten dengan aturan v2 dan rumus skor; urutan = skor, lalu peluang, lalu p10", () => {
  const a = usulkanProyek({ world: duniaPadat() }, K, { anggaranTahunan: 400, tahun: 2027, n: 40 });
  assert.ok(a.length >= 5, `${a.length} usulan`);
  for (const u of a) {
    assert.ok(u.peluangRasioMinSatu >= 0 && u.peluangRasioMinSatu <= 1);
    assert.equal(u.rekomendasi, tentukanRekomendasi(u.rasioManfaatBiaya, u.peluangRasioMinSatu), `${u.templatId}/${u.aksiId}`);
    assert.ok(["rendah", "sedang", "tinggi"].includes(u.keyakinanData));
    if (cariTemplat(u.templatId)!.status === "asumsi") assert.notEqual(u.keyakinanData, "tinggi", `${u.templatId}: templat beratribut asumsi tak boleh berkeyakinan data tinggi`);
    assert.equal(u.skor, skorUsulan(u.rasioManfaatBiaya, u.peluangRasioMinSatu, !!u.titikSempitYangDisasar));
    assert.ok(u.alasan.some(x => /peluang manfaat ≥ biaya \d+(,\d+)?% \((galat baku sekitar ±\d+,\d poin persentase|selang 95%: [\d,]+–[\d,]+%) pada 400 simulasi\)/.test(x) && x.includes(`rekomendasi: ${u.rekomendasi.replace("_", " ")}`) && x.includes(`keyakinan data ${u.keyakinanData}`)), u.alasan.join(" | "));
  }
  for (let i = 1; i < a.length; i++) {
    const x = a[i - 1], y = a[i];
    assert.ok(x.skor >= y.skor); if (x.skor === y.skor) assert.ok(x.peluangRasioMinSatu >= y.peluangRasioMinSatu);
    if (x.skor === y.skor && x.peluangRasioMinSatu === y.peluangRasioMinSatu) assert.ok(x.rasioManfaatBiaya.p10 >= y.rasioManfaatBiaya.p10);
  }
});

test("angka usulan (rasio, peluang, rekomendasi, keyakinan) sama dengan keputusan mesin untuk proyek yang sama pada benih usulan: pengusul dan panel tidak dapat berbeda", () => {
  const w = duniaPadat(), t = cariTemplat("pelabuhan")!;
  const u = usulkanProyek({ world: w }, K, { anggaranTahunan: 1000, tahun: 2027, n: 1, templat: ["pelabuhan"] })[0];
  const p = usulanKeProyek(u), m0 = masukanDariDunia(w, t, p.lon, p.lat, { tahunAwal: K.tahunAwal, horizon: K.horizon, skenario: "dasar" });
  assert.equal(u.sampel, 400, "finalis dinilai ulang pada jumlah simulasi penuh (bukan saringan 120)");
  const kep = hasilSistem(w, t, [p], { ...m0, skalaPermintaan: 1 }, { sampel: u.sampel, benih: BENIH_USULAN }).keputusan;
  assert.deepEqual(u.rasioManfaatBiaya, kep.rasioManfaatBiaya); assert.equal(u.peluangRasioMinSatu, kep.peluangRasioMinSatu);
  assert.equal(u.rekomendasi, kep.rekomendasi); assert.equal(u.keyakinanData, kep.keyakinanData);
});

test("jarak minimum antar-usulan (mutan N8: 3 km → 0): desa berpenduduk besar yang berjarak kurang dari 3 km dari usulan terpilih dilewati, desa 3 km atau lebih diusulkan; dunia uji berisi desa yang rapat", () => {
  const dasar = duniaPadat();
  const z = (id: string, dLat: number, penduduk: number): Zone => ({ ...dasar.zones[0], id, nama: id, lon: 110.2, lat: -7.0 + dLat, penduduk });
  // A terbesar; B (± 1,1 km) dan C (± 2,2 km) di dalam 3 km dari A meski berpenduduk besar; D (± 11 km) dan E (± 22 km) jauh
  const zones = [z("A", 0, 90_000), z("B", 0.01, 80_000), z("C", 0.02, 70_000), z("D", 0.1, 60_000), z("E", 0.2, 50_000)];
  assert.ok(haversineKm(zones[0].lon, zones[0].lat, zones[1].lon, zones[1].lat) < 1.2 && haversineKm(zones[0].lon, zones[0].lat, zones[2].lon, zones[2].lat) < 2.3 && haversineKm(zones[0].lon, zones[0].lat, zones[3].lon, zones[3].lat) > 10);
  const u = usulkanProyek({ world: { zones } }, K, { anggaranTahunan: 1000, tahun: 2027, n: 60, templat: ["air_bersih"], sampelAkhir: 0 });
  const terpilih = new Set(u.map(x => x.lokasi.zoneId));
  assert.equal([...terpilih].sort().join(","), "A,D,E", "desa terbesar dan dua desa jauh diusulkan; B dan C (dalam 3 km dari A) dilewati (tanpa jarak minimum keduanya ikut diusulkan dan E tak kebagian)");
  const titik = u.filter(x => x.lokasi.zoneId);
  for (let i = 0; i < titik.length; i++) for (let j = i + 1; j < titik.length; j++) if (titik[i].aksiId === titik[j].aksiId) assert.ok(haversineKm(titik[i].lokasi.lon, titik[i].lokasi.lat, titik[j].lokasi.lon, titik[j].lokasi.lat) >= 3, "usulan sejenis berjarak sedikitnya 3 km");
  assert.equal(JARAK_MIN_USULAN_KM, 3, "kebijakan: jarak minimum 3 km antar-usulan sejenis");
});
