# Penerimaan teknis Sandbox Investasi Kabupaten Kendal

Preview produksi [dashboard Kabupaten](http://127.0.0.1:3040/), [studi kasus pelabuhan](http://127.0.0.1:3040/pelabuhan) dan [kesehatan API](http://127.0.0.1:3041/health) melayani commit kode `4cc515d367f298cd92b531da04cf2a2e1b32956b`. Penerimaan ini berlaku untuk prototipe lokal dan contoh sintetis. Persetujuan pemilik dan validasi studi aktual berada di luar verifikasi ini.

## Cakupan revisi

| ID | Fungsi yang diperiksa | Batas bukti |
|---|---|---|
| REV-01 | Wizard menyimpan usulan berversi, memilih tapak desa/kelurahan, menyimpan kondisi tanpa proyek, mengklon serta mengedit kasus rencana dan tekanan. Manfaat alternatif publik dapat berlanjut dengan nilai dan jadwal sendiri. Versi lama dapat dibuka persis. | Angka pengusul memerlukan verifikasi sumber. |
| REV-02 | 20 kecamatan dan 286 desa/kelurahan cocok dengan indeks BIG lokal. PMTiles dilayani dengan rentang byte. Browser membuktikan fragmen Masjid Agung dan vegetasi 3D. Drill-down, penanda tapak, legenda, pemulihan fokus dan fallback 2D diuji di desktop dan 390 px. | Cakupan model meliputi dua landmark dan sampel kanopi. Ubin bangunan meshopt/KTX2, GLB OSM2World drape, izin publikasi BIG dan GPU perangkat fisik belum terverifikasi. |
| REV-03 | Empat dimensi memakai seri delta tersimpan. Total wilayah direkonsiliasi dengan pos belum teralokasi. Kebocoran pemasok tercatat di luar Kendal. Efek yang belum terukur membawa status dan alasan. | Bobot manfaat memakai proksi radius antarsentroid. Data komuter, pemasok, profil penerima, air, banjir, habitat dan dampak terinduksi masih diperlukan. |
| REV-04 | NPV, IRR, kurva kas, gap dan tahun defisit disertai sensitivitas CAPEX, jadwal dan permintaan. Panel Pemda memuat ambang analitis, syarat, instansi verifikasi dan pemantauan. | Rupiah riil 2026. Arus kas sebelum pendanaan belum meliputi pajak, modal kerja, nilai sisa, biaya utang atau kas intratahun. |
| REV-05 | Seri tahunan dan horizon 5/10/20/30 mengikuti kalender dan umur operasi. Model struktural memakai rentang 75%–125% pengali permintaan opsi, dibatasi maksimum 3. | Seri riwayat sektor lokal yang relevan dan berizin belum tersedia. Benchmark dan backtest tercatat belum berjalan. Rentang bersifat deterministik. |
| REV-06 | Run immutable, konteks geografi dan katalog, sitasi per angka, JSON, CSV, HTML, serta replay memakai ID yang sama. Dua kasus dapat direproduksi dengan paket identik pada basis data baru. | Observasi memerlukan sumber yang terdaftar dan bukti yang sah. Demo dan deklarasi asumsi memiliki kelas bukti tersendiri. |

## Hasil contoh sintetis

NPV dan gap dalam Rp miliar pada harga riil 2026. Kedua kasus tetap berstatus `partial` karena beberapa dampak memerlukan bukti tambahan.

| Kasus | NPV rencana dan tekanan | Gap rencana dan tekanan | Tahun gap |
|---|---:|---:|---:|
| [Kopi Sukorejo](http://127.0.0.1:3040/?run=county-21598049b2b289abbcc780540f993ef94c521647ce1e6292039103fc47a47d87) | 40,08 / −45,87 | 25,00 / 47,50 | 2027 |
| [Energi surya Plantaran](http://127.0.0.1:3040/?run=county-061c68984736cf60b26b80e96080e863ec03754d81e10838dcad0be5ee17912c) | 12,55 / −35,09 | 13,00 / 29,25 | 2027 |

- Kopi `county-21598049b2b289abbcc780540f993ef94c521647ce1e6292039103fc47a47d87` · hash hasil `9a0da00f3df0361b2608e7f2652f9dedf1312a400c6c96d9dffa96c09b6093fc`. [Manifest dan angka](../.evidence/rev-release-api/kopi-sukorejo-audit.json)
- Energi `county-061c68984736cf60b26b80e96080e863ec03754d81e10838dcad0be5ee17912c` · hash hasil `53e9f6ca961f0b1012bfb0b197357a2cee004e2c47cb8fac2368db36bbee80fd`. [Manifest dan angka](../.evidence/rev-release-api/energi-plantaran-audit.json)

Fixture hitung tangan menghasilkan arus −100, +60, +60 rupiah, NPV Rp4,1322314 dan IRR 13,0662386%. Kebutuhan dana Rp100 dengan gap Rp30 pada 2026. Emisi opsi 40 dan pembanding 30 tCO₂e memberi delta +10 tCO₂e. Nilai tambah pemasok Rp10. Skenario identik memberi delta nol pada metrik terukur. Uji juga memeriksa null beralasan, stok FTE, dan horizon yang berhenti pada umur aset.

## Bukti dan reproduksi

- Build produksi dan TypeScript lulus. Suite Python meluluskan 220 tes, dengan satu peringatan deprecasi Starlette/AnyIO. [Build](../.evidence/rev-release-build.log) · [Python](../.evidence/rev-release-python.log)
- Sandbox Kabupaten lulus 10 kasus browser pada preview produksi, serta 8 kasus wizard, aksesibilitas dan fallback dengan fixture. Instance Atlas kosong lulus 4 kasus indeks dan fallback. Chromium memakai SwiftShader. Bukti 3D mencakup pemeriksaan fragmen dan pembatalan permintaan rentang sebelum tes baca ulang. [Browser](../.evidence/rev-release-browser.log) · [Fixture](../.evidence/rev-final-mock.log) · [Atlas kosong](../.evidence/rev-release-fallback.log)
- Studi kasus pelabuhan mencapai batas polling pada desktop saat komputasi awal pada putaran gabungan. Uji terisolasi lulus pada desktop dan 390 px. Pengujian v1 sekarang mengikuti tombol **Periksa status lagi** bila penghentian polling terjadi. [Uji v1](../.evidence/rev-release-port.log)
- Tampilan desktop dan 390 px berasal dari preview final. [Kabupaten desktop](../.evidence/rev-release-proof/kabupaten-kopi-desktop.png) · [Desa Sukorejo 390 px](../.evidence/rev-release-proof/kabupaten-kopi-390.png) · [Atlas 3D desktop](../.evidence/rev-release-proof/atlas-3d-desktop.png) · [Atlas 3D 390 px](../.evidence/rev-release-proof/atlas-3d-390.png)

`.evidence/rev-release-api` memuat log 6/6 tes live, manifest kedua contoh, hash ekspor, JSON dan CSV gzip, HTML siap cetak, serta basis data replay terpisah. Setiap CSV berisi 171.964 baris dengan ukuran sebelum gzip sekitar 96–98 MB. Artefak gzip mempertahankan byte ekspor saat diekstrak. [Log API](../.evidence/rev-release-api/pytest-acceptance.log)

Untuk memeriksa preview aktif, jalankan PowerShell berikut dari Sandbox.

~~~powershell
Set-Location E:/sandbox-kendal
. .\scripts\enter-env.ps1
.\scripts\acceptance.ps1 -County
$env:SANDBOX_WEB_TEST_URL='http://127.0.0.1:3040'
npm.cmd --prefix web run test:e2e
~~~

Untuk membangun ulang saat port 3040 dan 3041 kosong, jalankan `npm.cmd --prefix web run build` lalu `.\scripts\preview.ps1`. Panduan setup dari checkout baru ada di [operasi lokal](operations.md). Untuk mengulang kondisi Atlas hilang, arahkan `SANDBOX_ATLAS_ROOT` ke path E: yang tidak ada dan jalankan UI produksi terpisah pada 3042 dengan API 3041 tetap aktif. Jalankan `county-map.spec.ts` dengan filter `missing Atlas|snapshot joins` dan URL uji 3042.

Checkout FS dan 12 file referensi FS/Atlas diperiksa dengan hash. Port Atlas 3020 tetap pada proses yang sama. Pekerjaan tersimpan secara lokal. [Audit koordinasi](rev-coordination.md) · [Penutupan review independen](rev-review.md)
