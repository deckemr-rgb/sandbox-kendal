# Matriks cakupan data Sandbox Kendal v2 (laporan G1)

Disusun koordinator pada 2026-12-11 dari endpoint `/v4/kendal/coverage` (snapshot `fasilitas-f0a52b0b1245`) dan laporan KS-11 sampai KS-16. Angka kosong tetap kosong; tidak ada angka karangan.

## Ringkasan jujur

- **Lengkap:** wilayah administrasi, penduduk kabupaten 2021-2025, penduduk per kecamatan 2025, graf jalan dan keterhubungan 286 desa.
- **Estimasi berlabel:** penduduk per desa 2025 (proksi bangunan OSM).
- **Ada tetapi belum cukup:** 840 fasilitas dengan koordinat, **tanpa** kapasitas, pemakaian, biaya dan jadwal (0 dari 840).
- **Kosong, butuh keputusan atau data pemilik:** katalog aturan teori, pita umur sasaran, kecepatan jalan resmi, Podes per desa, SP2020 per desa, data OPD.

Akibatnya diagnosis dan akses nyata belum bisa menghasilkan angka resmi. Alur lengkap berjalan dengan data demo sintetis berlabel illustrative.

## Fasilitas per keluarga (jumlah rekaman yang terisi)

| Keluarga | Subtipe | Inventaris | Koordinat | Kapasitas | Pemakaian | Biaya | Jadwal |
|---|---:|---:|---:|---:|---:|---:|---:|
| pendidikan | 7 | 304 | 304 | 0 | 0 | 0 | 0 |
| kesehatan | 7 | 97 | 97 | 0 | 0 | 0 | 0 |
| pasar_rakyat | 2 | 6 | 6 | 0 | 0 | 0 | 0 |
| pemerintahan | 5 | 133 | 133 | 0 | 0 | 0 | 0 |
| pelayanan_sosial | 7 | 178 | 178 | 0 | 0 | 0 | 0 |
| budaya | 5 | 30 | 30 | 0 | 0 | 0 | 0 |
| olahraga | 5 | 36 | 36 | 0 | 0 | 0 | 0 |
| keselamatan | 3 | 11 | 11 | 0 | 0 | 0 | 0 |
| kebencanaan | 2 | 4 | 4 | 0 | 0 | 0 | 0 |
| transportasi | 5 | 13 | 13 | 0 | 0 | 0 | 0 |
| utilitas | 3 | 8 | 8 | 0 | 0 | 0 | 0 |
| rth | 4 | 20 | 20 | 0 | 0 | 0 | 0 |

## Domain data

| Domain | Status | Isi | Catatan |
|---|---|---|---|
| wilayah_administrasi | lengkap | 20 kecamatan, 286 desa/kelurahan; cocok dengan geography-index, 20+286 poligon BIG dan jumlah Podes (selisih 0) | Lengkap secara isi. Lisensi poligon batas BIG: izin publikasi belum diverifikasi, hanya pemakaian lokal (diperlakukan referensi_saja); tidak boleh masuk ekspor publik sebelum pemilik memutuskan. |
| penduduk_kabupaten_2021_2025 | lengkap | 1.027.950 / 1.040.530 / 1.052.830 / 1.064.810 / 1.076.480 |  |
| penduduk_umur_kelamin_2025 | hampir_lengkap | 47 dari 48 sel; kosong: 35-39 perempuan (format ribuan ambigu) |  |
| penduduk_per_kecamatan_2025 | lengkap | 20 kecamatan, jumlah 1.076.483 |  |
| penduduk_per_desa_2025 | diestimasi | 286 desa terisi (143 sampai 22.457 jiwa); dialokasikan dari total kecamatan menurut jumlah bangunan OSM; jumlah per kecamatan sama dengan total BPS | Bukan data resmi; proksi OSM berlisensi ODbL; semua hasil turunan berlabel illustrative. Pengganti sah: Kecamatan Dalam Angka BPS setelah kontak User-Agent ditetapkan. |
| penduduk_kecamatan_2021_2024 | kosong | tidak ada di data lokal | sumber_tidak_tersedia_lokal |
| podes_jarak_akses_desa | kosong | tidak ada | perlu permohonan resmi Podes per desa |
| sp2020_per_desa | kosong | tidak ada | URL sumber belum diverifikasi pemilik |
| grid_penduduk_worldpop | kosong | tidak ada | URL sumber belum diverifikasi |
| fasilitas_inventaris_koordinat | ada_tanpa_atribut_kapasitas | 840 fasilitas di 12 keluarga (OSM/Overture via REV-C), 840 layanan |  |
| fasilitas_kapasitas_pemakaian_biaya_jadwal | kosong | 0 dari 840 untuk kapasitas, pemakaian, biaya dan jadwal | tidak ada sumber terbuka; butuh data OPD/Dapodik/EMIS/Kemenkes (permintaan resmi) |
| jaringan_jalan | ada | graf 293.656 simpul, 99,3% komponen utama, 286/286 desa terhubung | Kecepatan per kelas jalan hanya usulan (illustrative). Penyangga lintas batas tidak dapat diambil (robots). |
| bahaya_dan_lahan | belum_diverifikasi_koordinator | dilaporkan KS-13; cakupan bahaya per fasilitas = 0 pada endpoint cakupan | belum terhubung ke fasilitas |
| proyek_historis | hampir_kosong | 1 kandidat dari 6 target; 0 memenuhi syarat |  |
| katalog_teori_aturan | kosong | 0 aturan, 0 persetujuan | tidak ada sumber regulasi terbaca; butuh persetujuan pemilik |
| pita_umur_sasaran_dan_kecepatan_jalan | kosong | belum ditetapkan | keputusan pemilik |
