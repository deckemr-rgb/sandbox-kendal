# SB-21 · Prakiraan permintaan dan ledger aktivitas

SB-21 memakai data dan parameter sintetis. Hasil menggambarkan skenario eks-ante. Identifikasi dampak kausal dan kalibrasi kasus rencana Kendal memerlukan bukti dan kajian terpisah.

## Kontrak pemanggilan

- `forecast.run(Context)` membaca `inputs["forecast"]["history"]`. Orkestrator menyalin `fixture("demo")["forecast_history"]` ke namespace itu. Satu baris meliputi `year`, `target`, `evidence_class: "synthetic"`, `geography_id` dan `available_year` atau tanggal rilis/revisi ISO. Unit default `ton`. Fixture integrasi menetapkan unit `ton` dan `TEU` secara eksplisit. Baris geografi lain dikeluarkan dari estimasi.
- Forecast mengembalikan `diagnostics.series[unit]` dengan `annual` dan `model_card`. Seri ini melaporkan permintaan pasar sebelum pengali skenario. `activity.run(Context)` memakai prediksi yang cocok dengan snapshot, geografi, horizon dan hash input forecast. Saat dipanggil mandiri, activity menjalankan forecast sendiri. Hasil activity untuk setiap dunia dipasang pada `Context.activity` atau `Context.baseline_activity`, bersama hasil modul pada `upstream["activity"]` dan `upstream["baseline_activity"]`. Risk dapat menghitung ulang kedua ledger setelah shock.
- Activity menerbitkan `market_demand` (TEU sesudah pengali skenario), `capacity` (TEU efektif), `throughput` (TEU fisik), `throughput_bulk` (ton fisik), serta `operation_year` untuk Program dan tiap fase. Permintaan dan kapasitas ton ada di diagnostik tahunan. Throughput tahunan Program dapat diringkas dengan horizon 5/10/20/30 tahun melalui `kendal.horizons.horizon_summary`. Tahun sesudah akhir horizon menggunakan penanda cakupan yang terpotong.

## Model, embargo, dan uji

Unit dan geografi dimodelkan terpisah. Forecast memakai data yang tersedia paling lambat pada tanggal minimum antara akhir tahun sebelum horizon dan `snapshot.publication_cutoff`. Bila hanya ada `available_year`, data tersedia pada 31 Desember tahun tersebut. Tanggal rilis atau revisi yang lebih spesifik dipakai bila tahun ketersediaan mengizinkan. Duplikat persis dari vintage yang sama disatukan. Nilai target yang bertentangan pada tanggal dan basis yang sama menggagalkan forecast. Data berstatus nonsintetis berada di luar kalibrasi SB-21.

Rolling-origin memakai jendela berkembang dengan satu target tahunan ke depan. Setiap lipatan melatih model pada vintage terakhir yang tersedia di origin. Ridge memakai tahun kalender serta lag target satu dan dua tahun yang sudah tersedia pada origin historis setiap baris fitur. Kolom fitur mentah, termasuk `year_index` demo, diabaikan. Runner membangun indeks waktu sendiri dan merekam nama fitur input yang diabaikan. Skor memakai vintage pertama yang ada di riwayat dan sudah tersedia sebelum cutoff evaluasi.

| Model | Metode |
| --- | --- |
| Naive | Nilai terakhir yang tersedia saat origin. |
| Tren | Least squares NumPy pada indeks tahun kalender. Prakiraan dibatasi minimum nol. |
| Ridge | Regresi NumPy dengan tiga fitur, normalisasi berdasarkan data latih per lipatan, penalti L2 0,1 dan intersep bebas penalti. Prakiraan dibatasi minimum nol. Lag tahun yang belum teramati diisi secara rekursif dari prediksi sendiri. |

Tolok ukur dihitung dengan MAE terkecil, dengan prioritas naive pada seri. Skill adalah `1 − MAE ridge / MAE benchmark` pada lipatan yang sama dan kosong ketika MAE pembanding nol. Bias adalah rata-rata prediksi dikurangi aktual. Pita proyeksi 80% memakai radius galat absolut dari prediksi terdahulu dengan realisasi yang sudah dirilis pada origin. Cakupan dihitung hanya pada lipatan yang sudah memiliki radius. Pita keluaran dipublikasikan pada lead satu tahun dari origin akhir tahun ketika jumlah lipatan interval dan ambang cakupan terpenuhi. Horizon berikutnya hanya memuat lintasan titik ilustratif.

Gerbang v1 membutuhkan 24 observasi unik, 12 baris pelatihan kandidat yang lengkap per fit, minimal enam lipatan, skill ≥5%, serta cakupan ≥65% dari setidaknya enam lipatan interval. Kandidat yang tidak memenuhi gerbang memakai benchmark. Tanpa riwayat yang bisa dilatih, activity memakai pangkalan sintetis dan pertumbuhan `competitor_growth` bila tersedia. Card menyimpan origin, cutoff pelatihan tiap lipatan, audit vintage, skor, fit dan koefisien, benchmark, serta alasan fallback. Cakupan ini berasal dari backtest satu wilayah yang juga dipakai untuk pemilihan model. Validasi independen antarwilayah, validasi lead panjang, pemantauan drift produksi dan data aktual masih terbuka.

### Bukti kalibrasi sintetis pada fixture demo

Seri peti kemas sintetis memiliki 40 observasi hingga 2025. Ridge lulus dan dipilih pada run fixture. Nilai bias dan MAE berikut dalam TEU.

| Model | Lipatan | MAE | Bias | Lipatan interval | Cakupan |
| --- | ---: | ---: | ---: | ---: | ---: |
| Naive | 28 | 1.695,36 | −1.695,36 | 22 | 100,0% |
| Tren | 28 | 474,05 | +10,17 | 22 | 86,4% |
| Ridge | 26 | 433,39 | −121,68 | 20 | 90,0% |

Skill ridge terhadap tren pada 26 lipatan yang sama mencapai 8,4%. Seri curah sintetis memakai tren. Pada lipatan berpasangan, skill ridge curah 1,0% berada di bawah ambang 5%. MAE tren curah 917,62 ton pada 28 lipatan dan cakupan interval 81,8% pada lipatan yang dapat dievaluasi. Kasus uji juga mencakup semua target nol, riwayat pendek atau kosong, duplikat bertentangan, fitur masa depan, rilis tertunda dan revisi melewati cutoff.

## Alokasi, kapasitas, dan kalender

- Basis permintaan tahunan memakai prakiraan per unit atau pangkalan `bulk_base`/`teu_base` × `(1 + competitor_growth)^t`, kemudian dikalikan `demand_multiplier` dari kasus. Parameter activity memakai prioritas shock, asumsi skenario, lalu konfigurasi. Dua dunia dengan basis dan shock yang sama memiliki pool yang sama. Baseline tanpa fase mengalihkan pool ke rute eksternal dan dinamis mengikuti seri permintaan. Finance tetap menghitung pendapatan dan OPEX operasi minimum dengan `baseline_growth`.
- Pembeda potongan adalah `<root>/<tahun>/<potongan>` dengan root dari `ProjectSpec.cargo_slice_ids`. Potongan `1` mewakili pasar yang semula melalui Tanjung Emas (`competitor`) dan potongan `2` pasar Batang (`alternate_route`). Porsi Batang memakai `alternate_route_share`. ID potongan tetap sama antar dunia dan antar baris rute/fisik. Tiap volume tangkapan Kendal dibagi proporsional ke potongan asal. Sisa setiap potongan tetap pada rute asal. `quantity` adalah volume teralokasi yang siap dijumlah. Fraction fisik dan sisa berjumlah satu per potongan berkuantitas positif dan nol untuk potongan kosong.
- Register integrasi memakai 33.74 untuk Tanjung Emas dan 33.25 untuk Batang. Nama rute, penanda proksi dan suffix tersedia di `diagnostics.routes`. Konfigurasi rute opsional diperiksa terhadap register. Untuk agregasi regional, fixture memetakan kedua kode ke `33-rest`. Jika registry hanya memuat kode provinsi, jalur cadangan memakai 33 dan memerlukan padanan eksplisit.
- Kanal fisik khusus lokasi proyek. Curah dikerjakan PH1. Peti kemas beralih dari PH2 ke PH3 saat PH3 beroperasi. Kapasitas PH2 membaca slot −12 atau −14 LWS. Slot ketiga adalah kapasitas total model saat PH3 mengambil alih. Tangkapan fisik adalah `min(pool × capture_share, kapasitas nominal) × ramp`. Ramp mulai pada `1/ramp_years` dan naik sampai satu. Volume disimpan pada resolusi komputasi 10⁻⁹ ton atau TEU secara turun, dengan sisa aritmetis tetap pada rute asal. Fraksi tersimpan memakai 18 desimal dengan komplementer pada rute asal.
- Pergeseran konstruksi dan operasi mengikuti `finance.allocations.actual_schedule`. Delay berlaku seragam untuk seluruh fase. Pemeriksaan PH3 memakai ambang utilisasi ilustratif 75% dan menghitung tahun pertama yang memenuhi ambang jika kapasitas PH2 dipertahankan. Kasus Program pada fixture memakai jadwal konstruksi yang dinyatakan agar kedua jalur teknis dapat dibandingkan. Penyesuaian jadwal otomatis dan elastisitas tarif masih terbuka. Tarif diterapkan dalam finance ke volume fisik. Saat PH3 mengambil alih, ramp PH3 dapat menurunkan volume sementara. Rekonstruksi inkremental PH3 di finance memakai redispatch volume Program yang terealisasi dan bisa berbeda dari hasil menjalankan skenario PH1+2 secara mandiri.
- Ledger memuat kargo saja. Finance dan environment memegang register dan alokasi konstruksi. Kasus tanpa fase memiliki kapasitas dan throughput Kendal nol untuk aktivitas yang dimodelkan. Bila basis kargo, rute atau kapasitas yang diperlukan kosong, diagnosa tahunan menjelaskan lubangnya. Modul menahan ledger yang tidak lengkap supaya konsumen dapat membedakannya dari buku aktivitas berisi nol. Finance dapat memakai fallback lokalnya jika ledger belum tersedia, sehingga integrator perlu meneruskan status dan alasan activity ke ringkasan hasil.

## Verifikasi integrasi

Tes fokus menggabungkan ledger dari dua dunia melalui intake SB-11, finance, regional dan regenerasi risk. Jangkar sintetis memakai keterlambatan tiga tahun. Pada 2036, PH2 menangani 325 TEU dan PH1 650 ton. Dengan tarif fixture, pendapatan dan pengalihan putaran pertama yang cocok sama-sama Rp264.875.000. Uji ini juga menegakkan fase PH3 setelah pergeseran, perpindahan satu kali antar tahap, identitas potongan yang stabil, cakupan tiap tahun, nol yang eksplisit, serta kapasitas yang belum tersedia.

```powershell
& 'E:/sandbox-kendal/.venv/Scripts/python.exe' -m pytest -q engine/tests/forecast engine/tests/activity -o cache_dir=.cache/pytest
```
