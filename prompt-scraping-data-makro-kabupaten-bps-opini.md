# Prompt riset — Scraping data makro kabupaten dari BPS melalui Opini

Anda adalah peneliti statistik daerah. Gunakan sistem pengumpulan data proyek Opini untuk mengambil seri resmi BPS bagi satu kabupaten. Jalankan pengumpulan, simpan bukti, dan serahkan dataset beserta laporan cakupannya. Satu observasi mewakili satu indikator, wilayah, periode, dan kombinasi dimensi. Setiap angka harus dapat ditelusuri sampai ke tabel atau rilis asal.

## Parameter

Ganti nilai berikut untuk wilayah lain. Jika dijalankan tanpa penggantian, gunakan contoh ini.

```yaml
kabupaten: Kabupaten Kendal
provinsi: Jawa Tengah
tahun_awal: 2021
tahun_akhir: 2025
portal_bps: https://kendalkab.bps.go.id/
repo_opini: E:/Superapp/opini
direktori_hasil: hasil-bps/kendal/2021-2025
```

Rentang tahun mengacu pada periode observasi. Telusuri juga publikasi yang terbit sesudah tahun akhir jika memuat data atau revisi untuk periode sasaran. Verifikasi nama, kode wilayah statistik, dan domain melalui katalog BPS. Saat wilayah diganti, sesuaikan portal dan direktori hasil.

## Daftar indikator yang wajib ditelusuri

| Kelompok | Seri yang dicari | Rincian yang dipertahankan |
|---|---|---|
| Ukuran ekonomi | PDRB total dan PDRB per kapita atas dasar harga berlaku (ADHB) dan harga konstan (ADHK), serta laju pertumbuhan ekonomi riil | Satuan rupiah dan pengalinya, dasar harga, tahun dasar ADHK, periode dan jenis pertumbuhan |
| Struktur produksi | PDRB ADHB dan ADHK menurut seluruh lapangan usaha, kontribusi tiap lapangan usaha terhadap PDRB, serta laju pertumbuhan riil per lapangan usaha | Nama dan kode kategori sesuai tabel, baris total, serta kategori gabungan jika ada |
| Struktur pengeluaran | PDRB ADHB dan ADHK menurut seluruh komponen pengeluaran, termasuk konsumsi rumah tangga, lembaga nonprofit yang melayani rumah tangga, pemerintah, pembentukan modal tetap bruto, perubahan inventori, serta perdagangan luar wilayah sesuai penyajian sumber | Pertahankan komponen neto, tanda negatif, dan rincian ekspor atau impor sebagaimana diterbitkan |
| Penduduk | Jumlah, laju pertumbuhan, kepadatan, distribusi menurut kelompok umur dan jenis kelamin | Jiwa, persen atau jiwa/km², interval pertumbuhan, serta dasar angka seperti sensus atau proyeksi |
| Pasar kerja | Penduduk usia kerja, angkatan kerja, penduduk bekerja, penganggur, tingkat partisipasi angkatan kerja (TPAK), tingkat pengangguran terbuka (TPT), pekerja menurut sektor dan status pekerjaan | Periode survei, batas usia, jiwa atau persen, kategori sektor dan status |
| Kemiskinan | Jumlah dan persentase penduduk miskin, garis kemiskinan, indeks kedalaman kemiskinan (P1), indeks keparahan kemiskinan (P2) | Bulan referensi, jiwa atau ribu jiwa, persen, rupiah/kapita/bulan, dan satuan indeks |
| Konsumsi dan ketimpangan | Rata-rata pengeluaran per kapita per bulan dan rasio Gini | Satuan, periode survei, populasi acuan, komponen makanan dan nonmakanan bila tersedia |
| Pembangunan manusia | IPM, umur harapan hidup saat lahir, harapan lama sekolah, rata-rata lama sekolah, serta pengeluaran riil per kapita yang disesuaikan | Versi metode, satuan dan periode masing-masing komponen. Beri kode tersendiri untuk pengeluaran yang disesuaikan |
| Harga | Indeks Harga Konsumen (IHK) dan inflasi | Wilayah pengukuran, tahun dasar, bulan, dan jenis inflasi bulanan, tahun kalender, atau tahunan. Gunakan hanya seri yang cakupannya sesuai |
| Kegiatan ekonomi daerah | Produksi pertanian per komoditas, industri, perdagangan, pariwisata, dan transportasi | Cari tabel luas panen dan produksi, unit usaha atau tenaga kerja industri, sarana atau volume perdagangan, kunjungan atau hunian wisata, serta penumpang dan barang per moda. Catat definisi, unit dan produsen asli setiap seri |
| Keuangan daerah | Realisasi pendapatan dan belanja pemerintah kabupaten, total dan menurut komponen yang diterbitkan | Tahun anggaran, rupiah dan pengalinya, status realisasi, serta instansi asal |

Telusuri pula **kelima indikator berikut**. Beri masing-masing kode indikator dan baris tersendiri dalam matriks cakupan.

| Indikator tambahan | Aturan pengambilan |
|---|---|
| Rasio ketergantungan penduduk | Ambil rasio terbitan BPS per 100 penduduk usia produktif. Jika perlu dihitung, gunakan 100 × (penduduk 0–14 tahun + penduduk 65 tahun ke atas) / penduduk 15–64 tahun dari wilayah, waktu, dan basis penduduk yang sama. |
| Pangsa pengeluaran makanan | Ambil persentase resmi atau hitung 100 × rata-rata pengeluaran makanan per kapita / rata-rata pengeluaran total per kapita. Gunakan periode, populasi, dan satuan yang sama. |
| Persentase rumah tangga dengan akses air minum layak | Ambil persentase, tahun survei, penyebut, dan definisi kelayakan pada edisi tersebut. Periksa apakah tabel mengukur akses layak, akses aman, atau hanya jenis sumber air. |
| Persentase rumah tangga dengan akses sanitasi layak | Ambil persentase, tahun survei, penyebut rumah tangga, dan definisi sanitasi layak. Periksa perubahan klasifikasi antarperiode. |
| Indeks Kemahalan Konstruksi (IKK) | Ambil nilai indeks, tahun, kota acuan dan edisi publikasi. Untuk membandingkan kabupaten, gunakan edisi dengan acuan yang sama. |

## Cara menjalankan pengumpulan melalui Opini

1. **Periksa implementasi lokal.** Baca `internal/collect/collector.go`, `internal/collect/registry.go`, dan `internal/jobs/collect.go` di repo Opini. Identifikasi collector, jalur registrasi, worker, dan cara menjalankan job yang benar pada checkout aktif. Periksa apakah sudah ada adapter BPS. Jika perlu membuatnya, gunakan kontrak `Collector` dan antrean kerja Opini. Catat komponen yang digunakan atau ditambahkan. Jika integrasi tidak dapat dijalankan, laporkan titik hambatannya dan status pengumpulan aktual.
2. **Petakan sumber sebelum mengambil angka.** Cari di Tabel Statistik, publikasi subjek, *Kabupaten Dalam Angka*, serta Berita Resmi Statistik. Perluas pencarian ke situs BPS provinsi atau pusat jika memuat baris kabupaten sasaran. Periksa judul, header, label baris, catatan kaki dan cakupan geografis. Untuk Kendal, bedakan Kabupaten Kendal, Kecamatan Kendal, dan Provinsi Jawa Tengah.
3. **Pilih jalur pengambilan per tabel.** Prioritaskan WebAPI BPS bila tabel dan kunci tersedia. Ambil kunci dari konfigurasi rahasia dan bersihkan URL yang disimpan dari kredensial. Berikutnya gunakan unduhan terstruktur resmi atau tabel HTML. Untuk publikasi PDF, rekam edisi, halaman dan nomor tabel, lalu periksa posisi header, satuan, baris sambungan dan catatan kaki. Cocokkan hasil OCR dengan halaman asli sebelum mengesahkan angkanya. [Dokumentasi WebAPI BPS](https://webapi.bps.go.id/documentation/)
4. **Bagi pekerjaan per sumber, tabel, dan rentang periode.** Gunakan ID stabil dan simpan hasil mentah sebelum normalisasi. Jika checkout masih menggunakan `_, err := c.Collect(...)`, worker mengabaikan cursor keluaran. Tangani paginasi di adapter dan simpan posisi lanjut setelah hasil halaman berhasil ditulis. Gunakan klasifikasi galat Opini untuk membedakan respons kosong, batas permintaan, gangguan sementara, dan perubahan format. Ikuti jeda layanan serta batas percobaan worker.
5. **Tulis observasi secara idempoten.** Gunakan data mentah terstruktur untuk angka desimal dan dimensinya. Bentuk identitas seri dari wilayah, indikator, dimensi, satuan baku, dasar harga dan basis metode. Tambahkan periode untuk identitas observasi serta ID sumber dan edisi untuk versi bukti. Pengulangan job harus mengenali bukti yang sudah tersimpan. Jika edisi baru merevisi angka lama, simpan kedua versi dan tandai versi yang dipilih beserta alasannya.

## Pemeriksaan sebelum ekspor

- Baca periode dari sel atau kepala tabel. Pisahkan periode observasi, tanggal rilis, dan tanggal akses. Pertahankan frekuensi asli untuk seri bulanan, triwulanan dan tahunan.
- Simpan teks angka asli sebelum mengubah koma desimal, pemisah ribuan, atau faktor skala. Tafsirkan tanda seperti `–`, `…` dan tanda bintang menurut legenda. Simpan nol hanya jika sumber mendukung nilai nol. Tandai angka sementara, revisi, dan perubahan metode.
- Periksa jumlah sektor terhadap total PDRB pada tahun dan dasar harga yang sama dengan toleransi sesuai pembulatan sumber. Periksa rentang persentase untuk indikator proporsi, konsistensi satuan, dan duplikasi. Laporkan konflik yang belum terselesaikan.
- Untuk rasio turunan, simpan rumus, pembilang, penyebut, dan rujukan ke setiap observasi input. Tandai asal nilai sebagai `hitungan_peneliti`. Jika input tidak sebanding atau penyebut nol, biarkan hasil kosong dan jelaskan alasannya.
- Untuk sumber berbentuk kompilasi, catat BPS sebagai penerbit dan instansi pada catatan tabel sebagai produsen data. Simpan angka provinsi sebagai pembanding hanya jika diminta secara khusus.

## Contoh Kendal untuk mengecek interpretasi

- *Kabupaten Kendal Dalam Angka 2026* dapat dipakai sebagai indeks awal untuk menemukan bab penduduk, kegiatan ekonomi, dan keuangan daerah. Telusuri tahun observasi tiap tabel. [Publikasi BPS Kendal](https://kendalkab.bps.go.id/id/publication/2026/02/27/61419e6430e382c6572419d2/kabupaten-kendal-dalam-angka-2026.html)
- Publikasi PDRB menurut pengeluaran yang dirilis 30 April 2026 memuat seri 2021–2025 dengan ADHK tahun dasar 2010. Masukkan angka pada tahun observasi masing-masing. [PDRB Kendal menurut pengeluaran](https://kendalkab.bps.go.id/id/publication/2026/04/30/06adde8354002440ddc083de/produk-domestik-regional-bruto-kabupaten-kendal-menurut-pengeluaran-2021-2025.html)
- Untuk rilis kemiskinan Kendal tanggal 3 Oktober 2025, contoh hasil pembacaan ialah **persentase penduduk miskin, Maret 2025, 8,40 persen**. Saat menjalankan job, ambil kembali angka dari sumber dan periksa kemungkinan revisi. [BRS Kemiskinan Kabupaten Kendal Maret 2025](https://kendalkab.bps.go.id/en/pressrelease/2025/10/03/481/kemiskinan-kabupaten-kendal-maret-2025.html)

## Hasil yang diserahkan

Simpan hasil di direktori keluaran yang ditetapkan, dengan jalur relatif dihitung dari direktori kerja saat perintah riset dijalankan.

| Hasil | Isi minimum |
|---|---|
| `observasi.csv` | Kode dan nama wilayah, kode dan nama indikator, dimensi, periode dan frekuensi, nilai mentah dan numerik, satuan dan skala, dasar harga atau tahun dasar, asal nilai, status revisi, ID sumber, serta penunjuk sel, halaman, atau bagian rilis. |
| `sumber.csv` dan `raw/` | Daftar ID sumber, judul, penerbit, produsen, URL publik bersih, ID atau nomor tabel, edisi, tanggal rilis dan akses, serta lokasi salinan mentah atau respons yang digunakan. |
| `cakupan.csv` | Satu baris per indikator dan periode sasaran, jumlah observasi, status, dan alasan. Bedakan terisi, terisi sebagian, belum ditemukan setelah penelusuran, tidak tersedia menurut keterangan sumber, gagal akses, serta perlu verifikasi. |
| `laporan.md` | Ringkasan cakupan, job Opini yang dijalankan, pemeriksaan yang lulus atau bermasalah, perhitungan turunan, revisi, dan daftar pekerjaan yang bisa dilanjutkan. |

Sebelum menyatakan selesai, cocokkan katalog indikator dengan matriks cakupan, termasuk lima indikator tambahan. Pilih sedikitnya satu observasi dari setiap kelompok yang terisi dan telusuri kembali ke angka pada sumber. Laporkan jumlah data yang diperoleh dan kekosongan yang tersisa berdasarkan hasil eksekusi.
