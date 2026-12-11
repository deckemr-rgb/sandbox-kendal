# Log loop pengembangan paket PRD Sandbox Kendal

Metode: setiap putaran = (1) peninjau independen paralel yang baca-saja, masing-masing satu dimensi; (2) triase, dengan klaim penting diverifikasi sendiri terhadap berkas atau kode sebelum diterapkan; (3) perbaikan pada lima dokumen; (4) catatan di berkas ini.

Dimensi peninjau: A kelengkapan dan ketertelusuran terhadap sumber, B konsistensi internal dan kebisaan-dieksekusi, C kecocokan dengan kode repo, D realisme dan legalitas sumber data.

Berhenti bila putaran menghasilkan nol temuan “penting” dari semua dimensi, atau setelah putaran ke-4, mana yang lebih dulu. Temuan yang butuh keputusan pemilik dicatat di bagian “Keputusan untuk pemilik”, tidak diputuskan sendiri.

## Putaran 1 • 11 Desember 2026

Status: peninjau A, B, D selesai dan temuannya diterapkan. Peninjau C selesai.

**D (sumber data):** 4 temuan penting, semua diterapkan: tidak ada ekstrak Geofabrik per provinsi (hanya Java); portal Satu Data Kendal melarang `/api/` dan meminta jeda 10 detik tanpa lisensi tertulis (status `referensi_saja`); sumber berakun diberi status `perlu_akun`; domain SIRUP diperbarui. Bagian 3.7 (permintaan ke OPD) ditambahkan.

**A (ketertelusuran):** 4 temuan penting, diterapkan: jalur penghematan pengguna diturunkan dari hasil Sistem 1 (bukan masukan analis); lima uji audit dipecah menjadi otomatis (2, 3, 4) dan manusia (1, 5); K18 baru (backtest, ablasi, audit 15 zona, kalibrasi interval); K19 baru (uji Pelabuhan Kendal). Temuan sedang juga diterapkan: F-HOUSE diperbaiki (18 rumah tangga, unit ganda, kapasitas kurang), `consequence_if_delayed` dan F-PRIO, tabel kegagalan per keluarga, langkah pelatihan yang terpangkas, peran dan koreksi warga, bawaan `usulan` dengan `agreed_by` kosong, metrik kebocoran dan tahun-orang, F-PORT.

**B (konsistensi):** 6 temuan penting, diterapkan: spesifikasi dirujuk lewat path absolut karena belum terlacak; kontradiksi K07 (tepat di batas = DAHULUKAN_A) dibereskan; kepemilikan path dirapikan (kerangka KS-10, manifes, KS-27, KS-34, `page.tsx`, API tambahan); batas laju lintas proses dengan berkas kunci; skema API dan fixture respons dibekukan di KS-00; pustaka dijadwalkan di KS-00. Juga: ID acceptance diganti KA1–KA9 untuk menghindari tabrakan dengan mandat lama, katalog metrik v4 terpisah, port E2E per agen, plan mode hanya sampai rencana KS-00 disetujui.

**C (kecocokan kode):** 5 temuan penting, diterapkan: rute baru dipindah ke `/atlas/simulasi/*` karena gateway hanya meneruskan awalan yang terdaftar; handoff diarahkan ke portofolio/county (proposal v3 hanya pelabuhan); snapshot memakai `BaselineSnapshot` yang diperluas geografinya; bentrok kebijakan lisensi ODbL dicatat sebagai keputusan pemilik; tabel kemampuan PRD bagian 0 diperbarui karena indeks REV-C, routing Dijkstra, alokasi kapasitas, `Decision` dan editor tapak sudah ada. Temuan sedang: katalog metrik v4 terpisah, sidik replay v3, tanda tangan modul Sistem 1, kosakata kontrak v1, penyimpanan append-only, pustaka dikurangi ke scipy dan pypdf, data mentah lokal diperiksa dulu, nama tes unik, port terlarang.

## Keputusan untuk pemilik

1. **Lisensi ekspor OSM dan batas BIG.** Kebijakan kode saat ini memblokir ekspor turunan ODbL dan batas BIG berstatus izin belum diverifikasi. Paket menahan lapisan mentah dari ekspor sampai Anda memutuskan (atribusi lalu izinkan, atau tetap tahan).
2. **Perluasan proposal v3.** Handoff diarahkan ke portofolio atau county karena proposal v3 hanya menerima pelabuhan. Memperluas v3 ke fasilitas umum dikeluarkan dari lingkup. Putuskan bila Anda ingin itu ditambahkan.
3. **Identitas pengguna.** Layanan lokal belum punya identitas, jadi peran hanya label sesi untuk MVP. Kontrol akses sungguhan memerlukan keputusan pemilik.
4. **Commit spesifikasi.** Folder `docs/prd-sandbox-kendal/` belum terlacak. Agen menaruhnya dengan path absolut. Bila ingin worktree membawa salinan, commit folder itu atas persetujuan Anda.
5. **Pelindungan data pribadi.** Apakah pemda bertindak sebagai pengendali data dan apakah penilaian dampak (DPIA) diperlukan menurut UU 27/2022 dan peraturan pelaksananya (teks resmi belum diverifikasi). Paket sudah menambah pemindai PII, anonimisasi tercatat dan catatan ringkas, tetapi status hukum bukan keputusan agen.
6. **Allowlist domain dan ODbL.** Pemilik menyetujui daftar domain yang boleh diakses setelah membaca ToS (BPS tidak punya klausul robot tetapi dapat memblokir lalu lintas tak lazim), dan memutuskan perlakuan berbagi-serupa bila inventaris gabungan OSM dipublikasikan.

## Putaran 2 • 11 Desember 2026

Status: peninjau konsistensi silang (R2-A) dan mutu kriteria penerimaan (R2-C) selesai dan diterapkan, peninjau keterlaksanaan terhadap kode (R2-B) selesai dan diterapkan. Putaran 2 menghasilkan temuan penting, jadi putaran 3 dijalankan. Dimensi D (sumber data) tidak diulang karena tidak ada perubahan sumber sejak putaran 1.

**R2-A (konsistensi silang):** nol temuan penting, 8 sedang diterapkan: Gelombang 3 kembali lima penulis (KS-27 pindah ke Gelombang 3b karena K19 bergantung pada KS-34); pemilik K12, F-PORT, F-PRIO dan K10 (laporan selisih versi) ditetapkan; rute UI konsisten di bawah `/atlas/simulasi/*` dan `page.tsx` tidak diubah (komponen `pintu-masuk.tsx` disisipkan koordinator); manifes, rekaman, `tests/acceptance` dan endpoint `/site-comparisons`, `/housing-checks`, `/handoff`, `/metrics` punya pemilik; uji audit 2, 3, 4 didefinisikan; ekspor PDF diganti HTML cetak; KA10 menutup K09, K10, K12, K16, K17; kalimat terpotong diperbaiki.

**R2-C (mutu penerimaan):** 3 temuan penting, diterapkan: larangan perintah git destruktif karena spesifikasi dan riset hanya ada sebagai berkas belum terlacak; semua pengambilan data (termasuk regulasi KS-15) lewat klien KS-10 dengan log permintaan, Opini tidak dijalankan; aturan propagasi data sintetis ke status `illustrative`. Temuan sedang: frasa tak teruji diganti kriteria konkret, F-ACC memakai pecahan eksak, `defaults.json` untuk parameter bawaan, F-PRIO dan F-PORT diberi angka yang dapat dihitung ulang, aturan integritas tes, variabel lingkungan absolut per panggilan, golden hasil pelabuhan di KS-00, strata audit K18.

**R2-B (keterlaksanaan terhadap kode):** 2 temuan penting, diterapkan: nilai env di template salah (`SANDBOX_BPS_PACKAGES` harus ke `hasil-bps/kendal/2021-2025`, `REVC_RUNTIME_DIR` ke `.runtime/dec-revc`, dan `SANDBOX_RUNTIME_DIR` per agen supaya DB hidup pemilik tidak tertulis); `BaselineSnapshot` tidak boleh diubah karena `geography_version` sudah ada dan mengubah `baseline.py` menggeser `manifest_hash` serta mematahkan pin dan hasil pelabuhan. Temuan sedang: sumber graf dan POI adalah JSON REV-C (bukan SQLite) dibaca dengan `ijson`; Dijkstra REV-C itu TypeScript sehingga KS-21 memakai `scipy`; handoff portofolio memakai tabel pendamping v4 karena skema portofolio `extra=forbid`; hasil v4 menanam proyeksi snapshot agar terbuka tanpa Atlas; prosedur replay acceptance diperbaiki (`preview.ps1`, host `127.0.0.1`); pasangan port UI/mock per agen; `tests/contract_v4/` untuk tes merah; unggahan memakai stream mentah karena `python-multipart` tidak ada di lock; `service/v4_store.py` dan `v4_schema.py` ditambahkan; `contract_v4.py` untuk pembuat metrik dan validator.

## Putaran 3 • 11 Desember 2026

Status: R3-A (konsistensi pasca-suntingan) dan R3-C (hukum, privasi, fakta sumber) selesai dan diterapkan. R3-B (simulasi subagen dingin) selesai dan diterapkan. Putaran 3 menghasilkan temuan penting, jadi putaran 4 (terakhir) dijalankan.

Catatan: pada saat putaran ini berjalan, repo sudah memuat commit KS-00 di branch `kendal-v2` (kunci scipy/pypdf, golden pelabuhan, peta kode) dan folder `contracts/kendal/v4/` belum terlacak. Artinya sesi pembangunan mulai memakai paket ini sebelum putaran selesai. Perubahan paket sesudah titik itu perlu dibaca ulang oleh koordinator.

**R3-A:** nol temuan penting, 8 sedang diterapkan. Semua aritmetika fixture benar. Perbaikan: F-PREF dan F-TOL tidak ambigu (cabang DITOLAK ditambahkan, hasil lebih longgar dari TELAAH diganti TELAAH); dasar F-SHEET ditegaskan (bukti bertanda uji, pagu dan rute ada); langkah 4 KS-00 ditulis ulang sebagai daftar; ekspor lembar menyertakan CSV dan endpoint untuk K10, K15, K17; kunci scipy/pypdf diakui sudah ada; `git switch` aman bila branch sudah ada; KS-33 tidak tumpang tindih dengan KS-32; KA10 menutup K03, K06, F-TOL dan `tests/contract_v4`; klaim paralelisme dikoreksi.

**R3-C:** 1 temuan penting, diterapkan: perlindungan data pribadi diperluas (pemindai nilai sebelum penyimpanan mentah, teks bebas, anonimisasi tercatat, catatan UU PDP, sel kecil untuk semua hitungan). Sedang: gerbang inventaris dibedakan dari kelengkapan, penafian tetap pada lembar dan ekspor, allowlist domain dan User-Agent jujur, atribusi ODbL dan Overture, WorldPop dikoreksi (ada struktur umur), IRIO 2020 disebut, Overpass disamakan menjadi satu permintaan.

**R3-B (simulasi agen dingin KS-21, KS-26, KS-12):** 3 temuan penting, diterapkan: KS-21 tidak punya parameter nyata (`defaults.json` kosong), jadi KS-00 mengisi nilai `usulan` bersumber dan sisanya `missing_input` yang dilaporkan apa adanya; allowlist domain tidak punya langkah pembuatan, jadi KS-00 menulis drafnya dan pengguna menyetujui sebelum Gelombang 1; aturan nama berkas tes unik dimasukkan ke template karena nama sama merusak koleksi pytest. Sedang: pengecualian membaca `atlas-kendal-runtime` dan pengubah manifes, `sys.path` untuk `python -I`, path PRD absolut, fixture tambahan F-ACC-2 (layanan tutup, lintas batas, graf, kernel), pemilik D_i, fungsi penurun masukan keputusan, pembagian K17 antara KS-24 dan KS-26, ID aset yang stabil, sumber POI KS-12 dari JSON REV-C, nama modul `contract_v4.py`, User-Agent jujur.

## Putaran 4 • 11 Desember 2026 (terakhir)

**R4-A (konsistensi akhir):** 1 temuan penting, diterapkan: F-SHEET bertentangan dengan urutan aturan (pagu kosong memicu aturan 1, hanya pagu lebih kecil dari biaya memicu aturan 3), dasar fixture ditambah syarat inventaris tervalidasi silang. Sedang: User-Agent jujur di semua dokumen; jalur OSM disatukan (JSON REV-C lokal ditambah Overpass kecil untuk penyangga, Geofabrik hanya bila pemilik menyetujui pembaca PBF); pemilik tes UI `versi*` dan `impor*` serta rute `/atlas/simulasi/versi` dan `/impor`; `Alternative.kind` memuat layanan bergerak dan tambahan kapasitas; urutan KA9 dan KA10; CSV pada ekspor lembar; pemilik `pdp-ringkas.md`. Semua tabel markdown diperiksa kolomnya dan konsisten, semua fixture dihitung ulang dan benar.

**R4-B (koordinator dingin):** 1 temuan penting, diterapkan: koordinator baru wajib membaca ledger, `git log`, `git status` dan `git worktree list` lebih dulu dan melanjutkan pekerjaan KS-00 yang sudah ada (jangan menimpa berkas belum terlacak), prompt pembuka kini memuat persetujuan allowlist sebelum Gelombang 1. Sedang: lokasi tes merah disesuaikan dengan kenyataan (`engine/tests_handcalc_v4/` dan `engine/tests/v4/`); `preview.ps1` memakai port eksplisit 3170 sampai 3173 karena bawaan 3040 sampai 3042 terlarang; `git switch` aman di PowerShell 5.1; golden pelabuhan yang sudah ada diverifikasi, bukan ditimpa; kontradiksi soal Opini dibereskan.

## Penutup loop

Loop berhenti setelah putaran 4 sesuai aturan. Putaran 4 masih menemukan dua hal penting, keduanya sudah diperbaiki tetapi tidak ditinjau ulang. Sisa risiko yang diketahui:
- Ledger `docs/koordinasi-kendal-v2.md` tertinggal dari kondisi repo (KS-10 sudah ada di branch `ks/ks-10`, berkas KS-00 belum terlacak). Ledger milik koordinator dan tidak diubah oleh loop ini.
- `.gitignore` repo belum memuat `.runtime-uji/` (disebut sebagai langkah KS-00).
- Sesi pembangunan yang sudah berjalan memakai versi paket yang lebih lama dan perlu membaca ulang `task.md`, `design.md` dan `requirement.md`.
- Enam keputusan pemilik di atas belum dijawab.
