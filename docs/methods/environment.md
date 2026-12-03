# SB-14 Lingkungan dan risiko

Kedua modul mengekspor `run(context: Context) -> dict` sesuai kontrak v1. Gunakan
fixture `demo` dan `hand` untuk demonstrasi. Keluaran numerik berlaku dalam mode
sintetis. Snapshot di luar mode itu menghasilkan nilai kosong beralasan sampai
ada inventaris, bukti paparan, dan model risiko yang dapat diverifikasi.

## Inventaris lingkungan

`kendal.environment.run` menyajikan emisi skenario, emisi pembanding, dan selisih
proyek dikurangi pembanding dalam tCO₂e per tahun. Seri tersedia untuk geografi
utama dan fase yang relevan. Perbandingan memakai kalender yang sama. Jika
baseline mempunyai emisi positif atau belum terukur tanpa alokasi fase, selisih
fase tetap kosong. Agregat tahunan masih tersedia bila inventaris kedua sisi
lengkap pada batas perhitungannya. Salinan dengan input perhitungan identik dapat
memakai ledger yang tersedia di salah satu sisi. Nilai kosong tetap kosong.

| Komponen | Perhitungan dan batas |
|---|---|
| Penanganan kargo | Kuantitas teralokasi × faktor per TEU atau ton. Modul membaca `Context.activity` dan `Context.baseline_activity` atau hasil terkait di `Context.upstream`. Hanya channel `physical` pada geografi utama yang masuk inventaris penanganan. Kuantitas ledger sudah teralokasi sehingga faktor fraksi tidak dikalikan lagi. |
| Keruk modal | Volume paket dibagi merata pada tahun konstruksi sampai satu tahun sebelum operasi. Keterlambatan menggeser kedua ujung jadwal dan horizon kalender tetap. Jika hasil upstream activity menyertakan seri `operation_year`, modul memakai tahun operasi tersebut dan mempertahankan durasi konstruksi. Paket bertanda `depth_path` dipilih sesuai jalur. Pada jalur −12 LWS, PH3 memakai paket residual −12 ke −14 jika aktif. Jalur −14 sudah memasukkan pendalaman itu pada PH2. |
| Sedimentasi dan keruk pemeliharaan | Volume tahunan dikali `sedimentation_multiplier` dan, bila disediakan, faktor `maintenance_depth_multipliers` untuk kedalaman yang telah beroperasi. Kedalaman beroperasi terakhir berlaku sampai tahap baru mulai beroperasi. Pemeliharaan dimodelkan sebagai volume sedimen yang perlu diangkat, dan emisinya dihitung dengan faktor keruk. Angka pemeliharaan untuk port eksisting dapat diberikan melalui `baseline_annual_sediment_m3`. |

`diagnostics.inventory` memuat sisi skenario, tahun, fase, geografi, ID kegiatan,
kuantitas, faktor, emisi, sumber kegiatan, sumber faktor, dan alasan nilai kosong.
`ledger` berisi alokasi v1 pada channel khusus lingkungan untuk keruk modal dan
penanganan dari ledger bersama. `dredging_volume` membawa volume keruk modal.
`sedimentation` membawa volume pemeliharaan. Jumlahkan seri tahunan total
untuk horizon. Gunakan rincian fase untuk menelusuri total.

Jika ledger belum tersedia, fallback sintetis penanganan memakai basis pasar
masing-masing unit, pertumbuhan dari tahun awal, bagian tangkapan, batas kapasitas
fase, dan ramp sejak awal operasi fase. Sebelum operasi tahap pertama dan
untuk port eksisting, fallback memakai jumlah tahunan `baseline_emissions`.
Komponen pemeliharaan eksisting yang diketahui tetap tampil sebagai volume,
dengan emisinya tercakup oleh agregat tersebut. Ketika memakai ledger bersama,
komponen pemeliharaan eksisting perlu input volume terpisah. Jika volume itu
hilang, total emisi pembanding pada cakupan model tetap kosong.

Cakupan emisi terbatas pada penanganan kargo di pelabuhan dan keruk yang
dimodelkan. Inventaris perjalanan rute alternatif dan pesaing, emisi konstruksi
di luar pengerukan, operasi lain, dan penempatan material keruk masih kosong
beralasan. Kekeruhan, habitat, kualitas air, serta paparan rob dan kenaikan
muka laut tampil sebagai indikator nonmoneter berstatus `missing_input`.
`diagnostics.layers` memuat wilayah, unit, dan tempat untuk tanggal, resolusi,
metode, tingkat kepastian, proyek, serta pembanding. Pengisian layer membutuhkan
sumber geospasial atau pengamatan yang cocok dengan geografi dan periode model.

`diagnostics.mitigation` menautkan satu referensi biaya
`public_mitigation_idr` dan pemilik pembukuannya, yaitu `finance`. Environment
menyajikan metadata tindakan dan pihak penanggung jika tersedia. Seluruh alokasi
environment berbentuk kuantitas fisik. Efektivitas mitigasi dan risiko residual
tetap kosong sampai model atau bukti mendukung perhitungan.

## Sensitivitas dan risiko

`kendal.risk.run` memasukkan seluruh keluaran di `diagnostics` pada bentuk
`module_result` v1. Gunakan objek itu untuk payload `ComparisonResult.risks`.
Tiap faktor diuji pada batas bawah dan atas asumsi terhadap titik referensi.
Rentang berasal dari asumsi skenario. Faktor mencakup CAPEX dari estimasi biaya,
keterlambatan, permintaan, kurs, sedimentasi, kandungan lokal, dan risiko pesisir.
Skenario tekanan mencakup keterlambatan, permintaan rendah, tekanan biaya
(CAPEX, kurs, sedimentasi), dan kombinasi semua batas yang merugikan.

CAPEX, keterlambatan, dan kandungan lokal memengaruhi kasus proyek. Permintaan,
kurs, sedimentasi, dan risiko pesisir memberi perubahan relatif yang sama pada
proyek dan pembanding. Bila nilai referensi proyek nol, dipakai perubahan aditif
yang sama. Jika perubahan melampaui batas pembanding, kasus tampil kosong
beralasan. Kalender dan basis harga dijaga sepanjang perbandingan.

Rentang hasil per faktor adalah maksimum dikurangi minimum di antara kasus batas
bawah, referensi, dan batas atas. Peringkat dihitung per hasil. Ambang perubahan
tanda FNPV/ENPV atau kemunculan gap didekati dengan biseksi sampai delapan langkah
pada interval yang menunjukkan perpindahan. Delay memakai tahun bulat.
Pemeriksaan ini mencakup perpindahan yang terkurung titik uji. Skenario terburuk
dilaporkan per ukuran dari kasus referensi, batas sensitivitas, dan tekanan.

Secara default modul memakai hasil `upstream["finance"]` untuk referensi bila
tersedia dan memanggil `kendal.finance.run` untuk skenario hasil perturbasi.
Dependency ini membaca MetricPoint FNPV, ENPV, dan gap pendanaan dalam IDR riil
pada periode penuh tanpa fase. Untuk perubahan permintaan atau delay, jalur
runtime menghitung ulang forecast dan activity pada kedua sisi. Bila ledger
bersama sebelumnya tersedia dan penghitungan ulang gagal, hasil kasus kosong
beralasan. Jika ledger belum pernah tersedia, finance dapat memakai fallback
yang dimilikinya. Pada base SB-14, finance dan activity berupa stub. Kisaran
faktor dan konfigurasi kasus masih tampil, sedangkan hasil finansial menunggu
evaluator. Perubahan faktor yang memang belum digunakan oleh model penerima
dapat menghasilkan `no_response_observed` atau nilai kosong. Hasil tersebut
menunjukkan cakupan model yang sedang dijalankan.

Panggil `risk.run(context, evaluator=callable, evaluator_proxies=metadata)`
untuk evaluasi eksplisit. Callable menerima Context perturbasi dan
mengembalikan mapping `fnpv`, `enpv`, dan `funding_gap` sebagai Decimal, angka,
string desimal, atau `None`. Ketiganya memakai IDR riil tahun dasar. Callable
memakai ulang atau menghitung ulang aktivitas sesuai cakupan model, menjaga
input versi tetap utuh, dan membukukan biaya mitigasi melalui satu jalur
pembiayaan. `evaluator_proxies` dapat berisi keterangan proxy yang akan
ditampilkan pengguna. Implementasi SB-14 tidak membuat proxy finansial bawaan.

### Simulasi parameter

Monte Carlo membutuhkan nama dan batas distribusi eksplisit serta korelasi yang
bisa diasosiasikan dengan urutan faktor. Matriks demo 2 × 2 tanpa nama faktor
atau distribusi menghasilkan `DISTRIBUTIONS_MISSING`. Berikut contoh
`context.inputs["risk"]` yang seluruh parameternya sintetis.

```json
{
  "draws": 512,
  "correlation_order": ["capex_multiplier", "demand_multiplier"],
  "correlation": [[1, -0.25], [-0.25, 1]],
  "distributions": {
    "capex_multiplier": {"kind": "triangular", "lower": 0.75, "mode": 1, "upper": 1.5},
    "demand_multiplier": {"kind": "uniform", "lower": 0.5, "upper": 1.5}
  }
}
```

Matriks korelasi laten harus simetris dengan diagonal satu dan positif
semidefinit. Copula Gaussian menghasilkan pertalian antarparameter, kemudian
CDF invers menghasilkan distribusi uniform, triangular, atau
`discrete_uniform` untuk delay. Seluruh distribusi dibatasi oleh rentang
asumsi proyek. Faktor tanpa distribusi tetap di titik referensi. Seed berasal
dari ScenarioSpec, dan hasil deterministik pada lingkungan dependensi yang sama.
Rentang 2–4.096 draw mendukung uji kecil dan pembatasan beban. Keluaran memakai
jenis interval `parameter`, korelasi laten target dan sampel, korelasi sampel
parameter hasil transformasi, jumlah draw valid, serta pergeseran q10/q50/q90
antara separuh sampel pertama dan sampel penuh. Interval dengan draw yang hilang
bersifat kondisional pada draw valid. Estimasi frekuensi negatif atau gap hanya
ditampilkan untuk ukuran dengan hasil lengkap pada seluruh draw. Frekuensi ini
berlaku pada parameter yang dipilih dan tidak menetapkan akurasi prakiraan atau
konvergensi. Horizon validasi prakiraan masih kosong.

## Jangkar sintetis dan pemeriksaan

- Inventaris satu fase memberi 10 × 2 + 5 × 4 = 40 tCO₂e. Baseline 30 tCO₂e
  menghasilkan selisih +10 tCO₂e. Menghapus faktor keruk membuat total dan
  selisih pada tahun terdampak kosong, sementara volume keruk tetap terukur.
- Total keruk modal demo untuk kedua Program tiga tahap adalah 3.200.000 m³.
  PH2 jalur −12 memuat 1.500.000 m³ dan PH3 memuat residual 800.000 m³.
  PH2 jalur −14 memuat 2.300.000 m³. PH3 pada jalur itu memiliki nol keruk modal.
  Pemeliharaan dibedakan jika faktor per kedalaman diberikan.
- Evaluator eksplisit pada tes risiko memakai arus kas jangkar −100, +60, +60
  dan tingkat diskonto 10%. FNPV referensi sekitar 4,132231 IDR uji dan gap awal
  30 IDR uji ketika pendanaan yang tersedia 70 IDR uji. Respons FX, sedimentasi,
  pesisir dan kandungan lokal yang ditambahkan ke evaluator pengujian adalah
  proxy sintetis untuk memastikan penerusan parameter.

```powershell
& 'E:/sandbox-kendal/.venv/Scripts/python.exe' -m pytest engine/tests/environment engine/tests/risk -q
```
