# Metode tapak dan hunian Kendal v2 (KS-23)

Modul: `engine/src/kendal/siting/` (`preference.py`, `housing.py`, `version_diff.py`). Murni, tanpa LLM, tanpa jaringan. Semua fixture sintetis.

## Preferensi tanpa relokasi (K07)
`prefer(input)` mengikuti urutan design.md langkah 7. Selisih `delta_k = B_k - A_k` berbentuk titik atau `{lo, hi}`. Perbandingan memakai `Fraction` (bukan float), jadi selisih tepat sama dengan toleransi dinilai dalam toleransi.

1. Tanpa ToleranceSet: `DITOLAK` (`butuh_toleransi`), A dan B tidak ditampilkan.
2. Kandidat B kosong: `A_TUNGGAL`, panel B tetap ada dengan alasan `b_tanpa_kandidat`.
3. A atau B tidak layak/tidak diketahui, dampak kelompok tidak diketahui, atau batas kelompok rentan dilanggar/tidak diketahui: `TELAAH`.
4. Semua `hi_k <= tol_k`: `DAHULUKAN_A` (B tetap tampil). Ada `lo_k > tol_k`: `TAMPILKAN_KEDUANYA` dengan `deltas` dan `social_burden` (rumah tangga relokasi B). Selain itu `TELAAH` (rentang melintasi batas).
5. Indikator yang punya selisih tetapi tanpa toleransi (atau sebaliknya) tidak ditebak: `TELAAH` dengan alasan `toleransi_tidak_ada:<id>` / `selisih_tidak_ada:<id>`.
6. ToleranceSet tanpa `agreed_by`: dihitung dengan nilai usulan, `label = "usulan—belum disepakati"`, `uncapped_result` memuat hasil sebelum dibatasi, dan `DAHULUKAN_A`/`TAMPILKAN_KEDUANYA` diganti `TELAAH` (`toleransi_belum_disepakati`). `A_TUNGGAL` tidak diubah.

## Kelayakan hunian (K08)
`check_housing(input)` menghitung ulang status tiap calon dari sepuluh syarat (`hak_penggunaan`, `penggunaan_nyata`, `ketersediaan_waktu_pindah`, `kapasitas_tipe_rumah_tangga`, `keterjangkauan`, `bahaya`, `air_sanitasi`, `disabilitas`, `akses_penghidupan`, `pilihan_warga`); `overall` dari pemanggil tidak dipercaya.

- Syarat `lolos` hanya sah bila membawa `evidence`, `reviewer` dan `checked_at`; kalau tidak, dianggap `perlu_verifikasi`.
- `overall`: `gagal` bila ada syarat gagal; `lolos` bila sepuluh syarat terverifikasi dan ada `verified_unit_ids`; selain itu `perlu_verifikasi`. Hanya `lolos` masuk `ranking` dan `feasible_ids`.
- Urutan: waktu jaringan terpendek (`time_min`, kosong terakhir), lalu jarak, lalu id. Calon yang selisih waktunya terhadap calon pertama kelompok `<= tolerance_min` diurutkan dulu menurut kedekatan warga (True, tak diketahui, False). Pengelompokan dimulai dari calon tercepat dan dihitung berurutan (bukan relasi transitif); ini asumsi implementasi.
- Kombinasi: himpunan `verified_unit_ids` calon berurutan peringkat digabung sebagai himpunan sampai kebutuhan terpenuhi; unit yang sama pada dua calon dihitung sekali. `remaining_need = max(kebutuhan - unit, 0)`; `need_met` hanya bila unit >= kebutuhan. Greedy menurut peringkat, bukan ILP pemaksimal; cukup untuk fixture, dan bila kebutuhan tidak tercapai seluruh calon lolos sudah terpakai sehingga hasil sama dengan optimum kapasitas.
- Tanpa calon layak: `headline = "Belum ada hunian layak terverifikasi"`.

## Selisih versi tapak (K10)
`diff_versions(before, after)` melaporkan penyebab yang berubah: `waktu_jaringan` (menit), `kapasitas`, `jam` (selisih menit buka, interval digabung). Masukan yang hilang berstatus `tidak_dapat_dibandingkan`, tidak dikarang. Selisih metrik dilaporkan apa adanya. Atribusi: satu penyebab berubah memberi penyebab itu; lebih dari satu `tidak_dipisahkan` (kontribusi tidak dikarang); metrik berubah tanpa penyebab `penyebab_belum_dapat_ditentukan`. Bentuk laporan belum dibekukan di kontrak v4; koordinator perlu menetapkan skemanya.

## Batas
Tidak ada angka nyata Kendal. Hunian berjalan di atas fixture sintetis berlabel. Hasil tidak pernah menyatakan layak tanpa bukti terverifikasi bereviewer.

## Batas dampak kelompok rentan (perbaikan KS-91)
Bila masukan memuat `group_impacts` (`{"a": {group_id: dampak}, "b": {...}}`), `prefer` membandingkan dampak tiap alternatif dengan `ToleranceSet.group_limits` sendiri: dampak lebih besar dari batas menghasilkan `TELAAH` (`batas_kelompok_dilanggar:<alt>:<kelompok>`), dampak yang hilang untuk kelompok berbatas menghasilkan `TELAAH` (`dampak_kelompok_tidak_diketahui:<alt>:<kelompok>`), dan bendera pemanggil (`*_violates_group_limit`, `group_impact_known`) diabaikan. Bendera hanya dipakai bila `group_impacts` tidak diberikan, dan hasilnya membawa alasan `batas_kelompok_dari_pemanggil`.
