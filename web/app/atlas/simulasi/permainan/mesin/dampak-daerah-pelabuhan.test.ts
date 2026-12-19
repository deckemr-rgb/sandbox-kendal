// Uji dampak bagi daerah untuk proyek PELABUHAN (agen B): struktur kontrak, urutan baris, rentang, determinisme, parameter bersama yang belum tersedia,
// kata terlarang, waktu hitung, kesesuaian dengan mesin umum (kapasitas, titik sempit, biaya), dan kejujuran teks (tidak menyebut kapasitas cukup bila titik sempit masih menahan).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Scenario } from "./jenis.ts";
import type { Konteks } from "./simulasi.ts";
import type { ProyekUmum } from "./dampak-tipe.ts";
import type { AngkaPerkiraan, BarisDampakDaerah, DampakDaerah } from "./saran-dampak-tipe.ts";
import * as BERSAMA from "./parameter-ekonomi-daerah.ts";
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { keProyekUmum } from "./konversi.ts";
import { TEMPLAT_PELABUHAN as T } from "./templat-proyek.ts";
import { ambilSkenario, simulasiSistem } from "./proyek-umum.ts";
import { sebabManfaatNol } from "./dampak-turunan.ts";
import { KUNJUNGAN_KAPAL_TANJUNG_EMAS_2025, PARAMETER_PELABUHAN, dampakDaerahPelabuhan, kapasitasDasarPelabuhan, type ParameterDaerahPelabuhan } from "./dampak-daerah-pelabuhan.ts";

const ctx = { world: { versi: "uji", tahunDasar: 2026, zones: [], facilities: [], catatan: [] } } as unknown as Konteks;
const P = (aksiId: string, id: string, mulai = 2027, besaran?: number) => buatProyekLogistik({ templatId: "pelabuhan", aksiId, mulai, id, besaran });
const skn = (...proyek: ReturnType<typeof P>[]): Scenario => ({ proyek, anggaranTahunanRpMiliar: 1000, moda: "motor", tahunAwal: 2026, horizon: 20 } as unknown as Scenario);

const KERUK = skn(P("pengerukan_alur", "k"));
const KERUK_LAPANGAN = skn(P("pengerukan_alur", "k"), P("pelebaran_terminal", "l"));
const SEMUA = skn(P("pengerukan_alur", "k"), P("pelebaran_terminal", "l"), P("perluasan_dermaga", "d"), P("peralatan_bongkar_muat", "c"));
const LAPANGAN_SAJA = skn(P("pelebaran_terminal", "l"));

const hitung = (s: Scenario, id: string, param?: ParameterDaerahPelabuhan): DampakDaerah => {
  const d = param ? dampakDaerahPelabuhan(ctx, s, id, param) : dampakDaerahPelabuhan(ctx, s, id);
  assert.ok(d, "harus menghasilkan dampak untuk proyek pelabuhan");
  return d;
};
const cari = (d: DampakDaerah, id: string): BarisDampakDaerah => { const b = d.baris.find(x => x.id === id); assert.ok(b, `baris ${id} harus ada`); return b; };
const angkaDi = (d: DampakDaerah, id: string): AngkaPerkiraan => { const a = cari(d, id).angka; assert.ok(a, `baris ${id} harus berangka`); return a; };
const semuaTeks = (d: DampakDaerah): string[] => [d.judul, d.periode, d.kesimpulan, ...d.catatan, ...d.sumber, ...d.baris.flatMap(b => [b.label, b.sebabKosong ?? "", b.angka?.teks ?? "", b.angka?.cara ?? "", b.angka?.satuan ?? ""])];

const tidakAda = (p: ParamDaerah): ParamDaerah => ({ ...p, status: "belum_tersedia", nilai: 0, rendah: 0, tinggi: 0 });
const paramKosong: ParameterDaerahPelabuhan = {
  PDRB_KENDAL: tidakAda(BERSAMA.PDRB_KENDAL), PAD_KENDAL: tidakAda(BERSAMA.PAD_KENDAL),
  RASIO_PAJAK_DAERAH_PDRB: tidakAda(BERSAMA.RASIO_PAJAK_DAERAH_PDRB), RASIO_RETRIBUSI_PDRB: tidakAda(BERSAMA.RASIO_RETRIBUSI_PDRB),
  PENGGANDA_OUTPUT_LOGISTIK: tidakAda(BERSAMA.PENGGANDA_OUTPUT_LOGISTIK), RASIO_NILAI_TAMBAH_OUTPUT: tidakAda(BERSAMA.RASIO_NILAI_TAMBAH_OUTPUT),
  PDRB_PER_PEKERJA: tidakAda(BERSAMA.PDRB_PER_PEKERJA),
};
const paramPenuh: ParameterDaerahPelabuhan = {
  PDRB_KENDAL: { nilai: 64590.8, rendah: 60000, tinggi: 68000, satuan: "Rp miliar", status: "teramati", sumber: "uji" },
  PAD_KENDAL: { nilai: 700, rendah: 650, tinggi: 750, satuan: "Rp miliar", status: "teramati", sumber: "uji" },
  RASIO_PAJAK_DAERAH_PDRB: { nilai: 0.57, rendah: 0.4, tinggi: 0.6, satuan: "% PDRB", status: "diestimasi", sumber: "uji" },
  RASIO_RETRIBUSI_PDRB: { nilai: 0.05, rendah: 0.03, tinggi: 0.07, satuan: "% PDRB", status: "diestimasi", sumber: "uji" },
  PENGGANDA_OUTPUT_LOGISTIK: { nilai: 1.4, rendah: 1.0, tinggi: 1.7, satuan: "kali", status: "diestimasi", sumber: "uji" },
  RASIO_NILAI_TAMBAH_OUTPUT: { nilai: 50, rendah: 30, tinggi: 63, satuan: "% output", status: "diestimasi", sumber: "uji" },
  PDRB_PER_PEKERJA: { nilai: 100, rendah: 90, tinggi: 110, satuan: "Rp juta per pekerja", status: "teramati", sumber: "uji" },
};

test("dampak pelabuhan: id tidak dikenal atau proyek bukan pelabuhan menghasilkan null", () => {
  assert.equal(dampakDaerahPelabuhan(ctx, KERUK, "tidak-ada"), null);
  assert.equal(dampakDaerahPelabuhan(ctx, skn(), "k"), null);
  const bukan = { ...skn(P("pengerukan_alur", "k")), proyek: [{ ...P("pengerukan_alur", "k"), umum: { ...P("pengerukan_alur", "k").umum, templatId: "bukan-pelabuhan" } }] } as unknown as Scenario;
  assert.equal(dampakDaerahPelabuhan(ctx, bukan, "k"), null);
});

test("dampak pelabuhan: struktur kontrak, judul, periode, dan urutan permintaan lalu ekonomi lalu fiskal", () => {
  const d = hitung(KERUK, "k");
  assert.equal(d.jenis, "pelabuhan");
  assert.equal(d.judul, "Dampak bagi Kendal bila proyek ini terwujud");
  assert.match(d.periode, /^per tahun, setelah beroperasi penuh \(kira-kira 2032\)$/);
  assert.ok(d.baris.length >= 15, "baris potensi penuh dan bagian proyek ini saja");
  const urut = ["permintaan", "ekonomi", "fiskal"];
  const idx = d.baris.map(b => urut.indexOf(b.kelompok));
  assert.ok(idx.every(i => i >= 0), "kelompok dikenal");
  for (let i = 1; i < idx.length; i++) assert.ok(idx[i] >= idx[i - 1], `urutan kelompok naik di baris ${d.baris[i].id}`);
  assert.ok(d.catatan.length >= 3 && d.catatan.length <= 6, `catatan ${d.catatan.length} butir`);
  assert.ok(d.sumber.length >= 3);
  const kalimat = d.kesimpulan.split(/(?<=[.])\s+/).filter(Boolean);
  assert.ok(kalimat.length >= 2 && kalimat.length <= 4, `kesimpulan ${kalimat.length} kalimat`);
});

test("dampak pelabuhan: potensi penuh ada di awal tiap kelompok dan baris proyek diberi label bagian proyek ini saja", () => {
  const d = hitung(KERUK, "k");
  assert.equal(d.baris[0].id, "potensi_kek");
  assert.match(d.baris[0].label, /^Potensi penuh: .*batas atas/);
  assert.equal(d.baris[1].id, "potensi_kapal");
  const potensi = d.baris.filter(b => b.id.startsWith("potensi_"));
  assert.deepEqual(potensi.map(b => b.id), ["potensi_kek", "potensi_kapal", "potensi_pdrb", "potensi_pdrb_persen", "potensi_tenaga_kerja", "potensi_pajak_daerah", "potensi_retribusi_daerah"]);
  for (const b of potensi) assert.ok(b.label.startsWith("Potensi penuh:"), b.label);
  for (const id of ["muatan_beralih", "kapal_beralih", "kapal_pangsa_semarang", "hemat_logistik", "belanja_pelabuhan_lokal", "pdrb_tambahan", "pdrb_persen", "tenaga_kerja", "pajak_daerah", "retribusi_daerah", "pad_tambahan"]) {
    assert.ok(cari(d, id).label.startsWith("Bagian yang ditambah proyek ini saja:"), id);
  }
  assert.equal(new Set(d.baris.map(b => b.id)).size, d.baris.length, "id baris unik");
  // potensi penuh adalah batas atas: tiap persentil bagian proyek tidak melebihi potensi
  for (const [pot, pro] of [["potensi_kek", "muatan_beralih"], ["potensi_pdrb", "pdrb_tambahan"], ["potensi_tenaga_kerja", "tenaga_kerja"], ["potensi_pajak_daerah", "pajak_daerah"], ["potensi_retribusi_daerah", "retribusi_daerah"]] as const) {
    const a = angkaDi(d, pot), b = angkaDi(d, pro);
    for (const k of ["p10", "p50", "p90"] as const) assert.ok(b[k] <= a[k] + 1e-9, `${pro}.${k} <= ${pot}.${k}`);
  }
});

test("dampak pelabuhan: p10 <= p50 <= p90, angka hingga, status sah, cara dan teks terisi, sebabKosong terisi tepat bila angka null", () => {
  for (const [s, id] of [[KERUK, "k"], [KERUK_LAPANGAN, "k"], [SEMUA, "k"], [LAPANGAN_SAJA, "l"]] as const) {
    const d = hitung(s, id);
    for (const b of d.baris) {
      assert.ok(b.label.length > 8, `label ${b.id}`);
      if (b.angka) {
        const a = b.angka;
        assert.ok([a.p10, a.p50, a.p90].every(Number.isFinite), `${b.id} hingga`);
        assert.ok(a.p10 <= a.p50 + 1e-9 && a.p50 <= a.p90 + 1e-9, `${b.id}: ${a.p10} <= ${a.p50} <= ${a.p90}`);
        assert.ok(["teramati", "diestimasi", "asumsi"].includes(a.status), `${b.id} status ${a.status}`);
        assert.ok(a.cara.length > 20 && a.teks.length > 3 && a.satuan.length > 0, `${b.id} cara/teks/satuan`);
        assert.equal(b.sebabKosong, null, `${b.id} berangka sehingga sebabKosong null`);
      } else assert.ok(b.sebabKosong && b.sebabKosong.length > 10, `${b.id} null harus punya sebabKosong`);
    }
  }
});

test("dampak pelabuhan: rentang ditulis kemungkinan a-b, tanpa angka mentah yang janggal", () => {
  const d = hitung(KERUK, "k");
  for (const b of d.baris) if (b.angka && b.angka.p90 > b.angka.p10) assert.match(b.angka.teks, /kemungkinan .+[–-].+/, `${b.id}: ${b.angka.teks}`);
  for (const b of d.baris) if (b.angka) assert.doesNotMatch(b.angka.teks, /NaN|Infinity|undefined|sekitar kurang|sekitar 0%/, `${b.id}: ${b.angka.teks}`);
});

test("dampak pelabuhan: deterministik (dua panggilan sama persis)", () => {
  assert.deepEqual(hitung(KERUK, "k"), hitung(KERUK, "k"));
  assert.deepEqual(hitung(SEMUA, "d"), hitung(SEMUA, "d"));
});

test("dampak pelabuhan: parameter bersama belum tersedia membuat baris ekonomi lanjutan null dengan sebab perlu data dari instansi", () => {
  const d = hitung(KERUK, "k", paramKosong);
  const nullIds = ["potensi_pdrb", "potensi_pdrb_persen", "potensi_tenaga_kerja", "potensi_pajak_daerah", "potensi_retribusi_daerah", "pdrb_tambahan", "pdrb_persen", "tenaga_kerja", "pajak_daerah", "retribusi_daerah", "pad_tambahan"];
  for (const id of nullIds) { const b = cari(d, id); assert.equal(b.angka, null, id); assert.match(b.sebabKosong ?? "", /perlu data dari/, id); }
  // baris yang tidak bergantung pada parameter bersama tetap dihitung
  for (const id of ["potensi_kek", "potensi_kapal", "kapasitas_pelabuhan", "muatan_beralih", "kapal_beralih", "hemat_logistik", "belanja_pelabuhan_lokal"]) assert.ok(cari(d, id).angka, id);
  assert.match(d.kesimpulan, /belum bisa dihitung/);
  assert.match(d.kesimpulan, /belum tersedia/);
});

test("dampak pelabuhan: parameter terisi menghasilkan semua baris berangka dan total pajak daerah tidak kurang dari tiap komponen", () => {
  const d = hitung(KERUK, "k", paramPenuh);
  for (const b of d.baris) assert.ok(b.angka, `${b.id} berangka`);
  assert.ok(angkaDi(d, "pad_tambahan").p50 >= angkaDi(d, "pajak_daerah").p50 - 1e-9);
  assert.ok(angkaDi(d, "pad_tambahan").p50 >= angkaDi(d, "retribusi_daerah").p50 - 1e-9);
  assert.ok(angkaDi(d, "potensi_pdrb").p50 > 0);
  assert.ok(angkaDi(d, "potensi_pdrb_persen").p50 < 1, "tambahan satu proyek pelabuhan kecil dibanding PDRB seluruh Kendal");
});

test("dampak pelabuhan: jumlah perusahaan beroperasi berrentang nol tidak disampel, rentang ke 144 menaikkan batas atas potensi", () => {
  const daftar = { nilai: 144, rendah: 144, tinggi: 144, satuan: "perusahaan", status: "teramati" as const, sumber: "uji" };
  const tetap: ParameterDaerahPelabuhan = { ...paramPenuh, JUMLAH_PERUSAHAAN_KEK_KENDAL: daftar, JUMLAH_PERUSAHAAN_KEK_BEROPERASI: { nilai: 69, rendah: 69, tinggi: 69, satuan: "perusahaan", status: "teramati", sumber: "uji" } };
  const naik: ParameterDaerahPelabuhan = { ...tetap, JUMLAH_PERUSAHAAN_KEK_BEROPERASI: { ...tetap.JUMLAH_PERUSAHAAN_KEK_BEROPERASI!, tinggi: 144 } };
  const a = hitung(KERUK, "k", tetap), b = hitung(KERUK, "k", naik);
  assert.match(a.kesimpulan, /sekitar 69 perusahaan KEK yang sudah beroperasi \(144 terdaftar\)/);
  assert.match(b.kesimpulan, /sekitar 69 perusahaan KEK yang sudah beroperasi \(144 terdaftar\)/);
  assert.ok(angkaDi(b, "potensi_kek").p90 > angkaDi(a, "potensi_kek").p90, "bila lebih banyak perusahaan mulai beroperasi, batas atas potensi naik");
  assert.ok(angkaDi(b, "potensi_kek").p50 >= angkaDi(a, "potensi_kek").p50 - 1e-9);
});

test("dampak pelabuhan: dasar 69 perusahaan beroperasi dari parameter bersama tertulis di kesimpulan dan catatan", () => {
  const d = hitung(KERUK, "k");
  assert.match(d.kesimpulan, /dihitung dari sekitar 69 perusahaan KEK yang sudah beroperasi \(144 terdaftar\)/i);
  assert.ok(d.catatan.some(c => /69 perusahaan yang sudah beroperasi/.test(c)));
  assert.equal(PARAMETER_PELABUHAN.perusahaanBeroperasi.dasar, 69);
});

test("dampak pelabuhan: tidak memakai kata terlarang (singkatan teknis, skenario, istilah simulasi) dan tidak menyebut PNBP sebagai pendapatan daerah", () => {
  const terlarang = [/Φ/, /\bp10\b/i, /\bp90\b/i, /\bENPV\b/i, /\bBCR\b/i, /skenario/i, /monte\s*carlo/i];
  for (const [s, id] of [[KERUK, "k"], [KERUK_LAPANGAN, "k"], [SEMUA, "k"], [LAPANGAN_SAJA, "l"]] as const) {
    for (const par of [undefined, paramKosong, paramPenuh]) {
      const d = hitung(s, id, par);
      for (const teks of semuaTeks(d)) for (const re of terlarang) assert.doesNotMatch(teks, re, `"${teks.slice(0, 80)}" memuat ${re}`);
      for (const b of d.baris) assert.doesNotMatch(b.label, /PNBP|PPh|PPN/, b.label);
    }
  }
});

test("dampak pelabuhan: catatan menyebut tarif jasa pelabuhan dan pajak pusat bukan pendapatan daerah, dan rasio pajak adalah rata-rata", () => {
  const d = hitung(KERUK, "k");
  const gabung = d.catatan.join(" ");
  assert.match(gabung, /bukan ke kas daerah|bukan kas daerah|tidak masuk ke kas daerah/);
  assert.match(gabung, /pusat/);
  assert.match(gabung, /rata-rata/);
  assert.match(gabung, /perlu data/);
});

test("dampak pelabuhan: waktu hitung kecil (median beberapa panggilan di bawah 40 ms)", () => {
  hitung(KERUK, "k");
  const waktu: number[] = [];
  for (let i = 0; i < 9; i++) { const a = performance.now(); hitung(SEMUA, "k"); waktu.push(performance.now() - a); }
  waktu.sort((a, b) => a - b);
  assert.ok(waktu[4] < 40, `median ${waktu[4].toFixed(1)} ms`);
});

test("dampak pelabuhan: kapasitas dan titik sempit sama dengan mesin umum (dengan dan tanpa proyek)", () => {
  for (const [s, id] of [[KERUK, "k"], [KERUK_LAPANGAN, "k"], [SEMUA, "k"], [LAPANGAN_SAJA, "l"]] as const) {
    const k = kapasitasDasarPelabuhan(s, id);
    assert.ok(k);
    const umum = s.proyek.map(p => keProyekUmum(p)).filter((x): x is ProyekUmum => !!x);
    const m = { tahunAwal: 2026, horizon: k.tahun - 2026 + 1, skenario: "dasar" as const };
    const dengan = simulasiSistem(T, umum, m, ambilSkenario("dasar")), tanpa = simulasiSistem(T, [], m, ambilSkenario("dasar"));
    const a = dengan[dengan.length - 1], b = tanpa[tanpa.length - 1];
    assert.equal(a.tahun, k.tahun);
    assert.equal(Math.round(a.kapasitasSistem), Math.round(k.dengan), `kapasitas dengan proyek (${id})`);
    assert.equal(Math.round(b.kapasitasSistem), Math.round(k.tanpa), `kapasitas tanpa proyek (${id})`);
    assert.equal(a.titikSempit, k.sempitDengan);
    assert.equal(b.titikSempit, k.sempitTanpa);
  }
});

test("dampak pelabuhan: pengerukan saja menggeser titik sempit ke lapangan penumpukan; menambah lapangan, dermaga, dan crane menaikkan kapasitas dan muatan", () => {
  const a = hitung(KERUK, "k"), b = hitung(KERUK_LAPANGAN, "k"), c = hitung(SEMUA, "k");
  const kk = kapasitasDasarPelabuhan(KERUK, "k")!;
  assert.equal(kk.sempitTanpa, "alur");
  assert.equal(kk.sempitDengan, "lapangan");
  assert.ok(angkaDi(b, "kapasitas_pelabuhan").p50 > angkaDi(a, "kapasitas_pelabuhan").p50, "kapasitas bertambah dengan lapangan");
  assert.ok(angkaDi(c, "kapasitas_pelabuhan").p50 > angkaDi(b, "kapasitas_pelabuhan").p50, "kapasitas bertambah dengan dermaga dan crane");
  assert.ok(angkaDi(a, "muatan_beralih").p50 > 0, "pengerukan menaikkan kapasitas alur sehingga ada muatan beralih");
  assert.ok(angkaDi(c, "muatan_beralih").p90 >= angkaDi(a, "muatan_beralih").p90 - 1e-9);
  assert.ok(angkaDi(a, "kapal_beralih").p50 > 0);
  assert.ok(angkaDi(a, "kapal_pangsa_semarang").p50 < 100 * angkaDi(a, "kapal_beralih").p90 / KUNJUNGAN_KAPAL_TANJUNG_EMAS_2025 + 1e-9);
});

test("dampak pelabuhan: lapangan saja tidak menambah muatan karena alur tetap titik sempit, dan kesimpulan jujur tentang itu", () => {
  const d = hitung(LAPANGAN_SAJA, "l");
  assert.equal(angkaDi(d, "muatan_beralih").p50, 0);
  assert.equal(angkaDi(d, "kapal_beralih").p90, 0);
  assert.equal(angkaDi(d, "pdrb_tambahan").p90, 0);
  assert.ok(angkaDi(d, "potensi_kek").p50 > 0, "potensi penuh tetap dihitung");
  assert.match(d.kesimpulan, /belum menambah muatan/);
  assert.match(d.kesimpulan, /alur dan kolam/i);
  assert.match(d.kesimpulan, /pengerukan alur/i);
});

test("dampak pelabuhan: kesimpulan selaras dengan mesin, tidak menulis kapasitas cukup bila titik sempit masih menahan dan biaya lewat Kendal di atas jalur Semarang", () => {
  const d = hitung(KERUK, "k");
  assert.doesNotMatch(d.kesimpulan, /kapasitas[^.]{0,60}\bcukup\b/i);
  assert.match(d.kesimpulan, /dua syarat terpenuhi sekaligus/);
  assert.match(d.kesimpulan, /lapangan penumpukan/i);
  assert.match(d.kesimpulan, /biaya lewat Kendal \(sekitar Rp\d[\d.]* ribu per ton\) turun ke bawah biaya lewat Semarang \(sekitar Rp\d[\d.]* ribu per ton\)/);
  assert.match(d.kesimpulan, /Bagian yang ditambah proyek ini saja/);
  assert.match(d.kesimpulan, /potensi penuh/);
  // angka biaya dan arus sama dengan penjelasan mesin pada kartu keputusan (sebabManfaatNol atas dengan/tanpa yang sama)
  const umum = KERUK.proyek.map(p => keProyekUmum(p)).filter((x): x is ProyekUmum => !!x);
  const m = { tahunAwal: 2026, horizon: 20, skenario: "dasar" as const };
  const dengan = simulasiSistem(T, umum, m, ambilSkenario("dasar")), tanpa = simulasiSistem(T, [], m, ambilSkenario("dasar"));
  const sebab = sebabManfaatNol(T, dengan, tanpa, ambilSkenario("dasar"));
  assert.equal(sebab.kode, "biaya_di_atas_alternatif");
  const dalamTeks = Number(/biaya lewat Kendal \(sekitar Rp(\d[\d.]*) ribu per ton\)/.exec(d.kesimpulan)?.[1].replace(/\./g, ""));
  assert.equal(dalamTeks, Math.round(sebab.biayaDengan), "biaya lewat Kendal di kesimpulan sama dengan mesin");
  const alt = Number(/biaya lewat Semarang \(sekitar Rp(\d[\d.]*) ribu per ton\)/.exec(d.kesimpulan)?.[1].replace(/\./g, ""));
  assert.equal(alt, Math.round(sebab.alternatif), "biaya lewat Semarang di kesimpulan sama dengan mesin");
  assert.ok(d.catatan.some(c => new RegExp(`tahun ${sebab.tahun}\\.`).test(c)), "catatan menyebut tahun acuan mesin");
  assert.ok(d.catatan.some(c => /mesin simulasi/.test(c) && /masih di atas/.test(c)), "catatan menjelaskan biaya masih di atas jalur Semarang");
});

test("dampak pelabuhan: besaran proyek lebih dalam mengubah kapal per tahun (kapal lebih besar, jumlah lebih sedikit)", () => {
  const dangkal = hitung(skn(P("pengerukan_alur", "k", 2027, 1)), "k");
  const dalam = hitung(skn(P("pengerukan_alur", "k", 2027, 5)), "k");
  const a = angkaDi(dangkal, "potensi_kapal").p50, b = angkaDi(dalam, "potensi_kapal").p50;
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0);
  assert.ok(b <= a + 1e-9, `alur lebih dalam, kapal lebih besar, jumlah kapal tidak lebih banyak (${a} -> ${b})`);
});

test("dampak pelabuhan: bagian yang ditambah proyek tidak pernah melebihi potensi penuh (semua aksi, besaran minimum, bawaan, maksimum, semua himpunan parameter)", () => {
  const pasangan = [
    ["potensi_kek", "muatan_beralih"], ["potensi_kapal", "kapal_beralih"], ["potensi_pdrb", "pdrb_tambahan"], ["potensi_pdrb_persen", "pdrb_persen"],
    ["potensi_tenaga_kerja", "tenaga_kerja"], ["potensi_pajak_daerah", "pajak_daerah"], ["potensi_retribusi_daerah", "retribusi_daerah"],
  ] as const;
  let diperiksa = 0;
  const uji = (nama: string, s: Scenario, id: string) => {
    for (const par of [undefined, paramPenuh, paramKosong]) {
      const d = hitung(s, id, par);
      for (const [pot, pro] of pasangan) {
        const a = cari(d, pot).angka, b = cari(d, pro).angka;
        assert.equal(a === null, b === null, `${nama} ${pot}/${pro}: keduanya berangka atau keduanya null`);
        if (a && b) for (const k of ["p10", "p50", "p90"] as const) { assert.ok(b[k] <= a[k] + 1e-9, `${nama}: ${pro}.${k}=${b[k]} melebihi ${pot}.${k}=${a[k]}`); diperiksa++; }
      }
    }
  };
  for (const aksi of T.aksi) {
    for (const [label, besaran] of [["minimum", aksi.besaranMin], ["bawaan", aksi.besaranBawaan], ["maksimum", aksi.besaranMaks]] as const) {
      uji(`${aksi.id}/${label}`, skn(P(aksi.id, "x", 2027, besaran)), "x");
    }
  }
  uji("pengerukan+lapangan", KERUK_LAPANGAN, "k");
  uji("semua aksi", SEMUA, "k");
  uji("lapangan saja", LAPANGAN_SAJA, "l");
  assert.ok(diperiksa > 300, `jumlah pemeriksaan ${diperiksa}`);
});

test("dampak pelabuhan: pengerukan besaran minimum (kapal kecil) tidak membuat kapal bagian proyek melebihi kapal potensi", () => {
  const aksi = T.aksi.find(a => a.id === "pengerukan_alur")!;
  const d = hitung(skn(P("pengerukan_alur", "k", 2027, aksi.besaranMin)), "k");
  const pot = angkaDi(d, "potensi_kapal"), pro = angkaDi(d, "kapal_beralih");
  assert.ok(pro.p50 <= pot.p50 + 1e-9, `kapal proyek ${pro.p50} <= kapal potensi ${pot.p50}`);
  assert.ok(angkaDi(d, "muatan_beralih").p50 <= angkaDi(d, "potensi_kek").p50 + 1e-9);
  // dasar yang sama: bila seluruh potensi tertampung, kapal proyek sama dengan kapal potensi pada ukuran kapal yang sama
  assert.ok(pro.p50 > 0 && pot.p50 > 0);
});
