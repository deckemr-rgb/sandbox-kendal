# Tiga konsep riset untuk Sandbox Pembangunan Daerah

**Lokasi percontohan: Kabupaten Kendal. Pengguna utama yang diusulkan: Bappeda bersama dinas teknis, pengusul proyek, dan perwakilan masyarakat terdampak.**

Ketiga konsep ini dapat menjadi penelitian tersendiri atau tiga bagian dari satu program. Produk akhirnya memungkinkan perencana memasukkan proposal, melihat alternatif di tapak sebenarnya, menilai dampak, lalu membandingkan paket investasi. Satu versi proposal harus membawa geometri, kapasitas, biaya, jadwal, sumber data, dan asumsi yang sama dari awal sampai akhir.

## Dasar kelayakan dan relevansi nasional

Prompt mesin simulasi telah merumuskan intervensi, kondisi pembanding, tahun, wilayah, dan keterlacakan setiap angka. Prompt portofolio sudah meminta pengujian dua proyek lintas sektor yang menggunakan satu fasilitas bersama. Dokumentasi implementasi menjelaskan bahwa sebagian alokasi manfaat kepada pemasok dan rumah tangga masih menggunakan parameter skenario. Ketiganya memberi dasar untuk mengubah spesifikasi produk menjadi pertanyaan penelitian yang bisa salah atau benar ketika diuji. [Mandat mesin simulasi](../prompt-astra-mesin-simulasi.md) · [Mandat portofolio](../prompt-astra-portofolio-dampak-berantai-kabupaten.md) · [Panduan portofolio](../portofolio-kabupaten.md)

UU 59/2024 menetapkan RPJPN 2025–2045 dan visi Indonesia yang bersatu, berdaulat, maju, dan berkelanjutan. Perpres 12/2025 menetapkan RPJMN 2025–2029 yang menerjemahkan Asta Cita pemerintahan Prabowo–Gibran menjadi prioritas nasional. Penautan di bawah adalah usulan indikator penelitian untuk membantu keputusan daerah. Dampak proyek terhadap capaian nasional memerlukan evaluasi dan agregasi tersendiri. [UU RPJPN](https://perpustakaan.bappenas.go.id/e-library/file_upload/koleksi/dokumenbappenas/konten/Dokumen%202026/UU%20NO%2059%20TH%202024%20.pdf) · [Penjelasan RPJMN oleh Sekretariat Negara](https://www.setneg.go.id/baca/index/rpjmn_2025_2029_fondasi_awal_wujudkan_visi_indonesia_emas_2045)

## 1. Rekonstruksi wilayah dan pemodelan proposal infrastruktur dalam 3D

**Pertanyaan riset.** Seberapa akurat AI dapat membaca proposal dan gambar teknik berbahasa Indonesia, lalu menempatkan alternatif desain yang dimensinya dapat diperiksa di tapak sebenarnya?

**Produk.** Perencana membuka model kondisi awal, mengunggah proposal dan lampiran, lalu melihat alternatif desain serta daftar unsur yang memerlukan konfirmasi. Klik pada dermaga menampilkan panjang, kedalaman, datum, sumber halaman, dan versi. Kondisi eksisting berasal dari observasi. Bentuk usulan dibangun dari parameter proposal. Detail visual yang ditambahkan untuk ilustrasi diberi penanda.

**Metode dan data.** Gunakan peta dasar, elevasi, garis pantai, batimetri, serta citra atau pengamatan udara yang tersedia. Gabungkan pembacaan teks dan gambar dengan model bahasa multimodal, validasi satuan, dan pemodelan geometri parametrik. Kasus awal Kendal membandingkan dua alternatif kedalaman alur yang memang tercantum pada mandat simulasi. Saat koordinat atau datum kedalaman hilang, simpan kesenjangan itu untuk diperiksa.

**Uji.** Bandingkan waktu kerja dan hasil dengan digitasi manual oleh tenaga teknis pada proposal yang disisihkan dari pengembangan. Ukur persentase parameter dan rujukan halaman yang benar, galat posisi dalam meter, selisih luas tapak, dan frekuensi sistem mengisi nilai tanpa dasar. Gunakan titik kontrol dan gambar rencana sebagai acuan independen.

**Asta Cita 3 dan 4.** Dukungan bagi perencanaan infrastruktur serta penerapan sains dan teknologi dapat dinilai melalui waktu pemeriksaan usulan dan kesalahan geometri yang dapat ditemukan sebelum rancangan digunakan. Pembanding akademiknya mencakup riset bahasa alami ke BIM dan desain parametrik pemecah gelombang. [Text2BIM](https://portal.fis.tum.de/en/publications/text2bim-generating-building-models-using-a-large-language-model-/) · [TU Delft](https://repository.tudelft.nl/record/uuid%3A8edbb19c-229d-4a22-a0ac-4db47f90a297)

## 2. Simulasi dampak ekonomi dan pesisir dari desain proyek hingga rumah tangga

**Pertanyaan riset.** Pada nilai investasi yang sama, seberapa jauh informasi desain, kapasitas, permintaan, dan pemasok lokal memperbaiki estimasi dampak dibandingkan model yang hanya mengetahui sektor dan nilai belanja?

**Produk.** Analis membandingkan kondisi tanpa perluasan dengan dua desain terminal. Untuk tiap alternatif, ia melihat volume yang dapat dilayani, perubahan biaya logistik, nilai tambah di Kendal, pekerjaan saat konstruksi dan operasi, serta dampak pada kelompok warga. Peta memperlihatkan tapak tambak atau akses nelayan yang beririsan dengan usulan. Kenaikan pendapatan suatu kelompok hanya dihitung jika ada dasar yang menghubungkan perubahan fisik dengan penghasilannya.

**Metode dan data.** Simulasikan permintaan dan operasi terminal. Teruskan perubahan arus barang dan belanja lokal ke model input-output regional. Gunakan data pemasok, pekerja dan survei kelompok pesisir untuk merinci distribusi. Arus pindahan dari pelabuhan lain, kehilangan usaha, dan lahan yang beralih fungsi perlu masuk dalam pembanding. ML dapat dipakai untuk estimasi permintaan bila riwayat memadai. Catat sumber dan ketidakpastian tiap hubungan.

**Uji.** Bekukan informasi pada tanggal sebelum fase proyek atau perubahan layanan yang sudah terjadi. Bandingkan hasil dua model dengan realisasi volume, pembelian lokal, pekerjaan dan data rumah tangga yang tersedia. Uji per kelompok dan per periode. Bila terdapat wilayah pembanding yang layak, periksa tren pra-proyek sebelum menilai dampak kausal. Dengan data agregat saja, batasi kesimpulan pada tingkat agregat. Penelitian Wonorejo memberi dasar untuk menguji pedagang, petambak dan nelayan secara terpisah. [Studi lapangan Pelabuhan Kendal](https://etd.repository.ugm.ac.id/penelitian/detail/130625) · [Studi empiris pelabuhan pengumpan Indonesia](https://doi.org/10.1016/j.ecotra.2020.100180)

**Asta Cita 3, 6 dan 8.** Indikator usulan mencakup pekerjaan lokal, perubahan pendapatan menurut kelompok dan desa, serta luas tambak atau akses pesisir yang terdampak. Hubungan dengan pekerjaan berkualitas dapat diuji melalui upah dan durasi kerja apabila tersedia.

## 3. Pemilihan portofolio pembangunan lintas sektor dengan anggaran dan fasilitas bersama

**Pertanyaan riset.** Kapan prioritas investasi berubah setelah perencana memperhitungkan fasilitas yang dipakai bersama, batas anggaran, ketidakpastian permintaan dan pemerataan antarwilayah?

**Produk.** Bappeda membandingkan paket proyek. Contoh uji yang diusulkan meliputi perluasan pelabuhan, fasilitas rantai dingin perikanan, dan jalan akses yang digunakan keduanya. Perencana dapat melihat apa yang terjadi bila jalan didahulukan, fasilitas ditunda, atau anggaran dikurangi. Produk menampilkan beberapa pilihan beserta biaya, penerima manfaat dan konsekuensinya. Bobot kebijakan dapat diperiksa dan diubah oleh pengambil keputusan.

**Metode dan data.** Gunakan portofolio berversi, biaya dan jadwal proyek, kapasitas jalan dan layanan, arus barang, serta lokasi desa pemasok. Simulasikan manfaat tambahan tiap proyek pada paket tertentu. Bandingkan pilihan yang layak berdasarkan biaya, nilai tambah, cakupan desa, dan risiko lingkungan. Catat kapan manfaat hanya muncul setelah proyek pendukung tersedia.

**Uji.** Bandingkan dengan pemeringkatan proyek satu per satu pada anggaran yang sama. Untuk paket kecil, hitung seluruh kombinasi sebagai pembanding independen. Periksa apakah anggaran dan kapasitas terlampaui, apakah biaya dan manfaat bersama dihitung ganda, dan kapan urutan prioritas berubah jika permintaan meleset. Dalam uji dengan perencana, ukur apakah mereka dapat menjelaskan alasan pilihan dan menemukan desa yang terlewat.

**Asta Cita 3, 5 dan 6.** Infrastruktur dan hilirisasi dihubungkan melalui arus produk perikanan menuju pengolahan serta pasar. Pemerataan dapat dinilai melalui desa pemasok yang terlayani, waktu angkut, dan porsi nilai tambah yang tinggal di daerah. Fasilitas rantai dingin merupakan contoh usulan penelitian, dengan kebutuhan aktual yang harus dikonfirmasi.

## Prioritas pengembangan

Jika diajukan sebagai satu penelitian, pilih **konsep 2 sebagai inti ilmiah**, gunakan konsep 1 untuk menghasilkan masukan rancangan yang dapat diukur, dan konsep 3 untuk membawa hasilnya ke keputusan anggaran. Pilot minimum yang informatif mencakup satu tapak, dua alternatif desain dan satu kondisi tanpa perluasan. Tentukan sejak awal apakah catatan operasi, pengadaan lokal, dan data kelompok terdampak bisa diperoleh. Bila bukti rumah tangga terbatas, hasil fisik dan operasional tetap dapat diuji sambil mengumpulkan survei.

Untuk menguji keterpakaian nasional, terapkan sistem pada satu kabupaten kedua dengan struktur ekonomi dan kelengkapan data berbeda. Pertahankan definisi indikator dan prosedur pengujian, lalu ukur data yang harus diganti, koefisien yang perlu dikalibrasi, biaya penyiapan, dan perubahan galat. Horizon 2045 dapat digunakan untuk menguji beberapa lintasan permintaan, iklim dan pembangunan dengan rentang hasil. Kelayakan replikasi serta akurasi tiap lintasan merupakan hasil penelitian yang perlu dibuktikan.
