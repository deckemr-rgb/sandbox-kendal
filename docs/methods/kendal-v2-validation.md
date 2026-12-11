# Validasi dan performa (KS-27, K18 dan K19)

Modul: `engine/src/kendal/validation/` (`backtest.py`, `ablation.py`, `audit.py`, `port.py`); pengukur: `scripts/bench-v4.py`.
Tanpa LLM, tanpa angka karangan; semua hasil sintetis berstatus `illustrative`.

## 1. Backtest proyek historis (K18)
- Kelayakan = `kelayakan_k18` KS-14 (realisasi bersumber, data pra-proyek ada, fase selesai/operasi, bukan kegiatan rutin) ditambah
  penolakan data sintetis dan realisasi tanpa nilai. Kriteria tidak dilonggarkan demi mencapai 6.
- `jalankan_backtest` melaporkan `jumlah_layak` vs `target` (6). Bila kurang: `evidence_status = bukti_tidak_cukup`,
  `kesimpulan_akurasi = null`, baris yang ada berlabel `illustrative`. Tanpa proyek layak: `missing_input`.
- Prediktor menerima salinan data pra-proyek dan ringkasan proyek tanpa anggaran maupun realisasi.
- **Keadaan nyata saat ini: 1 kandidat KS-14 (O&M Pelabuhan Kendal TA 2023), 0 layak, kekurangan 6**
  (`data_pra_proyek_tidak_ada`, `kegiatan_rutin_bukan_intervensi`). Tidak ada kesimpulan akurasi yang sah.

## 2. Ablasi tiga tingkat informasi (K18)
Tanpa rute dan kapasitas; dengan rute; dengan rute dan kapasitas, pada fixture sintetis (seed tetap) dengan pemisahan latih/uji.
Ini uji mekanisme saja. Hasil negatif (tingkat lebih kaya tidak lebih baik) dicatat di `hasil_negatif`.

## 3. Protokol audit lapangan 15 zona (K18; dikerjakan manusia)
1. Daftar zona kandidat dengan `zona_id`, `tipe` (pesisir, dataran, perbukitan) dan `kepadatan` (tinggi, sedang, rendah).
2. `audit.rencana_zona`: sedikitnya 15 zona, sedikitnya 1 per sel terisi, sisanya bergilir dari sel terbesar (deterministik). Kurang dari 15 kandidat sah: `missing_input`.
3. `audit.lembar_isian_csv` menghasilkan lembar kosong; kolom: `zona_id, tipe, kepadatan, auditor, tanggal_audit, fasilitas_id,
   mode_perjalanan, interval_bawah, interval_atas, nilai_teramati, menit_rute_model, menit_rute_teramati, kapasitas_model,
   kapasitas_teramati, bukti_foto_atau_catatan, catatan`. Auditor mengisi teramati tanpa melihat nilai model lebih dahulu (disarankan).
4. `audit.nilai_audit` menghitung cakupan empiris interval, galat rute (MAE menit) dan bias (model dikurangi teramati) per sel dan keseluruhan.
   Sel tanpa isian berstatus `belum_teruji` dengan rekomendasi `dibatasi`. Tidak ada hasil audit yang diklaim di sini: statusnya `menunggu_audit_manusia`.

## 4. Uji Pelabuhan Kendal (K19)
- Baseline Kendal-Kumai dipisah dari angkutan niaga; satuan (kendaraan, ton, TEU) tidak pernah dijumlahkan. Data nyata Kendal-Kumai belum
  terkumpul di repo: `missing_input` (`data_kendal_kumai_belum_dikumpulkan`).
- Tiga variabel (kapasitas terpasang, permintaan, volume dilayani) tidak saling mengisi. Dari `port-portfolio-ph1.json`: kapasitas 250.000 ton/tahun
  (asumsi uji), permintaan 333.040 ton/tahun 2033 (rencana studi kelayakan); volume dilayani aktual tidak ada: `missing_input`.
- Kargo baru = volume proyek dikurangi kargo pindahan dari rute lain; pindahan melebihi volume proyek ditolak.
- Akurasi ekstraksi proposal pada 4 dokumen SINTETIS KS-34 (26 kasus; bukan proposal nyata): lihat laporan `run()`.
- Kalibrasi operasi: `missing_input` (realisasi operasi 2023 hanya anggaran rupiah, bukan volume).
- Berkas hasil pelabuhan tidak diubah; tes memeriksa hash berkas kontrak pelabuhan sebelum dan sesudah `run()`.
  Perbandingan golden penuh (`scripts/golden-pelabuhan.py`, memerlukan `E:\fs-pelabuhan-kendal`) tidak dijalankan di KS-27.

## 5. Pengukur performa
`python scripts/bench-v4.py [--ulang N] [--json berkas]`: runtime sementara, TestClient. Ambang yang dicetak hanya dari design.md bagian 10
(usulan): p95 dashboard 3 detik, pengakuan pekerjaan 2 detik. TestClient menjalankan tugas latar sebelum respons kembali, sehingga
pengakuan ≈ waktu selesai; ukuran ini bukan latensi HTTP sungguhan.
