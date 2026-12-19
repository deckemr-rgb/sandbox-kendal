import type { Facility, Family, Mode, Project, ProjectCheck, World, YearResult, ZoneFamilyResult } from "./mesin/jenis.ts";
import { ASSUMPTIONS } from "./mesin/parameter.ts";
import { haversineKm, waktuTempuhMenit } from "./mesin/rumus.ts";
import { mulaiOperasi, type Konteks } from "./mesin/simulasi.ts";
import { ringkasLajuPenduduk } from "./mesin/dinamika.ts";
import { JENIS_LABEL, idAngka, nf0, nf2, rp } from "./format.ts";

/**
 * Hasil upaya memasang proyek dari panel (katalog, usulan). Penangan di ruang-simulasi.tsx mengembalikan `ok: true` bila proyek benar-benar masuk skenario;
 * bila ditolak, `alasan` berisi kalimat awam dari mesin dan saran (anggaran minimal, tahun mulai paling awal yang layak) bila diketahui.
 */
export type HasilPasang = { ok: true } | { ok: false; alasan: string[]; saranAnggaranMiliar?: number; saranMulaiTahun?: number };

/**
 * Anggaran tahunan paling kecil (Rp miliar, dibulatkan ke atas ke Rp10 juta) yang membuat SEMUA tahun yang melampaui batas menjadi muat:
 * kebutuhan terbesar di antara tahun yang melanggar. Undefined bila penolakan bukan soal anggaran.
 */
export function saranAnggaranDariCek(cek: Pick<ProjectCheck, "pelanggaran">): number | undefined {
  const t = cek.pelanggaran.map(v => v.terpakai).filter(v => Number.isFinite(v) && v > 0);
  return t.length ? Math.ceil(Math.max(...t) * 100 - 1e-9) / 100 : undefined;
}

/**
 * Hasil cekProyek mesin → HasilPasang untuk panel. Pelanggaran anggaran: ringkasan dan solusi dari mesin (satu kalimat tiap, tidak diulang per tahun);
 * penolakan lain: alasan dari mesin. Saran anggaran dan tahun mulai paling awal yang layak disertakan bila diketahui.
 */
export function hasilDariCek(cek: ProjectCheck): HasilPasang {
  if (cek.ok) return { ok: true };
  const v = cek.pelanggaran[0];
  const alasan = v ? [cek.ringkas ?? cek.alasan[0], cek.solusi].filter((x): x is string => Boolean(x)) : cek.alasan.length ? cek.alasan : [cek.ringkas ?? "Proyek tidak dapat dipasang."];
  const saranMulai = cek.pelanggaran.map(x => x.saranMulai).find((x): x is number => x !== null && x !== undefined);
  return { ok: false, alasan: alasan.map(idAngka), saranAnggaranMiliar: saranAnggaranDariCek(cek), ...(saranMulai !== undefined ? { saranMulaiTahun: saranMulai } : {}) };
}

export interface Terdekat { fas: Facility; menit: number }

/** Fasilitas keluarga terdekat dari zona menurut moda (matriks jalan bila ada, selain itu garis lurus × kelokan). */
export function terdekat(world: World, zonaIdx: number, family: Family, mode: Mode, k = 5): Terdekat[] {
  const zona = world.zones[zonaIdx];
  const row = world.waktu?.[mode]?.rows[zonaIdx];
  let daftar: Terdekat[];
  if (row) daftar = row.f.flatMap((fi, n) => world.facilities[fi].family === family ? [{ fas: world.facilities[fi], menit: row.t[n] }] : []);
  else daftar = world.facilities.filter(f => f.family === family)
    .map(f => ({ fas: f, menit: waktuTempuhMenit(haversineKm(zona.lon, zona.lat, f.lon, f.lat), mode, ASSUMPTIONS) }));
  return daftar.sort((a, b) => a.menit - b.menit || a.fas.id.localeCompare(b.fas.id)).slice(0, k);
}

export function hasilZona(tahun: YearResult, family: Family): Map<string, ZoneFamilyResult> {
  return new Map(tahun.perKeluarga[family].zones.map(z => [z.zoneId, z]));
}

/**
 * Laju pertumbuhan penduduk yang dipakai mesin pada `tahun` (pertumbuhan tahun−1 → tahun) dalam kalimat awam: rentang antarkecamatan dan asalnya.
 * Laju tiap kecamatan dari data BPS berstatus diestimasi; kecamatan di luar tabel memakai nilai global yang berstatus asumsi. Menggantikan kalimat "0,8% per tahun" yang seragam.
 */
export function ringkasLajuTeks(zones: ReadonlyArray<{ penduduk: number; kecamatanId: string }>, tahun: number): string {
  const r = ringkasLajuPenduduk(ASSUMPTIONS, zones, tahun);
  const pct = (v: number) => nf2.format(v * 100);
  const rentang = pct(r.min) === pct(r.maks) ? `${pct(r.min)}%` : `${pct(r.min)}–${pct(r.maks)}%`;
  const asal = r.kecamatanData > 0 ? "diestimasi dari statistik BPS" : "asumsi";
  const sisa = r.kecamatanData > 0 && r.kecamatanGlobal > 0 ? `; ${nf0.format(r.kecamatanGlobal)} kecamatan di luar tabel BPS memakai ${pct(ASSUMPTIONS.pertumbuhanPendudukPerTahun)}% (asumsi)` : "";
  return `${rentang} per tahun menurut kecamatan (${asal}${sisa})`;
}

/** Semua kecamatan pada tabel BPS sebagai zona semu (penduduk 1), untuk ringkasan laju di tempat yang tidak memegang dunia (panel Rumus). */
export function zonaKecamatanBps(): { penduduk: number; kecamatanId: string }[] {
  return Object.keys(ASSUMPTIONS.jalurPenduduk?.laju ?? {}).map(kecamatanId => ({ penduduk: 1, kecamatanId }));
}

export function peristiwaTahun(ctx: Konteks, proyek: Project[], tahun: number): string[] {
  const log: string[] = [];
  if (tahun > ctx.world.tahunDasar) log.push(`Penduduk tumbuh ${ringkasLajuTeks(ctx.world.zones, tahun)}.`);
  for (const p of proyek) {
    if (p.mulai === tahun) log.push(`Mulai: ${p.nama} (${JENIS_LABEL[p.jenis].toLowerCase()}).`);
    if (mulaiOperasi(p) === tahun) log.push(`Beroperasi: ${p.nama}; kapasitas naik bertahap ${ASSUMPTIONS.rampTahun} tahun.`);
    if ((p.penutupan ?? 0) > 0 && p.mulai === tahun) log.push(`${p.nama}: sebagian kapasitas tertutup selama pembangunan.`);
  }
  return log;
}

let urut = 0;
export const idProyek = () => `p${++urut}`;
export function setUrut(n: number) { urut = Math.max(urut, n); }

/**
 * Teks penolakan ringkas (≤ 40 kata), solusi di awal. Pelanggaran anggaran disusun dari data terstruktur (satu kalimat, tidak diulang per tahun);
 * selain itu dipakai `ringkas` dari mesin, lalu `alasan` pertama. Proyek terpasang yang sudah melampaui anggaran dicatat singkat.
 */
export function pesanTolak(cek: ProjectCheck): string {
  const v = cek.pelanggaran[0];
  if (v) {
    const lain = cek.pelanggaran.length - 1;
    const solusi = v.saranMulai !== null && v.saranMulai !== undefined ? `Geser mulai ke ${v.saranMulai} atau naikkan anggaran tahunan.` : "Turunkan biaya, perkecil proyek, atau naikkan anggaran tahunan.";
    return `${solusi} Anggaran ${v.tahun} butuh ${rp(v.terpakai)}, batasnya ${rp(v.batas)}${lain > 0 ? `; ${lain} tahun lain juga melampaui batas` : ""}.`;
  }
  if (cek.ringkas) return idAngka(cek.ringkas);
  const a = cek.alasan;
  return a.length > 1 ? `${idAngka(a[0])} Masih ada ${a.length - 1} masalah lain.` : idAngka(a[0] ?? "");
}

export interface OpsiDesa { id: string; nama: string; kecamatan?: string }
const normal = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Saring desa: substring tanpa peduli huruf besar-kecil pada nama atau kecamatan; yang namanya diawali kata kunci didahulukan. */
export function saringDesa(zonas: OpsiDesa[], kueri: string): OpsiDesa[] {
  const q = normal(kueri.trim());
  if (!q) return zonas;
  const awal: OpsiDesa[] = [], isi: OpsiDesa[] = [];
  for (const z of zonas) {
    const n = normal(z.nama), k = normal(z.kecamatan ?? "");
    if (n.startsWith(q)) awal.push(z);
    else if (n.includes(q) || k.includes(q)) isi.push(z);
  }
  return [...awal, ...isi];
}


/**
 * Menjalankan `kerja` SESUDAH satu putaran gambar (paint), supaya keterangan seperti "Menghitung usulan…" sempat tampil sebelum hitungan berat memblokir halaman.
 * `requestAnimationFrame` lalu `setTimeout(0)` menjamin paint di antaranya; pewaktu cadangan menjalankan `kerja` juga bila tab di latar belakang (rAF tertahan).
 * Hanya berjalan sekali; mengembalikan fungsi pembatal. Aman dipanggil tanpa DOM (uji node): `kerja` langsung dijadwalkan lewat setTimeout.
 */
export function setelahPaint(kerja: () => void, cadanganMs = 120): () => void {
  let selesai = false;
  let a: number | undefined, b: ReturnType<typeof setTimeout> | undefined;
  const raf = (globalThis as { requestAnimationFrame?: (f: () => void) => number }).requestAnimationFrame;
  const caf = (globalThis as { cancelAnimationFrame?: (n: number) => void }).cancelAnimationFrame;
  const bersih = () => { if (a !== undefined && caf) caf(a); clearTimeout(b); clearTimeout(c); };
  const jalan = () => { if (selesai) return; selesai = true; bersih(); kerja(); };
  const c = setTimeout(jalan, cadanganMs);
  if (raf) a = raf(() => { b = setTimeout(jalan, 0); });
  return () => { selesai = true; bersih(); };
}

/**
 * Penanda ukur waktu hitung (dibaca skrip ukur di peramban lewat performance.getEntriesByName): hanya satu entri per nama dipertahankan, tanpa efek bagi pengguna.
 * `mulai` = performance.now() saat hitungan dimulai.
 */
export function tandaUkur(nama: string, mulai: number): void {
  try {
    if (typeof performance === "undefined" || typeof performance.measure !== "function") return;
    performance.clearMeasures(nama);
    performance.measure(nama, { start: mulai, end: performance.now() });
  } catch { /* peramban lama: abaikan */ }
}
