// Uji parameter ekonomi dan fiskal Kabupaten Kendal: invarian bentuk, kejujuran status/sumber, dan silang-hitung antarparameter.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "./parameter-ekonomi-daerah.ts";
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";

const STATUS_SAH = ["teramati", "diestimasi", "asumsi", "belum_tersedia"];
/** nama ekspor yang WAJIB ada (dipakai dampak-daerah-pelabuhan.ts dan dampak-daerah-komersial.ts) */
const WAJIB = [
  "PDRB_KENDAL", "PENDUDUK_KENDAL", "PAD_KENDAL", "PAJAK_DAERAH_KENDAL", "RETRIBUSI_DAERAH_KENDAL",
  "RASIO_PAJAK_DAERAH_PDRB", "RASIO_RETRIBUSI_PDRB", "PENGGANDA_OUTPUT_LOGISTIK", "PENGGANDA_OUTPUT_RITEL",
  "RASIO_NILAI_TAMBAH_OUTPUT", "PDRB_PER_PEKERJA", "BELANJA_PER_KAPITA_TAHUN", "PANGSA_BELANJA_RITEL",
  "JUMLAH_PERUSAHAAN_KEK_KENDAL",
];
const adaParam = (v: unknown): v is ParamDaerah =>
  typeof v === "object" && v !== null && "nilai" in v && "rendah" in v && "tinggi" in v && "satuan" in v && "status" in v && "sumber" in v;
const semua = (): Array<[string, ParamDaerah]> =>
  Object.entries(P).filter((e): e is [string, ParamDaerah] => adaParam(e[1]));
/** penanda bahwa sumber menunjuk berkas, URL, atau halaman yang bisa dibuka */
const PENUNJUK = /(\.pdf|\.csv|\.md|\.xlsx?|\.json|https?:\/\/|hal\.|halaman|Tabel \d)/i;

test("14 ekspor wajib ada dan berbentuk ParamDaerah", () => {
  for (const n of WAJIB) assert.ok(adaParam((P as Record<string, unknown>)[n]), `${n} hilang atau bukan ParamDaerah`);
  assert.ok(semua().length >= WAJIB.length);
});

test("rendah ≤ nilai ≤ tinggi, semua berhingga dan tidak negatif", () => {
  for (const [n, p] of semua()) {
    for (const k of ["nilai", "rendah", "tinggi"] as const) {
      assert.ok(Number.isFinite(p[k]), `${n}.${k} tidak berhingga`);
      assert.ok(p[k] >= 0, `${n}.${k} negatif`);
    }
    if (p.status !== "belum_tersedia") assert.ok(p.rendah <= p.nilai && p.nilai <= p.tinggi, `${n}: urutan rendah ≤ nilai ≤ tinggi dilanggar (${p.rendah}, ${p.nilai}, ${p.tinggi})`);
  }
});

test("status sah, satuan dan sumber terisi", () => {
  for (const [n, p] of semua()) {
    assert.ok(STATUS_SAH.includes(p.status), `${n}: status ${p.status} tak dikenal`);
    assert.ok(p.satuan.trim().length > 0, `${n}: satuan kosong`);
    assert.ok(p.sumber.trim().length > 0, `${n}: sumber kosong`);
    if (p.status === "belum_tersedia") {
      assert.match(p.catatan ?? "", /perlu data dari/i, `${n}: belum_tersedia harus menyebut instansi sumber ("perlu data dari …")`);
    } else {
      assert.notEqual(p.sumber.trim().toLowerCase(), "belum diisi", `${n}: berstatus ${p.status} tetapi sumber placeholder`);
      assert.ok((p.catatan ?? "").trim().length > 20, `${n}: catatan cara menurunkan wajib`);
    }
  }
});

test("tidak ada nilai 'teramati' tanpa sumber berkas, URL, atau halaman", () => {
  for (const [n, p] of semua()) {
    if (p.status === "teramati") assert.match(p.sumber, PENUNJUK, `${n}: teramati tetapi sumber tak menunjuk berkas/URL/halaman: ${p.sumber.slice(0, 80)}`);
  }
});

test("nilai 'teramati' berasal dari satu pembacaan: rentang hanya boleh melebar bila catatan menjelaskan", () => {
  // contoh: BELANJA_PER_KAPITA_TAHUN dan JUMLAH_PERUSAHAAN_KEK_* memang memuat rentang antarsumber; catatannya wajib menyebut 'Rendah' atau 'Tinggi'
  for (const [n, p] of semua()) {
    if (p.status === "teramati" && (p.rendah < p.nilai || p.tinggi > p.nilai)) {
      assert.match(p.catatan ?? "", /rendah|tinggi/i, `${n}: rentang tak nol tanpa penjelasan di catatan`);
    }
  }
});

test("satuan persen: 0–100; pengganda ≥ 1 (hanya efek langsung sebagai batas bawah)", () => {
  for (const [n, p] of semua()) {
    if (p.satuan.startsWith("%")) assert.ok(p.tinggi <= 100 && p.rendah >= 0, `${n}: persen di luar 0–100`);
    if (p.satuan === "kali") assert.ok(p.rendah >= 1 && p.tinggi < 5, `${n}: pengganda di luar 1–5`);
  }
  // bentuk: rasio pajak/retribusi ditulis sebagai persen (≪ 1% PDRB), bukan pecahan 0,0057
  assert.ok(P.RASIO_PAJAK_DAERAH_PDRB.nilai > 0.1 && P.RASIO_PAJAK_DAERAH_PDRB.nilai < 5);
  assert.ok(P.RASIO_RETRIBUSI_PDRB.nilai > 0.005 && P.RASIO_RETRIBUSI_PDRB.nilai < 1);
});

test("silang-hitung fiskal: PAD ≥ pajak + retribusi; rasio cocok dengan pembagian nilai", () => {
  assert.ok(P.PAD_KENDAL.nilai >= P.PAJAK_DAERAH_KENDAL.nilai + P.RETRIBUSI_DAERAH_KENDAL.nilai, "PAD harus ≥ pajak + retribusi");
  const pajakPersen = (P.PAJAK_DAERAH_KENDAL.nilai / P.PDRB_KENDAL.nilai) * 100;
  const retribusiPersen = (P.RETRIBUSI_DAERAH_KENDAL.nilai / P.PDRB_KENDAL.nilai) * 100;
  assert.ok(Math.abs(P.RASIO_PAJAK_DAERAH_PDRB.nilai - pajakPersen) < 0.005, `rasio pajak ${P.RASIO_PAJAK_DAERAH_PDRB.nilai} ≠ ${pajakPersen.toFixed(4)}`);
  assert.ok(Math.abs(P.RASIO_RETRIBUSI_PDRB.nilai - retribusiPersen) < 0.0005, `rasio retribusi ${P.RASIO_RETRIBUSI_PDRB.nilai} ≠ ${retribusiPersen.toFixed(5)}`);
  // PAD sekitar 1% PDRB kabupaten ini: pagar kewajaran terhadap salah-satuan (miliar vs juta)
  const padPersen = (P.PAD_KENDAL.nilai / P.PDRB_KENDAL.nilai) * 100;
  assert.ok(padPersen > 0.3 && padPersen < 3, `PAD/PDRB ${padPersen.toFixed(2)}% tak wajar`);
});

test("silang-hitung makro: PDRB per pekerja, konsumsi per kapita, PDRB per kapita", () => {
  const PEKERJA_SAKERNAS_AGUSTUS_2025 = 617731; // Kendal Dalam Angka 2026, bab Ketenagakerjaan
  const perPekerja = (P.PDRB_KENDAL.nilai * 1e9) / PEKERJA_SAKERNAS_AGUSTUS_2025 / 1e6;
  assert.ok(Math.abs(P.PDRB_PER_PEKERJA.nilai - perPekerja) < 0.05, `PDRB/pekerja ${P.PDRB_PER_PEKERJA.nilai} ≠ ${perPekerja.toFixed(2)}`);
  // konsumsi rumah tangga menurut PDRB (batas atas belanja) × penduduk ≈ Rp36.484,87 miliar (BPS Tabel 3.1/3.6)
  const konsumsiMiliar = P.BELANJA_PER_KAPITA_TAHUN.tinggi * P.PENDUDUK_KENDAL.nilai / 1000;
  assert.ok(Math.abs(konsumsiMiliar - 36484.87) / 36484.87 < 0.001, `konsumsi total ${konsumsiMiliar.toFixed(1)} ≠ 36.484,87`);
  // PDRB per kapita menurut BPS 2025 = Rp60.001,69 ribu
  const perKapitaJuta = (P.PDRB_KENDAL.nilai * 1000) / P.PENDUDUK_KENDAL.nilai;
  assert.ok(Math.abs(perKapitaJuta - 60.00169) < 0.01, `PDRB per kapita ${perKapitaJuta.toFixed(4)} ≠ 60,00169`);
  // nilai tengah belanja (Susenas) memang di bawah angka neraca nasional
  assert.ok(P.BELANJA_PER_KAPITA_TAHUN.nilai < P.BELANJA_PER_KAPITA_TAHUN.tinggi);
});

test("susunan pangsa ritel dan nilai tambah konsisten dengan sumbernya", () => {
  // pangsa ritel: 29,55 (bahan makanan) ≤ 42,72 ≤ 56,42; Susenas 2025 total Rp1.376.240
  assert.ok(Math.abs(P.PANGSA_BELANJA_RITEL.rendah - (406645 / 1376240) * 100) < 0.05);
  assert.ok(Math.abs(P.PANGSA_BELANJA_RITEL.nilai - (587933 / 1376240) * 100) < 0.05);
  assert.ok(Math.abs(P.PANGSA_BELANJA_RITEL.tinggi - (776461 / 1376240) * 100) < 0.05);
  // Susenas: Rp1.376.240 × 12 = Rp16,515 juta
  assert.ok(Math.abs(P.BELANJA_PER_KAPITA_TAHUN.nilai - (1376240 * 12) / 1e6) < 0.001);
  assert.ok(Math.abs(P.BELANJA_PER_KAPITA_TAHUN.rendah - (1069599 * 12) / 1e6) < 0.001);
  // nilai tambah per sektor di dalam rentang umum
  assert.ok(P.RASIO_NILAI_TAMBAH_OUTPUT_LOGISTIK.nilai >= P.RASIO_NILAI_TAMBAH_OUTPUT.rendah && P.RASIO_NILAI_TAMBAH_OUTPUT_LOGISTIK.nilai <= P.RASIO_NILAI_TAMBAH_OUTPUT.tinggi);
  assert.ok(P.RASIO_NILAI_TAMBAH_OUTPUT_RITEL.nilai >= P.RASIO_NILAI_TAMBAH_OUTPUT.rendah && P.RASIO_NILAI_TAMBAH_OUTPUT_RITEL.nilai <= P.RASIO_NILAI_TAMBAH_OUTPUT.tinggi);
});

test("KEK: terdaftar ≥ beroperasi; 69 + 27 + 48 = 144", () => {
  assert.ok(P.JUMLAH_PERUSAHAAN_KEK_KENDAL.nilai >= P.JUMLAH_PERUSAHAAN_KEK_BEROPERASI.nilai);
  assert.equal(P.JUMLAH_PERUSAHAAN_KEK_BEROPERASI.nilai, P.JUMLAH_PERUSAHAAN_KEK_KENDAL.rendah);
  assert.equal(P.JUMLAH_PERUSAHAAN_KEK_BEROPERASI.tinggi, P.JUMLAH_PERUSAHAAN_KEK_KENDAL.nilai);
  assert.equal(69 + 27 + 48, P.JUMLAH_PERUSAHAAN_KEK_KENDAL.nilai); // beroperasi/komisioning + konstruksi + desain (KIJA, Agu 2026)
  assert.ok(Number.isInteger(P.JUMLAH_PERUSAHAAN_KEK_KENDAL.nilai));
});

test("komponen PAD (ribu rupiah dari Tabel 2.4.1) berjumlah tepat PAD dan cocok dengan parameter (Rp miliar)", () => {
  const T2025 = { pajak: 368_064_674, retribusi: 30_770_073, perusahaan: 26_119_816, lain: 276_809_419, pad: 701_763_982 };
  const T2024 = { pajak: 245_618_490, retribusi: 27_396_674, perusahaan: 12_117_037, lain: 231_975_967, pad: 517_108_168 };
  for (const t of [T2025, T2024]) assert.equal(t.pajak + t.retribusi + t.perusahaan + t.lain, t.pad);
  const miliar = (ribu: number) => Math.round(ribu / 1e4) / 100; // ribu rupiah → Rp miliar, 2 desimal
  assert.equal(P.PAD_KENDAL.nilai, miliar(T2025.pad));
  assert.equal(P.PAJAK_DAERAH_KENDAL.nilai, miliar(T2025.pajak));
  assert.equal(P.RETRIBUSI_DAERAH_KENDAL.nilai, miliar(T2025.retribusi));
  // total pendapatan 2025 = PAD + dana perimbangan + lain-lain pendapatan sah; PAD ≈ 27,2% dari total
  const total2025 = T2025.pad + 1_748_390_569 + 126_339_391;
  assert.equal(total2025, 2_576_493_942);
  assert.ok(Math.abs((P.PAD_KENDAL.nilai * 1e6) / total2025 - 0.2724) < 0.001);
  // rasio rendah memang struktur 2024
  assert.ok(Math.abs(P.RASIO_PAJAK_DAERAH_PDRB.rendah - (T2024.pajak / 1e6 / 58855.38) * 100) < 0.001);
});

test("produktivitas per sektor cocok dengan PDRB sektor ÷ pekerja Sakernas Agustus 2025", () => {
  const hitung = (pdrbMiliar: number, pekerja: number) => (pdrbMiliar * 1e9) / pekerja / 1e6;
  assert.ok(Math.abs(P.PDRB_PER_PEKERJA_LOGISTIK.nilai - hitung(1681.81, 26888)) < 0.01); // sektor H
  assert.ok(Math.abs(P.PDRB_PER_PEKERJA_RITEL.nilai - hitung(7777.49, 100210)) < 0.01); // sektor G
  assert.ok(Math.abs(P.PDRB_PER_PEKERJA_RITEL.rendah - hitung(2734.02, 59741)) < 0.01); // sektor I
  // sektor logistik dan ritel lebih rendah daripada rata-rata seluruh ekonomi (yang didorong industri pengolahan)
  assert.ok(P.PDRB_PER_PEKERJA_LOGISTIK.nilai < P.PDRB_PER_PEKERJA.nilai && P.PDRB_PER_PEKERJA_RITEL.nilai < P.PDRB_PER_PEKERJA.nilai);
});

test("ekspor tambahan ada; asumsi diberi label jelas dan tidak berstatus teramati", () => {
  for (const n of [
    "JUMLAH_PERUSAHAAN_KEK_BEROPERASI", "RASIO_NILAI_TAMBAH_OUTPUT_LOGISTIK", "RASIO_NILAI_TAMBAH_OUTPUT_RITEL",
    "PDRB_PER_PEKERJA_LOGISTIK", "PDRB_PER_PEKERJA_RITEL", "MARJIN_PERDAGANGAN_RITEL", "KONTRIBUSI_KEK_PDRB_KENDAL",
  ]) assert.ok(adaParam((P as Record<string, unknown>)[n]), `${n} hilang`);
  assert.equal(P.MARJIN_PERDAGANGAN_RITEL.status, "asumsi");
  assert.match(P.MARJIN_PERDAGANGAN_RITEL.catatan ?? "", /asumsi/i);
  assert.ok(P.MARJIN_PERDAGANGAN_RITEL.tinggi - P.MARJIN_PERDAGANGAN_RITEL.rendah >= 10, "asumsi tanpa sumber batas harus berrentang lebar");
  // yang bersumber berita (sekunder) harus menyebut 'sekunder' atau 'berita' agar tidak tampak data resmi primer
  assert.match(P.KONTRIBUSI_KEK_PDRB_KENDAL.sumber, /sekunder|berita/i);
  // pajak/retribusi/PAD semuanya realisasi tahun acuan yang sama dengan PDRB
  assert.equal(P.TAHUN_ACUAN_PARAMETER, 2025);
});
