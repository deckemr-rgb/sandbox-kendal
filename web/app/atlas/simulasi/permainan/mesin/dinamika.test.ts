// Uji dinamika status quo (tinjauan: "dinamika hanya pertumbuhan seragam 0,8 %/tahun"): F3b lintasan penduduk per kecamatan dari data resmi dan F4b penyusutan kapasitas.
// Angka acuan dihitung dengan tangan/terpisah (Decimal 30 digit di luar kode), bukan dari keluaran mesin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { LAJU_KECAMATAN_BPS, PROYEKSI_KABUPATEN_BPS, SUMBER_PENDUDUK_BPS } from "./data-penduduk-bps.ts";
import {
  JALUR_PENDUDUK_BPS, PENYUSUTAN_KAPASITAS, bangunJalurPenduduk, faktorAusKapasitas, faktorPenduduk, lajuPendudukTahun, pendudukSemuaZona, pengaliPerlambatan, ringkasLajuPenduduk,
} from "./dinamika.ts";
import { ASSUMPTIONS } from "./parameter.ts";
import { pendudukTahun } from "./rumus.ts";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks, keluargaTahun, manfaat, rakitKeluarga, simulasi } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import { FAMILIES, type Assumptions, type Project } from "./jenis.ts";

const duniaNyata = () => normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const BOJA = "33.24.07", SUKOREJO = "33.24.03";
const dekat = (a: number, b: number, tol: number, pesan = "") => assert.ok(Math.abs(a - b) <= tol, `${pesan} ${a} vs ${b} (selisih ${Math.abs(a - b)})`);

// ---- data resmi yang tertanam -------------------------------------------------------------------------------------------------------

test("data BPS tertanam: 20 kecamatan sama dengan kecamatan dunia nyata, penduduk 2025 = jumlah desa per kecamatan, konsisten dengan kabupaten", () => {
  const w = duniaNyata();
  const perKec = new Map<string, number>();
  for (const z of w.zones) perKec.set(z.kecamatanId, (perKec.get(z.kecamatanId) ?? 0) + z.penduduk);
  assert.equal(LAJU_KECAMATAN_BPS.length, 20);
  assert.deepEqual([...perKec.keys()].sort(), LAJU_KECAMATAN_BPS.map(k => k.id).sort(), "id kecamatan tabel = id kecamatan dunia");
  for (const k of LAJU_KECAMATAN_BPS) dekat(perKec.get(k.id) as number, k.jiwa2025, 2, `kecamatan ${k.nama}`);
  // laju kecamatan konsisten dengan penduduk kabupaten: Σ jiwa2025/(1+laju) ≈ penduduk kabupaten 2024 resmi (selisih < 0,01 %)
  const tahun24 = LAJU_KECAMATAN_BPS.reduce((s, k) => s + k.jiwa2025 / (1 + k.lajuPersen2024_2025 / 100), 0);
  const resmi24 = PROYEKSI_KABUPATEN_BPS.find(p => p.tahun === 2024)!.jiwa;
  assert.ok(Math.abs(tahun24 / resmi24 - 1) < 1e-4, `${tahun24} vs ${resmi24}`);
  const jumlah25 = LAJU_KECAMATAN_BPS.reduce((s, k) => s + k.jiwa2025, 0);
  dekat(jumlah25, PROYEKSI_KABUPATEN_BPS.find(p => p.tahun === 2025)!.jiwa, 5, "Σ kecamatan 2025 vs kabupaten 2025");
  // heterogenitas nyata antar kecamatan (inilah yang menggantikan 0,8 % seragam)
  const laju = LAJU_KECAMATAN_BPS.map(k => k.lajuPersen2024_2025);
  assert.ok(Math.max(...laju) / Math.min(...laju) > 2, "laju terbesar lebih dari dua kali terkecil");
  // proyeksi kabupaten: deret tahun berurutan, laju melambat setiap tahun sesudah 2025
  const p = PROYEKSI_KABUPATEN_BPS;
  for (let i = 1; i < p.length; i++) assert.equal(p[i].tahun, p[i - 1].tahun + 1);
  const g = (y: number) => p.find(x => x.tahun === y)!.jiwa / p.find(x => x.tahun === y - 1)!.jiwa - 1;
  for (let y = 2027; y <= 2035; y++) assert.ok(g(y) < g(y - 1), `laju kabupaten ${y} lebih kecil dari ${y - 1}`);
});

const REKAMAN = new URL("../../../../../../data-kendal/standar/statistik/statistik-ecf8536551f68fd5/rekaman.jsonl", import.meta.url);
test("tabel tertanam = rekaman paket sumber lokal (dilewati bila folder data-kendal/ tidak ada di mesin ini)", { skip: existsSync(REKAMAN) ? false : "paket sumber lokal tidak ada" }, () => {
  const byte = readFileSync(REKAMAN);
  assert.equal(createHash("sha256").update(byte).digest("hex"), SUMBER_PENDUDUK_BPS.sha256Rekaman, "sidik rekaman berubah: jalankan ulang scripts/bangun-data-penduduk-bps.ts");
  const baris = byte.toString("utf8").split("\n").filter(Boolean).map(l => JSON.parse(l) as { kind: string; values: Record<string, number | string> });
  const kec = baris.filter(r => r.kind === "penduduk_kecamatan"), pro = baris.filter(r => r.kind === "proyeksi_penduduk_kabupaten");
  assert.equal(kec.length, LAJU_KECAMATAN_BPS.length); assert.equal(pro.length, PROYEKSI_KABUPATEN_BPS.length);
  for (const k of LAJU_KECAMATAN_BPS) {
    const r = kec.find(x => x.values.wilayah_id === k.id)!;
    assert.equal(r.values.nilai, k.jiwa2025, k.nama); assert.equal(r.values.laju_persen_2024_2025, k.lajuPersen2024_2025, k.nama); assert.equal(r.values.tahun, 2025);
  }
  for (const p of PROYEKSI_KABUPATEN_BPS) assert.equal(pro.find(x => x.values.tahun === p.tahun)!.values.nilai, p.jiwa, `proyeksi ${p.tahun}`);
});

// ---- F3b lintasan penduduk -----------------------------------------------------------------------------------------------------------

test("F3b angka tangan: pengali perlambatan 2027 = 0,92181954188 dan faktor penduduk Boja/Sukorejo (laju 1,41 %/0,66 %) 2027, 2028, 2030, 2035, 2040", () => {
  const j = JALUR_PENDUDUK_BPS;
  // g_kab(2025) = 1.076.480/1.064.810 − 1 = 0,0109597017308; g_kab(2027) = 1.098.800/1.087.810 − 1; pengali = rasio keduanya
  dekat(pengaliPerlambatan(j, 2027), 0.9218195418801202, 1e-14, "pengali 2027");
  dekat(pengaliPerlambatan(j, 2028), 0.8802144210292197, 1e-14, "pengali 2028");
  dekat(pengaliPerlambatan(j, 2035), 0.6287947109502084, 1e-14, "pengali 2035");
  assert.equal(pengaliPerlambatan(j, 2040), pengaliPerlambatan(j, 2035), "setelah tabel (asumsi) rasio ditahan");
  assert.equal(pengaliPerlambatan(j, 2020), 1, "sebelum tabel");
  dekat(lajuPendudukTahun(ASSUMPTIONS, BOJA, 2027), 0.012997655540509695, 1e-15, "laju Boja 2027 = 0,0141 × 0,92182");
  const emas: Array<[string, number, number]> = [
    [BOJA, 2027, 1.0129976555405097], [BOJA, 2028, 1.025569993083255], [BOJA, 2030, 1.0494821435873689], [BOJA, 2035, 1.102034325289888], [BOJA, 2040, 1.1517615169196156],
    [SUKOREJO, 2035, 1.0466668525548111], [SUKOREJO, 2040, 1.0685664415104203],
  ];
  for (const [kec, tahun, f] of emas) dekat(faktorPenduduk(ASSUMPTIONS, kec, tahun), f, 1e-13, `${kec} ${tahun}`);
  assert.equal(faktorPenduduk(ASSUMPTIONS, BOJA, 2026), 1, "tahun dasar = penduduk dasar");
  assert.ok(faktorPenduduk(ASSUMPTIONS, BOJA, 2035) > faktorPenduduk(ASSUMPTIONS, SUKOREJO, 2035) + 0.05, "kecamatan cepat tumbuh memimpin: bukan seragam");
});

test("F3b prioritas dan kasus konstan: penggantian konstan > lintasan > global; kecamatan di luar tabel memakai global; identik bit-demi-bit dengan pendudukTahun; mundur membagi", () => {
  const a: Assumptions = { ...ASSUMPTIONS, pertumbuhanKecamatan: { [BOJA]: 0.05 } };
  assert.equal(faktorPenduduk(a, BOJA, 2030), Math.pow(1.05, 4), "penggantian konstan menang atas lintasan");
  assert.equal(lajuPendudukTahun(a, BOJA, 2031), 0.05);
  assert.equal(faktorPenduduk(a, SUKOREJO, 2030), faktorPenduduk(ASSUMPTIONS, SUKOREJO, 2030), "kecamatan lain tetap memakai lintasan");
  assert.equal(faktorPenduduk(ASSUMPTIONS, "99.99.99", 2033), Math.pow(1.008, 7), "di luar tabel: nilai global asumsi");
  const tanpaJalur: Assumptions = { ...ASSUMPTIONS, jalurPenduduk: undefined };
  assert.equal(faktorPenduduk(tanpaJalur, BOJA, 2033), Math.pow(1.008, 7), "tanpa lintasan: perilaku lama (seragam)");
  for (const [p0, g, y] of [[1234.5, 0.008, 2033], [987, 0.0141, 2040], [55, 0.05, 2026]] as const) assert.equal(pendudukTahun(p0, g, y, 2026), p0 * faktorPenduduk({ ...tanpaJalur, pertumbuhanPendudukPerTahun: g }, "x", y), `bit-identik ${p0}/${g}/${y}`);
  // mundur: P(2025) × (1 + g_2026) = P(2026)
  dekat(faktorPenduduk(ASSUMPTIONS, BOJA, 2025) * (1 + lajuPendudukTahun(ASSUMPTIONS, BOJA, 2026)), 1, 1e-15, "mundur");
  // lintasan dapat dibangun ulang dari tabel yang sama persis
  assert.deepEqual(bangunJalurPenduduk(), JALUR_PENDUDUK_BPS);
  assert.equal(JALUR_PENDUDUK_BPS.status, "diestimasi");
  assert.match(JALUR_PENDUDUK_BPS.sumber, /BPS/); assert.match(JALUR_PENDUDUK_BPS.catatan, /asumsi/);
});

test("F3b agregat: jumlah penduduk model menyusuri proyeksi kabupaten BPS (skala tahun dasar) dalam 0,05 % pada 2030 dan 2035; ringkasan laju antar kecamatan", () => {
  const w = duniaNyata();
  const dasar = w.zones.reduce((s, z) => s + z.penduduk, 0);
  const bps = (y: number) => PROYEKSI_KABUPATEN_BPS.find(p => p.tahun === y)!.jiwa / PROYEKSI_KABUPATEN_BPS.find(p => p.tahun === 2026)!.jiwa;
  for (const y of [2030, 2035]) {
    const model = pendudukSemuaZona(ASSUMPTIONS, w.zones, y).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(model / (dasar * bps(y)) - 1) < 5e-4, `${y}: model ${model} vs proyeksi ${dasar * bps(y)}`);
  }
  dekat(pendudukSemuaZona(ASSUMPTIONS, w.zones, 2035).reduce((s, v) => s + v, 0), 1161204.628004081, 1e-3, "angka tangan agregat 2035");
  const r = ringkasLajuPenduduk(ASSUMPTIONS, w.zones, 2027);
  dekat(r.min, 0.0066 * 0.9218195418801202, 1e-15, "min = Sukorejo"); dekat(r.maks, 0.0141 * 0.9218195418801202, 1e-15, "maks = Boja");
  assert.ok(r.rata > r.min && r.rata < r.maks); assert.equal(r.kecamatanData, 20); assert.equal(r.kecamatanGlobal, 0);
});

test("F3b dalam simulasi: tiap desa tumbuh menurut kecamatannya; YearResult.penduduk = jumlah; permintaan = penduduk × bagian sasaran; desa awal 2026 tak berubah", () => {
  const w = duniaNyata(), c = buatKonteks(w);
  const m = rakitKeluarga(c, [], "kesehatan", 2035, "motor").masukan, m0 = rakitKeluarga(c, [], "kesehatan", 2026, "motor").masukan;
  w.zones.forEach((z, i) => {
    assert.equal(m0.penduduk[i], z.penduduk, "2026 = penduduk dasar");
    if (z.kecamatanId === BOJA) dekat(m.penduduk[i] / z.penduduk, 1.102034325289888, 1e-13, z.nama);
    if (z.kecamatanId === SUKOREJO) dekat(m.penduduk[i] / z.penduduk, 1.0466668525548111, 1e-13, z.nama);
    assert.equal(m.permintaan[i], m.penduduk[i] * c.params.kesehatan.bagianSasaran);
  });
  const tl = simulasi(c, skenarioKosong(2026, 10, 40));
  dekat(tl.dasar[9].penduduk, 1161204.628004081, 1e-3, "total 2035");
  dekat(tl.dasar[0].penduduk, w.zones.reduce((s, z) => s + z.penduduk, 0), 1e-6, "total 2026");
});

// ---- F4b penyusutan kapasitas ---------------------------------------------------------------------------------------------------------

const kapasitasFasilitas = (ctx: ReturnType<typeof buatKonteks>, proyek: Project[], id: string, tahun: number) => {
  const { masukan } = rakitKeluarga(ctx, proyek, "kesehatan", tahun, "motor");
  return masukan.fasilitas.find(f => f.id === id)!.kapasitas;
};

test("F4b angka tangan: kes-1 (9.000) menyusut (1−0,005)^umur: 2028 → 8.910,225; 2029 → 8.865,673875; 2036 → 8.559,991174; s = 0 ⇒ tetap; penjaga masukan", () => {
  const c = buatKonteks(duniaMini());
  assert.equal(kapasitasFasilitas(c, [], "kes-1", 2026), 9000, "tahun dasar: belum menyusut");
  dekat(kapasitasFasilitas(c, [], "kes-1", 2028), 8910.225, 1e-9); dekat(kapasitasFasilitas(c, [], "kes-1", 2029), 8865.673875, 1e-9);
  dekat(kapasitasFasilitas(c, [], "kes-1", 2036), 8559.991174191947, 1e-8);
  const mati = buatKonteks(duniaMini(), { ...ASSUMPTIONS, penyusutanKapasitasPerTahun: 0 });
  for (let y = 2026; y <= 2040; y++) assert.equal(kapasitasFasilitas(mati, [], "kes-1", y), 9000, `s=0 tahun ${y}`);
  const kosong = buatKonteks(duniaMini(), { ...ASSUMPTIONS, penyusutanKapasitasPerTahun: undefined });
  assert.equal(kapasitasFasilitas(kosong, [], "kes-1", 2036), 9000, "tanpa nilai = mati (kompatibel dengan paket lama)");
  assert.equal(faktorAusKapasitas(0.005, 10), Math.pow(0.995, 10)); assert.equal(faktorAusKapasitas(NaN, 10), 1); assert.equal(faktorAusKapasitas(2, 3), 0); assert.equal(faktorAusKapasitas(-1, 3), 1); assert.equal(faktorAusKapasitas(0.1, -4), 1);
  assert.deepEqual(PENYUSUTAN_KAPASITAS.rentang, { rendah: 0, dasar: 0.005, tinggi: 0.02 }); assert.equal(PENYUSUTAN_KAPASITAS.status, "asumsi");
  assert.equal(ASSUMPTIONS.penyusutanKapasitasPerTahun, PENYUSUTAN_KAPASITAS.rentang.dasar);
});

test("F4b proyek kapasitas menghentikan penyusutan sejak beroperasi: kes-1 + proyek (mulai 2027, 2 tahun, +6.000) ⇒ 2028 baseline, 2029 8.865,673875 + 3.000, ≥ 2030 8.865,673875 + 6.000; fasilitas lain tetap menyusut", () => {
  const c = buatKonteks(duniaMini());
  const p: Project = { id: "k1", nama: "Revitalisasi", jenis: "kapasitas", family: "kesehatan", fasilitasId: "kes-1", kapasitas: 6000, mulai: 2027, tahunBangun: 2, biayaRpMiliar: 8 };
  dekat(kapasitasFasilitas(c, [p], "kes-1", 2028), 8910.225, 1e-9, "dalam konstruksi (tanpa penutupan): sama dengan baseline");
  dekat(kapasitasFasilitas(c, [p], "kes-1", 2029), 8865.673875 + 3000, 1e-9, "tahun operasi pertama: rampa 0,5 × 6.000");
  for (const y of [2030, 2033, 2040]) dekat(kapasitasFasilitas(c, [p], "kes-1", y), 8865.673875 + 6000, 1e-9, `beku di umur 3 tahun, tahun ${y}`);
  dekat(kapasitasFasilitas(c, [p], "kes-2", 2035), 9000 * Math.pow(0.995, 9), 1e-9, "fasilitas tanpa proyek tetap menyusut");
  // proyek 'jam' bukan pemeliharaan: penyusutan berjalan terus
  const j: Project = { id: "j1", nama: "Jam", jenis: "jam", family: "kesehatan", fasilitasId: "kes-1", kapasitas: 0, jamTambah: 0, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 1 };
  dekat(kapasitasFasilitas(c, [j], "kes-1", 2035), 9000 * Math.pow(0.995, 9), 1e-9);
});

test("F4b terlihat pada lini masa: tanpa pertumbuhan, s = 2 % menurunkan terlayani tiap tahun persis menurut (1−s)^umur; s = 0 membuat status quo diam", () => {
  const w = duniaMini();
  const diam: Assumptions = { ...ASSUMPTIONS, jalurPenduduk: undefined, pertumbuhanPendudukPerTahun: 0, penyusutanKapasitasPerTahun: 0 };
  const aus: Assumptions = { ...diam, penyusutanKapasitasPerTahun: 0.02 };
  const a = simulasi(buatKonteks(w, diam), skenarioKosong(2026, 10, 40)).dasar, b = simulasi(buatKonteks(w, aus), skenarioKosong(2026, 10, 40)).dasar;
  for (let i = 1; i < 10; i++) {
    assert.equal(a[i].perKeluarga.kesehatan.terlayaniTotal, a[0].perKeluarga.kesehatan.terlayaniTotal, "s = 0 dan g = 0 ⇒ status quo diam (kontrol A/B)");
    assert.ok(b[i].perKeluarga.kesehatan.terlayaniTotal < b[i - 1].perKeluarga.kesehatan.terlayaniTotal, `terlayani turun pada tahun ke-${i}`);
    assert.ok(b[i].perKeluarga.kesehatan.kapasitasTotal < b[i - 1].perKeluarga.kesehatan.kapasitasTotal);
    dekat(b[i].perKeluarga.kesehatan.kapasitasTotal / b[0].perKeluarga.kesehatan.kapasitasTotal, Math.pow(0.98, i), 1e-12, `kapasitas total tahun ke-${i} = 0,98^${i}`);
  }
  assert.equal(b[0].perKeluarga.kesehatan.terlayaniTotal, a[0].perKeluarga.kesehatan.terlayaniTotal, "tahun dasar sama");
  assert.ok(b[9].perKeluarga.kesehatan.gapRataPp! > a[9].perKeluarga.kesehatan.gapRataPp!, "kesenjangan melebar akibat penyusutan");
});

test("F4b sifat: tanpa proyek delta tepat 0, tambah-lalu-hapus = keadaan awal, ΔΦ proyek ≥ 0 pada semua tahun dan keluarga, deterministik (penyusutan 2 % dan lintasan BPS aktif)", () => {
  const w = duniaMini();
  const ctx = () => buatKonteks(w, { ...ASSUMPTIONS, penyusutanKapasitasPerTahun: 0.02 });
  const c = ctx();
  const baru = (over: Partial<Project>): Project => ({ id: "p", nama: "p", jenis: "bangun", family: "kesehatan", lon: 110.1, lat: -7.0, kapasitas: 9000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 5, ...over });
  const proyek: Project[] = [baru({}), baru({ id: "k", jenis: "kapasitas", fasilitasId: "kes-3", lon: undefined, lat: undefined, kapasitas: 3000, tahunBangun: 2 }),
    baru({ id: "pd", family: "pendidikan", kapasitas: 700 }), baru({ id: "pen", jenis: "kapasitas", family: "pendidikan", fasilitasId: "pen-1", lon: undefined, lat: undefined, kapasitas: 200, penutupan: 0.5 })];
  for (let y = 2026; y <= 2036; y++) for (const f of FAMILIES) assert.equal(manfaat(c, "motor", [], [], f, y).dTerlayani, 0, `tanpa proyek ${f} ${y}`);
  for (const p of proyek.filter(x => x.penutupan === undefined)) for (let y = 2026; y <= 2036; y++) {
    assert.ok(manfaat(c, "motor", [p], [], p.family, y).dTerlayani >= -1e-9, `${p.id} ${p.family} ${y}`);
    for (const f of FAMILIES) if (f !== p.family) assert.equal(manfaat(c, "motor", [p], [], f, y).dTerlayani, 0, `${p.id} tak mengubah ${f}`);
  }
  const a = simulasi(c, { ...skenarioKosong(2026, 10, 100), proyek });
  const awal = simulasi(ctx(), skenarioKosong(2026, 10, 100)), kosongLagi = simulasi(c, skenarioKosong(2026, 10, 100));
  assert.deepEqual(kosongLagi.tahun, awal.tahun, "hapus proyek ⇒ identik dengan keadaan awal");
  assert.deepEqual(a, simulasi(ctx(), { ...skenarioKosong(2026, 10, 100), proyek }), "deterministik");
  void keluargaTahun;
});
