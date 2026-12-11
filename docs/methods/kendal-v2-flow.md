# Metode aliran dampak dan paket (KS-25)

Modul: `engine/src/kendal/regional/{flow_ledger,chain,combinations}.py`. Semua contoh bersifat sintetis (fixture F-FLOW dan F-PORT); hasil yang bergantung asumsi diberi `illustrative`.

## FlowLedger
- Setiap langkah adalah satu entri FlowLedger (skema `contracts/kendal/v4/schema.json`) dengan `parent_flow_id`.
- Aturan: `child.base_value == parent.value` dan `value == base_value x ratio`. `FlowLedger.add` menolak ketidakcocokan; `reconcile()` memeriksa ulang rantai (induk ada, ID unik, basis, hasil kali).
- Hitung `Decimal` dengan presisi kerja 80 digit dan jebakan `Inexact`: hasil tidak eksak menggagalkan hitungan, tidak dibulatkan diam-diam. Pembulatan hanya untuk tampilan. Float ditolak sebagai masukan.
- `sum_flows` hanya menjumlah aliran satu kanal, satu fase, satu periode. Selain itu `CrossStageSumForbidden` (kode `cross_stage_sum_forbidden`, status 422).

## Jalur pengadaan dan operasi (`channel` = `procurement` atau `operation`)
`kontrak_lokal = belanja x porsi_lokal`; `pesanan_pemasok = kontrak_lokal x porsi_pemasok`; `upah = pesanan_pemasok x porsi_upah`; `belanja_keluarga = upah x porsi_belanja_lokal`. Pengadaan berfase `konstruksi` (satu kali); operasi berfase `operasi`, periode `tahunan`, sehingga tidak bisa dijumlahkan dengan konstruksi.
- Kosong bukan nol: belanja atau porsi yang tidak ada atau berupa teks kosong memberi `missing_input` dengan kode alasan (mis. `BELANJA_KOSONG`) dan tanpa angka. Nilai "0" yang dinyatakan adalah nol terkonfirmasi (`confirmed_zero`), dan porsi 0% memberi "0" pada seluruh aliran hilir.
- Sambungan ke Tipe I: `type_i_demands(hasil)` mengembalikan permintaan putaran pertama `(campuran, nilai, "kendal")` untuk `TypeI.impact`. Modul `type_i.py` dan jalur pelabuhan tidak diubah (golden pelabuhan identik).

## Jalur penggunaan layanan (`channel` = `user_saving`)
`penghematan = kunjungan x hemat_per_kunjungan`; `belanja_lokal = penghematan x porsi_lokal` (induk sendiri, tidak bergantung pada jalur pengadaan). `volume_range` menghasilkan `saving_range_low/high` berlabel `range_kind = sensitivity` (sensitivitas volume, bukan interval kepercayaan). `alt_saving_per_visit` memberi `saving_per_year_at_tarif_<tarif>`. Pada alternatif dari diagnosis, `kunjungan = additional_people_served x visits_per_capita` dan `hemat = travel_time_saving_min x cost_per_minute + direct_cost`; masukan manual berasal `asumsi_analis`, `illustrative`, dan `eligible_for_site_comparison = false`. Basis entri akar penghematan berupa jumlah kunjungan (satuan kunjungan), rasio berupa Rp per kunjungan.
Label `illustrative`: benar bila `price_year`/`label` sintetis, diestimasi, imputasi, usulan atau asumsi_analis, atau bila tidak ada `evidence_ids`.

## Paket (`rank_package`)
Rasio manfaat/biaya berupa pecahan eksak (`Fraction`, mis. 31/4). Urutan: rasio turun, seri mengikuti urutan masukan. Pengisian berurutan memilih sesuai urutan dan melewati proyek yang tidak muat. Pembanding optimal menghitung seluruh 2^n kombinasi (n <= 20) dalam pagu; seri dipecahkan oleh manfaat tertinggi, biaya terendah, jumlah proyek lebih sedikit, lalu urutan masukan. `unit_ranking_suboptimal_for_package` benar bila manfaat greedy < manfaat optimal. `order_changed_vs_dasar` membandingkan urutan dengan `baseline_projects`, lalu `baseline_unit_order`, dan bila keduanya tidak ada dengan urutan daftar masukan (`reference_order_source` menyebut acuan yang dipakai).
