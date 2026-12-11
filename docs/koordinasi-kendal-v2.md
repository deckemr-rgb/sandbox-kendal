# Ledger koordinasi Sandbox Kendal v2

Pemilik: koordinator (sesi utama Claude Code). Sesi baru melanjutkan dari berkas ini. Spesifikasi (hanya baca, belum terlacak, jangan di-commit): `E:\sandbox-kendal\docs\prd-sandbox-kendal\` (PRD, requirement, design, task, 00-prompt-pembuka). Riset pemilik: `E:\sandbox-kendal\docs\riset-sandbox-daerah-2026-12-08\` (tidak disentuh).

## 1. Kondisi awal (sebelum perubahan apa pun)

| Item | Nilai |
|---|---|
| Tanggal | 2026-12-11 |
| Branch awal / HEAD awal | `main` / `6c3f7717a34c6debe6b0942bc890fecf019e7e0e` |
| Branch kerja | `kendal-v2` (lokal, jangan push) |
| Python / Node / npm | 3.12.13 / v22.23.0 / 12.0.2 |
| `pytest engine/tests tests/service` | 444 lulus, 17 dilewati (opt-in FS/Atlas lokal), 0 gagal |
| `npm run check` (tsc) | kode keluar 0 |
| `npm run build` | kode keluar 0, 20 rute |
| `test:e2e`, `tests/acceptance` | belum dijalankan pada kondisi awal (butuh server dan port kosong, lihat keputusan K-3) |

## 2. Keputusan pemilik dan koordinator

| ID | Keputusan | Sumber |
|---|---|---|
| K-1 | `docs/prd-sandbox-kendal/` TIDAK di-commit. Agen membacanya lewat path absolut. Jawaban pemilik "pilihan pertama" untuk commit paket bertentangan dengan larangan tertulis di `00-prompt-pembuka.md` dan `requirement.md` (versi 16:57); koordinator mengikuti larangan tertulis dan melaporkannya. Pemilik dapat mengubahnya. | koordinator |
| K-2 | Katalog metrik v4 di berkas baru `contracts/kendal/v4/metrics.json`. `contracts/metrics.json` (53) dan `contracts/county/metrics.json` (24) tidak diubah. | pemilik, sesuai design.md |
| K-3 | Acceptance dan e2e live dijalankan hanya pada worktree bersih di SHA integrasi dengan port kosong (bukan 3020/3040/3041). | task.md KS-99 |
| K-4 | Lisensi ekspor OSM/ODbL dan batas BIG: lapisan mentah turunan ditahan dari ekspor sampai pemilik memutuskan. | design.md bagian 9 |
| K-5 | Perluasan proposal v3 ke fasilitas umum di luar lingkup. Handoff diarahkan ke portofolio/county. | design.md bagian 6 |
| K-7 | `scripts/golden-pelabuhan.py bandingkan` mengabaikan `input_hash`. Bukti: satu berkas kosong sementara di `engine/src/kendal` mengubah `input_hash` pada keenam kasus sementara semua `result_hash` dan `result_sha256` tetap sama dengan BASE; `input_hash` memuat `code_ref` (sidik pohon kode). Hasil pelabuhan tetap identik. | koordinator |
| K-8 | `web/playwright.config.ts` memakai `next dev --webpack`; Turbopack menolak junction `node_modules` pada worktree (terbukti: `next build` gagal, `next build --webpack` lulus pada `.worktrees\ks-10`). Penulis web di worktree memakai `node node_modules/next/dist/bin/next build --webpack`. | koordinator |
| K-9 | Konvensi masukan `kendal.regional.chain.run_flows`: kunci `channel` = `procurement` atau `user_saving`; hasil memuat `values` dan `flows`. Dibekukan oleh `engine/tests_handcalc_v4/test_kendal_v4_hand_flow.py`. | koordinator |
| K-10 | Verifikasi KS-10 menemukan dua kekurangan yang tidak ada di laporan agen: allowlist belum ditegakkan dan User-Agent tanpa kontak. Diperbaiki (`f485437`, merge `a7c76cd`; 251 tes kolektor). Pengambilan langsung ditolak (`allowlist_belum_disetujui`) sampai pemilik mengisi `approved_by` dan `user_agent.contact`. | koordinator |
| K-11 | ToS hanya terbaca untuk sebagian domain (agen pembaca kehabisan giliran). Domain yang ToS-nya belum terbaca berstatus `ditahan_tos_belum_dibaca` di draf allowlist, bukan ditebak. 24 domain: 1 boleh_ambil_setelah_persetujuan, 7 perlu_keputusan_pemilik, 1 referensi_saja, 15 ditahan. Dua host PRD tidak resolve (`referensi.data.kemdikbud.go.id`, `fasyankes.kemkes.go.id`). | koordinator |
| K-12 | F-ACC-2: kernel `linear` didefinisikan fixture sebagai `w=1-t/t0` bila `t<=t0` (design.md hanya menyebut "tersedia"). Nilai Gaussian dihitung Decimal 60 digit. | koordinator |
| K-13 | Jawaban pemilik "Lanjut dengan semua pilihan pertama" ditafsirkan: allowlist draf 0.1 disetujui (`approved_by` terisi, mode tidak diubah), ToS yang belum terbaca dibaca (selesai sebagian), kontak User-Agent TIDAK diisi karena tidak ada nilai yang diberikan dan email pemilik tidak dipakai tanpa izin eksplisit. Akibat: pengambilan langsung tetap ditolak (`kontak_belum_ditetapkan`); Wave 1 bekerja dari data lokal dan rekaman sintetis. `BASE_W1` = `60eb839`. | koordinator |
| K-14 | Temuan robots yang membatasi rencana: overpass-api.de melarang `/api/`, download.geofabrik.de melarang `*.osm.pbf`, openstreetmap.org melarang `/api/`. Penyangga lintas batas nyata dan ekstrak Java tidak dapat diambil secara sah; dilaporkan sebagai kesenjangan, bukan dicari jalan memutarnya. | koordinator |
| K-15 | KS-15 memakai pencarian web hanya untuk menemukan judul/URL kandidat regulasi (4 alamat di `regulasi.manifest.json`, belum dibaca, judul belum diverifikasi). Tiga di antaranya di host yang belum ada di allowlist (`peraturan.go.id`, `jdih.kemkes.go.id`, `www.kemhan.go.id`). Katalog teori kosong sampai pemilik menetapkan kontak User-Agent dan mode `peraturan.bpk.go.id`, atau mengunduh dokumen manual. | koordinator |
| K-16 | Penduduk per kecamatan/desa TIDAK ada di data lokal (hanya tingkat kabupaten `3324`). Akses nyata per desa butuh sebaran penduduk: opsi sah = proksi jumlah bangunan OSM per desa (label `diestimasi`) atau Kecamatan Dalam Angka dari www.bps.go.id setelah kontak User-Agent ditetapkan. Fasilitas bergantung KS-12. | koordinator |
| K-6 | Peran sesi (`X-Sandbox-Role`) hanya label MVP, bukan kontrol akses. | design.md bagian 9 |

Port terlarang: 3020, 3040, 3041. Alokasi: koordinator 3150, KS-32 3151, KS-33 3152.

## 3. Gelombang dan agen

| Gelombang | Task | Worktree | Branch | Agen | Status | SHA hasil |
|---|---|---|---|---|---|---|
| KS-00 | Recon (a) engine | — | — | Explore (haiku) | selesai, hasil di bagian 6 | — |
| KS-00 | Recon (b) service | — | — | Explore (haiku) | selesai, hasil di bagian 6 | — |
| KS-00 | Recon (c) web/tests | — | — | Explore (haiku) | selesai, hasil di bagian 6 | — |
| KS-00 | KS-10 kerangka kolektor | `.worktrees\ks-10` | `ks/ks-10` | acdba5249cdf38cbb (sonnet) | selesai; diverifikasi koordinator (diff 12 berkas hanya path KS-10, `git diff --check` bersih, 215 tes kolektor lulus dijalankan ulang setelah merge) dan digabung `--no-ff` | `2194b3e`, merge `b587282` |
| W1 | KS-11 Statistik dan wilayah | `.worktrees\ks-11` | `ks/ks-11` | ab455e78243b6e06f | selesai, diverifikasi: diff hanya path milik, koleksi kolektor 513 lulus, regresi 1218 lulus/17 skip; pengambilan langsung belum jalan (kontak UA kosong); penduduk kabupaten 2021-2025 dan umur x kelamin 2025 (47/48 sel) terisi, kecamatan/desa tahun lain kosong beralasan | `ddc0f13` (merge `3f3cc93`) |
| W1 | KS-12 Fasilitas | `.worktrees\ks-12` | `ks/ks-12` | a61cc3c7e3465e05b | selesai, diverifikasi: 138 tes, 840 fasilitas dari REV-C (kapasitas tak diketahui), 7 keluarga kosong beralasan; digabung | `0f61e3c` (merge `31cdf38`) |
| W1 | KS-13 Jaringan, lahan, bahaya | `.worktrees\ks-13` | `ks/ks-13` | a18069a7feef03c17 | selesai, diverifikasi koordinator (39 tes lulus; diff hanya path milik; graf Kendal 293.656 simpul, 99,3% di komponen utama, 286 desa terhubung; penyangga lintas batas nyata tidak dapat diambil), digabung | `a1afb0b`, merge, rapikan `b43a9ae` |
| W1 | KS-14 Ekonomi dan proyek | `.worktrees\ks-14` | `ks/ks-14` | ac59a76b404161bc3 | selesai, diverifikasi (105 tes lulus, diff hanya path milik): 1 kandidat proyek nyata terkumpul, 0 memenuhi syarat dari target 6; pengambilan langsung belum jalan; digabung | `deaf54c`, merge `436e125` |
| W1 | KS-15 Katalog teori dan aturan | `.worktrees\ks-15` | `ks/ks-15` | a2c9bf16d8371f4a3 | SEBAGIAN, diverifikasi koordinator: 98 tes lulus dijalankan ulang di worktree; infrastruktur lengkap tetapi katalog nyata KOSONG (0 aturan, 0 persetujuan) karena tidak ada sumber regulasi yang dapat dibaca; digabung `--no-ff`; regresi penuh 809 lulus, golden identik | `40756c1`, merge `cc8dc9a` |
| W1 | Pembaca ToS (3 agen web-fetch, baca-saja) | — | — | a8c27a4a9a79018c4, a0b0a5ec7b3e8640c, adb5016b946be90e6 | selesai, hasil di allowlist.json | — |
| W2 | KS-21 Akses dan alokasi | `.worktrees\ks-21` | `ks/ks-21` | ac9b8a4c97755de3e | selesai, diverifikasi: tes hitung tangan akses hijau (25 bersama aliran), digabung. Data nyata: 286/286 desa terhitung HANYA dengan kecepatan usulan (illustrative); penduduk per desa tidak ada di snapshot | `630fe26`, merge `95a69b4` |
| W2 | KS-25 Aliran dampak dan paket | `.worktrees\ks-25` | `ks/ks-25` | a0152dda914592ace | selesai, diverifikasi: F-FLOW dan F-PORT hijau, golden identik, digabung | `2e03cfb`, merge |
| W2 | KS-22 Diagnosis | `.worktrees\ks-22` | `ks/ks-22` | a9e690c19296fd2a6 | selesai, diverifikasi: 23 tes + F-PRIO hijau, regresi 1175 lulus, golden identik; katalog teori kosong ⇒ diagnosis nyata `missing_input` sampai aturan disetujui | `fec191c` (merge `3f03528`) |
| W2 | KS-23 Tapak dan hunian | `.worktrees\ks-23` | `ks/ks-23` | adf4133f59f1e5df6 | selesai, diverifikasi: 41 tes (18 hitung tangan siting) hijau, digabung | `e85b048` (merge `b5f0bf5`) |
| W2 | KS-32 UI Sistem 1 | `.worktrees\ks-32` | `ks/ks-32` | a119f55db1fc7cb12 | selesai 2 tahap, diverifikasi: tahap 2 menyelaraskan dengan API nyata (snapshot, header peran, missing_input); 6 uji nyata lulus; e2e penuh 108 lulus | `e69240d`, `9c94d8a` (merge `862bd4a`) |
| W3 | KS-26 Lembar pertimbangan | `.worktrees\ks-26` | `ks/ks-26` | af396e9ac8d41e47f | selesai, diverifikasi: F-SHEET 13 tes + 21 tes, seluruh handcalc v4 (81) hijau; digabung. `theta` tetap kosong (missing_input) ⇒ perbandingan opsi operasional tak aktif | `8694d70` |
| W3 | KS-31 API v4 | `.worktrees\ks-31` | `ks/ks-31` | a2ade83b190275d2d | selesai 2 tahap, diverifikasi: 14 + alur penuh hijau; belum: penyuplai data diagnosis dari data lokal (butuh pita umur sasaran dan kecepatan jalan dari pemilik), handoff ke DB portofolio v3, anonimisasi fisik | `056b7b2`, `f998b47` (merge `b8d16cc`, tahap 2) |
| W3 | KS-33 UI Sistem 2 | `.worktrees\ks-33` | `ks/ks-33` | ae500b0b0c715d196 | selesai 2 tahap, diverifikasi: 28 uji mock + 12 uji API nyata lulus setelah koordinator memperbaiki atlas-shell (`86ec948`) | `9b987c2`, `a59005b` (merge `f6006fb`) |
| W3 | KS-34 Impor proposal | `.worktrees\ks-34` | `ks/ks-34` | ab2eb15161004beb0 | selesai, diverifikasi: 63 tes lulus; parser deterministik, LLM mati bawaan; PDF pindaian tanpa OCR ditolak | `61e1d3f` |

BASE_W1: (belum). BASE_W2: (belum). BASE_W3: (belum).

## 4. Gerbang

| Gerbang | Status | Catatan |
|---|---|---|
| G0 | LULUS 2026-12-11 | `pytest engine/tests tests/service`: 711 lulus, 17 dilewati (opt-in FS/Atlas), 0 gagal (444 lama + 16 tes kontrak v4 + 251 tes kolektor); golden pelabuhan `Identik: 6 kasus`; `npm run check` dan `npm run build` exit 0; e2e dasar 18 lulus (port 3150/3160); `pytest engine/tests_handcalc_v4` 60 gagal SENGAJA (merah sampai modul masuk). `BASE_W1` = SHA commit ledger ini (lihat `git log`). Wave 1 TIDAK dimulai: menunggu persetujuan pemilik atas allowlist. |
| G1 | belum | titik berhenti manusia |
| G2 | belum | |
| G3 | belum | |
| G4 | belum | titik berhenti manusia |
| G5 | belum | |
| G6 | belum | |

## 5. Selisih dokumen vs kode (design.md bagian 11)

- `contracts/metrics.json` (53 metrik, dilayani `/v1/metrics`) dan `contracts/county/metrics.json` (24, dipakai `county_store`) adalah dua katalog berbeda. task.md dan design.md menyebut keduanya secara bergantian. Diputuskan K-2.
- `hasil-bps/` ada di `.gitignore`: data BPS Kendal tidak ikut ke worktree. Agen memakai `SANDBOX_BPS_PACKAGES=E:\sandbox-kendal\hasil-bps`.
- 24 worktree lama (gelombang SB, `codex/*`, `dec/*`) ada di `.worktrees/` dan satu di `C:\Users\LENOVO\.codex\worktrees\`. Tidak disentuh.

## 6. Peta kode

Ringkasan tiga recon baca-saja (SHA 51117a8). Fakta = dibaca agen dan diperiksa koordinator bila bertanda (K).

**Engine** (`engine/src/kendal`): paket `activity, county, data, environment, finance, forecast, regional, risk`. Tidak ada paket `decision`, `access`, `facility`, `theory`, `diagnosis`, `siting`, `demand`, `intake`, `validation`. `run(context)` v1 di semua paket kecuali `county.run(baseline, alternatives, geography)` dan `finance.run(context, *, outcomes_only)`. `contract.py`: `fixture, read_json, canonical_json, canonical_hash, decimal_text, validator, schema_errors, validate, Context, assumption, metric, module_result, validate_ledger`. MetricPoint wajib: `metric_id, scenario_version_id, geography_id, unit, value, status, source_ids, assumption_ids, method_id, reason_codes` + `year` atau `period`. `interval.kind` v1 ∈ projection/parameter/scenario (v4 menambah `sensitivity/scenario/prediction_interval` di skema sendiri). SourceRecord v1: `evidence_class` ∈ observation/derived/draft_quote/assumption/synthetic, `verification_status` ∈ verified/unverified/synthetic/needs_review, `access` ∈ public/restricted/synthetic. Dataclass `SourceRecord` di `data/baseline.py` memakai enum lain (primary/derived/draft_quote/assumption/reference) dan `rights`: dua kosakata berbeda, jangan dicampur. `BaselineSnapshot(snapshot_id, manifest_hash, ...)` frozen; `geography_version` string bebas di manifes; (K) `kendal_sources.load_baseline` mengisinya `kendal-big-atlas-2026-12-03` dari `contracts/county/geography-index.json` (20 kecamatan, 286 desa/kelurahan: 266 desa + 20 kelurahan), jadi tidak perlu mengubah kode lama: validasi kode desa untuk `admin_code` diletakkan di kontrak v4. `data/snapshot.py` punya register hard-coded (ID, 33, 33.24, 33.25, 33.74) dan `GEOGRAPHY_VERSION="kendal-demo-v1"` untuk DatasetSnapshot v1: tidak dipakai v4. `_EXPORT_LICENSES` = {CC0-1.0, CC-BY-4.0} di dua tempat (`baseline.py`, `snapshot.py`). `regional/type_i.py`: `TypeI.from_config, allocate, impact`. `forecast`: gerbang ML v1 `MIN_OBSERVATIONS=24, MIN_TRAIN=12, MIN_FOLDS=6, MIN_SKILL=0.05, MIN_COVERAGE=0.65`. Dapat dipakai ulang: `activity` (demand, ledger), `finance/allocations.allocation`, `data.stable_id`, `data/evidence.reconcile_claims`. Tes: `engine/tests/<paket>/test_*.py`, tanpa `__init__.py` dan tanpa `conftest.py` (basename wajib unik). `scipy` dan `pypdf` tidak diimpor di mana pun sebelum ini.

**Service**: `service/app.py` (router didaftarkan baris ~219–226 sebelum `return api`; v4 ditambah satu baris setelah itu), `MAX_BODY=256 KiB`, JSON saja (415/400), `ApiError(code,message,fields)` dari `store.py`, hanya middleware GZip, lifespan memakai `SANDBOX_RUNTIME_DIR` (wajib drive E:). Penyimpanan: `store.py` (service.sqlite3, tanpa trigger), `kendal_store.py` (kendal.sqlite3, trigger append-only UPDATE/DELETE pada 6 tabel, tabel `kendal_pins`), `county_store.py` (trigger no_update/no_delete), `portfolio_api.py` (portfolio.sqlite3, id = canonical_hash). 409: `proposal_parent_conflict`, `snapshot_pin_conflict`, `stale_parent`, `clone_id_conflict`. 422 dengan nama kolom: `kendal_validation.invalid(path,msg)`; `portfolio_api.py` l.122/132 hanya menaruh nama kolom di teks pesan (perbaikan aditif jatah KS-31). Sidik replay: `kendal_store.implementation_fingerprint` meng-hash `engine/src/kendal/**/*.py`, `service/*.py`, `contracts/**/*.json` (rglob): setiap berkas v4 baru mengubah sidik, replay run v3 lama pada pohon baru ditolak 409 `replay_version_unavailable`; tes replay harus membuat run baru pada pohon yang sama. Proposal dasar: `POST /v3/kendal/proposals {proposal_id,parent_version:null,case_id,groups:{},patches:[],shocks:{}}` lalu `POST /v3/kendal/runs {proposal_ref,seed}`; kasus: `tanpa-program, aktivasi, terminal-i-12, terminal-i-14, program-12, program-14`. Model nyata membaca `SANDBOX_ATLAS_ROOT` (`E:/atlas-kendal-runtime`) dan `SANDBOX_FS_ROOT` (`E:/fs-pelabuhan-kendal`) hanya-baca. Env lain: `REVC_RUNTIME_DIR, SANDBOX_BPS_PACKAGES, SANDBOX_CODE_REF, SANDBOX_ATLAS_ECONOMY_DB`.

**Web/tes**: menu Atlas hard-coded di `web/app/atlas-shell/atlas-sandbox-shell.tsx` (`menuAtlas`, `ActivePage`); gateway `scripts/atlas-gateway.mjs` `sandboxRoutes` meneruskan prefix `/atlas/simulasi` sehingga semua `/atlas/simulasi/*` terjangkau. `web/app/atlas/simulasi/page.tsx` membungkus `<AtlasSandboxShell><SimulatorWorkspace/>`. Peta: maplibre-gl 6.18 + pmtiles, `WilayahMap` di `web/app/kabupaten/map.tsx`, batas dari `/wilayah-data/*.geojson`. Pola status: `<p role="status">` "Memuat…"/"gagal"/"Coba lagi". `web/playwright.config.ts`: `testMatch` default hanya `workbench.spec.ts` dan `kabupaten.spec.ts`; UI 3140 dan mock 3142 (`SANDBOX_WEB_PORT`, `SANDBOX_MOCK_PORT`); `next dev` tanpa `--webpack` sementara dokumen worktree lama memakai `--webpack` karena Turbopack menolak junction `node_modules`. `@axe-core/playwright` 4.14.1 sudah ada dan dipakai tiga spec. `tests/acceptance/*.py` dilewati tanpa `SANDBOX_ACCEPTANCE_URL`/`SANDBOX_COUNTY_URL`/`SANDBOX_DEC_URL`. `scripts/acceptance.ps1` menolak `git status` kotor (checkout utama selalu kotor): hanya jalan di worktree bersih. `scripts/verify-v4.py` dan `bench-v4.py` belum ada. Catatan: beberapa tautan `menuAtlas` (`/atlas/ikhtisar`, dll.) tidak punya `page.tsx` (dugaan: dilayani Atlas via gateway).

## 7. Blocker dan kesenjangan

(kosong)

## 8. Rencana dipadatkan: perangkat lunak berjalan di localhost pukul 21.00 (diputuskan 2026-12-11 17.55, atas permintaan pemilik)

Tujuan: aplikasi lokal menyala dan fitur utama aktif (Sistem 1 → handoff → Sistem 2 → lembar pertimbangan) pada 21.00 WIB. Fase pemeriksaan atau yang dapat dimundurkan tanpa mengganggu fase utama dipindahkan ke sesudah aplikasi menyala.

| Urutan | Pekerjaan | Perkiraan selesai |
|---|---|---|
| 1 | Selesaikan Wave 1 (KS-11, KS-12, KS-14), verifikasi dan gabung; matriks cakupan | ±18.30 |
| 2 | Wave 2 (KS-21, KS-22, KS-23, KS-25, KS-32) lalu integrasi dengan tes hitung tangan hijau | ±19.30 |
| 3 | Wave 3 (KS-26, KS-31, KS-33, KS-34) lalu integrasi; koordinator mendaftarkan router, navigasi, `scripts/verify-v4.py` | ±20.30 |
| 4 | Aplikasi menyala di localhost, uji alur penuh, laporan G4 kepada pemilik | 21.00 |

Dimundurkan sampai sesudah aplikasi menyala (tetap wajib, bukan dibatalkan): hitung ulang independen lima desa G2, KS-24 (model permintaan, hanya dibutuhkan bila data lolos gerbang ML), KS-27 (validasi dan performa), pembaca review KS-91 sampai KS-95, replay acceptance di worktree bersih (KS-99), pembaca ulang audit pemda, e2e tambahan (axe penuh, 390 px lengkap).
Tetap dikerjakan sebelum 21.00: tes hitung tangan hijau untuk tiap modul yang digabung, regresi penuh dan golden pelabuhan identik setiap penggabungan, `npm run check` dan `npm run build`.
Gerbang G1: laporan dan matriks cakupan tetap diterbitkan, tetapi Wave 2 TIDAK menunggu jawaban (permintaan pemilik "atur ulang fase kerja"). Keputusan yang butuh pemilik (persetujuan TheoryRule, OPD, kontak User-Agent) tidak memblokir: tanpanya hasil berlabel `illustrative`/mode demo. Gerbang G4 tetap titik berhenti manusia.
Batas jujur "data lengkap": hanya data lokal (hasil-bps, JSON REV-C, paket proyek) yang bisa lengkap pada 21.00. Pengambilan langsung dari internet tertutup sampai kontak User-Agent ditetapkan; jalur Overpass/Geofabrik dilarang robots; regulasi (TheoryRule) kosong. Kesenjangan ini ditampilkan sebagai kosong beralasan, tidak diisi angka karangan.

## 9. Keadaan pada pemberhentian G4 (2026-12-11, ±19.10 WIB)

- HEAD `kendal-v2` setelah merge KS-32 tahap 2 dan commit koordinator (router v4 di `service/app.py`, `scripts/verify-v4.py`, `scripts/start-v2-local.ps1`/`stop-v2-local.ps1`, matriks cakupan).
- Verifikasi final: pytest `engine/tests tests/service engine/tests_handcalc_v4` 1386 lulus/17 skip (skip lama, opt-in FS/Atlas); golden Pelabuhan identik 6 kasus; `verify-v4` 16/16; e2e Playwright 108 lulus (port 3153/3163).
- Aplikasi lokal: web `127.0.0.1:3150`, API `127.0.0.1:3160`, runtime `.runtime-demo-v2` berisi data demo SINTETIS berlabel illustrative; hentikan dengan `scripts/stop-v2-local.ps1`.
- Perbaikan koordinator pada berkas bersama: `atlas-shell` (label menu memuat teks tampak; navigasi tidak meluber di 390px).
- Menunggu pemilik: kontak User-Agent allowlist; persetujuan katalog aturan teori; pita umur sasaran per keluarga; kecepatan jalan resmi; data kapasitas/pemakaian/biaya/jadwal fasilitas (OPD, Dapodik, EMIS, Kemenkes); keputusan nilai `theta`, `defaults.json` lain yang `missing_input`.
- Ditunda sampai G4 dijawab: G2 hitung ulang independen, KS-24 model permintaan, KS-27 validasi, reviewer KS-91..95, KS-99 replay akseptansi bersih.


## 10. Gelombang 4 (peninjau independen) dan penutupan temuan (2026-12-11, malam)

Peninjau (baca-saja): KS-91 (perhitungan), KS-92 (data/hukum), KS-93 (UX/aksesibilitas), KS-94 (keamanan/ketahanan), KS-95 (regresi). KS-27 (validasi) digabung `8d5c7e8`.

| Temuan | Status | Tindakan |
|---|---|---|
| KS-91: arah waktu tempuh zona→pintu; nilai kosong vs nol; validasi alokasi | ditutup | KS-21 `7807aef` (selisih waktu maks 23,95→0 menit) |
| KS-91: `sum_flows` menjumlah lintas tahap | ditutup | KS-25 `6cbf0d7`; 422 `cross_stage_sum_forbidden` |
| KS-91 #4: tahun harga/satuan belum dibawa FlowLedger; `travel_time_saving_min` searah vs perkalian rumah tangga | **catatan terbuka** | dicatat sebagai kesenjangan; tidak mengubah kontrak beku |
| KS-91 #7: titik pusat desa (snap) | catatan | terdokumentasi KS-21 |
| KS-92: status observasi, atribusi, nama pribadi, ambang dari defaults | ditutup | KS-12 `76508cb` |
| KS-92: robots wildcard `Disallow: /*...` lolos (urllib) | ditutup | KS-10 `cab401d` (RFC 9309) |
| KS-92: data pribadi bisa tersimpan di `mentah/` | ditutup | KS-10: pemindai bersama sebelum simpan, karantina |
| KS-92 #6: lisensi data warisan (OSM dari Geofabrik bertanda robots-disallow; host Overture S3 tak ada di allowlist; BIG belum terverifikasi) | **terbuka — keputusan pemilik** | tercantum di matriks cakupan sebagai `referensi_saja`/`tidak_diketahui` |
| KS-92 #10: sha256 `meta.json` statistik = id snapshot | catatan kecil | |
| KS-92 #11: `docs/evidence/pdp-ringkas.md` belum ada | terbuka | ditulis pada KS-99 |
| KS-93 #1 lembar tak bisa disusun (tanpa peran) | dalam perbaikan KS-33 | pemilih peran + `X-Sandbox-Role` |
| KS-93 #2–3 bukti pembalik tampak sebagai fakta; dasar status berjargon | ditutup (engine) | KS-26 `f336f67`; label UI di KS-33 |
| KS-93 #4–10 (kosong vs nol, default sintetis, overflow 390, axe SVG) | dalam perbaikan KS-32/KS-33 | |
| KS-93: galat mentah `user=opini database=opini 127.0.0.1:5433` pada rute lama `/portofolio` "Ambil data BPS" | **dilaporkan ke pemilik** | rute v1–v3 tidak diubah tanpa diff terdokumentasi |
| KS-94: sel kecil terbuka di GET publik, injeksi rumus CSV, pekerjaan `running` dijalankan ulang, NaN realisasi → 500, hash paket memuat waktu, HTML cetak tak lengkap, pemulihan startup, `INSERT OR REPLACE`, PII bersela | ditutup | KS-31 `804706c` (merge) + `recover_all` dipanggil di lifespan (`80bca25`) |
| KS-94: kondisi balapan lintas proses | catatan | MVP proses tunggal; tes memakai thread |
| KS-95: tidak ada regresi v1–v3 (1386 lulus, golden identik, rute lama 72 utuh) | tidak ada temuan berat | tes penjaga ditambahkan: hash kontrak v1–v3 dan rute lama (`test_kendal_v4_regression_guard.py`) |
| KS-95: suite lama `atlas-sandbox.spec.ts` dsb. tak masuk `test:e2e` dan butuh runtime berisi proyek | **terbuka** | dijalankan ulang pada KS-99 bila runtime Pelabuhan tersedia |

Keputusan K tambahan: (K-9) `evidence_class` ditambahkan opsional pada `DecisionInputs.budget_ceiling` (aditif, `3801a0c`); (K-10) `sum_flows` kini menolak penjumlahan lintas tahap (perubahan semantik tersengaja, tes KS-31 diperbarui); (K-11) `prioritize()` murni tetap menerima label opsional karena F-PRIO beku memerlukannya; (K-12) `observed_status` bawaan = `asumsi`; (K-13) snapshot fasilitas aktif `fasilitas-f0a52b0b1245`.

Verifikasi gabungan terakhir (setelah merge KS-31/KS-26/KS-10): `pytest engine/tests tests/service engine/tests_handcalc_v4` = 1550 lulus, 17 dilewati (lama, opt-in), 0 gagal; `engine/tests/data engine/tests/facility tests/service/v4` = 842 lulus, 1 dilewati (lama).

## 11. KS-99 dan G6 (2026-12-11, malam)

Semua cabang `ks/*` digabung (KS-32 `9043529`, KS-33 `1d0d196`). Verifikasi pada SHA `1d0d196`: pytest 1651 lulus/17 dilewati (lama)/0 gagal, golden Pelabuhan identik 6 kasus,
verify-v4 16/16, `npm run check` dan build exit 0, e2e 142 lulus, replay acceptance (worktree bersih, preview 3170–3173) 8 lulus/7 dilewati (varian county/December, tidak dihitung).
Bukti dan status KA1–KA10: `docs/evidence/ks-99-penerimaan.md`; serah terima: `ks-99-handoff.md`; PDP: `pdp-ringkas.md`.
Catatan teknis: golden pada worktree bersih memerlukan `REVC_RUNTIME_DIR` (baseline Pelabuhan dibaca dari `.runtime/dec-revc` di luar git).
Aplikasi demo dijalankan ulang dari kode terbaru pada 3150/3160 (runtime `.runtime-demo-v2` diisi ulang; runtime lama dipindah ke `.runtime-demo-v2-lama`, tidak dihapus).
G6: bukti tercatat; kesenjangan dilaporkan di `ks-99-penerimaan.md` bagian 4 (butir pemilik dan uji manusia).
