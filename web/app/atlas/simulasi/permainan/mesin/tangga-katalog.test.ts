// Uji KATALOG BAWAAN: pemasangan bawaan tiap jenis proyek (aksi pertama, ukuran bawaan) harus menyasar titik sempit awal dan menaikkan layanan, dan setiap angka nol harus punya sebab tertulis yang
// selaras dengan kalimat titik sempit. Temuan peninjau UI: kesepuluh pemasangan bawaan "Belum layak" (rasio 0,00–0,56), sering ΔΦ = 0 karena aksi bawaan bukan titik sempit awal dan manfaat Rp0
// tanpa penjelasan. Uji ini TIDAK mengunci status keputusan (itu hasil angka tak bersumber dan boleh berubah bila data masuk); ia mengunci sifat yang harus benar: sasaran, ukuran, kejujuran label, sebab nol.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AksiTemplat, MasukanSistem, ProyekUmum, TemplatProyek } from "./dampak-tipe.ts";
import { hasilSistem } from "./hasil-sistem.ts";
import { AMBANG_PANGSA_TERPAKAI, pangsaKapasitasTerpakai } from "./ketidakpastian.ts";
import { biayaBawaan, operasiMulai, simulasiSistem, ambilSkenario } from "./proyek-umum.ts";
import { buatKonteks } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import type { Project, World, Zone } from "./jenis.ts";
import { buatProyekLogistik, daftarTemplat } from "./logistik.ts";
import { cariTemplat } from "./templat-proyek.ts";
import { ringkasanProyek } from "./ringkasan-proyek.ts";
import { ukuranBerguna } from "./usulan.ts";

const M: MasukanSistem = { tahunAwal: 2026, horizon: 14, skenario: "dasar" };
const DUNIA = { zones: [] as Zone[] };
const padat = (): World => { const w = duniaMini(); return { ...w, zones: w.zones.map((z: Zone) => ({ ...z, penduduk: z.penduduk * 40 })) }; };
const KAPASITAS = daftarTemplat().filter(t => t.arketipe !== "ruas_jaringan");

/** proyek pada pengaturan BAWAAN katalog untuk aksi yang disebut (aksi pertama bila tidak disebut), mulai 2027 seperti formulir katalog */
function bawaan(t: TemplatProyek, aksiId: string = t.aksi[0].id, over: Partial<ProyekUmum> = {}): ProyekUmum {
  const a = t.aksi.find(x => x.id === aksiId) as AksiTemplat, b = biayaBawaan(t, a.id, a.besaranBawaan);
  return { id: "p", nama: a.label, templatId: t.id, aksiId: a.id, besaran: a.besaranBawaan, biayaMiliar: b.miliar, statusBiaya: b.status, tahunMulai: 2027, durasiTahun: a.durasiBawaanTahun, lon: t.lokasiBawaan?.lon ?? 110.1, lat: t.lokasiBawaan?.lat ?? -7.0, ...over };
}
const tahunPenuh = (t: TemplatProyek, p: ProyekUmum) => Math.min(M.horizon - 1, operasiMulai(p) + t.waktu.rampaTahun + 1 - M.tahunAwal);

test("aksi pertama tiap templat katalog menyasar titik sempit AWAL dan ukuran bawaannya menaikkan kapasitas sistem (bukan penambahan yang menganggur)", () => {
  assert.equal(KAPASITAS.length, 9, "semua templat kecuali ruas jaringan");
  for (const t of KAPASITAS) {
    const p = bawaan(t), a = t.aksi[0], ambil = ambilSkenario("dasar");
    const tanpa = simulasiSistem(t, [], M, ambil), dengan = simulasiSistem(t, [p], M, ambil), i = tahunPenuh(t, p);
    assert.equal(tanpa[i].titikSempit, a.tahapSasaran, `${t.id}: aksi bawaan "${a.id}" harus menyasar titik sempit awal (${tanpa[i].titikSempit})`);
    assert.ok(dengan[i].kapasitasSistem > tanpa[i].kapasitasSistem * 1.0001, `${t.id}: pemasangan bawaan menaikkan kapasitas sistem (${tanpa[i].kapasitasSistem} → ${dengan[i].kapasitasSistem})`);
    const h = hasilSistem(DUNIA, t, [p], M, { sampel: 30, benih: 1 });
    assert.equal(h.keputusan.peringatanTitikSempit, null, `${t.id}: pemasangan bawaan tidak memicu peringatan "bukan titik sempit"`);
  }
  // ruas jaringan: aksi bawaan bekerja lewat kecepatan, bukan kapasitas tahap; tidak pernah diperingatkan sebagai "bukan titik sempit" (peringatan yang dulu berbunyi "menambah Ruas jalan, tetapi titik sempit di Ruas jalan")
  const jalan = cariTemplat("jalan_jembatan")!, hj = hasilSistem(DUNIA, jalan, [bawaan(jalan)], M, { sampel: 30, benih: 1 });
  assert.equal(hj.keputusan.peringatanTitikSempit, null);
  assert.ok(hj.keputusan.alasan.every(a => !/menambah Ruas jalan, tetapi/.test(a)), hj.keputusan.alasan.join(" | "));
});

test("ukuran bawaan aksi pertama: tidak lebih kecil dari ukuran berguna (menutup kesenjangan ke titik sempit berikutnya), dan tak terlalu besar kecuali rancangan studi kelayakan bersumber", () => {
  for (const t of KAPASITAS) {
    const a = t.aksi[0], u = ukuranBerguna(t, a);
    if (t.id === "kustom") continue; // penampung kosong: angkanya sengaja netral dan dinyatakan "tak bermakna sebelum diisi"
    assert.ok(u !== null && u > 0, `${t.id}: ukuran berguna terdefinisi`);
    assert.ok(a.besaranBawaan >= (u as number) - 1e-9, `${t.id}: ukuran bawaan ${a.besaranBawaan} ≥ ukuran berguna ${u}`);
    const terpakai = pangsaKapasitasTerpakai(t, [bawaan(t)], M);
    assert.ok(terpakai !== null && terpakai.pangsa > 0, `${t.id}: ada kapasitas yang terpakai`);
    if (t.id === "pelabuhan") {
      // ukuran bawaan pelabuhan = rancangan studi kelayakan bersumber (4,25 km alur); tahap lain (lapangan penumpukan) menahan sehingga sebagian besar kapasitas menganggur, dan keputusan HARUS mengatakannya
      assert.ok(terpakai!.pangsa < AMBANG_PANGSA_TERPAKAI, `pelabuhan: pangsa terpakai ${terpakai!.pangsa}`);
      const h = hasilSistem(DUNIA, t, [bawaan(t)], M, { sampel: 30, benih: 1 });
      assert.ok(h.keputusan.pangsaKapasitasTerpakai !== null && h.keputusan.pangsaKapasitasTerpakai < AMBANG_PANGSA_TERPAKAI);
      assert.ok(h.keputusan.alasan.some(x => /^Hanya \d+% kapasitas yang ditambahkan pada Alur dan kolam benar-benar menaikkan layanan: Lapangan penumpukan membatasi sistem/.test(x)), h.keputusan.alasan.join(" | "));
    } else assert.ok(terpakai!.pangsa > 0.4, `${t.id}: ukuran bawaan tak boleh menganggurkan lebih dari 60% kapasitas tambahan (terpakai ${terpakai!.pangsa})`);
  }
});

test("pemasangan bawaan: keputusan terhitung, dilabeli jujur (keyakinan data tak pernah tinggi untuk angka tak bersumber), dengan alasan tertulis dan syarat bila bersyarat", () => {
  const tampak = new Set<string>();
  for (const t of daftarTemplat()) {
    const p = bawaan(t, t.aksi[0].id, t.arketipe === "ruas_jaringan" ? { besaran: t.aksi[0].besaranBawaan } : {});
    const h = hasilSistem(DUNIA, t, [p], M, { sampel: 80, benih: 7 }), k = h.keputusan;
    tampak.add(k.rekomendasi);
    assert.ok(["belum_layak", "layak_bersyarat", "layak"].includes(k.rekomendasi), `${t.id}: ${k.rekomendasi} (data_kurang hanya bila tak dapat dihitung)`);
    assert.notEqual(k.keyakinanData, "tinggi", `${t.id}: angka tak bersumber tak boleh berkeyakinan tinggi`);
    assert.ok(k.alasan.length >= 3 && /asumsi/.test(k.alasan[2]), `${t.id}: ${k.alasan[2]}`);
    assert.equal(k.horizonDariUmurEkonomis, true); assert.equal(k.umurEkonomis.rentang.dasar, t.umurEkonomisTahun.rentang.dasar);
    assert.ok(k.horizonEkonomiTahun > t.umurEkonomisTahun.rentang.dasar && k.horizonEkonomiTahun <= 60, `${t.id}: horizon ${k.horizonEkonomiTahun} = jeda sampai operasi + umur ekonomis`);
    if (k.rekomendasi === "layak_bersyarat") {
      assert.ok(k.kondisi, `${t.id}: layak bersyarat wajib membawa syarat tertulis`);
      assert.ok(/\d+%/.test(k.kondisi!.kalimat) && k.kondisi!.peluangSyarat > 0 && k.kondisi!.peluangSyarat < 1, `${t.id}: ${k.kondisi!.kalimat}`);
    }
    assert.ok(k.peluangRasioMinSatu >= 0 && k.peluangRasioMinSatu <= 1);
    assert.ok(k.rasioManfaatBiaya.p10 <= k.rasioManfaatBiaya.p50 && k.rasioManfaatBiaya.p50 <= k.rasioManfaatBiaya.p90);
    assert.ok(k.rasioManfaatBiayaH10.p50 >= 0);
  }
  assert.ok(tampak.size >= 2, `tangga keputusan tidak boleh runtuh ke satu anak tangga untuk seluruh katalog: ${[...tampak].join(", ")}`);
});

// ---- sebab nol -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

test("sebabNol lengkap dan tepat: indikator nol SEPANJANG tahun tampilan punya entri, indikator berisi tidak; untuk semua templat dan semua aksi katalog", () => {
  let nol = 0, berisi = 0;
  for (const t of daftarTemplat()) for (const a of t.aksi) {
    const h = hasilSistem(DUNIA, t, [bawaan(t, a.id)], M, { sampel: 10, benih: 1 });
    for (const m of h.dampak.meta) {
      const deret = h.dampak.selisih[m.id];
      if (!deret) continue;
      const adaNol = deret.every(v => Math.abs(v) < 1e-9);
      if (adaNol) nol++; else berisi++;
      if (m.id === "manfaat_pengguna" || t.dampakTurunan.some(k => k.id === m.id)) assert.equal(m.id in h.sebabNol, adaNol, `${t.id}/${a.id}/${m.id}: entri sebabNol harus ada tepat bila deret nol`);
    }
    for (const [id, s] of Object.entries(h.sebabNol)) {
      assert.ok(s.kalimat.length > 20, `${t.id}/${a.id}/${id}`);
      assert.ok(["kapasitas_tak_berubah", "kapasitas_tak_terpakai", "biaya_di_atas_alternatif", "bergantung_kanal_nol", "koefisien_nol", "tanpa_penyebab"].includes(s.kode), s.kode);
    }
  }
  assert.ok(nol > 0 && berisi > 0, `kedua sisi teruji (nol ${nol}, berisi ${berisi})`);
  // tanpa proyek: tak ada yang perlu dijelaskan
  assert.deepEqual(hasilSistem(DUNIA, cariTemplat("pelabuhan")!, [], M, { sampel: 10 }).sebabNol, {});
});

test("sebabNol selaras dengan titik sempit: aksi yang bukan titik sempit ⇒ 'kapasitas_tak_berubah' menyebut titik sempit yang sama; biaya di atas alternatif ⇒ sebab biaya, tanpa tuduhan titik sempit", () => {
  const w = padat(), ctx = buatKonteks(w);
  const ringkas = (templatId: string, aksiId: string) => {
    const p = buatProyekLogistik({ templatId, aksiId, mulai: 2027, id: "p", lon: w.zones[7].lon, lat: w.zones[7].lat });
    return ringkasanProyek(ctx, { ...skenarioKosong(2026, 14, 4000), proyek: [p as Project] }, "p", { sampel: 20, sampelTemplat: 20 })!;
  };
  // aksi yang BUKAN titik sempit awal pada empat jenis: kapasitas tak berubah, tahap yang disebut sebab = titik sempit pada kalimat titikSempit
  for (const [tid, aid] of [["pelabuhan", "perluasan_dermaga"], ["bandara", "perpanjang_landasan"], ["kawasan_industri", "matangkan_kavling"], ["air_bersih", "tambah_sumber"]] as const) {
    const r = ringkas(tid, aid), ts = r.titikSempit!;
    assert.equal(ts.sasaranAdalahTitikSempit, false, `${tid}/${aid}`);
    assert.ok(ts.tahapAwalId !== ts.tahapSasaranId, `${tid}/${aid}: titik sempit awal bukan sasaran`);
    const s = r.sebabNol!.manfaat_pengguna;
    assert.equal(s.kode, "kapasitas_tak_berubah", `${tid}/${aid}: ${s.kalimat}`);
    assert.ok(s.kalimat.includes(ts.tahapAwalLabel), `${tid}/${aid}: kalimat sebab "${s.kalimat}" menyebut titik sempit "${ts.tahapAwalLabel}"`);
    assert.ok(ts.kalimat.includes(ts.tahapLabel) && ts.kalimat.toLowerCase().includes(ts.tahapSasaranLabel!.toLowerCase()), ts.kalimat);
    assert.ok(r.peringatanTitikSempit && r.peringatanTitikSempit.includes(ts.tahapLabel), `${tid}/${aid}: peringatan menyebut ${ts.tahapLabel}`);
    assert.equal(r.ringkasanKeputusan.rekomendasi, "belum_layak", `${tid}/${aid}`);
    assert.ok(Object.values(r.sebabNol!).every(x => x.kode === "kapasitas_tak_berubah" || x.kode === "bergantung_kanal_nol"), `${tid}/${aid}: kanal turunan mewarisi sebab`);
  }
  // pelabuhan bawaan: alur ADALAH titik sempit awal, tetapi biaya per satuan tetap di atas biaya alternatif ⇒ manfaat pengguna nol karena biaya, bukan karena titik sempit
  const pel = ringkas("pelabuhan", "pengerukan_alur"), ts = pel.titikSempit!;
  assert.equal(ts.sasaranAdalahTitikSempit, true); assert.equal(ts.tahapAwalId, "alur"); assert.equal(pel.peringatanTitikSempit, null);
  assert.equal(pel.sebabNol!.manfaat_pengguna.kode, "biaya_di_atas_alternatif");
  assert.match(pel.sebabNol!.manfaat_pengguna.kalimat, /tetap di atas biaya alternatif/);
  assert.ok(pel.ringkasanKeputusan.alasan.some(a => /tetap di atas biaya alternatif/.test(a)), "alasan keputusan memuat sebab nol yang sama");
  assert.equal(pel.sebabNol!.penghematan_logistik.kode, "biaya_di_atas_alternatif"); assert.equal(pel.sebabNol!.investasi_industri.kode, "bergantung_kanal_nol");
  assert.match(pel.sebabNol!.pdrb_tambahan.kalimat, /^Dihitung dari "Investasi industri tertarik" yang bernilai nol/);
  // pemasangan bawaan yang berisi: tak ada indikator nol, titik sempit pindah ke tahap berikutnya dan kalimatnya menyebut kedua tahap
  const rs = ringkas("rumah_sakit", "tambah_tempat_tidur");
  assert.deepEqual(rs.sebabNol, {}); assert.equal(rs.titikSempit!.sasaranAdalahTitikSempit, true); assert.equal(rs.titikSempit!.tahapAwalId, "tempat_tidur");
  assert.notEqual(rs.titikSempit!.tahapId, "tempat_tidur", "setelah proyek, pembatas pindah");
  assert.ok(rs.titikSempit!.kalimat.includes(rs.titikSempit!.tahapAwalLabel) && rs.titikSempit!.kalimat.includes(rs.titikSempit!.tahapLabel), rs.titikSempit!.kalimat);
});
