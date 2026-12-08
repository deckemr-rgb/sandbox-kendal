# Portofolio pembangunan Kabupaten Kendal

Buka **Simulasi → Portofolio**. Pada portofolio tersimpan, **Hasil dan peta** menampilkan tahun simulasi, nilai ekonomi Kendal dengan dan tanpa proyek, serta selisih dari versi sebelumnya. **Proyek dan fasilitas** berisi anggota portofolio yang bisa diubah. Di **Riwayat**, pilih nomor versi untuk membuka hasil dan asumsi pada saat keputusan disimpan.

Untuk portofolio baru, buka **Data dasar**. Klik **Ambil data Badan Pusat Statistik**, periksa tahun pengamatan, lalu pilih data untuk simulasi. **Batas tanggal publikasi (opsional)** membatasi pengamatan pada rilis yang sudah tersedia pada tanggal pilihan. Di **Bukti sumber dan cakupan**, berkas unduhan dan tanggal rilis dapat dipakai untuk menelusuri angka yang dipakai.

## Memakai hasil

1. Tambahkan proyek utama, pilih lokasi, tahun, sektor serta asumsi ekonomi. Isilah angka moneter dalam miliar rupiah harga konstan 2010. Pendapatan pada harga berlaku memerlukan konversi yang dapat ditelusuri sebelum dimasukkan. Besaran fisik seperti ton, kursi atau ritase mempunyai kolom satuan tersendiri.
2. Isi kapasitas layanan yang tersedia, kebutuhan dan dasar alokasi jika proyek memakai layanan bersama. Gunakan ID layanan dan satuan yang sama untuk proyek yang berebut kapasitas yang sama. Gunakan ID berbeda untuk kantong layanan yang tidak saling terhubung.
3. Klik **Pratinjau dampak**. Pada peta, bandingkan nilai ekonomi Kendal tanpa proyek dan dengan proyek pada tahun yang sama. Pilih **Lokasi proyek** untuk melihat titik, batas tapak, atau wilayah administrasi yang tercatat. Angka di ringkasan peta berlaku untuk seluruh kabupaten. Bagian **Siapa yang merasakan dampaknya?** menjelaskan perubahan bagi proyek, pemasok, dan rumah tangga. Simpan versi pertama.
4. Bila kebutuhan layanan melebihi kapasitas, baca **Rekomendasi fasilitas dari sistem**, lalu klik **Pilih fasilitas** pada usulan yang ingin diuji. Lengkapi biaya atau tapak bila tersedia. Klik **Pratinjau dampak** untuk membandingkan proyek utama saja dengan proyek yang memakai fasilitas terpilih. Simpan hasilnya. Satu fasilitas dapat melayani beberapa proyek.
5. Tambahkan proyek kedua pada versi aktif. Bandingkan perubahan terhadap kondisi tanpa proyek dan perubahan terhadap versi sebelumnya pada **tahun yang sama**. Bila snapshot atau metode baseline berganti, nilai marginal antarversi tidak ditampilkan. Buka versi sebelumnya untuk menelusuri input asli dan menguji replay.

Porsi nilai yang sampai ke pemasok dan rumah tangga berasal dari parameter skenario. Secara teknis, simulasi memeriksa apakah input dan neraca konsisten. Besar koefisien dan dampak ekonomi di lapangan memerlukan bukti empiris tersendiri.

## Pengujian ulang

Untuk uji integrasi, gunakan direktori runtime kosong pada drive E agar pengujian tidak mengubah riwayat admin. Dari akar Sandbox, aktifkan environment lokal dengan `. ./scripts/enter-env.ps1`, set `SANDBOX_RUNTIME_DIR` ke direktori uji itu, kemudian jalankan layanan lokal dengan interpreter proyek. Pada terminal kedua jalankan contoh berikut dengan port API yang sesuai.

```powershell
& ./.venv/Scripts/python.exe scripts/verify-portfolio.py http://127.0.0.1:3181/v3/kendal/portfolio .evidence/portfolio/reproduksi.json
```

Skrip memulai koleksi BPS dari API, menunggu job selesai, membuat tiga revisi, lalu memeriksa pratinjau, perhitungan tangan, retry, unduhan, riwayat dan replay. Ia menolak memakai basis portofolio yang sudah mempunyai versi aktif. Kasus memakai satu tahun setelah tahun observasi serta asumsi level PDRB riil konstan. Perubahan NTB yang diharapkan terhadap baseline adalah 16, 22 dan 28 miliar rupiah. Semuanya berasal dari input proyek buatan untuk menguji metode.
