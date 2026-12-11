# Impor proposal (KS-34, K09)

Parser deterministik: PDF (pypdf), DOCX (zipfile + XML, tanpa pustaka tambahan), formulir JSON/CSV sederhana. Keluaran
`ProposalImportResponse` kontrak v4 API. Tidak ada LLM pada jalur bawaan dan tidak ada LLM di mesin hitung.

## Ekstraksi
- Bidang dikenali dari label + pemisah (`:`, `=`, `|` atau sel tabel) pada awal baris: `nama_proyek`, `belanja_konstruksi`,
  `belanja_operasi_tahunan` (IDR), `kapasitas` (satuan wajib), `luas_lahan` (ha/m2/km2), `kecamatan`, `desa`,
  `lokasi_lintang`, `lokasi_bujur` (juga baris `Koordinat: lintang; bujur`), `mulai_konstruksi`, `selesai_konstruksi`,
  `mulai_operasi`. Bidang yang tidak disebut dokumen tidak muncul dan tidak dapat dikonfirmasi.
- Setiap nilai membawa halaman asal (PDF: halaman; DOCX: dari pemisah halaman eksplisit, null dengan alasan
  `halaman_tidak_tersedia` bila dokumen tak menandai halaman; formulir: null) dan kutipan (data pribadi disamarkan).
- Angka Indonesia (titik ribuan, koma desimal). Pengali kata (ribu/juta/miliar/triliun) dan judul kolom "(juta Rp)".
  Bentuk ambigu (`12.500 miliar`, `12,500`) ditolak (`angka_ambigu`).
- Keyakinan: label+nilai sah 0,95; perkiraan ("sekitar", "kira-kira", "belum pasti") 0,6; gagal 0,4. Di bawah ambang
  `extraction_confidence_threshold` (0,8, dari `defaults.json`) nilai/satuan dikosongkan dengan `keyakinan_di_bawah_ambang`
  dan alasan spesifik (`satuan_hilang`, `satuan_tidak_cocok`, `satuan_tidak_dikenal`, `koordinat_di_luar_kendal`,
  `koordinat_tidak_sah`, `wilayah_tidak_dikenal`, `nama_wilayah_ambigu`, `tanggal_tidak_sah`, `tanggal_tidak_lengkap`,
  `operasi_sebelum_konstruksi_selesai`, `jadwal_terbalik`, `nilai_ganda_bertentangan`, `data_pribadi`).
- Koordinat: kotak pembatas sebaran titik tengah 286 desa (`contracts/county/geography-index.json`) ditambah margin 0,08
  derajat (aproksimasi, bukan poligon batas). Nama wilayah: pencocokan nama normalisasi tepat terhadap indeks; desa
  dipersempit oleh kecamatan bila ada.
- `unconfirmed` = field berstatus kosong (menunggu manusia). Semua field `needs_confirmation = true`.

## Konfirmasi
Hanya field yang dikonfirmasi masuk ke draf (`source`: `ekstraksi_dikonfirmasi` bila sama dengan ekstraksi, `diisi_manusia`
bila beda atau semula kosong). 422 `invalid_input` (atomik, tak ada draf) untuk field yang tidak disebut pada impor,
ganda, satuan hilang (`kapasitas.unit`), satuan tak cocok, nilai tidak sah, atau jadwal tak konsisten. `rejected`
dipakai untuk teks bebas yang memuat data pribadi (nilai tidak disimpan).

## API (`service/proposal_import_api.py`)
`proposal_import_router(json_body, *, root=None, prefix="")`: `POST /proposals/import` (JSON dengan `content_base64`, batas
berkas 5 MiB, 413 bila lebih), `POST /proposals/confirm` dan `POST /proposals/{import_id}/confirm`. Penyimpanan
SQLite append-only `proposal-import-v4.sqlite3` di `SANDBOX_RUNTIME_DIR` (berkas tidak disimpan, hanya hash, metadata,
hasil, draf). Impor dan konfirmasi identik idempoten. Data pribadi (NIK 16 digit, telepon, email) disamarkan.

## Model bahasa
`language_model.apply` mati secara bawaan; aktif hanya bila `use_language_model` benar, `SANDBOX_INTAKE_LLM=1`, dan
fungsi disuntikkan eksplisit. Saran harus berkutip yang ada di dokumen, lolos aturan yang sama, hanya mengisi field kosong,
dan tetap menunggu konfirmasi manusia.
