// Mesin umum proyek berbasis templat (F16 kapasitas berantai, F17 antrean dan biaya). Murni dan deterministik.
// Satu simulator untuk semua arketipe: kapasitas sistem = MIN kapasitas tahap; permintaan tumbuh; utilisasi → antrean (Kingman) → biaya per satuan layanan.
import type {
  AksiTemplat, EfekAksi, KondisiSistem, MasukanSistem, NilaiBerlabel, PertumbuhanPermintaan, ProyekUmum, SkenarioPermintaan, TemplatProyek,
} from "./dampak-tipe.ts";
import type { Assumptions, Status } from "./jenis.ts";
import { faktorPenduduk, lajuPendudukTahun } from "./dinamika.ts";
import { dk, dkOrang, haversineKm, ramp } from "./rumus.ts";

/** Pengambil nilai parameter: (kunci, parameter) → angka. Mengganti pengambil = mengganti skenario/sampel/tornado tanpa menyentuh rumus. */
export type Ambil = (kunci: string, nb: NilaiBerlabel) => number;

/** Batas bawah pengali biaya akibat skala ekonomi (agar ekstrapolasi tidak membuat biaya per satuan mendekati nol). */
export const FAKTOR_BIAYA_MIN = 0.35;
/** Batas ρ pada rumus antrean agar waktu tunggu tetap terhingga. */
export const RHO_MAKS = 0.97;

/** Skenario: parameter permintaan memakai rendah/dasar/tinggi sesuai pilihan; semua parameter lain memakai nilai dasar. */
export function ambilSkenario(s: SkenarioPermintaan): Ambil {
  return (k, nb) => (k.startsWith("permintaan:") ? nb.rentang[s] : nb.rentang.dasar);
}
export const ambilDasar: Ambil = ambilSkenario("dasar");

const URUTAN_STATUS: Status[] = ["teramati", "diestimasi", "asumsi", "belum_tersedia"];
export const statusTerlemah = (...s: Status[]): Status => s.reduce((a, b) => (URUTAN_STATUS.indexOf(b) > URUTAN_STATUS.indexOf(a) ? b : a), "teramati" as Status);

// ---------------------------------------------------------------------------------------------------------------------------------
// Kunci parameter (dipakai Monte Carlo, tornado, dan parameterKustom)
// ---------------------------------------------------------------------------------------------------------------------------------
export interface ParameterTercatat { kunci: string; label: string; nb: NilaiBerlabel }

/** Semua parameter berrentang sebuah templat dengan kunci stabil. */
export function daftarParameter(t: TemplatProyek): ParameterTercatat[] {
  const d: ParameterTercatat[] = [];
  const tambah = (kunci: string, label: string, nb: NilaiBerlabel | undefined) => { if (nb) d.push({ kunci, label, nb }); };
  for (const h of t.tahap) tambah(`tahap:${h.id}:kapasitasAwal`, `Kapasitas awal ${h.label}`, h.kapasitasAwal);
  tambah("permintaan:awal", "Permintaan awal", t.permintaan.awal);
  tambah("permintaan:pertumbuhan", "Pertumbuhan permintaan per tahun", t.permintaan.pertumbuhanPerTahun);
  tambah("permintaan:layananPerOrang", "Kebutuhan layanan per orang", t.permintaan.layananPerOrang);
  tambah("biaya:dasar", "Biaya dasar per satuan layanan", t.biaya.dasarPerSatuanRpRibu);
  tambah("biaya:alternatif", "Biaya bila tak terlayani (alternatif)", t.biaya.alternatifPerSatuanRpRibu);
  tambah("biaya:tunggu", "Nilai waktu tunggu per hari", t.biaya.nilaiTungguPerHariRpRibu);
  tambah("biaya:waktuLayanan", "Waktu layanan rata-rata", t.biaya.waktuLayananHari);
  tambah("biaya:variasi", "Variasi kedatangan dan layanan", t.biaya.variasiKuadrat);
  tambah("biaya:rhoKap", "Utilisasi fisik pada kapasitas penuh", t.biaya.utilisasiFisikPadaKapasitas);
  tambah("opexRasio", "Biaya operasi per tahun (bagian dari investasi)", t.opexRasio);
  if (t.ruas) { tambah("ruas:kecepatanAwal", "Kecepatan awal koridor", t.ruas.kecepatanAwalKmJam); tambah("ruas:pangsaWaktu", "Pangsa biaya yang bergantung waktu tempuh", t.ruas.pangsaBiayaWaktu); }
  for (const a of t.aksi) {
    tambah(`aksi:${a.id}:biayaPerSatuan`, `Biaya per ${a.satuanBesaran} (${a.label})`, a.biayaPerSatuan);
    a.efek.forEach((e, i) => tambah(`aksi:${a.id}:efek:${i}`, `Efek ${e.jenis}${e.tahap ? " " + e.tahap : ""} (${a.label})`, { rentang: e.koefisien, status: e.status, sumber: e.sumber, alasan: e.alasan }));
  }
  for (const k of t.dampakTurunan) tambah(`kanal:${k.id}:koefisien`, `Koefisien ${k.label}`, k.koefisien);
  return d;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Fungsi pembantu murni
// ---------------------------------------------------------------------------------------------------------------------------------
export const cariAksi = (t: TemplatProyek, p: Pick<ProyekUmum, "aksiId">): AksiTemplat | undefined => t.aksi.find(a => a.id === p.aksiId);

/** Panjang koridor (km) proyek ruas: dari (lon,lat) ke (lon2,lat2) pada parameterKustom; bila tak ada, sama dengan besaran. */
export function panjangKoridorKm(p: ProyekUmum): number {
  const k = p.parameterKustom;
  if (k && Number.isFinite(k.lon2) && Number.isFinite(k.lat2)) return Math.max(0.001, haversineKm(p.lon, p.lat, k.lon2, k.lat2));
  return Math.max(0.001, p.besaran);
}

/** Tambahan kapasitas (satuan layanan/tahun) dari satu efek pada besaran tertentu: linear atau pangkat. Monoton naik terhadap besaran. */
export function tambahKapasitas(e: EfekAksi, besaran: number, koef: number): number {
  const b = Math.max(0, besaran);
  if (e.pangkat) return koef * (Math.pow(e.pangkat.acuan + b, e.pangkat.eksponen) - Math.pow(e.pangkat.acuan, e.pangkat.eksponen));
  return koef * b;
}

/** Pengali biaya per satuan layanan dari efek skala ekonomi: ((acuan+b)/acuan)^(−ε). ≤ 1 dan monoton turun terhadap besaran. */
export function pengaliBiayaSkala(e: EfekAksi, besaran: number, eps: number): number {
  const acuan = e.pangkat?.acuan ?? 1;
  return Math.pow((acuan + Math.max(0, besaran)) / acuan, -Math.max(0, eps));
}

export const operasiMulai = (p: ProyekUmum) => p.tahunMulai + p.durasiTahun;

/**
 * Pengali biaya proyek dari rentang biaya per satuan aksi: nilai terambil ÷ nilai dasar (1 bila rentang tegas atau dasar ≤ 0). Sebelum ini rentang biaya per satuan terdaftar sebagai parameter
 * tetapi tidak berpengaruh pada hasil (biaya proyek dianggap pasti), sehingga ketidakpastian capex tidak pernah masuk peluang rasio manfaat-biaya ≥ 1 maupun tornado.
 */
export function pengaliBiayaProyek(a: Pick<AksiTemplat, "id" | "biayaPerSatuan">, ambil: Ambil): number {
  const dasar = a.biayaPerSatuan.rentang.dasar;
  return dasar > 0 ? ambil(`aksi:${a.id}:biayaPerSatuan`, a.biayaPerSatuan) / dasar : 1;
}

/** Bobot kernel Gaussian (0–1) sebuah zona terhadap titik layanan menurut waktu tempuh (waktu akses + kelokan × jarak ÷ kecepatan); 0 di luar `menit`. */
function bobotAreaZona(z: { lon: number; lat: number }, lon: number, lat: number, menit: number, kecepatanKmJam: number, kelokan: number, waktuAksesMenit: number): number {
  const t = waktuAksesMenit + (60 * kelokan * haversineKm(lon, lat, z.lon, z.lat)) / kecepatanKmJam;
  if (t > menit) return 0;
  const r = t / menit, tepi = Math.exp(-0.5);
  return (Math.exp(-0.5 * r * r) - tepi) / (1 - tepi);
}

/** Penentu keadaan awal untuk templat di tempat tertentu: penduduk dalam area layanan (kernel Gaussian pada waktu tempuh) dari zona dunia. */
export function pendudukDalamArea(zones: ReadonlyArray<{ lon: number; lat: number; penduduk: number }>, lon: number, lat: number, menit: number, kecepatanKmJam: number, kelokan: number, waktuAksesMenit: number): number {
  let total = 0;
  for (const z of zones) {
    const w = bobotAreaZona(z, lon, lat, menit, kecepatanKmJam, kelokan, waktuAksesMenit);
    if (w > 0) total += z.penduduk * w;
  }
  return total;
}

/** Penduduk dalam area layanan (bobot kernel yang sama dengan `pendudukDalamArea`) dikelompokkan per kecamatan, urutan kemunculan zona; dasar lintasan penduduk area. Kecamatan tanpa bobot tak dimuat. */
export function pendudukDalamAreaPerKecamatan(zones: ReadonlyArray<{ lon: number; lat: number; penduduk: number; kecamatanId: string }>, lon: number, lat: number, menit: number, kecepatanKmJam: number, kelokan: number, waktuAksesMenit: number): Map<string, number> {
  const per = new Map<string, number>();
  for (const z of zones) {
    const w = bobotAreaZona(z, lon, lat, menit, kecepatanKmJam, kelokan, waktuAksesMenit);
    if (w > 0) per.set(z.kecamatanId, (per.get(z.kecamatanId) ?? 0) + z.penduduk * w);
  }
  return per;
}

/**
 * Faktor penduduk area layanan pada tahun (tahunAwal + i) terhadap penduduk tahun dasar dunia, i = 0 … panjang−1: rata-rata faktor kecamatan (F3b, dinamika.ts) terbobot penduduk-area tiap kecamatan.
 * Tepat 1 pada tahun dasar (tak ada pertumbuhan); laju per kecamatan dari data BPS (diestimasi) atau penggantian/asumsi global bila kecamatan di luar tabel. Murni dan deterministik.
 */
export function faktorPendudukAreaPerTahun(a: Assumptions, perKecamatan: ReadonlyMap<string, number>, tahunAwal: number, panjang: number): number[] {
  let dasar = 0;
  const jumlah = new Array<number>(panjang).fill(0);
  for (const [kec, p0] of perKecamatan) {
    dasar += p0;
    let f = faktorPenduduk(a, kec, tahunAwal);
    for (let i = 0; i < panjang; i++) {
      if (i > 0) f *= 1 + lajuPendudukTahun(a, kec, tahunAwal + i);
      jumlah[i] += p0 * f;
    }
  }
  return dasar > 0 ? jumlah.map(v => v / dasar) : jumlah.map(() => 1);
}

/** Nilai lintasan pada indeks i; melewati ujung lintasan, laju tahun terakhir ditahan (tidak terjadi bila lintasan sepanjang horizon penilaian). */
function faktorLintasan(lintasan: ReadonlyArray<number>, i: number): number {
  const n = lintasan.length;
  if (n === 0) return 1;
  if (i < n) return lintasan[i];
  const laju = n >= 2 && lintasan[n - 2] > 0 ? lintasan[n - 1] / lintasan[n - 2] : 1;
  return lintasan[n - 1] * Math.pow(laju, i - (n - 1));
}

/**
 * F3b: faktor permintaan tahun ke-i terhadap permintaan awal, D(i) = D(0) · f(i). Templat berbasis penduduk yang mengisi `pertumbuhanPendudukTersirat` memakai lintasan penduduk area per kecamatan
 * bila masukan menyediakannya: f(i) = lintasan(i) · (1 + g − bagian penduduk)^i (sisa: penuaan, konsumsi per kapita, dst.); selain itu seragam f(i) = (1 + g)^i seperti semula (cadangan berlabel).
 */
export function faktorPermintaan(t: Pick<TemplatProyek, "permintaan">, m: Pick<MasukanSistem, "faktorPendudukArea">, g: number, berbasisPenduduk: boolean): (i: number) => number {
  const gp = t.permintaan.pertumbuhanPendudukTersirat, lintasan = m.faktorPendudukArea;
  if (!berbasisPenduduk || gp === undefined || !lintasan || lintasan.length === 0) return i => Math.pow(1 + g, i);
  const sisa = g - gp;
  return i => faktorLintasan(lintasan, i) * Math.pow(1 + sisa, i);
}

/** Sumber dan laju pertumbuhan permintaan yang benar-benar dipakai simulasi (untuk transparansi di antarmuka): lintasan penduduk per kecamatan (diestimasi) atau pertumbuhan seragam templat (cadangan asumsi). */
export function ringkasPertumbuhanPermintaan(t: TemplatProyek, m: MasukanSistem, ambil: Ambil): PertumbuhanPermintaan {
  const g = ambil("permintaan:pertumbuhan", t.permintaan.pertumbuhanPerTahun);
  const berbasis = t.permintaan.layananPerOrang !== undefined && m.pendudukArea !== undefined;
  const gp = t.permintaan.pertumbuhanPendudukTersirat;
  const dinamis = berbasis && gp !== undefined && (m.faktorPendudukArea?.length ?? 0) > 0;
  const f = faktorPermintaan(t, m, g, berbasis);
  const n = m.horizon - 1;
  const laju = n >= 1 ? Math.pow(f(n) / f(0), 1 / n) - 1 : g;
  const pct = (x: number) => `${dk(100 * x, 2)}%`;
  if (dinamis) {
    const sisa = g - (gp as number);
    return {
      sumber: "lintasan_penduduk", lajuRataRata: laju, status: statusTerlemah("diestimasi", t.permintaan.pertumbuhanPerTahun.status),
      kalimat: `Permintaan tumbuh mengikuti lintasan penduduk area layanan per kecamatan (laju resmi BPS 2024–2025 yang melambat menurut proyeksi kabupaten; diestimasi)${Math.abs(sisa) > 1e-12 ? ` dan bagian lain ${pct(sisa)}/tahun (asumsi)` : ""}; rata-rata ${pct(laju)}/tahun selama ${m.horizon} tahun.`,
    };
  }
  return {
    sumber: "templat", lajuRataRata: g, status: t.permintaan.pertumbuhanPerTahun.status,
    kalimat: `Permintaan tumbuh seragam ${pct(g)}/tahun menurut templat (${t.permintaan.pertumbuhanPerTahun.status})${berbasis && gp !== undefined ? "; lintasan penduduk per kecamatan tidak tersedia pada masukan ini" : ""}.`,
  };
}

export interface EfekPerProyek { proyekId: string; nama: string; aksiId: string; tahap: string; tambahan: number }

// ---------------------------------------------------------------------------------------------------------------------------------
// F16–F17: simulasi tahunan
// ---------------------------------------------------------------------------------------------------------------------------------
/**
 * Simulasi satu sistem (satu lokasi/templat) selama `horizon` tahun. `proyek` yang bukan milik templat atau beraksi tak dikenal diabaikan.
 * F16: C_h(t) = C_h0 + Σ_p r(t−t_p) · efek_kapasitas;  C(t) = min_h C_h(t);  q = min(D, C);  ρ = q/C.
 * F17: ρ' = min(ρmaks, ρ·ρ_K); W = (ρ'/(1−ρ')) · v · τ;  c = c0 · Π skala + W · w;  biaya pengguna per satuan = min(c, alt).
 */
export function simulasiSistem(t: TemplatProyek, proyek: ProyekUmum[], m: MasukanSistem, ambil: Ambil = ambilSkenario(m.skenario)): KondisiSistem[] {
  const mine = proyek.filter(p => p.templatId === t.id && cariAksi(t, p));
  const tahapUrut = [...t.tahap].sort((a, b) => a.urutan - b.urutan);
  const awalTahap: Record<string, number> = {};
  for (const h of t.tahap) awalTahap[h.id] = m.kapasitasAwalSetempat?.[h.id] ?? ambil(`tahap:${h.id}:kapasitasAwal`, h.kapasitasAwal);
  const nominalId = t.tahapNominal ?? tahapUrut[0].id;
  const g = ambil("permintaan:pertumbuhan", t.permintaan.pertumbuhanPerTahun);
  const perOrang = t.permintaan.layananPerOrang && m.pendudukArea !== undefined ? ambil("permintaan:layananPerOrang", t.permintaan.layananPerOrang) : undefined;
  const dAwal = (m.skalaPermintaan ?? 1) * (perOrang !== undefined ? (m.pendudukArea as number) * perOrang : ambil("permintaan:awal", t.permintaan.awal));
  const faktorD = faktorPermintaan(t, m, g, perOrang !== undefined); // F3b: lintasan penduduk per kecamatan bila tersedia, selain itu pertumbuhan seragam templat
  const c0 = ambil("biaya:dasar", t.biaya.dasarPerSatuanRpRibu), alt = ambil("biaya:alternatif", t.biaya.alternatifPerSatuanRpRibu);
  const wTunggu = ambil("biaya:tunggu", t.biaya.nilaiTungguPerHariRpRibu), tau = ambil("biaya:waktuLayanan", t.biaya.waktuLayananHari);
  const vari = ambil("biaya:variasi", t.biaya.variasiKuadrat), rhoK = ambil("biaya:rhoKap", t.biaya.utilisasiFisikPadaKapasitas);
  const opexR = ambil("opexRasio", t.opexRasio);
  const v0 = t.ruas ? ambil("ruas:kecepatanAwal", t.ruas.kecepatanAwalKmJam) : null;
  const pangsaW = t.ruas ? ambil("ruas:pangsaWaktu", t.ruas.pangsaBiayaWaktu) : 0;
  const statusSistem = statusTerlemah(...t.tahap.map(h => h.kapasitasAwal.status), t.permintaan.awal.status, t.biaya.dasarPerSatuanRpRibu.status, t.biaya.alternatifPerSatuanRpRibu.status);

  const hasil: KondisiSistem[] = [];
  for (let i = 0; i < m.horizon; i++) {
    const tahun = m.tahunAwal + i;
    const kap: Record<string, number> = { ...awalTahap };
    let pengaliSkala = 1, gainKecepatan = 0, konstruksi = 0, opexBase = 0;
    const efekProyek: EfekPerProyek[] = [];
    for (const p of mine) {
      const a = cariAksi(t, p) as AksiTemplat;
      // biaya konstruksi ikut rentang biaya per satuan aksi (pengali = nilai terambil ÷ nilai dasar; tepat 1 pada skenario dasar), sehingga ketidakpastian capex masuk Monte Carlo dan tornado
      const biaya = p.biayaMiliar * pengaliBiayaProyek(a, ambil);
      if (tahun >= p.tahunMulai && tahun < operasiMulai(p)) konstruksi += biaya / Math.max(1, p.durasiTahun);
      const k = tahun - operasiMulai(p);
      if (k < 0) continue;
      opexBase += biaya;
      const r = ramp(k, t.waktu.rampaTahun);
      a.efek.forEach((e, ei) => {
        const koef = ambil(`aksi:${a.id}:efek:${ei}`, { rentang: e.koefisien, status: e.status, sumber: e.sumber });
        if (e.jenis === "kapasitas" && e.tahap) {
          const tambah = r * tambahKapasitas(e, p.besaran, koef);
          kap[e.tahap] += tambah;
          efekProyek.push({ proyekId: p.id, nama: p.nama, aksiId: a.id, tahap: e.tahap, tambahan: tambah });
        } else if (e.jenis === "biaya_satuan") {
          pengaliSkala *= 1 - r * (1 - pengaliBiayaSkala(e, p.besaran, koef));
        } else if (e.jenis === "kecepatan") {
          gainKecepatan += r * koef * Math.min(1, p.besaran / panjangKoridorKm(p));
        }
      });
    }
    pengaliSkala = Math.max(FAKTOR_BIAYA_MIN, pengaliSkala);

    // titik sempit: kapasitas terkecil; seri menurut urutan tahap (tie-break tahap lebih awal)
    let sempit = tahapUrut[0].id, sempit2 = tahapUrut[0].id, minC = Infinity, minC2 = Infinity;
    for (const h of tahapUrut) {
      const c = kap[h.id];
      if (c < minC) { minC2 = minC; sempit2 = sempit; minC = c; sempit = h.id; } else if (c < minC2) { minC2 = c; sempit2 = h.id; }
    }
    if (tahapUrut.length === 1) sempit2 = sempit;
    const C = minC;
    const D = dAwal * faktorD(i);
    const q = Math.min(D, C), rho = C > 0 ? q / C : 0;
    const rhoEff = Math.min(RHO_MAKS, rho * rhoK);
    const W = (rhoEff / (1 - rhoEff)) * vari * tau;
    const vEff = v0 === null ? null : Math.min(t.ruas!.kecepatanMaksKmJam, v0 + gainKecepatan);
    const faktorWaktu = v0 === null || vEff === null ? 1 : v0 / vEff;
    const cUnit = c0 * pengaliSkala * (1 - pangsaW + pangsaW * faktorWaktu) + W * wTunggu;
    void alt;

    const nom = kap[nominalId];
    hasil.push({
      tahun, kapasitasTahap: kap, kapasitasSistem: C, titikSempit: sempit, titikSempitBerikut: sempit2,
      kapasitasEfektifFaktor: nom > 0 ? Math.min(1, C / nom) : 1,
      permintaan: D, tertangani: q, tertahan: D - q, utilisasi: rho, tekananPermintaan: C > 0 ? D / C : Infinity,
      antreanHari: W, biayaPerSatuanLayanan: cUnit, kecepatanKmJam: vEff, faktorWaktuTempuh: faktorWaktu,
      biayaKonstruksiMiliar: konstruksi, biayaOperasiMiliar: opexR * opexBase,
      penjelasan: penjelasanTahun(t, mine, tahapUrut, kap, sempit, efekProyek, tahun, D, C),
      status: statusSistem,
    });
  }
  return hasil;
}

/** Biaya pengguna per satuan layanan: pengguna memilih yang termurah antara sistem dan alternatif. Dipakai manfaat pengguna dan rasio manfaat-biaya. */
export const biayaPenggunaSatuan = (k: KondisiSistem, alt: number) => Math.min(k.biayaPerSatuanLayanan, alt);

function penjelasanTahun(t: TemplatProyek, mine: ProyekUmum[], tahap: TemplatProyek["tahap"], kap: Record<string, number>, sempit: string, efek: EfekPerProyek[], tahun: number, D: number, C: number): string {
  const label = (id: string) => tahap.find(h => h.id === id)?.label ?? id;
  const sat = t.permintaan.satuanLayanan;
  const bagian: string[] = [];
  bagian.push(`Titik sempit ${label(sempit)} (${dkOrang(kap[sempit])} ${sat}/tahun) membatasi seluruh sistem; permintaan ${dkOrang(D)} ${sat}/tahun ${D > C ? "melebihi" : "masih di bawah"} kapasitas sistem.`);
  const nonSempit = new Set<string>(), sempitDipakai: string[] = [];
  for (const e of efek) { if (e.tahap === sempit) sempitDipakai.push(e.nama); else if (e.tambahan > 0) nonSempit.add(`${e.nama} (${label(e.tahap)})`); }
  if (sempitDipakai.length) bagian.push(`Proyek yang menaikkan titik sempit: ${[...new Set(sempitDipakai)].join(", ")}.`);
  if (nonSempit.size) bagian.push(`Proyek pada tahap yang bukan titik sempit hampir tidak menambah hasil sampai titik sempit bergeser: ${[...nonSempit].join(", ")}.`);
  const tertunda = mine.filter(p => tahun < operasiMulai(p));
  if (tertunda.length) bagian.push(`Belum beroperasi: ${tertunda.map(p => `${p.nama} (${operasiMulai(p)})`).join(", ")}.`);
  return bagian.join(" ");
}

/** Pengelompokan proyek ke sistem: templat sama dan lokasi saling ≤ radiusKm menjadi satu sistem (greedy, urutan id). */
export function kelompokkanSistem(proyek: ProyekUmum[], radiusKm = 10): Array<{ templatId: string; proyek: ProyekUmum[] }> {
  const grup: Array<{ templatId: string; proyek: ProyekUmum[] }> = [];
  for (const p of [...proyek].sort((a, b) => a.id.localeCompare(b.id))) {
    const g = grup.find(x => x.templatId === p.templatId && x.proyek.some(q => haversineKm(q.lon, q.lat, p.lon, p.lat) <= radiusKm));
    if (g) g.proyek.push(p); else grup.push({ templatId: p.templatId, proyek: [p] });
  }
  return grup;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Pemeriksaan proyek
// ---------------------------------------------------------------------------------------------------------------------------------
export interface CekProyekUmum { ok: boolean; galat: string[]; peringatan: string[] }

/** Pemeriksaan satu proyek terhadap templat: besaran dalam batas, biaya, durasi, aksi dikenal. */
export function cekProyekUmum(t: TemplatProyek, p: ProyekUmum): CekProyekUmum {
  const galat: string[] = [], peringatan: string[] = [];
  const a = cariAksi(t, p);
  if (p.templatId !== t.id) galat.push(`Proyek memakai templat ${p.templatId}, bukan ${t.id}.`);
  if (!a) { galat.push(`Aksi ${p.aksiId} tidak ada pada templat ${t.label}.`); return { ok: false, galat, peringatan }; }
  if (!(p.besaran > 0)) galat.push("Besaran proyek harus lebih dari nol.");
  else if (p.besaran < a.besaranMin || p.besaran > a.besaranMaks) galat.push(`Besaran ${p.besaran} ${a.satuanBesaran} di luar batas wajar ${a.besaranMin}–${a.besaranMaks}.`);
  if (!(p.biayaMiliar >= 0) || !Number.isFinite(p.biayaMiliar)) galat.push("Biaya proyek tidak sah.");
  if (!(p.durasiTahun >= 1) || !Number.isInteger(p.durasiTahun)) galat.push("Durasi konstruksi harus bilangan bulat ≥ 1 tahun.");
  if (!Number.isInteger(p.tahunMulai)) galat.push("Tahun mulai harus bilangan bulat.");
  if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) galat.push("Lokasi proyek tidak sah.");
  if (t.arketipe === "ruas_jaringan" && !(p.parameterKustom && Number.isFinite(p.parameterKustom.lon2) && Number.isFinite(p.parameterKustom.lat2))) peringatan.push("Ujung koridor (lon2, lat2) belum diisi: panjang koridor dianggap sama dengan besaran proyek.");
  if (p.statusBiaya === "asumsi") peringatan.push("Biaya proyek berstatus asumsi.");
  return { ok: galat.length === 0, galat, peringatan };
}

/** Biaya bawaan (Rp miliar) dari besaran × biaya per satuan nilai dasar templat. */
export function biayaBawaan(t: TemplatProyek, aksiId: string, besaran: number): { miliar: number; status: "asumsi" | "diestimasi" } {
  const a = t.aksi.find(x => x.id === aksiId);
  if (!a) return { miliar: 0, status: "asumsi" };
  return { miliar: a.biayaPerSatuan.rentang.dasar * besaran, status: a.biayaPerSatuan.status === "asumsi" ? "asumsi" : "diestimasi" };
}

/** Anggaran tahunan (konvensi F13): angka tunggal, atau peta tahun → batas dengan kunci terbesar yang ≤ tahun; tak ada kunci ⇒ 0. */
export function batasAnggaran(a: number | Record<number, number>, tahun: number): number {
  if (typeof a === "number") return a;
  const kunci = Object.keys(a).map(Number).filter(k => k <= tahun).sort((x, y) => y - x);
  return kunci.length ? a[kunci[0]] : 0;
}

/** Belanja konstruksi tahunan (Rp miliar) sebuah himpunan proyek umum, indeks = tahun − tahunAwal. */
export function belanjaTahunan(proyek: ProyekUmum[], tahunAwal: number, horizon: number): number[] {
  const out = new Array<number>(horizon).fill(0);
  for (const p of proyek) for (let y = p.tahunMulai; y < operasiMulai(p); y++) if (y >= tahunAwal && y < tahunAwal + horizon) out[y - tahunAwal] += p.biayaMiliar / Math.max(1, p.durasiTahun);
  return out;
}
