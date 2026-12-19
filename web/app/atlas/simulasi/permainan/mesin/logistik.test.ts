// Uji integrasi Fase 2: jenis proyek "logistik" pada Scenario (cekProyek, anggaran F13, independensi akses Φ) dan API tunggal hasilLogistik / usulan / akses setara.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buatKonteks, cekProyek, jadwalBelanja, simulasi, keluargaTerdampak, proyekRelevan } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import type { Project, World, Zone } from "./jenis.ts";
import { PROJECT_KINDS } from "./jenis.ts";
import { buatProyekLogistik, hasilLogistik, hasilProyekUmum, keProyekUmum, keProject, proyekAksesEkuivalen, usulkanDariSkenario, usulanKeProject, adalahLogistik, daftarTemplat } from "./logistik.ts";
import { countyExtent } from "./batas.ts";
import { cariTemplat } from "./templat-proyek.ts";

const padat = (): World => { const w = duniaMini(); return { ...w, zones: w.zones.map((z: Zone) => ({ ...z, penduduk: z.penduduk * 40 })) }; };
const pelabuhan = (mulai = 2027, over: Partial<Parameters<typeof buatProyekLogistik>[0]> = {}) => buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pengerukan_alur", mulai, ...over });

test("jenis logistik terdaftar di PROJECT_KINDS dan buatProyekLogistik memakai nilai bawaan templat", () => {
  assert.ok((PROJECT_KINDS as readonly string[]).includes("logistik"));
  const p = pelabuhan();
  assert.equal(p.jenis, "logistik"); assert.equal(adalahLogistik(p), true);
  assert.equal(p.tahunBangun, 2); assert.ok(p.biayaRpMiliar > 100 && p.biayaRpMiliar < 250, `${p.biayaRpMiliar}`);
  assert.equal(p.umum!.statusBiaya, "diestimasi");
  const u = keProyekUmum(p)!;
  assert.equal(u.templatId, "pelabuhan"); assert.equal(keProject(u).biayaRpMiliar, p.biayaRpMiliar);
  assert.throws(() => buatProyekLogistik({ templatId: "tidak_ada", aksiId: "x", mulai: 2027 }));
});

test("cekProyek: proyek logistik sah diterima; templat/besaran/lokasi/anggaran tak sah ditolak dengan alasan dan saran", () => {
  const ctx = buatKonteks(duniaMini()), scn = skenarioKosong(2026, 12, 400);
  // lokasi pelabuhan Kendal harus berada di batas kabupaten agar templat pelabuhan dapat dipasang
  const p = pelabuhan(2027, { lon: 110.2874144, lat: -6.9182483 });
  const [w, s, e, n] = countyExtent;
  assert.ok(p.lon! >= w && p.lon! <= e && p.lat! >= s && p.lat! <= n, "Pelabuhan Kendal di dalam batas kabupaten");
  assert.equal(cekProyek(ctx, scn, p).ok, true);
  assert.equal(cekProyek(ctx, scn, { ...p, umum: undefined }).ok, false);
  assert.equal(cekProyek(ctx, scn, { ...p, umum: { ...p.umum!, besaran: 99 } }).ok, false, "besaran di luar batas aksi");
  assert.equal(cekProyek(ctx, scn, { ...p, umum: { ...p.umum!, templatId: "tidak_ada" } }).ok, false);
  assert.equal(cekProyek(ctx, scn, { ...p, lon: 0, lat: 0 }).ok, false, "di luar kabupaten");
  const mahal = cekProyek(ctx, skenarioKosong(2026, 12, 20), p);
  assert.equal(mahal.ok, false);
  assert.ok(mahal.pelanggaran.length > 0 && /Anggaran/.test(mahal.ringkas ?? ""));
});

test("anggaran F13: belanja proyek logistik masuk jadwalBelanja (konstruksi dibagi per tahun, opex setelah beroperasi menurut templat)", () => {
  const ctx = buatKonteks(duniaMini());
  const p = pelabuhan(2027);
  const j = jadwalBelanja(ctx, [p], 2026, 12);
  assert.equal(j.get(2026)!.konstruksi, 0);
  assert.ok(Math.abs(j.get(2027)!.konstruksi - p.biayaRpMiliar / 2) < 1e-9 && Math.abs(j.get(2028)!.konstruksi - p.biayaRpMiliar / 2) < 1e-9);
  assert.equal(j.get(2029)!.konstruksi, 0);
  const opexPersen = cariTemplat("pelabuhan")!.opexRasio.rentang.dasar;
  assert.ok(Math.abs(j.get(2029)!.opex - opexPersen * p.biayaRpMiliar) < 1e-9);
});

test("proyek logistik TIDAK mengubah hasil akses Φ (simulasi, keluarga terdampak, proyekRelevan) dan tidak memutus cache", () => {
  const ctx = buatKonteks(duniaMini());
  const dasar = skenarioKosong(2026, 10, 400);
  const dengan = { ...dasar, proyek: [pelabuhan(2027)] };
  const a = simulasi(ctx, dasar), b = simulasi(ctx, dengan);
  for (let i = 0; i < a.tahun.length; i++) for (const f of Object.keys(a.tahun[i].perKeluarga) as Array<keyof typeof a.tahun[0]["perKeluarga"]>) {
    assert.equal(b.tahun[i].perKeluarga[f].terlayaniTotal, a.tahun[i].perKeluarga[f].terlayaniTotal, `${a.tahun[i].tahun}/${f}`);
  }
  assert.deepEqual(keluargaTerdampak([pelabuhan(2027)]), []);
  assert.deepEqual(proyekRelevan([pelabuhan(2027)], "transportasi"), []);
  // biaya muncul pada anggaran tahunan hasil simulasi
  assert.ok(b.tahun[1].belanja.konstruksiRpMiliar > 0 && a.tahun[1].belanja.konstruksiRpMiliar === 0);
});

test("hasilLogistik: satu panggilan menghasilkan dengan/tanpa, dampak, keputusan, zona, tornado, MC; deterministik; mengelompokkan sistem", () => {
  const ctx = buatKonteks(padat());
  const scn = { ...skenarioKosong(2026, 20, 600), proyek: [pelabuhan(2027), buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pelebaran_terminal", mulai: 2027, id: "lap" }), buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: "peningkatan_jalan", mulai: 2027, lon: 110.05, lat: -7.05, lon2: 110.11, lat2: -7.05 })] };
  const a = hasilLogistik(ctx, scn, "dasar", { sampel: 200 }), b = hasilLogistik(ctx, scn, "dasar", { sampel: 200 });
  assert.equal(a.sistem.length, 2);
  assert.deepEqual(a.sistem.map(s => s.hasil.dampak.selisih), b.sistem.map(s => s.hasil.dampak.selisih));
  assert.deepEqual(a.sistem[0].hasil.keputusan.rasioManfaatBiaya, b.sistem[0].hasil.keputusan.rasioManfaatBiaya);
  const port = a.sistem.find(s => s.templatId === "pelabuhan")!;
  assert.deepEqual(port.proyekIds.sort(), ["lap", pelabuhan(2027).id].sort());
  for (const k of ["kondisiDengan", "kondisiTanpa", "dampak", "keputusan", "zonaPengaruh", "tornado", "monteCarlo"] as const) assert.ok(port.hasil[k] !== undefined, k);
  assert.equal(port.hasil.kondisiDengan.length, 20);
  assert.ok(port.hasil.zonaPengaruh.length > 0 && port.hasil.zonaPengaruh.every(z => z.bobot > 0 && z.bobot <= 1));
  assert.ok(port.hasil.dampak.meta.length >= 8);
  // biaya tahunan agregat = jumlah per sistem
  const jumlah = a.sistem.reduce((acc, s) => acc.map((v, i) => v + s.hasil.biayaTahunanMiliar[i]), new Array(20).fill(0));
  assert.deepEqual(a.biayaTahunanMiliar.map(x => +x.toFixed(9)), jumlah.map((x: number) => +x.toFixed(9)));
  assert.equal(hasilLogistik(ctx, skenarioKosong(2026, 10), "dasar").sistem.length, 0);
  // skenario permintaan mengubah hasil
  const tinggi = hasilLogistik(ctx, scn, "tinggi", { sampel: 100 }).sistem.find(s => s.templatId === "pelabuhan")!.hasil.kondisiTanpa.at(-1)!.permintaan;
  assert.ok(tinggi > port.hasil.kondisiTanpa.at(-1)!.permintaan);
  const u = hasilProyekUmum(ctx, scn.proyek.map(keProyekUmum) as never, "dasar", { tahunAwal: 2026, horizon: 20, sampel: 100 });
  assert.equal(u.sistem.length, 2);
});

test("usulkanDariSkenario: proyek terpasang mengurangi anggaran; usulan dapat dipasang lewat cekProyek", () => {
  const w = padat();
  const ctx = buatKonteks(w);
  const scn = skenarioKosong(2026, 25, 300);
  const u = usulkanDariSkenario(ctx, scn, { n: 10, tahun: 2027 });
  assert.ok(u.length > 0);
  const diterima = u.map(x => cekProyek(ctx, scn, usulanKeProject(x))).filter(c => c.ok).length;
  assert.ok(diterima >= Math.min(u.length, 1), "usulan lolos validasi proyek (kecuali di luar kabupaten atau bentuk)");
  for (const x of u) assert.equal(x.taatAnggaran, true);
  const kosong = usulkanDariSkenario(ctx, { ...scn, anggaranTahunanRpMiliar: 1 }, { n: 10, tahun: 2027, templat: ["pelabuhan"] });
  assert.ok(kosong.every(x => x.biayaMiliar / x.durasiTahun <= 1 + 1e-9));
});

test("proyekAksesEkuivalen: rumah sakit setara tambahan kapasitas kesehatan; non-layanan atau tanpa efek ⇒ null", () => {
  const w = padat(), ctx = buatKonteks(w);
  const zona = w.zones[14];
  const rs = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 100, lon: zona.lon, lat: zona.lat, id: "rs-1" });
  const eq = proyekAksesEkuivalen(ctx, rs, "dasar", 2026, 20);
  assert.ok(eq, "area padat ⇒ tempat tidur menjadi titik sempit");
  assert.equal(eq!.family, "kesehatan"); assert.ok(eq!.kapasitas > 0); assert.ok(["kapasitas", "bangun"].includes(eq!.jenis));
  const scn = { ...skenarioKosong(2026, 10, 400), proyek: [eq!] };
  assert.equal(cekProyek(ctx, skenarioKosong(2026, 10, 400), eq!).ok, true);
  const hasil = simulasi(ctx, scn);
  assert.ok(hasil.tahun.at(-1)!.perKeluarga.kesehatan.terlayaniTotal >= simulasi(ctx, skenarioKosong(2026, 10, 400)).tahun.at(-1)!.perKeluarga.kesehatan.terlayaniTotal);
  assert.equal(proyekAksesEkuivalen(ctx, pelabuhan(2027)), null);
  const kecil = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "perkuat_farmasi", mulai: 2027, lon: zona.lon, lat: zona.lat });
  assert.equal(proyekAksesEkuivalen(buatKonteks(duniaMini()), kecil), null, "farmasi bukan titik sempit ⇒ ΔC = 0 ⇒ tak ada proyek akses");
});

test("daftarTemplat dari logistik.ts memuat katalog yang sama", () => {
  assert.ok(daftarTemplat().length >= 9);
});

test("proyekAksesEkuivalen: melebur ke fasilitas sekeluarga hanya bila satu tapak (≤ RADIUS_TAPAK_KM); fasilitas 3 km tidak dilebur, proyek menjadi fasilitas baru di lokasinya", () => {
  const w = padat(), ctx = buatKonteks(w);
  const kes3 = w.facilities.find(f => f.id === "kes-3")!;
  const buat = (dLat: number, id: string) => buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 100, lon: kes3.lon, lat: kes3.lat + dLat, id });
  const dekat = proyekAksesEkuivalen(ctx, buat(0.0018, "rs-dekat"), "dasar", 2026, 20)!;      // sekitar 0,2 km dari kes-3
  assert.equal(dekat.jenis, "kapasitas"); assert.equal(dekat.fasilitasId, "kes-3");
  const jauh = proyekAksesEkuivalen(ctx, buat(0.027, "rs-jauh"), "dasar", 2026, 20)!;         // sekitar 3 km dari kes-3: ≤ 5 km tetapi di luar radius tapak
  assert.equal(jauh.jenis, "bangun"); assert.equal(jauh.fasilitasId, undefined);
  assert.ok(Math.abs(jauh.lon! - kes3.lon) < 1e-12 && Math.abs(jauh.lat! - (kes3.lat + 0.027)) < 1e-12, "fasilitas baru tepat di lokasi proyek");
});
