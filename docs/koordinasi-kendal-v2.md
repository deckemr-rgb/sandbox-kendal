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
| K-6 | Peran sesi (`X-Sandbox-Role`) hanya label MVP, bukan kontrol akses. | design.md bagian 9 |

Port terlarang: 3020, 3040, 3041. Alokasi: koordinator 3150, KS-32 3151, KS-33 3152.

## 3. Gelombang dan agen

| Gelombang | Task | Worktree | Branch | Agen | Status | SHA hasil |
|---|---|---|---|---|---|---|
| KS-00 | Recon (a) engine | — | — | Explore | belum | — |
| KS-00 | Recon (b) service | — | — | Explore | belum | — |
| KS-00 | Recon (c) web/tests | — | — | Explore | belum | — |
| KS-00 | KS-10 kerangka kolektor | `.worktrees\ks-10` | `ks/ks-10` | penulis | belum | — |

BASE_W1: (belum). BASE_W2: (belum). BASE_W3: (belum).

## 4. Gerbang

| Gerbang | Status | Catatan |
|---|---|---|
| G0 | belum | tes kontrak + tes lama hijau |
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

(diisi setelah recon)

## 7. Blocker dan kesenjangan

(kosong)
