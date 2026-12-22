// Uji pemuat dunia: penyaringan sumber, pembersihan nama, penggabungan ganda, dan pemetaan ulang matriks waktu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AMBANG_DATA_KURANG, AMBANG_TITIK_ARTEFAK, ATRIBUT_FASILITAS, ATURAN_NAMA, bersihkanNama, dataKeluarga, daftarKeluargaDataKurang, keluargaUntukRataRata, ringkasanData, statusAtribut, JARAK_GANDA_M, kelompokGanda, namaGenerik, namaSama, normalisasiDunia, saringSumber, type DuniaBerkas, type FasilitasBerkas } from "./dunia.ts";
import { haversineKm } from "./rumus.ts";
import { FAMILIES, type Family, type Facility, type Zone } from "./jenis.ts";

const berkasNyata = (): DuniaBerkas => JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8"));
const normal = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");

const fas = (id: string, nama: string, family: Family, lon: number, lat: number, zoneId = "z1"): FasilitasBerkas => ({ id, nama, family, lon, lat, zoneId });
const zona = (id: string, lon: number, lat: number): Zone => ({ id, nama: id, kecamatanId: "k", kecamatan: "K", lon, lat, penduduk: 1000, statusPenduduk: "diestimasi" });
// 1° lintang ≈ 111,32 km ⇒ 0,001° ≈ 111 m
const GESER = 0.001;

test("nama kosong atau generik tidak pernah dianggap sama; nama bermakna yang identik atau termuat dianggap sama", () => {
  for (const g of ["(tanpa nama)", "Tanpa nama", "", "   ", "(praktik perorangan; nama tidak disimpan)", "Pasar", "Masjid", "SD"]) assert.ok(namaGenerik(g), `"${g}" seharusnya generik`);
  assert.equal(namaSama("(tanpa nama)", "(tanpa nama)"), false);
  assert.equal(namaSama("", ""), false);
  assert.equal(namaSama("(praktik perorangan; nama tidak disimpan)", "(praktik perorangan; nama tidak disimpan)"), false);
  assert.ok(namaSama("SMA N 1 Boja", "SMAN 1 Boja"));
  assert.ok(namaSama("Terminal Sukorejo", "terminal  sukorejo"));
  assert.ok(namaSama("PMI Kabupaten Kendal", "POSKO PMI Kabupaten Kendal"));
  // pemuatan hanya berlaku bila nama yang lebih pendek ≥ 8 karakter dan termuat sebagai urutan kata utuh
  assert.equal(namaSama("SD 1", "SD 1 Kaliputih"), false);
  assert.equal(namaSama("Puskesmas Boja 1", "Puskesmas Boja 12"), false);
  assert.equal(namaSama("STIKES Kendal", "SMK Ngesti Widhi Husada"), false);
  assert.equal(namaSama("Kantor Kecamatan Boja", "Balai Penyuluhan KB Kecamatan Boja"), false);
});

test("penggabungan: hanya keluarga sama, jarak ≤ 300 m, dan nama sama; entri berbeda nama tetap terpisah walau berimpit", () => {
  const dekat = 0.5 * GESER, jauh = 3.5 * GESER; // ≈ 55 m dan ≈ 390 m
  const berkas: FasilitasBerkas[] = [
    fas("a1", "Puskesmas Kangkung", "kesehatan", 110.1, -7.0),
    fas("a2", "puskesmas kangkung", "kesehatan", 110.1 + dekat, -7.0),          // sama nama, 55 m ⇒ digabung
    fas("a3", "Puskesmas Kangkung", "kesehatan", 110.1 + jauh, -7.0),           // sama nama, 390 m ⇒ terpisah
    fas("b1", "STIKES Kendal", "pendidikan", 110.2, -7.0),
    fas("b2", "SMK Ngesti Widhi Husada", "pendidikan", 110.2 + 0.05 * GESER, -7.0), // berimpit, nama berbeda ⇒ terpisah
    fas("c1", "(tanpa nama)", "utilitas", 110.3, -7.0), fas("c2", "(tanpa nama)", "utilitas", 110.3 + 0.1 * GESER, -7.0), fas("c3", "", "utilitas", 110.3, -7.0),
    fas("d1", "Taman Kota Weleri", "rth", 110.4, -7.0), fas("d2", "Taman Kota Weleri", "olahraga", 110.4, -7.0),   // keluarga berbeda ⇒ terpisah
  ];
  const w = normalisasiDunia({ versi: "t", tahunDasar: 2026, zones: [zona("z1", 110.1, -7)], facilities: berkas });
  const ids = w.facilities.map(f => f.id);
  assert.deepEqual(ids, ["a1", "a3", "b1", "b2", "c1", "c2", "c3", "d1", "d2"]);
  assert.ok(w.catatan.some(c => /1 fasilitas ganda digabung/.test(c)));
});

test("rantai tidak terbentuk: setiap anggota kelompok berada ≤ 300 m dari perwakilannya", () => {
  const rantai = Array.from({ length: 6 }, (_, i) => fas(`r${i}`, "Masjid Agung Kendal", "pelayanan_sosial", 110.1 + i * 1.8 * GESER, -7.0)); // ≈200 m antar-titik
  const wakil = kelompokGanda(rantai);
  rantai.forEach((f, i) => assert.ok(1000 * haversineKm(f.lon, f.lat, rantai[wakil[i]].lon, rantai[wakil[i]].lat) <= JARAK_GANDA_M + 1e-6));
  assert.ok(new Set(wakil).size >= 2, "rantai 1 km tidak boleh runtuh menjadi satu bangunan");
});

test("penyaring: titik koordinat identik dengan ≥ 4 nama berbeda dibuang; 3 nama berbeda atau nama sama dipertahankan", () => {
  const titik = (n: number, lon: number) => Array.from({ length: n }, (_, i) => fas(`t${lon}-${i}`, `Entri ${lon} ${String.fromCharCode(65 + i)}`, "pendidikan", lon, -7.1));
  const dibuang = saringSumber([...titik(AMBANG_TITIK_ARTEFAK, 110.5), ...titik(AMBANG_TITIK_ARTEFAK - 1, 110.6),
    ...Array.from({ length: 6 }, (_, i) => fas(`s${i}`, "Masjid Al-Ikhlas Gemuh", "pelayanan_sosial", 110.7, -7.1))]);
  assert.equal(dibuang.slice(0, AMBANG_TITIK_ARTEFAK).every(x => x === "titik_artefak"), true);
  assert.equal(dibuang.slice(AMBANG_TITIK_ARTEFAK).every(x => x === null), true, "3 nama berbeda dan nama sama berulang tidak boleh dibuang");
});

test("penyaring nama: kasus yang dilaporkan peninjau dibuang, fasilitas nyata yang mirip dipertahankan", () => {
  const kasus: Array<[string, Family, string | null]> = [
    ["Garansi Kekalahan 100%", "kesehatan", "komersial"], ["Western Union", "pemerintahan", "komersial"],
    ["Rumah Dinas Ketua DPRD Kab Kendal", "pelayanan_sosial", "hunian"], ["Bekas POS 4 Bukaan", "kebencanaan", "tidak_aktif"],
    ["Perumahan Brangsong", "budaya", "hunian"], ["Perum Bancar Cluster 2", "keselamatan", "hunian"], ["Bandara Juanda Surabya", "transportasi", "luar_kendal"],
    ["Makam Wali Gembyang", "pemerintahan", "bukan_kantor"],
    // tidak boleh dibuang
    ["Perum Perhutani KPH Kendal", "pemerintahan", null], ["Griya Mumtaz Care", "kesehatan", null], ["Makam Pahlawan Kusuma Jati", "budaya", null],
    ["POS 4 Bukaan", "kebencanaan", null], ["Puskesmas Kangkung 01", "kesehatan", null], ["Apotek Daerah", "kesehatan", null], ["SMK Muhammadiyah 4 Sukorejo", "pendidikan", null],
    ["Kantor Kecamatan Boja", "pemerintahan", null], ["Masjid Agung Kendal", "pelayanan_sosial", null],
  ];
  const hasil = saringSumber(kasus.map(([nama, family], i) => ({ nama, family, lon: 110 + i * 0.01, lat: -7 })));
  kasus.forEach(([nama, , harap], i) => assert.equal(hasil[i], harap, `${nama}`));
  assert.ok(ATURAN_NAMA.every(a => a.alasan.length > 10 && a.kode.length > 0));
});

test("nama tampilan dibersihkan dari nomor telepon tanpa mengubah id; nama biasa tidak berubah", () => {
  assert.equal(bersihkanNama("Tubing Genting Adventure Park di kendal, no.hp 085642705606"), "Tubing Genting Adventure Park di kendal");
  assert.equal(bersihkanNama("Kampung Literasi & Taman Kelinci Patean, No.Hp 081901841030"), "Kampung Literasi & Taman Kelinci Patean");
  assert.equal(bersihkanNama("Klinik Sehat Telp. 0294 381 555 Kendal").includes("0294"), false);
  assert.equal(bersihkanNama("Bimbel 0812-3456-7890"), "Bimbel");
  for (const n of ["SMP Negeri 2 Taman Siswa", "SD 08 Kaliwungu", "Masjid At-Taqwa Boja", "Pasar Sukorejo 2", "Kantor Wa Ode", "Gereja Kristen Jawa Kendal"]) assert.equal(bersihkanNama(n), n);
  const w = normalisasiDunia({ versi: "t", tahunDasar: 2026, zones: [zona("z1", 110, -7)], facilities: [fas("fas-xyz:rth", "Taman Hijau, No.Hp 081901841030", "rth", 110, -7)] });
  assert.equal(w.facilities[0].id, "fas-xyz:rth");
  assert.equal(w.facilities[0].nama, "Taman Hijau");
});

test("matriks waktu dipetakan ulang benar: entri dibuang hilang, entri digabung memakai waktu terkecil, indeks mengikuti fasilitas yang tersisa", () => {
  const berkas: DuniaBerkas = {
    versi: "t", tahunDasar: 2026, zones: [zona("z1", 110.1, -7), zona("z2", 110.2, -7)],
    facilities: [
      fas("f0", "Perumahan Indah Asri", "budaya", 110.1, -7),            // dibuang (hunian) → indeks 0 lama hilang
      fas("f1", "Puskesmas Kangkung", "kesehatan", 110.1, -7),          // perwakilan
      fas("f2", "Puskesmas Kangkung", "kesehatan", 110.1 + 0.3 * GESER, -7), // digabung ke f1
      fas("f3", "Rumah Sakit Weleri", "kesehatan", 110.2, -7),
    ],
    waktu: { motor: { mode: "motor", sumber: "jaringan_jalan", rows: [{ f: [0, 1, 2, 3], t: [3, 9, 7, 20] }, { f: [2, 3], t: [11, 4] }] } },
  };
  const w = normalisasiDunia(berkas);
  assert.deepEqual(w.facilities.map(f => f.id), ["f1", "f3"]);
  const baris = w.waktu!.motor!.rows;
  assert.deepEqual(baris[0], { f: [0, 1], t: [7, 20] }, "f1 dan f2 menyatu pada waktu terkecil (7), f0 hilang");
  assert.deepEqual(baris[1], { f: [0, 1], t: [11, 4] });
});

test("dunia nyata: kasus peninjau tersaring, tidak ada fasilitas pada titik artefak, nama bebas telepon, matriks konsisten", () => {
  const berkas = berkasNyata();
  const w = normalisasiDunia(berkas);
  const adaNama = (re: RegExp) => w.facilities.some(f => re.test(f.nama));
  assert.equal(adaNama(/garansi kekalahan/i), false);
  assert.equal(adaNama(/^western union$/i), false);
  assert.equal(adaNama(/^rumah dinas/i), false);
  assert.equal(adaNama(/^bekas\s/i), false);
  assert.equal(adaNama(/temanggung/i), false);
  assert.ok(adaNama(/^Perum Perhutani KPH Kendal$/), "fasilitas nyata tidak boleh ikut terbuang");
  // titik artefak (110,259; −7,17306) kosong sepenuhnya
  assert.equal(w.facilities.filter(f => Math.abs(f.lon - 110.259) < 1e-6 && Math.abs(f.lat + 7.17306) < 1e-6).length, 0);
  // tidak ada nomor telepon tersisa pada nama
  assert.equal(w.facilities.filter(f => /\b0?8\d{9,}\b|\bno\.?\s*hp\b/i.test(f.nama)).length, 0);
  // id tak berubah: semua id hasil ada di berkas, tanpa duplikat
  const idBerkas = new Set(berkas.facilities.map(f => f.id));
  assert.equal(new Set(w.facilities.map(f => f.id)).size, w.facilities.length);
  assert.ok(w.facilities.every(f => idBerkas.has(f.id)));
  // pembersihan tercatat dengan jumlah
  const catatan = w.catatan.join("\n");
  assert.match(catatan, /Penyaringan sumber: \d+ dari 840/);
  assert.match(catatan, /fasilitas ganda digabung/);
  // matriks: setiap indeks sah, tiap baris terurut dan tanpa duplikat, waktu tidak negatif
  for (const m of Object.values(w.waktu ?? {})) for (const r of m!.rows) {
    assert.equal(r.f.length, r.t.length);
    for (let i = 0; i < r.f.length; i++) { assert.ok(r.f[i] >= 0 && r.f[i] < w.facilities.length); assert.ok(r.t[i] >= 0); if (i) assert.ok(r.f[i] > r.f[i - 1]); }
  }
});

test("dunia nyata: invarian penggabungan diperiksa dari data keluaran (bukan dari algoritma yang sama)", () => {
  const berkas = berkasNyata();
  const w = normalisasiDunia(berkas);
  // 1. nama generik tidak pernah menyatu: jumlah "(tanpa nama)" dan "(praktik perorangan…)" yang tersisa sama dengan di sumber (tak ada yang disaring aturan nama)
  const hitung = (daftar: Array<{ nama: string }>, re: RegExp) => daftar.filter(f => re.test(f.nama)).length;
  for (const re of [/^\(tanpa nama\)$/, /^\(praktik perorangan/]) assert.equal(hitung(w.facilities, re), hitung(berkas.facilities, re), String(re));
  // 2. tak ada dua fasilitas sekeluarga dalam 300 m dengan nama ternormalisasi identik dan tidak generik (semuanya harus sudah menyatu)
  const per = new Map<string, typeof w.facilities>();
  for (const f of w.facilities) per.set(f.family, [...(per.get(f.family) ?? []), f]);
  for (const daftar of per.values()) for (let i = 0; i < daftar.length; i++) for (let j = i + 1; j < daftar.length; j++) {
    const a = daftar[i], b = daftar[j];
    if (normal(a.nama).length < 8 || /^(tanpanama|praktikperorangan)/.test(normal(a.nama)) || normal(a.nama) !== normal(b.nama)) continue;
    assert.ok(1000 * haversineKm(a.lon, a.lat, b.lon, b.lat) > JARAK_GANDA_M, `"${a.nama}" ganda dalam ${Math.round(1000 * haversineKm(a.lon, a.lat, b.lon, b.lat))} m belum digabung`);
  }
  // 3. pasangan berbeda nama yang berdekatan (<30 m) tetap terpisah, termasuk contoh peninjau
  const ada = (re: RegExp) => w.facilities.find(f => re.test(f.nama));
  assert.ok(ada(/^STIKES Kendal$/) && ada(/^SMK Ngesti Widhi Husada$/));
  assert.ok(ada(/^Kantor Kecamatan Boja$/) && ada(/^Balai Penyuluhan KB Kecamatan Boja$/));
  // 4. semua penggabungan yang terjadi: entri sumber yang hilang punya pasangan sekeluarga ≤ 300 m dengan nama sama
  const idHasil = new Set(w.facilities.map(f => f.id));
  const alasan = saringSumber(berkas.facilities);
  let digabung = 0;
  berkas.facilities.forEach((f, i) => {
    if (alasan[i] !== null || idHasil.has(f.id)) return;
    digabung++;
    const mitra = w.facilities.find(g => g.family === f.family && 1000 * haversineKm(g.lon, g.lat, f.lon, f.lat) <= JARAK_GANDA_M && namaSama(g.nama, bersihkanNama(f.nama)));
    assert.ok(mitra, `"${f.nama}" hilang tanpa pasangan sah`);
  });
  assert.ok(digabung > 0 && digabung < 40, `jumlah digabung ${digabung} tak masuk akal`);
  assert.equal(berkas.facilities.length - alasan.filter(Boolean).length - digabung, w.facilities.length);
});

// ---------------------------------------------------------------------------------------------------------------------
// Penyaringan tambahan (tinjauan kualitas keluarga kecil), status per atribut, dan keluarga data kurang.

test("penyaring nama khusus keluarga: sungai/bendungan bukan utilitas, kantor desa dan sekolah bukan budaya; nama sama di keluarga lain TIDAK dibuang", () => {
  const kasus: Array<[string, Family, string | null]> = [
    ["Kali Ulo", "utilitas", "badan_air"], ["Sungai Siwangan", "utilitas", "badan_air"], ["Bendung Blimbing", "utilitas", "badan_air"], ["Waduk Sendang", "utilitas", "badan_air"],
    ["Balai Desa Pakisan", "budaya", "kantor_pemerintah_di_budaya"], ["MTS Ngargosari Sukorejo Kendal", "budaya", "sekolah_di_budaya"], ["SDN 2 Plantungan", "budaya", "sekolah_di_budaya"],
    ["Dusun Mangir Desa Nolokerto", "budaya", "nama_wilayah_di_budaya"], ["Nada Pribumi Dekorasi", "pelayanan_sosial", "komersial"],
    ["Lesehan dan pemancingan keluarga kaliterong asri", "olahraga", "komersial"], ["Bank Wakaf Mikro APIK Kaliwungu Kendal", "pendidikan", "jasa_keuangan_di_pendidikan"],
    // tidak boleh dibuang: fasilitas nyata atau keluarga lain
    ["(tanpa nama)", "utilitas", null], ["Toilet Umum Terminal Weleri", "utilitas", null], ["Kali Ulo", "budaya", null], ["Sungai Siwangan", "rth", null],
    ["Bendung Pilang", "budaya", null], ["Balai Desa Karangsari", "pemerintahan", null], ["Balai Desa Karangsari", "pelayanan_sosial", null],
    ["Masjid Agung Kendal", "budaya", null], ["Museum Kendal", "budaya", null], ["Sanggar Seni Dusun Kali", "budaya", null],
    ["Bank Sampah Sukorejo", "utilitas", null], ["Bank Darah PMI Kendal", "kesehatan", null], ["Desa Wisata Magelung", "rth", null], ["SMK Muhammadiyah 4 Sukorejo", "pendidikan", null],
    ["Waduk Kalibodri Indah", "rth", null], ["Rumah Makan Sederhana", "pelayanan_sosial", "komersial"],
  ];
  const hasil = saringSumber(kasus.map(([nama, family], i) => ({ nama, family, lon: 110 + i * 0.01, lat: -7 })));
  kasus.forEach(([nama, family, harap], i) => assert.equal(hasil[i], harap, `${nama} / ${family}`));
  for (const kode of ["badan_air", "kantor_pemerintah_di_budaya", "sekolah_di_budaya", "nama_wilayah_di_budaya", "jasa_keuangan_di_pendidikan"]) {
    const a = ATURAN_NAMA.find(x => x.kode === kode)!;
    assert.ok(a, kode); assert.ok(a.keluarga, `${kode} harus terbatas pada satu keluarga`);
  }
});

test("dunia nyata: nama yang dikeluhkan peninjau pada keluarga kecil sudah hilang; fasilitas nyata keluarga itu tetap ada; catatan menyebut nama yang dibuang", () => {
  const w = normalisasiDunia(berkasNyata());
  const nama = (family: Family) => w.facilities.filter(f => f.family === family).map(f => f.nama);
  const utilitas = nama("utilitas");
  assert.ok(!utilitas.some(n => /^(kali|sungai|bendung)/i.test(n)), `utilitas masih memuat badan air: ${utilitas.join("; ")}`);
  assert.ok(utilitas.length >= 1, "toilet umum nyata tidak ikut dibuang");
  const budaya = nama("budaya");
  assert.ok(!budaya.some(n => /balai desa pakisan|mts ngargosari|^dusun\s/i.test(n)), `budaya masih memuat: ${budaya.join("; ")}`);
  assert.ok(!w.facilities.some(f => /dekorasi|^bank wakaf mikro/i.test(f.nama)));
  assert.ok(budaya.length >= 8, "budaya nyata (museum, makam, situs) tidak terbuang");
  assert.ok(w.facilities.some(f => f.family === "pemerintahan" && /^balai desa/i.test(f.nama)), "balai desa pada keluarga pemerintahan tidak dibuang");
  const catatan = w.catatan.join("\n");
  assert.match(catatan, /Kali Ulo/); assert.match(catatan, /Balai Desa Pakisan/); assert.match(catatan, /badan_air|badan air|sungai/i);
  assert.match(catatan, /Penyaringan sumber: \d+ dari 840/);
  assert.equal(w.facilities.length, 764, "840 sumber − 65 disaring − 11 digabung");
});

test("statusAtribut: nama/koordinat teramati, keluarga diestimasi, kapasitas mengikuti isian, jam teramati hanya bila ada, waktu tempuh mengikuti sumber matriks", () => {
  const f = (statusKapasitas: Facility["statusKapasitas"], jam?: [number, number]): Pick<Facility, "statusKapasitas" | "jam"> => ({ statusKapasitas, jam });
  assert.equal(statusAtribut(f("asumsi"), "nama"), "teramati");
  assert.equal(statusAtribut(f("asumsi"), "koordinat"), "teramati");
  assert.equal(statusAtribut(f("asumsi"), "keluarga"), "diestimasi");
  assert.equal(statusAtribut(f("asumsi"), "kapasitas"), "asumsi");
  assert.equal(statusAtribut(f("teramati"), "kapasitas"), "teramati");
  assert.equal(statusAtribut(f("diestimasi"), "kapasitas"), "diestimasi");
  assert.equal(statusAtribut(f("asumsi"), "jam_buka"), "belum_tersedia");
  assert.equal(statusAtribut(f("asumsi", [8, 16]), "jam_buka"), "teramati");
  const jalan = { waktu: { mobil: { sumber: "jaringan_jalan", rows: [] } } } as never;
  const lurus = { waktu: { mobil: { sumber: "garis_lurus", rows: [] } } } as never;
  assert.equal(statusAtribut(f("asumsi"), "waktu_tempuh", jalan), "diestimasi");
  assert.equal(statusAtribut(f("asumsi"), "waktu_tempuh", lurus), "asumsi");
  assert.equal(ATRIBUT_FASILITAS.length, 6);
  assert.ok(ATRIBUT_FASILITAS.every(a => a.asal.length > 30 && a.label.length > 2));
});

test("ringkasanData: setiap atribut menjumlah ke jumlah fasilitas, status belum_tersedia/asumsi tercatat jujur, kalimat awam tanpa titik desimal", () => {
  const w = normalisasiDunia(berkasNyata());
  const r = ringkasanData(w);
  assert.equal(r.jumlahFasilitas, 764);
  for (const a of ATRIBUT_FASILITAS) {
    const h = r.perAtribut[a.atribut];
    assert.equal(h.teramati + h.diestimasi + h.asumsi + h.belum_tersedia, w.facilities.length, a.atribut);
  }
  assert.equal(r.perAtribut.kapasitas.asumsi, w.facilities.filter(f => f.statusKapasitas === "asumsi").length);
  assert.equal(r.perAtribut.kapasitas.teramati, w.facilities.filter(f => f.statusKapasitas === "teramati").length);
  assert.equal(r.perAtribut.jam_buka.teramati, w.facilities.filter(f => f.jam).length);
  assert.equal(r.perAtribut.jam_buka.belum_tersedia, w.facilities.filter(f => !f.jam).length);
  assert.equal(r.perAtribut.nama.teramati, w.facilities.length);
  assert.equal(r.penduduk.teramati + r.penduduk.diestimasi + r.penduduk.asumsi + r.penduduk.belum_tersedia, w.zones.length);
  assert.equal(r.kalimat.length, ATRIBUT_FASILITAS.length + 1);
  for (const k of r.kalimat) assert.ok(!/\d\.\d/.test(k), k);
  // pembeda dari satu label per fasilitas: dengan satu fasilitas berjam, hitungannya berubah per atribut, bukan seluruh fasilitas
  const w2 = { ...w, facilities: w.facilities.map((f, i) => i === 0 ? { ...f, jam: [8, 16] as [number, number], statusKapasitas: "teramati" as const } : f) };
  const r2 = ringkasanData(w2 as typeof w);
  assert.equal(r2.perAtribut.jam_buka.teramati, r.perAtribut.jam_buka.teramati + 1);
  assert.equal(r2.perAtribut.kapasitas.teramati, r.perAtribut.kapasitas.teramati + 1);
  assert.equal(r2.perAtribut.nama.teramati, r.perAtribut.nama.teramati);
});

test("data kurang: keluarga dengan kurang dari 5 fasilitas berkapasitas ditandai dan tidak ikut rata-rata HUD; hitungan sama di semua pemanggil", () => {
  assert.equal(AMBANG_DATA_KURANG, 5);
  const w = normalisasiDunia(berkasNyata());
  const d = dataKeluarga(w);
  const kurang = daftarKeluargaDataKurang(w).map(x => x.family).sort();
  assert.deepEqual(kurang, FAMILIES.filter(f => d[f].dataKurang && d[f].nFasilitas > 0).sort());
  assert.ok(kurang.includes("kebencanaan") && kurang.includes("utilitas"), `kebencanaan dan utilitas harus data kurang: ${kurang}`);
  const hud = keluargaUntukRataRata(w);
  for (const f of FAMILIES) assert.equal(hud.includes(f), !d[f].dataKurang, f);
  assert.ok(!hud.includes("kebencanaan") && !hud.includes("utilitas"));
  assert.ok(hud.includes("pendidikan") && hud.includes("kesehatan"));
  // batas tepat: 4 → kurang, 5 → cukup; kapasitas 0 tidak dihitung
  const mk = (n: number, kap = 100) => ({ facilities: Array.from({ length: n }, (_, i) => ({ id: `x${i}`, family: "olahraga", kapasitas: kap })) as never });
  assert.equal(dataKeluarga(mk(4)).olahraga.dataKurang, true);
  assert.equal(dataKeluarga(mk(5)).olahraga.dataKurang, false);
  assert.equal(dataKeluarga(mk(10, 0)).olahraga.dataKurang, true, "tanpa kapasitas bermakna");
  assert.match(dataKeluarga(mk(4)).olahraga.alasan!, /hanya 4 fasilitas berkapasitas/);
  assert.equal(dataKeluarga(mk(0)).olahraga.alasan, "tidak ada fasilitas pada data");
  assert.equal(daftarKeluargaDataKurang(mk(0)).length, 0, "keluarga yang memang tidak ada tidak dilaporkan sebagai data kurang");
});
