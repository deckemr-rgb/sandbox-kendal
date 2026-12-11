# Metode: estimasi penduduk per desa (KS-16, keputusan K-16)

Status: estimasi berlabel. Bukan data resmi BPS atau Dukcapil. Seluruh turunan berstatus `illustrative`.

## Tujuan
Snapshot lokal hanya memuat penduduk kabupaten dan kecamatan (KDA 2026, KS-11). Akses per desa (KS-21/KS-31) butuh
permintaan per desa. Modul `kendal.data.penduduk` mengisi kesenjangan itu tanpa mengarang angka.

## Metode
`estimasi_i = jumlah kecamatan 2025 x proksi_i / jumlah proksi seluruh desa di kecamatan itu`, dibulatkan ke jiwa utuh
dengan metode sisa terbesar (pecahan eksak, seri dipecahkan oleh kode desa terkecil). Jumlah desa terisi dalam satu
kecamatan sama persis dengan total kecamatan; jumlah seluruh desa 1.076.483.

- Total kecamatan: snapshot statistik KS-11 (`penduduk_kecamatan`, tahun 2025, KDA 2026 tabel 3.1.1).
- Proksi: jumlah bangunan OSM per desa dari lapisan `building` indeks REV-C lokal (258.892 bangunan, OSM 2026-11-29,
  ODbL). Fitur membawa `adminIds` (desa yang berpotongan, `intersects-no-allocation`). Bangunan yang menyentuh n desa
  menyumbang 1/n ke tiap desa. Bangunan tanpa `adminIds` tidak dihitung (dilaporkan; hasil nyata: 1).
- Label tiap angka: `quality=diestimasi`, `method=alokasi_proporsional_proksi`, `status=illustrative`; proksi dan
  sumbernya (hash muatan REV-C, snapshot statistik) dicatat dalam snapshot.
- Desa dengan proksi 0 atau tidak ada: `estimasi_jiwa=null` dengan `reason_codes` (`proksi_nol`/`proksi_tidak_ada`);
  total kecamatan dibagi ke desa lain dan dicatat. Kecamatan tanpa satu pun desa berproksi: seluruh desanya `null`,
  totalnya dicatat `tidak_teralokasi` (tidak dibagi rata). Pada data nyata hari ini semua 286 desa berproksi > 0.

## Keluaran
Snapshot di luar Git: `data-kendal/standar/penduduk/penduduk-desa-<sha16>/penduduk-desa.json` (+ `meta.json` berisi
sha256 penuh). Isi deterministik (tanpa cap waktu). Pembaca: `load_desa_population(path=None)` memverifikasi sha256.

## Pemakaian oleh akses (KS-31)
```python
from kendal.access.adapter import county_target_population, zones_from_geography
from kendal.data.penduduk import load_desa_population, zones_demand_dari_penduduk
zones = zones_from_geography()
demand = zones_demand_dari_penduduk(zones, county_target_population(5, 6), load_desa_population())
aktif = [dict(z, demand=demand[z["zone_id"]]["demand"]) for z in zones if demand[z["zone_id"]]["demand"] is not None]
```
Zona `demand=None` dilaporkan `missing_input`, tidak diberi 0. Keluaran berlabel `illustrative`.

## Batas validitas
- Estimasi, bukan hitung jiwa. Galat sebaran dalam kecamatan tidak diketahui; tidak ada validasi terhadap data desa.
- Bangunan tidak dibedakan antara hunian dan bukan hunian (gudang, kandang, industri) dan kelengkapan pemetaan OSM
  bervariasi antardesa; desa dengan pemetaan kurang akan diremehkan, desa berindustri dilebihkan.
- Ukuran bangunan, jumlah lantai dan ukuran rumah tangga tidak dipakai. Tahun 2025 saja.
- Tidak boleh dikutip sebagai penduduk desa resmi dan tidak boleh dipakai untuk keputusan alokasi tanpa label.

## Jalur pengganti
Kecamatan Dalam Angka BPS (tabel penduduk per desa, www.bps.go.id) setelah pemilik menetapkan kontak User-Agent
(klien KS-10 menolak tanpa kontak). Setelah data resmi ada, snapshot ini digantikan dan label berubah menjadi `computed`
dengan sumber BPS; modul ini hanya tersisa sebagai pembanding.
