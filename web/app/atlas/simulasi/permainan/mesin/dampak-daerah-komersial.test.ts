// Uji dampak bagi daerah untuk proyek KOMERSIAL (pasar rakyat dan mal / pusat perbelanjaan) dan templat baru "pusat_perbelanjaan".
// Parameter ekonomi daerah (parameter-ekonomi-daerah.ts) diisi agen lain dan dapat berubah: uji ini TIDAK bergantung pada isinya. Setiap uji memasang nilai uji sendiri atau mengosongkannya ("belum_tersedia")
// pada objek yang sama lalu memulihkannya (finally). Nilai uji BUKAN data Kendal; hanya menguji rumus, invarian, dan kejujuran label.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { Scenario } from "./jenis.ts";
import type { AngkaPerkiraan, DampakDaerah } from "./saran-dampak-tipe.ts";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks } from "./simulasi.ts";
import { skenarioKosong } from "./fixture.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { ringkasanProyek } from "./ringkasan-proyek.ts";
import { cariTemplat, daftarTemplat } from "./templat-proyek.ts";
import { validasiTemplat } from "./templat-validasi.ts";
import { dampakDaerahKomersial, rpAwam } from "./dampak-daerah-komersial.ts";
import * as EKO from "./parameter-ekonomi-daerah.ts";
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";

const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(dunia);
const KOTA = { lon: 110.2, lat: -6.925 };   // pusat kota Kendal (padat)
const BOJA = { lon: 110.0, lat: -7.1 };     // pinggiran selatan (jarang)

// ───────────────────────── pemasang parameter ─────────────────────────
const SEMUA: Array<[string, ParamDaerah]> = Object.entries(EKO).filter((e): e is [string, ParamDaerah] => typeof e[1] === "object" && e[1] !== null && "status" in e[1] && "nilai" in e[1]);
/** NILAI UJI (bukan data): pasangan [nilai, rendah, tinggi] menurut satuan di parameter-ekonomi-daerah.ts */
const NILAI_UJI: Record<string, [number, number, number]> = {
  BELANJA_PER_KAPITA_TAHUN: [16, 12, 20], PANGSA_BELANJA_RITEL: [50, 40, 60], PENGGANDA_OUTPUT_RITEL: [1.4, 1.2, 1.7], RASIO_NILAI_TAMBAH_OUTPUT: [60, 50, 70],
  PDRB_PER_PEKERJA: [60, 40, 90], RASIO_PAJAK_DAERAH_PDRB: [0.8, 0.5, 1.2], RASIO_RETRIBUSI_PDRB: [0.3, 0.2, 0.5], PDRB_KENDAL: [40_000, 40_000, 40_000], PAD_KENDAL: [1_500, 1_500, 1_500],
  RASIO_NILAI_TAMBAH_OUTPUT_RITEL: [60, 50, 70], PDRB_PER_PEKERJA_RITEL: [60, 40, 90], MARJIN_PERDAGANGAN_RITEL: [22, 15, 30],
};
/** pasang `isi` (nama → "kosong" atau [nilai, rendah, tinggi]); parameter lain dikosongkan; pulihkan setelah `f` */
function denganParam<T>(isi: Record<string, "kosong" | [number, number, number]>, f: () => T): T {
  const simpan = SEMUA.map(([nama, p]) => [nama, { ...p }] as const);
  try {
    for (const [nama, p] of SEMUA) {
      const x = isi[nama];
      if (x === undefined || x === "kosong") Object.assign(p, { nilai: 0, rendah: 0, tinggi: 0, status: "belum_tersedia", sumber: "belum diisi (uji)" });
      else Object.assign(p, { nilai: x[0], rendah: x[1], tinggi: x[2], status: "diestimasi", sumber: "nilai uji (bukan data)" });
    }
    return f();
  } finally { for (const [nama, s] of simpan) Object.assign(SEMUA.find(e => e[0] === nama)![1], s); }
}
const penuh = (kali: Partial<Record<string, number>> = {}): Record<string, [number, number, number]> =>
  Object.fromEntries(Object.entries(NILAI_UJI).map(([k, v]) => { const m = kali[k] ?? 1; return [k, [v[0] * m, v[1] * m, v[2] * m] as [number, number, number]]; }));

function kasus(templatId: string, aksiId: string, lok = KOTA, besaran?: number): { scn: Scenario; id: string } {
  const p = buatProyekLogistik({ templatId, aksiId, mulai: 2027, id: "u", lon: lok.lon, lat: lok.lat, besaran });
  return { scn: { ...skenarioKosong(2026, 12, 4000), proyek: [p] }, id: "u" };
}
const ambil = (d: DampakDaerah, id: string): AngkaPerkiraan | null => d.baris.find(b => b.id === id)?.angka ?? null;
const wajib = (d: DampakDaerah, id: string): AngkaPerkiraan => { const a = ambil(d, id); assert.ok(a, `baris ${id} berangka`); return a as AngkaPerkiraan; };

/** semua nilai teks dalam sebuah dampak (judul, periode, kesimpulan, catatan, sumber, label, teks, cara, sebabKosong) */
const semuaTeks = (d: DampakDaerah): string[] => [d.judul, d.periode, d.kesimpulan, ...d.catatan, ...d.sumber, ...d.baris.flatMap(b => [b.label, b.sebabKosong ?? "", b.angka?.teks ?? "", b.angka?.cara ?? "", b.angka?.satuan ?? ""])].filter(x => x !== "");
const TERLARANG: Array<[string, RegExp]> = [
  ["Φ/φ/Δ", /[ΦφΔ]/], ["p10", /(?<![A-Za-z0-9])p10(?![0-9])/i], ["p50", /(?<![A-Za-z0-9])p50(?![0-9])/i], ["p90", /(?<![A-Za-z0-9])p90(?![0-9])/i], ["ENPV", /ENPV/i], ["BCR", /(?<![A-Za-z])BCR(?![A-Za-z])/],
  ["B/C", /(?<![A-Za-z])B\/C(?![A-Za-z])/], ["rasio manfaat-biaya", /rasio\s+manfaat[\s-]+biaya/i], ["rentang wajar", /rentang\s+wajar/i], ["skenario", /skenario/i], ["keluarga layanan", /keluarga\s+layanan/i],
  ["horizon", /horizon/i], ["umur ekonomis", /umur\s+ekonomis/i], ["Monte Carlo", /monte[\s-]*carlo/i], ["lensa", /lensa/i],
  ["NaN/Infinity/undefined/null", /(?<![A-Za-z])(NaN|undefined|null)(?![A-Za-z])|Infinity/], ["sisa templat", /\$\{|\{\{/],
];
function hitungKalimat(teks: string): number {
  const lindung = teks.trim().replace(/(\d)\.(?=\d)/g, "$1§");
  return lindung.split(/(?<=[.!?])\s+/).filter(s => /[\p{L}\p{N}]/u.test(s)).length;
}

// ═════════════════════════ templat baru ═════════════════════════
test("templat pusat_perbelanjaan: ada di katalog, lolos validasi, berlabel jujur (asumsi berrentang lebar), ikon dan aksi sesuai", () => {
  const t = cariTemplat("pusat_perbelanjaan");
  assert.ok(t, "ada di katalog");
  assert.ok(daftarTemplat().includes(t!));
  assert.deepEqual(validasiTemplat(t!), { ok: true, galat: [] });
  assert.equal(t!.arketipe, "layanan_area"); assert.equal(t!.ikon, "shopping-bag"); assert.equal(t!.kategori, "Perdagangan");
  assert.equal(t!.keluargaAkses, undefined, "mesin akses tidak memodelkan mal");
  assert.deepEqual(t!.aksi.map(a => a.id), ["bangun_mal_baru", "perluas_mal", "tambah_parkir_mal", "perbaiki_akses_mal"]);
  assert.deepEqual(t!.tahap.map(h => h.id), ["luas_sewa", "parkir", "akses"]);
  assert.equal(t!.status, "asumsi");
  const nilai = [
    ...t!.tahap.map(h => h.kapasitasAwal), ...t!.aksi.map(a => a.biayaPerSatuan), t!.permintaan.awal, t!.permintaan.pertumbuhanPerTahun, t!.permintaan.layananPerOrang!,
    ...Object.values(t!.biaya), t!.opexRasio, t!.umurEkonomisTahun, ...t!.dampakTurunan.map(k => k.koefisien).filter(k => k.status === "asumsi"),
  ];
  for (const v of nilai) {
    assert.equal(v.status, "asumsi");
    assert.ok(v.rentang.tinggi >= 1.25 * v.rentang.rendah, `rentang lebar: ${v.rentang.rendah}–${v.rentang.tinggi} (${v.alasan?.slice(0, 50)})`);
    assert.ok(v.alasan && v.alasan.length > 20, "alasan tertulis");
  }
  for (const a of t!.aksi) for (const e of a.efek) assert.ok(e.status === "asumsi" || e.sumber === "identitas satuan", `${a.id}: efek bersumber atau asumsi`);
});

test("ringkasanProyek berjalan untuk SEMUA aksi mal dan pasar rakyat pada dunia nyata Kendal (vonis sah, tanpa galat)", () => {
  for (const tid of ["pusat_perbelanjaan", "pasar_rakyat"]) for (const a of cariTemplat(tid)!.aksi) {
    const { scn, id } = kasus(tid, a.id);
    const r = ringkasanProyek(ctx, scn, id, { sampel: 30, sampelTemplat: 30 });
    assert.ok(r, `${tid}/${a.id}: ringkasan ada`);
    assert.ok(["layak", "layak_bersyarat", "belum_layak", "data_kurang"].includes(r!.ringkasanKeputusan.rekomendasi), `${tid}/${a.id}`);
    assert.ok(r!.ringkasanKeputusan.alasan.length >= 3);
  }
});

// ═════════════════════════ dampak bagi daerah ═════════════════════════
test("mal dan pasar: baris lengkap, p10 ≤ p50 ≤ p90, status dan cara terisi, tanpa istilah terlarang, kesimpulan 2–3 kalimat, catatan 3–5 butir", () => {
  denganParam(penuh(), () => {
    for (const [tid, aid] of [["pusat_perbelanjaan", "bangun_mal_baru"], ["pusat_perbelanjaan", "perluas_mal"], ["pasar_rakyat", "tambah_lapak"]] as const) {
      const { scn, id } = kasus(tid, aid);
      const d = dampakDaerahKomersial(ctx, scn, id);
      assert.ok(d, `${tid}/${aid}`);
      assert.equal(d!.jenis, "komersial");
      const ids = d!.baris.map(b => b.id);
      for (const k of ["penduduk_jangkauan", "belanja_ritel_jangkauan", "tambahan_terpakai", "perputaran_proyek", "perputaran_berpindah", "perputaran_tambahan", "perputaran_sekitar", "nilai_tambah", "tenaga_kerja", "pajak_daerah", "retribusi_daerah"]) assert.ok(ids.includes(k), `${tid}/${aid}: baris ${k}`);
      assert.equal(new Set(ids).size, ids.length, "id baris unik");
      for (const b of d!.baris) {
        assert.ok(["permintaan", "ekonomi", "fiskal", "sosial"].includes(b.kelompok));
        assert.ok(b.angka, `${b.id} berangka bila semua parameter tersedia`);
        const a = b.angka!;
        assert.ok(a.p10 <= a.p50 && a.p50 <= a.p90, `${b.id}: ${a.p10} ≤ ${a.p50} ≤ ${a.p90}`);
        assert.ok(a.p10 >= 0 && Number.isFinite(a.p90), `${b.id}: tak negatif dan terhingga`);
        assert.ok(["diestimasi", "asumsi", "teramati"].includes(a.status), `${b.id}: status ${a.status}`);
        assert.ok(a.cara.length > 20 && a.satuan.length > 0 && a.teks.length > 5, `${b.id}: cara, satuan, teks`);
        if (a.p90 > a.p10) assert.match(a.teks, /[–-]|sampai/, `${b.id}: teks memuat rentang`);
        assert.equal(b.sebabKosong, null);
      }
      // hanya penduduk (data BPS terolah) yang boleh berstatus diestimasi; semua yang melibatkan asumsi lokal berstatus asumsi
      assert.equal(wajib(d!, "perputaran_proyek").status, "asumsi");
      assert.equal(wajib(d!, "penduduk_jangkauan").status, "diestimasi");
      for (const teks of semuaTeks(d!)) for (const [nama, re] of TERLARANG) assert.ok(!re.test(teks), `istilah terlarang "${nama}" dalam «${teks.slice(0, 100)}»`);
      for (const b of d!.baris) if (b.angka) assert.ok(!/(?<![\d.])\d+\.\d{1,2}(?!\d)/.test(b.angka.teks), `format desimal Indonesia: ${b.angka.teks}`);
      const n = hitungKalimat(d!.kesimpulan);
      assert.ok(n >= 2 && n <= 3, `kesimpulan ${n} kalimat: ${d!.kesimpulan}`);
      assert.ok(d!.catatan.length >= 3 && d!.catatan.length <= 5, `catatan ${d!.catatan.length} butir`);
      assert.ok(d!.catatan.some(c => /potensi kasar/.test(c) && /bukan prakiraan penjualan/.test(c)), "catatan menyebut potensi kasar, bukan prakiraan penjualan");
      assert.ok(d!.catatan.some(c => /berpindah/.test(c)), "catatan menyebut bagian yang hanya berpindah");
      assert.ok(d!.sumber.length >= 3 && d!.periode.includes("beroperasi penuh"));
      assert.match(d!.kesimpulan, /Rp\d/, "kesimpulan memuat rupiah dari baris");
    }
  });
});

test("tak menghitung ganda: yang hanya berpindah dipisahkan, PDRB < perputaran tambahan, pajak dan retribusi < PDRB, tenaga kerja dari nilai tambah", () => {
  denganParam(penuh(), () => {
    for (const [tid, aid] of [["pusat_perbelanjaan", "bangun_mal_baru"], ["pasar_rakyat", "tambah_lapak"]] as const) {
      const { scn, id } = kasus(tid, aid), d = dampakDaerahKomersial(ctx, scn, id)!;
      const omzet = wajib(d, "perputaran_proyek"), bersih = wajib(d, "perputaran_tambahan"), pindah = wajib(d, "perputaran_berpindah"), sekitar = wajib(d, "perputaran_sekitar");
      const va = wajib(d, "nilai_tambah"), pad = wajib(d, "penerimaan_daerah"), kerja = wajib(d, "tenaga_kerja");
      assert.ok(omzet.p50 > 0, `${tid}: ada perputaran`);
      assert.ok(bersih.p50 < omzet.p50 && pindah.p50 < omzet.p50, "bagian tambahan dan bagian berpindah masing-masing lebih kecil dari seluruh perputaran");
      assert.ok(Math.abs(bersih.p50 + pindah.p50 - omzet.p50) <= 0.25 * omzet.p50, "tambahan + berpindah ≈ seluruh perputaran (selisih hanya karena persentil bukan penjumlahan)");
      assert.ok(sekitar.p50 < bersih.p50, "limpahan ke sekitar lebih kecil dari tambahan di proyek");
      assert.ok(va.p50 < bersih.p50 + sekitar.p50, "PDRB (margin) lebih kecil dari omzet tambahan: omzet bukan nilai tambah");
      assert.ok(pad.p50 < va.p50, "pajak + retribusi lebih kecil dari PDRB");
      assert.ok(wajib(d, "pajak_daerah").p50 + wajib(d, "retribusi_daerah").p50 >= pad.p10 * 0.5, "total penerimaan konsisten dengan komponennya");
      assert.ok(kerja.p50 > 0 && kerja.satuan === "orang");
    }
  });
});

test("deterministik, ≤ 40 ms (terbaik dari 5 panggilan setelah pemanasan), tidak memutasi skenario, dan memakai parameter bersama (belanja per orang dua kali ⇒ perputaran dua kali)", () => {
  denganParam(penuh(), () => {
    const { scn, id } = kasus("pusat_perbelanjaan", "bangun_mal_baru"), snap = JSON.stringify(scn);
    const a = dampakDaerahKomersial(ctx, scn, id), b = dampakDaerahKomersial(ctx, scn, id);
    assert.equal(JSON.stringify(a), JSON.stringify(b), "deterministik");
    assert.equal(JSON.stringify(scn), snap, "skenario tak berubah");
    const waktu: number[] = [];
    for (let i = 0; i < 5; i++) { const t0 = performance.now(); dampakDaerahKomersial(ctx, scn, id); waktu.push(performance.now() - t0); }
    assert.ok(Math.min(...waktu) <= 40, `terlalu lambat: ${waktu.map(x => x.toFixed(1)).join("/")} ms`);
    const dua = denganParam(penuh({ BELANJA_PER_KAPITA_TAHUN: 2 }), () => dampakDaerahKomersial(ctx, scn, id))!;
    for (const k of ["belanja_ritel_jangkauan", "perputaran_proyek", "nilai_tambah", "penerimaan_daerah"]) {
      const x = wajib(a!, k), y = wajib(dua, k);
      assert.ok(Math.abs(y.p50 / x.p50 - 2) < 1e-6, `${k}: ${y.p50} / ${x.p50}`);
      assert.ok(Math.abs(y.p90 / x.p90 - 2) < 1e-6 && Math.abs(y.p10 / x.p10 - 2) < 1e-6, `${k}: seluruh rentang ikut berskala`);
    }
    assert.equal(wajib(dua, "penduduk_jangkauan").p50, wajib(a!, "penduduk_jangkauan").p50, "penduduk tidak bergantung pada belanja");
    // margin bersama dua kali => nilai tambah (dan hanya yang turunan darinya) dua kali; perputaran tidak berubah
    const mg = denganParam(penuh({ MARJIN_PERDAGANGAN_RITEL: 2 }), () => dampakDaerahKomersial(ctx, scn, id))!;
    assert.ok(Math.abs(wajib(mg, "nilai_tambah").p50 / wajib(a!, "nilai_tambah").p50 - 2) < 1e-6, "margin bersama ikut menentukan nilai tambah");
    assert.equal(wajib(mg, "perputaran_proyek").p50, wajib(a!, "perputaran_proyek").p50);
    // pajak dua kali bila rasio pajak dua kali
    const pj = denganParam(penuh({ RASIO_PAJAK_DAERAH_PDRB: 2 }), () => dampakDaerahKomersial(ctx, scn, id))!;
    assert.ok(Math.abs(wajib(pj, "pajak_daerah").p50 / wajib(a!, "pajak_daerah").p50 - 2) < 1e-6);
    assert.ok(Math.abs(wajib(pj, "retribusi_daerah").p50 / wajib(a!, "retribusi_daerah").p50 - 1) < 1e-6, "retribusi tak ikut berubah");
  });
});

test("parameter 'belum_tersedia': baris terkait berangka null dengan sebabKosong 'perlu data dari <instansi>'; baris yang tak butuh data itu tetap berangka; tak ada angka karangan", () => {
  // semua parameter daerah kosong
  denganParam({}, () => {
    for (const [tid, aid] of [["pusat_perbelanjaan", "bangun_mal_baru"], ["pasar_rakyat", "tambah_lapak"]] as const) {
      const { scn, id } = kasus(tid, aid), d = dampakDaerahKomersial(ctx, scn, id)!;
      assert.ok(d);
      for (const k of ["belanja_ritel_jangkauan", "perputaran_proyek", "perputaran_berpindah", "perputaran_tambahan", "perputaran_sekitar", "nilai_tambah", "tenaga_kerja", "pajak_daerah", "retribusi_daerah", "penerimaan_daerah"]) {
        const b = d.baris.find(x => x.id === k)!;
        assert.ok(b, k); assert.equal(b.angka, null, `${k}: null`);
        assert.match(b.sebabKosong ?? "", /perlu data dari/, `${k}: ${b.sebabKosong}`);
      }
      assert.ok(ambil(d, "penduduk_jangkauan") && ambil(d, "tambahan_terpakai") && ambil(d, "pangsa_proyek"), "baris dari data penduduk dan mesin kapasitas tetap berangka");
      assert.ok(d.baris.some(b => /BPS/.test(b.sebabKosong ?? "")) && d.baris.some(b => /Badan Pendapatan Daerah/.test(b.sebabKosong ?? "")), "sebab menyebut instansi");
      assert.ok(d.catatan.some(c => /belum tersedia/.test(c) && /perlu data dari/.test(c)), "catatan menyebut data yang belum tersedia");
      for (const teks of semuaTeks(d)) for (const [nama, re] of TERLARANG) assert.ok(!re.test(teks), `istilah terlarang "${nama}" dalam «${teks.slice(0, 100)}»`);
      assert.ok(hitungKalimat(d.kesimpulan) >= 2 && hitungKalimat(d.kesimpulan) <= 3, d.kesimpulan);
    }
  });
  // sebagian: hanya pengeluaran dan bagian belanja ritel tersedia ⇒ perputaran berangka, nilai tambah dan pajak tidak
  denganParam({ BELANJA_PER_KAPITA_TAHUN: NILAI_UJI.BELANJA_PER_KAPITA_TAHUN, PANGSA_BELANJA_RITEL: NILAI_UJI.PANGSA_BELANJA_RITEL }, () => {
    const { scn, id } = kasus("pusat_perbelanjaan", "bangun_mal_baru"), d = dampakDaerahKomersial(ctx, scn, id)!;
    for (const k of ["belanja_ritel_jangkauan", "perputaran_proyek", "perputaran_tambahan", "perputaran_sekitar"]) assert.ok(ambil(d, k), `${k} berangka`);
    for (const k of ["nilai_tambah", "tenaga_kerja", "pajak_daerah", "retribusi_daerah"]) assert.equal(ambil(d, k), null, `${k} null`);
    assert.match(d.baris.find(b => b.id === "nilai_tambah")!.sebabKosong!, /input-output/);
    assert.match(d.kesimpulan, /belum dapat dihitung/);
  });
});

test("proyek yang tidak menambah kapasitas efektif dijelaskan jujur: perputaran dan dampak turunannya null, alasan menyebut yang membatasi", () => {
  denganParam(penuh(), () => {
    for (const [tid, aid, pembatas] of [["pusat_perbelanjaan", "tambah_parkir_mal", /luas sewa/], ["pusat_perbelanjaan", "perbaiki_akses_mal", /luas sewa/], ["pasar_rakyat", "perluas_parkir_pasar", /lapak/]] as const) {
      const { scn, id } = kasus(tid, aid), d = dampakDaerahKomersial(ctx, scn, id)!;
      assert.ok(d, `${tid}/${aid}`);
      const t = ambil(d, "tambahan_terpakai")!;
      assert.equal(t.p50, 0); assert.match(t.teks, /belum ada tambahan/);
      for (const k of ["pangsa_proyek", "perputaran_proyek", "nilai_tambah", "tenaga_kerja", "pajak_daerah"]) assert.equal(ambil(d, k), null, `${tid}/${aid}: ${k} null`);
      assert.match(d.baris.find(b => b.id === "pangsa_proyek")!.sebabKosong!, pembatas);
      assert.match(d.kesimpulan, /belum menambah kegiatan ekonomi/);
      assert.match(d.kesimpulan, /naikkan lebih dulu/, "kesimpulan memberi saran: naikkan dulu bagian yang membatasi");
      assert.ok(ambil(d, "penduduk_jangkauan"), "penduduk tetap ditampilkan");
      assert.ok(hitungKalimat(d.kesimpulan) >= 2 && hitungKalimat(d.kesimpulan) <= 3, d.kesimpulan);
    }
    // kebutuhan warga di jangkauan sudah tertampung kapasitas yang ada (pinggiran jarang): jujur, bukan angka kecil yang dikarang
    const { scn, id } = kasus("pusat_perbelanjaan", "bangun_mal_baru", BOJA), d = dampakDaerahKomersial(ctx, scn, id)!;
    assert.equal(ambil(d, "perputaran_proyek"), null);
    assert.match(d.baris.find(b => b.id === "pangsa_proyek")!.sebabKosong!, /sudah cukup menampung/);
    assert.match(d.kesimpulan, /penduduk jangkauan yang lebih padat/, "kesimpulan memberi saran lokasi");
  });
});

test("mengikuti lokasi dan ukuran: pusat kota punya penduduk jangkauan lebih besar daripada pinggiran; ukuran lebih besar menambah luas terisi (sampai kebutuhan terpenuhi)", () => {
  denganParam(penuh(), () => {
    const kota = dampakDaerahKomersial(ctx, ...Object.values(kasus("pusat_perbelanjaan", "bangun_mal_baru", KOTA)) as [Scenario, string])!;
    const boja = dampakDaerahKomersial(ctx, ...Object.values(kasus("pusat_perbelanjaan", "bangun_mal_baru", BOJA)) as [Scenario, string])!;
    assert.ok(wajib(kota, "penduduk_jangkauan").p50 > 2 * wajib(boja, "penduduk_jangkauan").p50, "penduduk di jangkauan");
    const kecil = dampakDaerahKomersial(ctx, ...Object.values(kasus("pusat_perbelanjaan", "bangun_mal_baru", KOTA, 2_000)) as [Scenario, string])!;
    assert.ok(wajib(kecil, "tambahan_terpakai").p50 < wajib(kota, "tambahan_terpakai").p50, "mal 2.000 m² menambah lebih sedikit daripada 9.000 m²");
    assert.ok(wajib(kecil, "perputaran_proyek").p50 < wajib(kota, "perputaran_proyek").p50, "perputaran ikut naik dengan luas");
    const luar = dampakDaerahKomersial(ctx, ...Object.values(kasus("pusat_perbelanjaan", "bangun_mal_baru", { lon: 105, lat: -2 })) as [Scenario, string])!;
    assert.equal(ambil(luar, "penduduk_jangkauan"), null); assert.equal(ambil(luar, "perputaran_proyek"), null);
    assert.match(luar.baris.find(b => b.id === "penduduk_jangkauan")!.sebabKosong!, /di luar wilayah data/);
  });
});

test("penyalur dampakDaerah memanggil modul komersial untuk pasar_rakyat dan pusat_perbelanjaan; selain itu null (proyek tak dikenal, templat lain)", async () => {
  // impor dinamis: berkas penyalur memuat modul agen lain (pelabuhan, dst.); kegagalan muat di sana tidak boleh menggugurkan uji lain di berkas ini
  const { dampakDaerah } = await import("./dampak-daerah.ts");
  denganParam(penuh(), () => {
    for (const [tid, aid] of [["pusat_perbelanjaan", "bangun_mal_baru"], ["pasar_rakyat", "tambah_lapak"]] as const) {
      const { scn, id } = kasus(tid, aid), d = dampakDaerah(ctx, scn, id);
      assert.ok(d); assert.equal(d!.jenis, "komersial");
      assert.equal(JSON.stringify(d), JSON.stringify(dampakDaerahKomersial(ctx, scn, id)));
    }
    const { scn } = kasus("pusat_perbelanjaan", "bangun_mal_baru");
    assert.equal(dampakDaerahKomersial(ctx, scn, "tak-ada"), null);
    const rs = kasus("rumah_sakit", "tambah_tempat_tidur");
    assert.equal(dampakDaerahKomersial(ctx, rs.scn, rs.id), null, "templat bukan komersial");
  });
});

test("dua proyek mal berdekatan: dampak satu proyek adalah tambahan marginal (dengan − tanpa proyek itu), bukan seluruh kelompok", () => {
  denganParam(penuh(), () => {
    const a = buatProyekLogistik({ templatId: "pusat_perbelanjaan", aksiId: "bangun_mal_baru", mulai: 2027, id: "a", lon: KOTA.lon, lat: KOTA.lat, besaran: 9_000 });
    const b = buatProyekLogistik({ templatId: "pusat_perbelanjaan", aksiId: "perluas_mal", mulai: 2027, id: "b", lon: KOTA.lon + 0.01, lat: KOTA.lat, besaran: 3_000 });
    const sendiri = dampakDaerahKomersial(ctx, { ...skenarioKosong(2026, 12, 4000), proyek: [a] }, "a")!;
    const berdua = dampakDaerahKomersial(ctx, { ...skenarioKosong(2026, 12, 4000), proyek: [a, b] }, "a")!;
    assert.ok(wajib(berdua, "tambahan_terpakai").p50 <= wajib(sendiri, "tambahan_terpakai").p50 + 1e-9, "dengan proyek kedua, tambahan marginal proyek pertama tidak lebih besar");
    const marginalB = dampakDaerahKomersial(ctx, { ...skenarioKosong(2026, 12, 4000), proyek: [a, b] }, "b")!;
    assert.ok(wajib(marginalB, "tambahan_terpakai").p50 + wajib(berdua, "tambahan_terpakai").p50 <= wajib(sendiri, "tambahan_terpakai").p50 + wajib(marginalB, "tambahan_terpakai").p50 + 1e-6);
  });
});

test("rpAwam: dua angka bermakna, koma desimal Indonesia, satuan juta, miliar, triliun", () => {
  assert.equal(rpAwam(144), "Rp140 miliar"); assert.equal(rpAwam(3.44), "Rp3,4 miliar"); assert.equal(rpAwam(0.64), "Rp640 juta"); assert.equal(rpAwam(1234), "Rp1,2 triliun");
  assert.equal(rpAwam(0), "Rp0"); assert.equal(rpAwam(0.0004), "Rp400 ribu"); assert.equal(rpAwam(0.000004), "kurang dari Rp10 ribu"); assert.equal(rpAwam(15_000), "Rp15 triliun");
  assert.equal(rpAwam(0.0012), "Rp1,2 juta"); assert.equal(rpAwam(0.00096), "Rp960 ribu");
});
