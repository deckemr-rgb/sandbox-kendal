# Metode diagnosis (KS-22)

Kode: `engine/src/kendal/diagnosis/` (`priority.py`, `causes.py`, `sites.py`, `core.py`). Tanpa LLM. Tes: `engine/tests_handcalc_v4/test_kendal_v4_hand_decision.py::test_f_prio_matches_hand_calculation` dan `engine/tests/diagnosis/`. Aritmetika `Fraction`.

## Kesenjangan (`compute_gap`)
`wajib = kebutuhan x target/100`; `gap_pp = max(wajib - akses_efektif, 0) / wajib x 100` (poin persen, proporsi kebutuhan yang belum terlayani terhadap target sektornya, sehingga dua sektor berbeda target dapat dibandingkan). Target hanya dari `TheoryRule` (variabel bawaan `target_cakupan`, tingkat `layanan`, satuan persen) lewat `kendal.theory.resolve_indicator`. Mode keputusan membaca aturan `disetujui`; mode demo membaca `usulan` dan `disetujui` dan hasilnya `illustrative`. Tanpa aturan, aturan bertentangan, versi aturan tidak cocok atau satuan bukan persen: `gap_pp = null`, `missing_input`, dan indikator masuk `held_indicators`. Data `sintetis`/`diestimasi` selalu `illustrative`; `computed` hanya untuk mode keputusan dengan data `terverifikasi`.

## Penyebab (`classify_cause`)
Berurutan; langkah berikutnya dinilai hanya bila langkah sebelumnya terukur negatif. 1 `jauh`: tak ada fasilitas berkapasitas dengan `time_min <= t_max_min`. 2 `terhalang`: fasilitas terdekat memiliki `time_min / straight_line_min > tau_ratio`. 3 `jadwal`: semua fasilitas terjangkau tidak beririsan jam. 4 `penuh`: semua fasilitas terjangkau dan buka punya utilisasi > 1 atau `R_j` < standar (`standar_R_j` dari aturan). Data tidak ada pada langkah mana pun menghasilkan `penyebab_belum_dapat_ditentukan` dengan `missing_fields` (bukan tebakan). `time_min = null` berarti tidak terhubung; kunci tidak ada berarti belum diukur. Kesenjangan tanpa satu pun penyebab terbukti juga `penyebab_belum_dapat_ditentukan` dengan `missing_fields` kosong dan `comparator` menjelaskan.

## Opsi dan saringan tapak (`build_options`, `screen_site`)
`tanpa_proyek` selalu hadir. Menurut penyebab: jauh = aset_tersedia, bangunan_baru; terhalang = jaringan; jadwal = operasional; penuh = aset_tersedia, revitalisasi, bangunan_baru; tak tentu = hanya yang diberikan eksplisit. Biaya dan manfaat dari `option_inputs`, selain itu `null`. Tujuh kriteria tapak berstatus `lolos`/`gagal`/`perlu_verifikasi` (data kosong = perlu verifikasi, termasuk penguasaan; tidak pernah layak). Alasan disimpan di `SiteScreen.evidence`, `SiteCandidate.exclusion_reason` dan `Alternative.excluded_reasons` (`gagal:<kriteria>`, `perlu_verifikasi:<kriteria>`).

## Prioritas (`prioritize`)
`skor = gap_pp x bobot`, urut turun; seri: konsekuensi terbesar, populasi sasaran terbesar, kunci. `consequence_if_delayed = laju_pp_per_tahun x H` (H bawaan `diagnosis_horizon_years` = 3, usulan). Tanpa laju: `missing_input` (`deret_waktu_tidak_ada`). Laju berlabel `asumsi` = `illustrative`. Bobot dari kebijakan berversi `{default_weight, group_weights}`; tanpa versi/bobot, `priority_list` kosong dan `held_indicators` memuat `kebijakan_prioritas`. Bobot kelompok rentan bawaan berstatus `missing_input` dan tidak diisi.

## API
`diagnose(request, data, *, catalog=None, policies=None, diagnosis_id=None, as_of=None) -> Diagnosis` (tervalidasi skema). `diagnosis_id` bawaan: hash deterministik permintaan tanpa `idempotency_key`.
