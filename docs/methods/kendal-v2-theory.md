# Metode katalog teori dan aturan (KS-15, K03)

Modul: `engine/src/kendal/theory/`. Pengumpul: `engine/src/kendal/data/collectors/regulasi/`. Bukti: `docs/evidence/ks-15.md`.

## Prinsip

1. **Ekstraksi hanya mengusulkan.** Mesin membaca aturan hanya bila berstatus `disetujui` oleh manusia. Di MVP tidak ada aturan yang disetujui, dan tidak ada kode di repo selain tes yang memanggil `approve_rule`.
2. **Tidak ada angka dari ingatan.** Aturan hanya lahir dari teks yang benar-benar dibaca per halaman dari sebuah berkas sumber. Bila sumber tidak dapat dibaca, aturan tidak dibuat dan kesenjangannya dicatat (keluarga kosong dengan alasan).
3. **Rujukan dan halaman nyata.** `reference.source_id` harus terdaftar di `sources` katalog dan `reference.page` bilangan bulat >= 1 yang tidak melampaui `page_count` sumber (indeks halaman berkas, mulai dari 1, bukan nomor cetak). Halaman teks (mis. lampiran) hanya boleh tidak kosong.

## Entitas

`TheoryRule` mengikuti `contracts/kendal/v4/schema.json` (beku; `additionalProperties: false`). Karena skema tidak memberi tempat bagi pencatat persetujuan, catatan persetujuan (`rule_id`, `approved_by`, `approved_at`, `note`) disimpan di `approvals` katalog. `RuleConflict` juga mengikuti skema.

Katalog (`katalog/katalog-teori.json`, deterministik): `sources`, `rules`, `approvals`, `families` (12 keluarga, tiap keluarga yang kosong wajib punya `alasan_kosong`), `gaps`. `validate_catalog` menolak: `rule_id` ganda, rujukan ke sumber tak terdaftar atau halaman di luar jumlah halaman, aturan `disetujui` tanpa catatan persetujuan atau dengan `owner` = `belum_ditetapkan`, catatan persetujuan untuk aturan bukan `disetujui`, keluarga kosong tanpa alasan, dan sumber sintetis (kecuali `allow_synthetic=True`, hanya tes).

## Mode

| Mode | Aturan dibaca | Hasil |
|---|---|---|
| `keputusan` | hanya `disetujui` | tanpa aturan disetujui: daftar kosong, kode `ATURAN_BELUM_DISETUJUI`, indikator `missing_input` |
| `demo` | `usulan` dan `disetujui` | `illustrative = true` untuk semua hasil turunan |

`ditarik` tidak pernah dibaca. Aturan juga disaring menurut tanggal berlaku (`valid_from` sampai `valid_to`, ujung inklusif, `valid_to` null = terbuka).

## Deteksi konflik

Dua aturan `hard` bertentangan bila: keluarga, tingkat layanan (`level`) dan variabel sama (`indicator_id = keluarga:level:variabel`), `region_scope` sama (huruf dilipat, spasi dirapikan), periode berlaku beririsan, dan nilai atau satuan berbeda. Nilai dan satuan sama = duplikat, bukan konflik. Aturan `preference` tidak pernah konflik. Periode konflik = irisan kedua periode. Pesan menyebut kedua `rule_id`, nilai, satuan, sumber dan halaman. Tiga aturan menghasilkan paling banyak tiga pasangan, terurut.

Akibat: `resolve_indicator` mengembalikan `held = true`, status `missing_input`, `value = null`, kode `ATURAN_BERTENTANGAN` beserta daftar konflik; `value_or_raise` melempar `RuleConflictError`; `held_indicators` memberi entri berbentuk `Diagnosis.held_indicators`. Tidak ada nilai yang dipilih diam-diam. Konflik hanya menahan indikator pada tanggal yang termasuk periode konflik.

Batas yang disengaja: hubungan bertingkat antarwilayah (nasional versus kabupaten, lex specialis) dan perbedaan arah (minimum versus maksimum) tidak ditebak. Arah dinyatakan lewat nama variabel (`jarak_maks_*`, `luas_min_*`) oleh penyusun pemetaan. Perbedaan `level` dianggap indikator berbeda.

## Ekstraksi (mekanis, tanpa LLM)

1. `find_statements`: mencari modal normatif (paling sedikit/banyak/jauh/lama..., minimal, maksimal, sekurang-kurangnya, ...) + angka + satuan dikenal; hasilnya kutipan dan halaman. Format angka: `3 (tiga)` -> 3, `1,5` -> 1,5, `2.000` -> 2000; `1.5` ambigu dan dilewati.
2. `propose_rules`: kutipan menjadi aturan `usulan` hanya bila ada `Mapping` buatan manusia (kata kunci -> keluarga, tingkat, variabel, satuan, jenis) yang cocok tepat satu dan satuan teks sama dengan satuan pemetaan (tanpa konversi). Yang lain dicatat di `skipped` dengan alasan (`tanpa_pemetaan`, `pemetaan_ganda`, `satuan_berbeda`, `angka_ambigu`, `metadata_sumber_kurang`). Tanggal berlaku dan wilayah berasal dari metadata sumber yang dibaca; bila kosong, tidak ada aturan dibuat. `owner` = `belum_ditetapkan` sampai manusia menetapkan.

## Pengumpul regulasi

`RegulasiCollector` mengikuti kerangka KS-10 apa adanya (allowlist, robots, jeda, kunci domain, log, idempotensi, penolakan pengambilan langsung tanpa kontak User-Agent). `normalize` membaca PDF per halaman dengan pypdf (tanpa eksekusi isi) atau teks biasa dengan pemisah form-feed; PDF terenkripsi atau rusak melempar `PageReadError`; halaman tanpa teks (pindaian) dilaporkan di `halaman_tanpa_teks`, tanpa OCR. SourceRecord v1 sumber nyata berstatus `unverified`; rekaman uji `synthetic`. Tes memakai `httpx.MockTransport` dan allowlist uji (kontak `uji@example.invalid`).

## Alur penelaah (untuk gerbang G1)

1. Ambil dokumen (setelah pemilik menetapkan kontak User-Agent dan keputusan domain) atau unduh manual; jalankan kolektor; periksa SourceRecord.
2. Susun `Mapping` per keluarga dari teks yang dibaca; jalankan `propose_rules`; `add_proposals` ke katalog (status `usulan`).
3. Telaah konflik dengan `conflict_report`; selesaikan (tarik salah satu dengan `withdraw_rule` atau perbaiki pemetaan), tetapkan `owner`.
4. Hanya manusia memanggil `approve_rule(..., human_confirmed=True)`; catatan persetujuan masuk katalog.

## Keterbatasan

Pada 2026-12-11 tidak ada dokumen regulasi yang dapat dibaca, sehingga katalog nyata kosong untuk 12 keluarga (lihat bukti). Pola ekstraksi belum diuji pada regulasi nyata, hanya pada rekaman sintetis; format dokumen nyata (tabel lampiran, pindaian, kolom ganda) mungkin memerlukan pemetaan atau pembacaan manual. Ekstraksi tabel tidak ada.
