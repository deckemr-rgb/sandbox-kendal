# Prompt 2 — Perintah pengerjaan paralel di Claude Code (VS Code)

**Prioritas implementasi · 11 Desember 2026.** Wujudkan Sandbox Kendal v2 sesuai [requirement.md](requirement.md), [design.md](design.md) dan [PRD-Sandbox-Kendal.md](PRD-Sandbox-Kendal.md) pada repo `E:/sandbox-kendal`. Anda adalah **koordinator integrasi dan pemilik kontrak** di sesi utama Claude Code. Pekerjaan dibagi ke subagen yang berjalan paralel pada worktree terpisah, dalam gelombang dengan gerbang. Dokumen `requirement.md`, `design.md`, `task.md` di akar repo (3 Desember 2026) adalah mandat lama yang tetap berlaku untuk bagian yang tidak diubah di sini. Task lama berawalan SB. Task di dokumen ini berawalan **KS**.

## 1. Persiapan (operator, atau koordinator atas persetujuan pengguna)

**Lanjutkan, jangan mulai ulang.** Sebelum apa pun, baca `docs/koordinasi-kendal-v2.md`, `git log --oneline -15`, `git status --short`, `git branch --list` dan `git worktree list`. Bila branch `kendal-v2`, branch `ks/*`, worktree di `.worktrees/` atau berkas belum terlacak dari KS-00 (mis. `contracts/kendal/v4/`, `contracts/fixtures/kendal-v4/`, `engine/src/kendal/contract_v4.py`, stub modul, `engine/tests/v4/`, `engine/tests_handcalc_v4/`) sudah ada, itu pekerjaan yang sah dan kadang satu-satunya salinan: lanjutkan dari sana, perbarui ledger agar sesuai kenyataan, dan jangan menimpa, menghapus atau membuat ulang tanpa melaporkan dulu kepada pengguna. Bagian ini dan langkah KS-00 yang menulis berkas dikerjakan setelah rencana disetujui.

Jalankan di terminal PowerShell VS Code dari akar repo. Semua jalur di drive E:.

```powershell
Set-Location E:\sandbox-kendal
git status --short --branch
git rev-parse HEAD
Get-Content .\scripts\enter-env.ps1
```

Baca keluaran sebelum lanjut. Folder `docs/riset-sandbox-daerah-2026-12-08/` berisi berkas belum terlacak milik pemilik: jangan ubah, hapus atau commit. Buat branch kerja dan arahkan cache ke E: (sesuaikan dengan isi `enter-env.ps1` bila sudah mengatur):

```powershell
if (git branch --list kendal-v2) { git switch kendal-v2 } else { git switch -c kendal-v2 }
. .\scripts\enter-env.ps1
$env:npm_config_cache = 'E:\sandbox-kendal\.cache\npm'
$env:PLAYWRIGHT_BROWSERS_PATH = 'E:\sandbox-kendal\.cache\playwright'
$env:TEMP = 'E:\sandbox-kendal\.tmp'; $env:TMP = $env:TEMP
```

Disarankan memulai sesi dalam plan mode sampai rencana KS-00 Anda setujui, lalu beralih ke mode yang mengizinkan edit di dalam folder proyek. Tempel [00-prompt-pembuka.md](00-prompt-pembuka.md) sebagai pesan pertama. Spesifikasi di `docs/prd-sandbox-kendal/` dan riset di `docs/riset-sandbox-daerah-2026-12-08/` berstatus belum terlacak, sehingga tidak ada di worktree: semua brief merujuknya dengan path absolut `E:\sandbox-kendal\docs\prd-sandbox-kendal\` (baca saja). Atur juga `$env:SANDBOX_DATA_DIR = 'E:\sandbox-kendal\data-kendal'` agar semua worktree memakai satu direktori data. `scripts/acceptance.ps1` menolak checkout dengan `git status` kotor, jadi replay acceptance dijalankan pada worktree bersih di SHA integrasi.

## 2. Cara kerja paralel

**Peran.**

- **Koordinator (sesi utama).** Memiliki kontrak, berkas bersama, integrasi, ledger dan keputusan gerbang. Tidak menulis modul fitur besar. Memverifikasi hasil dari diff dan tes, bukan dari ringkasan agen.
- **Penulis (subagen).** Satu task, satu worktree, satu set path milik. Tidak membuat subagen lain.
- **Pembaca (subagen baca-saja).** Recon dan review. Tidak menulis ke repo.

**Mekanisme di Claude Code.**

1. Luncurkan semua agen dalam satu gelombang **dalam satu pesan** dengan beberapa panggilan alat Agent (tipe `general-purpose` atau `claude` untuk penulis, `Explore` untuk recon baca-saja) supaya benar-benar berjalan bersamaan. Gunakan `run_in_background: true` untuk gelombang panjang, lalu lanjutkan pekerjaan koordinator yang independen sambil menunggu. Jangan melakukan polling. Tunggu pemberitahuan penyelesaian.
2. Beri tiap penulis brief yang berdiri sendiri (bagian 4), bukan seluruh percakapan. Agen baru hanya tahu isi brief. Gunakan `fork` hanya untuk pekerjaan yang membutuhkan konteks percakapan ini dan percakapan masih pendek.
3. **Worktree di E:.** Buat sendiri, jangan mengandalkan lokasi default alat:

   ```powershell
   $base = (git rev-parse HEAD).Trim()
   git worktree add -b ks/ks-21 .worktrees\ks-21 $base
   # untuk task yang menyentuh web/: sambungkan node_modules agar tidak memasang ulang
   New-Item -ItemType Junction -Path .worktrees\ks-32\web\node_modules -Target E:\sandbox-kendal\web\node_modules
   ```

   Python memakai interpreter `E:\sandbox-kendal\.venv\Scripts\python.exe` dengan perintah dijalankan dari dalam worktree (`pytest.ini` memakai `pythonpath` relatif). Jika Anda memilih parameter `isolation: "worktree"` pada alat Agent, periksa dulu bahwa lokasinya di E: dan SHA dasarnya benar. Bila tidak, pakai cara manual di atas dan beri agen path absolutnya.
4. Setiap agen memverifikasi `Get-Location`, `git branch --show-current` dan `git rev-parse HEAD` sebelum menulis. Semua edit memakai path absolut di dalam worktree-nya.
5. **Batas konkurensi.** Paling banyak lima penulis sekaligus. Kolektor data: hanya satu permintaan aktif per domain, ditegakkan lintas proses oleh berkas kunci laju (KS-10). BPS dipakai KS-11 dan KS-14, OSM dipakai KS-12 dan KS-13, jadi agen yang menyentuh domain sama bergantian lewat kunci itu. Unduhan besar (ekstrak Geofabrik Java sekitar 0,9 GB) hanya dimiliki KS-13 dan hanya bila pemilik menyetujui pembaca PBF. KS-12 memakai data OSM yang sudah ada di `dunia-mentah-kabupaten` dan Overpass kueri kecil. Daftar domain yang diizinkan ada di `contracts/kendal/sumber/allowlist.json` (lihat requirement.md).
6. **Pemilihan model.** Bila alat mengizinkan `model`, pakai model yang lebih cepat dan murah untuk recon dan kolektor, dan model terkuat untuk perancangan metode, penulis mesin hitung dan review. Jangan memakai model yang lebih mahal daripada sesi utama kecuali pengguna meminta.
7. **Kepemilikan.** Setiap path punya satu pemilik (tabel bagian 3). Berkas bersama dimiliki koordinator: `scripts/atlas-gateway.mjs`, `tests/gateway/**`, `web/playwright.config.ts`, `tests/ui/mock-api.mjs`, `service/app.py`, navigasi `web/app/atlas-shell/**`, `contracts/**`, `contracts/county/metrics.json`, `requirements.in`, `requirements.lock.txt`, `web/package.json`, `pytest.ini`, `.gitignore`, `docs/koordinasi-kendal-v2.md`. Penulis yang membutuhkan perubahan di sana melapor ke koordinator dan tidak mengeditnya.
8. **Ledger dan pemulihan.** Koordinator menjaga `docs/koordinasi-kendal-v2.md`: SHA dasar tiap gelombang, thread/agent ID, worktree, branch, status, SHA hasil, tes fokus, keputusan gerbang dan blocker. Perbarui setelah tiap langkah agar sesi baru dapat melanjutkan dari ledger. Setiap penulis menaruh bukti dan catatan metodenya di `docs/evidence/ks-XX.md` atau `docs/methods/kendal-v2-*.md` miliknya sendiri.
9. **Kontrak laporan agen.** Setiap agen menutup dengan laporan terstruktur: status (selesai/sebagian/terblokir), SHA commit lokal, daftar berkas, perintah tes beserta ringkasan keluaran aktual, bukti, asumsi, blocker, kebutuhan integrasi. Laporan tidak boleh menyatakan lulus tanpa keluaran tes. Koordinator memeriksa diff, menjalankan ulang tes fokus dan baru menerima.
10. **Integrasi.** Gabungkan branch penulis ke `kendal-v2` sesuai urutan dependensi (pakai `git merge --no-ff` atau cherry-pick path eksplisit), jalankan tes regresi lengkap setelah tiap penggabungan, lalu catat SHA dasar gelombang berikutnya. Konflik pada berkas milik satu agen berarti pelanggaran kepemilikan: selesaikan di koordinator dan perbaiki brief.
11. **Pipeline.** Jangan menunggu tanpa kegiatan. Selama gelombang berjalan koordinator menyiapkan fixture gelombang berikutnya, memperbarui ledger, dan menjalankan pemeriksaan independen (misalnya `pytest` dan `npm run check` di terminal terpisah dengan `run_in_background`). Review dimulai sebagai gelombang tersendiri begitu SHA integrasi stabil.
12. **Kegagalan.** Agen yang gagal atau melampaui batas: baca log dan diff sebagian, kirim koreksi konkret lewat SendMessage ke agen yang sama bila ia masih aktif, atau luncurkan penggantinya dengan brief yang diperbaiki dari SHA yang sama. Sumber data yang terblokir tidak diatasi dengan menghindari pembatasan. Catat kesenjangan dan lanjut.
13. **Aturan emas untuk semua agen.** Jangan memalsukan data. Jangan mengubah kontrak v1/v2/v3 secara tidak kompatibel. Jangan menyentuh `E:/fs-pelabuhan-kendal` dan `E:/atlas-kendal-runtime` selain membaca. Port 3020, 3040 dan 3041 terlarang. Nama berkas tes harus unik karena direktori tes tidak berpaket (mis. awali `test_kendal_v4_`). Commit hanya path eksplisit di branch lokal. Jangan push.

## 3. Gelombang, task dan kepemilikan

Semua gelombang dimulai dari SHA integrasi terbaru. Ganti `BASE` dengan SHA itu pada brief.

### KS-00 · Baseline dan kontrak (koordinator, berurutan)

1. Jalankan bagian 1. Catat SHA, versi Python/Node dan status tes awal (`pytest`, `npm check`, `npm build`). Bila ada yang merah sebelum perubahan, catat di ledger sebagai kondisi awal. Bila `docs/evidence/golden-pelabuhan-BASE.json` dan `scripts/golden-pelabuhan.py` sudah ada, jalankan ulang skrip dan bandingkan tanpa menimpa berkas tracked. Bila belum, rekam sidik kanonik hasil pelabuhan referensi (run proposal dasar `/v3/kendal`) ke `docs/evidence/golden-pelabuhan-BASE.json` sebagai pembanding “hasil pelabuhan tidak berubah” (K12, K19, KA4).
2. **Recon paralel baca-saja (tiga agen `Explore`, satu pesan):** (a) peta `engine/src/kendal/**` dan `engine/tests/**`: keluarga simulasi, pemilik rumus, titik masuk, modul yang dapat dipakai ulang; (b) peta `service/**` dan `tests/service/**`: router, penyimpanan, antrean, ekspor, pola versi; (c) peta `web/app/**`, navigasi Atlas, pola komponen peta dan form, `tests/ui` dan `tests/acceptance`. Setiap agen menulis ringkasan di balasan (maksimal 600 kata) dengan path dan fungsi kunci. Koordinator menyatukannya ke `docs/koordinasi-kendal-v2.md` bagian “Peta kode”.
3. **Bersamaan (satu agen penulis, KS-10):** kerangka kolektor (termasuk log permintaan `SANDBOX_DATA_DIR/log/permintaan-<tanggal>.jsonl`, pemeriksa PII berbasis nilai dan nama kolom, dan penegakan `allowlist.json`; tesnya berada di `engine/tests/data/collectors/test_framework*.py`): `engine/src/kendal/data/collectors/base.py` (antarmuka `plan/fetch/normalize/provenance`), klien HTTP bersama yang menegakkan `robots.txt`, penundaan per domain, satu permintaan aktif per domain, `User-Agent` jujur (nama proyek dan kontak pemilik), penyimpanan respons mentah, `ETag`/`Last-Modified`, pembuat manifes dan pemeriksa kolom pribadi, beserta tes dengan rekaman respons (tanpa jaringan). Penundaan dan satu permintaan aktif per domain ditegakkan lintas proses dengan berkas kunci laju di `SANDBOX_DATA_DIR/.kunci/<domain>.lock`, karena BPS (KS-11, KS-14) dan OSM (KS-12, KS-13) dipakai lebih dari satu agen. Path milik: `engine/src/kendal/data/collectors/{__init__,base,http,manifest,privacy,ratelimit}.py`, `engine/tests/data/collectors/test_framework*.py`. KS-10 bekerja di worktree sendiri (`.worktrees/ks-10`, branch `ks/ks-10`; bila sudah ada, periksa SHA dan `git status`-nya dan pakai, jangan `worktree remove --force` atau `branch -D`) dan koordinator menggabungkannya ke `kendal-v2` sebelum `BASE_W1` dicatat.
4. Setelah recon, koordinator membekukan kontrak dan fondasi bersama. Kode yang dipakai ulang, bukan ditulis ulang: indeks REV-C, `service/portfolio_model.py`, `service/kendal_inventory.py` dan pola `_call`/`_safe_points` di `service/compute.py` (pipeline `compute.py` khusus pelabuhan). Langkahnya:
   - **Parameter bawaan.** Isi `defaults.json` dengan nilai `usulan` bersumber bila ada (mis. tabel kecepatan per kelas jalan di `web/app/wilayah-data/map-revc-routing.ts`, diberi label usulan), dan biarkan `missing_input` untuk yang tak bersumber. KS-21 melaporkan hasil data nyata sebagai `missing_input` untuk parameter kosong, sementara fixture tetap lulus karena bobot dan waktunya diberikan.
   - **Allowlist.** Tulis draf `contracts/kendal/sumber/allowlist.json` dari domain resmi di PRD 3.2 (BPS, BIG, Satu Data, data.go.id, Geofabrik, Overpass, sirup.inaproc.id dan sejenisnya) setelah membaca ToS tiap domain, tampilkan kepada pengguna bersama rencana KS-00, dan mulai Gelombang 1 hanya setelah pengguna menyetujuinya. Tanpa persetujuan, kolektor hanya berjalan terhadap rekaman.
   - **Snapshot.** Pakai `BaselineSnapshot` apa adanya (`geography_version` dan 286 desa sudah ada). Jangan ubah `baseline.py` dan `kendal_sources.py`.
   - **Kontrak.** `contracts/kendal/v4/**` (JSON Schema entitas bagian 3 design.md), katalog metrik `contracts/kendal/v4/metrics.json` (katalog `contracts/metrics.json` dan `contracts/county/metrics.json` tidak diubah), skema permintaan dan respons API v4 beserta fixture respons di `contracts/kendal/v4/api/` dan `contracts/fixtures/kendal-v4/api/`, `defaults.json` dan `ml-panel-gate.json` (usulan, lihat design.md), dan `engine/src/kendal/contract_v4.py` (pembuat metrik dan validator skema v4).
   - **Fixture.** F-ACC, F-ALLOC, F-PREF, F-TOL, F-HOUSE, F-FLOW, F-SHEET, F-PRIO dan F-PORT di `contracts/fixtures/kendal-v4/` dengan nilai harapan independen. Tambahkan F-ACC-2 (layanan tutup pada jam tertentu, fasilitas lintas batas, graf lima simpul untuk `csgraph.dijkstra`, dan tiga bentuk kernel step, linear dan Gaussian) dengan nilai dihitung tangan, bukan oleh modul. Fixture memuat fasilitas yang sama sebagai sekolah dan tempat evakuasi (K01). Stub modul berantarmuka sesuai design.md mengembalikan status sah (`missing_input`).
   - **Tes.** Tes kontrak. Tes fixture hitung tangan di `engine/tests_handcalc_v4/` (di luar jalur `pytest engine/tests tests/service`), dibuat merah sampai modulnya mengimplementasikannya dan dijalankan dengan `pytest engine/tests_handcalc_v4`. G0 hanya menuntut tes kontrak dan tes lama hijau. Saat sebuah modul diintegrasikan, tes fixture-nya wajib hijau dan ikut regresi.
   - **Pustaka.** Periksa `requirements.in` dan `requirements.lock.txt`: `scipy` (HiGHS dan `csgraph.dijkstra`) dan `pypdf` hanya ditambahkan bila belum ada (`uv pip compile --generate-hashes --output-file requirements.lock.txt`, diff lock diperiksa agar versi lain seperti `idna` tidak bergeser). Hindari networkx, pandas, pyosmium dan pustaka DOCX/PDF tambahan. Tambahkan `@axe-core/playwright` ke `web/package.json` bila belum ada. Tambahkan `data-kendal/` dan `.runtime-uji/` ke `.gitignore` bila belum.
   - **Web.** Perbarui `web/playwright.config.ts` agar `testMatch` mencakup `tests/ui/diagnosis*`, `tests/ui/lembar*`, `tests/ui/versi*` dan `tests/ui/impor*`. Konfigurasi sudah membaca `SANDBOX_WEB_PORT` dan `SANDBOX_MOCK_PORT`, jadi port cukup dialokasikan per agen (koordinator 3150/3160, KS-32 3151/3161, KS-33 3152/3162, penulis lain 3153–3154/3163–3164 dan harus menyetel kedua variabel itu). Perbarui `tests/ui/mock-api.mjs` dengan respons API v4, `engine/src/kendal/regional/__init__.py` untuk ekspor modul baru, dan navigasi `web/app/atlas-shell/**` serta union `ActivePage` bila rute baru perlu menu. Coba `next build` dengan junction `node_modules` pada satu worktree sebelum G0. Bila Turbopack menolak junction, pakai `npm ci` per worktree.
5. Commit hanya path eksplisit di `kendal-v2`. Catat `BASE_W1`. **Gerbang G0:** tes kontrak dan seluruh tes yang sebelumnya hijau tetap hijau.

### Gelombang 1 · Data dan teori (lima penulis, paralel dari BASE_W1)

| ID | Path milik | Perintah, hasil dan cek fokus |
|---|---|---|
| **KS-11 Statistik dan wilayah** | `engine/src/kendal/data/collectors/statistik/**`, `engine/tests/data/collectors/statistik/**`, `contracts/kendal/sumber/statistik.manifest.json`, `docs/evidence/ks-11.md` | Kolektor BPS Kendal (Kendal dan Kecamatan Dalam Angka, Podes, SP2020, proyeksi), batas administrasi BIG, grid penduduk terbuka. Pakai ulang `hasil-bps/kendal/2021-2025` dan `service/bps_source.py`. Hasil: snapshot penduduk, kelompok umur, kode 20 kecamatan dan 286 desa/kelurahan cocok dengan `contracts/county/geography-index.json`, variabel jarak/kemudahan akses Podes per desa. Uji ulang idempoten, tabel berubah, kolom pribadi. K02 |
| **KS-12 Fasilitas** (sumber POI utama: JSON REV-C di `E:/sandbox-kendal/.runtime/dec-revc/geography/` yang dibaca dengan `ijson`, lalu kolektor daftar resmi. Fixture dan uji K01: sekolah sekaligus tempat evakuasi, satu bangunan dua layanan) | `engine/src/kendal/data/collectors/fasilitas/**`, `engine/src/kendal/facility/**`, `engine/tests/facility/**`, `engine/tests/data/collectors/fasilitas/**`, `contracts/kendal/sumber/fasilitas.manifest.json`, `docs/evidence/ks-12.md` | Kolektor pendidikan, kesehatan, pasar, OSM POI (pemerintahan, olahraga, budaya, sosial, keselamatan, tempat ibadah (keluarga sosial), taman, terminal, utilitas). Registri `FacilityAsset`/`ServiceUnit`, katalog 12 keluarga, konflasi duplikat, validasi titik di batas Kendal. Hasil: inventaris dengan jumlah per keluarga × subjenis, koordinat tervalidasi dan alasan kosong untuk kapasitas. K01 K02 |
| **KS-13 Jaringan, lahan, bahaya** | `engine/src/kendal/data/collectors/jaringan/**`, `engine/tests/data/collectors/jaringan/**`, `contracts/kendal/sumber/jaringan.manifest.json`, `docs/evidence/ks-13.md` | OSM jaringan jalan dan transit (graf jalan dari JSON REV-C untuk Kendal + penyangga lintas batas dari Overpass kueri kecil (ekstrak Geofabrik Java hanya bila pemilik menyetujui pembaca PBF)), DEMNAS, RTRW dan zonasi yang dapat diakses, InaRISK, data rob dan penutup lahan, jejak bangunan terbuka. Hasil: graf yang dapat dimuat, laporan konektivitas, lapisan bahaya dan zonasi dengan versi dan tanggal. Ruas terputus dilaporkan. K02 K06 |
| **KS-14 Ekonomi dan proyek** | `engine/src/kendal/data/collectors/ekonomi/**`, `engine/tests/data/collectors/ekonomi/**`, `contracts/kendal/sumber/ekonomi.manifest.json`, `docs/evidence/ks-14.md` | APBD dan realisasi, paket pengadaan (SIRUP/INAPROC, LPSE Kendal), IRIO 2016 dan tabel terkait, upah minimum, pola belanja. Kumpulkan daftar proyek historis Kendal berrealisasi sebagai kandidat uji validasi. Hasil: SourceRecord dengan satuan dan tahun harga, daftar proyek kandidat, pemetaan sektor IRIO yang diperiksa. K02 K11 K12 |
| **KS-15 Katalog teori dan aturan** | `engine/src/kendal/theory/**`, `engine/tests/theory/**`, `engine/src/kendal/data/collectors/regulasi/**` (pengambilan regulasi lewat klien KS-10), `engine/tests/data/collectors/regulasi/**`, `contracts/kendal/sumber/regulasi.manifest.json`, `docs/evidence/ks-15.md`, `docs/methods/kendal-v2-theory.md` | Kumpulkan SPM, standar teknis sektor, RTRW Kendal dan pedoman terkait. Bangun `TheoryRule` berversi dengan rujukan dan halaman, status persetujuan, deteksi konflik. Ekstraksi otomatis hanya mengusulkan, nilai masuk mesin hanya bila `disetujui` manusia. Hasil: katalog awal seluruh 12 keluarga berstatus `usulan`, laporan konflik. Uji dua aturan bertentangan menghentikan indikator. K03 |

**Gerbang G1 (titik berhenti manusia).** Koordinator menyatukan hasil, menerbitkan `docs/evidence/matriks-cakupan-kendal.md` dan `.json`, menerapkan aturan PRD 2.1 untuk usulan empat keluarga validasi mendalam, dan melaporkan kepada pengguna: ringkasan cakupan per keluarga, kesenjangan terbesar, sumber yang terblokir, dan keputusan yang perlu diambil pengguna (daftar keluarga mendalam, permintaan data resmi ke OPD). **Jangan memulai gelombang 2 sebelum pengguna menjawab atau menyatakan lanjut.** Pengguna juga menyetujui atau menolak `TheoryRule` kunci untuk keluarga mendalam. Tanpa persetujuan itu diagnosis berjalan hanya dalam mode demo dan hasilnya berlabel `illustrative`. Setelah jawaban pengguna dan integrasi KS-11 sampai KS-15, catat `BASE_W2`.

### Gelombang 2 · Mesin Sistem 1 dan aliran dampak (lima penulis, paralel dari BASE_W2)

| ID | Path milik | Perintah, hasil dan cek fokus |
|---|---|---|
| **KS-21 Akses dan alokasi** (juga menghitung permintaan D_i dari penduduk sasaran yang sudah ada di snapshot, dan menyediakan waktu garis lurus serta status layanan tutup untuk KS-22) | `engine/src/kendal/access/**`, `engine/tests/access/**`, `docs/methods/kendal-v2-access.md` | Graf dari OSM, matriks waktu per moda dan jam, kernel Gaussian terpotong (plus step dan linear), Rj/Ai, alokasi dua tahap (HiGHS) dengan batas kapasitas dan kebutuhan, status di luar tangkapan. Kalibrasi kasar terhadap variabel akses Podes. Uji F-ACC dan F-ALLOC, zona tak terhubung, penyebut nol, kapasitas nol, layanan tutup, lintas batas. K04 |
| **KS-22 Diagnosis** (uji F-PRIO: urutan, perubahan bobot dan `consequence_if_delayed`) | `engine/src/kendal/diagnosis/**`, `engine/tests/diagnosis/**`, `docs/methods/kendal-v2-diagnosis.md` | Kesenjangan per kelompok, klasifikasi penyebab berurutan, opsi intervensi termasuk tanpa proyek, saringan tapak dengan status tiga nilai, daftar prioritas dengan bobot berversi. Konsumsi antarmuka `access` yang dibekukan (gunakan stub fixture sampai KS-21 terintegrasi). Uji penyebab tak dapat ditentukan, perubahan bobot, dua sektor dibandingkan. K05 K06 |
| **KS-23 Tapak dan hunian** | `engine/src/kendal/siting/**`, `engine/tests/siting/**`, `docs/methods/kendal-v2-siting.md` | `ToleranceSet`, algoritma preferensi tanpa relokasi, perbandingan A/B, pemeriksaan hunian sepuluh syarat, urutan calon layak, kombinasi unit tanpa ganda. Uji ketujuh kasus F-PREF, F-TOL dan F-HOUSE. Laporan selisih antarversi tapak (`siting/version_diff.py`, penyebab: waktu jaringan, kapasitas, jam) untuk K10. Hunian berjalan dengan fixture sintetis berlabel. K07 K08 |
| **KS-25 Aliran dampak dan paket** (uji F-FLOW dan F-PORT) | `engine/src/kendal/regional/chain.py`, `engine/src/kendal/regional/combinations.py`, `engine/tests/regional/test_combinations*.py`, `engine/src/kendal/regional/flow_ledger.py`, `engine/tests/regional/test_chain*.py`, `docs/methods/kendal-v2-flow.md` | Jalur pengadaan, jalur penggunaan layanan, `FlowLedger` dengan ID induk, `Decimal` presisi penuh, sensitivitas porsi, rekonsiliasi dan penolakan penjumlahan antartahap. Sambungkan ke Tipe I yang ada tanpa mengubah hasil pelabuhan. Uji F-FLOW, porsi 0% dan 100%, belanja operasi kosong, belanja terkonfirmasi nol. K11 K12 |
| **KS-32 UI Sistem 1 (di atas fixture)** | `web/app/atlas/simulasi/pintu-masuk.tsx` (komponen disisipkan koordinator ke `page.tsx`), `web/app/atlas/simulasi/diagnosis/**`, `web/app/atlas/simulasi/data/**`, `tests/ui/diagnosis*`, `docs/ui/kendal-v2-sistem1.md` | Halaman `/atlas/simulasi/data`, `/atlas/simulasi/diagnosis`, `/atlas/simulasi/diagnosis/tapak`, `/atlas/simulasi/diagnosis/hunian` memakai fixture respons API v4 yang dibekukan KS-00. Peta dan tabel padanan, legenda dan satuan berubah bersama indikator, status teramati/diestimasi/asumsi/belum tersedia terbaca teks, kosong ≠ nol. Uji 390 px dan desktop, keyboard, kontras, loading/sebagian/gagal. K01 K05 K07 K08 K16 |

Koordinator mengintegrasikan KS-21 lebih dulu. **Gerbang G2:** F-ACC, F-ALLOC dan satu kecamatan sampel (dipilih koordinator, dicatat di ledger) cocok hitung tangan, termasuk lima desa di dalamnya yang dihitung ulang oleh pembaca terpisah dengan skrip lain. Lalu integrasikan KS-22, KS-23, KS-25 dan KS-32. **Gerbang G3:** contoh A/B sintetis berjalan dari diagnosis, perbandingan tapak dan hunian, sampai aliran dampak. Jalankan regresi penuh dan catat `BASE_W3`.

### Gelombang 3 · Model, API, lembar pertimbangan dan UI Sistem 2 (lima penulis, paralel dari BASE_W3)

| ID | Path milik | Perintah, hasil dan cek fokus |
|---|---|---|
| **KS-24 Model permintaan** (K17: masa berlaku data dan penurunan kinerja model) | `engine/src/kendal/demand/**`, `engine/tests/demand/**`, `docs/methods/kendal-v2-demand.md` | Hanya untuk keluarga yang lolos G1. Fitur berbasis teori, empat pembanding, pemisahan ruang-waktu, validasi bergulir, kartu model, pelepasan fitur bergiliran. Gunakan `forecast/` dan gerbang ML v1. Bila data tidak memenuhi, hasilkan bukti fallback dan kartu model berstatus `ditolak_data`. Jangan membuka holdout sebelum ambang tetap. K13 K17 |
| **KS-26 Lembar pertimbangan** (`decision/inputs.py` menurunkan masukan `decide_status` dari kamus hasil run tanpa bergantung pada `service`. Parameter kosong tidak mengaktifkan aturan terkait: status jatuh ke `verifikasi_lapangan` dengan alasan `parameter_tidak_ada`. K17: KS-26 hanya bentuk catatan realisasi dan pembandingan, masa berlaku data dan penurunan model milik KS-24. Bahan uji manusia 1 dan 5 di `docs/evidence/ks-26-bahan-uji-manusia.md`) | `engine/src/kendal/decision/**`, `engine/tests/decision/**`, `docs/methods/kendal-v2-decision.md` | Aturan status berurutan dan berversi, penyusun lembar dari run tersimpan, catatan keputusan dan keberatan, rencana pembandingan realisasi. Uji F-SHEET dan uji audit pemda 2, 3 dan 4 (definisi pada K14 requirement.md), serta bahan untuk uji 1 dan 5 (dikerjakan manusia). K14 K17 |
| **KS-31 API v4 dan ekspor** | `service/facility_api.py`, `service/diagnosis_api.py`, `service/decision_api.py`, `service/collector_runner.py`, `service/v4_store.py`, `service/v4_schema.py`, tambahan aditif pada `service/portfolio_model.py`, `service/portfolio_api.py` dan `service/kendal_api.py` (409/422, `snapshot_id`, fasilitas bersama), `/models`, `/runs/{id}/flows`, koreksi warga, melayani katalog metrik v4 (berkasnya milik koordinator), `tests/service/v4/**`, `docs/service/kendal-v2.md` | Endpoint bagian 6 design.md, antrean, penyimpanan, idempotensi, 409/422/403, ekspor JSON/CSV/HTML dari paket hasil sama, peran dan penekanan sel kecil, handoff diagnosis → proposal v3. Koordinator mendaftarkan router. Uji request berulang, restart worker, retry, input tidak sah, hak akses, cocok dengan fixture. K01 K09 K15 K16 |
| **KS-33 UI Sistem 2 dan lembar** | `web/app/atlas/simulasi/lembar/**`, `web/app/atlas/simulasi/versi/**` (versi tapak, 3D dan legenda tinggi asumsi untuk K10, penelusuran angka untuk K15), `web/app/atlas/simulasi/impor/**` (UI impor dan konfirmasi proposal, K09), `web/app/atlas/simulasi/**` kecuali `diagnosis/**`, `data/**` dan `pintu-masuk.tsx` milik KS-32 (hanya file baru atau tambahan yang disetujui koordinator), `tests/ui/lembar*`, `tests/ui/versi*`, `tests/ui/impor*`, `docs/ui/kendal-v2-sistem2.md` | Panel aliran pengadaan dan penggunaan layanan, sensitivitas porsi, penerima, ringkasan cetak; halaman `/atlas/simulasi/lembar/[id]` dengan riwayat revisi, keberatan dan tindak lanjut. Pertahankan wizard dan peta yang ada. K10 K11 K14 K16 |
| **KS-34 Impor proposal** | `engine/src/kendal/intake/**`, `engine/tests/intake/**`, `service/proposal_import_api.py`, `tests/service/v4_import/**`, `docs/methods/kendal-v2-intake.md` | Baca PDF/DOCX/formulir, ekstraksi tabel dan angka dengan halaman asal, validasi satuan, geometri dan jadwal, daftar perlu konfirmasi. Parser deterministik lebih dahulu. Bantuan model bahasa hanya sebagai opsi tahap impor dengan konfirmasi manusia dan tidak dipanggil oleh mesin hitung. Ekstraksi tak yakin tidak mengisi nilai. P1. K09 |

**Gerbang G4 (titik berhenti manusia).** Setelah integrasi, jalankan `scripts/verify-v4.py` (dibuat koordinator) pada runtime kosong, buka aplikasi lokal, dan laporkan kepada pengguna alur lengkap Sistem 1 → handoff → Sistem 2 → lembar pertimbangan beserta URL localhost, status K01–K19 dan kesenjangan data. Minta pengguna mencoba alurnya sebelum review.

### Gelombang 3b · Validasi (satu penulis, setelah KS-34 diintegrasikan dan pengguna menjawab G4)

K19 bergantung pada ekstraksi proposal KS-34, sehingga KS-27 tidak berjalan paralel dengannya dan Gelombang 3 tetap lima penulis. KS-27 dimulai dari SHA integrasi terbaru.

| ID | Path milik | Perintah, hasil dan cek fokus |
|---|---|---|
| **KS-27 Validasi dan performa** | `engine/src/kendal/validation/**`, `engine/tests/validation/**`, `scripts/bench-v4.py`, `docs/methods/kendal-v2-validation.md` | Backtest sedikitnya 6 proyek historis berrealisasi dari KS-14 dengan data dibekukan sebelum proyek, ablasi tiga tingkat informasi, protokol audit 15 zona (kerangka dan lembar isian, audit lapangan oleh manusia), uji Pelabuhan Kendal (baseline Kendal–Kumai, tiga variabel, kargo pindahan), pengukur p95 dashboard dan pekerjaan. Bila kurang dari 6 proyek layak, laporkan jumlahnya. K18 K19 |

### Gelombang 4 · Review independen paralel (lima pembaca, baca-saja, dari SHA integrasi)

Luncurkan lima agen baca-saja dalam satu pesan, masing-masing diberi SHA, lokasi bukti dan dimensinya. Mereka tidak diberi kesimpulan koordinator.

| ID | Dimensi | Fokus |
|---|---|---|
| **KS-91** | Metode dan angka | Rumus 2SFCA, alokasi, preferensi, aliran, penghitungan ganda, satuan, tahun harga, penyebut nol, interpretasi kausal, konsistensi kontrak. Hitung ulang fixture secara independen. |
| **KS-92** | Data, legal, privasi | Kepatuhan robots/ToS, lisensi (OSM ODbL), data pribadi, manifes, provenance, klaim tingkat dukungan, kelas bukti, sintetis bocor ke jalur keputusan. |
| **KS-93** | UX dan aksesibilitas | Alur pengguna, bahasa, kosong vs nol, tabel padanan, keyboard, kontras, 390 px, kesalahan interpretasi rentang, kemampuan menjelaskan hasil. |
| **KS-94** | Keamanan dan reproduksibilitas | Hak akses, ekspor, sel kecil, unggahan, injeksi, idempotensi, retry, concurrency, run identik, replay, pembukaan run lama. |
| **KS-95** | Regresi | Kontrak v1/v2/v3, rute lama, `/pelabuhan`, portofolio, hasil pelabuhan tidak berubah, performa dasar, tes lama tetap hijau. |

Laporan temuan: tingkat dampak, berkas dan baris, langkah reproduksi, dampak terhadap keputusan, tes yang perlu ditambah. Koordinator memeriksa setiap temuan terhadap kode, menolak yang tidak berdasar dengan alasan, lalu mengirim perbaikan terbatas ke penulis pemilik path (atau memperbaiki sendiri bila kecil), kemudian menjalankan ulang tes dan reviewer yang relevan. **Gerbang G5:** semua temuan penting tertutup atau dicatat beralasan.

### KS-99 · Integrasi dan acceptance (koordinator)

Jalankan seluruh pemeriksaan bagian 5 (replay acceptance hanya pada worktree baru di SHA integrasi, tidak pada checkout utama yang kotor), rekonsiliasi UI dan ekspor, tinjau status sumber dan gap, jalankan demo dari checkout integrasi, dokumentasikan satu run lengkap dan satu run sebagian (misalnya biaya operasi tidak diketahui), dan buat handoff. **Gerbang G6:** bukti penerimaan KA1–KA10 tercatat dan kesenjangan dilaporkan.

## 4. Template dispatch untuk penulis

Ganti isian dalam kurung siku. Satu brief per agen. Jangan menambah konteks percakapan yang tidak perlu.

```text
Kerjakan [ID] — [NAMA] untuk Sandbox Kendal v2.
Worktree: [PATH ABSOLUT DI E:]. Branch: [ks/ks-XX]. Basis SHA: [BASE].
Sebelum menulis, jalankan dan catat: Get-Location, git branch --show-current, git rev-parse HEAD. Hentikan dan laporkan bila tidak cocok.

Baca dahulu: E:\sandbox-kendal\docs\prd-sandbox-kendal\requirement.md (baris [ID K terkait]), E:\sandbox-kendal\docs\prd-sandbox-kendal\design.md (bagian [no. dari pemetaan koordinator]), E:\sandbox-kendal\docs\prd-sandbox-kendal\PRD-Sandbox-Kendal.md (bagian [no.], baca berhalaman), docs/contract-v1.md, dan hanya berkas kode yang disebut di bawah.
Tujuan: [isi dari tabel tugas, satu paragraf].
Path milik (hanya ini yang boleh Anda edit): [PATH MILIK].
Antarmuka dan fixture yang dibekukan: contracts/kendal/v4/**, contracts/fixtures/kendal-v4/**, tanda tangan fungsi stub modul (isinya milik Anda, tanda tangannya tidak boleh Anda ubah tanpa koordinator), dan tes fixture merah di engine/tests_handcalc_v4/ (jalankan hanya berkas fixture milik Anda, mis. `pytest engine/tests_handcalc_v4/test_kendal_v4_<fixture>.py`, dan jangan mengubahnya). Pengecualian kontrak: manifes `contracts/kendal/sumber/<kelompok>.manifest.json` milik task kolektor. Jangan mengedit kontrak, lockfile, service/app.py, navigasi, metrics.json atau dokumen spesifikasi. Laporkan kebutuhan perubahan lintas modul ke koordinator sebelum mengandalkannya.
Aturan: PowerShell dan drive E:. Jalankan `. E:\sandbox-kendal\scripts\enter-env.ps1` di awal shell Anda dan atur SANDBOX_DATA_DIR=E:\sandbox-kendal\data-kendal. Port E2E dan server Anda (bila tugas web): [PORT KHUSUS]. Awali setiap panggilan shell dengan `. E:\sandbox-kendal\scripts\enter-env.ps1; $env:PYTHONPATH = '[WORKTREE]\engine\src'; $env:SANDBOX_DATA_DIR = 'E:\sandbox-kendal\data-kendal'; $env:SANDBOX_BPS_PACKAGES = 'E:\sandbox-kendal\hasil-bps\kendal\2021-2025'; $env:REVC_RUNTIME_DIR = 'E:\sandbox-kendal\.runtime\dec-revc'; $env:SANDBOX_RUNTIME_DIR = '[WORKTREE]\.runtime-uji'` karena variabel dan cwd tidak bertahan antarpanggilan. `SANDBOX_RUNTIME_DIR` selalu ke direktori sementara milik worktree Anda: DB hidup pemilik di `E:\sandbox-kendal\.runtime` tidak boleh ditulis. Jangan memakai WebFetch, Apify, peramban atau curl untuk mengambil data: semua pengambilan lewat klien KS-10. Jangan menjalankan git clean, git stash -u, git reset --hard, git checkout ., git restore ., git worktree remove --force atau menghapus berkas belum terlacak. Baca juga bagian “Data dan tata kelola”, “Propagasi sintetis”, “Integritas pengujian” dan “Parameter bawaan” di requirement.md, serta PRD bagian 2.1, 3.2 dan 3.6 bila task Anda menyentuhnya. Nama berkas tes harus unik di seluruh repo (awali `test_kendal_v4_[id task]_`), karena direktori tes tidak berpaket dan nama sama merusak koleksi `pytest engine/tests`. Skrip yang mengimpor `kendal` dan dijalankan dengan `python -I` menyisipkan `sys.path.insert(0, '[WORKTREE]\engine\src')` sendiri karena `-I` mengabaikan PYTHONPATH. Jangan mengubah E:/fs-pelabuhan-kendal, E:/atlas-kendal-runtime, E:/Superapp/opini atau docs/riset-* (membaca path yang disebut di tugas Anda diperbolehkan), dan jangan memakai LLM di perhitungan. Python lewat E:\sandbox-kendal\.venv\Scripts\python.exe dari dalam worktree. Tanpa data karangan, tanpa data pribadi, tanpa menghindari pembatasan situs. Unduhan diproses dengan python -I. Tidak membuat subagen. Jangan push. Commit lokal hanya path eksplisit.
Perintah tes fokus (tulis eksplisit di laporan, mis. `& E:\sandbox-kendal\.venv\Scripts\python.exe -m pytest <path tes milik Anda> -q`): [PERINTAH]. Dilarang skip, xfail, `-k`, `--deselect` dan pelonggaran toleransi. Laporkan jumlah passed, failed, skipped dan xfailed.
Selesai bila: [cek fokus dari tabel] lulus dan keluaran aktual dilampirkan.
Serahkan: status, SHA commit, daftar berkas, perintah tes beserta ringkasan keluaran, bukti, asumsi, blocker, kebutuhan integrasi. Jangan menyatakan lulus tanpa hasil verifikasi. Tulis catatan metode atau bukti di berkas docs milik Anda. Laporan balasan maksimal 500 kata.
```

Template pembaca (recon dan review):

```text
Anda pembaca baca-saja untuk Sandbox Kendal v2 pada SHA [SHA] di [PATH]. Jangan menulis atau menjalankan perintah yang mengubah repo. Dimensi Anda: [DIMENSI]. Periksa [FOKUS] terhadap docs/prd-sandbox-kendal/requirement.md dan design.md serta bukti di [LOKASI BUKTI]. Laporkan temuan berurutan menurut dampak: berkas:baris, langkah reproduksi, dampak terhadap keputusan, tes yang perlu ditambah. Pisahkan temuan terverifikasi dari dugaan. Maksimal 700 kata. Bekerjalah di worktree terpisah yang dibekukan pada SHA itu. Anda boleh menjalankan tes dan skrip hitung yang tidak menulis ke repo (keluaran ke direktori sementara di E:).
```

## 5. Pemeriksaan dan penerimaan

```powershell
git diff --check
& .\.venv\Scripts\python.exe -m pytest engine/tests tests/service
npm.cmd --prefix web run check
npm.cmd --prefix web run build
npm.cmd --prefix web run test:e2e
& .\.venv\Scripts\python.exe -m pytest engine/tests_handcalc_v4
& .\.venv\Scripts\python.exe scripts\verify-v4.py
```

Jalankan perintah Python dan npm secara paralel di terminal terpisah bila tidak berbagi port atau berkas. Jalankan E2E pada server terpisah dengan port kosong dan jangan menyentuh 3020, 3040 dan 3041. `npm run test:e2e` hanya menjalankan spesifikasi `workbench` dan `kabupaten`: regresi rute lama (`tests/ui/atlas-sandbox.playwright.cjs`, `project-impact`, `project-points`) dan mode portofolio (`SANDBOX_PORTFOLIO_TEST=1`) dijalankan KS-95 dengan konfigurasinya sendiri.

**Replay acceptance.** `pytest tests/acceptance` tanpa `SANDBOX_ACCEPTANCE_URL` melewati (skip) tes replay, jadi bukan bukti. Jalur yang benar, pada worktree bersih di SHA integrasi (dengan junction `.venv` dan `web\node_modules` dari checkout utama dan `.next` terbangun): `scripts\preview.ps1 -UiPort 3170 -ApiPort 3171 -InternalUiPort 3172` (nilai bawaan skrip, 3040 sampai 3042, terlarang), lalu `scripts\acceptance.ps1 -UiUrl http://127.0.0.1:3170 -ReplayPort 3173`. Host harus `127.0.0.1`, bukan `localhost`, dan `/api/health` harus melaporkan `code_ref` 40 heksadesimal.

| Cek | Syarat lulus |
|---|---|
| KA1 · Data | `matriks-cakupan-kendal` terbit. Setiap angka di UI menelusur ke SourceRecord. Tidak ada kolom pribadi. Sumber terlarang tidak diunduh. Kolektor idempoten. |
| KA2 · Akses | F-ACC dan F-ALLOC cocok. Satu kecamatan sampel cocok hitung tangan. Selisih terhadap Podes dilaporkan. |
| KA3 · Sistem 1 | Tiap temuan diagnosis memiliki `cause_code` (atau `penyebab_belum_dapat_ditentukan`), `missing_fields` dan `data_quality`, dan F-PRIO lulus. Tujuh kasus F-PREF dan F-HOUSE lulus. Calon hunian tidak berlabel layak tanpa verifikasi. |
| KA4 · Sistem 2 | F-FLOW cocok, porsi 0% memberi nol, tidak ada penjumlahan antartahap, Tipe I dan hasil pelabuhan tidak berubah, run identik selisih nol pada Decimal dan dalam 1e-9 pada float. |
| KA5 · Lembar | Otomatis: uji audit pemda 2, 3 dan 4 lulus (definisi pada K14), F-SHEET lengkap termasuk kasus sintetis `illustrative`, keputusan rapat tersimpan dan dapat dibuka kembali. Uji 1 (penelaah menyebut keputusan, pembanding, pihak dirugikan, beban anggaran dan bukti pembalik tanpa pengembang) dan uji 5 (realisasi) adalah uji manusia di luar siklus agen: agen menyiapkan bahannya dan melaporkannya sebagai `menunggu_manusia`. |
| KA6 · Model | Gerbang data dan ML v1 dipenuhi atau fallback tercatat. Hasil dilaporkan apa adanya, termasuk bila model kalah. |
| KA7 · Produk | Alur lengkap di desktop dan 390 px, keyboard, status sebagian dan gagal. |
| KA8 · Audit dan izin | Ekspor menjaga izin, atribusi OSM, label sintetis dan dapat direproduksi dari paket hasil dan commit. Run lama terbuka. |
| KA9 · Validasi dan performa | Backtest dan ablasi tercatat (hasil negatif dilaporkan), protokol audit 15 zona tersedia (hasil audit lapangan `menunggu_manusia`), uji Pelabuhan Kendal lulus, `scripts/bench-v4.py` mencatat p95 dashboard ≤ 3 detik dan pengakuan pekerjaan ≤ 2 detik pada perangkat yang dicatat, dengan profil beban 10 pengguna, 286 zona, sedikitnya 2.000 titik fasilitas dan tiga skenario. |
| KA10 · Kebutuhan lintas | Seluruh `engine/tests_handcalc_v4` hijau (satu fixture per modul yang sudah diintegrasikan). K03 (konflik aturan menghentikan indikator), K06 (saringan tapak dan alasan), F-TOL, K09 (422/409, kutipan dan halaman, konfirmasi), K10 (versi tapak dan laporan selisih), K12 (F-PORT, golden pelabuhan tidak berubah), K16 (peran, sel kecil, axe tanpa pelanggaran serius), K17 (status perlu telaah dan pemulihan versi) masing-masing memiliki tes dan bukti di `docs/evidence/`. |

## 6. Serah terima

Handoff mencakup: SHA integrasi dan branch, lokasi repo dan URL localhost, perintah setup/run/test, status K01–K19, bukti E2E dan rekonsiliasi angka, matriks cakupan dan kesenjangan data, kartu model atau bukti fallback, katalog sumber dan lisensi, temuan review beserta penanganannya, dan pekerjaan yang belum dapat diverifikasi beserta alasan. Pekerjaan manusia yang tersisa dicatat sebagai daftar tersendiri: permintaan data ke OPD, kesepakatan toleransi dan batas kelompok rentan, verifikasi lapangan, uji pengguna 24 peserta, persetujuan aturan teori. Jangan menyatakan hasil sintetis sebagai kesimpulan proyek aktual.
