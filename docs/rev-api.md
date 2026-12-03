# API Kabupaten Kendal

FastAPI melayani API revisi pada **/v2/county**. Browser mengaksesnya melalui proksi **/api/v2/county**. Kontrak pertukaran tetap mengacu pada [kontrak revisi](rev-contract.md) dan [skema bersama](../contracts/county/schema.json).

| Metode dan rute relatif ke /v2/county | Hasil |
|---|---|
| GET /metadata | 200 · versi kontrak v2, katalog metrik, sumber berizin, versi geografi |
| GET /scenarios | 200 · semua versi skenario, termasuk enam contoh sintetis kopi dan energi |
| GET /scenarios/{scenario_ref} | 200 · satu versi persis, misalnya kopi-sukorejo-plan@1 |
| POST /scenarios | 201 · ScenarioDraft langsung, lalu Scenario versi baru. Klon memakai clone_from dan scenario_id baru. Untuk menyunting, kirim ID yang sama tanpa clone_from. Versi baru mempertahankan asal klon dan project_id |
| POST /runs | 201 untuk run baru, 200 untuk paket yang sudah tersimpan. Isi baseline_ref dan scenario_refs berisi 1–4 alternatif unik. Urutan alternatif mengikuti permintaan dan ikut dipatok |
| GET /runs/{run_id} | 200 · RunBundle yang disimpan |
| GET /runs/{run_id}/context | 200 · katalog metrik, indeks, versi dan hash geografi dari snapshot run |
| POST /runs/{run_id}/replay | 200 · run_id, input_hash, result_hash hasil hitung ulang, dan matches |
| GET /runs/{run_id}/export/{json\|csv\|html} | 200 · ekspor dari run yang sama. JSON identik byte demi byte dengan GET run |

Kirim POST skenario dan run sebagai JSON UTF-8 hingga 256 KiB. Kesalahan memakai objek code, message, dan fields, termasuk jalur seperti inputs.funding_year. Setiap opsi merujuk versi baseline yang persis dan berbagi proyek, sektor, lokasi, kalender, mata uang, mode harga, dan tahun dasar. Tahun operasi dan umur dapat berubah. Harga memakai rupiah riil 2026 dan tingkat persentase memakai fraksi. Nol adalah nilai eksplisit. Null menyatakan data hilang. Angka pecahan yang kehilangan presisi saat disimpan ditolak. Tahun pendanaan wajib bila dana terikat diketahui, termasuk nol. Tahun sebelum awal kalender dapat mewakili dana yang sudah terikat. Manfaat alternatif publik dapat berlanjut atau berkurang pada setiap skenario. Kedua tahun opsional menetapkan periodenya sendiri dalam kalender bersama. Input tanpa kedua tahun mengikuti masa operasi versi tersebut. Opsional `input_evidence` menautkan sumber terdaftar dan tanggal ke suatu angka. API menyimpan nilai yang disitasi dan meminta konfirmasi ulang bila angka berubah. Komitmen setelah akhir kalender dicatat tanpa menutup gap dalam kalender.

## Penyimpanan dan reproduksi

SQLite menyimpan v2 pada **county.sqlite3** di direktori runtime yang sama dengan aplikasi. Operasi versi dan penyimpanan run memakai transaksi. Batasan unik menentukan pemenang deduplikasi lintas proses, dan trigger menjaga versi serta run tetap immutable. Isi run meliputi skenario persis, katalog metrik dan sumber, snapshot geografi, hash fixture dan kontrak, serta referensi implementasi. input_hash adalah SHA-256 dari snapshot kanonis tersebut. run_id berisi awalan county- dan input_hash lengkap. result_hash mengikuti daftar comparison kanonis dari engine sebelum manifest. Status partial menandakan kekurangan bukti yang dilaporkan hasil. Fallback proyeksi tetap tercatat pada forecast.

Replay menghitung ulang dengan fungsi kendal.county.run dan snapshot tersimpan, lalu membandingkan hash. Replay bisa berjalan setelah indeks geografi aktif hilang. Versi kode/model yang berbeda menghasilkan 409 replay_version_unavailable. Selisih hasil dengan versi yang sama menghasilkan matches=false dan hash baru untuk audit. Run asal tetap dapat diambil. Engine dibuka saat run atau replay membutuhkan model. Jika engine belum dapat dimuat, layanan memberi 503 engine_unavailable.

Runtime memuat [indeks geografi C](../contracts/county/geography-index.json) dan memeriksa cakupan 20 kecamatan, 286 desa/kelurahan, hierarki, koordinat, dan ID. Versi diambil dari indeks atau diturunkan dari hash snapshot. Saat indeks belum sah, metadata menampilkan geography_version=null, skenario tersimpan dan ekspor tetap dapat dibuka, serta penulisan skenario dan run baru memberi 503 geography_unavailable. Tes dapat menyuntikkan engine dan indeks kecil melalui create_app. Apabila isi fixture berubah pada referensi versi yang sudah tersimpan, penulisan baru memberi 503 county_fixture_conflict. Perbarui nomor versi fixture untuk melanjutkan. Gangguan penyimpanan v2 dilaporkan sebagai 503 county_storage_unavailable pada rute Kabupaten.

## Ekspor dan izin

CSV berbentuk satu baris per metrik untuk ringkasan, seri tahunan baseline/skenario/delta, geografi, horizon, sensitivitas dan ledger pendanaan. Deret menyertakan ID perbandingan dan ID skenario yang diukur. Pos outside dan unallocated memiliki kode khusus. Nilai disalin sebagai teks desimal persis, sehingga IDR utuh, angka negatif, nol dan sel kosong tetap berbeda. Impor kolom value sebagai teks jika spreadsheet membulatkan lebih dari 15 digit. CSV memakai ID wilayah, skenario, metrik, metode dan sumber. Atribusi lengkap sumber ada di manifest JSON dan HTML. Nama usulan disajikan hanya di paket JSON dan laporan HTML yang diloloskan dari markup. HTML siap cetak memuat manifest, sumber, skenario, kelayakan, proyeksi, sensitivitas, kebijakan dan seri delta. Gunakan CSV atau JSON untuk detail geografis.

Sumber eksternal harus terdaftar dengan atribusi dan izin CC0-1.0 atau CC-BY-4.0. Pengusul dapat memilih sumber asumsi isian lokal yang berstatus belum diverifikasi. Tanggal pada entri ini adalah tanggal versi metode, dan LicenseRef-LocalSimulation menandai ruang lingkup simulasi serta ekspor lokal. Masukkan angka agregat yang boleh digunakan. Izin distribusi atas data pihak ketiga tetap mengikuti sumber asal. Sumber terbatas, path lokal, atau asal tanpa izin ditolak sebelum perhitungan dan dicek kembali dari manifest tersimpan saat ekspor. URI fixture dikhususkan untuk sumber sintetis. Contoh kopi dan energi memakai data sintetis.

## Verifikasi lokal

Dari worktree Sandbox di E:, gunakan PowerShell dan Python bersama. Runner HTTP dalam proses tidak memerlukan port.

~~~powershell
$env:TEMP=(Resolve-Path .tmp).Path
$env:TMP=$env:TEMP
$env:PYTHONPYCACHEPREFIX=(Resolve-Path .cache/py).Path
& 'E:/sandbox-kendal/.venv/Scripts/python.exe' -m pytest tests/service/county -q -o cache_dir=.cache/py/pytest --basetemp=.tmp/pytest-county
~~~
