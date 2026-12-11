# KS-99 · Penerimaan Sandbox Kendal v2 (G6)

SHA integrasi yang diperiksa: `1d0d19670d72fa5fbbb7764d3b5eb54e58ba4d1a` (cabang `kendal-v2`, lokal, tidak di-push).
Tanggal: 2026-12-11. Perangkat: laptop Windows 11 Home (pengembang), TestClient dan loopback; ukuran performa BUKAN latensi jaringan nyata.

Semua data keputusan dalam demo dan uji adalah **sintetis berlabel** (`illustrative`). Tidak ada hasil di dokumen ini yang boleh dibaca sebagai rekomendasi.

## 1. Pemeriksaan bagian 5 (output aktual)

| Pemeriksaan | Lokasi | Hasil |
|---|---|---|
| `pytest engine/tests tests/service engine/tests_handcalc_v4` | checkout utama, SHA di atas | **1651 lulus, 17 dilewati, 0 gagal** (17 skip = tes lama yang opt-in FS/Atlas lokal: `test_sb12_project_cost`, `test_dec_sb13`, `test_dec_sb21`, `test_sb11_december`; tidak ditambah oleh v2) |
| `pytest engine/tests_handcalc_v4` | worktree bersih `.worktrees/ks-99` | 60 lulus |
| `scripts/golden-pelabuhan.py bandingkan` | utama dan worktree bersih | **Identik: 6 kasus** (exit 0). Prasyarat: baseline Pelabuhan dibaca dari `.runtime/dec-revc` (di luar git); pada worktree bersih setel `REVC_RUNTIME_DIR=E:\sandbox-kendal\.runtime\dec-revc`, kalau tidak hash baseline berbeda (bukan regresi, data tidak ada) |
| `scripts/verify-v4.py` pada runtime kosong | utama dan worktree bersih | **16/16 langkah lulus** |
| `npm run check` | web | exit 0 |
| `next build --webpack` | web, juga di worktree bersih | exit 0 |
| `npm run test:e2e` (port 3153/3163) | utama | **142 lulus**, 0 gagal, 0 dilewati (8,1 mnt; desktop dan 390 px) |
| Spec API nyata `*.real.ts` | KS-32 (6 lulus), KS-33 (20 lulus) | lulus per laporan agen; tidak dijalankan ulang gabungan |
| `git diff --check` | worktree bersih | exit 0 |
| `scripts/bench-v4.py --ulang 20` | worktree bersih | lihat KA9; berkas `ks-99-bench-v4.json` |
| Replay acceptance: `preview.ps1 -UiPort 3170 -ApiPort 3171 -InternalUiPort 3172` lalu `acceptance.ps1 -UiUrl http://127.0.0.1:3170 -ReplayPort 3173` | worktree bersih di SHA integrasi; `/api/health` melaporkan `code_ref` 40 heksadesimal | **8 lulus, 7 dilewati** (dilewati: varian county dan December yang butuh `SANDBOX_COUNTY_URL`/`SANDBOX_DEC_URL`; bukan bagian v4, TIDAK dihitung sebagai bukti). Bukti: `.worktrees/ks-99/.evidence/ks99-20261211` |
| Smoke browser nyata (9 halaman v4, API nyata, aplikasi demo 3150/3160) | utama | 0 galat halaman, 0 respons HTTP ≥ 400 |

Catatan: preview memerlukan `next build` dengan `SANDBOX_API_URL` yang sama dengan port API (rewrite ditanam saat build).

## 2. KA1–KA10

Legenda: **Terpenuhi** = ada tes/bukti yang dijalankan; **Sebagian** = ada yang belum; **Menunggu manusia** = di luar siklus agen.

| KA | Status | Bukti dan kesenjangan |
|---|---|---|
| KA1 Data | **Sebagian** | Matriks terbit (`matriks-cakupan-kendal.md/.json`, snapshot `fasilitas-f0a52b0b1245`): 840 fasilitas berkoordinat di 12 keluarga; kapasitas, pemakaian, biaya, jadwal, bahaya, jaringan = 0 dari 840; penduduk per desa `diestimasi`. Penelusuran angka ke SourceRecord: ada untuk hasil keputusan (`/runs/{id}/numbers/{metric}`) dan inventaris (manifes + lisensi); belum untuk semua angka UI (lineage ekspor hanya dari snapshot fasilitas, bukan penduduk/BPS/BIG). Tanpa kolom pribadi: pemindai nama kolom + nilai sebelum simpan (KS-10), 612 tes kolektor lulus. Sumber terlarang: robots RFC 9309 dan allowlist; **namun** berkas OSM warisan berasal dari Geofabrik (robots melarang) dan host Overture belum di allowlist: dilaporkan ke pemilik. Idempoten: tes kolektor. |
| KA2 Akses | **Sebagian** | F-ACC, F-ACC-2, F-ALLOC dihitung ulang independen oleh peninjau KS-91: cocok. Lima desa nyata dihitung ulang; satu-satunya selisih (arah waktu zona→pintu) diperbaiki KS-21 (selisih maks 23,95→0 menit). Satu **kecamatan** sampel hitung tangan belum dibuat (yang dihitung ulang: desa). Selisih terhadap Podes: dilaporkan hanya untuk jumlah desa per kecamatan (`ks-11.md`: selisih 0); selisih akses terhadap Podes belum ada karena data jarak/waktu Podes belum dikumpulkan. |
| KA3 Sistem 1 | **Sebagian** | F-PRIO, F-PREF (tujuh kasus), F-HOUSE lulus (`engine/tests_handcalc_v4`, 60 lulus). Hunian tidak pernah berlabel layak tanpa verifikasi (tes). Diagnosis nyata `missing_input` karena katalog aturan teori kosong (0 aturan, menunggu persetujuan pemilik): `cause_code` = `penyebab_belum_dapat_ditentukan`, `missing_fields` terisi. |
| KA4 Sistem 2 | **Terpenuhi** | F-FLOW cocok; porsi 0% memberi nol; penjumlahan lintas tahap ditolak 422 `cross_stage_sum_forbidden`; golden Pelabuhan identik 6 kasus; run sama memberi hasil sama (tes replay). |
| KA5 Lembar | **Sebagian** | F-SHEET 12 kasus + pasangan penjelasan lulus; uji audit pemda 2, 3, 4 lulus (definisi K14); keputusan rapat tersimpan dan dapat dibuka kembali (verify-v4 langkah tinjauan + 409 revisi). Uji 1 dan 5: **menunggu manusia**; bahan di `ks-26-bahan-uji-manusia.md`. Lihat §3: run "lengkap" pun tetap tertahan enam penghambat karena data kapasitas/lahan/hunian/biaya operasi belum ada. |
| KA6 Model | **Terpenuhi sebagai fallback tercatat** | Gerbang data ML v1 tidak lulus: tak ada keluarga yang memenuhi gerbang; KS-24 (model permintaan) tidak dikerjakan. Hasil dilaporkan apa adanya (`docs/methods/kendal-v2-validation.md`). |
| KA7 Produk | **Terpenuhi (otomatis)** | Alur lengkap desktop dan 390 px, keyboard (Esc, Enter, fokus terlihat), status sebagian dan gagal: e2e 142 lulus; axe semua aturan pada `#k4-root` 0 pelanggaran serius (KS-32); wcag2a/2aa 0 pelanggaran di seluruh halaman (KS-93). Pengujian dengan pengguna nyata: belum. |
| KA8 Audit dan izin | **Sebagian** | Ekspor JSON/CSV/HTML: sel kecil ditekan untuk publik, CSV aman rumus, label sintetis, atribusi dari lisensi yang benar-benar dipakai (OSM hanya bila ODbL terpakai), `package_hash` tanpa waktu sisip sehingga reproduksibel; run lama tetap terbuka. Kurang: lineage hanya dari snapshot fasilitas; anonimisasi revisi lama belum ada. |
| KA9 Validasi dan performa | **Sebagian** | Backtest K18: 0 dari 6 proyek historis memenuhi syarat; kesimpulan akurasi `null` (bukti tidak cukup). Ablasi (data sintetis): MAE 112,09/37,88/7,00, `illustrative`. Protokol audit 15 zona tersedia; hasil lapangan **menunggu manusia**. Uji Pelabuhan lulus. Bench (20 ulangan, TestClient): p95 dashboard terburuk 15,76 ms (≤ 3 s: dalam), pengakuan pekerjaan p95 42,86 ms (≤ 2 s: dalam). **Profil beban 10 pengguna, 286 zona, ≥ 2.000 titik fasilitas, tiga skenario TIDAK dijalankan** (satu pengguna; 840 fasilitas < 2.000). |
| KA10 Kebutuhan lintas | **Sebagian** | `engine/tests_handcalc_v4` 60 lulus (satu fixture per modul). Tes ada untuk K03, K06, F-TOL, K09 (422/409, kutipan, konfirmasi), K10, K12 (F-PORT + golden), K16 (peran, sel kecil, axe), K17. Penghimpunan satu-per-satu ke `docs/evidence/` per butir K belum dibuat; bukti tersebar di `docs/methods/kendal-v2-*.md` dan tes. |

## 3. Satu run lengkap dan satu run sebagian

Dibuat oleh `scripts/dokumentasi-run-v4.py` pada runtime kosong; hasil mentah di `ks-99-run-lengkap-dan-sebagian.json`. Alternatif dan pagu sintetis.

| | Run "lengkap" (pagu ada, kelayakan finansial `computed`, rute rentan terverifikasi) | Run sebagian (biaya operasi/kelayakan `missing_input`, pagu kosong, rute belum terverifikasi) |
|---|---|---|
| HTTP | 201 | 201 |
| Status lembar | `verifikasi_lapangan` | `verifikasi_lapangan` |
| Mode | `illustrative` (bukti sintetis) | `illustrative` |
| Penghambat | capacity, land_status, housing, opex, budget, vulnerable_route | sama (enam) |
| Alasan ilustratif | pagu dan rute: kelas bukti bukan observasi lapangan | rute rentan saja |

**Temuan jujur:** karena kapasitas efektif, status lahan, hunian relokasi dan biaya operasi tidak pernah tersedia sebagai observasi (0 dari 840 fasilitas punya kapasitas), bahkan masukan yang saya sebut "lengkap" tidak bisa melewati baris 1 aturan lembar. Itu perilaku yang benar: sistem menolak berpura-pura memutuskan. Perbedaan kedua run hanya pada alasan ilustratif; itu bukan keputusan "layak". Run yang benar-benar lengkap membutuhkan data OPD (lihat §4).

## 4. Kesenjangan dan butir yang butuh pemilik

1. Data kapasitas/pemakaian/biaya/jadwal fasilitas (OPD, Dapodik, EMIS, Kemenkes; dua yang terakhir terkendala ToS).
2. Katalog aturan teori (0 aturan) menunggu persetujuan pemilik; `theta`, pita umur sasaran per keluarga, kecepatan jalan resmi, dan default `missing_input` lainnya.
3. Kontak User-Agent di allowlist sengaja `null` (privasi); izin kolektor belum boleh dijalankan di produksi sampai diisi.
4. Lisensi data warisan: OSM dari Geofabrik (robots melarang berkas), host Overture, BIG belum terverifikasi.
5. Rute lama `/portofolio` "Ambil data BPS" menampilkan galat mentah berisi `user=opini database=opini 127.0.0.1:5433`; rute v1–v3 tidak diubah tanpa diff terdokumentasi.
6. Status pengendali data dan penilaian dampak pelindungan data pribadi (`pdp-ringkas.md`); masa simpan dan jalur anonimisasi.
7. Uji manusia: uji audit pemda 1 dan 5 (KA5), audit lapangan 15 zona (KA9), uji dengan pengguna nyata (KA7).
8. Teknis terbuka: tahun harga dan satuan belum dibawa FlowLedger dan arah `travel_time_saving_min` (KS-91 #4); profil beban KA9; suite lama `atlas-sandbox.spec.ts` dan sejenisnya belum dijalankan ulang di runtime berisi proyek Pelabuhan; balapan lintas proses belum diuji (MVP proses tunggal); toleransi 10/2 tetap nilai awal usulan di `/diagnosis/tapak`.
