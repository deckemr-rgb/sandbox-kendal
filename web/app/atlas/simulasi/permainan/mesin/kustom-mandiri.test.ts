// Uji ALUR TEMPLAT KUSTOM swa-lengkap. Temuan peninjau UI: jenis proyek buatan pengguna (+ Proyek > Katalog > Buat jenis proyek baru > Simpan > Pasang) ditolak dengan
// "Proyek logistik harus memuat templat yang dikenal" sementara panel menulis "Dipasang" (portofolio tetap kosong). Perbaikan: salinan templat ikut proyek (`umum.templatKustom`),
// semua pencarian templat lewat `templatDariUmum`, dan proyek bertemplat cacat ditolak `cekProyek` dengan alasan jelas. Templat sintetis uji; bukan data Kendal.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { TemplatProyek } from "./dampak-tipe.ts";
import { buatKonteks, cekProyek, keluargaTerdampak, simulasi } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import type { Project, Scenario, World, Zone } from "./jenis.ts";
import { buatProyekLogistik, hasilLogistik, keProject, keProyekUmum } from "./logistik.ts";
import { masalahTemplatKustom, tandaTemplat, templatDariUmum, templatKustomKosong } from "./templat-proyek.ts";
import { validasiTemplat } from "./templat-validasi.ts";
import { ringkasanProyek } from "./ringkasan-proyek.ts";
import { dekat, rentangNb } from "./uji-bantu.ts";

const padat = (): World => { const w = duniaMini(); return { ...w, zones: w.zones.map((z: Zone) => ({ ...z, penduduk: z.penduduk * 40 })) }; };

/** templat kustom SAH terikat keluarga kesehatan; `faktor` = satuan kapasitas keluarga per satuan layanan sistem (asumsi berrentang). Objek baru tiap panggilan (templat dianggap tak dimutasi setelah dipasang). */
const buatKustom = (faktor = 100, ubah?: (t: TemplatProyek) => void, id = "kustom_uji"): TemplatProyek => {
  const t = templatKustomKosong(id, "Jenis uji pengguna");
  t.keluargaAkses = "kesehatan"; t.faktorKapasitasKeluarga = rentangNb(faktor / 2, faktor, faktor * 2);
  ubah?.(t);
  return t;
};
const pasang = (w: World, t: TemplatProyek, id = "k1"): Project => buatProyekLogistik({ templatId: t.id, aksiId: "aksi_1", mulai: 2027, lon: w.zones[0].lon, lat: w.zones[0].lat, id }, [t]);
const skn = (proyek: Project[]) => ({ ...skenarioKosong(2026, 12, 400), proyek });
const akhir = (tl: ReturnType<typeof simulasi>) => tl.tahun[tl.tahun.length - 1].perKeluarga.kesehatan.terlayaniTotal;

test("proyek dari templat kustom swa-lengkap: salinan templat ikut proyek (katalog tidak), cekProyek menerima, dan DIPASANG serta dihitung tanpa daftar templat sesi", () => {
  const w = padat(), ctx = buatKonteks(w), t = buatKustom();
  assert.equal(validasiTemplat(t).ok, true, "templat uji sah");
  const p = pasang(w, t);
  assert.deepEqual(p.umum!.templatKustom, t, "salinan lengkap templat dibawa proyek");
  assert.equal(keProyekUmum(p)!.templatKustom, p.umum!.templatKustom, "konversi ke ProyekUmum mempertahankan templat");
  assert.equal(templatDariUmum(p.umum), p.umum!.templatKustom, "pencarian templat proyek memakai salinan itu");
  assert.equal(buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pengerukan_alur", mulai: 2027 }).umum!.templatKustom, undefined, "templat katalog tidak disalin ke proyek");
  assert.equal(cekProyek(ctx, skn([]), p).ok, true, "proyek sah diterima");

  const scn = skn([p]);
  assert.ok(keluargaTerdampak(scn.proyek).includes("kesehatan"), "mesin akses mengenali pengaruh proyek kustom");
  const hl = hasilLogistik(ctx, scn, "dasar", { sampel: 40 }); // TANPA templatTambahan: inilah yang gagal sebelum perbaikan
  assert.equal(hl.sistem.length, 1, "proyek terpasang muncul di portofolio");
  assert.equal(hl.sistem[0].templatId, "kustom_uji"); assert.equal(hl.sistem[0].templatLabel, "Jenis uji pengguna");
  assert.ok(hl.catatan.every(c => !/tidak dikenal/.test(c)), hl.catatan.join(" | "));
  const k = hl.sistem[0].hasil.keputusan;
  assert.notEqual(k.rekomendasi, "data_kurang", "biaya positif dan simulasi berjalan ⇒ keputusan dapat dihitung");
  assert.equal(k.keyakinanData, "rendah", "templat kosong berisi angka asumsi");

  const r = ringkasanProyek(ctx, scn, "k1")!;
  assert.ok(r, "ringkasan proyek kustom dihitung"); assert.equal(r.templatId, "kustom_uji"); assert.equal(r.jenis, "layanan");
  const a = r.ringkasanKeputusan.akses!;
  const mesin = simulasi(ctx, scn), idx = r.tahunEvaluasi - 2026;
  const dPhi = mesin.tahun[idx].perKeluarga.kesehatan.terlayaniTotal - mesin.dasar[idx].perKeluarga.kesehatan.terlayaniTotal;
  assert.ok(a.dTerlayani > 100, `ΔΦ ${a.dTerlayani}`); assert.ok(Math.abs(a.dTerlayani - dPhi) < 1e-6, "ΔΦ ringkasan = selisih Timeline mesin akses");
  assert.ok(r.dampakDenganTanpa.turunan && r.titikSempit, "dampak turunan dan titik sempit tersedia");
  assert.equal(r.titikSempit!.tahapAwalId, "tahap_1", "titik sempit awal templat kosong");
  assert.ok(a.biayaPerWargaTerlayaniRpJuta! > 0);
});

test("proyek kustom deterministik, tambah lalu hapus = keadaan awal, dan lolos JSON bolak-balik (proyek + templat) dengan hasil identik", () => {
  const w = padat(), ctx = buatKonteks(w), p = pasang(w, buatKustom());
  const s0 = skn([]), s1 = { ...s0, proyek: [...s0.proyek, p] }, s2 = { ...s1, proyek: s1.proyek.filter(x => x.id !== p.id) };
  assert.deepEqual(ringkasanProyek(ctx, s1, "k1"), ringkasanProyek(buatKonteks(w), s1, "k1"), "deterministik antar konteks baru");
  assert.deepEqual(simulasi(ctx, s2), simulasi(ctx, s0), "tambah lalu hapus kembali ke keadaan awal (akses)");
  assert.deepEqual(hasilLogistik(ctx, s2, "dasar", { sampel: 30 }), hasilLogistik(ctx, s0, "dasar", { sampel: 30 }), "tambah lalu hapus kembali ke keadaan awal (logistik)");
  assert.notDeepEqual(akhir(simulasi(ctx, s1)), akhir(simulasi(ctx, s0)), "proyek yang terpasang memang mengubah hasil");
  assert.equal(hasilLogistik(ctx, s0, "dasar", { sampel: 30 }).sistem.length, 0);
  // JSON bolak-balik: proyek (termasuk salinan templat) tersimpan dan terbaca kembali tanpa daftar templat sesi
  const p2: Project = JSON.parse(JSON.stringify(p));
  assert.equal(JSON.stringify(p2), JSON.stringify(p), "JSON stabil (kunci bernilai undefined memang tidak ikut tersimpan)"); assert.equal(validasiTemplat(p2.umum!.templatKustom!).ok, true);
  assert.equal(tandaTemplat(p2.umum!.templatKustom!), tandaTemplat(p.umum!.templatKustom!), "tanda templat sama setelah bolak-balik");
  assert.equal(cekProyek(ctx, s0, p2).ok, true);
  assert.deepEqual(ringkasanProyek(buatKonteks(w), { ...s0, proyek: [p2] }, "k1"), ringkasanProyek(ctx, s1, "k1"), "hasil sama dari proyek yang dimuat ulang");
  const lagi = keProject(keProyekUmum(p)!);
  assert.deepEqual(lagi.umum!.templatKustom, p.umum!.templatKustom, "Project → ProyekUmum → Project mempertahankan templat");
});

// ---- templat cacat ditolak dengan alasan jelas --------------------------------------------------------------------------------------------------------------------------------------

const CACAT: Array<{ nama: string; ubah: (t: TemplatProyek) => void; galat: RegExp }> = [
  { nama: "tanpa biaya (biaya per satuan 0)", ubah: t => { t.aksi[0].biayaPerSatuan = rentangNb(0, 0, 0); }, galat: /harus > 0 pada seluruh rentang/ },
  { nama: "biaya per satuan bisa nol di ujung rendah rentang", ubah: t => { t.aksi[0].biayaPerSatuan = rentangNb(0, 1, 2); }, galat: /harus > 0 pada seluruh rentang/ },
  { nama: "tanpa tahap kapasitas", ubah: t => { t.tahap = []; }, galat: /≥ 1 tahap/ },
  { nama: "tanpa aksi", ubah: t => { t.aksi = []; }, galat: /≥ 1 aksi/ },
  { nama: "besaran bawaan 0", ubah: t => { t.aksi[0].besaranMin = 0; t.aksi[0].besaranBawaan = 0; }, galat: /besaranBawaan harus > 0/ },
  { nama: "batas besaran terbalik", ubah: t => { t.aksi[0].besaranMin = 50; t.aksi[0].besaranMaks = 10; }, galat: /batas besaran tidak sah/ },
  { nama: "tanpa umur ekonomis", ubah: t => { delete (t as Partial<TemplatProyek>).umurEkonomisTahun; }, galat: /umurEkonomisTahun: tidak ada/ },
  { nama: "umur ekonomis di atas batas", ubah: t => { t.umurEkonomisTahun = rentangNb(30, 60, 90); }, galat: /antara 1 dan 50/ },
  { nama: "permintaan awal 0", ubah: t => { t.permintaan.awal = rentangNb(0, 0, 0); }, galat: /permintaan\.awal/ },
  { nama: "biaya pengguna per satuan 0", ubah: t => { t.biaya.dasarPerSatuanRpRibu = rentangNb(0, 0, 0); }, galat: /biaya\.dasarPerSatuanRpRibu/ },
  { nama: "aksi menunjuk tahap yang tidak ada", ubah: t => { t.aksi[0].tahapSasaran = "tidak_ada"; }, galat: /tahapSasaran "tidak_ada"/ },
  { nama: "angka asumsi tanpa rentang", ubah: t => { t.opexRasio = { ...t.opexRasio, rentang: { rendah: 0.05, dasar: 0.05, tinggi: 0.05 } }; }, galat: /asumsi wajib berrentang/ },
];

test("validasiTemplat menolak templat tanpa biaya, tanpa tahap, besaran ≤ 0, tanpa umur ekonomis, dan cacat lain dengan galat spesifik", () => {
  assert.equal(validasiTemplat(buatKustom()).ok, true);
  for (const c of CACAT) {
    const v = validasiTemplat(buatKustom(100, c.ubah));
    assert.equal(v.ok, false, c.nama);
    assert.ok(v.galat.some(g => c.galat.test(g)), `${c.nama}: galat yang didapat ${v.galat.join(" | ")}`);
  }
});

test("cekProyek menolak proyek yang membawa templat cacat (alasan jelas), tidak jatuh diam-diam ke templat katalog, dan mesin tak melempar galat", () => {
  const w = padat(), ctx = buatKonteks(w);
  for (const c of CACAT) {
    const rusak = buatKustom(100, c.ubah), dasar = pasang(w, buatKustom());
    const p: Project = { ...dasar, umum: { ...dasar.umum!, templatKustom: rusak } };
    const masalah = masalahTemplatKustom(p.umum);
    assert.ok(masalah && /belum sah/.test(masalah), `${c.nama}: ${masalah}`);
    const cek = cekProyek(ctx, skn([]), p);
    assert.equal(cek.ok, false, c.nama);
    assert.ok(cek.alasan.some(a => /Templat kustom .* belum sah/.test(a) && /Perbaiki templat/.test(a)), `${c.nama}: ${cek.alasan.join(" | ")}`);
    assert.doesNotThrow(() => hasilLogistik(ctx, skn([p]), "dasar", { sampel: 20 }), c.nama);
    assert.doesNotThrow(() => ringkasanProyek(ctx, skn([p]), "k1", { sampel: 20 }), c.nama);
  }
  // templat cacat berid katalog (salinan "pelabuhan" tanpa tahap): ditolak, bukan diganti templat pelabuhan bawaan
  const asli = buatProyekLogistik({ templatId: "pelabuhan", aksiId: "pengerukan_alur", mulai: 2027, lon: 110.2874144, lat: -6.9182483, id: "pel" });
  assert.equal(cekProyek(ctx, skn([]), asli).ok, true);
  const rusak = { ...structuredClone(templatKustomKosong("pelabuhan", "Salinan rusak")), tahap: [] };
  const palsu: Project = { ...asli, umum: { ...asli.umum!, templatKustom: rusak } };
  assert.equal(cekProyek(ctx, skn([]), palsu).ok, false, "salinan cacat tidak boleh lolos dengan memakai templat katalog bersama id");
  // id salinan tidak cocok dengan templatId, dan nilai bukan objek
  const tidakCocok: Project = { ...asli, umum: { ...asli.umum!, templatKustom: buatKustom(100, undefined, "lain_lagi") } };
  assert.match(masalahTemplatKustom(tidakCocok.umum)!, /tidak cocok dengan templatId/); assert.equal(cekProyek(ctx, skn([]), tidakCocok).ok, false);
  const bukanObjek: Project = { ...asli, umum: { ...asli.umum!, templatKustom: "teks" as unknown as TemplatProyek } };
  assert.match(masalahTemplatKustom(bukanObjek.umum)!, /bukan objek/); assert.equal(cekProyek(ctx, skn([]), bukanObjek).ok, false);
});

test("proyek lama tanpa salinan templat: ditolak dengan pesan yang menyebut kedua jalan keluar, dan tetap dapat dihitung bila daftar templat sesi disediakan (kompatibel mundur)", () => {
  const w = padat(), ctx = buatKonteks(w), t = buatKustom();
  const p = pasang(w, t);
  const { templatKustom: _salinan, ...umumTanpa } = p.umum!;
  const lama: Project = { ...p, umum: umumTanpa };
  const cek = cekProyek(ctx, skn([]), lama);
  assert.equal(cek.ok, false); assert.ok(cek.alasan.some(a => /templat yang dikenal/.test(a) && /umum\.templatKustom/.test(a)), cek.alasan.join(" | "));
  const tanpaDaftar = hasilLogistik(ctx, skn([lama]), "dasar", { sampel: 20 });
  assert.equal(tanpaDaftar.sistem.length, 0); assert.ok(tanpaDaftar.catatan.some(c => /tidak dikenal/.test(c)), "diabaikan dengan catatan, tanpa galat");
  const denganDaftar = hasilLogistik(ctx, skn([lama]), "dasar", { sampel: 20, templatTambahan: [t] });
  assert.equal(denganDaftar.sistem.length, 1); assert.equal(denganDaftar.sistem[0].templatId, "kustom_uji");
  assert.equal(templatDariUmum(lama.umum), undefined); assert.equal(templatDariUmum(lama.umum, [t]), t);
});

test("kunci cache memuat isi templat: id sama beda isi tidak berbagi hasil, templat yang sama menghasilkan keadaan yang sama", () => {
  const w = padat(), ctx = buatKonteks(w);
  const a = buatKustom(100), b = buatKustom(1000);
  assert.notEqual(tandaTemplat(a), tandaTemplat(b)); assert.equal(tandaTemplat(a), tandaTemplat(structuredClone(a)), "isi sama ⇒ tanda sama walau objek berbeda");
  assert.equal(tandaTemplat(a).split("#")[0], "kustom_uji");
  const ta = simulasi(ctx, skn([pasang(w, a)])), tb = simulasi(ctx, skn([pasang(w, b)])), ta2 = simulasi(ctx, skn([pasang(w, buatKustom(100))]));
  assert.ok(akhir(tb) > akhir(ta) + 1000, `faktor kapasitas 10× lebih besar memberi layanan jauh lebih banyak: ${akhir(ta)} vs ${akhir(tb)}`);
  assert.equal(akhir(ta2), akhir(ta), "templat berisi sama ⇒ hasil sama"); assert.deepEqual(ta2.tahun[ta2.tahun.length - 1], ta.tahun[ta.tahun.length - 1]);
  assert.notEqual(ringkasanProyek(ctx, skn([pasang(w, a)]), "k1")!.ringkasanKeputusan.akses!.dTerlayani, ringkasanProyek(ctx, skn([pasang(w, b)]), "k1")!.ringkasanKeputusan.akses!.dTerlayani);
});

// ---- B1 dan B3: batas anggaran tahunan -------------------------------------------------------------------------------------------------------------------------------------------------------

test("anggaran (mutan B1: tepat di batas dianggap melanggar): belanja tepat sama dengan batas tahunan DITERIMA; sedikit di atas batas DITOLAK; selisih di bawah toleransi pembulatan 1e-9 bukan pelanggaran", () => {
  const w = padat(), ctx = buatKonteks(w), t = buatKustom();
  const p0 = pasang(w, t), p: Project = { ...p0, biayaRpMiliar: 10, tahunBangun: 1 };
  const dengan = (batas: number) => cekProyek(ctx, { ...skn([]), anggaranTahunanRpMiliar: batas }, p);
  // konstruksi Rp10 miliar seluruhnya pada 2027 (lama bangun 1 tahun); biaya operasi sejak 2028 jauh lebih kecil ⇒ tahun terpadat 2027 dengan belanja tepat 10
  const tepat = dengan(10);
  assert.equal(tepat.ok, true, tepat.ringkas); assert.equal(tepat.pelanggaran.length, 0);
  const kurang = dengan(10 - 1e-6);
  assert.equal(kurang.ok, false); assert.equal(kurang.pelanggaran.length, 1); assert.equal(kurang.pelanggaran[0].tahun, 2027);
  assert.ok(dekat(kurang.pelanggaran[0].terpakai, 10, 1e-12) && dekat(kurang.pelanggaran[0].selisih, 1e-6, 1e-9));
  assert.equal(dengan(10 - 5e-10).ok, true, "selisih 5e-10 di bawah toleransi pembulatan");
  assert.equal(dengan(10.5).ok, true);
});

test("anggaran (mutan B3: tahun mulai terakhir yang layak dilewati): saran tahun mulai mencakup tahun terakhir yang masih beroperasi di dalam horizon; mulai + lama bangun = tahun terakhir diterima, satu tahun lebih lambat ditolak", () => {
  const w = padat(), ctx = buatKonteks(w), t = buatKustom(), p0 = pasang(w, t);
  const buat = (mulai: number): Project => ({ ...p0, mulai, biayaRpMiliar: 50, tahunBangun: 1 });
  // 2026–2030; anggaran Rp1 miliar per tahun sampai 2028, Rp100 miliar sejak 2029 ⇒ satu-satunya tahun mulai yang muat Rp50 miliar adalah 2029 (beroperasi 2030 = tahun terakhir)
  const scn5: Scenario = { ...skenarioKosong(2026, 5), anggaranTahunanRpMiliar: { 2026: 1, 2029: 100 } };
  const c = cekProyek(ctx, scn5, buat(2027));
  assert.equal(c.ok, false); assert.equal(c.pelanggaran[0].saranMulai, 2029, "saran = tahun mulai terakhir yang masih beroperasi di dalam horizon");
  assert.match(c.solusi ?? "", /Tahun mulai paling awal yang layak: 2029/);
  assert.equal(cekProyek(ctx, scn5, buat(2029)).ok, true, "mulai 2029 + 1 tahun ⇒ beroperasi 2030 = tahun terakhir horizon: diterima");
  const luar = cekProyek(ctx, scn5, buat(2030));
  assert.equal(luar.ok, false, "mulai 2030 baru beroperasi 2031, di luar horizon: ditolak"); assert.match(luar.alasan.join(" "), /mulai beroperasi di dalam horizon/);
});
