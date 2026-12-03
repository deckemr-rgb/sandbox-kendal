# Operasi lokal

Jalankan PowerShell dari checkout Sandbox pada E:. Python 3.12, Node 22+, npm dan uv dibutuhkan. Jika ada beberapa interpreter, pakai `-Python` dengan jalur Python 3.12. Setup membuat virtualenv, cache, dan Chromium di checkout Sandbox. Semua angka demo sintetis.

~~~powershell
Set-Location E:/sandbox-kendal
.\scripts\setup.ps1 -Python E:/uv/python/cpython-3.12-windows-x86_64-none/python.exe
. .\scripts\enter-env.ps1
& .\.venv\Scripts\python.exe -m pytest
npm.cmd --prefix web run check
npm.cmd --prefix web run build
.\scripts\preview.ps1
npm.cmd --prefix web run test:e2e
$env:SANDBOX_WEB_TEST_URL='http://127.0.0.1:3040'
npm.cmd --prefix web run test:e2e
Remove-Item Env:SANDBOX_WEB_TEST_URL
.\scripts\acceptance.ps1
~~~

Preview produksi memakai loopback di 3040 untuk UI dan 3041 untuk API. `.runtime/preview-3040-3041.json` berisi PID dan SHA yang dilayani. Tetapkan `SANDBOX_RUNTIME_DIR` ke direktori E: terpisah sebelum pengujian restart/recovery. Log, SQLite, hasil run, screenshot dan unduhan pengujian diabaikan Git. Script build perlu `SANDBOX_API_URL` disetel sebelum build jika port API disesuaikan.

Keluaran HTML/CSV/JSON menggunakan paket hasil yang sama. Rute API di belakang proxy browser `/api`. Rincian implementasi ada pada [kontrak v1](contract-v1.md).


Suite Chromium dengan fixture menyalakan UI dan mock API di 3140 dan 3142. Saat `SANDBOX_WEB_TEST_URL` disetel, suite memakai preview nyata dan proxy same-origin. Skrip acceptance memakai API replay terpisah di 3141 dengan basis data baru. Ia menguji ulang input yang sama dan membandingkan paket lengkap, lalu menyimpan ekspor, log, metadata waktu, serta basis data replay di `.evidence/`.
