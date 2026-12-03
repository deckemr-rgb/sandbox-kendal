
# REV-D · Alur analisis Pemda

Basis implementasi `cfcdbbb9cc645e32e36b73934350b84acb003e07`, kontrak `docs/rev-contract.md`, contoh kopi dan energi serta fixture hitung tangan di `contracts/county/`.

| Mandat | Perilaku layar |
| --- | --- |
| REV-01 | Wizard membuat proyek dengan ID stabil dan versi tanpa proyek. Klon versi tersebut untuk membuat kasus rencana, lalu klon kasus rencana untuk uji tekanan. Edit menyimpan versi baru pada ID yang sama. Pilihan pembanding menunjuk versi persis pada proyek, tapak, kalender dan basis harga yang sepadan. API menerima 1–4 alternatif per run. Wizard menyajikan basis harga riil IDR 2026, harga sebagai rupiah penuh, jadwal, CAPEX, OPEX, pendapatan, komitmen dan tahun pendanaan, diskonto, penggerak, sumber serta penggunaan alternatif dana publik. |
| REV-02 | Dashboard menggabungkan kode wilayah indeks dengan nilai spasial pada tahun dan skenario aktif. Peta C menerima `level`, `rows`, `dimension`, `chosen`, `site`, `onSelect` dan `presentation`. Kabupaten menampilkan agregat paket, tabel membuka kecamatan lalu desa/kelurahan lewat keyboard, dan tombol kembali memulihkan fokus. Pos belum teralokasi dan luar Kendal tampil tersendiri. Jika indeks gagal dimuat, tabel membaca kode dari paket. Peta memuat informasi status aset, padanan 2D, penanda dan legenda dari modul C. |
| REV-03 | Pemilih sosial, ekonomi, lingkungan dan trickle-down menampilkan pembanding, skenario dan delta dari API. Tabel menampilkan nilai, satuan, status serta kode alasan. Kebocoran luar Kendal dibaca dari pos luar. Radius proksi dibaca dari input yang dipatok. Nilai paparan dan profil tetap kosong apabila bukti belum tersedia. |
| REV-04 | Ringkasan membandingkan NPV, IRR, kebutuhan pendanaan puncak, gap, dan tahun gap. Bila paket memuatnya, UI menampilkan saldo sebelum/sesudah dana, sensitivitas, dan ambang perubahan keputusan. Panel Pemda membaca kondisi, dasar analitis, status, tanggung jawab dan pemantauan dari paket. Tahun dana dapat mendahului atau melampaui kalender analisis. |
| REV-05 | Seri tahunan menampilkan kondisi tanpa proyek, opsi dan delta. Ringkasan 5/10/20/30 tahun memakai jendela, jumlah tahun tercakup dan nilai yang sudah dihitung engine. Status prakiraan, rentang pengali, alasan fallback dan kartu model tampil sesuai paket. |
| REV-06 | Halaman menampilkan ID run, hash, versi, sumber dan lisensi, metode per indikator serta input yang dipatok. Muat ulang halaman membuka ID run pada URL. Peta, tabel dan unduhan JSON/CSV/HTML merujuk run yang sama. Replay memeriksa ID, kedua hash dan hasil perbandingan dari layanan. |

## Keputusan UI dan batas bukti

- Judul versi baseline menjadi label proyek di pemilih. Kontrak menyediakan `label` pada skenario dan `project_id`, sedangkan proyek dan skenario baru memakai ID acak stabil. Wizard meminta pengguna memilih sumber dari katalog API. Profil penerima, hasil lingkungan, ambang dan caveat mengikuti bukti yang tersedia pada paket.
- Perbandingan awal memakai versi baseline yang tersedia, lalu memilih satu versi rencana dan satu tekanan yang cocok bila tersedia. Run dimulai setelah pengguna menekan **Jalankan perbandingan**. Form membedakan data kosong dari nol dan menampilkan bidang yang dikembalikan pada galat validasi API. Penggantian pilihan tetap menampilkan ID run yang sedang dibaca.
- Tabel menampilkan pembulatan dua desimal dengan nilai desimal mentah pada tooltip. JSON/CSV/HTML diambil dari endpoint paket tersimpan. Peramban memilih tahun, skenario dan kode wilayah untuk penyajian. Perhitungan proyeksi dan rekonsiliasi berada di engine.
- Angka browser test merupakan respons mock dari kontrak. Jangkar uji UI memakai NPV 4,13, gap 30, emisi 40 proyek dan 30 pembanding dengan delta 10, serta nilai tambah pemasok 10. Fixture peta pengujian WebGL memakai geometri sederhana sintetis. Verifikasi medan Atlas dan replay terhadap API/engine hasil integrasi merupakan acceptance integrasi.

## Menjalankan verifikasi lokal

Jalankan dari `E:/sandbox-kendal/.worktrees/rev-d` di PowerShell. Pakai distribusi Node dan cache browser bersama di E:. Next Webpack dapat membaca junction dependensi yang ada pada worktree. Turbopack di SHA dasar gagal meresolusi paket Next di luar root worktree.

~~~powershell
New-Item -ItemType Directory -Force -Path .tmp,.cache/py | Out-Null
$env:TEMP = $env:TMP = Join-Path (Get-Location) '.tmp'
$env:PYTHONPYCACHEPREFIX = Join-Path (Get-Location) '.cache/py'
$env:PLAYWRIGHT_BROWSERS_PATH = 'E:/sandbox-kendal/.cache/playwright'
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:SANDBOX_WEB_PORT = '3175'
$env:SANDBOX_MOCK_PORT = '3176'
$env:SANDBOX_API_URL = 'http://127.0.0.1:3176'
$env:SANDBOX_ATLAS_URL = 'http://127.0.0.1:3176'
~~~

Di sesi pertama, jalankan `node web/node_modules/next/dist/bin/next dev web --webpack -H 127.0.0.1 -p 3175`. Untuk uji pelabuhan v1, jalankan `$env:SB23_MOCK_PORT = '3176'` dan `node tests/ui/mock-api.mjs` di sesi kedua. Di sesi uji dengan variabel di atas, jalankan perintah berikut.

~~~powershell
$env:SANDBOX_WEB_TEST_URL = 'http://127.0.0.1:3175'
node web/node_modules/@playwright/test/cli.js test -c web/playwright.config.ts kabupaten.spec.ts --output=.tmp/rev-d-ui
node web/node_modules/typescript/bin/tsc --noEmit -p web/tsconfig.json --tsBuildInfoFile .cache/py/rev-d.tsbuildinfo
node web/node_modules/next/dist/bin/next build web --webpack
& E:/sandbox-kendal/.venv/Scripts/python.exe -m pytest engine/tests tests/service -o cache_dir=.cache/py/pytest
~~~

Playwright mengintersep county v2 dan aset peta di file spek. Kedua proyek Chromium menguji fokus saat masuk dan kembali dari desa, pemilihan tahun, perubahan indikator, fallback peta, dan lebar dokumen terhadap viewport. Bukti visual `kabupaten.png` dan `peta-2d.png` ada di direktori keluaran Playwright masing-masing proyek.

## Hasil verifikasi REV-D

- Playwright kabupaten, **8/8** pada Chromium 1440×1000 dan 390×844. Pemeriksaan Axe WCAG A/AA tidak menemukan pelanggaran pada halaman hasil yang diuji. Fokus keyboard terlihat, kembali dari desa atau kecamatan memulihkan fokus, dan dokumen tidak mengalami overflow horizontal. Artefak ada di `.tmp/rev-d-checked/`.
- Regresi pelabuhan v1, **9/10** pada putaran gabungan dengan mock port 3176. Uji pemulihan koneksi status di desktop sempat melewati batas waktu 5 detik pada putaran gabungan, lalu lulus saat diulang secara terisolasi. Jejak ada di `.tmp/rev-d-final/` dan `.tmp/rev-d-v1-retry/`.
- Pytest basis engine dan service, **176 lulus** dengan satu deprecation warning pada Starlette TestClient.
