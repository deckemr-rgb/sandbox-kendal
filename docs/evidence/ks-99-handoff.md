# Serah terima Sandbox Kendal v2

Cabang lokal `kendal-v2` (tidak di-push). SHA yang diperiksa penerimaan: `1d0d196`; commit sesudahnya hanya dokumen bukti.

## Menjalankan
```powershell
. .\scripts\enter-env.ps1
.\scripts\start-v2-local.ps1          # web 127.0.0.1:3150, API 127.0.0.1:3160, runtime .runtime-demo-v2
.\scripts\stop-v2-local.ps1           # hanya menghentikan proses yang dicatat di .runtime\v2-local.json
```
Data demo berlabel sintetis disiapkan: `python scripts\verify-v4.py <direktori-kosong-di-E> --siapkan-demo`.
Halaman: `/atlas/simulasi` (pintu masuk), `/data`, `/diagnosis`, `/diagnosis/tapak`, `/diagnosis/hunian`, `/aliran`, `/versi`, `/impor`, `/lembar`.
Peran sesi (`X-Sandbox-Role`) hanyalah label uji, bukan kontrol akses.

## Verifikasi
```powershell
$env:SANDBOX_DATA_DIR='E:\sandbox-kendal\data-kendal'; $env:SANDBOX_BPS_PACKAGES='E:\sandbox-kendal\hasil-bps\kendal\2021-2025'
$env:REVC_RUNTIME_DIR='E:\sandbox-kendal\.runtime\dec-revc'      # perlu untuk golden Pelabuhan di worktree bersih
python -m pytest engine/tests tests/service engine/tests_handcalc_v4
python scripts\golden-pelabuhan.py bandingkan <runtime-kosong> docs\evidence\golden-pelabuhan-BASE.json
python scripts\verify-v4.py <runtime-kosong>
python scripts\bench-v4.py --ulang 20
npm --prefix web run check ; next build --webpack ; npm --prefix web run test:e2e   # port bebas, bukan 3020/3040/3041
```
Replay acceptance: worktree bersih di SHA, junction `.venv` dan `web\node_modules`, `next build --webpack` dengan `SANDBOX_API_URL` sama dengan port API,
`preview.ps1 -UiPort 3170 -ApiPort 3171 -InternalUiPort 3172`, lalu `acceptance.ps1 -UiUrl http://127.0.0.1:3170 -ReplayPort 3173`.

## Peta
- Kontrak v4: `contracts/kendal/v4/*`, `engine/src/kendal/contract_v4.py`; v1–v3 beku (dijaga `tests/service/v4/test_kendal_v4_regression_guard.py`).
- Mesin: `engine/src/kendal/{access,facility,diagnosis,siting,flows,decision,data/...}`; API: `service/{facility_api,diagnosis_api,decision_api,proposal_import_api}.py`.
- Web: `web/app/atlas/simulasi/**`; tes UI: `tests/ui/*.spec.ts` dan `*.real.ts` (API nyata).
- Metode: `docs/methods/kendal-v2-*.md`; bukti: `docs/evidence/*`; buku koordinasi: `docs/koordinasi-kendal-v2.md`.

## Batas keras yang tetap berlaku
Folder `docs\riset-sandbox-daerah-2026-12-08\` dan `docs\prd-sandbox-kendal\` milik pemilik dan tidak dilacak git: jangan diubah/dihapus/di-commit.
Tidak ada panggilan LLM pada jalur hitung. Data kosong tetap kosong dengan alasan; masukan sintetis/estimasi menjadikan hasil `illustrative`.
Kesenjangan dan butir keputusan pemilik: `ks-99-penerimaan.md` bagian 4.
