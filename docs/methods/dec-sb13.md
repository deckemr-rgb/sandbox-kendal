# SB-13 · Ekonomi wilayah dan sosial Pelabuhan Kendal

`kendal.regional.port.assess_port(context, modeled, baseline, financial, proposal)` membaca `Context`, dua hasil aktivitas SB-21, hasil `finance_for_scope` SB-12, dan versi usulan yang sama dengan kontrak Desember. Hasil berisi `metrics` berbentuk daftar MetricPoint, `diagnostics`, `period_comparison`, `sensitivity`, dan `horizons`. Kolom uang adalah string desimal IDR riil 2026. `kendal.regional.run(context)` tetap melayani kontrak v1.

## Ruang lingkup dan bukti

- Angka makro dan fiskal FS berlaku untuk kasus rencana S-B dengan ketiga fase pada cabang −12 atau −14 LWS. Adaptor mencocokkan ID kasus, kedalaman, jadwal fase, kalender, basis harga, paket SB-21, tonase/TEU tahunan, dan pembanding tanpa fase. Awalan program, perubahan form atau geometri, guncangan dan asumsi yang diubah memerlukan model ekonomi yang sesuai. Keluaran yang bergantung pada angka program penuh menjadi null dengan kode alasan.
- SB-12 memasok bukti SHA-256 `atlas_economic`. Adaptor membaca berkas FS `keluaran/ekonomi-kelembagaan.json` melalui root host `SANDBOX_FS_ROOT`, sama dengan root koordinator. Berkas harus cocok byte dengan hash Atlas yang sudah dipatok SB-12. Path harus tetap di bawah root yang diizinkan. Fiskal tahunan memakai data yang sudah dibaca dan dipatok SB-12 sehingga hilangnya salinan FS hanya menahan agregat makro. Sumber, hash, locator pola JSON, dan basis tanggal model dicatat di diagnostik. Paket ini bertanggal model 1 Desember 2026 dan merupakan konteks proyek lokal.
- SB-13 meneruskan hasil turunan sebagai `illustrative` dengan `diagnostics.access = "local_only"`. Keluaran menyimpan agregat dan provenance; isi file asli, path host dan baris mentah ledger tetap di host. Koordinator dan SB-22 perlu mematuhi ruang lingkup pemakaian lokal saat menyimpan, memutar ulang atau mengekspor hasil.
- Model makro FS menggunakan BPS IRIO 2016 dan proksi pangsa sektor PDRB untuk Kendal. Rasio NTB terhadap denominator PDRB memakai ADHB 2025 sesuai pelaporan FS. Rasio untuk periode beberapa tahun membandingkan NTB kumulatif periode itu dengan satu tahun PDRB rujukan. Deret PDRB ADHK di dashboard memiliki basis berbeda. Estimasi ini perlu verifikasi pengadaan, pekerja dan perdagangan untuk dipakai sebagai hasil kajian resmi.

## Rekonsiliasi K08

| Bagian | Hasil yang tersedia | Batas bukti |
| --- | --- | --- |
| Tipe I | Agregat periode FS untuk output langsung, tidak langsung, bruto dan neto, NTB, serta kompensasi tenaga kerja. Selisih dihitung dari model dengan/tanpa program lalu diperiksa terhadap selisih terbit. Agregat uang dari tabel makro dikonversi dari miliar ke IDR. | Periode FS mencakup jendela konstruksi, potongan kalender, dan total yang tumpang tindih. Pilih satu periode sesuai definisi. Seri tahunan dampak, rekalkulasi I-O untuk kasus baru, dan induced dengan closure rumah tangga tervalidasi masih memerlukan bukti. |
| Geografi | Jawa Tengah adalah subtotal NTB, Kendal adalah proksi pangsa sektoral, dan sisa Jateng adalah selisih keduanya. Seluruh NTB proksi Kendal masuk residu subkabupaten. Output limpahan di luar Jateng memiliki indikator tersendiri. | Bobot desa dan kecamatan, lokasi tenaga kerja dan pemasok, serta impor antardaerah/luar negeri belum terverifikasi. Limpahan output dan kebocoran belanja mengukur hal yang berbeda. |
| Kargo | Jumlah yang dialihkan dihitung per tahun, satuan dan potongan kargo yang sama dari dua ledger. Pembagian PH2/PH3 dijumlahkan satu kali. Penurunan rute dipasangkan hanya sampai perubahan muatan Kendal. Rute Jateng di luar Kendal dan luar Jateng terpisah, dengan residu bertanda dan besaran absolut residu. | Rute yang kurang bukti masuk residu. Ton dan TEU memiliki denominator berbeda. Tarif/biaya untuk mengubah perpindahan fisik menjadi nilai ekonomi belum terverifikasi. |
| Tenaga kerja | FTE-tahun regional berdasarkan rasio output/tenaga kerja FS tersedia sebagai proksi periode. Periode konstruksi pertama memiliki proksi konstruksi. Jendela murni operasi dapat menampilkan rerata tahunan pekerjaan regional yang tersirat. | Konstruksi dan operasi tumpang tindih pada jendela tahap berikutnya. Stok FTE operator per tahun, domisili, keterampilan dan target rekrutmen membutuhkan jadwal tenaga kerja. Horizon melaporkan stok FTE pada akhir jendela hanya bila tersedia. |
| Dana dan pemasok | Belanja publik alternatif tersedia pada periode terbit dan sudah tercakup pada pembanding FS. Belanja pengadaan belum memiliki atribusi pemasok yang sepadan. CAPEX riil dari SB-12 ditampilkan sebagai pagu proyek dan fase. | Tahun penggunaan alternatif dana publik, denominator pengadaan lokal, dan kebocoran pembelian memerlukan jadwal serta klasifikasi pembelian. Angka alternatif periode mengukur belanja alternatif; dampak output alternatif yang terisolasi masih kosong. |
| Fiskal | Total penerimaan, pajak operator yang dimodelkan untuk pemerintah pusat, fee konsesi dengan penerima yang belum terkonfirmasi, sisa penerima, belanja publik, dan neraca fiskal riil tahunan. Nilai dibaca dalam IDR dari SB-12 dan berada pada perspektif fiskal proyek. | PAD dan PNBP terkonfirmasi tetap kosong. Penerimaan fiskal, NTB, belanja pemasok dan manfaat CBA memiliki rekening yang berbeda. |
| Penerima sosial | Diagnostik `incidence` menampilkan indikator, status dan pihak terkait untuk pekerja, pemasok, pelanggan, warga pesisir, nelayan, pengguna jalan, UMKM dan fiskal. | Besaran sosial per kelompok memerlukan data pembanding, sampel, izin dan geografi yang sesuai. |

Uji ketahanan regional menampilkan NTB FS untuk skenario kandungan lokal rendah, tengah dan tinggi pada periode yang sama. Tiga nilai itu adalah skenario FS yang dilaporkan, sehingga urutan nilainya mengikuti hasil. Ringkasan 5/10/20/30 tahun berjangkar operasi PH1 dan menggunakan nilai tahunan yang tercakup. Jendela tanpa seri tahunan yang sepadan tetap kosong.

## Verifikasi lokal

Gunakan PowerShell pada worktree SB-13 dan lingkungan bersama di E:. Tes lokal memeriksa kedua kedalaman, awalan PH1–PH2, kasus dengan guncangan permintaan, hash salinan FS/Atlas, NTB dan geografi, fiskal tahunan, serta residu kargo. Toleransi rekonsiliasi keluaran uang memakai batas yang lebih besar antara Rp0,01 dan 1e−9 relatif. Jangkar I-O sintetis memeriksa matriks 2×2, output langsung/tidak langsung dan NTB. Log pengujian lokal menggunakan status dan pengenal pemeriksaan.

~~~powershell
. ./scripts/enter-env.ps1
$env:SANDBOX_RUNTIME_DIR = Join-Path $PWD '.runtime/sb13-final'
$env:SB13_VERIFY_LOCAL = '1'
& E:/sandbox-kendal/.venv/Scripts/python.exe -m pytest -q --tb=no -o cache_dir=.cache/py/pytest-sb13 --basetemp=.tmp/sb13-verification engine/tests tests/service tests/acceptance
~~~
