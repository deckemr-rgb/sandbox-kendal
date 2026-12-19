// BERKAS DIHASILKAN oleh scripts/bangun-data-penduduk-bps.ts. JANGAN disunting tangan: jalankan ulang skrip itu bila paket sumber berubah.
// Sumber: paket statistik lokal data-kendal/standar/statistik/statistik-ecf8536551f68fd5 (id statistik-ecf8536551f68fd5; sha256 paket menurut meta.json ecf8536551f68fd562c1b64f6a977a77f7bdb06ebc3cd3268bed6b3c2abc1e5c; sha256 berkas rekaman.jsonl e4a94112e932806d7efd752b46d524c9348d5f9d02a02eca6887f096f0f63aa5).
// Folder data-kendal/ tidak ikut repositori, jadi angka di bawah ditanam di sini; dinamika.test.ts membandingkannya dengan rekaman bila paket tersedia.
// Status: laju kecamatan = angka resmi BPS (proyeksi interim), dipakai sebagai "diestimasi" karena diteruskan ke depan; proyeksi kabupaten berlabel "Resmi" di sumbernya.

export const SUMBER_PENDUDUK_BPS = {
  paket: "data-kendal/standar/statistik/statistik-ecf8536551f68fd5", idPaket: "statistik-ecf8536551f68fd5", sha256Paket: "ecf8536551f68fd562c1b64f6a977a77f7bdb06ebc3cd3268bed6b3c2abc1e5c", sha256Rekaman: "e4a94112e932806d7efd752b46d524c9348d5f9d02a02eca6887f096f0f63aa5",
  laju: "BPS, Proyeksi Penduduk Interim 2020–2025 dalam Kabupaten Kendal Dalam Angka 2026, PDF 107, tabel 3.1.1 (laju 2024–2025 per kecamatan)",
  proyeksi: "BPS, Proyeksi Penduduk SP2020 Kabupaten Kendal 2020–2035, PDF 294–295, tabel 4.25.1.3 (label sumber: Resmi)",
} as const;

/** Penduduk kecamatan 2025 (jiwa) dan laju pertumbuhan 2024→2025 (persen per tahun), urut id kecamatan. */
export const LAJU_KECAMATAN_BPS: ReadonlyArray<{ id: string; nama: string; jiwa2025: number; lajuPersen2024_2025: number; lokasi: string }> = [
  { id: "33.24.01", nama: "Plantungan", jiwa2025: 34419, lajuPersen2024_2025: 1.09, lokasi: "PDF 107; tabel 3.1.1; Plantungan" },
  { id: "33.24.02", nama: "Pageruyung", jiwa2025: 37714, lajuPersen2024_2025: 1.1, lokasi: "PDF 107; tabel 3.1.1; Pageruyung" },
  { id: "33.24.03", nama: "Sukorejo", jiwa2025: 61922, lajuPersen2024_2025: 0.66, lokasi: "PDF 107; tabel 3.1.1; Sukorejo" },
  { id: "33.24.04", nama: "Patean", jiwa2025: 54610, lajuPersen2024_2025: 0.97, lokasi: "PDF 107; tabel 3.1.1; Patean" },
  { id: "33.24.05", nama: "Singorojo", jiwa2025: 55826, lajuPersen2024_2025: 1.09, lokasi: "PDF 107; tabel 3.1.1; Singorojo" },
  { id: "33.24.06", nama: "Limbangan", jiwa2025: 37001, lajuPersen2024_2025: 1.12, lokasi: "PDF 107; tabel 3.1.1; Limbangan" },
  { id: "33.24.07", nama: "Boja", jiwa2025: 89042, lajuPersen2024_2025: 1.41, lokasi: "PDF 107; tabel 3.1.1; Boja" },
  { id: "33.24.08", nama: "Kaliwungu", jiwa2025: 69883, lajuPersen2024_2025: 1.09, lokasi: "PDF 107; tabel 3.1.1; Kaliwungu" },
  { id: "33.24.09", nama: "Brangsong", jiwa2025: 53516, lajuPersen2024_2025: 1.1, lokasi: "PDF 107; tabel 3.1.1; Brangsong" },
  { id: "33.24.10", nama: "Pegandon", jiwa2025: 40173, lajuPersen2024_2025: 1.12, lokasi: "PDF 107; tabel 3.1.1; Pegandon" },
  { id: "33.24.11", nama: "Gemuh", jiwa2025: 55905, lajuPersen2024_2025: 1.23, lokasi: "PDF 107; tabel 3.1.1; Gemuh" },
  { id: "33.24.12", nama: "Weleri", jiwa2025: 61803, lajuPersen2024_2025: 0.75, lokasi: "PDF 107; tabel 3.1.1; Weleri" },
  { id: "33.24.13", nama: "Cepiring", jiwa2025: 55426, lajuPersen2024_2025: 1.04, lokasi: "PDF 107; tabel 3.1.1; Cepiring" },
  { id: "33.24.14", nama: "Patebon", jiwa2025: 62693, lajuPersen2024_2025: 0.91, lokasi: "PDF 107; tabel 3.1.1; Patebon" },
  { id: "33.24.15", nama: "Kendal", jiwa2025: 62571, lajuPersen2024_2025: 0.94, lokasi: "PDF 107; tabel 3.1.1; Kendal" },
  { id: "33.24.16", nama: "Rowosari", jiwa2025: 57256, lajuPersen2024_2025: 1.26, lokasi: "PDF 107; tabel 3.1.1; Rowosari" },
  { id: "33.24.17", nama: "Kangkung", jiwa2025: 53793, lajuPersen2024_2025: 1.38, lokasi: "PDF 107; tabel 3.1.1; Kangkung" },
  { id: "33.24.18", nama: "Ringinarum", jiwa2025: 38968, lajuPersen2024_2025: 1.19, lokasi: "PDF 107; tabel 3.1.1; Ringinarum" },
  { id: "33.24.19", nama: "Ngampel", jiwa2025: 38209, lajuPersen2024_2025: 1.21, lokasi: "PDF 107; tabel 3.1.1; Ngampel" },
  { id: "33.24.20", nama: "Kaliwungu Selatan", jiwa2025: 55753, lajuPersen2024_2025: 1.3, lokasi: "PDF 107; tabel 3.1.1; Kaliwungu Selatan" },
];

/** Proyeksi penduduk Kabupaten Kendal (jiwa), urut tahun. */
export const PROYEKSI_KABUPATEN_BPS: ReadonlyArray<{ tahun: number; jiwa: number; lokasi: string }> = [
  { tahun: 2020, jiwa: 1015120, lokasi: "PDF 294, Tabel 4.25.1.3; 2020" },
  { tahun: 2021, jiwa: 1027950, lokasi: "PDF 294, Tabel 4.25.1.3; 2021" },
  { tahun: 2022, jiwa: 1040530, lokasi: "PDF 294, Tabel 4.25.1.3; 2022" },
  { tahun: 2023, jiwa: 1052830, lokasi: "PDF 294, Tabel 4.25.1.3; 2023" },
  { tahun: 2024, jiwa: 1064810, lokasi: "PDF 294, Tabel 4.25.1.3; 2024" },
  { tahun: 2025, jiwa: 1076480, lokasi: "PDF 294, Tabel 4.25.1.3; 2025" },
  { tahun: 2026, jiwa: 1087810, lokasi: "PDF 294, Tabel 4.25.1.3; 2026" },
  { tahun: 2027, jiwa: 1098800, lokasi: "PDF 294, Tabel 4.25.1.3; 2027" },
  { tahun: 2028, jiwa: 1109400, lokasi: "PDF 295, Tabel 4.25.1.3; 2028" },
  { tahun: 2029, jiwa: 1119620, lokasi: "PDF 295, Tabel 4.25.1.3; 2029" },
  { tahun: 2030, jiwa: 1129480, lokasi: "PDF 295, Tabel 4.25.1.3; 2030" },
  { tahun: 2031, jiwa: 1138960, lokasi: "PDF 295, Tabel 4.25.1.3; 2031" },
  { tahun: 2032, jiwa: 1148080, lokasi: "PDF 295, Tabel 4.25.1.3; 2032" },
  { tahun: 2033, jiwa: 1156830, lokasi: "PDF 295, Tabel 4.25.1.3; 2033" },
  { tahun: 2034, jiwa: 1165220, lokasi: "PDF 295, Tabel 4.25.1.3; 2034" },
  { tahun: 2035, jiwa: 1173250, lokasi: "PDF 295, Tabel 4.25.1.3; 2035" },
];
