# SB-90 · Penelaahan independen

Penelaah meninjau SHA `8971e4b9da7c554c1db87cadfce110be9baf9d6c` pada detached worktree `.worktrees/sb-90`, secara baca-saja. Kajian memeriksa diff dari BASE_W1, perhitungan, izin, persistensi, antarmuka, dan bukti yang tersedia saat itu. [Thread penelaah](thread://agent-38a97ebee51bc963dc12545a1135f8a4)

| Dampak | Temuan | Tindakan koordinator |
|---|---|---|
| Tinggi | Ledger aktivitas yang gagal dapat memakai fallback berbeda antarmodul. | Layanan membedakan ledger lengkap yang kosong dari ledger yang gagal. NPV dan emisi yang bergantung pada aktivitas hilang menjadi kosong beralasan. Volume keruk dan indikator independen tetap dapat diperiksa. |
| Tinggi | Tahun harga masukan dapat berubah lewat label. | Layanan mematok tahun harga dari konfigurasi input. Penyimpanan dan perbandingan menolak tahun yang tidak sesuai. Konversi antartahun berada di luar fixture. |
| Tinggi | Tarif sebagai transfer ikut mengubah biaya sumber daya melalui proksi OPEX. | CBA menghitung biaya operasi dari kuantitas serta basis biaya acuan tetap yang dipatok di input. Tarif tetap memengaruhi arus finansial. |
| Sedang | Override volume aset tidak terbaca oleh inventaris. | Finance dan lingkungan memakai register efektif yang sama. Pembagian volume keruk menempatkan selisih pembulatan di tahun konstruksi terakhir. |
| Sedang | Sel distribusi bisa terulang pada skenario yang berbeda. | Rilis publik ditautkan ke sepasang ID versi proyek dan baseline yang tepat, dengan penahanan sel kecil tetap aktif. |
| Sedang | Cakupan emisi parsial tidak terbawa per baris. | Nilai emisi yang tersedia membawa kode cakupan parsial hingga UI, CSV, dan HTML. Faktor yang diperlukan tetapi hilang menghasilkan nilai kosong. |
| Sedang | Rentang nol dapat menyamarkan jalur dampak yang belum dimodelkan. | Sensitivitas bawaan melabeli kandungan lokal dan risiko pesisir sebagai jalur di luar evaluator finansial. Angka kuantil tetap bisa dihitung dari faktor yang dimodelkan. |
| Sedang | UI memerlukan dua alternatif untuk perbandingan satu baseline. | UI menerima satu opsi, sementara acceptance tetap menguji beberapa jalur sepadan. |
| Sedang | Preview dapat mematok SHA meskipun file lokal berubah. | Preview dan replay yang melaporkan SHA mengharuskan checkout bersih. Keluaran dan penyimpanan runtime tetap diabaikan Git. |
| Sedang | Izin dan metadata mitigasi tenggelam dalam narasi umum. | Kartu lingkungan membawa daftar kendala, biaya mitigasi dalam model, dan penanggung yang tersedia pada konfigurasi. |

Metrik kelayakan, risiko, dan proyeksi memakai fixture sintetis. Bentuk batas, dampak pesisir/habitat, closure rumah tangga, validasi antarwilayah, tarif dan BOQ lokal, serta komitmen dan izin proyek memerlukan bukti tersendiri. Rekonsiliasi dan bukti eksekusi SB-99 ada pada laporan acceptance.
