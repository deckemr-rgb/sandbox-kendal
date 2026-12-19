// Uji GALAT SAMPEL Monte Carlo (putaran 2, temuan peninjau T4: "P tanpa galat"): kartu keputusan memakai 80–120 simulasi, padahal pada n = 120 tiga dari 185 keputusan sapuan peninjau berbeda dari n = 3000
// (|ΔP| terbesar 0,08). Perbaikan: bawaan kartu n ≥ 400 (SAMPEL_MIN_KEPUTUSAN), keputusan membawa `sampel`, `peluangGalatBaku`, dan `pratinjau` bila n lebih kecil; teks aturan menyebut n dan galat baku.
// Putaran 3 (temuan: galat baku binomial runtuh jadi 0,000 di P = 0% atau 100%, padahal acuan n = 3000 memberi P = 0,1% pada tiga aksi katalog ⇒ "pasti" yang palsu): `peluangGalatBaku` memakai cara Agresti–Coull
// (p~ = (x + 2)/(n + 4), akar(p~(1 − p~)/(n + 4)), tak pernah 0 bila n > 0), `peluangSelang95` = selang Wilson, `peluangTeks` = "66% (± 2,4 poin)" di tengah dan "0% (selang 95%: 0–1%)" di tepi. Titik P tetap x/n dan aturan keputusan tak berubah.
// Sapuan penuh 205 kasus (n = 400 vs 3000, benih bawaan) berjalan pada uji biasa (kira-kira 70 detik satu inti); untuk uji cepat setempat: SAPUAN_SAMPEL=cepat memakai himpunan bagian tetap (setiap ke-31 kasus).
// Hasil terukur (benih bawaan, terhadap n = 3000): n = 60 ⇒ 7 keputusan berbeda, |ΔP| 0,141; n = 80 ⇒ 7, 0,110; n = 120 ⇒ 3, 0,083; n = 400 ⇒ 0, 0,025. Tiga benih lain pada n = 400: 6 dari 555 berbeda, |ΔP| 0,076 (spesifikasi §9).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks } from "./simulasi.ts";
import { daftarTemplat } from "./templat-proyek.ts";
import { buatProyekLogistik, keProyekUmum } from "./logistik.ts";
import { hasilSistem, masukanProyek } from "./hasil-sistem.ts";
import { ringkasanProyek } from "./ringkasan-proyek.ts";
import { ATURAN_KEPUTUSAN, SAMPEL_BAWAAN, SAMPEL_MIN_KEPUTUSAN, aturanKeputusan, galatBakuPeluang, peluangDiTepi, persenPeluang, selangPeluang95, susunKeputusan, teksPeluang, teksSelangPeluang } from "./ketidakpastian.ts";
import { dekat, rentangNb } from "./uji-bantu.ts";
import type { Project } from "./jenis.ts";

const masuk = (sampel: number, peluang: number) => susunKeputusan({
  ada: true, rasio: { p10: 0, p50: 0.9, p90: 2.5 }, rasioH10: { p10: 0, p50: 0.5, p90: 1.5 }, peluang, torn: [], kondisi: () => null, sebab: ["Titik sempit tetap di Tahap 1."], catatanSyarat: [],
  peringatanTitikSempit: null, titikSempitSetelah: "t2", titikSempitSebelum: "t1", horizonEkonomi: 33, horizonDariUmur: true, umurEkonomis: rentangNb(20, 30, 40), tahunAwal: 2026, subjek: "pengguna", sampel,
});
/** Galat baku Agresti–Coull menurut definisi bukunya (x berhasil dari n); ditulis ulang di sini agar uji tak bergantung pada fungsi yang diuji. */
const acGalat = (x: number, n: number) => { const pt = (x + 2) / (n + 4); return Math.sqrt((pt * (1 - pt)) / (n + 4)); };
const Z95 = 1.959963984540054;

test("galatBakuPeluang (Agresti–Coull): emas tangan pada n = 400; TAK PERNAH nol bila n > 0 (juga di P = 0 dan P = 1, tempat rumus binomial langsung runtuh); nol hanya bila n = 0; simetris; terbesar di tengah", () => {
  // 200 dari 400: p~ = 202/404 = 0,5 ⇒ akar(0,25/404) = 0,0248759 (rumus binomial langsung memberi 0,025)
  assert.ok(dekat(galatBakuPeluang(0.5, 400), Math.sqrt(0.25 / 404), 1e-15) && dekat(galatBakuPeluang(0.5, 400), 0.0248759, 1e-7));
  // 0 dari 400: p~ = 2/404 ⇒ akar(2 × 402 ÷ 404³) = 0,0034919 (0,35 poin persentase), BUKAN 0
  assert.ok(dekat(galatBakuPeluang(0, 400), Math.sqrt((2 * 402) / 404 ** 3), 1e-15) && dekat(galatBakuPeluang(0, 400), 0.0034919, 1e-7));
  assert.ok(dekat(galatBakuPeluang(1, 400), galatBakuPeluang(0, 400), 1e-15), "simetris: 400 dari 400 sama dengan 0 dari 400");
  assert.ok(dekat(galatBakuPeluang(0.2, 400), acGalat(80, 400), 1e-15) && dekat(galatBakuPeluang(0.2, 400), 0.0200107, 1e-7)); // 80 dari 400: p~ = 82/404
  for (const n of [1, 10, 60, 400, 3000]) for (let x = 0; x <= n; x += Math.max(1, Math.floor(n / 50))) assert.ok(galatBakuPeluang(x / n, n) > 0, `x = ${x}, n = ${n}`);
  assert.equal(galatBakuPeluang(0.3, 0), 0); assert.equal(galatBakuPeluang(0, 0), 0, "tanpa simulasi tak ada galat yang dapat dihitung");
  for (const p of [0, 0.01, 0.05, 0.2, 0.35, 0.65, 0.95, 1]) assert.ok(galatBakuPeluang(p, 400) < galatBakuPeluang(0.5, 400), `P = ${p}`);
  const rasio = galatBakuPeluang(0.37, 1600) / galatBakuPeluang(0.37, 400); assert.ok(rasio > 0.49 && rasio < 0.51, `n dikali empat ⇒ galat baku kira-kira setengah: ${rasio}`);
  assert.ok(galatBakuPeluang(0, 3000) < galatBakuPeluang(0, 400), "lebih banyak simulasi ⇒ lebih pasti");
  assert.equal(SAMPEL_MIN_KEPUTUSAN, 400); assert.equal(SAMPEL_BAWAAN, 400, "bawaan Monte Carlo = batas bawah dasar keputusan");
});

test("selangPeluang95 (Wilson): emas pada n = 400 (0 berhasil: 0–0,95%; 400 berhasil: 99,05–100%; 200 berhasil: 45,12–54,88%); memuat titik, di dalam [0, 1], menyempit dengan n; tanpa simulasi [0, 1]", () => {
  const z2 = Z95 * Z95;
  const [l0, h0] = selangPeluang95(0, 400); assert.equal(l0, 0, "tepat 0, tanpa sisa galat pembulatan"); assert.ok(dekat(h0, z2 / (400 + z2), 1e-12) && dekat(h0, 0.0095123, 1e-7));
  const [l1, h1] = selangPeluang95(1, 400); assert.equal(h1, 1); assert.ok(dekat(l1, 400 / (400 + z2), 1e-12) && dekat(l1, 0.9904877, 1e-7));
  const [lm, hm] = selangPeluang95(0.5, 400); assert.ok(dekat(lm, 0.4512345, 1e-7) && dekat(hm, 0.5487655, 1e-7));
  const [l9, h9] = selangPeluang95(9 / 400, 400); assert.ok(dekat(l9, 0.0118816, 1e-7) && dekat(h9, 0.0422027, 1e-7), "9 dari 400");
  for (const n of [10, 60, 400, 3000]) for (let x = 0; x <= n; x += Math.max(1, Math.floor(n / 25))) {
    const [lo, hi] = selangPeluang95(x / n, n);
    assert.ok(lo >= 0 && hi <= 1 && lo <= x / n + 1e-12 && x / n <= hi + 1e-12 && lo < hi, `x = ${x}, n = ${n}: [${lo}, ${hi}]`);
  }
  assert.ok(selangPeluang95(0.3, 3000)[1] - selangPeluang95(0.3, 3000)[0] < selangPeluang95(0.3, 400)[1] - selangPeluang95(0.3, 400)[0], "selang menyempit dengan n");
  assert.deepEqual(selangPeluang95(0.5, 0), [0, 1]);
});

test("peluangTeks: '66% (± 2,4 poin)' di tengah; '0% (selang 95%: 0–1%)' dan '100% (selang 95%: 99–100%)' di tepi (kurang dari 10 simulasi berhasil atau gagal); nol simulasi ⇒ ''; bukan 0 atau 100 tak tampil sebagai 0 atau 100", () => {
  assert.equal(teksPeluang(265 / 400, 400), "66% (± 2,4 poin)", "contoh pada kartu: 265 dari 400");
  assert.equal(teksPeluang(0, 400), "0% (selang 95%: 0–1%)"); assert.equal(teksPeluang(1, 400), "100% (selang 95%: 99–100%)");
  assert.equal(teksPeluang(1 / 3000, 3000), "0,03% (selang 95%: 0–0,2%)", "1 dari 3000: bukan 0, bukan '0%'");
  assert.equal(teksPeluang(0.5, 0), ""); assert.doesNotMatch(teksPeluang(0, 400), /± ?0[,.]0/, "tak ada '± 0,0 poin'");
  assert.equal(teksSelangPeluang(0, 400), "0–1"); assert.equal(teksSelangPeluang(9 / 400, 400), "1,1–4,3", "dibulatkan ke luar: 1,19–4,22 ⇒ 1,1–4,3");
  // batas 'tepi': tepat 10 berhasil (atau gagal) bukan tepi; 9 ya
  assert.equal(peluangDiTepi(9 / 400, 400), true); assert.equal(peluangDiTepi(10 / 400, 400), false); assert.equal(peluangDiTepi(391 / 400, 400), true); assert.equal(peluangDiTepi(390 / 400, 400), false); assert.equal(peluangDiTepi(0.5, 0), false);
  assert.equal(persenPeluang(0), "0"); assert.equal(persenPeluang(1), "100"); assert.equal(persenPeluang(0.5), "50"); assert.equal(persenPeluang(0.001), "0,1"); assert.equal(persenPeluang(1 / 3000), "0,03"); assert.equal(persenPeluang(0.9975), "99,8");
  assert.equal(persenPeluang(399.5 / 400), "99,9", "99,875% bukan '100'"); assert.equal(persenPeluang(0.99999), "99,99", "bukan '100,00'"); assert.equal(persenPeluang(0.000001), "0,01", "bukan '0,00'");
  // pembulatan tak boleh menaruh P di ambang yang belum dicapai: 79,75% ⇒ '79,8' (bukan '80', padahal status belum layak), 19,6% ⇒ '19,6' (bukan '20')
  assert.equal(persenPeluang(319 / 400), "79,8"); assert.equal(persenPeluang(0.7995), "79,9"); assert.equal(persenPeluang(0.8), "80"); assert.equal(persenPeluang(0.2), "20"); assert.equal(persenPeluang(0.196), "19,6"); assert.equal(persenPeluang(0.2004), "20");
  assert.equal(persenPeluang(0.794), "79"); assert.equal(persenPeluang(0.66), "66");
});

test("susunKeputusan: 400 simulasi ⇒ bukan pratinjau, kalimat angka menyebut galat baku dan n; 80 simulasi ⇒ pratinjau dan catatan 'bukan dasar keputusan'; aturan menyebut n dan galat baku; di tepi selang 95%, bukan '± 0'", () => {
  const k = masuk(400, 0.45);
  assert.equal(k.sampel, 400); assert.equal(k.pratinjau, false); assert.ok(dekat(k.peluangGalatBaku, acGalat(180, 400), 1e-15));
  assert.match(k.alasan[0], /peluang manfaat ≥ biaya 45% \(galat baku sekitar ±2,5 poin persentase pada 400 simulasi\)\.$/); assert.doesNotMatch(k.alasan[0], /PRATINJAU/);
  assert.equal(k.peluangTeks, "45% (± 2,5 poin)"); assert.ok(k.peluangSelang95[0] < 0.45 && 0.45 < k.peluangSelang95[1]);
  assert.match(k.aturan, /pada 400 simulasi berbenih tetap\./); assert.doesNotMatch(k.aturan, /PRATINJAU/);
  assert.match(k.aturan, /galat baku \(cara Agresti–Coull, tak pernah nol\) = akar dari P' × \(1 − P'\) ÷ \(400 \+ 4\) dengan P' = \(x \+ 2\) ÷ \(400 \+ 4\) untuk x simulasi yang berhasil, paling besar ±2,5 poin persentase/);
  assert.match(k.aturan, /selang 95% Wilson, bukan "± 0"/);
  assert.match(k.aturan, /sudah versi 2|versi 2/); assert.match(k.aturan, /P = peluang rasio ≥ 1 di antara simulasi\./, "kalimat yang dikenali penyaring istilah UI tetap ada");
  const p = masuk(80, 0.45);
  assert.equal(p.sampel, 80); assert.equal(p.pratinjau, true); assert.ok(dekat(p.peluangGalatBaku, acGalat(36, 80), 1e-15));
  assert.match(p.alasan[0], /\(galat baku sekitar ±5,4 poin persentase pada 80 simulasi: PRATINJAU cepat, bukan dasar keputusan\)\.$/);
  assert.match(p.aturan, /pada 80 simulasi berbenih tetap \(PRATINJAU cepat: kurang dari 400 simulasi, bukan dasar keputusan\)/); assert.match(p.aturan, /paling besar ±5,5 poin persentase/);
  assert.equal(masuk(400, 0.45).aturan, aturanKeputusan(400)); assert.equal(ATURAN_KEPUTUSAN, aturanKeputusan(SAMPEL_BAWAAN));
  const nol = masuk(0, 0); assert.equal(nol.sampel, 0); assert.equal(nol.pratinjau, false, "tanpa simulasi bukan 'pratinjau'"); assert.equal(nol.peluangGalatBaku, 0); assert.deepEqual(nol.peluangSelang95, [0, 1]); assert.equal(nol.peluangTeks, "");
  assert.equal(masuk(399, 0.5).pratinjau, true); assert.equal(masuk(400, 0.5).pratinjau, false, "batas tepat 400 bukan pratinjau");
  // tepi: 0 dan 400 dari 400 simulasi berhasil. Galat baku TIDAK 0; yang tampil selang 95% (tanpa angka galat baku yang tampak bertentangan dengannya)
  const e0 = masuk(400, 0), e1 = masuk(400, 1);
  assert.ok(e0.peluangGalatBaku > 0.0034 && dekat(e0.peluangGalatBaku, e1.peluangGalatBaku, 1e-15)); assert.equal(e0.peluangRasioMinSatu, 0, "titik P tetap x/n");
  assert.equal(e0.peluangTeks, "0% (selang 95%: 0–1%)"); assert.equal(e1.peluangTeks, "100% (selang 95%: 99–100%)");
  assert.deepEqual(e0.peluangSelang95, selangPeluang95(0, 400)); assert.deepEqual(e1.peluangSelang95, selangPeluang95(1, 400));
  assert.match(e0.alasan[0], /peluang manfaat ≥ biaya 0% \(selang 95%: 0–1% pada 400 simulasi\)\.$/); assert.match(e1.alasan[0], /peluang manfaat ≥ biaya 100% \(selang 95%: 99–100% pada 400 simulasi\)\.$/);
  assert.doesNotMatch(e0.alasan[0], /±0,0|galat baku sekitar ±0/);
  // pembulatan: 319 dari 400 = 79,75% belum mencapai ambang layak 80% ⇒ tampil '79,8%', bukan '80%'; tepat 80% tampil '80%'
  assert.match(masuk(400, 319 / 400).alasan[0], /peluang manfaat ≥ biaya 79,8% \(/); assert.doesNotMatch(masuk(400, 319 / 400).alasan[0], /biaya 80%/); assert.match(masuk(400, 0.8).alasan[0], /peluang manfaat ≥ biaya 80% \(/);
});

// ---- kartu proyek nyata -----------------------------------------------------------------------------------------------------------------------------------------------------------
const world = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(world);
const zmax = [...world.zones].sort((a, b) => b.penduduk - a.penduduk || a.id.localeCompare(b.id))[0];
const scn = (proyek: Project[]) => ({ proyek, anggaranTahunanRpMiliar: 100_000, moda: "motor" as const, tahunAwal: 2026, horizon: 10 });

test("kartu proyek: bawaan 400 simulasi (jalur templat dan jalur akses), galat baku mengikuti P; permintaan kecil (pratinjau peta) ditandai pratinjau dan teks aturan ikut", () => {
  const rs = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, id: "u", lon: zmax.lon, lat: zmax.lat });
  const k = ringkasanProyek(ctx, scn([rs]), "u")!.ringkasanKeputusan;
  assert.equal(k.sampel, 400); assert.equal(k.pratinjau, false); assert.ok(dekat(k.peluangGalatBaku, acGalat(Math.round(k.peluangRasioMinSatu * 400), 400), 1e-12));
  assert.equal(k.peluangTeks, teksPeluang(k.peluangRasioMinSatu, 400)); assert.ok(k.peluangSelang95[0] <= k.peluangRasioMinSatu && k.peluangRasioMinSatu <= k.peluangSelang95[1]);
  assert.ok(k.aturan.includes("pada 400 simulasi")); assert.equal(k.lensa!.kedua!.nama, "akses");
  const kecil = ringkasanProyek(ctx, scn([rs]), "u", { sampel: 80, sampelTemplat: 80 })!.ringkasanKeputusan;
  assert.equal(kecil.sampel, 80); assert.equal(kecil.pratinjau, true); assert.match(kecil.aturan, /PRATINJAU cepat/); assert.match(kecil.alasan[0], /PRATINJAU cepat, bukan dasar keputusan/);
  const z = world.zones[3];
  const murni: Project = { id: "b1", nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan", lon: z.lon, lat: z.lat, kapasitas: 30_000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 20 };
  const a = ringkasanProyek(ctx, scn([murni]), "b1")!.ringkasanKeputusan, ak = ringkasanProyek(ctx, scn([murni]), "b1", { sampel: 60 })!.ringkasanKeputusan;
  assert.equal(a.sampel, 400); assert.equal(a.pratinjau, false); assert.equal(ak.sampel, 60); assert.equal(ak.pratinjau, true);
  assert.ok(a.peluangGalatBaku > 0 && ak.peluangGalatBaku > 0, "kartu jalur akses juga membawa galat baku (tak pernah 0)"); assert.equal(a.peluangTeks, teksPeluang(a.peluangRasioMinSatu, 400)); assert.equal(ak.peluangTeks, teksPeluang(ak.peluangRasioMinSatu, 60));
});

test("tiga aksi katalog yang acuan n = 3000-nya P = 0,1% padahal n = 400 memberi 0 simulasi berhasil: galat baku TIDAK 0, selang 95% memuat acuan, teks '0% (selang 95%: 0–1%)' (bukan '0% ± 0,0 poin pasti')", () => {
  for (const [tid, aid] of [["terminal_bus", "perluas_tunggu"], ["terminal_bus", "tambah_loket"], ["pasar_rakyat", "tambah_lapak"]] as const) {
    const t = daftarTemplat().find(x => x.id === tid)!, lok = t.lokasiBawaan ?? { lon: zmax.lon, lat: zmax.lat };
    const p = buatProyekLogistik({ templatId: tid, aksiId: aid, mulai: 2027, id: "u", lon: lok.lon, lat: lok.lat });
    const k = ringkasanProyek(ctx, scn([p]), "u", { sampel: 400 })!.ringkasanKeputusan, acuan = ringkasanProyek(ctx, scn([p]), "u", { sampel: 3000, sampelTemplat: 3000 })!.ringkasanKeputusan;
    assert.equal(acuan.sampel, 3000);
    assert.equal(k.peluangRasioMinSatu, 0, `${tid}/${aid}: tak satu pun dari 400 simulasi berhasil`);
    assert.ok(acuan.peluangRasioMinSatu > 0 && acuan.peluangRasioMinSatu < 0.002, `${tid}/${aid}: acuan n = 3000 memberi ${acuan.peluangRasioMinSatu} (bukan 0)`);
    assert.ok(k.peluangGalatBaku > 0.0034, `${tid}/${aid}: galat baku ${k.peluangGalatBaku}`);
    assert.ok(k.peluangSelang95[0] === 0 && k.peluangSelang95[1] >= acuan.peluangRasioMinSatu, `${tid}/${aid}: selang ${k.peluangSelang95} memuat acuan ${acuan.peluangRasioMinSatu}`);
    assert.equal(k.peluangTeks, "0% (selang 95%: 0–1%)"); assert.match(k.alasan[0], /peluang manfaat ≥ biaya 0% \(selang 95%: 0–1% pada 400 simulasi\)/); assert.doesNotMatch(k.alasan[0], /±0,0/);
    assert.equal(k.rekomendasi, "belum_layak"); assert.equal(acuan.rekomendasi, "belum_layak", "status tak berubah: hanya kejujuran ketidakpastiannya");
  }
});

// ---- sapuan peninjau: n = 400 vs n = 3000 --------------------------------------------------------------------------------------------------------------------------------------------
const kasus = (() => {
  const hasil: Array<{ nama: string; t: ReturnType<typeof daftarTemplat>[number]; u: NonNullable<ReturnType<typeof keProyekUmum>>; m: ReturnType<typeof masukanProyek> }> = [];
  for (const t of daftarTemplat()) {
    const lok = t.lokasiBawaan ?? { lon: zmax.lon, lat: zmax.lat };
    for (const a of t.aksi) for (const pc of [0.1, 0.2, 0.3, 0.5, 1]) {
      const p = buatProyekLogistik({ templatId: t.id, aksiId: a.id, mulai: 2027, id: "x", lon: lok.lon, lat: lok.lat, ...(t.arketipe === "ruas_jaringan" ? { lon2: lok.lon + 0.05, lat2: lok.lat } : {}) });
      const u = keProyekUmum({ ...p, biayaRpMiliar: p.biayaRpMiliar * pc })!;
      hasil.push({ nama: `${t.id}/${a.id} ×${pc}`, t, u, m: masukanProyek(world, t, [u], { tahunAwal: 2026, horizon: 10, skenario: "dasar" }) });
    }
  }
  return hasil;
})();
const nilai = (k: (typeof kasus)[number], n: number) => { const h = hasilSistem(world, k.t, [k.u], k.m, { sampel: n }).keputusan; return { rek: h.rekomendasi, P: h.peluangRasioMinSatu, galat: h.peluangGalatBaku, selang: h.peluangSelang95, teks: h.peluangTeks }; };
const BENTUK_TEKS = /^\d+(,\d+)?% \((± \d+,\d poin|selang 95%: \d+(,\d)?–\d+(,\d)?%)\)$/;

test(`sapuan peninjau (${kasus.length} kasus: templat × aksi × pengali biaya): status pada n = 400 sama dengan n = 3000 pada sedikitnya 99% kasus dan |ΔP| ≤ 0,06; galat baku selalu > 0 dan selang 95% memuat acuan n = 3000 pada sedikitnya 40 dari 41 aksi katalog bawaan`, (t) => {
  const penuh = process.env.SAPUAN_SAMPEL !== "cepat";
  assert.equal(kasus.length, 205, "himpunan kasus peninjau: templat × aksi × skala biaya 0,1/0,2/0,3/0,5/1");
  const pilih = kasus.filter((_, i) => penuh || i % 31 === 0);
  let beda = 0, maks = 0, dalam = 0, dalam37 = 0, n37 = 0, tepi = 0;
  for (const k of pilih) {
    const x = nilai(k, 400), acuan = nilai(k, 3000);
    if (x.rek !== acuan.rek) beda++;
    maks = Math.max(maks, Math.abs(x.P - acuan.P));
    // peluang tak pernah tampil sebagai kepastian palsu: galat baku > 0, selang memuat titik, teks berbentuk tetap (tengah: ± poin; tepi: selang 95%)
    assert.ok(x.galat > 0, `${k.nama}: galat baku ${x.galat}`); assert.ok(x.selang[0] <= x.P && x.P <= x.selang[1], `${k.nama}: selang ${x.selang} memuat ${x.P}`);
    assert.match(x.teks, BENTUK_TEKS, k.nama); assert.equal(x.teks.includes("selang 95%"), peluangDiTepi(x.P, 400), `${k.nama}: teks tepi hanya bila kurang dari 10 simulasi berhasil atau gagal`);
    if (peluangDiTepi(x.P, 400)) tepi++;
    const ada = acuan.P >= x.selang[0] - 1e-12 && acuan.P <= x.selang[1] + 1e-12;
    if (ada) dalam++;
    if (k.nama.endsWith("×1")) { n37++; if (ada) dalam37++; }
  }
  t.diagnostic(`n = 400 vs 3000: ${beda} dari ${pilih.length} keputusan berbeda, |ΔP| terbesar ${maks.toFixed(3)}; selang 95% memuat acuan pada ${dalam} dari ${pilih.length} kasus (${dalam37} dari ${n37} aksi katalog bawaan); ${tepi} kasus di tepi`);
  assert.ok(pilih.length >= 6 && (!penuh || pilih.length === 205));
  assert.ok(beda / pilih.length <= 0.01 + 1e-12, `${beda} dari ${pilih.length} keputusan pada n = 400 berbeda dari n = 3000 (batas 1%)`);
  assert.ok(maks <= 0.06, `|ΔP| terbesar ${maks.toFixed(3)} (batas 0,06)`);
  if (penuh) {
    assert.equal(n37, 41, "41 aksi katalog bawaan"); assert.ok(dalam37 >= 40, `acuan n = 3000 berada dalam selang 95% n = 400 pada ${dalam37} dari 41 aksi katalog bawaan (batas 40)`);
    assert.ok(dalam / pilih.length >= 0.95, `${dalam} dari ${pilih.length} kasus (batas 95%)`);
  } else assert.ok(dalam >= pilih.length - 1, `${dalam} dari ${pilih.length} kasus`);
});
