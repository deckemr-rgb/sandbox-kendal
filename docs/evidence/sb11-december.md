# SB-11 Desember · Snapshot kondisi Kendal

Snapshot kondisi memakai cutoff inklusif **30 November 2026 23:59:59 WIB**. Nomor rilis membedakan versi yang berlaku. Tanggal observasi, publikasi, dan akses disimpan terpisah. Tanggal tanpa jam berarti akhir tanggal tersebut dalam WIB. Jam dari sumber bertanda UTC dibandingkan sebagai instan yang sama. Akses setelah cutoff diperbolehkan bila rilis versi yang sama terbukti tersedia pada cutoff. Sumber yang belum memiliki bukti waktu itu tetap ada di inventaris dan membawa alasan.

## Antarmuka integrasi

~~~python
from kendal.data import load_baseline

snapshot = load_baseline(
    "E:/atlas-kendal-runtime",
    fs_root="E:/fs-pelabuhan-kendal",
)
public_manifest = snapshot.as_dict()
~~~

- `load_baseline(atlas_root, *, fs_root=None, geography_index=None, cutoff_at="2026-11-30T23:59:59+07:00", expected_manifest_hash=None) -> BaselineSnapshot` membaca akar yang diberikan. `fs_root` menambah tiga referensi lokal konteks proyek. Default geografi menggunakan indeks County di checkout. Untuk memasukkan indeks dari REV-C, berikan objek `{kecamatan: [{"id": ...}], desa: [{"id": ..., "districtId": ...}], source: {"version": ...}}`. Hash kanonis mengikat seluruh objek indeks. Penyimpangan byte pada artefak terdaftar menghentikan ingest dengan `ValueError`. Berkas yang tidak tersedia menghasilkan gap dan snapshot yang berbeda.
- `snapshot.as_dict()` memberi metadata yang boleh dikirim ke UI/API. Field utamanya ialah `snapshot_id`, `manifest_hash`, `cutoff_at`, `geography_version`, `geography_hash`, `status`, `sources`, `layers`, `layer_ids`, `supplemental_source_ids`, dan `gaps`. Pakai `layer_ids` sebagai daftar layer yang memenuhi syarat historis. Tiap layer yang memenuhi syarat dapat tetap `partial` karena periode lama atau cakupan yang belum terukur. `supplemental_source_ids` menautkan sumber dengan masalah periode, tanggal rilis, versi, atau tujuan konteks. Entri sumber terbatas hanya memberi ID opak, hak, kelas, tujuan, dan status waktu.
- `snapshot.as_local_dict()` memberi salinan manifest lengkap untuk pemanggil lokal yang berwenang, termasuk locator relatif, SHA-256, dan cakupan audit terbatas. Untuk replay, simpan `snapshot.snapshot_id` dan `snapshot.manifest_hash` lalu kirim hash sebagai `expected_manifest_hash` saat ingest ulang dengan input yang sama. Hash adalah SHA-256 atas JSON kanonis manifest lokal sebelum `snapshot_id` dan `manifest_hash` ditambahkan. Simpan proyeksi publik sebagai representasi yang merujuk ke pin tersebut.
- `snapshot.require_exportable(source_ids)` memeriksa lineage hingga semua induk. Fungsi mengembalikan atribusi untuk lineage historis yang seluruhnya CC BY 4.0 atau CC0. Pemanggil ekspor menerapkan kredit, tautan lisensi, dan penanda perubahan. Jalur ekspor generik menahan ODbL, referensi, dan sumber terbatas dengan `PermissionError("EVIDENCE_EXPORT_BLOCKED")`. Metadata atribusi OSM tetap tersedia melalui `as_dict()`. Menggunakan basis data ODbL untuk produk turunan mengikuti kewajiban ODbL.
- `build_baseline(sources, layers, *, geography_version, geography_hash=None, artifacts=None, cutoff_at=..., expected_manifest_hash=None) -> BaselineSnapshot` menerima `SourceRecord` dan `LayerMetadata`. Pasangkan setiap sumber ber-SHA dengan objek `bytes` atau `pathlib.Path` pada `artifacts[source_id]`. Hubungkan lineage dengan `parent_source_ids`. Satu layer menyebut sumber versi tepat melalui `source_ids`. Simpan revisi di entri terpisah, dengan catatan rekonsiliasi dan tanggal masing-masing. `resolution_m` dan `max_resolution_m` menerima string desimal meter. Jika batas ketelitian ditentukan, nilai lebih kasar atau tidak diketahui menahan layer. `data_ready=False` menahan tema yang belum dibentuk dari dataset mentah.
- `audit_feature_coverage(rows, *, expected_ids=None, required_attributes=())` menerima rekaman dengan `id` dan `attributes`. Hasil mencatat ID berulang, benturan atribut/geometri, baris tanpa ID, cakupan terhadap denominator, dan atribut hilang. Denominator yang belum ditetapkan tetap `null`. `normalize_quantity(value, source_unit, target_unit)` mengonversi string desimal yang sepadan untuk panjang, luas, volume dan massa, termasuk nol dan `None`. Untuk jalur pelabuhan lama, `run(Context)`, `import_snapshot`, dan bentuk DatasetSnapshot v1 tetap berlaku.

## Bukti lokal dan izin

| Paket | Bukti pemeriksaan | Pemakaian |
| --- | --- | --- |
| Geofabrik Jawa 29 Nov 2026 | SHA-256 lokal dipatok. MD5 cocok dengan publisher dan batas replikasi di header PBF adalah 29 Nov 21:21:19 UTC. Respons sumber mencatat rilis 29 Nov 23:56:54 UTC, yaitu 30 Nov WIB. | Inventaris PBF as-of, ODbL. Jumlah fitur unik Kendal dan atribut per tema masih kosong. |
| ESA WorldCover 2021 v200 | Ubin S09E108, 10 m. Ukuran dan ETag multipart cocok dengan objek penerbit. Versi DOI terbit 28 Oktober 2022. | Tutupan lahan historis beratribusi CC BY 4.0. Cakupan piksel valid dalam batas Kendal belum dihitung. |
| BIG/Atlas | Inventaris 20 kecamatan dan 286 desa/kelurahan cocok dengan indeks County. Audit tidak menemukan ID berulang pada poligon desa/kelurahan. | Pemakaian audit lokal. Edisi publikasi BIG, skala, dan izin redistribusi belum dikonfirmasi. |
| Atlas dan Overture | Tiga manifest dunia mempunyai versi/hash sendiri. Katalog dasar memiliki 4.309 entri bangunan lintas LOD. GeoParquet jalan/bangunan dan tiga fragmen tema Overture terdaftar dengan hash. | Jumlah entri katalog bukan populasi bangunan. Dedup lintas sumber, metadata tinggi, izin per rekaman, dan bukti rilis artefak turunan masih diperlukan. |
| Bukti FS dan arsip Atlas | Buku asumsi, workbook, teknis-pasar, ekonomi-kelembagaan, sensitivitas dan referensi FS dicatat sebagai konteks lokal. | Tanggal dasar model 1 Desember berada di luar cutoff wilayah. Status kajian dan perhitungan model mengikuti modul pemiliknya. |
| BPS/Podes/IRIO, Bappenas, Satu Data, InaRISK/BMKG dan RDTR | Rujukan resmi tercatat. Edisi yang sudah dibuktikan membawa tanggal rilis. | Tabel Kendal, matriks, zonasi bergeometri, bahaya yang sesuai skala tapak, jaringan air, dan drainase masih berstatus gap. |

Rujukan publik untuk versi dan ketentuan. [Geofabrik Jawa](https://download.geofabrik.de/asia/indonesia/java/) · [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) · [ESA WorldCover v200](https://doi.org/10.5281/zenodo.7254221) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [BPS Kendal Dalam Angka 2026](https://kendalkab.bps.go.id/id/publication/2026/02/27/61419e6430e382c6572419d2/kabupaten-kendal-dalam-angka-2026.html) · [RDTR Pemkab Kendal](https://kendalkab.go.id/pengumuman/id/20250904001/peraturan_bupati_rencana_detail_tata_ruang_rdtr_kabupaten_kendal)

## Uji

Dari worktree SB-11 di PowerShell, gunakan PBF, raster dan paket Atlas asli untuk tes opsional. Perintah ini memakai direktori tes privat di worktree.

~~~powershell
Set-Location E:/sandbox-kendal/.worktrees/dec-sb11
. ./scripts/enter-env.ps1
$env:SANDBOX_RUNTIME_DIR = Join-Path $PWD '.runtime/sb11-tests'
$env:SANDBOX_SB11_ATLAS_ROOT = 'E:/atlas-kendal-runtime'
$env:SANDBOX_SB11_FS_ROOT = 'E:/fs-pelabuhan-kendal'
& E:/sandbox-kendal/.venv/Scripts/python.exe -m pytest -q -o cache_dir=.cache/py/pytest-sb11 engine/tests/data
~~~

Katalog nyata memuat 31 sumber, 22 artefak ber-SHA dan 20 entri layer. Layer yang memenuhi cutoff ialah `land-cover` dan `osm-inventory`, keduanya parsial. Integrator menentukan route, render, serta konsumsi file atau hasil turunan sesuai bukti dan izin layer.
