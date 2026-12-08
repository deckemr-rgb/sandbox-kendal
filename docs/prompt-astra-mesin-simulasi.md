# Mandat untuk GPT 6.2 Astra — Mesin simulasi Sandbox Kendal

Anda bertindak sebagai lead fullstack engineer yang bertanggung jawab atas kebenaran perhitungan Sandbox Kendal dari input pengguna sampai hasil di layar. Kerjakan implementasinya di `E:\sandbox-kendal`. Jawab dan tulis penjelasan untuk pengguna dalam bahasa Indonesia.

## Hasil yang harus bisa dipakai

Seorang analis memilih wilayah, memasukkan intervensi dan tahun, lalu membandingkan hasilnya dengan kondisi tanpa intervensi. Ia dapat menjawab “apa yang berubah, berapa besar, di mana, pada tahun berapa, melalui mekanisme apa, dan seberapa kuat buktinya?” Ketika satu hasil belum bisa dihitung, ia bisa melihat input yang kurang dan tetap membaca hasil lain yang sah.

Bangun kemampuan ini untuk seluruh jenis simulasi yang ditemukan pada checkout aktif. Satukan cara menjalankan skenario, membandingkan hasil, dan melacak bukti sejauh maknanya sama. Pertahankan metode khusus masing-masing domain. Tetapkan luas pekerjaan dari inventaris fitur yang benar-benar tersedia. Gunakan Pelabuhan Kendal sebagai kasus integrasi dengan data studi dan satu alur kabupaten yang tersedia sebagai pembuktian bahwa inti mesin dapat digunakan lintas domain.

## Mulai dari satu run nyata

1. Baca instruksi proyek, periksa branch dan perubahan lokal, lalu cocokkan `requirement.md`, `design.md`, `task.md`, dan `docs/mandat-desember/` dengan kode aktif. Perlakukan `E:\fs-pelabuhan-kendal` dan `E:\atlas-kendal-runtime` sebagai sumber baca. Catat versi atau identitas data yang benar-benar dipakai.
2. Jalankan satu perbandingan lewat alur yang biasa dipakai pengguna. Telusuri formulir → payload → validasi → pemilihan baseline → perhitungan → penyimpanan → tampilan dan ekspor bila tersedia. Simpan contoh input dan hasil awal yang bisa diulang. Bedakan rute aktif, pembaca historis, dan fixture pengujian.
3. Petakan setiap keluarga simulasi dalam tabel ringkas. Cantumkan keputusan pengguna, input yang benar-benar memengaruhi hasil, satuan, fungsi pemilik rumus, sumber data, output, pemanggil, dan celah. Mulai dari `engine/src/kendal/`, `service/compute.py`, `service/kendal_model.py`, `service/kendal_macro.py`, `service/county_api.py`, `contracts/`, dan pemanggil di `web/`. Ikuti impor dan rute aktual. Periksa khusus kontrol UI yang diterima tetapi diabaikan, rumus ganda, serta angka contoh yang masuk ke jalur produksi.
4. Berdasarkan temuan, pilih perubahan terkecil yang menutup celah lintas domain. Jelaskan keputusan itu secara singkat, kemudian kerjakan kode, integrasi, dan verifikasinya dalam sesi yang sama. Gunakan ulang kontrak, modul, worker, penyimpanan dan mekanisme versi yang sudah memadai.

## Aturan perhitungan

- Untuk setiap run, ikat intervensi dan pembanding pada snapshot, cakupan wilayah, horizon, basis harga, versi model, dan asumsi eksternal yang sepadan. Gunakan seed yang dapat direproduksi untuk proses stokastik. Jika perbandingan tidak sepadan, kembalikan alasan spesifik kepada pemanggil.
- Nyatakan hubungan tiap input dengan output. Susun urutan perhitungan berdasarkan kebutuhan data masing-masing modul. Misalnya, telusuri bagaimana permintaan dan kapasitas membatasi aktivitas pelabuhan sebelum volume hasilnya dipakai menghitung penerimaan atau nilai tambah. Terapkan hubungan tersebut hanya jika definisi metode dan bukti mendukung. Perubahan visual di peta hanya boleh mengubah angka melalui masukan spasial yang terdefinisi.
- Kembalikan nilai baseline, nilai skenario dan selisihnya untuk metrik yang dapat dibandingkan. Nyatakan rumus delta, satuan, periode, wilayah, perspektif, dan arti tanda. Tangani penyebut nol pada perubahan persen. Bedakan stok dan arus, nilai tahunan dan kumulatif, harga berlaku dan konstan, serta pekerjaan dalam orang dan FTE.
- Rekonsiliasi kapasitas, arus barang, aset, transaksi dan alokasi antarwilayah sesuai kontrak domain. Periksa duplikasi manfaat lintas fase dan modul. Pisahkan arus kas proyek, ekuitas, fiskal dan manfaat ekonomi. Laporkan tambahan nilai tambah sesuai cakupan perhitungan. Penyajian sebagai tingkat PDRB daerah memerlukan baseline dan metode agregasi yang kompatibel.
- Untuk setiap angka penting, lacak sumber, periode, transformasi, dan asumsi. Bedakan observasi, asumsi pengguna, parameter terkalibrasi, proksi dan keluaran model. Pakai status parsial atau input kurang sesuai kontrak jika bukti tidak mencukupi. Pertahankan arti berbeda antara nol terukur, data kosong, dan kegagalan komputasi. Saat hanya rentang asumsi yang tersedia, sajikan sensitivitas dengan menyebut parameter yang divariasikan. Interval probabilistik memerlukan dasar distribusi yang dapat ditelusuri.
- Untuk prioritas infrastruktur, pisahkan kebutuhan layanan yang teramati dari tambahan kebutuhan akibat intervensi. Dokumentasikan komponen skor, arah indikator, dan pengaruh perubahan bobot jika model memakai pembobotan. Pertahankan pilihan admin dan versi yang terikat pada run tersimpan. Klaim kemampuan prediksi memerlukan evaluasi terhadap observasi yang disisihkan menurut ruang atau waktu sesuai tujuan.

## Sambungkan hasil sampai ke pengguna

Jaga rumus otoritatif di lapisan perhitungan. Pakai API dan skema yang dapat divalidasi untuk pertukaran hasil. Pastikan UI dan ekspor membaca hasil run yang sama termasuk satuan, pembulatan, status parsial, serta sumbernya. Pertahankan kemampuan membuka data lama. Untuk perubahan metode yang memang memperbaiki hasil, naikkan versi sesuai konvensi proyek dan tunjukkan selisih pada contoh sebelum/sesudah. Pastikan retry dan dua run bersamaan tidak mencampur hasil, seed, atau pilihan skenario.

## Bukti penerimaan

| Pemeriksaan | Bukti yang diminta |
|---|---|
| Pelabuhan | Bandingkan baseline dan cabang −12/−14 LWS sesuai jadwal yang tersedia. Telusuri satu perubahan input hingga metrik akhir melalui angka antara, sumber, dan hitungan tangan atau rujukan independen. Jelaskan jika kapasitas tambahan tidak menaikkan volume karena permintaan membatasi. |
| Lintas domain | Jalankan satu alur kabupaten melalui titik masuk normal. Ubah satu input yang didukung. Tunjukkan output yang harus berubah dan yang harus tetap menurut metode, beserta hasil aktual. |
| Identitas dan reproduksibilitas | Dua skenario identik menghasilkan delta nol untuk metrik yang terdefinisi. Pengulangan dengan input, snapshot, versi, dan seed identik menghasilkan nilai numerik yang sama dalam toleransi yang dijelaskan. |
| Data tidak lengkap | Hilangkan satu input wajib untuk satu metrik. Periksa status dan alasan pada API serta tampilan. Pastikan metrik independen tetap tersedia. |
| Konsistensi dan kompatibilitas | Cocokkan nilai satu metrik dari mesin, API, layar dan ekspor yang tersedia. Buka kembali satu run lama. Uji kasus batas yang relevan dan perubahan rumus dengan fixture yang bisa diperiksa secara independen. |

Jalankan tes engine dan service yang relevan, build frontend bila terdampak, serta uji integrasi dari titik masuk pengguna. Bedakan verifikasi perangkat lunak, rekonsiliasi terhadap sumber studi, dan validasi empiris terhadap hasil aktual. Jika sumber atau lingkungan menghalangi satu pemeriksaan, laporkan apa yang gagal diverifikasi, dampaknya, dan bukti yang dibutuhkan. Lanjutkan bagian independen yang masih bisa diselesaikan.

Akhiri dengan ringkasan implementasi, matriks cakupan seluruh simulasi yang ditemukan, dua contoh run yang dapat diulang, perintah verifikasi beserta hasil aktual, dan batas penggunaan model. Sertakan lokasi file dan fungsi utama agar engineer berikutnya dapat menambahkan satu jenis simulasi tanpa menyalin logika bersama.
