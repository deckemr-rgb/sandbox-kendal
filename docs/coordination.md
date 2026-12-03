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
