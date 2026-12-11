# Metode akses dan alokasi (KS-21)

Kode: `engine/src/kendal/access/` (`core.py` inti, `adapter.py` data nyata). Tanpa LLM. Tes hitung tangan: `engine/tests_handcalc_v4/test_kendal_v4_hand_access.py`.

## Akses dua langkah
`R_j = C_j / sum_i(D_i w_ij)`, `A_i = sum_j(R_j w_ij)`. Aritmetika `Fraction` (Gaussian: `Decimal` 60 digit). Keluaran angka berupa teks desimal 18 digit, plus `R_exact`/`A_exact` pecahan.
* Kernel: `step`, `linear`, `gaussian` (= `gaussian_truncated` pada skema), semua nol bila `t > t0`.
* Masukan `weights` langsung (F-ACC) atau `time_min` + `kernel` (F-ACC-2). `t0_min` kosong -> `missing_input` (`kernel_t0_min_missing_input`), tidak diisi.
* Jadwal: jam zona dan jam buka fasilitas harus beririsan berdurasi positif (jam bersentuhan = tidak beririsan). Tanpa irisan bobot 0; pasangan yang bobotnya positif sebelum jadwal dicatat di `excluded_by_schedule`. Tanpa data jam salah satu sisi = tidak dibatasi.
* Penyebut nol -> `R_j = null`, status fasilitas dan `status` hasil `di_luar_daerah_tangkapan`. Kapasitas nol dengan penyebut positif -> `R_j = 0` (nol terukur).
* Status zona: `computed`; `unreachable` (semua waktu null, atau semua bobot nol pada masukan `weights`); `di_luar_daerah_tangkapan` (ada waktu tetapi di luar kernel/jadwal). `A_i = 0` pada dua kasus terakhir.
* Fasilitas `in_county=false` tetap memberi pasokan dan masuk `cross_border_facilities`.

## Alokasi warga unik
Dua tahap HiGHS (`linprog`, `highs-ds`): maksimalkan sum x lalu minimalkan sum t*x dengan sum x tetap; batas demand, kapasitas, `x = 0` bila `t > t_max` atau t tak ada. Pembulatan sisa terbesar, lalu cek ulang (`capacity_exceeded`, `demand_exceeded`). `t_max_min` kosong -> `missing_input`. Unit `slot` tanpa `slot_to_person_factor` -> `persons = null`, `reason_codes = [slot_to_person_factor_missing]`. Catatan: bila banyak solusi optimal bernilai sama, solver memilih salah satu (tidak ada pemisah urutan).

## Waktu tempuh
`shortest_times`: `scipy.sparse.csgraph.dijkstra` lewat `RoadNetwork` KS-13. Tak terhubung = `null` (bukan nol); `unreachable` = tak terjangkau dari sumber mana pun.

## Adaptor data nyata
* `zones_from_geography()`: 286 desa (centroid indeks geografi kontrak).
* `county_target_population(umur_dari, umur_sampai)`: penduduk kabupaten dari `umur_kelamin` di paket BPS lokal (hanya TINGKAT KABUPATEN; tidak ada penduduk per desa di snapshot).
* `zone_demand(zones, total, distribution=None)`: tanpa kunci distribusi nyata setiap desa `missing_input` (`penduduk_per_desa_tidak_tersedia_di_snapshot`); dengan kunci proksi hasil berstatus `diestimasi`.
* `snap_to_nodes`: simpul terdekat (KD-tree, proyeksi sederhana cos(lintang)) pada komponen terhubung terbesar; jarak garis lurus dilaporkan. `straight_line_minutes`: pembanding garis lurus, bukan bagian matriks.
* `build_access_matrix(snapshot_id, profil, zona, titik_pintu)`: AccessMatrix valid skema. Kecepatan per kelas jalan datang dari `AccessProfile.speed_by_road_class`; kosong -> semua baris `missing_input`; kelas jalan graf yang tak tercantum tanpa kunci `default` -> `missing_input`. Tidak ada kecepatan yang diisi sendiri.
* `to_allocation_matrix`: keluaran alokasi -> AllocationMatrix.

## Batas yang diketahui
Penyangga lintas batas 15 km belum ada di graf (lihat `docs/evidence/ks-13.md`): zona tepi bias ke bawah. Kecepatan KS-13 hanya `usulan`; hasil dengannya berlabel illustrative. Hambatan non-arah (jembatan, arungan) tidak ada di graf.

## Perbaikan setelah tinjauan KS-91
* **Arah waktu:** AccessMatrix = waktu zona -> titik pintu. `build_access_matrix` menjalankan Dijkstra dari titik pintu pada graf TRANSPOSE; graf REV-C asimetris (way searah). `shortest_times` bermakna sumber -> simpul; `direction: "to_source"` memberi simpul -> sumber. Hitung ulang puskesmas (t0 30, Gaussian, C=1 illustrative): selisih waktu maks sebelum 23,95 menit dan selisih A relatif maks 130,447%; sesudah 0 menit dan 5e-21 (0%), Spearman 1,0.
* **Kosong vs nol:** `None`/teks kosong = tidak diketahui (`capacity_unknown`, `demand_unknown`) -> `missing_input` terstruktur; `"0"` tetap nol sah (R=0). Fasilitas tanpa kapasitas dan fasilitas yang terjangkau zona tanpa demand: R null; zona yang bergantung padanya `partial_missing_input` (A batas bawah); zona tanpa demand: A null. Yang lain tetap dihitung. Nilai negatif -> `invalid_input`.
* **allocate:** demand/kapasitas non-bulat ditolak (`*_not_integer`), tidak dipotong diam-diam; pemanggil membulatkan eksplisit (mis. `adapter.integerize`, sisa terbesar). Negatif -> `invalid_input`. Tak diketahui -> zona/fasilitas dikecualikan dan ditandai (`status` missing_input).
* **Validitas zona:** centroid desa dipakai sebagai wakil zona (bukan sebaran penduduk); jarak snap ke simpul jalan dilaporkan di diagnostik (`max_snap_zone_m`, `median_snap_zone_m`; Kendal: maks 916 m, median sekitar 57 m). Hasil desa dengan snap besar kurang andal; sub-desa tidak terwakili.
