// KATALOG templat proyek (data). Menambah jenis proyek = menambah satu objek TemplatProyek di sini; mesin (proyek-umum.ts) tidak berubah.
// ATURAN KEJUJURAN: angka dari studi kelayakan pelabuhan Kendal diberi sumber berkas; angka lain berstatus "asumsi" (tak bersumber) dengan rentang dan alasan.
// Templat non-pelabuhan memakai acuan lazim yang BELUM diverifikasi pada sumber primer (tidak ada pencarian web di jalur ini); karena itu semuanya "asumsi".
// URUTAN AKSI: `aksi[0]` adalah aksi bawaan katalog dan HARUS menaikkan titik sempit awal sistem (diuji): menambah tahap yang bukan titik sempit tidak menaikkan layanan sama sekali.
// UKURAN BAWAAN aksi pertama pada templat tak bersumber = ukuran berguna (usulan.ts: ukuranBerguna: naikkan titik sempit sampai tahap berikutnya atau permintaan) dibulatkan ke atas seperti
// pengusul, bukan disetel pada hasil rasio manfaat-biaya (diuji). Pelabuhan mengikuti ukuran desain FS (pengerukan 4,25 m) walau jauh di atas ukuran berguna; kelebihannya dilaporkan pada alasan keputusan.
import type { AksiTemplat, EfekAksi, KanalDampak, NilaiBerlabel, Rentang, TahapKapasitas, TemplatProyek } from "./dampak-tipe.ts";
import type { Status } from "./jenis.ts";
import { validasiTemplat } from "./templat-validasi.ts";

const FS = "E:/fs-pelabuhan-kendal";
const FS_TEKNIS = `${FS}/asumsi/teknis.yaml`, FS_PASAR = `${FS}/asumsi/pasar.yaml`, FS_MODEL = `${FS}/asumsi/model-finansial.yaml`, FS_EKO = `${FS}/asumsi/ekonomi.yaml`;
const FS_LEDGER = `${FS}/model/teknis.py: capex_ledger()`, FS_HASIL = `${FS}/keluaran/ekonomi-kelembagaan.json: ecba.12.biaya_umum_pengguna`;
const FS_DATA = `${FS}/data/DATA-MASTER.csv`;
const ASM = "asumsi penyusun";
const PARAM_REPO = "web/app/atlas/simulasi/permainan/mesin/parameter.ts (paket ilustratif, status asumsi)";

const R = (rendah: number, dasar: number, tinggi: number): Rentang => ({ rendah, dasar, tinggi });
/** angka tak bersumber: wajib berrentang + alasan */
const asm = (r: number, d: number, t: number, alasan: string, sumber = ASM): NilaiBerlabel => ({ rentang: R(r, d, t), status: "asumsi", sumber, alasan });
/** angka diturunkan dari sumber (FS, data) */
const est = (r: number, d: number, t: number, sumber: string, alasan: string, status: Status = "diestimasi"): NilaiBerlabel => ({ rentang: R(r, d, t), status, sumber, alasan });
const tetap = (v: number, sumber: string, alasan: string, status: Status = "teramati"): NilaiBerlabel => ({ rentang: R(v, v, v), status, sumber, alasan });

const tahap = (id: string, label: string, satuanFisik: string, urutan: number, kapasitasAwal: NilaiBerlabel, deskripsiAwam: string): TahapKapasitas => ({ id, label, satuanFisik, urutan, kapasitasAwal, deskripsiAwam });
const kap = (tahapId: string, koef: Rentang, status: Status, sumber: string, alasan: string, pangkat?: { eksponen: number; acuan: number }): EfekAksi => ({ jenis: "kapasitas", tahap: tahapId, koefisien: koef, status, sumber, alasan, pangkat });
const aksi = (a: Omit<AksiTemplat, "efek"> & { efek: EfekAksi[] }): AksiTemplat => a;

// ---- kanal dampak bersama ------------------------------------------------------------------------------------------------------
const kanalBelanjaLokal = (): KanalDampak => ({
  id: "belanja_lokal_konstruksi", label: "Belanja lokal saat konstruksi", satuan: "Rp miliar", basis: "belanja_konstruksi",
  koefisien: est(0.55, 0.70, 0.85, `${FS_EKO}: belanja_lokal (label E; rujukan bahan/lap-nie.md §3.2 dan PROMPT.md §12.1)`, "Bagian belanja konstruksi yang jatuh pada pemasok dan tenaga kerja di Jawa Tengah; amplop uji tanpa daftar pemasok."),
  rantaiSebab: ["Proyek dibangun", "Belanja konstruksi tahunan", "Sebagian dibelanjakan pada pemasok dan pekerja setempat"],
  penjelasanAwam: "Dari setiap rupiah konstruksi, sekian bagian beredar di ekonomi lokal selama pembangunan.",
});
const kanalTkKonstruksi = (): KanalDampak => ({
  id: "tenaga_kerja_konstruksi", label: "Tenaga kerja konstruksi", satuan: "orang-tahun", basis: "belanja_konstruksi",
  koefisien: asm(2.0, 3.2, 4.5, "Orang-tahun per Rp miliar belanja konstruksi; rentang di sekitar nilai paket ilustratif (3,2) tanpa data upah dan komposisi pekerja.", PARAM_REPO),
  rantaiSebab: ["Belanja konstruksi tahunan", "Upah dan jam kerja yang dibeli", "Orang-tahun kerja"],
  penjelasanAwam: "Perkiraan banyak orang-tahun kerja yang tercipta selama proyek dibangun; bukan jumlah pekerja tetap.",
});
const kanalLayananTambahan = (id: string, label: string, satuan: string): KanalDampak => ({
  id, label, satuan, basis: "tertangani_tambahan", koefisien: tetap(1, "identitas simulasi (F16)", "Selisih layanan tertangani dengan − tanpa proyek."),
  rantaiSebab: ["Kapasitas tahap titik sempit naik", "Kapasitas sistem naik", "Lebih banyak permintaan tertangani"],
  penjelasanAwam: "Tambahan permintaan yang kini terlayani karena titik sempit diperlebar.",
});
const kanalHemat = (id: string, label: string, penjelasan: string): KanalDampak => ({
  id, label, satuan: "Rp miliar", basis: "penghematan_biaya", koefisien: tetap(1, "identitas simulasi (F17)", "Manfaat pengguna: biaya pengguna tanpa − dengan proyek."),
  rantaiSebab: ["Antrean dan biaya per satuan layanan turun", "Lebih banyak pengguna memakai sistem dibanding alternatif", "Biaya total pengguna turun"],
  penjelasanAwam: penjelasan,
});
/** rantai industri (simpul transportasi dan kawasan) dengan koefisien bersumber FS pelabuhan/data KEK Kendal bila ada */
const rantaiIndustri = (dari: string): KanalDampak[] => [
  {
    id: "investasi_industri", label: "Investasi industri tertarik", satuan: "Rp miliar", basis: `kanal:${dari}`, lagTahun: 1,
    koefisien: asm(0.5, 2.0, 5.0, "Rupiah investasi baru per rupiah penghematan tahunan; jauh di bawah kapitalisasi penuh (≈1/diskonto ≈ 11) karena hanya sebagian penghematan memicu keputusan investasi. Tidak ada elastisitas terukur untuk Kendal."),
    rantaiSebab: ["Biaya logistik pengguna turun", "Industri pengguna lebih untung", "Sebagian menambah investasi satu tahun kemudian"],
    penjelasanAwam: "Penghematan biaya logistik membuat sebagian pabrik menanam investasi baru satu tahun kemudian.",
  },
  {
    id: "pdrb_tambahan", label: "PDRB tambahan", satuan: "Rp miliar/tahun", basis: "stok:investasi_industri",
    koefisien: asm(0.111, 0.155, 0.194, "Output per rupiah investasi (0,143–0,25; ICOR 4–7, asumsi) × pengganda NTB tipe I sektor operasi pelabuhan 0,7757 (BPS I-O Jateng 2016 via FS: ekonomi-kelembagaan.json makro.pengganda.I-39).", `${FS}/keluaran/ekonomi-kelembagaan.json: makro.pengganda.I-39 (pengganda); ICOR asumsi`),
    rantaiSebab: ["Investasi tertanam", "Output pabrik per tahun", "Nilai tambah (PDRB) via pengganda input-output"],
    penjelasanAwam: "Investasi yang tertanam menghasilkan nilai tambah ekonomi setiap tahun; angka ini TIDAK dijumlahkan ke manfaat proyek (hitung ganda).",
  },
  {
    id: "tenaga_kerja", label: "Tenaga kerja (langsung + tak langsung)", satuan: "orang", basis: "stok:investasi_industri", jenisNilai: "tingkat",
    koefisien: est(0.35, 0.67, 0.95, `${FS_DATA}: KEK Kendal tenaga kerja 74.835 orang (TW III 2026, label S) ÷ realisasi investasi KIK 112 triliun Rp (label S)`, "Dasar 0,67 orang per Rp miliar dari data KEK Kendal; batas bawah/atas asumsi (padat modal vs padat karya)."),
    rantaiSebab: ["Investasi tertanam", "Pabrik merekrut sesuai intensitas tenaga kerja", "Pekerja langsung dan tak langsung"],
    penjelasanAwam: "Jumlah pekerja yang tertopang oleh investasi tambahan, memakai perbandingan nyata pekerja per investasi di KEK Kendal.",
  },
  {
    id: "penerimaan_daerah", label: "Penerimaan daerah", satuan: "Rp miliar/tahun", basis: "kanal:pdrb_tambahan",
    koefisien: asm(0.003, 0.008, 0.015, "Pajak dan retribusi daerah per rupiah PDRB tambahan; PAD/PDRB kabupaten kecil. Data PAD dan bagi hasil Kendal belum ada di FS (penerimaan_PAD_terkonfirmasi = None)."),
    rantaiSebab: ["PDRB tambahan", "Pajak dan retribusi daerah", "Penerimaan daerah"],
    penjelasanAwam: "Perkiraan tambahan pajak dan retribusi daerah dari kegiatan ekonomi baru; data resmi belum tersedia.",
  },
];

const CAT_JUJUR = "Simulasi bersyarat asumsi (bukan prediksi) dan bukan model ML yang dilatih pada data Kendal.";

// =====================================================================================================================================
// 1. PELABUHAN (sumber utama: FS pelabuhan Kendal). Satuan layanan: ton ekuivalen/tahun (1 TEU ≈ 10 ton ekuivalen, asumsi 8–14).
// =====================================================================================================================================
export const TEMPLAT_PELABUHAN: TemplatProyek = {
  id: "pelabuhan", label: "Pelabuhan (dermaga, alur, terminal)", arketipe: "simpul_transportasi", kategori: "Transportasi",
  deskripsiAwam: "Perluasan dermaga, pengerukan alur dan kolam, pelebaran lapangan penumpukan, penambahan crane, dan jalan akses. Kapasitas pelabuhan ditentukan tahap yang paling sempit.",
  ikon: "anchor",
  lokasiBawaan: { lon: 110.2874144, lat: -6.9182483, nama: "Pelabuhan Kendal", sumber: `${FS_DATA}: atlas-8022cc8af0d598e207b6 (lintang), atlas-aef5ce6b83ac7cd633ce (bujur); koordinat alur legal ditelusuri terpisah` },
  tahap: [
    tahap("dermaga", "Dermaga", "m dermaga", 1, asm(150_000, 300_000, 450_000, "Panjang dermaga eksisting dan throughput saat ini tidak ada di FS (ton_Kendal 2026 = 0); nilai ini asumsi pelabuhan kecil beroperasi terbatas."), "Panjang tambatan tempat kapal bersandar."),
    tahap("alur", "Alur dan kolam", "m kedalaman", 2, asm(50_000, 100_000, 180_000, "Kapasitas pada draf kapal ±2,5 m (dasar kolam 2,75 m di bawah LWS dikurangi UKC 10%), dihitung dari rumus kapasitas alur pada ambang kedalaman awal; ketergantungan pada jendela pasang membuatnya asumsi."), "Kedalaman alur dan kolam yang menentukan ukuran kapal yang bisa masuk."),
    tahap("lapangan", "Lapangan penumpukan", "ha", 3, asm(100_000, 250_000, 400_000, "Luas lapangan eksisting tidak ada di FS."), "Tempat menumpuk kargo sebelum diangkut."),
    tahap("peralatan", "Peralatan bongkar muat", "unit crane", 4, asm(150_000, 350_000, 500_000, "Peralatan eksisting tidak terdokumentasi di FS."), "Crane dan alat yang memindahkan kargo kapal–darat."),
    tahap("akses", "Jalan akses darat", "lajur", 5, asm(800_000, 1_200_000, 2_000_000, "Kapasitas truk pada jalan masuk pelabuhan belum dihitung di FS (hanya rencana biaya akses)."), "Jalan dan gerbang untuk truk menuju pelabuhan."),
  ],
  tahapNominal: "dermaga",
  aksi: [
    aksi({
      id: "pengerukan_alur", label: "Pengerukan alur dan kolam", satuanBesaran: "m kedalaman tambahan", tahapSasaran: "alur",
      deskripsiAwam: "Memperdalam alur dan kolam sehingga kapal lebih besar bisa masuk dan membawa lebih banyak muatan per kunjungan.", besaranMin: 0.5, besaranMaks: 10, besaranBawaan: 4.25, durasiBawaanTahun: 2,
      biayaPerSatuan: est(27, 47, 95, `${FS_TEKNIS}: harga_tshd_2023 (Rp46.600–147.907/m³), eskalasi_harga_keruk, jasa_paket 0,071; volume ≈540.000 m³ per m kedalaman (alur 3.500 m × 100 m + kolam 187.000 m²)`, "Cek silang: FS aktivasi −7 m (Rp310 miliar total) memuat ±4,25 m pengerukan ≈ Rp200 miliar."),
      efek: [
        kap("alur", R(2_470, 4_940, 7_400), "asumsi", `${FS_TEKNIS}: kapal (DWT–sarat), jendela_pasang, kecepatan_alur, jeda_manuver, kerja_efektif; eksponen 3,3 dari tabel kapal`, "Kapasitas alur = kunjungan/tahun (≈670, dari jendela pasang 4 jam) × muatan per kunjungan yang naik ≈ sarat^3,3 (kargo 4.000 DWT bersarat 6,3 m → 33.937 DWT bersarat 11,4 m). Kunjungan/tahun dan muatan keduanya asumsi.", { eksponen: 3.3, acuan: 2.5 }),
        { jenis: "biaya_satuan", koefisien: R(0, 0.015, 0.10), pangkat: { eksponen: 1, acuan: 2.5 }, status: "asumsi", sumber: `${FS_HASIL}: biaya umum per TEU dengan Kendal Rp4,137 juta vs tanpa Rp4,192 juta (selisih 1,3%)`, alasan: "Elastisitas skala ekonomi kapal. Dasar 0,015 dikalibrasi agar program penuh (−12 m) menghemat sebesar yang dihitung FS (≈1,3% biaya umum per TEU); batas atas 0,10 adalah uji teori skala ekonomi (DWT^-0,2 sampai -0,3) yang FS tidak ukur." },
      ],
    }),
    aksi({
      id: "perluasan_dermaga", label: "Perluasan dermaga", satuanBesaran: "m panjang dermaga", tahapSasaran: "dermaga",
      deskripsiAwam: "Menambah panjang dermaga agar lebih banyak kapal bisa bersandar bersamaan.", besaranMin: 50, besaranMaks: 1000, besaranBawaan: 250, durasiBawaanTahun: 3,
      biayaPerSatuan: est(3.8, 5.0, 7.3, `${FS_LEDGER}: KDL-TERM-01/DERMAGA/T2 (Rp2.600 miliar) ÷ dermaga_t2 500 m; faktor 0,75–1,45`, "Biaya dermaga terminal peti kemas per meter; dermaga curah lebih murah (tidak dirinci di FS)."),
      efek: [kap("dermaga", R(8_100, 12_200, 19_000), "diestimasi", `${FS_MODEL}: terminal_i kapasitas 610.000 TEU ÷ ${FS_TEKNIS}: dermaga_t2 500 m, × 10 ton/TEU`, "Kapasitas terminal dibagi panjang dermaga; rentang dari dermaga_t2 450–600 m dan 8–14 ton/TEU.")],
    }),
    aksi({
      id: "pelebaran_terminal", label: "Pelebaran terminal / lapangan penumpukan", satuanBesaran: "ha lapangan", tahapSasaran: "lapangan",
      deskripsiAwam: "Memperluas lapangan penumpukan dan memadatkan tanahnya agar lebih banyak kargo bisa menunggu diangkut.", besaranMin: 2, besaranMaks: 60, besaranBawaan: 14, durasiBawaanTahun: 3,
      biayaPerSatuan: est(36, 51, 90, `${FS_LEDGER}: LAPANGAN/T2 Rp850 miliar ÷ lahan_cy_t2 22 ha (≈39) ditambah PERBAIKAN-TANAH/T2 Rp1.200 miliar ÷ 75 ha (≈16); faktor 0,75–1,8`, "Gabungan lapangan dan pematangan tanah per hektare."),
      efek: [kap("lapangan", R(120_000, 486_000, 1_020_000), "diestimasi", `${FS_TEKNIS}: slot_cy_per_ha 140–215, susun 3–5, yor 0,55–0,78, dwell 3–7 hari`, "TEU/ha·tahun = slot × susun × YOR × 365/dwell (48.600 TEU/ha dasar), × 10 ton/TEU. Rentang lebar karena empat parameter FS berstatus estimasi.")],
    }),
    aksi({
      id: "peralatan_bongkar_muat", label: "Peralatan bongkar muat (paket crane)", satuanBesaran: "paket (1 STS + 2,5 RTG + alat pendukung)", tahapSasaran: "peralatan",
      deskripsiAwam: "Menambah crane tepi dermaga dan crane lapangan agar kapal dibongkar muat lebih cepat.", besaranMin: 1, besaranMaks: 8, besaranBawaan: 2, durasiBawaanTahun: 2,
      biayaPerSatuan: est(290, 342, 430, `${FS_LEDGER}: STS/T2 Rp650 miliar ÷ 4 unit (162), RTG/T2 Rp520 miliar ÷ 10 unit (52) × 2,5, alat pendukung Rp200 miliar ÷ 4`, "Paket per STS; faktor harga STS 0,90–1,25, RTG 0,90–1,28 dari FS."),
      efek: [kap("peralatan", R(1_000_000, 1_525_000, 2_000_000), "diestimasi", `${FS_MODEL}: terminal_i kapasitas 610.000 TEU ÷ ${FS_TEKNIS}: sts_t2 4 unit; laju_gerakan_sts 20–32 box/jam`, "152.500 TEU per STS dari desain FS, × 10 ton/TEU.")],
    }),
    aksi({
      id: "akses_darat", label: "Pelebaran jalan akses darat", satuanBesaran: "lajur tambahan", tahapSasaran: "akses",
      deskripsiAwam: "Menambah lajur jalan dan gerbang untuk truk menuju pelabuhan.", besaranMin: 1, besaranMaks: 4, besaranBawaan: 1, durasiBawaanTahun: 2,
      biayaPerSatuan: est(120, 200, 320, `${FS_LEDGER}: AKSES/T2 Rp400 miliar + AKSES/T3 Rp100 miliar (paket akses 2 lajur tambahan)`, "Paket akses FS dibagi dua lajur; panjang akses tidak dirinci."),
      efek: [kap("akses", R(300_000, 600_000, 900_000), "asumsi", ASM, "Tambahan kapasitas per lajur truk (±1.200 truk/hari-lajur praktis × ±15 ton ekuivalen); FS belum menghitung kapasitas jalan akses.")],
    }),
  ],
  permintaan: {
    penggerak: "volume kargo curah dan peti kemas yang berminat lewat Pelabuhan Kendal (KEK Kendal dan kawasan industri sekitarnya)", satuanLayanan: "ton ekuivalen", areaLayanan: null,
    awal: est(770_000, 1_100_000, 1_760_000, `${FS_MODEL}: tahap.aktivasi volume 330.000 ton + pasar peti kemas 2033 130.000 TEU (mundur ke 2026 pada ±7%/tahun); skenario ${FS_MODEL}: permintaan Rendah 0,70/Rencana 1,00/Tinggi 1,60`, "Permintaan potensial bersyarat adanya layanan; FS memperlakukan arus ini sebagai pangsa dari kolam pelabuhan lain, bukan bangkitan baru (tanpa_bangkitan = 0)."),
    pertumbuhanPerTahun: est(0.01, 0.04, 0.06, `${FS_PASAR}: faktor_pertumbuhan_teu [0,01; 0,04; 0,06]`, "Pertumbuhan TEU FS dipakai untuk seluruh kargo ekuivalen."),
  },
  biaya: {
    dasarPerSatuanRpRibu: est(400, 424, 460, `${FS_HASIL}: biaya umum pengguna per TEU Rp4,137–4,192 juta ÷ 10 ton/TEU`, "Biaya umum (laut + bongkar muat + darat) per ton ekuivalen; ditetapkan sedikit di atas rute alternatif karena pelabuhan awal belum efisien."),
    alternatifPerSatuanRpRibu: est(400, 419, 460, `${FS_HASIL}: biaya_umum_pengguna_TEU_tanpa (Rp637,2 miliar ÷ 151.978 TEU = Rp4,192 juta/TEU)`, "Biaya bila kargo beralih ke rute alternatif (Tanjung Emas dan lainnya)."),
    nilaiTungguPerHariRpRibu: asm(3, 7, 15, "Biaya modal kargo yang menunggu: nilai ±Rp10 juta/ton ekuivalen × 25%/tahun ÷ 365 (asumsi nilai barang)."),
    waktuLayananHari: asm(0.8, 1.5, 2.5, "Waktu satu kunjungan kapal di tambatan; FS memuat dwell peti kemas 3–7 hari tetapi bukan waktu tambat kapal."),
    variasiKuadrat: asm(0.5, 0.75, 1.0, "Kingman (ca²+cs²)/2 dengan ca²=1 (kedatangan acak) dan cs² 0–1."),
    utilisasiFisikPadaKapasitas: est(0.48, 0.65, 0.73, `${FS_TEKNIS}: bor [0,48; 0,65; 0,73]`, "BOR operasi/antrean konsep FS: kapasitas praktis dicapai pada BOR 0,65."),
  },
  waktu: { rampaTahun: 4 },
  umurEkonomisTahun: est(25, 30, 50, `${FS}/PROMPT.md §9.1 (horizon dasar sampai 2061 = ±30 tahun operasi setelah Tahap 2; masa konsesi umumnya 30–50 tahun; umur dermaga ±50 tahun, peralatan ±20–25 tahun dengan penggantian); ${FS_TEKNIS}: umur_desain 50 tahun (label S)`,
    "Dasar 30 tahun = horizon operasi dasar FS; batas bawah 25 = siklus penggantian peralatan terminal 20–25 tahun; batas atas 50 = umur dermaga dan ujung masa konsesi umum. Tahun operasi setelah umur ini tidak dihitung, dan nilai sisa tidak ditambahkan (FS: bukan perpetuitas)."),
  opexRasio: est(0.0025, 0.02, 0.04, `${FS_MODEL}: pemeliharaan 22/8.800 (terminal), 12/310 (aktivasi); tetap 150/8.800`, "Operasi tetap + pemeliharaan sebagai bagian investasi; rentang dari terminal vs aktivasi."),
  dampakTurunan: [
    kanalLayananTambahan("volume_tambahan", "Volume kargo tambahan", "ton ekuivalen/tahun"),
    kanalHemat("penghematan_logistik", "Penghematan biaya logistik pengguna", "Biaya logistik industri pengguna turun karena antrean berkurang dan kapal lebih besar; kecil bila rute alternatif sudah murah (temuan FS: ±1,3% biaya umum per TEU)."),
    ...rantaiIndustri("penghematan_logistik"),
    kanalBelanjaLokal(), kanalTkKonstruksi(),
  ],
  sumber: `${FS} (README.md, asumsi/teknis.yaml, pasar.yaml, model-finansial.yaml, ekonomi.yaml; model/teknis.py capex_ledger); sisa asumsi penyusun`,
  status: "diestimasi",
  catatan: [
    "FS pelabuhan menyimpulkan ENPV/BCR parsial belum menguntungkan dan manfaat bergantung pada kiriman, waktu dan biaya umum per rute yang belum terukur; hasil templat ini mengikuti kehati-hatian itu.",
    "Komponen belum terukur (FS): biaya eksternal, eksternalitas angkutan, nilai sisa, sumber daya, nilai waktu. Tidak ada di rasio manfaat-biaya; nilai sisa tidak ditambahkan, horizon penilaian berhenti pada umur ekonomis aset.",
    "Volume tambahan bisa berasal dari pelabuhan lain (perpindahan), bukan kargo baru; kanal dampak turunan tidak mengurangi perpindahan itu.",
    CAT_JUJUR,
  ],
};

// =====================================================================================================================================
// 2. RUMAH SAKIT (layanan_area, terikat keluarga 'kesehatan'). Satuan: kunjungan setara/tahun (rawat jalan + rawat inap diubah ke kunjungan).
// =====================================================================================================================================
export const TEMPLAT_RUMAH_SAKIT: TemplatProyek = {
  id: "rumah_sakit", label: "Rumah sakit", arketipe: "layanan_area", kategori: "Kesehatan", keluargaAkses: "kesehatan", ikon: "hospital",
  faktorKapasitasKeluarga: asm(0.8, 1, 1.25, "Satu kunjungan setara rumah sakit dianggap satu kunjungan pada ukuran keluarga kesehatan (parameter.ts); belum dikalibrasi dengan data kunjungan rumah sakit Kendal."),
  deskripsiAwam: "Menambah tempat tidur, tenaga medis, IGD, penunjang (laboratorium dan radiologi), farmasi, atau akses. Layanan rumah sakit ditentukan oleh unsur yang paling sempit, bukan hanya jumlah tempat tidur.",
  tahap: [
    tahap("tempat_tidur", "Tempat tidur", "tempat tidur", 1, asm(60_000, 80_000, 100_000, "Rumah sakit tipe C ±100 tempat tidur × 800 kunjungan setara per tempat tidur; tanpa data fasilitas setempat."), "Jumlah tempat tidur rawat inap."),
    tahap("tenaga_medis", "Tenaga medis", "tim dokter+perawat", 2, asm(65_000, 90_000, 110_000, "Sembilan tim ×10.000 kunjungan; tanpa data kepegawaian."), "Dokter dan perawat yang bertugas."),
    tahap("igd_tindakan", "IGD dan ruang tindakan", "bay", 3, asm(60_000, 85_000, 105_000, "Enam bay × ±14.000 kunjungan setara."), "Ruang gawat darurat dan ruang tindakan."),
    tahap("penunjang", "Penunjang (laboratorium, radiologi)", "paket", 4, asm(80_000, 110_000, 140_000, "Tiga paket × ±35.000."), "Laboratorium dan radiologi."),
    tahap("farmasi", "Farmasi dan obat", "paket", 5, asm(110_000, 150_000, 190_000, "Tiga paket × ±50.000."), "Kecukupan obat dan layanan farmasi."),
    tahap("akses", "Akses dan ambulans", "unit", 6, asm(150_000, 200_000, 260_000, "Akses jalan masuk dan ambulans."), "Jalan masuk dan kendaraan rujukan."),
  ],
  tahapNominal: "tempat_tidur",
  aksi: [
    aksi({ id: "tambah_tempat_tidur", label: "Tambah tempat tidur", satuanBesaran: "tempat tidur", tahapSasaran: "tempat_tidur", deskripsiAwam: "Menambah ruang rawat inap.", besaranMin: 5, besaranMaks: 300, besaranBawaan: 10, durasiBawaanTahun: 2,
      biayaPerSatuan: asm(1.0, 1.8, 3.0, "Biaya bangunan dan alat per tempat tidur rumah sakit daerah; belum diverifikasi pada sumber primer."),
      efek: [kap("tempat_tidur", R(500, 800, 1100), "asumsi", ASM, "Rawat inap ±61 kasus/tempat tidur/tahun (BOR 0,75, ALOS 4,5 hari) × ±10 kunjungan setara + rawat jalan terkait.")] }),
    aksi({ id: "tambah_tenaga_medis", label: "Tambah tim tenaga medis", satuanBesaran: "tim", tahapSasaran: "tenaga_medis", deskripsiAwam: "Merekrut dan melatih tim dokter dan perawat tambahan.", besaranMin: 1, besaranMaks: 60, besaranBawaan: 6, durasiBawaanTahun: 1,
      biayaPerSatuan: asm(0.3, 0.5, 0.9, "Biaya awal (pelatihan dan peralatan) per tim; gaji masuk operasi, bukan investasi."),
      efek: [kap("tenaga_medis", R(6_000, 9_000, 13_000), "asumsi", ASM, "Kunjungan setara yang dapat ditangani satu tim per tahun.")] }),
    aksi({ id: "perluas_igd", label: "Perluas IGD dan ruang tindakan", satuanBesaran: "bay", tahapSasaran: "igd_tindakan", deskripsiAwam: "Menambah bay gawat darurat dan ruang tindakan.", besaranMin: 1, besaranMaks: 30, besaranBawaan: 4, durasiBawaanTahun: 2,
      biayaPerSatuan: asm(2.0, 3.5, 6.0, "Biaya ruang dan alat per bay."),
      efek: [kap("igd_tindakan", R(9_000, 14_000, 20_000), "asumsi", ASM, "Kunjungan setara per bay per tahun.")] }),
    aksi({ id: "tambah_penunjang", label: "Tambah penunjang laboratorium dan radiologi", satuanBesaran: "paket", tahapSasaran: "penunjang", deskripsiAwam: "Menambah alat laboratorium dan radiologi.", besaranMin: 1, besaranMaks: 10, besaranBawaan: 2, durasiBawaanTahun: 2,
      biayaPerSatuan: asm(8, 14, 25, "Biaya paket alat dan ruang."),
      efek: [kap("penunjang", R(20_000, 35_000, 50_000), "asumsi", ASM, "Kunjungan setara per paket per tahun.")] }),
    aksi({ id: "perkuat_farmasi", label: "Perkuat farmasi dan pasokan obat", satuanBesaran: "paket", tahapSasaran: "farmasi", deskripsiAwam: "Menambah gudang obat dan layanan farmasi.", besaranMin: 1, besaranMaks: 10, besaranBawaan: 1, durasiBawaanTahun: 1,
      biayaPerSatuan: asm(1, 2, 4, "Biaya gudang dan sistem pasokan per paket."),
      efek: [kap("farmasi", R(30_000, 50_000, 70_000), "asumsi", ASM, "Kunjungan setara per paket per tahun.")] }),
    aksi({ id: "perbaiki_akses", label: "Perbaiki akses dan tambah ambulans", satuanBesaran: "unit", tahapSasaran: "akses", deskripsiAwam: "Memperbaiki jalan masuk dan menambah kendaraan rujukan.", besaranMin: 1, besaranMaks: 20, besaranBawaan: 3, durasiBawaanTahun: 1,
      biayaPerSatuan: asm(0.8, 1.5, 3.0, "Biaya per unit."),
      efek: [kap("akses", R(15_000, 25_000, 40_000), "asumsi", ASM, "Kunjungan setara per unit per tahun.")] }),
  ],
  permintaan: {
    penggerak: "penduduk dalam area layanan rumah sakit", satuanLayanan: "kunjungan setara", areaLayanan: { menit: 30, moda: "motor" },
    awal: asm(90_000, 135_000, 200_000, "Dipakai bila penduduk area tidak tersedia: 150.000 penduduk × 0,9 kunjungan."),
    layananPerOrang: asm(0.5, 0.9, 1.4, "Bagian ±30% dari 3 kunjungan kesehatan/orang/tahun (paket ilustratif) yang dirujuk ke rumah sakit.", PARAM_REPO),
    pertumbuhanPerTahun: asm(0.005, 0.012, 0.02, "Cadangan bila lintasan penduduk per kecamatan tak tersedia: penduduk 0,8%/tahun (paket ilustratif) ditambah penuaan ±0,4%. Bila lintasan tersedia, bagian penduduk 0,8% diganti lintasan BPS per kecamatan (diestimasi) dan hanya sisanya (penuaan; asumsi, rentang −0,3% sampai +1,2%/tahun) yang berasal dari angka ini.", PARAM_REPO),
    pertumbuhanPendudukTersirat: 0.008,
  },
  biaya: {
    dasarPerSatuanRpRibu: asm(350, 600, 1000, "Biaya pasien per kunjungan setara (tarif, transport, waktu); tanpa data tarif setempat."),
    alternatifPerSatuanRpRibu: asm(900, 1500, 2500, "Biaya mencari layanan di rumah sakit lebih jauh atau menunda berobat."),
    nilaiTungguPerHariRpRibu: asm(20, 40, 80, "Kehilangan produktivitas per hari menunggu."),
    waktuLayananHari: asm(0.5, 1, 2, "Rata-rata lama satu episode layanan setara."),
    variasiKuadrat: asm(0.6, 0.9, 1.3, "Kingman: kedatangan acak, layanan bervariasi."),
    utilisasiFisikPadaKapasitas: asm(0.65, 0.75, 0.85, "BOR rumah sakit yang lazim dianggap sehat; belum diverifikasi."),
  },
  waktu: { rampaTahun: 1 },
  umurEkonomisTahun: asm(20, 30, 40, "Gedung rumah sakit lazim bertahan puluhan tahun sedangkan peralatan medis diganti tiap 10–15 tahun; rentang 20–40 tahun untuk campuran gedung dan alat. Belum bersumber dan belum diverifikasi; ganti dengan umur aset kajian teknis."),
  opexRasio: asm(0.05, 0.08, 0.12, "Operasi non-gaji per tahun sebagai bagian investasi; paket ilustratif kesehatan 0,06.", PARAM_REPO),
  dampakTurunan: [
    kanalLayananTambahan("warga_terlayani", "Kunjungan layanan tambahan", "kunjungan setara/tahun"),
    kanalHemat("biaya_dicegah", "Biaya warga yang dicegah", "Warga tak perlu lagi menempuh rujukan jauh atau menunda berobat."),
    { id: "tenaga_kerja_langsung", label: "Tenaga kerja rumah sakit", satuan: "orang", basis: "opex", jenisNilai: "tingkat",
      koefisien: asm(2, 3.3, 5, "Orang per Rp miliar biaya operasi tahunan (separuh biaya operasi = gaji; gaji rata-rata ±Rp150 juta)."),
      rantaiSebab: ["Rumah sakit beroperasi", "Biaya operasi tahunan", "Pegawai medis dan nonmedis"], penjelasanAwam: "Jumlah pegawai yang diperlukan untuk menjalankan tambahan layanan." },
    { id: "belanja_lokal_operasi", label: "Belanja lokal saat operasi", satuan: "Rp miliar/tahun", basis: "opex",
      koefisien: asm(0.4, 0.6, 0.8, "Bagian biaya operasi yang dibelanjakan di daerah (gaji + pemasok)."),
      rantaiSebab: ["Biaya operasi", "Gaji dan pembelian lokal"], penjelasanAwam: "Biaya operasi yang beredar di ekonomi setempat." },
    kanalBelanjaLokal(), kanalTkKonstruksi(),
  ],
  sumber: "asumsi penyusun; rasio acuan lazim belum diverifikasi pada sumber primer", status: "asumsi",
  catatan: ["Semua angka rumah sakit berstatus asumsi: gunakan hanya untuk membandingkan titik sempit dan urutan prioritas, bukan menetapkan besaran.", CAT_JUJUR],
};

// =====================================================================================================================================
// 3. TERMINAL BUS / PENUMPANG
// =====================================================================================================================================
export const TEMPLAT_TERMINAL_BUS: TemplatProyek = {
  id: "terminal_bus", label: "Terminal bus / penumpang", arketipe: "simpul_transportasi", kategori: "Transportasi", ikon: "bus",
  deskripsiAwam: "Menambah peron (bay), area tunggu, loket/tiket digital, dan jalan masuk terminal. Kapasitas terminal ditentukan oleh bagian yang paling sempit.",
  tahap: [
    tahap("bay", "Peron / bay keberangkatan", "bay", 1, asm(200_000, 300_000, 450_000, "±1,5 bay-ekuivalen × 200.000 penumpang; tanpa data terminal setempat."), "Tempat bus naik-turun penumpang."),
    tahap("tunggu", "Area tunggu", "m²", 2, asm(250_000, 400_000, 600_000, "Ruang tunggu dan fasilitas penumpang."), "Ruang tunggu penumpang."),
    tahap("tiket", "Tiket dan pengelolaan", "loket", 3, asm(350_000, 500_000, 750_000, "Loket/gerbang."), "Loket dan gerbang tiket."),
    tahap("akses", "Jalan masuk terminal", "lajur", 4, asm(500_000, 700_000, 1_000_000, "Jalan masuk dan manuver bus."), "Jalan masuk dan keluar bus."),
  ],
  aksi: [
    aksi({ id: "tambah_bay", label: "Tambah peron/bay", satuanBesaran: "bay", tahapSasaran: "bay", deskripsiAwam: "Menambah tempat bus berhenti dan menaikkan penumpang.", besaranMin: 1, besaranMaks: 30, besaranBawaan: 1, durasiBawaanTahun: 2, biayaPerSatuan: asm(1.5, 3, 6, "Biaya per bay."), efek: [kap("bay", R(120_000, 200_000, 300_000), "asumsi", ASM, "Penumpang per bay per tahun (≈40 bus/hari × 30 penumpang × 60% isi × 330 hari ≈ 240.000).")] }),
    aksi({ id: "perluas_tunggu", label: "Perluas area tunggu", satuanBesaran: "100 m²", tahapSasaran: "tunggu", deskripsiAwam: "Memperluas ruang tunggu penumpang.", besaranMin: 1, besaranMaks: 100, besaranBawaan: 10, durasiBawaanTahun: 1, biayaPerSatuan: asm(0.8, 1.5, 3, "Biaya per 100 m²."), efek: [kap("tunggu", R(20_000, 35_000, 50_000), "asumsi", ASM, "Penumpang/tahun per 100 m² ruang tunggu.")] }),
    aksi({ id: "tambah_loket", label: "Tambah loket/gerbang tiket", satuanBesaran: "loket", tahapSasaran: "tiket", deskripsiAwam: "Menambah loket atau gerbang tiket digital.", besaranMin: 1, besaranMaks: 20, besaranBawaan: 2, durasiBawaanTahun: 1, biayaPerSatuan: asm(0.2, 0.4, 0.9, "Biaya per loket."), efek: [kap("tiket", R(150_000, 250_000, 400_000), "asumsi", ASM, "Penumpang/tahun per loket.")] }),
    aksi({ id: "lebarkan_akses_terminal", label: "Lebarkan jalan masuk terminal", satuanBesaran: "lajur", tahapSasaran: "akses", deskripsiAwam: "Menambah lajur jalan masuk dan keluar bus.", besaranMin: 1, besaranMaks: 4, besaranBawaan: 1, durasiBawaanTahun: 1, biayaPerSatuan: asm(3, 6, 12, "Biaya per lajur."), efek: [kap("akses", R(300_000, 450_000, 700_000), "asumsi", ASM, "Penumpang/tahun per lajur.")] }),
  ],
  permintaan: { penggerak: "penumpang bus antarkota dan angkutan umum", satuanLayanan: "penumpang", areaLayanan: null,
    awal: asm(250_000, 400_000, 650_000, "Penumpang tahunan terminal kabupaten; tanpa data."), pertumbuhanPerTahun: asm(0.01, 0.025, 0.05, "Pertumbuhan penumpang bus; tanpa data tren.") },
  biaya: {
    dasarPerSatuanRpRibu: asm(25, 40, 60, "Biaya tiket + akses per penumpang."), alternatifPerSatuanRpRibu: asm(40, 55, 80, "Naik di terminal lain atau titik tak resmi."),
    nilaiTungguPerHariRpRibu: asm(20, 40, 80, "Nilai waktu penumpang per hari."), waktuLayananHari: asm(0.04, 0.08, 0.15, "Dua jam proses di terminal."),
    variasiKuadrat: asm(0.6, 0.9, 1.3, "Kingman."), utilisasiFisikPadaKapasitas: asm(0.6, 0.75, 0.85, "Utilisasi praktis terminal."),
  },
  waktu: { rampaTahun: 2 }, opexRasio: asm(0.03, 0.05, 0.08, "Operasi dan pemeliharaan terminal."),
  umurEkonomisTahun: asm(15, 25, 35, "Terminal darat: bangunan dan perkerasan puluhan tahun, peralatan lebih pendek; rentang 15–35 tahun. Belum bersumber dan belum diverifikasi."),
  dampakTurunan: [kanalLayananTambahan("penumpang_tambahan", "Penumpang tambahan terlayani", "penumpang/tahun"), kanalHemat("hemat_perjalanan", "Penghematan biaya perjalanan penumpang", "Biaya waktu dan tunggu penumpang turun."), kanalBelanjaLokal(), kanalTkKonstruksi()],
  sumber: "asumsi penyusun", status: "asumsi", catatan: [CAT_JUJUR],
};

// =====================================================================================================================================
// 4. BANDARA
// =====================================================================================================================================
export const TEMPLAT_BANDARA: TemplatProyek = {
  id: "bandara", label: "Bandara", arketipe: "simpul_transportasi", kategori: "Transportasi", ikon: "plane",
  deskripsiAwam: "Memperpanjang landas pacu, menambah apron, memperluas terminal penumpang, memperkuat navigasi dan keselamatan, dan jalan akses. Kapasitas bandara ditentukan bagian yang paling sempit.",
  tahap: [
    tahap("landas_pacu", "Landas pacu", "m", 1, asm(1_200_000, 1_800_000, 2_600_000, "Kapasitas pergerakan pesawat landasan ±2.000 m; tanpa data bandara setempat."), "Landasan pesawat lepas landas dan mendarat."),
    tahap("apron", "Apron dan tempat parkir pesawat", "stand", 2, asm(1_000_000, 1_500_000, 2_200_000, "±7 stand × 200.000."), "Tempat parkir pesawat."),
    tahap("terminal", "Terminal penumpang", "1.000 m²", 3, asm(800_000, 1_200_000, 1_800_000, "±10.000 m² × 125.000 pax/1.000 m²."), "Gedung keberangkatan dan kedatangan."),
    tahap("navigasi", "Navigasi dan keselamatan", "paket", 4, asm(1_800_000, 2_500_000, 3_500_000, "Kapasitas ATC dan pemadam kebakaran."), "Pengatur lalu lintas udara dan keselamatan."),
    tahap("akses", "Akses darat", "lajur", 5, asm(1_400_000, 2_000_000, 3_000_000, "Jalan ke bandara."), "Jalan menuju bandara."),
  ],
  tahapNominal: "terminal",
  aksi: [
    aksi({ id: "perluas_terminal_bandara", label: "Perluas terminal penumpang", satuanBesaran: "1.000 m²", tahapSasaran: "terminal", deskripsiAwam: "Memperluas gedung terminal.", besaranMin: 1, besaranMaks: 30, besaranBawaan: 3, durasiBawaanTahun: 2, biayaPerSatuan: asm(25, 45, 80, "Rp25–80 juta per m²."), efek: [kap("terminal", R(80_000, 125_000, 240_000), "asumsi", `${ASM}; acuan IATA/ICAO belum diverifikasi`, "Luas per penumpang jam sibuk 12–25 m², jam sibuk 0,035–0,05% penumpang tahunan.")] }),
    aksi({ id: "perpanjang_landasan", label: "Perpanjang landas pacu", satuanBesaran: "m", tahapSasaran: "landas_pacu", deskripsiAwam: "Memperpanjang landasan agar pesawat lebih besar dan lebih banyak penumpang per penerbangan.", besaranMin: 100, besaranMaks: 1500, besaranBawaan: 400, durasiBawaanTahun: 3, biayaPerSatuan: asm(0.1, 0.2, 0.4, "Biaya per meter landasan (lebar ±45 m)."), efek: [kap("landas_pacu", R(1_500, 2_500, 4_000), "asumsi", ASM, "Penumpang/tahun per meter panjang tambahan melalui ukuran pesawat yang dapat dilayani; hubungan ini kasar.")] }),
    aksi({ id: "tambah_apron", label: "Tambah apron/stand", satuanBesaran: "stand", tahapSasaran: "apron", deskripsiAwam: "Menambah tempat parkir pesawat.", besaranMin: 1, besaranMaks: 20, besaranBawaan: 3, durasiBawaanTahun: 2, biayaPerSatuan: asm(10, 20, 40, "Biaya per stand."), efek: [kap("apron", R(120_000, 200_000, 300_000), "asumsi", ASM, "Penumpang/tahun per stand.")] }),
    aksi({ id: "perkuat_navigasi", label: "Perkuat navigasi dan keselamatan", satuanBesaran: "paket", tahapSasaran: "navigasi", deskripsiAwam: "Menambah sistem navigasi, pemandu lalu lintas udara, dan pemadam kebakaran bandara.", besaranMin: 1, besaranMaks: 5, besaranBawaan: 1, durasiBawaanTahun: 2, biayaPerSatuan: asm(60, 120, 250, "Biaya per paket."), efek: [kap("navigasi", R(500_000, 1_000_000, 2_000_000), "asumsi", ASM, "Penumpang/tahun per paket.")] }),
    aksi({ id: "akses_bandara", label: "Lebarkan akses darat bandara", satuanBesaran: "lajur", tahapSasaran: "akses", deskripsiAwam: "Menambah lajur jalan menuju bandara.", besaranMin: 1, besaranMaks: 4, besaranBawaan: 1, durasiBawaanTahun: 2, biayaPerSatuan: asm(60, 120, 250, "Biaya per lajur sepanjang akses ±5 km."), efek: [kap("akses", R(300_000, 500_000, 800_000), "asumsi", ASM, "Penumpang/tahun per lajur.")] }),
  ],
  permintaan: { penggerak: "penumpang pesawat", satuanLayanan: "penumpang", areaLayanan: null, awal: asm(900_000, 1_200_000, 1_800_000, "Volume penumpang tahunan bandara regional; tanpa data."), pertumbuhanPerTahun: asm(0.02, 0.045, 0.07, "Pertumbuhan penumpang udara.") },
  biaya: {
    dasarPerSatuanRpRibu: asm(100, 150, 250, "Biaya pengguna di bandara per penumpang (di luar tiket)."), alternatifPerSatuanRpRibu: asm(250, 400, 700, "Biaya ke bandara lain."),
    nilaiTungguPerHariRpRibu: asm(50, 120, 300, "Nilai waktu."), waktuLayananHari: asm(0.05, 0.1, 0.2, "Proses dan tunggu."), variasiKuadrat: asm(0.6, 0.9, 1.3, "Kingman."), utilisasiFisikPadaKapasitas: asm(0.6, 0.75, 0.85, "Utilisasi praktis."),
  },
  waktu: { rampaTahun: 3 }, opexRasio: asm(0.02, 0.04, 0.07, "Operasi dan pemeliharaan."),
  umurEkonomisTahun: asm(20, 30, 45, "Landas pacu dan apron dilapis ulang berkala sedangkan gedung terminal lebih panjang umurnya dan peralatan lebih pendek; rentang 20–45 tahun. Belum bersumber dan belum diverifikasi pada bandara mana pun."),
  dampakTurunan: [kanalLayananTambahan("penumpang_tambahan", "Penumpang tambahan terlayani", "penumpang/tahun"), kanalHemat("hemat_perjalanan", "Penghematan biaya perjalanan penumpang", "Penumpang tak perlu pergi ke bandara lain."), kanalBelanjaLokal(), kanalTkKonstruksi()],
  sumber: "asumsi penyusun; acuan IATA/ICAO belum diverifikasi", status: "asumsi",
  catatan: ["Konteks Jawa Tengah: angka bandara belum dikalibrasi pada bandara mana pun; ganti dengan data bandara setempat sebelum dipakai.", CAT_JUJUR],
};

// =====================================================================================================================================
// 5. JALAN ATAU JEMBATAN (ruas_jaringan): mengubah waktu tempuh koridor.
// =====================================================================================================================================
export const TEMPLAT_JALAN: TemplatProyek = {
  id: "jalan_jembatan", label: "Jalan atau jembatan", arketipe: "ruas_jaringan", kategori: "Transportasi", ikon: "road",
  deskripsiAwam: "Meningkatkan, melebarkan, atau membangun ruas jalan/jembatan baru sehingga perjalanan antar-desa di koridor itu lebih cepat.",
  tahap: [tahap("ruas", "Ruas jalan", "km", 1, asm(3_000_000, 4_400_000, 6_000_000, "Dua lajur ±12.000 kendaraan/hari × 365 hari; tanpa data."), "Daya tampung ruas jalan.")],
  aksi: [
    aksi({ id: "peningkatan_jalan", label: "Peningkatan jalan", satuanBesaran: "km", tahapSasaran: "ruas", deskripsiAwam: "Memperbaiki permukaan dan geometri jalan sehingga kendaraan melaju lebih cepat.", besaranMin: 0.5, besaranMaks: 30, besaranBawaan: 5, durasiBawaanTahun: 2,
      biayaPerSatuan: asm(8, 15, 30, "Rp miliar per km peningkatan jalan kabupaten."), efek: [{ jenis: "kecepatan", koefisien: R(5, 10, 18), status: "asumsi", sumber: ASM, alasan: "Kenaikan kecepatan rata-rata koridor (km/jam) bila seluruh koridor ditingkatkan." }] }),
    aksi({ id: "ruas_baru", label: "Ruas baru atau jembatan", satuanBesaran: "km", tahapSasaran: "ruas", deskripsiAwam: "Membangun ruas baru atau jembatan yang memotong jalan memutar.", besaranMin: 0.2, besaranMaks: 15, besaranBawaan: 2, durasiBawaanTahun: 3,
      biayaPerSatuan: asm(40, 90, 200, "Rp miliar per km (jembatan jauh lebih mahal)."), efek: [{ jenis: "kecepatan", koefisien: R(8, 15, 25), status: "asumsi", sumber: ASM, alasan: "Kenaikan kecepatan rata-rata akibat memotong jalan memutar." }, kap("ruas", R(100_000, 200_000, 350_000), "asumsi", ASM, "Kapasitas tambahan per km ruas baru.")] }),
    aksi({ id: "pelebaran_jalan", label: "Pelebaran jalan", satuanBesaran: "km", tahapSasaran: "ruas", deskripsiAwam: "Menambah lajur agar jalan tidak macet.", besaranMin: 0.5, besaranMaks: 30, besaranBawaan: 5, durasiBawaanTahun: 2,
      biayaPerSatuan: asm(20, 40, 80, "Rp miliar per km pelebaran satu lajur dua arah."), efek: [kap("ruas", R(50_000, 90_000, 150_000), "asumsi", ASM, "Kapasitas tambahan per km pelebaran (pelebaran penuh koridor).")] }),
  ],
  permintaan: { penggerak: "lalu lintas kendaraan pada koridor", satuanLayanan: "kendaraan", areaLayanan: null, awal: asm(1_500_000, 2_500_000, 3_800_000, "Volume kendaraan tahunan; tanpa data hitungan lalu lintas."), pertumbuhanPerTahun: asm(0.02, 0.04, 0.06, "Pertumbuhan lalu lintas.") },
  biaya: {
    dasarPerSatuanRpRibu: asm(15, 25, 40, "Biaya kendaraan + waktu per perjalanan di koridor."), alternatifPerSatuanRpRibu: asm(20, 30, 50, "Biaya rute memutar."),
    nilaiTungguPerHariRpRibu: asm(10, 20, 40, "Nilai waktu per hari tertahan."), waktuLayananHari: asm(0.005, 0.01, 0.02, "Waktu melintas persimpangan/ruas."), variasiKuadrat: asm(0.6, 0.9, 1.3, "Kingman."), utilisasiFisikPadaKapasitas: asm(0.6, 0.8, 0.9, "V/C praktis."),
  },
  waktu: { rampaTahun: 1 }, opexRasio: asm(0.02, 0.03, 0.05, "Pemeliharaan jalan."),
  umurEkonomisTahun: asm(15, 25, 40, "Perkerasan jalan lazim 10–20 tahun dengan pelapisan ulang berkala, jembatan jauh lebih lama; angka tengah untuk ruas campuran, rentang 15–40 tahun. Belum bersumber dan belum diverifikasi."),
  ruas: { kecepatanAwalKmJam: asm(20, 30, 40, "Kecepatan rata-rata koridor sekarang; paket ilustratif motor 25 km/jam.", PARAM_REPO), kecepatanMaksKmJam: 60, radiusPengaruhKm: 3, pangsaBiayaWaktu: asm(0.3, 0.5, 0.7, "Bagian biaya perjalanan yang bergantung waktu (nilai waktu dan biaya kendaraan per jam).") },
  dampakTurunan: [kanalHemat("hemat_waktu_biaya", "Penghematan waktu dan biaya perjalanan", "Pengguna jalan menghemat waktu dan biaya kendaraan."), kanalBelanjaLokal(), kanalTkKonstruksi()],
  sumber: "asumsi penyusun", status: "asumsi",
  catatan: ["Waktu tempuh antar-desa pada koridor berkurang menurut fungsi deltaWaktuTempuh; hubungan ke mesin akses (matriks waktu) dipasang pada Fase 2.", CAT_JUJUR],
};

// =====================================================================================================================================
// 6. KAWASAN INDUSTRI (kawasan_ekonomi). Koefisien investasi/pekerja per ha dari data KEK Kendal.
// =====================================================================================================================================
export const TEMPLAT_KAWASAN: TemplatProyek = {
  id: "kawasan_industri", label: "Kawasan industri", arketipe: "kawasan_ekonomi", kategori: "Ekonomi", ikon: "factory",
  deskripsiAwam: "Menyiapkan kavling, listrik, air, pelatihan tenaga kerja, dan akses sehingga lebih banyak pabrik bisa masuk. Hunian kawasan ditentukan oleh unsur yang paling sempit.",
  tahap: [
    tahap("kavling", "Kavling siap bangun", "ha", 1, asm(40, 60, 90, "Luas kavling siap pada kawasan baru; KEK Kendal fase 1 860 ha penuh."), "Lahan yang siap ditempati pabrik."),
    tahap("listrik", "Listrik", "MVA", 2, asm(25, 40, 60, "Daya ÷ 0,15–0,4 MVA/ha."), "Pasokan listrik."),
    tahap("air", "Air bersih industri", "L/detik", 3, asm(30, 50, 80, "Air ÷ 0,5–2 L/detik/ha."), "Pasokan air."),
    tahap("tenaga_kerja", "Pasokan tenaga kerja terlatih", "1.000 orang", 4, asm(45, 70, 100, "Pekerja tersedia ÷ ±87 orang/ha."), "Pekerja yang siap diserap."),
    tahap("akses", "Akses logistik", "lajur", 5, asm(50, 80, 120, "Kapasitas jalan ke kawasan."), "Jalan truk kawasan."),
  ],
  aksi: [
    aksi({ id: "tambah_listrik", label: "Tambah gardu/daya", satuanBesaran: "MVA", tahapSasaran: "listrik", deskripsiAwam: "Menambah daya listrik kawasan.", besaranMin: 1, besaranMaks: 100, besaranBawaan: 3, durasiBawaanTahun: 2, biayaPerSatuan: asm(3, 6, 12, "Rp miliar per MVA."), efek: [kap("listrik", R(2.5, 4, 6.7), "asumsi", ASM, "Ha yang dapat dilayani per MVA (0,15–0,4 MVA/ha); FS memuat daya KEK 17,4 MVA tetapi bukan kepadatan beban.")] }),
    aksi({ id: "matangkan_kavling", label: "Matangkan kavling baru", satuanBesaran: "ha", tahapSasaran: "kavling", deskripsiAwam: "Mematangkan dan menyiapkan lahan baru.", besaranMin: 5, besaranMaks: 500, besaranBawaan: 50, durasiBawaanTahun: 2, biayaPerSatuan: asm(5, 10, 20, "Rp miliar per ha pematangan dan jalan internal; harga jual lahan KEK Rp19,5–20 miliar/ha (data) sudah termasuk laba."), efek: [kap("kavling", R(1, 1, 1), "teramati", "identitas satuan", "1 ha kavling = 1 ha kapasitas.")] }),
    aksi({ id: "tambah_air", label: "Tambah pasokan air", satuanBesaran: "L/detik", tahapSasaran: "air", deskripsiAwam: "Menambah sumber dan instalasi air.", besaranMin: 5, besaranMaks: 200, besaranBawaan: 20, durasiBawaanTahun: 2, biayaPerSatuan: asm(0.4, 0.7, 1.2, "Rp miliar per L/detik."), efek: [kap("air", R(0.5, 1, 2), "asumsi", ASM, "Ha yang dilayani per L/detik.")] }),
    aksi({ id: "pelatihan_tenaga_kerja", label: "Pelatihan tenaga kerja", satuanBesaran: "1.000 orang", tahapSasaran: "tenaga_kerja", deskripsiAwam: "Melatih warga agar siap bekerja di pabrik.", besaranMin: 1, besaranMaks: 50, besaranBawaan: 5, durasiBawaanTahun: 1, biayaPerSatuan: asm(5, 10, 20, "Rp miliar per 1.000 orang terlatih."), efek: [kap("tenaga_kerja", R(8, 11.5, 16), "diestimasi", `${FS_DATA}: KEK Kendal tenaga kerja 74.835 orang ÷ fase 1 860 ha ≈ 87 orang/ha`, "1.000 pekerja = 11,5 ha kapasitas.")] }),
    aksi({ id: "akses_kawasan", label: "Lebarkan akses logistik", satuanBesaran: "lajur", tahapSasaran: "akses", deskripsiAwam: "Menambah lajur jalan truk ke kawasan.", besaranMin: 1, besaranMaks: 6, besaranBawaan: 2, durasiBawaanTahun: 2, biayaPerSatuan: asm(40, 80, 160, "Rp miliar per lajur."), efek: [kap("akses", R(20, 40, 70), "asumsi", ASM, "Ha yang dilayani per lajur.")] }),
  ],
  permintaan: { penggerak: "minat pabrik atas kavling kawasan", satuanLayanan: "ha", areaLayanan: null, awal: asm(40, 80, 150, "Lahan yang ingin dihuni (ha); penjualan KEK Kendal 56 ha (9 bulan 2026) sampai 142 ha (2025) per tahun, sebagai rujukan."), pertumbuhanPerTahun: asm(0.03, 0.06, 0.10, "Pertumbuhan minat.") },
  biaya: {
    dasarPerSatuanRpRibu: est(1_500_000, 1_800_000, 2_000_000, `${FS_DATA}: harga jual lahan industri KEK Kendal Rp1,95–2,0 juta/m² (Apr 2026, label T) = Rp19,5–20 miliar/ha, dianualisasi 9%`, "Biaya sewa-ekuivalen tahunan per ha."),
    alternatifPerSatuanRpRibu: asm(1_900_000, 2_400_000, 3_500_000, "Premi biaya bila investor memilih kawasan lain yang lebih mahal atau jauh dari pelabuhan."),
    nilaiTungguPerHariRpRibu: asm(500, 1_500, 4_000, "Biaya tunda per ha per hari."), waktuLayananHari: asm(30, 90, 180, "Waktu proses lahan sampai pabrik berdiri."), variasiKuadrat: asm(0.5, 0.8, 1.2, "Kingman."), utilisasiFisikPadaKapasitas: asm(0.6, 0.8, 0.9, "Utilisasi praktis kawasan."),
  },
  waktu: { rampaTahun: 3 }, opexRasio: asm(0.01, 0.02, 0.04, "Pengelolaan kawasan."),
  umurEkonomisTahun: asm(20, 30, 40, "Prasarana kawasan (jalan internal, listrik, air) lazim bertahan puluhan tahun; rentang 20–40 tahun. Belum bersumber dan belum diverifikasi."),
  dampakTurunan: [
    kanalLayananTambahan("ha_terisi", "Lahan industri terisi tambahan", "ha"),
    { id: "investasi_tertanam", label: "Investasi tertanam", satuan: "Rp miliar", basis: "tertangani_tambahan", jenisNilai: "tingkat",
      koefisien: est(80, 130, 180, `${FS_DATA}: investasi realisasi KIK 112 triliun Rp (label S) ÷ fase 1 860 ha (label T)`, "Rp130 miliar per ha dari data KEK Kendal; batas asumsi (industri padat vs ringan)."),
      rantaiSebab: ["Lahan terisi", "Pabrik menanam modal", "Investasi tertanam"], penjelasanAwam: "Modal yang tertanam di lahan baru, memakai perbandingan nyata di KEK Kendal." },
    { id: "pdrb_tambahan", label: "PDRB tambahan", satuan: "Rp miliar/tahun", basis: "kanal:investasi_tertanam", jenisNilai: "tingkat",
      koefisien: asm(0.111, 0.155, 0.194, "Output per rupiah investasi × pengganda NTB I-39 0,7757 (BPS I-O Jateng 2016 via FS).", `${FS}/keluaran/ekonomi-kelembagaan.json: makro.pengganda.I-39; ICOR asumsi`),
      rantaiSebab: ["Investasi tertanam", "Output tahunan", "Nilai tambah"], penjelasanAwam: "Nilai tambah ekonomi per tahun dari pabrik di lahan baru." },
    { id: "tenaga_kerja", label: "Tenaga kerja", satuan: "orang", basis: "tertangani_tambahan", jenisNilai: "tingkat",
      koefisien: est(60, 87, 120, `${FS_DATA}: tenaga kerja KEK Kendal 74.835 orang ÷ 860 ha`, "87 orang per ha."),
      rantaiSebab: ["Lahan terisi", "Pabrik merekrut", "Pekerja"], penjelasanAwam: "Pekerja yang diserap pabrik di lahan baru." },
    { id: "penerimaan_daerah", label: "Penerimaan daerah", satuan: "Rp miliar/tahun", basis: "kanal:pdrb_tambahan", jenisNilai: "tingkat",
      koefisien: asm(0.003, 0.008, 0.015, "Pajak dan retribusi per rupiah PDRB."), rantaiSebab: ["PDRB tambahan", "Pajak dan retribusi"], penjelasanAwam: "Tambahan pajak dan retribusi daerah; data resmi belum tersedia." },
    kanalBelanjaLokal(), kanalTkKonstruksi(),
  ],
  sumber: `${FS_DATA} (data KEK Kendal); asumsi penyusun`, status: "diestimasi",
  catatan: ["PDRB dan penerimaan di sini tingkat tahunan (bukan dijumlahkan ke manfaat). Perpindahan investasi dari kawasan lain tidak dikurangi.", CAT_JUJUR],
};

// =====================================================================================================================================
// 7. PASAR RAKYAT (layanan_area, keluarga 'pasar_rakyat'; satuan = lapak, selaras paket parameter)
// =====================================================================================================================================
export const TEMPLAT_PASAR: TemplatProyek = {
  id: "pasar_rakyat", label: "Pasar rakyat", arketipe: "layanan_area", kategori: "Perdagangan", keluargaAkses: "pasar_rakyat", ikon: "store",
  faktorKapasitasKeluarga: tetap(1, "identitas satuan", "Satuan sistem dan satuan keluarga sama-sama lapak."),
  deskripsiAwam: "Menambah lapak, parkir dan bongkar-muat, air dan listrik pasar, dan akses. Pasar terbatas oleh unsur yang paling sempit.",
  tahap: [
    tahap("lapak", "Lapak dan kios", "lapak", 1, asm(250, 400, 600, "Lapak terpakai sekitar 400; paket ilustratif kapasitasBawaan 600 lapak.", PARAM_REPO), "Tempat berdagang."),
    tahap("parkir", "Parkir dan bongkar-muat", "petak", 2, asm(300, 500, 700, "Petak parkir ÷ 1 petak per 2,5 lapak."), "Tempat parkir dan bongkar barang."),
    tahap("utilitas", "Air, listrik, kebersihan", "paket", 3, asm(300, 450, 650, "Pasokan air dan listrik pasar."), "Air bersih, listrik, sampah."),
    tahap("akses", "Akses ke pasar", "unit", 4, asm(400, 600, 850, "Jalan dan gerbang."), "Jalan menuju pasar."),
  ],
  tahapNominal: "lapak",
  aksi: [
    aksi({ id: "tambah_lapak", label: "Tambah lapak/kios", satuanBesaran: "lapak", tahapSasaran: "lapak", deskripsiAwam: "Membangun lapak atau kios baru.", besaranMin: 10, besaranMaks: 600, besaranBawaan: 50, durasiBawaanTahun: 2, biayaPerSatuan: asm(0.035, 0.055, 0.09, "Rp miliar per lapak; paket ilustratif Rp55 juta.", PARAM_REPO), efek: [kap("lapak", R(1, 1, 1), "teramati", "identitas satuan", "1 lapak = 1 kapasitas.")] }),
    aksi({ id: "perluas_parkir_pasar", label: "Perluas parkir dan bongkar-muat", satuanBesaran: "petak", tahapSasaran: "parkir", deskripsiAwam: "Menambah parkir dan area bongkar muat.", besaranMin: 10, besaranMaks: 300, besaranBawaan: 60, durasiBawaanTahun: 1, biayaPerSatuan: asm(0.015, 0.03, 0.05, "Rp miliar per petak."), efek: [kap("parkir", R(1.5, 2.5, 4), "asumsi", ASM, "Lapak yang dilayani per petak.")] }),
    aksi({ id: "utilitas_pasar", label: "Tambah utilitas pasar", satuanBesaran: "paket", tahapSasaran: "utilitas", deskripsiAwam: "Menambah sumber air, listrik, dan pengelolaan sampah.", besaranMin: 1, besaranMaks: 10, besaranBawaan: 2, durasiBawaanTahun: 1, biayaPerSatuan: asm(0.8, 1.5, 2.5, "Rp miliar per paket."), efek: [kap("utilitas", R(80, 120, 180), "asumsi", ASM, "Lapak per paket.")] }),
    aksi({ id: "perbaiki_akses_pasar", label: "Perbaiki akses pasar", satuanBesaran: "unit", tahapSasaran: "akses", deskripsiAwam: "Memperbaiki jalan dan gerbang menuju pasar.", besaranMin: 1, besaranMaks: 10, besaranBawaan: 2, durasiBawaanTahun: 1, biayaPerSatuan: asm(0.5, 1, 2, "Rp miliar per unit."), efek: [kap("akses", R(100, 150, 250), "asumsi", ASM, "Lapak per unit.")] }),
  ],
  permintaan: { penggerak: "penduduk dalam area layanan", satuanLayanan: "lapak", areaLayanan: { menit: 25, moda: "motor" }, awal: asm(300, 450, 650, "Dipakai bila penduduk area tidak tersedia."),
    layananPerOrang: asm(0.003, 0.004, 0.006, "Lapak per orang; paket ilustratif 0,004.", PARAM_REPO), pertumbuhanPerTahun: asm(0.005, 0.008, 0.015, "Cadangan bila lintasan penduduk per kecamatan tak tersedia: pertumbuhan penduduk seragam 0,8%/tahun. Bila lintasan tersedia, lintasan BPS per kecamatan (diestimasi) menggantikan 0,8%; skenario rendah/tinggi menggeser −0,3%/+0,7% dari lintasan itu (asumsi).", PARAM_REPO),
    pertumbuhanPendudukTersirat: 0.008 },
  biaya: {
    dasarPerSatuanRpRibu: asm(2_400, 3_600, 6_000, "Sewa+retribusi per lapak per tahun (±Rp300 ribu/bulan)."), alternatifPerSatuanRpRibu: asm(3_000, 4_800, 8_000, "Berjualan di pinggir jalan atau pasar jauh."),
    nilaiTungguPerHariRpRibu: asm(10, 25, 50, "Hari berjualan hilang."), waktuLayananHari: asm(10, 30, 60, "Waktu pedagang menunggu lapak."), variasiKuadrat: asm(0.5, 0.8, 1.2, "Kingman."), utilisasiFisikPadaKapasitas: asm(0.7, 0.85, 0.95, "Hunian lapak praktis."),
  },
  waktu: { rampaTahun: 2 }, opexRasio: asm(0.03, 0.05, 0.08, "Operasi pasar; paket ilustratif 0,05.", PARAM_REPO),
  umurEkonomisTahun: asm(20, 30, 40, "Bangunan pasar permanen lazim bertahan puluhan tahun; rentang 20–40 tahun. Belum bersumber dan belum diverifikasi."),
  dampakTurunan: [kanalLayananTambahan("lapak_terisi", "Lapak tambahan terpakai", "lapak"), kanalHemat("biaya_dicegah", "Biaya pedagang yang dicegah", "Pedagang tak perlu berjualan di tempat jauh atau di pinggir jalan."), kanalBelanjaLokal(), kanalTkKonstruksi()],
  sumber: "asumsi penyusun; paket ilustratif parameter.ts", status: "asumsi", catatan: [CAT_JUJUR],
};

// =====================================================================================================================================
// 7b. MAL / PUSAT PERBELANJAAN (layanan_area TANPA keluarga akses: mesin akses tidak memodelkan mal). Satuan = m² luas sewa (luas bersih yang disewakan).
// Semua angka berstatus asumsi dengan rentang lebar (acuan lazim ritel modern belum diverifikasi pada sumber primer). Data lokal yang diperlukan: inventaris pusat belanja dan ritel modern,
// tarif sewa, dan hunian dari Dinas Perindustrian dan Perdagangan Kendal serta pengelola pusat belanja. Dampak bagi daerah (perputaran transaksi, PDRB, pajak) dihitung terpisah di dampak-daerah-komersial.ts.
// =====================================================================================================================================
export const TEMPLAT_MAL: TemplatProyek = {
  id: "pusat_perbelanjaan", label: "Mal / pusat perbelanjaan", arketipe: "layanan_area", kategori: "Perdagangan", ikon: "shopping-bag",
  deskripsiAwam: "Membangun atau memperluas pusat perbelanjaan, menambah parkir, dan memperbaiki jalan masuk. Mal terbatas oleh unsur yang paling sempit: luas sewa, parkir, atau jalan masuk. Dampaknya bagi daerah (perputaran transaksi, lapangan kerja, pajak) dihitung pada kartu dampak.",
  tahap: [
    tahap("luas_sewa", "Luas sewa (toko, kios, restoran)", "m² luas sewa", 1, asm(3_000, 5_000, 8_000, "Luas sewa ritel modern (supermarket, toko, restoran) yang sudah ada dan melayani area ini; tidak ada inventaris pusat belanja Kendal. Perlu data dari Dinas Perindustrian dan Perdagangan Kendal."), "Ruang yang disewakan kepada toko, restoran, dan penyewa lain."),
    tahap("parkir", "Parkir", "petak parkir", 2, asm(10_000, 14_000, 20_000, "Petak parkir yang tersedia ÷ ±1 petak per 20–45 m² luas sewa, dinyatakan dalam m² luas sewa yang dapat dilayani; tanpa data tapak setempat."), "Tempat parkir mobil dan motor pengunjung."),
    tahap("akses", "Jalan masuk dan persimpangan", "paket akses", 3, asm(12_000, 18_000, 28_000, "Daya tampung lalu lintas jalan masuk pada jam sibuk, dinyatakan dalam m² luas sewa yang dapat dilayani; tanpa hitungan lalu lintas setempat."), "Jalan masuk, gerbang, dan persimpangan menuju mal."),
  ],
  tahapNominal: "luas_sewa",
  aksi: [
    aksi({ id: "bangun_mal_baru", label: "Bangun mal / pusat perbelanjaan baru", satuanBesaran: "m² luas sewa", tahapSasaran: "luas_sewa", deskripsiAwam: "Membangun gedung pusat perbelanjaan baru dengan toko, kios, dan restoran untuk disewakan.", besaranMin: 1_000, besaranMaks: 60_000, besaranBawaan: 9_000, durasiBawaanTahun: 3,
      biayaPerSatuan: asm(0.015, 0.025, 0.04, "Rp miliar per m² luas sewa (±Rp15–40 juta/m²): gedung, instalasi, dan lahan, di luar parkir dan jalan masuk. Rentang lebar: tanpa harga satuan setempat."),
      efek: [kap("luas_sewa", R(1, 1, 1), "teramati", "identitas satuan", "1 m² luas sewa = 1 kapasitas.")] }),
    aksi({ id: "perluas_mal", label: "Perluas mal yang ada", satuanBesaran: "m² luas sewa", tahapSasaran: "luas_sewa", deskripsiAwam: "Menambah sayap atau lantai pada pusat perbelanjaan yang sudah ada.", besaranMin: 500, besaranMaks: 30_000, besaranBawaan: 3_000, durasiBawaanTahun: 2,
      biayaPerSatuan: asm(0.012, 0.02, 0.032, "Rp miliar per m²: lebih murah dari gedung baru karena struktur, lift, dan utilitas dipakai bersama; tanpa harga satuan setempat."),
      efek: [kap("luas_sewa", R(1, 1, 1), "teramati", "identitas satuan", "1 m² luas sewa = 1 kapasitas.")] }),
    aksi({ id: "tambah_parkir_mal", label: "Tambah parkir mal", satuanBesaran: "petak parkir", tahapSasaran: "parkir", deskripsiAwam: "Menambah petak parkir atau membangun gedung parkir.", besaranMin: 50, besaranMaks: 3_000, besaranBawaan: 200, durasiBawaanTahun: 1,
      biayaPerSatuan: asm(0.03, 0.06, 0.12, "Rp miliar per petak: parkir permukaan ±Rp30 juta, gedung parkir bertingkat jauh lebih mahal; campuran, tanpa harga satuan setempat."),
      efek: [kap("parkir", R(20, 30, 45), "asumsi", ASM, "m² luas sewa yang dapat dilayani per petak parkir (±1 petak per 20–45 m²); acuan lazim belum diverifikasi.")] }),
    aksi({ id: "perbaiki_akses_mal", label: "Perbaiki jalan masuk mal", satuanBesaran: "paket akses (lajur dan persimpangan)", tahapSasaran: "akses", deskripsiAwam: "Menambah lajur masuk-keluar dan memperbaiki persimpangan menuju mal.", besaranMin: 1, besaranMaks: 6, besaranBawaan: 1, durasiBawaanTahun: 1,
      biayaPerSatuan: asm(5, 12, 30, "Rp miliar per paket akses; panjang jalan dan pembebasan lahan tidak dirinci."),
      efek: [kap("akses", R(4_000, 8_000, 14_000), "asumsi", ASM, "m² luas sewa yang dapat dilayani per paket akses (lalu lintas jam sibuk); belum dihitung dari data lalu lintas.")] }),
  ],
  permintaan: { penggerak: "penduduk dalam jangkauan mal yang berbelanja di pusat perbelanjaan", satuanLayanan: "m² luas sewa", areaLayanan: { menit: 40, moda: "mobil" },
    awal: asm(8_000, 12_000, 18_000, "Dipakai bila penduduk area tidak tersedia: ±300.000 penduduk × 0,04 m² luas sewa per orang."),
    layananPerOrang: asm(0.02, 0.04, 0.07, "Luas sewa pusat perbelanjaan yang dapat ditopang tiap penduduk di jangkauan (m² per orang); kisaran kasar untuk kabupaten, belum diverifikasi. Perlu data dari Dinas Perindustrian dan Perdagangan Kendal."),
    pertumbuhanPerTahun: asm(0.01, 0.03, 0.05, "Cadangan bila lintasan penduduk per kecamatan tak tersedia: penduduk 0,8%/tahun ditambah kenaikan belanja per kapita ±2%/tahun (asumsi, rentang lebar). Bila lintasan tersedia, bagian penduduk 0,8% diganti lintasan BPS per kecamatan (diestimasi) dan hanya sisanya (belanja per kapita; asumsi, 0,2% sampai 4,2%/tahun) yang berasal dari angka ini."),
    pertumbuhanPendudukTersirat: 0.008 },
  biaya: {
    dasarPerSatuanRpRibu: asm(1_800, 3_000, 5_400, "Sewa dan biaya layanan penyewa per m² luas sewa per tahun (±Rp150–450 ribu/m²/bulan); tanpa data tarif sewa Kendal."),
    alternatifPerSatuanRpRibu: asm(3_000, 4_800, 8_000, "Biaya penyewa dan pembeli bila tak tertampung: ruko di pinggir jalan atau mal di kota lain yang lebih jauh."),
    nilaiTungguPerHariRpRibu: asm(4, 10, 25, "Omzet yang hilang per m² per hari bagi penyewa yang menunggu ruang."),
    waktuLayananHari: asm(30, 90, 180, "Waktu mencari dan mengisi ruang sewa."),
    variasiKuadrat: asm(0.5, 0.8, 1.2, "Kingman: penyewa datang acak, lama mengisi bervariasi."),
    utilisasiFisikPadaKapasitas: asm(0.7, 0.8, 0.9, "Tingkat hunian praktis pusat perbelanjaan."),
  },
  waktu: { rampaTahun: 3 }, opexRasio: asm(0.03, 0.05, 0.08, "Operasi, pemeliharaan, dan listrik mal per tahun sebagai bagian investasi."),
  umurEkonomisTahun: asm(20, 30, 40, "Gedung pusat perbelanjaan lazim bertahan puluhan tahun dengan renovasi berkala tiap 10–15 tahun; rentang 20–40 tahun. Belum bersumber dan belum diverifikasi."),
  dampakTurunan: [
    kanalLayananTambahan("luas_terisi", "Luas sewa tambahan terisi", "m² luas sewa"),
    kanalHemat("biaya_dicegah", "Biaya penyewa dan pembeli yang dicegah", "Penyewa tak perlu membuka usaha di tempat jauh atau di pinggir jalan, dan pembeli tak perlu ke kota lain."),
    { id: "tenaga_kerja_operasi", label: "Tenaga kerja pusat perbelanjaan", satuan: "orang", basis: "tertangani_tambahan", jenisNilai: "tingkat",
      koefisien: asm(0.015, 0.03, 0.06, "Orang bekerja per m² luas sewa terisi (±1 orang per 17–67 m²: penyewa, keamanan, kebersihan, pengelola); belum diverifikasi."),
      rantaiSebab: ["Luas sewa terisi bertambah", "Penyewa dan pengelola merekrut pekerja", "Pekerja di dalam mal"], penjelasanAwam: "Perkiraan banyak pekerja di dalam mal pada satu tahun (jumlah tetap, bukan orang-tahun)." },
    kanalBelanjaLokal(), kanalTkKonstruksi(),
  ],
  sumber: "asumsi penyusun; acuan ritel modern belum diverifikasi pada sumber primer", status: "asumsi",
  catatan: ["Semua angka mal berstatus asumsi dengan rentang lebar: gunakan hanya untuk membandingkan titik sempit dan urutan prioritas, bukan menetapkan besaran.", "Manfaat pengguna di sini hanya selisih biaya sewa dengan biaya mencari tempat lain; perputaran transaksi, PDRB, dan pajak daerah dihitung terpisah (kartu dampak bagi daerah) dan TIDAK dijumlahkan ke rasio manfaat-biaya.", CAT_JUJUR],
};

// =====================================================================================================================================
// 8. AIR BERSIH (utilitas)
// =====================================================================================================================================
export const TEMPLAT_AIR_BERSIH: TemplatProyek = {
  id: "air_bersih", label: "Air bersih (PDAM)", arketipe: "utilitas", kategori: "Utilitas", ikon: "droplet", keluargaAkses: "utilitas",
  faktorKapasitasKeluarga: tetap(1, "identitas satuan", "Satuan sistem (sambungan rumah) dan satuan keluarga utilitas (sambungan) sama."),
  deskripsiAwam: "Menambah sumber air, instalasi pengolahan, reservoir, dan jaringan pipa distribusi. Jumlah sambungan ditentukan tahap yang paling sempit.",
  tahap: [
    tahap("sumber", "Sumber air baku", "L/detik", 1, asm(6_000, 8_000, 11_000, "Debit air baku ÷ 90 SR per L/detik."), "Air baku dari sungai atau sumur."),
    tahap("olah", "Instalasi pengolahan", "L/detik", 2, asm(5_500, 7_500, 10_000, "Kapasitas IPA."), "Instalasi yang membuat air layak minum."),
    tahap("reservoir", "Reservoir", "m³", 3, asm(7_000, 9_000, 12_000, "Tangki penampungan."), "Penampungan air sebelum didistribusi."),
    tahap("distribusi", "Jaringan distribusi", "km pipa", 4, asm(7_000, 9_000, 12_000, "Pipa distribusi."), "Pipa ke rumah."),
  ],
  aksi: [
    aksi({ id: "tambah_ipa", label: "Tambah instalasi pengolahan", satuanBesaran: "L/detik", tahapSasaran: "olah", deskripsiAwam: "Membangun instalasi pengolahan air.", besaranMin: 5, besaranMaks: 300, besaranBawaan: 10, durasiBawaanTahun: 2, biayaPerSatuan: asm(0.4, 0.7, 1.2, "Rp miliar per L/detik."), efek: [kap("olah", R(60, 90, 115), "asumsi", ASM, "SR per L/detik.")] }),
    aksi({ id: "tambah_sumber", label: "Tambah sumber air baku", satuanBesaran: "L/detik", tahapSasaran: "sumber", deskripsiAwam: "Menambah sumur atau intake sungai.", besaranMin: 5, besaranMaks: 300, besaranBawaan: 30, durasiBawaanTahun: 2, biayaPerSatuan: asm(0.2, 0.35, 0.7, "Rp miliar per L/detik."), efek: [kap("sumber", R(60, 90, 115), "asumsi", ASM, "SR per L/detik: 86.400 L/hari ÷ 750 L/SR/hari ÷ (1+kehilangan air 30%) ≈ 90; standar Permen PU belum diverifikasi.")] }),
    aksi({ id: "tambah_reservoir", label: "Tambah reservoir", satuanBesaran: "m³", tahapSasaran: "reservoir", deskripsiAwam: "Membangun tangki penampung.", besaranMin: 100, besaranMaks: 20_000, besaranBawaan: 1_000, durasiBawaanTahun: 1, biayaPerSatuan: asm(0.004, 0.007, 0.012, "Rp miliar per m³."), efek: [kap("reservoir", R(5, 6.7, 10), "asumsi", ASM, "SR per m³ (penampungan 20% kebutuhan harian).")] }),
    aksi({ id: "perluas_distribusi", label: "Perluas jaringan pipa", satuanBesaran: "km pipa", tahapSasaran: "distribusi", deskripsiAwam: "Memasang pipa baru ke permukiman.", besaranMin: 1, besaranMaks: 100, besaranBawaan: 10, durasiBawaanTahun: 2, biayaPerSatuan: asm(0.5, 0.9, 1.6, "Rp miliar per km."), efek: [kap("distribusi", R(100, 150, 250), "asumsi", ASM, "SR per km pipa.")] }),
  ],
  permintaan: { penggerak: "rumah tangga dalam area pelayanan", satuanLayanan: "sambungan rumah", areaLayanan: { menit: 30, moda: "motor" }, awal: asm(5_000, 9_000, 14_000, "Dipakai bila penduduk area tidak tersedia."),
    layananPerOrang: asm(0.15, 0.2, 0.28, "Sambungan per orang; paket ilustratif utilitas 0,28.", PARAM_REPO), pertumbuhanPerTahun: asm(0.008, 0.015, 0.03, "Cadangan bila lintasan penduduk per kecamatan tak tersedia: pertumbuhan permintaan sambungan seragam 1,5%/tahun (penduduk 0,8% ditambah perluasan cakupan sambungan ±0,7%; pemisahan ini asumsi). Bila lintasan tersedia, bagian penduduk 0,8% diganti lintasan BPS per kecamatan (diestimasi) dan sisanya (asumsi, 0% sampai +2,2%/tahun) tetap."),
    pertumbuhanPendudukTersirat: 0.008 },
  biaya: {
    dasarPerSatuanRpRibu: asm(600, 900, 1_400, "Tagihan air per SR per tahun."), alternatifPerSatuanRpRibu: asm(1_500, 2_400, 4_000, "Biaya membeli air kemasan/sumur sendiri."),
    nilaiTungguPerHariRpRibu: asm(1, 3, 6, "Biaya tak berair per hari."), waktuLayananHari: asm(30, 60, 120, "Waktu menunggu pemasangan."), variasiKuadrat: asm(0.5, 0.8, 1.2, "Kingman."), utilisasiFisikPadaKapasitas: asm(0.6, 0.8, 0.9, "Beban praktis jaringan."),
  },
  waktu: { rampaTahun: 3 }, opexRasio: asm(0.03, 0.05, 0.08, "Operasi PDAM; paket ilustratif utilitas 0,05.", PARAM_REPO),
  umurEkonomisTahun: asm(20, 30, 40, "Pipa transmisi lazim bertahan lebih lama sedangkan instalasi mekanis-listrik 15–25 tahun; rentang 20–40 tahun untuk campuran. Belum bersumber dan belum diverifikasi; standar air bersih belum diperiksa."),
  dampakTurunan: [kanalLayananTambahan("sambungan_baru", "Sambungan rumah tambahan", "sambungan"), kanalHemat("biaya_dicegah", "Biaya air alternatif yang dicegah", "Rumah tangga tak perlu membeli air mahal."), kanalBelanjaLokal(), kanalTkKonstruksi()],
  sumber: "asumsi penyusun; standar air bersih belum diverifikasi", status: "asumsi", catatan: [CAT_JUJUR],
};

// =====================================================================================================================================
// 9. KUSTOM (templat kosong yang pengguna isi; semua angka placeholder berstatus asumsi)
// =====================================================================================================================================
export function templatKustomKosong(id = "kustom", label = "Proyek kustom"): TemplatProyek {
  return {
    id, label, arketipe: "layanan_area", kategori: "Kustom", deskripsiAwam: "Templat kosong untuk jenis proyek lain: isi tahap kapasitas, aksi, permintaan, dan biaya sendiri. Semua angka bawaan hanya penampung (asumsi).",
    tahap: [tahap("tahap_1", "Tahap pertama", "unit", 1, asm(50, 100, 150, "Penampung: isi dari data nyata."), "Isi dengan unsur kapasitas pertama."), tahap("tahap_2", "Tahap kedua", "unit", 2, asm(80, 150, 220, "Penampung."), "Isi dengan unsur kapasitas kedua.")],
    aksi: [aksi({ id: "aksi_1", label: "Tambah tahap pertama", satuanBesaran: "unit", tahapSasaran: "tahap_1", deskripsiAwam: "Menambah kapasitas tahap pertama.", besaranMin: 1, besaranMaks: 100, besaranBawaan: 10, durasiBawaanTahun: 1, biayaPerSatuan: asm(0.5, 1, 2, "Penampung."), efek: [kap("tahap_1", R(0.5, 1, 1.5), "asumsi", ASM, "Penampung.")] })],
    permintaan: { penggerak: "isi penggerak permintaan", satuanLayanan: "satuan layanan", areaLayanan: { menit: 30, moda: "motor" }, awal: asm(80, 120, 200, "Penampung."), pertumbuhanPerTahun: asm(0, 0.02, 0.04, "Penampung.") },
    biaya: { dasarPerSatuanRpRibu: asm(50, 100, 200, "Penampung."), alternatifPerSatuanRpRibu: asm(100, 200, 400, "Penampung."), nilaiTungguPerHariRpRibu: asm(5, 10, 20, "Penampung."), waktuLayananHari: asm(0.5, 1, 2, "Penampung."), variasiKuadrat: asm(0.5, 0.8, 1.2, "Penampung."), utilisasiFisikPadaKapasitas: asm(0.6, 0.75, 0.85, "Penampung.") },
    waktu: { rampaTahun: 1 }, opexRasio: asm(0.03, 0.05, 0.08, "Penampung."),
    umurEkonomisTahun: asm(15, 25, 35, "Penampung: umur ekonomis aset jenis proyek ini; ganti dengan umur aset hasil kajian teknis."),
    dampakTurunan: [kanalLayananTambahan("layanan_tambahan", "Layanan tambahan", "satuan layanan/tahun"), kanalHemat("hemat_biaya", "Penghematan biaya pengguna", "Biaya pengguna turun."), kanalBelanjaLokal(), kanalTkKonstruksi()],
    sumber: "asumsi penyusun (templat kosong)", status: "asumsi", catatan: ["Templat kustom: semua angka adalah penampung sampai pengguna menggantinya; hasil simulasi tidak bermakna sebelum itu."],
  };
}

// ---- katalog -------------------------------------------------------------------------------------------------------------------------
const KATALOG: readonly TemplatProyek[] = [
  TEMPLAT_PELABUHAN, TEMPLAT_RUMAH_SAKIT, TEMPLAT_TERMINAL_BUS, TEMPLAT_BANDARA, TEMPLAT_JALAN, TEMPLAT_KAWASAN, TEMPLAT_PASAR, TEMPLAT_MAL, TEMPLAT_AIR_BERSIH, templatKustomKosong(),
];

/** Seluruh templat katalog (untuk UI: pemilih jenis proyek). Urutan tetap. */
export function daftarTemplat(): readonly TemplatProyek[] { return KATALOG; }
export function cariTemplat(id: string, tambahan: readonly TemplatProyek[] = []): TemplatProyek | undefined { return [...tambahan, ...KATALOG].find(t => t.id === id); }

// ---- proyek swa-lengkap (templat kustom ikut dibawa proyek) ------------------------------------------------------------------------------
// Templat buatan pengguna tidak ada di KATALOG. Agar proyek dapat dipasang, disimpan (JSON), dan dimuat ulang tanpa daftar templat sesi, salinan templat dibawa proyek
// (`Project.umum.templatKustom` / `ProyekUmum.templatKustom`). Semua pencarian templat dari sebuah proyek HARUS lewat `templatDariUmum`. Templat dianggap tak dimutasi setelah dipasang.
const memoMasalah = new WeakMap<object, string | null>();
const memoTanda = new WeakMap<object, string>();

/** Alasan templat kustom sebuah proyek tidak sah (id tak cocok atau gagal validasiTemplat); null bila tak ada templat kustom atau templat sah. */
export function masalahTemplatKustom(u: { templatId: string; templatKustom?: TemplatProyek } | null | undefined): string | null {
  const k = u?.templatKustom;
  if (!u || !k) return null;
  if (typeof k !== "object") return "Templat kustom tidak terbaca (bukan objek).";
  if (k.id !== u.templatId) return `Templat kustom bertanda "${String(k.id)}" tidak cocok dengan templatId proyek "${u.templatId}".`;
  let hasil = memoMasalah.get(k);
  if (hasil === undefined) {
    try {
      const v = validasiTemplat(k);
      hasil = v.ok ? null : `Templat kustom "${k.label || k.id}" belum sah: ${v.galat[0]}${v.galat.length > 1 ? ` (dan ${v.galat.length - 1} masalah lain)` : ""}. Perbaiki templat sebelum memasang proyek.`;
    } catch { hasil = `Templat kustom "${String(k.id)}" tidak terbaca; periksa isinya.`; }
    memoMasalah.set(k, hasil);
  }
  return hasil;
}

/**
 * Satu-satunya pintu pencarian templat dari sebuah proyek: salinan `templatKustom` bila id-nya sama dengan templatId dan lolos validasiTemplat, selain itu katalog bawaan
 * (dan `tambahan`, daftar templat sesi untuk proyek lama tanpa salinan). undefined bila tak dikenal.
 */
export function templatDariUmum(u: { templatId: string; templatKustom?: TemplatProyek } | null | undefined, tambahan: readonly TemplatProyek[] = []): TemplatProyek | undefined {
  if (!u) return undefined;
  if (u.templatKustom && masalahTemplatKustom(u) === null) return u.templatKustom;
  return cariTemplat(u.templatId, tambahan);
}

/** Tanda tangan isi templat (id + hash FNV-1a atas JSON + panjang) untuk kunci cache: templat beride sama tetapi beda isi tidak boleh berbagi hasil. Dimemo menurut objek. */
export function tandaTemplat(t: TemplatProyek): string {
  let s = memoTanda.get(t);
  if (s === undefined) {
    const j = JSON.stringify(t) ?? "";
    let h = 0x811c9dc5;
    for (let i = 0; i < j.length; i++) { h ^= j.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    s = `${t.id}#${(h >>> 0).toString(16)}#${j.length}`;
    memoTanda.set(t, s);
  }
  return s;
}
