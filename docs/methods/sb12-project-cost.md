# SB-12 · Adaptor finansial dan CBA Pelabuhan Kendal

## Antarmuka koordinator

Impor dari `kendal.finance`. Panggil dari proses yang berwenang membaca paket lokal. Kontrak modul bernama `finance.project_cost.v2`.

```python
from kendal.finance import (
    ProjectCostInputError,
    ProjectCostSnapshot,
    load_project_cost_snapshot,
    run_project_finance,
    value_finance_series,
)

snapshot = load_project_cost_snapshot(fs_root, atlas_package_root)
manifest = snapshot.public_metadata()
shallow = run_project_finance(snapshot, case_id="12-S-B-rencana")
deep = run_project_finance(snapshot, case_id="14-S-B-rencana")
```

- `load_project_cost_snapshot(fs_root: str | Path, atlas_package_root: str | Path, *, expected_package_id: str | None = None) -> ProjectCostSnapshot`. Arahkan `atlas_package_root` langsung ke direktori arsip `public/financial-feasibility`. Loader membaca berkas pada daftar yang diizinkan, menolak path yang keluar dari root, dan mematok byte sumber dengan SHA-256. Isi paket ditahan sebagai struktur immutable di memori. Saat replay, isi `expected_package_id` dengan nilai tersimpan. Galat terkontrol `ProjectCostInputError` memiliki atribut `reason` dan `subject`. Pesan galat hanya membawa ID sumber atau field.
- `ProjectCostSnapshot` menyediakan `package_id`, `case_ids`, `default_case_id`, dan dua metode metadata. `public_metadata() -> dict` membawa identitas, tanggal dasar model, tanggal efektif, status gerbang, basis harga, ID sumber dan hash. `internal_metadata() -> dict` menambahkan peta metrik/cell dan register rekonsiliasi. Tanggal model 1 Desember 2026 dan status persetujuan lingkup F1 yang dicatat pada 3 Desember mengikuti mandat Desember.
- `run_project_finance(snapshot: ProjectCostSnapshot, *, case_id: str | None = None, cba_discount_percent: int = 9, overrides: Mapping | None = None, commitments_by_year: Mapping[int, object] | None = None) -> dict`. `case_id=None` memilih `default_case_id` dari FS. Opsi CBA tercatat pada 6, 9, dan 12 persen. `commitments_by_year` menerima peta tahun integer ke IDR nominal pencairan yang benar-benar tersedia untuk mendanai arus proyek. Pilih `None` saat jadwal belum diketahui. Pada jadwal yang diketahui, tahun tanpa entri bernilai nol. Peta kosong menyatakan pencairan nol pada seluruh horizon. `overrides` yang berisi perubahan menghasilkan metrik skenario kosong dengan `OVERRIDE_MODEL_INPUTS_UNVERIFIED`. Hasil FS acuan masih tersedia dalam `published_reference`.
- `value_finance_series(rows, *, base_year: int, wacc, equity_rate=None, public_rate=None, economic_rate=None, commitments_by_year=None) -> dict`. Gunakan untuk seri lengkap yang dihimpun dan diverifikasi oleh pemanggil. Setiap baris menggunakan `year` integer berurutan mulai `base_year`. Field arus opsional adalah `project_idr`, `equity_idr`, `public_idr`, `cfads_idr`, `debt_service_idr`, `economic_cost_idr`, dan `economic_benefit_idr`. Berikan angka, string desimal, atau null. Ketiga arus finansial menggunakan IDR nominal. Arus ekonomi menggunakan IDR riil dengan biaya dan manfaat bersih sumber daya sesuai perspektif CBA. Masukkan tingkat diskonto sebagai fraksi, misalnya `"0.10"`. Keluaran berisi `metrics` dan `annual`. IRR multiakar mengembalikan nilai null dan seluruh akar yang terdeteksi dalam `roots_percent`.

Pertahankan `snapshot.package_id` bersama versi adaptor, ID kasus, opsi CBA dan input pencairan pada manifest run. Simpan bundle lokal bersama run untuk replay. `kendal.finance.run(Context, outcomes_only=False)` tetap menjadi entrypoint kontrak v1 yang ada. Pengawatan run Desember ke API dilakukan oleh koordinator.

## Bentuk bundle lokal

| Kunci | Isi |
|---|---|
| `metrics` | Peta ID metrik ke `{value, unit, basis, status, reason_codes, evidence}`. Uang disajikan sebagai string desimal IDR. IRR dalam persen, termasuk pada kurva sensitivitas. DSCR dan BCR dalam kali. Status metrik `recalculated`, `imported`, `missing_input`, atau `not_applicable`. Metrik yang dibandingkan dengan angka terbit dapat membawa `published_value` dan IRR dapat membawa `roots_percent`. |
| `annual`, `annual_evidence` | Kalender kanonis FS, arus proyek sebelum pembiayaan, ekuitas setelah pembiayaan, pemerintah dan CBA teridentifikasi, arus pembanding, saldo pendanaan, CAPEX riil per fase, CFADS, layanan utang, dan jejak seri/cell. |
| `phases`, `capital_assets`, `capital_transactions` | Jadwal dan NPV kontribusi, hasil inkremental FS, register aset riil per cabang, serta rincian transaksi berdasarkan ID aset dan tahun pada kasus dasar kanonis. `capital_transaction_status` memberi status cakupan rincian per kasus. |
| `cargo_slices` | Satu baris per kombinasi tahun, ID kargo sumber, dan unit. Volume serta rute tahunannya dibawa dari jalur pasar yang sesuai. Penetapan Tahap 2 atau 3 per potongan TEU tetap kosong. |
| `fiscal`, `cba`, `assumptions` | Seri fiskal riil dan kontrol silang, cakupan CBA teridentifikasi, serta nilai/rentang/posisi/alasan/sumber/verifikasi yang tercatat pada buku asumsi. Posisi numerik adalah `(dasar − rendah) / (tinggi − rendah)` jika tersedia batas numerik yang berbeda. |
| `sensitivity`, `horizons` | Keluaran sensitivitas FS dengan scope yang dipublikasikan, variasi kedua kedalaman pada jadwal sepadan, opsi menahan Tahap 3, dan cakupan periode 5/10/20/30 tahun sejak operasi Tahap 1. Horizon kanonis lengkap tersedia di `annual`. |
| `reconciliation`, `published_reference` | Register cek byte, seri, sel, perspektif, perbedaan dan konversi. Metrik finansial acuan tersedia dengan status impor. |

Bundle dan `internal_metadata()` untuk pemrosesan lokal berizin. Gunakan `public_metadata()` sebagai metadata manifest tanpa locator dan nilai sumber. Akses file mentah, workbook dan catatan aslinya tetap mengikuti izin FS/Atlas.

## Basis dan hasil rekonsiliasi

- Sampul workbook pada sel Sampul!B8 dan metadata program FS pada /program/satuan_capex menandai basis miliar rupiah. Adaptor mengonversi angka finansial dari JSON kanonis dan pembanding workbook ke IDR sebelum valuasi, penggabungan jadwal pencairan, atau rekonsiliasi. Normalisasi ini mencakup metrik, seri tahunan, kontribusi tahap, rincian transaksi, batas layanan utang, dan keluaran moneter sensitivitas. Input pencairan pemanggil memakai IDR sejak awal. Tingkat diskonto dan ambang rasio menjaga satuan sumber masing-masing.

- Keputusan utama menggunakan seri FCFF setelah pajak proyek dan WACC nominal. Ekuitas menggunakan FCFE, biaya ekuitas dan arus pembiayaan yang diterbitkan. Arus pemerintah memakai tingkat diskonto fiskal dari workbook. DSCR dihitung dari CFADS dan layanan utang di atas batas representasi utang pada `Inp_Umum`. Seri tanpa layanan utang dilabeli sesuai cakupannya.
- Arus menggunakan periode tahun pertama pada t=0. Kontribusi tahap yang diterbitkan berasal dari selisih paket berturut-turut pada kalender dan WACC yang sama. Adaptor mengimpor NPV dan IRR inkremental serta memeriksa penjumlahan kontribusi ke FNPV Program. Seri arus paket pendahulu belum tersedia untuk rekalkulasi IRR inkremental.
- `fs_program_gap` dan `fs_equity_gap` menyatakan defisit nilai kini FS terhadap arus proyek dan ekuitas masing-masing. `fs_lowest_cash_year` adalah tahun saldo kas proyek terendah yang diterbitkan. `funding_peak` adalah CAPEX nominal tahunan tertinggi. `funding_gap` dan `funding_gap_year` memakai saldo kumulatif FCFF dan jadwal pencairan yang diberikan pemanggil. Jadwal pembiayaan model di seri tahunan memberi informasi tentang asumsi utang/ekuitas dan belum membuktikan komitmen tersedia.
- CBA mengidentifikasi sebagian biaya dan manfaat. ENPV/BCR teridentifikasi dihitung pada basis riil dan dibandingkan dengan `ekonomi-kelembagaan.json` serta `Ekon_Hasil`. Sel moneternya dalam miliar IDR dan dinormalisasi sebelum dibandingkan. Ketersediaan ENPV/EIRR/BCR penuh mengikuti cakupan bukti ekonomi. CBA teridentifikasi diikat ke jalur permintaan rencana tiap kedalaman.
- Bidang NPV nominal fiskal Atlas dengan sufiks `rp_miliar` dikonversi dari miliar IDR. Seri fiskal riil Atlas sudah dalam IDR. Adaptor merekonsiliasi seri riil dengan arus nominal FS setelah deflasi dan menghitung ulang NPV riil pada 9 persen. Varian teknis Atlas dan FS berbeda pada geometri dan simulasi. Input finansial, register modal, seri pasar dan tahun harga direkonsiliasi per bagian. Status geometri tersebut tetap terbuka untuk kajian teknis.
- Register modal teknis menguji anggaran riil finansial per fase terhadap CAPEX teknis dalam IDR. Register menempatkan paket pendalaman tersisa di Tahap 3 pada jalur −12 LWS dan Tahap 2 pada jalur −14 LWS. ID aset dan ID potongan kargo tetap stabil. Adaptor mencocokkan jumlah potongan kargo dengan volume proyek dan sumber pasar sebelum menyajikan tabel.
- Toleransi rekonsiliasi adalah relatif 10⁻⁹ dengan lantai absolut Rp0,01 untuk IDR dan 10⁻⁹ untuk unit lain. Workbook diproses sebagai OOXML baca-saja. Perbandingan memakai nilai sel yang tersimpan. Kode sumber FS hanya di-hash untuk jejak metode.

## Uji lokal

```powershell
. ./scripts/enter-env.ps1
$env:SANDBOX_RUNTIME_DIR = Join-Path $PWD ".runtime/sb12"
$env:SB12_FS_ROOT = "E:/fs-pelabuhan-kendal"
$env:SB12_ATLAS_PACKAGE = "E:/atlas-kendal-runtime/arsip-bab-kelayakan-2026-12-03/public/financial-feasibility"
& E:/sandbox-kendal/.venv/Scripts/python.exe -I -B -m pytest --assert=plain --tb=short -q -p no:cacheprovider --basetemp "$env:SANDBOX_RUNTIME_DIR/pytest-sb12" engine/tests/finance
```

Tes sumber berjalan apabila kedua path lokal tersedia. Uji memakai assertion plain agar keluaran tes tidak membuka nilai sumber. Jangkar diperiksa dengan arus sintetis terpisah, termasuk NPV/IRR, jadwal pencairan, IRR multiakar, arus berbagai perspektif dan DSCR. Pengujian sumber mencakup kedua opsi kedalaman, kontrol capex dan kargo, tiga diskonto CBA, dan rekonsiliasi finansial 42 kasus yang diterbitkan. Regresi K07 membandingkan skala rupiah pada kedua cabang terhadap register CAPEX teknis, cache workbook, dan seri kanonis, serta menguji pencairan, transaksi, fiskal dan sensitivitas.
