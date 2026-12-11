# UI Sistem 1 (KS-32) — catatan antarmuka

Halaman (semua memakai `AtlasSandboxShell`, awalan kelas `k4-`, gaya di `web/app/atlas/simulasi/diagnosis/v4.css`):

| Rute | Berkas | Endpoint v4 |
|---|---|---|
| `/atlas/simulasi/data` | `data/workspace.tsx` | `GET catalog`, `GET coverage?snapshot_id=`, `GET facilities`, `GET facilities/{id}` |
| `/atlas/simulasi/diagnosis` | `diagnosis/workspace.tsx` | `POST diagnoses` (202) lalu `GET diagnoses/{run_id}` (poll), `GET facilities` untuk titik peta |
| `/atlas/simulasi/diagnosis/tapak` | `diagnosis/tapak/workspace.tsx` | `POST site-comparisons` |
| `/atlas/simulasi/diagnosis/hunian` | `diagnosis/hunian/workspace.tsx` | `POST housing-checks` |

UI memanggil `/api/v4/kendal/*` (rewrite `next.config.ts`). Seluruh akses jaringan ada di `diagnosis/v4-api.ts`; mengganti mock dengan layanan nyata tidak mengubah komponen.

## Aturan tampilan yang ditegakkan
- Status selalu teks (Teramati / Diestimasi / Asumsi / Belum tersedia / Ilustratif) dengan simbol sebagai penguat; warna tidak pernah satu-satunya pembawa makna.
- Kosong ≠ nol: nilai `null`, sel `belum_tersedia`, kapasitas/jadwal tanpa data dan konsekuensi `missing_input` ditulis "Belum tersedia · alasan: ...". Angka 0 hanya tampil bila API mengirim 0.
- Peta (SVG skematik, tanpa peta dasar), tabel padanan, legenda dan satuan memakai satu indikator terpilih. Titik peta dapat difokus dan ditekan dengan keyboard; zona tanpa koordinat disebut di bawah peta.
- Hasil ilustratif/sintetis memunculkan spanduk "Ilustratif · data sintetis" (`data-testid=banner-ilustratif`).
- Keadaan memuat, gagal (ErrorEnvelope dengan kolom dan tombol "Coba lagi") dan sebagian (spanduk "Sebagian data belum termuat") dibuat per bagian.
- Tabel lebar berada dalam wilayah gulir berlabel (`role=region`, `tabindex=0`); halaman tidak bergulir ke samping pada 390 px.

## Asumsi dan batas
- Parameter bawaan sintetis (snapshot `snap-sintetis-0001`, zona `33.24.01.2001`, versi aturan/kebijakan `*-sintetis-1`) ada sebagai konstanta di `v4-api.ts`; snapshot dapat diganti lewat `?snapshot=`.
- Satuan `need`, `effective_access`, `target` tidak dinyatakan kontrak (`Gap.unit` hanya satu); UI menulis "skala 0–100 (satuan belum dinyatakan kontrak)" dan menandainya asumsi tampilan.
- Koordinat zona diturunkan dari titik pintu masuk fasilitas dengan `admin_code` sama (tidak ada geometri zona di API).
- Calon hunian pada halaman hunian dibangkitkan dari contoh sintetis F-HOUSE di klien; data nyata harus datang dari verifikator. Hanya jumlah yang ditampilkan, bukan `unit_ids`.
- Detail sumber (judul, tanggal, lisensi) hanya tersedia dari `facilities/{id}`; penelusuran sel matriks ke SourceRecord untuk sumber lain menunjukkan `source_id` dan catatan bahwa rinciannya belum dimuat.

## Kebutuhan integrasi (KS-31)
1. `GET /v4/kendal/sources/{source_id}` (atau `sources` pada `coverage`) agar klik sel menampilkan judul, tanggal akses dan lisensi.
2. Satuan per bidang `Gap` (`need`, `effective_access`, `target`) dan geometri/centroid zona.
3. `GET diagnoses/{id}` saat proses belum selesai: UI menunggu respons berbentuk `{status: queued|running}` atau `{status: failed, error}`; konfirmasikan bentuknya.
4. `SiteComparisonResponse` dan `HousingCheckResult` belum membawa `data_quality`/`label`; spanduk ilustratif pada dua halaman itu bersifat tetap untuk fixture.
5. Pengait peran (`X-Sandbox-Role`) belum dikirim UI.

## Tes
`tests/ui/diagnosis.spec.ts` (desktop dan 390 px): katalog 12 keluarga, matriks dan penelusuran sel, satu bangunan dua layanan, indikator menggerakkan peta/tabel/legenda/satuan, tujuh kasus F-PREF plus F-TOL (respons dialihkan dengan `page.route` dari fixture yang dibekukan), headline hunian, memuat/gagal/sebagian, keyboard, overflow dan axe (serious/critical) pada `#k4-root`.
