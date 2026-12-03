# Kontrak integrasi gelombang 2

Browser memakai /api/v3/kendal, yang diproksikan ke /v3/kendal pada FastAPI. Pertahankan layanan v1 dan v2 dan rute arsip. Permintaan baru memakai JSON UTF-8. Sendiri-sendiri, tahun, kedalaman dan kuantitas memiliki satuan yang dinyatakan. Rupiah dan fraksi eksak diangkut sebagai string.

| Rute relatif | Kontrak |
|---|---|
| GET /snapshot | Snapshot publik SB-11 secara langsung, termasuk layer_ids, sources, layers, cutoff_at, geography_version, manifest_hash dan status. |
| GET /program | Katalog contracts/kendal/program.json ditambah prefill berbukti, package_id, formulir dan batas penggunaan. |
| POST /proposals | Simpan versi immutable. Badan berisi proposal_id, parent_version (null untuk baru), case_id dari scenario_matrix, groups (peta ID grup ke isian), patches (array editor), shocks (objek), dan clone_from opsional. Respons menggemakan usulan lengkap beserta version dan proposal_ref. Konflik parent lama menghasilkan 409. |
| GET /proposals/{proposal_ref} | Versi persis untuk buka ulang atau klon. |
| POST /runs | Masukan proposal_ref, seed (integer). Respons paket tersimpan. Retry identik menghasilkan run_id yang sama. |
| GET /runs/{run_id} | Paket dengan run_id, manifest, status, proposal_ref dan result. |
| GET /runs/{run_id}/context | Snapshot input dan metode yang boleh disajikan. |
| POST /runs/{run_id}/replay | Balas matches dan kedua hash atau alasan versi tidak tersedia. |
| GET /runs/{run_id}/export/{format} | JSON, CSV, HTML dari paket persis dengan metadata izin. |

Hasil result memiliki finance (metrics per ID, annual, phases, reconciliation), activity (metrics, ledger, diagnostics), regional dan environment (metrics, diagnostics), policy (array), serta bukti. Sel matriks mengandung value/status/unit dan reason_codes untuk batas. Periode tahunan, PH1–PH3, delta, serta porsi belum teralokasi tetap dibaca dari hasil. Aturan cutoff snapshot berlaku terpisah dari model proyek.

SB-22 memiliki router, penyimpanan, ekspor dan tes layanan baru. Koordinator memiliki registrasi di service/app.py dan perakitan modul pada service/kendal_model.py. SB-13 dan SB-14 memasok masing-masing satu entrypoint, dengan input ledger terpilih dan pembanding, versi, periode, sumber dan geografi. SB-23 memiliki halaman baru, CSS dan tes Chromium baru. Editor REV-C menyimpan patch dalam usulan via kontrak ini. Pemeriksaan historis memakai /riwayat/kabupaten dan /riwayat/pelabuhan. Query lama /?run=county-* tetap harus membuka pembaca Kabupaten.

Signature koordinator untuk SB-22: service.kendal_model.baseline_snapshot() -> dict, program_catalog() -> dict, compare(proposal: dict, seed: int) -> result. proposal sudah memiliki proposal_ref, case_id, groups, patches dan shocks. SB-22 gunakan router factory kendal_router(json_body) di service/kendal_api.py. Simpan DB terpisah pada direktori yang sama dengan store v1. Tambahkan uji dengan dependency injection pada batas model.

Signature SB-13 dan SB-14: masing-masing kendal.regional.port.assess_port dan kendal.environment.port.assess_port(context, modeled, baseline, financial, proposal) -> dict dengan metrics berupa daftar MetricPoint, diagnostics, dan rincian lain bila perlu. modeled/baseline merupakan hasil activity.run SB-21, dengan metrics/ledger/diagnostics. financial merupakan hasil finance_for_scope (SB-12). context memiliki seed dan rentang tahun serta inputs.activity.port_package lokal. Jangan menyalin input mentah ke respons. Soroti keluaran turunan yang berizin penggunaan lokal. Usulan dengan ruang lingkup lain atau override memerlukan penelusuran kecocokan model.
