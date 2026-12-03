# Prompt 2 — Perintah pengerjaan paralel di Synara ADE

**Prioritas implementasi Pemda · 3 Desember 2026.** Uji dari rute utama dengan satu usulan nonpelabuhan. Bekukan kontrak proyek lintas sektor dan hierarki wilayah. Bagi pekerjaan paralel menjadi perhitungan dan rekonsiliasi dampak, data geografi dan medan 3D, serta UX usulan dan telaah kebijakan. Integrasikan ketiganya sebelum menyatakan hasil selesai. Rute pelabuhan tetap studi kasus tersendiri. Perintah peran teknis pelabuhan di bawah berlaku pada studi kasus tersebut.

**Tujuan** — Wujudkan Sandbox Kota Kendal lokal sesuai requirement.md dan design.md. Anda adalah koordinator integrasi dan pemilik kontrak lintas agen. Gunakan Superpowers untuk menyusun pembagian independen, pengujian terarah dan verifikasi sebelum menyatakan selesai. Gunakan task Synara dan worktree untuk penulis kode. Setiap task anak menerima instruksi per peran dari dokumen ini.

## 1. Persiapan operator

Buka proyek Git Sandbox di Synara serta hubungkan provider yang berwenang. Lokasi yang diusulkan E:/sandbox-kendal. Jika belum ada, siapkan repo baru dengan blok PowerShell berikut atau gunakan repo sandbox yang sudah disiapkan pemilik. Blok membuat repo kosong dan meletakkan tiga prompt bila belum ada. Koordinator SB-00 membuat commit dasar setelah fondasi siap. Simpan proyek dan direktori worktree di drive E:. Arahkan cache npm, pip/uv, Playwright dan direktori sementara proses ke folder yang telah dibuat di E: sebelum instalasi atau tes. Jangan memilih repo FS atau Atlas sebagai target tulis.

~~~powershell
$specRoot = 'E:/fs-pelabuhan-kendal/prompt-sandbox-kendal'
$sandboxRoot = 'E:/sandbox-kendal'
$promptNames = @('requirement.md', 'task.md', 'design.md')

foreach ($promptName in $promptNames) {
    if (-not (Test-Path -LiteralPath (Join-Path $specRoot $promptName) -PathType Leaf)) {
        throw "Prompt sumber tidak ditemukan: $promptName"
    }
}
if (-not (Test-Path -LiteralPath $sandboxRoot)) {
    New-Item -ItemType Directory -Path $sandboxRoot | Out-Null
}
if (-not (Test-Path -LiteralPath (Join-Path $sandboxRoot '.git'))) {
    if (Get-ChildItem -LiteralPath $sandboxRoot -Force | Select-Object -First 1) {
        throw "Folder target sudah berisi berkas dan belum memiliki checkout Git."
    }
    git -C $sandboxRoot init -b main
    if ($LASTEXITCODE -ne 0) { throw "Gagal membuat repo Sandbox." }
}
foreach ($promptName in $promptNames) {
    $destination = Join-Path $sandboxRoot $promptName
    if (-not (Test-Path -LiteralPath $destination)) {
        Copy-Item -LiteralPath (Join-Path $specRoot $promptName) -Destination $destination
    }
}
git -C $sandboxRoot status --short --branch
~~~

Setelah membuka repo Sandbox di Synara, buat satu task koordinator di checkout Sandbox dan tempel instruksi berikut. Bila repo mempunyai sedikit riwayat atau belum ada commit, koordinator membuat baseline pada SB-00 sebelum meminta worktree Synara. Pastikan provider memakai identitas Git yang sah di konfigurasi lokal.

~~~text
Jalankan task.md sebagai koordinator Sandbox Kota Kendal. Baca requirement.md dan design.md. Baca AGENTS.md, PROMPT.md revisi 2 Desember 2026 dan PLAN.md di E:/fs-pelabuhan-kendal serta periksa Atlas http://127.0.0.1:3020/ secara baca-saja. Lakukan SB-00 dan bekukan kontrak pada commit dasar. Setelah itu buat task implementasi sebagai task Synara terpisah melalui Agent Gateway jika tersedia, batasi kepemilikan file, jalankan sesuai gelombang dan pin worktree ke commit dasar yang sesuai. Tunggu hasil, periksa diff, integrasikan dan jalankan SB-90 lalu SB-99. Jika Agent Gateway tidak tampil, kembalikan daftar task manual siap tempel sesuai §3 dan lanjutkan langkah koordinator yang masih bisa dijalankan. Gunakan PowerShell dan drive E:. Serahkan aplikasi lokal yang bisa dijalankan beserta cara reproduksi, bukti pemeriksaan, dan status data. Perlakukan pekerjaan ini sebagai Sandbox, dengan aturan persetujuan studi resmi tetap berlaku bila pemilik secara eksplisit menjalankan fase kajian.
~~~

## 2. Tahapan dan aturan dispatch

1. **SB-00, satu koordinator.** Catat checkout, izin baca dan status Atlas melalui HTTP. Verifikasi drive E:, lokasi worktree/cache, ketersediaan PowerShell, Git, Python, Node, provider dan port. Baca instruksi proyek. Buat struktur repo, .gitignore, lockfile dan konfigurasi pengujian bersama kontrak v1, katalog ID, fixture kanonis sintetis, contoh API, semantik run dan asumsi validasi ML. Tetapkan satu antarmuka modul Python, misalnya run(context) → daftar MetricPoint dan diagnostik. Bekukan ledger aktivitas serta stub minimal yang mengembalikan status yang sah. Sediakan tes kontrak dan perintah di bawah. Commit hanya file eksplisit, buat branch integrasi lokal berawalan codex/ apabila diperlukan, dan simpan SHA BASE_W1. **Exit** — kontrak tervalidasi, fixture sah, test command berjalan, lokasi worktree E: dapat diverifikasi. Perubahan kontrak selanjutnya dimiliki koordinator.
2. **Gelombang 1** — kirim SB-11, SB-12, SB-13, SB-14 secara paralel. Seluruh worktree dipatok ke BASE_W1. Semua agen mengembangkan lewat fixture yang sama dan berkas masing-masing. Setelah hasil dan tes diterima, integrasikan dengan urutan SB-11, SB-12, SB-13, SB-14 atau sesuai dependensi aktual yang tercatat. Verifikasi kontrak tetap kompatibel dan simpan BASE_W2.
3. **Gelombang 2** — kirim SB-21, SB-22, SB-23 secara paralel dari BASE_W2. SB-23 membangun dari mock kontrak, sehingga independen dari jadwal pembuatan API. SB-22 menguji fungsi regional yang sudah tersedia pada BASE_W2 dan diizinkan menggunakan stub forecast yang sudah dibekukan. Integrasikan SB-21 dan SB-22, lalu SB-23. Tinjau registry dan wiring.
4. **SB-90** — penelaah independen baca-saja pada SHA hasil integrasi. Kirim hash, lokasi bukti, dan instruksi review. Koordinator menangani temuan atau mengirim revisi terbatas ke pemilik modul. Jalankan ulang verifikasi setelah koreksi.
5. **SB-99** — koordinator menjalankan vertikal end-to-end, membuka preview localhost, menguji semua acceptance penting, mencatat temuan dan membuat handoff. Bukti teknis Sandbox tidak mengubah status FS.

## 3. Cara memanggil Agent Gateway atau menjalankan manual

- Panggil synara_context dan synara_capabilities dari task koordinator bila tool muncul. Pakai synara_list_projects dan synara_list_threads bila perlu. Cocokkan repo Sandbox, instance provider yang tersedia, runtime mode yang diizinkan dan opsi worktree dalam skema yang ditampilkan.
- Gunakan synara_create_threads untuk batch Gelombang 1 dan Gelombang 2. Untuk SB-90 gunakan synara_create_thread jika direview sebagai task tunggal. Bentuk payload mengikuti skema tool pada provider aktual. Nama di dokumen ini adalah tool MCP yang ditemukan dalam Synara. Jangan salin sebagai perintah PowerShell.
- Beri requestId stabil per batch yang mengandung identitas proyek dan hash dasar, misalnya kendal-sb-w1-<shortSHA> dan kendal-sb-w2-<shortSHA>. Gunakan ID dan argumen awal untuk mengulang bila status belum pasti. Koreksi kegagalan preflight dengan ID yang sama bila tujuan batch tetap sama. Catat thread ID, SHA, worktree dan status tiap task. Tolak penulis paralel pada checkout yang sama. Periksa lokasi worktree pada E: sebelum child diberi tugas tulis.
- Panggil synara_wait_for_threads dalam batas yang disediakan. Pakai status/ID hasil setiap wait, lalu synara_read_thread pada task yang butuh tindakan. Timeout tunggu menandakan jendela tunggu berakhir. Baca diff, log dan artefak langsung sebelum menyatakan berhasil. Gunakan synara_send_message untuk koreksi yang konkret pada agen yang berwenang. Jangan meminta akses yang lebih tinggi daripada yang telah diberikan kepada koordinator.
- Jika Gateway tidak tersedia, buat task top-level dari UI Synara untuk tiap baris gelombang, pilih **Worktree** dari SHA yang sama, lalu tempel template anak dan uraian peran dari §4. Jalankan gelombang bersamaan melalui UI, tunggu semua pekerjaan selesai dan integrasikan dari task koordinator. Jika lokasi managed worktree berada di luar E:, gunakan pengaturan lokasi yang didukung atau checkout worktree Git terpisah di E: yang dibuka sebagai proyek terpisah. Verifikasi cwd dan base SHA masing-masing sebelum mengaktifkan child. Jaga tenant/provider sesuai pengaturan pengguna.

**Template dispatch untuk setiap agen anak**

~~~text
Kerjakan [ID] — [NAMA] pada worktree Sandbox khusus di E:. Basis [BASE_SHA].
Baca requirement.md, design.md dan task.md dari commit ini. Ikuti uraian [ID] di §4.
Gunakan kontrak dan fixture yang dibekukan. Edit hanya [PATH MILIK]. Baca referensi FS/Atlas hanya melalui akses baca yang diizinkan. Semua proses dari PowerShell. Jalankan tes fokus dan catat output. Jangan edit schema, lockfile, dokumen spesifikasi, atau branch integrasi. Laporkan kebutuhan perubahan lintas modul ke koordinator sebelum mengandalkannya.
Serahkan status, commit SHA atau diff yang dapat diinspeksi, daftar file, cek yang dijalankan, bukti, asumsi, blocker dan tindakan integrasi. Jangan menyatakan lulus tanpa hasil verifikasi. Siapkan commit lokal dengan path eksplisit bila izin dan identitas Git tersedia.
~~~

[Sumber orkestrasi Synara](https://www.trysynara.com/docs/workflows/agent-gateway) · [Task paralel Synara](https://www.trysynara.com/docs/workflows/parallel-agents) · [Worktree Synara](https://www.trysynara.com/docs/workflows/worktrees)

## 4. Daftar task siap dispatch

### Gelombang 1

| ID dan peran | Path milik | Perintah, hasil dan cek fokus |
|---|---|---|
| **SB-11 Data dan bukti** | engine/src/kendal/data/**, engine/tests/data/**, docs/evidence/** | Buat importer dan validasi snapshot, provenance/manifest, hierarki bukti, registry geografi, rekonsiliasi kontradiksi dan demo sintetis. Konsumsi DatasetSnapshot dan SourceRecord. Uji stable ID, perubahan hash, kolom/satuan kosong, data restricted dan label ketidakpastian. Serahkan kebutuhan data primer dan izin yang belum selesai. R02/R10. |
| **SB-12 Finansial dan CBA** | engine/src/kendal/finance/**, engine/tests/finance/**, docs/methods/finance.md | Bangun timeline Program, alokasi aset/kargo, jadwal pendanaan dan bentuk dua arus kas ekonomi/finansial. Konsumsi ProjectSpec, ScenarioSpec, ledger aktivitas dan input fixture. Sediakan nilai tingkat Program, waterfall tahap, inkremental, DSCR, gap dan switch case. Uji hitung tangan, IRR nonunik/invalid, potongan kargo pindah dermaga, aset bersama dan data hilang. R02/R03/R04. |
| **SB-13 Ekonomi wilayah dan sosial** | engine/src/kendal/regional/**, engine/tests/regional/**, docs/methods/regional.md | Peta guncangan I-O, komposisi pembelian lokal, displacement, alternatif belanja publik, NTB, FTE, distribusi dan fiskal. Gunakan fixture matriks 2×2 dengan hasil manual. Uji bahwa efek induced berstatus missing_input ketika closure yang diperlukan belum ada, baseline sama memberi delta nol, dan hasil agregat konsisten. R03/R05/R06. |
| **SB-14 Lingkungan dan risiko** | engine/src/kendal/environment/**, engine/src/kendal/risk/**, engine/tests/environment/**, engine/tests/risk/**, docs/methods/environment.md | Buat aktivitas × faktor emisi, indikator sedimentasi, geografi paparan, adverse impacts, sensitivitas dan stress test. Validasi input distribusi sebelum simulasi probabilistik. Uji faktor/aktivitas pada fase sama, label data kosong, korelasi dan reproducibility seed, serta kedalaman Tahap 2 yang mengubah lintasan keruk dan pemeliharaan bila asumsi mendukung. R07/R09. |

### Gelombang 2

| ID dan peran | Path milik | Perintah, hasil dan cek fokus |
|---|---|---|
| **SB-21 Machine learning dan aktivitas** | engine/src/kendal/forecast/**, engine/src/kendal/activity/**, engine/tests/forecast/**, engine/tests/activity/**, docs/methods/forecast.md | Implementasikan benchmark, kandidat ML, backtest rolling-origin, fallback, model card dan ledger aktivitas bersama. Audit leakage, horizon, fase, kapasitas, pengalihan dan alokasi. Uji data berulang, target nol, data kurang, fitur masa depan, beban lintas fase, lalu serahkan log pelatihan atau bukti fallback. R02/R03/R08/R09. |
| **SB-22 API dan reproduksibilitas** | service/**, tests/service/**, docs/service/** | Layani endpoint v1, antrean, snapshot immutable, compare, dispatch modul, ekspor dan status partial. Uji request berulang, restart worker, retry dan input invalid. Cocokkan ekspor dengan canonical result, lindungi kolom restricted, dan buktikan API sesuai fixture. Koordinator melakukan wiring terakhir bila perlu. R01/R04/R10/R11. |
| **SB-23 UX, dashboard dan peta** | web/**, tests/ui/**, docs/ui/** | Bangun Usulan, Bandingkan, Dampak, Bukti, Ekspor. Awali dengan fixture API bersama. Tambahkan tabel untuk peta/grafik, perbedaan nilai kosong dan nol, label satuan, tahun dasar, seri dan ketidakpastian. Uji 390px dan desktop, navigasi keyboard, chart/table parity serta status loading/partial/error. R01/R06/R07/R09/R10/R11/R12. |

### Penelaahan dan penyerahan

- [ ] **SB-90 Review lintas domain** — verifikasi R01–R12 terhadap diff dan fixture gabungan. Periksa alokasi ganda, pengalihan regional, denominator, transfer finansial, leakage waktu, interpretasi kausal, informasi restricted, angka kosong dan gap kas. Laporkan temuan dengan tingkat dampak, file/baris/reproduksi, dampak terhadap keputusan dan tes yang perlu ditambah.
- [ ] **SB-99 Integrasi dan acceptance** — koordinator menutup temuan, menjalankan seluruh pemeriksaan, merekonsiliasi UI/ekspor, meninjau status sumber dan menjalankan demo dari checkout integrasi. Dokumentasikan satu run end-to-end serta satu run partial. Jangan memakai hasil sintetis untuk kesimpulan aktual proyek.

## 5. Pemeriksaan, bukti, dan handoff

SB-00 menyediakan entry point berikut untuk digunakan agen. Bila repo memiliki runner lain, bekukan penggantinya di commit dasar dan catat perubahan pada dokumen operasi. Kunci interpreter/dependensi ke lingkungan E:. Flag -I digunakan pada interpreter saat memproses berkas unduhan melalui pipeline data yang tepercaya, sesuai instruksi proyek.

~~~powershell
git diff --check
& .\.venv\Scripts\python.exe -m pytest engine/tests tests/service
npm.cmd --prefix web run check
npm.cmd --prefix web run build
npm.cmd --prefix web run test:e2e
& .\.venv\Scripts\python.exe -m pytest tests/acceptance
~~~

Jalankan E2E pada server lokal terpisah yang ditunjuk runner dan yang portnya kosong. Jangan menyentuh listener 3020. Semua run acceptance mengarsipkan output yang bisa dibuka reviewer dengan SHA, snapshot, seed, perintah, dan port. Simpan artefak render/cache di lokasi yang diabaikan Git.

| Cek penerimaan | Syarat lulus |
|---|---|
| A1 · Skenario | Tanpa proyek, Aktivasi, Tahap 1+2 di kedua kedalaman, dan Program 1–3 di kedua jalur tersedia. Bandingkan ≥2 alternatif pada horizon kalender yang sama dan tampilkan tahun operasi aktual tiap jalur. |
| A2 · Kelayakan | Selisih skenario identik bernilai nol. Kontribusi tahap merekonsiliasi NPV Program. Perubahan jadwal menunjukkan gap pendanaan yang benar. Status IRR/DSCR tegas. |
| A3 · Dampak bersih | Tipe I, kebocoran, pengalihan, belanja alternatif, FTE dan inventaris emisi diaudit dengan hitung tangan. Data lemah tampil beralasan. |
| A4 · Model dan risiko | Data bocor ditolak, benchmark/fallback tercatat, seed identik memberi hasil identik, rentang dipertanggungjawabkan, dan keputusan bersyarat merujuk sumber atau ambang yang dapat dilacak. |
| A5 · Produk | Buat dan simpan skenario, jalankan, bandingkan, buka sumber, ubah tampilan, ekspor. Uji desktop dan 390 px berikut keyboard dan kondisi partial/error. |
| A6 · Audit dan izin | Artefak/ekspor menjaga izin, menghubungkan provenance, menggunakan tag sintetis bila berlaku dan dapat direproduksi dari paket hasil serta commit integrasi. |

Handoff wajib mencakup commit integrasi, lokasi repo dan URL localhost bila aplikasi berjalan. Sertakan perintah setup/run/test, daftar status R01–R12, bukti E2E dan rekonsiliasi angka, model card, katalog sumber dan gap, serta status persetujuan resmi apabila relevan. Laporkan pekerjaan yang belum dapat diverifikasi berikut alasannya. Simpan keputusan gate di dokumen Sandbox. Bila fase FS ikut dikerjakan atas perintah pemilik, dokumentasikan di repositori FS pada chat fase yang sah dan ikuti gerbang persetujuannya.
