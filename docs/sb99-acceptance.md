# SB-99 · Acceptance Sandbox Kabupaten Kendal

Sandbox berjalan pada [UI lokal](http://127.0.0.1:3040/) dan [health API](http://127.0.0.1:3041/health). Kode yang dijalankan `a3bc990cd4abb2b68cfbf4b73106421a126b90d2`. Snapshot `synth-kendal-v1`, seed `20261203`, kalender 2026–2061 dan IDR riil harga 2026. Semua hasil model ini memakai fixture sintetis.

Baseline Git gelombang 1 `f60d8773d933a99eae20510c74b74e672727ea74`. Baseline gelombang 2 `1e018aacfec375b32f91789cd475186970ec58bb`. Kandidat yang dibaca SB-90 `8971e4b9da7c554c1db87cadfce110be9baf9d6c`. Riwayat dispatch dan integrasi ada pada [koordinasi](coordination.md). Tindakan atas 10 temuan tercatat pada [review SB-90](sb90-review.md).

## Bukti eksekusi

| Pemeriksaan | Hasil |
|---|---|
| Python engine, kontrak, layanan, lisensi dan recovery | 176 tes lulus. Uji recovery membuka SQLite yang berisi klaim aktif, memagari klaim lama, dan menjalankan ulang input yang dipatok. |
| TypeScript dan Next produksi | Pemeriksaan tipe dan build lulus. UI memverifikasi API lewat proxy same-origin. |
| Chromium dengan fixture | 10 tes lulus pada desktop dan 390 px, termasuk akses keyboard, fokus pada kesalahan, pemeriksaan axe, grafik dan tabel, hasil parsial, retry, dan perbandingan satu opsi. |
| Chromium pada layanan nyata | 2 tes lulus pada desktop dan 390 px, termasuk model card, rekonsiliasi NPV terhadap JSON, tiga tautan ekspor, dan unduhan JSON. |
| Acceptance live dan replay | 8 tes lulus. Replay memakai store SQLite baru di port 3141 dan menghasilkan paket dengan serialisasi kanonis yang sama. |
| Audit referensi baca-saja | SHA FS dan hash tujuh berkas acuan cocok. Listener Atlas 3020 tetap PID 17136. |

Bukti lokal ada di `.evidence/`. Log akhir `sb99-python.log`, `sb99-typecheck.log`, `sb99-build.log`, `sb99-chromium-mock.log`, `sb99-chromium-live.log`, dan `sb99-reference-check.json`. Tangkapan dan unduhan Chromium tersedia di `sb99-ui-live/`. Bukti acceptance API berada pada `sb99-a3bc990/`, termasuk keluaran JSON, CSV, HTML, log, dan metadata replay. Hash hasil yang sama di kedua store adalah `86b14e6dfb11cb6474c6939ec665e5681f3f00214a6ed7ec6b8cdaa5122df638`.

## Rekonsiliasi numerik dan runtime

- Jangkar finansial `−100, +60, +60` pada diskonto 10% menghasilkan NPV **4,132231** dan IRR **13,066239%**. Komitmen awal 70 menyisakan gap awal **30**. DSCR tanpa layanan utang berstatus tidak berlaku dan IRR nonunik memiliki status kosong beralasan.
- Jangkar Type I menghasilkan **100 dan 100** pada dua sektor, dampak langsung **120**, tidak langsung **80**, dan NTB **70**. Jangkar emisi menghasilkan **40 tCO₂e** pada proyek, **30 tCO₂e** pada pembanding, dan selisih **+10 tCO₂e**. Jangkar pemindahan kargo merekonsiliasi **325 TEU dan 650 ton** dengan **Rp264.875.000** pada pendapatan serta pengalihan putaran pertama.
- Run enam versi `run-27ef6915facae63ce9737494dbccc181fcbb3c86652d1e862b264f81bb7a2859` berstatus `partial` dan menghasilkan **17.199 baris CSV** yang cocok dengan JSON kanonis. Kontribusi NPV menjumlah ke FNPV Program pada toleransi kontrak. NPV inkremental PH3 sama dengan selisih Program dan PH1+2 pada jalur kedalaman sepadan. Porsi keruk residual pada fixture adalah 800.000 m³ di PH3 jalur −12 dan 0 m³ di PH3 jalur −14.
- Run pembanding identik `run-d6160c0f854bdf6d8ba75fc6e6e9cc5ac93cfc434fbbff2acb310f1cbd5cd927` menghasilkan delta nol pada nilai yang dapat dihitung dan mempertahankan nilai kosong pada bukti yang belum tersedia. Ekspor run ini tersimpan sebagai `sb99-a3bc990/identical-comparison.json`.
- Pada perangkat AMD Ryzen 7 7435HS, submit pertama sampai pembacaan hasil, saat antrean preview juga melayani uji Chromium, memerlukan **127,98 detik** dan submit duplikat serta pembacaan ulang **0,266 detik**. JSON berukuran **11.526.759 byte**. Simulasi memakai 32 penarikan dan korelasi laten −0,25 untuk biaya modal dan permintaan, dengan sensitivitas terarah tersendiri.

## Gate A1–A6

- **A1** · Satu baseline dan lima alternatif tersedia dalam kalender yang sepadan, dengan jadwal aktual dan kedua kedalaman.
- **A2** · Jangkar finansial, kontribusi, inkremental, IRR ambigu, DSCR kasus tanpa utang dan gap sesudah komitmen teruji.
- **A3** · Jangkar Type I, emisi, pengalihan dan rekonsiliasi geografi lulus. Indikator dengan bukti kosong tampil beralasan.
- **A4** · Cutoff, revisi, fallback, seed, cakupan simulasi, dan pernyataan keputusan bersyarat teruji.
- **A5** · Alur usulan hingga ekspor lulus pada Chromium desktop dan 390 px. Uji browser nyata mencocokkan NPV tampilan dengan nilai JSON.
- **A6** · Deduplikasi, izin, pemulihan klaim dan replay dengan penyimpanan kosong lulus. Shell preview menolak worktree yang memiliki perubahan lokal.

## Status persyaratan

| ID | Status dan celah data |
|---|---|
| R01 | Alur usulan, klon, riwayat versi, perubahan asumsi, dan kesalahan per bidang terverifikasi. Konfigurasi demo memuat satu proyek. |
| R02 | Enam jalur dibandingkan pada basis yang sama, dengan ledger aset/kargo dan kedalaman yang dapat diaudit. Pemeriksaan ambang PH3 tersedia, sedangkan jadwal kasus Program ditentukan di skenario. |
| R03 | Kontrafaktual mempertahankan operasi minimum, rute pengganti dan guncangan bersama. Uji kasus identik, keterlambatan, permintaan, biaya dan kombinasi tersedia. Nilai pesaing dan belanja alternatif masih sintetis. |
| R04 | Arus finansial/ekonomi, kontribusi dan inkremental, NPV dan IRR, BCR, DSCR, gap dan titik impas terverifikasi pada fixture. Biaya, tarif, komitmen dan nilai sisa aktual memerlukan bukti primer. |
| R05 | Tipe I, pengalihan, NTB, upah, kebocoran, serta belanja alternatif teruji. Efek terinduksi masih memerlukan closure rumah tangga. |
| R06 | FTE, cakupan kelompok, dan penahanan sel kecil teruji. Akses nelayan, beban lalu lintas, pendapatan UMKM dan fiskal rinci memerlukan data pasangan yang berizin. |
| R07 | Emisi dan keruk teruji dengan cakupan inventaris eksplisit. Geometri resmi, kualitas air, habitat, paparan pesisir, transportasi luar batas dan efektivitas mitigasi masih memerlukan bukti. |
| R08 | Backtest waktu dan pengujian leakage lulus. Pada seri sintetis TEU, ridge memberi skill 8,4% dan cakupan 90%. Curah memakai tren karena skill ridge di bawah ambang. Validasi antarwilayah dan inferensi kausal masih terbuka. |
| R09 | Kalender, ringkasan 5/10/20/30, stress, ambang dan Monte Carlo berseed tersedia. Sensitivitas finansial menandai kandungan lokal dan pesisir sebagai jalur yang membutuhkan model tersendiri. Cakupan validasi interval jangka panjang belum tersedia. |
| R10 | Jejak metrik, snapshot, hash, versi, kelas bukti dan izin ekspor teruji. Katalog sumber produksi menunggu persetujuan lisensi dan verifikasi sumber primer. |
| R11 | Lima layar, Chromium desktop dan 390 px, ekspor JSON/CSV/HTML, serta status parsial dan retry lulus secara teknis. Peta aktual menunggu layer berizin. |
| R12 | Lima keputusan bersyarat, hambatan izin, penanggung dan status biaya mitigasi tersedia. Penilaian berbasis bukti aktual memerlukan masukan serta penelaahan studi. |

Untuk membangun, menguji, dan membuka ulang hasil, lihat [operasi lokal](operations.md).
