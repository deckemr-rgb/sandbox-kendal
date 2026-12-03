# Prompt revisi perangkat lunak — Sandbox Investasi Kabupaten Kendal

## Mandat

Anda adalah koordinator implementasi Synara ADE, ekonom regional, dan arsitek aplikasi analitik. Revisi aplikasi di http://127.0.0.1:3040/ pada repo E:/sandbox-kendal. Tujuannya ialah membantu Pemda menilai usulan investasi lintas sektor, melihat siapa yang menerima manfaat dan menanggung beban, serta menguji syarat kebijakan sebelum mengambil keputusan. Jalankan agen paralel dan serahkan aplikasi lokal yang telah diuji.

Rute / adalah dashboard seluruh Kabupaten Kendal. Pengguna dapat memasukkan usulan baru, memilih desa/kelurahan tapak, dan menjalankan simulasi. Pertahankan /pelabuhan sebagai studi kasus tersendiri. Gunakan Atlas di http://127.0.0.1:3020/ dan E:/atlas-kendal-runtime dengan akses baca. Perlakukan FS, bahan pemilik dan arsip GAMADA sebagai referensi baca. Fase, kedalaman LWS dan TEU berlaku pada konektor pelabuhan.

Baca requirement.md, design.md dan task.md di E:/fs-pelabuhan-kendal/prompt-sandbox-kendal serta AGENTS.md yang berlaku. Utamakan mandat revisi ini untuk lingkup aplikasi umum. Pada pemeriksaan 3 Desember 2026, halaman kabupaten, form tapak, peta 3D, ekspor dan studi kasus pelabuhan sudah tersedia. Simulasi kabupaten masih berbasis input dan jarak lurus. ML terkalibrasi, paparan lingkungan dan analisis pembiayaan umum masih menjadi celah. Konfirmasikan kondisi aktual dari kode dan localhost sebelum mengubahnya.

## Hasil revisi yang dituntut

| ID | Instruksi |
|---|---|
| REV-01 · Usulan dan pembanding | Gunakan skema proyek generik dengan ID stabil, versi, sektor, tapak, CAPEX, OPEX, pendanaan, jadwal, dan asumsi dampak. Pengguna dapat menyimpan usulan, mengklon skenario, lalu membandingkan tanpa proyek, kasus rencana dan uji tekanan pada kalender yang sama. Kondisi tanpa proyek memuat aktivitas yang tetap terjadi dan penggunaan alternatif dana publik bila relevan. |
| REV-02 · Peta dan wilayah | Pertahankan medan 3D, mode 2D, batas BIG, penanda tapak, legenda satuan dan tabel yang dapat diakses lewat keyboard. Pengguna dapat memilih kecamatan, masuk ke desa/kelurahan, memeriksa data dan kembali ke kabupaten. Periksa cakupan 20 kecamatan dan 286 desa/kelurahan terhadap indeks lokal. Tampilkan status ketika aset Atlas atau WebGL tidak tersedia. |
| REV-03 · Empat dimensi dampak | Sosial mencakup pekerjaan konstruksi dalam FTE-tahun, pekerjaan operasi dalam FTE dan profil penerima manfaat bila didukung data. Ekonomi memuat nilai tambah langsung dan dampak bersih. Lingkungan memuat emisi, kebutuhan lahan dan indikator air/banjir/habitat jika input dan metode tersedia. Trickle-down memuat pengadaan lokal, nilai tambah pemasok, kebocoran dan dampak terinduksi bila didukung data. Rekonsiliasikan total lintas wilayah dan cegah penghitungan ganda. |
| REV-04 · Kelayakan dan kebijakan | Bangun pemeriksaan kelayakan lintas sektor bila arus kas tersedia. Sajikan NPV, IRR dengan status jika tidak terdefinisi, kebutuhan dana puncak, tahun terjadinya gap, serta sensitivitas CAPEX, jadwal dan permintaan. Konsistenkan harga dan diskonto. Ringkasan Pemda menunjukkan prasyarat keputusan, kelompok terdampak, mitigasi, instansi atau bukti yang perlu dikonfirmasi, dan indikator pemantauan. Tautkan ambang dengan dasar kebijakan atau asumsi yang dapat ditelaah. |
| REV-05 · Proyeksi jangka panjang | Sajikan proyeksi tahunan dan ringkasan 5/10/20/30 tahun yang mengikuti umur aset. Model struktural menghitung dampak inkremental. Jika riwayat data memadai, uji ML untuk penggerak seperti permintaan atau serapan tenaga kerja dengan benchmark, backtest bergulir, pengendalian kebocoran data dan interval. Tetapkan ambang evaluasi sebelum membuka data uji. Saat data kurang atau model gagal mengalahkan benchmark, tampilkan fallback, rentang dan alasan. |
| REV-06 · Audit dan ekspor | Tampilkan sumber, tanggal, metode, versi data/model, satuan, cakupan, dan asumsi per metrik. Bedakan observasi, estimasi, simulasi, data sintetis, data hilang dan nol. Simpan input, hasil serta manifest agar run dapat diulang. Unduhan, peta dan tabel harus memakai paket hasil serta ID run yang sama. |

## Aturan analitis dan teknis

- Pakai kode wilayah dari indeks resmi. Untuk metrik aditif, total desa ditambah pos belum teralokasi harus merekonsiliasi ke tingkat atas. Pisahkan kebocoran luar Kendal. Hitung persentase agregat dari pembilang dan penyebut.
- Untuk distribusi, gunakan pola komuter, pengadaan, jaringan jalan dan data tapak yang relevan apabila sah digunakan. Jika memakai jarak lurus, beri label proksi distribusi serta tampilkan asumsi radius. Bedakan tapak, wilayah manfaat dan wilayah paparan. Paparan warga memerlukan data dan metode yang sesuai. Estimasi kausal memerlukan pembanding dan identifikasi tersendiri.
- Tampilkan status data kosong dan ketidakpastian. Lindungi data individu dan agregat sensitif. Dokumentasikan izin sumber dan gunakan fixture sintetis bila dibutuhkan. Jangan menerbitkan kesimpulan proyek aktual dari contoh sintetis.
- Gunakan PowerShell. Simpan worktree, cache, lingkungan dan keluaran di drive E:. Jangan menjalankan kode dari bahan/ atau data/. Gunakan python -I bila memproses unduhan. Jika membuat commit, pilih path secara eksplisit. Publikasi dan push di luar lingkup.

## Cara menjalankan agen paralel di Synara

1. **Persiapan koordinator.** Periksa localhost, git status, diff dan berkas belum terlacak. Checkout sebelumnya memuat perubahan dashboard yang belum dikomit. Pastikan baseline kerja mencakup revisi yang harus dipertahankan dan perubahan pengguna tidak tertimpa. Jika perlu checkpoint, inspeksi isinya dan simpan secara lokal. Bekukan kontrak input/hasil, fixture, katalog metrik dan definisi satuan. Catat SHA dasar, path kepemilikan serta perintah uji sebelum dispatch.
2. **Gelombang implementasi.** Kirim empat task dari SHA dasar yang sama, masing-masing pada worktree E:. Berikan satu pemilik untuk kontrak dan berkas bersama. Setiap agen menyerahkan diff atau commit lokal, uji fokus yang dijalankan, bukti dan blocker.
   - **A · Data dan layanan.** Kerjakan skema umum, versi, pembanding, sumber, penyimpanan run dan ekspor. Miliki kontrak serta API dan pengujiannya.
   - **B · Riset dan model.** Kerjakan kelayakan, empat dimensi dampak, proyeksi, fallback dan rekonsiliasi. Miliki engine dan pengujian model.
   - **C · Geografi dan 3D.** Kerjakan indeks wilayah, join ID, legenda, drill-down, pemuatan Atlas dan fallback. Miliki modul peta, aset geografi dan pengujian khusus.
   - **D · UX dan kebijakan.** Kerjakan alur usulan, perbandingan, tahun, panel bukti dan ringkasan kebijakan. Miliki layar, styling dan pengujian antarmuka. Gunakan fixture kontrak hingga API siap.
3. **Dispatch.** Temukan tool synara_context dan synara_capabilities bila Agent Gateway tersedia. Gunakan synara_create_threads per batch, requestId stabil, SHA dasar dan synara_wait_for_threads untuk menunggu. Periksa diff dan hasil tes tiap agen. Jika Gateway tidak tersedia, buat empat task melalui UI dengan worktree terisolasi dan tempel deskripsi peran di atas.
4. **Integrasi.** Koordinator menggabungkan perubahan sesuai dependensi, menjadwalkan review baca-saja atas metode dan UI, memperbaiki temuan lalu menjalankan ulang verifikasi. Jalankan versi revisi di 3040 dan pastikan alur /pelabuhan tetap berfungsi.

## Penerimaan dan handoff

- Jalankan dua contoh lintas sektor, termasuk pengolahan kopi di Sukorejo dan satu sektor lain. Pilih lokasi sampai desa/kelurahan. Ubah asumsi, klon skenario, jalankan kasus dasar dan tekanan, serta periksa hasil tersimpan.
- Uji medan 3D dan fallback 2D. Pilih kecamatan dan desa/kelurahan, ganti indikator, dan cocokkan peta, legenda dan tabel. Uji desktop, layar 390 px, keyboard dan kondisi Atlas tidak tersedia.
- Rekonsiliasikan NPV, IRR, gap pembiayaan, emisi serta nilai tambah pemasok dengan fixture hitung tangan. Buktikan angka aditif konsisten antarlevel wilayah, skenario identik memberi delta nol, horizon simulasi mematuhi umur operasi, dan data hilang tetap memiliki alasan.
- Uji ekspor dan reproduksi dari run yang sama. Laporkan kinerja benchmark/backtest atau bukti bahwa fallback dipakai. Jalankan build dan tes end-to-end. Serahkan URL localhost, commit/diff, status REV-01–REV-06, bukti pengujian, contoh run dan kesenjangan data yang berpengaruh pada keputusan Pemda.
