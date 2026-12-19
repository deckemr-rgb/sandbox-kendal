// Uji dampak bagi daerah untuk templat UMUM (kawasan_industri, bandara, rumah_sakit, terminal_bus, jalan_jembatan, air_bersih: semua yang terdaftar pada TEMPLAT_DAMPAK_UMUM).
// Parameter ekonomi daerah (parameter-ekonomi-daerah.ts) diisi agen lain dan dapat berubah: uji ini TIDAK bergantung pada isinya. Uji yang memerlukan nilai memasang nilai uji sendiri
// (bukan data Kendal) atau mengosongkannya ("belum_tersedia") pada objek yang sama lalu memulihkannya (finally).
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
import { cariTemplat } from "./templat-proyek.ts";
import { dampakDaerah } from "./dampak-daerah.ts";
import { dampakDaerahUmum, TEMPLAT_DAMPAK_UMUM } from "./dampak-daerah-umum.ts";
import * as EKO from "./parameter-ekonomi-daerah.ts";
import type { ParamDaerah } from "./parameter-ekonomi-daerah.ts";

const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(dunia);
const KOTA = { lon: 110.2, lat: -6.925 };   // pusat kota Kendal (padat)
const JAUH = { lon: 112.5, lat: -6.0 };     // jauh di luar wilayah data

const SEMUA: Array<[string, ParamDaerah]> = Object.entries(EKO).filter((e): e is [string, ParamDaerah] => typeof e[1] === "object" && e[1] !== null && "status" in e[1] && "nilai" in e[1]);
/** NILAI UJI (bukan data): [nilai, rendah, tinggi] menurut satuan di parameter-ekonomi-daerah.ts */
const NILAI_UJI: Record<string, [number, number, number]> = {
  PDRB_PER_PEKERJA: [100, 80, 130], RASIO_PAJAK_DAERAH_PDRB: [0.6, 0.4, 0.8], RASIO_RETRIBUSI_PDRB: [0.05, 0.04, 0.06], PENGGANDA_OUTPUT_RITEL: [1.4, 1.1, 1.7],
  RASIO_NILAI_TAMBAH_OUTPUT_RITEL: [60, 40, 63], RASIO_NILAI_TAMBAH_OUTPUT: [50, 30, 63], JUMLAH_PERUSAHAAN_KEK_KENDAL: [144, 69, 144], PDRB_KENDAL: [64_000, 64_000, 64_000], PAD_KENDAL: [700, 700, 700],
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
const URUT_KELOMPOK = ["permintaan", "ekonomi", "fiskal", "sosial"];
/** semua invarian bentuk yang berlaku untuk SETIAP keluaran, berangka penuh maupun sebagian kosong */
function periksaBentuk(d: DampakDaerah, nama: string): void {
  assert.equal(d.jenis, "umum", nama);
  assert.equal(d.judul, "Dampak bagi Kendal bila proyek ini terwujud");
  assert.ok(d.periode.includes("beroperasi penuh"), `${nama}: periode`);
  const ids = d.baris.map(b => b.id);
  assert.equal(new Set(ids).size, ids.length, `${nama}: id baris unik`);
  let terakhir = 0;
  for (const b of d.baris) {
    assert.ok(URUT_KELOMPOK.includes(b.kelompok), `${nama}/${b.id}: kelompok`);
    const k = URUT_KELOMPOK.indexOf(b.kelompok);
    assert.ok(k >= terakhir, `${nama}/${b.id}: urut permintaan → ekonomi → fiskal → sosial`); terakhir = k;
    assert.ok(b.label.length > 5, `${nama}/${b.id}: label`);
    if (b.angka) {
      const a = b.angka;
      assert.equal(b.sebabKosong, null, `${nama}/${b.id}: berangka tanpa sebab kosong`);
      assert.ok([a.p10, a.p50, a.p90].every(Number.isFinite), `${nama}/${b.id}: terhingga`);
      assert.ok(a.p10 <= a.p50 + 1e-9 && a.p50 <= a.p90 + 1e-9, `${nama}/${b.id}: ${a.p10} ≤ ${a.p50} ≤ ${a.p90}`);
      assert.ok(a.p10 >= 0, `${nama}/${b.id}: tak negatif`);
      assert.ok(["diestimasi", "asumsi", "teramati"].includes(a.status), `${nama}/${b.id}: status ${a.status}`);
      assert.ok(a.cara.length > 20 && a.satuan.length > 0 && a.teks.length > 5, `${nama}/${b.id}: cara, satuan, teks terisi`);
      if (a.p90 > a.p10 && !a.teks.startsWith("kurang dari")) assert.match(a.teks, /[–-]|sampai/, `${nama}/${b.id}: teks memuat rentang`);
    } else assert.ok(b.sebabKosong && b.sebabKosong.length > 15, `${nama}/${b.id}: baris tanpa angka punya sebabKosong`);
  }
  for (const teks of semuaTeks(d)) for (const [istilah, re] of TERLARANG) assert.ok(!re.test(teks), `${nama}: istilah terlarang "${istilah}" dalam «${teks.slice(0, 100)}»`);
  for (const b of d.baris) if (b.angka) assert.ok(!/(?<![\d.])\d+\.\d{1,2}(?!\d)/.test(b.angka.teks), `${nama}/${b.id}: format desimal Indonesia: ${b.angka.teks}`);
  const n = hitungKalimat(d.kesimpulan);
  assert.ok(n >= 2 && n <= 3, `${nama}: kesimpulan ${n} kalimat: ${d.kesimpulan}`);
  const kata = d.kesimpulan.trim().split(/\s+/).length;
  assert.ok(kata <= 60, `${nama}: kesimpulan ${kata} kata (maksimum 60): ${d.kesimpulan}`);
  assert.ok(d.catatan.length >= 3 && d.catatan.length <= 5, `${nama}: catatan ${d.catatan.length} butir`);
  assert.ok(d.sumber.length >= 2, `${nama}: sumber`);
}
/** apakah aksi ini menghasilkan manfaat operasi: ruas jaringan dinilai dari penghematan waktu dan biaya, templat lain dari tambahan layanan yang terpakai */
const adaManfaat = (tid: string, d: DampakDaerah): boolean => (tid === "jalan_jembatan" ? ambil(d, "hemat_perjalanan") !== null : wajib(d, "tambahan_terpakai").p50 > 0);
const dapat = (tid: string, aid: string, lok = KOTA): DampakDaerah => { const { scn, id } = kasus(tid, aid, lok); const d = dampakDaerahUmum(ctx, scn, id); assert.ok(d, `${tid}/${aid}: dampak ada`); return d!; };

test("daftar templat yang didukung: enam templat umum ada; templat lain null; templat bukan milik berkas ini null", () => {
  for (const wajibAda of ["kawasan_industri", "bandara", "rumah_sakit", "terminal_bus", "jalan_jembatan", "air_bersih"]) assert.ok(TEMPLAT_DAMPAK_UMUM.includes(wajibAda), wajibAda);
  for (const tid of ["pelabuhan", "pasar_rakyat", "pusat_perbelanjaan"]) {
    const t = cariTemplat(tid)!; const { scn, id } = kasus(tid, t.aksi[0].id);
    assert.equal(dampakDaerahUmum(ctx, scn, id), null, `${tid} bukan milik berkas ini`);
  }
  const { scn } = kasus("bandara", "perluas_terminal_bandara");
  assert.equal(dampakDaerahUmum(ctx, scn, "tak_ada"), null);
  for (const tid of TEMPLAT_DAMPAK_UMUM) assert.ok(cariTemplat(tid), `${tid} ada di katalog`);
});

test("SEMUA aksi tiap templat yang didukung menghasilkan DampakDaerah non-null pada dunia nyata Kendal, bentuk sah (parameter asli)", () => {
  for (const tid of TEMPLAT_DAMPAK_UMUM) for (const a of cariTemplat(tid)!.aksi) {
    const d = dapat(tid, a.id);
    periksaBentuk(d, `${tid}/${a.id}`);
    assert.ok(ambil(d, "konstruksi_belanja_lokal") && ambil(d, "konstruksi_kerja"), `${tid}/${a.id}: baris pembangunan selalu berangka`);
    assert.ok(d.baris.some(b => b.id === "tambahan_terpakai" && b.angka), `${tid}/${a.id}: tambahan layanan selalu berangka`);
    // pemasangan penyalur: dampakDaerah (penyalur) boleh null selama koordinator belum memasangnya, tetapi bila ada harus jenis "umum" atau null
    const { scn, id } = kasus(tid, a.id); const lewat = dampakDaerah(ctx, scn, id);
    assert.ok(lewat === null || lewat.jenis === "umum", `${tid}/${a.id}: penyalur`);
  }
});

test("setiap templat punya aksi yang MENAMBAH layanan (rantai penuh berangka, status asumsi, nilai tambah dan pajak lebih kecil dari yang diharapkan) dan nilai penuh tersusun urut", () => {
  denganParam(penuh(), () => {
    for (const tid of TEMPLAT_DAMPAK_UMUM) {
      const positif = cariTemplat(tid)!.aksi.map(a => ({ a, d: dapat(tid, a.id) })).filter(x => adaManfaat(tid, x.d));
      assert.ok(positif.length >= 1, `${tid}: ada aksi yang memberi manfaat`);
      for (const { a, d } of positif) {
        periksaBentuk(d, `${tid}/${a.id}`);
        // jalan tidak langsung menciptakan pekerjaan tetap: barisnya sengaja kosong dengan alasan
        const baris = d.baris.filter(b => ["nilai_tambah", "tenaga_kerja", "pajak_daerah", "retribusi_daerah", "penerimaan_daerah"].includes(b.id) && !(tid === "jalan_jembatan" && b.id === "tenaga_kerja"));
        assert.ok(baris.length >= (tid === "jalan_jembatan" ? 4 : 5) - (tid === "jalan_jembatan" ? 0 : 1), `${tid}/${a.id}: baris ekonomi, sosial, fiskal ada`);
        for (const b of baris) assert.ok(b.angka, `${tid}/${a.id}: ${b.id} berangka bila parameter tersedia`);
        const va = wajib(d, "nilai_tambah"), pajak = wajib(d, "pajak_daerah"), retribusi = wajib(d, "retribusi_daerah"), pad = wajib(d, "penerimaan_daerah");
        assert.ok(pajak.p50 < va.p50 && retribusi.p50 < va.p50, `${tid}/${a.id}: pajak dan retribusi lebih kecil dari nilai tambah`);
        assert.ok(Math.abs(pad.p50 - (pajak.p50 + retribusi.p50)) <= 0.05 * pad.p50 + 1e-9, `${tid}/${a.id}: penerimaan = pajak + retribusi (p50 ≈ jumlah)`);
        assert.equal(va.status, "asumsi", `${tid}/${a.id}: yang melibatkan asumsi lokal berstatus asumsi`);
        assert.match(d.baris.find(b => b.id === "penerimaan_daerah")!.angka!.cara, /bukan pajak pusat/, "pajak pusat tidak dihitung");
        assert.match(d.kesimpulan, /Rp\d/, `${tid}/${a.id}: kesimpulan memuat rupiah dari baris`);
      }
    }
  });
});

test("kawasan industri: tenaga kerja × nilai tambah per pekerja = nilai tambah; nilai tambah berbanding lurus dengan parameter; pajak berbanding lurus dengan rasio", () => {
  const tid = "kawasan_industri";
  const aid = cariTemplat(tid)!.aksi.find(a => (() => { const { scn, id } = kasus(tid, a.id); return (dampakDaerahUmum(ctx, scn, id)?.baris.find(b => b.id === "tambahan_terpakai")?.angka?.p50 ?? 0) > 0; })())?.id;
  assert.ok(aid, "ada aksi kawasan yang menambah lahan terisi");
  const dasar = denganParam(penuh(), () => dapat(tid, aid!));
  const duaKaliProd = denganParam(penuh({ PDRB_PER_PEKERJA: 2 }), () => dapat(tid, aid!));
  assert.ok(Math.abs(wajib(duaKaliProd, "nilai_tambah").p50 / wajib(dasar, "nilai_tambah").p50 - 2) < 1e-6, "nilai tambah ∝ nilai tambah per pekerja");
  assert.ok(Math.abs(wajib(duaKaliProd, "tenaga_kerja").p50 / wajib(dasar, "tenaga_kerja").p50 - 1) < 1e-9, "pekerja tak bergantung nilai tambah per pekerja");
  const duaKaliPajak = denganParam(penuh({ RASIO_PAJAK_DAERAH_PDRB: 2 }), () => dapat(tid, aid!));
  assert.ok(Math.abs(wajib(duaKaliPajak, "pajak_daerah").p50 / wajib(dasar, "pajak_daerah").p50 - 2) < 1e-6, "pajak ∝ rasio pajak");
  assert.ok(Math.abs(wajib(duaKaliPajak, "retribusi_daerah").p50 / wajib(dasar, "retribusi_daerah").p50 - 1) < 1e-9, "retribusi tak berubah");
  const kerja = wajib(dasar, "tenaga_kerja"), va = wajib(dasar, "nilai_tambah");
  assert.ok(va.p50 > 0 && kerja.p50 > 0 && va.p50 * 1000 / kerja.p50 > 60 && va.p50 * 1000 / kerja.p50 < 150, "nilai tambah per pekerja berada di sekitar nilai uji (80–130 juta)");
  assert.ok(wajib(dasar, "kavling_tambahan_bersih").p50 <= wajib(dasar, "tambahan_terpakai").p90 + 1e-9, "yang tambahan bersih tidak melebihi yang terisi");
});

test("bandara: rantai penumpang → pengunjung → belanja → nilai tambah → pekerja; pengunjung < penumpang; hanya penumpang kedatangan dan pengunjung luar yang berbelanja", () => {
  const tid = "bandara";
  const aid = cariTemplat(tid)!.aksi.find(a => (() => { const { scn, id } = kasus(tid, a.id); return (dampakDaerahUmum(ctx, scn, id)?.baris.find(b => b.id === "tambahan_terpakai")?.angka?.p50 ?? 0) > 0; })())?.id;
  assert.ok(aid, "ada aksi bandara yang menambah penumpang");
  const d = denganParam(penuh(), () => dapat(tid, aid!));
  const pax = wajib(d, "tambahan_terpakai"), orang = wajib(d, "pengunjung_tambahan"), belanja = wajib(d, "belanja_pengunjung"), va = wajib(d, "nilai_tambah");
  assert.ok(orang.p50 < 0.5 * pax.p50, "pengunjung tambahan kurang dari separuh tambahan penumpang");
  assert.ok(belanja.p50 > 0 && va.p50 > 0 && wajib(d, "tenaga_kerja").p50 > 0);
  assert.ok(va.p50 < 2 * belanja.p50, "nilai tambah tidak melebihi pengganda × belanja");
  assert.ok(Math.abs(wajib(d, "penumpang_per_hari").p50 * 365 / pax.p50 - 1) < 0.02, "padanan per hari = tahunan ÷ 365");
  assert.ok(wajib(d, "pergerakan_pesawat").p50 < wajib(d, "penumpang_per_hari").p50, "pergerakan pesawat lebih sedikit dari penumpang per hari");
  assert.match(d.catatan.join(" "), /PNBP/, "catatan: PNBP dan pajak pusat bukan penerimaan daerah");
  assert.ok(wajib(d, "hemat_perjalanan").p50 >= 0 && d.baris.find(b => b.id === "hemat_perjalanan")!.label.includes("tidak dijumlahkan"), "penghematan biaya warga dilabeli tak dijumlahkan");
});

test("rumah sakit: penduduk jangkauan (diestimasi), kunjungan, pegawai dari biaya operasi, pendapatan layanan RS bukan dana bebas; pasien lebih banyak daripada pegawai", () => {
  const tid = "rumah_sakit";
  const aid = cariTemplat(tid)!.aksi.find(a => (() => { const { scn, id } = kasus(tid, a.id); return (dampakDaerahUmum(ctx, scn, id)?.baris.find(b => b.id === "tambahan_terpakai")?.angka?.p50 ?? 0) > 0; })())?.id;
  assert.ok(aid, "ada aksi rumah sakit yang menambah kunjungan");
  const d = denganParam(penuh(), () => dapat(tid, aid!));
  assert.equal(wajib(d, "penduduk_jangkauan").status, "diestimasi", "penduduk dari data BPS terolah = diestimasi");
  const kun = wajib(d, "tambahan_terpakai"), pegawai = wajib(d, "tenaga_kerja");
  assert.ok(kun.p50 > pegawai.p50 * 10, "kunjungan jauh lebih banyak daripada pegawai tambahan");
  assert.match(d.baris.find(b => b.id === "pendapatan_layanan_rs")!.label, /bukan uang bebas/);
  assert.match(d.catatan.join(" "), /BLUD/);
  assert.ok(wajib(d, "warga_terlayani").p50 > 0 && wajib(d, "biaya_berobat_dicegah").p50 > 0);
  // di luar wilayah data: tidak ada penduduk → semua baris turunan kosong dengan alasan jujur, tanpa galat
  const { scn, id } = kasus(tid, aid!, JAUH);
  const jauh = denganParam(penuh(), () => dampakDaerahUmum(ctx, scn, id));
  assert.ok(jauh, "tetap non-null di luar wilayah data");
  periksaBentuk(jauh!, "rumah_sakit/jauh");
  assert.equal(ambil(jauh!, "penduduk_jangkauan"), null);
  assert.match(jauh!.baris.find(b => b.id === "penduduk_jangkauan")!.sebabKosong!, /luar wilayah data/);
});

test("terminal bus: padanan per hari = tahunan ÷ 365; bus lebih sedikit daripada penumpang; retribusi terminal terpisah dan tidak dijumlahkan dengan penerimaan rata-rata", () => {
  const tid = "terminal_bus";
  const aid = cariTemplat(tid)!.aksi.find(a => adaManfaat(tid, dapat(tid, a.id)))?.id;
  assert.ok(aid, "ada aksi terminal yang menambah penumpang");
  const d = denganParam(penuh(), () => dapat(tid, aid!));
  const pax = wajib(d, "tambahan_terpakai"), belanja = wajib(d, "belanja_sekitar_terminal"), va = wajib(d, "nilai_tambah");
  assert.ok(Math.abs(wajib(d, "penumpang_per_hari").p50 * 365 / pax.p50 - 1) < 0.02, "padanan per hari = tahunan ÷ 365");
  assert.ok(wajib(d, "bus_per_hari").p50 < wajib(d, "penumpang_per_hari").p50, "bus per hari lebih sedikit dari penumpang per hari");
  assert.ok(belanja.p50 > 0 && va.p50 > 0 && va.p50 < 2 * belanja.p50 && wajib(d, "tenaga_kerja").p50 > 0, "belanja → nilai tambah → pekerja");
  assert.match(d.baris.find(b => b.id === "retribusi_terminal")!.label, /tidak dijumlahkan/);
  const pad = wajib(d, "penerimaan_daerah"), pajak = wajib(d, "pajak_daerah"), retribusi = wajib(d, "retribusi_daerah");
  assert.ok(Math.abs(pad.p50 - (pajak.p50 + retribusi.p50)) <= 0.05 * pad.p50 + 1e-9, "retribusi terminal tidak ikut dijumlahkan");
  assert.match(d.catatan.join(" "), /tipe C/, "catatan: retribusi terminal hanya bila dikelola daerah");
  assert.match(d.catatan.join(" "), /Dinas Perhubungan/, "catatan: perlu data dari instansi");
  assert.ok(d.baris.find(b => b.id === "hemat_perjalanan")!.label.includes("tidak dijumlahkan"), "penghematan penumpang dilabeli tak dijumlahkan");
});

test("jalan dan jembatan: dinilai dari penghematan waktu dan biaya; nilai tambah hanya bagian usaha dari penghematan; pekerjaan tetap tidak dihitung dengan alasan jujur", () => {
  const tid = "jalan_jembatan";
  const semua = cariTemplat(tid)!.aksi.map(a => ({ a, d: denganParam(penuh(), () => dapat(tid, a.id)) }));
  const ada = semua.filter(x => adaManfaat(tid, x.d));
  assert.ok(ada.length >= 1, "ada aksi jalan yang menghemat waktu atau biaya");
  for (const { a, d } of ada) {
    const hemat = wajib(d, "hemat_perjalanan"), va = wajib(d, "nilai_tambah"), mnt = wajib(d, "waktu_hemat_per_kendaraan");
    assert.ok(hemat.p50 > 0 && va.p50 > 0.2 * hemat.p50 && va.p50 < 0.6 * hemat.p50, `${a.id}: nilai tambah = bagian usaha (20–60%) dari penghematan`);
    assert.ok(wajib(d, "lalu_lintas_per_hari").p50 > 0 && mnt.p50 >= 0 && mnt.p90 < 60, `${a.id}: lalu lintas dan menit hemat masuk akal`);
    const tk = d.baris.find(b => b.id === "tenaga_kerja")!;
    assert.equal(tk.angka, null, `${a.id}: pekerjaan tetap tidak dihitung`);
    assert.match(tk.sebabKosong!, /tidak langsung menciptakan pekerjaan tetap/);
    assert.ok(!/(?<![\d,])0 menit/.test(d.kesimpulan), `${a.id}: kesimpulan tidak menulis "0 menit"`);
    assert.ok(d.baris.find(b => b.id === "hemat_perjalanan")!.label.includes("tidak dijumlahkan"), `${a.id}: penghematan dilabeli tak dijumlahkan dengan nilai tambah`);
  }
  const cepat = semua.find(x => x.a.id === "peningkatan_jalan");
  assert.ok(cepat && wajib(cepat.d, "waktu_hemat_per_kendaraan").p50 > 0.5, "peningkatan jalan menaikkan kecepatan: ada menit yang dihemat");
  assert.match(cepat!.d.kesimpulan, /menit/, "kesimpulan menyebut menit bila nyata");
});

test("air bersih: sambungan → warga (lebih banyak warga daripada sambungan); tagihan PDAM bukan kas daerah dan tidak dijumlahkan; dividen tidak dihitung; nilai tambah mengikuti rasio seluruh sektor", () => {
  const tid = "air_bersih";
  const aid = cariTemplat(tid)!.aksi.find(a => adaManfaat(tid, dapat(tid, a.id)))?.id;
  assert.ok(aid, "ada aksi air bersih yang menambah sambungan");
  const d = denganParam(penuh(), () => dapat(tid, aid!));
  const sr = wajib(d, "tambahan_terpakai"), warga = wajib(d, "warga_terlayani"), pdam = wajib(d, "pendapatan_pdam"), pad = wajib(d, "penerimaan_daerah");
  assert.equal(wajib(d, "penduduk_jangkauan").status, "diestimasi", "penduduk dari data BPS terolah = diestimasi");
  assert.ok(warga.p50 > 2 * sr.p50 && warga.p50 < 10 * sr.p50, "tiap sambungan rumah melayani beberapa warga");
  assert.match(d.baris.find(b => b.id === "pendapatan_pdam")!.label, /bukan kas daerah/);
  assert.ok(pdam.p50 > 10 * pad.p50, "tagihan PDAM jauh lebih besar daripada pajak dan retribusi daerah, dan tidak ikut dijumlahkan");
  const dividen = d.baris.find(b => b.id === "dividen_pdam")!;
  assert.equal(dividen.angka, null);
  assert.match(dividen.sebabKosong!, /perlu data dari PDAM/);
  assert.match(d.catatan.join(" "), /bukan kas daerah/);
  assert.ok(wajib(d, "hemat_air_rumah_tangga").p50 > 0 && wajib(d, "biaya_kesehatan_dicegah").p50 > 0 && wajib(d, "tenaga_kerja").p50 > 0);
  const separuh = denganParam(penuh({ RASIO_NILAI_TAMBAH_OUTPUT: 0.5 }), () => dapat(tid, aid!));
  assert.ok(Math.abs(wajib(separuh, "nilai_tambah").p50 / wajib(d, "nilai_tambah").p50 - 0.5) < 1e-6, "nilai tambah ∝ rasio nilai tambah seluruh sektor");
  // di luar wilayah data: tidak ada penduduk → alasan jujur, tanpa galat
  const k = kasus(tid, aid!, JAUH);
  const jauh = denganParam(penuh(), () => dampakDaerahUmum(ctx, k.scn, k.id));
  assert.ok(jauh, "tetap non-null di luar wilayah data");
  periksaBentuk(jauh!, "air_bersih/jauh");
  assert.equal(ambil(jauh!, "penduduk_jangkauan"), null);
});

test("id angka utama pada kartu sempit tetap stabil per templat", () => {
  const harapan: Record<string, string[]> = {
    kawasan_industri: ["tambahan_terpakai", "perusahaan_masuk", "nilai_tambah", "tenaga_kerja", "penerimaan_daerah"],
    bandara: ["tambahan_terpakai", "belanja_pengunjung", "nilai_tambah", "tenaga_kerja", "penerimaan_daerah"],
    rumah_sakit: ["tambahan_terpakai", "warga_terlayani", "nilai_tambah", "tenaga_kerja", "penerimaan_daerah"],
    terminal_bus: ["tambahan_terpakai", "nilai_tambah", "tenaga_kerja", "penerimaan_daerah"],
    jalan_jembatan: ["tambahan_terpakai", "nilai_tambah", "penerimaan_daerah"],
    air_bersih: ["tambahan_terpakai", "warga_terlayani", "nilai_tambah", "tenaga_kerja", "penerimaan_daerah"],
  };
  denganParam(penuh(), () => {
    for (const [tid, ids] of Object.entries(harapan)) {
      const d = cariTemplat(tid)!.aksi.map(a => dapat(tid, a.id)).find(x => adaManfaat(tid, x))!;
      for (const id of ids) assert.ok(d.baris.some(b => b.id === id), `${tid}: baris ${id}`);
    }
  });
});

test("kasus nol jujur: bagian bukan titik sempit tidak menambah layanan; dampak operasi kosong dengan alasan; pembangunan tetap dihitung; potensi diberi hanya bila dasarnya jelas", () => {
  denganParam(penuh(), () => {
    let ditemukan = 0;
    for (const tid of TEMPLAT_DAMPAK_UMUM) for (const a of cariTemplat(tid)!.aksi) {
      const d = dapat(tid, a.id);
      if (adaManfaat(tid, d)) continue;
      ditemukan++;
      periksaBentuk(d, `${tid}/${a.id}`);
      for (const id of ["nilai_tambah", "pajak_daerah", "retribusi_daerah", "penerimaan_daerah", "tenaga_kerja"]) {
        const b = d.baris.find(x => x.id === id);
        assert.ok(b && b.angka === null && b.sebabKosong, `${tid}/${a.id}: ${id} kosong dengan sebab`);
      }
      assert.ok(wajib(d, "konstruksi_belanja_lokal").p50 > 0 && wajib(d, "konstruksi_kerja").p50 > 0, `${tid}/${a.id}: manfaat pembangunan tetap ada`);
      assert.match(d.kesimpulan, /Belum ada tambahan kegiatan ekonomi/);
      assert.match(d.kesimpulan, /membatasi|kapasitas|biaya/, "kesimpulan menyebut sebabnya");
      const pot = ambil(d, "potensi_bila_syarat");
      if (pot) {
        assert.ok(pot.p50 > 0 && pot.status === "asumsi" && /hanya bila/.test(pot.teks), `${tid}/${a.id}: potensi berlabel bersyarat`);
        assert.match(d.baris.find(b => b.id === "potensi_bila_syarat")!.label, /belum terjadi/);
      }
    }
    assert.ok(ditemukan >= 1, "ada setidaknya satu aksi yang tidak menambah layanan (menambah bagian yang bukan titik sempit)");
  });
});

test("parameter belum tersedia: baris yang bergantung padanya kosong dengan 'perlu data dari <instansi>', baris lain tetap berangka, tanpa NaN dan tanpa galat", () => {
  denganParam({}, () => {
    for (const tid of TEMPLAT_DAMPAK_UMUM) {
      const positif = cariTemplat(tid)!.aksi.map(a => ({ a, d: dapat(tid, a.id) })).filter(x => adaManfaat(tid, x.d));
      for (const { a, d } of positif) {
        periksaBentuk(d, `${tid}/${a.id} (tanpa parameter)`);
        for (const id of ["pajak_daerah", "retribusi_daerah", "penerimaan_daerah"]) {
          const b = d.baris.find(x => x.id === id)!;
          assert.equal(b.angka, null, `${tid}/${a.id}: ${id} kosong`);
          assert.match(b.sebabKosong!, /perlu data dari/);
        }
        assert.ok(ambil(d, "tambahan_terpakai") && ambil(d, "konstruksi_belanja_lokal"), "baris yang tak bergantung parameter tetap berangka");
        assert.ok(!d.baris.some(b => b.id === "setara_pdrb" || b.id === "setara_pad"), "tanpa PDRB dan PAD tidak ada baris persentase");
        assert.match(d.catatan.join(" "), /belum tersedia/);
      }
    }
  });
});

test("angka di SEMUA teks (cara, catatan, sebab kosong, kesimpulan, label, sumber) memakai pemisah ribuan titik: tidak ada angka lima digit atau lebih tanpa titik", () => {
  const dengan: Array<(f: () => void) => void> = [f => f(), f => denganParam(penuh(), f), f => denganParam({}, f)];
  for (const jalankan of dengan) jalankan(() => {
    for (const tid of TEMPLAT_DAMPAK_UMUM) for (const a of cariTemplat(tid)!.aksi) for (const lok of [KOTA, JAUH]) {
      const d = dapat(tid, a.id, lok);
      for (const teks of semuaTeks(d)) assert.ok(!/\d{5,}/.test(teks), `${tid}/${a.id}: angka mentah lima digit atau lebih dalam «${teks.slice(0, 200)}»`);
    }
  });
  // nilai biasa (bukan persen) dari asumsi ditulis apa adanya, bukan dikali 100
  const gerak = denganParam(penuh(), () => dapat("bandara", cariTemplat("bandara")!.aksi.find(x => adaManfaat("bandara", dapat("bandara", x.id)))!.id));
  assert.match(gerak.baris.find(b => b.id === "pergerakan_pesawat")!.angka!.cara, /100 \(rentang 60–150\) penumpang/);
  const bus = denganParam(penuh(), () => dapat("terminal_bus", cariTemplat("terminal_bus")!.aksi.find(x => adaManfaat("terminal_bus", dapat("terminal_bus", x.id)))!.id));
  assert.match(bus.baris.find(b => b.id === "bus_per_hari")!.angka!.cara, /18 \(rentang 12–30\) penumpang/);
});

test("deterministik (dua panggilan identik), dan cepat (≤ 60 ms per panggilan setelah pemanasan)", () => {
  for (const tid of TEMPLAT_DAMPAK_UMUM) {
    const aksi = cariTemplat(tid)!.aksi;
    const { scn, id } = kasus(tid, aksi[0].id);
    dampakDaerahUmum(ctx, scn, id); // pemanasan
    let terlama = 0;
    const a = dampakDaerahUmum(ctx, scn, id);
    for (let k = 0; k < 3; k++) { const t0 = performance.now(); const b = dampakDaerahUmum(ctx, scn, id); terlama = Math.max(terlama, performance.now() - t0); assert.deepEqual(b, a, `${tid}: identik`); }
    assert.ok(terlama <= 60, `${tid}: ${terlama.toFixed(1)} ms`);
    for (const x of aksi) { const k2 = kasus(tid, x.id); assert.deepEqual(dampakDaerahUmum(ctx, k2.scn, k2.id), dampakDaerahUmum(ctx, k2.scn, k2.id), `${tid}/${x.id}: identik`); }
  }
});

test("tidak ada proyek logistik atau bukan templat umum: null", () => {
  const kosong: Scenario = { ...skenarioKosong(2026, 12, 4000), proyek: [] };
  assert.equal(dampakDaerahUmum(ctx, kosong, "u"), null);
});
