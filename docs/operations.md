# Operasi lokal

Jalankan PowerShell dari checkout Sandbox pada E:. Python 3.12, Node 22+, npm dan uv dibutuhkan. Jika ada beberapa interpreter, pakai `-Python` dengan jalur Python 3.12. Setup membuat virtualenv, cache, dan Chromium di checkout Sandbox. Data dasar PDRB dan tenaga kerja untuk simulasi dipatok ke publikasi BPS. Input proyek dan kebijakan dicatat sebagai asumsi skenario.

~~~powershell
Set-Location E:/sandbox-kendal
.\scripts\setup.ps1 -Python E:/uv/python/cpython-3.12-windows-x86_64-none/python.exe
. .\scripts\enter-env.ps1
& .\.venv\Scripts\python.exe -m pytest
node --test tests/gateway/atlas-gateway.test.mjs
npm.cmd --prefix web run check
npm.cmd --prefix web run build
.\scripts\preview.ps1
npm.cmd --prefix web run test:e2e
$env:SANDBOX_WEB_TEST_URL='http://127.0.0.1:3040'
node web/node_modules/@playwright/test/cli.js test --config tests/ui/atlas-sandbox.playwright.cjs
Remove-Item Env:SANDBOX_WEB_TEST_URL
.\scripts\acceptance.ps1
~~~

Preview produksi melayani Atlas dan Sandbox di `http://localhost:3040/`. Atlas Kendal harus sudah aktif di `127.0.0.1:3020` agar Ikhtisar dan modul Atlas bisa dimuat. Gateway menambahkan menu Simulasi yang membuka `/atlas/simulasi`. Kondisi awal Sandbox tersedia di `/kondisi`. UI internal Sandbox dan API memakai loopback port 3042 dan 3041. `.runtime/preview-3040-3041.json` berisi PID dan SHA yang dilayani. Tetapkan `SANDBOX_RUNTIME_DIR` ke direktori E: terpisah sebelum pengujian restart/recovery. Log, SQLite, hasil run, screenshot dan unduhan pengujian diabaikan Git. Script build perlu `SANDBOX_API_URL` disetel sebelum build jika port API disesuaikan.

Kalkulator Makro tersedia di `/atlas/kalkulator-makro`. Perhitungan PDRB, tenaga kerja, harga, dan kurs memakai snapshot makro Sandbox. Bagian perbandingan mengambil observasi ekonomi Kabupaten Kendal dari rilis Atlas secara baca-saja. Gunakan `SANDBOX_ATLAS_ECONOMY_DB` untuk menunjuk basis data SQLite rilis Atlas di lokasi lain.

Keluaran HTML/CSV/JSON menggunakan paket hasil yang sama. Rute API di belakang proxy browser `/api`. Rincian implementasi ada pada [kontrak v1](contract-v1.md).


Suite Chromium dengan fixture menyalakan UI dan mock API di 3140 dan 3142. Saat `SANDBOX_WEB_TEST_URL` disetel, suite memakai preview nyata dan proxy same-origin. Skrip acceptance memakai API replay terpisah di 3141 dengan basis data baru. Ia menguji ulang input yang sama dan membandingkan paket lengkap, lalu menyimpan ekspor, log, metadata waktu, serta basis data replay di `.evidence/`.
