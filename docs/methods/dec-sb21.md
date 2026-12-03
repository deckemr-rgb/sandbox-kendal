# SB‑21 Desember · Prakiraan dan ledger aktivitas Pelabuhan Kendal

## Antarmuka integrasi

`kendal.activity.run(context: kendal.contract.Context) -> dict` dan
`kendal.forecast.run(context: kendal.contract.Context) -> dict` memakai envelope v1 berisi
`metrics`, `diagnostics`, dan `ledger`. Jalur sintetis tetap tersedia pada snapshot sintetis
tanpa paket proyek. Modul bisa dipanggil langsung dari engine.

~~~python
from dataclasses import replace

from kendal import activity, forecast

package = activity.load_port_package(
    technical_market_path,
    source_id="fs-kendal-teknis-pasar",
    model_as_of="2026-12-01",
    expected_sha256=technical_market_sha256,
)
depth, market = -12, "base"
scenario = context.scenario | {
    "option_depth_lws_m": depth,
    "phase_schedule": activity.port_schedule(package, depth, market, phase_count=3),
}
case = replace(context, scenario=scenario, inputs=context.inputs | {"activity": {
    "port_package": package,
    "comparison_depth_lws_m": depth,
    "market_case": market,
}})
project_result = activity.run(case)
baseline_result = activity.run(replace(case, scenario=case.baseline))
case = replace(
    case,
    activity=tuple(project_result["ledger"]),
    baseline_activity=tuple(baseline_result["ledger"]),
    upstream=case.upstream | {
        "activity": project_result,
        "baseline_activity": baseline_result,
    },
)
~~~

`load_port_package(path, *, source_id, model_as_of, expected_sha256=None,
release_date=None) -> dict` membaca `teknis-pasar.json` dari path yang dipilih pemanggil.
Loader menghitung SHA‑256 berkas sebelum parsing dan memeriksa digest yang diharapkan jika
diberikan. `source` memuat kelas `project_model`, akses `local_only`, tanggal dasar model,
tanggal rilis bila terbukti, dan digest. `package_hash` mematok hasil normalisasi. Gunakan kedua
hash untuk replay. Simpan paket, data mentah dan hasil berizin terbatas di lingkungan lokal
dengan otorisasi yang berlaku, di luar Git, fixture layanan, ekspor publik, dan provider AI.
Sumber model Desember berada di luar snapshot historis 30 November. Daftarkan referensinya
pada paket proyek. `linked_source_ids` dan `MetricPoint.source_ids` memuat ID sumber jika
sudah terdaftar pada snapshot v1. `diagnostics.source` dan `ActivityRow.source_ids` juga
membawa referensi paket proyek.

`port_schedule(package, depth_lws_m, market_case="base", phase_count=3) -> list[dict]`
mengembalikan kalender v1. Pilih kedalaman `-12` atau `-14`, kasus `low`, `base`, `high`,
atau `no_anchor` yang tersedia, dan jumlah fase 0–3. Fase 3 yang belum terpicu absen.
Pada Aktivasi saja dan baseline, `ScenarioSpec.option_depth_lws_m` bernilai `None` dan
`inputs.activity.comparison_depth_lws_m` menentukan cabang pembanding. Baseline tanpa program
memakai `phase_schedule=[]`, `option_depth_lws_m=None`, horizon sepadan, dan shock pasar yang
sama bila perbandingan mengisolasi pengaruh proyek. Pakai versi skenario yang berbeda.

| Input opsional dalam `inputs.activity` | Bentuk dan implikasi |
| --- | --- |
| `cargo_root_ids` | `{"ton": "<root>", "TEU": "<root>"}` dengan dua root unik dari `ProjectSpec.cargo_slice_ids`. Fallback kompatibilitas memakai tag `/CURAH/` dan `/BOX/`. |
| `route_geography_ids` | Kunci `competitor` dan `alternate_route` untuk geografi terdaftar. Default mengacu pada Tanjung Emas `33.74` dan Batang `33.25`. Kedua kode harus berbeda satu sama lain dan dari tapak. |
| `capacity_overrides` | Objek opsional `{PH1?: ton/tahun, PH2?: TEU/tahun, PH3?: TEU/tahun}`. `PH3` adalah kapasitas total terminal selama PH3 beroperasi. Nilai boleh nol. Koordinator layanan memetakan `groups.engineering.capacity` ke field ini. |
| `asset_life_years` | Jumlah tahun operasi positif per `PH1`, `PH2`, atau `PH3`. Kapasitas fase berakhir saat batas tercapai. Umur aset tanpa input ditandai belum terverifikasi. |
| `dredging_asset_ids` | Pemetaan fase ke ID unik dalam `ProjectSpec.asset_ids`. Fallback menghasilkan ID aktivitas `port-dredge/<fase>` yang belum dipadankan ke register kapital. |
| `sediment_case` | `none`, `breakwater`, atau `combined`. Pilihan berlaku pada satu fase tertinggi yang aktif. Tidak ada kasus sedimen default. |
| `truck_factors` | Per satuan kargo, isi `road_share`, `units_per_loaded_trip`, `empty_trips_per_loaded`, dan `source_id`. |
| `phase3_utilization_gate` | Fraksi opsional `(0, 1]` untuk skrining tambahan terhadap potensi TEU dan kapasitas nominal PH2. |

`scenario.shocks` menerima `operation_delay_years` (tahun bulat nonnegatif),
`demand_multiplier` dan `sediment_multiplier` (pengali nonnegatif). Nilai mengikuti prioritas
`Parameters`. Pergeseran operasi memakai kurva kapasitas efektif arsip yang digeser, termasuk
ramp-up. Pasar tetap mengikuti tahun kalender kasus. Kalender sebelum delay dipatok oleh
`port_schedule`. Kalender berbeda memerlukan paket lain atau rekalkulasi. Diagnostik trigger PH3
memuat tahun trigger sumber, jadwal operasi, serta tahun pertama ketika ambang tambahan tercapai
jika disediakan. Skrining tekanan memakai jadwal investasi yang tetap.

Batas kapasitas mengganti nameplate pada fase yang aktif dan memakai fraksi ramp-up dari
seri FS yang telah digeser sesuai kalender kasus. PH1 memakai kapasitas tahunan sumber
selama aktif. Ketika total PH3 lebih rendah dari nameplate PH2, batas total berlaku juga
untuk PH2 pada periode PH3 aktif. Jika PH3 diisi, kapasitas tambahan PH3 adalah sisa setelah
nameplate PH2 dibatasi total tersebut. Jika hanya PH2 yang diisi, PH3 mempertahankan
tambahan kapasitas sumber sejauh muat di bawah batas total sumber. Kenaikan nameplate
hanya mengubah plafon fisik. Pool permintaan dan bobot cohort tetap memakai proyeksi
kargo sumber dan pengali yang sudah ada.

`diagnostics.capacity_overrides` memuat `scope`, angka `values` yang diminta,
`base_nameplate`, `units` dan `ph3_basis`. Pada tiap tahun,
`diagnostics.annual["YYYY"].capacity_evidence` memuat `scope`, `applied_phases`,
`base_by_phase`, `effective_by_phase` dan `reason_codes`. Pada tabel tahunan, nilai PH3
adalah tambahan, sehingga penjumlahannya dengan PH2 menghasilkan total terminal.
`CAPACITY_OVERRIDE_APPLIED` menandai fase aktif, `CAPACITY_OVERRIDE_ZERO` menandai batas
eksplisit nol, dan `CAPACITY_OVERRIDE_REDUCED` menandai penurunan dari kapasitas sumber.
`CAPACITY_OVERRIDE_OUTSIDE_ACTIVE_PHASE` menandai tahun tanpa fase override yang aktif.
`CAPACITY_OVERRIDE_RAMP_UNVERIFIED` menandai batas positif yang tidak dapat membuktikan
fraksi ramp dari sumber. Kunci fase yang tidak dipakai dapat dihilangkan. Kunci
tak dikenal, nilai negatif, null, boolean, dan angka tak hingga ditolak.

## Keluaran aktivitas dan cakupan

- `metrics` menerbitkan `market_demand` (pool TEU), `capacity` (TEU efektif), `throughput` (TEU),
  `throughput_bulk` (ton) dan `operation_year`. `diagnostics.annual["YYYY"]` memberi volume
  dan kapasitas per fase, potensi tangkapan Kendal, alasan nilai kosong, serta hitungan cohort
  dengan routing belum lengkap. `source_scenario_range` menyimpan hasil bruto kasus FS
  `low/base/high` pada kedalaman yang sama sebelum shock pengguna. Rentang ini adalah rentang
  skenario. Kuantil teknik pengerukan dicatat terpisah. `program_horizon` menyatakan batas
  kalender sumber dan periode permintaan. `horizons` meringkas 5/10/20/30 tahun sejak operasi
  Program pertama.
- `ledger` memuat baris v1 per saluran dan fase. ID potongan berbentuk
  `<root>/<tahun>/<hash stabil ID kargo sumber>`. Satu potongan bisa dibagi ke dua fase operasi,
  rute pesaing, dan saldo belum teratribusi. ID alokasi menyertakan fase bila diperlukan.
  Jumlah kuantitas tetap satu pool pada kedua dunia dengan basis dan shock sama. Konsumen
  kapital menggunakan kanal `physical`. Kode geografi konteks pada `unallocated` memenuhi
  field wajib v1. Agregasi dan peta perlu mempertahankannya sebagai saldo belum teralokasi.
- Baseline dinamis memakai pembagian rute Tanjung Emas dan Batang yang dapat direkonsiliasi
  dengan pool. Rute suatu cohort yang bertentangan pada salah satu alternatif kedalaman
  ditahan pada kedua dunia. Angka fisik tetap direkonsiliasi. Efek pengalihan masih parsial
  untuk cohort tersebut. Potongan curah menggunakan peluang Aktivasi yang dinyatakan model.
  Rute tanpa proyek untuk curah, operasi eksisting Kendal, asal perjalanan darat, dan
  pemeliharaan eksisting belum tercakup. Nol pada throughput proyek baseline berarti nol
  tambahan proyek.
- `diagnostics.activity_rows` menyediakan `scenario_ref`, `phase_id`, `year`,
  `activity_type`, `site_id`, `amount`, `unit`, `status`, `source_ids`, `reason_codes`
  dan `allocation_ref`. Baris kargo membawa `cargo_slice_id`, `route_id`, `origin`,
  `destination`. Baris keruk membawa `asset_id` dan datum LWS. `vessel_calls_equivalent`
  dapat memuat ekuivalen terskala dari volume setelah shock. `truck_trips` untuk kargo positif
  membutuhkan faktor konversi. Kosong berarti bukti yang diperlukan belum ada.
- Pengerukan modal memakai p50 paket per fase dan dibagi rata ke tahun konstruksi.
  Selisih p50 dua paket PH3 menjadi proksi komponen pendalaman sisa pada cabang −12.
  Komponen sudah termasuk dalam jumlah PH3 dan belum terverifikasi secara batimetri.
  Cabang −14 tetap dapat memerlukan keruk perluasan dengan pendalaman lanjut nol.
  Pemeliharaan tahunan memakai p50 dan rentang p10/p50/p90 kasus sedimentasi pilihan.
- Jika ada tahun operasi yang kehilangan angka fisik, `ledger` dikosongkan agar konsumen
  lama tidak mengisi tahun kosong sebagai nol. Baris valid, status parsial dan rincian
  cakupan tersedia pada `diagnostics`. Integrator perlu meneruskannya bersama keluaran
  downstream. Ledger keruk, ritase, dan panggilan kapal berisi kuantitas fisik. Hubungkan biaya
  melalui register kapital yang sama agar CAPEX dan mitigasi dihitung sekali.

## Prakiraan historis pembanding

`forecast.load_bps_tanjung_emas(path, *, edition_year, expected_sha256=None) -> dict`
membaca ekstrak teks Lampiran 22 BPS. `record.target` menjumlahkan empat kolom tonase
bongkar/muat domestik/internasional. `source` mencatat publikasi, lokator, penerbit, pelapor,
dan hash ekstrak. Kedua vintage yang diuji berasal dari BPS. [Statistik Transportasi Laut
2024](https://www.bps.go.id/id/publication/2025/12/01/fdc6de7c2b34aa9b109edcad/statistik-transportasi-laut-2024.html)
dan [Statistik Transportasi Laut
2025](https://www.bps.go.id/id/publication/2026/11/27/027c369292929b0db2cf9185/statistik-transportasi-laut-2025.html)

~~~python
history = [
    forecast.load_bps_tanjung_emas(path_2024, edition_year=2024)["record"],
    forecast.load_bps_tanjung_emas(path_2025, edition_year=2025)["record"],
]
comparator = forecast.run(replace(
    context,
    scenario=context.scenario | {"start_year": 2027},
    inputs=context.inputs | {"forecast": {
        "history": history,
        "series_scope": {"ton": forecast.TANJUNG_EMAS_CARGO_SCOPE},
    }},
))
~~~

Untuk snapshot nonsintetis, `inputs.forecast.series_scope` memilih satu `geography_id`,
`facility_id` dan `measure_id` per unit. Rekaman memerlukan ketiga field tersebut, unit,
tahun, target, `evidence_class="primary"`, referensi sumber dan vintage bertanggal.
Forecast hanya memakai vintage yang tersedia pada tanggal paling awal antara cutoff
snapshot dan akhir tahun sebelum horizon. Model card memuat jumlah observasi, benchmark,
MAE, bias, lipatan rolling-origin, audit cutoff, gerbang skill dan cakupan, serta alasan
fallback. Interval lead satu tahun memakai gerbang cakupan. Pemantauan drift dan holdout
geografis belum tersedia.

Dua observasi BPS memakai benchmark naive. Data ini belum cukup untuk ridge atau interval.
Seri tersebut mengukur tonase Tanjung Emas. Ledger FS memakai paket proyek tersendiri.
Kalibrasi TEU, arus Kendal/Batang, porsi pasar, dan OD membutuhkan bukti lain.

## Rekonsiliasi dan cara menguji

Uji lokal membandingkan arsip `public/financial-feasibility/teknis-pasar.json` dari Atlas
dengan `keluaran/teknis-pasar.json` dari FS. Seri tahunan, input teknis pasar yang dipakai,
kapasitas, dan p50 volume keruk sama pada kedua sumber. Struktur simulasi teknik berbeda,
sehingga rentang dan skenario sedimen diambil dari arsip yang dipilih. Uji tahunan memeriksa
dua kedalaman, empat kasus pasar dan 35 tahun per kasus. TEU, ton, dan pembagian TEU PH2/PH3
harus cocok persis. Uji BPS lokal juga memeriksa kedua edisi dan fallback dari data riil.

~~~powershell
. ./scripts/enter-env.ps1
$env:SANDBOX_RUNTIME_DIR = Join-Path (Get-Location) '.runtime/dec-sb21-local'
$env:SB21_REAL_ATLAS = 'E:/atlas-kendal-runtime/arsip-bab-kelayakan-2026-12-03/public/financial-feasibility/teknis-pasar.json'
$env:SB21_REAL_FS = 'E:/fs-pelabuhan-kendal/keluaran/teknis-pasar.json'
$env:SB21_REAL_BPS = 'E:/fs-pelabuhan-kendal/data/jateng/teks'
& 'E:/sandbox-kendal/.venv/Scripts/python.exe' -m pytest -q engine/tests/activity/test_dec_sb21.py --basetemp=.tmp/dec-sb21-real -o cache_dir=.cache/pytest-sb21-real --tb=no
~~~
