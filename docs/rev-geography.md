# REV-02 Geografi Kabupaten Kendal

Implementasi C memakai `/wilayah-data/indeks` dan rute aset satu origin. Atlas dibaca langsung dari filesystem. `SANDBOX_ATLAS_ROOT` dapat menunjuk ke instalasi Atlas lain yang memiliki paket dengan struktur dan skema yang sama. Nilai bawaan `E:/atlas-kendal-runtime`. Gunakan server Sandbox yang terikat di loopback.

## Kontrak integrasi

`WilayahMap` menerima `{ level, rows, dimension, chosen, site, onSelect, presentation? }`. `level` berupa `kecamatan` atau `desa`. `rows` mempertahankan ID, nama, koordinat dan `values[dimension]` bernilai number atau null. `chosen` dan `onSelect(id)` memakai ID string BIG. `site` berurutan longitude, latitude. `presentation` opsional berbentuk `{ title, unit, color }`. Dashboard mengendalikan pilihan dan menyediakan tabel keyboard. Map memakai nilai dari rows, termasuk tanda, nol dan data kosong.

`contracts/county/geography-index.json` adalah snapshot geografi untuk UI dan engine. Tanggal akses 3 Desember 2026. Versi `source.version = kendal-big-atlas-2026-12-03`. Snapshot menyalin empat kolom lokasi dari geometri turunan Atlas. `districtId` berasal dari prefiks kode desa. `tipadm=2` berarti Kelurahan dan `tipadm=1` berarti Desa. Set ID kecamatan dan desa masing-masing cocok dengan GeoJSON BIG. Nama, jenis desa, 20 induk dan seluruh 286 relasi diperiksa. Semua centroid finite dan berada di kotak batas geometrinya. Uji ini belum menguji bahwa setiap pusat berada di dalam poligon aktual atau cocok dengan daftar Kemendagri yang lebih baru.

- SHA-256 sumber `data/turunan/geometri-wilayah.json` `fbc9c7b93a26ff98683e09f57b1d0a4a35330ea0bb4dacfc7f010740bec95065`.
- SHA-256 snapshot UTF-8/LF `b30510d488ec65737569d56f56c112a10d0a2f353262861812e8103770be69cc`. Hash GeoJSON lengkap tercantum dalam `source.boundaries`.
- Dua berkas batas 2D tersimpan berisi cincin BIG yang dibulatkan ke empat desimal dan dipangkas dari titik duplikat berurutan. Cincin kecil yang akan runtuh mempertahankan presisi sumber. Versi ini untuk navigasi visual dan tabel, dengan semua ID, bagian poligon, serta lubang dipertahankan. Gunakan batas asli untuk pengukuran. Ketentuan BIG mengikuti Atlas R3 §0.3. Izin tertulis untuk publikasi ke investor belum diverifikasi.

## Paket Atlas lokal

Ketiga manifest skema 1 diparse. Jumlah di bawah mencakup file katalog dalam masing-masing kelompok. Cek keberadaan dilakukan terhadap semua entri manifest tanpa menyalin aset.

| Paket dalam `Atlas/public` | Semua entri | Medan | Bangunan | Landmark | Vegetasi |
|---|---:|---:|---:|---:|---:|
| `dunia-kabupaten` | 4.486 | 1 | 4.309 | 3 | 148 |
| `dunia-kabupaten-gabungan` | 5.125 | 1 | 4.309 | 3 | 786 |
| `dunia-kabupaten-vegetasi` | 5.124 | 1 | 4.309 | 3 | 786 |

SHA-256 manifest berurutan `b30cecb60bea0f08237e23ad653c3fcc55ed90bc52ff81f2072b514adcd31061`, `13f0664d6115df4e115478ccacd2b6e4a91772ea582f8dc6388d613bc9cb96c3` dan `0ecbfc885a4497e45fa61d4998c09f1dcc0e358571a14e9ab63794a25c53d53a`.

| Lapisan | Aset dan cara gambar | Atribusi dan cakupan |
|---|---|---|
| Medan | Paket base, `medan/medan.pmtiles` 49.137.553 byte, SHA-256 manifest `182f40d07e8555de70017fe31f01e939d67df3471d2443629f03e3a78a71262b`. Raster DEM Terrarium dengan tinggi elipsoid WGS84 dan rasio vertikal 1. Potong kuadran ubin induk untuk zoom ganjil. Rute melayani rentang byte. | GEDTM30 v1.2 OpenGeoHub CC BY 4.0, Copernicus DEM/GLO30 dan WBM, NGA geoid domain publik, NOAA ETOPO 2022 domain publik, masker darat-laut OSM ODbL. Referensi `mesin/internal/duniaraster` dan manifest Atlas. |
| Landmark | Dua GLB v2 dari `gabungan/landmark/tileset.json`. GLB Masjid Agung 50.704 byte, 1.594 segitiga, SHA-256 `329ead482cb2d980ca3c0d269a68d95f074cae56c053b78d0092c7a3ed8944b7`. GLB Terminal Kendal 1.068.708 byte, 202 segitiga, SHA-256 `a731a693811c4720e1414b098e108f271a878a5dabf2adef88c46b5a3101da35`. Node GLB Y-up dibawa ke ENU 3D Tiles lalu ECEF dan diproyeksikan ke Mercator. | Model Blender Atlas, bentuk yang dimodelkan dan dikurasi. Aset material ambientCG yang tercantum di GLB terminal berlabel CC0. Sandbox memakai geometri, normal dan warna material dasar. Dua lokasi ini merupakan cakupan bangunan Sandbox. Bukti independen atas dimensi dan elevasi bangunan aktual, serta izin redistribusi model Atlas, belum tersedia. |
| Vegetasi | `vegetasi/indeks.json`, 785 ubin z15 dan 1.052.379 rekaman. GLB LOD2 mahoni, beringin dan bakau. Setiap rekaman berukuran 24 byte dengan ENU relatif terhadap `pusat_kendal`, skala, rotasi, spesies dan tinggi kanopi. Posisi dikonversi ke WGS84 dan Mercator. Elevasi gambar ditambah 1 m untuk mengurangi oklusi akibat sampel DEM. | Meta/WRI High Resolution Canopy Height CC BY 4.0, ESA WorldCover dan GMW CC BY 4.0, model pohon Blender Atlas. Aset kanopi memakai hingga 144 rekaman tersebar per ubin. Dua ubin terdekat saat tampilan luas, empat pada zoom 12 ke atas. Spesies adalah taksiran model berdasarkan tutupan lahan. |

Aset GLB dikompilasi sebagai segitiga dengan kedalaman bersama medan di WebGL2. File GLB dipastikan sesuai SHA-256 manifest di browser. Rute memeriksa manifest, pola path, path fisik, ukuran file dan checksum katalog JSON. ETag file biner berasal dari manifest. Rentang PMTiles tidak menghitung ulang hash seluruh arsip di setiap request. Rute hanya mengekspos katalog terpilih, dua landmark, tiga model pohon LOD2, file kanopi yang terdaftar, medan dan dua GeoJSON. Seluruh pemuatan aset melalui filesystem Atlas lokal dan dibatasi oleh daftar tersebut.

Sebanyak 309 ubin bangunan z14 dan 3.999 ubin z16 terdaftar. Sampel z14/z16 memakai `KHR_mesh_quantization` dan `EXT_meshopt_compression`, serta KTX2/BasisU pada sampel z16. Pipeline Sandbox saat ini memuat dua landmark GLB tanpa kompresi, tekstur PBR lengkap dan ubin bangunan kabupaten berada di luar cakupan bukti render. Air, citra, kit, dan peta dasar Atlas juga berada di luar set render.

Pemeriksaan tambahan OSM2World menemukan delapan GLB di `dunia-antara/o2w`, termasuk empat `*-drape.glb` dengan origin WGS84 di metadata dan koridor z16 di `dunia-antara/bukti-o2w.json`. Pasangan `kek`, `simpul-laut`, `kota-kendal` dan `kaliwungu` memuat 160, 22, 695 dan 1.336 mesh. Kolom `byte` pada bukti cocok dengan GLB sebelum drape. File drape berukuran 390.040, 47.652, 1.623.596 dan 3.253.268 byte. Dokumen R3 mencatat OSM/ODbL dan material OSM2World CC0. Tidak ada manifest publik yang mengikat SHA hasil drape, izin lokal per output, dan transform penempatan/datum per objek untuk set ini. File tersebut tetap berada di direktori antara Atlas.

## Verifikasi dan operasi lokal

Tombol **Lihat detail 3D** menuju Masjid Agung. Status 3D muncul setelah ubin medan asli diterima. Data status landmark dan vegetasi muncul setelah dipanggil oleh render WebGL. Mode 2D manual melepas medan dan mesh. Tanpa WebGL atau sumber medan Atlas, batas SVG dan tabel tetap tersedia. Indeks selalu dibaca dari snapshot Sandbox.

Gunakan versi `gl-matrix` 3.4.4 yang sudah terkunci oleh MapLibre, sekarang direkam sebagai dependensi langsung. Pengujian worktree menggunakan junction yang ada. Tidak perlu menjalankan instalasi. Jalankan Next dengan `--webpack` untuk worktree ini. Turbopack dengan root bawaan tidak dapat mengurai paket Next yang berada di target junction di luar root.

Siapkan variabel dengan PowerShell dari worktree. Untuk uji Atlas hilang, hentikan instance dan jalankan kembali di port 3174 dengan `SANDBOX_ATLAS_ROOT` menunjuk ke direktori Sandbox yang tidak ada.

```powershell
New-Item -ItemType Directory -Force .tmp,.cache/py | Out-Null
$env:TEMP = "$PWD/.tmp"
$env:TMP = $env:TEMP
$env:PYTHONPYCACHEPREFIX = "$PWD/.cache/py"
$env:PYTHONDONTWRITEBYTECODE = "1"
$env:PLAYWRIGHT_BROWSERS_PATH = "E:/sandbox-kendal/.cache/playwright"
$env:NEXT_TELEMETRY_DISABLED = "1"
$env:SANDBOX_API_URL = "http://127.0.0.1:3174"
node web/node_modules/next/dist/bin/next dev web --webpack -H 127.0.0.1 -p 3173
```

Tambahkan `county-map.spec.ts` ke `testMatch` di konfigurasi Playwright integrasi. Alternatif untuk verifikasi terisolasi adalah konfigurasi sementara berikut dalam `.tmp/county-playwright.config.cjs`. Atur `SANDBOX_WEB_TEST_URL=http://127.0.0.1:3174` dan filter `-g "missing Atlas"` untuk instance tanpa Atlas. Chromium SwiftShader membuktikan fragmen bangunan Masjid Agung dan vegetasi melewati depth test dengan kueri oklusi WebGL. Hasil ini tidak mengukur GPU fisik.

```js
const { defineConfig, devices } = require("../web/node_modules/@playwright/test");
module.exports = defineConfig({
  testDir: "../tests/ui",
  testMatch: ["county-map.spec.ts", "kabupaten.spec.ts"],
  outputDir: "rev-c-ui",
  workers: 1,
  timeout: 80000,
  use: {
    baseURL: process.env.SANDBOX_WEB_TEST_URL || "http://127.0.0.1:3173",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    { name: "390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
});
```

```powershell
node web/node_modules/@playwright/test/cli.js test -c .tmp/county-playwright.config.cjs
node web/node_modules/typescript/bin/tsc -p web/tsconfig.json --noEmit --incremental false
& E:/sandbox-kendal/.venv/Scripts/python.exe -m pytest -o cache_dir=.cache/py/pytest
```

Peta menyajikan hasil proyeksi yang sudah disediakan dashboard dan konteks visual. Penilaian paparan air, banjir, habitat, dan kesehatan warga memerlukan data serta metode terpisah.

### Hasil pemeriksaan

- Port 3173 dengan Atlas lokal, 12 tes Playwright lulus pada proyek desktop dan 390 px. Dua tes kondisi Atlas hilang dilewati pada instance ini. Rentang PMTiles 0–126 berisi 127 byte dan header `PMTiles`. Browser juga menerima rentang data ubin.
- Port 3174 dengan root Atlas yang tidak ada, 4 tes lulus pada proyek desktop dan 390 px. Rute PMTiles memberi 503 sementara indeks, batas tersimpan, dan tabel berfungsi.
- Bukti visual lokal tersedia di `.tmp/atlas-3d-desktop.png` dan `.tmp/atlas-3d-390.png`. Kedua viewport membuktikan fragmen model Masjid Agung dan kanopi lewat kueri oklusi. Bukti ini berlaku untuk viewport dan subset aset yang diuji.
- Pytest Sandbox, 178 lulus, 6 dilewati karena URL acceptance live belum dikonfigurasi, dan satu peringatan deprecasi Starlette/AnyIO.
- TypeScript dan build produksi Next dengan webpack lulus. Uji browser memakai server dev lokal.
