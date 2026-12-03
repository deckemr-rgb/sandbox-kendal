# Prompt 3 — Desain teknis Sandbox Tata Ruang dan Investasi Kendal

Baca requirement.md untuk mandat dan penerimaan serta task.md untuk pembagian kerja. Gunakan dokumen ini sebagai rancangan kontrak yang dibekukan pada tahap koordinasi. Sesuaikan nama file dengan hasil inspeksi checkout dan simpan peta kepemilikan. Kontrak K01–K12 tetap mengikat.

## 1. Arsitektur dan jalur pengguna

Pertahankan Next.js/TypeScript, MapLibre, FastAPI dan engine Python yang ada. Gunakan endpoint serta persistensi run saat ini bila cocok. Simpan geodata besar dan turunannya melalui aset spasial lokal terversi. Gunakan format vektor/PMTiles/GeoParquet sesuai kebutuhan dan indeks spasial untuk pencarian. Gunakan PostGIS bila reuse/ukuran dan pengujian kinerja membenarkannya. Jangan menjadikan migrasi basis data prasyarat satu contoh jika indeks lokal memadai.

~~~mermaid
flowchart LR
    S[Atlas dan data berizin] --> I[Ingest dan manifest as-of]
    I --> W[Snapshot Kondisi Kendal]
    W --> G[Browser peta 3D dan editor tapak]
    F[Paket perhitungan Atlas dan FS] --> P[Register aset, pasar dan arus kas]
    G --> X[Versi skenario dan perubahan objek]
    W --> R[Engine dan API run]
    P --> R
    X --> R
    R --> O[Peta delta, tabel kebijakan, bukti dan ekspor]
~~~

- **Kondisi Kendal pada rute /.** Default peta 3D county, tanggal snapshot, pencarian lokasi/objek, lapisan, grafik dan KPI Kondisi, dan panel inspeksi. Dukung geometri terpilih, peta 2D, tabel, keyboard, no-WebGL dan kegagalan proxy. Periksa round-trip deep link lama seperti /?run=... dan jangkar #usulan yang diperbolehkan di checkout.
- **/pelabuhan.** Satu contoh Pelabuhan Kendal dengan alur Kondisi → Tapak dan desain → Input → Bandingkan → Dampak → Kebijakan dan Bukti. Pertahankan perilaku pembaca lama di /pelabuhan atau rute legacy yang masih bisa ditelusuri. Rute utama selalu membuka kondisi county jika query tidak meminta run tertentu.
- **Adegan sebelum/sesudah.** Sinkronkan kamera, metrik, tahun serta fase antara tampilan. Render per fase: dipertahankan, usulan baru, dibongkar dan dipindah. Sediakan pilihan geser, split atau toggle yang dapat dioperasikan keyboard. Peta kondisi awal tidak dipengaruhi visibilitas geometri usulan. Tampilkan satuan, metode/rentang, sumber, tanggal serta tingkat detail.
- **Panel kebijakan.** Tampilkan kelayakan finansial, ekonomi, sosial, lingkungan, tata ruang/infrastruktur dan kesiapan bukti sebagai dimensi masing-masing. Cantumkan siapa yang memperoleh manfaat atau menanggung biaya, ambang/sumber, mitigasi, PIC, timing dan indikator pemantauan. Hindari skor agregat yang mengaburkan kondisi penghambat.

## 2. Kontrak snapshot dan fitur spasial

| Entitas | Field inti |
|---|---|
| BaselineSnapshot | snapshot_id, cutoff_at (ISO timestamp dengan +07:00), time_policy, geography_version, catalog_version, manifest_hash, sources, layer_ids, source_availability_policy, status. |
| SourceRecord | source_id, publisher, title, uri/path_terbatas, locator, observed_from/to, released_at atau bukti sudah tersedia, accessed_at, source_version, resolution_or_scale, spatial_scope, evidence_class, rights/licence_scope, sha256 jika file, reconciliation_notes. |
| LayerMetadata | layer_id, snapshot_id, source_ids, thematic_group, geography_scope, observed_period, precision, attribution, coverage_denominator, coverage_count_or_status, stale_after bila layak, min/max_zoom, service_health, missing_reason. |
| SpatialFeature | feature_id, source_object_refs, class, geometry, admin_ids, weights_or_containment, display_properties, height_m dan height_provenance, rights, coverage, valid_period, source_ids. Dukung geometri objek terpotong lintas admin tanpa menciptakan dua identitas objek. |
| ProposalGeometry | proposal_id, version_id, scenario_ref, feature_id, operation, base_feature_id bila ada, phase_id, start/end_year, geometry, height/elevation, horizontal_crs, vertical_datum, source_ids, uncertainty_label. |
| EvidenceNote | evidence_id, subject_id, field_or_metric_id, source_ids, value/range, unit, evidence_class, rationale, confidence, owner_or_follow_up, captured_at. |

- Cutoff default adalah akhir 30 November 2026 WIB (2026-11-30T23:59:59+07:00). Terapkan ketersediaan versi per tanggal tersebut secara konservatif. Publikasi Desember untuk observasi November masuk ke panel informasi tambahan berlabel tanggal publikasi. Unknown release tidak dipromosikan menjadi observasi snapshot. Dataset lebih tua boleh menjadi yang terakhir tersedia dengan label periode dan keterbatasan. Versi OSM dari manifest saat diperiksa menunjuk ekstrak Jawa 29 November 2026, sedangkan citra Atlas memiliki periode Juli 2024–Agustus 2025. Verifikasi ulang manifest dan cakupan sebelum ingest.
- Utamakan aset lokal Atlas yang sah dipakai. Baca E:/atlas-kendal-runtime/public/dunia-kabupaten/manifest.json, paket gabungan/vegetasi, indeks batas, katalog dan GeoParquet jalan/bangunan bila diizinkan. Ukur cakupan yang bisa dibuktikan, misalnya fitur jalan/kategori POI, bagian bangunan dengan tinggi bersumber, dan desa yang memiliki data. Inventaris county diprioritaskan pada batas/lapisan dasar, dengan pengujian lebih rinci per objek pada tapak dan koridor Pelabuhan Kendal. Verifikasi decoder meshopt/KTX2, LOD, checksum, path allowlist, range requests dan fallback saat aset Atlas tidak tersedia.
- Gunakan ID BIG resmi pada snapshot 20 kecamatan/286 desa/kelurahan, cek relasi induk, join nama tersandi dan alias, topologi, duplikasi sambungan serta penanganan fitur lintas batas. Ukur area/jarak memakai CRS metrik yang telah dicek (misalnya WGS84/UTM Zona 49S untuk Kendal). Penyajian Web memakai koordinat standar GeoJSON. Jangan menyamakan elevasi medan elipsoid dengan datum LWS. Jika konversi vertikal belum terbukti, tampilkan kedalaman sebagai label teknis pada adegan yang bersangkutan.
- Ambil jalan/POI/bangunan dari OSM dan sumber terbuka yang diizinkan. Rekonsiliasi sumber dengan ID asal, kedekatan, kategori dan nama yang dinormalisasi. Simpan manual override berjejak. Jangan mengklaim semua bangunan atau toko tersedia. Atribut hasil inferensi, tinggi perkiraan/ekstrusi, persil dugaan, dan status buka toko harus berlabel atau dikosongkan. Jaga pemisahan dataset berlisensi dan aturan atribusi sebelum menerbitkan hasil.
- Ambil pola editor poligon, pencarian, analisis wilayah, serta metode impor dari [Open City Planner](https://github.com/oklabflensburg/open-city-planner). Stack kode referensi menggunakan Nuxt/Vue, MapLibre/Terra Draw, FastAPI dan PostGIS. Pertahankan stack Sandbox dan audit [AGPL v3](https://github.com/oklabflensburg/open-city-planner/blob/main/LICENSE) sebelum pemakaian kode. Gunakan antarmuka atau implementasi orisinal sesuai hasil audit. Ambil kemampuan atau metode [UrbanPy](https://github.com/EL-BID/urbanpy) untuk akses/POI dan [URSA](https://github.com/EL-BID/URSA) untuk tutupan lahan/citra dari [Open Urban Planning Toolbox](https://github.com/EL-BID/open-urban-planning-toolbox/tree/main). Audit lisensi dan asumsi tiap alat, data, versi dan wilayah. Referensi atau adaptor dapat diintegrasikan secara selektif tanpa menggabungkan dua aplikasi penuh.

## 3. Kontrak skenario, ledger dan run

| Entitas | Field inti |
|---|---|
| ProjectCostSnapshot | package_id, as_of_model, effective_at, source_files, review_state, base_year, currency, price_mode, code_ref, file_hashes, metric_mapping dan reconciliation. Simpan metadata internal tanpa membuka lokasi sensitif pada ekspor umum. |
| ProjectSpec | project_id, project_version, sector_id, phases[], geography_ids, design_refs[], asset_ids, cargo_slice_ids, purpose, evidence, model_package_id. |
| Assumption | assumption_id, variable_id, value/lower/upper, unit, price_basis, range_position, reason, source_ids, verification, valid_period, required_for. Override merekam nilai acuan, baru, pengguna/sumber yang diizinkan dan versi. |
| Scenario | scenario_ref, project_version, kind, baseline_ref, baseline_snapshot_id, project_cost_snapshot_id, schedule, phase_switches, PH2_depth_lws, geometry_patch_ids, assumptions, shocks, currency/basis, start/end_year, seed. |
| ActivityRow | scenario_ref, phase_id, asset_id/cargo_slice_id, year, activity_type, route_id/site_id, origin/destination, amount, unit, status, source_ids, allocation_ref. Terapkan batas volume, kapasitas, jadwal dan relokasi. |
| AllocationRow | stable_id, source_activity_id, channel_id, geography_id, year, amount/fraction, unit, rationale, source_ids. Alokasi dan pos belum dialokasi berjumlah sama dengan activity pool sesuai satu perspektif. |
| RunManifest | run_id, input_hash, result_hash, contract/model_version, code_ref, baseline_snapshot_id, geography_hash, project_cost_snapshot_id, scenario_refs, source_paths_or_refs, package_hash, seed, replay_status. |
| MetricPoint | metric_id, scenario_ref, year/period, phase_id, geography_id, beneficiary_id, layer_id, unit, basis, value, status, interval_kind, method_id, assumption_ids, source_ids, reason_codes. |

- Bentuk bundle perbandingan dengan nilai baseline, skenario dan delta, seri annual, spatial, program, sensitivitas, kebijakan, cakupan bukti dan rekonsiliasi. Representasi IDR presisi desimal string, persen sesuai katalog (jelaskan fraksi vs persen), nol sebagai nilai terhitung, null bila missing_input, not_applicable atau failed. Ilustrasi/synthetic membawa asal ke hasil turunan. Status partial melindungi metrik lain yang valid. Nilai FTE stok di akhir jendela dan FTE-tahun aliran diakumulasikan sesuai definisi.
- Bedakan tanggal dasar model FS 1 Desember 2026 dan tanggal persetujuan F1 3 Desember dari kondisi wilayah per 30 November. Pakai artefak model dari arsip Atlas dan FS versi yang disepakati mengacu workbook, buku asumsi, teknis-pasar.json, ekonomi-kelembagaan.json, sensitivitas.json serta hasil kanonis terkait. Simpan hash, tanggal, daftar transformasi, perbedaan dan status gerbang. Angka yang bertentangan perlu rekonsiliasi atau ditampilkan sebagai varian eksplisit, bukan diganti secara diam-diam.
- Kompatibilitas rute /api/v1 dan /api/v2/county, kontrak County dan run historis dipertahankan. Koordinator menetapkan pengayaan opsional atau namespace berversi bila ada perubahan inkompatibel. Minimal sediakan pembacaan snapshot status quo dan daftar lapisan/fitur berfilter extent/ID, simpan usulan/patch berversi, perbandingan/run, context, replay serta ekspor. Batasi ukuran geometri, jumlah fitur dan zoom. Pemeriksaan run terbaru dengan request id stabil. Gunakan pagination dan artefak angka jarak jauh dengan hash atau lansiran yang jelas. Browser membaca hasil tersimpan; jangan hitung ulang angka keputusan di komponen UI.
- Canonical hash mengabaikan jam operasional dan menyertakan snapshot, versi kontrak/model/aplikasi, input dan seed. Race, retry, cancellation dan hasil parsial tidak boleh mengganti snapshot. Ekspor generik mengambil paket kanonis yang sama. Simpan data mentah dan data berizin terbatas di luar Git.

## 4. Model per modul

1. **Tapak dan waktu.** Overlay poligon proyek, zona, bangunan, fasilitas, jaringan dan sumber risiko pada versi yang dipatok. Kaitkan versi dengan fase, tanggal operasi, geometri/properti aset dan intervensi. Ruang hasil visual boleh memakai geometri yang disederhanakan. Ukuran, volume dan overlay teknis memakai sumber yang telah dikonfirmasi. Tambahkan data penggunaan ruang dan persil hanya jika hak akses, ketersediaan dan kualitas cukup.
2. **Baseline dinamis dan kegiatan.** Bedakan observasi historis dari proyeksi tanpa program. Gunakan aktivitas minimum eksisting, pemeliharaan, jalur darat, rute Tanjung Emas/Batang bila didukung bukti, perkembangan pesaing, peralihan kargo dan belanja alternatif publik. Terapkan tahun mulai, ramp-up, batas kapasitas dan trigger Tahap 3. Validasi cabang −12 dan −14. Register bersifat append-only per ID alokasi. Pendalaman sisa hanya bagian tambahan, dan kargo lama yang berpindah lokasi tetap satu potongan ekonomi.
3. **Finansial dan CBA.** Gunakan arus proyek sebelum pembiayaan dengan biaya modal yang cocok, arus ekuitas setelah pembiayaan, arus pemerintah sendiri dan CBA net resource cost. Monetisasi hanya bila bahan memadai. Pajak, subsidi dan transfer ditangani sesuai perspektif. Gunakan kontribusi tahap yang menjumlah ke NPV Program, NPV/IRR inkremental terhadap paket sebelumnya, gap puncak, tahun defisit, DSCR berbasis CFADS, nilai sisa aset dan horizon kanonis. Periksa multi-IRR, tahun dana cair, real/nominal, dan pos pembiayaan yang tidak terverifikasi.
4. **Sosial, ekonomi wilayah dan trickle-down.** Pakai vektor pengadaan bersih dan pihak penerima. I-O Tipe I untuk langsung/tidak langsung, dan induced hanya jika closure rumah tangga teruji. Rekonsiliasikan sektor BPS, basis harga IRIO, containment dan porsi nilai tambah. Lacak pemindahan kegiatan, alternatif dana publik, fiskal, FTE sementara/operasi, pemasok dan kelompok warga. Gunakan jaringan pekerjaan/pemasok jika terbukti. Fallback jangkauan adalah proksi terlabel. Jaga residu tidak teralokasi. Jangan menambahkan omzet pemasok, nilai tambah, fiskal dan manfaat CBA sebagai satu total.
5. **Mobilitas, lingkungan, dan layanan.** Analisis layanan/rute memakai jaringan yang sah, mode, kapasitas, jam, asal/tujuan dan waktu lalu lintas dengan asumsi eksplisit. Paparan banjir/laut harus membuktikan versi peta bahaya dan resolusi, terpisah dari risiko atau dampak tambahan akibat proyek. Model emisi = kegiatan × faktor berversi. Hitung luas perubahan lahan dengan overlay, pelajari limpasan/drainase, volume/imputasi pemeliharaan, paparan pesisir, material keruk atau habitat khusus saat bukti mencukupi. Laporkan indikator fisik dan beban residual. Gunakan pos biaya mitigasi yang sama sekali di ledger.
6. **Forecast dan risiko.** ML dapat diuji untuk permintaan, arus kargo, atau penggerak yang punya data. Tetapkan benchmark, periode rolling-origin, tanggal ketersediaan fitur, kriteria skill, bias, coverage dan validasi geografi sebelum training/holdout. Dokumentasikan model card, leakage, drift dan fallback. Jangan melatih prediksi per desa dari hasil sintetis lalu menamainya terkalibrasi. Uji shocks bersama pada baseline dan alternatif, bedakan rentang skenario dari kuantil Monte Carlo, dan catat seed, korelasi, konvergensi bila data mendukung. Laporkan 5/10/20/30 tahun dan horizon terakhir multi-fase sekaligus status tanggal operasi tiap fase.
7. **Keputusan.** Pindahkan data model ke panel keputusan dengan aturan eksplisit dan provenance per kalimat/kartu yang menampilkan angka. Sajikan implikasi, lokasi beban, pihak bertanggung jawab, ambang, gap bukti dan KPI pemantauan. Risiko yang belum diketahui dinyatakan dengan status. Peta hasil dan kelengkapan angka hanya menggambarkan bukti yang dimiliki.

## 5. Jangkar pengujian lintas modul

| Fixture | Hasil acuan independen |
|---|---|
| Arus −100, +60, +60 pada t=0/1/2, diskonto 10%, dana t=0 sebesar 70 | NPV 4,132231, IRR 13,066239%, kekurangan pada t=0 sebesar 30. |
| Matriks teknis [[0.2, 0.1], [0, 0.5]], permintaan [70, 50], koefisien NTB [0.4, 0.3] | Output [100, 100], langsung 120, tidak langsung 80 dan NTB 70 pada satuan harga konsisten. |
| Inventaris proyek 10 × 2 dan 5 × 4 tCO₂e, baseline 30 | Proyek 40 dan delta 10 tCO₂e. Indikator paparan bernilai null bila kondisi penerima belum diketahui. |
| Dua kode desa di satu kecamatan dan satu aset lintas batas | Agregat hanya satu kali menurut pembagian yang dibuktikan. Porsi belum teralokasi eksplisit. |
| Satu data rilis 29 November dan satu rilis 2 Desember untuk observasi November | Hanya versi tersedia sebelum cutoff muncul pada kondisi historis. Periode kedua tetap November pada panel data tambahan. |
| Cabang −12 kemudian −14 dibanding cabang −14 sejak Tahap 2 | Pendalaman tambahan pada cabang yang memerlukan, tanpa memindah biaya maupun potongan kargo dua kali. |
| Bangunan baru aktif mulai fase 2 dan run historis yang identik | Bangunan absent sebelum fase 2. Skenario identik delta nol untuk ukuran terhitung, null beralasan untuk ukuran tanpa bukti. Riwayat bisa dibuka ulang. |

Fixture di atas sintetis. Sertakan pembuktian tambahan dari hasil Atlas/FS yang berwenang dengan toleransi numerik yang dipatok, keluaran silang per tahap, perbandingan baseline/proyek, unit, hash, cuplikan peta, dan status izin.
