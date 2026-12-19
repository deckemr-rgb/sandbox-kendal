# Pencocokan data GitHub Atlas Kendal dengan data Ruang simulasi

Tanggal: 13 Des 2026. Sumber yang dicocokkan: `https://github.com/deckemr-rgb/Kendal-` (cabang `main`, komit `0a8a81f1`, klon dangkal hanya-baca).
Pembanding: data yang dipakai simulasi (`data-kendal/standar/statistik/statistik-ecf8536551f68fd5`, `web/public/data/permainan/dunia-kendal.v1.json`, `mesin/parameter-ekonomi-daerah.ts`).
Hasil mesin (angka dan uji): `data-github-kendal/laporan/pencocokan.json`. Paket data hasil ambilan: `data-github-kendal/` (lihat README di sana).

## Ringkasan

1. **GitHub tidak memuat "semua data lengkap".** Repo `main` berisi kode, aset publik, dan angka *kurasi* (111 nilai, 258 titik deret, 216 sel PDRB sektor). Berkas mentah BPS (XLSX/CSV/PDF, folder `data/sumber`) **tidak ada di GitHub**; adanya di klon lokal `C:\Users\LENOVO\atlas-ekonomi-kendal` (705 berkas, ±0,5 GB; klon itu lebih maju 82 komit dari GitHub dan tertinggal 1).
2. **Yang tumpang-tindih dengan simulasi cocok semua.** Batas desa/kecamatan dan proyeksi penduduk berkas-sama (sha256 identik): hulu data simulasi memang Atlas ini. PDRB 2025, PAD 2024/2025, jumlah pelaku usaha dan tenant KEK sama dengan parameter mesin. Satu-satunya selisih: penduduk 2025 (1.076.483 vs 1.076.480; pembulatan "ribu").
3. **Data baru yang berguna jadi basis awal:** PDRB 17 sektor 2020–2025 (Kendal + Jateng), UMK 2015–2027, TPT/TPAK, kemiskinan, IPM, Gini, investasi 2022–2026, KEK (kumulatif, tenaga kerja, ekspor, harga lahan), kredit, target PAD 2026, Indeks Desa, IKLH. Semuanya sudah diambil ke paket `data-github-kendal/` (746 rekaman) dengan sumber, halaman, label, dan status.
4. **Bolong terbesar:** 19 dari 70 indikator di kamus repo tidak ada nilainya (produksi perikanan, harga bahan pokok, koperasi, jalan mantap, kapasitas GI, neraca air, luas rob, dana desa, ekspor/impor kabupaten, dll.), dan tidak ada data per kecamatan/desa resmi. Itulah data yang dibutuhkan templat pelabuhan, pasar rakyat, jalan, air bersih, dan kawasan industri; ada di arsip lokal, bukan di GitHub.
5. **Penilaian kualitas:** semua uji silang internal repo lulus (17 sektor = total, 4 triwulan = tahunan, pertumbuhan turunan = pertumbuhan tercatat), dan dua agen pembaca PDF menemukan angka PDRB 2021–2025 (90 sel) serta penduduk sama dengan publikasi BPS. Dari 43 angka sosial yang dicek ke buku Dalam Angka 2026: 19 cocok, 2 berbeda kecil (PAD 2025 Rp474.941; penduduk 3 jiwa), 22 tidak dimuat buku itu. Ada beberapa hal yang harus dijaga saat memakainya (bagian 4).

## 1. Isi GitHub dan yang tidak ada

| | GitHub `main` (komit 6 Des 2026) | Klon lokal pemilik |
|---|---|---|
| Berkas | 500 berkas, ±14,4 MB (kode TS/Go, aset peta, angka kurasi) | 1.652 berkas dilacak git + PDF yang di-ignore |
| Data statistik mentah (`data/sumber/`) | **tidak ada** | 705 berkas, ±0,5 GB; 558 dilacak git, sisanya PDF yang di-ignore (data-2026: sosial-desa 83, satudata 167, sektor-primer 57, fiskal 60, industri-umkm 47, investasi 39, konektivitas 27, lahan-lingkungan 25, tenagakerja 31, bps-2026 23, dst.) |
| Angka kurasi/turunan | ada: `src/data/kurasi/*`, `data/turunan/*` | sama |
| Posisi | `origin/main` = `0a8a81f` ("Terbitkan kode dan aset publik") | `main` lokal: 82 komit di depan, 1 di belakang |

Akibatnya data per kecamatan dan per desa dari BPS/Dukcapil/Dinas **tidak bisa diambil dari GitHub**. Repo juga tidak punya satu pun berkas penduduk per desa resmi.

## 2. Hasil pencocokan

### 2.1 Berkas yang sama persis (sha256)

| Berkas simulasi | Berkas repo | Ukuran | Hasil |
|---|---|---|---|
| `big-batas-kendal-desa.geojson` | `public/data/kendal-desa.geojson` | 473.431 B | identik |
| `big-batas-kendal-kecamatan.geojson` | `public/data/kendal-kecamatan.geojson` | 237.711 B | identik |
| `atlas-penduduk-proyeksi-sp2020.json` | `data/turunan/seri-panjang/penduduk.json` | 5.992 B | identik |

Artinya data simulasi dan repo berasal dari hulu yang sama, jadi kecocokan di sini **bukan konfirmasi independen**.

### 2.2 Wilayah

- 286 desa/kelurahan (266 desa + 20 kelurahan) dan 20 kecamatan: nama, jenis, dan kode `33.24.xx.xxxx` sama persis (kode di `titik-desa.json` repo = kode simulasi, 286 dari 286).
- 14 nama desa kembar antar kecamatan (Bangunsari, Gondang, Kalirejo, Kumpulrejo, Margosari, Peron, Pucangrejo, Puguh, Purwokerto, Purwosari, Rejosari, Sukodadi, Tamanrejo, Wonosari). **Kunci harus kode, bukan nama.**

### 2.3 Penduduk

| Ukuran | Simulasi | Repo | Catatan |
|---|---|---|---|
| Proyeksi SP2020 kabupaten 2020–2035 (16 tahun) | 16 nilai | 16 nilai | identik |
| Penduduk 2025 | 1.076.483 (KDA 2026) | 1.076.480 (proyeksi SP2020) | beda 3 jiwa: tabel SP2020 ditulis dalam ribu dua desimal |
| Penduduk menurut Dukcapil, semester I 2026 | tidak dipakai | 1.097.256 | **+9.446 (+0,87%)** di atas proyeksi BPS 2026 (1.087.810): definisi berbeda; simulasi tetap memakai BPS |
| Penduduk per desa | 286 desa, total 1.076.483, status *illustrative* (alokasi proksi bangunan OSM) | tidak ada | tidak ada pembanding resmi di GitHub |

### 2.4 Parameter ekonomi mesin vs repo

| Parameter | Mesin | Repo | Hasil |
|---|---|---|---|
| PDRB ADHB 2025 | Rp64.590,80 miliar | Rp64.590,80 miliar | sama |
| PAD 2025 | Rp701.763.982 ribu (KDA 2026) | Rp701.763.507.059 (LKPD auditan) | beda Rp475 ribu (0,00007%) |
| PAD 2024 | Rp517.108.168 ribu | Rp517.108.168.048 | sama (pembulatan ribu) |
| Pelaku usaha KEK | 144 | 144 | sama |
| Tenant KEK beroperasi / konstruksi / perencanaan | 69 / 27 / 48 | 69 / 27 / 48 | sama (KIJA slide 17) |
| Harga lahan industri KEK | Rp1,95–2,0 juta/m² (Apr 2026) | Rp1,93 juta/m² (Jan–Sep 2026), Rp2,09 juta/m² (TW III 2026) | konsisten (periode beda) |
| Penduduk 2025 | 1.076.483 | 1.076.480 | beda 3 jiwa |

**Parameter mesin yang tidak ada pembandingnya di repo:** pajak daerah (368,06 miliar) dan retribusi (30,77 miliar) per komponen, rasio pajak/retribusi terhadap PDRB, pengganda I-O Jawa Tengah 2016, Susenas belanja per kapita dan pangsa ritel, kontribusi KEK 24,33% PDRB, pekerja Sakernas Agustus 2025 (617.731). Repo hanya memuat PAD total dan pekerja 2026 (619.043, sementara).

### 2.5 Fasilitas (lapisan tema repo vs 840 fasilitas simulasi)

- Puskesmas Boja 1: ada di simulasi (jarak 0 m).
- 5 sekolah/perguruan tinggi lapisan "talenta": 4 sama persis; **Stekom Kaliwungu tidak ada** di simulasi.
- 10 titik lapisan "primer" (5 TPI dan 5 lokasi umum/wisata): hanya 3 punya padanan terdekat yang masuk akal (TPI Tawang ↔ Pelabuhan Perikanan Pantai Tawang, 158 m: satu kompleks tetapi bukan objek yang sama; Kalibodri ↔ Stasiun Kalibodri, 26 m; Alun-alun Sukorejo ↔ Alun-Alun Bunderan Sukorejo, 18 m). **Tidak ada di simulasi:** TPI Sendangsikucing, TPI Tanggulmalang, TPI Bandengan, TPI Karangsari (empat TPI, relevan untuk proyek pelabuhan perikanan), serta Sokolangit Ekowisata, Gua Jepang, dan Stunning Sunrise Viewpoint.

### 2.6 Verifikasi terhadap PDF BPS yang saya punya

Dua agen membaca PDF BPS yang sudah ada di `data-kendal/mentah/statistik/2026-12-11/` dan mencocokkan angka repo (tanpa menjalankan kode repo). Hasil agen saya cek ulang dari berkas JSON-nya.

**Buku "Kabupaten Kendal Dalam Angka 2026" (angka sosial, ketenagakerjaan, fiskal): 43 pasangan angka-periode diperiksa → 19 cocok, 2 berbeda, 22 tidak ditemukan di PDF.** "Tidak ditemukan" berarti angkanya memang tidak dimuat buku itu, bukan berarti angka repo salah.

| Hasil | Angka |
|---|---|
| Cocok persis | IPM 2021–2025 (Tabel 13.4, hlm. 468); kemiskinan persentase 2020–2025 dan jumlah miskin Mar 2025 83.730 (Tabel 4.4.1); TPT 2023–2025 (Tabel 13.6); TPAK 2020 dan 2021 (hanya dari grafik, bukan tabel); PAD 2024; investasi 2025 Rp15.857.395.876.091 |
| Berbeda | PAD 2025: repo Rp701.763.507.059 (LKPD auditan) vs buku Rp701.763.982.000 (Tabel 2.4.1), selisih Rp474.941, jauh di atas ketelitian cetak; empat komponen PAD di buku menjumlah tepat, jadi buku konsisten sendiri dan penyebabnya (versi realisasi BPKAD vs LKPD) belum teruji. Penduduk 2025: repo 1.076.480 vs buku 1.076.483 (pembulatan "ribu", bukan konflik) |
| Tidak ada di buku | UMK 2021–2026, Gini 2024–2025, IBS 2022/2024, investasi 2022–2024, TPT 2019–2022, TPAK 2019, IPM 2020; garis kemiskinan/P1/P2 hanya untuk Mar 2026 (di luar cakupan buku) |

Catatan penting dari agen: **Tabel 4.4.5 (hlm. 223) salah cetak** (kolom 2024 mengulang 2023, kolom 2025 memuat angka 2024); IPM 2024 = 74,34 dan 2025 = 75,07 dari Tabel 13.4, Statistik Kunci, dan infografik, sama dengan repo. Jangan memakai Tabel 4.4.5 sebagai rujukan. Saran praktis: untuk PAD 2025 simulasi tetap boleh memakai angka KDA 2026 (sama dengan parameter mesin); selisihnya diabaikan (0,00007%) tetapi dicatat.

**PDRB: terhadap "PDRB Kabupaten Kendal menurut Pengeluaran 2021–2025" dan Tabel 12.x buku Dalam Angka 2026 (15 objek target).**

| Hasil | Angka |
|---|---|
| Cocok persis | **90 sel** PDRB ADHK 2010 (17 lapangan usaha + total × 2021–2025): 0 sel berbeda; total ADHK 2021–2025 (31.632,28 → 40.192,08); ADHB 2025 Rp64.590,80 miliar ("sangat sementara") dan ADHB 2024 Rp58.855,38 miliar; pertumbuhan 2021–2025 (3,89; 5,68; 5,56; 5,47; 7,99); pertumbuhan PMTB 2025 20,35%; PDRB per kapita 2025 Rp60,00 juta; penduduk 2021–2025 |
| Tidak tercetak di PDF | Kolom **2020** (total 30.449,02 dan 17 sektor): tidak dapat dicocokkan langsung; hanya konsisten dengan laju 2021 yang tercetak (18 dari 18 baris) |
| Selisih kecil di luar target | PDRB per kapita 2024: PDF Rp55,27 juta, repo Rp55,26 juta (di berkas pembanding, tidak masuk paket); pertumbuhan 2024: buku Dalam Angka mencetak 5,47 di tiga tempat tetapi **5,42** di Tabel 13.2 (hlm. 464); 5,47 dipakai repo dan PDF PDRB; laju 2020 dari total 2019 repo −1,49%, PDF mencetak −1,51% |

Dua temuan: (1) lompatan sektor H (487,53 → 891,69) dan I (1.125,18 → 1.335,76) pada 2022 **memang tercetak di PDF**, jadi bukan salah salin repo; apakah itu patahan seri BPS tidak dapat dipastikan dari kedua PDF; (2) buku Dalam Angka tidak konsisten sendiri untuk pertumbuhan 2024 (5,47 vs 5,42), sehingga angka 2024 sebaiknya ditandai punya dua versi.

Batasan: repo mengutip publikasi PDRB rilis 6 April 2026 yang direvisi 16 September 2026; edisi revisi itu tidak ada di komputer ini, jadi kecocokan membuktikan repo sama dengan PDF April 2026 dan buku Dalam Angka 2026, bukan dengan angka sesudah revisi September.

Cakupan verifikasi: **angka PDRB 2021–2025 (90 sel) dan penduduk terbukti sama dengan publikasi BPS**; deret 2010–2019, UMK, Gini, IBS, investasi 2022–2024, dan seluruh angka KEK/kredit/harga lahan **tidak** dapat diverifikasi dari dua PDF ini (berarti hanya seaman label sumbernya).

### 2.7 Uji silang internal data repo (semua lulus)

| Uji | Hasil |
|---|---|
| 17 lapangan usaha = total, Kendal & Jateng 2020–2025 (12 uji) | selisih terbesar 0,02 miliar (pembulatan) |
| 4 triwulan ADHK pengeluaran = total tahunan 2022–2025 | selisih ≤ 0,01 miliar |
| Pertumbuhan 2024/2025 turunan dari total vs angka kurasi | 5,47% / 7,99% sama |
| PDRB ADHK 2025 kurasi vs deret sektor | 40.192,08 miliar sama |
| UMK 2026 kurasi vs deret UMK | Rp2.992.994 sama |
| Indeks Desa 2025: 62+136+67+1 | 266 desa dinilai, sama |
| Pertumbuhan Jateng 2025 ("Olahan" tanpa rumus tertulis) | saya hitung ulang dari deret: 5,37%, sama |

## 3. Data baru yang bisa jadi basis (sudah ada di paket `data-github-kendal`)

| Kelompok | Isi (periode) | Label/status | Berguna untuk |
|---|---|---|---|
| PDRB sektoral | ADHK 2010 per 17 lapangan usaha, Kendal & Jateng, 2020–2025; Kendal 2010–2019 | resmi; 2024 sementara, 2025 sangat sementara | laju dasar per sektor, bobot sektor logistik/ritel, ekonomi proyek |
| PDRB triwulan | ADHK pengeluaran 2022-T1…2026-T2; ADHB 2026-T1/T2; pertumbuhan 2026-T1 7,86%, T2 8,57% (peringkat 1 Jateng) | resmi-sementara | tren terbaru, lintasan dasar |
| Ketenagakerjaan | pekerja 2026 619.043 (industri 204.781 = 33,1%); TPT 2022–2026 (7,34 → 3,99%); TPAK 75,15% | resmi/sementara | daya serap kerja, dampak sosial |
| Upah | UMK 2015–2027 (2026 Rp2.992.994; 2027 Rp3.489.893, +16,6%); pembanding Semarang/Bekasi/Karawang | resmi; pembanding berita | upah pekerja proyek, daya beli |
| Kemiskinan dan IPM | miskin 2015–2026 (2026: 8,07%, 80.820 jiwa, garis Rp585.275); Gini 0,378 (2024) dan 0,335 (2025); IPM 2010–2026 (75,60) | resmi; Gini sementara | indikator kesejahteraan pada kartu dampak |
| Investasi | realisasi 2022–2025 (Rp5,2 → Rp15,9 triliun); Jan–Sep 2026 Rp13,6 triliun (+43,96%), peringkat 1 Jateng | resmi | kalibrasi proyek swasta |
| KEK Kendal | kumulatif Rp107,4 triliun; 2026 Jan–Sep Rp8,52 triliun; 144 pelaku usaha; tenaga kerja baru 27.415; ekspor USD 1,2 miliar (Jan–Sep 2026); harga lahan Rp1,93–2,09 juta/m² | **korporasi** (harga lahan: olahan Atlas dari laporan korporasi), belum diverifikasi independen | pelabuhan (kargo KEK), kawasan industri |
| Fiskal | PAD 2024–2025 (+35,7%), target PAD 2026 Rp800,24 miliar; 10 tahun WTP; kredit Rp21,04 triliun (+36,3%), kredit investasi +105,2% | resmi | pajak/retribusi, kapasitas fiskal |
| Industri | IBS 89 (2022) → 113 (2024) | resmi | kawasan industri |
| Lahan | zona industri RDTR 5.061,63 ha (4 RDTR), RDTR Kaliwungu 2.543,95 ha, RTRW 4.557 ha | resmi | kawasan industri |
| Desa dan lingkungan | Indeks Desa 2025 (62/136/67/1); IKLH 2024 57,51 → 2025 69,17; kesiapan infrastruktur 0,909 | resmi; kajian | dampak desa |

## 4. Hal yang harus dijaga saat memakai

1. **Label.** Dari 111 nilai kurasi: Resmi 50, Resmi-sementara 23, Olahan 21, Korporasi 10, Media 5, Kajian 2. Angka KEK (korporasi) dan UMK pembanding (media) tidak boleh diperlakukan sebagai statistik resmi. Dua nilai ditandai repo sendiri *belum diperiksa*: TPT nasional Agustus 2026 (4,75%) dan target IKLH 2025.
2. **Patahan seri.** Sektor Transportasi dan Pergudangan (H) melompat +82,9% pada 2022 (Jawa Tengah +73,0%) dan Akomodasi/Makan Minum (I) +18,7%. Pola sama di Jawa Tengah dan jumlah 17 sektor tetap sama dengan total, dan angka yang sama tercetak di publikasi BPS (lihat 2.6), jadi bukan salah salin; kemungkinan besar patahan seri, tetapi itu belum dapat dipastikan. **Jangan menghitung laju pertumbuhan sektor H/I melewati 2021→2022.**
3. **Kemiskinan.** Jumlah miskin ÷ persentase menyiratkan penduduk dasar 996.786 (Mar 2025) dan 1.001.487 (Mar 2026), sekitar 7,4–7,9% **di bawah** proyeksi SP2020 pada tahun yang sama. Pakai jumlah jiwa miskin langsung; jangan mengalikan persen dengan proyeksi penduduk.
4. **Sambungan rilis 2019→2020.** PDRB ADHK turun 1,49% (30.908,49 → 30.449,02 miliar). Deret 2010–2019 dan angka 2020 berasal dari rilis BPS yang berbeda, jadi tidak bisa dipastikan dari repo apakah itu kontraksi nyata atau selisih revisi antar-rilis; tiap titik membawa sumber dan halamannya untuk dicek.
5. **Angka 2025 berstatus "sangat sementara".** Pertumbuhan Kendal 7,99% (2025) didorong lonjakan industri pengolahan (+8,9%, setelah +4,5% pada 2024; Jawa Tengah 2025 hanya +4,1%). Untuk laju dasar jangka panjang, pakai rentang 2021–2024 (3,9–5,7%, rata-rata ≈5,2%) dengan 2025 sebagai batas atas, bukan satu titik.
6. **Lisensi.** Satu berkas PNG di Satu Data Kendal tidak menetapkan lisensi (perlu izin); geometri turunan OSM/Overture berlisensi ODbL (atribusi dan berbagi-serupa). Angka BPS: publikasi resmi, rujukan luring.
7. **Berkas mentah tidak ikut.** Setiap nilai kurasi membawa sha256 berkas mentah (bila ada) sehingga bisa dicek ke klon lokal, tetapi isinya tidak ada di GitHub.

## 5. Usulan langkah berikutnya

1. **Ambil juga data BPS dan sejenisnya dari arsip lokal** `C:\Users\LENOVO\atlas-ekonomi-kendal\data\sumber` (hanya baca): per kecamatan/desa (penduduk Dukcapil per desa menggantikan alokasi OSM, Indeks Desa, Dana Desa), produksi perikanan, harga bahan pokok, koperasi, jalan mantap, kapasitas gardu induk, neraca air, luas rob. Itu yang menutup 19 indikator kosong dan mengisi templat pelabuhan, pasar rakyat, jalan, air bersih, dan kawasan industri.
2. **Sambungkan paket ini ke mesin** sebagai parameter bersumber: UMK (upah), PDRB sektor ADHK (laju dasar), target PAD 2026, TPT/kemiskinan/IPM (dampak sosial), harga lahan dan ekspor kawasan (kalibrasi). Dilakukan setelah sesi yang sedang membangun dan menguji kartu keputusan selesai, supaya berkas mesin tidak berubah di tengah pengujian.
3. **Tambahkan 4 TPI** (Sendangsikucing, Tanggulmalang, Bandengan, Karangsari) dan Stekom Kaliwungu ke fasilitas dunia.

## Lampiran: cara mengulang

```powershell
python -I scripts/bangun-data-github-kendal.py --klon <folder klon> --komit 0a8a81f1f9d9013113d838daa452e425a530ce24 --keluar data-github-kendal --tanggal 2026-12-13
python -I scripts/cocokkan-data-github-kendal.py --klon <folder klon> --paket data-github-kendal --keluar data-github-kendal/laporan
.venv\Scripts\python.exe -m pytest tests/permainan/test_data_github_kendal.py -q
```

Paket: id `statistik-github-5980c02fe1f1edbd`, 746 rekaman. Tidak ada kode dari repo yang dijalankan; angka tidak diketik tangan.
