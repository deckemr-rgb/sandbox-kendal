# Koordinasi Sandbox Kabupaten Kendal

Status terpisah dari kajian FS. Acuan dibaca 3 Desember 2026 WIB. FS HEAD `1d4a441917dc3aadba157e509267678d9a5f8491`. PLAN mencatat F0 selesai dan persetujuan F1 atas lingkup serta skenario kerja 3 Desember. Angka, kajian lanjutan, dan persetujuan investasi di luar cakupan Sandbox. Kontrak keluaran FS dibaca dari PROMPT §3, PLAN dan pemeriksa lingkup secara statis. Sandbox menyediakan ekspor JSON/CSV/HTML sesuai design.md.

Atlas HTTP `/` dan `/atlas/financial-feasibility` di 3020 berakhir pada `/atlas/ikhtisar`, HTTP 200 pada pemeriksaan awal. Runtime tidak memiliki metadata Git yang dapat dibaca di akar. Referensi visual dari token warna, hierarki ikhtisar dan pola panel bukti. Semua aset aplikasi berdiri sendiri. Port Sandbox 3040/3041 kosong pada pemeriksaan awal.

Target lokal Codex `codex`, `gpt-6.2-sol`, `reasoningEffort=high`. Registry Gateway awal memuat proyek FS dan MDMC-MDIS. Checkout Sandbox disediakan di E:. Git lokal memakai identitas teknis Sandbox untuk commit yang tidak dipublikasikan.

Rencana eksekusi yang telah disetujui ada di task.md. Gate SB-00 membekukan kontrak + fixture + lock. SB-11/12/13/14 memiliki namespace engine terpisah. SB-21/22/23 memakai dasar gelombang kedua. SB-90 mengulas satu SHA secara baca-saja. SB-99 merekonsiliasi kembali input dan hasil sintetis dari checkout integrasi.

## SB-00 dan dispatch gelombang 1

BASE_W1 `f60d8773d933a99eae20510c74b74e672727ea74`. Empat tes kontrak lulus. TypeScript dan build shell Next.js lulus. Python 3.12.13, Node 22.23.0, npm 12.0.2. Chromium Playwright 159.0.8154.6 terpasang di cache E:.

Request Gateway `kendal-sb-w1-f60d877`, mode local. Gateway melaporkan proyek aktif FS dan tidak memiliki field cwd untuk local. Setiap prompt menetapkan workdir absolut E: dan mewajibkan verifikasi worktree, branch dan SHA sebelum tindakan tulis. Keempat path sudah diperiksa dari integrasi sebelum dispatch.

| Task | Path relatif dari Sandbox | Thread |
|---|---|---|
| SB-11 | `.worktrees/sb-11` | [SB-11](thread://agent-8bf102de106f81b219b9d985b829b0c9) |
| SB-12 | `.worktrees/sb-12` | [SB-12](thread://agent-2e2dc892fd8ad97e09e15d31e0c7c10f) |
| SB-13 | `.worktrees/sb-13` | [SB-13](thread://agent-084d3527df5a734a97ec21a7589210f8) |
| SB-14 | `.worktrees/sb-14` | [SB-14](thread://agent-25d217506bf2441791a6f39cbcabf66a) |


### Hasil gelombang 1

| Task | SHA anak | Tes fokus |
|---|---|---:|
| SB-11 | `37bd03b0456898bdfd2e30b3629cfcd011097608` | 44 |
| SB-12 | `d316fe03e8072098a51caf69de7b691b75b233d4` | 36 |
| SB-13 | `f92f5c25e8db1e797d46cd3c5dd9c589cee3c747` | 21 |
| SB-14 | `a1109ac7fb607a3a0af61143d93cd6ba72144d23` | 26 |

Integrasi berurutan SB-11, SB-12, SB-13, SB-14. Diff dan ruang lingkup setiap branch diperiksa. Penambahan distribusi sintetis pada fixture membuka jalur sampling, sehingga tes tanpa distribusi sekarang menghapus distribusi secara eksplisit untuk tetap menguji kegagalan yang dimaksud. BASE_W2 `1e018aacfec375b32f91789cd475186970ec58bb`, **133 tes lulus** termasuk kontrak, domain dan ringkasan horizon. Log `.evidence/base-w2-tests.log`.

## Dispatch gelombang 2

Request `kendal-sb-w2-1e018aa`. Ketiga worktree baru diverifikasi pada BASE_W2 yang sama.

| Task | Path relatif dari Sandbox | Thread |
|---|---|---|
| SB-21 | `.worktrees/sb-21` | [SB-21](thread://agent-354d3be7a52fbbdaa5b221a1700c1e6a) |
| SB-22 | `.worktrees/sb-22` | [SB-22](thread://agent-6f927058f868bb1d234ed70fa688a547) |
| SB-23 | `.worktrees/sb-23` | [SB-23](thread://agent-6ed37ee8ea77db2417f351b85643c80d) |


### Hasil gelombang 2

| Task | SHA anak | Tes fokus |
|---|---|---:|
| SB-21 | `4a0b9d7603c73b2cb281a988842e8393718ab02c` | 22 Python |
| SB-22 | `47229be373b38e2a89aceb4c69ab9aacdaf3729d` | 12 Python |
| SB-23 | `0f4269cd06c3e3041646e3ca04702a64b41bbdc9` | 8 Chromium |

Integrasi berurutan SB-21, SB-22 dan SB-23. Pemeriksaan menambahkan cakupan dua seri permintaan, kode rute yang berbeda, arsip ledger tanpa duplikasi, pemodelan aktivitas konfigurasi pendahulu, kartu prakiraan, dan pemeriksaan pemicu PH3 terpisah dari jadwal rencana. Pemeriksaan tahap awal integrasi terdapat di `.evidence/combined-domain-probe.json` dan `.evidence/pre-review-api/`. Optimasi sampling pra-API mempertahankan kuantil dan hasil penarikan fixture yang sama. Catatan perbandingan waktu berada di `.evidence/risk-performance.json`.


## Gate SB-90 dan SB-99

SB-90 memakai worktree detached E: yang diverifikasi pada kandidat `8971e4b9da7c554c1db87cadfce110be9baf9d6c`. Mode Gateway local dengan instruksi PowerShell dan baca-saja. [Ulasan independen](thread://agent-38a97ebee51bc963dc12545a1135f8a4). Tindakan atas temuan dicatat pada [catatan SB-90](sb90-review.md).

SB-99 memverifikasi kode `a3bc990cd4abb2b68cfbf4b73106421a126b90d2` dari preview nyata. Ringkasan hasil, status R01–R12 dan letak bukti tersedia di [acceptance SB-99](sb99-acceptance.md). Commit bukti setelah commit kode menambahkan dokumentasi acceptance. Preview mematok SHA kode yang diuji.
