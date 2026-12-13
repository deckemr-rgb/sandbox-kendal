# Rancangan: tambah proyek lewat unggah PDF rencana proyek (Ruang simulasi Kendal)

Tanggal: 13 Des 2026. Status: disetujui pengguna secara lisan di percakapan (rancangan singkat + pilihan OCR "Tesseract.js di peramban").

## Maksud dan alasan
Pemda dan peneliti punya dokumen rencana nyata (studi kelayakan, KAK, DED ringkas). Mengetik ulang puluhan isian lambat dan rawan salah. Unggah PDF mengisi formulir "Tambah proyek" secara otomatis, tetapi pengguna tetap menegaskan setiap nilai sebelum proyek dipasang.

## Tujuan
- Satu tombol "Unggah PDF" pada formulir katalog (`panel-katalog.tsx`). PDF dibaca di peramban; tidak ada berkas atau teks yang dikirim ke server mana pun.
- PDF berteks dibaca langsung (pdf.js). Halaman tanpa lapisan teks (hasil pindai) dibaca dengan OCR Tesseract.js (bahasa Indonesia + Inggris), dijalankan di peramban.
- Pembaca berbasis aturan mencari calon nilai: jenis proyek, aksi, biaya, tahun mulai, lama konstruksi, ukuran/kapasitas, lokasi (desa/kecamatan yang dicocokkan dengan 286 desa pada dunia permainan).
- **Lembar tinjauan**: tiap nilai menampilkan halaman dan kutipan asal, serta tanda "dari teks PDF" atau "dari OCR (perlu dicek)". Nilai yang tidak ditemukan dibiarkan kosong ("belum ada di dokumen") dan jatuh ke asumsi templat, tidak ditebak.
- Pengguna mengoreksi lalu menekan **Terapkan ke formulir**; formulir katalog yang ada (pratinjau, pemeriksaan anggaran, tombol Pasang) tetap satu-satunya jalur pemasangan.

## Bukan tujuan
- Tidak memasang proyek otomatis. Tidak ada AI penafsir/LLM. Tidak ada pengiriman dokumen ke layanan luar.
- Tidak membuat templat kustom baru dari PDF (jenis tak dikenal → pengguna memilih templat sendiri).
- Tidak membaca tabel kompleks atau gambar teknik; tidak menjamin akurasi OCR pada angka kecil.

## Anti-tujuan (dianggap gagal walau jalan)
- Angka dari PDF tampil seolah teramati. Status angka dari dokumen = `diestimasi` (sumber: nama berkas + halaman), dari OCR diberi tanda tambahan "perlu dicek".
- Teks PDF dipakai sebagai perintah (injeksi). Teks hanya dicari polanya; tidak dieksekusi, tidak masuk ke HTML mentah.
- Proyek terpasang dengan nilai yang tidak pernah dilihat pengguna.

## Kendala
- Aplikasi web hanya punya `next`, `react`, `maplibre-gl`, `lucide-react`, dll.; ditambah `pdfjs-dist`, `tesseract.js`, `@tesseract.js-data/ind` dan `@tesseract.js-data/eng` (data bahasa lewat paket npm, bukan unduhan terpisah).
- Aset pekerja (worker pdf.js, worker + inti wasm Tesseract, data bahasa) disalin ke `web/public/vendor/ocr/` dan dilayani dari origin sendiri agar tidak memakai CDN (privasi, luring). Skrip penyalin ditaruh di `scripts/` dan dicatat.
- Batas: ukuran berkas 25 MB, 60 halaman; OCR dibatasi 20 halaman pertama berteks kosong, dengan tombol Batal dan indikator kemajuan.
- Pembaca aturan adalah fungsi murni (`mesin/baca-dokumen.ts`), dapat diuji di Node tanpa peramban.
- Bahasa UI Indonesia; angka Indonesia (titik ribuan, koma desimal), "Rp", "miliar/juta/triliun".

## Pendekatan yang dipertimbangkan
1. **Aturan pasti + OCR peramban (dipilih).** Dapat diuji, tiap angka terlacak ke halaman, tanpa layanan luar. Konsekuensi: pola dokumen yang tak lazim tidak terbaca; pengguna melengkapi.
2. LLM penafsir. Lebih luwes, tetapi butuh layanan luar dan mengirim dokumen; ditolak.
3. OCR di server Python (repo lain). Lebih akurat, tetapi butuh server terpisah; ditolak. Repo `ai-backend` pengguna tidak memuat OCR (layanan suara medis).

## Rancangan
```
PDF ─ pdf-ke-teks.ts (peramban) ─► halaman[{nomor, teks, dariOcr}]
      pdf.js getTextContent; bila < 25 karakter bermakna → render kanvas → Tesseract (ind+eng)
halaman ─ mesin/baca-dokumen.ts (murni) ─► KandidatDokumen
      {jenis?, aksi?, biayaMiliar?, tahunMulai?, durasiTahun?, ukuran?, desa?, peringatan[]}
      tiap nilai: {nilai, halaman, kutipan, dariOcr, keyakinan: "pasti"|"mungkin"}
KandidatDokumen ─ panel-unggah-pdf.tsx ─► lembar tinjauan (edit, buang) ─► Terapkan
      ─► panel-katalog (setTid/setAksiId/setBesaran/setBiaya/setMulai/setDurasi) + panel-proyek (lon/lat desa)
```
Aturan inti:
- **Jenis proyek**: kamus kata kunci per templat (pelabuhan, dermaga, rumah sakit, terminal, bandara, jalan, jembatan, kawasan industri, pasar, mal/pusat perbelanjaan, air bersih/SPAM). Dua jenis berkata kunci seimbang → keyakinan "mungkin" dan peringatan.
- **Biaya**: pola `Rp 1.250,5 miliar`, `Rp 450 juta`, `1,2 triliun`, `Rp 450.000.000.000`; didekati kata "total biaya/nilai investasi/anggaran/pagu/capex"; pilih kandidat dengan kata penanda terdekat, bila beberapa berbeda jauh → peringatan. Dikonversi ke Rp miliar.
- **Tahun**: "tahun mulai/dimulai/pelaksanaan 2027", rentang "2027–2029" → mulai + durasi; durasi "24 bulan"/"2 tahun".
- **Ukuran**: pola angka + satuan templat (mis. "kedalaman 4,25 m", "200 tempat tidur", "20 km").
- **Lokasi**: nama desa/kelurahan dan kecamatan (huruf besar-kecil diabaikan) dicocokkan dengan daftar desa dunia; satu cocok pasti → titik pusat desa (pengguna dapat memindahkannya di peta); ambigu → daftar pilihan.
- Hasil selalu lewat `galatFormKatalog` yang ada; nilai di luar batas aksi ditandai di lembar, tidak dipotong diam-diam.

## Yang diserahkan ke pembangun
Kosakata kata kunci, ambang teks-kosong, tata letak lembar tinjauan, pesan galat; dengan syarat lolos uji unit (teks sintetis), uji peramban (PDF teks dan PDF pindai), dan tanpa luapan horizontal pada lebar 390.

## Risiko dan batas verifikasi
- Akurasi OCR pada dokumen nyata belum diuji (tidak ada contoh dari pengguna); uji memakai PDF sintetis buatan sendiri.
- Ukuran aset OCR (puluhan MB bila semua data bahasa dimuat) hanya diunduh saat OCR diperlukan.
