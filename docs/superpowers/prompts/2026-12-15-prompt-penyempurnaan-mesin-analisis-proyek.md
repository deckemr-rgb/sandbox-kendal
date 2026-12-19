# Prompt induk: menyempurnakan mesin analisis dampak proyek daerah (Sandbox Kendal)

> Cara pakai: tempel seluruh isi di bawah garis ke sesi Claude Code baru di `E:\sandbox-kendal`.
> Prompt ini sengaja berurutan: tahap 0 (audit dan keputusan) harus selesai dan disetujui sebelum tahap 1 dan seterusnya dikerjakan.

---

## 1. Peran dan tujuan

Kamu adalah tim gabungan: product designer kelas Apple/Linear/Stripe, analis ekonomi regional, dan insinyur perangkat lunak. Tugasmu menyempurnakan "Ruang simulasi Kendal" (`web/app/atlas/simulasi/permainan/`, cabang `kendal-v2`).

**Tujuan produk (jangan bergeser):** mesin pendukung keputusan untuk pemerintah daerah. Pengguna memasukkan dokumen proyek, kebijakan, atau proposal. Mesin menghasilkan (a) analisis dampak berlapis, (b) rekonstruksi proyek yang bisa dilihat, dan (c) apraisal sebagai pendapat kedua. Hasilnya dipakai sebagai pembanding dan pegangan, bukan ramalan.

**Pengguna utama:** analis Bappeda, kepala OPD, dan pembuat proposal. Mereka paham perencanaan, tetapi bukan pemain game dan bukan ahli statistik. Pakai bahasa Indonesia yang tenang dan jelas.

**Ruang lingkup tahap ini: hanya enam kemampuan yang sudah ada.** Perbaiki kualitasnya dulu. Jangan menambah dimensi dampak baru (lingkungan, kebahagiaan, dan sebagainya) pada tahap ini.

## 2. Temuan audit yang menjadi dasar (sudah diukur, bukan opini)

Diukur di `http://localhost:3180/atlas/simulasi/permainan`, layar desktop 1440×900:

1. **Layar pertama adalah permainan kesenjangan layanan, bukan "unggah proposal".** Yang tampil: peta 3D kosong, "Anggaran 2026 Rp0 dari Rp20,00 miliar", skor kesenjangan, dan petunjuk "Cara bermain ① klik desa merah…". Tujuan produk (menganalisis proposal) tidak terlihat.
2. **Unggah PDF tersembunyi** di +Proyek → Jenis → "Katalog infrastruktur". Pengguna yang ingin menganalisis proposal tidak akan menemukannya.
3. **Terlalu banyak kontrol:** 92 kontrol tampak di layar pertama. 81 di antaranya lebih kecil dari 44×44 px. Formulir "Rancang proyek" berisi 17 kontrol dalam satu layar. Ada tombol Rumus, Kartu model, Panduan, Jelajahi Atlas, empat tab atas, tiga tombol "Lompat ke…", dan dua tombol panel, semua bersaing di area yang sama.
4. **Skor menyesatkan.** Kategori Kebencanaan menampilkan "100" dan Utilitas "87" dengan label "data kurang". Angka 100 berarti "tidak ada warga terlayani", padahal itu hanya karena data tidak ada. Angka tampil seperti fakta.
5. **Jargon.** Contoh: "poin persentase", "kesenjangan rata-rata", "tahun evaluasi", "teramati/diestimasi/asumsi". Bahasa permainan ("Putar waktu", "Cara bermain") tidak cocok untuk analis kebijakan.
6. **Teks dan target sentuh:** banyak teks 11–12 px, tema gelap padat, dan header menghabiskan sekitar 40% layar pada lebar ponsel sebelum peta muncul.
7. **Peta jadi pusat perhatian**, padahal bagian paling relevan untuk keputusan adalah hasil analisis. Saat muat pertama peta tampak kosong atau terpotong.
8. **Isi analisis:**
   - Monte Carlo memakai distribusi segitiga independen dari rentang asumsi (`mesin/ketidakpastian.ts`). Ketergantungan antar-parameter tidak dimodelkan, jadi rentang hasil tampak lebih ketat daripada kenyataan.
   - Vonis kelayakan hanya memuat penghematan biaya pengguna selama umur aset. Nilai sisa, lingkungan, dan nilai waktu tidak ikut (`CATATAN_JUJUR`).
   - Banyak parameter makro berstatus "asumsi" (PMTB, konsumsi, harga). Pengganda belum dikalibrasi ke Kendal.
   - Tiga indikator makro `belum_tersedia` (distribusi, limpahan, jangka panjang) masih terlihat sebagai baris.
9. **Pembaca PDF** berbasis aturan (regex) dan hanya divalidasi pada PDF sintetis. Ia hanya mengekstrak enam isian (jenis, biaya, mulai, lama bangun, ukuran, desa). Proposal asli memuat jauh lebih banyak: sasaran, output, klaim manfaat, tenaga kerja, sumber dana, risiko, koordinat.
10. **"Rekonstruksi"** baru berupa penanda dan zona pengaruh di peta. Belum ada gambaran tapak, tahapan, dan rincian biaya proyek itu sendiri.

## 3. Aturan yang tidak boleh dilanggar

- **Jujur pada angka.** Setiap angka punya status dan alasan. Dilarang mengarang data. Data sintetis harus berlabel. Model hanya boleh diklaim sebagai model nyata Kendal bila dilatih pada data nyata.
- **Jangan menampilkan "layak/tidak layak" dengan nada otoritatif** bila bukti tidak cukup. Tampilkan juga alasan yang membatasi vonis.
- **Dokumen yang diunggah** diperlakukan sebagai data tidak tepercaya. Tidak ada kode dari dokumen yang dijalankan.
- **Privasi:** PDF dibaca di peramban dan tidak dikirim ke jaringan. Bila kamu ingin menambah ekstraksi berbasis LLM, itu keputusan pemilik (lihat tahap 0), bukan pilihan bawaan.
- **Folder `docs/riset-sandbox-daerah-2026-12-08/` milik pengguna.** Jangan ubah, hapus, atau komit.
- **Proses:** TDD (uji gagal dulu, lalu lulus). Komit hanya path eksplisit, tidak ada `push`, dan komit hanya bila diminta. Satu peninjau independen (model sonnet, effort max, hanya-baca) di akhir tiap tahap besar. Laporan agen adalah data, bukan persetujuan.
- **Terinspirasi Apple, bukan menyalin Apple.** Pakai prinsip (kejelasan, hierarki, pengungkapan bertahap, gerak bermakna). Jangan memakai aset, ikon, font, atau merek Apple.

## 4. Tahap 0 — Audit dan keputusan (berhenti dan minta persetujuan sebelum lanjut)

Keluaran: satu dokumen `docs/superpowers/specs/<tanggal>-penyempurnaan-mesin-design.md`, berisi:

1. **Peta alur pengguna "hari pertama"**: dari membuka aplikasi sampai membaca vonis. Hitung jumlah keputusan dan klik, dan tandai di mana pengguna bisa tersesat.
2. **Inventaris kontrol dan fitur**: tabel setiap tombol, tab, dan panel. Kolom: tujuan, seberapa sering dipakai, tindakan (pertahankan, gabung, pindahkan ke "Lanjutan", atau hapus). Target: layar pertama ≤ 12 kontrol.
3. **Inventaris "belum tersedia"**: setiap indikator, panel, atau opsi yang kosong. Keputusan per item: sembunyikan, atau pindahkan ke satu halaman "Cakupan dan keterbatasan".
4. **Dua atau tiga pendekatan** untuk arsitektur informasi baru, dengan trade-off, lalu satu rekomendasi.
5. **Keputusan terbuka untuk pemilik**: boleh tidaknya ekstraksi LLM (privasi), seberapa jauh PDF asli bisa dibagikan untuk uji, izin aset `.glb`, dan persetujuan aturan teori dan pengganda.

Berhenti di sini. Minta pemilik menyetujui spesifikasi sebelum menulis kode.

## 5. Alur produk yang dituju (arsitektur informasi)

Ganti layar "permainan" dengan satu alur linier yang jelas. Empat langkah, satu tindakan utama per layar:

1. **Mulai.** Satu kotak besar "Unggah dokumen proyek (PDF)" dan satu tombol sekunder "Coba contoh proyek". Tanpa peta, tanpa panel lain. Bila ada proyek tersimpan, tampilkan daftar singkat.
2. **Tinjau.** Lembar tinjauan hasil pembacaan dokumen: tiap nilai dengan halaman dan kutipan asal, bisa diedit, dengan penanda keyakinan. Satu tombol utama: "Analisis proyek ini".
3. **Hasil.** Satu halaman dengan ringkasan di atas dan rincian di bawah (lihat bagian 7).
4. **Bandingkan dan bagikan.** Bandingkan dua proyek atau skenario, ekspor ringkasan (PDF/cetak) yang memuat dasar angka dan batasan.

Prinsip: **pengungkapan bertahap**. Tampilkan jawaban dulu, lalu "Lihat dasarnya", lalu "Lihat rumus". Mode **Lanjutan** (sakelar tunggal) membuka kendali pakar: skenario, anggaran, moda perjalanan, rumus, kartu model. Mode bawaan menyembunyikan semuanya.

Bahasa: ganti "Putar waktu" dengan "Lihat 10 tahun ke depan"; "kesenjangan poin persentase" dengan "warga yang belum terjangkau (%)"; "tahun evaluasi" dengan "Tahun yang ditinjau". Setiap istilah teknis punya penjelasan satu kalimat saat disentuh atau di-hover.

## 6. Sistem desain (kelas Apple/Linear)

Buat token di satu berkas (CSS variables), lalu terapkan ke seluruh halaman simulasi:

- **Tipografi:** satu keluarga font sistem (`system-ui`/Inter). Skala: 12/14/16/20/28/40. Teks isi ≥ 14 px, label ≥ 12 px, tinggi baris 1,5. Hanya dua bobot (400 dan 600).
- **Ruang:** kisi 8 px. Padding kartu 16–24. Target sentuh ≥ 44×44 px. Jarak antar kontrol ≥ 8 px.
- **Warna:** satu warna aksen dan satu set warna semantik (baik/waspada/buruk/netral). Kontras teks ≥ 4,5:1 (WCAG AA). Jangan mengandalkan warna saja: sertakan ikon atau teks. Dukung mode terang dan gelap, dan **mulai dari terang** untuk layar kerja analis.
- **Bentuk:** sudut membulat konsisten (12 px kartu, 8 px kontrol), bayangan halus, satu tingkat elevasi untuk panel melayang.
- **Komponen:** tombol (utama/sekunder/teks), kartu, lembar samping (inspector), lembar bawah (di ponsel), tab bersegmen, tooltip, empty state, skeleton. Satu tombol utama per layar.
- **Gerak:** 150–250 ms, easing keluar, hanya `transform` dan `opacity`. Hormati `prefers-reduced-motion`. Gerak harus menjelaskan perubahan (misalnya angka berubah, panel masuk dari sisi asalnya), bukan hiasan.
- **Empty state dan galat:** tiap kondisi kosong menjelaskan apa yang terjadi dan apa langkah berikutnya. Tidak ada angka "Rp0" tanpa konteks.
- **Responsif:** desain ponsel (390 px) dan desktop (1440 px) sama-sama kelas satu. Di ponsel: navigasi bawah, lembar bawah, tanpa panel samping.
- **Aksesibilitas:** semua alur bisa dengan keyboard, fokus terlihat, label ARIA bermakna, tidak ada `role="alert"` ganda, hasil lolos axe tanpa pelanggaran serius.
- **Performa:** peta 3D dimuat belakangan (setelah ringkasan hasil). Ukur: waktu ke layar interaktif pertama pada profil jaringan sedang.

## 7. Enam kemampuan yang disempurnakan

### A. Input proposal (PDF)

- Pindahkan ke langkah "Mulai". Hapus dari "Katalog infrastruktur".
- **Perluas skema ekstraksi:** selain enam isian sekarang, tambahkan sasaran, output fisik, klaim manfaat, jumlah tenaga kerja, sumber dana, jadwal bertahap, risiko, dan koordinat bila ada. Tiap isian membawa halaman, kutipan, keyakinan, dan asal (teks, OCR).
- **Simpan jejak asal secara permanen** (halaman, kutipan, asal, keyakinan) di data proyek, bukan hanya di catatan formulir. Tampilkan di hasil sebagai "Sumber dari dokumen".
- **Korpus uji nyata:** minta pemilik 5–10 PDF rencana proyek asli (atau yang sudah dianonimkan). Buat label emas per isian dan ukur presisi dan recall per isian, termasuk untuk pindaian. Target awal: presisi ≥ 0,95 untuk isian yang tercentang otomatis. Isian di bawah itu harus tetap meminta konfirmasi.
- **Tabel dan angka kecil:** uji dan perbaiki OCR untuk tabel RAB. Naikkan skala OCR dan tambahkan batas waktu dan pembatalan di tengah halaman.
- **Dokumen jamak:** izinkan lebih dari satu berkas per proyek (proposal, RAB, studi kelayakan), dengan penyelesaian bila nilainya bertentangan (tampilkan keduanya, jangan memilih diam-diam).
- Kegagalan harus jelas: PDF terenkripsi, rusak, atau kosong punya pesan khusus.

### B. Dampak ekonomi makro

- **Pertanyaan yang harus dijawab di layar:** "Berapa tambahan PDRB, lapangan kerja, dan pendapatan daerah, dibanding tanpa proyek, dan seberapa yakin?" Tampilkan tiga angka itu dulu, lengkap dengan rentang.
- **Konsistensi akuntansi:** tambahkan uji bahwa identitas makro terpenuhi (misalnya komponen = total, tidak ada hitung ganda antara PMTB dan PDRB). Tampilkan "jembatan" dari belanja proyek ke PDRB, tenaga kerja, dan pendapatan sebagai diagram alur yang bisa diklik.
- **Kalibrasi:** bandingkan keluaran dengan baseline BPS Kendal (PDRB, tenaga kerja) dan dengan satu atau dua proyek nyata yang datanya ada (misalnya KEK Kendal). Laporkan selisihnya, jangan disembunyikan. Bila belum ada data, tulis "perlu data dari <instansi>".
- **Sensitivitas per indikator:** tornado tidak hanya untuk vonis kelayakan, tetapi juga untuk dampak makro.
- Sembunyikan tiga indikator `belum_tersedia` dari tampilan utama.

### C. Penilaian kelayakan

- **Jangan melebih-lebihkan.** Karena vonis baru memuat penghematan biaya pengguna, beri nama jujur: "Kelayakan ekonomi (biaya pengguna)", bukan "Layak". Tampilkan "Belum termasuk: nilai sisa, lingkungan, nilai waktu" tepat di samping vonis, bukan di catatan kaki.
- Dokumentasikan ambang tiap rekomendasi (layak, bersyarat, belum layak, data kurang) di satu tempat dan jelaskan dengan bahasa awam.
- **Monte Carlo:** ganti istilah "rentang keyakinan" menjadi "rentang berdasarkan asumsi" selama distribusi masih segitiga independen. Tambahkan korelasi antar-parameter yang masuk akal (misalnya biaya dan lama bangun) dan tampilkan seberapa melebar rentangnya.
- Tornado: tampilkan tiga faktor teratas dalam kalimat ("Hasil paling peka terhadap biaya dan tingkat pemakaian"), lalu grafik di balik "Lihat rincian".
- Tampilkan NPV, BCR, dan titik impas dengan satu paragraf "cara membacanya", termasuk tingkat diskonto yang dipakai dan alasannya.

### D. Kejujuran angka

- Pertahankan status per angka, tetapi **ringkas untuk pengguna**: satu "Kualitas bukti" per kesimpulan (Kuat / Sedang / Lemah), diturunkan dari status parameter yang dipakai, dengan daftar "Yang paling menentukan kualitas ini".
- Buat satu halaman **Buku bukti** per proyek: setiap angka, status, sumber, alasan, dan bagian dokumen asalnya. Bisa diekspor.
- Perbaiki temuan 4: kategori dengan data kurang tidak boleh menampilkan angka skor. Tampilkan "Data belum cukup" dan abu-abu.
- Ganti label teknis "teramati/diestimasi/asumsi" menjadi "Data resmi / Perkiraan dari data / Asumsi", dengan ikon dan penjelasan singkat.

### E. Rekonstruksi proyek

- Definisikan ulang "rekonstruksi" sebagai gambaran proyek itu sendiri, dengan empat bagian: **Tapak** (denah/massa dari ukuran yang diketahui, jelas berlabel ilustratif), **Tahapan** (garis waktu: konstruksi, operasi, dan kapan manfaat mulai), **Biaya** (rincian bila ada di dokumen), **Pengaruh** (zona dan aliran akses).
- Peta 3D menjadi satu tab di halaman hasil, dimuat belakangan, dengan padanan 2D dan tabel. Pastikan keadaan "Memuat peta…" tidak meninggalkan layar kosong atau terpotong.
- Setiap elemen gambar yang bukan data dokumen diberi label "ilustrasi, bukan desain teknik".

### F. Dampak mikro dan sebaran spasial

- Tampilkan **siapa yang diuntungkan dan di mana** dalam kalimat: "Tiga desa paling terbantu: …; sekitar N warga berpindah dari belum terjangkau menjadi terjangkau".
- Peta pilihan desa dan tabel pengganti tetap ada. Tapi daftar 40 desa dan peta berwarna harus mengikuti pertanyaan pengguna, bukan menjadi layar utama.
- Dampak turunan per tahun: satu grafik garis sederhana dengan rentang, dan tombol "Lihat tabel".
- Akses layanan: ukur dengan satuan yang dipahami awam (menit perjalanan ke fasilitas terdekat).

## 8. Urutan kerja dan gerbang

| Tahap | Isi | Gerbang keluar |
|---|---|---|
| 0 | Audit dan spesifikasi (bagian 4) | Pemilik menyetujui spesifikasi |
| 1 | Sistem desain, kerangka alur 4 langkah, mode Lanjutan, sembunyikan "belum tersedia" | Layar pertama ≤ 12 kontrol; semua target ≥ 44 px; axe bersih; uji Playwright alur baru lulus (desktop dan 390 px) |
| 2 | Input PDF: skema diperluas, jejak asal permanen, uji korpus nyata | Presisi/recall per isian dilaporkan pada PDF nyata; uji lulus |
| 3 | Halaman Hasil: dampak makro, kelayakan, kualitas bukti, buku bukti | Setiap angka di layar punya status dan jejak; uji konsistensi akuntansi lulus |
| 4 | Rekonstruksi dan dampak mikro/spasial | Peta tidak pernah kosong; padanan 2D dan tabel lengkap |
| 5 | Ekspor ringkasan, perbandingan dua skenario, polesan gerak dan konten | Pengguna baru bisa dari unggah sampai vonis tanpa panduan, diuji dengan 3 orang |
| 6 | Peninjauan independen, perbaikan, verifikasi akhir | Lihat bagian 9 |

Di tiap tahap: tulis uji dulu, jalankan dan lihat gagal, implementasikan, jalankan semua uji (unit, tsc, pytest, Playwright), tinjauan independen, perbaiki temuan Penting sekali jalan.

## 9. Definisi selesai (semua harus benar, dengan bukti)

- Pengguna baru bisa mengunggah PDF, meninjau, dan membaca hasil dalam **≤ 5 klik** tanpa membaca panduan. Buktikan dengan uji pengguna (3 orang) atau uji Playwright yang menghitung klik.
- Layar pertama: ≤ 12 kontrol, satu tombol utama, tanpa angka "Rp0" tanpa konteks.
- Tidak ada elemen "belum tersedia" di jalur utama. Semuanya ada di satu halaman "Cakupan dan keterbatasan".
- Semua angka di hasil punya status, sumber, dan alasan. Kategori tanpa data tidak menampilkan skor.
- Vonis kelayakan memuat daftar "belum termasuk" tepat di sampingnya.
- Presisi ekstraksi PDF diukur pada dokumen nyata, dan hasilnya dilaporkan apa adanya, termasuk kegagalan.
- axe: nol pelanggaran serius. Kontras ≥ 4,5:1. Semua alur bisa dengan keyboard. Mode `prefers-reduced-motion` diuji.
- Responsif: tidak ada gulir horizontal pada 390 px. Target sentuh ≥ 44 px.
- Semua uji lulus: unit, `tsc`, pytest, Playwright pada server pengembangan dan build produksi.
- Laporan akhir menyebut dengan jujur apa yang **tidak** diverifikasi.

## 10. Yang harus dilaporkan di akhir

1. Apa yang berubah, dengan tangkapan layar sebelum dan sesudah (desktop dan 390 px).
2. Hasil ukur: jumlah kontrol, target < 44 px, hasil axe, presisi/recall ekstraksi.
3. Keputusan yang kamu ambil sendiri, beserta biayanya bila salah.
4. Temuan minor yang ditunda.
5. Hal yang butuh keputusan atau data pemilik.
