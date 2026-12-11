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
