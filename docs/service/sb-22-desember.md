# SB-22 Desember · Layanan keputusan Kendal

Kontrak layanan mengikuti [integrasi gelombang 2](../mandat-desember/integrasi.md). FastAPI memakai /v3/kendal dan browser memakai /api/v3/kendal melalui rewrite Next. Koordinator memasang `api.include_router(kendal_router(_json_body))` dan memiliki `service/kendal_model.py`. Factory juga menerima `model=` dan `implementation_ref=` untuk tes lokal. Ia memakai `root` dan `code_ref` dari store v1 pada `app.state.store`.

| Metode | Rute relatif | Hasil |
| --- | --- | --- |
| GET | /snapshot | Snapshot publik SB-11, cutoff WIB, sumber, geografi, lapisan dan inventaris agregat REV-C bila tersedia |
| GET | /program | Katalog program, delapan kelompok formulir, prefill pilihan, paket model dan batas penggunaan lokal |
| POST | /proposals | 201 dan versi usulan lengkap. Untuk sunting kirim parent_version aktif. Klon baru mengirim clone_from dan parent_version null serta isi usulan lengkap. Parent basi memberi 409 |
| GET | /proposals/{proposal_ref} | Versi persis untuk dibuka kembali |
| POST | /runs | 201 untuk hasil pertama atau 200 dengan byte yang sama untuk proposal_ref dan seed yang sudah selesai |
| GET | /runs/{run_id} | Bundle kanonis berisi run_id, proposal_ref, manifest, status dan result |
| GET | /runs/{run_id}/context | Snapshot kondisi yang aman, paket biaya, pin model dan geografi, ID kasus, seed, hash proposal, grup, guncangan dan jumlah patch |
| POST | /runs/{run_id}/replay | Hash asal, hash hasil hitung ulang, input_hash dan matches. Versi yang tidak tersedia memberi 409 |
| GET | /runs/{run_id}/export/{json\|csv\|html} | Artefak laporan lokal dari bundle yang sama |

## Input, penyimpanan, dan replay

- Kirim JSON UTF-8 hingga 256 KiB. ID dan field mengikuti katalog. Patch REV-C wajib memakai field camelCase. Batasnya 500 patch, 12 cincin dan 500 koordinat 2D per poligon, serta 3.000 koordinat per usulan. Validator memeriksa extent editor Kendal, cincin tertutup, luas, persilangan, lubang, fase, tahun, operasi, ID asal dan datum. Kedalaman LWS tidak dipakai sebagai elevasi peta.
- Model proposal menerima lingkup Pelabuhan Kendal. Patch harus masuk fase aktif dan berada dalam kalender kasus serta horizon Program. Layanan menggeser awal konstruksi dan operasi dengan operation_delay_years dan menyimpan kalender tersebut bersama versi patch. GET program menyajikan kalender asal pada schedules. Kapasitas skalar adalah PH1 dalam ton/tahun. Kapasitas objek memakai ID fase aktif dengan PH1 dalam ton/tahun dan PH2/PH3 dalam TEU/tahun total.
- Kirim rupiah dan fraksi yang harus eksak sebagai string desimal. Dated funding memakai objek tahun kalender Program ke jumlah IDR nonnegatif. S-A hingga S-E adalah struktur kelembagaan yang diterima. Batas seed adalah 0–9.007.199.254.740.991.
- Container penyimpanan v3 adalah `kendal.sqlite3` dan `kendal-run-locks/` di bawah runtime E: yang sama dengan v1. Preview kedua dapat memakai direktori runtime E: berbeda. Transaksi SQLite WAL dengan retry menyimpan parent, pin dan hasil atomik. Trigger menjaga riwayat. Lock per run dirilis oleh OS jika proses berhenti. Ulangi POST yang sama untuk melanjutkan run yang belum menyimpan hasil. Komparasi sinkron berlangsung di threadpool. Jika waktu tunggu klaim mencapai 150 detik, respons 503 berisi run_id untuk retry.
- Hash input mengikat proposal persis, seed, versi kontrak/kode, katalog, snapshot kondisi, geografi, paket biaya dan bukti forecast yang dibaca model saat komputasi. Bentuk hash kondisi dari koordinator didukung, termasuk hash inventaris dan indeks tapak yang tersedia. Manifest hasil mencatat hash inventaris, payload dan indeks tapak sesuai pin. Referensi REV-C hasil lingkungan harus cocok dengan pin jika tersedia.
- Replay menjalankan compare dengan salinan proposal tersimpan dan seed asal. Layanan memeriksa pin sebelum dan sesudah komputasi, lalu menghitung ulang hash hasil kanonis. Arsip GET/ekspor tetap dapat dibaca dengan checksum tersimpan jika versi aktif kemudian berubah. Snapshot atau paket dengan ID yang sama dan proyeksi berbeda ditolak saat membuat pin baru.

## Fitur spasial

Browser membaca indeks REV-C lokal lewat `GET /wilayah-data/fitur?bbox=west,south,east,north&layers=road,school&offset=0&limit=100`. Filter `id`, `q` dan `admin` juga tersedia. Snapshot visual, query tapak dan akses jaringan memakai rute REV-C pada origin yang sama. Arahkan `REVC_RUNTIME_DIR` ke runtime REV-C berizin di E:. Respons fitur dan fallback tetap milik REV-C. Snapshot SB-22 menampilkan hitungan, cakupan, audit, hash dan referensi yang diizinkan dari manifest itu. [Kontrak REV-C](../dec-revc-geography-editor.md)

## Izin dan nilai ekspor

Snapshot adalah metadata publik dengan sumber berizin dan status cakupan. Program, proposal, run, context, replay dan ekspor dibatasi ke loopback. Preview dan proksi browser harus tetap terikat ke loopback. Layanan memeriksa peer, Host dan header lintas-origin atau forwarded. Model ini memakai batas akses host lokal. Autentikasi pengguna dan akses dari jaringan lain berada di luar kontrak.

Bundle keputusan lokal menyimpan agregat berizin, kode alasan, sumber dan locator dokumen yang diizinkan. Referensi restricted atau prohibited menahan nilai sebelum agregasi, termasuk pada evidence, annual_evidence dan linked_source_ids. Register privat hanya melaporkan status dan jumlah baris. Agregat WorldCover menyajikan luas menurut kelas dan nomor urut patch. Kurva, tornado, akar IRR dan risiko sedimentasi proyek hanya memuat nilai dan kategori yang diizinkan. Laporan Kendal v3.1 yang telah tersimpan memberi 409 run_projection_version_unavailable. Gunakan seed baru untuk membuat laporan v3.2. Data sumber, identitas yang ditahan, lokasi berkas lokal, riwayat observasi mentah, kohor kargo dan baris inventaris tidak ikut laporan. Ledger aktivitas merangkum kuantitas per tahun, tahap, kanal, geografi dan satuan. Angka regional per periode dan sensitivitas, pasangan lingkungan dan risiko, serta forecast ton/TEU memakai proyeksi laporan yang sama. JSON ekspor identik byte dengan GET run. CSV dan HTML memakai nilai persis dari bundle, dengan nol dan null tetap dibedakan oleh nilai/status. Impor kolom value CSV sebagai teks untuk menjaga digit saat membukanya di spreadsheet. Sel teks yang dapat dibaca sebagai formula diberi prefiks apostrof. HTML menggunakan escape dan tidak memuat skrip.

## Contoh dari API fixture sintetis awal

`POST /v3/kendal/proposals` menerima JSON berikut.

~~~json
{"proposal_id":"uji","parent_version":null,"case_id":"program-12","groups":{},"patches":[],"shocks":{}}
~~~

HTTP 201.

~~~json
{"case_id":"program-12","groups":{},"parent_version":null,"patches":[],"proposal_id":"uji","proposal_ref":"uji@1","shocks":{},"version":1}
~~~

`POST /v3/kendal/runs` menerima JSON berikut. HTTP 201 memberikan status `partial` dengan `result.finance.metrics.fnpv.value` persis `"-1234567890123456789.000123"` IDR. Nilai yang sama muncul di CSV dan HTML.

~~~json
{"proposal_ref":"uji@1","seed":9}
~~~

`POST /v3/kendal/runs/{run_id}/replay` mengembalikan HTTP 200 dengan badan berikut.

~~~json
{"input_hash":"5c6d0898da2c0e6942eb59ed97de36be4c5c4010420fadbd7a5a502c343f1f82","matches":true,"replayed_result_hash":"941fee33fb74ab16ea537eda84a354aab04f370488ca84a4b18f0a0ba1bc0e8c","run_id":"kendal-5c6d0898da2c0e6942eb59ed97de36be4c5c4010420fadbd7a5a502c343f1f82","stored_result_hash":"941fee33fb74ab16ea537eda84a354aab04f370488ca84a4b18f0a0ba1bc0e8c"}
~~~

Contoh penuh dan ketiga format tersimpan lokal di `.evidence/sb22/`. Run model gabungan mengecek tanpa program, Program −12 LWS dan Program −14 LWS melalui ASGI dengan router terdaftar, model koordinator, modul regional/lingkungan gelombang 2 dan artefak REV-C di E:. Ketiganya parsial dan replay cocok. Bukti `.evidence/sb22/joined-api-smoke.json` mencatat status, ID run, hitungan dan durasi. Integrasi preview browser dan gerbang kajian berada pada lingkup koordinator.

~~~powershell
. ./scripts/enter-env.ps1
& 'E:/sandbox-kendal/.venv/Scripts/python.exe' -m pytest -q -p no:cacheprovider --basetemp .tmp/pytest-sb22-final engine/tests tests/service tests/acceptance
~~~
