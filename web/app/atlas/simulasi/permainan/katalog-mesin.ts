// Jembatan katalog proyek (UI) ke mesin umum (mesin/templat-proyek.ts, logistik.ts): daftar templat, templat kustom dari formulir, validasi, dan pratinjau satu proyek.
// MURNI (tanpa React), agar dapat diuji dengan node:test. Semua label, satuan, dan penjelasan berasal dari data templat, tidak ditulis per proyek.
import type { Arketipe, HasilSistem, NilaiBerlabel, TemplatProyek } from "./mesin/dampak-tipe.ts";
import type { Konteks } from "./mesin/simulasi.ts";
import { biayaBawaan } from "./mesin/proyek-umum.ts";
import { hasilProyekUmum } from "./mesin/logistik.ts";
import { daftarTemplat, templatKustomKosong } from "./mesin/templat-proyek.ts";
import { validasiTemplat } from "./mesin/templat-validasi.ts";
import { sebabManfaatNol, type SebabManfaatNol } from "./mesin/dampak-turunan.ts";
import { nfn } from "./format.ts";

/** Templat katalog untuk pemilih (tanpa templat kosong "kustom": itu diwakili tombol Buat jenis proyek baru). */
export const katalogTemplat = (): TemplatProyek[] => daftarTemplat().filter(t => t.id !== "kustom");

/** Arketipe yang boleh dipilih pada templat buatan pengguna (ruas jaringan butuh data koridor, jadi tidak ditawarkan). */
export const ARKETIPE_KUSTOM: { id: Arketipe; label: string }[] = [
  { id: "layanan_area", label: "Layanan warga di sekitar (rumah sakit, sekolah, pasar)" },
  { id: "simpul_transportasi", label: "Simpul transportasi (terminal, pelabuhan, bandara)" },
  { id: "utilitas", label: "Utilitas (air, listrik)" },
  { id: "kawasan_ekonomi", label: "Kawasan ekonomi (industri, wisata)" },
];
/** Kanal dampak yang dapat dipilih pada templat kustom: dari templat kosong mesin (id dan label datang dari data). */
export const kanalKustom = (): { id: string; label: string }[] => templatKustomKosong().dampakTurunan.map(k => ({ id: k.id, label: k.label }));

// ---- formulir templat kustom ----------------------------------------------------------------------------------------------
export interface DrafTahap { label: string; satuan: string; kapasitas: number }
export interface DrafAksi { label: string; satuan: string; tahap: number; kapasitasPerSatuan: number; biayaPerSatuanMiliar: number; besaranBawaan: number }
export interface DrafTemplat {
  nama: string; arketipe: Arketipe; penggerak: string; permintaanAwal: number; pertumbuhanPct: number;
  tahap: DrafTahap[]; aksi: DrafAksi[]; kanal: string[];
}
export const drafKosong = (): DrafTemplat => ({
  nama: "", arketipe: "layanan_area", penggerak: "", permintaanAwal: 0, pertumbuhanPct: 3,
  tahap: [{ label: "", satuan: "", kapasitas: 0 }], aksi: [{ label: "", satuan: "", tahap: 0, kapasitasPerSatuan: 0, biayaPerSatuanMiliar: 0, besaranBawaan: 10 }], kanal: [],
});

export const slug = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const idAman = (s: string, awalan: string) => { const x = slug(s); return /^[a-z]/.test(x) ? x : `${awalan}_${x || "x"}`; };

/** Galat per kolom formulir: kunci = nama kolom ("nama", "tahap.0.kapasitas", "aksi.1.biaya", "kanal", ...), nilai = pesan awam. Urutan sisip = urutan kolom di layar. */
export type GalatKolom = Record<string, string>;

/**
 * Galat berbahasa awam per kolom, agar pesan tampil DI SAMPING kolomnya (bukan hanya saat Simpan). Kolom kosong, angka nol, dan biaya nol ditolak:
 * biaya per satuan harus lebih dari 0 (biaya kosong membuat rasio manfaat-biaya tak bermakna; mesin menolaknya juga lewat validasiTemplat).
 */
export function galatDrafKolom(d: DrafTemplat, idAda: string[] = []): GalatKolom {
  const g: GalatKolom = {};
  const nama = d.nama.trim();
  if (nama.length < 3) g.nama = "Beri nama jenis proyek, sedikitnya 3 huruf.";
  else if (idAda.includes(idAman(nama, "t"))) g.nama = "Nama itu sudah dipakai jenis proyek lain; pilih nama berbeda.";
  if (!d.penggerak.trim()) g.penggerak = "Isi penggerak permintaan (apa yang membuat permintaan tumbuh).";
  if (!(d.permintaanAwal > 0)) g.permintaanAwal = "Isi permintaan awal per tahun (lebih dari 0, satuan sama dengan kapasitas tahap).";
  if (!(d.pertumbuhanPct >= 0 && d.pertumbuhanPct <= 30)) g.pertumbuhanPct = "Pertumbuhan permintaan antara 0 dan 30 persen per tahun.";
  if (d.tahap.length < 1) g.tahap = "Tambahkan sedikitnya satu tahap berantai.";
  const idT = new Set<string>();
  d.tahap.forEach((h, i) => {
    if (!h.label.trim()) g[`tahap.${i}.label`] = `Tahap ${i + 1}: beri nama.`;
    else { const id = idAman(h.label, "tahap"); if (idT.has(id)) g[`tahap.${i}.label`] = `Tahap ${i + 1}: nama sama dengan tahap lain.`; idT.add(id); }
    if (!h.satuan.trim()) g[`tahap.${i}.satuan`] = `Tahap ${i + 1}: isi satuan kapasitas.`;
    if (!(h.kapasitas > 0)) g[`tahap.${i}.kapasitas`] = `Tahap ${i + 1}: kapasitas awal harus lebih dari 0.`;
  });
  if (d.aksi.length < 1) g.aksi = "Tambahkan sedikitnya satu aksi proyek.";
  const idA = new Set<string>();
  d.aksi.forEach((k, i) => {
    if (!k.label.trim()) g[`aksi.${i}.label`] = `Aksi ${i + 1}: beri nama.`;
    else { const id = idAman(k.label, "aksi"); if (idA.has(id)) g[`aksi.${i}.label`] = `Aksi ${i + 1}: nama sama dengan aksi lain.`; idA.add(id); }
    if (!(k.tahap >= 0 && k.tahap < d.tahap.length)) g[`aksi.${i}.tahap`] = `Aksi ${i + 1}: pilih tahap yang dinaikkan.`;
    if (!k.satuan.trim()) g[`aksi.${i}.satuan`] = `Aksi ${i + 1}: isi satuan besaran.`;
    if (!(k.kapasitasPerSatuan > 0)) g[`aksi.${i}.kapasitasPerSatuan`] = `Aksi ${i + 1}: tambahan kapasitas per satuan harus lebih dari 0.`;
    if (!(k.biayaPerSatuanMiliar > 0)) g[`aksi.${i}.biaya`] = `Aksi ${i + 1}: biaya per satuan harus lebih dari Rp0 (biaya kosong membuat rasio manfaat-biaya tak bermakna).`;
    if (!(k.besaranBawaan > 0)) g[`aksi.${i}.besaranBawaan`] = `Aksi ${i + 1}: besaran bawaan harus lebih dari 0.`;
  });
  if (!d.kanal.length) g.kanal = "Pilih sedikitnya satu kanal dampak.";
  return g;
}

/** Pesan galat berbahasa awam untuk formulir; larik kosong berarti draf dapat diubah menjadi templat sah. */
export function galatDraf(d: DrafTemplat, idAda: string[] = []): string[] { return Object.values(galatDrafKolom(d, idAda)); }

// ---- penyimpanan templat kustom selama sesi peramban ---------------------------------------------------------------------
/** Kunci sessionStorage: templat kustom bertahan selama tab terbuka (juga setelah memuat ulang), tidak dikirim ke mana pun. */
export const KUNCI_KUSTOM_SESI = "rs-templat-kustom-v1";
/**
 * Membaca templat kustom tersimpan: hanya yang lolos validasiTemplat mesin, tidak bentrok dengan id katalog bawaan, tanpa duplikat, paling banyak 20.
 * Teks rusak atau bukan larik menghasilkan larik kosong (tidak melempar galat).
 */
export function muatKustom(teks: string | null | undefined): TemplatProyek[] {
  if (!teks) return [];
  try {
    const a: unknown = JSON.parse(teks);
    if (!Array.isArray(a)) return [];
    const katalog = new Set(daftarTemplat().map(t => t.id)), ada = new Set<string>(), hasil: TemplatProyek[] = [];
    for (const t of a as TemplatProyek[]) {
      if (!t || typeof t !== "object" || katalog.has(t.id) || ada.has(t.id) || !validasiTemplat(t).ok) continue;
      ada.add(t.id); hasil.push(t);
      if (hasil.length >= 20) break;
    }
    return hasil;
  } catch { return []; }
}
export const serialKustom = (daftar: TemplatProyek[]): string => JSON.stringify(daftar);

// ---- galat per kolom formulir katalog (proyek yang akan dipasang) ------------------------------------------------------------
export type GalatKatalog = Partial<Record<"besaran" | "biaya" | "mulai" | "durasi", string>>;
/**
 * Pemeriksaan isian katalog SEBELUM dikirim ke skenario, searah dengan cekProyek mesin: besaran dalam batas aksi, biaya lebih dari nol,
 * tahun mulai dalam horizon, lama bangun 1–6 tahun, dan proyek sudah beroperasi di dalam horizon. Pesan tampil di samping kolomnya.
 */
export function galatFormKatalog(a: { besaranMin: number; besaranMaks: number; satuanBesaran: string }, v: { besaran: number; biaya: number; mulai: number; durasi: number }, tahunAwal: number, horizon: number): GalatKatalog {
  const g: GalatKatalog = {}, akhir = tahunAwal + horizon - 1;
  if (!(Number.isFinite(v.besaran) && v.besaran >= a.besaranMin - 1e-9 && v.besaran <= a.besaranMaks + 1e-9)) g.besaran = `Besaran harus antara ${nfn.format(a.besaranMin)} dan ${nfn.format(a.besaranMaks)} ${a.satuanBesaran}.`;
  if (!(Number.isFinite(v.biaya) && v.biaya > 0)) g.biaya = "Isi biaya lebih dari Rp0; biaya kosong membuat rasio manfaat-biaya tak bermakna.";
  if (!(Number.isInteger(v.mulai) && v.mulai >= tahunAwal && v.mulai <= akhir)) g.mulai = `Tahun mulai harus ${tahunAwal}–${akhir}.`;
  if (!(Number.isInteger(v.durasi) && v.durasi >= 1 && v.durasi <= 6)) g.durasi = "Lama bangun 1–6 tahun.";
  else if (g.mulai === undefined && v.mulai + v.durasi > akhir) g.durasi = `Mulai ${v.mulai} ditambah ${v.durasi} tahun bangun baru beroperasi ${v.mulai + v.durasi}, setelah ${akhir}: manfaatnya tidak terlihat dalam horizon.`;
  return g;
}

const nb = (r: number, d: number, t: number, alasan: string): NilaiBerlabel => ({ rentang: { rendah: r, dasar: d, tinggi: t }, status: "asumsi", sumber: "asumsi pengguna (templat kustom)", alasan });

/** Draf → TemplatProyek untuk mesin. Semua angka isian pengguna berstatus asumsi dengan rentang ±20–40 %, supaya lolos validasiTemplat dan ketidakpastiannya terlihat. */
export function keTemplatMesin(d: DrafTemplat): TemplatProyek {
  const dasar = templatKustomKosong(idAman(d.nama, "t"), d.nama.trim());
  const idTahap = d.tahap.map(h => idAman(h.label, "tahap"));
  const satuanLayanan = d.tahap[0]?.satuan.trim() || "satuan layanan";
  return {
    ...dasar, arketipe: d.arketipe, kategori: "Buatan pengguna",
    deskripsiAwam: `Jenis proyek buatan Anda: ${d.nama.trim()}. Semua angka adalah asumsi isian Anda sendiri.`,
    tahap: d.tahap.map((h, i) => ({ id: idTahap[i], label: h.label.trim(), satuanFisik: h.satuan.trim(), urutan: i + 1, kapasitasAwal: nb(h.kapasitas * 0.8, h.kapasitas, h.kapasitas * 1.25, "Diisi pengguna."), deskripsiAwam: `Tahap ${h.label.trim()} (${h.satuan.trim()}).` })),
    tahapNominal: idTahap[0],
    aksi: d.aksi.map((k, i) => ({
      id: idAman(k.label, "aksi"), label: k.label.trim(), satuanBesaran: k.satuan.trim(), deskripsiAwam: `Menambah kapasitas tahap ${d.tahap[k.tahap]?.label.trim() ?? ""}.`, tahapSasaran: idTahap[k.tahap],
      besaranMin: Math.max(1e-6, k.besaranBawaan / 10), besaranMaks: k.besaranBawaan * 10, besaranBawaan: k.besaranBawaan, durasiBawaanTahun: 1,
      efek: [{ jenis: "kapasitas", tahap: idTahap[k.tahap], koefisien: { rendah: k.kapasitasPerSatuan * 0.8, dasar: k.kapasitasPerSatuan, tinggi: k.kapasitasPerSatuan * 1.2 }, status: "asumsi", sumber: "asumsi pengguna (templat kustom)", alasan: "Diisi pengguna." }],
      biayaPerSatuan: nb(k.biayaPerSatuanMiliar * 0.8, k.biayaPerSatuanMiliar, k.biayaPerSatuanMiliar * 1.4, `Biaya satuan aksi ${i + 1}, diisi pengguna.`),
    })),
    permintaan: {
      ...dasar.permintaan, penggerak: d.penggerak.trim(), satuanLayanan, awal: nb(d.permintaanAwal * 0.8, d.permintaanAwal, d.permintaanAwal * 1.25, "Diisi pengguna."),
      pertumbuhanPerTahun: nb(Math.max(0, d.pertumbuhanPct - 2) / 100, d.pertumbuhanPct / 100, (d.pertumbuhanPct + 2) / 100, "Diisi pengguna."),
      areaLayanan: d.arketipe === "layanan_area" ? { menit: 30, moda: "motor" } : null,
    },
    dampakTurunan: dasar.dampakTurunan.filter(k => d.kanal.includes(k.id)),
    sumber: "asumsi pengguna (templat kustom)", status: "asumsi",
  };
}

export interface HasilKustom { templat: TemplatProyek | null; galat: string[] }
/** Gerbang ganda: galat awam dari formulir dulu, lalu validasiTemplat mesin (aturan teknis) atas templat hasil konversi. */
export function validasiKustom(d: DrafTemplat, idAda: string[] = []): HasilKustom {
  const g = galatDraf(d, idAda);
  if (g.length) return { templat: null, galat: g };
  const t = keTemplatMesin(d);
  const v = validasiTemplat(t);
  return v.ok ? { templat: t, galat: [] } : { templat: null, galat: v.galat.map(x => `Pemeriksaan mesin: ${x}`) };
}

// ---- pratinjau proyek katalog ---------------------------------------------------------------------------------------------
export interface MasukanKatalog { aksiId: string; besaran: number; biayaMiliar: number; statusBiaya: "asumsi" | "diestimasi"; tahunMulai: number; durasi: number; lon: number; lat: number; tahunAwal: number; horizon: number }
export interface PratinjauKatalog {
  titikSempitSebelum: string; titikSempitSesudah: string; menyasar: boolean; penjelasan: string;
  kapasitasSebelum: number; kapasitasSesudah: number; satuanLayanan: string; tahun: number;
  utilisasiSebelum: number; utilisasiSesudah: number;
  /** Rp ribu per satuan layanan, sudah termasuk biaya tunggu */ biayaSatuanSebelum: number; biayaSatuanSesudah: number;
  tertanganiTambahan: number; antreanSebelum: number; antreanSesudah: number;
}
export const biayaAwal = (t: TemplatProyek, aksiId: string, besaran: number) => biayaBawaan(t, aksiId, besaran);

/** Pratinjau satu proyek: hasil mesin penuh (dengan vs tanpa, dampak turunan, keputusan) dan ringkasan titik sempit untuk formulir. Sampel Monte Carlo kecil agar cepat. */
export function pratinjauKatalog(ctx: Pick<Konteks, "world">, t: TemplatProyek, m: MasukanKatalog, tambahan: TemplatProyek[] = []): { pr: PratinjauKatalog; hasil: HasilSistem; sebab: SebabManfaatNol | null } | { galat: string } {
  try {
    const h = hasilProyekUmum(ctx, [{ id: "pratinjau", nama: "Proyek ini", templatId: t.id, aksiId: m.aksiId, besaran: m.besaran, biayaMiliar: m.biayaMiliar, statusBiaya: m.statusBiaya, tahunMulai: m.tahunMulai, durasiTahun: m.durasi, lon: m.lon, lat: m.lat }],
      "dasar", { tahunAwal: m.tahunAwal, horizon: m.horizon, sampel: 60, templatTambahan: tambahan });
    const hasil = h.sistem[0]?.hasil;
    if (!hasil) return { galat: "Mesin tidak menghasilkan sistem untuk proyek ini." };
    const label = (id: string) => t.tahap.find(x => x.id === id)?.label ?? (id === "ruas" ? "Ruas jalan" : id);
    const i = Math.max(0, Math.min(hasil.tahun.length - 1, m.tahunMulai + m.durasi + t.waktu.rampaTahun - m.tahunAwal));
    const d = hasil.kondisiDengan[i], n = hasil.kondisiTanpa[i], awal = hasil.kondisiTanpa[0];
    const menyasar = d.kapasitasSistem > n.kapasitasSistem * 1.0001 || d.faktorWaktuTempuh < n.faktorWaktuTempuh - 1e-6;
    // mengapa manfaat pengguna nol (atau bukan nol): dari kondisi dengan/tanpa yang sama dengan yang dipakai hitungan ekonomi mesin; kegagalan tidak boleh merusak pratinjau
    let sebab: SebabManfaatNol | null = null;
    try { sebab = sebabManfaatNol(t, hasil.kondisiDengan, hasil.kondisiTanpa); } catch { sebab = null; }
    return {
      hasil, sebab, pr: {
        titikSempitSebelum: label(awal.titikSempit), titikSempitSesudah: label(d.titikSempit), menyasar, penjelasan: d.penjelasan,
        kapasitasSebelum: n.kapasitasSistem, kapasitasSesudah: d.kapasitasSistem, satuanLayanan: t.permintaan.satuanLayanan, tahun: hasil.tahun[i],
        utilisasiSebelum: n.utilisasi, utilisasiSesudah: d.utilisasi, biayaSatuanSebelum: n.biayaPerSatuanLayanan, biayaSatuanSesudah: d.biayaPerSatuanLayanan,
        tertanganiTambahan: d.tertangani - n.tertangani, antreanSebelum: n.antreanHari, antreanSesudah: d.antreanHari,
      },
    };
  } catch (e) { return { galat: e instanceof Error ? e.message : "Pratinjau gagal dihitung." }; }
}
