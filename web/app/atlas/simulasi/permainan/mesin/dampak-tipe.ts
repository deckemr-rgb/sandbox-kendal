// KONTRAK TIPE kerangka umum proyek berbasis TEMPLAT (data), dampak turunan, perbandingan dengan/tanpa, usulan proyek.
// Murni: tanpa React/DOM dan tanpa logika. Dibaca bersama oleh mesin (proyek-umum.ts, dampak-turunan.ts, ketidakpastian.ts, usulan.ts)
// dan antarmuka. Menambah jenis proyek baru = menambah TemplatProyek (data) pada templat-proyek.ts, BUKAN kode baru.
// Rumus: spesifikasi bagian "Kerangka proyek umum, dampak turunan, dan pengusul" (F16–F20).
// KEJUJURAN: setiap angka berstatus `Status`. Angka tak bersumber = "asumsi" dan membawa rentang rendah/dasar/tinggi + alasan.
// Keluaran = simulasi bersyarat asumsi, BUKAN prediksi dan BUKAN model ML yang dilatih pada data Kendal.
import type { Status } from "./jenis.ts";

// ---------------------------------------------------------------------------------------------------------------------------------
// 1. Dasar: rentang dan nilai berlabel
// ---------------------------------------------------------------------------------------------------------------------------------
export interface Rentang { rendah: number; dasar: number; tinggi: number }
export interface Persentil { p10: number; p50: number; p90: number }

/**
 * Satu parameter templat. rendah ≤ dasar ≤ tinggi (wajib; validasiTemplat memeriksa). rendah = dasar = tinggi berarti nilai tegas (tanpa varian di Monte Carlo).
 * `status`: "teramati" = angka terukur/resmi; "diestimasi" = diturunkan dari sumber dengan penyesuaian; "asumsi" = tak bersumber; "belum_tersedia" = tak dipakai.
 * `sumber`: rujukan berkas/standar (mis. "E:/fs-pelabuhan-kendal/asumsi/teknis.yaml: dermaga_t2") atau "asumsi penyusun".
 */
export interface NilaiBerlabel { rentang: Rentang; status: Status; sumber: string; alasan?: string }

// ---------------------------------------------------------------------------------------------------------------------------------
// 2. Templat proyek (data)
// ---------------------------------------------------------------------------------------------------------------------------------

/**
 * layanan_area = warga dalam area layanan (rumah sakit, sekolah, pasar, puskesmas), terhubung ke mesin akses Φ lewat `keluargaAkses`;
 * simpul_transportasi = throughput berantai (pelabuhan, terminal, bandara, stasiun); ruas_jaringan = jalan/jembatan/rel yang mengubah waktu tempuh;
 * utilitas = air bersih, listrik, irigasi (kapasitas jaringan vs sambungan); kawasan_ekonomi = kawasan industri/pariwisata (kavling, tenaga kerja, output).
 */
export type Arketipe = "layanan_area" | "simpul_transportasi" | "ruas_jaringan" | "utilitas" | "kawasan_ekonomi";
export const ARKETIPE_URUT: readonly Arketipe[] = ["layanan_area", "simpul_transportasi", "ruas_jaringan", "utilitas", "kawasan_ekonomi"];
export const LABEL_ARKETIPE: Record<Arketipe, string> = {
  layanan_area: "Layanan warga di sekitar", simpul_transportasi: "Simpul transportasi", ruas_jaringan: "Jalan dan jaringan", utilitas: "Utilitas", kawasan_ekonomi: "Kawasan ekonomi",
};

/**
 * Satu mata rantai kapasitas. Kapasitas tiap tahap dinyatakan dalam SATUAN LAYANAN SISTEM per tahun yang sama (mis. ton/tahun untuk pelabuhan, pasien/tahun untuk rumah sakit),
 * sehingga kapasitas sistem = MIN kapasitas semua tahap (titik sempit). `urutan` hanya untuk tampilan (arah aliran).
 */
export interface TahapKapasitas {
  id: string; label: string;
  /** satuan fisik tahap (mis. "m dermaga", "tempat tidur"), hanya untuk penjelasan */
  satuanFisik: string;
  urutan: number;
  /** kapasitas awal tahap dalam satuan layanan sistem per tahun, pada kondisi dasar templat (tanpa proyek) */
  kapasitasAwal: NilaiBerlabel;
  deskripsiAwam: string;
}

/** Bentuk efek: tambah = koef × besaran (linear) atau koef × ((acuan+besaran)^eksponen − acuan^eksponen) (pangkat; mis. kedalaman → ukuran kapal). */
export interface BentukPangkat { eksponen: number; acuan: number }

/**
 * Efek aksi pada sistem.
 * - "kapasitas": menambah kapasitas `tahap` (satuan layanan/tahun) sebesar koefisien (linear atau pangkat);
 * - "biaya_satuan": mengalikan biaya per satuan layanan dengan ((acuan+besaran)/acuan)^(−koefisien) (skala ekonomi; koefisien = elastisitas ≥ 0; harus `pangkat.acuan` > 0);
 * - "kecepatan": hanya untuk ruas_jaringan: menaikkan kecepatan rata-rata koridor sebesar koefisien (km/jam) bila SELURUH koridor ditingkatkan; kenaikan nyata = koefisien × min(1, besaran/panjangKoridorKm)
 *   (tidak melebihi kecepatanMaksKmJam templat). Panjang koridor dari (lon,lat)–(lon2,lat2) pada `parameterKustom`.
 */
export interface EfekAksi {
  jenis: "kapasitas" | "biaya_satuan" | "kecepatan";
  /** id tahap yang dinaikkan (wajib untuk "kapasitas") */
  tahap?: string;
  koefisien: Rentang;
  pangkat?: BentukPangkat;
  status: Status; sumber: string; alasan?: string;
}

export interface AksiTemplat {
  id: string; label: string;
  /** satuan `besaran`, mis. "m dermaga", "tempat tidur" */
  satuanBesaran: string;
  deskripsiAwam: string;
  /** tahap yang menjadi sasaran utama aksi (untuk pengusul dan penjelasan) */
  tahapSasaran: string;
  besaranMin: number; besaranMaks: number; besaranBawaan: number;
  durasiBawaanTahun: number;
  efek: EfekAksi[];
  /** biaya konstruksi per satuan besaran (Rp miliar), harga 2026 */
  biayaPerSatuan: NilaiBerlabel;
}

export interface PermintaanTemplat {
  /** apa penggerak permintaan (mis. "volume kargo curah dan peti kemas", "penduduk area layanan") */
  penggerak: string;
  /** satuan layanan sistem (mis. "ton", "pasien-hari"); sama dengan satuan kapasitas tahap */
  satuanLayanan: string;
  /** permintaan awal per tahun pada tahun mulai simulasi; untuk layanan_area diganti oleh populasi area × `layananPerOrang` bila konteks menyediakan penduduk */
  awal: NilaiBerlabel;
  /** pertumbuhan majemuk per tahun; ketiga nilai menjadi skenario rendah/dasar/tinggi. Bila `pertumbuhanPendudukTersirat` terisi dan lintasan penduduk area tersedia (`MasukanSistem.faktorPendudukArea`), hanya SELISIHNYA terhadap bagian penduduk yang dipakai (sisa: penuaan, konsumsi per kapita, dsb.) */
  pertumbuhanPerTahun: NilaiBerlabel;
  /**
   * Bagian dari `pertumbuhanPerTahun` yang berasal dari pertumbuhan penduduk SERAGAM (fraksi per tahun; pada templat bawaan 0,008, nilai global lama `pertumbuhanPendudukPerTahun`, asumsi). Bila terisi dan lintasan penduduk
   * area per kecamatan tersedia (dinamika.ts, data BPS, diestimasi), bagian itu DIGANTI lintasan tersebut: D(t) = layananPerOrang × penduduk area(t) × (1 + pertumbuhan − bagian ini)^t. Tanpa lintasan (mis. masukan sintetis)
   * atau bila kosong, `pertumbuhanPerTahun` dipakai apa adanya sebagai cadangan berlabel. Hanya bermakna bersama `layananPerOrang` dan `areaLayanan`.
   */
  pertumbuhanPendudukTersirat?: number;
  /** layanan_area: kebutuhan layanan per orang per tahun dalam satuan layanan (mis. 0,12 pasien rawat inap/orang/tahun); kosong = tidak dipakai */
  layananPerOrang?: NilaiBerlabel;
  /** area layanan: warga dalam `menit` tempuh (kernel Gaussian dari lokasi) dihitung; null untuk simpul yang melayani seluruh wilayah */
  areaLayanan: { menit: number; moda: "jalan" | "motor" | "mobil" | "angkutan" } | null;
  /** elastisitas permintaan terhadap biaya per satuan layanan (≤ 0); 0 = tak peka */
  elastisitasBiaya?: NilaiBerlabel;
}

/** Parameter antrean dan biaya per satuan layanan (Rp ribu). Antrean: rumus Kingman terbatas (F17). */
export interface BiayaTemplat {
  /** biaya dasar per satuan layanan tanpa tunggu (Rp ribu) */
  dasarPerSatuanRpRibu: NilaiBerlabel;
  /** biaya bila satuan layanan tak tertangani dan harus mencari alternatif (Rp ribu per satuan): rute alternatif, rujukan jauh, dll. */
  alternatifPerSatuanRpRibu: NilaiBerlabel;
  /** nilai satu satuan layanan yang menunggu satu hari (Rp ribu/satuan/hari) */
  nilaiTungguPerHariRpRibu: NilaiBerlabel;
  /** rata-rata waktu layanan satu satuan (hari) */
  waktuLayananHari: NilaiBerlabel;
  /** koefisien variasi kuadrat gabungan (kedatangan + layanan), Kingman: (ca²+cs²)/2 */
  variasiKuadrat: NilaiBerlabel;
  /** utilisasi fisik ρ saat sistem terpakai penuh sesuai kapasitas praktis (mis. BOR dermaga 0,65; BOR rumah sakit 0,75); antrean dihitung pada ρ = utilisasi × nilai ini */
  utilisasiFisikPadaKapasitas: NilaiBerlabel;
}

export interface KanalDampak {
  id: string; label: string; satuan: string;
  /**
   * Basis nilai kanal per tahun (selisih dengan − tanpa proyek):
   * "tertangani_tambahan" (satuan layanan tambahan) | "penghematan_biaya" (Rp miliar manfaat pengguna) | "belanja_konstruksi" (Rp miliar) | "opex" (Rp miliar)
   * | "kanal:<id>" (nilai kanal lain tahun yang sama, menurut urutan daftar) | "stok:<id>" (jumlah kumulatif kanal lain sampai tahun ini).
   */
  basis: string;
  koefisien: NilaiBerlabel;
  /** jeda tahun antara basis dan efek */
  lagTahun?: number;
  /** "aliran" (bawaan) dijumlahkan sepanjang tahun (Rp, satuan layanan); "tingkat" adalah posisi pada satu tahun (mis. jumlah pekerja) dan tidak dijumlahkan */
  jenisNilai?: "aliran" | "tingkat";
  /** rantai sebab-akibat tertulis (mata rantai awam, urut) */
  rantaiSebab: string[];
  penjelasanAwam: string;
}

export interface TemplatProyek {
  id: string; label: string; arketipe: Arketipe;
  /** kategori tampilan (mis. "Transportasi", "Kesehatan") */
  kategori: string;
  deskripsiAwam: string;
  ikon?: string;
  /** hubungan dengan mesin akses Φ yang ada (hanya layanan_area): keluarga layanan terkait */
  keluargaAkses?: string;
  /** hanya bila `keluargaAkses`: satuan kapasitas KELUARGA akses (mis. kunjungan/tahun) per satu satuan layanan sistem (mis. kunjungan setara); bawaan tepat 1. Nilai dasar dipakai mesin akses (F22). */
  faktorKapasitasKeluarga?: NilaiBerlabel;
  /** rantai tahap; kapasitas sistem = min tahap. Wajib ≥ 1 tahap (kecuali ruas_jaringan, yang boleh memakai satu tahap "ruas") */
  tahap: TahapKapasitas[];
  /** tahap yang dipakai sebagai kapasitas nominal untuk `kapasitasEfektifFaktor` (= kapasitasSistem / kapasitas tahap ini); bawaan tahap pertama */
  tahapNominal?: string;
  /** Urutan = urutan tawaran di katalog; `aksi[0]` ADALAH aksi bawaan (dipasang bila pengguna tak memilih): untuk templat bawaan aksi itu menaikkan titik sempit awal (diuji), supaya pemasangan bawaan tidak sia-sia. */
  aksi: AksiTemplat[];
  permintaan: PermintaanTemplat;
  biaya: BiayaTemplat;
  waktu: { rampaTahun: number };
  /**
   * Umur ekonomis aset dalam TAHUN OPERASI (dihitung sejak proyek pertama beroperasi): horizon penilaian rasio manfaat-biaya (F17b). Manfaat dan biaya operasi dihitung selama umur ini lalu berhenti
   * (tanpa nilai sisa; ini menggantikannya). Horizon tetap 10 tahun permainan memotong manfaat jauh sebelum aset habis dipakai dan membuat rasio terlalu rendah.
   * rendah/dasar/tinggi diacak di Monte Carlo dan masuk tornado. Angka tak bersumber berstatus "asumsi"; batas atas 50 tahun (validasiTemplat).
   */
  umurEkonomisTahun: NilaiBerlabel;
  /** opex tahunan sebagai bagian dari biaya konstruksi kumulatif proyek yang telah beroperasi */
  opexRasio: NilaiBerlabel;
  /** hanya ruas_jaringan: kecepatan rata-rata awal koridor dan batas atasnya (km/jam) */
  ruas?: {
    kecepatanAwalKmJam: NilaiBerlabel; kecepatanMaksKmJam: number; radiusPengaruhKm: number;
    /** bagian biaya per satuan layanan (perjalanan) yang proporsional dengan waktu tempuh (nilai waktu + biaya kendaraan per jam); sisanya tetap */
    pangsaBiayaWaktu: NilaiBerlabel;
  };
  /** lokasi bawaan bila templat terikat pada satu tempat (mis. Pelabuhan Kendal); kosong = pengusul memilih lokasi */
  lokasiBawaan?: { lon: number; lat: number; nama: string; sumber: string };
  dampakTurunan: KanalDampak[];
  /** rujukan keseluruhan templat: berkas/standar atau "asumsi penyusun" */
  sumber: string;
  status: Status;
  /** catatan jujur tentang batas pakai templat */
  catatan?: string[];
}

/** hasil validasiTemplat (templat kustom buatan pengguna wajib lolos) */
export interface HasilValidasi { ok: boolean; galat: string[] }

// ---------------------------------------------------------------------------------------------------------------------------------
// 3. Proyek terpasang, masukan konteks, skenario
// ---------------------------------------------------------------------------------------------------------------------------------

export interface ProyekUmum {
  id: string; nama: string;
  templatId: string; aksiId: string;
  /** ukuran menurut `satuanBesaran` aksi; ≥ 0 */
  besaran: number;
  /** total biaya konstruksi (Rp miliar), dibagi rata sepanjang durasi */
  biayaMiliar: number;
  statusBiaya: "asumsi" | "diestimasi";
  /** konstruksi mulai tahun ini dan beroperasi pada tahunMulai + durasiTahun */
  tahunMulai: number; durasiTahun: number;
  lon: number; lat: number;
  /** pengganti parameter templat per kunci (lihat `kunciParameter`), mis. kapasitas awal setempat; ruas: { lon2, lat2 } ujung koridor */
  parameterKustom?: Record<string, number>;
  /** salinan LENGKAP templat buatan pengguna (id sama dengan templatId) sehingga proyek swa-lengkap: dapat dipasang, disimpan, dan dimuat ulang tanpa daftar templat sesi. Hanya dipakai bila lolos validasiTemplat (lihat templatDariUmum). */
  templatKustom?: TemplatProyek;
}

export type SkenarioPermintaan = "rendah" | "dasar" | "tinggi";

/** Penentu keadaan awal sistem pada lokasi tertentu: sebagian dari data dunia (penduduk area layanan), sebagian dari templat. */
export interface MasukanSistem {
  tahunAwal: number; horizon: number;
  skenario: SkenarioPermintaan;
  /** penduduk dalam area layanan pada tahun awal (hanya layanan_area); kosong = pakai `permintaan.awal` templat */
  pendudukArea?: number;
  /** kapasitas awal tahap yang diketahui setempat (id tahap → satuan layanan/tahun); menggantikan nilai templat */
  kapasitasAwalSetempat?: Record<string, number>;
  /**
   * lintasan penduduk area layanan: faktor pada tahun (tahunAwal + i) terhadap penduduk tahun dasar dunia (`pendudukArea`), i = 0, 1, …; terbobot kernel area per kecamatan dengan laju resmi BPS per kecamatan (diestimasi,
   * dinamika.ts). Hanya dipakai templat yang mengisi `permintaan.pertumbuhanPendudukTersirat`; kosong ⇒ pertumbuhan templat seragam (cadangan berlabel asumsi).
   */
  faktorPendudukArea?: number[];
  /** pengali permintaan awal untuk menyesuaikan lokasi (bawaan 1); mis. pengusul ruas jaringan menskalakan lalu lintas menurut penduduk kedua ujung koridor */
  skalaPermintaan?: number;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 4. Kondisi sistem per tahun
// ---------------------------------------------------------------------------------------------------------------------------------

export interface KondisiSistem {
  tahun: number;
  /** kapasitas tiap tahap pada tahun ini (satuan layanan/tahun), memperhitungkan proyek yang SELESAI sampai tahun ini */
  kapasitasTahap: Record<string, number>;
  /** = min(kapasitasTahap) */
  kapasitasSistem: number;
  /** tahap berkapasitas terkecil (tie-break: urutan tahap pada templat) dan tahap terkecil kedua (tujuan bergesernya titik sempit) */
  titikSempit: string; titikSempitBerikut: string;
  /** = kapasitasSistem / kapasitas tahap nominal; 1 bila tahap nominal adalah titik sempit. Dipakai mesin akses untuk kapasitas efektif layanan_area */
  kapasitasEfektifFaktor: number;
  /** permintaan (satuan layanan/tahun) menurut skenario dan biaya tunggu */
  permintaan: number;
  /** = min(permintaan, kapasitasSistem) */
  tertangani: number;
  /** = permintaan − tertangani */
  tertahan: number;
  /** ρ = tertangani/kapasitasSistem, 0–1 */
  utilisasi: number;
  /** tekanan permintaan = permintaan/kapasitasSistem (bisa > 1) */
  tekananPermintaan: number;
  /** rata-rata waktu tunggu (hari), Kingman terbatas */
  antreanHari: number;
  /** biaya per satuan layanan (Rp ribu), sudah termasuk biaya tunggu dan skala ekonomi */
  biayaPerSatuanLayanan: number;
  /** ruas_jaringan: kecepatan rata-rata koridor (km/jam); selain itu null */
  kecepatanKmJam: number | null;
  /** ruas_jaringan: faktor pengali waktu tempuh koridor (≤ 1 = lebih cepat) terhadap kecepatan awal; selain itu 1 */
  faktorWaktuTempuh: number;
  biayaKonstruksiMiliar: number; biayaOperasiMiliar: number;
  /** kalimat awam: titik sempit, apa yang membatasi, proyek mana yang berpengaruh atau tidak */
  penjelasan: string;
  status: Status;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 5. Dampak turunan, perbandingan dengan/tanpa
// ---------------------------------------------------------------------------------------------------------------------------------
export interface NilaiKanal {
  id: string; label: string; jenisNilai: "aliran" | "tingkat";
  /** nilai tahun ini (selisih dengan − tanpa) */
  nilai: number;
  satuan: string; status: Status;
  /** rendah ≤ dasar ≤ tinggi dari rentang parameter pada rantai kanal ini */
  rentang: Rentang;
  penjelasanAwam: string;
  rantaiSebab: string[];
  /** kanal yang menjadi sumber (untuk diagram sebab-akibat) */
  dariKanal: string[];
}
export interface DampakTurunanTahun { tahun: number; kanal: NilaiKanal[] }

export interface MetaIndikator { id: string; label: string; satuan: string; arah: "naik" | "turun"; status: Status; penjelasanAwam: string; jenisNilai: "aliran" | "tingkat" }

/** Indikator tetap (operasional) selain kanal templat: id "tertangani","utilisasi","antrean_hari","biaya_per_satuan","kapasitas_sistem","faktor_waktu_tempuh". Kanal templat memakai id kanal. */
export interface PerbandinganDenganTanpa {
  /** sumbu tahun; semua larik sejajar */
  tahun: number[];
  meta: MetaIndikator[];
  dengan: Record<string, number[]>;
  tanpa: Record<string, number[]>;
  /** dengan − tanpa; tepat 0 bila tidak ada proyek */
  selisih: Record<string, number[]>;
  /** persentil Monte Carlo dari `selisih`; kosong bila belum dihitung */
  rentangPersentil: Record<string, { p10: number[]; p50: number[]; p90: number[] }>;
  /** jumlah selisih sepanjang horizon (tanpa diskonto) untuk indikator berbasis aliran (uang, orang-tahun, satuan layanan) */
  kumulatif: Record<string, number>;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 6. Zona pengaruh (peta)
// ---------------------------------------------------------------------------------------------------------------------------------
/**
 * Bobot 0–1 per desa: seberapa kuat desa itu terhubung dengan dampak proyek (pekerja, pemasok, pengguna layanan).
 * Kernel waktu tempuh dari lokasi proyek (berlabel asumsi); BUKAN data komuter terukur.
 */
export interface ZonaPengaruh {
  zoneId: string; bobot: number; menit: number;
  peran: "pekerja_pemasok" | "pengguna_layanan" | "koridor";
  status: Status;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 7. Ketidakpastian, tornado, keputusan
// ---------------------------------------------------------------------------------------------------------------------------------
export interface ItemTornado {
  /** kunci parameter (lihat `kunciParameter`, mis. "kanal:investasi_industri:koefisien") */
  parameter: string; label: string;
  hasilRendah: number; hasilDasar: number; hasilTinggi: number;
  /** |hasilTinggi − hasilRendah| pada rasio manfaat-biaya */
  ayunan: number;
  /** ayunan / jumlah ayunan semua parameter, 0–1 */
  pangsaPengaruh: number;
  status: Status;
}

/**
 * Status keputusan (aturan v2, F19): layak | layak_bersyarat | belum_layak ditentukan oleh rasio manfaat-biaya dan peluang P(rasio ≥ 1) dari Monte Carlo.
 * "data_kurang" HANYA bila hasil tak dapat dihitung sama sekali (tanpa proyek, biaya nol, Monte Carlo tak dijalankan); kualitas data dilaporkan terpisah lewat `keyakinanData`.
 */
export type Rekomendasi = "layak" | "layak_bersyarat" | "belum_layak" | "data_kurang";

/** Keyakinan DATA, terpisah dari status keputusan: seberapa besar ayunan hasil bergantung pada angka tak bersumber (status "asumsi"). Rendah > 50%; sedang 20–50%; tinggi ≤ 20%. */
export type KeyakinanData = "rendah" | "sedang" | "tinggi";

/**
 * Syarat tertulis untuk "layak_bersyarat": apa yang harus benar agar rasio ≥ 1, dan peluangnya pada simulasi.
 * jenis "titik_sempit": tahap yang dinaikkan proyek harus menjadi titik sempit sistem (mis. "layak bila tahap Terminal menjadi titik sempit"); jenis "parameter": parameter paling berpengaruh (tornado) harus berada di sisi menguntungkan.
 */
export interface KondisiKeputusan {
  jenis: "titik_sempit" | "parameter";
  /** kalimat awam siap tampil beserta peluangnya */
  kalimat: string;
  /** peluang (0–1) syarat terpenuhi di antara simulasi */
  peluangSyarat: number;
  /** peluang rasio ≥ 1 di antara simulasi yang syaratnya terpenuhi, dan di antara yang tidak */
  peluangLayakBilaTerpenuhi: number; peluangLayakBilaTidak: number;
  /** id tahap (jenis titik_sempit) atau kunci parameter (jenis parameter) */
  rujukan: string[];
}

export interface RingkasanKeputusan {
  rekomendasi: Rekomendasi;
  judul: string;
  /** alasan berbahasa awam, urut kepentingan; tiga pertama (yang tampil di kartu): angka dan peluang, sebab/syarat, keyakinan data */
  alasan: string[];
  /** rasio manfaat-biaya (PV manfaat pengguna ÷ PV biaya) pada p10/p50/p90 Monte Carlo, dinilai selama UMUR EKONOMIS aset (`horizonEkonomiTahun`), bukan horizon tampilan permainan */
  rasioManfaatBiaya: Persentil;
  /** titik sempit akhir horizon tampilan dengan dan tanpa proyek */
  titikSempitSetelah: string; titikSempitSebelum: string;
  risikoUtama: string[];
  /** data yang perlu diganti dari asumsi menjadi teramati agar keputusan lebih kuat */
  syaratData: string[];
  /** pangsa pengaruh (0–1) parameter berstatus asumsi pada ayunan rasio */
  pangsaAsumsiTakBersumber: number;
  /** teks aturan keputusan yang dipakai (ditampilkan apa adanya) */
  aturan: string;
  /** peringatan kejujuran tetap */
  catatanJujur: string;
  // ---- aturan v2 (tambahan; nama lama tetap) --------------------------------------------------------------------------------------------
  /** nomor versi aturan keputusan (ATURAN_KEPUTUSAN); naik bila ambang berubah */
  versiAturan: number;
  /** P = peluang (0–1) rasio manfaat-biaya ≥ 1 di antara simulasi; dasar status layak / layak_bersyarat / belum_layak */
  peluangRasioMinSatu: number;
  /** keyakinan data: kualitas masukan, TERPISAH dari status keputusan (tidak lagi menutup hasil sebagai data_kurang) */
  keyakinanData: KeyakinanData;
  /** syarat eksplisit bila rekomendasi = layak_bersyarat; null pada status lain */
  kondisi: KondisiKeputusan | null;
  /** horizon penilaian rasio utama (tahun sejak tahun awal simulasi) = jeda sampai proyek pertama beroperasi + umur ekonomis dasar, kecuali dipaksa pemanggil */
  horizonEkonomiTahun: number;
  /** true bila horizon berasal dari umur ekonomis templat; false bila pemanggil menetapkan horizon sendiri */
  horizonDariUmurEkonomis: boolean;
  /** umur ekonomis aset yang dipakai (rentang dan status; dari templat) */
  umurEkonomis: NilaiBerlabel;
  /** rasio pembanding pada horizon 10 tahun sejak tahun awal (cara lama: tanpa nilai sisa, memotong manfaat); hanya pembanding, bukan dasar keputusan */
  rasioManfaatBiayaH10: Persentil;
  /** satu kalimat peringatan bila proyek menambah tahap yang BUKAN titik sempit sistem (tambahan itu belum menaikkan layanan sampai titik sempit dinaikkan); null bila tidak ada */
  peringatanTitikSempit: string | null;
  /**
   * Bagian (0–1) kapasitas yang DITAMBAHKAN proyek pada tahap sasarannya yang benar-benar menaikkan kapasitas sistem (sisanya menganggur karena tahap berikutnya membatasi); null bila tak dapat
   * dihitung (tanpa proyek, proyek menaikkan beberapa tahap, atau proyek akses murni). Nilai rendah = proyek terlalu besar bagi sistemnya; kalimat penjelas ada di `alasan`.
   */
  pangsaKapasitasTerpakai: number | null;
  // ---- galat penarikan sampel (putaran 2) ----------------------------------------------------------------------------------------------
  /** jumlah simulasi (Monte Carlo) di balik peluang dan rasio ini; 0 bila tak ada simulasi (data_kurang) */
  sampel: number;
  /**
   * galat baku peluang menurut Agresti–Coull: akar(p̃ × (1 − p̃) ÷ (sampel + 4)) dengan p̃ = (x + 2) ÷ (sampel + 4), x = peluang × sampel; pecahan 0–1 (0,02 = ±2 poin persentase).
   * TIDAK PERNAH 0 bila ada simulasi (di 0% atau 100% pun lebih dari 0); 0 hanya bila sampel = 0. Peluang dekat ambang 20% atau 80% dapat berpindah status bila simulasi diulang dengan benih lain.
   */
  peluangGalatBaku: number;
  /** selang kepercayaan 95% Wilson untuk peluang: [bawah, atas] pecahan 0–1; [0, 1] bila sampel = 0. Titik peluang (`peluangRasioMinSatu` = x ÷ sampel) dan aturan keputusan TIDAK berubah. */
  peluangSelang95: [number, number];
  /** peluang siap tampil beserta ketidakpastiannya dalam kata sehari-hari: di tengah "66% (± 2,4 poin)"; di tepi (kurang dari 10 simulasi berhasil atau gagal) "0% (selang 95%: 0–1%)" atau "100% (selang 95%: 99–100%)"; "" bila sampel = 0. */
  peluangTeks: string;
  /** true bila sampel kurang dari SAMPEL_MIN_KEPUTUSAN: pratinjau cepat, bukan dasar keputusan (status bisa berubah pada simulasi penuh) */
  pratinjau: boolean;
  /** biaya impas: biaya tertinggi yang masih membuat status "layak" (lihat BiayaImpas); null bila tak ada proyek, biaya, atau simulasi */
  biayaImpas: BiayaImpas | null;
}

/**
 * Biaya impas sebuah keputusan: biaya TOTAL proyek (Rp miliar; konstruksi dan operasi tahunan ikut berskala) tertinggi yang masih memberi status "layak" (peluang rasio ≥ 1 sedikitnya sebesar ambang layak dan rasio
 * tengah ≥ 1) pada simulasi yang SAMA (bilangan acak bersama, jadi monoton dan deterministik; manfaat tak bergantung pada biaya). Tidak ada penyetelan ambang: hanya biaya yang digeser.
 */
export interface BiayaImpas {
  /** biaya total tertinggi (Rp miliar) yang masih "layak"; bila proyek sudah layak, ini batas atas kenaikan biayanya; null bila tak ada biaya yang dapat membuatnya layak (lihat `sebab`) */
  biayaMaksMiliar: number | null;
  /** biayaMaksMiliar ÷ biayaKiniMiliar (di bawah 1 = biaya harus turun; di atas 1 = ruang kenaikan biaya); null bersama biayaMaksMiliar */
  pengali: number | null;
  /** biaya total proyek (atau paket proyek pada sistem yang sama) yang dinilai sekarang, Rp miliar */
  biayaKiniMiliar: number;
  /** proyek sudah berstatus layak pada biaya kini */
  sudahLayak: boolean;
  /** bagian simulasi (0–1) yang manfaat penggunanya positif pada biaya kini (batas atas peluang "layak" bila biaya dapat diturunkan sampai nol); 0 bila tanpa simulasi */
  pangsaManfaatPositif: number;
  /** mengapa biayaMaksMiliar null: "manfaat_kurang_sering" = manfaat pengguna positif pada kurang dari ambang layak simulasi walau biaya nol; "tak_dapat_dihitung" = tanpa proyek, biaya nol, atau tanpa simulasi; null bila ada angka */
  sebab: "manfaat_kurang_sering" | "tak_dapat_dihitung" | null;
  /** satu kalimat awam siap tampil (tanpa lambang statistik) */
  kalimat: string;
  /** batas kedua (aditif): biaya tertinggi yang masih membuat keputusan sedikitnya "layak bersyarat"; null bila impas tak dapat dihitung (sebab "tak_dapat_dihitung") */
  bersyarat: BiayaImpasBersyarat | null;
}

/**
 * Batas kedua biaya impas: biaya TOTAL tertinggi (Rp miliar) yang masih membuat keputusan sedikitnya "layak bersyarat" (bukan belum_layak: peluang rasio ≥ 1 sedikitnya ambang belum layak dan p90 ≥ 1 menurut aturan v2
 * yang sama, tanpa mengubah ambang) pada simulasi yang SAMA (bilangan acak bersama, pencarian bagi-dua yang sama dengan batas "layak"). Berguna bila batas "layak" tak ada karena manfaat jarang muncul.
 */
export interface BiayaImpasBersyarat {
  /** biaya total tertinggi (Rp miliar) yang masih sedikitnya layak bersyarat; null bila tak tercapai walau biaya nol (lihat `sebab`) */
  biayaMaksMiliar: number | null;
  /** biayaMaksMiliar ÷ biaya kini; null bersama biayaMaksMiliar */
  pengali: number | null;
  /** keputusan pada biaya kini sudah sedikitnya layak bersyarat (bukan belum layak) */
  sudahTerpenuhi: boolean;
  /** mengapa biayaMaksMiliar null: "manfaat_kurang_sering" = manfaat pengguna positif pada kurang dari ambang belum layak simulasi walau biaya nol; null bila ada angka */
  sebab: "manfaat_kurang_sering" | null;
  /** satu kalimat awam siap tampil (tanpa lambang statistik) */
  kalimat: string;
}

/**
 * Mengapa sebuah dampak bernilai NOL sepanjang horizon tampilan. Nol itu BENAR menurut rumus (bukan galat pembulatan atau penjumlahan): kode dan satu kalimat awam yang selaras dengan titik sempit.
 *  - kapasitas_tak_berubah: proyek menambah tahap yang bukan titik sempit (kapasitas sistem = min tahap tidak naik);
 *  - kapasitas_tak_terpakai: kapasitas naik tetapi permintaan tidak melebihi kapasitas semula;
 *  - biaya_di_atas_alternatif: biaya per satuan layanan (walau turun dan volume naik) tetap di atas biaya alternatif, jadi pengguna tidak beralih dan tidak ada penghematan;
 *  - bergantung_kanal_nol: kanal ini dihitung dari kanal lain yang nol; koefisien_nol: koefisien kanal nol; tanpa_penyebab: nol tanpa penyebab yang dikenali.
 */
export interface SebabNol {
  kode: "kapasitas_tak_berubah" | "kapasitas_tak_terpakai" | "biaya_di_atas_alternatif" | "bergantung_kanal_nol" | "koefisien_nol" | "tanpa_penyebab";
  kalimat: string;
}

/** Jawaban tunggal untuk UI (dirakit di Fase 2; fungsi `hasilSistem` pada proyek-umum.ts). */
/** Sumber pertumbuhan permintaan yang benar-benar dipakai simulasi (transparansi: lintasan penduduk per kecamatan atau pertumbuhan seragam templat). */
export interface PertumbuhanPermintaan {
  /** "lintasan_penduduk": penduduk area per kecamatan (BPS, diestimasi) plus sisa templat; "templat": pertumbuhan seragam templat (cadangan, status templat) */ sumber: "lintasan_penduduk" | "templat";
  /** pertumbuhan majemuk rata-rata permintaan per tahun sepanjang horizon tampilan (fraksi), pada skenario yang dijalankan */ lajuRataRata: number;
  /** status terlemah angka yang dipakai (lintasan = diestimasi; sisa atau pertumbuhan seragam = status templat) */ status: Status;
  /** satu kalimat awam siap tampil */ kalimat: string;
}

export interface HasilSistem {
  templatId: string; skenario: SkenarioPermintaan;
  tahun: number[];
  kondisiDengan: KondisiSistem[]; kondisiTanpa: KondisiSistem[];
  dampakTahunan: DampakTurunanTahun[];
  dampak: PerbandinganDenganTanpa;
  /** sebab nol per indikator: kunci "manfaat_pengguna" dan id tiap kanal dampak turunan; HANYA indikator yang nol pada semua tahun tampilan yang punya entri (tanpa proyek: kosong) */
  sebabNol: Record<string, SebabNol>;
  keputusan: RingkasanKeputusan;
  zonaPengaruh: ZonaPengaruh[];
  tornado: ItemTornado[];
  monteCarlo: { sampel: number; benih: number; milidetik: number };
  /** biaya konstruksi + operasi tahunan dengan proyek (Rp miliar), dasar konvensi anggaran tahunan F13 */
  biayaTahunanMiliar: number[];
  /** F3b: dari mana pertumbuhan permintaan berasal pada hasil ini (lintasan penduduk per kecamatan atau pertumbuhan seragam templat) */
  pertumbuhanPermintaan: PertumbuhanPermintaan;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// 8. Usulan proyek ('otak' pengusul)
// ---------------------------------------------------------------------------------------------------------------------------------
/**
 * Keadaan SETEMPAT yang mendasari satu usulan layanan (angka diambil dari mesin akses: diagnosis F8 dan probe kapasitas), agar alasan usulan dan mesin menyebut angka yang sama.
 */
export interface InfoSetempat {
  keluarga: string; zoneId: string; desa: string; tahun: number;
  /** kesenjangan akses desa (poin persentase) dan kebutuhan sasaran, terlayani, belum terlayani (orang sasaran) */
  gapPp: number | null; permintaan: number; terlayani: number; belumTerlayani: number;
  /** dekomposisi aliran (F8): warga yang tak bersedia menempuh jarak, tak tertampung kapasitas, dan tanpa fasilitas beroperasi */
  hilangKesediaan: number; hilangKapasitas: number; hilangFasilitas: number;
  penyebabDominan: "kesediaan" | "kapasitas" | "fasilitas" | "tidak_ada";
  /** fasilitas sekeluarga yang SATU TAPAK dengan titik usulan (≤ RADIUS_TAPAK_KM, asumsi 0,5 km; aturan F22) tempat kapasitas ditempelkan sebagai perluasan; null = fasilitas baru di titik usulan */ fasilitasId: string | null; jarakFasilitasKm: number | null;
  /** fasilitas sekeluarga terdekat dalam 5 km sebagai KONTEKS (bisa sama dengan fasilitasId, atau di luar radius tapak sehingga tidak dilebur) dan jaraknya; null bila tak ada */ fasilitasTerdekatId: string | null; jarakTerdekatKm: number | null;
  kapasitasFasilitasKeluarga: number | null; statusKapasitasFasilitas: string | null;
  /** faktor satuan keluarga per satuan sistem templat */ faktorKapasitasKeluarga: number;
  /** kapasitas awal tahap setempat (satuan sistem/tahun) turunan fasilitas dunia; undefined bila tak ada fasilitas (dipakai nilai tipikal templat, ASUMSI) */ kapasitasAwalSetempat?: Record<string, number>;
  /** ΔΦ (warga-layanan) bila kapasitas tak terbatas dipasang di titik ini dengan geometri tempel yang sama; batas atas manfaat usulan */ deltaPhiMaks: number;
  /** ΔC keluarga (satuan kapasitas keluarga) yang diperlukan untuk memperoleh ΔΦ tersebut pada utilisasi bersih terukur; null bila tak terukur */ kapasitasKeluargaDibutuhkan: number | null;
  /** utilisasi bersih terukur pada probe kecil (ΔΦ·τ ÷ ΔC), 0–1 */ utilisasiProbe: number | null;
}

export interface UsulanProyek {
  templatId: string; aksiId: string; besaran: number;
  /** salinan templat bila usulan berasal dari templat kustom (bukan katalog bawaan); diteruskan ke proyek hasil usulanKeProyek agar proyek swa-lengkap */
  templatKustom?: TemplatProyek;
  lokasi: { lon: number; lat: number; zoneId?: string; /** ujung koridor (hanya ruas_jaringan) */ lon2?: number; lat2?: number };
  tahunMulai: number; durasiTahun: number; biayaMiliar: number; statusBiaya: "asumsi" | "diestimasi";
  /** alasan awam (urut kepentingan) mengapa usulan ini muncul dan mengapa ukurannya segitu */
  alasan: string[];
  /** manfaat ringkas siap tampil: keluaran selisih dengan−tanpa pada akhir horizon dan kumulatif */
  manfaat: { tertanganiTambahan: number; satuanLayanan: string; penghematanMiliar: number; kanalUtama: Array<{ id: string; label: string; nilai: number; satuan: string }> };
  /** rasio manfaat-biaya selama umur ekonomis aset (aturan v2); p10/p50/p90 Monte Carlo */
  rasioManfaatBiaya: Persentil;
  /** P(rasio ≥ 1) dari simulasi, status keputusan menurut aturan yang sama dengan ringkasan proyek, dan keyakinan data (terpisah dari status) */
  peluangRasioMinSatu: number; rekomendasi: Rekomendasi; keyakinanData: KeyakinanData;
  /** jumlah simulasi, galat baku peluang, dan penanda pratinjau (usulan dinilai ringan agar daftar cepat tampil; kartu proyek yang sudah dipasang memakai simulasi penuh dan statusnya bisa berbeda) */
  sampel: number; peluangGalatBaku: number; peluangSelang95: [number, number]; peluangTeks: string; pratinjau: boolean;
  /** biaya impas usulan (lihat BiayaImpas): biaya tertinggi yang masih membuatnya layak; null bila tak dapat dihitung */
  biayaImpas: BiayaImpas | null;
  /** 1 = terbaik */
  peringkat: number;
  /** tahap yang disasar bila usulan menaikkan titik sempit saat ini */
  titikSempitYangDisasar?: string;
  /** skor peringkat = p50 rasio manfaat-biaya × min(1, P ÷ 0,8) × keselarasan titik sempit (1 bila menyasar titik sempit, 0,5 bila tidak): rasio tengah yang didiskon menurut peluangnya mencapai layak; transparan untuk UI */
  skor: number;
  /** usulan memenuhi anggaran tahunan pada seluruh tahun konstruksi */
  taatAnggaran: boolean;
  /** keadaan setempat dari mesin akses (hanya bila pengusul dipanggil dengan konteks mesin akses penuh); alasan memakai angka yang sama */
  setempat?: InfoSetempat;
}

export interface OpsiUsulan {
  /** batas anggaran konstruksi tahunan (Rp miliar), angka tunggal atau per tahun */
  anggaranTahunan: number | Record<number, number>;
  templat?: string[];
  tahun: number;
  /** jumlah usulan maksimum */
  n: number;
  /**
   * jumlah simulasi untuk penilaian akhir finalis (bawaan SAMPEL_MIN_KEPUTUSAN = 400): semua kandidat disaring dulu pada jumlah simulasi kecil, lalu finalis dinilai ulang pada jumlah ini
   * agar status dan angkanya sama dengan kartu proyek setelah dipasang. 0 = tanpa penilaian akhir (hanya hasil saringan; ditandai `pratinjau`).
   */
  sampelAkhir?: number;
}
