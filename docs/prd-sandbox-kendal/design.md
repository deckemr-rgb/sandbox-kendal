# Prompt 3 — Rancangan Sandbox Kendal v2 (Sistem 1 dan Sistem 2)

**Arsitektur · 11 Desember 2026.** Rancangan ini memperluas aplikasi yang sudah berjalan di `E:/sandbox-kendal` (Next.js/TypeScript, FastAPI, mesin Python lokal, SQLite, paket hasil immutable di drive E:). Rancangan ini bersama [requirement.md](requirement.md) dan [PRD-Sandbox-Kendal.md](PRD-Sandbox-Kendal.md) diwujudkan melalui [task.md](task.md). `design.md` di akar repo (3 Desember 2026) tetap berlaku untuk kontrak v1, urutan perhitungan finansial/ekonomi dan fixture lamanya. Bekukan kontrak v4 dalam satu commit sebelum pengerjaan paralel.

Anda adalah arsitek aplikasi analitik dan penelaah metodologi. Bacalah kode yang ada sebelum menambah modul. Bila bagian dokumen ini bertentangan dengan kode yang sudah lulus tes, pertahankan kode, catat perbedaan di `docs/koordinasi-kendal-v2.md`, dan lanjutkan.

## 1. Prinsip dan topologi

- **Tambah, jangan ganti.** Kontrak dan endpoint v1, `/v2/county` dan `/v3/kendal` (termasuk portofolio) tidak boleh berubah secara tidak kompatibel. Sistem 1 mendapat namespace baru `/v4/kendal`. Sistem 2 memakai proposal dan run v3, diperluas dengan ledger aliran dan lembar pertimbangan.
- **Satu kondisi dasar.** Sistem 1 dan Sistem 2 membaca snapshot yang sama, yaitu `BaselineSnapshot` v3 (`engine/src/kendal/data/baseline.py`, tabel `kendal_pins`) yang sudah memuat `geography_version` `kendal-big-atlas-2026-12-03`. Daftar 286 desa/kelurahan dibaca dari `contracts/county/geography-index.json`. `baseline.py` dan `kendal_sources.py` tidak diubah, karena mengubahnya menggeser `manifest_hash` dan `snapshot_id` sehingga pin `kendal_pins` dan hasil pelabuhan ikut berubah. `DatasetSnapshot` v1 tidak dipakai karena `geography_register` v1 menolak kode desa. Diagnosis menyimpan `snapshot_id`. Alternatif yang diteruskan ke Sistem 2 membawa `snapshot_id`, versi aturan dan versi kebijakan. Portofolio memakai tabel snapshot sendiri dan menolak kunci tambahan (`extra=forbid`), jadi handoff tidak mengubah skemanya: `diag_snapshot_id`, versi aturan dan kebijakan disimpan di tabel pendamping v4 yang menautkan ke revisi portofolio. Hasil v4 menanam proyeksi snapshot di payload-nya (seperti `report_context` run v3).
- **Otoritas hitung di engine.** Rumus hidup di `engine/src/kendal/**`. API, UI dan ekspor membaca hasil tersimpan yang sama. Tidak ada panggilan LLM saat menghitung.
- **Antarmuka modul.** Ikuti `docs/contract-v1.md`: `run(context) -> module_result(metrics, diagnostics, ledger)`. Nilai moneter `Decimal` sebagai string desimal tanpa eksponen. Toleransi dan konvensi kuantil mengikuti kontrak v1. Perkecualian: modul Sistem 1 memakai tanda tangan sendiri (mis. `diagnose(baseline, facilities, access, rules)`) yang tetap mengembalikan `module_result`, karena `run(context)` v1 mewajibkan `ProjectSpec` dan `ScenarioSpec` fase pelabuhan. Preseden tanda tangan: `county.run(baseline, alternatives, geography)` (mengembalikan list, bukan `module_result`). `contract.metric()` memerlukan `scenario_version_id`, `license_scope` dan `source_records` yang tidak dimiliki Sistem 1, sehingga KS-00 menulis `engine/src/kendal/contract_v4.py` (pembuat metrik v4 dan validator skema v4, karena `contract.validate()` terikat `v1.schema.json`). Kosakata v1 (`interval.kind` ∈ projection/parameter/scenario, `AllocationLedger` per aset dan fase, `Decision.dimension` lima nilai) tidak cocok untuk matriks `x_ij` dan lembar: v4 menambah skema `AllocationMatrix`, `SheetDecision` dan jenis interval sendiri di `contracts/kendal/v4/` tanpa mengubah v1.
- **Lokal dan tertutup.** Dua servis di loopback (UI 3040, API 3041 sebagai default), satu worker, antrean SQLite persisten. Atlas hanya dibaca. Hasil v4 yang tersimpan dapat dibuka tanpa Atlas dan tanpa internet karena payload menanam proyeksi snapshot. Membangun snapshot baru memerlukan `E:/atlas-kendal-runtime` (dibaca saja). Internet hanya dipakai kolektor data.
- **Geografi opsional bagi vertikal.** Jika lapisan peta atau 3D tidak tersedia, simpan tabel dan status bukti. Jangan menjadikan 3D atau pemodelan hidrodinamika prasyarat.

## 2. Pemetaan modul dan kepemilikan

Pemilik tunggal per path. Berkas bersama (registrasi router di `service/app.py`, navigasi `web/app/atlas-shell/**`, `contracts/**`, `metrics.json`, `requirements.in`, `requirements.lock.txt`, `web/package.json`, `pytest.ini`, `.gitignore`) dimiliki koordinator. Pengecualian: manifes sumber `contracts/kendal/sumber/<kelompok>.manifest.json` dimiliki task kolektor kelompoknya. Katalog metrik v4 berada di `contracts/kendal/v4/metrics.json`, sedangkan `contracts/metrics.json` dan `contracts/county/metrics.json` tidak diubah. `web/playwright.config.ts`, `tests/ui/mock-api.mjs` dan `engine/src/kendal/regional/__init__.py` diperbarui koordinator pada KS-00. `web/app/atlas/simulasi/pintu-masuk.tsx` (komponen baru milik KS-32) disisipkan koordinator ke `page.tsx` tanpa mengubah wizard yang ada dan tes UI lama. `tests/acceptance/kendal_v4/**`, `scripts/verify-v4.py` dan `docs/koordinasi-kendal-v2.md` dimiliki koordinator. `docs/service/**`, `docs/ui/**`, `docs/evidence/**` dan `docs/methods/**` dimiliki task yang menulisnya. `scripts/atlas-gateway.mjs` dan `tests/gateway/**` dimiliki koordinator.

| Modul baru | Path | Isi | Task |
|---|---|---|---|
| Kerangka kolektor | `engine/src/kendal/data/collectors/{__init__,base,http,manifest,privacy,ratelimit}.py`, `engine/tests/data/collectors/test_framework*.py` | Antarmuka kolektor, klien HTTP bersama, manifes, pemeriksa data pribadi, pembatas laju lintas proses | KS-10 |
| Kolektor data | `engine/src/kendal/data/collectors/{statistik,fasilitas,jaringan,ekonomi}/`, tes di `engine/tests/data/collectors/<kelompok>/`, manifes `contracts/kendal/sumber/<kelompok>.manifest.json` | Kolektor per kelompok sumber dengan rekaman respons | KS-11…KS-14 |
| Registri fasilitas | `engine/src/kendal/facility/` | FacilityAsset, ServiceUnit, katalog 12 keluarga, profil subjenis, konflasi duplikat, geokode QA | KS-12 |
| Katalog teori | `engine/src/kendal/theory/` | TheoryRule, versi, persetujuan, deteksi konflik | KS-15 |
| Akses dan alokasi | `engine/src/kendal/access/` | Graf jaringan, matriks waktu, 2SFCA, alokasi berkapasitas | KS-21 |
| Diagnosis (Sistem 1) | `engine/src/kendal/diagnosis/` | Kesenjangan, penyebab, opsi, saringan tapak, daftar prioritas, versi kebijakan | KS-22 |
| Tapak dan hunian | `engine/src/kendal/siting/` | Perbandingan A/B, preferensi tanpa relokasi, pemeriksaan hunian, kombinasi unit | KS-23 |
| Permintaan ML | `engine/src/kendal/demand/` (memakai ulang `forecast/`) | Fitur, empat pembanding, kartu model, gerbang data | KS-24 |
| Aliran dampak | `engine/src/kendal/regional/chain.py`, `flow_ledger.py` | Jalur pengadaan dan penggunaan layanan, ID induk, rekonsiliasi | KS-25 |
| Lembar pertimbangan | `engine/src/kendal/decision/` | Aturan status, penyusun lembar, catatan keputusan | KS-26 |
| Validasi | `engine/src/kendal/validation/`, `scripts/bench-v4.py` | Backtest proyek historis, ablasi tiga tingkat informasi, protokol audit rute/kapasitas, uji Pelabuhan Kendal, pengukur performa | KS-27 |
| Impor proposal | `engine/src/kendal/intake/`, `service/proposal_import_api.py` | Parser PDF/DOCX/formulir, ekstraksi dengan halaman asal, validasi | KS-34 |
| API v4 | `service/facility_api.py` (katalog, cakupan, fasilitas, `/models`), `service/diagnosis_api.py` (diagnosis, `/site-comparisons`, `/housing-checks`, `/handoff`, `/metrics`), `service/decision_api.py` (lembar, `/runs/{id}/flows`, koreksi warga), `service/collector_runner.py`, `service/v4_store.py` (penyimpanan append-only dengan trigger per tabel, antrean memakai `BackgroundTasks` seperti portofolio karena `worker.py` terikat v1), `service/v4_schema.py`; tambahan aditif pada `service/portfolio_api.py` dan `service/kendal_api.py` (409/422, `snapshot_id`, fasilitas bersama) | Endpoint, antrean kolektor, ekspor, peran | KS-31 |
| UI Sistem 1 | `web/app/atlas/simulasi/diagnosis/**`, `web/app/atlas/simulasi/data/**` | Dashboard cakupan, diagnosis, tapak, hunian | KS-32 |
| UI Sistem 2 dan lembar | `web/app/atlas/simulasi/lembar/**`, perluasan `web/app/atlas/simulasi/**` | Panel aliran, impor proposal, lembar pertimbangan | KS-33 |
| Kontrak v4 dan fixture | `contracts/kendal/v4/**`, `contracts/fixtures/kendal-v4/**`, `engine/src/kendal/contract_v4.py`, `engine/tests_handcalc_v4/**` | JSON Schema, katalog metrik tambahan, fixture hitung tangan | KS-00 |
| Paket dan kolektor tambahan | `engine/src/kendal/regional/combinations.py` (KS-25), `engine/src/kendal/data/collectors/regulasi/` (KS-15), tambahan aditif `service/portfolio_model.py` (KS-31), `docs/evidence/pdp-ringkas.md` (KS-92) | Kombinasi paket F-PORT, pengambilan regulasi lewat klien KS-10, kapasitas portofolio, catatan pelindungan data | task yang disebut |
| Bukti dan metode | `docs/evidence/**`, `docs/methods/kendal-v2-*.md` | Matriks cakupan, manifes, catatan metode per modul | pemilik modul |

Kode atau tes di `engine/tests/<modul>/**`, `tests/service/v4/**`, `tests/ui/**` dimiliki task yang sama dengan modulnya. `tests/acceptance/**` dimiliki koordinator. Tes impor proposal berada di `tests/service/v4_import/**` (KS-34).

## 3. Kontrak v4

Entitas v1 (DatasetSnapshot, SourceRecord, Assumption, ProjectSpec, ScenarioSpec, RunSpec, MetricPoint, ComparisonResult, AllocationLedger) dipakai ulang. Tambahkan:

| Entitas | Field wajib atau aturan |
|---|---|
| FacilityAsset | `asset_id` stabil (hash deterministik dari ID sumber utama pertama, bukan dari koordinat. Konflasi menambah `merged_from[]` tanpa mengubah ID. Sumber tanpa koordinat tidak digeokode: koordinat kosong dengan alasan), `snapshot_id`, `name`, `entrance_points[]` (lon/lat, `geocode_confidence`), `admin_code` (kode BIG desa/kelurahan), `observed_status` ∈ teramati/diestimasi/asumsi, `source_ids[]`. Satu aset boleh punya banyak `ServiceUnit`. Tempat ibadah dipetakan ke keluarga sosial, dan satu bangunan dapat berfungsi sebagai sekolah dan tempat evakuasi (dua layanan). |
| ServiceUnit | `service_id`, `asset_id`, `family_id` (12 keluarga), `subtype`, `capacity` {`kind`, `value`, `unit`, `period`, `effective_from`, `effective_to`}, `schedule` (hari/jam), `target_groups[]`, `verified_at`, `status`. Tanpa kapasitas: tetap tersimpan dengan `capacity=null`, `reason_codes=[capacity_unknown]`. |
| TheoryRule | `rule_id`, `family_id`, `level`, `concept`, `reference` {`source_id`, `page`}, `variable`, `unit`, `region_scope`, `valid_from`, `valid_to`, `kind` ∈ hard/preference, `value`, `owner`, `version`, `approval` ∈ usulan/disetujui/ditarik. Mode keputusan hanya membaca `disetujui`. Mode demo membaca `usulan` dan menandai semua hasil turunannya `illustrative`. Dua `hard` berlaku yang bertentangan pada variabel, wilayah dan periode yang sama menghasilkan `RuleConflict` dan menghentikan indikator. |
| AccessProfile | `profile_id`, `family_id`, `mode` ∈ jalan_kaki/motor/mobil/angkutan_umum, `hour_band`, `kernel` {`type`, `t0_min`}, `t_max_min`, `speed_by_road_class` (asumsi berlabel), `version`. |
| AccessMatrix | `snapshot_id`, `profile_id`, zona asal × titik pintu, `time_min`, `status` ∈ computed/unreachable/missing_input, `network_version`. |
| Diagnosis | `diagnosis_id`, `snapshot_id`, `zone_ids`, `family_ids`, `rule_version`, `policy_version`, `gaps[]`, `causes[]`, `options[]`, `priority_list[]` (tiap entri memuat `consequence_if_delayed`), `held_indicators[]`, `evidence[]`. |
| Alternative | `alt_id`, `diagnosis_id`, `kind` ∈ tanpa_proyek/operasional/aset_tersedia/jaringan/revitalisasi/bangunan_baru/layanan_bergerak/tambahan_kapasitas, `site_candidate_id?`, `relocation` ∈ tanpa/berpotensi, `costs`, `benefits`, `excluded_reasons[]`. |
| SiteCandidate | `site_id`, geometri, `screens[]` {`criterion`, `status` ∈ lolos/gagal/perlu_verifikasi, `evidence`, `checked_at`}, `exclusion_reason?`. |
| HousingCandidate / HousingCheck | `candidate_id` (terbatas), `potential_units`, `verified_units`, 10 syarat (hak penggunaan, penggunaan nyata, ketersediaan waktu pindah, kapasitas per tipe rumah tangga, keterjangkauan, bahaya, air-sanitasi, disabilitas, akses penghidupan, pilihan warga) masing-masing {`status`, `evidence`, `reviewer`, `checked_at`}. `overall` = gagal bila ada yang gagal, perlu_verifikasi bila ada yang belum, lolos bila semuanya lolos. |
| ToleranceSet | `indicator_id`, `tolerance`, `unit`, `group_limits[]`, `agreed_by`, `agreed_at`, `version`. Harus ada sebelum pemeringkatan dijalankan. |
| FlowLedger | `flow_id`, `parent_flow_id?`, `scenario_version_id`, `phase_id`, `channel` ∈ procurement/user_saving/operation, `from_geo`, `to_geo`, `payer`, `payee`, `base_value`, `ratio`, `value` (Decimal), `period`, `evidence_ids[]`. Konsumsi keluarga pekerja berinduk pada flow upah. Belanja dari penghematan memakai induk tersendiri. |
| DecisionSheet | `sheet_id`, `run_id`, `revision`, `requested_decision`, `status` ∈ verifikasi_lapangan/lanjut_studi_kelayakan/ubah_usulan/pertimbangkan_penganggaran/tunda, `status_basis[]`, `options[]`, `affected_parties[]`, `reversal_evidence[]`, `authority`, `follow_ups[]` {`owner`, `due`}, `objections[]`, `realization_plan`, `policy_version`. Persetujuan satu revisi tidak diwariskan. |
| Bidang tambahan | Diagnosis: `mode` ∈ keputusan/demo, `data_quality`, `cause_code`, `missing_fields[]`. DecisionSheet: `mode`, `safe_next_steps[]`, `blockers[]`, `illustrative_reasons[]`. `DecisionInputs`: `budget_ceiling` {`value`, `price_year`, `source`}, `financial_feasibility` ∈ computed/missing_input, `vulnerable_route_verified`. |
| ReviewRecord | `review_id`, `sheet_id`, `revision`, `role`, `decision`, `reason`, `at`. |
| CitizenCorrection | `correction_id`, `submitted_via` (fasilitator), `subject_ref`, `status` ∈ diterima/ditelaah/diterapkan/ditolak, `referenced_in_sheet?`, `at`. Tanpa identitas pengusul pada ekspor umum. |
| AffectedAggregate | `scope_id`, `households`, `tenants`, `owners`, `businesses`, `local_services`, `livelihood_networks`, `as_of`, `source_ids`. Hanya agregat. |
| DownloadLog | `export_id`, `role`, `run_id`, `format`, `at`, `retention_until`. |
| ModelCard | `card_id`, `target`, `data_ids`, `code_ref`, `features`, `n`, `regions_covered`, `comparators`, `errors` {MAE, per wilayah, per kelompok}, `interval_coverage`, `limits`, `reviewer`, `status`. |

Buat katalog `contracts/kendal/v4/metrics.json` (katalog v1 dan county tidak diubah, `GET /v4/kendal/metrics` melayaninya) dengan metrik minimal: `supply_ratio_rj`, `access_ai`, `additional_people_served`, `travel_time_saving_min`, `relocation_households`, `household_travel_saving`, `procurement_contract_local`, `supplier_orders_local`, `supplier_wages_local`, `worker_spending_local`, `user_saving_local_spending`, `facility_support_level`, `consequence_if_delayed`, `leakage_share`, `value_added_local`, `logistics_cost_change`, `mapped_share`, `person_years_construction`, `fte_operation`. Tiap metrik mendefinisikan unit, rumus, pembanding, hierarki geo, aturan agregasi dan status. KS-00 juga menulis `contracts/kendal/v4/defaults.json` (parameter bawaan berlabel `usulan` berikut sumbernya, atau `missing_input`) dan `contracts/kendal/v4/ml-panel-gate.json` (gerbang panel fasilitas, usulan: 24 bulan atau 3 tahun ajaran, 30 fasilitas, 6 lipatan), dan membekukan skema permintaan dan respons API v4 beserta fixture respons di `contracts/kendal/v4/api/` dan `contracts/fixtures/kendal-v4/api/`, supaya UI dan API dapat dibangun terpisah.

Status hasil: `computed`, `illustrative`, `missing_input`, `not_applicable`, `failed` (kontrak v1) dengan `reason_codes`. Jenis rentang dibedakan: `sensitivity`, `scenario`, `prediction_interval`. Tingkat dukungan indikator ditaruh di `facility_support_level` sebagai enumerasi berurutan: 0 belum_tersedia, 1 inventaris_tersedia, 2 aturan, 3 prediksi_lolos_uji.

## 4. Pipa data dan kolektor

- **Antarmuka kolektor.** `Collector.plan() -> list[FetchTask]`, `Collector.fetch(task) -> RawArtifact`, `Collector.normalize(artifact) -> list[Record]`, `Collector.provenance(artifact) -> SourceRecord`. Pengambilan HTTP lewat satu klien bersama yang menegakkan `robots.txt`, penundaan per domain (default 2 detik, mengikuti `Crawl-Delay` bila lebih besar, `User-Agent` jujur yang memuat nama proyek dan kontak pemilik (bukan menyamar sebagai peramban), naik bila 429/503), penolakan jalur `Disallow` seperti `/api/`, dan status `perlu_akun` untuk sumber yang memerlukan login (klien tidak pernah login atau memakai kredensial), batas satu permintaan aktif per domain yang ditegakkan lintas proses oleh berkas kunci laju `SANDBOX_DATA_DIR/.kunci/<domain>.lock` (BPS dan OSM dipakai lebih dari satu kolektor), `User-Agent` jujur (nama proyek dan kontak pemilik), penyimpanan respons ke direktori mentah dan `ETag`/`Last-Modified` untuk idempotensi.
- **Tata letak.** Direktori data absolut `E:/sandbox-kendal/data-kendal/` (variabel `SANDBOX_DATA_DIR`, abaikan di Git, dipakai bersama semua worktree). Mentah: `mentah/<kelompok>/<YYYY-MM-DD>/`. Terstandar: `standar/<snapshot_id>/`. Manifes ringkas (nama berkas, URL, hash, lisensi, jumlah baris) dikomit pada `contracts/kendal/sumber/<kelompok>.manifest.json`. Matriks cakupan pada `docs/evidence/matriks-cakupan-kendal.md` dan `.json`.
- **Konflasi.** Gabungkan titik fasilitas dari beberapa sumber dengan aturan eksplisit: nama dinormalisasi, jarak maksimum 150 m, jenis sama. Pertahankan semua sumber di `source_ids`. Konflik atribut disimpan, bukan ditimpa.
- **Validasi geografi.** Titik harus jatuh di batas Kendal atau penyangga lintas batas yang ditetapkan. Titik di laut atau di luar batas ditandai dan dikeluarkan dari akses, bukan dibuang diam-diam.
- **Pribadi dan lisensi.** Skema normalisasi tidak memiliki kolom untuk nama orang, NIK atau alamat rumah tangga. Penguji otomatis menolak kolom yang cocok pola tersebut. Lisensi disimpan di tiap SourceRecord, dan pembuat ekspor mengecualikan sumber berlisensi tidak jelas.
- **Tes tanpa jaringan.** Rekam respons ke fixture (`engine/tests/data/collectors/<kelompok>/rekaman/`) dan jalankan kolektor terhadap rekaman. Satu tes opsional bertanda `@network` boleh menyentuh internet dan tidak dijalankan secara bawaan.

## 5. Urutan perhitungan

1. **Zona dan permintaan.** Satuan analitik bawaan ialah 286 desa/kelurahan dengan kode BIG. Penduduk sasaran per layanan dihitung dari statistik wilayah dan kelompok umur. Distribusi sub-desa memakai grid terbuka bila ada dan diberi status `diestimasi`.
2. **Jaringan dan waktu tempuh.** Bangun graf dari graf jalan JSON REV-C untuk Kendal, ditambah penyangga lintas batas (default 15 km) dari Overpass kueri kecil berbatas kotak (ekstrak Geofabrik Java hanya bila pemilik menyetujui pembaca PBF di lock). Waktu tempuh per moda memakai kecepatan per kelas jalan dari `AccessProfile` (asumsi berlabel, dikalibrasi terhadap variabel akses Podes). Hasilkan matriks zona→titik pintu dengan jalur terpendek berbasis Dijkstra pada matriks sparse. Zona tak terhubung berstatus `unreachable`.
3. **Akses dua langkah.** Untuk fasilitas j: `R_j = C_j / Σ_i (D_i · w(t_ij))`. Untuk zona i: `A_i = Σ_j (R_j · w(t_ij))`. Kernel bawaan Gaussian terpotong: `w(t) = (exp(−½(t/t0)²) − exp(−½)) / (1 − exp(−½))` untuk `t ≤ t0`, dan 0 untuk lainnya. Kernel `step` dan `linear` tersedia. Penyebut nol → `R_j = null` dan status di luar daerah tangkapan. Satuan C dan D wajib sepadan.
4. **Alokasi warga unik.** Program linear dua tahap (HiGHS via `scipy.optimize.linprog`): (a) maksimalkan Σ x_ij, (b) dengan Σ x_ij tetap, minimalkan Σ t_ij·x_ij. Batas: Σ_j x_ij ≤ D_i, Σ_i x_ij ≤ C_j, x_ij = 0 bila t_ij > t_max. Konversi slot→warga lewat faktor terdokumentasi, bila faktor tidak ada hasil ditampilkan sebagai slot. Pembulatan ke bilangan bulat memakai metode sisa terbesar dan dicek ulang terhadap kapasitas.
5. **Diagnosis.** Kesenjangan = kebutuhan normatif dikurangi akses efektif, dihitung per kelompok dan dibandingkan terhadap target sektor. Penyebab diklasifikasi dengan aturan berurutan: `jauh` (tidak ada fasilitas berkapasitas dalam `t_max`), `terhalang` (waktu jaringan melebihi waktu jarak lurus sebanding lebih dari ambang rasio `τ` pada `AccessProfile`), `jadwal` (fasilitas terjangkau tetapi jam tidak beririsan dengan jam kelompok sasaran), `penuh` (terjangkau dan buka tetapi `R_j` di bawah standar atau utilisasi > 100%). Penyebab yang datanya tidak ada menghasilkan `penyebab_belum_dapat_ditentukan` dengan field yang kurang, bukan tebakan. Daftar prioritas diurutkan menurut proporsi kesenjangan terhadap target, populasi sasaran dan bobot kebijakan berversi. `consequence_if_delayed` ialah kesenjangan pada horizon H bila intervensi ditunda, dibandingkan dengan kondisi tanpa proyek, memakai laju perubahan kesenjangan yang terdokumentasi dan berlabel asumsi.
6. **Opsi dan saringan tapak.** Hasilkan alternatif per keluarga: `tanpa_proyek` selalu hadir, lalu operasional, aset tersedia, jaringan, revitalisasi, bangunan baru. Saring calon tapak dengan kriteria tegas (daya tampung, RTRW, bahaya rob/banjir/longsor, penguasaan, biaya). Status kriteria tiga nilai. Alasan penyaringan disimpan.
7. **Preferensi tanpa relokasi.** Pseudo-kode, `A` tanpa relokasi dan `B` berpotensi relokasi, `δ_k = B_k − A_k` (positif menguntungkan B), selisih memakai interval bila tersedia:

   ```
   if tidak ada ToleranceSet: return DITOLAK(butuh_toleransi)
   if tidak ada kandidat B: return A_TUNGGAL (panel B menyebut alasan dan data yang diperiksa)
   if ToleranceSet belum disepakati (agreed_by kosong): hitung dengan nilai usulan, beri label "usulan—belum disepakati", hasil apa pun yang lebih longgar dari TELAAH (DAHULUKAN_A atau TAMPILKAN_KEDUANYA) diganti TELAAH
   if A atau B tidak layak: return TELAAH
   if dampak_kelompok(A) atau dampak_kelompok(B) tidak diketahui: return TELAAH (tampilkan keduanya)
   if A atau B melanggar batas kelompok rentan: return TELAAH (tampilkan keduanya)
   for k: [lo_k, hi_k] = interval(δ_k)   # titik bila tak ada interval
   if semua hi_k <= tol_k:   return DAHULUKAN_A (B tetap tampil)   # sama dengan toleransi dinilai dalam toleransi
   if ada lo_k > tol_k:      return TAMPILKAN_KEDUANYA (selisih dan beban sosial)
   else:                     return TELAAH (rentang melintasi batas)
   ```
8. **Kelayakan hunian.** Hanya calon `lolos` yang diperingkat menurut waktu jaringan terpendek untuk moda yang disepakati. Bila kapasitas satu tapak kurang, hitung kombinasi dengan himpunan unit yang disjoin (ILP kecil atau pencarian), tampilkan sisa kebutuhan. Calon `gagal` atau `perlu_verifikasi` tidak pernah memperoleh label layak. Preferensi warga untuk tetap berdekatan dipakai sebagai pemisah urutan di antara calon lolos yang selisih waktunya berada dalam toleransi. Unit pada bangunan atau bidang yang sama dihitung sekali: kapasitas kombinasi ialah ukuran gabungan himpunan `unit_id` yang disjoin. Agregat rumah tangga, penyewa, pemilik dan usaha terdampak disimpan sebagai `AffectedAggregate`.
9. **Aliran dampak.** Pengadaan: `kontrak_lokal = belanja × porsi_lokal`, `pesanan_pemasok = kontrak_lokal × porsi_pemasok_lokal`, `upah = pesanan_pemasok × porsi_upah`, `belanja_keluarga = upah × porsi_belanja_lokal`. Penggunaan layanan: `penghematan = kunjungan × tarif_hemat`, `belanja_lokal = penghematan × porsi_lokal`. Hitung dengan presisi penuh `Decimal` dan bulatkan hanya pada tampilan. Setiap langkah adalah satu `FlowLedger` dengan `parent_flow_id`. Ketergantungan ke Tipe I (`(I−A)⁻¹Δf`) memakai modul `regional/type_i.py` yang ada dengan basis harga dan pemetaan sektor yang diperiksa. Tanpa-proyek dinamis per layanan memakai penggunaan alternatif yang sama pada kalender yang sama. Pada alternatif dari diagnosis, `kunjungan = additional_people_served × frekuensi_per_kapita` dan `tarif_hemat = travel_time_saving_min × biaya_per_menit + biaya_langsung`, sehingga A dan B memiliki penghematan berbeda. Input manual dilabeli `asumsi_analis` dan ditolak untuk perbandingan tapak.
10. **Model permintaan.** Hanya untuk keluarga yang lolos gerbang data (matriks cakupan). Empat pembanding dan kartu model sesuai PRD 3.3 dan 3.5. Gerbang ML v1 di `docs/contract-v1.md` adalah batas minimum. Bila gagal, jalur aturan dipakai dan alasan dicatat di `ModelCard.status`.
11. **Lembar pertimbangan.** Aturan status berurutan dan berversi (`policy_version`), nilai ambang dapat dikonfigurasi dan berlabel `usulan` sampai disetujui:

    | Urutan | Kondisi | Status |
    |---|---|---|
    | 0 | Dampak kelompok rentan yang sudah terverifikasi melampaui batas, atau selisih manfaat terhadap tanpa-proyek lebih kecil dari toleransi indikator utama pada ToleranceSet | `tunda` |
    | 1 | Ada bukti penentu belum terverifikasi atau berkelas sintetis/diestimasi: kapasitas efektif, status lahan, hunian (bila relokasi), biaya operasi, pagu, rute kelompok rentan | `verifikasi_lapangan` |
    | 2 | Bukti lengkap tetapi `financial_feasibility` berstatus `missing_input` | `lanjut_studi_kelayakan` |
    | 3 | Opsi operasional atau aset tersedia memberi manfaat setidaknya `θ` dari opsi investasi pada biaya lebih rendah, atau pagu tidak mencukupi investasi | `ubah_usulan` |
    | 4 | Semua gerbang bukti terpenuhi (termasuk inventaris tervalidasi silang ke daftar resmi, bila tidak maka inventaris `inventaris_tak_lengkap` dan status tidak melampaui `lanjut_studi_kelayakan`), manfaat melampaui tanpa-proyek di luar toleransi, dampak kelompok dalam batas, biaya muat dalam pagu | `pertimbangkan_penganggaran` |
    | 5 | Tidak ada kondisi di atas yang cocok | `verifikasi_lapangan` dengan alasan `aturan_tidak_mencakup` |

    Setiap status menyertakan `status_basis[]` yang menunjuk metrik dan aturan. Penelaah dapat mengubah status dengan alasan tercatat dalam `ReviewRecord`. Mengubah satu bukti penentu harus mengubah status secara terjelaskan.

## 6. API v4

Semua respons memakai envelope kesalahan `code`, `message`, `fields`, `run_id` bila berlaku. Permintaan panjang berjalan 202 + `run_id` (run v3 yang sudah ada tetap sinkron). Kunci idempotensi mengembalikan proses sebelumnya untuk permintaan identik. Konflik revisi 409, isian tidak sah 422 dengan nama kolom, akses ditolak 403.

| Operasi | Masukan utama | Keluaran |
|---|---|---|
| `GET /v4/kendal/catalog` | `family_id?` | 12 keluarga, tingkat dukungan, sumber |
| `GET /v4/kendal/coverage` | `snapshot_id`, `family_id?` | Matriks cakupan (baris keluarga × subjenis) |
| `GET /v4/kendal/facilities`, `/facilities/{asset_id}` | filter keluarga, zona, subjenis | Aset, layanan, sumber, status |
| `POST /v4/kendal/collections`, `GET …/collections/{id}` | kelompok sumber, rentang | 202, status, manifes (hanya mode lokal, memakai kolektor) |
| `POST /v4/kendal/diagnoses`, `GET …/{id}` | `snapshot_id`, `zone_ids`, `family_ids`, moda, versi aturan/kebijakan | 202, hasil kesenjangan, penyebab, opsi, prioritas, indikator tertahan |
| `POST /v4/kendal/site-comparisons` | `alt_ids`, `ToleranceSet` | Dua kelompok kandidat, hasil preferensi dan alasan |
| `POST /v4/kendal/housing-checks` | `alt_id`, bukti sesuai peran | Hasil uji, urutan calon layak, perlu verifikasi |
| `POST /v4/kendal/handoff` | `alt_ids` | Draf proyek dan fasilitas pada portofolio (`/v3/kendal/portfolio`, entitas Project, Facility, Service) atau `/v2/county`, dengan `snapshot_id`, aturan dan kebijakan terkunci. Proposal v3 saat ini hanya menerima `pelabuhan-kendal` (`service/kendal_validation.py`), jadi memperluasnya adalah tugas terpisah di luar lingkup ini |
| `POST /v4/kendal/proposals/import`, `POST …/confirm` | berkas, ekstraksi | Nilai terekstraksi dengan halaman asal, daftar perlu konfirmasi |
| `GET /v4/kendal/runs/{id}/flows` | filter fase, penerima | `FlowLedger` pohon dan rekonsiliasi |
| `POST /v4/kendal/decision-sheets`, `GET …/{id}`, `POST …/{id}/reviews`, `GET …/{id}/export/{format}` | `run_id`, tindak lanjut | Lembar, riwayat revisi, ekspor html/json/csv (HTML cetak untuk disimpan sebagai PDF dari peramban) |
| `GET /v4/kendal/models`, `/models/{card_id}` | keluarga | Kartu model dan status |
| `GET /v4/kendal/metrics` | — | Katalog metrik v4 |
| `GET /v4/kendal/runs/{id}/versions/diff`, `GET /v4/kendal/runs/{id}/numbers/{metric_id}/trace`, `POST /v4/kendal/models/{id}/restore`, `POST /v4/kendal/realizations` | `run_id`, versi, metrik, catatan realisasi | Laporan selisih versi (K10), penelusuran angka (K15), pemulihan versi model dan catatan realisasi (K17) |
| `POST /v4/kendal/corrections`, `GET …/corrections/{id}` | `subject_ref`, isi (hanya via fasilitator) | `CitizenCorrection` dan statusnya |

Proposal dan run Sistem 2 memakai `/v3/kendal` yang ada. Router v4 didaftarkan lewat satu baris di `service/app.py` oleh koordinator.

## 7. Layar dan rute

Pertahankan `/`, `/atlas/simulasi`, `/atlas/kalkulator-makro`, `/pelabuhan`, `/katalog`, `/kondisi`, `/riwayat/*` dan `/wilayah-data/*`. Gateway `scripts/atlas-gateway.mjs` hanya meneruskan awalan `sandboxRoutes` (`/atlas/simulasi`, `/atlas/kalkulator-makro`, `/kondisi`, `/pelabuhan`, `/katalog`, `/riwayat`, `/wilayah-data`, `/api`) ke Sandbox, dan `/` serta path lain ke Atlas. Karena itu halaman baru berada di bawah `/atlas/simulasi/`, yang sudah terjangkau, bukan `/data`, `/diagnosis` atau `/lembar`. Koordinator memperbarui allowlist, menu yang disuntikkan gateway dan `tests/gateway` hanya bila rute baru di luar awalan itu diperlukan. Tambahkan:

| Rute | Isi | Bukti perilaku |
|---|---|---|
| `/atlas/simulasi` (landing, perluasan) | **Peta Kendal lebih dulu** (PRD 8.1): peta 3D memenuhi layar pertama dengan lapisan 12 keluarga fasilitas, panel status data (koordinat dan kapasitas per keluarga, kosong disebut alasannya) dan dua pintu masuk di atas peta. Simulasi proyek berada di bawah peta (`#simulasi-proyek`). Tidak ada blok teks panjang atau kartu di atas peta. | Peta terlihat tanpa menggulir; navigasi keyboard; tabel pengganti peta; status cakupan terbaca teks; di bawah 860 px peta di atas dan panel mengalir di bawahnya |
| `/atlas/simulasi/data` | Matriks cakupan 12 keluarga, sumber, lisensi, tingkat dukungan, katalog teori, kartu model | Klik sel menelusur ke SourceRecord |
| `/atlas/simulasi/diagnosis` | Peta dan tabel kesenjangan, penyebab, daftar prioritas, pilihan intervensi | Peta dan tabel sinkron, satuan dan legenda ikut berubah |
| `/atlas/simulasi/diagnosis/tapak` | A dan B berdampingan, toleransi, hasil preferensi | Tujuh kasus F-PREF pada bagian 8 tampil benar |
| `/atlas/simulasi/diagnosis/hunian` | Daftar periksa per calon, kapasitas, urutan | Calon gagal tidak berlabel layak |
| `/atlas/simulasi` (perluasan) | Panel aliran pengadaan dan penggunaan layanan, impor proposal, sensitivitas | Ubah porsi lokal memperbarui arus hilir |
| `/atlas/simulasi/versi` | Versi tapak dan kapasitas, 3D dengan legenda tinggi asumsi, laporan selisih versi, penelusuran angka | Mengubah tapak membuat versi baru, legenda memisahkan teramati, rencana dan asumsi |
| `/atlas/simulasi/impor` | Impor proposal, kutipan dan halaman asal, konfirmasi nilai | Nilai di bawah ambang keyakinan tidak terisi dan menunggu konfirmasi |
| `/atlas/simulasi/lembar/[id]` | Lembar pertimbangan, riwayat revisi, keberatan, tindak lanjut | Cetak HTML sesuai ekspor |

Gunakan tabel padanan untuk setiap peta atau grafik, bedakan nol dan kosong, tampilkan status loading/sebagian/gagal, dan uji di desktop dan lebar 390 px. Nama berkas dan struktur komponen mengikuti pola `web/app/kabupaten/**` dan `web/app/atlas/simulasi/**`. Baca `web/app/atlas-shell/atlas-sandbox-shell.tsx` sebelum menambah navigasi.

## 8. Fixture numerik kanonis

Semua sintetis. Simpan di `contracts/fixtures/kendal-v4/` dengan nilai harapan yang dihitung independen dari implementasi.

**F-ACC (akses dua langkah).** Zona 1 dan 2 masing-masing D = 100. Fasilitas 1 dan 2 dengan C = 60 dan 40. Bobot: w11 = 1, w12 = 0,5, w21 = 0,5, w22 = 1.

| Besaran | Perhitungan | Hasil |
|---|---|---|
| R1 | 60 / (100·1 + 100·0,5) | 2/5 = 0,4 |
| R2 | 40 / (100·0,5 + 100·1) | 4/15 = 0,266667 |
| A1 | 0,4·1 + 0,266667·0,5 | 8/15 = 0,533333 |
| A2 | 0,4·0,5 + 0,266667·1 | 7/15 = 0,466667 |
| Σ Di·Ai | 100·0,533333 + 100·0,466667 | 100 = C total |

Toleransi F-ACC: bandingkan dengan pecahan eksak (`Fraction`) pada selisih ≤ 1e-9. Nilai dengan 6 desimal hanya untuk dibaca manusia. Setiap fixture menyatakan toleransinya sendiri dan agen tidak melonggarkannya.

**F-ALLOC.** Fixture F-ACC dengan t11 = t22 < t12 = t21 dan semua dalam `t_max`. Alokasi minimal waktu pada Σx maksimum: x11 = 60, x22 = 40, x12 = x21 = 0. Terlayani 100, tidak terlayani 40 (zona 1) dan 60 (zona 2). Nol alokasi melampaui kapasitas atau kebutuhan.

**F-PREF (preferensi tanpa relokasi).** Toleransi 10 warga dan 2 menit, `ToleranceSet.agreed_by` terisi pada fixture. Tujuh kasus:

| # | δ warga, δ menit | Kondisi | Hasil yang diharapkan |
|---|---|---|---|
| 1 | 6, 1 | Contoh sintetis, syarat kelompok terpenuhi | DAHULUKAN_A, B tetap tampil |
| 2 | 10, 2 | Selisih tepat di batas | DAHULUKAN_A (sama dengan toleransi dinilai dalam toleransi) |
| 3 | interval [4, 14], 1 | Rentang melintasi batas | TELAAH, keduanya tampil |
| 4 | 6, 1 | A melanggar batas kelompok rentan | TELAAH, A tidak otomatis didahulukan |
| 5 | 6, 1 | Dampak kelompok belum diketahui | TELAAH |
| 6 | 40, 5 | Selisih besar, 18 rumah tangga relokasi | TAMPILKAN_KEDUANYA dengan selisih dan beban sosial |
| 7 | — | Kelompok kandidat B kosong | A tampil, panel B menyebut alasan dan data yang diperiksa |

**F-HOUSE.** Kebutuhan 18 rumah tangga (sintetis). H1 (jarak 1,2 km, 20 unit potensial) gagal uji bahaya. H2 (2,1 km, 24 unit potensial, bukti masih `perlu_verifikasi`) tidak berlabel layak: `overall = perlu_verifikasi`, UI menampilkan “Belum ada hunian layak terverifikasi”. Setelah seluruh bukti H2 `lolos`, H2 menjadi calon terdekat yang layak dan sisa kebutuhan 0. Kasus tambahan: (a) H3 dan H4 menjadi satu bangunan dengan 10 unit bersama, kapasitas gabungan dihitung 10 bukan 20 (tidak ada unit ganda). (b) Dua calon lolos dengan kapasitas total 12 < kebutuhan 18: sisa kebutuhan 6 dan hasil tidak menyatakan kebutuhan terpenuhi. (c) Dua calon lolos berselisih waktu dalam toleransi: calon yang menjaga kedekatan warga didahulukan.

**F-FLOW (aliran dampak).**

| Skenario | Belanja | Porsi lokal | Kontrak lokal | Pesanan pemasok (40%) | Upah (25%) | Belanja keluarga (60%) |
|---|---|---|---|---|---|---|
| A 60% | Rp12,0 miliar | 60% | Rp7,2 miliar | Rp2,88 miliar | Rp720 juta | Rp432 juta |
| A 40% | Rp12,0 miliar | 40% | Rp4,8 miliar | Rp1,92 miliar | Rp480 juta | Rp288 juta |
| A 80% | Rp12,0 miliar | 80% | Rp9,6 miliar | Rp3,84 miliar | Rp960 juta | Rp576 juta |
| B 60% | Rp12,4 miliar | 60% | Rp7,44 miliar | Rp2,976 miliar | Rp744 juta | Rp446,4 juta |

Jalur penggunaan layanan: 3.000 × Rp6.000 = Rp18 juta/tahun. Volume ±20% → Rp14,4–21,6 juta. Porsi 50% → Rp9 juta/tahun. Tarif Rp8.000 → Rp24 juta. Porsi pemasok 0% → semua aliran hilir 0 (bukan kosong).

**F-SHEET.** Dasar fixture: seluruh bukti penentu (kapasitas, pagu, rute kelompok rentan, biaya operasi, `financial_feasibility`, inventaris tervalidasi silang) ada dan bertanda `terverifikasi` khusus untuk uji, pagu mencukupi, rute terverifikasi → `pertimbangkan_penganggaran`. Kasus berikut mengubah satu hal dari dasar itu. Pagu yang diisi lebih kecil dari biaya memicu aturan 3. Pagu yang dihapus (belum diketahui) memicu aturan 1. Mengosongkan kapasitas terverifikasi → `verifikasi_lapangan`. Menghapus biaya operasi → `verifikasi_lapangan` dengan catatan langkah aman yang tetap bisa dilanjutkan. Semua hunian `perlu_verifikasi` dan opsi memerlukan relokasi → status tidak menyatakan layak. Pagu lebih kecil dari biaya → `ubah_usulan`. Rute kelompok rentan belum terverifikasi → `verifikasi_lapangan`. Dampak kelompok rentan terverifikasi melampaui batas → `tunda`. Tidak ada baris yang cocok → `verifikasi_lapangan` dengan alasan `aturan_tidak_mencakup`. Bukti lengkap tetapi `financial_feasibility` belum dihitung → `lanjut_studi_kelayakan`. Satu bukti penentu berkelas sintetis atau diestimasi (bukan bertanda uji) → lembar `illustrative`, status paling jauh `verifikasi_lapangan`. Mengubah satu bukti penentu mengubah status dengan penjelasan di `status_basis`.

**F-PRIO.** Tiga zona sintetis. Kesenjangan 30, 20 dan 12 poin persen. Laju perubahan kesenjangan tanpa proyek +2, 0 dan −1 poin per tahun. Z3 mengandung kelompok rentan (bobot 2), zona lain bobot 1. Horizon 3 tahun. Skor = kesenjangan × bobot: Z1 = 30, Z2 = 20, Z3 = 24, jadi urutan Z1, Z3, Z2. Dengan bobot rentan 1 skor Z3 = 12 dan urutan menjadi Z1, Z2, Z3 (perubahan bobot menghasilkan versi kebijakan baru dan urutan berubah). Imbang diputus oleh konsekuensi bila ditunda yang lebih besar. `consequence_if_delayed` = kesenjangan pada horizon dikurangi kesenjangan awal: Z1 +6, Z2 0, Z3 −3 poin persen (Z3 menyempit sendiri). Zona tanpa deret waktu berstatus `missing_input`.

**F-PORT.** Empat proyek sintetis dengan pagu Rp9 miliar. P1: biaya 6, manfaat 54. P2: biaya 5, manfaat 40. P3: biaya 4, manfaat 31. P4: biaya 3, manfaat 15 (manfaat dalam warga tambahan terlayani per 100). Rasio manfaat/biaya: P1 9,0, P2 8,0, P3 7,75, P4 5,0. Peringkat satuan dengan pengisian berurutan memilih P1 lalu P4 (biaya 9, manfaat 69). Seluruh kombinasi dalam pagu memilih P2 dan P3 (biaya 9, manfaat 71), sehingga hasil menandai bahwa peringkat satuan tidak optimal untuk paket. Kasus kedua: permintaan P1 turun 30% (manfaat 37,8, rasio 6,3). Urutan rasio berubah dari P1, P2, P3, P4 menjadi P2, P3, P1, P4 dan hasil menandai perubahan urutan.

**F-TOL.** ToleranceSet tanpa `agreed_by`: preferensi dihitung dengan nilai usulan, hasil berlabel `usulan—belum disepakati` dan status tidak melampaui TELAAH. Tanpa ToleranceSet sama sekali: DITOLAK(butuh_toleransi).

**Fixture lama.** Fixture NPV/IRR, matriks I-O 2×2, emisi dan skenario identik pada `design.md` akar tetap berlaku dan harus tetap lulus.

## 9. Keamanan, privasi, lisensi

- Layanan hanya mendengar di loopback. Berkas statis dan unggahan diperiksa jenis dan ukurannya. Unggahan proposal diproses di direktori terisolasi, tidak pernah dieksekusi.
- Catatan implementasi: layanan lokal belum punya identitas pengguna (hanya `_require_local`), jadi delapan peran di bawah menjadi label sesi lokal untuk MVP (header `X-Sandbox-Role`) dan bukan kontrol akses sungguhan. `MAX_BODY` 256 KiB dan JSON saja pada `service/app.py` tidak cukup untuk unggah PDF/DOCX, sehingga KS-34 menambah jalur unggah terpisah yang diperiksa jenis dan ukurannya, memakai stream body mentah (`Request.stream()`) dan bukan `UploadFile`/`Form`, karena `python-multipart` tidak ada di lock dan menambahkannya merusak impor `service.app` bila lupa. Penambahan lock hanya lewat koordinator.
- **Data pribadi dan teks bebas.** Pemindai nilai (NIK 16 digit, telepon, email) berjalan sebelum respons kolektor disimpan ke `mentah/`, pada unggahan proposal, dan pada teks bebas (`CitizenCorrection.isi`, alasan `ReviewRecord`, keberatan). Yang cocok ditolak atau disamarkan dengan catatan. Teks bebas tidak masuk ekspor umum. Penyimpanan append-only mempunyai jalur anonimisasi tercatat (isi dikosongkan, hash dan jejak audit tetap) untuk menghormati masa simpan dan permintaan penghapusan, dan keputusan pengendali data ada pada pemilik. Fasilitator dan petugas perumahan adalah satu-satunya peran yang melihat rincian hunian dan alamat.
- **Atribusi dan ODbL.** UI peta dan HTML cetak menampilkan “© OpenStreetMap contributors” tertaut ke openstreetmap.org/copyright bila OSM dipakai. Inventaris yang mengonflasi OSM dengan sumber lain adalah basis data adaptasi: syarat berbagi-serupa dicatat pada manifes dan ekspor yang dipublikasikan mengikutinya (keputusan pemilik di loop-log). Lisensi Overture dicatat per tema.
- **Penafian tetap.** Lembar dan ekspor memuat teks tetap bahwa hasil bukan persetujuan resmi dan bukan pengganti kajian resmi, tanggal dan versi data, dan “inventaris OSM tak lengkap” bila validasi silang tidak ada.
- Peran dan akses: `warga`, `perencana`, `verifikator`, `wali_data`, `penelaah`, `fasilitator`, `petugas_perumahan`, `analis`. Setiap unduhan direkam di `DownloadLog` dengan masa simpan yang dapat dikonfigurasi. Rincian hunian dan alamat hanya untuk peran berwenang. Ekspor umum memakai agregat dan menekan sel kecil di bawah ambang (bawaan 5 rumah tangga, berlabel usulan, dapat dikonfigurasi).
- Ekspor memuat atribusi OSM dan daftar sumber beserta lisensi. Sumber berlisensi tidak jelas dikecualikan. Perhatian: kebijakan yang ada memblokir ekspor turunan ODbL (`baseline.py` mengecualikan `ODbL-1.0` dari `_EXPORT_LICENSES`, `snapshot.py` hanya CC0 dan CC-BY) dan lisensi batas BIG di `contracts/county/geography-index.json` berstatus “izin publikasi belum diverifikasi”. Sampai pemilik memutuskan, ekspor v4 memuat hasil agregat dengan atribusi dan tidak memuat lapisan mentah turunan OSM atau batas BIG, dan tes memastikan lapisan itu tertahan. Ini keputusan pemilik di loop-log.
- Jangan menaruh rahasia di repo. `.env*` tetap diabaikan. Kolektor tidak memerlukan kredensial. Bila sebuah sumber memerlukan login atau kunci, catat sebagai kesenjangan dan minta pemilik.

## 10. Verifikasi

Perintah dasar mengikuti repo (jalankan dari akar, PowerShell):

```powershell
git diff --check
& .\.venv\Scripts\python.exe -m pytest engine/tests tests/service
npm.cmd --prefix web run check
npm.cmd --prefix web run build
npm.cmd --prefix web run test:e2e
& .\.venv\Scripts\python.exe -m pytest tests/acceptance
```

Catatan: `pytest tests/acceptance` dilewati (skip) tanpa `SANDBOX_ACCEPTANCE_URL`, dan tes fixture hitung tangan dijalankan dengan `pytest engine/tests_handcalc_v4` (merah sampai modulnya terimplementasi). Tambahan baru: `scripts/bench-v4.py` (p95 dashboard ≤ 3 detik, pengakuan pekerjaan ≤ 2 detik) dan `scripts/verify-v4.py` menjalankan alur Sistem 1 → handoff → Sistem 2 → lembar pertimbangan pada direktori runtime kosong di E: dan menulis bukti ke `.evidence/v4/`. Semua run acceptance mengarsipkan SHA, snapshot, seed, perintah dan port. Jalankan E2E pada server terpisah dengan port kosong, bukan 3020.

## 11. Keputusan rancangan yang perlu dilacak

Pilihan berikut adalah keputusan perancang dan boleh dikoreksi pemilik. Catat perubahan di `docs/koordinasi-kendal-v2.md`.

- Namespace `/v4/kendal` untuk Sistem 1 dan lembar pertimbangan, memakai portofolio v3 dan run untuk proyek, agar kontrak lama tidak patah. `service/kendal_store.py` bersifat append-only (trigger melarang UPDATE dan DELETE) dan `service/v4_store.py` mengikuti pola yang sama: revisi dan tinjauan lembar disimpan sebagai baris baru. Sidik implementasi v3 meng-hash `engine/src/kendal/**`, `service/*.py` dan `contracts/**.json`, sehingga menambah modul v4 membuat replay run v3 lama pada pohon yang sama ditolak (409): tes replay selalu membuat run baru pada pohon yang sama.
- SQLite dan paket hasil di E:, tanpa PostGIS pada MVP lokal. Graf dan geometri memakai pustaka Python yang dipilih setelah memeriksa `requirements.lock.txt` (`setup.ps1` memakai `uv pip sync --require-hashes`. `scipy` dan `pypdf` sudah ada di lock (commit 79a206e): `scipy` untuk `linprog` (HiGHS) dan `csgraph.dijkstra`, `pypdf` bila ekstraksi PDF dikerjakan. `networkx`, `pandas` dan `pyosmium` dihindari: graf jalan (`roadGraph`, sekitar 45 ribu way) dan POI dibaca dari berkas JSON besar REV-C (sekitar 188 MB) secara streaming dengan `ijson`, sedangkan SQLite REV-C hanya memuat bangunan dan tutupan lahan. Routing Dijkstra REV-C adalah TypeScript untuk satu pasangan titik dan hanya pembanding hasil: KS-21 menulis matriks zona × titik pintu dengan `scipy.sparse.csgraph.dijkstra`. Tidak ada pembaca PBF di lock, jadi KS-13 memakai data OSM yang sudah diolah di `dunia-mentah-kabupaten` atau berkas JSON/GeoJSON yang diambil lewat klien dan menetapkan formatnya di manifes, DOCX dibaca dengan `zipfile` dan `defusedxml`, `robots.txt` dengan `urllib.robotparser`. Semua tambahan wajib melalui lock berhash oleh koordinator).
- Unit analitik bawaan desa/kelurahan. Grid sub-desa opsional dan berstatus estimasi.
- Kernel bawaan Gaussian terpotong dengan `t0` per profil. Kecepatan per kelas jalan adalah asumsi berlabel sampai dikalibrasi.
- Selisih tepat sama dengan toleransi dinilai dalam toleransi.
- Nilai usulan lain yang dapat dikonfigurasi dan berlabel: 90%/95% target rujukan, 24 bulan dan 30 fasilitas untuk gerbang panel, konflasi 150 m, jeda kolektor 2 detik, ambang keyakinan ekstraksi 0,8 dan horizon 3 tahun.
- Ambang sel kecil 5 (berlaku untuk semua hitungan: rumah tangga, kunjungan per layanan per fasilitas per bulan, siswa per sekolah dan `AffectedAggregate`, dengan penekanan komplementer lintas ekspor), ambang `θ` pada lembar pertimbangan, rasio hambatan `τ` dan penyangga lintas batas 15 km adalah nilai usulan yang dapat dikonfigurasi dan berlabel.
- Aturan pemilihan empat keluarga validasi mendalam ada pada PRD 2.1 dan diputuskan di gerbang G1.
- Ekstraksi proposal boleh memakai model bahasa pada tahap impor saja, dengan konfirmasi manusia. Tidak ada LLM di mesin hitung.
