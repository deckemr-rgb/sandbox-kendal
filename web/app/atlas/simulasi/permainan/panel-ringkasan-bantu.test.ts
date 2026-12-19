// Uji murni (node:test) untuk panel-ringkasan-bantu.ts: pengelompokan baris dampak, isi perhitungan poin (langkah saran dan angka dampak), pemformat angka, status data, dan kalimat cadangan yang jujur.
// CONTOH FIKTIF di bawah hanya bahan uji bentuk (mengikuti mesin/saran-dampak-tipe.ts); bukan keluaran mesin dan bukan data proyek.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BarisDampakDaerah, DampakDaerah, LangkahSaran, SaranLayak } from "./mesin/saran-dampak-tipe.ts";
import {
  ALASAN_TANPA_JALAN_CADANGAN, BATAS_KATA_RINGKAS, CARA_BELUM_DICATAT, JUDUL_KELOMPOK, PETUNJUK_KETUK, SEBAB_KOSONG_CADANGAN, URUTAN_KELOMPOK,
  alasanTanpaJalan, awam, bagianBarisKosong, bagianRingkasBaris, bagiKalimat, bagiPoin, bagiSatuan, catatanKakiSaran, hitungBarisDampak, hitungLangkah, judulDaftarLangkah, judulLangkah, kalimatHasilLangkah,
  kelompokkanBaris, keteranganStatus, lencanaStatus, namaTuas, pisahAngka, ringkasLangkah, sebabKosong, statusDampak, statusDipakai, statusSaran, teksAngka, teksBilangan, teksNilai, teksNilaiLangkah,
  teksPeluang, teksPerubahan,
} from "./panel-ringkasan-bantu.ts";

const angka = (p: Partial<NonNullable<BarisDampakDaerah["angka"]>> = {}): NonNullable<BarisDampakDaerah["angka"]> => ({
  p10: 25, p50: 40, p90: 70, satuan: "kapal/tahun", teks: "sekitar 40 kapal per tahun (kemungkinan 25–70)", status: "asumsi",
  cara: "jumlah perusahaan di KEK × kebutuhan angkut per perusahaan × bagian yang beralih ke Kendal", ...p,
});
const baris = (id: string, kelompok: BarisDampakDaerah["kelompok"], a: BarisDampakDaerah["angka"] = angka(), sebab: string | null = null): BarisDampakDaerah => ({ id, kelompok, label: `Label ${id}`, angka: a, sebabKosong: sebab });
const dampakContoh = (): DampakDaerah => ({
  jenis: "pelabuhan", judul: "Dampak bagi Kendal bila proyek ini terwujud", periode: "per tahun, setelah beroperasi penuh (kira-kira 2032)",
  baris: [
    baris("pajak", "fiskal", angka({ status: "diestimasi", satuan: "Rp miliar/tahun", teks: "sekitar Rp3,20 miliar per tahun (kemungkinan Rp1,50–6,00 miliar)" })),
    baris("kapal", "permintaan"),
    baris("kerja", "sosial", null, "Belum ada data serapan tenaga kerja per kapal."),
    baris("muatan", "permintaan", angka({ status: "teramati", satuan: "ribu ton/tahun" })),
    baris("pdrb", "ekonomi", angka({ status: "asumsi" })),
  ],
  kesimpulan: "Bila terwujud, pelabuhan berpotensi menarik kapal dari Semarang. Angka ini perkiraan.", catatan: ["Perkiraan bergantung pada jumlah perusahaan di KEK."], sumber: ["Studi kelayakan pelabuhan Kendal (model/pasar.py)"],
});
const langkah = (p: Partial<LangkahSaran> = {}): LangkahSaran => ({
  tuas: "biaya", judul: "Turunkan biaya", kalimat: "Dari Rp200 miliar menjadi paling banyak Rp60 miliar (turun sekitar 70%). Dengan begitu manfaat melebihi biaya pada 72% simulasi, sehingga proyek ini dinilai layak.",
  nilaiKini: 200, nilaiTarget: 60, satuan: "Rp miliar", hasil: "layak", peluang: 0.72, catatan: null, status: "diestimasi", ...p,
});
const saranContoh = (p: Partial<SaranLayak> = {}): SaranLayak => ({ ringkas: "Cara tercepat agar layak: turunkan biaya.", langkah: [langkah(), langkah({ tuas: "permintaan", judul: "Tambah permintaan", hasil: "belum_cukup", peluang: null, nilaiKini: null })], adaJalan: true, alasanTakAdaJalan: null, sampel: 2000, ...p });

// ───────────────────────── pengelompokan baris dampak ─────────────────────────
test("kelompokkanBaris: urutan tetap Permintaan, Ekonomi, Penerimaan daerah, Sosial; urutan dalam kelompok dipertahankan; kelompok kosong dibuang", () => {
  const g = kelompokkanBaris(dampakContoh().baris);
  assert.deepEqual(g.map(x => x.judul), ["Permintaan", "Ekonomi", "Penerimaan daerah", "Sosial"]);
  assert.deepEqual(g[0].baris.map(b => b.id), ["kapal", "muatan"], "urutan masukan dalam kelompok dipertahankan");
  const tanpaSosial = kelompokkanBaris(dampakContoh().baris.filter(b => b.kelompok !== "sosial"));
  assert.deepEqual(tanpaSosial.map(x => x.kunci), ["permintaan", "ekonomi", "fiskal"]);
  assert.deepEqual(kelompokkanBaris([]), []);
  assert.deepEqual(URUTAN_KELOMPOK.map(k => JUDUL_KELOMPOK[k]), ["Permintaan", "Ekonomi", "Penerimaan daerah", "Sosial"]);
});

test("kelompokkanBaris: kelompok di luar kontrak masuk 'Lainnya' (tidak dibuang diam-diam) dan jumlah baris terjaga", () => {
  const aneh = { ...baris("x", "ekonomi"), kelompok: "tak-dikenal" as unknown as BarisDampakDaerah["kelompok"] };
  const g = kelompokkanBaris([baris("a", "sosial"), aneh]);
  assert.deepEqual(g.map(x => x.judul), ["Sosial", "Lainnya"]);
  assert.equal(g.reduce((n, x) => n + x.baris.length, 0), 2);
});

test("kelompokkanBaris: tiap kelompok membawa keterangan awam satu kalimat; 'Lainnya' tanpa keterangan", () => {
  const g = kelompokkanBaris(dampakContoh().baris);
  assert.deepEqual(g.map(x => x.keterangan), ["Seberapa banyak yang akan memakai.", "Tambahan kegiatan ekonomi di daerah.", "Uang yang masuk ke kas daerah.", "Dampak bagi warga."]);
  const aneh = { ...baris("x", "ekonomi"), kelompok: "tak-dikenal" as unknown as BarisDampakDaerah["kelompok"] };
  assert.equal(kelompokkanBaris([aneh])[0].keterangan, null);
});

test("kelompokkanBaris: seluruh baris tetap ada, tiap baris tepat satu kali (butir dampak tidak hilang dan tidak ganda)", () => {
  const d = dampakContoh();
  const id = kelompokkanBaris(d.baris).flatMap(g => g.baris.map(b => b.id)).sort();
  assert.deepEqual(id, d.baris.map(b => b.id).sort());
});

// ───────────────────────── butir angka dampak ─────────────────────────
test("sebabKosong: alasan dari mesin; bila kosong, kalimat cadangan (bukan angka atau alasan karangan)", () => {
  assert.equal(sebabKosong({ sebabKosong: "Belum ada data serapan tenaga kerja per kapal." }), "Belum ada data serapan tenaga kerja per kapal.");
  assert.equal(sebabKosong({ sebabKosong: null }), SEBAB_KOSONG_CADANGAN);
  assert.equal(sebabKosong({ sebabKosong: "   " }), SEBAB_KOSONG_CADANGAN);
});

test("bagianRingkasBaris: nama angka, angka utama (tebal), rentang (kecil); null bila baris tak berangka", () => {
  assert.deepEqual(bagianRingkasBaris(baris("kapal", "permintaan")), { label: "Label kapal", utama: "sekitar 40 kapal per tahun", rentang: "kemungkinan 25–70" });
  assert.deepEqual(bagianRingkasBaris(baris("x", "ekonomi", angka({ teks: "sekitar 3 orang" }))), { label: "Label x", utama: "sekitar 3 orang", rentang: null });
  assert.equal(bagianRingkasBaris(baris("kerja", "sosial", null, "Belum ada data.")), null);
});

test("hitungBarisDampak: dua baris (Perkiraan lengkap dengan rentang, Cara menghitung) dari mesin; cara kosong ditulis jujur 'belum dicatat'", () => {
  assert.deepEqual(hitungBarisDampak(angka()), [
    { label: "Perkiraan", teks: "sekitar 40 kapal per tahun (kemungkinan 25–70)" },
    { label: "Cara menghitung", teks: "jumlah perusahaan di KEK × kebutuhan angkut per perusahaan × bagian yang beralih ke Kendal" },
  ]);
  assert.equal(hitungBarisDampak(angka({ cara: "  " }))[1].teks, CARA_BELUM_DICATAT);
  assert.equal(hitungBarisDampak(angka({ teks: "" }))[0].teks, "sekitar 40 kapal per tahun (kemungkinan 25–70)", "teks kosong disusun dari p50 dan rentang mesin");
  assert.equal(hitungBarisDampak(angka({ cara: "ENPV dan Φ dijumlahkan" }))[1].teks.includes("Φ"), false, "istilah teknis ditulis dengan kata sehari-hari");
});

test("bagianBarisKosong: 'nama angka' dan kalimat 'belum bisa dihitung. <alasan mesin>'; alasan kosong memakai kalimat cadangan", () => {
  assert.deepEqual(bagianBarisKosong(baris("kerja", "sosial", null, "Belum ada data serapan tenaga kerja per kapal.")), { label: "Label kerja", kalimat: "belum bisa dihitung. Belum ada data serapan tenaga kerja per kapal." });
  assert.equal(bagianBarisKosong(baris("kerja", "sosial", null, null)).kalimat, `belum bisa dihitung. ${SEBAB_KOSONG_CADANGAN}`);
});

// ───────────────────────── status data ─────────────────────────
test("lencana status data: berteks; status di luar kontrak dibaca 'belum tersedia' (bukan teramati)", () => {
  assert.equal(lencanaStatus("asumsi" as never).status, "asumsi");
  assert.equal(lencanaStatus("entah" as never).status, "belum_tersedia");
  for (const s of ["teramati", "diestimasi", "asumsi", "belum_tersedia"] as const) assert.ok(lencanaStatus(s).arti.length > 10, s);
});

test("statusDipakai: tanpa duplikat, urut dari data terkuat; keteranganStatus hanya untuk status yang tampil", () => {
  assert.deepEqual(statusDipakai(["asumsi", "teramati", "asumsi", null, undefined]), ["teramati", "asumsi"]);
  assert.deepEqual(statusDampak(dampakContoh()), ["teramati", "diestimasi", "asumsi"], "baris tanpa angka tidak menambah status");
  assert.deepEqual(statusSaran(saranContoh()), ["diestimasi"]);
  const arti = keteranganStatus(["teramati", "asumsi"]);
  assert.equal(arti.length, 2);
  assert.match(arti[0], /^teramati = /);
  assert.match(arti[1], /^asumsi = /);
  assert.deepEqual(keteranganStatus([]), []);
});

// ───────────────────────── hasil, peluang, angka ─────────────────────────
test("kalimatHasilLangkah: empat hasil dalam kata sehari-hari; nilai di luar kontrak tidak dibaca sebagai layak", () => {
  assert.equal(kalimatHasilLangkah("layak"), "proyek menjadi layak");
  assert.equal(kalimatHasilLangkah("layak_bersyarat"), "proyek menjadi layak bersyarat");
  assert.equal(kalimatHasilLangkah("belum_cukup"), "belum cukup untuk membuat proyek layak");
  assert.equal(kalimatHasilLangkah("tak_diketahui"), "belum dapat dipastikan");
  assert.equal(kalimatHasilLangkah("entah" as never), "belum dapat dipastikan");
});

test("teksPeluang: persen awam; ujung rentang tidak pernah '0%' atau '100%'; null bila tak dihitung", () => {
  assert.equal(teksPeluang(0.72), "sekitar 72%");
  assert.equal(teksPeluang(0.5), "sekitar 50%");
  assert.equal(teksPeluang(0.999), "lebih dari 99%");
  assert.equal(teksPeluang(1), "lebih dari 99%");
  assert.equal(teksPeluang(0.001), "kurang dari 1%");
  assert.equal(teksPeluang(0), "kurang dari 1%");
  assert.equal(teksPeluang(1.7), "lebih dari 99%", "di luar 0–1 dijepit");
  assert.equal(teksPeluang(null), null);
  assert.equal(teksPeluang(undefined), null);
  assert.equal(teksPeluang(Number.NaN), null);
});

test("teksNilai: satuan ditulis awam ('per tahun'), rupiah mengikuti aturan rp(), persen tanpa spasi", () => {
  assert.equal(teksNilai(40, "kapal/tahun"), "40 kapal per tahun");
  assert.equal(teksNilai(1250, "ribu ton/tahun"), "1.250 ribu ton per tahun");
  assert.equal(teksNilai(12.5, "ribu ton/tahun"), "12,5 ribu ton per tahun");
  assert.equal(teksNilai(3.2, "Rp miliar/tahun"), "Rp3,20 miliar per tahun");
  assert.equal(teksNilai(0.4, "Rp miliar"), "Rp400 juta");
  assert.equal(teksNilai(1200, "orang"), "1.200 orang");
  assert.equal(teksNilai(8.5, "%"), "8,5%");
  assert.equal(teksNilai(5, ""), "5");
  assert.equal(teksNilai(null, "orang"), null);
  assert.equal(teksNilai(Number.POSITIVE_INFINITY, "orang"), null);
  assert.deepEqual(bagiSatuan("kapal/tahun"), { dasar: "kapal", per: "tahun" });
  assert.deepEqual(bagiSatuan("%"), { dasar: "%", per: null });
  assert.equal(teksBilangan(1234.4), "1.234");
  assert.equal(teksBilangan(45.67), "45,7");
  assert.equal(teksBilangan(3.456), "3,46");
});

test("teksNilaiLangkah: mengikuti pemformat mesin saran ('Rp200 miliar', 'Rp16,7 miliar', '250.000 kunjungan per tahun', ukuran proyek)", () => {
  assert.equal(teksNilaiLangkah(200, "Rp miliar"), "Rp200 miliar");
  assert.equal(teksNilaiLangkah(199.75, "Rp miliar"), "Rp200 miliar", "dibulatkan seperti kalimat mesin, bukan 'Rp199,75 miliar'");
  assert.equal(teksNilaiLangkah(16.7, "Rp miliar"), "Rp16,7 miliar");
  assert.equal(teksNilaiLangkah(7.25, "Rp miliar"), "Rp7,25 miliar");
  assert.equal(teksNilaiLangkah(0.45, "Rp miliar"), "Rp450 juta");
  assert.equal(teksNilaiLangkah(250000, "kunjungan/tahun"), "250.000 kunjungan per tahun");
  assert.equal(teksNilaiLangkah(20345.6, "kunjungan/tahun"), "20.300 kunjungan per tahun");
  assert.equal(teksNilaiLangkah(1.4e6, "kunjungan/tahun"), "1,4 juta kunjungan per tahun");
  assert.equal(teksNilaiLangkah(3, "× 1.000 m²"), "3 × 1.000 m²");
  assert.equal(teksNilaiLangkah(2.5, "tempat tidur"), "2,5 tempat tidur");
  assert.equal(teksNilaiLangkah(null, "Rp miliar"), null);
  assert.equal(teksNilaiLangkah(Number.NaN, "orang"), null);
});

test("teksPerubahan: 'sekarang → target' beserta selisih dan persen; satu angka saja ditulis seadanya; tak ada angka → null", () => {
  assert.equal(teksPerubahan(200, 16.7, "Rp miliar"), "Rp200 miliar → Rp16,7 miliar (turun Rp183 miliar, sekitar 92%)");
  assert.equal(teksPerubahan(199.75, 16.7, "Rp miliar"), "Rp200 miliar → Rp16,7 miliar (turun Rp183 miliar, sekitar 92%)");
  assert.equal(teksPerubahan(20000, 70000, "kunjungan/tahun"), "20.000 kunjungan per tahun → 70.000 kunjungan per tahun (naik 50.000 kunjungan per tahun, sekitar 250%)");
  assert.equal(teksPerubahan(3, 6, "× 1.000 m²"), "3 × 1.000 m² → 6 × 1.000 m² (naik 3 × 1.000 m², sekitar 100%)");
  assert.equal(teksPerubahan(200, 211.6, "Rp miliar"), "Rp200 miliar → Rp212 miliar (naik Rp11,6 miliar, sekitar 6%)");
  assert.equal(teksPerubahan(200, 200, "Rp miliar"), "Rp200 miliar → Rp200 miliar (tidak berubah)");
  assert.equal(teksPerubahan(200, 200.5, "Rp miliar"), "Rp200 miliar → Rp201 miliar (naik Rp500 juta, kurang dari 1%)");
  assert.equal(teksPerubahan(0, 5, "orang"), "0 orang → 5 orang (naik 5 orang)", "dari nol: tanpa persen (tak ada pembanding)");
  assert.equal(teksPerubahan(null, 5, "orang"), "target 5 orang");
  assert.equal(teksPerubahan(5, null, "orang"), "sekarang 5 orang");
  assert.equal(teksPerubahan(null, null, "orang"), null);
  assert.equal(teksPerubahan(Number.NaN, Number.POSITIVE_INFINITY, "orang"), null);
});

test("pisahAngka: kurung penutup menjadi rentang kecil; tidak ada teks yang hilang", () => {
  assert.deepEqual(pisahAngka("sekitar 40 kapal per tahun (kemungkinan 25–70)"), { utama: "sekitar 40 kapal per tahun", rentang: "kemungkinan 25–70" });
  assert.deepEqual(pisahAngka("sekitar 40 kapal per tahun"), { utama: "sekitar 40 kapal per tahun", rentang: null });
  assert.deepEqual(pisahAngka("sekitar 40 kapal (di pelabuhan) per tahun (kemungkinan 25–70)"), { utama: "sekitar 40 kapal (di pelabuhan) per tahun", rentang: "kemungkinan 25–70" });
  assert.deepEqual(pisahAngka("(kemungkinan 25–70)"), { utama: "(kemungkinan 25–70)", rentang: null }, "tanpa bagian utama: dibiarkan utuh");
  assert.deepEqual(pisahAngka("  "), { utama: "", rentang: null });
  for (const t of ["sekitar 40 kapal per tahun (kemungkinan 25–70)", "Rp3 miliar (Rp1–6 miliar) (asumsi)"]) {
    const p = pisahAngka(t);
    assert.equal(p.rentang ? `${p.utama} (${p.rentang})` : p.utama, t);
  }
});

test("teksAngka: teks mesin dipakai (dirapikan); bila kosong disusun dari p50 dan rentang p10–p90, tanpa lambang statistik", () => {
  assert.equal(teksAngka(angka()), "sekitar 40 kapal per tahun (kemungkinan 25–70)");
  assert.equal(teksAngka(angka({ teks: "sekitar 1.5 juta orang" })), "sekitar 1,5 juta orang", "desimal bertitik → koma id-ID");
  const cadangan = teksAngka(angka({ teks: "  " }));
  assert.equal(cadangan, "sekitar 40 kapal per tahun (kemungkinan 25–70)");
  assert.doesNotMatch(cadangan, /p10|p50|p90/i);
  assert.equal(teksAngka(angka({ teks: "", p50: Number.NaN })), "angka belum dapat ditampilkan");
  assert.equal(teksAngka(angka({ teks: "", satuan: "Rp miliar/tahun", p50: 3.2, p10: 1.5, p90: 6 })), "sekitar Rp3,20 miliar per tahun (kemungkinan 1,5–6)");
});

// ───────────────────────── langkah saran: isi poin ─────────────────────────
test("namaTuas: nama awam tiap tuas; nilai di luar kontrak dibaca 'Langkah'", () => {
  assert.deepEqual((["biaya", "permintaan", "kapasitas", "aksi_pendamping", "kombinasi"] as const).map(namaTuas), ["Biaya", "Permintaan", "Ukuran proyek", "Total biaya paket", "Gabungan"]);
  assert.equal(namaTuas("entah" as never), "Langkah");
});

test("hitungLangkah (langkah biaya): sekarang → target dengan selisih, hasil bila hanya langkah ini, peluang beserta jumlah simulasi; catatan hanya bila ada", () => {
  assert.deepEqual(hitungLangkah(langkah(), 400), [
    { label: "Sekarang → target", teks: "Rp200 miliar → Rp60 miliar (turun Rp140 miliar, sekitar 70%)" },
    { label: "Bila hanya langkah ini dilakukan", teks: "proyek menjadi layak" },
    { label: "Peluang manfaat menutup biaya", teks: "sekitar 72% (dari 400 simulasi)" },
  ]);
  const dgnCatatan = hitungLangkah(langkah({ hasil: "layak_bersyarat", peluang: 0.24, catatan: "Penurunan sebesar ini sangat berat dicapai. Angka lain dianggap tetap sama." }));
  assert.deepEqual(dgnCatatan.map(b => b.label), ["Sekarang → target", "Bila hanya langkah ini dilakukan", "Peluang manfaat menutup biaya", "Catatan"]);
  assert.equal(dgnCatatan[1].teks, "proyek menjadi layak bersyarat");
  assert.equal(dgnCatatan[2].teks, "sekitar 24%", "tanpa jumlah simulasi bila tidak diketahui");
  assert.equal(dgnCatatan[3].teks, "Penurunan sebesar ini sangat berat dicapai. Angka lain dianggap tetap sama.");
});

test("hitungLangkah: angka yang tak ada tidak diganti karangan (baris dilewati); hasil selalu ada sehingga butir tetap dapat dibuka", () => {
  const b = hitungLangkah(langkah({ nilaiKini: null, nilaiTarget: null, peluang: null, catatan: "  ", hasil: "tak_diketahui" }));
  assert.deepEqual(b, [{ label: "Bila hanya langkah ini dilakukan", teks: "belum dapat dipastikan" }]);
  const sebagian = hitungLangkah(langkah({ nilaiKini: null }));
  assert.equal(sebagian[0].teks, "target Rp60 miliar");
  assert.equal(hitungLangkah(langkah({ hasil: "belum_cukup" })).find(x => x.label === "Bila hanya langkah ini dilakukan")?.teks, "belum cukup untuk membuat proyek layak");
});

test("hitungLangkah (permintaan, ukuran proyek, pekerjaan pendamping): satuan dan label sesuai tuas", () => {
  const p = hitungLangkah(langkah({ tuas: "permintaan", judul: "Naikkan jumlah kunjungan", nilaiKini: 20000, nilaiTarget: 70000, satuan: "kunjungan/tahun", hasil: "layak_bersyarat", peluang: 0.5 }));
  assert.equal(p[0].label, "Sekarang → target");
  assert.equal(p[0].teks, "20.000 kunjungan per tahun → 70.000 kunjungan per tahun (naik 50.000 kunjungan per tahun, sekitar 250%)");
  const k = hitungLangkah(langkah({ tuas: "kapasitas", nilaiKini: 3, nilaiTarget: 6, satuan: "× 1.000 m²" }));
  assert.equal(k[0].teks, "3 × 1.000 m² → 6 × 1.000 m² (naik 3 × 1.000 m², sekitar 100%)");
  const d = hitungLangkah(langkah({ tuas: "aksi_pendamping", nilaiKini: 200, nilaiTarget: 211.6, satuan: "Rp miliar" }));
  assert.equal(d[0].label, "Total biaya sekarang → sesudah");
  assert.equal(d[0].teks, "Rp200 miliar → Rp212 miliar (naik Rp11,6 miliar, sekitar 6%)");
});

test("hitungLangkah (langkah gabungan): satu baris 'Syarat' per komponen menggantikan 'Sekarang → target' (tanpa ganda)", () => {
  const g = hitungLangkah(langkah({
    tuas: "kombinasi", hasil: "layak", peluang: 0.81, nilaiKini: 200, nilaiTarget: 120,
    komponen: [{ tuas: "biaya", nilaiKini: 200, nilaiTarget: 120, satuan: "Rp miliar" }, { tuas: "permintaan", nilaiKini: 20000, nilaiTarget: 40000, satuan: "kunjungan/tahun" }],
  }), 400);
  assert.deepEqual(g.map(b => b.label), ["Syarat: biaya", "Syarat: permintaan", "Bila hanya langkah ini dilakukan", "Peluang manfaat menutup biaya"]);
  assert.equal(g[0].teks, "Rp200 miliar → Rp120 miliar (turun Rp80 miliar, sekitar 40%)");
  assert.equal(g[1].teks, "20.000 kunjungan per tahun → 40.000 kunjungan per tahun (naik 20.000 kunjungan per tahun, sekitar 100%)");
  assert.equal(g.some(b => b.label === "Sekarang → target"), false);
});

test("hitungLangkah: semua angka yang tampil berasal dari data langkah (tidak ada angka baru selain selisih dan persen dari dua angka itu)", () => {
  const l = langkah({ nilaiKini: 200, nilaiTarget: 16.7, peluang: 0.24, catatan: null });
  const teks = hitungLangkah(l, 400).map(b => b.teks).join(" | ");
  const angkaTampil = (teks.match(/\d+(?:[.,]\d+)?/g) ?? []).map(x => x.replace(/\./g, "").replace(",", "."));
  const sah = new Set(["200", "16.7", "183", "92", "24", "400"]);
  for (const a of angkaTampil) assert.ok(sah.has(a), `angka tak terduga: ${a} dalam "${teks}"`);
});

test("ringkasLangkah: kalimat pertama mesin bila tidak lebih dari 24 kata; kalimat lain tidak ikut", () => {
  const r = ringkasLangkah(langkah());
  assert.equal(r, "Dari Rp200 miliar menjadi paling banyak Rp60 miliar (turun sekitar 70%).");
  assert.ok(r.split(/\s+/).length <= BATAS_KATA_RINGKAS);
  assert.equal(ringkasLangkah(langkah({ kalimat: "Satu kalimat saja tanpa titik" })), "Satu kalimat saja tanpa titik");
  assert.equal(ringkasLangkah(langkah({ kalimat: "" })), "Biaya perlu turun menjadi paling banyak Rp60 miliar.", "kalimat kosong: disusun dari angka target langkah itu sendiri");
});

test("ringkasLangkah: kalimat pertama yang terlalu panjang diganti kalimat pendek dari angka langkah sendiri; angka tak ada → kalimat mesin apa adanya", () => {
  const panjang = "Sembilan kata dalam kalimat ini tetapi kemudian terus berlanjut dengan banyak sekali keterangan tambahan yang tidak lagi ringkas untuk dibaca sekilas oleh warga biasa di layar ini.";
  assert.ok(panjang.split(/\s+/).length > BATAS_KATA_RINGKAS);
  assert.equal(ringkasLangkah(langkah({ kalimat: panjang })), "Biaya perlu turun menjadi paling banyak Rp60 miliar.");
  assert.equal(ringkasLangkah(langkah({ tuas: "permintaan", kalimat: panjang, nilaiTarget: 70000, satuan: "kunjungan/tahun" })), "Perlu sedikitnya 70.000 kunjungan per tahun.");
  assert.equal(ringkasLangkah(langkah({ tuas: "kapasitas", kalimat: panjang, nilaiTarget: 6, satuan: "× 1.000 m²" })), "Ukuran proyek menjadi 6 × 1.000 m².");
  assert.equal(ringkasLangkah(langkah({ tuas: "aksi_pendamping", kalimat: panjang, nilaiTarget: 212, satuan: "Rp miliar" })), "Biaya seluruh paket menjadi Rp212 miliar.");
  const gabung = langkah({ tuas: "kombinasi", kalimat: panjang, komponen: [{ tuas: "biaya", nilaiKini: 200, nilaiTarget: 120, satuan: "Rp miliar" }, { tuas: "permintaan", nilaiKini: 20000, nilaiTarget: 40000, satuan: "kunjungan/tahun" }] });
  assert.equal(ringkasLangkah(gabung), "Biaya paling banyak Rp120 miliar dan permintaan sedikitnya 40.000 kunjungan per tahun.");
  assert.equal(ringkasLangkah(langkah({ kalimat: panjang, nilaiTarget: null })), panjang, "tanpa angka target kalimat mesin dipakai apa adanya");
});

test("judulLangkah: titik ditambahkan di belakang judul bila belum ada tanda baca", () => {
  assert.equal(judulLangkah("Turunkan biaya"), "Turunkan biaya.");
  assert.equal(judulLangkah("Turunkan biaya."), "Turunkan biaya.");
  assert.equal(judulLangkah("Mau diapakan?"), "Mau diapakan?");
  assert.equal(judulLangkah("  Gabungkan   dua langkah "), "Gabungkan dua langkah.");
  assert.equal(judulLangkah(null), "");
});

test("bagiKalimat: memecah per kalimat tanpa kehilangan teks; singkatan, inisial, dan ribuan bukan akhir kalimat", () => {
  const t = "Biaya bagi pengguna sekitar Rp437 ribu per ton. Muatan sekitar 1.250 ribu ton per tahun; itu jauh di atas kapasitas! Secara hitungan masih ada satu cara: turunkan biaya menjadi Rp16,7 miliar.";
  const k = bagiKalimat(t);
  assert.equal(k.length, 3);
  assert.equal(k.join(" "), t, "tidak ada teks yang hilang dan urutan tetap");
  assert.deepEqual(bagiKalimat("Lokasi di Kec. Brangsong, Kab. Kendal sudah dipilih. H. Ahmad setuju. Biaya naik, mis. Rp5 miliar, dll. Dampak kecil."),
    ["Lokasi di Kec. Brangsong, Kab. Kendal sudah dipilih.", "H. Ahmad setuju.", "Biaya naik, mis. Rp5 miliar, dll. Dampak kecil."]);
  assert.deepEqual(bagiKalimat("Satu kalimat saja"), ["Satu kalimat saja"]);
  assert.deepEqual(bagiKalimat("Pertama. 32 kapal datang."), ["Pertama.", "32 kapal datang."], "kalimat boleh diawali angka");
  assert.deepEqual(bagiKalimat("   "), []);
  assert.deepEqual(bagiKalimat(null), []);
  assert.deepEqual(bagiKalimat("Angka 1.5 juta dan 2.000 simulasi. Selesai."), ["Angka 1,5 juta dan 2.000 simulasi.", "Selesai."], "desimal bertitik dinormalkan; ribuan tidak memecah");
});

test("bagiPoin: kalimat panjang dipecah di titik koma menjadi poin pendek; kalimat pendek dan bagian yang terlalu pendek tidak dipecah", () => {
  const panjang = "Kami sudah mencoba menurunkan biaya, menaikkan muatan sampai 8 kali lipat, memperbesar proyek, dan menambah pekerjaan lain dari jenis yang sama; cara yang paling mungkin dalam hitungan kami sangat berat dan belum tentu masuk akal, yaitu turunkan biaya dari Rp200 miliar menjadi paling banyak Rp16,7 miliar.";
  const k = bagiPoin(panjang);
  assert.equal(k.length, 2);
  assert.match(k[0], /^Kami sudah mencoba .* jenis yang sama\.$/);
  assert.match(k[1], /^Cara yang paling mungkin .* Rp16,7 miliar\.$/, "bagian kedua diawali huruf besar dan berakhir titik");
  assert.equal(k.join(" ").replace(/[.;]/g, "").toLowerCase(), panjang.replace(/[.;]/g, "").toLowerCase(), "tidak ada kata yang hilang dan urutan tetap");
  assert.deepEqual(bagiPoin("Biaya tinggi; muatan kurang."), ["Biaya tinggi; muatan kurang."], "kalimat pendek tidak dipecah walau bertitik koma");
  const sisaPendek = "Biaya bagi pengguna lewat proyek ini masih di atas biaya jalur alternatif sehingga pengguna tetap memilih jalur lain dan penghematannya nol; tetap saja.";
  assert.equal(bagiPoin(sisaPendek).length, 1, "bagian kurang dari 4 kata digabung, bukan jadi poin sendiri");
  assert.deepEqual(bagiPoin("Satu. Dua kalimat pendek."), ["Satu.", "Dua kalimat pendek."]);
  assert.deepEqual(bagiPoin(null), []);
  assert.equal(bagiPoin(panjang, 60).length, 1, "batas kata dapat diatur");
});

test("awam: spasi dirapikan dan istilah teknis ditulis dengan kata sehari-hari", () => {
  assert.equal(awam("  Biaya   turun \n  banyak "), "Biaya turun banyak");
  assert.equal(awam(null), "");
  assert.equal(awam(undefined), "");
  assert.match(awam("ENPV positif"), /nilai manfaat bersih positif/);
  assert.doesNotMatch(awam("rasio ENPV/BCR dan Φ"), /ENPV|BCR|Φ/);
});

test("saran: alasan tak ada jalan dari mesin atau kalimat cadangan jujur; judul daftar menurut keadaan; catatan kaki memuat jumlah simulasi", () => {
  assert.equal(alasanTanpaJalan({ alasanTakAdaJalan: "Permintaan terlalu kecil walau biaya diturunkan." }), "Permintaan terlalu kecil walau biaya diturunkan.");
  assert.equal(alasanTanpaJalan({ alasanTakAdaJalan: null }), ALASAN_TANPA_JALAN_CADANGAN);
  assert.equal(judulDaftarLangkah(saranContoh()), "Langkah yang bisa ditempuh");
  assert.equal(judulDaftarLangkah(saranContoh({ adaJalan: false })), "Langkah yang paling berpengaruh, walau belum cukup");
  assert.equal(judulDaftarLangkah(saranContoh({ langkah: [] })), null);
  assert.equal(catatanKakiSaran({ sampel: 2000 }), "Tiap langkah dihitung ulang dengan 2.000 simulasi; hasilnya perkiraan, bukan jaminan.");
  assert.equal(catatanKakiSaran({ sampel: 0 }), "Tiap langkah dihitung ulang; hasilnya perkiraan, bukan jaminan.");
});

test("tanpa jargon: semua teks buatan pembantu bebas dari lambang statistik dan singkatan teknis", () => {
  const semua = [
    ...Object.values(JUDUL_KELOMPOK),
    PETUNJUK_KETUK, CARA_BELUM_DICATAT,
    ...["layak", "layak_bersyarat", "belum_cukup", "tak_diketahui"].map(h => kalimatHasilLangkah(h as never)),
    ...keteranganStatus(["teramati", "diestimasi", "asumsi", "belum_tersedia"]),
    ...hitungLangkah(langkah({ catatan: "Biaya yang lebih murah harus nyata." }), 400).map(b => `${b.label} ${b.teks}`),
    ...hitungBarisDampak(angka()).map(b => `${b.label} ${b.teks}`),
    teksPeluang(0.72) ?? "", ALASAN_TANPA_JALAN_CADANGAN, SEBAB_KOSONG_CADANGAN, catatanKakiSaran({ sampel: 1000 }), bagianBarisKosong(baris("x", "sosial", null, null)).kalimat,
  ].join(" | ");
  assert.doesNotMatch(semua, /Φ|ΔΦ|\bp10\b|\bp50\b|\bp90\b|ENPV|\bBCR\b|B\/C|\bFS\b/);
  assert.doesNotMatch(semua, /belum layak/i, "kata 'belum layak' tidak dipakai di teks buatan pembantu (kecuali bila datang dari mesin)");
});
