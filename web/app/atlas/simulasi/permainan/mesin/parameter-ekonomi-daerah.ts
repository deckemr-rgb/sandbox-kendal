// Parameter ekonomi dan fiskal Kabupaten Kendal yang DIPAKAI BERSAMA oleh dampak-daerah-pelabuhan.ts dan dampak-daerah-komersial.ts.
// Diisi agen R (13 Des 2026) dari sumber yang tertulis di `sumber`; tidak ada angka karangan.
// Aturan: status "teramati" = terbaca dari sumber (rentang nol: rendah = nilai = tinggi, jangan disampel); "diestimasi" = diturunkan dari sumber lewat
// rumus di `catatan` (rentang = dua pembacaan sumber atau batas sektor); "asumsi" = ilustratif; "belum_tersedia" = pemakai WAJIB menangani (angka null + sebabKosong).
// SATUAN PERSEN: nilai ditulis dalam persen, bukan pecahan. 0,57 pada "% dari PDRB" berarti 0,57% (pecahannya 0,0057).
import type { Status } from "./jenis.ts";

export interface ParamDaerah {
  nilai: number; rendah: number; tinggi: number; satuan: string;
  status: Status; sumber: string; catatan?: string;
}

/** tahun data makro-fiskal yang dipakai semua parameter di bawah (PDRB 2025 angka sangat sementara; APBD 2025 realisasi) */
export const TAHUN_ACUAN_PARAMETER = 2025;

// ── berkas sumber (berkas lokal hanya dibaca; tanggal baca 2026-12-13) ──
const PDRB_BPS = "BPS Kab. Kendal, PDRB Kabupaten Kendal menurut Pengeluaran 2021–2025 (Vol. 10, 2026; Katalog 9302020.3324), berkas data-kendal/mentah/statistik/2026-12-11/bps-kendal-pdrb-pengeluaran-2021-2025.pdf";
const DDA_BPS = "BPS Kab. Kendal, Kabupaten Kendal Dalam Angka 2026, berkas data-kendal/mentah/statistik/2026-12-11/bps-kendal-dalam-angka-2026.pdf";
const IO_JATENG = "BPS Prov. Jawa Tengah, Tabel Input-Output Jawa Tengah 2016 (52 industri), https://jateng.bps.go.id/id/statistics-table/1/MjQ4MSMx/tabel-io.html, akses 2026-12-01 oleh jalur makro; diolah di E:/fs-pelabuhan-kendal/data/makro/data.csv (baris \"IO 2016 …\"), dirangkum di E:/fs-pelabuhan-kendal/data/makro/LAPORAN.md §2.4";
const KEK_KIJA = "KIJA Investor Presentation November 2026, slide 17 (halaman PDF 18) 'Tenant breakdown as of August 2026 (144 tenants)': In Operation/Commissioning 69, Under Construction 27, Design & Planning 48 (https://www.jababeka.com/wp-content/uploads/2025/02/KIJA-Presentation-Material-November-2026-Final-1.pdf, dibaca langsung dari berkas unduhan 2026-12-13); cocok dengan E:/fs-pelabuhan-kendal/data/DATA-MASTER.csv (id atlas-2f2518c058ba7c21279a, atlas-49d9fdbefd824fcf295d, atlas-a5bc13ba55bb85d7bffe) dan E:/fs-pelabuhan-kendal/data/industri/LAPORAN.md §1.1";
/** PDRB per lapangan usaha 2025 (BPS Kab. Kendal SIMDASI), dibaca dari berkas lokal; 17 sektor berjumlah Rp64.590,79 miliar ≈ Tabel 3.1 */
const PDRB_SEKTOR = "BPS Kab. Kendal SIMDASI, PDRB ADHB menurut lapangan usaha 2025 (G Perdagangan 7.777,49; H Transportasi dan Pergudangan 1.681,81; I Akomodasi dan Makan Minum 2.734,02 miliar), via E:/fs-pelabuhan-kendal/data/makro/data.csv";

// ── makro ──
/** PDRB Kendal atas dasar harga berlaku, tahun terbaru */
export const PDRB_KENDAL: ParamDaerah = {
  nilai: 64590.80, rendah: 64590.80, tinggi: 64590.80, satuan: "Rp miliar/tahun", status: "teramati",
  sumber: `${PDRB_BPS}, Tabel 3.1 hal. cetak 42 (halaman PDF 58) dan Tabel 4.1 hal. 57 (halaman PDF 73)`,
  catatan: "PDRB ADHB 2025 = Rp64.590,80 miliar (angka sangat sementara **); 2024* = Rp58.855,38 miliar (angka sementara). Nilai terbaca, rentang nol; BPS dapat merevisi. PDRB per kapita 2025 = Rp60,00 juta.",
};
export const PENDUDUK_KENDAL: ParamDaerah = {
  nilai: 1076483, rendah: 1076483, tinggi: 1076483, satuan: "orang", status: "teramati",
  sumber: `${DDA_BPS}, bab Kependudukan dan Ketenagakerjaan, halaman PDF 104 dan 107–110 (penduduk Kendal 2025 = 1.076.483 jiwa, laju 1,10%); cocok dengan ${PDRB_BPS}, Tabel 4.1 hal. 57 (halaman PDF 73; 1.076,48 ribu)`,
  catatan: "Penduduk tahun 2025 (proyeksi BPS). Tiga versi penduduk Kendal pernah bertabrakan di berkas lain; dua publikasi BPS ini konsisten satu sama lain.",
};

// ── fiskal (realisasi APBD; ribu rupiah di sumber, dikonversi ke Rp miliar) ──
/** Pendapatan Asli Daerah dan komponennya (realisasi tahun terbaru) */
export const PAD_KENDAL: ParamDaerah = {
  nilai: 701.76, rendah: 701.76, tinggi: 701.76, satuan: "Rp miliar/tahun", status: "teramati",
  sumber: `${DDA_BPS}, Tabel 2.4.1 hal. cetak 40 (halaman PDF 93); sebanding dengan DJPK SIKD Kendal (E:/fs-pelabuhan-kendal/data/makro/LAPORAN.md §2.5: PAD 2025 Rp701,8 miliar)`,
  catatan: "Realisasi PAD 2025 = Rp701.763.982 ribu; 2024 = Rp517.108.168 ribu; PAD 2025 = 1,09% PDRB dan 27,2% total pendapatan daerah (Rp2.576,49 miliar). Rincian 2025: pajak daerah 368,06; retribusi 30,77; hasil perusahaan daerah/kekayaan dipisahkan 26,12; lain-lain PAD sah 276,81. Tata letak tabel PDF kacau; angka dipasangkan ulang lalu diuji jumlahnya: komponen berjumlah tepat PAD (2025 dan 2024), dan total pendapatan 2024 Rp2.517.760.834 ribu sama dengan Perda Kendal No. 1/2025 (https://bpkad.kendalkab.go.id/wp-content/uploads/2026/08/Peraturan-Daerah-tentang-Pertanggungjawaban-Pelaksanaan-APBD-2024.pdf).",
};
export const PAJAK_DAERAH_KENDAL: ParamDaerah = {
  nilai: 368.06, rendah: 368.06, tinggi: 368.06, satuan: "Rp miliar/tahun", status: "teramati",
  sumber: `${DDA_BPS}, Tabel 2.4.1 hal. cetak 40 (halaman PDF 93)`,
  catatan: "Realisasi pajak daerah 2025 = Rp368.064.674 ribu (2024: Rp245.618.490 ribu; naik 49,9%). Lonjakan 2025 wajar diduga berkaitan dengan opsen pajak kendaraan yang mulai berlaku Januari 2025 (UU HKPD); sebab ini dugaan, belum diperiksa pada LKPD.",
};
export const RETRIBUSI_DAERAH_KENDAL: ParamDaerah = {
  nilai: 30.77, rendah: 30.77, tinggi: 30.77, satuan: "Rp miliar/tahun", status: "teramati",
  sumber: `${DDA_BPS}, Tabel 2.4.1 hal. cetak 40 (halaman PDF 93)`,
  catatan: "Realisasi retribusi daerah 2025 = Rp30.770.073 ribu (2024: Rp27.396.674 ribu). Catatan: ekspor DJPK 2024 menulis retribusi Rp232 miliar karena reklasifikasi BLUD; angka BPS ini memakai pos lain-lain PAD sah untuk selisih itu dan lebih bersih.",
};
/** rasio terhadap PDRB (persen): dipakai mengubah tambahan PDRB menjadi tambahan pajak/retribusi daerah */
export const RASIO_PAJAK_DAERAH_PDRB: ParamDaerah = {
  nilai: 0.570, rendah: 0.417, tinggi: 0.570, satuan: "% dari PDRB", status: "diestimasi",
  sumber: `Dihitung dari ${DDA_BPS}, Tabel 2.4.1 (pajak daerah) dan ${PDRB_BPS}, Tabel 3.1 (PDRB ADHB)`,
  catatan: "Rumus: pajak daerah ÷ PDRB. 2025: 368,06 ÷ 64.590,80 = 0,570%; 2024: 245,62 ÷ 58.855,38 = 0,417% (sebelum opsen). RASIO RATA-RATA, bukan marjinal: pajak yang benar-benar ditarik dari satu proyek bergantung jenis pajak dan kewenangan (PBB-P2, BPHTB, PBJT, reklame, MBLB), jadi tambahan sebenarnya bisa lebih kecil. Nilai = struktur 2025; rendah = struktur 2024.",
};
export const RASIO_RETRIBUSI_PDRB: ParamDaerah = {
  nilai: 0.0476, rendah: 0.0465, tinggi: 0.0476, satuan: "% dari PDRB", status: "diestimasi",
  sumber: `Dihitung dari ${DDA_BPS}, Tabel 2.4.1 (retribusi daerah) dan ${PDRB_BPS}, Tabel 3.1 (PDRB ADHB)`,
  catatan: "Rumus: retribusi daerah ÷ PDRB. 2025: 30,77 ÷ 64.590,80 = 0,0476%; 2024: 27,40 ÷ 58.855,38 = 0,0465%. Rasio rata-rata; retribusi pelabuhan yang dikelola badan usaha pelabuhan pusat tidak otomatis masuk kas daerah (perlu konfirmasi kewenangan).",
};

// ── pengganda dan struktur output (tabel I-O Jawa Tengah 2016, Tipe I, transaksi domestik) ──
/** pengganda output (kali): satu rupiah belanja/output langsung menghasilkan berapa rupiah output ekonomi lokal */
export const PENGGANDA_OUTPUT_LOGISTIK: ParamDaerah = {
  nilai: 1.466, rendah: 1.0, tinggi: 1.684, satuan: "kali", status: "diestimasi",
  sumber: IO_JATENG,
  catatan: "Nilai = sektor I-39 Pergudangan dan Jasa Penunjang Angkutan (jasa terminal/pelabuhan) 1,4658. Tinggi = I-36 Angkutan Laut 1,6839. Rendah 1,0 = batas bawah matematis (hanya efek langsung): tabel milik provinsi, sedangkan kebocoran keluar Kendal lebih besar daripada keluar Jawa Tengah, sehingga pengganda tingkat kabupaten hampir pasti di bawah angka provinsi. Pengganda tahun 2016, struktur tidak diperbarui.",
};
export const PENGGANDA_OUTPUT_RITEL: ParamDaerah = {
  nilai: 1.407, rendah: 1.0, tinggi: 1.778, satuan: "kali", status: "diestimasi",
  sumber: IO_JATENG,
  catatan: "Nilai = sektor I-33 Perdagangan Besar dan Eceran (bukan mobil/motor) 1,4070. Tinggi = I-41 Penyediaan Makan Minum 1,7776 (untuk mal dengan banyak gerai makanan). Rendah 1,0 = hanya efek langsung (kebocoran tingkat kabupaten lebih besar daripada tabel provinsi). PENTING: output sektor perdagangan dalam tabel I-O adalah MARJIN, bukan nilai penjualan kotor; kalikan pengganda hanya pada marjin/pendapatan gerai, bukan pada seluruh perputaran transaksi.",
};
/** bagian output yang menjadi nilai tambah (PDRB) */
export const RASIO_NILAI_TAMBAH_OUTPUT: ParamDaerah = {
  nilai: 50.1, rendah: 29.5, tinggi: 63.2, satuan: "% dari output", status: "diestimasi",
  sumber: IO_JATENG,
  catatan: "Nilai = seluruh sektor Jawa Tengah 2016 (NTB Rp1.048,91 T ÷ output Rp2.092,64 T = 50,1%). Rendah = I-36 Angkutan Laut 29,5%. Tinggi = I-33 Perdagangan 63,2%. Untuk pelabuhan atau ritel pakai varian per sektor di bawah.",
};
/** varian per sektor dari tabel yang sama */
export const RASIO_NILAI_TAMBAH_OUTPUT_LOGISTIK: ParamDaerah = {
  nilai: 56.7, rendah: 29.5, tinggi: 56.7, satuan: "% dari output", status: "diestimasi",
  sumber: IO_JATENG,
  catatan: "Nilai = I-39 Pergudangan dan Jasa Penunjang Angkutan 56,67% (jasa terminal). Rendah = I-36 Angkutan Laut 29,51% (banyak biaya antara: bahan bakar, sewa, dll.). I-35 Angkutan Darat 48,04%.",
};
export const RASIO_NILAI_TAMBAH_OUTPUT_RITEL: ParamDaerah = {
  nilai: 63.2, rendah: 40.2, tinggi: 63.2, satuan: "% dari output", status: "diestimasi",
  sumber: IO_JATENG,
  catatan: "Nilai = I-33 Perdagangan Besar dan Eceran 63,18% (dari output berupa marjin). Rendah = I-41 Penyediaan Makan Minum 40,15%.",
};
/** produktivitas rata-rata seluruh ekonomi Kendal */
export const PDRB_PER_PEKERJA: ParamDaerah = {
  nilai: 104.56, rendah: 104.56, tinggi: 104.56, satuan: "Rp juta/orang/tahun", status: "diestimasi",
  sumber: `Dihitung dari ${PDRB_BPS}, Tabel 3.1 hal. 42 (PDRB 2025) dan ${DDA_BPS}, Tabel 3.2.5 hal. cetak 69 (halaman PDF 122; Sakernas Agustus 2025: 617.731 orang bekerja)`,
  catatan: "Rumus: PDRB ADHB 2025 Rp64.590,80 miliar ÷ 617.731 pekerja = Rp104,56 juta/pekerja/tahun. Rata-rata seluruh ekonomi (didorong industri pengolahan di KEK: Rp183,0 juta/pekerja); produktivitas sektor logistik dan ritel lebih rendah, lihat varian per sektor. Pekerja dari survei contoh kabupaten (galat sampel tidak diterbitkan di sumber).",
};
/** varian per sektor: PDRB sektor 2025 ÷ pekerja sektor (Sakernas Agustus 2025, Tabel 3.2.5 hal. cetak 67 dan 69, halaman PDF 120 dan 122) */
export const PDRB_PER_PEKERJA_LOGISTIK: ParamDaerah = {
  nilai: 62.55, rendah: 62.55, tinggi: 104.56, satuan: "Rp juta/orang/tahun", status: "diestimasi",
  sumber: `${PDRB_SEKTOR}; pekerja: ${DDA_BPS}, Tabel 3.2.5 hal. cetak 67 (halaman PDF 120)`,
  catatan: "Nilai = sektor H Transportasi dan Pergudangan: Rp1.681,81 miliar ÷ 26.888 pekerja = Rp62,55 juta. Itu rata-rata angkutan setempat (banyak usaha kecil); terminal pelabuhan modern padat modal bisa jauh lebih produktif per pekerja, sehingga jumlah pekerja yang dihitung dari angka ini cenderung terlalu besar. Tinggi = rata-rata seluruh ekonomi (hanya batas sensitivitas, bukan data pelabuhan).",
};
export const PDRB_PER_PEKERJA_RITEL: ParamDaerah = {
  nilai: 77.61, rendah: 45.76, tinggi: 104.56, satuan: "Rp juta/orang/tahun", status: "diestimasi",
  sumber: `${PDRB_SEKTOR}; pekerja: ${DDA_BPS}, Tabel 3.2.5 hal. cetak 67 (halaman PDF 120): G 100.210, I 59.741 pekerja`,
  catatan: "Nilai = sektor G Perdagangan Besar dan Eceran, Reparasi Kendaraan: Rp7.777,49 miliar ÷ 100.210 pekerja = Rp77,61 juta (mencakup grosir dan reparasi, bukan hanya ritel). Rendah = sektor I Akomodasi dan Makan Minum: Rp2.734,02 miliar ÷ 59.741 = Rp45,76 juta (proksi gerai makanan/pasar kecil). Tinggi = rata-rata seluruh ekonomi (sensitivitas).",
};
/** margin kotor ritel: untuk mengubah perputaran transaksi (nilai penjualan) menjadi output sektor perdagangan, yang dalam tabel I-O hanya MARJIN */
export const MARJIN_PERDAGANGAN_RITEL: ParamDaerah = {
  nilai: 22, rendah: 15, tinggi: 30, satuan: "% dari nilai penjualan", status: "asumsi",
  sumber: "Titik acuan satu pengecer modern: PT Sumber Alfaria Trijaya Tbk (Alfamart) 2025: pendapatan neto Rp126,73 T, laba kotor Rp27,75 T = 21,9% (2024: Rp25,36 T ÷ Rp118,22 T = 21,5%), dibaca dari ringkasan pemberitaan https://stockwatch.id/pendapatan-tembus-rp12673-triliun-alfamart-amrt-bukukan-laba-rp341-triliun-di-2025/amp dan https://investasi.kontan.co.id/news/alfamart-amrt-bukukan-laba-rp-341-triliun-di-2025-manajemen-ungkap-pendorongnya (akses 2026-12-13; laporan keuangan emiten belum dibuka langsung)",
  catatan: "ASUMSI ilustratif, bukan statistik Kendal. Nilai ≈ margin kotor satu jaringan minimarket (21,9%). Rentang 15–30% sengaja lebar untuk pasar rakyat dan gerai mal (tidak ada sumber untuk batasnya). Pemakaian: output ritel ≈ perputaran transaksi × margin; PDRB-nya (nilai tambah) ≈ output ritel × RASIO_NILAI_TAMBAH_OUTPUT_RITEL. Perlu data dari BPS Kab. Kendal (Survei Tahunan Perdagangan) untuk margin lokal.",
};
/** pembanding: sumbangan KEK terhadap ekonomi Kendal */
export const KONTRIBUSI_KEK_PDRB_KENDAL: ParamDaerah = {
  nilai: 24.33, rendah: 24.33, tinggi: 24.33, satuan: "% dari PDRB", status: "teramati",
  sumber: "Investortrust.id 18 Nov 2026, https://investortrust.id/business/122903/investasi-kek-kendal-capai-rp-107-4-triliun-serap-128809-tenaga-kerja (akses 2026-12-13): 'KEK Kendal menyumbang 24,33% terhadap total PDRB Kabupaten Kendal' dan 57,18% terhadap industri pengolahan; pernyataan pada rapat Monev Sekretariat Dukungan Kabinet (sumber sekunder, berita)",
  catatan: "Pembanding konteks, bukan masukan hitung. Kira-kira Rp15,7 triliun dari PDRB 2025 (24,33% × 64.590,80); dasar penghitungan dan tahun resminya tidak diterbitkan dalam artikel. Sebagai silang: industri pengolahan Kendal 2025 Rp27.144,37 miliar × 57,18% = Rp15,52 triliun (24,0% PDRB), selisih kecil dengan 24,33%.",
};

// ── belanja penduduk (Susenas Maret 2025) ──
/** pengeluaran per kapita setahun penduduk Kendal (Susenas/BPS) dan bagian yang dibelanjakan di ritel */
export const BELANJA_PER_KAPITA_TAHUN: ParamDaerah = {
  nilai: 16.515, rendah: 12.835, tinggi: 33.893, satuan: "Rp juta/orang/tahun", status: "teramati",
  sumber: `${DDA_BPS}, Tabel 10.1 hal. cetak 369 (halaman PDF 422); batas atas dari ${PDRB_BPS}, Tabel 3.6 hal. 47 (halaman PDF 63)`,
  catatan: "Nilai = Susenas Maret 2025: Rp1.376.240 per kapita sebulan × 12 = Rp16,515 juta/tahun (makanan Rp718.766 + bukan makanan Rp657.474). Rendah = Susenas 2024: Rp1.069.599 × 12 = Rp12,835 juta (2025 naik 28,7% dari 2024; lonjakan besar, kemungkinan variasi contoh survei kabupaten). Tinggi = konsumsi rumah tangga per kapita menurut PDRB 2025 Rp33.892,66 ribu (neraca nasional: memasukkan sewa imputasi dan koreksi suplai).",
};
export const PANGSA_BELANJA_RITEL: ParamDaerah = {
  nilai: 42.72, rendah: 29.55, tinggi: 56.42, satuan: "% dari pengeluaran", status: "diestimasi",
  sumber: `Dihitung dari ${DDA_BPS}, Tabel 10.1 hal. cetak 369 (halaman PDF 422) dan Tabel 10.2 hal. 370 (halaman PDF 423), Susenas Maret 2025`,
  catatan: "Pangsa = kelompok komoditas yang lazim dibeli di toko/pasar/mal. Nilai: bahan makanan 29,55% + rokok 5,38% + pakaian/alas kaki 2,30% + komoditas tahan lama 5,49% = 42,72% (pembagi Rp1.376.240). Rendah: hanya bahan makanan (29,55%). Tinggi: ditambah seluruh 'aneka komoditas dan jasa' 13,70% = 56,42% (sebagian kelompok ini jasa). Dikeluarkan: makanan/minuman jadi 17,30% (dibeli di warung/restoran), perumahan 21,10%, pajak/asuransi 3,46%, pesta 1,72%. Pengelompokan ini pertimbangan penyusun; bagian yang lewat satu mal/pasar tertentu jauh lebih kecil dan tidak ada datanya.",
};

// ── KEK Kendal ──
/** jumlah perusahaan (tenant) terdaftar di KEK Kendal */
export const JUMLAH_PERUSAHAAN_KEK_KENDAL: ParamDaerah = {
  nilai: 144, rendah: 69, tinggi: 144, satuan: "perusahaan", status: "teramati",
  sumber: `144 pelaku usaha kumulatif s.d. triwulan III 2026 (rapat Monev Setkab; Direktur BUPP KEK Kendal): Investortrust.id 18 Nov 2026 https://investortrust.id/business/122903/investasi-kek-kendal-capai-rp-107-4-triliun-serap-128809-tenaga-kerja (akses 2026-12-13), juga Katadata 18 Nov 2026; rincian status: ${KEK_KIJA}`,
  catatan: "Nilai = seluruh pelaku usaha terdaftar (144). Rendah = hanya yang beroperasi atau komisioning (69, Agustus 2026). 144 = 69 beroperasi + 27 konstruksi + 48 desain/perencanaan. Untuk kebutuhan angkut nyata pakai JUMLAH_PERUSAHAAN_KEK_BEROPERASI. Pembanding: 136 (akhir 2025, PT KIK), 139 (triwulan I 2026, Fortune IDN 19 Mei 2026); awal 2024 hanya 33 dari 99 beroperasi.",
};
export const JUMLAH_PERUSAHAAN_KEK_BEROPERASI: ParamDaerah = {
  nilai: 69, rendah: 69, tinggi: 144, satuan: "perusahaan", status: "teramati",
  sumber: KEK_KIJA,
  catatan: "Nilai = tenant beroperasi atau komisioning, Agustus 2026 (69), basis permintaan kargo yang nyata saat ini. Tinggi = bila seluruh 144 pelaku usaha terdaftar sudah beroperasi (batas atas, bukan prakiraan); sisanya 27 dalam konstruksi dan 48 dalam desain/perencanaan. Perluasan fase II (1.000 ha, diumumkan Juli 2026) belum punya jumlah tenant.",
};
