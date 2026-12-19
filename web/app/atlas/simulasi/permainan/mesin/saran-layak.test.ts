// Uji SARAN AGAR LAYAK (E1-c): `saranAgarLayak` menghitung ulang keputusan dengan mengubah tuas (biaya, permintaan, perbesar proyek, aksi pendamping, kombinasi) dan hanya melaporkan langkah yang BENAR-BENAR
// menaikkan vonis. Invarian utama: bila langkah "layak" diterapkan pada SALINAN skenario, kartu keputusan (ringkasanProyek pada jumlah simulasi yang sama) benar-benar memberi peluang ≥ ambang dan vonis yang tertulis.
// Empat kasus katalog bawaan (dunia Kendal): pelabuhan/pengerukan_alur, rumah_sakit/tambah_tempat_tidur, pasar_rakyat/tambah_lapak, bandara/perluas_terminal_bandara.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks } from "./simulasi.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { ringkasanProyek } from "./ringkasan-proyek.ts";
import { hasilSistem, masukanProyek } from "./hasil-sistem.ts";
import { keProyekUmum } from "./konversi.ts";
import { TEMPLAT_BANDARA, daftarTemplat, templatDariUmum } from "./templat-proyek.ts";
import { AMBANG_PELUANG_BELUM, AMBANG_PELUANG_LAYAK } from "./ketidakpastian.ts";
import { SAMPEL_PENGESAHAN, kalimatPerbesar, saranAgarLayak, ukuranAksi } from "./saran-layak.ts";
import type { SaranLayak } from "./saran-dampak-tipe.ts";
import type { Project } from "./jenis.ts";

const world = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(world);
const zmax = [...world.zones].sort((a, b) => b.penduduk - a.penduduk || a.id.localeCompare(b.id))[0];
const scn = (proyek: Project[]) => ({ proyek, anggaranTahunanRpMiliar: 100_000, moda: "motor" as const, tahunAwal: 2026, horizon: 10 });
const lokasi = (tid: string) => daftarTemplat().find(x => x.id === tid)!.lokasiBawaan ?? { lon: zmax.lon, lat: zmax.lat };
const bangun = (tid: string, aid: string, id = "u"): Project => { const l = lokasi(tid); return buatProyekLogistik({ templatId: tid, aksiId: aid, mulai: 2027, id, lon: l.lon, lat: l.lat }); };

/** istilah yang tak boleh muncul pada kalimat awam kartu (daftar koordinator) */
const TERLARANG = /Φ|\bp10\b|\bp90\b|ENPV|BCR|rasio manfaat|skenario|horizon|lensa|Monte Carlo/i;
const semuaTeks = (s: SaranLayak) => [s.ringkas, s.alasanTakAdaJalan ?? "", ...s.langkah.flatMap(l => [l.judul, l.kalimat, l.catatan ?? ""])].join("\n");

/** pola yang ditolak: besaran dan satuan berdempet ("3 1.000 m²", "2 100 m²"), temuan uji kontrak */
const BERDEMPET = /\d+ \d{1,3}(\.\d{3})* ?(m²|ha|stand|bay|tim|orang)/;
const kataPertama = (s: string) => (s.trim().split(/\s+/)[0] ?? "").toLowerCase().replace(/[^\p{L}\d]/gu, "");
const jumlahKalimat = (s: string) => s.trim().split(/(?<=[.!?])\s+(?=[A-ZÀ-Þ])/).length;
/**
 * Aturan bahasa kartu (koordinator, 13 Des): kartu menampilkan "judul: kalimat", jadi judul pendek dan kalimat tidak boleh mengulang kata pembuka judul ("Kerjakan bersama pekerjaan lain: Lakukan bersama: ..."),
 * tidak boleh ada titik dua kedua di dalam judul atau kalimat, alasan "tak ada jalan" paling banyak tiga kalimat, dan besaran tak boleh berdempet dengan satuan berawalan angka ("3 1.000 m²").
 */
function cekBahasa(nama: string, s: SaranLayak) {
  const semua = semuaTeks(s);
  assert.equal(BERDEMPET.test(semua), false, `${nama}: besaran dan satuan berdempet: ${semua.match(BERDEMPET)}`);
  assert.ok((s.ringkas.match(/:/g) ?? []).length <= 1, `${nama}: ringkas tanpa titik dua ganda: "${s.ringkas}"`);
  if (s.alasanTakAdaJalan !== null) {
    assert.ok(jumlahKalimat(s.alasanTakAdaJalan) <= 3, `${nama}: alasan paling banyak 3 kalimat (kini ${jumlahKalimat(s.alasanTakAdaJalan)}): "${s.alasanTakAdaJalan}"`);
    assert.equal(/:/.test(s.alasanTakAdaJalan), false, `${nama}: alasan tanpa titik dua: "${s.alasanTakAdaJalan}"`);
  }
  for (const l of s.langkah) {
    assert.equal(/:/.test(l.judul) || /:/.test(l.kalimat), false, `${nama}/${l.tuas}: "judul: kalimat" hanya boleh punya satu titik dua (judul "${l.judul}", kalimat "${l.kalimat.slice(0, 80)}")`);
    assert.notEqual(kataPertama(l.kalimat), kataPertama(l.judul), `${nama}/${l.tuas}: kalimat mengulang kata pembuka judul ("${l.judul}" / "${l.kalimat.slice(0, 60)}")`);
    assert.ok(!l.kalimat.toLowerCase().startsWith(l.judul.toLowerCase()), `${nama}/${l.tuas}: kalimat diawali seluruh judul`);
    assert.ok(l.judul.length <= 40, `${nama}/${l.tuas}: judul pendek (${l.judul.length} karakter)`);
  }
}

/** invarian yang berlaku untuk SEMUA hasil: bentuk, kejujuran, bahasa awam, dan langkah biaya yang diterapkan pada salinan skenario */
function cekUmum(nama: string, p: Project, s: SaranLayak) {
  cekBahasa(nama, s);
  assert.ok(s.langkah.length <= 4, `${nama}: paling banyak empat langkah`);
  assert.ok(s.sampel >= SAMPEL_PENGESAHAN, `${nama}: langkah disahkan pada sedikitnya ${SAMPEL_PENGESAHAN} simulasi`);
  assert.ok(s.ringkas.length > 20, `${nama}: ringkas satu kalimat awam`);
  if (s.adaJalan) assert.ok(s.langkah.some(l => l.hasil === "layak" || l.hasil === "layak_bersyarat"), `${nama}: adaJalan berarti ada langkah yang menaikkan vonis`);
  else assert.ok(s.alasanTakAdaJalan && s.alasanTakAdaJalan.length > 40, `${nama}: tanpa jalan wajib beralasan awam`);
  assert.equal(TERLARANG.test(semuaTeks(s)), false, `${nama}: tanpa istilah terlarang: ${semuaTeks(s).match(TERLARANG)}`);
  assert.equal(/\d\.\d{1,2}(?!\d)/.test(semuaTeks(s)), false, `${nama}: angka berformat Indonesia (koma desimal, titik ribuan)`);
  for (const l of s.langkah) {
    assert.ok(l.kalimat.length > 20 && l.judul.length > 3, `${nama}/${l.tuas}: kalimat dan judul terisi`);
    assert.ok(l.peluang !== null && l.peluang >= 0 && l.peluang <= 1, `${nama}/${l.tuas}: peluang 0–1`);
    if (l.hasil === "layak") assert.ok(l.peluang! >= AMBANG_PELUANG_LAYAK, `${nama}/${l.tuas}: langkah layak berpeluang ≥ ambang layak`);
    if (l.hasil === "layak_bersyarat") assert.ok(l.peluang! >= AMBANG_PELUANG_BELUM, `${nama}/${l.tuas}: langkah layak bersyarat berpeluang ≥ ambang belum layak`);
    if (l.tuas === "biaya" && (l.hasil === "layak" || l.hasil === "layak_bersyarat")) {
      // salinan skenario dengan biaya = target: kartu keputusan benar-benar memberi vonis dan peluang yang tertulis
      const k = ringkasanProyek(ctx, scn([{ ...p, biayaRpMiliar: l.nilaiTarget! }]), p.id, { sampel: s.sampel })!.ringkasanKeputusan;
      if (l.hasil === "layak") { assert.equal(k.rekomendasi, "layak", `${nama}: biaya ${l.nilaiTarget} ⇒ kartu layak`); assert.ok(k.peluangRasioMinSatu >= AMBANG_PELUANG_LAYAK, `${nama}: peluang kartu ≥ ambang layak`); }
      else { assert.notEqual(k.rekomendasi, "belum_layak", `${nama}: biaya ${l.nilaiTarget} ⇒ kartu sedikitnya layak bersyarat`); assert.ok(k.peluangRasioMinSatu >= AMBANG_PELUANG_BELUM); }
      assert.ok(Math.abs(k.peluangRasioMinSatu - l.peluang!) < 1e-9, `${nama}: peluang langkah = peluang kartu pada salinan skenario (simulasi yang sama)`);
      assert.ok(l.nilaiTarget! < l.nilaiKini!, `${nama}: biaya target lebih kecil dari biaya kini`);
    }
  }
}

test("pelabuhan/pengerukan_alur (kartu 'Belum layak'): tidak ada langkah realistis; sebab dijelaskan jujur (biaya pengguna di atas jalur alternatif, BUKAN muatan); satu-satunya cara hitung (biaya turun >90%) ditandai berat", () => {
  const p = bangun("pelabuhan", "pengerukan_alur");
  assert.equal(ringkasanProyek(ctx, scn([p]), "u", { sampel: 400 })!.ringkasanKeputusan.rekomendasi, "belum_layak");
  const s = saranAgarLayak(ctx, scn([p]), "u")!;
  assert.ok(s, "hasil ada");
  cekUmum("pelabuhan", p, s);
  assert.equal(s.adaJalan, false, "tak ada langkah yang masuk akal");
  assert.match(s.alasanTakAdaJalan!, /di atas biaya jalur alternatif/);
  assert.match(s.alasanTakAdaJalan!, /Muatan bukan penyebabnya/, "muatan jauh di atas kapasitas: jujur bahwa bukan volume yang kurang");
  assert.ok(s.langkah.every(l => l.hasil !== "layak"), "tidak ada langkah yang membuat layak penuh");
  const biaya = s.langkah.find(l => l.tuas === "biaya");
  assert.ok(biaya && biaya.nilaiKini! > 150 && biaya.nilaiTarget! < 0.2 * biaya.nilaiKini!, "biaya harus turun lebih dari 80%: ditulis apa adanya");
  assert.match(biaya!.catatan!, /sangat berat/);
});

test("bandara/perluas_terminal_bandara (layak bersyarat): aksi pendamping membuatnya LAYAK; langkah itu diterapkan pada salinan skenario ⇒ kartu layak dengan peluang yang SAMA; langkah biaya (berat) dilaporkan paling akhir", () => {
  const p = bangun("bandara", "perluas_terminal_bandara");
  const s = saranAgarLayak(ctx, scn([p]), "u")!;
  cekUmum("bandara", p, s);
  assert.equal(s.adaJalan, true);
  assert.equal(s.alasanTakAdaJalan, null);
  assert.match(s.ringkas, /^Cara tercepat agar layak: /);
  const pend = s.langkah.find(l => l.tuas === "aksi_pendamping")!;
  assert.ok(pend && pend.hasil === "layak", "ada paket pendamping yang membuat layak");
  assert.ok(s.langkah[0] === pend, "yang paling mudah (tambahan biaya paling kecil secara relatif) tampil pertama");
  // pasang tiap aksi lain sebagai pendamping pada salinan skenario: tepat satu hasil harus identik dengan angka langkah (peluang sama persis pada simulasi yang sama)
  const t = daftarTemplat().find(x => x.id === "bandara")!;
  const cocok = t.aksi.filter(a => a.id !== "perluas_terminal_bandara").map(a => {
    const k = ringkasanProyek(ctx, scn([p, bangun("bandara", a.id, "v")]), "u", { sampel: s.sampel })!.ringkasanKeputusan;
    return { aksi: a.id, peluang: k.peluangRasioMinSatu, rek: k.rekomendasi };
  }).filter(x => Math.abs(x.peluang - pend.peluang!) < 1e-9);
  assert.ok(cocok.length >= 1, `salinan skenario memuat paket yang sama: ${JSON.stringify(cocok)}`);
  assert.ok(cocok.every(x => x.rek === "layak" && x.peluang >= AMBANG_PELUANG_LAYAK), "kartu pada salinan: layak, peluang ≥ ambang");
  const idx = (tuas: string) => s.langkah.findIndex(l => l.tuas === tuas);
  if (idx("biaya") >= 0) assert.ok(idx("biaya") > idx("aksi_pendamping"), "langkah biaya yang berat (turun > 90%) tak mendahului paket pendamping");
});

test("rumah_sakit/tambah_tempat_tidur (layak bersyarat, peluang rendah): invarian umum; langkah pendamping boleh menaikkan peluang tanpa menaikkan vonis (hasil 'belum_cukup') dan jujur menyebut peluangnya", () => {
  const p = bangun("rumah_sakit", "tambah_tempat_tidur");
  const s = saranAgarLayak(ctx, scn([p]), "u")!;
  cekUmum("rumah_sakit", p, s);
  const sebagian = s.langkah.filter(l => l.hasil === "belum_cukup");
  for (const l of sebagian) assert.match(l.kalimat, /belum cukup untuk layak/, "perbaikan sebagian menyebut belum cukup");
  if (!s.adaJalan) assert.match(s.ringkas, /Belum ada satu langkah pun yang membuatnya layak penuh/);
});

test("pasar_rakyat/tambah_lapak (belum layak): invarian umum; langkah biaya berat bila ada ditandai", () => {
  const p = bangun("pasar_rakyat", "tambah_lapak");
  const s = saranAgarLayak(ctx, scn([p]), "u")!;
  cekUmum("pasar", p, s);
  for (const l of s.langkah.filter(x => x.tuas === "biaya" && x.nilaiTarget! < 0.5 * x.nilaiKini!)) assert.match(l.catatan!, /sangat berat/);
});

/** keputusan sistem bila biaya proyek utama diganti `biaya` dan permintaan dikali `skala`: jalur hasilSistem yang sama dengan kartu (benih dan jumlah simulasi sama) */
function keputusanDenganTuas(p: Project, biaya: number, skala: number, sampel: number) {
  const u = { ...keProyekUmum({ ...p, biayaRpMiliar: biaya })! };
  const t = templatDariUmum(u)!;
  const m = masukanProyek(world, t, [u], { tahunAwal: 2026, horizon: 10, skenario: "dasar" }, ctx.asumsi);
  return hasilSistem(world, t, [u], { ...m, skalaPermintaan: skala }, { sampel }).keputusan;
}

test("kombinasi (jalan_jembatan/peningkatan_jalan): biaya turun DAN permintaan naik lebih ringan daripada satu langkah; diterapkan lewat jalur kartu ⇒ layak dengan peluang yang SAMA; komponen menyebut kedua syarat", () => {
  const l = lokasi("jalan_jembatan");
  const p = buatProyekLogistik({ templatId: "jalan_jembatan", aksiId: "peningkatan_jalan", mulai: 2027, id: "u", lon: l.lon, lat: l.lat, lon2: l.lon + 0.05, lat2: l.lat });
  const s = saranAgarLayak(ctx, scn([p]), "u")!;
  cekUmum("jalan", p, s);
  const k = s.langkah.find(x => x.tuas === "kombinasi");
  assert.ok(k, "ada langkah gabungan");
  assert.equal(k!.hasil, "layak");
  assert.equal(k!.komponen!.length, 2);
  const biaya = k!.komponen!.find(c => c.tuas === "biaya")!, minta = k!.komponen!.find(c => c.tuas === "permintaan")!;
  assert.ok(biaya.nilaiTarget < biaya.nilaiKini && minta.nilaiTarget > minta.nilaiKini, "biaya turun dan permintaan naik");
  const kep = keputusanDenganTuas(p, biaya.nilaiTarget, minta.nilaiTarget / minta.nilaiKini, s.sampel);
  assert.equal(kep.rekomendasi, "layak", "diterapkan: layak");
  assert.ok(Math.abs(kep.peluangRasioMinSatu - k!.peluang!) < 1e-9 && kep.peluangRasioMinSatu >= AMBANG_PELUANG_LAYAK, "peluang sama persis dengan yang ditulis");
  assert.match(k!.kalimat, /biaya turun dari .* DAN .* naik menjadi sedikitnya/i);
});

test("tuas permintaan (bandara kustom dengan permintaan awal 35% dari bawaan): 'penumpang harus sedikitnya ... (kini ...)' menaikkan vonis; diterapkan lewat jalur kartu ⇒ vonis dan peluang SAMA; satuan nyata templat", () => {
  const asli = TEMPLAT_BANDARA, a = asli.permintaan.awal.rentang;
  const kecil = { ...asli, permintaan: { ...asli.permintaan, awal: { ...asli.permintaan.awal, rentang: { rendah: a.rendah * 0.35, dasar: a.dasar * 0.35, tinggi: a.tinggi * 0.35 } } } };
  const l = lokasi("bandara");
  const p = buatProyekLogistik({ templatId: "bandara", aksiId: "perluas_terminal_bandara", mulai: 2027, id: "u", lon: l.lon, lat: l.lat }, [kecil]);
  assert.equal(ringkasanProyek(ctx, scn([p]), "u", { sampel: 400 })!.ringkasanKeputusan.rekomendasi, "belum_layak");
  const s = saranAgarLayak(ctx, scn([p]), "u")!;
  cekUmum("bandara kecil", p, s);
  const d = s.langkah.find(x => x.tuas === "permintaan");
  assert.ok(d, "ada langkah permintaan");
  assert.ok(d!.hasil === "layak" || d!.hasil === "layak_bersyarat");
  assert.match(d!.kalimat, /^Perlu sedikitnya [\d.,]+( juta)? penumpang per tahun \(kini sekitar [\d.,]+( juta)?\)/);
  assert.match(d!.judul, /^Naikkan jumlah penumpang$/);
  assert.equal(d!.satuan, "penumpang/tahun");
  assert.ok(Math.abs(d!.nilaiKini! - 1_200_000 * 0.35) / (1_200_000 * 0.35) < 0.02, "permintaan kini = perkiraan dasar templat × 0,35");
  const kep = keputusanDenganTuas(p, p.biayaRpMiliar, d!.nilaiTarget! / d!.nilaiKini!, s.sampel);
  assert.ok(kep.rekomendasi === d!.hasil, `vonis diterapkan = vonis langkah (${kep.rekomendasi} vs ${d!.hasil})`);
  assert.ok(Math.abs(kep.peluangRasioMinSatu - d!.peluang!) < 1e-9, "peluang sama persis");
  // tanpa langkah realistis bila kenaikannya lebih dari dua kali lipat
  if (d!.nilaiTarget! > 2 * d!.nilaiKini!) assert.match(d!.catatan!, /di atas perkiraan tertinggi|Perlu bukti nyata/);
});

test("ukuran aksi: satuan berawalan bilangan dikalikan ('3' × '1.000 m²' = '3.000 m²'), keterangan dalam kurung dibuang, tak ada besaran dan satuan yang berdempet pada SEMUA aksi katalog", () => {
  assert.equal(ukuranAksi(3, "1.000 m²").teks, "3.000 m²");
  assert.equal(ukuranAksi(4, "100 m²").teks, "400 m²");
  assert.equal(ukuranAksi(2.5, "1.000 orang").teks, "2.500 orang");
  assert.equal(ukuranAksi(2, "paket (1 STS + 2,5 RTG + alat pendukung)").teks, "2 paket");
  assert.equal(ukuranAksi(1, "paket akses (lajur dan persimpangan)").teks, "1 paket akses");
  assert.equal(ukuranAksi(4.25, "m kedalaman tambahan").teks, "4,3 m kedalaman tambahan");
  assert.deepEqual([ukuranAksi(3, "1.000 m²").nilai, ukuranAksi(3, "1.000 m²").satuan], [3000, "m²"]);
  assert.equal(ukuranAksi(14, "ha lapangan").teks, "14 ha lapangan");
  for (const t of daftarTemplat()) for (const a of t.aksi) for (const kali of [1, 1.5, 2, 5]) {
    const x = ukuranAksi(a.besaranBawaan * kali, a.satuanBesaran);
    assert.equal(BERDEMPET.test(x.teks), false, `${t.id}/${a.id}: "${x.teks}"`);
    assert.equal(/\(|\)/.test(x.teks), false, `${t.id}/${a.id}: tanpa kurung bersarang: "${x.teks}"`);
    assert.ok(x.nilai > 0 && x.satuan.length > 0, `${t.id}/${a.id}`);
  }
});

test("pendamping bandara (perluas terminal penumpang): ukuran tertulis '3.000 m²', bukan '3 1.000 m²', pada ringkas dan kalimat langkah; tak ada pola berdempet pada teks apa pun", () => {
  for (const aksi of ["tambah_apron", "perpanjang_landasan", "perkuat_navigasi", "akses_bandara"]) {
    const p = bangun("bandara", aksi);
    const s = saranAgarLayak(ctx, scn([p]), "u")!;
    cekUmum(`bandara/${aksi}`, p, s);
    assert.equal(BERDEMPET.test(semuaTeks(s)), false, `bandara/${aksi}: ${semuaTeks(s).match(BERDEMPET)}`);
    const pend = s.langkah.find(l => l.tuas === "aksi_pendamping");
    assert.ok(pend, `bandara/${aksi}: ada langkah pendamping`);
    if (/perluas terminal penumpang/i.test(pend!.kalimat)) { assert.match(pend!.kalimat, /perluas terminal penumpang \(3\.000 m²\)/i); assert.match(s.ringkas, /perluas terminal penumpang \(3\.000 m²\)/i); }
    // kalimat langsung memuat isinya (tanpa mengulang judul), mis. "Perluas terminal penumpang (3.000 m²); tambahan biaya sekitar Rp60 miliar. Peluang manfaat melebihi biaya naik dari 66% menjadi 85%, ..."
    assert.match(pend!.kalimat, /^[A-Z][^:]*\(\d[\d.,]* [^)]+\)[^:]*; tambahan biaya sekitar Rp[\d.,]+ miliar\. Peluang manfaat melebihi biaya naik dari [\d.,]+% menjadi [\d.,]+%/);
    assert.equal(pend!.judul, "Kerjakan bersama pekerjaan lain");
  }
});

test("bahasa kartu pada SEMUA aksi katalog (41): kalimat tak mengulang kata pembuka judul pada tiap jenis langkah, satu titik dua saja pada 'judul: kalimat', alasan tanpa jalan paling banyak 3 kalimat, besaran dan satuan tak berdempet, tanpa istilah terlarang", () => {
  let jumlah = 0, aksiAda = 0;
  const jenis = new Set<string>();
  for (const t of daftarTemplat()) for (const a of t.aksi) {
    aksiAda++;
    const l = lokasi(t.id);
    const p = buatProyekLogistik({ templatId: t.id, aksiId: a.id, mulai: 2027, id: "u", lon: l.lon, lat: l.lat, ...(t.arketipe === "ruas_jaringan" ? { lon2: l.lon + 0.05, lat2: l.lat } : {}) });
    const s = saranAgarLayak(ctx, scn([p]), "u");
    if (!s) continue;
    jumlah++;
    cekBahasa(`${t.id}/${a.id}`, s);
    assert.equal(TERLARANG.test(semuaTeks(s)), false, `${t.id}/${a.id}: istilah terlarang ${semuaTeks(s).match(TERLARANG)}`);
    assert.equal(/undefined|NaN/.test(semuaTeks(s)), false, `${t.id}/${a.id}: undefined/NaN pada teks`);
    for (const x of s.langkah) jenis.add(x.tuas);
  }
  assert.equal(jumlah, aksiAda, "setiap aksi katalog menghasilkan saran");
  // langkah "permintaan" diperiksa lewat kasus bandara kustom (cekUmum), langkah "kapasitas" lewat kalimatPerbesar (di katalog bawaan dan 80 varian ukuran/permintaan yang dicoba, langkah ini tak pernah menaikkan vonis)
  assert.ok(["biaya", "aksi_pendamping", "kombinasi"].every(x => jenis.has(x)), `jenis langkah yang terperiksa: ${[...jenis].join(", ")}`);
});

test("langkah 'Perbesar proyek': kalimat memuat isinya tanpa mengulang judul, tanpa titik dua, besaran dan satuan tak berdempet pada semua aksi katalog dan semua kelipatan", () => {
  for (const t of daftarTemplat()) for (const a of t.aksi) for (const f of [1.5, 2, 3, 5]) for (const hasil of ["layak", "layak_bersyarat", "belum_cukup"] as const) {
    const k = kalimatPerbesar(ukuranAksi(a.besaranBawaan * f, a.satuanBesaran).teks, ukuranAksi(a.besaranBawaan, a.satuanBesaran).teks, f, 12.5, hasil, 0.31, 0.64);
    const nama = `${t.id}/${a.id} x${f} ${hasil}`;
    assert.equal(BERDEMPET.test(k), false, `${nama}: berdempet: ${k}`);
    assert.equal(/:/.test(k), false, `${nama}: tanpa titik dua: ${k}`);
    assert.notEqual(kataPertama(k), kataPertama("Perbesar proyek"), `${nama}: kalimat tak mengulang kata pembuka judul`);
    assert.match(k, /^Ukuran menjadi .+ \(\d+(,\d)? kali dari .+\), tambahan biaya sekitar Rp12,5 miliar\. Peluang manfaat melebihi biaya naik dari 31% menjadi 64%/, nama);
  }
});

test("deterministik (benih tetap); sudah layak ⇒ tanpa langkah; proyek tak ada atau bukan proyek templat ⇒ null; cepat", () => {
  const p = bangun("bandara", "perluas_terminal_bandara");
  const t0 = performance.now();
  const a = saranAgarLayak(ctx, scn([p]), "u")!;
  const dt = performance.now() - t0;
  assert.deepEqual(saranAgarLayak(ctx, scn([p]), "u"), a, "dua panggilan identik");
  assert.ok(dt < 4000, `satu panggilan ${dt.toFixed(0)} ms (target kerja < 1,5 detik; batas uji longgar untuk beban bersama)`);
  // paket pendamping dari saran dipasang sungguhan ⇒ proyek utama sudah layak ⇒ tak ada saran
  const sudah = saranAgarLayak(ctx, scn([p, bangun("bandara", "tambah_apron", "v")]), "u")!;
  assert.equal(sudah.adaJalan, true); assert.deepEqual(sudah.langkah, []); assert.match(sudah.ringkas, /sudah layak/);
  assert.equal(saranAgarLayak(ctx, scn([p]), "tidak-ada"), null);
  const bukanTemplat: Project = { id: "b", nama: "Bangun biasa", family: "kesehatan", jenis: "bangun", mulai: 2027, tahunBangun: 1, biayaRpMiliar: 10, kapasitas: 100, lon: zmax.lon, lat: zmax.lat } as Project;
  assert.equal(saranAgarLayak(ctx, scn([bukanTemplat]), "b"), null);
});
