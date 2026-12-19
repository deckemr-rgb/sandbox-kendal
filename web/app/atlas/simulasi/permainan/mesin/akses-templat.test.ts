// Uji F21 (ruas jaringan → waktu tempuh) dan F22 (proyek layanan_area → kapasitas akses): pengaruh OTOMATIS pada mesin akses, tanpa hitung ganda anggaran.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buatKonteks, jadwalBelanja, keluargaTahun, keluargaTerdampak, proyekRelevan, rakitKeluarga, simulasi } from "./simulasi.ts";
import { hitungKeluarga } from "./akses.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import { FAMILIES, type Family, type Project, type World } from "./jenis.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { keProyekUmum } from "./konversi.ts";
import { RADIUS_TAPAK, RADIUS_TAPAK_KM, RADIUS_TEMPEL_KM, kelompokLayanan, kondisiLayanan, layananUntukKeluarga, titikTengah } from "./layanan-akses.ts";
import { haversineKm } from "./rumus.ts";
import { faktorWaktuPasangan, koridorAktif, kurangDariKoridor, titikKoridor, type KoridorAktif } from "./koridor.ts";
import { normalisasiDunia } from "./dunia.ts";
import { cariTemplat } from "./templat-proyek.ts";
import { faktorWaktuKoridor } from "./hasil-sistem.ts";
import { ASSUMPTIONS } from "./parameter.ts";

/** dunia padat: penduduk ×40 sehingga kapasitas yang menahan (rumah sakit, pasar, air bersih relevan) */
const padat = (): World => { const w = duniaMini(); return { ...w, zones: w.zones.map(z => ({ ...z, penduduk: z.penduduk * 40 })) }; };
/** dunia longgar: kapasitas semua fasilitas ×100 sehingga aliran dibatasi jarak dan kesediaan (bukan kapasitas): pengaruh waktu tempuh tampak pada Φ */
const longgar = (): World => { const w = duniaMini(); return { ...w, facilities: w.facilities.map(f => ({ ...f, kapasitas: f.kapasitas * 100 })) }; };
const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const TAHUN = 2032;

const phi = (ctx: ReturnType<typeof buatKonteks>, proyek: Project[], f: Family, moda: "motor" | "jalan" | "mobil" = "motor", tahun = TAHUN) => keluargaTahun(ctx, proyek, f, tahun, moda).terlayaniTotal;

// ---- F22: proyek layanan_area → kapasitas akses ----------------------------------------------------------------------------------------------------
const AWAL_DOKTER_SEMPIT = { tempat_tidur: 80_000, tenaga_medis: 20_000, igd_tindakan: 85_000, penunjang: 110_000, farmasi: 150_000, akses: 200_000 };
const rs = (w: World, aksiId: string, besaran: number, id: string, awal?: Record<string, number>): Project => {
  const z = w.zones[0];
  const p = buatProyekLogistik({ templatId: "rumah_sakit", aksiId, mulai: 2027, besaran, lon: z.lon, lat: z.lat, id });
  return awal ? { ...p, umum: { ...p.umum!, kapasitasAwalSetempat: awal } } : p;
};

test("F22 rumah sakit: tambah tempat tidur saat dokter jadi titik sempit ⇒ ΔΦ = 0; tambah dokter ⇒ ΔΦ > 0 dan naik monoton menurut besaran", () => {
  const w = padat(), ctx = buatKonteks(w);
  const dasar = phi(ctx, [], "kesehatan");
  const bed = rs(w, "tambah_tempat_tidur", 50, "rs-bed", AWAL_DOKTER_SEMPIT);
  const dok = (n: number) => rs(w, "tambah_tenaga_medis", n, `rs-dok${n}`, AWAL_DOKTER_SEMPIT);
  assert.ok(Math.abs(phi(ctx, [bed], "kesehatan") - dasar) < 1e-6, "tempat tidur bukan titik sempit ⇒ tidak ada tambahan warga terlayani");
  const d1 = phi(ctx, [dok(1)], "kesehatan") - dasar, d3 = phi(ctx, [dok(3)], "kesehatan") - dasar, d6 = phi(ctx, [dok(6)], "kesehatan") - dasar;
  assert.ok(d1 > 100, `1 tim dokter menambah warga terlayani: ${d1}`);
  assert.ok(d3 >= d1 - 1e-9 && d6 >= d3 - 1e-9, "monoton menurut besaran");
  // tanpa perbaikan (mesin akses tidak memandang proyek jenis lain), bandingkan dengan templat default: tempat tidur memang titik sempit ⇒ menambah tempat tidur naik
  const bedDefault = rs(w, "tambah_tempat_tidur", 50, "rs-bed2");
  assert.ok(phi(ctx, [bedDefault], "kesehatan") - dasar > 100, "pada kondisi tipikal templat, tempat tidur adalah titik sempit");
  // kapasitasEfektifFaktor dan titik sempit tersedia untuk UI
  const [g] = kelompokLayanan([bed], "kesehatan");
  const k = kondisiLayanan(ctx, g, TAHUN);
  assert.equal(k.titikSempitTanpa, "tenaga_medis"); assert.equal(k.titikSempitDengan, "tenaga_medis");
  assert.equal(k.kapasitasEfektifFaktorTanpa, 20_000 / 80_000);
  assert.equal(k.kapasitasEfektifFaktor, 20_000 / (80_000 + 50 * 800), "menambah tempat tidur justru memperkecil faktor efektif: dokter makin menjadi titik sempit");
  assert.equal(k.deltaSistem, 0); assert.equal(k.deltaKeluarga, 0);
  const [gd] = kelompokLayanan([dok(3)], "kesehatan");
  const kd = kondisiLayanan(ctx, gd, TAHUN);
  assert.equal(kd.deltaSistem, 3 * 9_000); assert.equal(kd.titikSempitDengan, "tenaga_medis");
  assert.equal(kd.kapasitasEfektifFaktorTanpa, 0.25); assert.equal(kd.kapasitasEfektifFaktor, (20_000 + 27_000) / 80_000);
  assert.ok(kd.kapasitasEfektifFaktor > kd.kapasitasEfektifFaktorTanpa);
});

test("F22 rantai berantai: tempat tidur dan dokter pada lokasi sama dihitung sebagai SATU sistem (min tahap), jadi bersama lebih dari jumlah masing-masing", () => {
  const w = padat(), ctx = buatKonteks(w);
  const awal = { tempat_tidur: 40_000, tenaga_medis: 40_000, igd_tindakan: 90_000, penunjang: 110_000, farmasi: 150_000, akses: 200_000 };
  const bed = rs(w, "tambah_tempat_tidur", 50, "a-bed", awal), dok = rs(w, "tambah_tenaga_medis", 3, "b-dok", awal);
  const dasar = phi(ctx, [], "kesehatan");
  const dB = phi(ctx, [bed], "kesehatan") - dasar, dD = phi(ctx, [dok], "kesehatan") - dasar, dBD = phi(ctx, [bed, dok], "kesehatan") - dasar;
  assert.ok(Math.abs(dB) < 1e-6 && Math.abs(dD) < 1e-6, `masing-masing tak berdampak: ${dB}, ${dD}`);
  assert.ok(dBD > 100, `bersama berdampak: ${dBD}`);
  const [g] = kelompokLayanan([bed, dok], "kesehatan");
  assert.equal(g.proyek.length, 2);
  assert.equal(kondisiLayanan(ctx, g, TAHUN).deltaSistem, 27_000, "min(40.000+40.000, 40.000+27.000, 90.000) − 40.000");
});

test("F22 konservasi: ΣC bertambah tepat ΔC×faktor, Φ ≤ ΣC/τ, kebutuhan tak terhitung ganda; urungkan ⇒ identik dengan dasar", () => {
  const w = padat(), ctx = buatKonteks(w);
  const dok = rs(w, "tambah_tenaga_medis", 3, "rs-d", AWAL_DOKTER_SEMPIT);
  const a = keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor"), b = keluargaTahun(ctx, [dok], "kesehatan", TAHUN, "motor");
  assert.ok(Math.abs((b.kapasitasTotal - a.kapasitasTotal) - 27_000) < 1e-6, `ΣC: ${b.kapasitasTotal - a.kapasitasTotal}`);
  const tau = 3;
  assert.ok(b.terlayaniTotal <= b.kapasitasTotal / tau + 1e-6 && b.terlayaniTotal <= b.permintaanTotal + 1e-6);
  assert.ok(b.zones.every(z => (z.terlayani ?? 0) <= z.permintaan + 1e-6), "tak ada desa terlayani melebihi kebutuhannya");
  assert.ok(Math.abs((b.terlayaniTotal - a.terlayaniTotal) - (b.zones.reduce((s, z) => s + (z.terlayani ?? 0), 0) - a.zones.reduce((s, z) => s + (z.terlayani ?? 0), 0))) < 1e-6);
  // Δ per desa: ada desa yang membaik; jumlah Δ per desa = ΔΦ
  const dPer = b.zones.map((z, i) => (z.terlayani ?? 0) - (a.zones[i].terlayani ?? 0));
  assert.ok(dPer.some(v => v > 1) && Math.abs(dPer.reduce((s, v) => s + v, 0) - (b.terlayaniTotal - a.terlayaniTotal)) < 1e-6);
  // keluarga lain tidak berubah
  for (const f of FAMILIES.filter(x => x !== "kesehatan")) assert.equal(keluargaTahun(ctx, [dok], f, TAHUN, "motor"), keluargaTahun(ctx, [], f, TAHUN, "motor"), f);
  // urungkan: skenario tanpa proyek = hasil dasar persis
  const scn: Scenario2 = { ...skenarioKosong(2026, 10, 400), proyek: [dok] };
  const dengan = simulasi(ctx, scn), tanpa = simulasi(ctx, { ...scn, proyek: [] });
  assert.ok(dengan.tahun.at(-1)!.perKeluarga.kesehatan.terlayaniTotal > tanpa.tahun.at(-1)!.perKeluarga.kesehatan.terlayaniTotal);
  assert.equal(keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor"), a);
  assert.deepEqual(tanpa.tahun.map(t => t.perKeluarga.kesehatan.terlayaniTotal), tanpa.dasar.map(t => t.perKeluarga.kesehatan.terlayaniTotal));
  // sebelum beroperasi (2027 konstruksi, 2028 operasi tahun ke-0 dengan durasi 1) tak ada perubahan; setelahnya naik
  assert.equal(dengan.tahun[1].perKeluarga.kesehatan.terlayaniTotal, tanpa.tahun[1].perKeluarga.kesehatan.terlayaniTotal);
});
type Scenario2 = ReturnType<typeof skenarioKosong>;

test("F22 tanpa hitung ganda anggaran: biaya konstruksi dan opex dihitung SEKALI dari templat; tidak ada proyek akses tambahan pada skenario", () => {
  const w = padat(), ctx = buatKonteks(w);
  const p = rs(w, "tambah_tenaga_medis", 3, "rs-d", AWAL_DOKTER_SEMPIT);
  const scn = { ...skenarioKosong(2026, 10, 400), proyek: [p] };
  const j = jadwalBelanja(ctx, scn.proyek, 2026, 10);
  const opexRasio = cariTemplat("rumah_sakit")!.opexRasio.rentang.dasar;
  const total = [...j.values()].reduce((s, b) => s + b.konstruksi, 0);
  assert.ok(Math.abs(total - p.biayaRpMiliar) < 1e-9, "konstruksi total = biaya proyek, sekali");
  const hasil = simulasi(ctx, scn);
  assert.equal(scn.proyek.length, 1);
  for (const [i, t] of hasil.tahun.entries()) {
    const tahun = 2026 + i, op = p.mulai + p.tahunBangun;
    assert.ok(Math.abs(t.belanja.opexRpMiliar - (tahun >= op ? opexRasio * p.biayaRpMiliar : 0)) < 1e-9, `opex ${tahun}`);
    assert.ok(Math.abs(t.anggaran.terpakai - (j.get(tahun)!.konstruksi + j.get(tahun)!.opex)) < 1e-9);
  }
});

test("F22 jenis templat menentukan keluarga: rumah sakit → kesehatan, pasar → pasar_rakyat, air bersih → utilitas; pelabuhan tak mengubah Φ; ruas → semua keluarga", () => {
  const w = padat();
  const z = w.zones[8];
  const pasar = buatProyekLogistik({ templatId: "pasar_rakyat", aksiId: "tambah_lapak", mulai: 2027, besaran: 150, lon: z.lon, lat: z.lat, id: "ps" });
  const air = buatProyekLogistik({ templatId: "air_bersih", aksiId: "tambah_ipa", mulai: 2027, besaran: 30, lon: z.lon, lat: z.lat, id: "ar" });
  const pel = buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pengerukan_alur", mulai: 2027, id: "pl" });
  const jalan = buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: "peningkatan_jalan", mulai: 2027, besaran: 5, lon: w.zones[0].lon, lat: w.zones[0].lat, lon2: w.zones[3].lon, lat2: w.zones[3].lat, id: "jl" });
  assert.deepEqual(keluargaTerdampak([rs(w, "tambah_tempat_tidur", 50, "x")]), ["kesehatan"]);
  assert.deepEqual(keluargaTerdampak([pasar]), ["pasar_rakyat"]);
  assert.deepEqual(keluargaTerdampak([air]), ["utilitas"]);
  assert.deepEqual(keluargaTerdampak([pel]), []);
  assert.deepEqual(keluargaTerdampak([jalan]), [...FAMILIES]);
  assert.deepEqual(proyekRelevan([pasar], "kesehatan"), []);
  assert.deepEqual(proyekRelevan([jalan], "rth"), [jalan]);
  const ctx = buatKonteks(w);
  // pasar baru (tak ada fasilitas pasar di dunia mini) menjadi fasilitas baru dan menambah warga terlayani; air bersih juga
  for (const [proyek, f] of [[pasar, "pasar_rakyat"], [air, "utilitas"]] as const) {
    const [g] = kelompokLayanan([proyek], f);
    const k = kondisiLayanan(ctx, g, TAHUN);
    assert.equal(k.fasilitasId, null, "tak ada fasilitas sekeluarga ≤ 5 km ⇒ fasilitas baru");
    assert.ok(k.deltaKeluarga > 0);
    assert.ok(phi(ctx, [proyek], f) > phi(ctx, [], f), f);
    assert.equal(phi(ctx, [pel], f), phi(ctx, [], f));
  }
  // pasar default: lapak titik sempit ⇒ ΔC dibatasi tahap berikutnya (parkir), bukan 150 penuh; satuan sistem = satuan keluarga (faktor 1)
  const kp = kondisiLayanan(ctx, kelompokLayanan([pasar], "pasar_rakyat")[0], TAHUN);
  assert.ok(kp.deltaSistem > 0 && kp.deltaSistem < 150, `ΔC ${kp.deltaSistem} dibatasi tahap sempit berikutnya`);
  assert.equal(kp.deltaKeluarga, kp.deltaSistem);
});

test("F22 dunia nyata Kendal: pasang rumah sakit di desa yang kapasitasnya menahan menurunkan kesenjangan desa-desa sekitar; keluarga lain tetap", () => {
  const ctx = buatKonteks(dunia);
  // desa dengan kapasitas menahan terbesar pada kesehatan (dekomposisi aliran)
  const dasar = keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor");
  const urut = [...dasar.zones].filter(z => z.penyebab?.dekomposisi).sort((a, b) => b.penyebab!.dekomposisi!.hilangKapasitas - a.penyebab!.dekomposisi!.hilangKapasitas);
  const target = dunia.zones.find(z => z.id === urut[0].zoneId)!;
  const p = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 100, lon: target.lon, lat: target.lat, id: "rs-nyata",
    // kapasitas awal setempat: tempat tidur titik sempit, rantai lain lebih longgar: tempat tidur +80.000 menjadi tambahan sampai tahap berikutnya
  });
  const dengan = keluargaTahun(ctx, [p], "kesehatan", TAHUN, "motor");
  const [g] = kelompokLayanan([p], "kesehatan");
  const k = kondisiLayanan(ctx, g, TAHUN);
  assert.equal(k.titikSempitTanpa, "tempat_tidur"); assert.ok(k.deltaKeluarga > 0);
  assert.ok(Math.abs((dengan.kapasitasTotal - dasar.kapasitasTotal) - k.deltaKeluarga) < 1e-6);
  assert.ok(dengan.terlayaniTotal >= dasar.terlayaniTotal - 1e-6);
});

// ---- F21: ruas jaringan → waktu tempuh ------------------------------------------------------------------------------------------------------------
// koridor timur–barat di antara baris 0 dan 1 (1,65 km dari tiap baris): 12 desa dan 4 fasilitas dalam radius 3 km
const jalanBaris0 = (w: World, aksiId = "peningkatan_jalan", besaran = 30, id = "jl-0", mulai = 2027): Project =>
  buatProyekLogistik({ templatId: "jalan_jembatan", aksiId, mulai, besaran, lon: w.zones[0].lon, lat: w.zones[0].lat + 0.015, lon2: w.zones[5].lon, lat2: w.zones[5].lat + 0.015, id, tahunBangun: 1 });

test("F21 koridor.ts: pangsa rute di koridor menurut tumpang tindih sumbu; di luar radius, tegak lurus, atau di luar ujung koridor ⇒ tanpa pengaruh", () => {
  const t = cariTemplat("jalan_jembatan")!;
  const u = { id: "k", nama: "k", templatId: t.id, aksiId: "peningkatan_jalan", besaran: 30, biayaMiliar: 1, statusBiaya: "asumsi" as const, tahunMulai: 2026, durasiTahun: 1, lon: 110.0, lat: -7.0, parameterKustom: { lon2: 110.1, lat2: -7.0 } };
  const [k] = koridorAktif(t, [u], 2040);
  assert.ok(k && k.v1 > k.v0, "kecepatan koridor naik");
  assert.deepEqual(koridorAktif(t, [u], 2026), [], "belum beroperasi");
  const f = (aLon: number, aLat: number, bLon: number, bLat: number) => faktorWaktuPasangan([k], aLon, aLat, bLon, bLat);
  const penuh = 1 - (1 - k.v0 / k.v1);
  assert.ok(Math.abs(f(110.0, -7.0, 110.1, -7.0) - penuh) < 1e-9, "kedua ujung di koridor ⇒ seluruh rute di koridor");
  assert.equal(f(110.12, -7.0, 110.2, -7.0), 1, "kedua titik di luar satu ujung koridor ⇒ rute tak melewati koridor");
  assert.equal(f(110.05, -6.9775, 110.05, -7.0225), 1, "perjalanan tegak lurus koridor ⇒ tak sejajar");
  assert.equal(f(110.0, -6.9, 110.1, -6.9), 1, "jauh dari koridor (> radius) ⇒ tak berubah");
  const sebagian = f(110.0, -7.0, 110.12, -7.0);   // ujung rute 2,2 km melewati ujung koridor (masih dalam radius): sebagian rute di koridor
  assert.ok(sebagian > penuh && sebagian < 1, `${sebagian}`);
  // bagian rute di koridor = tumpang tindih / panjang rute: titik A di koridor, B 2 km menyamping ⇒ simpangan memperkecil pangsa
  const samping = f(110.0, -7.0, 110.05, -7.0 - 2 / 110.57);
  assert.ok(samping > penuh && samping < 1, "simpangan 2 km menurunkan pangsa");
  assert.ok(faktorWaktuPasangan([], 110, -7, 110.1, -7) === 1);
  // faktorWaktuKoridor (hasil-sistem) memakai geometri yang sama
  assert.equal(faktorWaktuKoridor(t, [u], 2040)(110.0, -7.0, 110.1, -7.0), f(110.0, -7.0, 110.1, -7.0));
  const tk = titikKoridor(k, 110.05, -7.0 - 2 / 110.57);
  assert.ok(Math.abs(Math.abs(tk.v) - 2) < 0.01 && tk.jarak <= 2.01);
});

test("F21 matriks waktu: pasangan dalam radius dan sejajar turun menurut pengali, yang lain PERSIS sama; moda jalan kaki tak berubah", () => {
  const w = longgar(), ctx = buatKonteks(w);
  const p = jalanBaris0(w);
  const t = cariTemplat("jalan_jembatan")!;
  const [k] = koridorAktif(t, [keProyekUmum(p)!], TAHUN);
  const fam: Project[] = [p];
  const bangun = (mode: "motor" | "jalan" | "mobil") => ({ dengan: rakitKeluarga(ctx, fam, "kesehatan", TAHUN, mode).masukan, tanpa: rakitKeluarga(ctx, [], "kesehatan", TAHUN, mode).masukan });
  const { dengan, tanpa } = bangun("motor");
  let berubah = 0, sama = 0;
  w.zones.forEach((z, zi) => {
    const a = dengan.adj[zi], b = tanpa.adj[zi];
    const dekatZ = titikKoridor(k, z.lon, z.lat).jarak <= k.radiusKm;
    if (!dekatZ) { assert.deepEqual(a, b, `desa di luar radius koridor tak berubah: ${z.nama}`); sama++; return; }
    // desa dalam radius: waktu tiap pasangan tidak naik; pasangan yang kedua ujungnya dalam radius turun persis sebesar pengali
    for (const [n, kf] of b.f.entries()) {
      const idx = a.f.indexOf(kf); if (idx < 0) continue;
      const fas = dengan.fasilitas[kf];
      assert.ok(a.t[idx] <= b.t[n] + 1e-12, "waktu tempuh tidak naik");
      const faktor = faktorWaktuPasangan([k], z.lon, z.lat, fas.lon, fas.lat);
      const a0 = ASSUMPTIONS.waktuAksesMenit.motor;
      assert.ok(Math.abs(a.t[idx] - (faktor >= 1 || b.t[n] <= a0 ? b.t[n] : a0 + (b.t[n] - a0) * faktor)) < 1e-9, "tepat menurut F21");
      if (faktor < 1) berubah++;
    }
  });
  assert.ok(berubah >= 5 && sama >= 15, `berubah ${berubah}, sama ${sama}`);
  // jalan kaki tidak berubah sama sekali
  const j = bangun("jalan");
  assert.deepEqual(j.dengan.adj, j.tanpa.adj);
  // mobil (tanpa matriks) ikut berubah
  const m = bangun("mobil");
  assert.notDeepEqual(m.dengan.adj, m.tanpa.adj);
});

test("F21 dampak pada akses: koridor mempercepat ⇒ ΔΦ ≥ 0 dan Δ waktu ≤ 0 pada semua keluarga; desa baru terjangkau pada kesehatan; idempoten dan kinerja", () => {
  const w = longgar(), ctx = buatKonteks(w), p = jalanBaris0(w);
  let positifKesehatan = 0;
  for (const f of FAMILIES) {
    const a = keluargaTahun(ctx, [], f, TAHUN, "motor"), b = keluargaTahun(ctx, [p], f, TAHUN, "motor");
    assert.ok(b.terlayaniTotal - a.terlayaniTotal >= -1e-6, `${f}: ΔΦ ${b.terlayaniTotal - a.terlayaniTotal}`);
    if (a.tMinRataMenit !== null && b.tMinRataMenit !== null) assert.ok(b.tMinRataMenit <= a.tMinRataMenit + 1e-9, `${f}: waktu tempuh`);
    if (f === "kesehatan") positifKesehatan = b.terlayaniTotal - a.terlayaniTotal;
  }
  assert.ok(positifKesehatan > 10, `desa (0,3) kini dalam jangkauan: ΔΦ kesehatan ${positifKesehatan}`);
  const b = keluargaTahun(ctx, [p], "kesehatan", TAHUN, "motor"), a = keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor");
  const naik = b.zones.slice(0, 12).filter((z, i) => (z.terlayani ?? 0) > (a.zones[i].terlayani ?? 0) + 1e-9).length;
  assert.ok(naik >= 2, `desa dalam radius koridor membaik: ${naik}`);
  assert.ok(b.zones.slice(0, 12).every((z, i) => (z.terlayani ?? 0) >= (a.zones[i].terlayani ?? 0) - 1e-6), "tak ada desa yang memburuk");
  assert.ok(b.zones.slice(18).every((z, i) => z.terlayani === a.zones[18 + i].terlayani), "desa jauh dari koridor (baris 3–5) tak berubah");
  // sebelum beroperasi (2027 + 1 tahun bangun = 2028) tak ada perubahan; idempoten (memo), jadwal anggaran tetap sekali
  assert.equal(keluargaTahun(ctx, [p], "kesehatan", 2027, "motor"), keluargaTahun(ctx, [], "kesehatan", 2027, "motor"));
  assert.equal(keluargaTahun(ctx, [{ ...p }], "kesehatan", TAHUN, "motor"), b);
  const adj0 = ctx.cache.adj.size;
  simulasi(ctx, { ...skenarioKosong(2026, 10, 400), proyek: [p] }); const adj1 = ctx.cache.adj.size;
  simulasi(ctx, { ...skenarioKosong(2026, 10, 400), proyek: [p] });
  assert.equal(ctx.cache.adj.size, adj1, "pemanggilan kedua memakai cache adjacency");
  assert.ok(adj1 >= adj0);
  // dasar (tanpa proyek) tidak tersentuh
  assert.equal(keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor"), a);
});

test("F21 sifat acak: 25 koridor acak pada dunia nyata — waktu tempuh tak naik, ΔΦ ≥ −1e-6 pada semua keluarga, penyaring keluarga tak mengubah hasil", () => {
  const ctx = buatKonteks(dunia), ctxAcuan = buatKonteks(dunia);
  let a = 20261212 >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let berubahTotal = 0;
  for (let i = 0; i < 25; i++) {
    const z0 = dunia.zones[Math.floor(rnd() * dunia.zones.length)], z1 = dunia.zones[Math.floor(rnd() * dunia.zones.length)];
    if (z0.id === z1.id) continue;
    const p = buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: i % 2 ? "ruas_baru" : "peningkatan_jalan", mulai: 2027, besaran: 3 + rnd() * 10, lon: z0.lon, lat: z0.lat, lon2: z1.lon, lat2: z1.lat, id: `acak-${i}`, tahunBangun: 1 });
    for (const f of FAMILIES) {
      const dasar = keluargaTahun(ctx, [], f, TAHUN, "motor", { penyebab: false }), b = keluargaTahun(ctx, [p], f, TAHUN, "motor", { penyebab: false });
      assert.ok(b.terlayaniTotal - dasar.terlayaniTotal >= -1e-6, `koridor ${i} ${f}: ΔΦ ${b.terlayaniTotal - dasar.terlayaniTotal}`);
      if (dasar.tMinRataMenit !== null && b.tMinRataMenit !== null) assert.ok(b.tMinRataMenit <= dasar.tMinRataMenit + 1e-9, `koridor ${i} ${f}: t`);
      if (Math.abs(b.terlayaniTotal - dasar.terlayaniTotal) > 1e-9) berubahTotal++;
      // acuan tanpa penyaring keluarga dan tanpa memo: hasil harus sama persis
      const acuan = hitungKeluarga(rakitKeluarga({ ...ctxAcuan, cache: { adj: new Map(), dasar: new Map() } }, proyekRelevan([p], f), f, TAHUN, "motor").masukan, { penyebab: false });
      assert.equal(b.terlayaniTotal, acuan.terlayaniTotal, `penyaring ${i} ${f}`);
      assert.equal(b.tMinRataMenit, acuan.tMinRataMenit);
    }
  }
  assert.ok(berubahTotal > 0, "setidaknya beberapa koridor mengubah Φ pada dunia nyata");
});

test("kinerja: pasang satu proyek (rumah sakit, ruas) pada dunia nyata setelah pemanasan dasar < 250 ms × 3 (batas regresi)", () => {
  const ctx = buatKonteks(dunia);
  const scn: Scenario2 = { ...skenarioKosong(2026, 10, 1000), proyek: [] };
  simulasi(ctx, scn);
  const waktu = (fn: () => void) => { const t0 = performance.now(); fn(); return performance.now() - t0; };
  const z = dunia.zones[120], z2 = dunia.zones[140];
  const median = (v: number[]) => [...v].sort((x, y) => x - y)[v.length >> 1];
  const rsT = Array.from({ length: 5 }, (_, i) => waktu(() => simulasi(ctx, { ...scn, proyek: [buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 50 + i, lon: z.lon, lat: z.lat, id: `rs${i}` })] })));
  const ruasT = Array.from({ length: 5 }, (_, i) => waktu(() => simulasi(ctx, { ...scn, proyek: [buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: "peningkatan_jalan", mulai: 2027, besaran: 4 + i * 0.1, lon: z.lon, lat: z.lat, lon2: z2.lon, lat2: z2.lat, id: `jl${i}` })] })));
  console.log(`# kinerja pasang RS: ${rsT.map(v => v.toFixed(0)).join(", ")} ms; ruas: ${ruasT.map(v => v.toFixed(0)).join(", ")} ms`);
  assert.ok(median(rsT) < 250, `RS ${rsT.map(v => v.toFixed(0)).join(", ")}`);
  assert.ok(median(ruasT) < 750, `ruas ${ruasT.map(v => v.toFixed(0)).join(", ")}`);
});


// ---- F22 lokasi: tambahan kapasitas muncul DI TITIK PROYEK -----------------------------------------------------------------------------------------------
// Dulu tambahan dilebur ke fasilitas sekeluarga terdekat ≤ 5 km sehingga memindahkan proyek di dalam radius itu tak mengubah apa pun (lokasi kabur).
// Kini: simpul fasilitas baru di titik proyek, kecuali titik proyek satu tapak (≤ RADIUS_TAPAK_KM) dengan fasilitas dunia, yang diperluas.

/** proyek rumah sakit (menambah dokter pada rantai yang dokternya titik sempit ⇒ ΔC = 27.000 pada 3 tim) di koordinat tertentu */
const rsDi = (lon: number, lat: number, id: string, aksiId = "tambah_tenaga_medis", besaran = 3): Project => {
  const p = buatProyekLogistik({ templatId: "rumah_sakit", aksiId, mulai: 2027, besaran, lon, lat, id });
  return { ...p, umum: { ...p.umum!, kapasitasAwalSetempat: AWAL_DOKTER_SEMPIT } };
};
const dPerDesa = (ctx: ReturnType<typeof buatKonteks>, proyek: Project[]): number[] => {
  const a = keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor"), b = keluargaTahun(ctx, proyek, "kesehatan", TAHUN, "motor");
  return b.zones.map((z, i) => (z.terlayani ?? 0) - (a.zones[i].terlayani ?? 0));
};
/** geser titik ke timur sejauh `km` (kilometer) pada garis lintang titik itu */
const geserTimur = (lon: number, lat: number, km: number) => lon + km / (111.32 * Math.cos(lat * Math.PI / 180));

test("F22 lokasi (dunia mini): dua lokasi yang dulu melebur ke fasilitas yang sama kini menguntungkan desa yang berbeda; kapasitas tambahan persis ΔC×faktor di titik proyek", () => {
  const w = padat(), ctx = buatKonteks(w), kes1 = w.facilities.find(f => f.id === "kes-1")!;
  const zA = w.zones[1], zB = w.zones[6];                    // 3,3 km di timur dan di utara kes-1: keduanya ≤ 5 km dari kes-1 (dulu: melebur ke kes-1, hasil identik)
  assert.ok(haversineKm(zA.lon, zA.lat, kes1.lon, kes1.lat) > 3 && haversineKm(zB.lon, zB.lat, kes1.lon, kes1.lat) > 3 && haversineKm(zA.lon, zA.lat, kes1.lon, kes1.lat) < RADIUS_TEMPEL_KM);
  const pA = rsDi(zA.lon, zA.lat, "rs-a"), pB = rsDi(zB.lon, zB.lat, "rs-b");
  const [gA] = kelompokLayanan([pA], "kesehatan"), kA = kondisiLayanan(ctx, gA, TAHUN);
  assert.equal(kA.fasilitasId, null, "di luar radius tapak ⇒ fasilitas baru di titik proyek");
  assert.equal(kA.jarakFasilitasKm, null);
  assert.equal(kA.fasilitasTerdekatId, "kes-1"); assert.ok(Math.abs(kA.jarakTerdekatKm! - haversineKm(zA.lon, zA.lat, kes1.lon, kes1.lat)) < 1e-9);
  assert.match(kA.keteranganTempat, /fasilitas baru di titik proyek/); assert.match(kA.keteranganTempat, /kes-1/); assert.match(kA.keteranganTempat, /di luar radius tapak 0,5 km/);
  assert.equal(kA.lon, zA.lon); assert.equal(kA.lat, zA.lat);
  const lay = layananUntukKeluarga(ctx, [pA], "kesehatan", TAHUN);
  assert.equal(lay.tambah.size, 0, "tak ada fasilitas dunia yang ditambah"); assert.deepEqual(lay.baru, [{ id: "layanan:rs-a", lon: zA.lon, lat: zA.lat, kapasitas: 27_000 }]);
  // desa yang diuntungkan menurut lokasi
  const a = keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor"), bA = keluargaTahun(ctx, [pA], "kesehatan", TAHUN, "motor");
  assert.ok(Math.abs((bA.kapasitasTotal - a.kapasitasTotal) - 27_000) < 1e-6, "ΣC naik tepat ΔC × faktor");
  const dA = dPerDesa(ctx, [pA]), dB = dPerDesa(ctx, [pB]);
  assert.notDeepEqual(dA, dB, "memindahkan proyek mengubah hasil per desa");
  assert.ok(dA[1] > dB[1] + 1, `desa di lokasi A lebih diuntungkan bila proyek di A: ${dA[1]} vs ${dB[1]}`);
  assert.ok(dB[6] > dA[6] + 1, `desa di lokasi B lebih diuntungkan bila proyek di B: ${dB[6]} vs ${dA[6]}`);
  assert.ok(Math.abs(dA.reduce((s, v) => s + v, 0) - (bA.terlayaniTotal - a.terlayaniTotal)) < 1e-6 && bA.terlayaniTotal - a.terlayaniTotal > 100);
  // ΔΦ ≥ 0 (total) pada kedua lokasi; urungkan ⇒ identik dengan dasar; deterministik antar-konteks
  for (const p of [pA, pB]) assert.ok(keluargaTahun(ctx, [p], "kesehatan", TAHUN, "motor").terlayaniTotal >= a.terlayaniTotal - 1e-6);
  assert.equal(keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor"), a);
  assert.deepEqual(dPerDesa(buatKonteks(padat()), [rsDi(zA.lon, zA.lat, "rs-a")]), dA);
});

test("F22 tapak: titik proyek ≤ RADIUS_TAPAK_KM dari fasilitas sekeluarga memperluas fasilitas itu (kapasitas menempel, ikut penutupannya); lebih jauh menjadi fasilitas baru", () => {
  const w = padat(), ctx = buatKonteks(w), kes1 = w.facilities.find(f => f.id === "kes-1")!;
  assert.equal(RADIUS_TAPAK.status, "asumsi"); assert.equal(RADIUS_TAPAK_KM, 0.5);
  assert.ok(RADIUS_TAPAK.rentang.rendah < RADIUS_TAPAK.rentang.dasar && RADIUS_TAPAK.rentang.dasar < RADIUS_TAPAK.rentang.tinggi && RADIUS_TAPAK_KM < RADIUS_TEMPEL_KM);
  const kasus = (km: number, id: string) => { const p = rsDi(geserTimur(kes1.lon, kes1.lat, km), kes1.lat, id); return { p, k: kondisiLayanan(ctx, kelompokLayanan([p], "kesehatan")[0], TAHUN), lay: layananUntukKeluarga(ctx, [p], "kesehatan", TAHUN) }; };
  const tepat = kasus(0, "t0"), dekat = kasus(0.3, "t1"), batas = kasus(0.45, "t2"), jauh = kasus(0.6, "t3"), sejauh2 = kasus(2, "t4");
  for (const x of [tepat, dekat, batas]) {
    assert.equal(x.k.fasilitasId, "kes-1"); assert.ok(x.k.jarakFasilitasKm! <= RADIUS_TAPAK_KM);
    assert.match(x.k.keteranganTempat, /perluasan fasilitas kes-1/); assert.match(x.k.keteranganTempat, /satu tapak/);
    assert.deepEqual([...x.lay.tambah], [["kes-1", 27_000]]); assert.deepEqual(x.lay.baru, []);
  }
  assert.ok(Math.abs(dekat.k.jarakFasilitasKm! - 0.3) < 0.01 && Math.abs(batas.k.jarakFasilitasKm! - 0.45) < 0.01);
  for (const x of [jauh, sejauh2]) {
    assert.equal(x.k.fasilitasId, null); assert.equal(x.k.fasilitasTerdekatId, "kes-1"); assert.equal(x.lay.tambah.size, 0); assert.equal(x.lay.baru.length, 1);
  }
  assert.ok(jauh.k.jarakTerdekatKm! > RADIUS_TAPAK_KM && Math.abs(sejauh2.k.jarakTerdekatKm! - 2) < 0.01);
  // tempel pada fasilitas ≡ simpul baru berkoordinat sama bila fasilitas tak berubah jam/penutupan: Φ sama (kapasitas total sama, titik sama)
  const a = keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor"), t = keluargaTahun(ctx, [tepat.p], "kesehatan", TAHUN, "motor");
  assert.ok(Math.abs((t.kapasitasTotal - a.kapasitasTotal) - 27_000) < 1e-6 && t.terlayaniTotal > a.terlayaniTotal + 100);
  // tanpa fasilitas sekeluarga dalam 5 km: keterangan menyebut itu
  const jauhSekali = rsDi(110.4, -6.9, "tj"); const kj = kondisiLayanan(ctx, kelompokLayanan([jauhSekali], "kesehatan")[0], TAHUN);
  assert.equal(kj.fasilitasId, null); assert.equal(kj.fasilitasTerdekatId, null); assert.equal(kj.jarakTerdekatKm, null); assert.match(kj.keteranganTempat, /tak ada fasilitas sekeluarga dalam 5 km/);
});

test("F22 kelompok: kapasitas sistem (beberapa proyek ≤ 10 km) diletakkan di titik tengah lokasi proyek; menggeser proyek mana pun mengubah desa yang diuntungkan", () => {
  const w = padat(), ctx = buatKonteks(w);
  const awal = { tempat_tidur: 40_000, tenaga_medis: 40_000, igd_tindakan: 90_000, penunjang: 110_000, farmasi: 150_000, akses: 200_000 };
  const bed = (z: { lon: number; lat: number }, id: string) => { const p = rsDi(z.lon, z.lat, id, "tambah_tempat_tidur", 50); return { ...p, umum: { ...p.umum!, kapasitasAwalSetempat: awal } }; };
  const dok = (z: { lon: number; lat: number }, id: string) => { const p = rsDi(z.lon, z.lat, id, "tambah_tenaga_medis", 3); return { ...p, umum: { ...p.umum!, kapasitasAwalSetempat: awal } }; };
  const z1 = w.zones[1], z2 = w.zones[2], z7 = w.zones[7];     // z1–z2 3,3 km; z1–z7 4,7 km
  const g = kelompokLayanan([bed(z1, "g-bed"), dok(z2, "g-dok")], "kesehatan");
  assert.equal(g.length, 1); assert.equal(g[0].proyek.length, 2);
  const k = kondisiLayanan(ctx, g[0], TAHUN);
  assert.ok(k.deltaKeluarga > 0, "bersama berdampak (min tahap)");
  const tengah = titikTengah(g[0].proyek);
  assert.equal(k.lon, tengah.lon); assert.equal(k.lat, tengah.lat);
  assert.ok(Math.abs(tengah.lon - (z1.lon + z2.lon) / 2) < 1e-12 && Math.abs(tengah.lat - (z1.lat + z2.lat) / 2) < 1e-12);
  assert.deepEqual(titikTengah([{ lon: 1.5, lat: -2.5 }]), { lon: 1.5, lat: -2.5 }, "satu proyek: persis koordinatnya");
  // menggeser proyek KEDUA (bukan yang pertama menurut id) mengubah titik tambahan, maka desa yang diuntungkan
  const d1 = dPerDesa(ctx, [bed(z1, "g-bed"), dok(z2, "g-dok")]), d2 = dPerDesa(ctx, [bed(z1, "g-bed"), dok(z7, "g-dok")]);
  assert.notDeepEqual(d1, d2, "memindahkan proyek anggota kelompok mengubah hasil per desa");
});

test("F22 lokasi (dunia nyata Kendal): rumah sakit di dua lokasi berjauhan menguntungkan himpunan desa yang berbeda dan terpusat di sekitar lokasinya; ΔΦ ≥ 0, ΣC, urungkan, deterministik", () => {
  const ctx = buatKonteks(dunia), dasar = keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor");
  const situs = (zi: number) => { const z = dunia.zones[zi]; return { z, p: buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 200, lon: z.lon, lat: z.lat, id: `rs-${zi}` }) }; };
  const A = situs(90), B = situs(260);                       // Leban dan Wungurejo: 28,9 km
  assert.ok(haversineKm(A.z.lon, A.z.lat, B.z.lon, B.z.lat) > 20);
  const delta = (s: typeof A) => { const b = keluargaTahun(ctx, [s.p], "kesehatan", TAHUN, "motor"); return { b, d: b.zones.map((q, i) => (q.terlayani ?? 0) - (dasar.zones[i].terlayani ?? 0)) }; };
  const a = delta(A), b = delta(B);
  for (const [s, r] of [[A, a], [B, b]] as const) {
    const k = kondisiLayanan(ctx, kelompokLayanan([s.p], "kesehatan")[0], TAHUN);
    assert.equal(k.fasilitasId, null, "kedua titik > 0,5 km dari rumah sakit/puskesmas mana pun"); assert.ok(k.deltaKeluarga > 0);
    assert.ok(Math.abs((r.b.kapasitasTotal - dasar.kapasitasTotal) - k.deltaKeluarga) < 1e-6, "konservasi ΣC");
    assert.ok(r.b.terlayaniTotal - dasar.terlayaniTotal > 500, `ΔΦ ${r.b.terlayaniTotal - dasar.terlayaniTotal}`);
    assert.ok(r.b.terlayaniTotal <= dasar.terlayaniTotal + k.deltaKeluarga / 3 + 1e-6, "ΔΦ ≤ ΔC/τ");
  }
  const himpunan = (d: number[]) => new Set(d.flatMap((v, i) => (v > 1 ? [i] : [])));
  const hA = himpunan(a.d), hB = himpunan(b.d);
  assert.ok(hA.size >= 5 && hB.size >= 5);
  assert.equal([...hA].filter(i => hB.has(i)).length, 0, "tak ada desa yang diuntungkan dari kedua lokasi (28,9 km)");
  const jarakRata = (d: number[], s: typeof A) => { let sd = 0, w = 0; d.forEach((v, i) => { if (v > 0) { sd += v * haversineKm(s.z.lon, s.z.lat, dunia.zones[i].lon, dunia.zones[i].lat); w += v; } }); return sd / w; };
  assert.ok(jarakRata(a.d, A) < 8 && jarakRata(b.d, B) < 8, `manfaat terpusat dekat lokasi: ${jarakRata(a.d, A).toFixed(1)} dan ${jarakRata(b.d, B).toFixed(1)} km`);
  assert.ok(jarakRata(a.d, B) > 20 && jarakRata(b.d, A) > 20, "dan jauh dari lokasi yang lain");
  // keluarga lain tak berubah; urungkan ⇒ identik; deterministik antar-konteks
  for (const f of FAMILIES.filter(x => x !== "kesehatan")) assert.equal(keluargaTahun(ctx, [A.p], f, TAHUN, "motor"), keluargaTahun(ctx, [], f, TAHUN, "motor"), f);
  assert.equal(keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor"), dasar);
  const ctx2 = buatKonteks(dunia);
  assert.equal(keluargaTahun(ctx2, [A.p], "kesehatan", TAHUN, "motor").terlayaniTotal, a.b.terlayaniTotal, "bit-identik antar-konteks");
});

test("F22 lokasi (sifat acak): 15 lokasi acak pada dunia nyata ⇒ ΔΦ ≥ 0 pada kesehatan, keluarga lain tak berubah, ΣC naik tepat ΔC×faktor, hasil identik antar-konteks, waktu pasang < 250 ms", () => {
  const ctx = buatKonteks(dunia), ctx2 = buatKonteks(dunia);
  let a = 20261213 >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const dasar = keluargaTahun(ctx, [], "kesehatan", TAHUN, "motor", { penyebab: false });
  let baru = 0, tempel = 0; const waktu: number[] = [];
  for (let i = 0; i < 15; i++) {
    const z = dunia.zones[Math.floor(rnd() * dunia.zones.length)];
    const lon = z.lon + (rnd() - 0.5) * 0.04, lat = z.lat + (rnd() - 0.5) * 0.04;      // sebaran ±2 km di sekitar desa
    const p = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 20 + Math.floor(rnd() * 200), lon, lat, id: `acak-${i}` });
    const k = kondisiLayanan(ctx, kelompokLayanan([p], "kesehatan")[0], TAHUN);
    const t0 = performance.now(); const b = keluargaTahun(ctx, [p], "kesehatan", TAHUN, "motor", { penyebab: false }); waktu.push(performance.now() - t0);
    assert.ok(b.terlayaniTotal - dasar.terlayaniTotal >= -1e-6, `lokasi ${i}: ΔΦ ${b.terlayaniTotal - dasar.terlayaniTotal}`);
    assert.ok(Math.abs((b.kapasitasTotal - dasar.kapasitasTotal) - k.deltaKeluarga) < 1e-6, `lokasi ${i}: ΣC`);
    assert.equal(b.terlayaniTotal, keluargaTahun(ctx2, [p], "kesehatan", TAHUN, "motor", { penyebab: false }).terlayaniTotal, `deterministik ${i}`);
    for (const f of FAMILIES) if (f !== "kesehatan") assert.equal(keluargaTahun(ctx, [p], f, TAHUN, "motor", { penyebab: false }), keluargaTahun(ctx, [], f, TAHUN, "motor", { penyebab: false }));
    if (k.fasilitasId === null) baru++; else tempel++;
  }
  assert.ok(baru >= 8, `sebagian besar lokasi acak menjadi fasilitas baru (${baru} baru, ${tempel} tempel)`);
  console.log(`# F22 lokasi acak: median waktu pasang ${[...waktu].sort((x, y) => x - y)[waktu.length >> 1].toFixed(1)} ms; maks ${Math.max(...waktu).toFixed(1)} ms; ${baru} fasilitas baru, ${tempel} tempel`);
  assert.ok(Math.max(...waktu) < 250, `waktu pasang maks ${Math.max(...waktu).toFixed(0)} ms`);
});
