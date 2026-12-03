# SB-14 Lingkungan, mobilitas dan risiko Pelabuhan Kendal

Dasar implementasi `d8e0911`. Entrypoint Desember
`kendal.environment.port.assess_port(context, modeled, baseline, financial, proposal)`
membaca dua hasil `kendal.activity.run` dan keluaran `finance_for_scope`.
`kendal.environment.run` dan `kendal.risk.run` tetap menjadi entrypoint v1.

## Keluaran untuk integrasi

- `metrics` berisi MetricPoint yang memakai ID skenario Versi, tahun atau periode,
  fase bila dapat ditelusuri, satuan, status, alasan dan ID sumber. Metrik utama
  ialah `emissions_project`, `emissions_baseline`, `emissions_net`,
  `dredging_volume`, `sedimentation`, `truck_trips` dan
  `vessel_calls_equivalent`. Kuantitas selain emisi memakai akhiran
  `_baseline` dan `_delta` untuk pembanding. Total tahunan digunakan untuk
  ringkasan horizon. Baris fase menjadi rincian.
- `diagnostics.comparison` menyajikan tiga sel per ukuran, pada kalender,
  unit, wilayah, metode dan fase yang sama jika tersedia. Muatan rute
  Tanjung Emas, Batang dan residu `unallocated` diukur terpisah sebagai
  TEU atau ton. Jumlah ritase tahunan mengikuti konversi SB-21.
  Waktu dan jarak akses berasal dari perbandingan jaringan REV-C yang dipatok.
- `diagnostics.inventory` menautkan kuantitas, emisi, ID alokasi, aset atau
  potongan kargo, faktor dan sumber yang dipakai. `diagnostics.coverage`
  mencatat jumlah baris dan subtotal yang terukur, termasuk saat total tidak
  dapat dihitung. `diagnostics.risk` memuat kedalaman, fase, rentang rekayasa,
  risiko sedimentasi, gap pendanaan serta referensi satu jalur pembukuan mitigasi.
  `diagnostics.layers` mencatat versi, periode, resolusi dan status skrining.
- Keluaran berlabel `local_only`. Geometri mentah, registri faktor utuh,
  data jalan dan path sumber tidak disertakan. Referensi yang ditandai
  terbatas pada snapshot menahan kuantitas atau faktor terkait.

## Inventaris, cakupan dan pembanding

Asesmen membaca `diagnostics.activity_rows` dari tiap hasil SB-21. Ia memakai
alokasi kargo `cargo_physical` di Kendal, keruk modal, keruk pemeliharaan,
ritase dan panggilan kapal ekuivalen masing-masing satu kali per ID.
Rentang keruk modal SB-21 merupakan rentang per tahap. Kedalaman LWS dan
komponen pendalaman residual berada dalam volume modal yang sama.
Kargo yang dialihkan dan yang belum teralokasi tetap dapat ditelusuri
melalui ukuran mobilitasnya. Emisi pelabuhan alternatif dan koridor
memerlukan inventaris masing-masing. Ritase, panggilan dan keruk yang
dilaporkan mencakup aktivitas yang dimodelkan. Aktivitas eksisting di
luar paket tetap menjadi kesenjangan bukti.

Faktor berganda untuk satu unit harus dirumuskan menjadi satu faktor
intensitas dengan identitas versi sendiri dan basis aktivitas yang sepadan.
Masukan opsional `context.inputs["environment"]["factors"]` diindeks
`[activity_type][unit]`. Satu faktor berisi `value`, `unit` seperti
`tCO2e/m3`, `factor_id`, `source_ids` dan status izin bila tersedia.
Kalikan jumlah aktivitas dengan faktor dan gunakan desimal tanpa pembulatan
tahunan tambahan. Aktivitas nol eksplisit memberi emisi nol. Aktivitas
positif tanpa faktor membuat total pada sisi dan fase terkait kosong.
Jenis aktivitas tambahan dengan unit eksplisit dapat mencakup
`equipment_hours` (h), `electricity_use` (kWh), `water_use` (m3) dan
`waste_generated` (ton) jika produsen ledger menyediakan barisnya.
Ketiadaan baris dilaporkan dalam cakupan. Data kualitas air, kekeruhan,
pembuangan material, drainase, kapasitas utilitas dan zonasi memiliki
alasan kekurangan tersendiri.

Selisih dihitung ketika kedua angka tersedia dan ruang lingkupnya cocok.
Kegagalan, ID alokasi ganda, baseline yang hilang, atau guncangan yang belum
dipasangkan menghasilkan status beralasan. Jika guncangan mengubah jadwal,
asesmen mengikuti jadwal aktual dari SB-21. `sediment_multiplier` merupakan
nama driver aktivitas SB-21. Koordinator perlu menerjemahkan alias
`sedimentation_multiplier` sebelum menjalankan kedua sisi bila alias dipakai.
Kelompok isian dan guncangan di luar driver SB-21 diberi tanda perlu
rekonsiliasi. Nilai yang tersedia tetap menelusuri ledger yang diterima.
Patch tapak berpengaruh pada skrining horizontal ketika bukti spasial tersedia.

## Masukan spasial untuk koordinator

Berikan `context.inputs["environment"]["spatial"]` dari indeks atau
keluaran REV-C yang dibekukan untuk run itu. `spatial.snapshot` memakai
`id`, `geographyVersion`, dan `manifestSha256` REV-C. Patok hash melalui
`context.snapshot["revc_manifest_hash"]` dan versi melalui
`context.snapshot["geography_version"]`. `revc_snapshot_id` dapat dipatok
sebagai pemeriksaan tambahan. Asesmen berjalan di Python tanpa panggilan
HTTP dan mengeluarkan gap bila pin atau lapisan hilang.

- `spatial.layers` dapat memuat `flood`, `coastal`, `habitat`, dan
  `land-cover`. Untuk setiap layer, sertakan `snapshot_id`, `source_ids`,
  `period`, `access`, `resolution_m`, `horizontal_crs`,
  `coverage_complete` dan `features` berupa fitur bergeometri poligon.
  Adaptor harus memastikan kelengkapan seluruh tapak, resolusi yang sesuai,
  kecocokan ruang lingkup, hak penggunaan dan aturan cutoff sebelum menyatakan
  cakupan lengkap. `placement: "context"` tidak memenuhi pin baseline.
- Patch REV-C memakai GeoJSON WGS84 dengan sumbu longitude, latitude.
  Adaptor juga menerima EPSG:32749 yang eksplisit untuk analisis lokal.
  Poligon dan multipoligon harus tertutup, valid secara topologi, dan
  sesuai domain CRS. Luas dihitung dalam EPSG:32749 dengan Shapely dan
  pyproj dari dependensi lokal REV-C. Fitur asal untuk aksi ubah/hapus
  berasal dari `spatial.baseline_features` dengan ID, geometri, CRS
  dan bukti yang terikat pada snapshot. Rentang waktu dan fase aktif
  membatasi patch. Nilai LWS tidak dikonversi menjadi elevasi medan.
- Union poligon mencegah penghitungan ganda sel yang beririsan. Paparan
  dihitung pada footprint objek yang berubah. Footprint aset baru bernilai
  nol di pembanding dalam cakupan objek tersebut. Luas bahaya eksisting
  dihitung pada gabungan footprint sebelum dan sesudah. Selisih luas paparan
  menyatakan perubahan perpotongan spasial. Dampak hidrodinamik,
  kondisi penerima manusia, dan risiko residual membutuhkan bukti tersendiri.
- `spatial.access` menerima satu pasangan perbandingan REV-C dengan
  `snapshot_id`, `source_ids`, `period`, `access`, `year`, `scenario_ref`,
  `baseline_ref`, `origin_id`, `destination_id`, `mode: "car"` dan
  `comparison` dari `/wilayah-data/akses`. Status ruas, titik dan penutupan
  mengikuti hasil REV-C. Waktu adalah skrining mobil arus bebas. Data kapasitas,
  kepadatan per jam, moda lain dan kondisi layanan memerlukan bukti tambahan.

## Risiko dan mitigasi

Keruk modal dikelompokkan menurut fase dan kalender konstruksi. Kuantil
rekayasa keruk modal dari SB-21 dicatat sebagai rentang sumber per tahap.
Pada setiap tahun, `diagnostics.risk.sediment.annual[tahun].project_only`
memuat fase aktif, opsi `none`, `breakwater` atau `combined`,
P10/P50/P90 dari `annual_volume_range` SB-21, dan referensi alokasi.
Kuantil tersebut sudah mengikuti `sediment_multiplier` yang diterapkan
SB-21. Keluaran mempertahankan satu fase per tahun dan tetap tersedia saat
volume pemeliharaan baseline kosong.

Stress proyek ditampilkan terpisah. Jika
`context.inputs["risk"]["port_sediment_multiplier"]` memasok
`lower`, `upper` dan `source_ids` yang sah, stress proyek
mengalikan P50 dengan batas relatif terhadap volume yang sudah dihitung.
Batas tersebut mencakup 1. Ketika batas tidak tersedia, stress skrining
menggunakan P10 dan P90 sumber serta berlabel `fs_engineering_quantile_endpoints`.
Stress berpasangan menerapkan pengali relatif yang sama pada kedua sisi
jika volumenya tersedia. Delta tetap kosong ketika salah satu sisi kosong
atau pembanding tidak sepadan. `port_sediment_sampling` memakai skema
sampling v1 dengan parameter `sediment_multiplier` dan seed skenario.
`monte_carlo.outcomes` tetap kosong saat volume berpasangan atau
distribusi sampling tidak tersedia. FNPV, gap, kejadian rob dan kerusakan
habitat memerlukan model masing-masing. Asesmen menyalin gap serta tahun gap
dari hasil SB-12 yang cocok ruang lingkupnya, dengan basis harga asli dan
referensi sumber. SB-14 merujuk satu pos mitigasi dari finance. Pasangan
`mitigation_cost_idr` (IDR nominal, ilustratif) dan
`mitigation_cost_year` dipakai jika biaya, tahun, dan bukti usulan valid.
Tahun dapat mewarisi sumber `proposal_mitigation` dari pos biaya ketika
tidak memiliki sumber tersendiri. Keluaran hanya membawa ID sumber tersebut.
Pembayar pos usulan berstatus belum teralokasi. Saat pasangan usulan tidak
lengkap atau tidak sah, referensi lama `public_mitigation_idr` dan
`public_mitigation_year` tetap tersedia sesuai bukti. Finance memiliki
pos tersebut. Efektivitas mitigasi masih belum terukur.

## Verifikasi

```powershell
. ./scripts/enter-env.ps1
$env:PYTHONPATH += ';E:/sandbox-kendal/.worktrees/dec-revc/.cache/revc-python'
& E:/sandbox-kendal/.venv/Scripts/python.exe -m pytest engine/tests/environment engine/tests/risk engine/tests/activity -q -o cache_dir=.cache/py/pytest --basetemp=.tmp/pytest-sb14
```

Fixture menguji emisi 40 dan 30 dengan delta +10 tCO₂e, delta nol pada
ledger identik, null untuk kondisi penerima yang belum diketahui, perbedaan
keruk residual PH3, geometri yang rusak dan CRS/datum yang tidak cocok,
paparan 0,5 ha tanpa penghitungan ganda, akses +4 menit serta +200 m,
seed yang dapat direproduksi, dan gap Rp30 tanpa penghitungan ulang biaya.
Uji lokal dari paket terotorisasi menjalankan keenam kasus katalog melalui
`port_context`, `paired_activity`, `finance_for_scope` dan `assess_port`.
Pemeriksaan memuat status parsial, rujukan aktivitas, kuantitas keruk yang
tersedia, kosongnya paparan, pembedaan cabang PH3 dan keluaran yang identik saat
Program −12 diulang. Pemeriksaan lokal melaporkan hanya hasil lulus per kasus.
Cakupan penuh peta, integrasi endpoint/ekspor v3 dan bukti dampak lapangan
tetap memerlukan pekerjaan koordinator dan sumber yang sesuai.
