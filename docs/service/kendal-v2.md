# Layanan Sandbox Kendal v2 (API v4) — KS-31

Router pabrik (koordinator mendaftarkan di `service/app.py`, prefix `/v4/kendal` dan `/api/v4/kendal`; tiap pabrik
sudah memuat prefix `/v4/kendal`, jadi pendaftaran kedua memakai `prefix="/api"`):

- `service.facility_api.facility_router(json_body, *, collector=None)`: catalog, coverage, facilities,
  facilities/{id}, collections (POST 202, GET), models, models/{id}, metrics.
- `service.diagnosis_api.diagnosis_router(json_body)`: diagnoses (POST 202, GET), site-comparisons, housing-checks,
  handoff, runs/{id}/versions (POST, tambahan aditif) dan versions/diff.
- `service.decision_api.decision_router(json_body)`: runs/{id}/flows (GET; POST tambahan aditif untuk mencatat
  aliran), runs/{id}/numbers/{metric_id}/trace, decision-sheets (POST, GET, reviews, export json/csv/html),
  corrections.

Penyimpanan: `service/v4_store.py` (SQLite `kendal-v4.sqlite` di `app.state.store.root`, append-only, trigger
menolak UPDATE/DELETE, revisi = baris baru, antrean tugas = revisi `job_status`). Skema dan peran: `service/v4_schema.py`.
Peran dibaca dari header `X-Sandbox-Role` (label sesi MVP, bukan kontrol akses). Ekspor umum (peran `warga`/tanpa
header) menekan sel kecil (ambang `small_cell_threshold_households`) dan mengeluarkan teks bebas; semua format dibangun
dari satu paket dengan `package_hash` yang sama. Belum selesai: lihat laporan serah terima KS-31.

## Perbaikan review KS-31

- Append-only: trigger menolak UPDATE, DELETE dan INSERT yang bentrok kunci (`INSERT OR REPLACE`). `DROP TRIGGER`
  lewat akses langsung ke berkas SQLite berada di luar jaminan; lindungi berkas DB di tingkat sistem berkas.
- Antrean: klaim atomik (`V4Store.claim`, revisi `running` dengan `expected_revision`); `running` lebih lama dari
  `JOB_LEASE_SECONDS` (300 detik) dianggap macet. Polling GET tidak menjalankan ulang pekerjaan.
  Pemulihan startup: `service.facility_api.recover_all(root, *, collector=None, lease_seconds=0) -> {"collections": n, "diagnoses": n}`.
- Ekspor: `package_hash` dari konten saja (`generated_at` di luar hash). Atribusi dan `sources` dibangun dari lisensi
  sumber snapshot fasilitas yang dipakai; lineage tak diketahui -> `sources` kosong dengan `sources_reason`.
  Sumber berlisensi tidak jelas dikecualikan. Sel string CSV berawalan `= + - @ TAB CR` diberi apostrof.
- Sel kecil publik: int, float bulat dan string angka pada kunci agregat; penekanan komplementer bila ada
  `total_households`/`total`; hitungan pada kalimat "terdampak pada X: N (agregat ...)" disamarkan.
  Berlaku untuk GET lembar/versi, GET diagnosis, perbandingan tapak, selisih versi dan ekspor.
- Pemindai PII: digit yang dipisah spasi, titik atau strip digabung sebelum dipindai (NIK 16 digit, telepon,
  email). Batas: email tersamar ("a at b dot com"), nama orang, alamat, dan angka berformat lain tidak terdeteksi.
- POST /runs/{id}/versions: maksimal 200 kunci dan kedalaman 6 (422).
