// Uji pertumbuhan permintaan berbasis lintasan penduduk per kecamatan (F3b ke templat layanan area): bagian penduduk seragam 0,8 % pada templat rumah sakit, pasar, dan air bersih
// diganti lintasan laju resmi BPS tiap kecamatan (diestimasi) bila masukan memuatnya; tanpa lintasan, pertumbuhan seragam templat tetap dipakai sebagai cadangan berlabel.
// Hitungan tangan memakai penggantian laju konstan per kecamatan (`pertumbuhanKecamatan`) agar angka tidak bergantung tabel BPS; satu uji memeriksa lintasan data resmi apa adanya.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { MasukanSistem, ProyekUmum, TemplatProyek } from "./dampak-tipe.ts";
import { faktorPenduduk } from "./dinamika.ts";
import { hasilSistem, masukanDariDunia, masukanProyek } from "./hasil-sistem.ts";
import type { Assumptions, World, Zone } from "./jenis.ts";
import { buatKonteks } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import { buatProyekLogistik, hasilLogistik } from "./logistik.ts";
import { ASSUMPTIONS } from "./parameter.ts";
import { ambilSkenario, biayaBawaan, faktorPendudukAreaPerTahun, faktorPermintaan, pendudukDalamArea, pendudukDalamAreaPerKecamatan, ringkasPertumbuhanPermintaan, simulasiSistem } from "./proyek-umum.ts";
import { cariTemplat, daftarTemplat } from "./templat-proyek.ts";
import { validasiTemplat } from "./templat-validasi.ts";
import { dekat, templatMini } from "./uji-bantu.ts";

const dunia = duniaMini();
const M: MasukanSistem = { tahunAwal: 2026, horizon: 12, skenario: "dasar" };
const BERBASIS = ["rumah_sakit", "pasar_rakyat", "pusat_perbelanjaan", "air_bersih"];
const proyekDari = (t: TemplatProyek, over: Partial<ProyekUmum> = {}): ProyekUmum => {
  const a = t.aksi[0];
  return { id: `${t.id}-uji`, nama: a.label, templatId: t.id, aksiId: a.id, besaran: a.besaranBawaan, biayaMiliar: biayaBawaan(t, a.id, a.besaranBawaan).miliar, statusBiaya: "asumsi",
    tahunMulai: 2027, durasiTahun: a.durasiBawaanTahun, lon: dunia.zones[14].lon, lat: dunia.zones[14].lat, ...over };
};
/** asumsi dengan laju konstan per kecamatan (penggantian), tanpa lintasan data resmi */
const tetap = (laju: Record<string, number>): Assumptions => ({ ...ASSUMPTIONS, jalurPenduduk: undefined, pertumbuhanKecamatan: laju });

test("templat berbasis penduduk menyatakan bagian penduduk seragam 0,8 %; templat lain tidak (angka lain tetap asumsi berlabel)", () => {
  for (const t of daftarTemplat()) {
    const berbasis = t.permintaan.layananPerOrang !== undefined && t.permintaan.areaLayanan !== null;
    if (BERBASIS.includes(t.id)) assert.equal(t.permintaan.pertumbuhanPendudukTersirat, 0.008, `${t.id}: bagian penduduk seragam yang dulu tersirat`);
    else assert.equal(t.permintaan.pertumbuhanPendudukTersirat, undefined, `${t.id}: pertumbuhan seragam tidak berbasis penduduk area`);
    if (BERBASIS.includes(t.id)) assert.ok(berbasis && t.permintaan.pertumbuhanPerTahun.status === "asumsi" && t.permintaan.pertumbuhanPerTahun.alasan?.includes("Cadangan"), `${t.id}: pertumbuhan templat tetap asumsi dan berlabel cadangan`);
  }
});

test("faktorPendudukAreaPerTahun: tepat 1 pada tahun dasar, rata-rata faktor kecamatan terbobot penduduk-area (hitungan tangan), dan menaik", () => {
  const per = new Map([["A", 3000], ["B", 1000]]);
  const a = tetap({ A: 0.02, B: 0 });
  const r = faktorPendudukAreaPerTahun(a, per, 2026, 12);
  assert.equal(r[0], 1);
  for (const i of [1, 5, 11]) assert.ok(dekat(r[i], (3000 * Math.pow(1.02, i) + 1000) / 4000, 1e-12), `tahun ke-${i}: ${r[i]}`);
  for (let i = 1; i < r.length; i++) assert.ok(r[i] > r[i - 1]);
  // tahun awal sesudah tahun dasar: faktor sudah memuat pertumbuhan 2026 → tahun awal
  const lambat = faktorPendudukAreaPerTahun(a, per, 2030, 3);
  assert.ok(dekat(lambat[0], (3000 * Math.pow(1.02, 4) + 1000) / 4000, 1e-12) && dekat(lambat[2], (3000 * Math.pow(1.02, 6) + 1000) / 4000, 1e-12));
  // area tanpa penduduk: faktor netral
  assert.deepEqual(faktorPendudukAreaPerTahun(a, new Map(), 2026, 3), [1, 1, 1]);
  // faktor kecamatan sama dengan faktorPenduduk mesin akses (satu sumber kebenaran), juga pada lintasan data resmi BPS
  const bps = faktorPendudukAreaPerTahun(ASSUMPTIONS, new Map([["33.24.07", 1]]), 2026, 15);
  for (const i of [0, 3, 14]) assert.ok(dekat(bps[i], faktorPenduduk(ASSUMPTIONS, "33.24.07", 2026 + i), 1e-12), `Boja tahun ke-${i}`);
  assert.ok(bps[14] > 1.1 && bps[14] < 1.3, `Boja ±1,4 %/tahun yang melambat: ${bps[14]}`);
});

test("pendudukDalamAreaPerKecamatan: jumlahnya sama dengan pendudukDalamArea (bobot kernel yang sama) dan hanya memuat kecamatan dalam area", () => {
  const t = cariTemplat("rumah_sakit")!, a = t.permintaan.areaLayanan!;
  const v = ASSUMPTIONS.kecepatanKmJam[a.moda], k = ASSUMPTIONS.kelokan, w = ASSUMPTIONS.waktuAksesMenit[a.moda];
  for (const z of [dunia.zones[0], dunia.zones[14], dunia.zones[35]]) {
    const total = pendudukDalamArea(dunia.zones, z.lon, z.lat, a.menit, v, k, w);
    const per = pendudukDalamAreaPerKecamatan(dunia.zones, z.lon, z.lat, a.menit, v, k, w);
    assert.ok(dekat([...per.values()].reduce((x, y) => x + y, 0), total, 1e-6 * total), "jumlah per kecamatan = total");
    assert.ok(total > 0 && per.size >= 1 && [...per.keys()].every(id => dunia.zones.some(q => q.kecamatanId === id)));
  }
  // area kecil di tengah desa tertentu: hanya kecamatan desa-desa dalam jangkauan
  const sempit = pendudukDalamAreaPerKecamatan(dunia.zones, dunia.zones[0].lon, dunia.zones[0].lat, 1, v, k, w);
  assert.equal(sempit.size, 0, "menit (1) lebih kecil dari waktu akses ⇒ tak ada zona");
});

test("masukanDariDunia: templat berbasis penduduk memuat faktorPendudukArea (1 pada tahun dasar, sepanjang umur ekonomis), templat lain tidak; pendudukArea tak berubah", () => {
  const t = cariTemplat("rumah_sakit")!, p = proyekDari(t);
  const m = masukanDariDunia(dunia, t, p.lon, p.lat, M);
  const a = t.permintaan.areaLayanan!;
  assert.equal(m.pendudukArea, pendudukDalamArea(dunia.zones, p.lon, p.lat, a.menit, ASSUMPTIONS.kecepatanKmJam[a.moda], ASSUMPTIONS.kelokan, ASSUMPTIONS.waktuAksesMenit[a.moda]), "pendudukArea sama bit-demi-bit dengan sebelumnya");
  assert.ok(m.faktorPendudukArea && m.faktorPendudukArea.length >= 61 && m.faktorPendudukArea[0] === 1, "memuat lintasan sepanjang batas horizon ekonomi");
  assert.ok(m.faktorPendudukArea!.every((v, i, s) => i === 0 || v > s[i - 1]));
  for (const id of ["pelabuhan", "jalan_jembatan", "terminal_bus", "kustom"]) {
    const x = cariTemplat(id)!, q = proyekDari(x);
    assert.equal(masukanDariDunia(dunia, x, q.lon, q.lat, M).faktorPendudukArea, undefined, `${id}: tanpa lintasan penduduk`);
  }
  // masukanProyek meneruskan asumsi konteks: laju kecamatan berbeda ⇒ lintasan berbeda
  const cepat = masukanProyek(dunia, t, [p], M, tetap({ "33.24.01": 0.03, "33.24.02": 0.03 })), lambat = masukanProyek(dunia, t, [p], M, tetap({ "33.24.01": 0, "33.24.02": 0 }));
  assert.ok(dekat(cepat.faktorPendudukArea![10], Math.pow(1.03, 10), 1e-12) && dekat(lambat.faktorPendudukArea![10], 1, 1e-12));
});

test("simulasiSistem: permintaan = penduduk area × layanan per orang × faktor lintasan × (1 + g − bagian penduduk)^t pada tiap skenario; hitungan tangan", () => {
  const per = { rumah_sakit: [0.9, 0.012], pasar_rakyat: [0.004, 0.008], pusat_perbelanjaan: [0.04, 0.03], air_bersih: [0.2, 0.015] } as const;
  const asumsi = tetap({ "33.24.01": 0.02, "33.24.02": 0.005 });
  for (const id of BERBASIS) {
    const t = cariTemplat(id)!, p = proyekDari(t);
    for (const [skenario, idx] of [["rendah", 0], ["dasar", 1], ["tinggi", 2]] as const) {
      const m = masukanDariDunia(dunia, t, p.lon, p.lat, { ...M, skenario }, asumsi);
      const ambil = ambilSkenario(skenario), g = ambil("permintaan:pertumbuhan", t.permintaan.pertumbuhanPerTahun), perOrang = ambil("permintaan:layananPerOrang", t.permintaan.layananPerOrang!);
      const kond = simulasiSistem(t, [], m, ambil);
      const lintasan = faktorPendudukAreaPerTahun(asumsi, pendudukDalamAreaPerKecamatan(dunia.zones, p.lon, p.lat, t.permintaan.areaLayanan!.menit, ASSUMPTIONS.kecepatanKmJam[t.permintaan.areaLayanan!.moda], ASSUMPTIONS.kelokan, ASSUMPTIONS.waktuAksesMenit[t.permintaan.areaLayanan!.moda]), 2026, M.horizon);
      for (const i of [0, 4, 11]) {
        const harap = m.pendudukArea! * perOrang * lintasan[i] * Math.pow(1 + g - 0.008, i);
        assert.ok(dekat(kond[i].permintaan, harap, 1e-9 * harap), `${id} ${skenario} tahun ke-${i}: ${kond[i].permintaan} vs ${harap}`);
      }
      assert.ok(idx === 1 ? dekat(g, per[id as keyof typeof per][1], 1e-12) : true, "nilai dasar pertumbuhan templat tak diubah");
    }
  }
  // kecepatan: lintasan menggantikan bagian seragam; skenario rendah < dasar < tinggi tetap terjaga
  const t = cariTemplat("pasar_rakyat")!, p = proyekDari(t);
  const akhir = (s: "rendah" | "dasar" | "tinggi") => simulasiSistem(t, [], masukanDariDunia(dunia, t, p.lon, p.lat, { ...M, skenario: s }, asumsi), ambilSkenario(s)).at(-1)!.permintaan;
  assert.ok(akhir("rendah") < akhir("dasar") && akhir("dasar") < akhir("tinggi"), "sebaran skenario pertumbuhan templat (−0,3 %/+0,7 %) tetap berlaku di atas lintasan");
});

test("kompatibel mundur: laju kecamatan seragam 0,8 % + pasar rakyat (sisa 0) = pertumbuhan seragam lama; tanpa lintasan atau tanpa bagian penduduk ⇒ rumus lama", () => {
  const t = cariTemplat("pasar_rakyat")!, p = proyekDari(t);
  const seragam = tetap({ "33.24.01": 0.008, "33.24.02": 0.008 });
  const baru = simulasiSistem(t, [], masukanDariDunia(dunia, t, p.lon, p.lat, M, seragam), ambilSkenario("dasar"));
  const lama = simulasiSistem(t, [], { ...masukanDariDunia(dunia, t, p.lon, p.lat, M), faktorPendudukArea: undefined }, ambilSkenario("dasar"));
  for (let i = 0; i < M.horizon; i++) assert.ok(dekat(baru[i].permintaan, lama[i].permintaan, 1e-9 * lama[i].permintaan), `tahun ke-${i}`);
  assert.ok(dekat(lama[11].permintaan, lama[0].permintaan * Math.pow(1.008, 11), 1e-9 * lama[0].permintaan), "tanpa lintasan: (1 + g)^t seperti semula");
  // lintasan BPS asli (laju kecamatan ±1,1 %/tahun pada 2024–2025 yang melambat mengikuti proyeksi kabupaten) berbeda dari 0,8 % seragam, tetapi sewajarnya: rata-rata sekitar 0,8–0,9 %/tahun
  const bps = simulasiSistem(t, [], masukanDariDunia(dunia, t, p.lon, p.lat, M), ambilSkenario("dasar"));
  const rasioBps = bps[11].permintaan / bps[0].permintaan, rasioSeragam = Math.pow(1.008, 11);
  assert.ok(rasioBps !== rasioSeragam && rasioBps > rasioSeragam * 0.995 && rasioBps < rasioSeragam * 1.03, `lintasan BPS ${rasioBps} vs seragam ${rasioSeragam}`);
  assert.ok(rasioBps > faktorPenduduk(ASSUMPTIONS, "33.24.01", 2037) / 1.05, "mengikuti laju resmi kecamatan, bukan nilai lain");
  assert.equal(bps[0].permintaan, lama[0].permintaan, "tahun pertama tak berubah");
  // templat tanpa bagian penduduk (kustom pengguna dengan area layanan) tetap memakai pertumbuhannya sendiri walau lintasan ada
  const kustom = templatMini({ permintaan: { ...templatMini().permintaan, areaLayanan: { menit: 30, moda: "motor" }, layananPerOrang: { rentang: { rendah: 1, dasar: 1, tinggi: 1 }, status: "asumsi", sumber: "uji" }, pertumbuhanPerTahun: { rentang: { rendah: 0.03, dasar: 0.03, tinggi: 0.03 }, status: "asumsi", sumber: "uji" } } });
  const mk: MasukanSistem = { ...M, pendudukArea: 1000, faktorPendudukArea: [1, 1.5, 2, 2.5] };
  const dk = simulasiSistem(kustom, [], mk, ambilSkenario("dasar"));
  assert.ok(dekat(dk[3].permintaan, 1000 * Math.pow(1.03, 3), 1e-9) && dk.length === M.horizon, "tanpa pertumbuhanPendudukTersirat: lintasan diabaikan");
  // lintasan lebih pendek dari horizon: laju tahun terakhir ditahan (tak ada lompatan atau NaN)
  const pendek = simulasiSistem(t, [], { ...masukanDariDunia(dunia, t, p.lon, p.lat, M, seragam), faktorPendudukArea: [1, 1.01, 1.0201] }, ambilSkenario("dasar"));
  assert.ok(dekat(pendek[6].permintaan / pendek[0].permintaan, Math.pow(1.01, 6), 1e-9) && pendek.every(k => Number.isFinite(k.permintaan)));
});

test("faktorPermintaan dan ringkasPertumbuhanPermintaan: sumber lintasan_penduduk (diestimasi, sisa asumsi) atau templat (cadangan), laju rata-rata konsisten dengan simulasi", () => {
  const t = cariTemplat("rumah_sakit")!, p = proyekDari(t), ambil = ambilSkenario("dasar");
  const m = masukanDariDunia(dunia, t, p.lon, p.lat, M);
  const r = ringkasPertumbuhanPermintaan(t, m, ambil);
  assert.equal(r.sumber, "lintasan_penduduk"); assert.equal(r.status, "asumsi", "sisa penuaan berstatus asumsi ⇒ status terlemah");
  const kond = simulasiSistem(t, [], m, ambil);
  assert.ok(dekat(Math.pow(kond[11].permintaan / kond[0].permintaan, 1 / 11) - 1, r.lajuRataRata, 1e-12));
  assert.match(r.kalimat, /lintasan penduduk area layanan per kecamatan/); assert.match(r.kalimat, /BPS/); assert.match(r.kalimat, /diestimasi/); assert.match(r.kalimat, /asumsi/);
  assert.ok(r.lajuRataRata > 0.004 && r.lajuRataRata < 0.03, `laju rata-rata ${r.lajuRataRata}`);
  const cadangan = ringkasPertumbuhanPermintaan(t, { ...m, faktorPendudukArea: undefined }, ambil);
  assert.equal(cadangan.sumber, "templat"); assert.equal(cadangan.lajuRataRata, 0.012); assert.equal(cadangan.status, "asumsi");
  assert.match(cadangan.kalimat, /seragam 1,20%\/tahun/); assert.match(cadangan.kalimat, /tidak tersedia/);
  const pel = cariTemplat("pelabuhan")!;
  const rp = ringkasPertumbuhanPermintaan(pel, masukanDariDunia(dunia, pel, 110.28, -6.92, M), ambil);
  assert.equal(rp.sumber, "templat"); assert.equal(rp.lajuRataRata, pel.permintaan.pertumbuhanPerTahun.rentang.dasar); assert.ok(!rp.kalimat.includes("tidak tersedia"), "pelabuhan memang bukan berbasis penduduk");
  // faktorPermintaan murni: rumus yang sama dengan simulasi
  const f = faktorPermintaan(t, m, 0.012, true);
  assert.equal(f(0), 1); assert.ok(dekat(f(5), m.faktorPendudukArea![5] * Math.pow(1.004, 5), 1e-12));
  assert.ok(dekat(faktorPermintaan(t, m, 0.012, false)(5), Math.pow(1.012, 5), 1e-12), "bukan berbasis penduduk ⇒ seragam");
});

test("hasilSistem dan hasilLogistik: pertumbuhanPermintaan dilaporkan; asumsi konteks (laju kecamatan) mengubah permintaan dan hasilnya deterministik", () => {
  const t = cariTemplat("rumah_sakit")!, p = proyekDari(t);
  const m = masukanDariDunia(dunia, t, p.lon, p.lat, M);
  const a = hasilSistem(dunia, t, [p], m, { sampel: 60 }), b = hasilSistem(dunia, t, [p], m, { sampel: 60 });
  const tanpaWaktu = (h: typeof a) => ({ ...h, monteCarlo: { ...h.monteCarlo, milidetik: 0 } }); // lama hitung bukan bagian hasil
  assert.equal(a.pertumbuhanPermintaan.sumber, "lintasan_penduduk"); assert.deepEqual(tanpaWaktu(a), tanpaWaktu(b));
  assert.equal(hasilSistem(dunia, t, [p], { ...m, faktorPendudukArea: undefined }, { sampel: 60 }).pertumbuhanPermintaan.sumber, "templat");
  // lewat hasilLogistik: asumsi konteks mengalir ke masukan sistem
  const w: World = { ...dunia, zones: dunia.zones.map((z: Zone) => ({ ...z, penduduk: z.penduduk * 40 })) };
  const proyek = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 100, lon: w.zones[14].lon, lat: w.zones[14].lat, id: "rs-1" });
  const scn = skenarioKosong(2026, 12, 400);
  const cepat = hasilLogistik(buatKonteks(w, tetap({ "33.24.01": 0.03, "33.24.02": 0.03 })), { ...scn, proyek: [proyek] }, "dasar", { sampel: 40 });
  const lambat = hasilLogistik(buatKonteks(w, tetap({ "33.24.01": 0, "33.24.02": 0 })), { ...scn, proyek: [proyek] }, "dasar", { sampel: 40 });
  const dc = cepat.sistem[0].hasil, dl = lambat.sistem[0].hasil;
  assert.ok(dc.kondisiTanpa[11].permintaan > dl.kondisiTanpa[11].permintaan * 1.2, "penduduk area tumbuh 3 % vs 0 % ⇒ permintaan akhir lebih besar");
  assert.equal(dc.kondisiTanpa[0].permintaan, dl.kondisiTanpa[0].permintaan, "tahun pertama (tahun dasar) sama");
  assert.ok(dc.pertumbuhanPermintaan.lajuRataRata > dl.pertumbuhanPermintaan.lajuRataRata);
  // konteks tanpa asumsi eksplisit (hanya {world}): asumsi bawaan, tidak melempar
  assert.equal(hasilLogistik({ world: w }, { ...scn, proyek: [proyek] }, "dasar", { sampel: 20 }).sistem[0].hasil.pertumbuhanPermintaan.sumber, "lintasan_penduduk");
});

test("validasiTemplat: bagian penduduk seragam harus wajar dan hanya bermakna bersama layananPerOrang dan areaLayanan", () => {
  const rs = structuredClone(cariTemplat("rumah_sakit")!) as TemplatProyek;
  assert.equal(validasiTemplat(rs).ok, true);
  for (const salah of [0.5, -0.2, Number.NaN]) {
    const x = structuredClone(rs); x.permintaan.pertumbuhanPendudukTersirat = salah;
    const v = validasiTemplat(x); assert.equal(v.ok, false, `${salah}`); assert.ok(v.galat.some(g => g.includes("pertumbuhanPendudukTersirat")));
  }
  const tanpaArea = structuredClone(rs); tanpaArea.permintaan.areaLayanan = null;
  assert.ok(validasiTemplat(tanpaArea).galat.some(g => g.includes("pertumbuhanPendudukTersirat") && g.includes("areaLayanan")));
  const tanpaPerOrang = structuredClone(rs); delete tanpaPerOrang.permintaan.layananPerOrang;
  assert.ok(validasiTemplat(tanpaPerOrang).galat.some(g => g.includes("pertumbuhanPendudukTersirat")));
});
