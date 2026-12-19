// F9–F15 dan langkah tahunan: status quo bergerak menurut tren dan proyek aktif. Murni dan deterministik.
import { ASSUMPTIONS, FAMILY_PARAMS } from "./parameter.ts";
import { bangunAdjacency, hitungKeluarga, type Adjacency, type FasilitasMasuk, type MasukanKeluarga, type RuteAktif } from "./akses.ts";
import { DURASI_JAM_BAWAAN, dk, dkOrang, dkRupiah, haversineKm, ramp, waktuTempuhMenit } from "./rumus.ts";
import { faktorAusKapasitas, lajuPendudukTahun, pendudukSemuaZona } from "./dinamika.ts";
import {
  FAMILIES, MODES, PROJECT_KINDS, type Assumptions, type BudgetViolation, type Family, type FamilyParam, type FamilyYear, type Mode, type Project, type ProjectKind,
  type ProjectCheck, type Scenario, type Spending, type Timeline, type World, type YearResult,
} from "./jenis.ts";
import { countyExtent } from "./batas.ts";
import { cekProyekUmum } from "./proyek-umum.ts";
import { masalahTemplatKustom, tandaTemplat, templatDariUmum } from "./templat-proyek.ts";
import { efekAkses, layananUntukKeluarga, koridorUntukKeluarga, logistikMempengaruhi, ruasBerpengaruh, type KondisiLayananGrup } from "./layanan-akses.ts";
import { MODA_TERPENGARUH_KORIDOR, tandaKoridor } from "./koridor.ts";

export interface Konteks {
  world: World; asumsi: Assumptions; params: Record<Family, FamilyParam>;
  idxKeluarga: Record<Family, number[]>;
  cache: { adj: Map<string, Adjacency[]>; dasar: Map<string, FamilyYear>; /** hasil keluarga-tahun menurut tanda tangan proyek yang berefek */ hasil?: Map<string, FamilyYear>;
    /** memo F21/F22: keadaan kelompok proyek layanan per tahun dan penyaring koridor per keluarga (kunci berawalan L| dan R|) */ layanan?: Map<string, KondisiLayananGrup | boolean> };
  /** Rasio median waktu jalan (matriks) terhadap waktu garis-lurus × kelokan per moda; menskalakan waktu ke fasilitas rencana. 1 bila tanpa matriks. */
  skalaBaru: Record<Mode, number>;
}

/** g efektif sebuah zona pada F3/F3b untuk pertumbuhan tahun−1 → tahun (bawaan: tahun pertama sesudah tahun dasar): penggantian konstan > lintasan data resmi per kecamatan > nilai global. */
export const pertumbuhanZona = (a: Assumptions, kecamatanId: string, tahun: number = a.tahunDasar + 1): number => lajuPendudukTahun(a, kecamatanId, tahun);

function hitungSkala(world: World, a: Assumptions): Record<Mode, number> {
  const hasil = Object.fromEntries(MODES.map(m => [m, 1])) as Record<Mode, number>;
  for (const mode of Object.keys(hasil) as Mode[]) {
    const m = world.waktu?.[mode];
    if (!m) continue;
    const rasio: number[] = [];
    m.rows.forEach((row, zi) => {
      const z = world.zones[zi];
      for (let n = 0; n < row.f.length; n += 3) {
        const f = world.facilities[row.f[n]];
        if (!f) continue;
        const garis = waktuTempuhMenit(haversineKm(z.lon, z.lat, f.lon, f.lat), mode, a);
        if (garis > 1e-6 && row.t[n] > 0) rasio.push(row.t[n] / garis);
      }
    });
    if (rasio.length >= 30) { rasio.sort((x, y) => x - y); hasil[mode] = rasio[Math.floor(rasio.length / 2)]; }
  }
  return hasil;
}

export function buatKonteks(world: World, asumsi: Assumptions = ASSUMPTIONS, params: Record<Family, FamilyParam> = FAMILY_PARAMS): Konteks {
  const idxKeluarga = Object.fromEntries(FAMILIES.map(f => [f, [] as number[]])) as Record<Family, number[]>;
  world.facilities.forEach((fas, i) => idxKeluarga[fas.family].push(i));
  return { world, asumsi, params, idxKeluarga, cache: { adj: new Map(), dasar: new Map() }, skalaBaru: hitungSkala(world, asumsi) };
}

export const mulaiOperasi = (p: Project) => p.mulai + p.tahunBangun;
const tahunAkhir = (s: Pick<Scenario, "tahunAwal" | "horizon">) => s.tahunAwal + s.horizon - 1;

export function batasTahun(s: Scenario, tahun: number): number {
  const a = s.anggaranTahunanRpMiliar;
  if (typeof a === "number") return a;
  const kunci = Object.keys(a).map(Number).filter(k => k <= tahun).sort((x, y) => y - x);
  return kunci.length ? a[kunci[0]] : 0;
}

/**
 * Proyek yang memengaruhi satu keluarga: proyek keluarga itu sendiri DITAMBAH semua proyek rute (jalan yang lebih cepat berlaku
 * untuk perjalanan ke semua jenis layanan, bukan hanya keluarga yang dipilih saat proyek dibuat). Proyek berbasis templat (jenis "logistik") ikut bila:
 * (F22) templatnya layanan terikat keluarga akses ini (rumah sakit → kesehatan, pasar_rakyat, air_bersih → utilitas), atau (F21) templatnya ruas jaringan (semua keluarga).
 * Simpul transportasi dan kawasan ekonomi (pelabuhan, bandara, terminal, kawasan industri) tidak mengubah Φ.
 */
export const proyekRelevan = (proyek: Project[], family: Family): Project[] => proyek.filter(x => (x.jenis === "logistik" ? logistikMempengaruhi(x, family) : (x.family === family || x.jenis === "rute")));

/** Apakah proyek mengubah keadaan pada tahun itu (beroperasi, atau sedang menutup fasilitas selama pembangunan)? Proyek tanpa efek tidak mengubah hasil sama sekali. */
export function berefekPada(x: Project, tahun: number): boolean {
  const op = mulaiOperasi(x);
  if (tahun >= op) return true;
  return (x.jenis === "kapasitas" || x.jenis === "jam") && (x.penutupan ?? 0) > 0 && tahun >= x.mulai;
}

const tandaUmum = (x: Project) => (x.umum ? [x.umum.templatId, x.umum.aksiId, x.umum.besaran, x.umum.lon2 ?? "", x.umum.lat2 ?? "", JSON.stringify(x.umum.kapasitasAwalSetempat ?? ""), x.umum.templatKustom ? tandaTemplat(x.umum.templatKustom) : ""].join("^") : "");
const tandaTangan = (x: Project) => [x.jenis, x.id, x.fasilitasId ?? "", x.lon ?? "", x.lat ?? "", x.kapasitas, x.jamTambah ?? "", x.kelokanBaru ?? "", x.radiusKm ?? "", x.mulai, x.tahunBangun, x.penutupan ?? "", tandaUmum(x)].join("~");
const BATAS_MEMO = 240;

export interface OpsiHitung {
  /** false = jangan simpan di memo (untuk penyapuan banyak kandidat yang tak akan dipakai ulang) */ simpan?: boolean;
  /** false = lewati diagnosis penyebab per zona (tidak dibutuhkan pembanding ΔΦ/Δt) */ penyebab?: boolean;
}

/**
 * Keadaan satu keluarga pada satu tahun untuk himpunan proyek tertentu (F3–F8). Hanya proyek yang berefek pada tahun itu yang dihitung; bila tak ada,
 * hasilnya sama persis dengan kondisi tanpa proyek (dipakai dari cache). Hasil dimemo menurut tanda tangan proyek berefek, sehingga mengubah satu proyek hanya
 * menghitung ulang keluarga proyek itu (dan semua keluarga bila proyek itu rute).
 */
export function keluargaTahun(ctx: Konteks, proyek: Project[], family: Family, tahun: number, mode: Mode, opsi: OpsiHitung = {}): FamilyYear {
  const fam0 = proyekRelevan(proyek, family).filter(x => berefekPada(x, tahun));
  // proyek ruas yang pasti tak mengubah waktu tempuh keluarga ini (tak ada desa atau fasilitas keluarga dalam radius koridor, atau tanpa efek kecepatan) tak perlu dihitung
  const lokasiBaru = fam0.filter(x => x.lon !== undefined && x.lat !== undefined && (x.jenis === "bangun" || efekAkses(x)?.tipe === "layanan")).map(x => ({ lon: x.lon as number, lat: x.lat as number }));
  const fam = fam0.some(x => x.jenis === "logistik") ? fam0.filter(x => efekAkses(x)?.tipe !== "ruas" || ruasBerpengaruh(ctx, x, family, lokasiBaru)) : fam0;
  const penyebab = opsi.penyebab !== false;
  if (!fam.length) {
    const kunci = `${family}|${mode}|${tahun}|${penyebab ? "p" : "r"}`;
    const ada = ctx.cache.dasar.get(kunci);
    if (ada) return ada;
    const hasil = hitung(ctx, fam, family, tahun, mode, penyebab);
    ctx.cache.dasar.set(kunci, hasil);
    return hasil;
  }
  if (opsi.simpan === false) return hitung(ctx, fam, family, tahun, mode, penyebab);
  const memo = (ctx.cache.hasil ??= new Map());
  const kunci = `${family}|${mode}|${tahun}|${penyebab ? "p" : "r"}|${fam.map(tandaTangan).join(";")}`;
  const ada = memo.get(kunci);
  if (ada) return ada;
  const hasil = hitung(ctx, fam, family, tahun, mode, penyebab);
  if (memo.size >= BATAS_MEMO) memo.delete(memo.keys().next().value as string);
  memo.set(kunci, hasil);
  return hasil;
}

function hitung(ctx: Konteks, fam: Project[], family: Family, tahun: number, mode: Mode, penyebab = true): FamilyYear {
  return hitungKeluarga(rakitKeluarga(ctx, fam, family, tahun, mode).masukan, { penyebab });
}

/** Merakit masukan satu keluarga pada satu tahun (kapasitas efektif, adjacency, permintaan). `radiusMin` melebarkan adjacency (fitur ML). */
export function rakitKeluarga(ctx: Konteks, fam: Project[], family: Family, tahun: number, mode: Mode, radiusMin = 0): { masukan: MasukanKeluarga; indeksDunia: number[] } {
  const { world, asumsi } = ctx, p = ctx.params[family];
  const idx = ctx.idxKeluarga[family];
  const baru = fam.filter(x => x.jenis === "bangun" && x.lon !== undefined && x.lat !== undefined);
  // F22: kapasitas efektif proyek layanan berbasis templat (rumah sakit, pasar, air bersih) pada tahun ini, ditempel pada fasilitas dunia terdekat atau menjadi fasilitas baru
  const lay = layananUntukKeluarga(ctx, fam, family, tahun);
  const masuk: FasilitasMasuk[] = idx.map(i => ({ id: world.facilities[i].id, lon: world.facilities[i].lon, lat: world.facilities[i].lat,
    kapasitas: 0, jam: world.facilities[i].jam }));
  const indeksDunia = [...idx, ...baru.map(() => -1), ...lay.baru.map(() => -1)];

  const laju = asumsi.penyusutanKapasitasPerTahun ?? 0;
  idx.forEach((i, k) => {
    const fas = world.facilities[i];
    let tambah = lay.tambah.get(fas.id) ?? 0, jamTambahan = 0, rho = 1, jamBaru = fas.jam, dirawatSejak = Infinity;
    for (const x of fam) {
      if (x.fasilitasId !== fas.id) continue;
      const op = mulaiOperasi(x), r = tahun >= op ? ramp(tahun - op, asumsi.rampTahun) : 0;
      if (x.jenis === "kapasitas") { tambah += x.kapasitas * r; dirawatSejak = Math.min(dirawatSejak, op); }
      if (x.jenis === "jam") {
        const H = fas.jam ? Math.max(1, fas.jam[1] - fas.jam[0]) : DURASI_JAM_BAWAAN;
        jamTambahan += (x.jamTambah ?? 0) * r;
        // jam tambahan memperpanjang jam tutup sehingga diagnosis jadwal (F8) ikut berubah
        if (jamBaru && r > 0) jamBaru = [jamBaru[0], Math.min(24, jamBaru[1] + (x.jamTambah ?? 0))];
      }
      if ((x.penutupan ?? 0) > 0 && tahun >= x.mulai && tahun < op) rho = Math.min(rho, 1 - (x.penutupan as number));
    }
    // jam buka efektif tidak melebihi 24 jam, juga bila beberapa proyek jam menumpuk pada fasilitas yang sama
    const Hbuka = fas.jam ? Math.max(1, fas.jam[1] - fas.jam[0]) : DURASI_JAM_BAWAAN;
    const faktorJam = 1 + asumsi.efekJam * Math.min(jamTambahan, Math.max(0, 24 - Hbuka)) / Hbuka;
    // F4b: kapasitas fasilitas dunia menyusut (1 − s) per tahun sejak tahun dasar selama tidak dirawat; proyek kapasitas menghentikannya sejak beroperasi. Tambahan proyek tidak ikut menyusut.
    const aus = faktorAusKapasitas(laju, Math.min(tahun, dirawatSejak) - asumsi.tahunDasar);
    masuk[k].kapasitas = (fas.kapasitas * aus + tambah) * faktorJam * rho;
    masuk[k].jam = jamBaru;
  });
  baru.forEach((x, n) => {
    const op = mulaiOperasi(x);
    masuk.push({ id: x.id, lon: x.lon as number, lat: x.lat as number, kapasitas: tahun >= op ? x.kapasitas * ramp(tahun - op, asumsi.rampTahun) : 0 });
    void n;
  });
  for (const b of lay.baru) masuk.push({ id: b.id, lon: b.lon, lat: b.lat, kapasitas: b.kapasitas });

  const rute: RuteAktif[] = fam.filter(x => x.jenis === "rute" && tahun >= mulaiOperasi(x) && x.lon !== undefined && x.lat !== undefined)
    .map(x => ({ lon: x.lon as number, lat: x.lat as number, radiusKm: x.radiusKm ?? 5, kelokanBaru: x.kelokanBaru ?? asumsi.kelokan }));
  // F21: koridor ruas jaringan yang sudah beroperasi mempercepat waktu di kendaraan pada pasangan desa–fasilitas sejajar koridor (moda berkendara saja)
  const koridor = (MODA_TERPENGARUH_KORIDOR as readonly string[]).includes(mode) ? koridorUntukKeluarga(fam, tahun, mode) : [];
  const t0 = Math.max(p.kernel.t0Min, radiusMin);
  const nol = masuk.map((f, k) => (f.kapasitas > 0 ? "" : String(k))).filter(Boolean).join(",");
  const kunci = `${family}|${mode}|${t0}|z${nol}|${baru.map(x => `${x.id}@${x.lon},${x.lat}`).join(";")}|${lay.baru.map(x => `${x.id}@${x.lon},${x.lat}`).join(";")}|${rute.map(r => `${r.lon},${r.lat},${r.radiusKm},${r.kelokanBaru}`).join(";")}|${tandaKoridor(koridor)}`;
  let adj = ctx.cache.adj.get(kunci);
  if (!adj) {
    adj = bangunAdjacency(world, masuk, indeksDunia, mode, t0, asumsi, rute, ctx.skalaBaru[mode], koridor);
    if (ctx.cache.adj.size > 400) ctx.cache.adj.clear();
    ctx.cache.adj.set(kunci, adj);
  }
  const penduduk = pendudukSemuaZona(asumsi, world.zones, tahun);
  const permintaan = penduduk.map(v => v * p.bagianSasaran);
  return { masukan: { world, family, p, permintaan, penduduk, fasilitas: masuk, adj }, indeksDunia };
}

// ---- anggaran (F13) ------------------------------------------------------------------------------------

export interface BelanjaTahun { konstruksi: number; opex: number }

export function jadwalBelanja(ctx: Konteks, proyek: Project[], tahunAwal: number, horizon: number): Map<number, BelanjaTahun> {
  const peta = new Map<number, BelanjaTahun>();
  for (let y = tahunAwal; y < tahunAwal + horizon; y++) peta.set(y, { konstruksi: 0, opex: 0 });
  for (const x of proyek) {
    const L = Math.max(1, x.tahunBangun), op = mulaiOperasi(x);
    for (let y = x.mulai; y < op; y++) { const b = peta.get(y); if (b) b.konstruksi += x.biayaRpMiliar / L; }
    // proyek logistik: opex menurut templat (nilai dasar); proyek akses: menurut parameter keluarga
    const opexRasio = x.jenis === "logistik" ? (templatDariUmum(x.umum)?.opexRasio.rentang.dasar ?? 0) : ctx.params[x.family].opexRasio;
    const opex = opexRasio * x.biayaRpMiliar;
    for (let y = op; y < tahunAwal + horizon; y++) { const b = peta.get(y); if (b) b.opex += opex; }
  }
  return peta;
}

/**
 * Tahun yang melampaui anggaran SETELAH `proyek` ditambahkan. Bila `asal` diberikan, hanya tahun tempat belanja bertambah yang dihitung:
 * pelanggaran lama yang tidak disebabkan proyek baru tidak ikut dijadikan alasan penolakan.
 */
function pelanggaran(ctx: Konteks, scn: Scenario, proyek: Project[], asal?: Project[]): BudgetViolation[] {
  const jadwal = jadwalBelanja(ctx, proyek, scn.tahunAwal, scn.horizon);
  const lama = asal ? jadwalBelanja(ctx, asal, scn.tahunAwal, scn.horizon) : null;
  const hasil: BudgetViolation[] = [];
  for (const [tahun, b] of jadwal) {
    const terpakai = b.konstruksi + b.opex, batas = batasTahun(scn, tahun);
    const sebelum = lama ? (lama.get(tahun)!.konstruksi + lama.get(tahun)!.opex) : -Infinity;
    if (terpakai > batas + 1e-9 && terpakai > sebelum + 1e-9) hasil.push({ tahun, terpakai, batas, selisih: terpakai - batas, saranMulai: null });
  }
  return hasil;
}

/** Jam dan faktor kelokan pada teks alasan: satu desimal, koma (aturan presisi yang sama dengan menit). */
const nUi = (v: number) => dk(v, 1);
const hingga = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const BATAS_KATA_RINGKAS = 40;
/** Memotong teks pada batas kata (tanpa memenggal kata) dan menutupnya dengan titik bila terpotong. */
const batasiKata = (t: string, n = BATAS_KATA_RINGKAS) => { const k = t.trim().split(/\s+/); return k.length <= n ? t.trim() : k.slice(0, n).join(" ").replace(/[,;:]$/, "") + "…"; };
/** Ringkasan satu kalimat untuk penolakan bentuk masukan: alasan pertama, dan banyaknya masalah lain. */
const ringkasAlasan = (alasan: string[]) => batasiKata(alasan.length > 1 ? `${alasan[0].replace(/\.$/, "")}; masih ada ${alasan.length - 1} masalah lain.` : alasan[0] ?? "");
const tolakBentuk = (alasan: string[]): ProjectCheck => ({ ok: false, alasan, pelanggaran: [], ringkas: ringkasAlasan(alasan), terlampauiTerpasang: [] });
const ringkasTahun = (v: BudgetViolation[]) => {
  const t = v.map(x => x.tahun);
  if (t.length === 1) return `${t[0]}`;
  if (t.every((x, i) => i === 0 || x === t[i - 1] + 1)) return `${t[0]}–${t[t.length - 1]}`;
  return t.length <= 4 ? t.join(", ") : `${t.length} tahun (${t[0]}–${t[t.length - 1]})`;
};

/** Pastikan pencabangan per jenis proyek lengkap: menambah anggota PROJECT_KINDS tanpa cabang baru adalah galat kompilasi. */
function pastikanLengkap(x: never): never { throw new Error(`jenis proyek tidak ditangani: ${String(x)}`); }

/** Validasi khusus jenis proyek (lokasi, kapasitas, jam, kelokan, penutupan, fasilitas yang diubah). Satu cabang per jenis; jenis baru cukup menambah satu `case`. */
function cekJenisProyek(ctx: Konteks, scn: Scenario, p: Project, alasan: string[]): void {
  const [w, s, e, n] = countyExtent;
  const cekLokasi = () => {
    if (!(typeof p.lon === "number" && typeof p.lat === "number" && Number.isFinite(p.lon) && Number.isFinite(p.lat))) alasan.push("Pilih lokasi proyek: klik “Pilih titik di peta” atau pilih desa terlebih dahulu.");
    else if (!(p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n)) alasan.push("Lokasi harus berada di dalam batas Kabupaten Kendal.");
  };
  const cekFasilitasDiubah = () => {
    const fas = p.fasilitasId ? ctx.world.facilities.find(f => f.id === p.fasilitasId) : undefined;
    if (!fas) alasan.push("Fasilitas yang diubah tidak ditemukan.");
    else if (fas.family !== p.family) alasan.push("Keluarga proyek tidak sama dengan keluarga fasilitas.");
  };
  const jenis: ProjectKind = p.jenis;
  switch (jenis) {
    case "bangun":
      cekLokasi();
      if (!(hingga(p.kapasitas) && p.kapasitas > 0)) alasan.push("Kapasitas fasilitas baru harus bilangan hingga lebih dari nol.");
      break;
    case "kapasitas":
      if (!(hingga(p.kapasitas) && p.kapasitas > 0)) alasan.push("Tambahan kapasitas harus bilangan hingga lebih dari nol.");
      break;
    case "jam": {
      const fasJam = p.fasilitasId ? ctx.world.facilities.find(f => f.id === p.fasilitasId) : undefined;
      const buka = fasJam?.jam ? Math.max(1, fasJam.jam[1] - fasJam.jam[0]) : DURASI_JAM_BAWAAN;
      if (!(hingga(p.jamTambah) && p.jamTambah > 0)) alasan.push("Tambahan jam buka harus bilangan hingga lebih dari nol.");
      else {
        const sudah = scn.proyek.filter(x => x.jenis === "jam" && x.fasilitasId === p.fasilitasId).reduce((s2, x) => s2 + (x.jamTambah ?? 0), 0);
        if (p.jamTambah + sudah > 24 - buka) alasan.push(`Jam buka tidak boleh melebihi 24 jam: tambahan paling banyak ${nUi(Math.max(0, 24 - buka - sudah))} jam lagi (sekarang buka ${nUi(buka)} jam${sudah ? `, proyek jam lain sudah menambah ${nUi(sudah)} jam` : ""}).`);
      }
      break;
    }
    case "rute":
      cekLokasi();
      if (!(hingga(p.kelokanBaru) && p.kelokanBaru >= 1 && p.kelokanBaru < ctx.asumsi.kelokan)) alasan.push("Kelokan baru harus antara 1 dan kelokan saat ini.");
      if (p.radiusKm !== undefined && !(hingga(p.radiusKm) && p.radiusKm > 0)) alasan.push("Radius perbaikan rute harus bilangan hingga lebih dari nol.");
      break;
    case "logistik": {
      cekLokasi();
      const u = p.umum;
      const masalahKustom = masalahTemplatKustom(u);
      if (masalahKustom) { alasan.push(masalahKustom); break; }
      const t = templatDariUmum(u);
      if (!u || !t) { alasan.push("Proyek logistik harus memuat templat yang dikenal (umum.templatId), atau salinan templat kustom yang sah (umum.templatKustom)."); break; }
      const c = cekProyekUmum(t, { id: p.id, nama: p.nama, templatId: u.templatId, aksiId: u.aksiId, besaran: u.besaran, biayaMiliar: p.biayaRpMiliar, statusBiaya: u.statusBiaya,
        tahunMulai: p.mulai, durasiTahun: p.tahunBangun, lon: p.lon ?? NaN, lat: p.lat ?? NaN });
      alasan.push(...c.galat);
      break;
    }
    default: return pastikanLengkap(jenis);
  }
  if (p.penutupan !== undefined) {
    if (p.jenis !== "kapasitas" && p.jenis !== "jam") alasan.push("Penutupan sementara hanya berlaku untuk proyek yang mengubah fasilitas yang ada (kapasitas atau jam).");
    else if (!(hingga(p.penutupan) && p.penutupan >= 0 && p.penutupan <= 1)) alasan.push("Penutupan sementara harus antara 0 dan 1 (bagian kapasitas yang hilang selama pembangunan).");
  }
  if (p.jenis === "kapasitas" || p.jenis === "jam") cekFasilitasDiubah();
}

/** Validasi proyek baru terhadap bentuk, wilayah, dan anggaran. Menolak dengan alasan dan saran tahun mulai paling awal yang layak. */
export function cekProyek(ctx: Konteks, scn: Scenario, p: Project): ProjectCheck {
  const alasan: string[] = [];
  if (p === null || typeof p !== "object") return tolakBentuk(["Proyek tidak ada."]);
  if (scn === null || typeof scn !== "object" || !Array.isArray(scn.proyek) || scn.proyek.some(x => x === null || typeof x !== "object")
    || scn.anggaranTahunanRpMiliar === null || scn.anggaranTahunanRpMiliar === undefined) return tolakBentuk(["Skenario tidak sah: proyek atau anggaran tahunan tidak lengkap."]);
  // bentuk masukan: nilai tak dikenal ditolak dengan alasan, tidak boleh melempar galat atau lolos diam-diam
  if (typeof p.id !== "string" || !p.id) alasan.push("Proyek harus punya ID teks tidak kosong.");
  if (!FAMILIES.includes(p.family)) { alasan.push("Keluarga layanan proyek tidak dikenal."); return tolakBentuk(alasan); }
  if (!(PROJECT_KINDS as readonly string[]).includes(p.jenis)) { alasan.push("Jenis proyek tidak dikenal."); return tolakBentuk(alasan); }
  if (p.relocatedHouseholds !== undefined && p.relocatedHouseholds !== null && !(hingga(p.relocatedHouseholds) && p.relocatedHouseholds >= 0)) alasan.push("Rumah tangga direlokasi harus bilangan hingga, nol atau lebih.");
  if (!(Number.isInteger(scn.tahunAwal) && Number.isInteger(scn.horizon) && scn.horizon >= 1 && scn.horizon <= 60)) return tolakBentuk(["Skenario tidak sah: tahun awal harus bilangan bulat dan horizon 1–60 tahun."]);
  if (!(MODES as readonly string[]).includes(scn.moda)) return tolakBentuk(["Skenario tidak sah: moda tidak dikenal."]);
  const a = scn.anggaranTahunanRpMiliar;
  if (typeof a === "number" ? !(hingga(a) && a > 0) : !(Object.values(a).every(v => hingga(v) && v >= 0) && a[scn.tahunAwal] !== undefined)) alasan.push("Anggaran tahunan harus bilangan hingga positif (atau tabel per tahun yang dimulai pada tahun awal).");
  if (!(hingga(p.biayaRpMiliar) && p.biayaRpMiliar > 0)) alasan.push("Biaya harus bilangan hingga lebih dari nol.");
  if (!Number.isInteger(p.tahunBangun) || p.tahunBangun < 1) alasan.push("Lama pembangunan minimal 1 tahun (bilangan bulat).");
  if (!Number.isInteger(p.mulai) || p.mulai < scn.tahunAwal || p.mulai > tahunAkhir(scn)) alasan.push(`Tahun mulai harus ${scn.tahunAwal}–${tahunAkhir(scn)}.`);
  else if (Number.isInteger(p.tahunBangun) && p.tahunBangun >= 1 && p.mulai + p.tahunBangun > tahunAkhir(scn)) {
    alasan.push(`Proyek harus mulai beroperasi di dalam horizon: mulai ${p.mulai} + ${p.tahunBangun} tahun baru beroperasi ${p.mulai + p.tahunBangun}, setelah ${tahunAkhir(scn)}; manfaatnya tidak akan terlihat.`);
  }
  cekJenisProyek(ctx, scn, p, alasan);
  if (scn.proyek.some(x => x.id === p.id) || ctx.world.facilities.some(f => f.id === p.id)) alasan.push("ID proyek sudah dipakai (oleh proyek lain atau fasilitas yang ada).");
  if (alasan.length) return tolakBentuk(alasan);

  // tahun yang SUDAH terlampaui oleh proyek terpasang (mis. anggaran diturunkan di bawah proyek terpasang), terlepas dari proyek baru
  const terpasang = pelanggaran(ctx, scn, scn.proyek);
  const catatTerpasang = terpasang.length ? ` Proyek terpasang sudah melampaui anggaran pada ${ringkasTahun(terpasang)} (terbesar ${terpasang.reduce((m, v) => (v.selisih > m.selisih ? v : m)).tahun}: lebih ${dkRupiah(Math.max(...terpasang.map(v => v.selisih)))}).` : "";
  const lanjut = [...scn.proyek, p];
  const salah = pelanggaran(ctx, scn, lanjut, scn.proyek);
  if (!salah.length) return { ok: true, alasan: [], pelanggaran: [], terlampauiTerpasang: terpasang, ringkas: batasiKata(`Muat dalam anggaran tahunan.${catatTerpasang}`) };
  // saran: tahun mulai layak paling awal di seluruh horizon (juga sebelum tahun yang dipilih), selain tahun yang ditolak
  let saran: number | null = null;
  for (let mulai = scn.tahunAwal; mulai + Math.max(1, p.tahunBangun) <= tahunAkhir(scn); mulai++) {  // sama dengan syarat beroperasi di dalam horizon
    if (mulai === p.mulai) continue;
    if (!pelanggaran(ctx, scn, [...scn.proyek, { ...p, mulai }], scn.proyek).length) { saran = mulai; break; }
  }
  const pel = salah.map(v => ({ ...v, saranMulai: saran }));
  const solusi = saran === null ? "Tidak ada tahun mulai yang layak dalam horizon; turunkan biaya, perkecil proyek, atau naikkan anggaran tahunan." : `Tahun mulai paling awal yang layak: ${saran}.`;
  const terbesar = pel.reduce((m, v) => (v.selisih > m.selisih ? v : m));
  const ringkas = pel.length === 1 ? `Anggaran ${pel[0].tahun} terlampaui ${dkRupiah(pel[0].selisih)} (terpakai ${dkRupiah(pel[0].terpakai)} dari batas ${dkRupiah(pel[0].batas)}).`
    : `Anggaran terlampaui pada ${ringkasTahun(pel)}; terbesar ${terbesar.tahun}: lebih ${dkRupiah(terbesar.selisih)} (terpakai ${dkRupiah(terbesar.terpakai)} dari batas ${dkRupiah(terbesar.batas)}).`;
  return { ok: false, pelanggaran: pel, terlampauiTerpasang: terpasang, solusi, ringkas: batasiKata(ringkas + catatTerpasang),
    alasan: pel.map(v => `Anggaran ${v.tahun} terlampaui ${dkRupiah(v.selisih)} (terpakai ${dkRupiah(v.terpakai)} dari ${dkRupiah(v.batas)}).`).concat([solusi]) };
}

// ---- simulasi tahunan ----------------------------------------------------------------------------------

const nolBelanja = (): Spending => ({ konstruksiRpMiliar: 0, kontrakLokal: 0, pesananPemasok: 0, upah: 0, belanjaKeluarga: 0, tahunOrang: 0,
  opexRpMiliar: 0, penghematanWargaRpMiliar: 0, belanjaLokalOperasiRpMiliar: 0 });

function tahunHasil(ctx: Konteks, scn: Scenario, proyek: Project[], tahun: number, jadwal: Map<number, BelanjaTahun>, dasar: YearResult | null): YearResult {
  const perKeluarga = Object.fromEntries(FAMILIES.map(f => [f, keluargaTahun(ctx, proyek, f, tahun, scn.moda)])) as Record<Family, FamilyYear>;
  const b = jadwal.get(tahun) ?? { konstruksi: 0, opex: 0 };
  const batas = batasTahun(scn, tahun), terpakai = b.konstruksi + b.opex;
  const l = ctx.asumsi.lokal;
  const kontrak = b.konstruksi * l.kontrak, pesanan = kontrak * l.pemasok, upah = pesanan * l.upah, belanja = upah * l.belanja;
  let hemat = 0;
  if (dasar) for (const f of FAMILIES) {
    const dlt = perKeluarga[f].terlayaniTotal - dasar.perKeluarga[f].terlayaniTotal;
    hemat += (dlt * ctx.params[f].kunjunganPerTerlayani * ctx.params[f].hematPerKunjunganRp) / 1e9;
  }
  const penduduk = pendudukSemuaZona(ctx.asumsi, ctx.world.zones, tahun).reduce((s, v) => s + v, 0);
  return {
    tahun, perKeluarga, penduduk,
    anggaran: { batas, terpakai, sisa: batas - terpakai, layak: terpakai <= batas + 1e-9 },
    belanja: { konstruksiRpMiliar: b.konstruksi, kontrakLokal: kontrak, pesananPemasok: pesanan, upah, belanjaKeluarga: belanja,
      tahunOrang: b.konstruksi * ctx.asumsi.tahunOrangPerMiliar, opexRpMiliar: b.opex,
      penghematanWargaRpMiliar: hemat, belanjaLokalOperasiRpMiliar: hemat * l.belanja },
  };
}

/**
 * Status quo yang bergerak. Tiap tahun dihitung dari keadaan tahun itu: penduduk per kecamatan P(y) = P0·Π(1+g_k(j)) (F3b: laju resmi BPS yang berbeda antar kecamatan dan melambat;
 * konstan (1+g)^(y−y0) bila dipaksa), kapasitas fasilitas dunia menyusut (1−s)^(y−y0) selama tanpa proyek kapasitas (F4b), kapasitas efektif dari proyek aktif pada tahun y
 * (pembangunan, ramp-up, penutupan), lalu F5–F8. Kondisi tanpa proyek memakai fungsi yang sama.
 */
export function simulasi(ctx: Konteks, scn: Scenario): Timeline {
  const kosong: Project[] = [];
  const kosongJadwal = jadwalBelanja(ctx, kosong, scn.tahunAwal, scn.horizon);
  const jadwal = jadwalBelanja(ctx, scn.proyek, scn.tahunAwal, scn.horizon);
  const tahun: YearResult[] = [], dasar: YearResult[] = [];
  for (let y = scn.tahunAwal; y <= tahunAkhir(scn); y++) {
    const d = tahunHasil(ctx, scn, kosong, y, kosongJadwal, null);
    dasar.push(d);
    tahun.push(tahunHasil(ctx, scn, scn.proyek, y, jadwal, d));
  }
  const catatan: string[] = [];
  const matriks = ctx.world.waktu?.[scn.moda];
  if (!matriks) catatan.push(`Moda ${scn.moda}: tanpa matriks jaringan jalan; waktu tempuh dari garis lurus × kelokan ${nUi(ctx.asumsi.kelokan)} (asumsi).`);
  catatan.push("Seluruh parameter berstatus asumsi (paket ilustratif); hasil bukan fakta Kendal.");
  return { tahunAwal: scn.tahunAwal, tahun, dasar, catatan };
}

// ---- manfaat, portofolio, alternatif (F9, F10, F14, F15) -----------------------------------------------------

/** Biaya per warga tambahan terlayani dalam Rp juta (biaya miliar × 1000 / ΔΦ); null bila biaya tak diberikan atau ΔΦ ≤ 0 (tak bermakna). Dipakai ringkasan keputusan semua jenis proyek layanan publik. */
export const biayaPerWargaTerlayani = (biayaRpMiliar: number | undefined | null, dTerlayani: number): number | null =>
  typeof biayaRpMiliar === "number" && biayaRpMiliar > 0 && dTerlayani > 1e-9 ? (biayaRpMiliar * 1000) / dTerlayani : null;
const biayaPerWarga = biayaPerWargaTerlayani;

export interface Manfaat {
  dTerlayani: number; dMenit: number; dGapPp: number;
  /** jumlah desa yang benar-benar berubah (terlayani ≥ 0,5 warga, waktu terdekat ≥ 0,05 menit, atau status jangkauan beda dari keadaan pembanding); dasar angka "desa terdampak" di antarmuka, berbeda dari jumlah desa dalam zona pengaruh/jangkauan; lintas keluarga = gabungan (bukan jumlah) */ nDesaBerubah?: number;
  /** indeks zona (urutan dunia) yang berubah; dipakai menggabungkan hitungan lintas keluarga */ indeksDesaBerubah?: number[];
  /** zona yang sebelumnya tanpa fasilitas beroperasi dalam jangkauan dan kini terjangkau */ zonaBaru?: number;
  /** zona yang kehilangan seluruh fasilitas beroperasi dalam jangkauan (mis. penutupan penuh); tidak masuk Δt, tetapi masuk ΔΦ */ zonaHilang?: number;
  /** warga sasaran di zona yang cakupannya sebelum proyek di bawah 50 %, yang kini terlayani tambahan (ukuran pemerataan) */ dTerlayaniTertinggal?: number;
  /** kebutuhan sasaran total keluarga pada keadaan pembanding; pembobot saat menggabungkan Δt dan Δkesenjangan lintas keluarga */ permintaanTotal?: number;
  /** F9b METRIK UTAMA peka-lokasi: ΔΦ berbobot kesenjangan awal, Σ_z Δterlayani_z·(1 − cov_z tanpa proyek). Satu warga tambahan di desa yang semula tak terlayani bernilai 1, di desa yang sudah 90 % terlayani 0,1. */ dTerlayaniTertimbang?: number;
  /** warga tambahan terlayani di desa-desa kuintil terendah (20 % kebutuhan sasaran dengan cakupan awal terendah) */ dTerlayaniKuintil?: number;
  /** penduduk sasaran di desa yang baru terjangkau fasilitas beroperasi */ wargaBaruTerjangkau?: number;
  /** penurunan Gini cakupan antar-desa (berbobot kebutuhan sasaran), dalam poin Gini ×100; positif = lebih merata */ penurunanGini?: number;
  /** kapasitas efektif tambahan dalam orang sasaran (Σ ΔC/τ); 0 untuk proyek yang tak mengubah kapasitas (rute) */ kapasitasTambahanOrang?: number;
  /** ΔΦ / kapasitas tambahan: bagian kapasitas tambahan yang benar-benar menambah warga terlayani (0–1); null bila kapasitas tak bertambah */ utilisasiBersih?: number | null;
}

/** Bagian kebutuhan sasaran (kuintil) yang dianggap paling tertinggal pada ukuran pemerataan. */
export const BAGIAN_TERTINGGAL = 0.2;

/** Gini cakupan antar-desa berbobot kebutuhan sasaran (0 = merata). null bila tak ada cakupan positif. */
function giniCakupan(f: FamilyYear): number | null {
  const z = f.zones.filter(x => x.cakupan !== null && x.permintaan > 0).map(x => ({ c: x.cakupan as number, d: x.permintaan })).sort((u, v) => u.c - v.c);
  let W = 0, S = 0; for (const x of z) { W += x.d; S += x.d * x.c; }
  if (!(W > 0) || !(S > 0)) return null;
  let kum = 0, g = 0;
  for (const x of z) { const sebelum = kum; kum += x.d * x.c / S; g += (x.d / W) * (sebelum + kum); }
  return 1 - g;
}

/**
 * Sebuah desa dihitung "berubah" bila warga terlayaninya bergeser ≥ 0,5 warga (ketelitian tampil bilangan bulat), waktu terdekatnya ≥ 0,05 menit (ketelitian tampil UI), atau status jangkauannya berbeda.
 * Aliran maksimum membagi ulang kapasitas, sehingga riak kecil di banyak desa tidak ikut dihitung sebagai desa terdampak.
 */
export const AMBANG_DESA_BERUBAH_WARGA = 0.5;
export const AMBANG_DESA_BERUBAH_MENIT = 0.05;

/** F9/F10 dari dua keadaan keluarga yang sudah dihitung (dengan, tanpa). */
export function bandingkanKeadaan(ctx: Konteks, a: FamilyYear, b: FamilyYear): Manfaat {
  // F10: Δt dihitung pada zona yang punya fasilitas beroperasi di KEDUA keadaan (rata-rata tertimbang penduduk). Zona yang baru terjangkau
  // tidak punya "waktu sebelum", jadi dihitung terpisah (zonaBaru) dan tidak boleh menyamarkan Δt menjadi angka negatif.
  let sw = 0, sb = 0, sp = 0, baru = 0, hilang = 0, tertinggal = 0, wargaBaru = 0, tertimbang = 0;
  const berubah: number[] = [];
  a.zones.forEach((za, i) => {
    const zb = b.zones[i], pop = ctx.world.zones[i].penduduk;
    if (Math.abs((za.terlayani ?? 0) - (zb.terlayani ?? 0)) >= AMBANG_DESA_BERUBAH_WARGA || Math.abs((za.tMinMenit ?? 0) - (zb.tMinMenit ?? 0)) >= AMBANG_DESA_BERUBAH_MENIT || (za.status === "computed") !== (zb.status === "computed")) berubah.push(i);
    if (za.tMinMenit !== null && zb.tMinMenit !== null) { sb += pop * zb.tMinMenit; sw += pop * za.tMinMenit; sp += pop; }
    // "terjangkau" = ada fasilitas beroperasi DALAM jangkauan t0 (status computed); fasilitas jauh di luar jangkauan memberi t_min berhingga tetapi tidak menjangkau siapa pun
    const dalamA = za.status === "computed", dalamB = zb.status === "computed";
    if (dalamA && !dalamB) { baru++; wargaBaru += zb.permintaan; }
    else if (!dalamA && dalamB) hilang++;
    if (zb.cakupan !== null && za.terlayani !== null && zb.terlayani !== null && zb.cakupan < 0.5) tertinggal += za.terlayani - zb.terlayani;
    if (zb.cakupan !== null && za.terlayani !== null && zb.terlayani !== null) tertimbang += (za.terlayani - zb.terlayani) * (1 - zb.cakupan);
  });
  // kuintil terendah menurut cakupan tanpa proyek (urutan indeks zona untuk seri): zona ditambahkan sampai mencapai 20 % kebutuhan sasaran
  const urut = b.zones.map((z, i) => ({ i, c: z.cakupan, d: z.permintaan })).filter(x => x.c !== null && x.d > 0).sort((u, v) => (u.c as number) - (v.c as number) || u.i - v.i);
  let batas = BAGIAN_TERTINGGAL * urut.reduce((s, x) => s + x.d, 0), kuintil = 0;
  for (const x of urut) {
    if (batas <= 1e-9) break;
    const za = a.zones[x.i], zb = b.zones[x.i];
    if (za.terlayani !== null && zb.terlayani !== null) kuintil += za.terlayani - zb.terlayani;
    batas -= x.d;
  }
  const tau = ctx.params[a.family].targetPerOrang;
  const kapTambah = (a.kapasitasTotal - b.kapasitasTotal) / tau;
  const dTerlayani = a.terlayaniTotal - b.terlayaniTotal;
  const gA = giniCakupan(a), gB = giniCakupan(b);
  return {
    nDesaBerubah: berubah.length, indeksDesaBerubah: berubah, zonaBaru: baru, zonaHilang: hilang, dTerlayaniTertinggal: tertinggal, permintaanTotal: b.permintaanTotal,
    dTerlayani,
    dMenit: sp > 0 ? (sb - sw) / sp : 0,
    dGapPp: (b.gapRataPp ?? 0) - (a.gapRataPp ?? 0),
    dTerlayaniTertimbang: tertimbang, dTerlayaniKuintil: kuintil, wargaBaruTerjangkau: wargaBaru,
    penurunanGini: gA !== null && gB !== null ? 100 * (gB - gA) : 0,
    kapasitasTambahanOrang: kapTambah, utilisasiBersih: kapTambah > 1e-9 ? dTerlayani / kapTambah : null,
  };
}

/** F9/F10: ΔΦ dan Δt satu keluarga pada tahun tertentu, terhadap himpunan pembanding. */
export function manfaat(ctx: Konteks, mode: Mode, dengan: Project[], tanpa: Project[], family: Family, tahun: number): Manfaat {
  return bandingkanKeadaan(ctx, keluargaTahun(ctx, dengan, family, tahun, mode), keluargaTahun(ctx, tanpa, family, tahun, mode));
}

/** Keluarga layanan yang dipengaruhi himpunan proyek: keluarga tiap proyek, dan SEMUA keluarga bila ada proyek rute. */
export function keluargaTerdampak(set: Project[]): Family[] {
  if (set.some(x => x.jenis === "rute" || efekAkses(x)?.tipe === "ruas")) return [...FAMILIES];
  return FAMILIES.filter(f => set.some(x => (x.jenis === "logistik" ? logistikMempengaruhi(x, f) : x.family === f)));
}

export interface ManfaatGabungan extends Manfaat { keluarga: Family[]; perKeluarga: Partial<Record<Family, Manfaat>> }

/**
 * Manfaat lintas keluarga. ΔΦ dijumlahkan (warga-layanan: satu warga yang terlayani di dua keluarga dihitung dua kali, bukan warga unik),
 * sedangkan Δt dan Δkesenjangan adalah rata-rata TERBOBOTI kebutuhan sasaran keluarga (bukan penjumlahan menit/poin lintas keluarga).
 * `keluarga` bawaan = keluarga yang terdampak `dengan` dan `tanpa`.
 */
export function manfaatGabungan(ctx: Konteks, mode: Mode, dengan: Project[], tanpa: Project[], tahun: number, keluarga?: Family[]): ManfaatGabungan {
  const fams = keluarga ?? FAMILIES.filter(f => keluargaTerdampak(dengan).includes(f) || keluargaTerdampak(tanpa).includes(f));
  const perKeluarga: Partial<Record<Family, Manfaat>> = {};
  let dT = 0, dM = 0, dG = 0, W = 0, baru = 0, hilang = 0, tertinggal = 0, perm = 0, tim = 0, kui = 0, wb = 0, gini = 0, kap = 0;
  const berubah = new Set<number>();
  for (const f of fams) {
    const m = manfaat(ctx, mode, dengan, tanpa, f, tahun);
    perKeluarga[f] = m;
    for (const i of m.indeksDesaBerubah ?? []) berubah.add(i);
    const w = m.permintaanTotal ?? 0;
    dT += m.dTerlayani; dM += w * m.dMenit; dG += w * m.dGapPp; W += w; perm += w; gini += w * (m.penurunanGini ?? 0);
    baru += m.zonaBaru ?? 0; hilang += m.zonaHilang ?? 0; tertinggal += m.dTerlayaniTertinggal ?? 0;
    tim += m.dTerlayaniTertimbang ?? 0; kui += m.dTerlayaniKuintil ?? 0; wb += m.wargaBaruTerjangkau ?? 0; kap += m.kapasitasTambahanOrang ?? 0;
  }
  const indeksDesaBerubah = [...berubah].sort((x, y) => x - y);
  return { keluarga: fams, perKeluarga, dTerlayani: dT, dMenit: W > 0 ? dM / W : 0, dGapPp: W > 0 ? dG / W : 0, nDesaBerubah: indeksDesaBerubah.length, indeksDesaBerubah, zonaBaru: baru, zonaHilang: hilang, dTerlayaniTertinggal: tertinggal, permintaanTotal: perm,
    dTerlayaniTertimbang: tim, dTerlayaniKuintil: kui, wargaBaruTerjangkau: wb, penurunanGini: W > 0 ? gini / W : 0, kapasitasTambahanOrang: kap, utilisasiBersih: kap > 1e-9 ? dT / kap : null };
}

/**
 * F14: I(P,Q) = Φ(P∪Q) − Φ(P) − Φ(Q), terhadap kondisi tanpa proyek, dijumlahkan atas keluarga yang terdampak P atau Q.
 * Dua proyek non-rute dari keluarga berbeda ⇒ tepat 0 (tidak berbagi kapasitas maupun jangkauan); proyek rute memengaruhi semua keluarga.
 */
export function interaksi(ctx: Konteks, mode: Mode, P: Project, Q: Project, tahun: number): { gabungan: number; mandiriP: number; mandiriQ: number; interaksi: number; tambahanQSetelahP: number } {
  if (P.family !== Q.family && P.jenis !== "rute" && Q.jenis !== "rute") {
    const dP = manfaat(ctx, mode, [P], [], P.family, tahun).dTerlayani, dQ = manfaat(ctx, mode, [Q], [], Q.family, tahun).dTerlayani;
    return { gabungan: dP + dQ, mandiriP: dP, mandiriQ: dQ, interaksi: 0, tambahanQSetelahP: dQ };
  }
  const fams = keluargaTerdampak([P, Q]);
  let p = 0, q = 0, pq = 0;
  for (const f of fams) {
    const phi = (set: Project[]) => keluargaTahun(ctx, set, f, tahun, mode).terlayaniTotal;
    const dasar = phi([]);
    p += phi([P]) - dasar; q += phi([Q]) - dasar; pq += phi([P, Q]) - dasar;
  }
  return { gabungan: pq, mandiriP: p, mandiriQ: q, interaksi: pq - p - q, tambahanQSetelahP: pq - p };
}

export interface Toleransi { warga: number; menit: number }
export type KeputusanAB = "tanpa_relokasi_didahulukan" | "unggul_tanpa_beban_lebih" | "keduanya_ditelaah" | "selisih_besar" | "perlu_ditelaah" | "setara";

/**
 * Rincian ΔΦ satu alternatif pada tahun penilaian: per keluarga (jumlahnya = ΔΦ), dan per proyek ditambah interaksi (jumlahnya = ΔΦ).
 * Interaksi (F14) = ΔΦ gabungan − Σ ΔΦ proyek sendiri-sendiri; negatif = tumpang tindih, positif = sinergi.
 */
export interface RincianAB {
  tahun: number;
  perKeluarga: Partial<Record<Family, number>>;
  perProyek: { id: string; nama: string; family: Family; dTerlayani: number }[];
  interaksi: number;
}
export interface KomponenSelisihAB { keluarga: Family; A: number; B: number; selisih: number }
export interface HasilAB {
  A: Manfaat & { relokasi: number | null; biaya: number; rincian: RincianAB }; B: Manfaat & { relokasi: number | null; biaya: number; rincian: RincianAB };
  selisihWarga: number; selisihMenit: number; keputusan: KeputusanAB; didahulukan: "A" | "B" | null; alasan: string[];
  /** tahun penilaian kedua alternatif (sama untuk keduanya) */ tahun: number;
  /** selisih B − A per keluarga: Σ selisih = selisihWarga */ komponenSelisih: KomponenSelisihAB[];
  /** selisih interaksi B − A; selisihWarga = Σ ΔΦ proyek B − Σ ΔΦ proyek A + selisihInteraksi */ selisihInteraksi: number;
}

/**
 * Tahun penilaian dampak penuh himpunan proyek: tahun operasi paling akhir ditambah masa ramp-up, paling lambat akhir horizon. Pratinjau satu rancangan dan
 * perbandingan A/B memakai aturan yang sama, jadi angkanya sama bila kedua alternatif dinilai pada tahun yang sama.
 */
export function tahunEvaluasi(ctx: Konteks, scn: Pick<Scenario, "tahunAwal" | "horizon">, set: Project[]): number {
  const akhir = tahunAkhir(scn);
  if (!set.length) return akhir;
  return Math.max(scn.tahunAwal, Math.min(akhir, Math.max(...set.map(x => mulaiOperasi(x))) + ctx.asumsi.rampTahun));
}

/** F15: toleransi A/B dengan preferensi tanpa relokasi. Data relokasi hilang ⇒ perlu ditelaah. */
const n0 = (v: number | null) => (v === null ? "tidak diketahui" : dkOrang(v));
const n1 = (v: number) => dk(v, 1);
export function bandingkanAlternatif(ctx: Konteks, scn: Scenario, A: Project[], B: Project[], tol: Toleransi, tahun = tahunEvaluasi(ctx, scn, [...A, ...B])): HasilAB {
  // Kedua alternatif diukur pada himpunan keluarga YANG SAMA (gabungan yang terdampak) dan tahun yang sama dengan pembobot yang sama, sehingga menit dan poin
  // kesenjangan adalah rata-rata terboboti kebutuhan sasaran keluarga, bukan jumlah menit antarkeluarga yang satuannya tak sepadan.
  const keluarga = FAMILIES.filter(f => keluargaTerdampak(A).includes(f) || keluargaTerdampak(B).includes(f));
  const ukur = (set: Project[]) => {
    const g = manfaatGabungan(ctx, scn.moda, [...scn.proyek, ...set], scn.proyek, tahun, keluarga);
    const dT = g.dTerlayani, dM = g.dMenit, dG = g.dGapPp;
    const perKeluarga: Partial<Record<Family, number>> = {};
    for (const f of keluarga) perKeluarga[f] = g.perKeluarga[f]?.dTerlayani ?? 0;
    const perProyek = set.map(x => ({ id: x.id, nama: x.nama, family: x.family, dTerlayani: manfaatGabungan(ctx, scn.moda, [...scn.proyek, x], scn.proyek, tahun, keluarga).dTerlayani }));
    const known = set.length > 0 && set.every(x => typeof x.relocatedHouseholds === "number" && Number.isFinite(x.relocatedHouseholds) && x.relocatedHouseholds >= 0);
    return { ...g, dTerlayani: dT, dMenit: dM, dGapPp: dG, relokasi: known ? set.reduce((s, x) => s + (x.relocatedHouseholds ?? 0), 0) : null,
      biaya: set.reduce((s, x) => s + x.biayaRpMiliar, 0),
      rincian: { tahun, perKeluarga, perProyek, interaksi: dT - perProyek.reduce((m, x) => m + x.dTerlayani, 0) } };
  };
  const a = ukur(A), b = ukur(B);
  const selisihWarga = b.dTerlayani - a.dTerlayani, selisihMenit = b.dMenit - a.dMenit;
  const komponenSelisih = keluarga.map(f => ({ keluarga: f, A: a.rincian.perKeluarga[f] ?? 0, B: b.rincian.perKeluarga[f] ?? 0, selisih: (b.rincian.perKeluarga[f] ?? 0) - (a.rincian.perKeluarga[f] ?? 0) }));
  const selisihInteraksi = b.rincian.interaksi - a.rincian.interaksi;
  const tambahan = { tahun, komponenSelisih, selisihInteraksi };
  // satu kalimat yang menjelaskan asal selisih: tahun penilaian, ΔΦ tiap alternatif, dan interaksi bila ada
  const jelas = `Dinilai pada tahun ${tahun} untuk kedua alternatif: A ${n0(a.dTerlayani)} warga, B ${n0(b.dTerlayani)} warga (B − A ${n0(selisihWarga)})`
    + (Math.abs(a.rincian.interaksi) > 0.5 || Math.abs(b.rincian.interaksi) > 0.5 ? `; interaksi antarproyek A ${n0(a.rincian.interaksi)}, B ${n0(b.rincian.interaksi)}` : "")
    + ". Pratinjau satu rancangan memakai tahun operasinya sendiri, jadi dapat berbeda karena pertumbuhan penduduk dan ramp-up.";
  const alasan: string[] = [];
  if (!(Number.isFinite(tol.warga) && tol.warga >= 0 && Number.isFinite(tol.menit) && tol.menit >= 0)) {
    alasan.push("Toleransi harus bilangan hingga, nol atau lebih.");
    return { A: a, B: b, selisihWarga, selisihMenit, keputusan: "perlu_ditelaah", didahulukan: null, alasan, ...tambahan };
  }
  if (a.relokasi === null || b.relokasi === null) {
    alasan.push("Data rumah tangga terdampak relokasi belum lengkap pada salah satu alternatif.", jelas);
    return { A: a, B: b, selisihWarga, selisihMenit, keputusan: "perlu_ditelaah", didahulukan: null, alasan, ...tambahan };
  }
  // F15 (satu sisi): "X tidak kalah" bila lawannya tidak lebih baik melampaui toleransi pada warga maupun menit.
  const aTidakKalah = selisihWarga <= tol.warga && selisihMenit <= tol.menit;
  const bTidakKalah = -selisihWarga <= tol.warga && -selisihMenit <= tol.menit;
  if (!(aTidakKalah && bTidakKalah)) {
    const unggul = aTidakKalah ? "A" : bTidakKalah ? "B" : null;
    const u = unggul === "A" ? a : b, l = unggul === "A" ? b : a;
    if (unggul && u.relokasi !== null && l.relokasi !== null && u.relokasi <= l.relokasi) {
      alasan.push(`${unggul} unggul melampaui toleransi (${n0(Math.abs(selisihWarga))} warga, ${n1(Math.abs(selisihMenit))} menit) dan relokasinya tidak lebih banyak (${n0(u.relokasi)} vs ${n0(l.relokasi)}); didahulukan.`, jelas);
      return { A: a, B: b, selisihWarga, selisihMenit, keputusan: "unggul_tanpa_beban_lebih", didahulukan: unggul, alasan, ...tambahan };
    }
    if (unggul) alasan.push(`Selisih manfaat ${n0(selisihWarga)} warga dan ${n1(selisihMenit)} menit melampaui toleransi ${n0(tol.warga)} warga / ${n1(tol.menit)} menit dan alternatif yang lebih bermanfaat menanggung relokasi lebih banyak (${n0(u.relokasi)} vs ${n0(l.relokasi)}); tampilkan keduanya beserta beban sosial.`);
    else alasan.push(`Saling mengungguli: selisih B − A ${n0(selisihWarga)} warga dan ${n1(selisihMenit)} menit; masing-masing unggul pada satu ukuran melampaui toleransi (${n0(tol.warga)} warga / ${n1(tol.menit)} menit). Relokasi ${n0(a.relokasi)} vs ${n0(b.relokasi)}. Tidak ada yang otomatis didahulukan.`);
    alasan.push(jelas);
    return { A: a, B: b, selisihWarga, selisihMenit, keputusan: "selisih_besar", didahulukan: null, alasan, ...tambahan };
  }
  if (a.relokasi === b.relokasi) {
    const lebih = selisihWarga === 0 ? null : selisihWarga > 0 ? "B" : "A";
    alasan.push("Beban relokasi sama; manfaat dalam toleransi.", jelas);
    return { A: a, B: b, selisihWarga, selisihMenit, keputusan: lebih ? "keduanya_ditelaah" : "setara", didahulukan: lebih, alasan, ...tambahan };
  }
  const pilih = a.relokasi < b.relokasi ? "A" : "B";
  alasan.push(`Selisih manfaat dalam toleransi (${n0(tol.warga)} warga, ${n1(tol.menit)} menit); ${pilih} didahulukan karena rumah tangga terdampak relokasi lebih sedikit (${n0(Math.min(a.relokasi, b.relokasi))} vs ${n0(Math.max(a.relokasi, b.relokasi))}).`, jelas);
  return { A: a, B: b, selisihWarga, selisihMenit, keputusan: "tanpa_relokasi_didahulukan", didahulukan: pilih, alasan, ...tambahan };
}

// ---- saran tapak (penyusun alternatif) ----------------------------------------------------------------------

/**
 * Metrik utama yang membedakan lokasi (F9b). ΔΦ saja tidak membedakan lokasi bila kapasitas tapak terpakai penuh di mana pun (ΔΦ = C/τ), jadi tapak diurutkan
 * menurut ΔΦ berbobot kesenjangan awal: Σ_z Δterlayani_z·(1 − cov_z tanpa proyek). Pembobot (1 − cov) adalah pilihan kebijakan (prioritas bagi desa yang paling kurang terlayani),
 * bukan fakta Kendal; ΔΦ mentah selalu ditampilkan berdampingan.
 */
export const METRIK_UTAMA = {
  kunci: "dTerlayaniTertimbang" as const,
  nama: "Warga tambahan terlayani berbobot kesenjangan",
  penjelasan: "Tiap warga tambahan dihitung sebesar kesenjangan awal desanya: 1 di desa yang semula tak terlayani, 0,1 di desa yang sudah 90 % terlayani. Menyamakan ΔΦ hanya bila semua penerima manfaat semula tak terlayani.",
};

export interface SaranTapak {
  zoneId: string; nama: string; lon: number; lat: number; dTerlayani: number; dMenit: number; dGapPp: number;
  /** desa yang sebelumnya tak punya fasilitas beroperasi dalam jangkauan dan kini terjangkau */ zonaBaru: number;
  /** warga tambahan terlayani di desa yang cakupannya semula di bawah 50 % (ukuran pemerataan) */ dTerlayaniTertinggal: number;
  /** METRIK UTAMA: ΔΦ berbobot kesenjangan awal (lihat {@link METRIK_UTAMA}) */ dTerlayaniTertimbang: number;
  /** warga tambahan terlayani di kuintil desa dengan cakupan awal terendah */ dTerlayaniKuintil: number;
  /** penduduk sasaran di desa yang baru terjangkau (terjangkau ≠ terlayani) */ wargaBaruTerjangkau: number;
  /** penurunan Gini cakupan antar-desa (poin ×100; positif = lebih merata) */ penurunanGini: number;
  /** bagian kapasitas tapak yang benar-benar menambah warga terlayani (0–1) */ utilisasiBersih: number | null;
  /** ΔΦ per miliar rupiah bila biaya diberikan */ dTerlayaniPerMiliar: number | null;
  /** biaya (Rp juta) per warga tambahan terlayani bila biaya diberikan dan ΔΦ > 0; selain itu null */ biayaPerWargaTerlayani: number | null;
  /** jarak ke saran lain yang lebih tinggi peringkatnya (km); null untuk saran pertama */ jarakSaranSebelumnyaKm: number | null;
  /** tak dapat dibedakan dari saran pertama pada kriteria urutan mana pun (metrik utama, kuintil, ΔΦ, desa baru terjangkau, waktu tempuh dalam pitanya); saran pertama selalu true */ setaraDenganTerbaik: boolean;
  /** ΔΦ mentah berada dalam 1 % dari ΔΦ mentah terbaik di seluruh calon (tidak ikut menentukan peringkat pertama) */ setaraDeltaPhi: boolean;
  /** satu kalimat penjelas peringkat: angka metrik utama dan pembanding */ alasan: string;
}

/** Jarak minimum antarsaran tapak (km): dua desa yang berdampingan hampir selalu memberi manfaat yang sama, jadi saran dijarangkan secara spasial. */
export const JARAK_MIN_SARAN_KM = 2;
/** Selisih di bawah bagian ini dari nilai terbaik dianggap setara; kriteria pembeda lalu menentukan urutan. */
export const PITA_SETARA = 0.01;

/**
 * Mengurutkan titik pusat desa sebagai calon tapak baru. Urutan (leksikografis; tiap kriteria numerik dikelompokkan dalam pita 1 % dari nilai terbaik):
 *  1. METRIK UTAMA: ΔΦ berbobot kesenjangan awal ({@link METRIK_UTAMA}) — peka-lokasi karena bergantung pada siapa penerima manfaatnya;
 *  2. warga tambahan terlayani di kuintil desa paling tertinggal; 3. ΔΦ mentah; 4. banyak desa yang baru terjangkau; 5. penurunan waktu tempuh;
 *  6. penduduk desa; 7. id (deterministik).
 * Pemilihan serakah dengan jarak minimum {@link JARAK_MIN_SARAN_KM} antarsaran. Hanya menghitung keluarga terkait. `biayaRpMiliar` opsional untuk ΔΦ per miliar.
 */
export function saranTapak(ctx: Konteks, scn: Scenario, family: Family, kapasitas: number, mulai: number, tahunBangun: number, k = 5, tahun = tahunAkhir(scn),
  kandidat?: readonly string[], biayaRpMiliar?: number): SaranTapak[] {
  const batas = kandidat ? new Set(kandidat) : null;
  const dasar = keluargaTahun(ctx, scn.proyek, family, tahun, scn.moda, { simpan: false, penyebab: false });
  const hasil: SaranTapak[] = [];
  const perMiliar = (v: number) => (typeof biayaRpMiliar === "number" && biayaRpMiliar > 0 ? v / biayaRpMiliar : null);
  for (const z of ctx.world.zones) {
    if (batas && !batas.has(z.id)) continue;
    const calon: Project = { id: "_saran", nama: "saran", jenis: "bangun", family, lon: z.lon, lat: z.lat, kapasitas, mulai, tahunBangun, biayaRpMiliar: 1 };
    const m = bandingkanKeadaan(ctx, keluargaTahun(ctx, [...scn.proyek, calon], family, tahun, scn.moda, { simpan: false, penyebab: false }), dasar);
    hasil.push({ zoneId: z.id, nama: `${z.nama}, ${z.kecamatan}`, lon: z.lon, lat: z.lat, dTerlayani: m.dTerlayani, dMenit: m.dMenit, dGapPp: m.dGapPp,
      zonaBaru: m.zonaBaru ?? 0, dTerlayaniTertinggal: m.dTerlayaniTertinggal ?? 0, dTerlayaniTertimbang: m.dTerlayaniTertimbang ?? 0, dTerlayaniKuintil: m.dTerlayaniKuintil ?? 0,
      wargaBaruTerjangkau: m.wargaBaruTerjangkau ?? 0, penurunanGini: m.penurunanGini ?? 0, utilisasiBersih: m.utilisasiBersih ?? null, dTerlayaniPerMiliar: perMiliar(m.dTerlayani), biayaPerWargaTerlayani: biayaPerWarga(biayaRpMiliar, m.dTerlayani),
      jarakSaranSebelumnyaKm: null, setaraDenganTerbaik: false, setaraDeltaPhi: false, alasan: "" });
  }
  const puncak = (f: (h: SaranTapak) => number) => hasil.reduce((mx, h) => Math.max(mx, f(h)), 0);
  const pend = new Map(ctx.world.zones.map(z => [z.id, z.penduduk]));
  // bandingkan pada ketelitian yang tampil di UI (0,05 menit): selisih desimal kecil jangan menutupi kriteria berikutnya
  const kunci = (v: number, langkah: number) => Math.round(v / langkah);
  // nilai dalam setengah pita dari yang terbaik dianggap sama (bucket 0); selisih lebih besar diurutkan menurut nomor pita
  const tTim = puncak(h => h.dTerlayaniTertimbang), tKui = puncak(h => h.dTerlayaniKuintil), tPhi = puncak(h => h.dTerlayani);
  const lebar = (puncakNilai: number) => Math.max(0.5, PITA_SETARA * puncakNilai);
  const bucket = (v: number, p: number) => Math.round((p - v) / lebar(p));
  hasil.sort((x, y) => bucket(x.dTerlayaniTertimbang, tTim) - bucket(y.dTerlayaniTertimbang, tTim)
    || bucket(x.dTerlayaniKuintil, tKui) - bucket(y.dTerlayaniKuintil, tKui)
    || bucket(x.dTerlayani, tPhi) - bucket(y.dTerlayani, tPhi)
    || y.zonaBaru - x.zonaBaru || kunci(y.dMenit, 0.05) - kunci(x.dMenit, 0.05)
    || (pend.get(y.zoneId) ?? 0) - (pend.get(x.zoneId) ?? 0) || x.zoneId.localeCompare(y.zoneId));
  const terpilih: SaranTapak[] = [];
  for (const h of hasil) {
    if (terpilih.length >= k) break;
    let terdekat = Infinity;
    for (const t of terpilih) terdekat = Math.min(terdekat, haversineKm(h.lon, h.lat, t.lon, t.lat));
    if (terdekat < JARAK_MIN_SARAN_KM) continue;
    // "setara" = tak dapat dibedakan dari saran pertama pada SATU pun kriteria urutan (selain penduduk dan id); pembeda pertama disebut pada alasan
    const b0 = terpilih[0];
    const pembeda = !b0 ? null
      : Math.abs(h.dTerlayaniTertimbang - b0.dTerlayaniTertimbang) > lebar(tTim) ? `${METRIK_UTAMA.nama.toLowerCase()} (${dkOrang(h.dTerlayaniTertimbang)} vs ${dkOrang(b0.dTerlayaniTertimbang)})`
      : Math.abs(h.dTerlayaniKuintil - b0.dTerlayaniKuintil) > lebar(tKui) ? `warga terlayani di desa paling tertinggal (${dkOrang(h.dTerlayaniKuintil)} vs ${dkOrang(b0.dTerlayaniKuintil)})`
      : Math.abs(h.dTerlayani - b0.dTerlayani) > lebar(tPhi) ? `ΔΦ (${dkOrang(h.dTerlayani)} vs ${dkOrang(b0.dTerlayani)})`
      : h.zonaBaru !== b0.zonaBaru ? `desa baru terjangkau (${h.zonaBaru} vs ${b0.zonaBaru})`
      : kunci(h.dMenit, 0.05) !== kunci(b0.dMenit, 0.05) ? `penghematan waktu tempuh (${dk(h.dMenit, 1)} vs ${dk(b0.dMenit, 1)} menit)` : null;
    terpilih.push({ ...h, jarakSaranSebelumnyaKm: terpilih.length ? terdekat : null, setaraDenganTerbaik: !b0 || pembeda === null, setaraDeltaPhi: bucket(h.dTerlayani, tPhi) === 0,
      alasan: `${METRIK_UTAMA.nama} ${dkOrang(h.dTerlayaniTertimbang)} (ΔΦ ${dkOrang(h.dTerlayani)}; ${dkOrang(h.dTerlayaniKuintil)} di desa paling tertinggal; ${dkOrang(h.wargaBaruTerjangkau)} warga di ${h.zonaBaru} desa baru terjangkau).${b0 ? (pembeda ? ` Di bawah saran pertama pada ${pembeda}.` : " Setara dengan saran pertama pada semua kriteria; urutan menurut penduduk dan id.") : ""}` });
  }
  return terpilih;
}
