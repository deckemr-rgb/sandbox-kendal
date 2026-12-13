// Pembaca dokumen rencana proyek (fungsi murni, tanpa peramban): teks per halaman PDF → calon nilai berlabel halaman, kutipan, dan keyakinan.
// ATURAN KEJUJURAN: tiap temuan membawa halaman + kutipan asal; nilai yang tidak ditemukan dibiarkan tidak ada (tidak ditebak); bila ada beberapa calon yang
// berbeda jauh, keyakinan "mungkin" dan peringatan dicatat. Teks dokumen hanya dicari polanya (tidak pernah dieksekusi atau dijadikan HTML).

export interface HalamanDokumen { nomor: number; teks: string; dariOcr: boolean }
export interface Temuan<T> { nilai: T; halaman: number; kutipan: string; dariOcr: boolean; keyakinan: "pasti" | "mungkin" }
export interface KandidatDokumen {
  /** id templat */ jenis?: Temuan<string>;
  biayaMiliar?: Temuan<number>;
  tahunMulai?: Temuan<number>;
  durasiTahun?: Temuan<number>;
  ukuran?: Temuan<{ nilai: number; satuan: string }>;
  /** id zona yang cocok: satu = pasti, lebih dari satu = pilihan */ desa?: Temuan<string[]>;
  peringatan: string[];
}

const rapat = (s: string) => s.replace(/\s+/g, " ").trim();

/** Potongan teks di sekitar temuan (±60 karakter), spasi dirapatkan, dipotong pada batas kata dan diberi "…" bila terpotong. */
function kutip(teks: string, mulai: number, panjang: number): string {
  const awal = Math.max(0, mulai - 60), akhir = Math.min(teks.length, mulai + panjang + 60);
  let potong = teks.slice(awal, akhir);
  if (awal > 0) { const k = potong.search(/\s/); potong = k >= 0 && k < 25 ? potong.slice(k) : potong; }
  if (akhir < teks.length) { const k = potong.search(/\s\S*$/); potong = k > potong.length - 25 && k > 0 ? potong.slice(0, k) : potong; }
  return `${awal > 0 ? "… " : ""}${rapat(potong)}${akhir < teks.length ? " …" : ""}`;
}

/**
 * "1.250,5" → 1250,5; "1,250.5" → 1250,5; "450.000.000.000" → 450 miliar; "1,2" → 1,2; "1.250" → 1250 (tiga angka setelah satu titik = ribuan); "0.500" → 0,5.
 * Satu koma = desimal (kebiasaan Indonesia). Pemisah terakhir pada angka bercampur = desimal. Kelompok ribuan yang tidak rapi ("1.2.3") ditolak. null bila bukan angka.
 */
export function bacaAngkaIndonesia(s: string): number | null {
  const t = s.trim().replace(/[.,]+$/, "");
  if (!/^\d[\d.,]*$/.test(t)) return null;
  const titik = (t.match(/\./g) ?? []).length, koma = (t.match(/,/g) ?? []).length;
  let angka: string;
  if (titik && koma) {
    const desimal = t.lastIndexOf(".") > t.lastIndexOf(",") ? "." : ",";
    const ribu = desimal === "." ? "," : ".";
    angka = t.split(ribu).join("").replace(desimal, ".");
  } else if (titik > 1) { if (!/^\d{1,3}(\.\d{3})+$/.test(t)) return null; angka = t.split(".").join(""); }
  else if (koma > 1) { if (!/^\d{1,3}(,\d{3})+$/.test(t)) return null; angka = t.split(",").join(""); }
  else if (titik === 1) angka = /^[1-9]\d{0,2}\.\d{3}$/.test(t) ? t.replace(".", "") : t;
  else if (koma === 1) angka = t.replace(",", ".");
  else angka = t;
  const n = Number(angka);
  return Number.isFinite(n) ? n : null;
}

/** Kalimat yang memuat posisi `idx` (batas: titik/titik koma/tanda seru/tanya/baris baru yang diikuti spasi atau akhir teks). */
function kalimat(teks: string, idx: number): { awal: number; isi: string } {
  let a = idx;
  while (a > 0 && !(/[.;!?\n]/.test(teks[a - 1]) && (a >= teks.length || /\s/.test(teks[a] ?? " ")))) a--;
  let b = idx;
  while (b < teks.length && !(/[.;!?\n]/.test(teks[b]) && (b + 1 >= teks.length || /\s/.test(teks[b + 1])))) b++;
  return { awal: a, isi: teks.slice(a, b + 1) };
}

// ---- biaya ----------------------------------------------------------------------------------------------------------------------------
const PENANDA_KUAT = /(total\s+biaya|total\s+investasi|nilai\s+investasi|total\s+anggaran|total\s+kebutuhan|biaya\s+(?:konstruksi|pembangunan|proyek)|kebutuhan\s+(?:dana|biaya)|rencana\s+anggaran\s+biaya|\bRAB\b|capex)/gi;
const PENANDA_LEMAH = /(anggaran|pagu|investasi|biaya)/gi;
const POLA_RUPIAH = /(?:Rp\.?\s*)?(\d[\d.,]*)\s*(triliun|miliar|milyar|juta)?/gi;
const MATA_UANG_ASING = /(?:US\$|USD|EUR|€|\$|dolar|dollar|euro|SGD|RMB|yuan|yen)\s*$/i;
const SESUDAH_BUKAN_UANG = /^\s*(?:orang|teu|ton|unit|penduduk|jiwa|pekerja|kunjungan|penumpang|kendaraan|pasien|tempat|m2|m²|m³|hektar|ha\b|km|liter|kwh|mw|mva|usd|dolar|dollar|euro)(?![a-z])/i; // diikuti huruf = kata lain (mis. "Pekerjaan"), bukan satuan
const SATUAN_HARGA = /^\s*(?:per|\/|setiap|tiap)\s*(?:km|m\b|m2|m²|meter|unit|tahun|bulan|hari|orang|kapita|lajur|ha\b|hektar)/i;
const APBD = /anggaran\s+pendapatan|apbd|pendapatan\s+asli|belanja\s+daerah/i;

function keMiliar(angka: number, satuan: string | undefined): number | null {
  const s = satuan?.toLowerCase();
  if (s === "triliun") return angka * 1000;
  if (s === "miliar" || s === "milyar") return angka;
  if (s === "juta") return angka / 1000;
  return angka >= 1e6 ? angka / 1e9 : null; // tanpa satuan: rupiah penuh, hanya bila cukup besar
}

interface CalonBiaya { miliar: number; halaman: number; kutipan: string; dariOcr: boolean; kuat: number; lemah: number; rentang: boolean }

/** Skor terbaik penanda (jarak dekat = skor tinggi) pada teks di depan angka. */
function skorPenanda(depan: string, re: RegExp): number {
  re.lastIndex = 0;
  let skor = 0;
  for (let k = re.exec(depan); k; k = re.exec(depan)) skor = Math.max(skor, 100 - (depan.length - (k.index + k[0].length)));
  return skor;
}

function calonBiaya(h: readonly HalamanDokumen[]): CalonBiaya[] {
  const hasil: CalonBiaya[] = [];
  for (const p of h) {
    const teks = p.teks;
    POLA_RUPIAH.lastIndex = 0;
    for (let m = POLA_RUPIAH.exec(teks); m; m = POLA_RUPIAH.exec(teks)) {
      const berRp = /^Rp/i.test(m[0].trimStart());
      if (!berRp && !m[2]) continue; // angka telanjang bukan biaya
      const angka = bacaAngkaIndonesia(m[1]);
      if (angka === null) continue;
      const miliar = keMiliar(angka, m[2]);
      if (miliar === null || !(miliar > 0)) continue;
      const sebelum = teks.slice(Math.max(0, m.index - 12), m.index), akhir = m.index + m[0].length, sesudah = teks.slice(akhir, akhir + 30);
      if (MATA_UANG_ASING.test(sebelum) || SESUDAH_BUKAN_UANG.test(sesudah) || SATUAN_HARGA.test(sesudah)) continue; // mata uang asing, bukan uang, harga satuan/tahunan
      const depan = teks.slice(Math.max(0, m.index - 70), m.index);
      if (APBD.test(depan)) continue; // anggaran daerah, bukan biaya proyek
      const rentang = /(\d[\d.,]*)\s*(?:Rp\.?\s*)?[-–—]\s*(?:Rp\.?\s*)?$/.test(sebelum) || /^\s*[-–—]\s*(?:Rp\.?\s*)?\d/.test(sesudah);
      hasil.push({ miliar, halaman: p.nomor, kutipan: kutip(teks, m.index, m[0].length), dariOcr: p.dariOcr, kuat: skorPenanda(depan, PENANDA_KUAT), lemah: skorPenanda(depan, PENANDA_LEMAH), rentang });
    }
  }
  return hasil;
}

const jauh = (a: number, b: number) => Math.abs(a - b) > 0.01 * Math.max(a, b);
const sebut = (c: CalonBiaya) => `${+c.miliar.toPrecision(6)} miliar (hal. ${c.halaman})`;

export function cariBiayaMiliar(h: readonly HalamanDokumen[]): { terpilih?: Temuan<number>; peringatan: string[] } {
  const calon = calonBiaya(h);
  if (!calon.length) return { peringatan: [] };
  const peringatan: string[] = [];
  const kuat = calon.filter(c => c.kuat > 0), lemah = calon.filter(c => c.lemah > 0);
  let pilih: CalonBiaya, keyakinan: "pasti" | "mungkin";
  if (kuat.length) {
    pilih = kuat.reduce((a, b) => (b.kuat > a.kuat ? b : a));
    const lain = kuat.filter(c => jauh(c.miliar, pilih.miliar));
    keyakinan = lain.length || pilih.rentang ? "mungkin" : "pasti";
    if (lain.length) peringatan.push(`Ada ${lain.length + 1} nilai biaya berpenanda 'total' yang berbeda (${[pilih, ...lain].slice(0, 4).map(sebut).join("; ")}); periksa mana yang dimaksud.`);
    if (pilih.rentang) peringatan.push("Nilai biaya tampak sebagai rentang (batas bawah–atas); periksa nilai yang dimaksud.");
  } else if (lemah.length) {
    pilih = lemah.reduce((a, b) => (b.lemah > a.lemah ? b : a));
    keyakinan = "mungkin";
    peringatan.push(`Nilai biaya hanya berpenanda lemah ('anggaran', 'pagu', 'investasi')${calon.some(c => jauh(c.miliar, pilih.miliar)) ? ` dan ada nilai rupiah lain (${calon.filter(c => jauh(c.miliar, pilih.miliar)).slice(0, 3).map(sebut).join("; ")})` : ""}; periksa apakah itu total biaya proyek.`);
  } else {
    pilih = calon.reduce((a, b) => (b.miliar > a.miliar ? b : a));
    keyakinan = "mungkin";
    if (calon.some(c => jauh(c.miliar, pilih.miliar))) peringatan.push("Beberapa nilai rupiah tanpa kata penanda biaya; dipilih yang terbesar. Periksa apakah itu total biaya proyek.");
    else peringatan.push("Nilai biaya tidak berpenanda 'total biaya'/'nilai investasi'; periksa kutipannya.");
  }
  return { terpilih: { nilai: pilih.miliar, halaman: pilih.halaman, kutipan: pilih.kutipan, dariOcr: pilih.dariOcr, keyakinan }, peringatan };
}

// ---- waktu ----------------------------------------------------------------------------------------------------------------------------
const TAHUN_MIN = 2020, TAHUN_MAKS = 2060;
const tahunWajar = (n: number) => n >= TAHUN_MIN && n <= TAHUN_MAKS;
const KONTEKS_KONSTRUKSI = /konstruksi|pembangunan|pelaksanaan|pekerjaan|groundbreaking|fisik/i;
/** Kata yang menandai jadwal BUKAN konstruksi (studi, perencanaan, peraturan, rencana jangka panjang, pemeliharaan, pembayaran, uji coba, operasi, konsesi). Diperiksa pada bagian kalimat sebelum angka. */
const BUKAN_KONSTRUKSI = /studi|kajian|\bded\b|perencanaan|penyusunan|kelayakan|peraturan|regulasi|undang|berlaku|rpjp|rpjm|rtrw|jangka\s+(?:panjang|menengah)|pemeliharaan|garansi|pembayaran|uji\s+coba|operasi|konsesi/i;
const BULAN_NAMA = "januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember";

interface CalonWaktu { nilai: number; t: Temuan<number>; konstruksi: boolean; catatan?: string }

function pilihWaktu(calon: CalonWaktu[], label: string, peringatan: string[]): Temuan<number> | undefined {
  if (!calon.length) return undefined;
  const k = calon.filter(c => c.konstruksi);
  if (!k.length) return { ...calon[0].t, keyakinan: "mungkin" };
  const awal = k.reduce((a, b) => (b.nilai < a.nilai ? b : a));
  const lain = k.filter(c => c.nilai !== awal.nilai);
  if (lain.length) { peringatan.push(`Dokumen memuat beberapa ${label} konstruksi yang berbeda (${[awal, ...lain].slice(0, 4).map(c => `${c.nilai} hal. ${c.t.halaman}`).join("; ")}); dipilih yang paling awal, periksa kembali.`); return { ...awal.t, keyakinan: "mungkin" }; }
  if (awal.catatan) peringatan.push(awal.catatan);
  return { ...awal.t, keyakinan: "pasti" };
}

export function cariWaktu(h: readonly HalamanDokumen[]): { mulai?: Temuan<number>; durasi?: Temuan<number>; peringatan?: string[] } {
  const mulai: CalonWaktu[] = [], durasi: CalonWaktu[] = [];
  for (const p of h) {
    const teks = p.teks;
    const dasar = { halaman: p.nomor, dariOcr: p.dariOcr };
    /** konteks calon: kalimat memuat kata konstruksi/pembangunan...; ditolak bila bagian kalimat sebelum angka memuat kata non-konstruksi */
    const nilaiKonteks = (idx: number, panjang: number): { ok: boolean; konstruksi: boolean; kut: string } => {
      const k = kalimat(teks, idx);
      const depan = teks.slice(Math.max(k.awal, idx - 40), idx);
      return { ok: !BUKAN_KONSTRUKSI.test(depan), konstruksi: KONTEKS_KONSTRUKSI.test(k.isi), kut: kutip(teks, idx, panjang) };
    };
    for (const m of teks.matchAll(/\b(20\d\d)\s*(?:[–—-]|s\.?\s?d\.?|sampai(?:\s+dengan)?|hingga)\s*(20\d\d)\b/gi)) {
      const a = Number(m[1]), b = Number(m[2]);
      if (!tahunWajar(a) || !tahunWajar(b) || b < a || b - a > 10) continue;
      const c = nilaiKonteks(m.index ?? 0, m[0].length);
      if (!c.ok) continue;
      mulai.push({ nilai: a, konstruksi: c.konstruksi, t: { ...dasar, nilai: a, kutipan: c.kut, keyakinan: "mungkin" } });
      durasi.push({ nilai: b - a + 1, konstruksi: c.konstruksi, t: { ...dasar, nilai: b - a + 1, kutipan: c.kut, keyakinan: "mungkin" } });
    }
    for (const m of teks.matchAll(/(?:dimulai|mulai|groundbreaking|pelaksanaan|konstruksi\s+dimulai)\s*(?:pada\s+)?(?:tahun|th\.?)?\s*(20\d\d)\b/gi)) {
      const a = Number(m[1]);
      if (!tahunWajar(a)) continue;
      const c = nilaiKonteks(m.index ?? 0, m[0].length);
      if (c.ok) mulai.push({ nilai: a, konstruksi: c.konstruksi, t: { ...dasar, nilai: a, kutipan: c.kut, keyakinan: "mungkin" } });
    }
    for (const m of teks.matchAll(new RegExp(`(?<![\\d.,])(\\d{1,3})\\s*bulan(?!\\s+(?:${BULAN_NAMA}))`, "gi"))) {
      const bulan = Number(m[1]);
      if (bulan < 1 || bulan > 120) continue;
      const c = nilaiKonteks(m.index ?? 0, m[0].length);
      if (!c.ok) continue;
      const tahun = Math.max(1, Math.ceil(bulan / 12));
      durasi.push({ nilai: tahun, konstruksi: c.konstruksi, catatan: bulan % 12 ? `${bulan} bulan dibulatkan ke atas menjadi ${tahun} tahun.` : undefined, t: { ...dasar, nilai: tahun, kutipan: c.kut, keyakinan: "mungkin" } });
    }
    for (const m of teks.matchAll(/(?:konstruksi|pembangunan|pelaksanaan|durasi|masa|selama)\D{0,30}?(\d{1,2})\s*tahun(?!\s+(?:terakhir|lalu|mendatang|ke\s+depan))/gi)) {
      const n = Number(m[1]);
      if (n < 1 || n > 10) continue;
      const c = nilaiKonteks(m.index ?? 0, m[0].length);
      if (c.ok) durasi.push({ nilai: n, konstruksi: c.konstruksi, t: { ...dasar, nilai: n, kutipan: c.kut, keyakinan: "mungkin" } });
    }
  }
  const peringatan: string[] = [];
  const hasil: { mulai?: Temuan<number>; durasi?: Temuan<number>; peringatan?: string[] } = {};
  const a = pilihWaktu(mulai, "tahun mulai", peringatan); if (a) hasil.mulai = a;
  const b = pilihWaktu(durasi, "durasi", peringatan); if (b) hasil.durasi = b;
  if (peringatan.length) hasil.peringatan = peringatan;
  return hasil;
}

// ---- jenis proyek ---------------------------------------------------------------------------------------------------------------------
/** Kata kunci per id templat (daftar templat bawaan); bobot 2 untuk nama jenis, 1 untuk istilah pendukung. Kata Inggris yang ber-"port" (report, support, transport) sengaja tidak dipakai. */
const KAMUS_JENIS: ReadonlyArray<{ id: string; label: string; kata: ReadonlyArray<[RegExp, number]> }> = [
  { id: "pelabuhan", label: "pelabuhan", kata: [[/\bpelabuhan\b|\bseaport\b|\bharbou?r\b/gi, 2], [/dermaga|alur\s+pelayaran|pengerukan|kolam\s+pelabuhan|peti\s+kemas|kontainer|\bcrane\b/gi, 1]] },
  { id: "rumah_sakit", label: "rumah sakit", kata: [[/rumah\s+sakit|\brsud?\b|\brsu\b/gi, 2], [/tempat\s+tidur|\bigd\b|rawat\s+inap|poliklinik/gi, 1]] },
  { id: "terminal_bus", label: "terminal bus", kata: [[/terminal\s+(?:bus|penumpang)|terminal\s+tipe/gi, 2], [/\bbay\b|loket|angkutan\s+umum/gi, 1]] },
  { id: "bandara", label: "bandara", kata: [[/\bbandara\b|bandar\s+udara|\bairport\b/gi, 2], [/landasan\s+pacu|\brunway\b|\bapron\b|penerbangan/gi, 1]] },
  { id: "jalan_jembatan", label: "jalan atau jembatan", kata: [[/jalan\s+tol|\bjembatan\b|ruas\s+jalan|peningkatan\s+jalan|pelebaran\s+jalan|jalan\s+(?:lingkar|akses|baru)/gi, 2], [/\blajur\b|\baspal\b|perkerasan|\boverpass\b|\bflyover\b/gi, 1]] },
  { id: "kawasan_industri", label: "kawasan industri", kata: [[/kawasan\s+industri|kawasan\s+ekonomi\s+khusus|\bkek\b|zona\s+industri|kawasan\s+peruntukan\s+industri/gi, 2], [/gardu\s+induk|kavling|\bmva\b|\btenant\b|pabrik/gi, 1]] },
  { id: "pasar_rakyat", label: "pasar rakyat", kata: [[/pasar\s+rakyat|pasar\s+tradisional|revitalisasi\s+pasar|pasar\s+(?:induk|desa)/gi, 2], [/\blapak\b|los\s+pasar|\bkios\b/gi, 1]] },
  { id: "pusat_perbelanjaan", label: "pusat perbelanjaan", kata: [[/pusat\s+perbelanjaan|\bmall?\b(?!\s+pelayanan)|supermarket|hypermarket/gi, 2], [/m²\s+luas\s+sewa|petak\s+parkir|anchor\s+tenant/gi, 1]] },
  { id: "air_bersih", label: "air bersih", kata: [[/air\s+bersih|air\s+minum|\bspam\b|\bpdam\b|instalasi\s+pengolahan\s+air/gi, 2], [/l\/detik|liter\s+per\s+detik|jaringan\s+pipa|\breservoir\b/gi, 1]] },
];

export function cariJenis(h: readonly HalamanDokumen[]): { terpilih?: Temuan<string>; peringatan: string[] } {
  const skor = new Map<string, { s: number; n: number; halaman: number; kutipan: string; dariOcr: boolean }>();
  for (const j of KAMUS_JENIS) {
    for (const p of h) {
      for (const [re, bobot] of j.kata) {
        for (const m of p.teks.matchAll(new RegExp(re.source, re.flags))) {
          const a = skor.get(j.id) ?? { s: 0, n: 0, halaman: p.nomor, kutipan: "", dariOcr: p.dariOcr };
          a.s += bobot; a.n++;
          if (!a.kutipan || bobot === 2 && a.s - bobot === 0 || (bobot === 2 && a.kutipan && a.n === 1)) { a.halaman = p.nomor; a.dariOcr = p.dariOcr; a.kutipan = kutip(p.teks, m.index ?? 0, m[0].length); }
          skor.set(j.id, a);
        }
      }
    }
  }
  if (!skor.size) return { peringatan: [] };
  const urut = [...skor.entries()].sort((a, b) => b[1].s - a[1].s);
  const [id, a] = urut[0];
  const label = (k: string) => KAMUS_JENIS.find(j => j.id === k)?.label ?? k;
  const peringatan: string[] = [];
  let keyakinan: "pasti" | "mungkin" = "pasti";
  if (urut.length > 1 && urut[1][1].s * 2 > a.s) {
    keyakinan = "mungkin";
    peringatan.push(`Dokumen menyebut beberapa jenis proyek (${urut.slice(0, 3).map(([k, v]) => `${label(k)}: ${v.n} sebutan`).join(", ")}); jenis dipilih berdasarkan kata terbanyak, periksa kembali.`);
  } else if (a.s < 4) {
    keyakinan = "mungkin";
    peringatan.push(`Jenis proyek hanya didukung ${a.n} sebutan kata kunci (${label(id)}); periksa kembali.`);
  }
  return { terpilih: { nilai: id, halaman: a.halaman, kutipan: a.kutipan, dariOcr: a.dariOcr, keyakinan }, peringatan };
}

// ---- ukuran ---------------------------------------------------------------------------------------------------------------------------
const salinRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * Satuan dicari = kata huruf pertama dari satuan besaran aksi ("m kedalaman tambahan" → "m"; "tempat tidur" → "tempat tidur"; "1.000 m²" → "m²" dengan pengali 1.000).
 * Satuan pendek (≤ 3 huruf) dicocokkan peka huruf besar (m ≠ M) dan tidak boleh disusul angka/huruf (m ≠ m2). Banyak angka berbeda → keyakinan "mungkin".
 */
export function cariUkuran(h: readonly HalamanDokumen[], satuanDicari: string): Temuan<{ nilai: number; satuan: string }> | undefined {
  const kata = satuanDicari.trim().split(/\s+/).filter(Boolean);
  const awal = kata.findIndex(t => /^[A-Za-zµ²³/]/.test(t));
  if (awal < 0) return undefined;
  const pengali = awal > 0 && /^\d[\d.,]*$/.test(kata[0]) ? (bacaAngkaIndonesia(kata[0]) ?? 1) : 1;
  const dua = kata.slice(awal, awal + 2).join(" ");
  const calonSatuan = dua.includes(" ") && /^(?:tempat|petak|paket|stand|loket)\b/i.test(dua) ? [dua, kata[awal]] : [kata[awal]];
  for (const satuan of calonSatuan) {
    const re = new RegExp(`(?<![\\d.,])(\\d[\\d.,]*)\\s*${salinRe(satuan)}(?![A-Za-zµ²³\\d/])`, satuan.length <= 3 ? "g" : "gi");
    const temu: Array<{ n: number; halaman: number; kutipan: string; dariOcr: boolean; kal: string }> = [];
    for (const p of h) {
      for (const m of p.teks.matchAll(re)) {
        if (/^20\d\d$/.test(m[1])) continue; // tahun, bukan ukuran
        const n = bacaAngkaIndonesia(m[1]);
        if (n === null || !(n > 0)) continue;
        temu.push({ n: n / pengali, halaman: p.nomor, kutipan: kutip(p.teks, m.index ?? 0, m[0].length), dariOcr: p.dariOcr, kal: kalimat(p.teks, m.index ?? 0).isi });
      }
    }
    if (!temu.length) continue;
    const pertama = temu[0];
    const beda = temu.some(t => jauh(t.n, pertama.n));
    const penjelas = kata.slice(awal + satuan.split(" ").length).filter(t => /^[A-Za-z]{4,}$/.test(t));
    const pasti = !beda && (penjelas.length === 0 ? satuan.length > 2 : penjelas.some(t => new RegExp(t, "i").test(pertama.kal)));
    return { nilai: { nilai: pertama.n, satuan }, halaman: pertama.halaman, kutipan: pertama.kutipan, dariOcr: pertama.dariOcr, keyakinan: pasti ? "pasti" : "mungkin" };
  }
  return undefined;
}

// ---- lokasi ---------------------------------------------------------------------------------------------------------------------------
type ZonaCari = { id: string; nama: string; kecamatan: string };
const norm = (s: string) => rapat(s.toLowerCase().replace(/[^a-z0-9\s]/g, " "));
const PENANDA_LOKASI = /lokasi|berlokasi|tapak|berada\s+di|terletak\s+di|bertempat\s+di/;

interface AnalisisDesa { temuan?: Temuan<string[]>; namaDisebut: string[]; dariPenandaLokasi: boolean }

function analisisDesa(h: readonly HalamanDokumen[], zona: readonly ZonaCari[]): AnalisisDesa {
  if (!zona.length) return { namaDisebut: [], dariPenandaLokasi: false };
  const namaUnik = [...new Set(zona.map(z => norm(z.nama)))].filter(n => n.length >= 3);
  const sebutan: Array<{ halaman: number; nama: string; index: number; t: string; lokasi: boolean; dariOcr: boolean; teks: string }> = [];
  for (const p of h) {
    const t = ` ${norm(p.teks)} `;
    for (const n of namaUnik) {
      for (const m of t.matchAll(new RegExp(`(?:desa|kelurahan|kel|ds)\\s+${salinRe(n)}\\b`, "g"))) {
        sebutan.push({ halaman: p.nomor, nama: n, index: m.index ?? 0, t, lokasi: PENANDA_LOKASI.test(t.slice(Math.max(0, (m.index ?? 0) - 40), m.index ?? 0)), dariOcr: p.dariOcr, teks: p.teks });
      }
    }
  }
  if (!sebutan.length) return { namaDisebut: [], dariPenandaLokasi: false };
  sebutan.sort((a, b) => a.halaman - b.halaman || a.index - b.index);
  const namaDisebut = [...new Set(sebutan.map(s => s.nama))];
  const berLokasi = [...new Set(sebutan.filter(s => s.lokasi).map(s => s.nama))];
  const dariPenandaLokasi = berLokasi.length === 1;
  const terpilih = dariPenandaLokasi ? sebutan.find(s => s.lokasi && s.nama === berLokasi[0])! : sebutan[0];
  let cocok = zona.filter(z => norm(z.nama) === terpilih.nama);
  const jendela = terpilih.t.slice(terpilih.index, terpilih.index + 140);
  const denganKec = cocok.filter(z => new RegExp(`(?:kecamatan|kec)\\s+${salinRe(norm(z.kecamatan))}\\b`).test(jendela));
  if (denganKec.length) cocok = denganKec;
  const nama = terpilih.nama.replace(/\s+/g, "\\s+");
  let asli = terpilih.teks.search(new RegExp(`(?:desa|kelurahan|kel\\.?|ds\\.?)[\\s.\\-:]*${salinRe(nama).replace(/\\\\s\\+/g, "\\s+")}`, "i"));
  if (asli < 0) asli = terpilih.teks.search(new RegExp(nama, "i"));
  const pasti = cocok.length === 1 && (namaDisebut.length === 1 || dariPenandaLokasi);
  return { namaDisebut, dariPenandaLokasi, temuan: { nilai: cocok.map(z => z.id), halaman: terpilih.halaman, kutipan: kutip(terpilih.teks, Math.max(0, asli), terpilih.nama.length + 6), dariOcr: terpilih.dariOcr, keyakinan: pasti ? "pasti" : "mungkin" } };
}

export function cariDesa(h: readonly HalamanDokumen[], zona: readonly ZonaCari[]): Temuan<string[]> | undefined { return analisisDesa(h, zona).temuan; }

// ---- gabungan -------------------------------------------------------------------------------------------------------------------------
export function bacaDokumen(h: readonly HalamanDokumen[], zona: readonly ZonaCari[], satuanUkuran?: string): KandidatDokumen {
  const hasil: KandidatDokumen = { peringatan: [] };
  const jenis = cariJenis(h); if (jenis.terpilih) hasil.jenis = jenis.terpilih; hasil.peringatan.push(...jenis.peringatan);
  const biaya = cariBiayaMiliar(h); if (biaya.terpilih) hasil.biayaMiliar = biaya.terpilih; hasil.peringatan.push(...biaya.peringatan);
  const waktu = cariWaktu(h); if (waktu.mulai) hasil.tahunMulai = waktu.mulai; if (waktu.durasi) hasil.durasiTahun = waktu.durasi; hasil.peringatan.push(...(waktu.peringatan ?? []));
  if (satuanUkuran) { const u = cariUkuran(h, satuanUkuran); if (u) hasil.ukuran = u; }
  const d = analisisDesa(h, zona);
  if (d.temuan) {
    hasil.desa = d.temuan;
    const nama = (n: string) => zona.find(z => norm(z.nama) === n)?.nama ?? n;
    if (d.namaDisebut.length > 1) hasil.peringatan.push(`Dokumen menyebut ${d.namaDisebut.length} desa (${d.namaDisebut.slice(0, 5).map(nama).join(", ")}); ${d.dariPenandaLokasi ? "dipilih yang disebut sebagai lokasi" : "dipilih yang pertama disebut"}, periksa kembali.`);
    if (d.temuan.nilai.length > 1) hasil.peringatan.push(`Nama desa yang disebut ada di ${d.temuan.nilai.length} kecamatan; pilih yang dimaksud.`);
  }
  return hasil;
}
