// Normalisasi berkas data dunia (JSON statis) menjadi World. Tanpa DOM; dapat dipakai Node dan browser.
// Urutan pembersihan (semuanya tercatat pada World.catatan): (1) saring entri yang jelas bukan fasilitas layanan publik atau artefak geokode,
// (2) bersihkan nomor telepon dari nama tampilan, (3) gabungkan entri ganda yang sungguh sama, (4) petakan ulang matriks waktu ke indeks baru.
// Juga memuat pelabelan status per ATRIBUT (statusAtribut, ringkasanData) dan penandaan keluarga berdata kurang (dataKeluarga).
import { FAMILIES, MODES, type Facility, type Family, type Status, type TravelMatrix, type World, type Zone, type Mode } from "./jenis.ts";
import { FAMILY_PARAMS } from "./parameter.ts";
import { haversineKm } from "./rumus.ts";

export interface FasilitasBerkas {
  id: string; nama: string; family: Family; lon: number; lat: number; zoneId: string;
  kapasitas?: number | null; statusKapasitas?: Status; jam?: [number, number] | null;
}
export interface DuniaBerkas {
  versi: string; tahunDasar: number; zones: Zone[]; facilities: FasilitasBerkas[];
  waktu?: Partial<Record<Mode, TravelMatrix>>; catatan?: string[];
}

// ---- penyaring sumber -----------------------------------------------------------------------------------

/** Titik dengan sekurang-kurangnya sekian entri BERNAMA BERBEDA pada koordinat identik dianggap penanda wilayah (geokode kota/kabupaten), bukan bangunan. */
export const AMBANG_TITIK_ARTEFAK = 4;

export interface AturanNama { kode: string; alasan: string; pola: RegExp; /** bila ada, aturan hanya berlaku untuk keluarga ini */ keluarga?: Family }

/**
 * Aturan nama yang konservatif: hanya nama yang jelas bukan fasilitas layanan publik pada keluarga tempat sumber menaruhnya.
 * Setiap aturan punya kode dan alasan yang ditulis ke catatan dunia bersama jumlah entri yang dibuang.
 */
export const ATURAN_NAMA: AturanNama[] = [
  { kode: "hunian", alasan: "kompleks perumahan atau rumah dinas (hunian, bukan layanan publik)",
    pola: /^(perumahan|perum\s(?!perhutani|pegadaian|bulog|damri)|rumah\s(subsidi|dinas)\b|cluster\b|(griya|puri)\s(?!.*(care|klinik|sehat|medika|husada|tpq|ponpes|masjid)))|\bresidence\b/i },
  { kode: "komersial", alasan: "usaha swasta, iklan, atau jasa keuangan yang bukan fasilitas layanan publik",
    pola: /^(toko|pt\.?|cv\.?|ud\.?)\s|\bspbu\b|\bnursery\b|\btour\s*&\s*travel\b|\bwestern union\b|\bgaransi kekalahan\b|\bdekorasi\b|\bevent organizer\b|^(lesehan|warung|rumah makan)\b/i },
  { kode: "tidak_aktif", alasan: "ditandai bekas/eks/mantan (tidak beroperasi)", pola: /^(bekas|eks|mantan)\s/i },
  { kode: "luar_kendal", alasan: "nama menunjuk tempat di luar Kabupaten Kendal (geokode keliru)", pola: /\b(surabaya|surabya|melaka|malaysia)\b|bandara\s+juanda/i },
  { kode: "bukan_kantor", alasan: "makam atau tempat ibadah yang tercatat sebagai kantor pemerintahan", keluarga: "pemerintahan", pola: /^(makam|masjid|mushola|musholla)\b/i },
  // ---- keluarga kecil: salah klasifikasi sumber yang terbukti pada tinjauan (nama menunjuk jenis lain dengan jelas) ----
  { kode: "badan_air", alasan: "sungai, kali, atau bendung yang tercatat sebagai penyedia utilitas (badan air, bukan instalasi layanan; kapasitas sambungan tak berlaku)", keluarga: "utilitas",
    pola: /^(kali|sungai|bendung(an)?|waduk|embung)\b/i },
  { kode: "kantor_pemerintah_di_budaya", alasan: "balai desa atau kantor pemerintahan yang tercatat sebagai fasilitas budaya (jenis lain, tercatat di keluarga pemerintahan)", keluarga: "budaya",
    pola: /^(balai\s+desa|kantor\s+(desa|kepala\s+desa|kelurahan|kecamatan)|pemerintah\s+desa)\b/i },
  { kode: "sekolah_di_budaya", alasan: "sekolah atau madrasah yang tercatat sebagai fasilitas budaya (jenis lain, tercatat di keluarga pendidikan)", keluarga: "budaya",
    pola: /^(sd|sdn|mi|min|smp|smpn|mts|mtsn|sma|sman|smk|smkn|ma|man|tk|ra|paud)\b|^(sekolah|madrasah)\b/i },
  { kode: "nama_wilayah_di_budaya", alasan: "nama dusun atau dukuh (nama wilayah, bukan bangunan atau lembaga budaya)", keluarga: "budaya", pola: /^(dusun|dukuh)\s/i },
  { kode: "jasa_keuangan_di_pendidikan", alasan: "bank atau lembaga keuangan yang tercatat sebagai fasilitas pendidikan", keluarga: "pendidikan", pola: /^bank\b/i },
];

export interface LaporanSaring { dibuang: number; perAlasan: Array<{ kode: string; alasan: string; jumlah: number }> }

/** Mengembalikan kode alasan pembuangan per entri (null = dipertahankan). Murni dan deterministik. */
export function saringSumber(fas: ReadonlyArray<Pick<FasilitasBerkas, "nama" | "family" | "lon" | "lat">>): Array<string | null> {
  const alasan: Array<string | null> = fas.map(() => null);
  // (a) titik koordinat identik dengan >= AMBANG_TITIK_ARTEFAK nama berbeda: artefak geokode wilayah
  const titik = new Map<string, number[]>();
  fas.forEach((f, i) => { const k = `${f.lon.toFixed(6)},${f.lat.toFixed(6)}`; const a = titik.get(k); if (a) a.push(i); else titik.set(k, [i]); });
  for (const idx of titik.values()) {
    if (new Set(idx.map(i => normalisasiNama(fas[i].nama))).size >= AMBANG_TITIK_ARTEFAK) for (const i of idx) alasan[i] = "titik_artefak";
  }
  // (b) aturan nama
  fas.forEach((f, i) => {
    if (alasan[i]) return;
    for (const a of ATURAN_NAMA) if ((!a.keluarga || a.keluarga === f.family) && a.pola.test(f.nama.trim())) { alasan[i] = a.kode; break; }
  });
  return alasan;
}

const POLA_TELEPON = /[\s,;:\-–(]*\b(?:no\.?\s*(?:hp|telp?|wa)|hp|telp?|tlp|phone?|phon|wa)\b\.?\s*:?\s*\+?[\d][\d\s().\-]{6,}\)?|[\s,;:\-–(]*(?:\+62|\b0)8\d[\d\s.\-]{7,}\d/gi;

/** Nama tampilan tanpa nomor telepon (id tidak berubah). Bila hasilnya kosong, nama asli dipertahankan. */
export function bersihkanNama(nama: string): string {
  const b = nama.replace(POLA_TELEPON, "").replace(/\s{2,}/g, " ").replace(/^[\s,;:\-–]+|[\s,;:\-–]+$/g, "");
  return b.length >= 2 ? b : nama;
}

// ---- penggabungan ganda ----------------------------------------------------------------------------------

/** Dua entri dianggap bangunan yang sama bila keluarga sama, berjarak paling jauh sekian meter, dan nama (ternormalisasi, tidak generik) identik atau saling memuat. */
export const JARAK_GANDA_M = 300;
/** Panjang minimum (karakter alfanumerik) nama yang lebih pendek agar pemuatan satu nama oleh nama lain dihitung sama. */
export const PANJANG_MUAT_MIN = 8;

export const normalisasiNama = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
const tokenNama = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** Kata yang, bila hanya itu isi nama, membuat nama tak membedakan satu entri dari entri lain (jenis, bukan identitas). */
const KATA_GENERIK = new Set(["tanpa", "nama", "praktik", "perorangan", "tidak", "disimpan", "pasar", "masjid", "mushola", "musholla", "gereja", "vihara", "pura",
  "taman", "lapangan", "kantor", "balai", "desa", "kelurahan", "kecamatan", "puskesmas", "sekolah", "sd", "smp", "sma", "smk", "mi", "mts", "ma", "tk", "paud", "kb", "tpq"]);

/** Nama kosong, "(tanpa nama)", "(praktik perorangan; ...)", pendek, atau hanya kata jenis: tidak pernah dianggap sama dengan entri lain. */
export function namaGenerik(nama: string): boolean {
  const k = tokenNama(nama);
  return normalisasiNama(nama).length < 5 || k.every(x => KATA_GENERIK.has(x));
}

/** Nama dianggap merujuk bangunan yang sama: ternormalisasi identik, atau token pendek termuat berurutan pada nama panjang (≥ PANJANG_MUAT_MIN karakter). */
export function namaSama(a: string, b: string): boolean {
  if (namaGenerik(a) || namaGenerik(b)) return false;
  const na = normalisasiNama(a), nb = normalisasiNama(b);
  if (na === nb) return true;
  const [pendek, panjang] = na.length <= nb.length ? [a, b] : [b, a];
  if (normalisasiNama(pendek).length < PANJANG_MUAT_MIN) return false;
  const tp = tokenNama(pendek), tl = tokenNama(panjang);
  for (let i = 0; i + tp.length <= tl.length; i++) if (tp.every((t, k) => tl[i + k] === t)) return true;
  return false;
}

const jarakM = (a: Pick<Facility, "lon" | "lat">, b: Pick<Facility, "lon" | "lat">) => 1000 * haversineKm(a.lon, a.lat, b.lon, b.lat);

/**
 * Kelompok entri ganda. Pengelompokan serakah menurut urutan: tiap entri bergabung ke kelompok pertama yang perwakilannya (entri pertama)
 * sekeluarga, berjarak ≤ JARAK_GANDA_M, dan bernama sama; jadi setiap anggota berada dalam JARAK_GANDA_M dari perwakilan dan rantai panjang tak terbentuk.
 * Mengembalikan, untuk tiap entri, indeks perwakilan kelompoknya (dirinya sendiri bila tunggal).
 */
export function kelompokGanda(fas: ReadonlyArray<Pick<Facility, "nama" | "family" | "lon" | "lat">>): number[] {
  const wakil: number[] = fas.map((_, i) => i);
  const perKeluarga = new Map<Family, number[]>();
  fas.forEach((f, i) => {
    const daftar = perKeluarga.get(f.family) ?? [];
    for (const w of daftar) {
      if (Math.abs(fas[w].lat - f.lat) > 0.004 || Math.abs(fas[w].lon - f.lon) > 0.004) continue; // ≈ 440 m: tapis murah sebelum haversine
      if (jarakM(fas[w], f) <= JARAK_GANDA_M && namaSama(fas[w].nama, f.nama)) { wakil[i] = w; break; }
    }
    if (wakil[i] === i) daftar.push(i);
    perKeluarga.set(f.family, daftar);
  });
  return wakil;
}

/** Petakan ulang matriks waktu: `peta[lama]` = indeks baru atau -1 (dibuang). Waktu terkecil dipertahankan bila beberapa entri lama menyatu. */
function petakanWaktu(waktu: World["waktu"], peta: number[]): World["waktu"] {
  if (!waktu) return waktu;
  const hasil: NonNullable<World["waktu"]> = {};
  for (const mode of Object.keys(waktu) as Mode[]) {
    const m = waktu[mode]; if (!m) continue;
    hasil[mode] = { ...m, rows: m.rows.map(r => {
      const t = new Map<number, number>();
      r.f.forEach((fi, k) => { const ni = peta[fi]; if (ni === undefined || ni < 0) return; const lama = t.get(ni); if (lama === undefined || r.t[k] < lama) t.set(ni, r.t[k]); });
      const urut = [...t.entries()].sort((a, b) => a[0] - b[0]);
      return { f: urut.map(e => e[0]), t: urut.map(e => e[1]) };
    }) };
  }
  return hasil;
}

export function normalisasiDunia(berkas: DuniaBerkas): World {
  const alasan = saringSumber(berkas.facilities);
  const semua: Facility[] = berkas.facilities.map(f => {
    if (!FAMILIES.includes(f.family)) throw new Error(`Keluarga tak dikenal: ${f.family}`);
    const diketahui = typeof f.kapasitas === "number" && Number.isFinite(f.kapasitas) && f.kapasitas >= 0;
    return {
      id: f.id, nama: bersihkanNama(f.nama), family: f.family, lon: f.lon, lat: f.lat, zoneId: f.zoneId,
      kapasitas: diketahui ? (f.kapasitas as number) : FAMILY_PARAMS[f.family].kapasitasBawaan,
      statusKapasitas: diketahui ? (f.statusKapasitas ?? "asumsi") : "asumsi",
      ...(f.jam ? { jam: f.jam } : {}),
    };
  });
  // (1) saring; (3) gabung ganda di antara yang tersisa
  const sisa = semua.map((_, i) => i).filter(i => alasan[i] === null);
  const wakilSisa = kelompokGanda(sisa.map(i => semua[i]));
  const peta: number[] = semua.map(() => -1);
  const keluar: Facility[] = [];
  const indeksBaru = new Map<number, number>(); // indeks lama perwakilan → indeks baru
  sisa.forEach((lama, s) => { if (wakilSisa[s] === s) { indeksBaru.set(lama, keluar.length); keluar.push(semua[lama]); } });
  sisa.forEach((lama, s) => { peta[lama] = indeksBaru.get(sisa[wakilSisa[s]]) as number; });
  const digabung = sisa.length - keluar.length;
  const waktu = (keluar.length === semua.length) ? berkas.waktu : petakanWaktu(berkas.waktu, peta);

  const catatan = [...(berkas.catatan ?? [])];
  const dibuang = semua.length - sisa.length;
  const namaDibuang = (kode: string) => {
    const n = berkas.facilities.filter((_, i) => alasan[i] === kode).map(f => bersihkanNama(f.nama));
    return n.slice(0, 8).join("; ") + (n.length > 8 ? `; dan ${n.length - 8} lainnya` : "");
  };
  if (dibuang > 0) {
    const hitung = new Map<string, number>(); alasan.forEach(a => { if (a) hitung.set(a, (hitung.get(a) ?? 0) + 1); });
    const rinci: string[] = [];
    if (hitung.has("titik_artefak")) rinci.push(`${hitung.get("titik_artefak")} entri pada titik koordinat identik dengan ≥ ${AMBANG_TITIK_ARTEFAK} nama berbeda (penanda wilayah hasil geokode, bukan bangunan)`);
    for (const a of ATURAN_NAMA) if (hitung.has(a.kode)) rinci.push(`${hitung.get(a.kode)} entri ${a.alasan}${a.keluarga ? ` [${a.kode}: ${namaDibuang(a.kode)}]` : ""}`);
    catatan.push(`Penyaringan sumber: ${dibuang} dari ${semua.length} entri fasilitas dibuang sebelum simulasi (${rinci.join("; ")}). Aturan nama sengaja sempit (kata kunci yang jelas bukan layanan publik) agar fasilitas nyata tidak ikut terbuang; daftar aturan ada pada ATURAN_NAMA (dunia.ts).`);
  }
  if (digabung > 0) catatan.push(`${digabung} fasilitas ganda digabung menjadi satu agar kapasitas tidak terhitung dua kali: keluarga sama, berjarak ≤ ${JARAK_GANDA_M} m, dan nama ternormalisasi identik atau satu memuat yang lain (≥ ${PANJANG_MUAT_MIN} karakter). Nama kosong, "(tanpa nama)", dan nama generik tidak pernah dianggap sama; dua entri BERBEDA nama yang berdekatan tetap terpisah (bisa saja bangunan sama dengan dua nama; itu menaikkan kapasitas sedikit). Kapasitas yang dipakai adalah milik entri pertama.`);
  if (dibuang > 0 || digabung > 0) catatan.push(`Fasilitas yang dipakai simulasi: ${keluar.length} dari ${semua.length} entri sumber.`);
  const dunia: World = { versi: berkas.versi, tahunDasar: berkas.tahunDasar, zones: berkas.zones, facilities: keluar, waktu, catatan };
  const kurang = daftarKeluargaDataKurang(dunia);
  if (kurang.length) {
    catatan.push(`Keluarga dengan data kurang (kurang dari ${AMBANG_DATA_KURANG} fasilitas berkapasitas): ${kurang.map(k => `${k.family} (${k.nFasilitas})`).join(", ")}. Angka per keluarga tetap dihitung, tetapi keluarga ini tidak diikutkan dalam rata-rata lintas keluarga karena satu fasilitas saja dapat menggeser rata-ratanya.`);
  }
  catatan.push(`Status data per atribut (bukan per fasilitas): ${ATRIBUT_FASILITAS.map(a => `${a.label} ${a.statusUmum.replace("_", " ")}`).join("; ")}. Rincian jumlah ada pada ringkasanData(dunia).`);
  return dunia;
}

// ---- status data per ATRIBUT -------------------------------------------------------------------------------------------------

export type AtributFasilitas = "nama" | "koordinat" | "keluarga" | "kapasitas" | "jam_buka" | "waktu_tempuh";

export interface InfoAtribut {
  atribut: AtributFasilitas; label: string;
  /** Status yang berlaku untuk hampir semua fasilitas pada data Kendal saat ini (kapasitas dan jam bergantung pada isian tiap fasilitas). */
  statusUmum: Status;
  /** Asal atribut dalam bahasa awam. */
  asal: string;
}

export const ATRIBUT_FASILITAS: readonly InfoAtribut[] = [
  { atribut: "nama", label: "nama", statusUmum: "teramati", asal: "Nama tercatat pada sumber lokasi publik (Overture Maps); belum dicocokkan dengan pengecekan lapangan, dan sebagian entri bernama kosong." },
  { atribut: "koordinat", label: "koordinat", statusUmum: "teramati", asal: "Titik pintu pertama aset pada sumber lokasi publik; bukan hasil survei lapangan, dan sebagian titik kurang tepat (jarak ke jalan terdekat dilaporkan pada catatan dunia)." },
  { atribut: "keluarga", label: "keluarga layanan", statusUmum: "diestimasi", asal: "Hasil pemetaan otomatis kategori sumber ke keluarga layanan, sebagian dari nama; ada salah klasifikasi yang sudah ditemukan dan disaring, dan mungkin masih ada yang tersisa." },
  { atribut: "kapasitas", label: "kapasitas", statusUmum: "asumsi", asal: "Sumber tidak memuat kapasitas; dipakai nilai bawaan per keluarga (parameter.ts) yang sama untuk semua fasilitas sekeluarga." },
  { atribut: "jam_buka", label: "jam buka", statusUmum: "belum_tersedia", asal: "Sumber tidak memuat jam buka; kosong berarti tidak diketahui, bukan tutup." },
  { atribut: "waktu_tempuh", label: "waktu tempuh", statusUmum: "diestimasi", asal: "Dihitung dari jaringan jalan OSM dengan kecepatan per kelas jalan yang berstatus asumsi; bila matriks jalan tidak ada, garis lurus dikali faktor kelokan (asumsi)." },
];

/**
 * Status satu atribut satu fasilitas. `world` hanya perlu untuk waktu_tempuh: tanpa matriks jaringan jalan, waktu tempuh adalah asumsi garis lurus.
 * Kapasitas mengikuti isian fasilitas (statusKapasitas); jam buka teramati hanya bila fasilitas memuat jam.
 */
export function statusAtribut(f: Pick<Facility, "statusKapasitas" | "jam">, atribut: AtributFasilitas, world?: Pick<World, "waktu">): Status {
  switch (atribut) {
    case "nama": case "koordinat": return "teramati";
    case "keluarga": return "diestimasi";
    case "kapasitas": return f.statusKapasitas;
    case "jam_buka": return f.jam ? "teramati" : "belum_tersedia";
    case "waktu_tempuh": {
      if (!world) return "diestimasi";
      return MODES.some(m => world.waktu?.[m]?.sumber === "jaringan_jalan") ? "diestimasi" : "asumsi";
    }
  }
}

const STATUS_SEMUA: readonly Status[] = ["teramati", "diestimasi", "asumsi", "belum_tersedia"];
const hitungStatus = (daftar: Status[]): Record<Status, number> => {
  const h = Object.fromEntries(STATUS_SEMUA.map(x => [x, 0])) as Record<Status, number>;
  for (const x of daftar) h[x]++;
  return h;
};

// ---- keluarga berdata kurang ---------------------------------------------------------------------------------------------------

/** Kurang dari ini fasilitas berkapasitas: keluarga ditandai data_kurang dan TIDAK ikut rata-rata lintas keluarga di HUD (satu fasilitas menggeser rata-rata). Model ML punya ambang sendiri (20 fasilitas). */
export const AMBANG_DATA_KURANG = 5;

export interface DataKeluarga {
  family: Family; nFasilitas: number; nBerkapasitas: number; kapasitasTotal: number;
  /** true bila nBerkapasitas < AMBANG_DATA_KURANG: tidak masuk rata-rata lintas keluarga. */
  dataKurang: boolean; alasan: string | null;
}

export function dataKeluarga(world: Pick<World, "facilities">): Record<Family, DataKeluarga> {
  const hasil = {} as Record<Family, DataKeluarga>;
  for (const family of FAMILIES) {
    const fs = world.facilities.filter(f => f.family === family);
    const aktif = fs.filter(f => f.kapasitas > 0);
    const kurang = aktif.length < AMBANG_DATA_KURANG;
    hasil[family] = {
      family, nFasilitas: fs.length, nBerkapasitas: aktif.length, kapasitasTotal: aktif.reduce((t, f) => t + f.kapasitas, 0), dataKurang: kurang,
      alasan: kurang ? (fs.length === 0 ? "tidak ada fasilitas pada data" : `hanya ${aktif.length} fasilitas berkapasitas (minimal ${AMBANG_DATA_KURANG} agar rata-rata bermakna)`) : null,
    };
  }
  return hasil;
}

export function daftarKeluargaDataKurang(world: Pick<World, "facilities">): DataKeluarga[] {
  return Object.values(dataKeluarga(world)).filter(d => d.dataKurang && d.nFasilitas > 0);
}

/** Keluarga yang boleh ikut rata-rata lintas keluarga (HUD): kebalikan dari dataKurang. Himpunan ini yang dipakai UI. */
export function keluargaUntukRataRata(world: Pick<World, "facilities">): Family[] {
  const d = dataKeluarga(world);
  return FAMILIES.filter(f => !d[f].dataKurang);
}

export interface RingkasanData {
  jumlahFasilitas: number; jumlahZona: number;
  /** Jumlah fasilitas per status untuk tiap atribut. */
  perAtribut: Record<AtributFasilitas, Record<Status, number>>;
  /** Status penduduk zona (satu-satunya atribut zona yang berstatus). */
  penduduk: Record<Status, number>;
  keluarga: DataKeluarga[];
  /** Kalimat awam yang siap ditampilkan. */
  kalimat: string[];
}

/** Ringkasan jujur kualitas data dunia: jumlah per status per atribut. Murni; dipakai UI dan uji. */
export function ringkasanData(world: World): RingkasanData {
  const perAtribut = Object.fromEntries(ATRIBUT_FASILITAS.map(a => [a.atribut, hitungStatus(world.facilities.map(f => statusAtribut(f, a.atribut, world)))])) as RingkasanData["perAtribut"];
  const penduduk = hitungStatus(world.zones.map(z => z.statusPenduduk));
  const keluarga = Object.values(dataKeluarga(world));
  const n = world.facilities.length;
  const kalimat = ATRIBUT_FASILITAS.map(a => {
    const h = perAtribut[a.atribut];
    const bagian = STATUS_SEMUA.filter(x => h[x] > 0).map(x => `${h[x]} ${x.replace("_", " ")}`);
    return `${a.label}: ${bagian.join(", ")} dari ${n} fasilitas. ${a.asal}`;
  });
  const pend = STATUS_SEMUA.filter(x => penduduk[x] > 0).map(x => `${penduduk[x]} ${x.replace("_", " ")}`);
  kalimat.push(`penduduk per desa: ${pend.join(", ")} dari ${world.zones.length} desa. Estimasi alokasi proporsional, bukan data resmi per desa.`);
  return { jumlahFasilitas: n, jumlahZona: world.zones.length, perAtribut, penduduk, keluarga, kalimat };
}

/** Kunci untuk tabel kecil dipakai ulang oleh mesin dan UI. */
export function indeksZona(world: World): Map<string, number> {
  return new Map(world.zones.map((z, i) => [z.id, i]));
}
