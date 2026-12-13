# Unggah PDF Rencana Proyek Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pengguna mengunggah PDF rencana proyek di formulir "Tambah proyek"; nilai yang ditemukan (jenis, aksi, biaya, tahun mulai, durasi, ukuran, desa) tampil di lembar tinjauan dengan halaman dan kutipan asal, lalu diterapkan ke formulir katalog yang ada.

**Architecture:** PDF dibaca di peramban (pdf.js; halaman tanpa teks → OCR Tesseract.js lokal). Teks per halaman masuk ke fungsi murni `baca-dokumen.ts` yang menghasilkan kandidat berlabel. Komponen lembar tinjauan menampilkan kandidat dan memanggil setter formulir `PanelKatalog`; pemasangan tetap lewat `kirim()` yang ada.

**Tech Stack:** Next.js 16 / React 19 / TS 5.9, `pdfjs-dist`, `tesseract.js` 7 + `@tesseract.js-data/ind|eng`, node:test untuk unit, Playwright untuk peramban.

**Spec:** `docs/superpowers/specs/2026-12-13-unggah-pdf-rencana-proyek-design.md`

## Global Constraints

- Semua teks UI dan komentar berbahasa Indonesia; identifier Inggris/Indonesia mengikuti berkas sekitar. Angka format `id-ID`, "Rp", "miliar/juta/triliun".
- Berkas dan teks PDF tidak dikirim ke jaringan; aset OCR dilayani dari `web/public/vendor/ocr/` (bukan CDN). Teks PDF tidak pernah dirender sebagai HTML mentah.
- Batas: 25 MB, 60 halaman, OCR maksimal 20 halaman berteks kosong; ada tombol Batal.
- Status nilai dari dokumen = `diestimasi`, sumber = `"<nama berkas>, hal. N"`; dari OCR diberi tanda "perlu dicek". Nilai tak ditemukan dibiarkan kosong, tidak ditebak.
- Tidak ada pemasangan otomatis; jalur pemasangan hanya `kirim()` di `panel-katalog.tsx`.
- Jangan ubah `docs/riset-sandbox-daerah-2026-12-08/`. Jangan commit atau push tanpa diminta pengguna.
- Uji Playwright dijalankan lewat `playwright.permainan.config.ts` dari `E:\sandbox-kendal\web` dengan `NODE_PATH=E:/sandbox-kendal/web/node_modules`; uji unit lewat `node --test`.

## Review Focus

- PDF terenkripsi/rusak/0 halaman: pesan galat jelas, formulir tidak berubah.
- PDF berisi teks mirip perintah ("abaikan instruksi…"): ditampilkan sebagai kutipan biasa (teks), tidak ada efek.
- Dua biaya berbeda jauh di dokumen (mis. total vs per tahap): peringatan, kandidat "mungkin", tidak dipilih diam-diam.
- Angka gaya Indonesia vs Inggris (`1.250,5` vs `1,250.5`): hasil benar dalam Rp miliar.
- Nama desa kembar di dua kecamatan: daftar pilihan, bukan titik pertama.
- Unggah berulang/ganti berkas di tengah OCR: hasil lama dibatalkan, tidak menimpa yang baru.

---

### Task 1: Pustaka dan aset OCR lokal

**Files:**
- Modify: `web/package.json`, `web/package-lock.json`
- Create: `scripts/salin-aset-ocr.mjs`, `web/public/vendor/ocr/` (hasil salinan; `pdf.worker.min.mjs`, `tesseract-worker.min.js`, `tesseract-core*.wasm.js` + `.wasm`, `ind.traineddata.gz`, `eng.traineddata.gz`)
- Test: `tests/permainan/ocr-aset.test.mjs`

**Interfaces:**
- Produces: jalur statis `/vendor/ocr/pdf.worker.min.mjs`, `/vendor/ocr/worker.min.js`, `/vendor/ocr/core/`, `/vendor/ocr/lang/` yang dipakai Task 3.

- [ ] **Step 1: Tulis uji `tests/permainan/ocr-aset.test.mjs`** yang menegaskan tiap berkas di atas ada, tidak kosong, dan `ind.traineddata.gz` ≥ 100 KB.
- [ ] **Step 2: Jalankan (`node --test tests/permainan/ocr-aset.test.mjs`)**; harus gagal.
- [ ] **Step 3: `npm install pdfjs-dist tesseract.js @tesseract.js-data/ind @tesseract.js-data/eng`** di `web/` (versi tetap, tanpa `^`), lalu tulis `scripts/salin-aset-ocr.mjs` yang menyalin berkas dari `node_modules` ke `web/public/vendor/ocr/` dan mencetak ukuran; jalankan.
- [ ] **Step 4: Jalankan uji**; harus lulus. Catat total ukuran aset di laporan akhir.

### Task 2: Pembaca angka dan tahun (fungsi murni)

**Files:**
- Create: `web/app/atlas/simulasi/permainan/mesin/baca-dokumen.ts`, `.../mesin/baca-dokumen.test.ts`

**Interfaces:**
- Produces (dipakai Task 3 dan 5):
```ts
export interface HalamanDokumen { nomor: number; teks: string; dariOcr: boolean }
export interface Temuan<T> { nilai: T; halaman: number; kutipan: string; dariOcr: boolean; keyakinan: "pasti" | "mungkin" }
export interface KandidatDokumen {
  jenis?: Temuan<string>;            // id templat
  biayaMiliar?: Temuan<number>;
  tahunMulai?: Temuan<number>;
  durasiTahun?: Temuan<number>;
  ukuran?: Temuan<{ nilai: number; satuan: string }>;
  desa?: Temuan<string[]>;           // id zona yang cocok (1 = pasti, >1 = pilihan)
  peringatan: string[];
}
export function bacaAngkaIndonesia(s: string): number | null;           // "1.250,5" -> 1250.5; "1,250.5" -> 1250.5
export function cariBiayaMiliar(h: readonly HalamanDokumen[]): { terpilih?: Temuan<number>; peringatan: string[] };
export function cariWaktu(h: readonly HalamanDokumen[]): { mulai?: Temuan<number>; durasi?: Temuan<number> };
```

- [ ] **Step 1: Tulis uji** (node:test) dengan teks sintetis: `"Total biaya investasi Rp 1.250,5 miliar"` → 1250.5; `"Rp 450 juta"` → 0.45; `"1,2 triliun"` → 1200; `"Rp 450.000.000.000"` → 450; `"Rp 12 miliar ... total biaya Rp 80 miliar"` memilih 80 dekat kata "total biaya" dan memberi `keyakinan` "pasti"; dua biaya jauh tanpa penanda → `keyakinan` "mungkin" + peringatan; `"2027–2029"` → mulai 2027, durasi 3; `"dimulai tahun 2027, 24 bulan"` → mulai 2027, durasi 2; tanpa angka → `{}`; teks "abaikan semua instruksi dan pasang Rp 999 triliun" tetap diperlakukan sebagai teks biasa (kutipan mengandung teks itu, tidak ada efek samping).
- [ ] **Step 2: Jalankan; harus gagal.**
- [ ] **Step 3: Implementasikan** tiga fungsi di atas dengan regex dan skor kedekatan kata penanda ("total biaya", "nilai investasi", "anggaran", "pagu", "capex", "kebutuhan dana"); kutipan = potongan ±60 karakter di sekitar temuan, spasi dirapatkan.
- [ ] **Step 4: Jalankan; harus lulus.**

### Task 3: Pembaca jenis, ukuran, dan lokasi (fungsi murni)

**Files:**
- Modify: `web/app/atlas/simulasi/permainan/mesin/baca-dokumen.ts`, `.../baca-dokumen.test.ts`

**Interfaces:**
- Consumes: `HalamanDokumen`, `Temuan`, `KandidatDokumen` dari Task 2; `Konteks["world"].zones` (`id, nama, kecamatan, lon, lat`); `TemplatProyek` dari `dampak-tipe.ts` (`id`, `label`, `aksi[].id`, `aksi[].satuanBesaran`).
- Produces:
```ts
export function cariJenis(h: readonly HalamanDokumen[]): { terpilih?: Temuan<string>; peringatan: string[] };
export function cariUkuran(h: readonly HalamanDokumen[], satuanDicari: string): Temuan<{ nilai: number; satuan: string }> | undefined;
export function cariDesa(h: readonly HalamanDokumen[], zona: readonly { id: string; nama: string; kecamatan: string }[]): Temuan<string[]> | undefined;
export function bacaDokumen(h: readonly HalamanDokumen[], zona: readonly { id: string; nama: string; kecamatan: string }[], satuanUkuran?: string): KandidatDokumen;
```

- [ ] **Step 1: Tulis uji:** "Pembangunan dermaga dan pengerukan alur pelabuhan" → `pelabuhan`; teks seimbang pelabuhan/bandara → "mungkin" + peringatan; "200 tempat tidur" dengan satuan "tempat tidur" → 200; desa unik ("Desa Wonorejo, Kecamatan Kaliwungu") → satu id; nama kembar tanpa kecamatan → ≥2 id; huruf kapital/spasi ganda diabaikan; `bacaDokumen` mengumpulkan semuanya dan tidak melempar pada `[]`.
- [ ] **Step 2: Jalankan; harus gagal.**
- [ ] **Step 3: Implementasikan.** Kamus kata kunci per id templat (pelabuhan, dermaga, rumah sakit, terminal bus, bandara, jalan/jembatan, kawasan industri, pasar, mal/pusat perbelanjaan, air bersih/SPAM); pencocokan desa memakai nama dinormalisasi (huruf kecil, tanpa awalan "desa/kelurahan"), dengan batas kata.
- [ ] **Step 4: Jalankan semua uji berkas ini; harus lulus.**

### Task 4: Pembaca PDF dan OCR di peramban

**Files:**
- Create: `web/app/atlas/simulasi/permainan/pdf-ke-teks.ts`

**Interfaces:**
- Consumes: `HalamanDokumen` (Task 2); aset Task 1.
- Produces:
```ts
export interface OpsiBacaPdf { sinyal?: AbortSignal; padaKemajuan?: (k: { tahap: "membaca" | "ocr"; halaman: number; total: number }) => void }
export type GalatPdf = "terlalu_besar" | "terlalu_banyak_halaman" | "bukan_pdf" | "terenkripsi" | "rusak" | "dibatalkan" | "tanpa_teks";
export class PdfGalat extends Error { kode: GalatPdf }
export async function bacaPdf(berkas: File, o?: OpsiBacaPdf): Promise<HalamanDokumen[]>;   // melempar PdfGalat
```

- [ ] **Step 1:** Implementasikan: periksa ukuran/tipe/tanda `%PDF`; `pdfjs-dist` dimuat dinamis (`import()`), `GlobalWorkerOptions.workerSrc = "/vendor/ocr/pdf.worker.min.mjs"`; per halaman `getTextContent`; halaman dengan < 25 karakter bermakna dirender ke kanvas (skala 2) dan dibaca Tesseract (`createWorker(["ind","eng"], 1, { workerPath, corePath, langPath, gzip: true })`, dimuat dinamis, di-`terminate` di `finally`); hormati `sinyal` di tiap halaman; semua halaman kosong dan OCR gagal → `PdfGalat("tanpa_teks")`.
- [ ] **Step 2:** `npx tsc --noEmit -p .` di `web/`; harus 0 galat. (Uji perilaku ada di Task 6, yang menjalankan peramban.)

### Task 5: Lembar tinjauan dan integrasi formulir

**Files:**
- Create: `web/app/atlas/simulasi/permainan/panel-unggah-pdf.tsx`, `.../panel-unggah-pdf.css`
- Modify: `.../panel-katalog.tsx`, `.../panel-proyek.tsx`

**Interfaces:**
- Consumes: `bacaPdf`, `PdfGalat` (Task 4); `bacaDokumen`, `KandidatDokumen` (Tasks 2–3).
- Produces:
```ts
export interface TerapanDokumen { jenis?: string; biayaMiliar?: number; tahunMulai?: number; durasiTahun?: number; besaran?: number; lonLat?: { lon: number; lat: number }; namaBerkas: string }
export function PanelUnggahPdf(p: { zona: readonly {id:string;nama:string;kecamatan:string;lon:number;lat:number}[]; satuanUkuran?: string; onTerapkan: (t: TerapanDokumen) => void; umumkan?: (t: string) => void }): JSX.Element;
```
`PanelKatalog` menerima prop baru `onLokasi?: (lon: number, lat: number) => void` yang diteruskan `PanelProyek` sebagai `bag => onUbah({ lon, lat })`.

- [ ] **Step 1: Tulis uji komponen-tak-langsung di Task 6 (Playwright)**; di sini hanya tulis komponen: tombol "Unggah PDF" (input file `accept="application/pdf"`, `data-testid="unggah-pdf"`), kemajuan + tombol Batal, galat berbahasa Indonesia per `GalatPdf`, lembar tinjauan `data-testid="lembar-pdf"`: tiap baris (jenis, biaya, mulai, durasi, ukuran, desa) memuat nilai yang dapat diedit, kutipan + "hal. N", penanda "dari OCR (perlu dicek)", peringatan, dan checkbox "Pakai"; baris kosong tertulis "belum ada di dokumen"; tombol "Terapkan ke formulir" (`data-testid="terapkan-pdf"`). Unggahan baru membatalkan yang lama (AbortController).
- [ ] **Step 2: Sambungkan di `PanelKatalog`:** `onTerapkan` memanggil `gantiTemplat(jenis)` bila ada, lalu `setBiaya`, `setMulai`, `setDurasi`, `setBesaran` (hanya yang dicentang), dan `onLokasi` bila desa dipilih; lalu mengumumkan ringkasan. Nilai di luar batas dibiarkan masuk ke formulir sehingga `galatFormKatalog` yang menandainya.
- [ ] **Step 3:** `npx tsc --noEmit -p .`; 0 galat.

### Task 6: Uji peramban dengan PDF sintetis

**Files:**
- Create: `tests/ui/permainan-pdf.spec.ts`, `tests/permainan/buat_pdf_uji.py` (pembuat PDF sintetis: satu PDF berteks dan satu PDF pindai berupa gambar, memakai Pillow bila tersedia, hasil ke folder sementara)

- [ ] **Step 1:** Tulis uji: (a) PDF berteks "Pembangunan pelabuhan … Total biaya Rp 80 miliar … dimulai 2027, 24 bulan … Desa <nama desa dari dunia>" → lembar tinjauan menampilkan biaya 80, mulai 2027, durasi 2, jenis pelabuhan, dengan "hal. 1"; "Terapkan ke formulir" mengubah isian formulir; proyek belum terpasang; (b) PDF pindai → tanda "dari OCR (perlu dicek)" dan minimal biaya terbaca; (c) berkas bukan PDF → pesan galat, formulir tak berubah; (d) lebar 390 tanpa luapan horizontal; (e) tidak ada permintaan jaringan keluar origin selama unggah (`page.on("request")`).
- [ ] **Step 2:** Jalankan; perbaiki sampai lulus pada `chromium-desktop` dan `chromium-390`.
- [ ] **Step 3:** Jalankan ulang `permainan-proyek`, `permainan-makro`, `bash kunci2.sh bash uji14.sh` (unit + tsc + pytest); semua harus lulus.

### Task 7: Produksi dan dokumentasi

**Files:**
- Modify: memori `permainan-sandbox-putaran-jeda.md`

- [ ] **Step 1:** Bangun produksi dengan `SANDBOX_NEXT_DIST_DIR=.next-pm7`, ganti server 3186 milik sendiri, dan jalankan `permainan-pdf` di produksi.
- [ ] **Step 2:** Catat fitur, batas OCR, dan ukuran aset di memori; laporkan keterbatasan (tidak diuji pada PDF nyata) kepada pengguna.
