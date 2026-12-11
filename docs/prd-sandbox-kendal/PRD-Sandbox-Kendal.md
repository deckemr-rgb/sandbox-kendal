# PRD Sandbox Kabupaten Kendal

Spesifikasi produk dan rancangan teknis • Versi 1.0 • 11 Desember 2026

Dokumen ini menerapkan logika sistem pada PRD Sandbox Tata Kota DIY v1.1 (8 Desember 2026) ke Kabupaten Kendal. Dokumen pendamping: [requirement.md](requirement.md) (kebutuhan dan bukti penerimaan), [design.md](design.md) (rancangan teknis dan kontrak), [task.md](task.md) (urutan kerja dan agen paralel). Semua angka contoh bersifat fiktif dan diberi label sintetis sampai ada data terverifikasi.

## 0. Posisi dokumen

PRD DIY mengasumsikan data datang dari OPD dan mitra, lalu menguji logika di prototipe. Untuk Kendal, aplikasi sudah berjalan (simulasi kabupaten `/v2/county`, program Kendal `/v3/kendal`, portofolio, kalkulator makro, Atlas 3D), dan data harus dikumpulkan sendiri dari sumber publik di internet. Karena itu PRD ini menetapkan apa yang dibawa dari PRD DIY, apa yang sudah ada, dan apa yang baru.

| Aspek | PRD DIY v1.1 | PRD Kendal v1.0 |
|---|---|---|
| Wilayah | Lima kabupaten/kota DIY | Kabupaten Kendal: 20 kecamatan, 286 desa/kelurahan. Perjalanan lintas batas ke Kota Semarang, Kabupaten Semarang, Temanggung dan Batang dihitung bila jaringan tersedia. |
| Sumber data | Pemilik data dan OPD mitra | Dikumpulkan dari internet (BPS, portal resmi, OpenStreetMap, registri fasilitas). Data yang tidak ditemukan berstatus “belum tersedia”, bukan diisi. |
| Aplikasi | Prototipe HTML dan rancangan | Perluasan aplikasi yang berjalan. Kontrak v2 dan v3 tidak boleh patah. |
| ML | Target riset 36 bulan | Dikerjakan hanya bila data riwayat memenuhi gerbang. Jika tidak, aturan dan perhitungan jaringan menjadi jalur resmi. |
| Tambahan | Tidak ada | Lembar pertimbangan rapat (dari audit keluaran untuk pemda), tiga konsep riset Kendal (3D dari proposal, ekonomi pesisir, portofolio lintas sektor), dan studi kasus Pelabuhan Kendal. |

**Kemampuan yang sudah ada dan celah.** Tabel ini dibaca dari riwayat commit, `docs/` dan mandat sebelumnya. Tugas KS-00 memverifikasinya terhadap kode sebelum pekerjaan dimulai.

| Area | Tampak sudah ada | Celah yang ditutup PRD ini |
|---|---|---|
| Simulasi investasi dan dampak ekonomi | Wizard usulan, kalkulator makro, Tipe I, pemasok dan payroll, sebaran per desa, portofolio berversi, ekspor dan replay | Aliran per penerima sampai keluarga pekerja dan usaha lokal, jalur penghematan pengguna layanan, tanpa-proyek dinamis per layanan |
| Peta dan wilayah | Atlas 3D/2D, 20 kecamatan dan 286 desa, tapak 3D | Massa bangunan dari proposal, status teramati/diasumsikan pada objek 3D |
| Diagnosis wilayah (Sistem 1) | Indeks fasilitas dan POI REV-C dari OSM dan Overture (dedup 25 m, per desa, provenance), status layer dan alasan kosong di `service/kendal_inventory.py`, routing Dijkstra OSM mobil, alokasi kapasitas dan pembanding tanpa fasilitas di `portfolio_model.py` | Kapasitas dan 12 keluarga (baru 3 tercakup), matriks waktu per moda dan jam, 2SFCA, diagnosis dengan penyebab, pilihan intervensi |
| Tapak dan relokasi | Editor tapak dengan tinggi, ketidakpastian dan asal tinggi; templat 3D konseptual sekolah, puskesmas, pasar dan kantor | Perbandingan dengan/tanpa relokasi, toleransi, kelayakan hunian |
| Model permintaan | Prakiraan penggerak makro dengan gerbang ML v1 | Model permintaan per layanan dengan kartu model |
| Keluaran rapat | Ekspor JSON/CSV/HTML, `Decision` per dimensi dengan syarat, pihak bertanggung jawab, pemantauan dan bukti yang hilang | Lembar pertimbangan, keberatan, penanggung jawab, pembandingan realisasi |

**Posisi terhadap sistem lain.** Studi pembanding (`laporan.md`) menemukan bahwa SINERGI Bappenas, Urban Performance Semarang, riset digital twin IKN, simulasi pelabuhan Tanjung Priok dan City Digital Twin sudah mengerjakan bagian dari alur ini. Demonstrasi teruji atas seluruh alur (proposal, rancangan di tapak, operasi, PDRB, rumah tangga, tanpa-proyek, uji terhadap observasi) belum ditemukan dalam sumber publik sampai 8 Desember 2026. Produk tidak boleh mengklaim sebagai yang pertama. Nilai yang dijanjikan ialah satu alur terlacak dari data hingga lembar pertimbangan.

## 1. Keputusan yang dibantu produk

Seorang perencana Bappeda Kendal membuka dengan salah satu dari dua pertanyaan. “Layanan publik apa yang paling sulit diakses warga di kecamatan atau desa mana, dan perbaikan apa yang tersedia?” membuka Sistem 1. “Jika puskesmas, pasar, jalan akses atau terminal ini dibangun dengan biaya dan kapasitas berikut, siapa yang menerima manfaat, siapa yang menanggung biaya, dan kapan dampaknya terasa?” membuka Sistem 2. Keduanya membaca kondisi dasar yang sama, dan pilihan dari diagnosis dapat diuji sebagai proyek tanpa mengetik ulang asumsi.

Unit keputusan ialah intervensi layanan pada wilayah dan periode tertentu. Satu gedung dapat menyediakan beberapa layanan, dan layanan seperti air minum bergantung pada jaringan. Pilihan yang tersedia: perluasan jam layanan, perbaikan jaringan atau rute, revitalisasi, bangunan baru, dan meneruskan kondisi dasar.

**Hasil yang harus bisa dibawa ke rapat perencanaan:** peta kesenjangan, daftar alternatif beserta biaya dan pihak terdampak, alasan prioritas, daftar bukti yang masih dibutuhkan, laporan skenario yang dapat dihitung ulang, dan **lembar pertimbangan** (bagian 5.4). Keputusan penganggaran, penetapan tapak dan kesepakatan warga tetap pada pihak berwenang. Hasil produk tidak boleh dibaca sebagai persetujuan resmi.

| Pengguna | Pekerjaan di aplikasi | Hak dan hasil |
|---|---|---|
| Perencana Bappeda dan OPD teknis (kesehatan, pendidikan, perdagangan, pekerjaan umum, perumahan, kebencanaan) | Membuka diagnosis lintas sektor, mengubah asumsi, membandingkan proyek | Membuat draf, menjalankan skenario, membawa lembar pertimbangan ke forum |
| Pengelola layanan dan wali data | Memeriksa lokasi, kapasitas, periode dan anomali | Mengesahkan versi data, menambah alasan koreksi |
| Analis tata ruang, ekonomi dan ML | Menetapkan parameter, menguji model, menelusuri hasil | Menyiapkan versi metode dan mengajukannya untuk penelaahan |
| Fasilitator warga, petugas perumahan, perangkat kecamatan/desa | Memeriksa dampak sosial, mata pencaharian, opsi hunian | Mengelola bukti terbatas dan catatan konsultasi |
| Penelaah dan peserta forum, termasuk wakil nelayan, petambak dan pedagang | Menilai manfaat, kerugian, ketidakpastian | Menelaah atau mengembalikan laporan, membaca ringkasan agregat |

## 2. Apa yang dipelajari otak ML

Otak Sandbox terdiri dari katalog pengetahuan, model yang belajar dari observasi, mesin perhitungan jaringan dan ekonomi, serta mesin penyusun alternatif. Teori mengarahkan pertanyaan, satuan dan hubungan yang diuji. Data historis memberi contoh hasil teramati. Aturan ruang dan keselamatan menyaring calon. Optimasi menghitung pilihan di bawah kendala. Peta dan 3D memperlihatkannya.

| Pengetahuan tata kota | Penerjemahan menjadi data atau aturan | Keluaran dan cara menguji |
|---|---|---|
| Aksesibilitas dan daerah tangkapan | Matriks waktu asal-tujuan per moda dan jam, hambatan (sungai, rel, tol), bobot penurunan menurut waktu | Jangkauan potensial dan daerah sulit. Cocokkan urutannya dengan variabel jarak/kemudahan akses Podes per desa (variabel ordinal, dipakai sebagai uji urutan, bukan kalibrasi menit) dan dengan audit rute sampel. |
| Hierarki dan kapasitas layanan | Bedakan fasilitas lingkungan, kawasan, rujukan. Rekam kapasitas efektif, pengguna, jam buka, batas yang disetujui. | Perkiraan kekurangan unit per jenjang. Periksa dengan antrean, penolakan atau audit operasional bila ada. |
| Pemerataan spasial | Perubahan akses per wilayah dan kelompok (tanpa kendaraan, lansia, disabilitas, rumah tangga miskin) sesuai data | Perubahan waktu tempuh kelompok terburuk, selisih cakupan, ukuran sampel dan ketidakpastian |
| Lokasi dan alokasi | Hubungkan penduduk ke layanan yang dapat dicapai. Maksimalkan warga terlayani atau minimalkan total waktu dengan batas kapasitas, lahan, anggaran. | Alternatif lokasi dan pertukarannya. Uji kapasitas dan kelayakan tiap solusi. |
| Guna lahan dan transportasi | Hunian, tempat kerja (termasuk Kawasan Industri Kendal), kepadatan, penghalang fisik, pertumbuhan per tahun skenario | Bedakan perjalanan warga, komuter dan pengguna lintas batas. Bandingkan dengan pola teramati. |
| Keterkaitan ekonomi wilayah | Petakan pengadaan ke sektor, tahun harga, asal pasokan, upah, tujuan belanja rumah tangga | Dampak pada pemasok, pekerjaan dan nilai tambah. Rekonsiliasi arus dan kepekaan terhadap kebocoran. |

**Satu putaran belajar (contoh sintetis).** Ketika sebuah puskesmas membuka layanan sore, sistem menyimpan jam dan kapasitas baru, kepadatan wilayah asal, rute dan kunjungan periode berikutnya. Contoh serupa dari banyak fasilitas membantu model memperkirakan penggunaan saat jam berubah. Penolakan atau hambatan perjalanan dicatat karena kunjungan rendah juga dapat berarti warga sulit datang. Model memberi perkiraan dengan rentang galat, sedangkan kapasitas, akses kelompok rentan dan kelayakan lahan diperiksa terpisah. Hubungan dari data observasi tidak ditafsirkan sebagai dampak kausal tanpa pengujian tambahan.

**Katalog teori yang dapat diaudit.** Setiap entri memuat keluarga dan tingkat layanan, konsep, rujukan dan halaman, variabel, satuan, wilayah dan tanggal berlaku, batas keras atau preferensi, penanggung jawab, dan versi. Dua aturan berlaku yang bertentangan menghentikan indikator terkait dengan pesan yang menyebut keduanya. Ekstraksi teks atau asisten bahasa boleh mengusulkan isian dari dokumen regulasi, tetapi nilai numerik masuk mesin hanya setelah persetujuan ahli. Rujukan awal: standar pelayanan minimal, standar teknis sektor, RTRW Kabupaten Kendal, dan pedoman kementerian. Semuanya dikumpulkan pada KS-15 dan setiap rujukan memiliki tautan dan tanggal akses.

### 2.1 Katalog 12 keluarga fasilitas publik

| Keluarga dan contoh di Kendal | Satuan permintaan atau kapasitas | Indikator keputusan pertama |
|---|---|---|
| Pendidikan • SD/MI, SMP/MTs, SMA/SMK, PAUD | Peserta didik dan kursi per jenjang dan tahun ajaran | Tambahan siswa yang memperoleh kursi terjangkau |
| Kesehatan • puskesmas, pustu, klinik, rumah sakit | Kunjungan dan slot per periode dan jenis layanan | Warga dengan akses ke tingkat layanan yang sesuai |
| Pasar rakyat • pasar, tempat pelelangan ikan, sentra perdagangan | Pedagang aktif dan lapak laik pakai, pengunjung per hari (terpisah) | Pedagang yang tetap berusaha selama dan setelah revitalisasi |
| Pemerintahan • kantor kecamatan/desa, mal pelayanan publik | Permohonan dan slot per hari | Waktu dan biaya mengurus layanan |
| Pelayanan sosial • pusat layanan lansia, rumah singgah | Pengguna sesuai kriteria dan tempat layanan | Permintaan tertampung dan akses pendamping |
| Budaya • balai budaya, gedung pertunjukan | Peserta dan kursi atau sesi menurut jam | Akses komunitas dan waktu penggunaan |
| Olahraga • GOR, lapangan | Permintaan dan slot per jam | Warga yang dapat berolahraga pada waktu tersedia |
| Keselamatan • pos pemadam, pos penyelamatan, pos BPBD | Kejadian dan unit yang siap bersamaan | Persentil waktu respons dan cakupan saat unit sibuk |
| Kebencanaan • tempat evakuasi banjir, rob, longsor | Pengungsi per skenario dan tempat aman | Warga yang mencapai ruang aman melalui rute operasional |
| Transportasi • terminal, halte, stasiun, simpul antarmoda | Penumpang dan kapasitas per jam | Pekerjaan atau layanan yang dapat dicapai dengan angkutan |
| Utilitas publik • air minum, sanitasi, persampahan | Kebutuhan dan kapasitas jaringan per hari menurut subjenis | Sambungan terlayani atau volume tertangani |
| RTH dan ruang publik • taman, alun-alun, ruang terbuka pesisir | Penduduk sasaran, luas efektif, pintu masuk, jam buka | Warga yang mencapai ruang terbuka layak |

Setiap subjenis memiliki profil perhitungan: penanganan bangunan multifungsi, populasi siang/malam, kelompok pengguna dan syarat minimum data. Satu sekolah yang juga tempat evakuasi memiliki satu identitas bangunan dan dua fungsi dengan jadwal dan kapasitas sendiri. Katalog bertambah melalui versi baru.

**Tingkat dukungan per indikator, wilayah dan tahun** (ditampilkan di dashboard, dihitung dari data nyata, bukan janji): `belum tersedia` → `inventaris tersedia` → `perhitungan berbasis aturan` → `prediksi lolos uji`. Kenaikan tingkat hanya terjadi bila bukti pada tabel bagian 3.6 terpenuhi.

**Pemilihan empat keluarga validasi mendalam.** DIY memilih pendidikan, kesehatan, pasar rakyat dan RTH. Untuk Kendal pilihan ditetapkan pada gerbang G1 oleh aturan: keluarga harus memiliki inventaris dengan koordinat, kapasitas atau proksi kapasitas yang jelas, dan label penggunaan yang memenuhi gerbang ML untuk data panel fasilitas (usulan: sedikitnya 24 bulan atau 3 tahun ajaran pada sedikitnya 30 fasilitas dan enam lipatan validasi bergulir). KS-00 menetapkan gerbang panel itu sebelum holdout dibuka, sejajar dengan gerbang ML v1 di `docs/contract-v1.md`. Bila RTH tidak memenuhi (hitungan pengunjung jarang tersedia), gantikan dengan keluarga yang memenuhi, misalnya utilitas air atau kebencanaan, dan catat alasannya. Jika kurang dari tiga keluarga memenuhi, ML dibatasi pada keluarga yang lolos, dan sisanya memakai jalur aturan.

## 3. Data, pelatihan dan pengoperasian model

### 3.1 Protokol pengumpulan data dari internet

Pengumpulan data adalah pekerjaan inti, bukan pendahuluan. Aturannya sama untuk semua kolektor.

1. **Sumber publik dan resmi lebih dahulu.** BPS, portal pemerintah dan registri nasional lebih dahulu. OpenStreetMap dan data terbuka lain untuk jaringan dan titik. Situs komersial dan peta tertutup (misalnya layanan peta berbayar) tidak di-scrape.
2. **Patuhi aturan situs.** Baca `robots.txt` dan syarat penggunaan sebelum mengambil. Batasi laju permintaan, beri jeda, identifikasi klien dengan nama proyek dan kontak pemilik (jujur, bukan menyamar sebagai peramban). Jangan menghindari CAPTCHA, login, atau pembatasan akses. Patuhi juga `Disallow` dan `Crawl-Delay`: portal Satu Data Kendal (`data.kendalkab.go.id`) melarang `/api/` untuk robot dan meminta jeda 10 detik antarpermintaan per pemeriksaan 11 Desember 2026, jadi kolektor mengambil berkas dari halaman dataset dan bukan dari `/api/`. Bila sumber melarang pengambilan otomatis, catat sebagai kesenjangan dan minta unduhan manual dari pemilik. **Sumber yang mensyaratkan akun** (misalnya DEMNAS, kunci WebAPI BPS, Geoportal terbatas, Satu Sehat) diberi status `perlu_akun`: agen tidak mendaftar, tidak login dan tidak memakai kredensial. Pemilik akun mengunduh berkasnya secara manual dan manifes mencatat bahwa unduhan itu manual.
3. **Tanpa data pribadi.** Hanya agregat dan data fasilitas. Nama individu, NIK, alamat rumah tangga dan data siswa atau pasien perorangan tidak dikumpulkan. Jika berkas sumber memuatnya, buang kolom itu sebelum disimpan dan catat di manifes. Pemindai berbasis nilai (16 digit mirip NIK, nomor telepon, email) berjalan pada respons sebelum disimpan ke direktori mentah, karena sel bebas pada XLSX dapat memuat nama atau kontak petugas. Baris yang cocok dibuang atau berkas ditandai `perlu_telaah_pii` dan tidak diproses. Perlindungan yang sama berlaku untuk masukan pengguna (lihat design.md bagian 9). Sistem ini memproses data yang dapat tunduk pada UU 27 Tahun 2022 tentang Pelindungan Data Pribadi dan peraturan pelaksananya (dilaporkan berlaku mulai Januari 2027, teks resmi perlu diverifikasi pemilik): apakah pemda bertindak sebagai pengendali data dan apakah penilaian dampak diperlukan adalah keputusan pemilik dan penasihat hukum, bukan keputusan agen.
4. **Provenance wajib.** Tiap berkas memiliki URL, tanggal akses, tanggal rilis, penerbit, penulis, judul, versi, lisensi atau syarat penggunaan (BPS mewajibkan atribusi judul, tanggal akses, penulis dan tautan), SHA-256, kelas bukti (observasi, olahan, kutipan belum terverifikasi, asumsi, sintetis) dan hasil pemeriksaan mutu. Kontradiksi antarsumber disimpan beserta alasan nilai terpilih.
5. **Lisensi menentukan penggunaan.** Data OpenStreetMap berlisensi ODbL: atribusi wajib, dan basis data turunan mengikuti syarat berbagi. Lisensi lain dicatat per sumber. Sumber tanpa lisensi jelas hanya dipakai sebagai referensi, tidak masuk snapshot yang diekspor. Dataset OPD di portal daerah yang tidak menyatakan lisensi berstatus `referensi_saja` sampai ada surat izin penggunaan dari Diskominfo atau OPD pemilik.
6. **Tidak ada angka karangan.** Nilai yang tidak ditemukan tetap kosong dengan kode alasan. Data sintetis hanya sebagai fixture berlabel dan tidak masuk jalur keputusan. Hasil geokode atau imputasi diberi status `diestimasi` dan tingkat keyakinan.
7. **Keamanan unduhan.** Unduhan diperlakukan sebagai data tak tepercaya: simpan di direktori sendiri, proses dengan `python -I` dari skrip lokal yang tepercaya, jangan menjalankan kode atau makro dari berkas unduhan, dan jangan mengeksekusi berkas biner.
8. **Hasil kolektor bersifat idempoten.** Menjalankan ulang dengan masukan sama menghasilkan manifes yang sama atau diff yang dapat dibaca. Revisi sumber menghasilkan snapshot baru, bukan penimpaan.

### 3.2 Sumber kandidat untuk Kendal

Daftar ini adalah titik awal, bukan jaminan. Kolektor wajib memverifikasi bahwa alamat masih aktif, lisensi, cakupan wilayah, dan tahun terbaru sebelum memakainya. Data BPS makro Kendal 2021–2025 sudah tersimpan di `hasil-bps/kendal/` dan dipakai ulang.

| Kelompok | Kandidat sumber (diverifikasi saat KS-11 s.d. KS-15) | Atribut minimum | Perlakuan bila kurang |
|---|---|---|---|
| Wilayah dan penduduk | BPS Kabupaten Kendal (publikasi Kendal dan Kecamatan Dalam Angka, SP2020, proyeksi; Podes tingkat desa kemungkinan memerlukan permohonan resmi), batas administrasi BIG (layer kabupaten diketahui ada, layer desa belum terkonfirmasi), grid penduduk terbuka WorldPop (versi 2020, estimasi, CC BY 4.0). Hub WorldPop mencantumkan struktur umur dan jenis kelamin 100 m untuk 2020. Ketersediaan berkas Indonesia diverifikasi saat ingest dan hasilnya diberi label estimasi. Turunan yang memakai OSM atau Microsoft mewarisi ODbL. Kode: Kemendagri 33.24, kecamatan 33.24.01–33.24.20, 286 desa/kelurahan (266 desa, 20 kelurahan); tabel padanan kode desa BPS-Kemendagri diverifikasi saat ingest | Kode wilayah, tahun batas, jumlah dan kelompok penduduk, definisi | Distribusi ke grid atau zona ditandai estimasi. Batas versi berbeda dicatat. |
| Pendidikan | Data referensi satuan pendidikan Kemendikdasmen dan data madrasah Kemenag, publikasi BPS | Titik, jenjang, status, rombel/siswa agregat | Sekolah tanpa kapasitas tetap masuk inventaris. Siswa per sekolah hanya agregat. |
| Kesehatan | Registri fasilitas kesehatan Kemenkes, daftar faskes BPJS, profil kesehatan kabupaten, publikasi BPS. Satu Sehat bukan data terbuka (memerlukan kredensial faskes) | Titik, jenis, jam, kunjungan agregat bila terbit | Kunjungan per fasilitas jarang terbuka. Catat sebagai kesenjangan dan jangan menebak. |
| Pasar rakyat dan ekonomi pesisir | Data pasar Kemendag dan Dinas Perdagangan, Podes, publikasi BPS Perikanan, daftar TPI | Titik, jumlah pedagang/lapak, hari pasar | Pengunjung harian umumnya tidak tersedia. Pakai proksi dan beri label. |
| Fasilitas umum lain | OpenStreetMap untuk kantor, ibadah, olahraga, taman, terminal, pemadam, shelter. Jalur bawaan: POI dan graf jalan Kendal dari JSON REV-C lokal, ditambah Overpass kueri kecil berbatas kotak untuk penyangga lintas batas. Ekstrak Geofabrik Java (sekitar 0,9 GB, tidak ada ekstrak per provinsi) diunduh oleh satu agen (KS-13) hanya bila pemilik menyetujui pembaca PBF di lock. Overpass hanya untuk kueri kecil berbatas kotak, satu permintaan aktif per domain | Titik atau poligon, tag, tanggal sunting | Kelengkapan OSM bervariasi. Tampilkan sebagai inventaris tak lengkap, bukan sensus. |
| Jaringan jalan dan transit | OpenStreetMap, data jaringan jalan nasional/provinsi/kabupaten, jadwal angkutan umum bila terbit | Geometri, kelas jalan, arah, hambatan | Ruas terputus dilaporkan sebagai batas analisis. Kecepatan per kelas diasumsikan dan dikalibrasi. |
| Tata ruang, lahan, bahaya | RTRW Kabupaten Kendal, peta zonasi dari portal tata ruang nasional/provinsi, InaRISK BNPB, DEMNAS BIG, data rob dan kenaikan muka laut, peta tutupan lahan | Zonasi, kelerengan, paparan, versi dan tanggal | Zonasi tidak menggantikan verifikasi hak atas tanah. Citra kosong tetap perlu cek penguasaan. |
| Bangunan | Jejak bangunan terbuka (OSM, Microsoft Building Footprints, Google Open Buildings). Overture mengklasifikasikan tema Buildings, Base, Transportation dan Divisions sebagai ODbL, sedangkan Places dan Addresses berlisensi per sumber, jadi lisensi dicatat per kumpulan data | Poligon, sumber, tanggal, lisensi | Tinggi tidak tersedia: massa diberi “tinggi asumsi”. |
| Proyek, pengadaan, fiskal | APBD dan realisasi (DJPK Kemenkeu, portal keuangan daerah), paket pengadaan (SIRUP di sirup.inaproc.id, LPSE Kabupaten Kendal), laporan proyek pelabuhan yang sudah ada | Lokasi, lingkup, anggaran, tahun harga, fase, realisasi, penyedia | Nilai tanpa unit atau tahun harga ditolak. Proyek tanpa realisasi tidak dipakai untuk uji historis. |
| Ekonomi regional | BPS IRIO 2016 (34 provinsi) dan tabel input-output terkait (BPS juga menerbitkan Tabel Input-Output Indonesia 2020 pada Januari 2025, cakupan dan kesesuaian diverifikasi saat ingest), PDRB, upah minimum, survei tenaga kerja dan pengeluaran | Sektor, harga dasar, koefisien, tahun | Pemetaan sektor atau dasar harga tidak cocok: hasil makro ditunda. IRIO 2016 tersedia untuk nasional dan provinsi, tidak untuk Kabupaten Kendal, sehingga hasil tingkat Kendal diturunkan dengan asumsi dan berstatus `diestimasi`. |
| Portal data daerah dan nasional | Satu Data Kabupaten Kendal (`data.kendalkab.go.id`, sekitar 1.482 dataset dari 50 OPD, sebagian besar XLSX), data.go.id, DIBI BNPB, DJPK Kemenkeu | Judul, OPD, tahun, format, lisensi bila ada | Koordinat dan kapasitas fasilitas tidak dijamin ada. Lisensi umumnya tidak dinyatakan: pakai `referensi_saja` sampai ada izin. |

### 3.3 Dari arsip ke model yang dapat diuji

1. **Tetapkan sasaran prediksi.** Untuk kunjungan: satu baris = satu fasilitas, satu jenis layanan, satu bulan; label = kunjungan bulan berikutnya. Untuk analisis wilayah: zona asal, kelompok teragregasi, layanan, periode. Kekurangan normatif dihitung dari standar dan akses, sehingga keputusan anggaran masa lalu bukan label tunggal kebutuhan.
2. **Bekukan data sebagaimana diketahui saat keputusan.** Simpan tanggal observasi, tanggal data pertama tersedia, sumber, lisensi, satuan, geometri, versi wilayah dan sidik berkas. Hilangkan duplikasi identitas. Fasilitas atau jalan yang baru dibuka tidak boleh bocor ke data latih tahun sebelumnya.
3. **Bangun fitur yang dituntun teori.** Waktu tempuh jaringan per moda dan jam, kapasitas tersisa, persaingan zona tetangga, demografi sasaran, biaya perjalanan, jam layanan, tren penggunaan dan status data hilang. Pisahkan pengguna unik dari jumlah kunjungan. Survei nonpengguna, daftar tunggu atau audit lapangan memberi bukti kebutuhan yang tersembunyi oleh akses buruk, dan kebutuhan itu tidak disimpulkan hanya dari kunjungan rendah.
4. **Latih dan bandingkan.** Mulai dari rasio populasi sasaran, penggunaan periode lalu dan regresi sederhana. Latih kandidat seperti regresi teratur atau pohon berpenguat gradien dengan fitur sama. Pilih per target menurut galat, kestabilan antarwilayah dan kemampuan menjelaskan. Model hanya meminjam informasi lintas keluarga bila satuan, label dan bukti uji mendukungnya.
5. **Pisahkan pelatihan, kalibrasi dan ujian akhir.** Tahan blok wilayah dan periode terbaru. Validasi bergulir untuk prediksi ke depan, pengujian lintas kecamatan untuk pemindahan model, penyangga spasial untuk wilayah bertetangga, dan kelompokkan catatan fasilitas yang sama sesuai tujuan uji. Penyetelan, imputasi dan ambang keputusan dilakukan tanpa melihat data ujian akhir. Gerbang ML v1 pada `docs/contract-v1.md` tetap berlaku sebagai batas minimum.
6. **Terbitkan kartu model per layanan:** target, data, versi kode dan fitur, ukuran sampel, wilayah terwakili, pembanding, galat, cakupan interval, batas penggunaan, penelaah. Hasil di luar cakupan menampilkan alasan dan kebutuhan data. Perhitungan berbasis aturan tetap bisa dibuka bila syaratnya terpenuhi.
7. **Pantau setelah rilis.** Bandingkan galat aktual, distribusi fitur, tingkat data hilang, perubahan batas dan standar dengan kartu model. Model baru diuji berdampingan, disetujui penelaah, lalu dipromosikan. Versi lama dan data saat penghitungan tetap tersedia.

### 3.4 Cara angka aksesibilitas dihitung

Untuk layanan dengan kapasitas yang dapat dibagi, sistem memakai dua langkah. Untuk fasilitas j, Rj = Cj / jumlah(Di × wij), yaitu kapasitas efektif dibagi permintaan yang dapat mencapainya. Untuk zona i, Ai = jumlah(Rj × wij) atas fasilitas terjangkau. Di dan Cj harus berunit dan periode sepadan. Bobot wij menurun menurut waktu tempuh per moda dan dikalibrasi untuk layanan setempat. Penyebut nol menghasilkan status di luar daerah tangkapan. Rujukan: Luo dan Wang (bagian 12).

Ai mengukur akses potensial. Untuk menyatakan “tambahan 280 warga terlayani”, jalankan alokasi warga unik dengan batas kapasitas dan kebutuhan tiap zona. Jumlah alokasi ke satu fasilitas tidak melampaui kapasitasnya, dan permintaan satu kelompok tidak dialokasikan dua kali. Catat periode, ambang akses, tingkat layanan dan cara mengonversi slot menjadi warga unik. Bila konversi belum didukung data, tampilkan slot atau kunjungan. Air minum memakai kapasitas dan keterhubungan jaringan, pemadam memakai waktu respons dan ketersediaan unit, evakuasi memakai jaringan pada kondisi bahaya (rob, banjir).

### 3.5 Empat percobaan untuk menguji sumbangan teori

Latih empat pembanding pada pembagian data yang sama: (1) rasio fasilitas terhadap penduduk sasaran, (2) aturan ahli tanpa model terlatih, (3) model tabular dengan data dasar dan riwayat pemanfaatan, (4) model yang ditambah fitur teori (waktu jaringan, persaingan kapasitas, jam tumpang tindih). Bila hubungan satu arah didukung teori dan data, batasi arah pengaruhnya. Batas daya tampung dan syarat keselamatan ditegakkan mesin alokasi, dengan toleransi nol untuk pelanggaran. Untuk tiap keluarga uji, gunakan anggaran penyetelan setara, rekam galat pada blok uji sama, dan uji ulang setelah menghapus kelompok fitur teori satu demi satu. Bandingkan tiga zona prioritas teratas dengan daftar panel independen bila panel tersedia, lalu laporkan jumlah kecocokan dari tiga, selisih akses kelompok rentan dan kasus yang diperdebatkan panel. Tanpa panel, hasil berstatus `belum_teruji_panel`. Jika model berfitur teori kalah dari aturan sederhana, pakai pendekatan yang lebih andal untuk layanan dan cakupan itu. Target riset: MAE turun ≥10% terhadap pembanding terbaik pada ≥3 dari 4 keluarga, target numerik per keluarga ditetapkan sebelum uji. Hasil sebenarnya dilaporkan apa adanya.

Kegagalan yang harus diuji per keluarga (kandidat; empat keluarga mendalam ditetapkan di G1):

| Keluarga | Contoh label dan bukti pembanding | Pengujian terhadap kegagalan yang mungkin |
|---|---|---|
| Pendidikan | Murid terlayani per jenjang dan tahun ajaran (agregat), permohonan atau antrean bila ada | Apakah model tetap mengenali kebutuhan ketika siswa terdaftar rendah karena kursi penuh atau sekolah sulit dicapai |
| Kesehatan | Kunjungan per jenis layanan dan bulan, slot operasi, penolakan | Fasilitas dekat tetapi penuh, lalu fasilitas lintas batas yang lebih mudah dicapai (Kota Semarang, Batang, Temanggung) |
| Pasar rakyat dan TPI | Lapak aktif per periode, daftar pedagang, pencacahan pengunjung dan pedagang terdampak | Penurunan permintaan vs penutupan sementara atau perpindahan ke pasar sekitar |
| Utilitas air atau kebencanaan (bila RTH tidak memenuhi gerbang data) | Sambungan terlayani, kapasitas jaringan, warga yang mencapai tempat aman | Jaringan terputus saat rob atau banjir, kapasitas tempat aman terlampaui |

### 3.6 Matriks cakupan dan gerbang data

KS-00 dan wave data menerbitkan `docs/evidence/matriks-cakupan-kendal.md` dan versi JSON-nya: baris = keluarga × subjenis, kolom = inventaris, koordinat, kapasitas, jadwal, penggunaan, jaringan, bahaya, biaya, tingkat dukungan, kelas bukti, penghambat dan sumber alternatif. Aturan naik tingkat:

| Dari → ke | Syarat |
|---|---|
| belum tersedia → inventaris tersedia | ≥ 90% fasilitas terpindai punya koordinat tervalidasi di batas kabupaten dan ID stabil, duplikasi sudah dikonflasi. Ini mengukur validitas, bukan kelengkapan: fasilitas yang tidak ada di OSM tetap tak terlihat. Kelengkapan divalidasi silang ke daftar resmi (Dapodik/Kemenag, registri fasilitas kesehatan, daftar pasar) bila tersedia. Tanpa validasi silang, inventaris berlabel `inventaris_tak_lengkap` dan kesenjangan yang ditemukannya tidak menaikkan status lembar |
| inventaris → perhitungan berbasis aturan | Kapasitas atau proksi kapasitas terdokumentasi, jaringan terhubung ke ≥ 95% titik, aturan teori `disetujui` oleh manusia untuk keluarga itu. Sebelum itu mesin hanya berjalan di mode demo dan hasilnya `illustrative` |
| aturan → prediksi lolos uji | Gerbang ML (v1 atau gerbang panel dari KS-00) terpenuhi, kartu model terbit, galat di bawah pembanding terbaik pada blok uji |

### 3.7 Data yang harus diminta ke OPD

Hasil tinjauan sumber 11 Desember 2026 menunjukkan data berikut hampir pasti tidak tersedia terbuka. Daftar ini menjadi lampiran permintaan resmi yang disusun pemilik, bukan pekerjaan agen.

| Pemilik | Data yang diminta |
|---|---|
| Bappeda dan DPUPR | Berkas spasial RTRW dan RDTR, batas desa, jaringan jalan kabupaten dengan kelas dan kondisi |
| Dinas Kesehatan | Daftar puskesmas, pustu, rumah sakit dengan koordinat, jam layanan, kunjungan bulanan agregat per fasilitas |
| Disdikbud dan Kemenag Kendal | Sekolah dan madrasah dengan koordinat, siswa dan rombel agregat, kapasitas ruang |
| Dinas Perdagangan | Pasar rakyat dengan lokasi, jumlah los/lapak/pedagang, hari pasar |
| BPBD dan DPUPR | Sebaran rob, banjir, longsor per desa, riwayat kejadian, shelter, jalur evakuasi, pos pemadam |
| BPKAD, Bappeda, UKPBJ | Realisasi APBD per kegiatan dan lokasi, paket pengadaan dengan nilai, lokasi dan realisasi, daftar proyek pelabuhan dan pesisir dengan tahun harga |
| Diskominfo | Izin penggunaan dan lisensi dataset portal Satu Data Kendal |
| BPS Kendal | Podes 2024 tingkat desa melalui permohonan resmi dan perjanjian penggunaan data |

## 4. Sistem 1 • diagnosis wilayah dan pilihan pembangunan

**Masukan.** Pengguna memilih wilayah (kabupaten, kecamatan, desa), tahun acuan, moda, kelompok pengguna dan layanan, atau semua keluarga. Sistem memuat versi batas, fasilitas, penduduk, profil teori dan jaringan, lalu menampilkan kelengkapan masing-masing. Di area perbatasan, daerah tangkapan diperluas sejauh profil layanan memerlukannya, dan kekosongan data di luar batas ditampilkan.

1. **Baca karakter wilayah.** Profil kepadatan, guna lahan, pusat kegiatan, permukiman tersebar, penghalang fisik (sungai, rel, tol), pesisir dan perdesaan, waktu tempuh dan pasokan layanan. Dua desa dalam satu kecamatan dapat berbeda walau jarak lurus ke fasilitas sama.
2. **Temukan masalah dan penyebab.** Hitung kebutuhan sasaran, kapasitas, akses efektif, kesenjangan antarkelompok. Bedakan fasilitas jauh, akses terhalang, jadwal tidak cocok, dan fasilitas dekat tetapi penuh. Tampilkan satuan asli, mutu data dan pembanding. Dua sektor dibandingkan lewat proporsi kesenjangan terhadap target masing-masing. Perubahan bobot prioritas menjadi versi kebijakan sendiri.
3. **Susun pilihan.** Penggunaan aset tersedia, perpanjangan jam, tambahan kapasitas, perbaikan rute, layanan bergerak, bangunan baru, ditambah kondisi meneruskan. Saring calon tapak menurut daya tampung, rencana ruang, keselamatan (termasuk rob dan banjir), biaya dan status penguasaan. Simpan alasan tiap penyaringan.
4. **Hitung ulang dampak terhadap kondisi dasar.** Warga tambahan terlayani, perubahan waktu per kelompok, kebutuhan investasi dan operasi, rumah tangga dan usaha terdampak, dampak lingkungan terukur. Pilihan unggul pada aspek berbeda disajikan berdampingan. Nilai yang belum diketahui berstatus `missing_input` dan tidak ikut pembandingan otomatis.
5. **Terapkan preferensi tanpa relokasi.** Bentuk dua kelompok kandidat, dengan dan tanpa relokasi. Perencana dan wakil warga menyepakati indikator utama, toleransi per indikator dan batas dampak kelompok rentan sebelum pemeringkatan. Bila dua pilihan layak, rentang selisih manfaat dalam toleransi, dan batas kelompok terpenuhi, dahulukan yang tanpa relokasi. Bila rentang melintasi batas atau dampak kelompok belum diketahui, tampilkan keduanya untuk ditelaah. Bila manfaat berbeda jauh, tampilkan selisih beserta beban sosial. Kelompok kandidat kosong tetap menampilkan alasan dan data yang sudah diperiksa.
6. **Bawa keputusan ke simulasi.** Simpan dua alternatif sekaligus, tambahkan alasan atau keberatan, teruskan keduanya ke Sistem 2. Versi fakta dan preferensi terkunci dalam rekaman keputusan. Penelaah melihat perubahan sejak versi sebelumnya.

**Daftar prioritas wilayah (keluaran Sistem 1).** Untuk setiap layanan dan tahun, Sistem 1 mengeluarkan daftar wilayah yang patut didahulukan beserta populasi sasaran, kesenjangan awal, konsekuensi bila ditunda, penyebab, kelompok rentan, mutu data, dan opsi operasional atau penggunaan kembali aset. Kesenjangan dua sektor dibandingkan terhadap target masing-masing, dan pengaruh perubahan bobot ditampilkan.

### 4.1 Jika proyek berpotensi memindahkan warga

Petugas mencatat jumlah rumah tangga, penyewa, pemilik, usaha, layanan setempat dan jaringan penghidupan yang terdampak pada tingkat agregat. Mesin menginventarisasi bidang atau unit hunian calon penerima, lalu menguji hak penggunaan, penggunaan nyata, ketersediaan pada waktu pindah, kapasitas per tipe rumah tangga, keterjangkauan, paparan bahaya (rob, banjir, longsor), air dan sanitasi, akses disabilitas, perjalanan ke kerja/sekolah/layanan, dan pilihan warga. Tiap uji memiliki tanggal, penelaah, bukti dan status lolos, gagal atau perlu verifikasi.

Calon yang lolos diurutkan berdasarkan jarak jaringan atau waktu tempuh dengan moda yang disepakati, disertai biaya dan perubahan akses. Bila kapasitas satu tapak kurang, tampilkan sisa kebutuhan dan kombinasi tanpa menghitung satu unit dua kali. Perhatikan keinginan warga untuk tetap berdekatan. Bila belum ada calon yang lolos, tampilkan “Belum ada hunian layak terverifikasi” dan pemeriksaan berikutnya. Usulan hanya dibawa ke pembahasan dengan warga. Alamat, identitas dan preferensi individu dibatasi untuk petugas berwenang. Data hunian Kendal hampir pasti tidak tersedia di internet, sehingga pada tahap awal mesin ini berjalan dengan fixture sintetis dan menampilkan status “belum diverifikasi”.

### 4.2 Contoh keputusan sintetis sebagai kasus uji

| Indikator | A • tanpa relokasi | B • berpotensi relokasi |
|---|---|---|
| Tambahan warga dengan akses | 280 orang | 286 orang |
| Waktu dihemat per perjalanan sekali jalan | 12 menit | 13 menit |
| Rumah tangga berpotensi terdampak relokasi | 0 | 18 |
| Investasi pembangunan | Rp12,0 miliar | Rp12,4 miliar |
| Calon hunian untuk ditelaah | Tidak diperlukan | H1 pada 1,2 km dengan 20 unit potensial. H2 pada 2,1 km dengan 24 unit potensial. |

Dengan toleransi 10 warga dan 2 menit, tambahan manfaat B terhadap A sebesar 6 warga dan 1 menit berada dalam toleransi. Dengan angka dianggap pasti dan syarat kelompok terpenuhi, A didahulukan dan B tetap tampil. Bila H1 lebih dekat tetapi gagal uji bahaya sedangkan H2 lolos seluruh uji dan tersedia, H2 menjadi calon terdekat yang layak untuk dibahas. Pada data contoh H1 gagal uji bahaya dan H2 masih perlu verifikasi. Seluruh angka fiktif dan tidak boleh dikaitkan dengan puskesmas nyata di Kendal.

## 5. Sistem 2 • simulasi proyek dan penelusuran dampak

**Dua pintu masuk.** Pengguna melanjutkan alternatif dari diagnosis atau membuka proyek baru lewat wizard usulan yang sudah ada. Formulir mencakup pembangunan atau revitalisasi, fasilitas utama dan pendukung, geometri tapak, layanan yang berubah, kapasitas, jadwal konstruksi dan operasi, sumber anggaran, belanja menurut sektor, biaya operasi dan kelompok terdampak. Revitalisasi meminta lama penutupan, kapasitas sementara, perpindahan pengguna dan waktu pemulihan.

| Tahap | Perilaku perangkat lunak | Keputusan pengguna |
|---|---|---|
| Impor dan konfirmasi | Baca formulir, berkas geometri atau proposal (PDF/DOCX). Tampilkan kutipan dan halaman asal angka hasil ekstraksi, unit dan bagian meragukan. | Konfirmasi nilai kunci atau simpan draf dengan daftar kekurangan. |
| Susun kondisi dasar | Tetapkan tahun, jaringan, kapasitas awal, proyeksi penduduk dan proyek yang sudah diputuskan. Bekukan satu versi untuk semua pembanding. | Pilih kondisi tanpa proyek baru dan horizon yang sama untuk A dan B. |
| Bentuk alternatif dan 3D | Tampilkan lingkungan eksisting dari data berizin, lalu massa parametrik dari tapak, tinggi, lantai dan luas. Legenda memisahkan objek eksisting, objek rencana dan tinggi asumsi. | Ubah ukuran, kapasitas atau jadwal. Tinjau persinggungan tapak dan kirim versi baru ke penghitungan. |
| Simulasikan fase | Hitung perubahan kapasitas, rute dan alokasi layanan per tahun. Terapkan gangguan konstruksi, penutupan sementara, perpindahan permintaan dan operasi sesudah selesai. | Bandingkan fase dan penerima manfaat, termasuk wilayah tetangga dan usaha yang kehilangan pelanggan. |
| Telusuri dampak | Jalankan modul sosial, ekonomi mikro, ekonomi regional dan lingkungan yang memiliki data minimum. Tiap indikator menyimpan satuan, asumsi dan asal perhitungan. | Ubah parameter rendah/tengah/tinggi. Lihat indikator paling sensitif dan alasan indikator tertahan. |
| Tinjau dan ekspor | Selisih terhadap kondisi dasar, rentang, cakupan kelompok, model, versi data, dampak negatif. | Simpan skenario, gabungkan ke portofolio, atau ajukan lembar pertimbangan ke penelaah. |

**Hubungan 3D dengan perhitungan.** Jejak bangunan, elevasi dan tinggi terukur membentuk kondisi eksisting. Bila hanya ada jejak, sistem menampilkan massa sederhana berlabel tinggi asumsi. Geometri usulan dipakai untuk menguji luas, akses pintu dan tumpang tindih. Kapasitas layanan dihitung dari parameter sektor yang dikonfirmasi. Gambar konseptual boleh melengkapi laporan dengan label ilustrasi. Perhitungan yang tidak bergantung pada tinggi tetap dapat dijalankan tanpa data tinggi.

### 5.1 Perhitungan efek berantai (trickle-down)

Layar Dampak proyek mengikuti uang sampai penerimanya lewat dua jalur. Saat dibangun, kontraktor memesan bahan, pemasok membayar pekerja, keluarga pekerja membelanjakan sebagian upahnya. Saat digunakan, perubahan akses mengubah pengeluaran warga dan penerimaan usaha setempat. Untuk tiap jalur, pemda melihat nilai dengan proyek, dasar tanpa proyek, fase, batas wilayah, penerima dan asumsi paling berpengaruh.

1. **Perubahan layanan.** Selisih kondisi dengan dan tanpa proyek untuk tahun dan zona sama. Contoh pasar: pedagang lama yang mendapat lapak, yang tersisih saat penutupan, biaya tempat sementara, waktu kembalinya pelanggan. Manfaat satu kelompok dapat bersamaan dengan kerugian kelompok lain.
2. **Dampak langsung pada warga.** Perjalanan atau kunjungan memenuhi syarat × penghematan biaya per kejadian. Contoh sintetis: 3.000 kunjungan/tahun × Rp6.000 per kunjungan pulang-pergi = Rp18 juta/tahun. Volume ±20% memberi Rp14,4–21,6 juta (rentang akibat asumsi). Waktu 12 menit adalah sekali jalan dan dilaporkan sebagai waktu. Pisahkan warga unik dari frekuensi kunjungan. Pada alternatif yang berasal dari diagnosis, kunjungan dan tarif hemat diturunkan dari warga tambahan terlayani, waktu hemat, frekuensi kunjungan per kapita dan biaya per menit. Angka yang diisi manual berlabel `asumsi_analis` dan tidak dipakai untuk membandingkan tapak.
3. **Dampak kegiatan proyek.** Pisahkan belanja konstruksi satu kali dari belanja operasi tahunan. Petakan belanja menurut sektor dan pemasok lokal/luar daerah, deflasikan ke tahun harga tabel, bentuk vektor tambahan permintaan akhir. Pembelian tanah dan transfer dicatat menurut jenis transaksi. Laporkan basis investasi, bagian terpetakan dan kebocoran.
4. **Dampak pemasok dan regional.** Bila koefisien layak: A adalah matriks input per unit output dan f tambahan permintaan akhir domestik. Selesaikan (I − A)x = f. Output langsung = f, tambahan rantai pemasok = x − f, nilai tambah = koefisien nilai tambah × output. Arus lintas provinsi memakai struktur antarwilayah yang sesuai dan kebocoran dialokasikan satu kali. Pembagian ke desa memerlukan dasar alokasi teruji sendiri dan sebelum itu berlabel proksi.
5. **Dampak lanjutan rumah tangga.** Upah yang diterima kelompok pekerja yang ditelusuri dan bagian yang kembali menjadi belanja di Kendal. Selama parameter masih asumsi, terbitkan sebagai skenario ilustratif. Estimasi terkalibrasi memerlukan data upah, pola belanja dan metode yang memasukkan sektor rumah tangga. Periksa tumpang tindih upah, nilai tambah, output pemasok dan penghematan warga. Pekerjaan: tahun-orang konstruksi dan ekuivalen pekerja per tahun operasi bila koefisien memadai.
6. **Dampak lingkungan dan distribusi.** Luas resapan atau ruang hijau dari geometri, akses per kelompok, rumah tangga penanggung biaya, potensi perpindahan usaha. Emisi, banjir, rob atau panas memerlukan faktor atau model lokal dan skenario relevan. Tampilkan hasil positif dan negatif, bruto dan pengurang, tahun, ketidakpastian dan indikator yang belum bisa dihitung.

Angka PDRB, kenaikan pendapatan warga dan lapangan kerja tidak muncul hanya karena pengguna mengisi total investasi. Estimasi simulasi tetap bersyarat pada asumsi. Penilaian kausal proyek historis memerlukan wilayah pembanding, tren sebelum proyek, perubahan kebijakan lain dan efek lintas batas, lalu keterbatasan identifikasi dilaporkan. Tabel IRIO yang dipakai: BPS IRIO 2016 seperti dirujuk `requirement.md` induk. Regionalisasi untuk Kendal hanya dipakai bila parameternya dapat diperiksa, sesuai ketentuan mesin regional yang ada.

**Portofolio.** Untuk proyek P dan Q pada tahun dan versi asumsi kompatibel, hitung kondisi dasar, P, Q dan P+Q. Laporkan dampak gabungan, tambahan Q setelah P, dan interaksi = gabungan − jumlah mandiri. Hitung ulang alokasi dan permintaan pemasok bila intervensi berbagi warga, tapak, jaringan atau anggaran. Alternatif A dan B untuk proyek yang sama saling eksklusif. Versi data berbeda memerlukan hitung ulang dengan dasar bersama sebelum penjumlahan. Fitur portofolio berversi yang sudah ada dipertahankan dan diperluas untuk fasilitas bersama lintas keluarga.

### 5.2 Keluaran rapat • siapa menerima berapa

**Jalur pengadaan, fase konstruksi (sintetis).** Contoh tapak A memakai belanja pengadaan Rp12 miliar. Dalam ilustrasi seluruh nilai menjadi dasar kontrak dan tiap kontrak utama diklasifikasikan ke Kendal atau luar Kendal. Untuk proyek riil, pisahkan komponen pengadaan memenuhi syarat dari pembelian tanah, transfer, nilai belum terpetakan dan pos lain. Wilayah pemasok ditentukan oleh lokasi kegiatan ekonomi. Domisili pekerja direkam agregat.

| Aliran dan penerima | Rumus contoh A | Hasil dan bukti pemeriksa |
|---|---|---|
| Pemda ke penyedia utama di Kendal • langsung | Rp12 miliar × 60% | Rp7,2 miliar kontrak. Periksa paket dan lokasi kegiatan penyedia. Sisa Rp4,8 miliar ke penyedia luar Kendal dalam contoh. |
| Penyedia utama ke pemasok di Kendal • tidak langsung | Rp7,2 miliar × 40% | Rp2,88 miliar pesanan. Periksa faktur dan asal barang/jasa. |
| Pemasok ke rumah tangga pekerja di Kendal | Rp2,88 miliar × 25% | Rp720 juta upah pada lapis pemasok yang ditelusuri. Periksa pembayaran upah dan domisili agregat. |
| Keluarga pekerja ke usaha di Kendal • belanja terimbas | Rp720 juta × 60% | Rp432 juta potensi belanja lokal selama konstruksi. Periksa survei belanja dan bukti transaksi. |

Satu rupiah dapat muncul kembali sebagai upah lalu penjualan usaha. Karena itu setiap perpindahan dilaporkan sendiri dan tidak dijumlahkan antartahap. Sisa pada tahap pemasok atau pekerja dapat berupa biaya lain, tabungan, pajak atau pembelian dari luar wilayah. Penyedia luar Kendal juga bisa membeli dari pemasok Kendal, dan jalur balik itu memerlukan bukti sendiri.

**Jalur penggunaan layanan, fase operasi.** Penghematan Rp6.000 per kunjungan pulang-pergi × 3.000 kunjungan/tahun = Rp18 juta/tahun. Bila 50% dibelanjakan di Kendal, potensi belanja usaha lokal Rp9 juta/tahun, dan porsi ini bisa nol. Survei sebelum/sesudah diperlukan untuk mengetahui apakah uang ditabung, dibelanjakan di luar Kendal atau pada usaha lokal. Periksa pula usaha transportasi yang kehilangan pendapatan. Omzet tambahan bersih dihitung hanya bila pergeseran dan kondisi tanpa proyek dapat diestimasi. Biaya operasi fasilitas memakai masukan per tahun yang berdiri sendiri. Revitalisasi memasukkan nilai pengadaan renovasi yang sesuai.

**Sensitivitas untuk pemda.** Pengadaan lokal 40%, 60%, 80% pada A (parameter lain tetap) menghasilkan belanja keluarga pekerja yang kembali ke usaha Kendal berturut-turut Rp288 juta, Rp432 juta, Rp576 juta selama konstruksi. Pada B (Rp12,4 miliar, porsi dasar sama) hasil Rp446,4 juta, selisih terhadap A Rp14,4 juta yang berasal dari belanja pembangunan lebih besar. Selisih Rp144 juta antara dua skenario berdekatan dapat menjadi alasan memeriksa asal pemasok dan kapasitas pasokan setempat. Dua jalur (pengadaan dan penggunaan layanan) berdiri sendiri: mengubah porsi pemasok tidak mengubah jalur penggunaan layanan, dan sebaliknya. Bandingkan dengan tambahan biaya Rp400 juta, akses layanan dan potensi relokasi 18 rumah tangga sebelum menyimpulkan pilihan tapak.

**Dari contoh menjadi bukti.** Dasar tanpa proyek pada demonstrasi adalah nol untuk arus tambahan. Evaluasi riil memasukkan belanja, aktivitas pemasok dan pengeluaran warga yang tetap terjadi tanpa proyek, menampilkan selisih dan sumber masing-masing. Pengadaan yang menggantikan kegiatan lain atau pekerja yang berpindah dari proyek lain memperkecil dampak bersih. Bila asal pemasok, lokasi belanja atau kelompok pendapatan belum tersedia, batasi penjelasan pada aliran terukur dan tampilkan kekosongan bukti.

### 5.3 Studi kasus dan tiga konsep riset

Pelabuhan Kendal (PH1–PH3, alternatif −12 dan −14 LWS) tetap menjadi studi kasus tersendiri dan kasus kompatibilitas, dengan ketentuan fase dan kedalaman yang sudah ada. Tiga konsep riset di folder riset dipetakan ke fitur:

| Konsep | Pertanyaan riset | Fitur produk | Status di PRD |
|---|---|---|---|
| 1 • Rekonstruksi wilayah dan 3D dari proposal | Seberapa akurat AI membaca proposal dan gambar teknik berbahasa Indonesia, lalu menempatkan alternatif yang dimensinya dapat diperiksa di tapak? | Impor proposal dengan kutipan dan halaman, validasi satuan, massa parametrik, daftar unsur perlu konfirmasi | P1. Ekstraksi menggunakan LLM hanya pada tahap impor dengan konfirmasi manusia. Mesin hitung tidak memanggil LLM. |
| 2 • Dampak ekonomi dan pesisir dari desain ke rumah tangga | Seberapa jauh informasi desain, kapasitas, permintaan dan pemasok lokal memperbaiki estimasi dibanding model yang hanya tahu sektor dan nilai belanja? | Jalur dampak 5.1–5.2, kelompok pesisir (nelayan, petambak, pedagang) terpisah, tapak tambak dan akses nelayan yang beririsan | P0 untuk jalur aliran. Klaim pendapatan kelompok hanya bila ada dasar yang menghubungkan perubahan fisik dengan penghasilan. |
| 3 • Portofolio lintas sektor dengan fasilitas bersama | Kapan prioritas berubah setelah memperhitungkan fasilitas bersama, anggaran, ketidakpastian permintaan dan pemerataan? | Portofolio, paket proyek, pembanding peringkat satuan, pemeriksaan kombinasi penuh untuk paket kecil | P0 sebagai perluasan fitur yang ada |

**Uji per konsep.** Konsep 1: akurasi nilai, satuan dan rujukan halaman pada proposal yang disisihkan dari pengembangan, galat posisi dalam meter, selisih luas tapak, validasi datum kedalaman, dan frekuensi nilai terisi tanpa dasar (target nol). Konsep 2: kelompok pesisir (nelayan, petambak, pedagang, pekerja, pemasok, pengguna jalan) dipisahkan. Arus pindahan dari pelabuhan lain, kehilangan usaha dan lahan yang beralih fungsi masuk pembanding. Tiga tingkat informasi dibandingkan pada data yang dibekukan sebelum proyek: data wilayah saja, proposal terstruktur saja, proposal dengan geometri dan operasi. Hasil negatif dilaporkan. Konsep 3: pemeringkatan proyek satu per satu dibandingkan dengan seluruh kombinasi untuk paket kecil, dan diuji kapan urutan prioritas berubah bila permintaan meleset (fixture F-PORT).

**Uji Pelabuhan Kendal.** Baseline memuat kegiatan pelabuhan eksisting, termasuk data penyeberangan Kendal–Kumai yang dipisahkan dari angkutan barang niaga. Kapasitas terpasang, permintaan kargo dan volume yang benar-benar dilayani adalah tiga variabel berbeda. Kargo pindahan dibedakan dari kargo baru. Kalibrasi operasi diuji pada periode atau terminal lain yang dipisahkan dari data kalibrasi. Pengujian ini tidak mengubah hasil pelabuhan yang ada tanpa selisih terdokumentasi.

Penautan ke prioritas nasional (RPJMN 2025–2029, Asta Cita) hanya sebagai usulan indikator riset. Dampak proyek terhadap capaian nasional memerlukan evaluasi dan agregasi sendiri.

### 5.4 Lembar pertimbangan rapat

Audit keluaran untuk pemda menyimpulkan bahwa alur prototipe DIY berakhir di hasil analisis, padahal rapat memerlukan lembar yang menyebut keputusan yang diminta. Sandbox Kendal menambahkan **lembar pertimbangan**: satu bahan untuk satu keputusan, disertai lampiran analisis. Isinya:

1. Keputusan yang diminta hari ini dan status usulan: verifikasi lapangan, lanjut studi kelayakan, ubah usulan, pertimbangkan penganggaran, atau tunda. Status dipilih mesin dari aturan yang terdokumentasi dan dapat diubah penelaah dengan alasan.
2. Opsi pembanding termasuk kondisi tanpa proyek dan opsi operasional (misalnya perpanjangan jam), dengan biaya per tahun: lahan, konstruksi, tenaga, operasi dan pemeliharaan, mitigasi. Paket dibandingkan pada pagu yang sama beserta manfaat yang tergeser.
3. Pihak terdampak dan siapa yang dirugikan: penyewa, warga tanpa kendaraan, pedagang yang kehilangan pelanggan, nelayan atau petambak. Opsi tapak dipertahankan berdua.
4. Bukti yang dapat membalik rekomendasi, kebutuhan verifikasi, dan apa yang masih aman dilanjutkan jika biaya operasi atau hunian belum diketahui.
5. Kewenangan: tingkat provinsi atau kabupaten, OPD pengusul dan penelaah, sasaran dokumen perencanaan terkait (RPJMD, Renstra, RKPD) bila terverifikasi, dengan indikator dan satuan sebenarnya. Penghematan waktu menuju layanan tidak diubah menjadi kenaikan indikator makro tanpa hubungan empiris.
6. Tindak lanjut: penanggung jawab, tenggat, pemeriksa, keberatan warga dan perbedaan pendapat forum, keputusan rapat.
7. Rencana pembandingan realisasi dengan prakiraan (misalnya proporsi pedagang lama yang kembali, biaya tempat sementara, waktu pemulihan kegiatan).

Lembar diekspor ringkas (HTML cetak yang dapat disimpan sebagai PDF dari peramban, serta JSON) dengan lampiran, terikat pada ID run yang sama, dan dapat dibuka kembali dengan versi yang dipakai rapat.

## 6. Persyaratan fungsional dan prioritas

P0 diperlukan untuk uji alur perencana pada rilis inti. P1 memperluas uji lapangan dan analisis lanjutan setelah modul dasarnya lolos. Versi perhitungan yang dipakai laporan bersifat tetap, dan perubahan parameter menghasilkan versi baru.

| ID | Kebutuhan dan prioritas | Kriteria penerimaan yang dapat diuji |
|---|---|---|
| K01 | P0 • registri fasilitas dan katalog 12 keluarga | Semua 12 keluarga terlihat. Pengguna menelusuri sumber, tahun, satuan, tingkat dukungan dan nilai kosong hingga subjenis. |
| K02 | P0 • pengumpulan data dari internet dan provenance | Kolektor idempoten dengan manifes, lisensi, hash, robots dan batas laju. Tiap angka di layar menelusur ke berkas sumber. Tidak ada data pribadi. |
| K03 | P0 • katalog teori dan aturan | Entri berversi dengan rujukan dan halaman. Dua aturan bertentangan menghentikan indikator dengan pesan yang menyebut keduanya. |
| K04 | P0 • akses dan alokasi | Matriks waktu per moda, Rj/Ai sesuai hitung tangan, alokasi tidak melampaui kapasitas atau kebutuhan, zona tak terhubung berstatus di luar tangkapan. |
| K05 | P0 • diagnosis dan daftar prioritas | Memilih zona memperbarui peta dan tabel. Tiap temuan menyertakan penyebab terukur, pembanding, sumber, tindakan dari katalog opsi, dan masuk ke daftar prioritas wilayah dengan konsekuensi bila ditunda (perubahan kesenjangan terhadap kondisi tanpa proyek pada horizon yang dipilih). |
| K06 | P0 • pilihan intervensi dan tapak | Perbandingan tanpa proyek, solusi aset/jaringan/operasional dan tapak baru. Alasan penyaringan dapat dibuka. |
| K07 | P0 • preferensi tanpa relokasi | Contoh 280/286 dan 12/13 menit dengan toleransi 10/2: A didahulukan, B terlihat. Selisih tepat sama dengan toleransi dinilai dalam toleransi (A didahulukan). Rentang yang melintasi batas, pelanggaran batas kelompok dan data kelompok yang kurang memicu penelaahan. |
| K08 | P0 • kelayakan hunian | Calon gagal atau belum diperiksa tidak mendapat peringkat layak. Calon terdekat yang lolos tampil dengan bukti, kapasitas dan akses penghidupan. Tanpa data: “belum ada hunian layak terverifikasi”. Preferensi warga untuk tetap berdekatan dipertimbangkan, dan jumlah rumah tangga, penyewa, pemilik dan usaha terdampak tercatat agregat. |
| K09 | P0 untuk wizard, validasi dan versi; P1 untuk ekstraksi otomatis dari dokumen proposal • intake proposal dan versi | Impor menampilkan asal angka dan meminta konfirmasi. Nilai tanpa unit, geometri tidak sah, atau operasi sebelum konstruksi selesai ditolak pada isian terkait. Operasi bertahap memakai jadwal per tahap. |
| K10 | P0 • skenario, tapak, 3D | Mengubah tapak atau kapasitas membuat versi baru. Peta, massa bangunan dan mesin memakai ID versi proyek sama. Tinggi asumsi berlabel. |
| K11 | P0 • dampak, penerima, sensitivitas | Bagian 5.2 dapat dihitung ulang per tahap. Mengubah porsi lokal memperbarui arus hilir. Porsi pemasok 0% menghentikan aliran ke pemasok dan hilirnya. Ringkasan cetak membedakan konstruksi dan operasi per tahun. |
| K12 | P0 (P1 di PRD DIY; dinaikkan karena modul portofolio sudah ada) • efek regional dan portofolio | Koefisien tak tersedia memblokir indikator terkait. P+Q dihitung dari kondisi bersama. Alternatif eksklusif dan dasar berbeda ditolak dengan alasan. |
| K13 | P1 • model permintaan dan kartu model | Hanya untuk keluarga yang lolos gerbang data. Kartu model lengkap, pembanding dilaporkan, galat per wilayah, fitur teori dilepas bergiliran. |
| K14 | P0 • lembar pertimbangan dan penelaahan | Penelaah dapat menyebut keputusan, pembanding, pihak dirugikan, beban anggaran dan bukti pembalik tanpa penjelasan pengembang. Mengubah satu bukti menentukan mengubah status secara terjelaskan. |
| K15 | P0 • audit, ekspor dan reproduksi | Satu angka ditelusuri sampai input dan versi. Ekspor JSON/CSV/HTML cetak agregat (dapat dicetak ke PDF dari peramban) memuat kondisi dasar, metode, waktu, status bukti dan pihak terdampak. Run identik dapat direproduksi. |
| K16 | P0 • akses, privasi, partisipasi | Ringkasan forum tidak mengungkap alamat warga. Koreksi warga lewat fasilitator, status dapat ditelusuri dan dirujuk dalam keputusan. Sel kecil dibatasi. Peran: warga, perencana, verifikator, wali data, penelaah, fasilitator, petugas perumahan, analis. Unduhan direkam dan masa simpan dapat dikonfigurasi. |
| K17 | P1 • pemantauan dan realisasi | Model melewati masa berlaku data atau menurun kinerjanya berstatus perlu telaah. Versi lama dapat dipulihkan. Realisasi dibandingkan dengan prakiraan pada jadwal yang ditetapkan. |
| K18 | P1 • validasi terhadap observasi dan lapangan | Backtest pada sedikitnya 6 proyek historis berrealisasi dengan data dibekukan sebelum proyek dan ablasi tiga tingkat informasi, hasil negatif dilaporkan. Protokol audit sedikitnya 15 zona beragam (rute dan kapasitas) tersedia dan menghasilkan cakupan empiris interval, galat rute dan bias per kelompok. Kelompok kurang terwakili berstatus `belum_teruji` dan rekomendasinya dibatasi. Audit lapangan dikerjakan manusia. |
| K19 | P1 • uji Pelabuhan Kendal | Baseline Kendal–Kumai terpisah dari angkutan niaga, tiga variabel (kapasitas terpasang, permintaan, volume dilayani) terpisah, kargo pindahan vs baru, akurasi ekstraksi proposal pelabuhan, kalibrasi operasi diuji terpisah. Hasil pelabuhan yang ada tidak berubah tanpa selisih terdokumentasi. |

## 7. Arsitektur, data dan kontrak

**Aliran utama.** Aplikasi web mengirim pilihan wilayah atau draf proposal ke layanan skenario. Layanan membekukan versi kondisi dasar, aturan dan parameter, lalu menaruh pekerjaan pada antrean. Pekerja geospasial menghitung rute dan alokasi, model permintaan mengembalikan penggunaan dan ketidakpastian, pekerja ekonomi menghitung indikator yang prasyaratnya terpenuhi. Penyimpanan hasil mengikat angka, peta dan visual pada identitas penghitungan yang sama. Antarmuka hanya membandingkan hasil kompatibel.

**Tumpukan teknologi mengikuti aplikasi yang berjalan** (rincian dan alasan di design.md): Next.js/TypeScript, FastAPI, mesin Python lokal, SQLite untuk metadata dan antrean, paket hasil immutable di drive E:. PostGIS tidak diwajibkan untuk MVP lokal. Pustaka geospasial dan routing dipilih setelah memeriksa `requirements.lock.txt`, dengan versi dipasang tetap. Tidak ada panggilan LLM saat mesin menghitung.

| Entitas inti baru | Kunci dan isi wajib | Hubungan penting |
|---|---|---|
| FacilityAsset, ServiceUnit | ID bangunan dan ID layanan stabil, keluarga, subjenis, titik pintu, kapasitas dan jenisnya, unit, jadwal, tanggal verifikasi | Banyak layanan per aset, perubahan kapasitas punya masa berlaku |
| TheoryRule, ModelCard | ID, target, unit, cakupan, parameter, rujukan, hasil uji, status persetujuan | Versi kebijakan pemeringkatan terpisah dari versi model |
| AccessMatrix, Diagnosis | snapshot, zona, moda, jam, bobot, kesenjangan, penyebab, alternatif, bukti | Mengacu ke `BaselineSnapshot` (v3) yang diperluas dengan versi geografi desa/kelurahan; DatasetSnapshot v1 tidak dipakai karena register geografinya hanya sampai kabupaten |
| SiteCandidate, HousingCandidate, HousingCheck | ID terbatas, kapasitas potensial/terverifikasi, status tiap syarat, tanggal, penanggung jawab | Hasil publik agregat, rincian individu terpisah |
| FlowLedger | skenario, fase, wilayah asal/tujuan, pembayar/penerima, ID aliran induk, dasar, proporsi, nilai, periode, bukti | Konsumsi keluarga pekerja berinduk pada upah. Belanja dari penghematan punya jalur induk sendiri. |
| DecisionSheet, ReviewRecord | revisi diperiksa, status, alasan, keberatan, penanggung jawab, tenggat, waktu | Persetujuan satu revisi tidak diwariskan ke revisi berikutnya |

Entitas yang ada (BaselineSnapshot v3; DatasetSnapshot, SourceRecord, Assumption, ProjectSpec, ScenarioSpec, RunSpec, MetricPoint, ComparisonResult, AllocationLedger) dipakai ulang dan tidak diubah secara tidak kompatibel. Hasil per modul disimpan atomik dan dipublikasikan setelah versinya lengkap. Kegagalan ekonomi makro dapat menghasilkan status sebagian dengan hasil akses yang sah. Pekerjaan terputus dapat diulang dari ID masukan tanpa menggandakan riwayat atau laporan.

## 8. Dashboard dan tampilan fitur

Dashboard dibuka pada peta Kendal dengan pemilih wilayah, periode dan keluarga fasilitas. Dua tindakan utama: **Diagnosis wilayah** dan **Simulasikan proyek**. Peta selalu disertai legenda, tingkat wilayah, sumber, tanggal, dan padanan tabel. Satuan, label, rentang warna dan judul tabel berubah bersama indikator. Status “teramati”, “diestimasi”, “asumsi” dan “belum tersedia” dibedakan lewat teks.

| Layar | Yang dilihat dan dapat dilakukan | Langkah berikut |
|---|---|---|
| Dashboard utama | Peta Kendal, pilihan wilayah, ringkasan layanan, status data, dua pintu masuk | Buka satu keluarga atau telusuri seluruh wilayah |
| Diagnosis kebutuhan | Indikator per keluarga dan zona, akses/kapasitas, alasan kesenjangan, kelompok terdampak, daftar prioritas | Lihat pilihan intervensi dan perbandingan tapak |
| Perbandingan tapak | Opsi tanpa/dengan relokasi berdampingan, manfaat, biaya, toleransi, dampak kelompok | Periksa alasan urutan, pertahankan kedua opsi |
| Kelayakan relokasi | Perjalanan jaringan, unit potensial/terverifikasi, daftar pemeriksaan, akses kerja/sekolah, status konsultasi | Lihat calon yang butuh bukti dan terdekat yang layak |
| Input proyek dan 3D | Formulir kapasitas dan biaya, periode, geometri, peta eksisting dan massa proyek, sumber isian (wizard dan tapak 3D yang ada) | Konfirmasi parameter dan jalankan skenario |
| Dampak dan portofolio | Aliran pengadaan hingga belanja keluarga pekerja, penghematan hingga belanja ke usaha lokal, nilai di luar Kendal, sensitivitas, bukti | Ubah porsi, bandingkan tanpa proyek, cetak ringkasan |
| Lembar pertimbangan | Keputusan diminta, opsi, pihak dirugikan, bukti pembalik, kewenangan, tindak lanjut | Ajukan ke penelaah, ekspor, rekam keputusan rapat |
| Data, teori dan model | Rujukan, satuan, cakupan 12 keluarga, tingkat dukungan, waktu pembaruan, kinerja model, kesenjangan data | Wali data memeriksa bukti, analis menelaah batas penggunaan |

Rute yang sudah ada (`/`, `/atlas/simulasi`, `/atlas/kalkulator-makro`, `/pelabuhan`, `/katalog`) dipertahankan. Rute dan navigasi baru ditetapkan di design.md.

## 9. Pengujian, penerimaan dan mutu layanan

| Uji dan kebutuhan | Desain uji | Kriteria penerimaan |
|---|---|---|
| Data dan hitungan dasar • K01–K04 | Audit duplikasi, kapasitas/jadwal, perubahan wilayah, rute lintas batas. Uji zona tak terhubung, tanpa kapasitas, layanan tutup. | Unit dan sumber terlacak. Tidak ada alokasi melampaui kebutuhan atau kapasitas. Data hilang punya alasan. |
| Kolektor • K02 | Jalankan ulang tanpa perubahan, ubah sumber, sumber dengan robots melarang, berkas rusak, kolom pribadi. | Manifes identik atau diff terbaca. Sumber terlarang tidak diunduh. Kolom pribadi tidak tersimpan. |
| Fixture akses • K04 | Dua zona dan dua fasilitas: Rj dan Ai pada design.md | Ai zona 1 = 0,533333 dan zona 2 = 0,466667. Σ(Di×Ai) = 100 = total kapasitas. |
| Tapak dan hunian • K06–K08 | Selisih tepat di batas, rentang melintasi batas, kelompok rentan dirugikan, H1 lebih dekat tetapi gagal, dua calon kurang kapasitas, semua belum diverifikasi | Dua opsi dan alasan terlihat. Tanpa relokasi didahulukan saat seluruh syarat terpenuhi. Calon gagal tidak dinyatakan layak. Tidak ada alokasi unit ganda. |
| Dampak dan ekonomi • K09–K12 | Tanpa proyek, kebocoran, harga dasar berbeda, revitalisasi dengan penutupan sementara, dana dihitung dua kali | Kondisi identik selisih nol. Uji contoh Rp18 juta/tahun. Selisih terhadap realisasi dicatat per fase/indikator. |
| Efek berantai • K11 | A dan B, porsi 0% dan 100%, belanja operasi kosong, belanja terkonfirmasi nol, ubah porsi lokal dan porsi konsumsi secara terpisah | A: Rp432 juta konstruksi dan Rp9 juta/tahun pada jalur pengguna. B: Rp446,4 juta. 40%/80%: Rp288 juta/Rp576 juta. |
| Model • K13 | Blok ruang-waktu sama, MAE, ukuran sampel, galat per wilayah, lepas fitur teori | Sesuai bagian 3.5. Kegagalan dan cakupan dilaporkan. |
| Lembar pertimbangan • K14 | Penelaah tanpa penjelasan pengembang, ubah satu bukti, biaya operasi tak diketahui, semua hunian belum diverifikasi, catat keberatan, buka versi lama | Lima uji audit pemda: uji 2, 3, 4 diotomasi. Uji 1 (penelaah tanpa penjelasan pengembang) dan uji 5 (realisasi sesudah intervensi) dikerjakan manusia di luar siklus agen. |
| Uji pengguna • K05, K07, K08, K11, K14, K16 | Target 24 peserta lintas peran memilih alternatif dan menjelaskan siapa diuntungkan dan dirugikan | ≥ 20 dari 24 sesuai rubrik. Hambatan disabilitas dan salah baca rentang ditangani sebelum uji ulang. Dikerjakan manusia di luar siklus agen. |
| Ketidakpastian dan verifikasi lapangan • K04, K18 | Kalibrasi interval pada data terpisah. Audit sedikitnya 15 zona beragam dengan protokol sama. | Cakupan empiris interval sesuai tingkat nominal, galat rute dan bias per kelompok. Kelompok kurang terwakili `belum_teruji`. |
| Validasi terhadap observasi • K18, K19 | Backtest sedikitnya 6 proyek berrealisasi dan uji Pelabuhan Kendal | Selisih terhadap realisasi dan asumsi yang meleset dicatat per fase atau indikator. |
| Integrasi dan reproduksi • K15 | Ulangi masukan identik, putus satu pekerja, revisi bersamaan, ekspor, pulihkan rekaman lama, hak akses | Run identik reproduksibel dalam toleransi. Status sebagian konsisten. Data terbatas tidak tampil di ekspor umum. |

**Kebutuhan nonfungsional untuk pilot lokal.** Persentil ke-95 waktu buka dashboard agregat ≤ 3 detik setelah data ringkasan tersedia dan pengakuan penerimaan pekerjaan ≤ 2 detik, diukur pada perangkat uji yang dicatat. Pembanding awal: 10 pengguna serentak, 286 zona desa, ≥ 2.000 titik layanan, tiga skenario. Catat waktu, memori, ukuran lapisan peta dan durasi per modul. Tampilkan kemajuan, pembatalan dan pemulihan untuk pekerjaan panjang. Pengukuran dijalankan oleh `scripts/bench-v4.py` dan hasilnya dilampirkan pada acceptance (KA9).

**Akses dan pengelolaan data.** Pisahkan agregat forum dari rincian operasional. Kendali akses per peran, rekam unduhan, tetapkan masa simpan, batasi sel kecil. Peta mendukung papan ketik dan tabel pengganti. Grafik memiliki satuan dan deskripsi teks. Uji akses memakai peran warga, perencana, verifikator.

## 10. Gerbang pengerjaan dan keputusan sebelum pilot

Implementasi dikerjakan agen dalam gerbang berurutan (rincian di task.md). Verifikasi lapangan, uji pengguna dan kesepakatan dengan pemda dikerjakan manusia.

| Gerbang | Isi | Syarat lanjut |
|---|---|---|
| G0 | Baseline, inventaris kode, kontrak v4, fixture | Tes kontrak lulus, tidak ada regresi v2/v3 |
| G1 | Snapshot data awal dan matriks cakupan, pemilihan empat keluarga mendalam | Laporan cakupan diterima pemilik, empat keluarga mendalam ditetapkan, dan aturan teori kunci untuk keluarga itu disetujui atau mode demo (`illustrative`) dipilih. Ini titik berhenti manusia. |
| G2 | Akses dan alokasi pada sampel hitung tangan | Fixture 2 zona dan satu kecamatan sampel cocok |
| G3 | Diagnosis, tapak, hunian, aliran dampak | Contoh A/B sintetis end-to-end dari Sistem 1 ke Sistem 2 |
| G4 | API, UI, lembar pertimbangan | Alur lengkap dapat dijalankan. Ini titik berhenti manusia. |
| G5 | Review independen paralel dan perbaikan | Temuan penting tertutup |
| G6 | Acceptance, handoff, laporan status data | Bukti penerimaan tercatat, kesenjangan dilaporkan |

**Keputusan yang hanya bisa diambil manusia dan mitra:** tingkat analisis terkecil yang boleh dipublikasikan, layanan dengan riwayat penggunaan memadai, parameter akses per moda, ambang selisih manfaat, batas dampak kelompok rentan, kewenangan pengesahan data hunian, penanggung jawab pembaruan dan penarikan versi model, serta perizinan data terbatas dari OPD. Sampai itu diputuskan, sistem memakai nilai bawaan yang berlabel “usulan” dengan `agreed_by` kosong: hasil berlabel `usulan—belum disepakati` dan status preferensi paling jauh TELAAH.

## 11. Risiko utama

| Risiko | Dampak | Penanganan dalam desain |
|---|---|---|
| Data kunjungan, kapasitas dan antrean tidak terbuka | ML tidak dapat dilatih untuk banyak keluarga | Gerbang data, jalur aturan, status “belum tersedia”, permintaan data resmi ke OPD |
| Kelengkapan OSM tidak merata | Inventaris dan jaringan bias | Tampilkan sebagai inventaris tak lengkap, validasi ke Podes dan sumber resmi |
| Scraping melanggar syarat situs atau lisensi | Risiko hukum dan data tidak sah | Protokol 3.1, daftar lisensi, sumber terlarang dicatat sebagai kesenjangan |
| Angka contoh fiktif dibaca sebagai fakta | Kesimpulan keliru | Label sintetis di UI, ekspor dan lembar. Pemisahan fixture dari jalur keputusan. |
| Regresi pada fitur yang berjalan | Aplikasi rusak | Kontrak v2/v3 dibekukan, tes regresi tiap gelombang |
| Penghitungan ganda pada rantai pasok | Dampak tampak lebih besar | Ledger aliran dengan ID induk, rekonsiliasi, uji porsi 0%/100% |
| Rentang asumsi dibaca sebagai interval probabilitas | Kepastian palsu | Jenis rentang dibedakan: sensitivitas, skenario, interval prediksi |

## 12. Bahan rujukan

- PRD Sandbox Tata Kota DIY v1.1 dan berkas pendamping di folder `docs/riset-sandbox-daerah-2026-12-08/`: sumber logika sistem, contoh sintetis dan audit keluaran untuk pemda.
- `tiga-konsep-riset.md`, `laporan.md` dan `katalog-bukti.md` di folder yang sama: konsep riset Kendal, studi pembanding dan 49 rujukan.
- Luo dan Wang, *Measures of Spatial Accessibility to Health Care in a GIS Environment* (dasar perhitungan dua langkah). [DOI](https://journals.sagepub.com/doi/10.1068/b29120)
- Roberts dan rekan, *Cross-validation Strategies for Data with Temporal, Spatial, Hierarchical, or Phylogenetic Structure* (dasar desain evaluasi). [DOI](https://doi.org/10.1111/ecog.02881)
- BPS, Tabel Inter Regional Input Output Indonesia 2016, dan panduan model I-O regional BEA (RIMS II) untuk penafsiran pengganda. [BPS IRIO 2016](https://www.bps.go.id/id/publication/2021/12/29/3ea49c0d856eceaba836792d/tabelinterregional-input-output-indonesia-tahun-2016-tahun-anggaran-2021.html) · [Panduan RIMS II](https://www.bea.gov/sites/default/files/methodologies/RIMSII_User_Guide.pdf)
- PDRB Kabupaten Kendal menurut pengeluaran, BPS Kendal. [Publikasi](https://kendalkab.bps.go.id/id/publication/2025/04/30/51e6031f75c7eade5e26bc32/produk-domestik-regional-bruto-kabupaten-kendal-menurut-pengeluaran-2020-2024.html)
- Dokumen proyek: `requirement.md`, `design.md`, `task.md`, `docs/contract-v1.md`, `docs/portofolio-kabupaten.md` dan mandat di `docs/`.
