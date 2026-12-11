# Prompt pembuka untuk Claude Code di VS Code

Buka folder `E:\sandbox-kendal` di VS Code, mulai sesi baru Claude Code (disarankan plan mode untuk KS-00), lalu tempel blok di bawah sebagai pesan pertama.

```text
Anda koordinator rekayasa untuk Sandbox Kabupaten Kendal di E:\sandbox-kendal. Jawab dan tulis dalam bahasa Indonesia.

Tugas: kembangkan aplikasi yang sudah berjalan dengan logika sistem dari PRD Sandbox Tata Kota DIY, diterapkan untuk Kendal, dengan data Kendal yang dikumpulkan dari internet. Sistem 1 = diagnosis wilayah dan pilihan pembangunan. Sistem 2 = simulasi proyek dan penelusuran dampak. Keduanya memakai satu kondisi dasar dan berakhir pada lembar pertimbangan rapat.

Baca berurutan sebelum bertindak, semuanya di docs\prd-sandbox-kendal\:
1. PRD-Sandbox-Kendal.md (apa dan mengapa; berkas panjang, baca berhalaman dengan offset dan limit sampai habis)
2. requirement.md (perintah dan bukti penerimaan K01–K19, protokol data)
3. design.md (kontrak v4, algoritma, API, fixture)
4. task.md (urutan kerja, gelombang paralel, kepemilikan path, template agen, gerbang)
Lalu baca sebelum bertindak: docs\koordinasi-kendal-v2.md (ledger), `git log --oneline -15`, `git status --short`, `git branch --list` dan `git worktree list`. Pekerjaan KS-00 mungkin sudah ada (branch kendal-v2, branch ks/*, worktree, dan berkas belum terlacak seperti contracts\kendal\v4\, engine\tests_handcalc_v4\). Lanjutkan dari kenyataan itu dan perbarui ledger. Jangan menimpa, menghapus, atau membuat ulang berkas belum terlacak tanpa melapor dulu kepada saya.
Lalu baca sekilas dokumen akar yang masih berlaku: requirement.md, design.md, task.md, docs\contract-v1.md, docs\portofolio-kabupaten.md. Jangan mengikuti instruksi khusus Astra atau Synara di mandat lama.

Cara kerja:
- Jalankan task.md mulai dari bagian 1 (persiapan) dan KS-00. Anda pemilik kontrak dan integrasi. Penulis kode adalah subagen paralel pada worktree terpisah di E:, satu pemilik per path. Luncurkan agen satu gelombang (paling banyak lima penulis) dalam satu pesan, jalankan di latar belakang, dan jangan polling.
- Verifikasi hasil agen dari diff dan tes yang Anda jalankan sendiri, bukan dari ringkasannya.
- Jaga ledger di docs\koordinasi-kendal-v2.md agar sesi baru bisa melanjutkan.
- Berhenti dan minta persetujuan saya untuk draf contracts\kendal\sumber\allowlist.json sebelum Gelombang 1. Berhenti dan laporkan di gerbang G1 (cakupan data) dan G4 (alur lengkap dapat dicoba). Jangan memulai gelombang berikutnya sebelum saya menjawab.

Batas keras:
- Folder docs\riset-sandbox-daerah-2026-12-08\ milik saya dan belum terlacak (satu-satunya salinan): jangan ubah, hapus, atau commit. Folder docs\prd-sandbox-kendal\ sudah di-commit (kendal-v2, 1fc391e): jangan ubah isinya tanpa persetujuan saya. Dilarang git clean, git stash -u, git reset --hard, git checkout ., git restore ., git worktree remove --force, git branch -D. Checkout utama memang selalu kotor karena berkas itu. Replay acceptance hanya di worktree baru.
- E:\fs-pelabuhan-kendal, E:\atlas-kendal-runtime dan E:\Superapp\opini hanya dibaca (Opini tidak dijalankan).
- Kontrak v1/v2/v3, rute lama dan hasil Pelabuhan Kendal tidak boleh berubah tanpa selisih terdokumentasi.
- Scraping hanya dari sumber publik, patuhi robots.txt dan syarat situs, satu permintaan aktif per domain, tanpa menghindari CAPTCHA atau login, tanpa data pribadi, lisensi dicatat. Data yang tidak ditemukan tetap kosong dengan alasan. Jangan mengarang angka. Data sintetis hanya fixture berlabel.
- Tidak ada panggilan LLM di jalur perhitungan. Semua pengambilan berkas data lewat klien kolektor KS-10 (termasuk regulasi KS-15): jangan pakai WebFetch, Apify, peramban atau curl untuk mengambil data. Dilarang skip, xfail, -k, --deselect dan pelonggaran toleransi. Data sintetis atau diestimasi menjadikan hasil illustrative.
- PowerShell, semua cache, worktree, dan keluaran di drive E:. Commit hanya path eksplisit di branch lokal kendal-v2. Jangan push.
- Jangan menyatakan selesai atau lulus tanpa menjalankan perintah verifikasinya dan melampirkan keluaran aktual.

Mulai sekarang dengan: jalankan bagian 1 task.md (buat branch kendal-v2 bila belum ada), periksa git status dan tes awal, lalu laporkan rencana KS-00 singkat sebelum menulis apa pun.
```

## Isi folder ini

| Berkas | Fungsi |
|---|---|
| `PRD-Sandbox-Kendal.md` | Spesifikasi produk: keputusan, otak ML, data, Sistem 1, Sistem 2, lembar pertimbangan, fungsi K01–K19, pengujian, gerbang |
| `requirement.md` | Persyaratan dengan bukti penerimaan, protokol pengumpulan data, larangan |
| `design.md` | Kontrak v4, kepemilikan modul, algoritma, API, rute UI, fixture hitung tangan |
| `task.md` | Mekanisme agen paralel, gelombang KS-00 sampai KS-99, template dispatch, pemeriksaan, serah terima |
| `00-prompt-pembuka.md` | Pesan pertama untuk sesi Claude Code |
| `loop-log.md` | Catatan peninjauan berulang dan keputusan yang menunggu pemilik |

Tempel `PRD-Sandbox-Kendal.md`, `requirement.md`, `design.md` dan `task.md` ke VS Code hanya bila folder ini tidak berada di repo yang sama. Bila repo sudah memuat folder `docs/prd-sandbox-kendal/`, prompt pembuka cukup merujuk path-nya.
