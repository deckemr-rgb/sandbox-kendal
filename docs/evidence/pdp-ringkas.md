# Catatan ringkas pelindungan data pribadi (UU 27 Tahun 2022)

Disusun oleh koordinator pada KS-99 (requirement.md butir 6). Ini catatan teknis, bukan nasihat hukum. Status pengendali data dan kebutuhan
penilaian dampak adalah keputusan pemilik; keduanya **belum diputuskan**.

## Jenis data yang disimpan
| Data | Isi | Mengandung data pribadi? |
|---|---|---|
| Inventaris fasilitas (`data-kendal/standar/fasilitas-*`) | nama fasilitas, koordinat, jenis, sumber, lisensi | Nama fasilitas publik (sekolah, puskesmas, dll.). Nama yang tampak seperti nama orang diberi tanda dan dikecualikan (KS-12). Tidak ada data siswa, pasien atau rumah tangga. |
| Penduduk per desa (KS-16) | jumlah, `diestimasi` | Agregat; tidak ada baris perorangan. |
| Statistik BPS, ekonomi, jaringan | angka agregat per wilayah/tahun | Tidak. |
| Run, lembar pertimbangan, tinjauan, realisasi (`kendal-v4.sqlite`) | angka agregat, status, teks alasan dan keberatan yang diketik pengguna | **Mungkin**, bila pengguna mengetik nama atau kontak di kolom teks bebas. |
| Impor proposal (`proposal-import-v4.sqlite3`) | berkas PDF/DOCX yang diunggah dan bidang yang diekstraksi | **Mungkin**, bila proposal memuat nama pengusul atau kontak. |

## Tujuan
Diagnosis wilayah dan simulasi proyek untuk bahan pertimbangan rapat perencanaan daerah. Tidak ada tujuan pemasaran atau pemantauan perorangan.

## Pengamanan yang ada (diverifikasi oleh tes)
- Kolektor memindai nilai (16 digit mirip NIK termasuk berpemisah, telepon, surel) pada respons mentah sebelum disimpan; yang cocok dibuang ke
  `karantina/` dengan status `ditolak` / `data_pribadi_terdeteksi` (KS-10, `engine/tests/data/collectors/test_kendal_v4_ks10_rev_privasi.py`).
- Layanan menolak teks alasan/tinjauan yang memuat pola data pribadi (422) dan memindai digit yang dipisah spasi, titik atau strip (KS-31).
- Peran publik (`warga`) tidak menerima hitungan di bawah ambang sel kecil, termasuk lewat ekspor JSON/CSV/HTML (KS-31).
- Akses hanya dari loopback (`127.0.0.1`); peran `X-Sandbox-Role` adalah label sesi MVP, **bukan kontrol akses**.

## Batas yang diketahui (tidak diklaim teratasi)
- Pemindai tidak mendeteksi nama, alamat atau surel yang disamarkan; berkas biner tidak dipindai oleh klien kolektor.
- Teks PDF/DOCX proposal yang diunggah tersimpan apa adanya di penyimpanan lokal.
- **Masa simpan**: `download_retention_days` bernilai `missing_input`; `retention_until` tetap `null`. Belum ada kebijakan penghapusan.
- **Jalur anonimisasi**: revisi lama tidak dianonimkan secara fisik. Penyimpanan bersifat append-only (pemicu basis data menolak ubah/hapus); anonimisasi
  memerlukan keputusan pemilik data tentang pengecualian dari sifat append-only.
- Status pengendali/prosesor data dan kebutuhan penilaian dampak pelindungan data: belum diputuskan pemilik.
