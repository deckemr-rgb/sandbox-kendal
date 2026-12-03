# REV-C · Geografi, peta county dan editor tapak

Basis Gelombang 1 `71731a5`, branch `dec/revc`. Modul ini berdiri sendiri dan siap dipasang pada halaman milik koordinator. Aplikasi menggunakan data dan render lokal pada origin Sandbox yang terikat ke loopback.

## Entrypoint UI

```tsx
import CountySpatialMap from "./kabupaten/map-county";
import SiteEditor from "./kabupaten/site-editor";

<CountySpatialMap />

<SiteEditor
  key={scenarioRef}
  proposalId={proposalId}
  scenarioRef={scenarioRef}
  site={[portLongitude, portLatitude]}
  comparison={comparison}
  onComparisonChange={setComparison}
  onVersionChange={receiveVersion}
/>
```

- `CountySpatialMap` juga tersedia sebagai named export. Semua props bersifat opsional. `className?: string`, `site?: [lon, lat]`, `focus?: MapFocus`, `onRegionSelect?: (id: string) => void`, `onFeatureSelect?: (feature: SpatialFeature) => void` dan `onViewport?: (viewport: MapViewport) => void`. Pilihan wilayah memakai kode BIG yang sama dengan indeks lama. Komponen menyediakan peta, pencarian, lapisan, panel objek dan pilihan wilayah keyboard.
- `SiteEditor` juga tersedia sebagai named export. `proposalId: string` dan `scenarioRef: string` wajib. Props opsional terdiri dari `initialVersion?: SiteVersion`, `baselineFeatures?: BaseSiteFeature[]`, `site?: [lon, lat]`, `focus?: MapFocus`, `comparison?: SiteComparison`, `initialComparison?: SiteComparison`, `onComparisonChange?: (value: SiteComparison) => void`, `onVersionChange?: (value: SiteVersion) => void`, `onViewport?: (value: MapViewport) => void`, dan `storage?: "local" | "none"`. Jika `comparison` diberikan, induk mengembalikan nilai callback sebagai prop; jika tidak, editor memegang keadaan sendiri. Gunakan `key` berbeda untuk pindah proposal/skenario. Default penyimpanan adalah riwayat lokal browser. `storage="none"` memungkinkan integrasi penyimpanan kanonis melalui callback dan `initialVersion`.
- `MapFocus = {key: string | number, center: [lon, lat], zoom: number, pitch?: number}`. Ubah `key` untuk menjalankan perpindahan kamera. `MapViewport = {extent: [west,south,east,north], center: [lon,lat], zoom: number, bearing: number, pitch: number}`.
- `SiteComparison = {year: number, phase: 1|2|3, variant: "before"|"after", depthLws?: -7|-12|-14}`. Kamera yang sama merender kedua keadaan. `BaseSiteFeature = {id: string, name: string, geometry: Geometry, heightM: number|null, sourceIds?: string[]}`. Ekspor kontrak patch berada di `site-editor-model.ts`. `SiteVersion` membawa `proposalId`, `scenarioRef`, `version`, `parentVersion`, `horizontalCrs: "EPSG:4326"`, dan daftar patch append-only. Geometri adalah GeoJSON RFC 7946, longitude dan latitude dalam EPSG:4326. Versi 1 adalah keadaan kosong. Simpan berikutnya menambah nomor versi.
- `WilayahMap` lama tetap dapat dipakai untuk peta dampak. Props baru hanya memperluas penayangan GeoJSON, pemilih titik/objek, fokus, viewport dan lapisan konteks.

## Indeks lokal dan endpoint

Pada worktree ini arahkan `REVC_RUNTIME_DIR=E:/sandbox-kendal/.worktrees/dec-revc/.runtime/dec-revc/pinned` ke hasil ingest yang dipatok. Server membaca `$env:REVC_RUNTIME_DIR/geography/manifest.json` dan muatan yang bernama sesuai `payloadSha256` di folder yang sama. Keduanya artefak runtime di luar Git. Saat mengintegrasikan, arahkan `REVC_RUNTIME_DIR` ke direktori tersebut atau bangun ulang di runtime privat checkout integrasi. Jika variabel kosong, server memakai `.runtime/dec-revc` pada checkoutnya. `SANDBOX_ATLAS_ROOT` secara bawaan menunjuk `E:/atlas-kendal-runtime`.

| Endpoint | Permintaan dan hasil |
|---|---|
| `GET /wilayah-data/snapshot` | Cutoff, ID snapshot, hash manifest dan payload, data sumber, status lapisan dan audit cakupan. Kegagalan indeks memberi snapshot navigasi parsial. |
| `GET /wilayah-data/fitur` | `bbox=west,south,east,north`, `layers=road,school`, `q`, `admin` kode BIG, `id`, `offset`, dan `limit` 1–500. Hasil `FeaturePage` berisi fitur, jumlah, halaman berikutnya dan status. ID tunggal dapat dibuka tanpa ketergantungan pada viewport. |
| `POST /wilayah-data/tapak` | `{geometry: Polygon}`. Mengembalikan 100 objek pertama yang beririsan, jumlah menurut lapisan dan `snapshotId`. |
| `POST /wilayah-data/akses` | `{origin: [lon,lat], destination: [lon,lat], closedWays: string[]}`. Mengembalikan rute sebelum/sesudah, waktu, jarak, ID ruas, penutupan yang efektif, delta dan status konektivitas. |
| `GET /wilayah-data/atlas/bangunan.json` | LOD 14 dan anak LOD 16, transform, bounding region, URL dan SHA-256. GLB, decoder Meshopt dan arsip PMTiles lokal memakai jalur allowlist. |

Pembangunan ulang dari worktree pada drive E:

```powershell
. ./scripts/enter-env.ps1
$env:REVC_RUNTIME_DIR = "$PWD/.runtime/dec-revc"
uv pip install --python E:/sandbox-kendal/.venv/Scripts/python.exe --target "$PWD/.cache/revc-python" 'osmium==4.3.0' 'shapely==2.1.2' 'pyproj==3.7.2' 'rasterio==1.4.4' 'pyarrow==22.0.0'
& E:/sandbox-kendal/.venv/Scripts/python.exe -I web/app/wilayah-data/map-revc-ingest.py --atlas E:/atlas-kendal-runtime --deps .cache/revc-python --output "$env:REVC_RUNTIME_DIR/geography"
npm.cmd --prefix web run check
node tests/ui/dec-revc.ktx2.cjs
& ./tests/ui/dec-revc.browser.ps1
& ./tests/ui/dec-revc.browser.ps1 -Missing -Port 3187
```

## Metode dan batas data

- Cutoff adalah `2026-11-30T23:59:59+07:00`. OSM memakai hash berkas Jawa edisi 29 November dari manifest dan timestamp replikasi PBF. Geofabrik melaporkan Last-Modified 29 November 2026 pukul 23:56:54 UTC dan MD5 arsip publik cocok dengan berkas lokal. Waktu publikasi persis belum tercatat. Overture Places memakai pengumuman rilis 18 November. WorldCover 2021 v200 memakai pengumuman publik 2022. Batas BIG 20 kecamatan / 286 desa-kelurahan dipakai untuk navigasi dan join. Waktu publikasi batas asli belum dibuktikan. [Geofabrik](https://download.geofabrik.de/technical.html) · [Overture](https://docs.overturemaps.org/blog/2026/11/18/release-notes/) · [WorldCover](https://esa-worldcover.org/en/news)
- Indeks fitur membawa ID objek sumber, keanggotaan wilayah yang beririsan, hak penggunaan, kategori, nama dan bukti tinggi bila ada. Bobot alokasi dampak memerlukan metode tersendiri. Tutupan lahan WorldCover memakai grid skrining 100 m dalam EPSG:32749 dari raster asli 10 m. Daftar objek beririsan menyatakan persinggungan geometri. Saluran dan aliran terpetakan tersedia. Jaringan air bersih, bahaya, persil, dan poligon zonasi resmi ditandai belum tersedia.
- Mode visual memakai medan Atlas Terrarium, landmark, pohon LOD2, mesh bangunan z14/z16 dan citra opsional Juli 2024–Agustus 2025 sebagai konteks. Browser memeriksa SHA-256 GLB dan mengurai meshopt serta geometri terkuantisasi. Renderer memakai warna vertex/material; audit Basis terpisah men-transcode tekstur KTX2 sampel ke RGBA32. Kedalaman LWS adalah label teknis. Offset positif terhadap medan dapat digunakan untuk ekstrusi dan elevasi elipsoid tetap tercatat pada atribut.
- Pencarian, gambar dan inspeksi mengikuti pola Open City Planner (AGPL-3.0). Analisis jaringan mengikuti pola aksesibilitas UrbanPy (GPL-3.0) dan analisis raster mengikuti pendekatan URSA (GPL-3.0). Implementasi lokal tanpa menyalin kode aplikasi tersebut. Graf Dijkstra mobil menguji penutupan ruas dengan kecepatan OSM atau proksi kelas jalan; antrean, lalu lintas, relasi larangan belok, jadwal dan akses moda lain belum dimodelkan. [Open City Planner](https://github.com/oklabflensburg/open-city-planner) · [UrbanPy](https://github.com/EL-BID/urbanpy) · [URSA](https://github.com/EL-BID/URSA)

## Hasil ingest yang dipatok

- Manifest ini berada di `.runtime/dec-revc/pinned/geography/manifest.json`, SHA-256 `9a5929318f449ca8bd7cfb6dd30a9a8b2f4dba0c61a2e9b877059f18e3dc7a7b`. Muatan berukuran 188.662.622 byte, SHA-256 `ed6584a15104351ce033cf007c15361fd743c24af9360a875a74bb91b70e3d0a`. Snapshot API memakai hash manifest sebagai bagian dari ID. Jalankan ulang preview saat mengganti snapshot lokal melalui path yang sama.
- Indeks memuat 303.430 fitur dengan 20 kecamatan dan 286 desa/kelurahan. Cakupan terdiri dari 258.892 bangunan, 30.498 ruas jalan, 3.317 saluran/aliran, 8.444 poligon tutupan, 1.496 POI umum, 423 toko, 310 sekolah, 44 fasilitas kesehatan dan 6 pasar. Terdapat 7.996 objek lintas batas, satu objek tanpa alokasi wilayah dan dua bangunan dengan tag tinggi sumber.
- Data OSM disaring dari intermediate Atlas yang dipatok. Muatan graf mencakup 44.976 way bermotor termasuk koridor luar batas. Simpul dibangun dari koordinat berurutan dengan penyaringan tingkat jalan. Lima kandidat duplikat Overture/OSM tercatat dalam crosswalk berdasarkan nama, kategori dan jarak 25 m. Geometri Overture/OSM mempertahankan hak masing-masing.
- Sampel jalan bernama Jalan Walisongo terhubung ke dua kode desa dalam satu identitas way. Pusat 20 kecamatan dan 286 desa/kelurahan berada di dalam poligon masing-masing. Seluruh desa/kelurahan memiliki setidaknya 98% luas di dalam kecamatan induk pada pemeriksaan EPSG:32749. Ketelitian objek lapangan dan status buka usaha belum diverifikasi.

## Hasil verifikasi

- TypeScript dan build produksi Next.js dengan webpack lulus. Chromium desktop dan 390 px mencatat 24 tes lulus dengan Atlas dan indeks nyata, serta dua tes lulus pada instance khusus tanpa Atlas dan indeks. Cakupan meliputi LOD 14/16, GLB, kanopi, citra PMTiles, pemulihan setelah pembatalan byte-range, pencarian dan detail keyboard tanpa WebGL, versi editor, irisan tapak dan perubahan rute pada jalan nyata.
- Audit Basis mengubah tekstur KTX2 sampel 1.024 × 1.024 menjadi 4.194.304 byte RGBA32. Pengujian browser memakai SwiftShader. Kinerja GPU fisik dan validasi lapangan belum diukur. Dua uji terarah tambahan memverifikasi bukti timestamp Geofabrik dari manifest yang dipatok.
- Suite Python Sandbox mencatat 220 lulus, 12 tes live dilewati dan satu peringatan deprecasi dependensi. Bukti browser disimpan di `.evidence/dec-revc/`, dengan tangkapan LOD di `.evidence/dec-revc/screenshots/`.
