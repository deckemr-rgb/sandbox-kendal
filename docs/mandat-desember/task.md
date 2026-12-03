# Prompt 2 — Eksekusi paralel dan arahan teknis semua agen di Synara ADE

## Perintah koordinator siap tempel

Buka proyek Git E:/sandbox-kendal di Synara ADE. Buat satu task koordinator dan tempel blok ini.

~~~text
Anda koordinator implementasi Sandbox Kendal. Baca requirement.md, design.md dan task.md di E:/fs-pelabuhan-kendal/prompt-sandbox-kendal. Jalankan SB-00, Gelombang 1 dan 2 pada worktree terpisah, SB-90 untuk review independen, lalu SB-99 untuk integrasi dan verifikasi. Gunakan Agent Gateway Synara atau task top-level manual sesuai ketersediaan. Dashboard / membuka kondisi Kendal per 30 November 2026 dalam 3D. Program Pelabuhan Kendal satu-satunya contoh aktif. Gunakan paket Atlas/FS secara baca-saja dan jaga kemampuan membuka run historis. Serahkan hasil gabungan yang diuji di localhost:3040, beserta bukti dan batas data.
~~~

Gunakan Superpowers untuk pembagian tugas independen, pengujian terarah, review dan verifikasi. Status teknis Sandbox dan gerbang kajian resmi mengikuti otoritas masing-masing.

## SB-00 · Koordinator dan kontrak bersama

1. Baca AGENTS.md yang berlaku dan tiga prompt. Periksa docs/rev-contract.md, docs/rev-geography.md, docs/rev-acceptance.md dan docs/rev-api.md di Sandbox. Rekam branch, SHA, diff, file belum terlacak, endpoint /, /pelabuhan, health, /api/v2/county/metadata, serta Atlas :3020. Inventaris manifest 3D, arsip model dan izin baca. Uji satu run lama agar perubahan punya tolok ukur.
2. Bekukan basis kerja yang memuat perubahan pengguna yang diperlukan. Hindari reset, checkout paksa, dan pengabaian diam-diam file untracked. Siapkan checkpoint lokal yang dapat ditinjau jika perlu. Pakai satu SHA per gelombang; catat cwd dan base SHA setiap writer. Worktree, cache, environment, database tes, node modules dan keluaran di E:. Silangkan dependensi lewat pemasangan yang terkunci dan penyimpanan yang sudah tersedia. Gunakan PowerShell.
3. Bekukan kontrak input/hasil dan fixture bersama sesuai design.md. Tentukan schema snapshot as-of, id fase/aset/kargo/wilayah, katalog metrik, geometri patch, API envelope, status, ownership, harga/datum/satuan, toleransi angka, fixtures dan port uji. Catat field API lama yang harus dipertahankan dan desain migrasi bila perlu.
4. Tetapkan glob aktual per agen dan satu pemilik setiap file. Koordinator memegang branch integrasi, wiring lintas modul, kontrak yang sudah beku, shared config dan lockfile. Perubahan silang diajukan ke koordinator. Berikan sumber absolut ketiga prompt, fixture, SHA, cwd, area tulis dan perintah uji yang benar kepada tiap agen. Exit setelah baseline, smoke dan worktree terverifikasi.

## Gelombang dan peta peran

| Gelombang | Task terpisah dari satu SHA | Relasi dengan peran sebelumnya |
|---|---|---|
| 1 | SB-11 Data dan bukti, SB-12 Finansial/CBA, SB-21 Forecast dan ledger, REV-C Geografi dan 3D | REV-A menangani bukti/kontrak. REV-B menjalankan model dengan kepemilikan terpisah. REV-C mengurus peta dan editor. |
| 2 | SB-13 Ekonomi/sosial, SB-14 Lingkungan/risiko, SB-22 API/ekspor, SB-23 UX dan Chromium | SB-13/14 mengikuti ledger wave 1. SB-22 menjalankan REV-A layanan dan memakai stub jika perlu. SB-23 menjalankan REV-D lewat fixture yang sama. |
| Review | SB-90 / REV Review independen baca-saja | Reviewer menilai SHA gabungan. Temuan diperbaiki pemilik modul atau koordinator. |
| Integrasi akhir | SB-99 Koordinator | Periksa model, peta dan API gabungan, lalu verifikasi preview lokal. |

Review dan gabungkan Gelombang 1 sebelum menurunkan base SHA Gelombang 2. Tentukan urutan cherry-pick/merge berdasarkan dependensi aktual, misalnya ingest, ledger, model finansial, peta, modul dampak, layanan dan UI. Jika batas concurrency provider lebih kecil, jalankan task independen sesuai slot. Riwayat chat diperlakukan sebagai referensi peran. Gunakan kode, commit, tes, dan artefak yang sudah ada sebagai bukti kemajuan.

## Petunjuk teknis tiap agen

### SB-11 / REV-A Data dan bukti

- **Path.** Loader, validasi data, fixture ingest dan dokumen provenance. Gunakan engine/src/kendal/data/ atau direktori eksklusif sesuai SB-00. Snapshot geografi kanonis dikerjakan REV-C.
- **Input dan pekerjaan.** Inventaris Atlas, BIG, OSM/Overture, BPS/Podes, Bappenas, lingkungan, RDTR dan aset lokal. Simpan ID, versi, observasi/publikasi/akses, resolusi, izin, skala dan hash. Cek cutoff 30 November. Sumber Desember yang dipakai untuk konteks tambahan atau model proyek punya tanggal sendiri. Normalisasi unit, audit coverage dan duplikasi, dan simpan versi yang berlawanan berikut alasannya. Gunakan data berizin dan jangan menebak ketersediaan observasi.
- **Hasil dan uji.** BaselineSnapshot, manifest, loader, daftar izin/kekurangan. Uji kapan data sebelum/sesudah cutoff tampil, tanggal tidak diketahui, perubahan hash, null, lisensi terbatas, ID duplikat, dan resolusi yang kurang. **K01, K02, K12.**

### SB-12 / REV-B Finansial dan CBA

- **Path.** Modul finansial/CBA, adaptor FS, tes dan dokumen khusus seperti engine/src/kendal/finance/. Jangan edit ledger SB-21.
- **Input dan pekerjaan.** Baca workbook, buku asumsi, teknis-pasar.json, ekonomi-kelembagaan.json, sensitivitas.json dari arsip Atlas, FS dan hasil kanonis. Hubungkan hasil ke file/sheet/sel atau seri dan hash. Hitung atau impor FNPV/FIRR Program, equity, ENPV/EIRR/BCR, NPV tahap, inkremental, gap dan DSCR bila bukti memungkinkan. Rekonsiliasi jadwal, harga nominal/riil, opsi −12/−14, pendalaman sisa, aset bersama, fiskal dan asumsi kelembagaan sesuai buku FS. Selisih hitung harus dijelaskan lewat register rekonsiliasi. Tahan rekalkulasi yang kehilangan input penting dan tampilkan status impor bila relevan.
- **Hasil dan uji.** ProjectCostSnapshot dan adaptor finansial berjejak. Uji fixture NPV/IRR/gap, IRR ambigu, jadwal pencairan, shared asset, tahap tanpa pengeluaran ganda, perpindahan kargo dan arus proyek/ekuitas/publik. **K04, K06, K07, K10.**

### SB-21 / REV-B Prakiraan dan ledger aktivitas

- **Path.** Forecast, demand dan activity, misalnya engine/src/kendal/forecast/ dan engine/src/kendal/activity/. Jaga batas modul kapital dan dampak.
- **Input dan pekerjaan.** Pakai jadwal, kapasitas, opsi kedalaman, trafik historis fasilitas yang tepat, asal-tujuan, pembanding dan bukti kargo. Bangun ledger aktivitas dengan ID, jadwal/ramp-up, kapasitas, ruting, relokasi, ritase, volume keruk dan trigger Tahap 3. Catat pasar Tanjung Emas/Batang bila didukung data. Uji benchmark, rolling-origin, bias, leakage tanggal rilis, uncertainty dan fallback bila pelatihan tidak layak.
- **Hasil dan uji.** ActivityRow tahunan, model card dan indikator kapasitas/bukti. Uji data masa depan, skenario identik, relokasi kargo, pembatas kapasitas, demand shock, dan proyeksi melewati umur aset. **K04, K06, K08, K10.**

### REV-C Geografi, editor tapak dan 3D

- **Path.** Map/terrain/asset routes, adaptor geografi, editor bentuk dan tes peta, misalnya web/app/kabupaten/map*.tsx, terrain.ts dan web/app/wilayah-data/. API keputusan dan dashboard utama milik A/D. Koordinasikan dependency melalui koordinator.
- **Input dan pekerjaan.** Baca manifest Atlas, GLB/LOD/vegetasi, BIG, PMTiles, OSM/POI dan geometri yang haknya jelas. Adaptasi pola Open City Planner untuk search/select/draw dan metode UrbanPy/URSA pada produk yang sama. Bangun indeks fitur viewport/kategori, rekonsiliasi 20/286, pencarian dan panel objek, editor poligon/import, patch tambah/ubah/hapus yang versioned, dan before/after yang menyinkronkan kamera dan tahun. Bedakan datum LWS vs elevasi. Uji range/cancellation, keamanan path dan fallback 2D.
- **Hasil dan uji.** Map contract, editor, peta aksesibel dan audit sampel. Uji geometri rusak, feature lintas batas, POI kosong, fitur fase akan datang, peta no-WebGL, Atlas unavailable, LOD dan provenance. **K01–K03, K06, K09, K11.**

### SB-13 / REV-B Ekonomi wilayah, sosial dan trickle-down

- **Path.** engine/src/kendal/regional/ atau modul eksklusifnya, tes dan dokumen. Konsumsi dataset SB-11 serta ledger SB-21 melalui kontrak.
- **Input dan pekerjaan.** Gunakan BPS PDRB/I-O/IRIO, porsi pengadaan berlokasi, FTE, gaji, perpindahan kegiatan dan skenario dana publik alternatif. Hitung dampak langsung/tidak langsung Tipe I, nilai tambah dan kebocoran, fiskal per penerima, FTE proyek vs operasi dan distribusi pelanggan/pemasok/warga. Sertakan efek induced jika closure tersedia. Gunakan bobot spasial yang dapat dipertanggungjawabkan. Tampilkan residu tanpa data dan batas denominator.
- **Hasil dan uji.** Modul rekonsiliasi Kendal/Jateng/luar, rincian penerima dan gap. Uji matriks 2×2, additivity, perpindahan kargo, kebocoran, induced absen dan status null. **K06, K08, K10, K12.**

### SB-14 / REV-B Lingkungan, mobilitas dan risiko

- **Path.** engine/src/kendal/environment/, engine/src/kendal/risk/ dan tes/dokumen eksklusif. Baca indeks REV-C dan ledger SB-21 melalui kontrak.
- **Input dan pekerjaan.** Inventaris pengerukan, alat/kapal/truk, faktor emisi, tutupan/perubahan lahan, air, energi, limbah, drainase, lingkungan pesisir dan jaringan akses. Bedakan bahaya eksisting, paparan, dampak inkremental dan risiko residual. Tampilkan status air/banjir/habitat saat input yang sesuai belum tersedia. Uji sensitivitas, guncangan bersama, interval atau rentang dan penghitungan biaya mitigasi satu kali.
- **Hasil dan uji.** MetricPoint sumber/penerima/aktivitas, risiko, mobilitas, mitigasi dan gap. Uji angka emisi, overlay dan CRS/datum, hubungan kedalaman/keruk, peta tanpa input, seed/replikasi dan gap. **K06, K09, K10, K12.**

### SB-22 / REV-A API, persistensi, replay dan ekspor

- **Path.** service/county*, endpoint tambahan yang disetujui, tes service dan dokumen API. Koordinator memegang registry/blok integrasi router jika dipakai bersama.
- **Input dan pekerjaan.** Layani snapshot status quo, manifest, query fitur, simpan skenario dan perubahan geometri, comparison, run, context, replay, serta ekspor. Pertahankan /api/v1, /api/v2/county dan pembaca deep link historis. Patok ID/hashes, versi model, geografi, dua snapshot dan seed. Gunakan penyimpanan atomik, idempotency, retry/restart, partial dan error envelope. Batasi payload dan eksposur artefak. Escape HTML dan sanitasi formula CSV. Pakai fixture untuk modul yang masih dikerjakan.
- **Hasil dan uji.** Endpoint dan contoh request/response, diff dan tes API deduplikasi, input invalid, concurrent, replay lama, checksum, bukti akses terbatas dan paritas JSON/CSV/HTML. **K01, K05, K06, K11, K12.**

### SB-23 / REV-D Dashboard, kebijakan dan Chromium

- **Path.** halaman dashboard, wizard, result, panel kebijakan, CSS, tes UI dan dokumen UX. Integrasikan peta lewat kontrak REV-C dan data lewat SB-22.
- **Input dan pekerjaan.** Tampilkan kondisi 30 November pada root, peta 3D dominan, layer/sidebar/KPI/kurva, detail objek dan fallback tabel. Adaptasi fungsi dari referensi ORION dan SmartHR dengan tampilan orisinal Kendal. Pelabuhan satu-satunya contoh aktif, form pra-isi dengan bukti, delapan kelompok input, perubahan fase/kedalaman, simpan dan klon. Tampilkan before/after, dunia yang berubah per tahun, panel siapa-kena-dampak, mitigasi, gap, serta sumber. Browser membaca hasil tersimpan.
- **Hasil dan uji.** End-to-end form → simulasi → peta/tabel → kebijakan → bukti/ekspor. Uji desktop/390 px, keyboard/fokus, view error/partial, nilai kosong dan nol, pengembalian keadaan, deep link lama dan drill-down desa/POI. **K01, K03, K05–K12.**

### SB-90 / REV Review independen baca-saja

Mulai dari SHA gabungan. Tinjau diff, hasil tes dan artefak nyata. Periksa semua K01–K12, termasuk cutoff, versi data/model, kewajiban lisensi, kebocoran data, datum, alokasi ganda, ledger, IRR, pemindahan muatan, bukti paparan, ketidakpastian, aksesibilitas, replay dan klaim Pemda. Laporkan temuan dengan prioritas, path/baris, reproduksi dan dampak keputusan. Koordinator mengirim perbaikan ke pemilik atau mengerjakannya sendiri lalu meminta verifikasi ulang.

### SB-99 Koordinator integrasi dan kelulusan lokal

1. Cek perubahan sejawat dan jalankan build serta unit, service, acceptance dan browser di checkout gabungan. Rekonsiliasikan output Atlas/FS dan fixture hitung tangan. Uji default root dan run historis, snapshot cutoff, peta desktop/390 px serta Atlas/WebGL gagal.
2. Jalankan Pelabuhan Kendal tanpa proyek, Aktivasi, Tahap 2 −12/−14, Program 1–3 di kedua jalur, mitigasi/tekanan. Uji editor dan transisi fase 3D, formulir terisi sumber, kebijakan, cakupan, angka per desa, alokasi, gap, replay dan ekspor. Contoh aktif berjumlah satu.
3. Hasilkan bukti berupa perintah/test logs, SHA, run ID, source manifest dan status per K01–K12. Lampirkan tangkapan peta, kondisi input dan responsif. Catat angka impor, rekalkulasi, perhitungan belum bisa, dan keterbatasan kepastian. Saat bekas preview Sandbox di 3040 perlu diganti, verifikasi proses pemilik, start/restart yang berwenang, lalu smoke. Jangan mengganggu Atlas :3020.
4. Serahkan URL, commit/diff, metode dan file proyek, lokasi bukti, ID run, status coverage, pekerjaan tersisa dan status gerbang resmi yang benar. Selesaikan pemeriksaan sebelum menyatakan berfungsi.

## Tool Synara dan template anak

Gunakan synara_context, synara_capabilities dan pemeriksaan task/proyek yang tersedia. Untuk batch pakai synara_create_threads, untuk reviewer tunggal synara_create_thread. Pakai requestId stabil per baseline/gelombang dan synara_wait_for_threads untuk menunggu. Timeout tidak berarti child gagal. Baca task dan diff sebelum mencoba ulang. Jika Agent Gateway absen, operator membuat task top-level terpisah untuk setiap baris peran dan memilih worktree SHA yang terbukti di drive E:. Jangan menyamakan child chat bawaan dengan worktree terisolasi.

~~~text
Kerjakan [ID] pada worktree Sandbox [PATH], basis [SHA]. Baca requirement.md, design.md dan task.md di E:/fs-pelabuhan-kendal/prompt-sandbox-kendal. Jalankan bagian [ID] dan kriteria K terkait. Edit hanya [PATH MILIK]. Ajukan perubahan lintas kontrak ke koordinator. Gunakan PowerShell, fixture yang dipatok dan akses baca untuk FS/Atlas. Jalankan [TES FOKUS] lalu kirim diff/commit path eksplisit, bukti uji, asumsi, gap dan catatan integrasi.
~~~

Verifikasi runner aktual, cache dan port sebelum menjalankan. Regresi lama wajib diperiksa.

~~~powershell
Set-Location E:/sandbox-kendal
. ./scripts/enter-env.ps1
git diff --check
& ./.venv/Scripts/python.exe -m pytest engine/tests tests/service tests/acceptance
npm.cmd --prefix web run check
npm.cmd --prefix web run build
./scripts/acceptance.ps1 -County
$env:SANDBOX_WEB_TEST_URL = 'http://127.0.0.1:3040'
npm.cmd --prefix web run test:e2e
~~~

[Synara Agent Gateway](https://www.trysynara.com/docs/workflows/agent-gateway) · [Agen paralel](https://www.trysynara.com/docs/workflows/parallel-agents) · [Worktree](https://www.trysynara.com/docs/workflows/worktrees)
