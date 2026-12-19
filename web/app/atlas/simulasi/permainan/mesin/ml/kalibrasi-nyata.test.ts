// Uji pengikat kalibrasi interval pada artefak dan kartu NYATA (bukan fixture): dunia Kendal, 5 lipatan kecamatan, hasil skrip pelatihan.
// Membaca web/public/data/permainan/{model-pemakaian,kartu-model}.v1.json, atau berkas lain lewat PERMAINAN_MODEL dan PERMAINAN_KARTU (mis. hasil pelatihan ke folder
// sementara sebelum menimpa artefak publik). Kartu lama (belum memuat kalibrasi_interval) dilewati dengan pesan terang; begitu artefak publik dilatih ulang uji ini AKTIF
// dan gagal bila cakupan, jendela, atau interval F8 mundur.
// Uji T3 (klaim cakupan) dan T5 (skema blok spasial + penyangga) aktif hanya pada kartu yang memuat bidangnya (cakupan_dapat_diklaim, skema_lipatan, perbandingan_skema_lipatan);
// uji ini TIDAK mengandaikan keluarga mana pun dipromosikan: hasil promosi bisa nol keluarga, dan itulah hasil jujurnya bila tak ada yang lolos validasi silang spasial.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { FAMILIES } from "../jenis.ts";
import { JENDELA_KALIBRASI } from "./konstanta.ts";
import { muatArtefak } from "./model.ts";

const JALUR_MODEL = process.env.PERMAINAN_MODEL ?? "web/public/data/permainan/model-pemakaian.v1.json";
const JALUR_KARTU = process.env.PERMAINAN_KARTU ?? "web/public/data/permainan/kartu-model.v1.json";
const ada = existsSync(JALUR_MODEL) && existsSync(JALUR_KARTU);
const kartu: any = ada ? JSON.parse(readFileSync(JALUR_KARTU, "utf8")) : null;
const baru = !!kartu?.kalibrasi_interval && !!kartu?.kejujuran_benchmark;
const lewati = !ada ? "berkas artefak/kartu tidak ada" : !baru ? "kartu lama (tanpa kalibrasi_interval): latih ulang dengan scripts/latih-model-permainan.ts untuk mengaktifkan uji ini" : false;
const adaT3 = !!kartu?.kalibrasi_interval?.ambang_n_min;
const adaT5 = !!kartu?.skema_lipatan && !!kartu?.perbandingan_skema_lipatan?.tersedia;
const lewatiT3 = lewati || (!adaT3 ? "kartu tanpa aturan klaim cakupan (T3): latih ulang untuk mengaktifkan uji ini" : false);
const lewatiT5 = lewati || (!adaT5 ? "kartu tanpa skema_lipatan/perbandingan_skema_lipatan (T5): latih ulang untuk mengaktifkan uji ini" : false);
const art = () => muatArtefak(JSON.parse(readFileSync(JALUR_MODEL, "utf8")));
const NOMINAL = 0.8, Z = 1.96;
/** Memenuhi 80 % dalam toleransi sampling: cakupan + 1,96 × galat baku ≥ 0,80 (galat baku klaster) atau batas atas selang Wilson ≥ 0,80 (jenis layanan kecil, tanpa galat baku). */
const dalamToleransi = (c: { cakupan: number; galat_baku: number | null; selang_95?: [number, number] | null }) =>
  c.galat_baku !== null ? c.cakupan + Z * c.galat_baku >= NOMINAL : !!c.selang_95 && c.selang_95[1] >= NOMINAL;

test("kartu nyata: cakupan 80 % pada kecamatan BARU (keseluruhan) memenuhi nominal dalam toleransi sampling, di dalam jendela [0,75; 0,85], dengan galat baku sadar-klaster", { skip: lewati }, () => {
  const ki = kartu.kalibrasi_interval;
  assert.deepEqual(ki.jendela_terkalibrasi, [...JENDELA_KALIBRASI]);
  assert.equal(ki.cakupan_nominal, NOMINAL); assert.equal(ki.unit_independen, "fasilitas"); assert.match(ki.skema, /BERSARANG/);
  for (const sumber of ["model_terkirim", "aturan_f8", "aturan_ahli"] as const) {
    const c = ki.keseluruhan[sumber];
    assert.equal(c.klaster_galat_baku, "kecamatan", `${sumber}: galat baku sadar-klaster kecamatan`);
    assert.ok(c.n_klaster_galat_baku >= 10, `${sumber}: cukup kecamatan untuk galat baku`);
    assert.ok(c.galat_baku > 0 && c.galat_baku < 0.1, `${sumber}: galat baku masuk akal (${c.galat_baku})`);
    assert.ok(c.selang_95[0] < c.cakupan && c.cakupan < c.selang_95[1]);
    assert.ok(dalamToleransi(c), `${sumber}: cakupan ${c.cakupan} ± ${c.galat_baku} tidak memenuhi 80 % dalam toleransi`);
    assert.ok(c.cakupan >= JENDELA_KALIBRASI[0] && c.cakupan <= JENDELA_KALIBRASI[1], `${sumber}: cakupan ${c.cakupan} di luar jendela terkalibrasi`);
    assert.equal(c.memenuhi_nominal_dalam_toleransi, true);
  }
});

test("kartu nyata: keluarga yang punya kuantil sendiri (≥ 20 fasilitas) memenuhi 80 % dalam toleransi untuk model, aturan F8, dan aturan ahli; keluarga kecil tidak pernah disebut terkalibrasi", { skip: lewati }, () => {
  const ki = kartu.kalibrasi_interval;
  assert.deepEqual(Object.keys(ki.per_keluarga).sort(), [...FAMILIES].sort());
  let sendiri = 0;
  for (const f of FAMILIES) {
    const b = ki.per_keluarga[f];
    for (const s of ["model", "aturan_f8", "aturan_ahli_2sfca"] as const) {
      const c = b[s];
      if (c.status_kuantil === "sendiri") {
        sendiri++;
        assert.ok(b.n_fasilitas >= 20, `${f}/${s}: kuantil sendiri hanya untuk ≥ 20 fasilitas`);
        if (c.cakupan_dapat_diklaim === false) {
          // T3: unit uji < 5 → "tak terhitung": tak ada angka cakupan, galat baku, atau selang; tak pernah terkalibrasi
          assert.deepEqual([c.cakupan, c.galat_baku, c.selang_95], [null, null, null], `${f}/${s}`); assert.equal(c.terkalibrasi, false, `${f}/${s}`);
          continue;
        }
        assert.ok(dalamToleransi(c), `${f}/${s}: cakupan ${c.cakupan} ± ${c.galat_baku} tidak memenuhi 80 % dalam toleransi`);
        assert.equal(c.terkalibrasi, c.cakupan >= JENDELA_KALIBRASI[0] - 1e-9 && c.cakupan <= JENDELA_KALIBRASI[1] + 1e-9, `${f}/${s}: terkalibrasi = cakupan di dalam jendela`);
      } else {
        assert.ok(b.n_fasilitas < 20 || c.status_kuantil === "tanpa_data" || b.n_fasilitas === 0, `${f}/${s}`);
        assert.equal(c.terkalibrasi, false, `${f}/${s}: keluarga < 20 fasilitas tidak boleh disebut terkalibrasi`);
        assert.ok(["data_kurang", "tanpa_data"].includes(c.status), `${f}/${s}: status ${c.status}`);
        assert.ok(c.q > 0 && Number.isFinite(c.q));
      }
    }
  }
  assert.ok(sendiri >= 3 * 4, `ada keluarga berkuantil sendiri (${sendiri})`);
  const r = ki.ringkasan_interval_tampil;
  assert.equal(r.terkalibrasi + r.tidak_terkalibrasi + r.data_kurang + r.tanpa_data, FAMILIES.length);
  // sumber interval yang tampil mengikuti keputusan promosi (model hanya untuk keluarga dipromosikan, selain itu aturan F8); ringkasan = hitungan status yang tampil
  const hitung: Record<string, number> = { terkalibrasi: 0, tidak_terkalibrasi: 0, data_kurang: 0, tanpa_data: 0 };
  for (const f of FAMILIES) {
    const b = ki.per_keluarga[f];
    assert.equal(b.interval_tampil, kartu.promosi.per_keluarga[f].sumber === "model" ? "model_gbdt" : "aturan_f8", `${f}`);
    hitung[b.interval_tampil === "model_gbdt" ? b.model.status : b.aturan_f8.status]++;
  }
  assert.deepEqual({ terkalibrasi: r.terkalibrasi, tidak_terkalibrasi: r.tidak_terkalibrasi, data_kurang: r.data_kurang, tanpa_data: r.tanpa_data }, hitung);
  // interval model hanya tampil untuk keluarga yang dipromosikan; JUMLAHNYA sama dengan ringkasan promosi, termasuk 0 (semua keluarga memakai interval aturan F8)
  const nPromosi = kartu.promosi.ringkasan.dipromosikan as number;
  assert.equal(typeof nPromosi, "number");
  assert.equal(FAMILIES.filter(f => ki.per_keluarga[f].interval_tampil === "model_gbdt").length, nPromosi, "jumlah keluarga yang menampilkan interval model = jumlah keluarga dipromosikan (boleh 0)");
  assert.equal(FAMILIES.filter(f => kartu.promosi.per_keluarga[f]?.status === "dipromosikan").length, nPromosi);
  assert.equal(nPromosi + kartu.promosi.ringkasan.aturan + kartu.promosi.ringkasan.data_kurang, kartu.promosi.ringkasan.jumlah_keluarga);
});

test("kartu nyata (T3): cakupan hanya diklaim bila ada ≥ 5 unit uji; keluarga kecil memakai selang Wilson; tak ada galat baku 0 dan tak ada '100 % ± 0 poin'", { skip: lewatiT3 }, () => {
  const ki = kartu.kalibrasi_interval;
  assert.equal(ki.ambang_n_min, 5); assert.match(ki.aturan_klaim_cakupan, /sedikitnya 5 unit uji independen/);
  const nol: string[] = [];
  const telusuri = (v: unknown, jejak: string): void => {
    if (Array.isArray(v)) v.forEach((x, i) => telusuri(x, `${jejak}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v as Record<string, unknown>)) { if ((k === "galat_baku" || k === "cakupanSe") && x === 0) nol.push(`${jejak}.${k}`); telusuri(x, `${jejak}.${k}`); }
  };
  telusuri(kartu, "kartu"); assert.deepEqual(nol, [], "galat baku tepat 0 adalah presisi palsu dan tak boleh ada di kartu");
  assert.ok(!/100 % ± 0 poin|100% ± 0 poin/.test(JSON.stringify(kartu.kalibrasi_interval.per_keluarga)), "tak ada label '100 % ± 0 poin'");
  let tak = 0, wilson = 0, normal = 0;
  for (const f of FAMILIES) for (const s of ["model", "aturan_f8", "aturan_ahli_2sfca"] as const) {
    const c = ki.per_keluarga[f][s], id = `${f}/${s}`;
    if (c.cakupan_dapat_diklaim === false) {
      tak++;
      assert.ok(c.n_unit_uji < 5, id); assert.deepEqual([c.cakupan, c.galat_baku, c.selang_95, c.memenuhi_nominal_dalam_toleransi], [null, null, null, null], id);
      assert.match(c.alasan_tak_terhitung, /^Hanya \d+ fasilitas uji; cakupan baru dihitung bila ada sedikitnya 5 unit uji independen/, id); assert.equal(c.terkalibrasi, false, id);
    } else {
      assert.ok(c.n_unit_uji >= 5, id);
      if (c.metode_selang === "wilson") { wilson++; assert.equal(c.galat_baku, null, id); assert.ok(c.selang_95[0] < c.cakupan_mentah + 1e-9 && c.cakupan_mentah < c.selang_95[1] + 1e-9, id); }
      else { normal++; assert.equal(c.metode_selang, "klaster_normal", id); assert.ok(c.galat_baku > 0, id); }
      if (ki.per_keluarga[f].n_fasilitas < 20) assert.equal(c.metode_selang, "wilson", `${id}: keluarga kecil selalu Wilson`);
    }
  }
  assert.ok(tak > 0 && wilson > 0 && normal > 0, `tiga kasus tercakup pada data nyata: tak terhitung ${tak}, Wilson ${wilson}, klaster normal ${normal}`);
  // kebencanaan (hanya 3 fasilitas pada dunia Kendal) adalah contoh yang dikeluhkan peninjau: tak boleh lagi tampil "100 % ± 0 poin"
  const bc = ki.per_keluarga.kebencanaan.aturan_f8;
  assert.equal(bc.cakupan_dapat_diklaim, false); assert.equal(bc.cakupan, null); assert.equal(bc.galat_baku, null);
  assert.equal(ki.ringkasan_interval_tampil.cakupan_tak_terhitung, FAMILIES.filter(f => { const b = ki.per_keluarga[f]; return !(b.interval_tampil === "model_gbdt" ? b.model : b.aturan_f8).cakupan_dapat_diklaim; }).length);
});

test("kartu nyata (T5): validasi silang memakai blok kecamatan spasial berpenyangga; sebelum/sesudah dibandingkan pada data yang sama, F8 tak berubah, dan keputusan promosi mengikuti skema yang dikirim (tanpa mengandaikan keluarga tertentu dipromosikan)", { skip: lewatiT5 }, () => {
  const sk = kartu.skema_lipatan, pb = kartu.perbandingan_skema_lipatan;
  assert.equal(sk.strategi, "spasial"); assert.equal(sk.jumlah_blok, 5); assert.equal(sk.blok.length, 5);
  const semuaKec = sk.blok.flatMap((b: any) => b.kecamatan as string[]);
  assert.equal(new Set(semuaKec).size, semuaKec.length, "setiap kecamatan tepat di satu blok");
  assert.equal(semuaKec.length, 20, "20 kecamatan Kendal terbagi habis ke 5 blok");
  assert.equal(sk.blok.reduce((a: number, b: any) => a + b.n_fasilitas, 0), kartu.data.jumlah_fasilitas, "jumlah fasilitas per blok menutup semua fasilitas");
  // penyangga: dari jangkauan fitur dunia benchmark (bukan hasil), tertulis dasarnya, dan retensi ≥ 20 % untuk SETIAP model validasi silang
  assert.ok(sk.penyangga.km_berlaku > 0 && sk.penyangga.km_berlaku <= 9, `penyangga ${sk.penyangga.km_berlaku} km`);
  assert.equal(sk.penyangga.diminta, "otomatis"); assert.equal(sk.penyangga.acuan_jangkauan_fitur.radius_fitur_menit, 30);
  assert.ok(sk.penyangga.retensi_berlaku.fraksi_min >= sk.penyangga.min_fraksi_latih - 1e-9, "retensi terendah memenuhi syarat");
  assert.match(sk.penyangga.dasar, /≤ 30 menit/); assert.match(sk.penyangga.dasar, /8,97 km garis lurus/); assert.match(sk.penyangga.dasar, /SETIAP model validasi silang/); assert.match(sk.penyangga.dasar, /tidak dapat dipakai pada dunia seluas Kendal/);
  assert.match(sk.pendamping.aturan, /blok terdekat/);
  // sebelum = skema lama (serakah, tanpa penyangga), sesudah = skema yang dikirim; keduanya pada dataset yang sama
  const baris = new Map<string, any>(pb.baris.map((b: any) => [b.kunci, b]));
  const sebelum = baris.get(pb.kunci_sebelum), sesudah = baris.get(pb.kunci_sesudah);
  assert.equal(sebelum.strategi, "serakah"); assert.equal(sebelum.penyangga_km, 0); assert.equal(sesudah.strategi, "spasial"); assert.equal(sesudah.penyangga_km, sk.penyangga.km_berlaku);
  assert.equal(sesudah.keseluruhan.model_terkirim.mae, kartu.perbandingan.keseluruhan[pb.metode_model].mae, "'sesudah' = angka validasi silang utama di kartu");
  // F8 teralokasi dan aturan ahli tidak dilatih: MAE persis sama di kedua skema; hanya model yang dilatih yang bisa berubah
  assert.equal(pb.selisih_sesudah_vs_sebelum.keseluruhan.f8_teralokasi.mae, 0); assert.equal(pb.selisih_sesudah_vs_sebelum.keseluruhan.aturan_ahli.mae, 0);
  // membuang kebocoran tepi tidak boleh menaikkan keunggulan model atas F8 (kalau naik, ada yang salah dengan skema atau klaimnya)
  const unggul = pb.selisih_sesudah_vs_sebelum.keunggulan_model_atas_f8;
  assert.ok(unggul.sesudah <= unggul.sebelum + 1e-9, `keunggulan model atas F8 ${unggul.sebelum} → ${unggul.sesudah}: tak boleh naik setelah kebocoran tepi dibuang`);
  assert.ok(pb.selisih_sesudah_vs_sebelum.keseluruhan.model_terkirim.mae >= -1e-9, "MAE model tak membaik setelah kebocoran tepi dibuang");
  // blok lebih kompak daripada pembagian serakah (ukuran fisik), bukan sekadar berbeda
  assert.ok(sesudah.kekompakan.diameter_rata_km < sebelum.kekompakan.diameter_rata_km, `diameter blok ${sebelum.kekompakan.diameter_rata_km} → ${sesudah.kekompakan.diameter_rata_km} km`);
  assert.ok(sesudah.kekompakan.kotak_tumpang_tindih <= sebelum.kekompakan.kotak_tumpang_tindih);
  const jumlahKomponen = (r: any) => (r.kekompakan.komponen_per_blok as number[]).reduce((a, b) => a + b, 0);
  assert.ok(jumlahKomponen(sesudah) <= jumlahKomponen(sebelum), "blok spasial tak lebih terpecah daripada blok serakah");
  // promosi: keputusan akhir tak pernah lebih longgar daripada keputusan satu validasi pada skema yang dikirim; hasilnya (boleh 0 keluarga) dilaporkan apa adanya
  for (const f of FAMILIES) {
    const p = kartu.promosi.per_keluarga[f], v = sesudah.per_keluarga[f];
    if (p?.status === "dipromosikan") assert.equal(v.keputusan_satu_validasi, "dipromosikan", `${f}: dipromosikan padahal tak lolos pada validasi silang yang dikirim`);
    if (v && v.keputusan_satu_validasi !== "dipromosikan" && v.keputusan_satu_validasi !== null) assert.notEqual(p?.status, "dipromosikan", f);
  }
  assert.deepEqual(pb.lolos_satu_validasi.sesudah.filter((f: string) => kartu.promosi.per_keluarga[f]?.status === "dipromosikan"), FAMILIES.filter(f => kartu.promosi.per_keluarga[f]?.status === "dipromosikan"), "semua keluarga dipromosikan ada di daftar lolos satu validasi");
  // kartu menyebut hasilnya dengan jujur: bila ada keluarga yang lolos pada skema lama tetapi tidak lagi pada skema baru, temuan menyebut namanya
  const turun = (pb.lolos_satu_validasi.sebelum as string[]).filter(f => !(pb.lolos_satu_validasi.sesudah as string[]).includes(f));
  assert.ok(kartu.temuan.some((t: string) => /KEBOCORAN TEPI VALIDASI SILANG/.test(t)), "temuan tentang kebocoran tepi ada");
  const temuan = kartu.temuan.find((t: string) => /yang lolos semua syarat yang dapat dinilai pada SATU validasi silang/.test(t)) as string | undefined;
  assert.ok(temuan, "temuan perbandingan promosi sebelum/sesudah ada");
  for (const f of turun) assert.ok(temuan!.includes(f), `${f} lolos pada skema lama tetapi tidak pada skema baru: temuan harus menyebutnya`);
  if (kartu.promosi.ringkasan.dipromosikan === 0) {
    assert.ok(FAMILIES.every(f => kartu.kalibrasi_interval.per_keluarga[f].interval_tampil === "aturan_f8"), "tak ada yang dipromosikan: semua keluarga memakai aturan F8");
    assert.match(JSON.stringify(kartu.temuan), /tidak ada (satu pun )?keluarga/i, "temuan menyebut bahwa tak ada keluarga yang dipromosikan");
  }
});

test("artefak nyata: interval aturan F8 ada untuk SEMUA 12 keluarga (kuantil hingga > 0), konservatif untuk keluarga kecil, dan sepakat dengan kartu", { skip: lewati }, () => {
  const a = art();
  const f8 = a.konformal.f8!;
  assert.ok(f8, "artefak memuat konformal.f8");
  assert.deepEqual(Object.keys(f8.perKeluarga).sort(), [...FAMILIES].sort());
  assert.ok(a.batasAmati! >= 1.1 && a.batasAmati! < 1.3, `batasAmati ${a.batasAmati}`);
  assert.equal(kartu.kalibrasi_interval.batas_amati, a.batasAmati);
  for (const f of FAMILIES) {
    const e = f8.perKeluarga[f]!, b = kartu.kalibrasi_interval.per_keluarga[f].aturan_f8;
    assert.ok(Number.isFinite(e.q) && e.q > 0, `${f}: q F8`);
    assert.ok(Math.abs(e.q - b.q) < 1e-6, `${f}: q kartu = q artefak`);
    assert.equal(e.status, b.status_kuantil);
    assert.equal(!!f8.terkalibrasi?.[f], b.terkalibrasi, `${f}: tanda terkalibrasi kartu = artefak`);
    if (e.status !== "sendiri") assert.ok(e.q >= f8.global.q - 1e-9, `${f}: keluarga data kurang tidak lebih sempit daripada global`);
    assert.match(b.label, /Interval aturan F8 \(kalibrasi CV\)/);
  }
});

test("kartu nyata jujur: benchmark sintetis disebut jenis bukti METODOLOGI, bukan kinerja nyata; syarat promosi pada data nyata dari dinas tertulis", { skip: lewati }, () => {
  const j = kartu.kejujuran_benchmark;
  assert.match(kartu.pernyataan_wajib, /BENCHMARK SINTETIS/); assert.match(kartu.pernyataan_wajib, /BUKAN klaim tentang pemakaian fasilitas nyata di Kendal/);
  assert.match(j.ringkasan_awam, /BUATAN/); assert.match(j.jenis_bukti, /METODOLOGI/); assert.match(j.jenis_bukti, /BUKAN bukti kinerja pada data pemakaian nyata/);
  assert.ok(j.bukti_yang_tidak_diberikan.some((t: string) => /Tidak ada bukti bahwa model maupun hitungan F8 akurat pada pemakaian nyata/.test(t)));
  assert.ok(j.syarat_promosi_pada_data_nyata.some((t: string) => /dinas pemilik layanan/.test(t)));
  assert.ok(j.syarat_promosi_pada_data_nyata.some((t: string) => /tidak boleh dilatih pada data sintetis lalu diklaim untuk Kendal/.test(t)));
  // kartu tidak memuat Infinity/NaN, dan tak ada klaim kinerja nyata di bagian bukti
  assert.ok(!/NaN|Infinity/.test(JSON.stringify(kartu)));
  assert.ok(!/terbukti akurat|akurat di Kendal/.test(JSON.stringify(j.bukti_yang_diberikan)));
});

test("kartu nyata: penjepitan di 1,1 (bentuk lama) memang menurunkan cakupan; interval yang dikirim dijepit di batas teramati sehingga cakupannya lebih tinggi", { skip: lewati }, () => {
  const p = kartu.kalibrasi_interval.penjepitan, ki = kartu.kalibrasi_interval.keseluruhan;
  assert.ok(p.bagian_sampel_di_atas_batas_pakai > 0.05, "banyak sampel di atas 1,1: alasan nyata batas atas interval bukan 1,1");
  assert.ok(p.cakupan_bila_dijepit_1_1.model < ki.model_terkirim.cakupan - 0.05);
  assert.ok(p.cakupan_bila_dijepit_1_1.f8_teralokasi < ki.aturan_f8.cakupan - 0.05);
  assert.ok(p.cakupan_bila_dijepit_1_1.aturan_ahli < ki.aturan_ahli.cakupan - 0.05);
});
