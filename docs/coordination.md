# Koordinasi Sandbox Kabupaten Kendal

Status terpisah dari kajian FS. Acuan dibaca 3 Desember 2026 WIB. FS HEAD `1d4a441917dc3aadba157e509267678d9a5f8491`. PLAN mencatat F0 selesai dan persetujuan F1 atas lingkup serta skenario kerja 3 Desember. Angka, kajian lanjutan, dan persetujuan investasi di luar cakupan Sandbox. Kontrak keluaran FS dibaca dari PROMPT §3, PLAN dan pemeriksa lingkup secara statis. Sandbox menyediakan ekspor JSON/CSV/HTML sesuai design.md.

Atlas HTTP `/` dan `/atlas/financial-feasibility` di 3020 berakhir pada `/atlas/ikhtisar`, HTTP 200 pada pemeriksaan awal. Runtime tidak memiliki metadata Git yang dapat dibaca di akar. Referensi visual dari token warna, hierarki ikhtisar dan pola panel bukti. Semua aset aplikasi berdiri sendiri. Port Sandbox 3040/3041 kosong pada pemeriksaan awal.

Target lokal Codex `codex`, `gpt-6.2-sol`, `reasoningEffort=high`. Registry Gateway awal memuat proyek FS dan MDMC-MDIS. Checkout Sandbox disediakan di E:. Git lokal memakai identitas teknis Sandbox untuk commit yang tidak dipublikasikan.

Rencana eksekusi yang telah disetujui ada di task.md. Gate SB-00 membekukan kontrak + fixture + lock. SB-11/12/13/14 memiliki namespace engine terpisah. SB-21/22/23 memakai dasar gelombang kedua. SB-90 mengulas satu SHA secara baca-saja. SB-99 merekonsiliasi kembali input dan hasil sintetis dari checkout integrasi.
