// Uji BIAYA IMPAS dan ringkasan usulan (putaran 2, temuan peninjau T2: "layak" nyaris tak tercapai tanpa tahu berapa biaya yang membuatnya layak).
// Biaya impas = biaya total tertinggi yang masih memberi status "layak" pada simulasi yang SAMA (bilangan acak bersama ⇒ monoton, deterministik); tidak ada ambang yang disetel.
// Angka emas dihitung dengan tangan (tanpa mengimpor mesin untuk jawabannya) dan lewat bentuk tertutup statistik urutan; diuji ujung ke ujung pada kartu proyek nyata.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BiayaImpas, UsulanProyek } from "./dampak-tipe.ts";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks } from "./simulasi.ts";
import { buatProyekLogistik, usulanKeProject, usulkanDariSkenario } from "./logistik.ts";
import { ringkasanProyek } from "./ringkasan-proyek.ts";
import { daftarTemplat } from "./templat-proyek.ts";
import { AMBANG_PELUANG_BELUM, AMBANG_PELUANG_LAYAK, bagianRasioMencapai, cariPengaliImpas, galatBakuPeluang, hitungBiayaImpas, p103090, rasioDenganPengaliBiaya, teksPeluang, tentukanRekomendasi } from "./ketidakpastian.ts";
import { ringkasUsulan, usulkanProyek } from "./usulan.ts";
import { dekat } from "./uji-bantu.ts";
import type { Project } from "./jenis.ts";

const BOCOR = /[ΦΔ]|\bpp\b|\bp10\b|\bp50\b|\bp90\b|B\/C|ENPV|\bBCR\b/;
const status = (pvM: number[], pvB: number[], k: number) => { const r = rasioDenganPengaliBiaya(pvM, pvB, k); return { P: bagianRasioMencapai(r), rek: tentukanRekomendasi(p103090(r), bagianRasioMencapai(r)) }; };

test("emas tangan: manfaat 10, 20, 30, 40, 50 dan biaya 1 ⇒ layak (P ≥ 80% = 4 dari 5 simulasi) sampai biaya 20; P pada biaya impas ≥ ambang dan pada 1,05 × biaya impas < ambang", () => {
  const pvM = [10, 20, 30, 40, 50], pvB = [1, 1, 1, 1, 1];
  const k = cariPengaliImpas(pvM, pvB)!;
  assert.ok(dekat(k, 20, 1e-9), `pengali impas ${k}`); // rasio_i(κ) = pvM_i/κ ≥ 1 ⇔ κ ≤ pvM_i; empat dari lima (80%) bila κ ≤ 20 (nilai terbesar ke-4)
  assert.ok(status(pvM, pvB, k).P >= AMBANG_PELUANG_LAYAK && status(pvM, pvB, k).rek === "layak");
  assert.equal(status(pvM, pvB, k * 1.05).P, 0.6, "pada 21: hanya 30, 40, 50 ≥ 21 ⇒ 3 dari 5");
  assert.ok(status(pvM, pvB, k * 1.05).P < AMBANG_PELUANG_LAYAK && status(pvM, pvB, k * 1.05).rek !== "layak");
  assert.equal(status(pvM, pvB, 1).P, 1, "pada biaya kini semua simulasi ≥ 1");
  const b = hitungBiayaImpas(pvM, pvB, 100);
  assert.ok(dekat(b.pengali!, 20, 1e-9) && dekat(b.biayaMaksMiliar!, 2000, 1e-6)); assert.equal(b.sudahLayak, true); assert.equal(b.sebab, null); assert.equal(b.biayaKiniMiliar, 100);
  assert.equal(b.pangsaManfaatPositif, 1); assert.match(b.kalimat, /sudah layak pada biaya Rp100,00 miliar.*tetap layak sampai biayanya Rp2\.000,00 miliar \(20,00 kali biaya kini\)/); assert.ok(!BOCOR.test(b.kalimat));
});

test("proyek belum layak: manfaat 0,5–0,9 dan biaya 1 ⇒ baru layak bila biayanya paling banyak 0,6 × biaya kini (empat dari lima simulasi ≥ 1); kalimat awam menyebut batas dan biaya kini", () => {
  const pvM = [0.5, 0.6, 0.7, 0.8, 0.9], pvB = [1, 1, 1, 1, 1];
  assert.notEqual(status(pvM, pvB, 1).rek, "layak");
  const b = hitungBiayaImpas(pvM, pvB, 10);
  assert.ok(dekat(b.pengali!, 0.6, 1e-9), `${b.pengali}`); assert.ok(dekat(b.biayaMaksMiliar!, 6, 1e-8)); assert.equal(b.sudahLayak, false);
  assert.equal(b.kalimat, "Proyek ini baru layak bila biayanya paling banyak Rp6,00 miliar (kini Rp10,00 miliar), dengan angka lain tetap sama.");
  assert.equal(status(pvM, pvB, b.pengali!).rek, "layak"); assert.notEqual(status(pvM, pvB, b.pengali! * 1.05).rek, "layak");
  // biaya kecil dinyatakan dalam juta rupiah
  assert.match(hitungBiayaImpas(pvM, pvB, 0.5).kalimat, /paling banyak Rp300 juta \(kini Rp500 juta\)/);
});

test("biaya impas = statistik urutan: pada simulasi acak (LCG) pengali impas persis nilai rasio terbesar ke-m (m = ⌈0,8 n⌉), dan tak ada pengali di atasnya yang layak", () => {
  let x = 123456789;
  const u = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
  let diuji = 0;
  for (const n of [5, 7, 10, 25, 61, 100, 400]) for (let ulang = 0; ulang < 6; ulang++) {
    const pvB = Array.from({ length: n }, () => 0.5 + 3 * u());
    const pvM = Array.from({ length: n }, () => (u() < 0.12 ? 0 : 6 * u() * u()));
    const r = pvM.map((m, i) => m / pvB[i]).sort((a, b) => b - a);
    let m = 1; while (m / n < AMBANG_PELUANG_LAYAK) m++;
    const k = cariPengaliImpas(pvM, pvB), tutup = r[m - 1];
    if (!(tutup > 0)) { assert.equal(k, null, `n=${n}: manfaat positif kurang dari 80% ⇒ biaya bukan penentu`); continue; }
    assert.ok(k !== null && Math.abs(k - tutup) <= 1e-9 * tutup, `n=${n}: ${k} vs ${tutup}`);
    assert.equal(status(pvM, pvB, k!).rek, "layak"); assert.notEqual(status(pvM, pvB, k! * 1.0001).rek, "layak");
    // monoton: peluang tak naik bila biaya naik
    let sebelum = 1.01; for (const f of [0.1, 0.5, 0.9, 1, 1.1, 2, 5]) { const P = status(pvM, pvB, k! * f).P; assert.ok(P <= sebelum + 1e-12); sebelum = P; }
    diuji++;
  }
  assert.ok(diuji >= 20, `${diuji} kasus dengan biaya impas`);
});

test("biaya impas tak ada: manfaat positif kurang dari 80% simulasi (biaya bukan penentu, bagian positif dilaporkan), biaya nol, tanpa simulasi, dan biaya proyek nol di semua simulasi", () => {
  const a = hitungBiayaImpas([0, 0, 0, 5, 5], [1, 1, 1, 1, 1], 20);
  assert.equal(a.biayaMaksMiliar, null); assert.equal(a.pengali, null); assert.equal(a.sebab, "manfaat_kurang_sering"); assert.equal(a.sudahLayak, false); assert.equal(a.pangsaManfaatPositif, 0.4);
  assert.match(a.kalimat, /Biaya bukan penentu proyek ini: bahkan bila biayanya nol, manfaat pengguna hanya positif pada 40% simulasi \(perlu sedikitnya 80%\)/);
  assert.equal(cariPengaliImpas([0, 0, 0, 5, 5], [1, 1, 1, 1, 1]), null);
  for (const [pvM, pvB, kini] of [[[5, 5], [1, 1], 0], [[], [], 10], [[5, 5], [0, 0], 10]] as const) {
    const b = hitungBiayaImpas([...pvM], [...pvB], kini);
    assert.equal(b.sebab, "tak_dapat_dihitung"); assert.equal(b.biayaMaksMiliar, null); assert.match(b.kalimat, /belum dapat dihitung/);
  }
  assert.equal(cariPengaliImpas([], []), null); assert.equal(cariPengaliImpas([1], [1, 1]), null, "panjang tak sama");
});

// ---- ujung ke ujung pada kartu proyek nyata ------------------------------------------------------------------------------------------------------------------------------------
const world = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(world);
const zona = [...world.zones].sort((a, b) => b.penduduk - a.penduduk || a.id.localeCompare(b.id))[0];
const scn = (proyek: Project[]) => ({ proyek, anggaranTahunanRpMiliar: 100_000, moda: "motor" as const, tahunAwal: 2026, horizon: 10 });
const jalan = (biayaRpMiliar?: number): Project => buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: "peningkatan_jalan", mulai: 2027, id: "u", lon: zona.lon, lat: zona.lat, lon2: zona.lon + 0.05, lat2: zona.lat + 0.01, ...(biayaRpMiliar !== undefined ? { biayaRpMiliar } : {}) });

test("ujung ke ujung (kartu jalan): proyek dipasang pada biaya impas ⇒ layak (P ≥ 80%); pada 1,05 × biaya impas ⇒ tidak layak (P < 80%); manfaat tak berubah, hanya biaya", () => {
  const kini = ringkasanProyek(ctx, scn([jalan()]), "u")!.ringkasanKeputusan, bi = kini.biayaImpas!;
  assert.ok(bi.biayaMaksMiliar !== null && bi.pengali! > 0 && bi.pengali! < 1, `jalan ini belum layak dan biayanya harus turun: ${bi.kalimat}`);
  assert.equal(bi.sudahLayak, false); assert.notEqual(kini.rekomendasi, "layak");
  assert.ok(dekat(bi.biayaKiniMiliar, jalan().biayaRpMiliar, 1e-9));
  const pada = (faktor: number) => ringkasanProyek(ctx, scn([jalan(bi.biayaMaksMiliar! * faktor)]), "u")!.ringkasanKeputusan;
  const di = pada(0.999), atas = pada(1.05);
  assert.ok(di.peluangRasioMinSatu >= AMBANG_PELUANG_LAYAK && di.rekomendasi === "layak", `pada biaya impas: P ${di.peluangRasioMinSatu} ${di.rekomendasi}`);
  assert.ok(atas.peluangRasioMinSatu < AMBANG_PELUANG_LAYAK && atas.rekomendasi !== "layak", `pada 1,05 × biaya impas: P ${atas.peluangRasioMinSatu} ${atas.rekomendasi}`);
  assert.equal(di.biayaImpas!.sudahLayak, true); assert.ok(dekat(di.biayaImpas!.biayaMaksMiliar!, bi.biayaMaksMiliar!, 1e-6 * bi.biayaMaksMiliar!), "batas impas sama dari sisi mana pun");
  assert.match(kini.biayaImpas!.kalimat, /baru layak bila biayanya paling banyak Rp[\d.]+,\d\d miliar \(kini Rp75,00 miliar\)/); assert.ok(!BOCOR.test(kini.biayaImpas!.kalimat));
});

test("jalur akses (proyek tanpa templat): biaya impas dihitung dari nilai kini per simulasi dan berlaku ujung ke ujung; ΔΦ nol ⇒ biaya bukan penentu", () => {
  const z = world.zones[3];
  const bangun = (biayaRpMiliar: number): Project => ({ id: "b1", nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan", lon: z.lon, lat: z.lat, kapasitas: 30_000, mulai: 2027, tahunBangun: 1, biayaRpMiliar });
  const k = ringkasanProyek(ctx, scn([bangun(20)]), "b1")!.ringkasanKeputusan, bi = k.biayaImpas!;
  assert.ok(bi && (bi.biayaMaksMiliar !== null || bi.sebab === "manfaat_kurang_sering"), bi?.kalimat);
  if (bi.biayaMaksMiliar !== null) {
    const pada = (f: number) => ringkasanProyek(ctx, scn([bangun(bi.biayaMaksMiliar! * f)]), "b1")!.ringkasanKeputusan;
    assert.equal(pada(0.999).rekomendasi, "layak"); assert.notEqual(pada(1.05).rekomendasi, "layak");
  }
});

// ---- ringkasUsulan ---------------------------------------------------------------------------------------------------------------------------------------------------------------
const usul = (rek: UsulanProyek["rekomendasi"], P: number, p50: number, peringkat: number, biayaImpas: BiayaImpas | null = null, templatId = "bandara", aksiId = "perluas_terminal_bandara", pratinjau = false): UsulanProyek =>
  ({ templatId, aksiId, rekomendasi: rek, peluangRasioMinSatu: P, rasioManfaatBiaya: { p10: 0, p50, p90: p50 * 2 }, peringkat, biayaImpas, pratinjau, sampel: 400, peluangGalatBaku: 0.02 }) as unknown as UsulanProyek;
const impas = (maks: number | null, kini: number, sebab: BiayaImpas["sebab"] = null): BiayaImpas => ({ biayaMaksMiliar: maks, pengali: maks === null ? null : maks / kini, biayaKiniMiliar: kini, sudahLayak: false, pangsaManfaatPositif: 0.5, sebab, kalimat: "", bersyarat: null });

test("ringkasUsulan: hitung per status; tak ada yang layak ⇒ pesan jujur 'Tidak ada usulan yang layak pada anggaran ini; yang terdekat …' dengan biaya impas bila ada", () => {
  const daftar = [usul("belum_layak", 0.1, 0.2, 3, null, "terminal_bus", "tambah_bay"), usul("layak_bersyarat", 0.64, 0.9, 1, impas(50, 135)), usul("layak_bersyarat", 0.4, 0.8, 2, null, "terminal_bus", "tambah_bay")];
  const r = ringkasUsulan(daftar);
  assert.deepEqual([r.jumlah, r.jumlahLayak, r.jumlahBersyarat, r.jumlahBelum, r.jumlahLain], [3, 0, 2, 1, 0]); assert.equal(r.terdekat, daftar[1], "terdekat = peluang tertinggi");
  assert.match(r.pesan, /^Tidak ada usulan yang layak pada anggaran ini \(dari 3 usulan: 0 layak, 2 layak bersyarat, 1 belum layak\); yang terdekat ke layak adalah /);
  assert.match(r.pesan, /peluang manfaat ≥ biaya 64% \(± 2,4 poin\); baru layak bila biayanya paling banyak Rp50,00 miliar \(kini Rp135,00 miliar\)\.$/); assert.ok(!BOCOR.test(r.pesan));
  const tanpaImpas = ringkasUsulan([usul("belum_layak", 0.1, 0.2, 1, impas(null, 100, "manfaat_kurang_sering"))]);
  assert.doesNotMatch(tanpaImpas.pesan, /baru layak bila/); assert.match(tanpaImpas.pesan, /^Tidak ada usulan yang layak pada anggaran ini/);
  // batas "layak" tak ada tetapi batas "layak bersyarat" ada ⇒ pesan memuat angka yang dapat ditindaklanjuti
  const bersyarat = { biayaMaksMiliar: 40, pengali: 0.4, sudahTerpenuhi: false, sebab: null, kalimat: "" };
  const lewatBersyarat = ringkasUsulan([usul("belum_layak", 0.1, 0.2, 1, { ...impas(null, 100, "manfaat_kurang_sering"), bersyarat })]);
  assert.match(lewatBersyarat.pesan, /; baru bisa dipertimbangkan \(layak bersyarat\) bila biayanya paling banyak Rp40,00 miliar \(kini Rp100,00 miliar\)\.$/); assert.doesNotMatch(lewatBersyarat.pesan, /baru layak bila/);
  const sudahB = ringkasUsulan([usul("layak_bersyarat", 0.5, 0.9, 1, { ...impas(null, 100, "manfaat_kurang_sering"), bersyarat: { ...bersyarat, sudahTerpenuhi: true } })]);
  assert.doesNotMatch(sudahB.pesan, /baru bisa dipertimbangkan/, "sudah terpenuhi ⇒ tak ada anjuran menurunkan biaya");
});

test("ringkasUsulan: ada yang layak ⇒ pesan hitungan; daftar kosong ⇒ pesan sebab; usulan pratinjau diberi catatan; peringkat memutus seri peluang dan rasio tengah", () => {
  const ada = ringkasUsulan([usul("layak", 0.9, 1.4, 1), usul("belum_layak", 0.1, 0.2, 2)]);
  assert.equal(ada.jumlahLayak, 1); assert.equal(ada.pesan, "1 dari 2 usulan layak (1 layak, 0 layak bersyarat, 1 belum layak)."); assert.doesNotMatch(ada.pesan, /Tidak ada/);
  const kosong = ringkasUsulan([]); assert.equal(kosong.jumlah, 0); assert.equal(kosong.terdekat, null); assert.match(kosong.pesan, /tidak menemukan usulan/);
  const pra = ringkasUsulan([usul("belum_layak", 0.1, 0.2, 1, null, "bandara", "perluas_terminal_bandara", true)]);
  assert.equal(pra.pratinjau, true); assert.match(pra.pesan, /pratinjau/);
  const seri = ringkasUsulan([usul("layak_bersyarat", 0.5, 0.7, 2), usul("layak_bersyarat", 0.5, 0.7, 1, null, "terminal_bus", "tambah_bay")]);
  assert.equal(seri.terdekat!.aksiId, "tambah_bay", "peringkat lebih kecil menang bila peluang dan rasio tengah sama");
});

test("pengusul dunia nyata: finalis dinilai pada 400 simulasi (bukan pratinjau), status sama dengan kartu proyek setelah dipasang; hanya saringan (sampelAkhir 0) berlabel pratinjau; ringkasan konsisten", () => {
  const s = scn([]);
  const final = usulkanDariSkenario(ctx, s, { n: 3, tahun: 2027 });
  assert.ok(final.length >= 1);
  for (const u of final) {
    assert.equal(u.sampel, 400); assert.equal(u.pratinjau, false); assert.ok(dekat(u.peluangGalatBaku, galatBakuPeluang(u.peluangRasioMinSatu, 400), 1e-15) && u.peluangGalatBaku > 0, "galat baku Agresti-Coull, tak pernah 0");
    assert.ok(u.peluangSelang95[0] <= u.peluangRasioMinSatu && u.peluangRasioMinSatu <= u.peluangSelang95[1], "selang 95% memuat titik peluang"); assert.equal(u.peluangTeks, teksPeluang(u.peluangRasioMinSatu, 400));
    assert.ok(u.biayaImpas && u.biayaImpas.biayaKiniMiliar === u.biayaMiliar, "biaya impas ikut usulan"); assert.ok(u.biayaImpas.bersyarat, "batas bersyarat ikut usulan");
    assert.ok(u.alasan.some(x => x.includes("pada 400 simulasi")), "angka usulan menyebut jumlah simulasi");
    const k = ringkasanProyek(ctx, scn([usulanKeProject(u)]), usulanKeProject(u).id)!.ringkasanKeputusan;
    assert.equal(k.rekomendasi, u.rekomendasi, `${u.templatId}/${u.aksiId}: status usulan = status kartu setelah dipasang`);
    assert.ok(Math.abs(k.peluangRasioMinSatu - u.peluangRasioMinSatu) <= 0.08, `${u.templatId}/${u.aksiId}: peluang usulan ${u.peluangRasioMinSatu} vs kartu ${k.peluangRasioMinSatu}`);
  }
  const r = ringkasUsulan(final); assert.equal(r.jumlah, final.length); assert.equal(r.jumlahLayak + r.jumlahBersyarat + r.jumlahBelum + r.jumlahLain, r.jumlah);
  assert.equal(r.pesan.startsWith("Tidak ada usulan yang layak pada anggaran ini"), r.jumlahLayak === 0);
  const cepat = usulkanProyek({ world }, { tahunAwal: 2026, horizon: 14 }, { anggaranTahunan: 300, tahun: 2027, n: 3, sampelAkhir: 0 });
  assert.ok(cepat.length >= 1 && cepat.every(u => u.pratinjau && u.sampel < 400), "hanya saringan: pratinjau");
  assert.match(ringkasUsulan(cepat).pesan, /pratinjau/);
});

// ---- biaya impas BERSYARAT (putaran 3): biaya tertinggi yang masih membuat keputusan sedikitnya "layak bersyarat" ------------------------------------------------------------------------
// Temuan: pada katalog bawaan batas "layak" nyaris tak pernah berangka (manfaat positif kurang dari 80% simulasi ⇒ "biaya bukan penentu"). Batas kedua memakai pencarian bagi-dua yang sama pada simulasi yang sama,
// tanpa mengubah ambang atau aturan: status sedikitnya layak bersyarat ⇔ bukan belum layak ⇔ (P ≥ 20% dan p90 ≥ 1).
test("bersyarat, emas tangan: manfaat 10, 20, …, 100 dan biaya 1 ⇒ layak sampai biaya 30 (8 dari 10), sedikitnya layak bersyarat sampai biaya 90 (2 dari 10 = ambang belum layak 20%); P di batas ≥ 20% dan pada 1,05 × batas < 20%", () => {
  const pvM = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100], pvB = pvM.map(() => 1);
  assert.ok(dekat(cariPengaliImpas(pvM, pvB)!, 30, 1e-9)); const kb = cariPengaliImpas(pvM, pvB, "bersyarat")!; assert.ok(dekat(kb, 90, 1e-9), `${kb}`);
  const di = status(pvM, pvB, kb), atas = status(pvM, pvB, kb * 1.05), tepat = status(pvM, pvB, kb * (1 + 1e-6));
  assert.equal(di.P, 0.2); assert.ok(di.P >= AMBANG_PELUANG_BELUM && di.rek === "layak_bersyarat");
  assert.equal(atas.P, 0.1); assert.ok(atas.P < AMBANG_PELUANG_BELUM && atas.rek === "belum_layak"); assert.equal(tepat.rek, "belum_layak", "sedikit di atas batas sudah belum layak");
  const bi = hitungBiayaImpas(pvM, pvB, 100), b = bi.bersyarat!;
  assert.ok(dekat(b.biayaMaksMiliar!, 9000, 1e-6) && dekat(b.pengali!, 90, 1e-9)); assert.equal(b.sudahTerpenuhi, true); assert.equal(b.sebab, null);
  assert.equal(b.kalimat, "Proyek ini sedikitnya layak bersyarat pada biaya Rp100,00 miliar dan tetap begitu sampai biayanya Rp9.000,00 miliar (90,00 kali biaya kini), dengan angka lain tetap sama."); assert.ok(!BOCOR.test(b.kalimat));
  assert.ok(bi.biayaMaksMiliar! < b.biayaMaksMiliar!, "batas layak (3.000) lebih ketat daripada batas layak bersyarat (9.000)");
});

test("bersyarat mengikuti aturan keputusan penuh, bukan hanya P: pada 5 simulasi 0,5–0,9 batasnya 0,86 × biaya karena p90 ≥ 1 juga disyaratkan (P saja masih 20% sampai 0,9)", () => {
  const pvM = [0.5, 0.6, 0.7, 0.8, 0.9], pvB = [1, 1, 1, 1, 1];
  const kb = cariPengaliImpas(pvM, pvB, "bersyarat")!; assert.ok(dekat(kb, 0.86, 1e-9), `${kb}`);
  assert.equal(status(pvM, pvB, kb).rek, "layak_bersyarat"); assert.equal(status(pvM, pvB, kb * 1.0001).rek, "belum_layak");
  assert.equal(status(pvM, pvB, 0.89).P, 0.2); assert.equal(status(pvM, pvB, 0.89).rek, "belum_layak", "P = 20% tetapi p90 < 1 ⇒ belum layak");
  const b = hitungBiayaImpas(pvM, pvB, 10).bersyarat!; assert.equal(b.sudahTerpenuhi, false);
  assert.equal(b.kalimat, "Proyek ini baru bisa dipertimbangkan (layak bersyarat) bila biayanya paling banyak Rp8,60 miliar (kini Rp10,00 miliar), dengan angka lain tetap sama.");
});

test("bersyarat = statistik urutan: pada simulasi acak (LCG) batasnya persis rasio terbesar ke-m (m = ⌈0,2 n⌉, n ≥ 10), status di batas sedikitnya layak bersyarat dan sedikit di atasnya belum layak; batas ≥ batas layak; monoton", () => {
  let x = 987654321;
  const u = () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
  let diuji = 0, tanpa = 0;
  for (const n of [10, 25, 61, 100, 400]) for (let ulang = 0; ulang < 9; ulang++) {
    const nolP = [0.12, 0.5, 0.88][ulang % 3];
    const pvB = Array.from({ length: n }, () => 0.5 + 3 * u());
    const pvM = Array.from({ length: n }, () => (u() < nolP ? 0 : 6 * u() * u()));
    const r = pvM.map((m, i) => m / pvB[i]).sort((a, b) => b - a);
    let m = 1; while (m / n < AMBANG_PELUANG_BELUM) m++;
    const kb = cariPengaliImpas(pvM, pvB, "bersyarat"), tutup = r[m - 1], kl = cariPengaliImpas(pvM, pvB);
    if (!(tutup > 0)) { assert.equal(kb, null, `n=${n}: manfaat positif kurang dari 20% ⇒ tak ada batas bersyarat`); tanpa++; continue; }
    assert.ok(kb !== null && Math.abs(kb - tutup) <= 1e-9 * tutup, `n=${n}: ${kb} vs ${tutup}`);
    const di = status(pvM, pvB, kb!), atas = status(pvM, pvB, kb! * 1.0001);
    assert.ok(di.P >= AMBANG_PELUANG_BELUM && di.rek !== "belum_layak", `n=${n}: di batas ${di.P} ${di.rek}`); assert.ok(atas.P < AMBANG_PELUANG_BELUM && atas.rek === "belum_layak", `n=${n}: di atas batas ${atas.P} ${atas.rek}`);
    if (kl !== null) assert.ok(kb! >= kl * (1 - 1e-12), "batas layak bersyarat tak lebih ketat daripada batas layak");
    let sebelum = 1.01; for (const f of [0.1, 0.5, 0.9, 1, 1.1, 2, 5]) { const P = status(pvM, pvB, kb! * f).P; assert.ok(P <= sebelum + 1e-12); sebelum = P; }
    diuji++;
  }
  assert.ok(diuji >= 20 && tanpa >= 1, `${diuji} kasus dengan batas bersyarat, ${tanpa} tanpa`);
});

test("bersyarat tak ada: manfaat positif kurang dari 20% simulasi (jujur: bukan biaya yang menghalangi); tak dapat dihitung ⇒ tak ada batas kedua; batas layak tak ada tetapi batas bersyarat ada bila positif 40%; kalimat tanpa lambang statistik", () => {
  const a = hitungBiayaImpas([0, 0, 0, 0, 0, 0, 0, 0, 0, 5], Array(10).fill(1), 20);
  assert.equal(a.bersyarat!.biayaMaksMiliar, null); assert.equal(a.bersyarat!.pengali, null); assert.equal(a.bersyarat!.sebab, "manfaat_kurang_sering"); assert.equal(a.bersyarat!.sudahTerpenuhi, false);
  assert.equal(a.bersyarat!.kalimat, "Walau biayanya nol, manfaat pengguna hanya positif pada 10% simulasi (layak bersyarat perlu sedikitnya 20%), jadi bukan biaya yang menghalangi: manfaatnya sendiri terlalu jarang muncul.");
  assert.equal(a.biayaMaksMiliar, null, "batas layak juga tak ada"); assert.equal(cariPengaliImpas([0, 0, 0, 0, 0, 0, 0, 0, 0, 5], Array(10).fill(1), "bersyarat"), null);
  for (const [pvM, pvB, kini] of [[[5, 5], [1, 1], 0], [[], [], 10], [[5, 5], [0, 0], 10]] as const) assert.equal(hitungBiayaImpas([...pvM], [...pvB], kini).bersyarat, null, "tak dapat dihitung ⇒ tak ada batas kedua");
  assert.equal(cariPengaliImpas([], [], "bersyarat"), null); assert.equal(cariPengaliImpas([1], [1, 1], "bersyarat"), null, "panjang tak sama");
  const b = hitungBiayaImpas([0, 0, 0, 5, 5], [1, 1, 1, 1, 1], 20); // positif 40%: tak pernah layak (perlu 80%), tetapi sedikitnya layak bersyarat sampai biaya 5 × (P = 40% ≥ 20%)
  assert.equal(b.biayaMaksMiliar, null); assert.ok(dekat(b.bersyarat!.pengali!, 5, 1e-9) && dekat(b.bersyarat!.biayaMaksMiliar!, 100, 1e-6)); assert.equal(b.bersyarat!.sudahTerpenuhi, true);
  assert.ok(!BOCOR.test(a.bersyarat!.kalimat) && !BOCOR.test(b.bersyarat!.kalimat));
});

test("pembulatan tampilan (temuan peninjau): manfaat positif pada 319 dari 400 simulasi = 79,75% tak ditulis '80%' berdampingan dengan 'perlu sedikitnya 80%'; 79 dari 400 = 19,75% tak ditulis '20%' berdampingan dengan ambang 20%", () => {
  const pvB = Array(400).fill(1), pvM = (positif: number) => Array.from({ length: 400 }, (_, i) => (i < positif ? 3 : 0));
  const b = hitungBiayaImpas(pvM(319), pvB, 100);
  assert.equal(b.sebab, "manfaat_kurang_sering"); assert.ok(dekat(b.pangsaManfaatPositif, 0.7975, 1e-12));
  assert.equal(b.kalimat, "Biaya bukan penentu proyek ini: bahkan bila biayanya nol, manfaat pengguna hanya positif pada 79,8% simulasi (perlu sedikitnya 80%), jadi menurunkan biaya saja tidak membuatnya layak.");
  assert.doesNotMatch(b.kalimat, /pada 80% simulasi/); assert.ok(dekat(b.bersyarat!.pengali!, 3, 1e-9), "sedikitnya layak bersyarat sampai 3 × biaya kini");
  const c = hitungBiayaImpas(pvM(320), pvB, 100); assert.equal(c.sebab, null, "tepat 80% positif ⇒ biaya impas layak ada"); assert.ok(dekat(c.pengali!, 3, 1e-9));
  const d = hitungBiayaImpas(pvM(79), pvB, 100);
  assert.match(d.kalimat, /hanya positif pada 19,8% simulasi \(perlu sedikitnya 80%\)/); assert.match(d.bersyarat!.kalimat, /hanya positif pada 19,8% simulasi \(layak bersyarat perlu sedikitnya 20%\)/); assert.doesNotMatch(d.bersyarat!.kalimat, /pada 20% simulasi/);
  const e = hitungBiayaImpas(pvM(80), pvB, 100); assert.match(e.kalimat, /hanya positif pada 20% simulasi/); assert.ok(e.bersyarat!.biayaMaksMiliar !== null, "tepat 20% positif ⇒ batas bersyarat ada");
});

test("katalog bawaan: batas biaya layak bersyarat berangka pada sedikitnya 3 aksi dan berlaku ujung ke ujung (di batas P ≥ 20% dan bukan belum layak; pada 1,05 × batas P < 20% dan belum layak); angka pembulatan tak berdampingan dengan ambang yang belum dicapai", (t) => {
  const berangka: Array<{ id: string; bangun: (biaya?: number) => Project; bs: NonNullable<BiayaImpas["bersyarat"]>; kini: number }> = [];
  let jumlahAksi = 0;
  for (const tp of daftarTemplat()) for (const a of tp.aksi) {
    const lok = tp.lokasiBawaan ?? { lon: zona.lon, lat: zona.lat };
    const bangun = (biayaRpMiliar?: number) => buatProyekLogistik({ templatId: tp.id, aksiId: a.id, mulai: 2027, id: "u", lon: lok.lon, lat: lok.lat, ...(tp.arketipe === "ruas_jaringan" ? { lon2: lok.lon + 0.05, lat2: lok.lat } : {}), ...(biayaRpMiliar !== undefined ? { biayaRpMiliar } : {}) });
    const k = ringkasanProyek(ctx, scn([bangun()]), "u")!.ringkasanKeputusan, bi = k.biayaImpas!, id = `${tp.id}/${a.id}`;
    jumlahAksi++;
    assert.ok(bi.bersyarat, `${id}: batas kedua selalu ada (berangka atau beralasan)`);
    // peluang positif yang belum mencapai ambang tak boleh tampil sebagai ambang itu sendiri setelah dibulatkan
    if (bi.pangsaManfaatPositif < AMBANG_PELUANG_LAYAK - 1e-12) assert.doesNotMatch(bi.kalimat, /pada 80% simulasi/, `${id}: ${bi.kalimat}`);
    if (bi.pangsaManfaatPositif < AMBANG_PELUANG_BELUM - 1e-12) assert.doesNotMatch(bi.bersyarat!.kalimat, /pada 20% simulasi/, `${id}: ${bi.bersyarat!.kalimat}`);
    assert.ok(!BOCOR.test(bi.kalimat) && !BOCOR.test(bi.bersyarat!.kalimat), id);
    if (bi.bersyarat!.biayaMaksMiliar !== null) {
      assert.ok(bi.bersyarat!.pengali! > 0 && dekat(bi.bersyarat!.biayaMaksMiliar!, bi.bersyarat!.pengali! * bi.biayaKiniMiliar, 1e-9 * bi.bersyarat!.biayaMaksMiliar!), id);
      assert.equal(bi.bersyarat!.sudahTerpenuhi, k.rekomendasi !== "belum_layak", `${id}: sudahTerpenuhi sesuai status kartu (${k.rekomendasi})`);
      if (bi.biayaMaksMiliar !== null) assert.ok(bi.bersyarat!.biayaMaksMiliar! >= bi.biayaMaksMiliar * (1 - 1e-12), `${id}: batas bersyarat ≥ batas layak`);
      berangka.push({ id, bangun, bs: bi.bersyarat!, kini: bi.biayaKiniMiliar });
    } else assert.equal(bi.bersyarat!.sebab, "manfaat_kurang_sering", id);
  }
  t.diagnostic(`${berangka.length} dari ${jumlahAksi} aksi katalog bawaan punya batas bersyarat berangka: ${berangka.map(b => b.id).join(", ")}`);
  assert.equal(jumlahAksi, 41); assert.ok(berangka.length >= 3, `hanya ${berangka.length} aksi katalog dengan batas bersyarat berangka`);
  for (const c of berangka.filter(b => b.bs.biayaMaksMiliar! >= 0.05).slice(0, 6)) {
    const di = ringkasanProyek(ctx, scn([c.bangun(c.bs.biayaMaksMiliar! * 0.999)]), "u")!.ringkasanKeputusan, atas = ringkasanProyek(ctx, scn([c.bangun(c.bs.biayaMaksMiliar! * 1.05)]), "u")!.ringkasanKeputusan;
    assert.ok(di.peluangRasioMinSatu >= AMBANG_PELUANG_BELUM && di.rekomendasi !== "belum_layak", `${c.id} di batas: P ${di.peluangRasioMinSatu} ${di.rekomendasi}`);
    assert.ok(atas.peluangRasioMinSatu < AMBANG_PELUANG_BELUM && atas.rekomendasi === "belum_layak", `${c.id} pada 1,05 × batas: P ${atas.peluangRasioMinSatu} ${atas.rekomendasi}`);
  }
});
