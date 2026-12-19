// Lipatan SPASIAL untuk validasi silang (T5). Dua perbaikan atas pembagian kecamatan lama:
//  1. BLOK MENYATU: kecamatan dikelompokkan menjadi blok yang berdekatan secara geografis (pembagian dua-bagi berulang pada pusat kecamatan, seimbang menurut jumlah sampel),
//     bukan penugasan serakah menurut bobot yang menaruh kecamatan berjauhan dalam satu lipatan dan membiarkan hampir setiap kecamatan uji bertetangga dengan kecamatan latih.
//  2. PENYANGGA: fasilitas latih yang terlalu dekat dengan blok uji disisihkan dari pelatihan, karena fitur sebuah fasilitas dihitung dari zona dan pesaing di sekitarnya
//     (RADIUS_FITUR_MENIT) sehingga fasilitas di seberang batas kecamatan berbagi lingkungan, dan labelnya, dengan fasilitas uji.
// Modul ini murni dan deterministik: tak ada Math.random, tak ada bergantung pada urutan penyisipan Map selain yang diurutkan di sini.
import type { Assumptions, Mode } from "../jenis.ts";
import { ASSUMPTIONS } from "../parameter.ts";
import { hashBenih } from "./acak.ts";
import type { Dataset, Sampel } from "./dunia-sintetis.ts";
import { RADIUS_FITUR_MENIT } from "./fitur.ts";

/** Proyeksi ekuirektangular lokal pada bola yang sama dengan haversineKm (rumus.ts: jari-jari 6371,0088 km); selisih terhadap haversine < 0,1 % pada daerah sekecil Kendal. */
const KM_PER_DERAJAT = (6371.0088 * Math.PI) / 180;

/**
 * Jarak LURUS (km) yang dapat ditempuh dalam `menit` pada `mode`: kebalikan F1 (rumus.ts, t = a_m + 60·κ·d / v_m), yaitu d = (t − a_m)·v_m / (60·κ).
 * Dipakai menurunkan penyangga dari parameter dunia benchmark, bukan dari angka yang dipilih menurut hasil.
 */
export function jarakLurusKm(menit: number, mode: Mode = "motor", a: Pick<Assumptions, "kelokan" | "kecepatanKmJam" | "waktuAksesMenit"> = ASSUMPTIONS): number {
  return (Math.max(0, menit - a.waktuAksesMenit[mode]) * a.kecepatanKmJam[mode]) / (60 * a.kelokan);
}

/**
 * Jangkauan fitur benchmark dalam km: semua fitur sebuah fasilitas dihitung dari zona dan pesaing dalam RADIUS_FITUR_MENIT (30 menit; kernel F2 bernilai nol di luar t0 keluarga,
 * dan jendela fitur memakai max(t0, 30)), moda bawaan motor (moda bawaan sebagian besar keluarga): (30 − 2) × 25 / (60 × 1,3) ≈ 8,97 km.
 * Ini batas ATAS penyangga. Jangkauan pilihan generator (radiusPilihMenit = 60 menit ≈ 18,6 km) lebih jauh lagi, tetapi lebih lebar daripada separuh Kendal (45 × 36 km),
 * sehingga penyangga sebesar itu tidak menyisakan data latih; lihat `pilihPenyangga`.
 */
export const PENYANGGA_KM_ACUAN = jarakLurusKm(RADIUS_FITUR_MENIT);

/** Batas atas penyangga yang dicoba, dibulatkan ke 0,5 km terdekat (≈ 9 km). */
export const PENYANGGA_KM_MAKS = Math.round(PENYANGGA_KM_ACUAN * 2) / 2;
/** Langkah kisi penyangga yang dicoba (km). */
export const LANGKAH_PENYANGGA_KM = 1.5;
/** Kisi penyangga: 0; 1,5; 3; …; PENYANGGA_KM_MAKS. */
export const KANDIDAT_PENYANGGA_KM: readonly number[] = Array.from({ length: Math.floor(PENYANGGA_KM_MAKS / LANGKAH_PENYANGGA_KM) + 1 }, (_, i) => i * LANGKAH_PENYANGGA_KM);
/**
 * Setiap model yang dilatih dalam validasi silang harus mempertahankan sedikitnya bagian ini dari SELURUH fasilitas (ambang kecukupan data, ditetapkan sebelum hasil model dilihat:
 * satu per lima). Penyangga otomatis = nilai terbesar di kisi yang masih memenuhinya.
 */
export const MIN_FRAKSI_LATIH = 0.2;
/** Dua partisi dianggap ulangan yang berbeda bila sedikitnya bagian ini dari pasangan kecamatan berubah status satu-blok/beda-blok (≈ tiga kecamatan pindah pada 20 kecamatan). */
export const JARAK_PARTISI_MIN = 0.1;

// ---------------------------------------------------------------------------------------------------------------------
// Geometri dataset

export interface TitikKm { x: number; y: number }

export interface GeometriDataset {
  /** Pusat tiap kecamatan: rata-rata koordinat zonanya (km). */
  pusat: Map<string, TitikKm>;
  /** Titik zona tiap kecamatan (km). */
  zona: Map<string, TitikKm[]>;
  /** Semua titik milik kecamatan (zona dan fasilitas bersampelnya, km): dasar jarak penyangga. */
  titik: Map<string, TitikKm[]>;
  /** Posisi tiap fasilitas bersampel (km); kunci `${family}|${fasilitasId}`. */
  fasilitas: Map<string, TitikKm & { kecamatanId: string }>;
}

const rata = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

/** Geometri dari dataset: zona dunia (kecamatan, koordinat) dan posisi fasilitas bersampel. Semua keluarga memakai dunia yang sama. */
export function geometriDataset(ds: Pick<Dataset, "konteks" | "sampel">): GeometriDataset {
  const konteks = Object.values(ds.konteks).filter(k => k !== undefined);
  const hasil: GeometriDataset = { pusat: new Map(), zona: new Map(), titik: new Map(), fasilitas: new Map() };
  if (!konteks.length) return hasil;
  const world = konteks[0].masukan.world;
  const lat0 = rata(world.zones.map(z => z.lat)), lon0 = rata(world.zones.map(z => z.lon));
  const kx = KM_PER_DERAJAT * Math.cos((lat0 * Math.PI) / 180);
  const proyek = (lon: number, lat: number): TitikKm => ({ x: (lon - lon0) * kx, y: (lat - lat0) * KM_PER_DERAJAT });
  for (const z of world.zones) {
    const p = proyek(z.lon, z.lat);
    const a = hasil.zona.get(z.kecamatanId);
    if (a) a.push(p); else hasil.zona.set(z.kecamatanId, [p]);
  }
  for (const [id, pts] of hasil.zona) hasil.pusat.set(id, { x: rata(pts.map(p => p.x)), y: rata(pts.map(p => p.y)) });
  for (const [id, pts] of hasil.zona) hasil.titik.set(id, [...pts]);
  for (const s of ds.sampel) {
    const kunci = `${s.family}|${s.fasilitasId}`;
    if (hasil.fasilitas.has(kunci)) continue;
    const k = ds.konteks[s.family];
    const j = k?.indeksLokal.get(s.fasilitasId);
    if (!k || j === undefined) throw new Error(`geometriDataset: posisi fasilitas ${kunci} tidak ditemukan di konteks dunia`);
    const f = k.masukan.fasilitas[j];
    const p = proyek(f.lon, f.lat);
    hasil.fasilitas.set(kunci, { ...p, kecamatanId: s.kecamatanId });
    const a = hasil.titik.get(s.kecamatanId);
    if (a) a.push(p); else hasil.titik.set(s.kecamatanId, [p]);
  }
  return hasil;
}

// ---------------------------------------------------------------------------------------------------------------------
// Blok spasial

export interface AtomKecamatan { id: string; x: number; y: number; bobot: number }

/** Sudut putar (radian, [0, π/2)) untuk ulangan partisi spasial: turunan benih, deterministik. Benih lain → batas blok lain. */
export function sudutPutar(benih: number): number {
  return (hashBenih(benih, "putar-blok") / 4294967296) * (Math.PI / 2);
}

/**
 * Kecamatan → blok (0 … nBlok−1), menyatu secara geografis: dua-bagi berulang pada pusat kecamatan sepanjang sumbu terpanjang (pohon-kd), tiap potongan menurut median berbobot
 * (bobot = jumlah sampel) sehingga blok kira-kira seimbang. Dua blok mana pun terpisah oleh satu garis lurus (pada sistem koordinat yang diputar `sudut` radian).
 * Penomoran blok: menurut pusat bobot blok (sumbu u lalu v), jadi nomor lipatan tidak bergantung urutan masukan. Deterministik.
 */
export function blokSpasial(atom: ReadonlyArray<AtomKecamatan>, nBlok: number, sudut = 0): Map<string, number> {
  if (!(nBlok >= 1)) throw new Error("blokSpasial: nBlok minimal 1");
  if (atom.length < nBlok) throw new Error(`Kelompok kecamatan kurang: ${atom.length} kecamatan untuk ${nBlok} lipatan`);
  const c = Math.cos(sudut), s = Math.sin(sudut);
  interface Titik { id: string; bobot: number; u: number; v: number }
  const titik: Titik[] = atom.map(a => ({ id: a.id, bobot: a.bobot, u: a.x * c + a.y * s, v: -a.x * s + a.y * c }));
  const blok: Titik[][] = [];
  const rentang = (t: Titik[], k: "u" | "v") => { let lo = Infinity, hi = -Infinity; for (const p of t) { if (p[k] < lo) lo = p[k]; if (p[k] > hi) hi = p[k]; } return hi - lo; };
  const bagi = (isi: Titik[], k: number): void => {
    if (k === 1) { blok.push(isi); return; }
    const kiri = Math.floor(k / 2), kanan = k - kiri;
    const sumbu: "u" | "v" = rentang(isi, "u") >= rentang(isi, "v") ? "u" : "v";
    const urut = [...isi].sort((p, q) => p[sumbu] - q[sumbu] || (p.id < q.id ? -1 : 1));
    const total = urut.reduce((a, p) => a + p.bobot, 0), target = (total * kiri) / k;
    let terbaik = -1, selisih = Infinity, kum = 0;
    for (let i = 0; i < urut.length - 1; i++) {
      kum += urut[i].bobot;
      if (i + 1 < kiri || urut.length - (i + 1) < kanan) continue; // tiap sisi harus cukup kecamatan untuk blok-bloknya
      const d = Math.abs(kum - target);
      if (d < selisih - 1e-12) { selisih = d; terbaik = i; }
    }
    bagi(urut.slice(0, terbaik + 1), kiri);
    bagi(urut.slice(terbaik + 1), kanan);
  };
  bagi(titik, nBlok);
  const pusatBlok = blok.map((b, idx) => {
    const tot = b.reduce((a, p) => a + p.bobot, 0) || 1;
    return { idx, u: b.reduce((a, p) => a + p.u * p.bobot, 0) / tot, v: b.reduce((a, p) => a + p.v * p.bobot, 0) / tot };
  }).sort((p, q) => p.u - q.u || p.v - q.v || p.idx - q.idx);
  const peta = new Map<string, number>();
  pusatBlok.forEach((pb, nomor) => { for (const p of blok[pb.idx]) peta.set(p.id, nomor); });
  return peta;
}

/** Atom kecamatan dari sampel (bobot = jumlah sampel) dan geometri; kecamatan tanpa koordinat ditolak, bukan ditebak. */
export function atomKecamatan(sampel: ReadonlyArray<Pick<Sampel, "kecamatanId">>, geo: GeometriDataset): AtomKecamatan[] {
  const bobot = new Map<string, number>();
  for (const s of sampel) bobot.set(s.kecamatanId, (bobot.get(s.kecamatanId) ?? 0) + 1);
  return [...bobot.keys()].sort().map(id => {
    const p = geo.pusat.get(id);
    if (!p) throw new Error(`Kecamatan ${id} tidak punya koordinat zona; pembagian spasial tak dapat dibuat`);
    return { id, x: p.x, y: p.y, bobot: bobot.get(id) as number };
  });
}

/** Jarak antar dua partisi kecamatan (kunci sama): bagian pasangan kecamatan yang status "satu blok / beda blok"-nya berbeda. 0 = identik. */
export function jarakPartisi(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number {
  const id = [...a.keys()].filter(k => b.has(k)).sort();
  let beda = 0, pasang = 0;
  for (let i = 0; i < id.length; i++) for (let j = i + 1; j < id.length; j++) {
    pasang++;
    if ((a.get(id[i]) === a.get(id[j])) !== (b.get(id[i]) === b.get(id[j]))) beda++;
  }
  return pasang ? beda / pasang : 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Penyangga

export interface JarakKeBlok {
  /** Kunci fasilitas bersampel, terurut. */
  kunci: string[];
  /** Blok milik tiap fasilitas (menurut kecamatannya); −1 bila kecamatannya tak ada di peta. */
  blok: Int32Array;
  /** jarak[t][i] = jarak terdekat (km) fasilitas i ke titik mana pun milik blok t (zona atau fasilitas); 0 untuk fasilitas blok t sendiri. */
  jarak: Float64Array[];
}

export function hitungJarakKeBlok(geo: GeometriDataset, peta: ReadonlyMap<string, number>, nBlok: number): JarakKeBlok {
  const kunci = [...geo.fasilitas.keys()].sort();
  const blok = Int32Array.from(kunci, k => peta.get((geo.fasilitas.get(k) as { kecamatanId: string }).kecamatanId) ?? -1);
  const titikBlok: TitikKm[][] = Array.from({ length: nBlok }, () => []);
  for (const [kec, e] of [...peta].sort((p, q) => (p[0] < q[0] ? -1 : 1))) { const t = geo.titik.get(kec); if (t) titikBlok[e].push(...t); }
  const jarak = Array.from({ length: nBlok }, (_, e) => {
    const arr = new Float64Array(kunci.length);
    for (let i = 0; i < kunci.length; i++) {
      if (blok[i] === e) { arr[i] = 0; continue; }
      const f = geo.fasilitas.get(kunci[i]) as TitikKm;
      let m = Infinity;
      for (const p of titikBlok[e]) { const d = Math.hypot(p.x - f.x, p.y - f.y); if (d < m) m = d; }
      arr[i] = m;
    }
    return arr;
  });
  return { kunci, blok, jarak };
}

/** Kunci fasilitas di luar blok t yang jaraknya ke blok t < km (disisihkan dari pelatihan model yang mengujikan blok t). */
export function himpunanPenyangga(jb: JarakKeBlok, t: number, km: number): Set<string> {
  const s = new Set<string>();
  if (!(km > 0)) return s;
  for (let i = 0; i < jb.kunci.length; i++) if (jb.blok[i] !== t && jb.jarak[t][i] < km) s.add(jb.kunci[i]);
  return s;
}

export interface RetensiPenyangga { km: number; fraksiMin: number; fraksiMedian: number; nFasilitasMin: number; nFasilitasMedian: number; nFasilitasTotal: number }

/**
 * Berapa fasilitas yang tersisa untuk melatih model (target = blok t dengan penyangga km, pendamping = blok n, keduanya dikeluarkan), untuk SEMUA pasangan terurut (t, n ≠ t):
 * yaitu semua model yang dilatih dalam validasi silang bersarang. Murni geometri; tidak melihat label.
 */
export function retensiPenyangga(jb: JarakKeBlok, nBlok: number, km: number): RetensiPenyangga {
  const total = jb.kunci.length;
  const sisa: number[] = [];
  for (let t = 0; t < nBlok; t++) for (let n = 0; n < nBlok; n++) {
    if (n === t) continue;
    let c = 0;
    for (let i = 0; i < total; i++) if (jb.blok[i] !== t && jb.blok[i] !== n && !(km > 0 && jb.jarak[t][i] < km)) c++;
    sisa.push(c);
  }
  sisa.sort((a, b) => a - b);
  const median = sisa.length ? sisa[Math.floor((sisa.length - 1) / 2)] : 0;
  const min = sisa.length ? sisa[0] : 0;
  return { km, fraksiMin: total ? min / total : 0, fraksiMedian: total ? median / total : 0, nFasilitasMin: min, nFasilitasMedian: median, nFasilitasTotal: total };
}

export interface PilihanPenyangga { km: number; tabel: RetensiPenyangga[]; minFraksi: number }

/** Penyangga otomatis: nilai terbesar di kisi yang membuat SETIAP model validasi silang mempertahankan ≥ minFraksi fasilitas. 0 bila tak ada yang memenuhi. */
export function pilihPenyangga(jb: JarakKeBlok, nBlok: number, opsi: { kandidat?: readonly number[]; minFraksi?: number } = {}): PilihanPenyangga {
  const kandidat = opsi.kandidat ?? KANDIDAT_PENYANGGA_KM, minFraksi = opsi.minFraksi ?? MIN_FRAKSI_LATIH;
  const tabel = kandidat.map(km => retensiPenyangga(jb, nBlok, km));
  let km = 0;
  for (const r of tabel) if (r.fraksiMin >= minFraksi - 1e-12 && r.km > km) km = r.km;
  return { km, tabel, minFraksi };
}

/** Blok terdekat (jarak antar pusat bobot blok) untuk tiap blok; jadi pendamping model uji: dikeluarkan dari pelatihan model uji karena nyaris seluruhnya sudah berada di dalam penyangga. */
export function blokTerdekat(geo: GeometriDataset, peta: ReadonlyMap<string, number>, nBlok: number): number[] {
  const pusat = Array.from({ length: nBlok }, () => ({ x: 0, y: 0, n: 0 }));
  for (const [kec, e] of peta) { const p = geo.pusat.get(kec); if (p) { pusat[e].x += p.x; pusat[e].y += p.y; pusat[e].n++; } }
  return Array.from({ length: nBlok }, (_, t) => {
    let terbaik = -1, jarak = Infinity;
    for (let n = 0; n < nBlok; n++) {
      if (n === t || !pusat[n].n || !pusat[t].n) continue;
      const d = Math.hypot(pusat[n].x / pusat[n].n - pusat[t].x / pusat[t].n, pusat[n].y / pusat[n].n - pusat[t].y / pusat[t].n);
      if (d < jarak - 1e-12) { jarak = d; terbaik = n; }
    }
    return terbaik >= 0 ? terbaik : (t + 1) % nBlok;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Kekompakan partisi (untuk kartu dan uji)

export interface KekompakanPartisi {
  /** Diameter tiap blok: jarak terjauh antar dua pusat kecamatan dalam blok (km); 0 untuk blok satu kecamatan. */
  diameterBlokKm: number[];
  diameterRataKm: number;
  /** Jumlah komponen terhubung tiap blok pada graf ketetanggaan kecamatan (1 = blok menyatu). */
  komponen: number[];
  semuaMenyatu: boolean;
  /** Ambang tetangga (km): dua kecamatan bertetangga bila ada dua zona mereka lebih dekat daripada ini (tanpa poligon batas; 4 × median jarak tetangga terdekat antar zona, supaya zona terpencil tetap terhubung). */
  ambangTetanggaKm: number;
  /** Banyak pasangan blok yang kotak pembatas pusat kecamatannya (sejajar sumbu) saling menimpa. Pada partisi spasial tanpa putaran selalu 0. */
  pasanganKotakTumpangTindih: number;
}

export function kekompakanPartisi(geo: GeometriDataset, peta: ReadonlyMap<string, number>, nBlok: number): KekompakanPartisi {
  const anggota: string[][] = Array.from({ length: nBlok }, () => []);
  for (const [kec, e] of [...peta].sort((p, q) => (p[0] < q[0] ? -1 : 1))) anggota[e].push(kec);
  const jarakKec = (a: string, b: string) => { const p = geo.pusat.get(a), q = geo.pusat.get(b); return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : Infinity; };
  const diameter = anggota.map(b => { let m = 0; for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) m = Math.max(m, jarakKec(b[i], b[j])); return m; });
  // ambang tetangga: 4 × median jarak tetangga terdekat antar zona (seluruh dunia)
  const semuaZona: TitikKm[] = [...geo.zona.values()].flat();
  const nn = semuaZona.map((p, i) => { let m = Infinity; for (let j = 0; j < semuaZona.length; j++) if (j !== i) { const d = Math.hypot(p.x - semuaZona[j].x, p.y - semuaZona[j].y); if (d < m) m = d; } return m; }).filter(Number.isFinite).sort((a, b) => a - b);
  const ambang = nn.length ? 4 * nn[Math.floor((nn.length - 1) / 2)] : 0;
  const bertetangga = (a: string, b: string) => {
    for (const p of geo.zona.get(a) ?? []) for (const q of geo.zona.get(b) ?? []) if (Math.hypot(p.x - q.x, p.y - q.y) < ambang) return true;
    return false;
  };
  const komponen = anggota.map(b => {
    const dikunjungi = new Set<string>();
    let n = 0;
    for (const awal of b) {
      if (dikunjungi.has(awal)) continue;
      n++;
      const tumpuk = [awal]; dikunjungi.add(awal);
      while (tumpuk.length) { const k = tumpuk.pop() as string; for (const m of b) if (!dikunjungi.has(m) && bertetangga(k, m)) { dikunjungi.add(m); tumpuk.push(m); } }
    }
    return n;
  });
  const kotak = anggota.map(b => {
    const p = b.map(k => geo.pusat.get(k)).filter((v): v is TitikKm => !!v);
    return { x0: Math.min(...p.map(v => v.x)), x1: Math.max(...p.map(v => v.x)), y0: Math.min(...p.map(v => v.y)), y1: Math.max(...p.map(v => v.y)) };
  });
  let tumpang = 0;
  for (let i = 0; i < nBlok; i++) for (let j = i + 1; j < nBlok; j++) {
    const a = kotak[i], b = kotak[j];
    if (a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1) tumpang++;
  }
  return { diameterBlokKm: diameter, diameterRataKm: diameter.length ? rata(diameter) : 0, komponen, semuaMenyatu: komponen.every(k => k <= 1), ambangTetanggaKm: ambang, pasanganKotakTumpangTindih: tumpang };
}
