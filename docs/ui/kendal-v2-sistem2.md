# UI Sistem 2 dan lembar pertimbangan (KS-33)

Rute baru di bawah `/atlas/simulasi/` (semua memakai `AtlasSandboxShell`; klien memanggil `/api/v4/kendal/*`, diteruskan ke layanan lewat rewrite yang sudah ada).

| Rute | Isi | Endpoint |
|---|---|---|
| `/atlas/simulasi/lembar` | Susun lembar baru, daftar lembar di peramban ini, buka dengan ID | `POST /decision-sheets` |
| `/atlas/simulasi/lembar/[id]` | Status, dasar status, penghambat, langkah aman, opsi, pihak terdampak (agregat, sel 1-4 disamarkan), riwayat tinjauan, keberatan, tindak lanjut, rekomendasi vs keputusan forum, ekspor JSON/CSV/HTML, cetak, panel aliran | `GET /decision-sheets/{id}`, `POST .../reviews`, `GET .../export/{format}` |
| `/atlas/simulasi/aliran?run=ID` | Panel aliran: pengadaan, penggunaan layanan, operasi; penerima; sensitivitas porsi; cetak ringkasan | `GET /runs/{id}/flows` |
| `/atlas/simulasi/versi` | Selisih versi tapak (A vs B), legenda teramati/rencana/tinggi asumsi, penelusuran angka | `POST /site-comparisons`, `GET /metrics`, `GET /runs/{id}/numbers/{metric}/trace` |
| `/atlas/simulasi/impor` | Impor proposal, kutipan dan halaman asal, konfirmasi manusia | `POST /proposals/import`, `POST /proposals/confirm` |

## Aturan tampilan
- Nilai kosong ditulis "Belum ada data" disertai alasan, tidak pernah angka 0. Nol hanya muncul bila datanya nol (mis. porsi 0%), dan diberi keterangan.
- Lembar `illustrative` berspanduk "ILUSTRATIF (illustrative)" beserta alasannya. Penafian tetap (bukan persetujuan resmi, bukan pengganti kajian resmi) tampil di lembar dan panel aliran.
- Tahap/jalur aliran tidak dijumlahkan. Tombol "Jumlahkan semua tahap" memanggil layanan dan menampilkan galat 422 `cross_stage_sum_forbidden` bila ditolak.
- Tinjauan mengirim `expected_revision`; 409 `revision_conflict` menampilkan pesan jelas dan memuat ulang lembar.
- Impor: bidang dengan keyakinan di bawah 0,8 tidak diisi otomatis. Hanya nilai yang dicentang manusia dikirim ke `confirm`.

## Batasan yang diketahui
- Mock API (`tests/ui/mock-api.mjs`) tidak melayani `GET /decision-sheets/{id}`, `GET /runs/{id}/versions/diff` maupun `.../numbers/{metric}/trace`. Lembar yang dibuat dari peramban disimpan di `localStorage` sebagai cadangan; jejak angka menampilkan definisi metrik dari katalog dan pesan jelas bila jejak belum tersedia.
- Skema impor v4 hanya menerima metadata berkas (nama, jenis, ukuran); pengunggahan byte berkas menunggu jalur unggah KS-34.
- Keputusan forum (`SheetDecision`) belum punya endpoint, jadi ditampilkan "belum dicatat".
