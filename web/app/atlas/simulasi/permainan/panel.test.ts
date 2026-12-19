// Uji murni (node:test) untuk bagian panel yang tidak memerlukan React: format, penolakan anggaran, pemilih desa, kartu model, dan teks rumus vs konstanta kode.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FAMILIES } from "./mesin/jenis.ts";
import type { ProjectCheck } from "./mesin/jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "./mesin/parameter.ts";
import { LAPISAN_KESEDIAAN } from "./mesin/akses.ts";
import { IRISAN_JAM_MINIMAL } from "./mesin/rumus.ts";
import { awamkanIstilah, idAngka, mnt, nf1, pesanIsiAngka, rp } from "./format.ts";
import { hasilDariCek, pesanTolak, ringkasLajuTeks, saranAnggaranDariCek, saringDesa, zonaKecamatanBps } from "./bantu.ts";
import { KATA_STATUS_RENTANG, awamkan, awamkanLabelRentang, daftarSyarat, hasilSyarat, metodeDikirim, pesanRentang, rentangTampil, type InfoRentang, type Kartu, type StatusRentang } from "./kartu-model-bantu.ts";
import { RUMUS, SAMPEL_USULAN_TEKS, dk } from "./rumus-teks.ts";
import { ATURAN_KEPUTUSAN } from "./mesin/ketidakpastian.ts";

test("rp: satu gaya satuan (miliar / juta), tanpa singkatan M atau jt", () => {
  assert.equal(rp(7), "Rp7,00 miliar");
  assert.equal(rp(20), "Rp20,00 miliar");
  assert.equal(rp(0.7), "Rp700 juta");
  assert.equal(rp(0), "Rp0");
  assert.equal(rp(0.0001), "kurang dari Rp1 juta");
  assert.equal(rp(-1.5), "−Rp1,50 miliar");
  assert.equal(rp(0.99996), "Rp1,00 miliar");
  for (const v of [0.2, 3, 9.004, 12, 0.5, 250]) assert.doesNotMatch(rp(v), /\bM\b|\bjt\b/);
});

test("mnt: menit satu desimal di mana pun", () => {
  assert.equal(mnt(1.5), "1,5 menit");
  assert.equal(mnt(2), "2,0 menit");
});

test("idAngka: presisi seragam (≥ 1 → 2 desimal), bilangan kecil dan ribuan dibiarkan", () => {
  assert.equal(idAngka("Akses 14,889 sudah"), "Akses 14,89 sudah");
  assert.equal(idAngka("target 0,0042 per orang"), "target 0,0042 per orang");
  assert.equal(idAngka("kapasitas 12.345 kursi"), "kapasitas 12.345 kursi");
  assert.equal(idAngka("rasio 1.59× dan 39.8%"), "rasio 1,59× dan 39,8%");
  assert.equal(idAngka("MAE 0,1077 ≤ 0,95 × 0,1324"), "MAE 0,1077 ≤ 0,95 × 0,1324");
});

const cek = (p: Partial<ProjectCheck>): ProjectCheck => ({ ok: false, alasan: [], pelanggaran: [], ...p });
const kata = (t: string) => t.trim().split(/\s+/).length;

test("pesanTolak: solusi di awal, ringkas (≤ 40 kata), tidak mengulang per tahun", () => {
  const banyak = cek({ alasan: ["a"], pelanggaran: [2026, 2027, 2028].map(t => ({ tahun: t, terpakai: 9, batas: 3, selisih: 6, saranMulai: null })) });
  const t = pesanTolak(banyak);
  assert.match(t, /^Turunkan biaya/);
  assert.ok(kata(t) <= 40, t);
  assert.match(t, /Anggaran 2026 butuh Rp9,00 miliar, batasnya Rp3,00 miliar/);
  assert.match(t, /2 tahun lain/);
  const geser = pesanTolak(cek({ pelanggaran: [{ tahun: 2026, terpakai: 9, batas: 3, selisih: 6, saranMulai: 2029 }] }));
  assert.match(geser, /^Geser mulai ke 2029/);
  assert.ok(kata(geser) <= 40);
  // tanpa pelanggaran anggaran: `ringkas` dari mesin dipakai, lalu alasan pertama
  assert.equal(pesanTolak({ ...cek({}), ringkas: "Lokasi di luar Kendal." }), "Lokasi di luar Kendal.");
  assert.equal(pesanTolak(cek({ alasan: ["Pilih lokasi proyek."] })), "Pilih lokasi proyek.");
});

test("saringDesa: substring tanpa peduli huruf besar-kecil pada nama atau kecamatan; awalan didahulukan", () => {
  const z = [{ id: "1", nama: "Sukorejo", kecamatan: "Sukorejo" }, { id: "2", nama: "Kaliwungu", kecamatan: "Kaliwungu Selatan" }, { id: "3", nama: "Rejosari", kecamatan: "Boja" }];
  assert.deepEqual(saringDesa(z, "rejo").map(x => x.id).sort(), ["1", "3"]);
  assert.equal(saringDesa(z, "rejo")[0].id, "3", "nama diawali kata kunci lebih dulu");
  assert.deepEqual(saringDesa(z, "selatan").map(x => x.id), ["2"]);
  assert.deepEqual(saringDesa(z, "  ").length, 3);
  assert.deepEqual(saringDesa(z, "tidakada"), []);
});

test("kartu model: tujuh syarat promosi, hasil dibaca dari alasan, pengenal internal diterjemahkan", () => {
  const s = daftarSyarat({ ambang: { nFasilitasMin: 20, rasioMae: 0.95, cakupanMin: 0.75, cakupanMaks: 0.85, selisihF8Maks: 0.15 } });
  assert.equal(s.length, 7);
  assert.match(s[0].penjelasan, /20 fasilitas/);
  assert.match(s[4].penjelasan, /75–85%/);
  const lolos = hasilSyarat({ status: "dipromosikan", n_fasilitas: 292, mae_model: 0.1, mae_aturan_ahli: 0.14, alasan: [
    "Fasilitas 292 ≥ 20: syarat ukuran terpenuhi.", "MAE model 0,1144 ≤ 0,95 × MAE aturan ahli 0,1467 (= 0,1393): lulus.",
    "MAE model 0,1144 ≤ 0,95 × MAE konstanta rata-rata 0,1542 (= 0,1464): lulus.", "Pada skenario dasar saja (n=292): MAE model 0,1088 ≤ 0,95 × min(aturan 0,1514, konstanta 0,1381) (= 0,1312): lulus.",
    "Cakupan interval 0,7978 ∈ [0,75; 0,85]: lulus.", "Semua syarat terpenuhi: model dipromosikan untuk keluarga ini.", "Stabil: model dipilih pada 5 dari 5 ulangan.",
    "Sesuai dengan F8: selisih median 0,1113 ≤ 0,15: lulus."] });
  assert.deepEqual(lolos.hasil, Array(7).fill("lulus"));
  const gagal = hasilSyarat({ status: "aturan", n_fasilitas: 115, mae_model: 0.12, mae_aturan_ahli: 0.15, alasan: [
    "Fasilitas 115 ≥ 20: syarat ukuran terpenuhi.", "MAE model 0,1211 ≤ 0,95 × MAE aturan ahli 0,1572 (= 0,1493): lulus.", "MAE model 0,1211 ≤ 0,95 × MAE konstanta rata-rata 0,1643 (= 0,1561): lulus.",
    "Pada skenario dasar saja (n=115): MAE model 0,1043 > 0,95 × min(aturan 0,1140, konstanta 0,1014) (= 0,0963): keunggulan hanya muncul pada skenario gangguan campuran.",
    "Cakupan interval 0,7688 ∈ [0,75; 0,85]: lulus.", "Memakai aturan ahli untuk keluarga ini."] });
  assert.deepEqual(gagal.hasil, ["lulus", "lulus", "lulus", "gagal", "lulus", "tidak_diperiksa", "tidak_diperiksa"]);
  assert.match(gagal.catatan[3] ?? "", /skenario gangguan campuran/);
  const kurang = hasilSyarat({ status: "data_kurang", n_fasilitas: 6, mae_model: 0, mae_aturan_ahli: 0, alasan: ["Data kurang: 6 fasilitas, minimal 20. Memakai aturan ahli."] });
  assert.deepEqual(kurang.hasil, ["gagal", ...Array(6).fill("tidak_diperiksa")]);
  // bentuk terstruktur dari artefak (bila ada) didahulukan
  const t = hasilSyarat({ status: "aturan", n_fasilitas: 30, mae_model: 0, mae_aturan_ahli: 0, alasan: [], syarat: [{ id: "1", lulus: true }, { id: "2", lulus: false, catatan: "gagal" }] });
  assert.deepEqual(t.hasil.slice(0, 3), ["lulus", "gagal", "tidak_diperiksa"]);
  const awam = awamkan("gbdt_dasar 0,1084; parameter.ts; cakupanKirim; model_luar_rentang; KONFIG_SINTETIS_BAWAAN; ρ_f; GBDT");
  for (const jargon of ["gbdt_dasar", "parameter.ts", "cakupanKirim", "model_luar_rentang", "KONFIG_SINTETIS_BAWAAN", "ρ_f", "GBDT"]) assert.ok(!awam.includes(jargon), jargon);
});

test("teks rumus selaras dengan konstanta kode (parameter.ts, akses.ts, rumus.ts)", () => {
  const teks = (id: string) => { const r = RUMUS.find(x => x.id === id); assert.ok(r, id); return `${r.awam} ${r.teks}`; };
  const f6 = teks("F6");
  assert.ok(f6.includes(`K = ${LAPISAN_KESEDIAAN}`), "jumlah lapisan kesediaan");
  assert.match(f6, /cakupan_z = terlayani_z \/ D_z/);
  assert.doesNotMatch(f6.replace(/\(Rumus lama[^)]*\)/, ""), /cakupan = min\(1, A\/τ\)/);
  assert.ok(teks("F8").includes(`K = ${LAPISAN_KESEDIAAN}`));
  assert.match(teks("F8"), /kehilangan karena kesediaan/i);
  assert.match(teks("F8"), /kehilangan karena kapasitas/i);
  assert.ok(teks("F8").includes(`${IRISAN_JAM_MINIMAL} jam`));
  const f12 = teks("F12");
  for (const s of ["φ", "m ", "kunjungan", "penghematan", "belanja lokal"]) assert.ok(f12.includes(s), s);
  assert.match(f12, new RegExp(`η \\(${String(ASSUMPTIONS.lokal.belanja).replace(".", ",")}\\)`));
  assert.doesNotMatch(f12, /Kesempatan kerja/);
  const f13 = teks("F13");
  const opex = FAMILIES.map(f => FAMILY_PARAMS[f].opexRasio * 100);
  assert.match(f13, new RegExp(`${String(Math.min(...opex)).replace(".", ",")}–${String(Math.max(...opex)).replace(".", ",")}% biaya per tahun`));
  assert.match(teks("F11"), new RegExp(String(ASSUMPTIONS.tahunOrangPerMiliar).replace(".", ",")));
  assert.match(teks("F4"), new RegExp(`R = ${ASSUMPTIONS.rampTahun} tahun`));
});

// ---- katalog proyek, dasbor dengan/tanpa, ringkasan keputusan (memakai mesin nyata) ----
import { ATURAN_LAYANAN, aturanMesinAwam, kalimatDesa, akarAlasan, alasanNol, ambilSebabNol, ambilSebabNolJalur, angkaSatuan, dariRingkasanProyek, dariHasilSistem, dariMesin, hampirNol, kalimatJalur, kelompokTetap, keputusanLayanan, nilaiSatuan, nilaiTetap, pisahJalur, ringkasJalur, sebabDariTitikSempit, selisihAngka, selisihSatuan, susunRantai, tahunBerubahPertama, type RingkasJalur } from "./dampak-view.ts";
import { ARKETIPE_KUSTOM, KUNCI_KUSTOM_SESI, drafKosong, galatDraf, galatDrafKolom, galatFormKatalog, katalogTemplat, keTemplatMesin, muatKustom, pratinjauKatalog, serialKustom, validasiKustom } from "./katalog-mesin.ts";
import { duniaMini, skenarioKosong } from "./mesin/fixture.ts";
import { hasilProyekUmum, usulkanDariSkenario, buatProyekLogistik } from "./mesin/logistik.ts";
import { biayaBawaan } from "./mesin/proyek-umum.ts";
import { ringkasanProyek } from "./mesin/ringkasan-proyek.ts";
import { AMBANG_DESA_BERUBAH_MENIT, AMBANG_DESA_BERUBAH_WARGA, JARAK_MIN_SARAN_KM, PITA_SETARA, buatKonteks, cekProyek } from "./mesin/simulasi.ts";
import { cariTemplat } from "./mesin/templat-proyek.ts";

const dunia = duniaMini();
const ctx = { world: dunia };
const masuk = (id: string, aksiId: string, besaran?: number) => {
  const t = cariTemplat(id)!; const a = t.aksi.find(k => k.id === aksiId)!; const b = besaran ?? a.besaranBawaan;
  return { t, m: { aksiId, besaran: b, biayaMiliar: biayaBawaan(t, aksiId, b).miliar, statusBiaya: "asumsi" as const, tahunMulai: 2027, durasi: a.durasiBawaanTahun, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat, tahunAwal: 2026, horizon: 10 } };
};

test("katalog: data dari mesin, tiap templat punya tahap, aksi yang merujuk tahap sah, satuan, dan penjelasan awam", () => {
  const kat = katalogTemplat();
  assert.ok(kat.length >= 8);
  for (const id of ["rumah_sakit", "terminal_bus", "bandara", "pelabuhan", "jalan_jembatan", "kawasan_industri", "pasar_rakyat", "air_bersih"]) assert.ok(kat.some(t => t.id === id), id);
  for (const t of kat) {
    assert.ok(t.tahap.length >= 1 && t.aksi.length >= 2, t.id);
    for (const a of t.aksi) { assert.ok(t.tahap.some(h => h.id === a.tahapSasaran), `${t.id}/${a.id}`); assert.ok(a.satuanBesaran && a.deskripsiAwam.length > 10 && a.besaranMin < a.besaranMaks); }
  }
});

test("pratinjau katalog: aksi di tahap yang bukan titik sempit tidak menambah kapasitas sistem; aksi tepat sasaran menambah", () => {
  const semua = katalogTemplat();
  let tepat = 0, luar = 0;
  for (const t of semua) for (const a of t.aksi) {
    const { m } = masuk(t.id, a.id);
    const r = pratinjauKatalog(ctx, t, m);
    assert.ok(!("galat" in r), `${t.id}/${a.id}`);
    if ("pr" in r) {
      if (r.pr.menyasar) { tepat++; assert.ok(r.pr.kapasitasSesudah > r.pr.kapasitasSebelum - 1e-9); }
      else { luar++; assert.ok(Math.abs(r.pr.kapasitasSesudah - r.pr.kapasitasSebelum) < 1e-6, `${t.id}/${a.id} tidak menambah kapasitas`); }
    }
  }
  assert.ok(tepat >= 1 && luar >= 1, `ada aksi tepat (${tepat}) dan tidak tepat (${luar})`);
});

test("validasi templat kustom: pesan awam dari formulir dan gerbang validasiTemplat mesin", () => {
  const g = galatDraf(drafKosong());
  assert.ok(g.length >= 5);
  assert.ok(g.some(x => /nama/i.test(x)) && g.some(x => /penggerak/i.test(x)) && g.some(x => /kanal/i.test(x)) && g.some(x => /kapasitas/i.test(x)));
  assert.ok(galatDraf({ ...drafKosong(), nama: "Rumah sakit" }, ["rumah_sakit"]).some(x => /sudah dipakai/.test(x)));
  const baik = { ...drafKosong(), nama: "Gudang pendingin", arketipe: ARKETIPE_KUSTOM[1].id, penggerak: "volume hasil laut", permintaanAwal: 800,
    tahap: [{ label: "Ruang beku", satuan: "ton/tahun", kapasitas: 900 }, { label: "Dermaga bongkar", satuan: "ton/tahun", kapasitas: 1200 }],
    aksi: [{ label: "Tambah ruang beku", satuan: "unit", tahap: 0, kapasitasPerSatuan: 50, biayaPerSatuanMiliar: 0.8, besaranBawaan: 4 }], kanal: ["belanja_lokal_konstruksi"] };
  const v = validasiKustom(baik);
  assert.deepEqual(v.galat, []);
  assert.ok(v.templat);
  const t = keTemplatMesin(baik);
  const r = pratinjauKatalog(ctx, t, { ...masuk("terminal_bus", "tambah_bay").m, aksiId: t.aksi[0].id, besaran: 4, biayaMiliar: 3.2 }, [t]);
  assert.ok("pr" in r, "templat kustom dapat disimulasikan mesin");
});

test("dasbor dengan/tanpa: tiap templat memenuhi selisih = dengan − tanpa, rentang p10–p90 ada, dan kalimat awam menyebut pembanding", () => {
  for (const [id, aksi] of [["rumah_sakit", "tambah_tempat_tidur"], ["bandara", "tambah_apron"], ["terminal_bus", "tambah_bay"], ["pelabuhan", "pelebaran_terminal"], ["jalan_jembatan", "peningkatan_jalan"], ["pasar_rakyat", "tambah_lapak"]]) {
    const { t, m } = masuk(id, aksi);
    const h = hasilProyekUmum(ctx, [{ id: "p", nama: "p", templatId: t.id, aksiId: aksi, besaran: m.besaran, biayaMiliar: m.biayaMiliar, statusBiaya: "asumsi", tahunMulai: 2027, durasiTahun: m.durasi, lon: m.lon, lat: m.lat }], "dasar", { tahunAwal: 2026, horizon: 10, sampel: 40 }).sistem[0].hasil;
    const d = dariHasilSistem(h);
    assert.ok(d.meta.length >= 6, id);
    for (const mt of d.meta) d.tahun.forEach((_, i) => {
      const a = d.dengan[mt.id][i], b = d.tanpa[mt.id][i], s = d.selisih[mt.id][i];
      assert.ok(a !== null && b !== null && s !== null, `${id}/${mt.id}/${d.tahun[i]}: angka mesin tidak tertahan`);
      assert.ok(Math.abs(a - b - s) < 1e-6, `${id}/${mt.id}`);
    });
    const rj = ringkasJalur(d);
    assert.ok(rj.every(r => ["teramati", "diestimasi", "asumsi", "belum_tersedia"].includes(r.status) && r.awam.length > 10), id);
    assert.ok(susunRantai(d).length >= 3, id);
    assert.match(kalimatJalur(rj[0], 2036), /dibanding tanpa proyek|tidak berubah/);
    const kep = dariMesin(h.keputusan);
    assert.equal(kep.alasan.length >= 1, true); assert.ok(kep.aturan.length > 20);
  }
});

test("usulan sistem dari skenario: tiap usulan punya templat, aksi, rentang rasio terurut, dan dapat dipasang sebagai Project logistik", () => {
  const u = usulkanDariSkenario(ctx, { proyek: [], tahunAwal: 2026, horizon: 10, anggaranTahunanRpMiliar: 60 }, { n: 5 });
  assert.ok(u.length >= 1);
  for (const x of u) {
    assert.ok(x.rasioManfaatBiaya.p10 <= x.rasioManfaatBiaya.p50 + 1e-9 && x.rasioManfaatBiaya.p50 <= x.rasioManfaatBiaya.p90 + 1e-9);
    assert.ok(cariTemplat(x.templatId)?.aksi.some(a => a.id === x.aksiId));
  }
  const p = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027 });
  assert.equal(p.jenis, "logistik"); assert.ok(p.umum);
});

test("ringkasan keputusan layanan: aturan eksplisit, tiga alasan, tanpa ambang tersembunyi", () => {
  const dasar = { dTerlayani: 1200, dGapPp: 2.4, dMenit: 1.1, dTerlayaniTertinggal: 900, biayaMiliar: 12, anggaranOk: true };
  const ok = keputusanLayanan({ ...dasar });
  assert.equal(ok.rekomendasi, "layak"); assert.equal(ok.alasan.length, 3); assert.equal(ok.aturan, ATURAN_LAYANAN); assert.equal(ok.sumber, "aturan_panel");
  assert.match(ok.alasan.join(" "), /Rp10 juta per warga/);
  assert.equal(keputusanLayanan({ ...dasar, relokasiBelumDiketahui: true }).rekomendasi, "layak_bersyarat");
  assert.equal(keputusanLayanan({ ...dasar, anggaranOk: false }).rekomendasi, "belum_layak");
  assert.equal(keputusanLayanan({ ...dasar, dTerlayani: 0, dGapPp: 0, dTerlayaniTertinggal: 0 }).rekomendasi, "belum_layak");
  assert.equal(keputusanLayanan({ ...dasar, biayaMiliar: 0 }).rekomendasi, "data_kurang");
  assert.match(keputusanLayanan({ ...dasar, utilisasiBersih: 0.3 }).risikoUtama.join(" "), /30 %/);
});

test("kartu model: 11 syarat dari artefak dengan hasil per id (lulus true/false/null) dan alasan", () => {
  const def = ["ukuran", "target_bervariasi", "mae_vs_f8", "mae_vs_konstanta", "mae_vs_aturan_ahli", "dasar_vs_f8", "dasar_vs_konstanta", "cakupan", "kestabilan", "kesesuaian_f8", "rentang_fitur"]
    .map(id => ({ id, judul: id, kalimat_awam: `Syarat ${id}.`, ambang_teks: "≥ 1", tahap: id === "rentang_fitur" ? "saat_dipakai" : "kartu" }));
  const d = daftarSyarat({ ambang: { nFasilitasMin: 20, rasioMae: 0.95 }, daftar_syarat: def });
  assert.equal(d.length, 11); assert.equal(d[10].tahap, "saat_dipakai"); assert.equal(d[2].ambangTeks, "≥ 1");
  const h = hasilSyarat({ status: "aturan", n_fasilitas: 50, mae_model: 0, mae_aturan_ahli: 0, alasan: [], syarat: [
    { id: "kestabilan", lulus: false, alasan: "Berubah pada 2 dari 5 ulangan." }, { id: "ukuran", lulus: true, alasan: "ok" }, { id: "rentang_fitur", lulus: null, alasan: "Dinilai saat dipakai." }] }, d);
  assert.equal(h.hasil.length, 11);
  assert.equal(h.hasil[0], "lulus"); assert.equal(h.hasil[8], "gagal"); assert.equal(h.hasil[10], "tidak_diperiksa"); assert.equal(h.hasil[3], "tidak_diperiksa");
  assert.match(h.catatan[8] ?? "", /2 dari 5/);
});

test("ringkasan proyek mesin → tampilan: keputusan, titik sempit apa adanya, dampak turunan, catatan jujur", () => {
  const kx = buatKonteks(dunia);
  const proyek = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
  const scn = { ...skenarioKosong(2026, 10, 60), proyek: [proyek] };
  const r = ringkasanProyek(kx, scn, proyek.id, { sampel: 40, sampelTemplat: 40 });
  assert.ok(r);
  const v = dariRingkasanProyek(r!);
  assert.ok(v.keputusan.alasan.length >= 1 && v.keputusan.alasan.length <= 3);
  assert.ok(v.titikSempit && v.titikSempit.length > 10);
  assert.equal(typeof v.menyasarTitikSempit, "boolean");
  assert.ok(v.dampak && v.dampak.meta.length >= 4);
  assert.ok(v.tahun >= 2026);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Perbaikan panel proyek: penolakan anggaran, isian katalog, templat kustom, alasan nol, bahasa awam, teks rumus, kartu model
// ---------------------------------------------------------------------------------------------------------------------------------
import { AMBANG_KEYAKINAN_RENDAH, AMBANG_KEYAKINAN_TINGGI, AMBANG_PELUANG_BELUM, AMBANG_PELUANG_LAYAK, BENIH_BAWAAN, SAMPEL_BAWAAN, VERSI_ATURAN_KEPUTUSAN } from "./mesin/ketidakpastian.ts";
import { DISKONTO } from "./mesin/dampak-turunan.ts";
import { HORIZON_PEMBANDING_TAHUN, UMUR_EKONOMIS_BAWAAN, UMUR_EKONOMIS_MAKS_TAHUN } from "./mesin/ekonomi-proyek.ts";
import { ASUMSI_NILAI_WARGA, SAMPEL_RINGKASAN } from "./mesin/ringkasan-proyek.ts";
import { JARAK_MIN_USULAN_KM } from "./mesin/usulan.ts";
import { MENIT_PENGARUH } from "./mesin/hasil-sistem.ts";
import { FAKTOR_WAKTU_MIN } from "./mesin/koridor.ts";
import { waktuTempuhMenit } from "./mesin/rumus.ts";
import type { BudgetViolation } from "./mesin/jenis.ts";

const cekGagal = (p: Partial<ProjectCheck> = {}): ProjectCheck => ({ ok: false, alasan: [], pelanggaran: [], ...p });
const langgar = (terpakai: number, tahun = 2027, saranMulai: number | null = null): BudgetViolation => ({ tahun, terpakai, batas: 20, selisih: terpakai - 20, saranMulai });

test("saranAnggaranDariCek: kebutuhan terbesar dibulatkan ke atas ke Rp10 juta; bukan soal anggaran = tidak ada saran", () => {
  assert.equal(saranAnggaranDariCek({ pelanggaran: [] }), undefined);
  assert.equal(saranAnggaranDariCek({ pelanggaran: [langgar(99.871), langgar(40, 2028)] }), 99.88);
  assert.equal(saranAnggaranDariCek({ pelanggaran: [langgar(50)] }), 50, "angka yang sudah bulat tidak naik");
  assert.equal(saranAnggaranDariCek({ pelanggaran: [langgar(Number.NaN), langgar(-3), langgar(0)] }), undefined, "angka tak sah diabaikan");
});

test("hasilDariCek: lolos = ok; penolakan anggaran memuat ringkasan, solusi, saran anggaran, dan tahun mulai; penolakan lain memakai alasan mesin", () => {
  assert.deepEqual(hasilDariCek(cekGagal({ ok: true })), { ok: true });
  const a = hasilDariCek(cekGagal({ alasan: ["Rinci tahun 2027", "Rinci tahun 2028"], pelanggaran: [langgar(99.871, 2027, null), langgar(60, 2028, 2029)], ringkas: "Anggaran terlampaui pada 2027–2028.", solusi: "Mulai paling awal 2029." }));
  assert.equal(a.ok, false);
  if (a.ok) return;
  assert.deepEqual(a.alasan, ["Anggaran terlampaui pada 2027–2028.", "Mulai paling awal 2029."], "dua kalimat, tidak mengulang rincian per tahun");
  assert.equal(a.saranAnggaranMiliar, 99.88);
  assert.equal(a.saranMulaiTahun, 2029, "tahun mulai pertama yang diketahui");
  // tanpa solusi: hanya ringkasan; tanpa ringkasan: alasan pertama mesin
  const b = hasilDariCek(cekGagal({ alasan: ["Alasan pertama.", "Alasan kedua."], pelanggaran: [langgar(30)] }));
  assert.ok(!b.ok && b.alasan.length === 1 && b.alasan[0] === "Alasan pertama.");
  // bukan soal anggaran
  const c = hasilDariCek(cekGagal({ alasan: ["Besaran 5 unit di luar batas wajar 1–4.", "Tahun mulai tidak sah."] }));
  assert.ok(!c.ok); if (!c.ok) { assert.deepEqual(c.alasan, ["Besaran 5 unit di luar batas wajar 1–4.", "Tahun mulai tidak sah."]); assert.equal(c.saranAnggaranMiliar, undefined); assert.ok(!("saranMulaiTahun" in c)); }
  // tanpa alasan sama sekali: kalimat bawaan, bukan larik kosong
  const d = hasilDariCek(cekGagal());
  assert.ok(!d.ok && d.alasan.length === 1 && d.alasan[0].length > 10);
  // bahasa awam: angka bertitik desimal ditulis koma dan istilah "keluarga layanan" diganti
  const e = hasilDariCek(cekGagal({ alasan: ["Keluarga layanan proyek tidak dikenal; biaya 1.5 miliar."] }));
  assert.ok(!e.ok && e.alasan[0] === "Jenis layanan proyek tidak dikenal; biaya 1,5 miliar.");
});

test("penolakan anggaran dari mesin nyata: saran anggaran membuat proyek yang sama lolos", () => {
  const kx = buatKonteks(dunia);
  const proyek = buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pengerukan_alur", mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
  const sempit = { ...skenarioKosong(2026, 10, 20), proyek: [] };
  const cek = cekProyek(kx, sempit, proyek);
  assert.equal(cek.ok, false, "biaya jauh di atas anggaran Rp20 miliar per tahun");
  assert.ok(cek.pelanggaran.length >= 1);
  const h = hasilDariCek(cek);
  assert.ok(!h.ok);
  if (h.ok) return;
  assert.ok(h.alasan.length >= 1 && h.alasan.length <= 2);
  for (const k of h.alasan) assert.doesNotMatch(k, /\d\.\d/, "tanpa titik desimal");
  assert.ok(h.saranAnggaranMiliar !== undefined && h.saranAnggaranMiliar > 20);
  const terbesar = Math.max(...cek.pelanggaran.map(v => v.terpakai));
  assert.ok(h.saranAnggaranMiliar >= terbesar - 1e-9 && h.saranAnggaranMiliar < terbesar + 0.0101, "dibulatkan ke atas hanya sampai Rp10 juta");
  const longgar = { ...sempit, anggaranTahunanRpMiliar: h.saranAnggaranMiliar };
  const ulang = cekProyek(kx, longgar, proyek);
  assert.equal(ulang.ok, true, "dengan anggaran sebesar saran, proyek yang sama lolos");
  assert.deepEqual(hasilDariCek(ulang), { ok: true });
});

const drafBaik = () => ({ ...drafKosong(), nama: "Gudang pendingin", arketipe: ARKETIPE_KUSTOM[1].id, penggerak: "volume hasil laut", permintaanAwal: 800,
  tahap: [{ label: "Ruang beku", satuan: "ton/tahun", kapasitas: 900 }, { label: "Dermaga bongkar", satuan: "ton/tahun", kapasitas: 1200 }],
  aksi: [{ label: "Tambah ruang beku", satuan: "unit", tahap: 0, kapasitasPerSatuan: 50, biayaPerSatuanMiliar: 0.8, besaranBawaan: 4 }], kanal: ["belanja_lokal_konstruksi"] });

test("galatDrafKolom: pesan per kolom berurutan seperti di layar; biaya nol ditolak di kolomnya; draf sah tanpa galat", () => {
  assert.deepEqual(galatDrafKolom(drafBaik()), {});
  const k = galatDrafKolom(drafKosong());
  const kunci = Object.keys(k);
  for (const x of ["nama", "penggerak", "permintaanAwal", "tahap.0.label", "tahap.0.satuan", "tahap.0.kapasitas", "aksi.0.label", "aksi.0.satuan", "aksi.0.kapasitasPerSatuan", "aksi.0.biaya", "kanal"]) assert.ok(kunci.includes(x), x);
  assert.equal(kunci[0], "nama", "kolom pertama di layar = nama");
  assert.ok(kunci.indexOf("nama") < kunci.indexOf("penggerak") && kunci.indexOf("penggerak") < kunci.indexOf("tahap.0.label") && kunci.indexOf("tahap.0.label") < kunci.indexOf("aksi.0.label") && kunci.indexOf("aksi.0.label") < kunci.indexOf("kanal"), "urutan = urutan kolom");
  const nol = galatDrafKolom({ ...drafBaik(), aksi: [{ ...drafBaik().aksi[0], biayaPerSatuanMiliar: 0 }] });
  assert.deepEqual(Object.keys(nol), ["aksi.0.biaya"]);
  assert.match(nol["aksi.0.biaya"], /lebih dari Rp0/);
  const kembar = galatDrafKolom({ ...drafBaik(), tahap: [{ label: "Ruang beku", satuan: "ton", kapasitas: 9 }, { label: "ruang  beku", satuan: "ton", kapasitas: 9 }] });
  assert.match(kembar["tahap.1.label"] ?? "", /sama dengan tahap lain/);
  assert.match(galatDrafKolom({ ...drafBaik(), nama: "Rumah sakit" }, ["rumah_sakit"]).nama, /sudah dipakai/);
  assert.deepEqual(galatDraf(drafKosong()), Object.values(galatDrafKolom(drafKosong())), "galatDraf = nilai galatDrafKolom");
  for (const pesan of Object.values(k)) assert.ok(pesan.length > 10 && !/undefined|NaN/.test(pesan), pesan);
});

test("galatFormKatalog: besaran, biaya, tahun mulai, lama bangun, dan operasi dalam horizon diperiksa di kolomnya masing-masing", () => {
  const aksi = { besaranMin: 1, besaranMaks: 10, satuanBesaran: "unit" };
  const ok = { besaran: 5, biaya: 3, mulai: 2027, durasi: 2 };
  assert.deepEqual(galatFormKatalog(aksi, ok, 2026, 10), {});
  assert.match(galatFormKatalog(aksi, { ...ok, besaran: 0 }, 2026, 10).besaran ?? "", /antara 1 dan 10 unit/);
  assert.match(galatFormKatalog(aksi, { ...ok, besaran: 11 }, 2026, 10).besaran ?? "", /antara 1 dan 10 unit/);
  assert.equal(galatFormKatalog(aksi, { ...ok, besaran: 10 }, 2026, 10).besaran, undefined, "batas atas masih sah");
  for (const biaya of [0, -1, Number.NaN]) assert.match(galatFormKatalog(aksi, { ...ok, biaya }, 2026, 10).biaya ?? "", /lebih dari Rp0/);
  for (const mulai of [2025, 2036, 2027.5]) assert.match(galatFormKatalog(aksi, { ...ok, mulai }, 2026, 10).mulai ?? "", /2026–2035/);
  for (const durasi of [0, 7, 1.5]) assert.equal(galatFormKatalog(aksi, { ...ok, durasi }, 2026, 10).durasi, "Lama bangun 1–6 tahun.");
  const lewat = galatFormKatalog(aksi, { ...ok, mulai: 2034, durasi: 2 }, 2026, 10);
  assert.match(lewat.durasi ?? "", /2036/); assert.match(lewat.durasi ?? "", /2035/);
  assert.deepEqual(galatFormKatalog(aksi, { ...ok, mulai: 2033, durasi: 2 }, 2026, 10), {}, "beroperasi tepat di tahun terakhir masih sah");
  const mulaiSalah = galatFormKatalog(aksi, { ...ok, mulai: 2040, durasi: 2 }, 2026, 10);
  assert.ok(mulaiSalah.mulai && mulaiSalah.durasi === undefined, "satu galat per sebab: mulai salah tidak ikut memunculkan galat durasi");
});

test("templat kustom sesi: simpan lalu muat kembali sama; teks rusak, bentrok id bawaan, duplikat, dan templat tak sah disaring; paling banyak 20", () => {
  assert.equal(typeof KUNCI_KUSTOM_SESI, "string");
  const t = keTemplatMesin(drafBaik());
  assert.deepEqual(muatKustom(serialKustom([t])), [t]);
  for (const x of [null, undefined, "", "bukan json", "{}", "[1,2]", "[null]", "123"]) assert.deepEqual(muatKustom(x), [], String(x));
  assert.deepEqual(muatKustom(serialKustom([{ ...t, id: "rumah_sakit" }])), [], "id sama dengan templat bawaan");
  assert.equal(muatKustom(serialKustom([t, t, { ...t }])).length, 1, "duplikat id dibuang");
  assert.deepEqual(muatKustom(serialKustom([{ ...t, tahap: [] }])), [], "templat yang ditolak validasiTemplat mesin");
  const banyak = Array.from({ length: 25 }, (_, i) => keTemplatMesin({ ...drafBaik(), nama: `Jenis percobaan ${String.fromCharCode(97 + i)}` }));
  assert.equal(new Set(banyak.map(x => x.id)).size, 25);
  assert.equal(muatKustom(serialKustom(banyak)).length, 20);
  // proyek memuat salinan templat kustom, sehingga dapat dihitung ulang setelah halaman dimuat ulang tanpa daftar templat sesi
  const proyek = buatProyekLogistik({ templatId: t.id, aksiId: t.aksi[0].id, mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat }, [t]);
  assert.equal(proyek.umum?.templatKustom?.id, t.id);
});

test("alasan nol: sebabNol dibaca apa adanya dari mesin; sebab dari titik sempit hanya bila tahap proyek bukan titik sempit; tidak pernah menebak", () => {
  for (const x of [undefined, null, {}, { sebabNol: null }, { sebabNol: { kode: "x" } }, { sebabNol: { kode: "x", kalimat: "" } }, { sebabNol: { kode: 5, kalimat: 7 } }]) assert.equal(ambilSebabNol(x), undefined, JSON.stringify(x));
  assert.deepEqual(ambilSebabNol({ sebabNol: { kode: "kapasitas_tak_berubah", kalimat: "Tahap bukan titik sempit.", tahun: 2031 } }), { kode: "kapasitas_tak_berubah", kalimat: "Tahap bukan titik sempit.", tahun: 2031 });
  assert.deepEqual(ambilSebabNol({ sebabNol: { kode: 3, kalimat: "Ada." } }), { kode: "", kalimat: "Ada.", tahun: undefined });
  assert.equal(sebabDariTitikSempit(null), undefined);
  assert.equal(sebabDariTitikSempit(undefined), undefined);
  assert.equal(sebabDariTitikSempit({ sasaranAdalahTitikSempit: true, kalimat: "Menyasar titik sempit." }), undefined);
  const s = sebabDariTitikSempit({ sasaranAdalahTitikSempit: false, kalimat: "Titik sempit sistem adalah Alur dan kolam.", tahapSasaranLabel: "Dermaga" });
  assert.equal(s?.kode, "kapasitas_tak_berubah");
  assert.match(s?.kalimat ?? "", /^Titik sempit sistem adalah Alur dan kolam\. Proyek ini menambah kapasitas tahap Dermaga yang bukan titik sempit/);
  assert.doesNotMatch(sebabDariTitikSempit({ sasaranAdalahTitikSempit: false, kalimat: "Kalimat tanpa titik akhir" })?.kalimat ?? "", /\.\./);
});

const jalur = (id: string, selisih: number, satuan = "warga"): RingkasJalur => ({ id, label: id, satuan, status: "asumsi", awam: "Penjelasan awam jalur ini.", akhir: { dengan: selisih, tanpa: 0, selisih }, baik: hampirNol(selisih) ? null : selisih > 0, berubah: !hampirNol(selisih), tertahan: false });

test("sebab nol per jalur dari mesin: bentuk Record dibaca, bentuk tunggal lama tetap terbaca, jalur turunan dikelompokkan menurut akar penyebab", () => {
  const rec = { sebabNol: { manfaat_pengguna: { kode: "kapasitas_tak_berubah", kalimat: "Dermaga cukup, Alur jadi titik sempit." }, investasi: { kode: "bergantung_kanal_nol", kalimat: 'Dihitung dari "Manfaat pengguna" yang bernilai nol: Dermaga cukup, Alur jadi titik sempit.' },
    tenaga: { kode: "bergantung_kanal_nol", kalimat: 'Dihitung dari "Investasi" yang bernilai nol: Dihitung dari "Manfaat pengguna" yang bernilai nol: Dermaga cukup, Alur jadi titik sempit.' }, rusak: { kode: 1 }, kosong: { kode: "x", kalimat: "" } } };
  const j = ambilSebabNolJalur(rec)!;
  assert.deepEqual(Object.keys(j).sort(), ["investasi", "manfaat_pengguna", "tenaga"], "entri tanpa kalimat dibuang");
  assert.equal(ambilSebabNol(rec)?.kode, "kapasitas_tak_berubah", "sebab umum = manfaat pengguna");
  assert.equal(ambilSebabNolJalur({ sebabNol: { kode: "x", kalimat: "Tunggal." } }), undefined, "bentuk tunggal bukan Record");
  assert.equal(ambilSebabNol({ sebabNol: { kode: "x", kalimat: "Tunggal." } })?.kalimat, "Tunggal.");
  for (const x of [undefined, null, {}, { sebabNol: null }, { sebabNol: [] }, { sebabNol: {} }]) { assert.equal(ambilSebabNolJalur(x), undefined); assert.equal(ambilSebabNol(x), undefined); }
  assert.equal(akarAlasan(j.tenaga.kalimat), "Dermaga cukup, Alur jadi titik sempit.");
  assert.equal(akarAlasan("Tanpa awalan."), "Tanpa awalan.");
  // pengelompokan: tiga jalur sebab sama = satu kelompok; jalur yang baru berubah nanti dan jalur tanpa penjelasan terpisah
  const d = { sebabNol: j.manfaat_pengguna, sebabNolJalur: j, tahun: [2030, 2031, 2032], selisih: { a: [0, 0, 0], b: [0, 0, 0], c: [0, 0, 0], d: [0, 0, 5], e: [0, 0, 0] } as Record<string, number[]> };
  const mk = (id: string) => jalur(id, 0);
  const grup = kelompokTetap([mk("manfaat_pengguna"), mk("investasi"), mk("tenaga"), mk("d"), mk("e")], d, 2030);
  assert.deepEqual(grup.map(g => g.jenis), ["sebab", "nanti", "sama"]);
  assert.deepEqual(grup[0].jalur.map(r => r.id), ["manfaat_pengguna", "investasi", "tenaga"]);
  assert.equal(grup[0].teks, "Dermaga cukup, Alur jadi titik sempit.");
  assert.match(grup[1].teks, /Belum berubah pada 2030; baru berubah mulai 2032/);
  assert.deepEqual(grup[2].jalur.map(r => r.id), ["e"]);
  assert.equal(tahunBerubahPertama(d, "d"), 2032); assert.equal(tahunBerubahPertama(d, "a"), undefined);
  // tahun lain: pada 2032 jalur d sudah berubah (tidak ikut daftar tetap); pada 2031 masih "nanti" dengan tahun mulai yang sama
  assert.match(kelompokTetap([mk("d")], d, 2031)[0].teks, /pada 2031; baru berubah mulai 2032/);
});

test("sebab nol dari mesin nyata: proyek di tahap yang bukan titik sempit dijelaskan per jalur; manfaat nol karena biaya di atas alternatif dijelaskan", () => {
  const hitung = (templatId: string, aksiId: string) => {
    const { t, m } = masuk(templatId, aksiId);
    return { t, h: hasilProyekUmum(ctx, [{ id: "p", nama: "p", templatId, aksiId, besaran: m.besaran, biayaMiliar: m.biayaMiliar, statusBiaya: "asumsi", tahunMulai: 2027, durasiTahun: m.durasi, lon: m.lon, lat: m.lat }], "dasar", { tahunAwal: 2026, horizon: 10, sampel: 40 }).sistem[0].hasil };
  };
  const a = hitung("pelabuhan", "perluasan_dermaga");
  const va = dariHasilSistem(a.h, a.t);
  assert.ok(va.sebabNolJalur && va.sebabNolJalur.manfaat_pengguna, "mesin menjelaskan manfaat pengguna nol");
  assert.equal(va.sebabNol?.kode, va.sebabNolJalur.manfaat_pengguna.kode);
  const rjA = ringkasJalur(va, va.tahun[va.tahun.length - 1]);
  const manfaat = rjA.find(r => r.id === "manfaat_pengguna")!;
  assert.ok(alasanNol(manfaat, va), "kartu manfaat pengguna punya alasan nol");
  const grupA = kelompokTetap(pisahJalur(rjA).tetap, va, va.tahun[va.tahun.length - 1]);
  for (const g of grupA) assert.ok(g.teks.length > 10 && g.jalur.length >= 1);
  const adaSebab = grupA.filter(g => g.jenis === "sebab").flatMap(g => g.jalur.map(r => r.id));
  assert.ok(adaSebab.length >= 1, "jalur turunan yang nol dijelaskan");
  // setiap jalur turunan yang dijelaskan mesin memang bernilai nol sepanjang horizon
  for (const id of Object.keys(va.sebabNolJalur)) assert.ok((va.selisih[id] ?? []).every(v => v !== null && hampirNol(v)), `${id} nol sepanjang horizon`);
  const b = hitung("pelabuhan", "pengerukan_alur");
  const vb = dariHasilSistem(b.h, b.t);
  assert.ok(vb.sebabNol && ["biaya_di_atas_alternatif", "kapasitas_tak_terpakai", "kapasitas_tak_berubah"].includes(vb.sebabNol.kode) || (vb.selisih.manfaat_pengguna ?? []).some(v => v !== null && !hampirNol(v)));
});

test("pisahJalur, alasanNol, nilaiTetap: jalur berubah dan manfaat pengguna jadi kartu; sisanya dilipat; nol rupiah selalu bersebab atau diakui belum dijelaskan", () => {
  const { utama, tetap } = pisahJalur([jalur("a", 5), jalur("b", 0), jalur("manfaat_pengguna", 0, "Rp miliar"), jalur("c", 0.001)]);
  assert.deepEqual(utama.map(r => r.id), ["a", "manfaat_pengguna"]);
  assert.deepEqual(tetap.map(r => r.id), ["b", "c"]);
  const nolRp = jalur("manfaat_pengguna", 0, "Rp miliar");
  const sebab = { sebabNol: { kode: "kapasitas_tak_berubah", kalimat: "Tahap yang ditambah bukan titik sempit." } };
  assert.equal(alasanNol(nolRp, sebab), "Tahap yang ditambah bukan titik sempit.");
  assert.equal(alasanNol(nolRp, { sebabNol: { kode: "ada_manfaat", kalimat: "Ada manfaat." } }), null, "ada manfaat: tidak ada yang perlu dijelaskan");
  assert.equal(alasanNol(nolRp, {}), null);
  assert.equal(alasanNol(jalur("b", 0), sebab), null, "hanya manfaat pengguna yang dijelaskan per jalur");
  assert.equal(alasanNol(jalur("manfaat_pengguna", 7, "Rp miliar"), sebab), null, "jalur yang berubah tidak butuh alasan nol");
  assert.equal(nilaiTetap(nolRp, sebab), "tidak ada manfaat: Tahap yang ditambah bukan titik sempit.");
  assert.match(nilaiTetap(nolRp, {}), /tidak ada manfaat \(penyebab belum dijelaskan mesin\)/);
  assert.equal(nilaiTetap(jalur("b", 0, "warga"), sebab), "0,00 warga");
  assert.doesNotMatch(nilaiTetap(nolRp, {}), /^Rp0/, "tidak ditulis polos Rp0 tanpa sebab");
});

test("angkaSatuan, nilaiSatuan, selisihAngka: satu aturan format; satuan rupiah menyatu, satuan lain dipisah; selisih bertanda minus sungguhan", () => {
  assert.deepEqual(angkaSatuan(7.41, "Rp miliar"), { angka: rp(7.41), satuan: "" });
  assert.deepEqual(angkaSatuan(1234.5, "warga"), { angka: "1.235", satuan: "warga" });
  assert.deepEqual(angkaSatuan(12.34, " ton/tahun "), { angka: "12,3", satuan: "ton/tahun" });
  assert.deepEqual(angkaSatuan(1.234, "menit"), { angka: "1,23", satuan: "menit" });
  assert.equal(nilaiSatuan(5, "ton/tahun"), "5,00 ton/tahun");
  assert.equal(nilaiSatuan(7.41, "Rp miliar"), rp(7.41));
  assert.equal(selisihAngka(-3.5, "unit"), "−3,50");
  assert.equal(selisihAngka(3.5, "unit"), "+3,50");
  assert.equal(selisihAngka(0, "unit"), "0,00");
  assert.equal(selisihSatuan(-3.5, "unit"), "−3,50 unit");
  assert.equal(selisihSatuan(2, "Rp miliar"), `+${rp(2)}`);
});

test("awamkanIstilah dan idAngka: kunci jenis efek, singkatan studi kelayakan, p10–p90, pp, dan 'keluarga layanan' diganti bahasa awam", () => {
  assert.equal(awamkanIstilah("Efek biaya_satuan (Alur) turun 12 pp"), "Penurunan biaya per satuan layanan (Alur) turun 12 poin persentase");
  assert.equal(awamkanIstilah("Efek kapasitas Dermaga dan Efek kecepatan jalan"), "Tambahan kapasitas Dermaga dan Peningkatan kecepatan jalan");
  assert.equal(awamkanIstilah("FS pelabuhan menyimpulkan ENPV/BCR positif; ENPV saja; BCR saja."), "studi kelayakan pelabuhan menyimpulkan nilai manfaat bersih dan rasio manfaat-biaya positif; nilai manfaat bersih saja; rasio manfaat-biaya saja.");
  assert.equal(awamkanIstilah("Keluarga layanan ini dan keluarga layanan lain"), "Jenis layanan ini dan jenis layanan lain");
  const campur = awamkanIstilah("Efek biaya_satuan; ENPV/BCR; ENPV; BCR; FS pelabuhan; FS Kendal; p10–p90; 5 pp");
  for (const jargon of [/biaya_satuan/, /\bENPV\b/, /\bBCR\b/, /\bFS\b/, /p10/, /p90/, /\d pp\b/]) assert.doesNotMatch(campur, jargon);
  assert.equal(awamkanIstilah("Pada 5 persen dan 12,5 pp."), "Pada 5 persen dan 12,5 poin persentase.", "hanya angka diikuti pp yang diganti");
  assert.equal(awamkanIstilah("apple pp"), "apple pp", "kata biasa tidak disentuh");
  assert.equal(idAngka("Rasio 1.2345 dan 0.5 serta 12 %"), "Rasio 1,23 dan 0,5 serta 12%");
  assert.equal(idAngka("Efek biaya_satuan 1.5"), "Penurunan biaya per satuan layanan 1,5", "idAngka sekaligus mengawamkan istilah");
});

test("kartu model: angka 'model' memakai metode yang dikirim menurut artefak (metode_terkirim), bukan varian lain", () => {
  const kartu = JSON.parse(readFileSync(new URL("../../../../public/data/permainan/kartu-model.v1.json", import.meta.url), "utf8")) as Kartu;
  const k = metodeDikirim(kartu.perbandingan);
  assert.ok(kartu.perbandingan.keseluruhan[k], "metode yang dikirim punya metrik");
  if (kartu.perbandingan.metode_terkirim) assert.equal(k, kartu.perbandingan.metode_terkirim);
  const m = { mae: 0.1, rmse: 0.2, cakupan: 0.8, n: 10 };
  assert.equal(metodeDikirim({ keseluruhan: { gbdt_dasar: m, gbdt_dasar_teori: m } }), "gbdt_dasar", "tak tercatat: gbdt_dasar");
  assert.equal(metodeDikirim({ keseluruhan: { gbdt_dasar: m }, metode_terkirim: "tidak_ada" }), "gbdt_dasar", "tercatat tetapi tanpa metrik: gbdt_dasar");
  assert.equal(metodeDikirim({ keseluruhan: { gbdt_dasar: m, gbdt_dasar_teori: m }, metode_terkirim: "gbdt_dasar_teori" }), "gbdt_dasar_teori");
});

test("teks rumus sistem proyek: butir F9b dan F16–F23 ada berurutan dengan contoh hitung; angka di teks sama dengan konstanta mesin", () => {
  const ids = RUMUS.map(r => r.id);
  const urut = ["F9–F10", "F9b", "F11", "F15", "F16", "F17", "F17b", "F18", "F18b", "F19", "F20", "F20b", "F21", "F22", "F23", "Tapak", "Catatan"];
  for (const id of urut) assert.ok(ids.includes(id), id);
  const posisi = urut.map(id => ids.indexOf(id));
  assert.deepEqual([...posisi].sort((a, b) => a - b), posisi, "urutan butir di dokumentasi");
  assert.equal(new Set(ids).size, ids.length, "id butir unik");
  const semua = (id: string) => { const r = RUMUS.find(x => x.id === id)!; return `${r.awam} ${r.teks} ${r.contoh ?? ""}`; };
  for (const id of ["F1", "F9–F10", "F9b", "F16", "F17", "F17b", "F18", "F19", "F20", "F21", "F23"]) assert.ok((RUMUS.find(x => x.id === id)?.contoh ?? "").length > 40, `${id} punya contoh hitung`);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  // F1: waktu akses per moda dan contoh 5 km dihitung dari fungsi mesin
  const f1 = semua("F1"), wa = ASSUMPTIONS.waktuAksesMenit;
  assert.ok(f1.includes(`jalan kaki ${dk.format(wa.jalan)}, motor ${dk.format(wa.motor)}, mobil ${dk.format(wa.mobil)}, angkutan umum ${dk.format(wa.angkutan)}`));
  assert.ok(f1.includes(`${nf1.format(waktuTempuhMenit(5, "motor", ASSUMPTIONS))} menit`));
  // F9b dan Tapak: ambang desa berubah, pita setara, jarak minimal antarsaran
  const f9b = semua("F9b");
  assert.ok(f9b.includes(`≥ ${dk.format(AMBANG_DESA_BERUBAH_WARGA)} warga`) && f9b.includes(`≥ ${dk.format(AMBANG_DESA_BERUBAH_MENIT)} menit`));
  const tapak = semua("Tapak");
  assert.ok(tapak.includes(`pita ${pct(PITA_SETARA)}`) && tapak.includes(`jarak minimal ${JARAK_MIN_SARAN_KM} km`));
  assert.match(tapak, /ΔΦ tertimbang kesenjangan awal \(F9b\)/, "ukuran utama saran tapak");
  // F17b: diskonto, umur ekonomis, pembanding 10 tahun
  const f17b = semua("F17b"), d = DISKONTO.rentang;
  assert.ok(f17b.includes(`r = ${pct(d.rendah)} / ${pct(d.dasar)} / ${pct(d.tinggi)}`));
  assert.ok(f17b.includes(`paling lama ${UMUR_EKONOMIS_MAKS_TAHUN} tahun`) && f17b.includes(`memakai ${UMUR_EKONOMIS_BAWAAN.rentang.dasar} tahun`) && f17b.includes(`${HORIZON_PEMBANDING_TAHUN} tahun pertama`));
  // F18: batas zona pengaruh
  const f18 = semua("F18");
  assert.ok(f18.includes(`${MENIT_PENGARUH.layanan_area} menit (layanan dan utilitas)`) && MENIT_PENGARUH.layanan_area === MENIT_PENGARUH.utilitas);
  assert.ok(f18.includes(`${MENIT_PENGARUH.simpul_transportasi} menit (simpul transportasi dan kawasan)`) && MENIT_PENGARUH.simpul_transportasi === MENIT_PENGARUH.kawasan_ekonomi);
  assert.ok(f18.includes(`${MENIT_PENGARUH.ruas_jaringan} menit dari koridor`));
  // F19: sampel, benih, versi aturan, ambang peluang dan keyakinan
  const f19 = semua("F19");
  assert.ok(f19.includes(`1…${SAMPEL_BAWAAN}`) && f19.includes(`benih ${BENIH_BAWAAN}`) && f19.includes(`${SAMPEL_BAWAAN} kali`));
  assert.ok(f19.includes(`versi ${VERSI_ATURAN_KEPUTUSAN}`) && f19.includes(`P < ${pct(AMBANG_PELUANG_BELUM)}`) && f19.includes(`P ≥ ${pct(AMBANG_PELUANG_LAYAK)}`));
  assert.ok(f19.includes(`lebih dari ${pct(AMBANG_KEYAKINAN_RENDAH)} ⇒ rendah`) && f19.includes(`${pct(AMBANG_KEYAKINAN_TINGGI)} atau kurang ⇒ tinggi`));
  // F20: jumlah sampel pengusul sama dengan sumber mesin (konstanta tidak diekspor), jarak minimal antarcalon
  const f20 = semua("F20");
  const sumberUsulan = readFileSync(new URL("./mesin/usulan.ts", import.meta.url), "utf8");
  const cocok = sumberUsulan.match(/(?:export\s+)?const SAMPEL_USULAN\s*=\s*(\d+)/);
  assert.ok(cocok, "SAMPEL_USULAN ada di mesin/usulan.ts");
  assert.equal(SAMPEL_USULAN_TEKS, Number(cocok![1]));
  assert.ok(f20.includes(`${SAMPEL_USULAN_TEKS} sampel`) && f20.includes(`jarak minimum ${JARAK_MIN_USULAN_KM} km`));
  // F21: lantai pengali waktu di kendaraan
  assert.ok(semua("F21").includes(`max(${dk.format(FAKTOR_WAKTU_MIN)}`));
  // F23: sampel ringkasan dan asumsi nilai per warga
  const f23 = semua("F23"), w = ASUMSI_NILAI_WARGA;
  assert.ok(f23.includes(`${SAMPEL_RINGKASAN} sampel`));
  assert.ok(f23.includes(`(${w.kunjunganPerWargaPerTahun.rendah}–${w.kunjunganPerWargaPerTahun.tinggi}, dasar ${w.kunjunganPerWargaPerTahun.dasar})`));
  assert.ok(f23.includes(`Rp${w.hematPerKunjunganRibuRp.rendah}–${w.hematPerKunjunganRibuRp.tinggi} ribu, dasar Rp${w.hematPerKunjunganRibuRp.dasar} ribu`));
  // tanpa jargon mentah dan tanpa kalimat usang
  for (const r of RUMUS) { const t = `${r.awam} ${r.teks}`; assert.doesNotMatch(t, /keluarga layanan/i, r.id); assert.doesNotMatch(t, /biaya_satuan|\bENPV\b|\bBCR\b/, r.id); }
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Fase 2: rentang pada semua jenis layanan (E3), laju penduduk BPS dan jumlah desa terdampak (E2/E1), kartu model baru
// ---------------------------------------------------------------------------------------------------------------------------------

const infoRentang = (status: StatusRentang | undefined, p: Partial<InfoRentang> = {}): InfoRentang => ({ rasio: 0.8, bawah: 0.45, atas: 1.05, cakupan_interval: 0.812, cakupan_se: 0.029, interval_terkalibrasi: status === "terkalibrasi", interval_status: status, batas_atas_interval: 1.199, ...p });

test("pesanRentang: tiap status punya kalimat sendiri; data kurang dan tanpa data uji tidak pernah disebut terkalibrasi atau 80%", () => {
  const per = (status: StatusRentang, asal: "model" | "f8" | "aturan" = "f8", p: Partial<InfoRentang> = {}) => pesanRentang(infoRentang(status, p), asal);
  const ok = per("terkalibrasi");
  assert.equal(ok.status, "terkalibrasi");
  assert.equal(ok.rentang, "0,45–1,05");
  assert.match(ok.kalimat, /Pada uji silang 81% ± 3 poin kasus uji jatuh di dalamnya \(sasaran 80%\)/);
  assert.match(ok.kalimat, /bukan ketidakpastian pemakaian nyata di Kendal/, "rentang F8 diberi arti jujur");
  assert.match(per("terkalibrasi", "model").kalimat, /Rentang perkiraan model: 0,45–1,05/);
  assert.match(per("terkalibrasi", "model").kalimat, /Tidak dijamin untuk Kendal/);
  const gagal = per("tidak_terkalibrasi", "model", { cakupan_interval: 0.64, cakupan_se: 0.05 });
  assert.match(gagal.tebal ?? "", /tidak terkalibrasi untuk jenis layanan ini/);
  assert.match(gagal.kalimat, /pada uji silang 64% ± 5 poin kasus uji jatuh di dalamnya, bukan 80%/);
  for (const st of ["data_kurang", "tanpa_data"] as const) {
    const m = per(st);
    assert.equal(m.tebal, null);
    assert.doesNotMatch(`${m.tebal ?? ""} ${m.kalimat}`, /terkalibrasi/i, `${st}: tidak disebut terkalibrasi`);
    assert.doesNotMatch(m.kalimat, /kasus uji jatuh|sasaran 80%/, `${st}: tanpa klaim cakupan`);
    assert.match(m.kalimat, st === "data_kurang" ? /Data kurang: .*tidak boleh dibaca sebagai 80%/ : /tidak ada di data uji/);
  }
  const lama = per("tanpa_interval", "f8", { bawah: 0.8, atas: 0.8, cakupan_interval: null, cakupan_se: null });
  assert.equal(lama.rentang, null);
  assert.equal(lama.batas, null);
  assert.match(lama.kalimat, /tanpa rentang/);
  // status turunan dari bendera lama bila mesin tak memberi interval_status
  assert.equal(pesanRentang(infoRentang(undefined, { interval_terkalibrasi: true }), "model").status, "terkalibrasi");
  assert.equal(pesanRentang(infoRentang(undefined, { interval_terkalibrasi: false }), "model").status, "tidak_terkalibrasi");
  assert.equal(pesanRentang(infoRentang(undefined, { tanpa_interval: true }), "f8").status, "tanpa_interval");
  for (const st of Object.keys(KATA_STATUS_RENTANG) as StatusRentang[]) assert.ok(KATA_STATUS_RENTANG[st].length > 3, st);
});

test("pesanRentang: batas atas rentang dibaca dari artefak (bukan 1,1 tetap) dan hanya disebut bila rentang melewati 1; angka berkoma", () => {
  const lewat = pesanRentang(infoRentang("terkalibrasi", { atas: 1.199, batas_atas_interval: 1.199 }), "f8");
  assert.match(lewat.batas ?? "", /dipotong di 1,20 \(pemakaian tertinggi yang pernah teramati/);
  assert.doesNotMatch(lewat.batas ?? "", /1,10|1,1\b/);
  const lama = pesanRentang(infoRentang("terkalibrasi", { atas: 1.1, batas_atas_interval: undefined }), "f8");
  assert.match(lama.batas ?? "", /dipotong di 1,10 /, "artefak lama: batas kelayakan 1,1 apa adanya");
  const dibawah = pesanRentang(infoRentang("data_kurang", { atas: 1.09, batas_atas_interval: 1.199 }), "f8");
  assert.match(dibawah.batas ?? "", /^Rentang tidak melewati 1,20 \(pemakaian tertinggi/, "batas atas di bawah batas teramati: tidak ditulis 'dipotong'");
  assert.doesNotMatch(dibawah.batas ?? "", /dipotong/);
  assert.equal(pesanRentang(infoRentang("terkalibrasi", { atas: 0.97 }), "f8").batas, null);
  for (const st of ["terkalibrasi", "tidak_terkalibrasi", "data_kurang", "tanpa_data"] as const) {
    const m = pesanRentang(infoRentang(st, { atas: 1.199 }), "model");
    assert.doesNotMatch(`${m.tebal ?? ""}${m.kalimat}${m.batas ?? ""}${m.rentang ?? ""}`, /\d\.\d/, st);
  }
});

test("awamkanLabelRentang: label mesin ditulis ulang tanpa singkatan; awamkan: kata keluarga menjadi jenis layanan dan huruf kapital penekanan diturunkan", () => {
  const t = awamkanLabelRentang("Interval aturan F8 (kalibrasi CV), 80 %: TIDAK terkalibrasi (cakupan di luar [75 %; 85 %]), jangan dibaca sebagai 80 %. Cakupan uji silang 99 % ± 1 poin.");
  assert.doesNotMatch(t, /\bF8\b|\bCV\b|TIDAK|2SFCA/);
  assert.match(t, /Rentang hitungan aturan tetap \(kalibrasi uji silang\)/);
  assert.match(awamkanLabelRentang("Interval aturan 2SFCA benchmark (kalibrasi CV), 80 %: data kurang"), /Rentang aturan benchmark \(kalibrasi uji silang\)/);
  assert.equal(awamkan("1 dari 12 keluarga dipromosikan; jumlah fasilitas per keluarga. Keluarga kecil."), "1 dari 12 jenis layanan dipromosikan; jumlah fasilitas per jenis layanan. Jenis layanan kecil.");
  assert.equal(awamkan("pada dunia BUATAN, bukan data nyata: SEMUA lipatan, SELURUH kecamatan, BERSARANG, TIDAK bocor"), "pada dunia buatan, bukan data nyata: semua kelompok kecamatan, seluruh kecamatan, bersarang, tidak bocor");
  assert.match(awamkan("MAE, RMSE, BPS, GBDT tetap"), /MAE, RMSE, BPS, pohon keputusan tetap/, "singkatan tidak diturunkan");
  assert.equal(awamkan("Gunakan hitungan F8 dan aturan F8 teralokasi; lipatan uji."), "Gunakan hitungan aturan tetap (F8) dan hitungan aturan tetap (F8); kelompok kecamatan uji.");
  assert.equal(awamkan("batas dijepit di batasAmati (memenuhi_nominal_dalam_toleransi)"), "batas dijepit di batas atas teramati", "pengenal internal dibuang dari teks artefak");
});

test("rentangTampil: model bila dipromosikan, selain itu hitungan aturan tetap (F8)", () => {
  const iv = (status: string) => ({ status, label: "", terkalibrasi: status === "terkalibrasi", q: 0.2, n_fasilitas_kalibrasi: 10, level_kuantil: 0.9, status_kuantil: "sendiri", cakupan: 0.8, galat_baku: 0.03, selang_95: [0.74, 0.86] as [number, number], klaster_galat_baku: "kecamatan", memenuhi_nominal_dalam_toleransi: true });
  const baris = (tampil: string) => ({ n_fasilitas: 30, status_promosi: tampil === "model_gbdt" ? "dipromosikan" : "aturan", interval_tampil: tampil, model: iv("terkalibrasi"), aturan_f8: iv("data_kurang"), aturan_ahli_2sfca: iv("tidak_terkalibrasi") });
  assert.deepEqual(rentangTampil(baris("model_gbdt")), { sumber: "model", iv: baris("model_gbdt").model });
  const f8 = rentangTampil(baris("aturan_f8"));
  assert.equal(f8.sumber, "f8"); assert.equal(f8.iv.status, "data_kurang");
});

test("kartu model terpasang: bagian kalibrasi dan kejujuran, bila ada, konsisten (ringkasan = jumlah baris; status tampil terbaca; tanpa angka tertanam di UI)", () => {
  const kartu = JSON.parse(readFileSync(new URL("../../../../public/data/permainan/kartu-model.v1.json", import.meta.url), "utf8")) as Kartu;
  const ki = kartu.kalibrasi_interval, kj = kartu.kejujuran_benchmark;
  if (!ki || !kj) return; // kartu lama: UI menampilkan catatan "belum memuat"; kartu baru diperiksa di bawah
  const r = ki.ringkasan_interval_tampil;
  assert.equal(r.terkalibrasi + r.tidak_terkalibrasi + r.data_kurang + r.tanpa_data, r.jumlah_keluarga);
  const hitung: Record<string, number> = { terkalibrasi: 0, tidak_terkalibrasi: 0, data_kurang: 0, tanpa_data: 0 };
  for (const f of FAMILIES) { const b = ki.per_keluarga[f]; assert.ok(b, f); const { iv } = rentangTampil(b); assert.ok(iv.status in KATA_STATUS_RENTANG, `${f}: ${iv.status}`); hitung[iv.status]++; if (iv.status === "data_kurang") assert.equal(iv.terkalibrasi, false, `${f}: data kurang tak pernah terkalibrasi`); }
  assert.deepEqual(hitung, { terkalibrasi: r.terkalibrasi, tidak_terkalibrasi: r.tidak_terkalibrasi, data_kurang: r.data_kurang, tanpa_data: r.tanpa_data });
  assert.ok(ki.jendela_terkalibrasi[0] < ki.cakupan_nominal && ki.cakupan_nominal < ki.jendela_terkalibrasi[1]);
  assert.ok(ki.batas_amati >= 1.1);
  for (const x of [ki.keseluruhan.model_terkirim, ki.keseluruhan.aturan_f8, ki.keseluruhan.aturan_ahli]) assert.ok(x.n > 0 && x.cakupan > 0 && x.cakupan <= 1);
  assert.ok(kj.bukti_yang_diberikan.length >= 1 && kj.bukti_yang_tidak_diberikan.length >= 1 && kj.syarat_promosi_pada_data_nyata.length >= 1 && kj.penggunaan_untuk_kebijakan.length >= 1);
  assert.match(kj.syarat_promosi_pada_data_nyata.join(" "), /dinas/);
});

test("laju penduduk: kalimat awam memakai rentang antarkecamatan dari data BPS (diestimasi), bukan 0,8% seragam", () => {
  const zona = zonaKecamatanBps();
  assert.ok(zona.length >= 5, "tabel BPS memuat banyak kecamatan");
  const teks = ringkasLajuTeks(zona, ASSUMPTIONS.tahunDasar + 1);
  const persen = Object.keys(ASSUMPTIONS.jalurPenduduk!.laju).map(k => 100 * ASSUMPTIONS.jalurPenduduk!.laju[k]);
  assert.match(teks, /^\d+,\d\d–\d+,\d\d% per tahun menurut kecamatan \(diestimasi dari statistik BPS\)$/);
  assert.ok(Math.min(...persen) < Math.max(...persen), "laju antarkecamatan berbeda");
  // semua kecamatan di tabel: tidak ada yang jatuh ke nilai global
  assert.doesNotMatch(teks, /memakai/);
  // kecamatan di luar tabel disebut dan memakai nilai global (asumsi)
  const campur = ringkasLajuTeks([...zona, { penduduk: 1, kecamatanId: "kecamatan-tak-dikenal" }], ASSUMPTIONS.tahunDasar + 1);
  assert.match(campur, /1 kecamatan di luar tabel BPS memakai 0,80% \(asumsi\)/);
  // tanpa tabel BPS: seragam dan disebut asumsi
  const polos = { ...ASSUMPTIONS, jalurPenduduk: undefined };
  assert.ok(polos.pertumbuhanPendudukPerTahun > 0);
});

test("jumlah desa terdampak dari mesin (nDesaBerubah), bukan panjang daftar seluruh desa", () => {
  const kx = buatKonteks(dunia);
  const proyek = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
  const scn = { ...skenarioKosong(2026, 10, 60), proyek: [proyek] };
  const r = ringkasanProyek(kx, scn, proyek.id, { sampel: 40, sampelTemplat: 40 })!;
  const v = dariRingkasanProyek(r);
  assert.equal(v.desa.total, r.perubahanPerDesa.length);
  assert.equal(v.desa.berubah, r.nDesaBerubah);
  assert.equal(v.desa.dalamZona, r.nDesaDalamZona);
  assert.equal(v.catatan[0], kalimatDesa(v.desa), "kalimat desa tampil pertama di catatan");
  if (r.nDesaBerubah !== null) {
    assert.ok(r.nDesaBerubah <= r.perubahanPerDesa.length);
    assert.match(v.catatan[0], new RegExp(`mengubah ${r.nDesaBerubah} dari ${r.perubahanPerDesa.length} desa`));
    assert.ok(v.catatan[0].includes(`sedikitnya ${String(AMBANG_DESA_BERUBAH_WARGA).replace(".", ",")} orang`) && v.catatan[0].includes(`sedikitnya ${String(AMBANG_DESA_BERUBAH_MENIT).replace(".", ",")} menit`));
  }
  // proyek tanpa perubahan akses: zona pengaruh, bukan klaim "desa berubah"
  const zonaSaja = kalimatDesa({ berubah: null, dalamZona: 12, total: 90 });
  assert.match(zonaSaja, /12 dari 90 desa berada dalam zona pengaruh/);
  assert.match(zonaSaja, /bukan jumlah desa yang pasti berubah/);
  assert.match(kalimatDesa({ berubah: 0, dalamZona: 3, total: 90 }), /mengubah 0 dari 90 desa/);
});

test("teks rumus: laju penduduk BPS (F3), penyusutan (F4b), radius tapak (F22), elastisitas dan layanan diserap (F18b) memakai konstanta mesin", () => {
  const per = (id: string) => { const r = RUMUS.find(x => x.id === id)!; return `${r.awam} ${r.teks} ${r.contoh ?? ""}`; };
  assert.match(per("F3"), /BPS/);
  assert.match(per("F3"), /diestimasi/);
  assert.match(per("F4b"), /asumsi/);
  assert.match(per("F4b"), new RegExp(String(ASSUMPTIONS.penyusutanKapasitasPerTahun! * 100).replace(".", ",")));
  assert.match(per("F22"), /asumsi/);
  assert.match(per("F18b"), /ε = −1/);
});

test("keputusan dari mesin: umur ekonomis (dengan status), pembanding 10 tahun, dan pangsa kapasitas terpakai dibawa apa adanya ke tampilan", () => {
  const kx = buatKonteks(dunia);
  const proyek = buatProyekLogistik({ templatId: "terminal_bus", aksiId: cariTemplat("terminal_bus")!.aksi[0].id, mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
  const scn = { ...skenarioKosong(2026, 10, 600), proyek: [proyek] };
  const r = ringkasanProyek(kx, scn, proyek.id, { sampel: 40, sampelTemplat: 40 })!;
  const k = r.ringkasanKeputusan, v = dariRingkasanProyek(r).keputusan;
  assert.equal(v.horizonTahun, k.horizonEkonomiTahun);
  assert.equal(v.dariUmurEkonomis, k.horizonDariUmurEkonomis);
  assert.equal(v.umurEkonomis?.dasar, k.umurEkonomis.rentang.dasar);
  assert.equal(v.umurEkonomis?.status, k.umurEkonomis.status, "status umur ekonomis (asumsi/diestimasi) tidak dihilangkan");
  assert.deepEqual(v.rasioH10, k.rasioManfaatBiayaH10);
  assert.equal(v.pangsaKapasitasTerpakai, k.pangsaKapasitasTerpakai);
  assert.equal(v.peluang, k.peluangRasioMinSatu);
  assert.equal(v.keyakinanData, k.keyakinanData);
  // jeda sampai beroperasi diturunkan dari horizon dan umur ekonomis, tidak pernah negatif
  assert.ok(k.horizonEkonomiTahun - k.umurEkonomis.rentang.dasar >= 0);
  // bentuk lama tanpa umurEkonomis tetap terbaca
  const lama = dariMesin({ rekomendasi: "layak", judul: "x", alasan: [], risikoUtama: [], syaratData: [], aturan: "", catatanJujur: "" });
  assert.equal(lama.umurEkonomis, undefined);
  assert.equal(lama.pangsaKapasitasTerpakai, undefined);
});

test("aturan keputusan v2: kalimat sehari-hari memakai ambang mesin; teks mesin tidak membocorkan kode status atau lambang statistik", () => {
  const { versi, butir } = aturanMesinAwam();
  const semua = butir.join(" ");
  const pers = (x: number) => `${Math.round(100 * x)}%`;
  assert.equal(versi, VERSI_ATURAN_KEPUTUSAN);
  for (const x of [AMBANG_PELUANG_LAYAK, AMBANG_PELUANG_BELUM, AMBANG_KEYAKINAN_RENDAH, AMBANG_KEYAKINAN_TINGGI]) assert.ok(semua.includes(pers(x)), `ambang ${pers(x)} dibaca dari mesin`);
  assert.doesNotMatch(semua, /belum_layak|layak_bersyarat|data_kurang|\bp90\b|\bp50\b|\bP\b/);
  // teks aturan dari mesin tetap utuh maknanya tetapi tanpa kode status dan lambang statistik
  const aturan = idAngka(ATURAN_KEPUTUSAN);
  assert.doesNotMatch(aturan, /belum_layak|layak_bersyarat|data_kurang|\bp90\b|\bp50\b|\bP [≥<=]/);
  assert.match(aturan, /belum layak/);
  assert.match(aturan, /layak bersyarat/);
  assert.match(aturan, new RegExp(`peluang < ${Math.round(100 * AMBANG_PELUANG_BELUM)}%`));
  assert.match(aturan, new RegExp(`peluang ≥ ${Math.round(100 * AMBANG_PELUANG_LAYAK)}%`));
  assert.match(aturan, /batas atas rentang wajar di bawah 1/);
  assert.match(aturan, /rasio tengah sedikitnya 1/);
  // singkatan studi kelayakan tidak tersisa
  assert.equal(awamkanIstilah("Komponen belum terukur (FS): biaya eksternal."), "Komponen belum terukur (studi kelayakan): biaya eksternal.");
  assert.equal(awamkanIstilah("FS pelabuhan menyimpulkan ENPV/BCR parsial belum menguntungkan"), "studi kelayakan pelabuhan menyimpulkan nilai manfaat bersih dan rasio manfaat-biaya parsial belum menguntungkan");
});

test("risiko utama dari mesin: 'rasio berayun dari A ke B (status S)' menjadi kalimat dengan arah pergeseran dan status data terpisah", () => {
  assert.equal(idAngka("Biaya dasar per satuan layanan: rasio berayun dari 4,55 ke 0,00 (status asumsi)."),
    "Biaya dasar per satuan layanan: rasio manfaat-biaya bergeser dari 4,55 ke 0,00 bila angka ini digeser dari batas bawah ke batas atas rentangnya; status data: asumsi.");
  assert.equal(idAngka("Kapasitas awal Area tunggu: rasio berayun dari 0.00 ke 3.13 (status belum tersedia)."),
    "Kapasitas awal Area tunggu: rasio manfaat-biaya bergeser dari 0,00 ke 3,13 bila angka ini digeser dari batas bawah ke batas atas rentangnya; status data: belum tersedia.", "angka bertitik dinormalkan ke koma");
  assert.doesNotMatch(idAngka("X: rasio berayun dari 1,00 ke 2,00 (status teramati)."), /berayun|\(status/);
  assert.equal(idAngka("Teks lain tanpa pola itu."), "Teks lain tanpa pola itu.");
});

test("daftar istilah: peluang manfaat ≥ biaya, keyakinan pada data, dan umur ekonomis punya arti awam dengan ambang dari mesin", () => {
  const sumber = readFileSync(new URL("./panel-panduan.tsx", import.meta.url), "utf8");
  for (const id of ["peluang_mb", "keyakinan_data", "umur_ekonomis"]) assert.match(sumber, new RegExp(`id: "${id}"`), `istilah ${id}`);
  // arti istilah memakai konstanta mesin, bukan angka yang ditulis ulang
  assert.match(sumber, /AMBANG_PELUANG_LAYAK/);
  assert.match(sumber, /AMBANG_KEYAKINAN_RENDAH/);
  // kartu keputusan membungkus istilah itu dan menyebut status umur ekonomis
  const kartu = readFileSync(new URL("./panel-keputusan.tsx", import.meta.url), "utf8");
  for (const id of ["peluang_mb", "keyakinan_data", "umur_ekonomis"]) assert.match(kartu, new RegExp(`Istilah id="${id}"`), `kartu keputusan membungkus ${id}`);
});

test("pesanIsiAngka: tahun ditulis tanpa pemisah ribuan, angka lain tetap id-ID", () => {
  assert.equal(pesanIsiAngka(2026, 2035, true, true), "Isi tahun antara 2026 dan 2035.");
  assert.equal(pesanIsiAngka(1, 6, true), "Isi bilangan bulat antara 1 dan 6.");
  assert.equal(pesanIsiAngka(0, 30), "Isi angka antara 0 dan 30.");
  assert.equal(pesanIsiAngka(1000, undefined), "Isi angka 1.000 atau lebih.");
  assert.equal(pesanIsiAngka(undefined, 12.5), "Isi angka paling besar 12,5.");
  assert.equal(pesanIsiAngka(), "Isi angka.");
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Putaran U2-b: angka tertahan bukan nol, catatan "data kurang" mengikuti aturan v2, galat kuantisasi pada teks rumus, nilai emas batasTahun
// ---------------------------------------------------------------------------------------------------------------------------------
import { CATATAN_DATA_KURANG, TANDA_TERTAHAN, dariTimeline, nilaiAtauNull, nilaiBaca } from "./dampak-view.ts";
import { alirkanKebutuhan } from "./mesin/akses.ts";
import { normalisasiDunia } from "./mesin/dunia.ts";
import type { Scenario, Timeline } from "./mesin/jenis.ts";
import { batasTahun, simulasi } from "./mesin/simulasi.ts";
import { ACUAN_KUANTISASI } from "./acuan-kuantisasi.ts";
import { bangunSampel, galatTerhadapAcuan, ukurSampel } from "./sampel-kuantisasi.ts";
import { GALAT_KUANTISASI } from "./rumus-teks.ts";

type AngkaKeluarga = { terlayaniTotal: number; gapRataPp: number | null; tMinRataMenit: number | null };
/** Lini masa sintetis satu keluarga (kesehatan): hanya bidang yang dibaca dariTimeline yang bermakna. */
const timelineSintetis = (dengan: AngkaKeluarga[], tanpa: AngkaKeluarga[]): Timeline => {
  const tahun = (th: number, k: AngkaKeluarga) => ({
    tahun: th, penduduk: 1000, anggaran: { batas: 20, terpakai: 0, sisa: 20, layak: true },
    perKeluarga: { kesehatan: { family: "kesehatan", zones: [], permintaanTotal: 100, kapasitasTotal: 10, fasilitasAktif: 1, ...k } },
    belanja: { konstruksiRpMiliar: 0, kontrakLokal: 1, pesananPemasok: 0, upah: 0, belanjaKeluarga: 0, tahunOrang: 2, opexRpMiliar: 0, penghematanWargaRpMiliar: 3, belanjaLokalOperasiRpMiliar: 4 },
  });
  return { tahunAwal: 2026, catatan: [], tahun: dengan.map((k, i) => tahun(2026 + i, k)), dasar: tanpa.map((k, i) => tahun(2026 + i, k)) } as unknown as Timeline;
};

test("tertahan bukan nol: null dari mesin tetap null (tidak menjadi 0 menit atau 0 poin), selisih tertahan bila salah satu sisi tertahan", () => {
  const tl = timelineSintetis(
    [{ terlayaniTotal: 50, gapRataPp: 12, tMinRataMenit: 20 }, { terlayaniTotal: 60, gapRataPp: 9, tMinRataMenit: 18 }, { terlayaniTotal: 60, gapRataPp: null, tMinRataMenit: null }],
    [{ terlayaniTotal: 50, gapRataPp: 12, tMinRataMenit: 20 }, { terlayaniTotal: 50, gapRataPp: 12, tMinRataMenit: null }, { terlayaniTotal: 50, gapRataPp: null, tMinRataMenit: null }]);
  const d = dariTimeline(tl, "kesehatan");
  assert.deepEqual(d.dengan.kesenjangan, [12, 9, null]);
  assert.deepEqual(d.tanpa.kesenjangan, [12, 12, null]);
  assert.deepEqual(d.selisih.kesenjangan, [0, -3, null]);
  assert.deepEqual(d.dengan.waktu, [20, 18, null]);
  assert.deepEqual(d.tanpa.waktu, [20, null, null]);
  assert.deepEqual(d.selisih.waktu, [0, null, null], "dengan 18 menit lawan tanpa tertahan: selisihnya tertahan, bukan 18 − 0");
  assert.ok(d.meta.find(m => m.id === "waktu")?.sebabTertahan && d.meta.find(m => m.id === "kesenjangan")?.sebabTertahan, "jalur yang dapat tertahan membawa alasannya");
  // nol sungguhan tetap angka (bukan tertahan) pada tahun 2026
  const awal = ringkasJalur(d, 2026), wAwal = awal.find(r => r.id === "waktu")!, gAwal = awal.find(r => r.id === "kesenjangan")!;
  for (const r of [wAwal, gAwal]) { assert.equal(r.tertahan, false, r.id); assert.equal(r.akhir.selisih, 0, r.id); assert.equal(r.berubah, false, r.id); assert.equal(r.status, "diestimasi", r.id); }
  assert.match(kalimatJalur(wAwal, 2026), /tidak berubah/);
  // satu sisi tertahan (2027)
  const tengah = ringkasJalur(d, 2027), wTengah = tengah.find(r => r.id === "waktu")!, gTengah = tengah.find(r => r.id === "kesenjangan")!;
  assert.equal(wTengah.tertahan, true); assert.equal(wTengah.akhir.dengan, 18); assert.equal(wTengah.akhir.tanpa, null); assert.equal(wTengah.akhir.selisih, null);
  assert.equal(wTengah.status, "belum_tersedia"); assert.equal(wTengah.berubah, false); assert.equal(wTengah.baik, null);
  assert.equal(gTengah.tertahan, false); assert.equal(gTengah.akhir.selisih, -3); assert.equal(gTengah.berubah, true); assert.equal(gTengah.baik, true, "kesenjangan turun = baik");
  // kedua sisi tertahan (2028)
  const akhir = ringkasJalur(d), w = akhir.find(r => r.id === "waktu")!, g = akhir.find(r => r.id === "kesenjangan")!;
  for (const r of [w, g]) { assert.equal(r.tertahan, true, r.id); assert.equal(r.akhir.dengan, null, r.id); assert.equal(r.akhir.tanpa, null, r.id); assert.equal(r.akhir.selisih, null, r.id); assert.equal(r.status, "belum_tersedia", r.id); }
  assert.match(w.sebabTertahan ?? "", /tidak ada desa yang punya fasilitas/); assert.match(g.sebabTertahan ?? "", /tidak ada warga sasaran/);
  // kalimat awam: jujur bahwa angka tidak ada, tidak menulis nol atau "tidak berubah"
  const k = kalimatJalur(w, 2028);
  assert.match(k, /belum tersedia pada 2028/); assert.match(k, /bukan nol/); assert.match(k, /Status: belum tersedia/);
  assert.doesNotMatch(k, /0 menit|0,0 menit|tidak berubah/);
  // jalur tertahan tampil sebagai kartu (bukan dilipat sebagai "tidak berubah") dan tidak diberi alasan nol
  const { utama, tetap } = pisahJalur(akhir);
  assert.ok(utama.some(r => r.id === "waktu") && utama.some(r => r.id === "kesenjangan"));
  assert.ok(!tetap.some(r => r.tertahan));
  assert.equal(alasanNol(w, { sebabNol: { kode: "x", kalimat: "alasan nol" }, sebabNolJalur: { waktu: { kode: "x", kalimat: "alasan nol" } } }), null);
  assert.match(nilaiTetap(w, { sebabNol: undefined }), /^belum tersedia: tidak ada desa/);
  // deret: tahun tertahan tidak dihitung sebagai perubahan
  assert.equal(tahunBerubahPertama(d, "waktu"), undefined);
  assert.equal(tahunBerubahPertama(d, "kesenjangan"), 2027);
  // deret yang tidak dikirim sama sekali juga tertahan, bukan nol
  const hilang = ringkasJalur({ ...d, dengan: { ...d.dengan, waktu: [] }, selisih: { ...d.selisih, waktu: [] } }, 2026).find(r => r.id === "waktu")!;
  assert.equal(hilang.tertahan, true); assert.equal(hilang.akhir.dengan, null);
  // rentang p10–p90 yang bukan angka dibaca "belum dihitung" (tidak muncul sebagai NaN atau 0)
  const dr = { ...d, rentangPersentil: { kesenjangan: { p10: [1, Number.NaN, 3], p50: [2, 2, 2], p90: [3, 3, Number.NaN] } } };
  const rr = (th: number) => ringkasJalur(dr, th).find(r => r.id === "kesenjangan")!.akhir;
  assert.deepEqual([rr(2026).p10, rr(2026).p90], [1, 3]);
  assert.deepEqual([rr(2027).p10, rr(2027).p90], [undefined, 3]);
  assert.deepEqual([rr(2028).p10, rr(2028).p90], [3, undefined]);
  // pembaca: tertahan dibaca "belum tersedia", nol sungguhan dibaca sebagai angka
  assert.equal(nilaiBaca(null, "menit"), "belum tersedia"); assert.equal(nilaiBaca(undefined, "warga"), "belum tersedia");
  assert.notEqual(nilaiBaca(0, "menit"), "belum tersedia"); assert.match(nilaiBaca(0, "menit"), /0/);
  assert.equal(TANDA_TERTAHAN, "—");
  for (const x of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "5", {}, []]) assert.equal(nilaiAtauNull(x), null, String(x));
  assert.equal(nilaiAtauNull(0), 0); assert.equal(nilaiAtauNull(-2.5), -2.5);
});

test("tertahan dari mesin nyata: keluarga tanpa fasilitas dan dunia tanpa penduduk menghasilkan null, dan tampilan menahannya sebagai tertahan", () => {
  const kx = buatKonteks(dunia);
  const tl = simulasi(kx, skenarioKosong(2026, 3));
  // dunia mini hanya punya fasilitas kesehatan dan pendidikan: keluarga "utilitas" tidak punya fasilitas sama sekali
  for (const y of [...tl.tahun, ...tl.dasar]) {
    assert.equal(y.perKeluarga.utilitas.tMinRataMenit, null, "kontrak mesin: tanpa fasilitas dalam jangkauan, waktu rata-rata null (bukan 0)");
    assert.equal(y.perKeluarga.utilitas.gapRataPp, 100, "tanpa fasilitas, seluruh kebutuhan belum terlayani");
    assert.equal(typeof y.perKeluarga.kesehatan.tMinRataMenit, "number");
  }
  const tanpaFasilitas = dariTimeline(tl, "utilitas");
  assert.deepEqual(tanpaFasilitas.dengan.waktu, [null, null, null]); assert.deepEqual(tanpaFasilitas.tanpa.waktu, [null, null, null]); assert.deepEqual(tanpaFasilitas.selisih.waktu, [null, null, null]);
  assert.deepEqual(tanpaFasilitas.dengan.kesenjangan, [100, 100, 100], "kesenjangan 100 poin adalah angka sungguhan, bukan tertahan");
  const rjU = ringkasJalur(tanpaFasilitas);
  assert.equal(rjU.find(r => r.id === "waktu")?.tertahan, true);
  assert.equal(rjU.find(r => r.id === "kesenjangan")?.tertahan, false);
  assert.equal(rjU.find(r => r.id === "terlayani")?.tertahan, false);
  // keluarga yang punya fasilitas: semua angka, tidak ada yang tertahan
  const kesehatan = dariTimeline(tl, "kesehatan");
  assert.ok(ringkasJalur(kesehatan).every(r => !r.tertahan && r.akhir.selisih !== null));
  assert.ok(kesehatan.dengan.waktu.every(v => typeof v === "number" && v > 1), "waktu tempuh kesehatan sekitar 15 menit, bukan 0");
  // tanpa penduduk: kelompok sasaran kosong ⇒ kesenjangan rata-rata dan waktu rata-rata tidak terdefinisi
  const kosong = simulasi(buatKonteks({ ...dunia, zones: dunia.zones.map(z => ({ ...z, penduduk: 0 })) }), skenarioKosong(2026, 3));
  for (const y of kosong.tahun) { assert.equal(y.perKeluarga.kesehatan.gapRataPp, null); assert.equal(y.perKeluarga.kesehatan.tMinRataMenit, null); }
  const dk0 = dariTimeline(kosong, "kesehatan"), rj0 = ringkasJalur(dk0);
  for (const id of ["kesenjangan", "waktu"]) { const r = rj0.find(x => x.id === id)!; assert.equal(r.tertahan, true, id); assert.equal(r.akhir.dengan, null, id); assert.equal(r.status, "belum_tersedia", id); }
  assert.match(rj0.find(r => r.id === "kesenjangan")?.sebabTertahan ?? "", /tidak ada warga sasaran/);
});

test("tertahan: berkas panel tidak mengubah angka yang dapat tertahan menjadi 0 dengan ?? 0", () => {
  const berkas = ["dampak-view.ts", "panel-dampak-turunan.tsx", "panel-banding.tsx", "panel-zona.tsx", "panel-proyek.tsx", "panel-keputusan.tsx", "panel-pemilih-desa.tsx", "lini-masa.tsx", "bantu.ts", "format.ts", "kartu-fasilitas.tsx", "kolom-angka.tsx"];
  // (1) bidang mesin yang null bila tertahan; (2) nilai deret dengan/tanpa/selisih per tahun, yang null bila salah satu sisi tertahan
  const polaBidang = /\b(tMinRataMenit|gapRataPp|tMinMenit|gapPp|aksesA|rataMenit)\b[^\n;]*\?\?\s*0(?![.\d])/;
  const polaDeret = /\b(dengan|tanpa|selisih)\[[^\]\n]+\](\?\.)?\[[^\]\n]+\]\s*\?\?\s*0(?![.\d])/;
  for (const b of berkas) {
    const sumber = readFileSync(new URL(`./${b}`, import.meta.url), "utf8");
    sumber.split("\n").forEach((baris, i) => {
      assert.doesNotMatch(baris, polaBidang, `${b}:${i + 1} mengubah angka tertahan menjadi 0: tampilkan "—" / "belum tersedia" (tertahan bukan nol)`);
      assert.doesNotMatch(baris, polaDeret, `${b}:${i + 1} mengubah nilai deret tertahan menjadi 0`);
    });
  }
  // glosarium menjelaskan tanda "—" kepada pengguna
  assert.match(readFileSync(new URL("./panel-panduan.tsx", import.meta.url), "utf8"), /id: "status_data"[^\n]*Tanda “—” pada sebuah angka berarti angka itu tidak dapat dihitung[^\n]*bukan nol/);
  // perbandingan A/B: ukuran yang tidak dikirim mesin (desa baru terjangkau, warga tertinggal, selisih interaksi) ditulis "—" atau dilewati, bukan 0
  assert.doesNotMatch(readFileSync(new URL("./panel-banding.tsx", import.meta.url), "utf8"), /(zonaBaru|dTerlayaniTertinggal|selisihInteraksi)\s*\?\?\s*0/);
  // pelindung itu sendiri bekerja: pola lama (yang ditemukan peninjau) terdeteksi
  assert.match("ambil: y => y.perKeluarga[f]?.tMinRataMenit ?? 0 },", polaBidang);
  assert.match("const sel = d.selisih[m.id]?.[i] ?? 0;", polaDeret);
  assert.doesNotMatch("const tahun = x.tahun ?? 0;", polaBidang);
});

test("catatan 'data kurang' mengikuti aturan keputusan v2: hasil belum dapat dihitung sama sekali, bukan 'sering berhenti karena asumsi'", () => {
  const kx = buatKonteks(dunia);
  const hitung = (opsi: { biayaRpMiliar?: number }) => {
    const proyek = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat, ...opsi });
    return ringkasanProyek(kx, { ...skenarioKosong(2026, 10, 60), proyek: [proyek] }, proyek.id, { sampel: 40, sampelTemplat: 40 })!;
  };
  const tanpaBiaya = hitung({ biayaRpMiliar: 0 });
  assert.equal(tanpaBiaya.ringkasanKeputusan.rekomendasi, "data_kurang", "kontrak mesin: biaya nol ⇒ hasil tak dapat dihitung ⇒ data kurang");
  assert.ok(dariRingkasanProyek(tanpaBiaya).catatan.includes(CATATAN_DATA_KURANG));
  const biasa = hitung({});
  assert.notEqual(biasa.ringkasanKeputusan.rekomendasi, "data_kurang", "proyek dengan biaya dapat dihitung walau seluruh angka nilainya asumsi tanpa sumber");
  assert.ok(!dariRingkasanProyek(biasa).catatan.includes(CATATAN_DATA_KURANG));
  assert.doesNotMatch(CATATAN_DATA_KURANG, /sering|berhenti/);
  assert.match(CATATAN_DATA_KURANG, /belum dapat dihitung sama sekali/);
  assert.match(CATATAN_DATA_KURANG, /keyakinan pada data/);
  for (const k of dariRingkasanProyek(tanpaBiaya).catatan) assert.doesNotMatch(k, /sering berhenti/, k);
});

test("galat kuantisasi pada teks rumus F6: dihitung ulang dengan penyelesai produksi pada sampel tetap terhadap acuan K = 64, pembulatannya sama dengan angka di teks", () => {
  const G = GALAT_KUANTISASI;
  assert.equal(G.acuanK, 64);
  const duniaNyata = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
  const k4 = ukurSampel(bangunSampel(duniaNyata), alirkanKebutuhan);
  const simpan = ACUAN_KUANTISASI[LAPISAN_KESEDIAAN], acuan = ACUAN_KUANTISASI[G.acuanK], halus = ACUAN_KUANTISASI[G.jalan.kHalus];
  assert.ok(simpan && acuan && halus, "acuan tersimpan untuk K produksi, K = 64, dan K lebih halus");
  // sidik jari: sampel dan penyelesai produksi sama dengan saat acuan diukur (bila tidak, angka di teks bisa basi tanpa terlihat)
  const cocok = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 1e-9 * Math.max(1, Math.abs(b[i])));
  const langkah = "dunia, parameter, atau penyelesai aliran berubah sejak acuan diukur. Ukur ulang: node web/app/atlas/simulasi/permainan/sampel-kuantisasi.ts > web/app/atlas/simulasi/permainan/acuan-kuantisasi.ts, lalu perbarui GALAT_KUANTISASI di rumus-teks.ts";
  for (const kunci of ["dasar", "kapasitas", "jalan"] as const) assert.ok(cocok(k4[kunci], simpan[kunci]), `${kunci}: ${langkah}`);
  const g = galatTerhadapAcuan(k4, acuan);
  assert.equal(g.dasar.n, 36, "12 keluarga × 3 tahun");
  assert.ok(g.kapasitas.n >= 25 && g.jalan.n >= 30, `cukup kasus bermakna (kapasitas ${g.kapasitas.n}, jalan ${g.jalan.n})`);
  const bulat0 = (v: number) => Math.round(v), bulat1 = (v: number) => Math.round(v * 10) / 10;
  assert.equal(bulat1(g.dasar.rata), G.dasar.rata, `Φ dasar rata-rata (terukur ${g.dasar.rata})`);
  assert.equal(bulat1(g.dasar.maks), G.dasar.maks, `Φ dasar maks (terukur ${g.dasar.maks})`);
  assert.equal(bulat0(g.kapasitas.median), G.kapasitas.median, `ΔΦ kapasitas median (terukur ${g.kapasitas.median})`);
  assert.equal(bulat0(g.kapasitas.rata), G.kapasitas.rata, `ΔΦ kapasitas rata-rata (terukur ${g.kapasitas.rata})`);
  assert.equal(bulat0(g.kapasitas.maks), G.kapasitas.maks, `ΔΦ kapasitas maks (terukur ${g.kapasitas.maks})`);
  assert.equal(bulat0(g.jalan.median), G.jalan.medianProduksi, `ΔΦ jalan median pada K = ${LAPISAN_KESEDIAAN} (terukur ${g.jalan.median})`);
  const g16 = galatTerhadapAcuan(halus, acuan);
  assert.equal(bulat0(g16.jalan.median), G.jalan.medianHalus, `ΔΦ jalan median pada K = ${G.jalan.kHalus} (terukur ${g16.jalan.median})`);
  // teks rumus memuat angka itu apa adanya (id-ID), jadi tidak ada angka lain yang diketik terpisah
  const f6 = RUMUS.find(x => x.id === "F6")!.teks;
  assert.ok(f6.includes(`K = ${LAPISAN_KESEDIAAN} (diukur terhadap K = ${G.acuanK} pada dunia Kendal): Φ keadaan dasar menyimpang rata-rata ${nf1.format(G.dasar.rata)}% (maks ${nf1.format(G.dasar.maks)}%)`), f6);
  assert.ok(f6.includes(`(median galat ${G.kapasitas.median}%, rata-rata ${G.kapasitas.rata}%, maks ${G.kapasitas.maks}%)`), f6);
  assert.ok(f6.includes(`median galat ${G.jalan.medianProduksi}% pada K = ${LAPISAN_KESEDIAAN} dan ${G.jalan.medianHalus}% pada K = ${G.jalan.kHalus}`), f6);
});

test("batasTahun: nilai emas anggaran peta tahun (kunci tepat pada tahun itu berlaku; kunci terbesar yang ≤ tahun; sebelum kunci pertama nol; angka tunggal berlaku semua tahun)", () => {
  const skn = (a: Scenario["anggaranTahunanRpMiliar"]): Scenario => ({ proyek: [], anggaranTahunanRpMiliar: a, moda: "motor", tahunAwal: 2026, horizon: 10 });
  const peta = skn({ 2026: 20, 2029: 35, 2031: 10 });
  const emas: Array<[number, number]> = [[2024, 0], [2025, 0], [2026, 20], [2027, 20], [2028, 20], [2029, 35], [2030, 35], [2031, 10], [2032, 10], [2040, 10]];
  for (const [tahun, batas] of emas) assert.equal(batasTahun(peta, tahun), batas, `peta tahun ${tahun}`);
  // kunci tidak mulai di tahun awal dan nilai kunci lebih besar tidak otomatis menang: yang menang adalah kunci terbesar yang ≤ tahun
  const lompat = skn({ 2032: 50, 2028: 15 });
  for (const [tahun, batas] of [[2026, 0], [2027, 0], [2028, 15], [2031, 15], [2032, 50], [2033, 50]]) assert.equal(batasTahun(lompat, tahun), batas, `lompat tahun ${tahun}`);
  assert.equal(batasTahun(skn({ 2026: 80, 2030: 5 }), 2030), 5, "kunci tepat 2030 berlaku walau lebih kecil dari kunci sebelumnya");
  for (const tahun of [1990, 2026, 2035, 2100]) assert.equal(batasTahun(skn(25), tahun), 25, `angka tunggal tahun ${tahun}`);
  assert.equal(batasTahun(skn(0), 2030), 0);
  // mesin memakai fungsi itu per tahun: batas pada hasil simulasi mengikuti peta, termasuk tahun kunci itu sendiri
  const tl = simulasi(buatKonteks(dunia), { ...skn({ 2026: 20, 2029: 35 }), horizon: 6 });
  assert.deepEqual(tl.tahun.map(y => y.anggaran.batas), [20, 20, 20, 35, 35, 35]);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// R12 Fase 2: dua cara menilai manfaat, selisih hitungan peluang, pratinjau, biaya impas, pengusul, dan cakupan "tak terhitung"
// ---------------------------------------------------------------------------------------------------------------------------------
import { adalahCatatanRasioAkses, bagianLensa, barisBiayaImpas, kalimatPeluang, keadaanBiayaImpas, labelPratinjau, tampilanPeluang } from "./dampak-view.ts";
import { ringkasCakupan } from "./kartu-model-bantu.ts";
import { namaUsulan, ringkasUsulan } from "./mesin/usulan.ts";
import { setelahPaint } from "./bantu.ts";
import { SAMPEL_MIN_KEPUTUSAN } from "./mesin/ketidakpastian.ts";
import type { BiayaImpas } from "./mesin/dampak-tipe.ts";
import type { LensaKeputusan } from "./mesin/ringkasan-proyek.ts";

const LAMBANG_STATISTIK = [/Φ/, /ΔΦ/, /warga-layanan/, /\bp10\b/, /\bp50\b/, /\bp90\b/, /\bENPV\b/, /\bBCR\b/, /\bhorizon \d/, /galat baku sekitar/, /peluang ≥ 1/, /\d pp\b/, /rasioTertimbangKesetaraan/, /_/];

test("penyaring istilah: lambang akses (Φ, ΔΦ, warga-layanan), 'horizon N tahun', 'galat baku sekitar ±', dan 'peluang ≥ 1' tidak bocor ke teks mesin yang tampil", () => {
  const contoh = "Manfaat dihitung dari ΔΦ mentah (warga-layanan tambahan terlayani) × kunjungan selama horizon 10 tahun. ΔΦ 1.234 warga-layanan (tertimbang kesenjangan 567) pada 2036. Proyek tidak mengubah akses layanan (Φ). Versi berbobot dilaporkan sebagai rasioTertimbangKesetaraan; galat baku sekitar ±2,5 poin persentase pada 400 simulasi; peluang ≥ 1 sebesar 62%.";
  const hasil = idAngka(contoh);
  for (const b of LAMBANG_STATISTIK) assert.doesNotMatch(hasil, b, `${b} bocor: ${hasil}`);
  assert.match(hasil, /jangka 10 tahun/);
  assert.match(hasil, /kira-kira ±2,5 poin persentase/);
  assert.match(hasil, /peluang rasio 1 atau lebih sebesar 62%/);
  assert.match(hasil, /tambahan warga terlayani \(angka mentah\)/);
  assert.match(hasil, /rasio manfaat-biaya berbobot kesetaraan/);
  assert.doesNotMatch(idAngka("Proyek tidak mengubah akses layanan (Φ); peta menampilkan zona."), /\(Φ\)|Φ/);
});

test("tampilanPeluang: peluangTeks mesin dipakai apa adanya; tidak merakit '± X poin' dari galat baku; di tepi selang 95%; tanpa simulasi bukan 0%", () => {
  const tengah = tampilanPeluang({ peluang: 0.66, peluangTeks: "66% (± 2,4 poin)", sampel: 400 })!;
  assert.deepEqual([tengah.persen, tengah.keterangan, tengah.simulasi, tengah.tanpaSimulasi], ["66%", "(± 2,4 poin)", "400 simulasi", false]);
  assert.equal(kalimatPeluang(tengah), "66% (± 2,4 poin) dari 400 simulasi");
  for (const [teks, persen, kurung] of [["0% (selang 95%: 0–1%)", "0%", "(selang 95%: 0–1%)"], ["100% (selang 95%: 99–100%)", "100%", "(selang 95%: 99–100%)"]] as const) {
    const tepi = tampilanPeluang({ peluang: persen === "0%" ? 0 : 1, peluangTeks: teks, sampel: 400, peluangGalatBaku: 0.0036 } as Parameters<typeof tampilanPeluang>[0])!;
    assert.deepEqual([tepi.persen, tepi.keterangan], [persen, kurung]);
    assert.doesNotMatch(kalimatPeluang(tepi), /±/, "di tepi 0% atau 100% yang tampil selang 95%, bukan '± X poin'");
  }
  // tanpa peluangTeks (aturan panel atau mesin lama): persen dari persenPeluang, tidak dibulatkan melewati ambang (79,75% => 79,8%, bukan 80%), tanpa keterangan karangan
  const p80 = tampilanPeluang({ peluang: 0.7975, sampel: 400 })!;
  assert.equal(p80.persen, "79,8%"); assert.equal(p80.keterangan, null); assert.equal(kalimatPeluang(p80), "79,8% dari 400 simulasi");
  assert.equal(tampilanPeluang({ peluang: 0.0008, sampel: 400 })!.persen, "0,1%", "bukan 0% bila bukan tepat nol");
  assert.equal(tampilanPeluang({ peluang: 0.5 })!.simulasi, null, "jumlah simulasi tak diketahui: tidak mengarang");
  // pengusul memakai peluangRasioMinSatu
  assert.equal(tampilanPeluang({ peluangRasioMinSatu: 0.38, peluangTeks: "38% (± 2,4 poin)", sampel: 400 })!.persen, "38%");
  // tanpa simulasi: bukan "0%"
  const nol = tampilanPeluang({ peluang: 0, peluangTeks: "", sampel: 0 })!;
  assert.equal(nol.tanpaSimulasi, true); assert.equal(kalimatPeluang(nol), "belum dapat dihitung (tanpa simulasi)");
  assert.equal(tampilanPeluang({}), null); assert.equal(kalimatPeluang(null), "belum diketahui");
  // teks mesin lewat penyaring istilah yang sama
  assert.doesNotMatch(tampilanPeluang({ peluang: 0.5, peluangTeks: "50% (± 2,5 poin ΔΦ)", sampel: 400 })!.teks, /Φ/);
});

test("labelPratinjau: hanya bila pratinjau; menyebut jumlah simulasi dan batas dasar keputusan dari mesin", () => {
  assert.equal(labelPratinjau({ pratinjau: false, sampel: 400 }), null);
  assert.equal(labelPratinjau({ sampel: 400 }), null);
  const t = labelPratinjau({ pratinjau: true, sampel: 60 })!;
  assert.match(t, /^Pratinjau cepat, bukan dasar keputusan/);
  assert.match(t, /hanya 60 simulasi/);
  assert.ok(t.includes(String(SAMPEL_MIN_KEPUTUSAN)), "batas dasar keputusan dibaca dari mesin");
  assert.match(labelPratinjau({ pratinjau: true })!, /simulasi yang lebih sedikit/);
});

const impas = (p: Partial<BiayaImpas>): BiayaImpas => ({ biayaMaksMiliar: 12, pengali: 0.8, biayaKiniMiliar: 15, sudahLayak: false, pangsaManfaatPositif: 0.9, sebab: null, kalimat: "Proyek ini baru layak bila biayanya paling banyak Rp12 miliar (kini Rp15 miliar), dengan angka lain tetap sama.", bersyarat: null, ...p });

test("biaya impas: empat keadaan dibedakan (sudah layak, perlu turun, bukan penentu, tak dapat dihitung) dan tak ada simbol atau awalan ganda", () => {
  assert.equal(keadaanBiayaImpas(impas({})), "perlu_turun");
  assert.equal(keadaanBiayaImpas(impas({ sudahLayak: true, biayaMaksMiliar: 20, pengali: 1.33 })), "sudah_layak");
  assert.equal(keadaanBiayaImpas(impas({ biayaMaksMiliar: null, pengali: null, sebab: "manfaat_kurang_sering" })), "bukan_penentu");
  assert.equal(keadaanBiayaImpas(impas({ biayaMaksMiliar: null, pengali: null, sebab: "tak_dapat_dihitung" })), "tak_dapat_dihitung");
  assert.equal(keadaanBiayaImpas(impas({ biayaMaksMiliar: null, pengali: null, sebab: null })), "tak_dapat_dihitung", "tanpa angka dan tanpa sebab: tak mengarang batas");
  assert.equal(barisBiayaImpas(null), null);
  assert.equal(barisBiayaImpas(impas({ kalimat: "  " })), null);
  const tak = barisBiayaImpas(impas({ biayaMaksMiliar: null, pengali: null, sebab: "tak_dapat_dihitung", kalimat: "Biaya impas belum dapat dihitung: biaya proyek nol atau belum ada proyek." }))!;
  assert.equal(tak.labelDalamKalimat, true);
  assert.doesNotMatch(tak.teks, /^Biaya impas/i, "awalan 'Biaya impas' dipisah supaya label tidak tampil dua kali");
  assert.match(tak.teks, /belum dapat dihitung/);
  const bukan = barisBiayaImpas(impas({ biayaMaksMiliar: null, pengali: null, sebab: "manfaat_kurang_sering", kalimat: "Biaya bukan penentu proyek ini: bahkan bila biayanya nol, manfaat pengguna hanya positif pada 12% simulasi." }))!;
  assert.equal(bukan.keadaan, "bukan_penentu"); assert.equal(bukan.labelDalamKalimat, false); assert.match(bukan.teks, /^Biaya bukan penentu/);
  const bersyarat = barisBiayaImpas(impas({ bersyarat: { biayaMaksMiliar: 20, pengali: 1.3, sudahTerpenuhi: true, sebab: null, kalimat: "Proyek ini baru bisa dipertimbangkan (layak bersyarat) bila biayanya paling banyak Rp20 miliar (kini Rp15 miliar)." } }))!;
  assert.match(bersyarat.bersyarat ?? "", /layak bersyarat/);
  assert.equal(barisBiayaImpas(impas({ sudahLayak: true, biayaMaksMiliar: 20, pengali: 1.33, bersyarat: { biayaMaksMiliar: 20, pengali: 1.3, sudahTerpenuhi: true, sebab: null, kalimat: "x" } }))!.bersyarat, null, "batas kedua hanya untuk proyek yang belum layak");
  for (const b of [tak, bukan, bersyarat]) for (const l of LAMBANG_STATISTIK) assert.doesNotMatch(`${b.teks} ${b.bersyarat ?? ""}`, l);
  // batas kedua tidak mengulang batas "layak": sama-sama 'manfaat terlalu jarang muncul', atau angka batas yang sama
  const sebabSama = barisBiayaImpas(impas({ biayaMaksMiliar: null, pengali: null, sebab: "manfaat_kurang_sering", kalimat: "Biaya bukan penentu proyek ini: bahkan bila biayanya nol, manfaat pengguna hanya positif pada 12% simulasi.",
    bersyarat: { biayaMaksMiliar: null, pengali: null, sudahTerpenuhi: false, sebab: "manfaat_kurang_sering", kalimat: "Walau biayanya nol, manfaat pengguna hanya positif pada 12% simulasi." } }))!;
  assert.equal(sebabSama.bersyarat, null, "dua kalimat 'manfaat terlalu jarang' tidak ditumpuk");
  const angkaSama = barisBiayaImpas(impas({ biayaMaksMiliar: 12, bersyarat: { biayaMaksMiliar: 12, pengali: 0.8, sudahTerpenuhi: false, sebab: null, kalimat: "Proyek ini baru bisa dipertimbangkan bila biayanya paling banyak Rp12 miliar." } }))!;
  assert.equal(angkaSama.bersyarat, null, "batas angka yang sama tidak diulang");
  const beda = barisBiayaImpas(impas({ biayaMaksMiliar: null, pengali: null, sebab: "manfaat_kurang_sering", kalimat: "Biaya bukan penentu proyek ini.",
    bersyarat: { biayaMaksMiliar: 9, pengali: 0.6, sudahTerpenuhi: false, sebab: null, kalimat: "Proyek ini baru bisa dipertimbangkan (layak bersyarat) bila biayanya paling banyak Rp9 miliar (kini Rp15 miliar)." } }))!;
  assert.match(beda.bersyarat ?? "", /Rp9 miliar/, "batas yang berbeda tetap ditampilkan di bawah kalimat impas");
});

const lensaBuat = (utama: "layak" | "layak_bersyarat" | "belum_layak" | "data_kurang", kedua: typeof utama | null, kalimat: string, bertentangan = false, rincian: string[] = []): LensaKeputusan => ({
  utama: { nama: "sistem", label: "kapasitas dan antrean layanan", rekomendasi: utama, peluangRasioMinSatu: 0.2, rasioP50: 0.6 },
  kedua: kedua === null ? null : { nama: "akses", label: "warga yang terjangkau", rekomendasi: kedua, peluangRasioMinSatu: 0.9, rasioP50: 1.7 },
  sepakat: kedua === null || kedua === utama, bertentangan, alasanUtama: "Cara utama dipakai karena mengikuti rantai kapasitas ΔΦ proyek.", kalimat, rincian,
} as LensaKeputusan);

test("bagianLensa: dua cara tampil berurutan dengan kalimat penjelas; satu cara = tidak ada bagian; dua vonis tak pernah tanpa kalimat", () => {
  assert.equal(bagianLensa(null), null);
  assert.equal(bagianLensa(lensaBuat("layak", null, "")), null);
  const beda = bagianLensa(lensaBuat("belum_layak", "layak", "Cara utama menyimpulkan belum layak; cara kedua menyimpulkan layak. Anggap hasil ini belum pasti.", true))!;
  assert.deepEqual(beda.baris.map(b => [b.peran, b.nama, b.rekomendasi]), [["utama", "sistem", "belum_layak"], ["kedua", "akses", "layak"]]);
  assert.equal(beda.sepakat, false); assert.equal(beda.bertentangan, true);
  assert.match(beda.kalimat, /belum pasti/);
  for (const l of LAMBANG_STATISTIK) assert.doesNotMatch(beda.alasanUtama, l, "alasan cara utama melewati penyaring istilah (ΔΦ tidak bocor)");
  const sama = bagianLensa(lensaBuat("layak_bersyarat", "layak_bersyarat", "Dua cara menghitung manfaat sama-sama menyimpulkan layak bersyarat."))!;
  assert.equal(sama.sepakat, true); assert.equal(sama.bertentangan, false);
  const tanpaKalimat = bagianLensa(lensaBuat("belum_layak", "layak", ""))!;
  assert.ok(tanpaKalimat.kalimat.length > 20, "mesin lupa mengisi kalimat: tetap ada penjelas");
  assert.match(tanpaKalimat.kalimat, /hal berbeda/);
  // rincian (dilipat di kartu): butir kosong dibuang, tiap butir lewat penyaring istilah, urutan mesin dipertahankan
  const rinci = bagianLensa(lensaBuat("belum_layak", "layak", "Penjelasan.", true, ["Cara utama (kapasitas): belum layak; peluang manfaat ≥ biaya 4%.", "  ", "Cara kedua dihitung dari ΔΦ 12 warga-layanan tambahan."]))!;
  assert.equal(rinci.rincian.length, 2);
  assert.match(rinci.rincian[0], /^Cara utama/);
  for (const l of LAMBANG_STATISTIK) for (const b of rinci.rincian) assert.doesNotMatch(b, l, `rincian: ${l} bocor di "${b}"`);
  assert.deepEqual(bagianLensa(lensaBuat("belum_layak", "layak", "Penjelasan."))!.rincian, [], "tanpa rincian dari mesin: bagian lipatan tidak muncul");
});

test("adalahCatatanRasioAkses mengenali catatan mesin yang sudah termuat di lensa", () => {
  assert.ok(adalahCatatanRasioAkses("Rasio manfaat-biaya dinilai selama 30 tahun; peluang ≥ 1 sebesar 12%."));
  assert.ok(!adalahCatatanRasioAkses("Proyek ini tidak mengubah akses layanan."));
});

// kasus nyata dari mesin: tiap calon dijalankan pada sampel dasar keputusan (400); proyek dengan dua cara menilai membawa lensa ke tampilan
const kasusLensa = [["rumah_sakit", "tambah_tempat_tidur"], ["pasar_rakyat", "tambah_lapak"]] as const;
test("kartu dari mesin nyata: lensa, sampel dasar, galat baku peluang, biaya impas dibawa ke tampilan; catatan rasio akses dan kalimat lensa tidak dobel", () => {
  const kx = buatKonteks(dunia);
  let adaDuaCara = false;
  for (const [t, a] of kasusLensa) {
    const proyek = buatProyekLogistik({ templatId: t, aksiId: a, mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
    const r = ringkasanProyek(kx, { ...skenarioKosong(2026, 10, 60), proyek: [proyek] }, proyek.id)!;
    assert.ok(r, `${t}/${a}`);
    const v = dariRingkasanProyek(r);
    assert.equal(v.keputusan.sampel, SAMPEL_MIN_KEPUTUSAN, `${t}/${a}: bawaan mesin, bukan override kartu`);
    assert.equal(v.keputusan.pratinjau, false);
    assert.equal(typeof v.keputusan.peluangGalatBaku, "number");
    // peluang tampil dari teks mesin apa adanya (bukan dirakit dari galat baku); tak pernah "± 0"
    const pel = tampilanPeluang(v.keputusan)!;
    assert.ok(pel && pel.teks.length > 2, `${t}/${a}: peluang tampil`);
    assert.equal(pel.teks, idAngka(r.ringkasanKeputusan.peluangTeks), `${t}/${a}: teks peluang = peluangTeks mesin`);
    assert.equal(pel.simulasi, "400 simulasi");
    assert.doesNotMatch(pel.teks, /± 0(,0)? poin/);
    assert.equal(labelPratinjau(v.keputusan), null);
    const bi = barisBiayaImpas(v.keputusan.biayaImpas);
    assert.ok(bi && bi.teks.length > 10, `${t}/${a}: biaya impas`);
    const bl = bagianLensa(v.keputusan.lensa);
    if (!bl) continue;
    adaDuaCara = true;
    assert.equal(bl.baris.length, 2);
    assert.ok(bl.kalimat.length > 10);
    assert.equal(bl.sepakat, r.ringkasanKeputusan.lensa!.sepakat);
    assert.equal(bl.bertentangan, r.ringkasanKeputusan.lensa!.bertentangan);
    assert.equal(bl.rincian.length, r.ringkasanKeputusan.lensa!.rincian.length, `${t}/${a}: rincian dari mesin dibawa ke lipatan`);
    assert.ok(bl.rincian.length >= 2, `${t}/${a}: sedikitnya angka tiap cara`);
    assert.ok(bl.kalimat.length <= 460, `${t}/${a}: kalimat penjelas pendek (${bl.kalimat.length} huruf)`);
    for (const b of bl.rincian) for (const l of LAMBANG_STATISTIK.slice(0, 11)) assert.doesNotMatch(b, l, `${t}/${a}: ${l} bocor di rincian "${b.slice(0, 80)}"`);
    assert.ok(!v.keputusan.alasan.includes(bl.kalimat) && !v.keputusan.alasan.includes(r.ringkasanKeputusan.lensa!.kalimat), `${t}/${a}: kalimat lensa hanya di bagian 'Cara menilai lain', bukan juga di alasan kartu`);
    assert.ok(v.catatan.every(c => !adalahCatatanRasioAkses(c)), `${t}/${a}: catatan rasio akses sudah termuat di lensa, tidak diulang`);
    for (const teks of [bl.kalimat, bl.alasanUtama, bi.teks, bi.bersyarat ?? "", ...bl.rincian, ...v.keputusan.alasan, ...v.catatan]) for (const l of LAMBANG_STATISTIK.slice(0, 11)) assert.doesNotMatch(idAngka(teks), l, `${t}/${a}: ${l} bocor di "${teks.slice(0, 80)}"`);
  }
  assert.ok(adaDuaCara, "sedikitnya satu kasus katalog punya dua cara menilai");
});

test("catatan rasio akses: dibuang dari catatan kartu hanya bila lensa memuatnya; tanpa lensa tetap tampil", () => {
  const kx = buatKonteks(dunia);
  const proyek = buatProyekLogistik({ templatId: "pasar_rakyat", aksiId: "tambah_lapak", mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
  const r = ringkasanProyek(kx, { ...skenarioKosong(2026, 10, 60), proyek: [proyek] }, proyek.id, { sampel: 40, sampelTemplat: 40 })!;
  assert.ok(r.ringkasanKeputusan.lensa, "kontrak mesin: proyek katalog layanan membawa lensa");
  assert.equal(r.penjelasan.filter(adalahCatatanRasioAkses).length, 1, "mesin menulis satu catatan rasio akses");
  const denganLensa = dariRingkasanProyek(r), tanpaLensa = dariRingkasanProyek({ ...r, ringkasanKeputusan: { ...r.ringkasanKeputusan, lensa: null } });
  assert.equal(denganLensa.catatan.filter(adalahCatatanRasioAkses).length, 0, "lensa sudah memuat angka yang sama: tidak dobel");
  assert.equal(tanpaLensa.catatan.filter(adalahCatatanRasioAkses).length, 1, "tanpa lensa catatan itu satu-satunya tempat angkanya");
  assert.equal(denganLensa.catatan.length, tanpaLensa.catatan.length - 1, "hanya catatan itu yang dibuang");
});

test("pratinjau: kartu yang dihitung dari simulasi lebih sedikit daripada batas dasar diberi label 'pratinjau cepat, bukan dasar keputusan'", () => {
  const kx = buatKonteks(dunia);
  const proyek = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
  const r = ringkasanProyek(kx, { ...skenarioKosong(2026, 10, 60), proyek: [proyek] }, proyek.id, { sampel: 40, sampelTemplat: 40 })!;
  const v = dariRingkasanProyek(r);
  assert.equal(v.keputusan.pratinjau, true);
  assert.equal(v.keputusan.sampel, 40);
  assert.match(labelPratinjau(v.keputusan)!, /hanya 40 simulasi/);
});

test("pengusul: ringkasan dan nama dari mesin; usulan pratinjau diberi tanda; tidak ada usulan = pesan jujur, bukan daftar kosong tanpa kata", () => {
  const scn = { proyek: [], tahunAwal: 2026, horizon: 10, anggaranTahunanRpMiliar: 60 };
  const cepat = usulkanDariSkenario(ctx, scn, { n: 3, sampelAkhir: 0 });
  assert.ok(cepat.length >= 1);
  assert.ok(cepat.every(u => u.pratinjau === true), "tanpa penilaian akhir: usulan berstatus pratinjau");
  const rk = ringkasUsulan(cepat);
  assert.equal(rk.jumlah, cepat.length);
  assert.equal(rk.pratinjau, true);
  assert.ok(rk.pesan.length > 20);
  for (const l of LAMBANG_STATISTIK.slice(0, 11)) assert.doesNotMatch(idAngka(rk.pesan), l, rk.pesan);
  for (const u of cepat) { const n = namaUsulan(u); assert.ok(n.length > 3 && !/undefined|\[object/.test(n), n); }
  const penuh = usulkanDariSkenario(ctx, scn, { n: 2 });
  assert.ok(penuh.every(u => u.pratinjau === false && u.sampel === SAMPEL_MIN_KEPUTUSAN));
  assert.ok(penuh.every(u => typeof u.peluangGalatBaku === "number" && u.peluangTeks.length > 0 && tampilanPeluang(u)!.teks === idAngka(u.peluangTeks)), "pengusul menampilkan peluangTeks mesin apa adanya");
  assert.ok(penuh.every(u => !/± 0(,0)? poin/.test(tampilanPeluang(u)!.teks)));
  const kosong = ringkasUsulan([]);
  assert.equal(kosong.jumlah, 0);
  assert.match(kosong.pesan, /tidak menemukan usulan/i);
  const anggaranKecil = usulkanDariSkenario(ctx, { ...scn, anggaranTahunanRpMiliar: 0.01 }, { n: 3, sampelAkhir: 0 });
  assert.ok(ringkasUsulan(anggaranKecil).pesan.length > 20, "anggaran terlalu kecil: tetap ada kalimat penjelas");
});

test("setelahPaint: kerja dijalankan sekali setelah paint, dapat dibatalkan, dan tidak memerlukan DOM", async () => {
  let n = 0;
  const batal = setelahPaint(() => { n++; }, 5);
  await new Promise(r => setTimeout(r, 60));
  assert.equal(n, 1, "dijalankan sekali tanpa DOM (cadangan pewaktu)");
  let m = 0;
  setelahPaint(() => { m++; }, 5)();
  await new Promise(r => setTimeout(r, 60));
  assert.equal(m, 0, "pembatalan sebelum waktunya mencegah kerja");
  batal();
});

test("cakupan 'tak terhitung': ringkasCakupan tidak pernah mencetak '100% ± 0 poin'; selang Wilson tanpa ±; kartu lama (tanpa bidang baru) tetap terbaca", () => {
  const tak = ringkasCakupan({ cakupan: null, galat_baku: null, selang_95: null, cakupan_dapat_diklaim: false, n_unit_uji: 3, ambang_n_min: 5, alasan_tak_terhitung: "Hanya 3 fasilitas uji; cakupan baru dihitung bila ada sedikitnya 5 unit uji independen." });
  assert.equal(tak.jenis, "tak_terhitung"); assert.equal(tak.dapatDikutip, false);
  assert.equal(tak.teks, "tak terhitung (hanya 3 fasilitas uji; minimal 5)");
  assert.doesNotMatch(tak.teks, /100|±|0 poin/);
  // walau angka mentah lama tersisa di baris, bendera tak terhitung menang
  assert.equal(ringkasCakupan({ cakupan: 1, galat_baku: 0, selang_95: null, cakupan_dapat_diklaim: false, n_unit_uji: 2, ambang_n_min: 5 }).jenis, "tak_terhitung");
  const wilson = ringkasCakupan({ cakupan: 0.8, galat_baku: null, selang_95: [0.54, 0.93], cakupan_dapat_diklaim: true, n_unit_uji: 12, ambang_n_min: 5 });
  assert.equal(wilson.jenis, "selang"); assert.doesNotMatch(wilson.teks, /±/); assert.match(wilson.teks, /selang 95%: 54,0%–93,0%/);
  const angka = ringkasCakupan({ cakupan: 0.812, galat_baku: 0.029, selang_95: null });
  assert.equal(angka.jenis, "angka"); assert.match(angka.teks, /81,2% ± 2,9 poin/);
  const nolGalat = ringkasCakupan({ cakupan: 1, galat_baku: 0, selang_95: null });
  assert.doesNotMatch(nolGalat.teks, /±/, "galat baku 0 (kartu lama dari klaster seragam) tidak ditulis ± 0 poin");
  assert.equal(ringkasCakupan({ cakupan: null, galat_baku: null, selang_95: null }).jenis, "tanpa_cakupan");
});

test("pesanRentang: cakupan tak terhitung disebut terang-terangan di kartu fasilitas, dan tidak disebut pada kartu lama atau bila dapat diklaim", () => {
  for (const status of ["terkalibrasi", "tidak_terkalibrasi", "data_kurang", "tanpa_data"] as const) {
    const tak = pesanRentang(infoRentang(status, { cakupan_dapat_diklaim: false, cakupan_interval: null, cakupan_se: null }), "f8");
    assert.match(`${tak.tebal ?? ""}${tak.kalimat}`, /tak terhitung/, status);
    assert.doesNotMatch(tak.kalimat, /100 ?%|± 0/);
    const lama = pesanRentang(infoRentang(status), "f8");
    assert.doesNotMatch(lama.kalimat, /tak terhitung/, `${status}: kartu lama tak berubah`);
    const boleh = pesanRentang(infoRentang(status, { cakupan_dapat_diklaim: true }), "f8");
    assert.doesNotMatch(boleh.kalimat, /tak terhitung/, status);
  }
});

test("berkas panel memakai bahan R12: kartu keputusan, panel model, pengusul, dan katalog tidak membuat wilayah live baru", () => {
  const baca = (f: string) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
  const keputusan = baca("panel-keputusan.tsx");
  for (const id of ["cara-menilai-lain", "lensa-kalimat", "lensa-rincian", "biaya-impas", "biaya-impas-bersyarat", "peluang-angka", "galat-peluang", "label-pratinjau", "penanda-belum-pasti"]) assert.ok(keputusan.includes(`data-testid="${id}"`), `kartu keputusan: ${id}`);
  const model = baca("panel-model.tsx");
  assert.ok(model.includes("ringkasCakupan("), "panel model memakai ringkasCakupan");
  assert.ok(model.includes("ringkasan-tak-terhitung") && model.includes("alasan-tak-terhitung"));
  assert.doesNotMatch(model, /iv\.galat_baku !== null \? ` ±/, "tidak ada lagi '± galat' langsung dari angka mentah");
  assert.doesNotMatch(keputusan, /Math\.round\(100 \* k\.peluang\)/, "peluang tidak dibulatkan sendiri: peluangTeks mesin atau persenPeluang");
  const katalog = baca("panel-katalog.tsx"), ruang = baca("ruang-simulasi.tsx");
  for (const [f, t] of [["panel-katalog.tsx", katalog], ["ruang-simulasi.tsx", ruang]] as const) assert.doesNotMatch(t, /Math\.round\(100 \* u\.peluangRasioMinSatu\)/, `${f}: peluang usulan dari peluangTeks mesin, bukan dibulatkan sendiri`);
  assert.ok(katalog.includes("ringkasUsulan(") && katalog.includes("namaUsulan(") && katalog.includes("setelahPaint("), "katalog: pesan, nama dari mesin, dan hitung sesudah paint");
  assert.ok(ruang.includes("ringkasUsulan(") && ruang.includes("namaUsulan(") && ruang.includes("setelahPaint("), "ruang simulasi: idem");
  assert.doesNotMatch(ruang, /SAMPEL_KARTU/, "kartu memakai bawaan mesin, bukan override");
  for (const f of ["panel-keputusan.tsx", "panel-model.tsx", "panel-katalog.tsx", "panel-banding.tsx", "panel-panduan.tsx"]) {
    const t = baca(f);
    assert.doesNotMatch(t, /aria-live|role="status"/, `${f}: kartu dan panel tidak menjadi wilayah live (pengumuman tunggal di ruang simulasi)`);
  }
  assert.doesNotMatch(katalog, /role="alert"[^>]*rsc-tolak-teks|rsc-tolak-teks[^>]*role="alert"/, "kotak penolakan katalog dibacakan lewat pengumuman tunggal, bukan role=alert sendiri");
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Kartu keputusan untuk awam (tata letak baru): kesimpulan awam, dampak bagi daerah, dan saran agar layak lewat adapter dampak-view.ts
// ---------------------------------------------------------------------------------------------------------------------------------
import { blokKartu, hitungAwamProyek, hitungSaranLayak, kesimpulanDariMesin, pisahVonisPoin, susunPoinKartu, tampilanKesimpulan } from "./dampak-view.ts";
import type { KesimpulanAwam } from "./mesin/saran-dampak-tipe.ts";

test("tampilanKesimpulan: semua teks lewat penyaring awam, butir kosong dibuang, null bila tak ada isi", () => {
  assert.equal(tampilanKesimpulan(null), null);
  assert.equal(tampilanKesimpulan(undefined), null);
  assert.equal(tampilanKesimpulan({ vonis: "belum_layak", judulVonis: "Belum layak", kesimpulan: "", blok: [], rincianTeknis: [] }), null, "tanpa kesimpulan dan blok: kartu memakai tampilan teknis lama");
  const k: KesimpulanAwam = {
    vonis: "belum_layak", judulVonis: "", kesimpulan: "  Manfaat belum menutup biaya: perbandingannya 0.02 dari 1.  ",
    blok: [{ judul: "Mengapa belum layak", isi: ["Biaya Rp200 miliar, manfaat 0.5 kali biaya.", "", "  "] }, { judul: "Kosong", isi: [] }, { judul: "", isi: ["tanpa judul"] }],
    rincianTeknis: [{ label: "Rasio manfaat-biaya", teks: "0.02" }, { label: "", teks: "x" }, { label: "tanpa teks", teks: "" }],
  };
  const t = tampilanKesimpulan(k)!;
  assert.equal(t.kesimpulan, "Manfaat belum menutup biaya: perbandingannya 0,02 dari 1.", "titik desimal menjadi koma, spasi pinggir dibuang");
  assert.equal(t.judulVonis, "Belum layak", "judul kosong diganti judul baku menurut vonis");
  assert.equal(t.blok.length, 1, "blok tanpa isi atau tanpa judul dibuang");
  assert.deepEqual(t.blok[0].isi, ["Biaya Rp200 miliar, manfaat 0,5 kali biaya."]);
  assert.deepEqual(t.rincianTeknis, [{ label: "Rasio manfaat-biaya", teks: "0,02" }]);
});

test("adapter kartu awam: kegagalan modul mesin tidak merusak kartu (null), dan vonis atas sama dengan keputusan mesin", () => {
  assert.equal(kesimpulanDariMesin("Proyek", undefined as never, null, null), null, "ringkasan hilang: null, bukan galat");
  const kx = buatKonteks(dunia);
  const aksi = cariTemplat("pelabuhan")!.aksi.find(a => a.id === "pengerukan_alur") ?? cariTemplat("pelabuhan")!.aksi[0];
  const proyek = buatProyekLogistik({ templatId: "pelabuhan", aksiId: aksi.id, mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
  const scn = { ...skenarioKosong(2026, 10, 600), proyek: [proyek] };
  const r = ringkasanProyek(kx, scn, proyek.id, { sampel: 40, sampelTemplat: 40 })!;
  const a = hitungAwamProyek(kx, scn, proyek.id, "Pelabuhan: Pengerukan alur dan kolam", r);
  assert.ok(a.kesimpulan, "kesimpulan awam tersedia untuk proyek pelabuhan");
  assert.equal(a.kesimpulan!.vonis, r.ringkasanKeputusan.rekomendasi, "vonis besar di kartu = keputusan mesin yang sama dengan yang tampil di rincian");
  assert.ok(a.kesimpulan!.kesimpulan.length > 0 && a.kesimpulan!.judulVonis.length > 0);
  assert.ok(a.dampak === null || (typeof a.dampak.judul === "string" && Array.isArray(a.dampak.baris)), "dampak daerah: null atau bentuk sesuai kontrak");
  // semua teks yang akan tampil bebas lambang statistik dan nilai rusak
  const semua = [a.kesimpulan!.kesimpulan, ...a.kesimpulan!.blok.flatMap(b => [b.judul, ...b.isi])].join("\n");
  assert.doesNotMatch(semua, /undefined|NaN|\[object|ΔΦ|Φ|\bp10\b|\bp90\b/);
  assert.doesNotMatch(semua, /(?<![\d.])\d+\.\d{1,2}(?![\d.])/, "tanpa titik desimal gaya Inggris di teks kesimpulan (titik ribuan tiga angka, seperti 150.000, boleh)");
  // saran (lambat) hanya diminta sesudah kartu; bentuknya mengikuti kontrak atau null
  const saran = hitungSaranLayak(kx, scn, proyek.id, 20);
  if (saran) {
    assert.ok(saran.langkah.length <= 4 && typeof saran.ringkas === "string" && typeof saran.adaJalan === "boolean");
    const lagi = kesimpulanDariMesin("Pelabuhan: Pengerukan alur dan kolam", r, saran, a.dampak);
    assert.ok(lagi && lagi.vonis === r.ringkasanKeputusan.rekomendasi, "kesimpulan dihitung ulang dengan saran tidak mengubah vonis");
  } else assert.equal(saran, null);
});

test("kartu awam: tata letak butir-butir di sumber (tanpa vonis besar, butir dapat dibuka, rincian teknis tertutup bawaan, saran sesudah paint, pengumuman tunggal)", () => {
  const baca = (f: string) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
  const kartu = baca("panel-keputusan.tsx"), ruang = baca("ruang-simulasi.tsx");
  const mulai = kartu.indexOf("if (awam) {");
  const awam = kartu.slice(mulai, kartu.indexOf('return <section className="rsc-keputusan" data-testid="ringkasan-keputusan" data-rekomendasi', mulai));
  assert.ok(mulai > 0 && awam.length > 500, "cabang awam ditemukan");
  // penanda yang wajib ada pada kartu awam
  for (const id of ["petunjuk-poin", "poin-didapat", "poin-penilaian", "rekomendasi", "rincian-teknis", "rincian-teknis-daftar", "catatan-jujur", "blok-perhatian"]) assert.ok(kartu.includes(`testid="${id}"`), `kartu: ${id}`);
  // tanpa vonis besar dan tanpa paragraf kesimpulan di puncak: kata vonis hanya salah satu butir penilaian
  assert.doesNotMatch(kartu, /rsc-awam-vonis|rsc-awam-kesimpulan|kesimpulan-awam|IkonVonis/, "tak ada lagi vonis besar atau paragraf kesimpulan terpisah");
  assert.doesNotMatch(awam, /<p className="rsc-kep-rek/, "cabang awam tidak menggambar vonis besar");
  assert.match(kartu, /import \{ DaftarPoin, PoinBerhitung \} from "\.\/panel-poin\.tsx"/, "kartu memakai komponen butir bersama");
  assert.equal((awam.match(/data-testid="rekomendasi"/g) ?? []).length, 1, "kata vonis ditandai tepat satu kali");
  const iFungsi = awam.indexOf("const tampilPoin"), iRek = awam.indexOf('data-testid="rekomendasi"'), iButir = awam.indexOf("<PoinBerhitung", iFungsi);
  assert.ok(iFungsi >= 0 && iRek > iFungsi && iButir > iRek, "kata vonis (rekomendasi) berada di dalam butir (PoinBerhitung)");
  assert.match(awam, /<PoinBerhitung key=\{p\.id\} id=\{p\.id\} ringkas=\{ringkasPoin\} tanda=\{p\.tanda\} hitung=\{p\.hitung\} status=\{p\.status\} \/>/, "butir meneruskan kalimat, tanda vonis, perhitungan, dan status data");
  assert.doesNotMatch(awam, /\bbuka=/, "semua butir tertutup bawaan");
  assert.match(awam, /susunPoinKartu\(ka\)/);
  // urutan atas ke bawah: judul, petunjuk, label pratinjau, butir "didapat", butir "penilaian", (blok lama: hanya cadangan), SARAN, dampak bagi daerah, "perlu diperhatikan", rincian teknis, catatan jujur
  const urutan = ["<h3 id={idH}>{judul}</h3>", 'data-testid="petunjuk-poin"', "{labelPratinjauJsx}", 'testid="poin-didapat"', 'testid="poin-penilaian"', "{blokAwal.map(tampilBlok)}", "{awam.saran}", "{awam.dampak}", "{blokAkhir.map(tampilBlokLipat)}", '<details className="rsc-detail rsc-rincian-teknis"', "{catatanJujur}"].map(x => awam.indexOf(x));
  assert.ok(urutan.every(i => i >= 0) && urutan.every((x, i) => i === 0 || x > urutan[i - 1]), `urutan bagian kartu: ${urutan.join(",")}`);
  const iRincian = awam.indexOf('<details className="rsc-detail rsc-rincian-teknis"');
  assert.doesNotMatch(awam.slice(iRincian, iRincian + 110), /\bopen\b/, "rincian teknis tertutup bawaan");
  // saran agar layak dihitung SESUDAH paint (tidak di penangan klik atau saat render) dan dibatalkan lewat pembersih efek
  assert.match(ruang, /setelahPaint\(\(\) => \{[^}]*hitungSaranLayak\(/s, "saran dihitung di dalam setelahPaint");
  assert.doesNotMatch(ruang, /saranAgarLayak\(/, "UI memakai adapter hitungSaranLayak, bukan memanggil mesin langsung");
  assert.match(ruang, /<PanelSaranLayak saran=\{saranIni\?\.saran \?\? null\} memuat=\{saranMemuat\}/);
  assert.match(ruang, /<PanelDampakDaerah dampak=\{hasilKartuIni\?\.awam\?\.dampak \?\? null\}/);
  for (const f of ["panel-keputusan.tsx", "panel-dampak-daerah.tsx", "panel-saran-layak.tsx"]) assert.doesNotMatch(baca(f).replace(/\/\*[\s\S]*?\*\//g, ""), /aria-live|role="status"|role="alert"/, `${f}: bukan wilayah live`);
});

test("kartu awam: gaya (tepi kiri netral, petunjuk terbaca, kolom kanan cukup lebar)", () => {
  const baca = (f: string) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
  const css = baca("panel-tambahan.css"), cssRuang = baca("ruang-simulasi.css");
  assert.doesNotMatch(css, /rsc-awam-vonis|rsc-awam-kesimpulan/, "gaya vonis besar dan paragraf kesimpulan lama sudah dibuang");
  const petunjuk = css.match(/\.rsc-awam-petunjuk \{([^}]*)\}/);
  assert.ok(petunjuk, ".rsc-awam-petunjuk ada");
  assert.ok(Number(petunjuk[1].match(/font-size:\s*(\d+(?:\.\d+)?)px/)?.[1]) >= 13, "petunjuk minimal 13 px");
  assert.match(petunjuk[1], /color: var\(--mute\)/);
  assert.match(css, /\.rsc-awam-kelompok h4 \{[^}]*font-size: 14px[^}]*\}/, "judul kelompok butir 14 px");
  // tepi kiri kartu awam selalu warna aksen: warna menurut vonis hanya untuk kartu teknis lama
  assert.doesNotMatch(css, /\.rsc-keputusan\[data-rekomendasi/, "warna tepi kiri menurut vonis tidak boleh mengenai kartu awam");
  for (const v of ["belum_layak", "layak_bersyarat", "data_kurang"]) assert.ok(css.includes(`.rsc-keputusan:not(.rsc-awam)[data-rekomendasi="${v}"]`), v);
  // kolom kanan melebar (bukan 312px tetap) agar butir kalimat tidak sempit
  assert.match(cssRuang, /--lebar-kanan: clamp\(/);
  assert.doesNotMatch(cssRuang, /--lebar-kanan: 312px/);
});

// ----- logika butir kartu (dampak-view.ts) diuji dengan data buatan: komponen .tsx tak dapat diimpor node:test -----
const poinContoh = (): KesimpulanAwam => ({
  vonis: "belum_layak", judulVonis: "Belum layak", kesimpulan: "Manfaat belum menutup biaya.",
  blok: [
    { judul: "Yang didapat bila terwujud", isi: ["Kapal besar bisa sandar."] },
    { judul: "Mengapa belum layak", isi: ["Manfaat lebih kecil dari biaya."] },
    { judul: "Yang perlu diperhatikan", isi: ["Data biaya masih perkiraan.", "Hasil bisa berubah."] },
  ],
  rincianTeknis: [{ label: "Satu", teks: "1" }, { label: "Dua", teks: "2" }, { label: "Tiga", teks: "3" }, { label: "Empat", teks: "4" }],
  poin: [
    { id: "didapat-kapal", kelompok: "didapat", ringkas: "Kapal besar bisa sandar.", hitung: [{ label: "Bahan", teks: "x" }] },
    { id: "penilaian-sebab-1", kelompok: "penilaian", ringkas: "Manfaat lebih kecil dari biaya.", hitung: [{ label: "Perbandingan", teks: "0,4" }], status: "diestimasi" },
    { id: "penilaian-vonis", kelompok: "penilaian", tanda: "belum_layak", ringkas: "Belum layak: manfaatnya 0,4 kali biaya.", hitung: [{ label: "Perbandingan", teks: "0,4" }] },
    { id: "didapat-waktu", kelompok: "didapat", ringkas: "Waktu tempuh turun 10 menit.", hitung: [] },
  ],
});

test("susunPoinKartu: butir didapat dahulu, butir vonis selalu paling depan pada penilaian, tidak ada butir yang hilang", () => {
  const ka = poinContoh();
  const p = susunPoinKartu(ka);
  assert.deepEqual(p.didapat.map(x => x.id), ["didapat-kapal", "didapat-waktu"]);
  assert.deepEqual(p.penilaian.map(x => x.id), ["penilaian-vonis", "penilaian-sebab-1"], "butir vonis dipindah ke depan");
  assert.equal(p.idVonis, "penilaian-vonis");
  assert.equal(p.cadangan, false);
  assert.equal(p.penilaian[0].tanda, "belum_layak");
  assert.equal(p.didapat.length + p.penilaian.length, ka.poin!.length, "jumlah butir sama dengan masukan");
  assert.equal(p.penilaian[1].status, "diestimasi", "status data ikut terbawa");
  assert.deepEqual(ka.poin!.map(x => x.id), ["didapat-kapal", "penilaian-sebab-1", "penilaian-vonis", "didapat-waktu"], "masukan tidak diubah");
});

test("susunPoinKartu: butir vonis tanpa tanda diberi tanda; tanpa butir vonis dibuat cadangan; tanpa poin memakai blok lama", () => {
  const ka = poinContoh();
  const tanpaTanda: KesimpulanAwam = { ...ka, poin: ka.poin!.map(x => x.id === "penilaian-vonis" ? { ...x, tanda: undefined } : x) };
  assert.equal(susunPoinKartu(tanpaTanda).penilaian[0].tanda, "belum_layak", "butir vonis dikenali dari id dan ditandai dari vonis");
  const b = susunPoinKartu({ ...ka, poin: ka.poin!.filter(x => x.id !== "penilaian-vonis") });
  assert.equal(b.cadangan, false, "ada butir lain: bukan keadaan cadangan penuh");
  assert.deepEqual(b.penilaian.map(x => x.id), ["penilaian-vonis", "penilaian-sebab-1"]);
  assert.equal(b.penilaian[0].ringkas, "Belum layak: Manfaat belum menutup biaya.");
  assert.equal(b.penilaian[0].tanda, "belum_layak");
  assert.deepEqual(b.penilaian[0].hitung, [{ label: "Satu", teks: "1" }, { label: "Dua", teks: "2" }, { label: "Tiga", teks: "3" }], "perhitungan cadangan: tiga baris pertama rincian teknis");
  for (const poin of [undefined, []]) {
    const c = susunPoinKartu({ ...ka, poin });
    assert.equal(c.cadangan, true);
    assert.equal(c.didapat.length, 0);
    assert.deepEqual(c.penilaian.map(x => x.id), ["penilaian-vonis"]);
    assert.equal(c.idVonis, "penilaian-vonis");
  }
  assert.equal(susunPoinKartu({ ...ka, kesimpulan: "", poin: undefined }).penilaian[0].ringkas, "Belum layak", "tanpa kesimpulan: hanya kata vonis");
});

test("susunPoinKartu: id butir dijamin unik dan stabil (butir yang sedang dibuka tidak menutup sendiri)", () => {
  const ka = poinContoh();
  const ganda: KesimpulanAwam = { ...ka, poin: [...ka.poin!, { id: "didapat-kapal", kelompok: "didapat", ringkas: "Sama.", hitung: [] }, { id: "penilaian-vonis", kelompok: "penilaian", tanda: "layak", ringkas: "Layak: dobel.", hitung: [] }] };
  const p = susunPoinKartu(ganda);
  const ids = [...p.didapat, ...p.penilaian].map(x => x.id);
  assert.equal(new Set(ids).size, ids.length, ids.join(","));
  assert.equal(p.idVonis, "penilaian-vonis", "butir vonis yang pertama menang");
  assert.deepEqual(susunPoinKartu(ganda), p, "masukan sama memberi susunan dan id yang sama");
});

test("pisahVonisPoin: kata vonis ditebalkan dan sisa kalimat utuh; tanpa awalan kata vonis, kalimat dipertahankan utuh", () => {
  assert.deepEqual(pisahVonisPoin("Belum layak: manfaatnya 0,4 kali biaya.", "Belum layak"), { tebal: "Belum layak", sisa: ": manfaatnya 0,4 kali biaya." });
  assert.deepEqual(pisahVonisPoin("Layak", "Layak"), { tebal: "Layak", sisa: "" });
  assert.deepEqual(pisahVonisPoin("Layak bersyarat: biaya perlu turun.", "Layak bersyarat"), { tebal: "Layak bersyarat", sisa: ": biaya perlu turun." });
  assert.deepEqual(pisahVonisPoin("Proyek ini belum layak karena biaya.", "Belum layak"), { tebal: "Belum layak", sisa: ": Proyek ini belum layak karena biaya." }, "bukan awalan: kata vonis di depan, kalimat tetap utuh");
  assert.deepEqual(pisahVonisPoin("Layaknya proyek besar.", "Layak"), { tebal: "Layak", sisa: ": Layaknya proyek besar." }, "kata vonis tidak memotong kata");
  const { tebal, sisa } = pisahVonisPoin("Data belum cukup: contoh.", "Data belum cukup");
  assert.equal(tebal + sisa, "Data belum cukup: contoh.", "tebal dan sisa bersama membentuk kalimat semula");
});

test("blokKartu: poin menggantikan blok 'didapat' dan 'mengapa'; 'perlu diperhatikan' tetap lipatan; blok asing tidak dibuang diam-diam", () => {
  const ka = poinContoh();
  const denganPoin = blokKartu(ka, false);
  assert.deepEqual(denganPoin.awal, []);
  assert.deepEqual(denganPoin.akhir.map(b => b.judul), ["Yang perlu diperhatikan"]);
  const cadangan = blokKartu(ka, true);
  assert.deepEqual(cadangan.awal.map(b => b.judul), ["Yang didapat bila terwujud", "Mengapa belum layak"]);
  assert.deepEqual(cadangan.akhir.map(b => b.judul), ["Yang perlu diperhatikan"]);
  const asing: KesimpulanAwam = { ...ka, blok: [...ka.blok, { judul: "Langkah berikutnya", isi: ["Tinjau ulang biaya."] }] };
  assert.deepEqual(blokKartu(asing, false).awal.map(b => b.judul), ["Langkah berikutnya"]);
});

test("tampilanKesimpulan: butir poin lewat penyaring awam; butir tanpa kalimat dibuang; tanpa poin tidak ada kunci poin", () => {
  const dasar: KesimpulanAwam = { vonis: "layak", judulVonis: "Layak", kesimpulan: "Manfaat melebihi biaya.", blok: [], rincianTeknis: [] };
  assert.equal("poin" in tampilanKesimpulan(dasar)!, false);
  assert.equal("poin" in tampilanKesimpulan({ ...dasar, poin: [] })!, false);
  const t = tampilanKesimpulan({
    ...dasar, poin: [
      { id: "didapat-a", kelompok: "didapat", ringkas: "  Perbandingan 0.02 dari 1.  ", hitung: [{ label: "Hasil", teks: "0.5 kali" }, { label: "", teks: "x" }, { label: "Kosong", teks: " " }], status: "asumsi" },
      { id: "didapat-b", kelompok: "didapat", ringkas: "   ", hitung: [{ label: "A", teks: "b" }] },
      { id: "penilaian-vonis", kelompok: "penilaian", tanda: "layak", ringkas: "Layak: manfaat melebihi biaya.", hitung: [] },
    ],
  })!;
  assert.deepEqual(t.poin!.map(x => x.id), ["didapat-a", "penilaian-vonis"], "butir tanpa kalimat dibuang");
  assert.equal(t.poin![0].ringkas, "Perbandingan 0,02 dari 1.");
  assert.deepEqual(t.poin![0].hitung, [{ label: "Hasil", teks: "0,5 kali" }], "baris perhitungan kosong dibuang, angka berformat Indonesia");
  assert.equal(t.poin![0].status, "asumsi");
  assert.equal(t.poin![1].tanda, "layak");
  assert.ok(tampilanKesimpulan({ ...dasar, kesimpulan: "", poin: [{ id: "x", kelompok: "didapat", ringkas: "Satu.", hitung: [] }] }), "hanya poin (tanpa kesimpulan dan blok) tetap menghasilkan tampilan");
});

test("kartu awam dengan keluaran mesin nyata: satu butir vonis di depan penilaian, id unik, tanpa nilai rusak (apa pun isi poin dari mesin)", () => {
  const kx = buatKonteks(dunia);
  const aksi = cariTemplat("pelabuhan")!.aksi.find(a => a.id === "pengerukan_alur") ?? cariTemplat("pelabuhan")!.aksi[0];
  const proyek = buatProyekLogistik({ templatId: "pelabuhan", aksiId: aksi.id, mulai: 2027, lon: dunia.zones[7].lon, lat: dunia.zones[7].lat });
  const scn = { ...skenarioKosong(2026, 10, 600), proyek: [proyek] };
  const r = ringkasanProyek(kx, scn, proyek.id, { sampel: 40, sampelTemplat: 40 })!;
  const ka = hitungAwamProyek(kx, scn, proyek.id, "Pelabuhan: Pengerukan alur dan kolam", r).kesimpulan!;
  assert.ok(ka, "kesimpulan awam tersedia");
  const p = susunPoinKartu(ka);
  const semua = [...p.didapat, ...p.penilaian];
  assert.equal(new Set(semua.map(x => x.id)).size, semua.length, "id butir unik");
  assert.equal(p.penilaian[0].id, p.idVonis);
  assert.equal(p.penilaian[0].tanda, ka.vonis, "ikon vonis sama dengan vonis mesin");
  const { tebal, sisa } = pisahVonisPoin(p.penilaian[0].ringkas, ka.judulVonis);
  assert.equal(tebal, ka.judulVonis);
  assert.ok(tebal + sisa === p.penilaian[0].ringkas || sisa === `: ${p.penilaian[0].ringkas}`, "kalimat butir vonis tidak hilang sebagian");
  assert.equal(p.cadangan, !(ka.poin && ka.poin.length > 0), "keadaan cadangan hanya bila mesin tak memberi poin");
  // kalimat butir dan (bila mesin memberi poin) perhitungannya bebas lambang statistik; pada keadaan cadangan perhitungan memakai baris rincian teknis yang istilahnya memang dijelaskan di sana
  const teks = semua.flatMap(x => [x.ringkas, ...(p.cadangan ? [] : x.hitung.flatMap(h => [h.label, h.teks]))]).join("\n");
  assert.doesNotMatch(teks, /undefined|\bNaN\b|\[object|Φ|\bp10\b|\bp90\b/, "tidak ada nilai rusak atau lambang statistik di teks butir");
  const semuaTeks = semua.flatMap(x => [x.ringkas, ...x.hitung.flatMap(h => [h.label, h.teks])]).join("\n");
  assert.doesNotMatch(semuaTeks, /undefined|\bNaN\b|\[object/, "tidak ada nilai rusak di perhitungan");
  assert.doesNotMatch(semuaTeks, /(?<![\d.])\d+\.\d{1,2}(?![\d.])/, "tanpa titik desimal gaya Inggris di teks butir");
  for (const x of semua) { assert.ok(x.ringkas.length > 0, x.id); for (const h of x.hitung) assert.ok(h.label && h.teks, `${x.id}: baris perhitungan lengkap`); }
});
