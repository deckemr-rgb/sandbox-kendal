# Lembar pertimbangan (KS-26, K14, K17)

Modul: `engine/src/kendal/decision/` (`rules.py`, `inputs.py`, `sheet.py`). Murni: tanpa LLM, jaringan atau berkas.
Versi aturan: `lembar-aturan-v1`. Sumber aturan: design.md bagian 5 langkah 11; fixture F-SHEET.

## Aturan status (urutan tetap, baris pertama yang cocok menang)

| Baris | Kondisi | Status |
|---|---|---|
| 0 | Hanya bila tak ada bukti penentu berkelas non-observasi. Dampak kelompok rentan `exceeds_verified` dengan rute rentan terverifikasi, atau `benefit_beyond_tolerance=false` dengan kapasitas terverifikasi | `tunda` |
| 1 | Ada bukti penentu (kapasitas, status lahan, hunian bila relokasi, biaya operasi, pagu, rute rentan) yang belum terverifikasi/tidak ada atau berkelas selain observasi; pagu kosong juga memblokir | `verifikasi_lapangan` |
| 2 | Bukti lengkap, `financial_feasibility=missing_input` (juga batas atas bila inventaris belum tervalidasi silang) | `lanjut_studi_kelayakan` |
| 3 | Biaya > pagu, atau opsi operasional dengan rasio manfaat >= theta pada biaya lebih rendah | `ubah_usulan` |
| 4 | Manfaat di luar toleransi, dampak kelompok dalam batas, biaya <= pagu, tak ada parameter kosong | `pertimbangkan_penganggaran` |
| 5 | Selain itu | `verifikasi_lapangan` (`aturan_tidak_mencakup`) |

## Keputusan rancangan (asumsi untuk ditinjau)

- Parameter kosong tidak mengaktifkan aturan terkait: `theta` kosong dengan opsi operasional ada, atau toleransi (`benefit_beyond_tolerance`) kosong, jatuh ke baris 5 dengan `reason_code=parameter_tidak_ada` dan `missing_parameters`. `theta` di `defaults.json` berstatus `missing_input` sehingga perbandingan opsi operasional tidak aktif sampai pemilik menetapkannya. Modul tidak mengisi nilai apa pun.
- Kelas bukti yang diakui hanya `observation`, `observasi`, `official`, `resmi`, `survey`. Kelas lain (sintetis, diestimasi, imputasi, tak dikenal) menjadikan hasil `illustrative`, menjadi penghambat baris 1, dan tidak pernah menghasilkan `tunda`. Lembar `illustrative` tidak dapat dinaikkan penelaah di atas `verifikasi_lapangan`.
- Baris 0 sisi manfaat memakai kapasitas sebagai bukti pendorong (manfaat bersandar pada kapasitas).
- `safe_next_steps` hanya untuk penghambat `opex` dan `housing` (langkah yang tetap aman); penghambat lain tanpa langkah aman. Isi `status_basis` menyebut apa yang terhambat (keputusan pendanaan, keputusan relokasi).
- `status_basis` berbentuk objek {rule, metric_id, detail} sesuai skema v4; `metric_id` diisi None sampai pemetaan metrik ditetapkan.
- `authority` bila tak diberikan: "belum ditetapkan pemilik keputusan" (tidak dikarang).

## Penyusun lembar dan riwayat

`compose_sheet(run, inputs, requested_decision, follow_ups, *, sheet_id, revision, authority, objections, realization_plan, parameters)` -> DecisionSheet sah skema. Pihak terdampak hanya dari agregat `AffectedAggregate`. Riwayat revisi append-only dalam data: `append_revision`, `reopen`, `make_review`, `apply_review` (persetujuan satu revisi tidak diwariskan), `record_decision` (SheetDecision), `trace_figure` (angka sampai sumber data dan asumsi lewat `parent_flow_id`/`evidence_ids`). Penyimpanan oleh KS-31.

## K17

Hanya bentuk: `realization_record` dan `compare_realization` (selisih Decimal). Masa berlaku data dan penurunan model milik KS-24 yang ditunda.
