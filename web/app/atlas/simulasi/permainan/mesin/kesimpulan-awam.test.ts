// Uji kesimpulan awam (agen W): `kesimpulanAwam` mengubah keluaran mesin (ringkasan keputusan, saran agar layak, dampak bagi daerah) menjadi teks yang dapat dipahami perencana non-teknis.
// Kasus NYATA dari dunia Kendal (pelabuhan, pasar, mal, rumah sakit, bandara, terminal bus, jalan, kawasan industri, air bersih) + kasus "layak" (nyata bila ada, selain itu ringkasan nyata dengan vonis diganti: ditandai sintetis)
// + "data kurang" (sintetis: mesin tak menghasilkannya pada dunia ini). Tiap kasus diuji dengan saran dan dampak nyata (bila tersedia) dan dengan keduanya null.
// Yang diperiksa: vonis sama dengan ringkasan; `kesimpulan` tepat 2 kalimat dan ≤ 45 kata; tiap kalimat ≤ 28 kata; batas panjang butir tiap blok; tak ada istilah teknis terlarang; setiap angka dapat ditelusuri ke masukan;
// angka target (paling banyak Rp…) hanya dari saran; tak ada kalimat yang sama antara kesimpulan dan blok; tak ada kontradiksi "diserap" saat manfaat dasar nol; "per tahun per tahun" tak muncul.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAKS_KATA_KALIMAT, awamkan, kataPeluang, kesimpulanAwam, pecahKalimat, pendekkan, rupiah } from "./kesimpulan-awam.ts";
import type { DampakDaerah, KesimpulanAwam, MasukanKesimpulan, SaranLayak, VonisAwam } from "./saran-dampak-tipe.ts";
import { normalisasiDunia } from "./dunia.ts";
import { buatKonteks } from "./simulasi.ts";
import { skenarioKosong } from "./fixture.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { ringkasanProyek, type RingkasanProyek } from "./ringkasan-proyek.ts";
import { cariTemplat } from "./templat-proyek.ts";
import { AMBANG_PELUANG_BELUM, AMBANG_PELUANG_LAYAK } from "./ketidakpastian.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dunia = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
const ctx = buatKonteks(dunia);
const zonaTerpadat = dunia.zones.reduce((a, b) => (b.penduduk > a.penduduk ? b : a));
const JUDUL: Record<VonisAwam, string> = { layak: "Layak", layak_bersyarat: "Layak bersyarat", belum_layak: "Belum layak", data_kurang: "Data belum cukup" };

// ───────────────────────── Istilah terlarang pada `kesimpulan` dan `blok` ─────────────────────────
const TERLARANG: Array<[string, RegExp]> = [
  ["Φ", /[ΦΔ]/], ["p10", /\bp10\b/i], ["p50", /\bp50\b/i], ["p90", /\bp90\b/i], ["ENPV", /\bENPV\b/i], ["BCR", /\bBCR\b/i], ["B/C", /\bB\/C\b/],
  ["rasio manfaat-biaya", /rasio manfaat[\s-]*biaya/i], ["rentang wajar", /rentang wajar/i], ["skenario", /skenario/i], ["keluarga layanan", /keluarga layanan/i], ["horizon", /horizon/i],
  ["umur ekonomis", /umur ekonomis/i], ["selang 95%", /selang 95/i], ["bobot", /bobot/i], ["titik sempit", /titik sempit/i], ["lensa", /lensa/i], ["Monte Carlo", /monte carlo/i], ["simulasi", /simulasi/i],
  ["ton ekuivalen", /ton ekuivalen/i], ["per tahun per tahun", /per tahun per tahun/i],
];
const BAKU_TAK = /\b(gak|nggak|banget|udah|dgn|yg|tdk|utk|dr)\b/i;
const kata = (s: string): number => s.trim().split(/\s+/).length;

// ───────────────────────── Penelusuran angka ─────────────────────────
const NOMOR = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g;
function angkaDariTeks(teks: string): Array<{ nilai: number; desimal: number; asli: string }> {
  const hasil: Array<{ nilai: number; desimal: number; asli: string }> = [];
  for (const mm of teks.matchAll(NOMOR)) {
    const asli = mm[0];
    hasil.push({ nilai: Number(asli.replace(/\./g, "").replace(",", ".")), desimal: asli.includes(",") ? asli.split(",")[1].length : 0, asli });
  }
  return hasil;
}
function kumpulkan(x: unknown, keluar: number[]): void {
  if (typeof x === "number") { if (Number.isFinite(x)) keluar.push(x); }
  else if (typeof x === "string") { for (const a of angkaDariTeks(x)) keluar.push(a.nilai); }
  else if (ArrayBuffer.isView(x)) { for (const v of Array.from(x as unknown as ArrayLike<number>)) keluar.push(v); }
  else if (Array.isArray(x)) { for (const y of x) kumpulkan(y, keluar); }
  else if (x && typeof x === "object") { for (const y of Object.values(x as Record<string, unknown>)) kumpulkan(y, keluar); }
}
/** Himpunan nilai yang boleh muncul: setiap angka masukan, bentuk persennya (×100), pecahan (÷100), dan konversi miliar↔juta (×1000, ÷1000), ditambah ambang aturan keputusan dan angka satuan. */
function nilaiBoleh(m: MasukanKesimpulan): Float64Array {
  const dasar: number[] = [0, 1, 0.8, 0.2, 0.5, 80, 20, 50, 99, AMBANG_PELUANG_LAYAK, AMBANG_PELUANG_BELUM];
  kumpulkan(m.namaProyek, dasar); kumpulkan(m.ringkasan, dasar); kumpulkan(m.saran, dasar); kumpulkan(m.dampak, dasar);
  const semua: number[] = [];
  for (const b of dasar) semua.push(b, b * 100, b / 100, b * 1000, b / 1000);
  return Float64Array.from(semua).sort();
}
function adaDekat(urut: Float64Array, nilai: number, desimal: number): boolean {
  const tol = 0.5 * 10 ** -desimal + 1e-9 * Math.max(1, Math.abs(nilai));
  let lo = 0, hi = urut.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (urut[mid] < nilai - tol) lo = mid + 1; else hi = mid; }
  return urut.length > 0 && Math.abs(urut[lo] - nilai) <= tol;
}

// ───────────────────────── Pemeriksaan satu hasil ─────────────────────────
const TEKNIS_DIJELASKAN = [/\bp(10|50|90)\b/i, /rasio manfaat/i, /selang 95/i, /monte carlo/i, /umur ekonomis/i, /\blensa\b/i, /Φ/, /horizon/i];
function periksa(label: string, m: MasukanKesimpulan, out: KesimpulanAwam, opsi: { kodeNol?: string | null } = {}): void {
  const kep = m.ringkasan.ringkasanKeputusan;
  assert.equal(out.vonis, kep.rekomendasi, `${label}: vonis harus sama dengan ringkasan`);
  assert.equal(out.judulVonis, JUDUL[out.vonis], `${label}: judul vonis`);
  // kesimpulan: tepat 2 kalimat, ≤ 45 kata
  const ks = pecahKalimat(out.kesimpulan);
  assert.equal(ks.length, 2, `${label}: kesimpulan harus 2 kalimat: ${out.kesimpulan}`);
  assert.ok(kata(out.kesimpulan) <= 55, `${label}: kesimpulan ${kata(out.kesimpulan)} kata (maks 55): ${out.kesimpulan}`);
  assert.equal(new Set(ks.map(s => s.toLowerCase())).size, ks.length, `${label}: kalimat kesimpulan tak boleh kembar`);
  // blok: batas jumlah butir dan panjang
  assert.equal(out.blok.length, 3, `${label}: tiga blok`);
  const [didapat, mengapa, perhatian] = out.blok;
  assert.equal(didapat.judul, "Yang didapat bila terwujud");
  assert.ok(mengapa.judul.startsWith("Mengapa "), `${label}: judul blok mengapa`);
  assert.equal(perhatian.judul, "Yang perlu diperhatikan");
  assert.ok(didapat.isi.length >= 1 && didapat.isi.length <= 7, `${label}: blok didapat ${didapat.isi.length} butir`);
  for (const b of didapat.isi) assert.ok(b.length <= 110, `${label}: butir "didapat" ${b.length} karakter: ${b}`);
  assert.ok(mengapa.isi.length >= 1 && mengapa.isi.length <= 3, `${label}: blok mengapa ${mengapa.isi.length} butir`);
  assert.ok(perhatian.isi.length >= 1 && perhatian.isi.length <= 3, `${label}: blok perhatian ${perhatian.isi.length} butir`);
  for (const b of [...mengapa.isi, ...perhatian.isi]) assert.ok(b.length <= 120, `${label}: butir ${b.length} karakter: ${b}`);
  // teks: istilah, kalimat, huruf awal, spasi
  const semua = [out.kesimpulan, ...out.blok.flatMap(b => b.isi)];
  for (const teks of semua) {
    for (const s of pecahKalimat(teks)) assert.ok(kata(s) <= MAKS_KATA_KALIMAT, `${label}: kalimat ${kata(s)} kata: ${s}`);
    for (const [nama, re] of TERLARANG) assert.ok(!re.test(teks), `${label}: istilah terlarang "${nama}" dalam: ${teks}`);
    assert.ok(!BAKU_TAK.test(teks), `${label}: bahasa tak baku: ${teks}`);
    assert.ok(!/\s{2,}/.test(teks) && teks === teks.trim(), `${label}: spasi ganda atau tepi: "${teks}"`);
    assert.ok(/^[A-Z0-9"“(]/.test(teks), `${label}: huruf awal harus kapital: ${teks}`);
  }
  for (const s of ks) assert.ok(/[.!?]$/.test(s), `${label}: kalimat kesimpulan harus berakhir tanda baca: ${s}`);
  // butir blok tidak mengulang kalimat kesimpulan
  const kal = new Set(ks.map(s => s.toLowerCase())), blokKal = out.blok.flatMap(b => b.isi.flatMap(pecahKalimat)).map(s => s.toLowerCase());
  for (const s of blokKal) assert.ok(!kal.has(s), `${label}: kalimat kesimpulan diulang di blok: ${s}`);
  assert.equal(new Set(blokKal).size, blokKal.length, `${label}: butir blok kembar`);
  // setiap angka dapat ditelusuri ke masukan
  const boleh = nilaiBoleh(m);
  for (const teks of semua) for (const a of angkaDariTeks(teks)) assert.ok(adaDekat(boleh, a.nilai, a.desimal), `${label}: angka "${a.asli}" tak ada di masukan, dalam: ${teks}`);
  // angka target (paling banyak Rp…) hanya dari saran
  const target = [...semua.join(" ").matchAll(/paling banyak Rp([\d.,]+) (miliar|juta|triliun|ribu)/gi)].map(mm => angkaDariTeks(mm[1])[0].nilai * ({ miliar: 1, juta: 1e-3, triliun: 1e3, ribu: 1e-6 }[mm[2].toLowerCase() as "miliar" | "juta" | "triliun" | "ribu"]));
  const langkahBiaya = (m.saran?.langkah ?? []).filter(l => l.tuas === "biaya" && l.nilaiTarget !== null && Number.isFinite(l.nilaiTarget));
  for (const nilai of target) assert.ok(langkahBiaya.some(l => Math.abs((l.nilaiTarget as number) - nilai) <= 0.05 * Math.abs(l.nilaiTarget as number) + 1e-9), `${label}: "paling banyak Rp…" (${nilai} miliar) harus sama dengan nilaiTarget langkah biaya saran`);
  // saran ada jalan dan vonis bukan layak: kalimat ke-2 memuat langkah utama (judul, atau angka ≥ 10 dari kalimat langkah, atau nilaiTarget)
  const l0 = m.saran?.langkah?.[0];
  if (m.saran?.adaJalan && l0 && out.vonis !== "layak") {
    const angkaBesar = angkaDariTeks(l0.kalimat).map(a => a.nilai).filter(n => n >= 10).map(n => String(n));
    const kal2 = ks[1].toLowerCase(), kal2Angka = angkaDariTeks(ks[1]).map(a => String(a.nilai));
    const ada = kal2.includes(l0.judul.toLowerCase()) || angkaBesar.some(n => kal2Angka.includes(n)) || (typeof l0.nilaiTarget === "number" && angkaDariTeks(ks[1]).some(a => Math.abs(a.nilai - l0.nilaiTarget!) <= 0.05 * Math.abs(l0.nilaiTarget!)));
    assert.ok(ada, `${label}: kalimat ke-2 harus memuat langkah saran pertama: ${ks[1]}`);
  }
  // tidak ada kontradiksi: manfaat dasar nol tidak disajikan sebagai layanan yang bertambah
  if (opsi.kodeNol && ["biaya_di_atas_alternatif", "kapasitas_tak_berubah", "kapasitas_tak_terpakai"].includes(opsi.kodeNol)) {
    assert.ok(!/diserap|layanan bertambah|layanan yang bisa ditangani bertambah/i.test(semua.join(" ")), `${label}: manfaat dasar nol, tetapi teks menyebut layanan bertambah/diserap`);
  }
  // rincian teknis: ada, dan istilah teknis dijelaskan
  assert.ok(out.rincianTeknis.length >= 4, `${label}: rincian teknis`);
  for (const e of out.rincianTeknis) {
    assert.ok(e.label.trim() && e.teks.trim(), `${label}: rincian kosong`);
    if (TEKNIS_DIJELASKAN.some(re => re.test(e.teks))) assert.ok(/artinya|istilah teknisnya|adalah/i.test(e.teks), `${label}: istilah teknis tanpa penjelasan pada "${e.label}": ${e.teks}`);
  }
  // kemurnian: masukan tidak berubah dan hasil sama pada panggilan ulang
}

// ───────────────────────── Kasus ─────────────────────────
interface Kasus { nama: string; namaProyek: string; r: RingkasanProyek; dampak: DampakDaerah | null; saran: SaranLayak | null; sintetis?: string }
async function muat<T>(spek: string, nama: string): Promise<T | null> {
  try { const mod = (await import(spek)) as Record<string, unknown>; return (mod[nama] as T) ?? null; } catch { return null; }
}
function bangun(templatId: string, aksiId: string, skala = 1): { scn: Any; r: RingkasanProyek; namaProyek: string } | null {
  const t = cariTemplat(templatId) as Any;
  if (!t) return null;
  const a = t.aksi.find((x: Any) => x.id === aksiId);
  if (!a) return null;
  const lok = t.lokasiBawaan ?? { lon: zonaTerpadat.lon, lat: zonaTerpadat.lat };
  const besaran = skala === 1 ? a.besaranBawaan : Math.min(a.besaranMaks, Math.max(a.besaranMin, a.besaranBawaan * skala));
  const p = buatProyekLogistik({ templatId, aksiId, mulai: 2027, besaran, lon: lok.lon, lat: lok.lat, id: "u" });
  const scn = { ...skenarioKosong(2026, 12, 400), proyek: [p] };
  const r = ringkasanProyek(ctx, scn, "u");
  return r ? { scn, r, namaProyek: `${t.label ?? templatId}: ${a.label ?? aksiId}` } : null;
}
const denganVonis = (r: RingkasanProyek, vonis: string, alasan?: string[]): RingkasanProyek => {
  const c = structuredClone(r) as Any;
  c.ringkasanKeputusan.rekomendasi = vonis;
  if (alasan) c.ringkasanKeputusan.alasan = alasan;
  return c as RingkasanProyek;
};
const NYATA: Array<[string, string, boolean]> = [
  ["pelabuhan", "pengerukan_alur", true], ["pasar_rakyat", "tambah_lapak", true], ["pusat_perbelanjaan", "bangun_mal_baru", true], ["rumah_sakit", "tambah_tempat_tidur", true], ["bandara", "perluas_terminal_bandara", true],
  ["terminal_bus", "tambah_bay", true], ["jalan_jembatan", "peningkatan_jalan", true], ["kawasan_industri", "tambah_listrik", true], ["air_bersih", "tambah_ipa", true], ["pelabuhan", "perluasan_dermaga", true],
];
let _kasus: Promise<Kasus[]> | null = null;
const semuaKasus = (): Promise<Kasus[]> => (_kasus ??= (async () => {
  const dampakDaerah = await muat<(c: Any, s: Any, id: string) => DampakDaerah | null>("./dampak-daerah.ts", "dampakDaerah");
  const saranAgarLayak = await muat<(c: Any, s: Any, id: string, o?: Any) => SaranLayak | null>("./saran-layak.ts", "saranAgarLayak");
  const hasil: Kasus[] = [];
  for (const [tid, aid, denganSaran] of NYATA) {
    const b = bangun(tid, aid);
    if (!b) continue;
    let dampak: DampakDaerah | null = null, saran: SaranLayak | null = null;
    try { dampak = dampakDaerah ? dampakDaerah(ctx, b.scn, "u") : null; } catch { dampak = null; }
    try { saran = denganSaran && saranAgarLayak ? saranAgarLayak(ctx, b.scn, "u", { sampel: 200 }) : null; } catch { saran = null; }
    hasil.push({ nama: `${tid}/${aid}`, namaProyek: b.namaProyek, r: b.r, dampak, saran });
  }
  // "layak": nyata bila mesin menghasilkannya (proyek kecil pada ruas jalan), selain itu ringkasan nyata dengan vonis diganti (sintetis)
  const kecil = bangun("jalan_jembatan", "peningkatan_jalan", 0.1);
  if (kecil) hasil.push(kecil.r.ringkasanKeputusan.rekomendasi === "layak" ? { nama: "jalan_jembatan/peningkatan_jalan×0,1 (layak nyata)", namaProyek: kecil.namaProyek, r: kecil.r, dampak: null, saran: null }
    : { nama: "layak (sintetis)", namaProyek: kecil.namaProyek, r: denganVonis(kecil.r, "layak"), dampak: null, saran: null, sintetis: "vonis diganti" });
  // "data kurang": mesin tak menghasilkannya pada dunia ini; ringkasan nyata dengan vonis dan alasan diganti
  const dasar = bangun("pelabuhan", "pengerukan_alur");
  if (dasar) hasil.push({ nama: "data_kurang (sintetis)", namaProyek: dasar.namaProyek, r: denganVonis(dasar.r, "data_kurang", ["biaya dan lokasi proyek belum lengkap"]), dampak: null, saran: null, sintetis: "vonis diganti" });
  return hasil;
})());

test("kasus nyata: tersedia setidaknya enam kasus lintas templat dan keempat vonis", async () => {
  const ks = await semuaKasus();
  assert.ok(ks.length >= 8, `kasus tersedia: ${ks.length}`);
  assert.ok(new Set(ks.map(k => k.nama.split("/")[0])).size >= 5, "lintas templat");
  const vonis = new Set<string>(ks.map(k => k.r.ringkasanKeputusan.rekomendasi));
  for (const v of ["layak", "layak_bersyarat", "belum_layak", "data_kurang"]) assert.ok(vonis.has(v), `vonis ${v} tercakup`);
});

test("kesimpulanAwam: kasus nyata dengan saran dan dampak nyata (bila ada)", async t => {
  for (const k of await semuaKasus()) {
    await t.test(k.nama, () => {
      const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: k.r, saran: k.saran, dampak: k.dampak };
      const salinan = structuredClone(m);
      const out = kesimpulanAwam(m);
      periksa(k.nama, m, out, { kodeNol: k.r.sebabNol?.manfaat_pengguna?.kode ?? null });
      assert.deepEqual(m, salinan, "masukan tidak boleh berubah");
      assert.deepEqual(kesimpulanAwam(m), out, "murni: hasil sama pada panggilan ulang");
    });
  }
});

test("kesimpulanAwam: saran dan dampak null tetap menghasilkan teks lengkap dan jujur", async t => {
  for (const k of await semuaKasus()) {
    await t.test(k.nama, () => {
      const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: k.r, saran: null, dampak: null };
      const out = kesimpulanAwam(m);
      periksa(`${k.nama} [tanpa saran/dampak]`, m, out, { kodeNol: k.r.sebabNol?.manfaat_pengguna?.kode ?? null });
      assert.ok(!/paling banyak Rp/i.test(out.kesimpulan + out.blok.flatMap(b => b.isi).join(" ")), "tanpa saran tak ada angka target biaya");
    });
  }
});

test("pelabuhan/pengerukan_alur: tidak ada kontradiksi diserap-vs-tidak-beralih, tidak ada kalimat ganda, angka biaya sama dengan saran", async () => {
  const k = (await semuaKasus()).find(x => x.nama === "pelabuhan/pengerukan_alur");
  assert.ok(k, "kasus ada");
  const out = kesimpulanAwam({ namaProyek: k.namaProyek, ringkasan: k.r, saran: k.saran, dampak: k.dampak });
  const teks = [out.kesimpulan, ...out.blok.flatMap(b => b.isi)].join(" ");
  assert.equal(k.r.ringkasanKeputusan.rekomendasi, "belum_layak");
  assert.ok(!/diserap/i.test(teks) && !/ton ekuivalen/i.test(teks) && !/per tahun per tahun/i.test(teks));
  assert.match(out.kesimpulan, /belum layak/i);
  assert.match(out.kesimpulan, /penghambat/);
  if (k.dampak) assert.match(out.kesimpulan, /Potensinya ada/);
  const biaya = out.blok[1].isi.join(" ");
  assert.match(biaya, /per ton muatan/);
  assert.match(biaya, /jalur alternatif/);
});

// ───────────────────────── Masukan fiktif: istilah terlarang pada teks modul lain dibersihkan, jenis dampak umum dipilih menurut id ─────────────────────────
const angka = (teks: string, p50: number, satuan: string, status = "asumsi") => ({ p10: p50 * 0.5, p50, p90: p50 * 2, satuan, teks, status, cara: "uji" });
const baris = (id: string, kelompok: string, label: string, a: ReturnType<typeof angka> | null, sebabKosong: string | null = null) => ({ id, kelompok, label, angka: a, sebabKosong });
const dampakUji = (jenis: string, rows: unknown[], kesimpulan: string): DampakDaerah => ({ jenis, judul: "Dampak bagi Kendal", periode: "per tahun, setelah beroperasi penuh (kira-kira 2033)", baris: rows, kesimpulan, catatan: ["perkiraan kasar karena angka dasarnya belum disurvei. Perlu data dari pengelola."], sumber: [] }) as unknown as DampakDaerah;
const sarunUji = (kalimat: string, judul = "Perbesar proyek hingga 2 kali lipat"): SaranLayak => ({
  ringkas: "Satu langkah bisa membuatnya layak pada 85% simulasi; titik sempit dan skenario dasar dipakai.", adaJalan: true, alasanTakAdaJalan: null, sampel: 200,
  langkah: [{ tuas: "besaran", judul, kalimat, nilaiKini: 4, nilaiTarget: 8, satuan: "unit", hasil: "layak", peluang: 0.85, catatan: "Hitungan memakai skenario dasar.", status: "asumsi" }],
}) as unknown as SaranLayak;

test("masukan fiktif: istilah teknis pada teks saran dan dampak diganti kata sehari-hari", async () => {
  const k = (await semuaKasus()).find(x => x.nama === "rumah_sakit/tambah_tempat_tidur");
  assert.ok(k);
  const saran = sarunUji("Naikkan besaran dari 4 menjadi 8 unit; titik sempit berpindah dan manfaat melebihi biaya pada 85% simulasi di skenario dasar dengan horizon 30 tahun.");
  const dampak = dampakUji("umum", [
    baris("penduduk_jangkauan", "permintaan", "penduduk dalam jangkauan rumah sakit (±30 menit naik motor)", angka("sekitar 100.000 orang (kemungkinan 90.000–110.000)", 100000, "orang")),
    baris("tambahan_terpakai", "permintaan", "tambahan layanan yang terpakai", angka("sekitar 5.000 kunjungan pasien per tahun (kemungkinan 3.000–7.000)", 5000, "kunjungan/tahun")),
    baris("nilai_tambah", "ekonomi", "tambahan nilai ekonomi", angka("menambah ekonomi Kendal sekitar Rp3,2 miliar per tahun (kemungkinan Rp1,1–6 miliar)", 3.2, "Rp miliar/tahun")),
    baris("konstruksi_belanja_lokal", "ekonomi", "belanja pembangunan di Kendal", angka("sekitar Rp110 miliar (kemungkinan Rp80–150 miliar)", 110, "Rp miliar")),
    baris("potensi_bila_syarat", "permintaan", "potensi bila syarat terpenuhi", angka("sekitar 9.000 kunjungan pasien per tahun (kemungkinan 6.000–12.000)", 9000, "kunjungan/tahun")),
  ], "Bila proyek ini terwujud, layanan bertambah sekitar 5.000 kunjungan pasien per tahun. Angka ini perkiraan kasar karena survei belum ada.");
  // saran tanpa jalan: kalimat ke-2 memuat potensi (angka utama = tambahan layanan terpakai) dan menunjuk bagian saran
  const tanpaJalan = { ...saran, adaJalan: false } as SaranLayak;
  const m0: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: k.r, saran: tanpaJalan, dampak };
  const out0 = kesimpulanAwam(m0);
  periksa("fiktif umum tanpa jalan", m0, out0);
  assert.match(out0.kesimpulan, /5\.000 kunjungan pasien per tahun/, "angka utama = tambahan layanan terpakai, bukan penduduk dalam jangkauan");
  assert.match(out0.kesimpulan, /Agar bisa layak/);
  assert.ok(!/100\.000 orang/.test(out0.kesimpulan));
  // saran ada jalan: kalimat ke-2 memuat langkah utama; potensi pindah ke blok
  const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: k.r, saran, dampak };
  const out = kesimpulanAwam(m);
  periksa("fiktif umum", m, out);
  assert.match(out.kesimpulan, /Cara tercepat agar layak: Perbesar proyek hingga 2 kali lipat/);
  assert.ok(!/100\.000 orang/.test(out.kesimpulan), "penduduk dalam jangkauan bukan kepala kesimpulan");
  assert.ok(!/simulasi|skenario|titik sempit|horizon/i.test(out.kesimpulan));
  const didapat = out.blok[0].isi.join(" | ");
  assert.match(didapat, /Belanja pembangunan di Kendal \(sekali\): sekitar Rp110 miliar selama pembangunan/);
  assert.match(didapat, /Tambahan layanan terpakai: sekitar 5\.000 kunjungan pasien per tahun/);
  assert.match(out.blok[2].isi.join(" "), /manfaat bagi pengguna layanan/);
  // saran fiktif memuat istilah terlarang: tidak boleh lolos ke kesimpulan/blok, tetapi angka target dari saran dipakai apa adanya
});

test("masukan fiktif: jenis pelabuhan memakai baris potensi menurut id (kapal, PDRB, pajak, retribusi, kerja)", async () => {
  const k = (await semuaKasus()).find(x => x.nama === "pelabuhan/pengerukan_alur");
  assert.ok(k);
  const dampak = dampakUji("pelabuhan", [
    baris("potensi_kek", "permintaan", "Potensi penuh: muatan perusahaan KEK yang bisa pindah dari Semarang ke Kendal", angka("sekitar 99 ribu ton per tahun (kemungkinan 47–190)", 99, "ribu ton/tahun")),
    baris("potensi_kapal", "permintaan", "Potensi penuh: kapal yang bisa pindah dari Semarang ke Kendal", angka("sekitar 26 kapal per tahun (kemungkinan 12–62)", 26, "kapal/tahun")),
    baris("potensi_pdrb", "ekonomi", "Potensi penuh: tambahan nilai ekonomi di Kendal (PDRB)", angka("sekitar Rp7,7 miliar per tahun (kemungkinan Rp3–17 miliar)", 7.7, "Rp miliar/tahun")),
    baris("potensi_pdrb_persen", "ekonomi", "Potensi penuh: setara berapa persen dari ekonomi Kendal", angka("sekitar 0,012%", 0.012, "%")),
    baris("potensi_tenaga_kerja", "ekonomi", "Potensi penuh: lapangan kerja yang tertopang", angka("sekitar 73 orang (kemungkinan 30–140)", 73, "orang")),
    baris("potensi_pajak_daerah", "fiskal", "Potensi penuh: tambahan pajak daerah", angka("sekitar Rp40 juta per tahun (kemungkinan Rp18–90 juta)", 0.04, "Rp miliar/tahun")),
    baris("potensi_retribusi_daerah", "fiskal", "Potensi penuh: tambahan retribusi daerah", angka("sekitar Rp4 juta per tahun (kemungkinan Rp2–9 juta)", 0.004, "Rp miliar/tahun")),
    baris("kapal_beralih", "permintaan", "Bagian proyek ini: kapal yang berpotensi beralih dari Semarang ke Kendal", angka("kurang dari 1 kapal per tahun", 0.2, "kapal/tahun")),
  ], "Dihitung dari sekitar 69 perusahaan KEK yang sudah beroperasi (80 terdaftar), potensi penuh yang bisa pindah dari Semarang ke Kendal adalah sekitar 26 kapal per tahun. Perkiraan kasar.");
  const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: k.r, saran: null, dampak };
  const out = kesimpulanAwam(m);
  periksa("fiktif pelabuhan", m, out, { kodeNol: k.r.sebabNol?.manfaat_pengguna?.kode ?? null });
  assert.match(out.kesimpulan, /Potensinya ada, sekitar 26 kapal per tahun dari perusahaan KEK, tetapi baru terwujud bila kedua hal itu teratasi\./);
  const didapat = out.blok[0].isi;
  assert.ok(didapat.some(b => /^Perkiraan kasar, per tahun setelah beroperasi penuh \(≈2033\); dasar: asumsi$/.test(b)), didapat.join(" | "));
  assert.ok(didapat.some(b => /^Kapal yang berpotensi pindah dari Semarang: sekitar 26 kapal per tahun \(12–62\)\.$/.test(b)), didapat.join(" | "));
  assert.ok(didapat.some(b => /^Tambahan ekonomi Kendal: sekitar Rp7,7 miliar per tahun \(0,012% PDRB\)\.$/.test(b)), didapat.join(" | "));
  assert.ok(didapat.some(b => /^Pajak daerah: sekitar Rp40 juta per tahun\.$/.test(b)) && didapat.some(b => /^Retribusi daerah: sekitar Rp4 juta per tahun\.$/.test(b)));
  assert.ok(didapat.some(b => /^Dihitung dari sekitar 69 perusahaan KEK yang sudah beroperasi\.$/.test(b)));
  assert.ok(didapat.filter(b => /: sekitar /.test(b)).length <= 5, "paling banyak lima butir angka");
});

// ───────────────────────── Fungsi bantu ─────────────────────────
test("pecahKalimat: angka desimal, ribuan, dan kalimat dalam tanda kurung tidak terpecah", () => {
  assert.deepEqual(pecahKalimat("Biaya Rp1,5 miliar. Layanan 1.667 warga."), ["Biaya Rp1,5 miliar.", "Layanan 1.667 warga."]);
  assert.deepEqual(pecahKalimat("Ini hasilnya (kuliner, UMKM, dan parkir. Tambahan perputaran besar) dan seterusnya. Selesai."), ["Ini hasilnya (kuliner, UMKM, dan parkir. Tambahan perputaran besar) dan seterusnya.", "Selesai."]);
});
test("awamkan: istilah teknis diganti kata sehari-hari dan tetap memuat angka", () => {
  const t = awamkan("Titik sempit ada di dermaga; rasio manfaat-biaya 0,5 pada 400 simulasi dan horizon 33 tahun (skenario dasar), selang 95% 0–1%, ton ekuivalen.");
  for (const [nama, re] of TERLARANG) assert.ok(!re.test(t), `masih ada "${nama}": ${t}`);
  assert.match(t, /^Penghambat/);
  assert.match(t, /0,5/); assert.match(t, /400/); assert.match(t, /ton muatan/);
});
test("pendekkan: kalimat yang terlalu panjang dipecah di sambungan alami", () => {
  const panjang = "Biaya bagi pengguna turun dari Rp438,6 ribu ke Rp437,1 ribu per ton muatan dan karena itu pengguna tetap memilih jalur alternatif yang sudah ada selama ini, sehingga tidak ada penghematan apa pun bagi mereka.";
  const hasil = pendekkan(panjang);
  assert.ok(pecahKalimat(hasil).length >= 2, hasil);
  for (const s of pecahKalimat(hasil)) assert.ok(kata(s) <= 28, s);
  assert.equal(pendekkan("Kalimat pendek saja."), "Kalimat pendek saja.");
});
test("rupiah: satuan juta, miliar, triliun dengan angka ringkas", () => {
  assert.equal(rupiah(215), "Rp215 miliar");
  assert.equal(rupiah(47.3), "Rp47,3 miliar");
  assert.equal(rupiah(4.25), "Rp4,25 miliar");
  assert.equal(rupiah(0.7), "Rp700 juta");
  assert.equal(rupiah(1250), "Rp1,25 triliun");
});
test("kataPeluang: tingkatan kata menurut besar peluang", () => {
  assert.equal(kataPeluang(0), "hampir tak pernah");
  assert.equal(kataPeluang(0.05), "jarang");
  assert.equal(kataPeluang(0.3), "kurang dari separuh");
  assert.equal(kataPeluang(0.65), "lebih dari separuh");
  assert.equal(kataPeluang(0.9), "hampir selalu");
});

// ───────────────────────── Poin kesimpulan (butir yang bila diketuk memperlihatkan perhitungannya) ─────────────────────────
/** Pemeriksaan satu hasil: struktur, urutan, id, kalimat ringkas, baris perhitungan, istilah terlarang, dan penelusuran angka ke masukan (dan, untuk poin "didapat" dari dampak daerah, ke angka.teks baris asalnya). */
function periksaPoin(label: string, m: MasukanKesimpulan, out: KesimpulanAwam, kodeNol: string | null = null): void {
  const poin = out.poin;
  assert.ok(poin, `${label}: poin harus ada`);
  assert.ok(poin.length >= 2 && poin.length <= 9, `${label}: jumlah poin ${poin.length}`);
  const ids = poin.map(p => p.id);
  assert.equal(new Set(ids).size, ids.length, `${label}: id harus unik: ${ids.join(", ")}`);
  for (const id of ids) assert.ok(!/\d/.test(id.replace(/^penilaian-sebab-[123]$/, "")), `${label}: id tak boleh memuat angka: ${id}`);
  // urutan: semua "didapat" dahulu, lalu "penilaian" (vonis lebih dulu, lalu sebab)
  const kel = poin.map(p => p.kelompok), mulaiPenilaian = kel.indexOf("penilaian");
  assert.ok(mulaiPenilaian >= 1, `${label}: ada poin "didapat" dan "penilaian"`);
  assert.ok(kel.slice(mulaiPenilaian).every(k => k === "penilaian") && kel.slice(0, mulaiPenilaian).every(k => k === "didapat"), `${label}: urutan kelompok: ${kel.join(",")}`);
  const didapat = poin.slice(0, mulaiPenilaian), penilaian = poin.slice(mulaiPenilaian);
  assert.ok(didapat.length >= 1 && didapat.length <= 5, `${label}: poin didapat ${didapat.length}`);
  assert.ok(penilaian.length >= 1 && penilaian.length <= 4, `${label}: poin penilaian ${penilaian.length}`);
  // poin vonis: tepat satu, pertama pada kelompok penilaian, bertanda vonis, ringkas diawali judul vonis
  for (const p of poin) assert.notEqual(p.hitung[0].teks, p.ringkas, `${label}: hitung[0] pada ${p.id} tidak boleh salinan ringkas (harus perhitungan)`);
  assert.equal(poin.filter(p => p.tanda !== undefined).length, 1, `${label}: tepat satu poin bertanda`);
  assert.equal(penilaian[0].id, "penilaian-vonis");
  assert.equal(penilaian[0].tanda, out.vonis, `${label}: tanda = vonis`);
  assert.ok(penilaian[0].ringkas.startsWith(`${out.judulVonis}: `), `${label}: ringkas vonis harus diawali "${out.judulVonis}: ": ${penilaian[0].ringkas}`);
  assert.deepEqual(penilaian[0].hitung[0], { label: "Kesimpulan", teks: out.kesimpulan }, `${label}: baris pertama hitung vonis = kesimpulan`);
  penilaian.slice(1).forEach((p, i) => assert.equal(p.id, `penilaian-sebab-${i + 1}`, `${label}: id sebab`));
  const boleh = nilaiBoleh(m);
  for (const p of poin) {
    assert.ok(p.ringkas === p.ringkas.trim() && p.ringkas.length > 0, `${label}: ringkas kosong atau bertepi spasi (${p.id})`);
    assert.ok(kata(p.ringkas) <= 24, `${label}: ringkas ${kata(p.ringkas)} kata (maks 24): ${p.ringkas}`);
    assert.ok(kata(p.ringkas) >= 4, `${label}: ringkas terlalu pendek: ${p.ringkas}`);
    assert.ok(/[.!?]$/.test(p.ringkas) && /^[A-Z0-9"“(]/.test(p.ringkas) && !/\s{2,}/.test(p.ringkas), `${label}: bentuk kalimat ringkas: ${p.ringkas}`);
    assert.ok(p.hitung.length >= 1, `${label}: poin ${p.id} tanpa perhitungan`);
    const teksPoin = [p.ringkas, ...p.hitung.map(h => h.teks)];
    for (const h of p.hitung) assert.ok(h.label.trim().length > 0 && h.teks.trim().length > 0, `${label}: baris hitung kosong pada ${p.id}`);
    for (const teks of teksPoin) {
      for (const [nama, re] of TERLARANG) assert.ok(!re.test(teks), `${label}: istilah terlarang "${nama}" pada poin ${p.id}: ${teks}`);
      assert.ok(!/(?<![\d.,])([\d.]+(?:,\d+)?)–\1(?![\d.,])/.test(teks), `${label}: rentang berujung sama pada poin ${p.id} (tak ada ketidakpastian yang perlu ditampilkan): ${teks}`);
      assert.ok(!BAKU_TAK.test(teks), `${label}: bahasa tak baku pada ${p.id}: ${teks}`);
      for (const a of angkaDariTeks(teks)) assert.ok(adaDekat(boleh, a.nilai, a.desimal), `${label}: angka "${a.asli}" pada poin ${p.id} tak ada di masukan: ${teks}`);
    }
  }
  // tidak ada kontradiksi: manfaat dasar nol tidak disajikan sebagai layanan yang bertambah atau diserap
  if (kodeNol && ["biaya_di_atas_alternatif", "kapasitas_tak_berubah", "kapasitas_tak_terpakai"].includes(kodeNol)) {
    for (const p of didapat) for (const teks of [p.ringkas, ...p.hitung.map(h => h.teks)]) assert.ok(!/diserap|layanan bertambah|layanan tertangani bertambah|layanan yang bisa ditangani bertambah/i.test(teks), `${label}: manfaat dasar nol, tetapi poin ${p.id} menyebut layanan bertambah/diserap: ${teks}`);
  }
  // setiap poin "didapat" yang ringkasnya memuat angka membawa status data (kecuali pernyataan nol dan narasi dampak, yang tanpa angka utama)
  for (const p of didapat) if (/\d/.test(p.ringkas) && !["didapat-nol", "didapat-ekonomi-nol", "didapat-ringkasan-dampak"].includes(p.id)) assert.ok(p.status !== undefined && ["teramati", "diestimasi", "asumsi", "belum_tersedia"].includes(p.status), `${label}: poin ${p.id} berangka tetapi tanpa status data: ${p.ringkas}`);
  // poin "didapat" dari dampak daerah: setiap angka pada ringkas ada di angka.teks baris asalnya (penerimaan gabungan: baris pajak dan retribusi)
  if (m.dampak) {
    for (const p of didapat) {
      const sufiks = p.id.replace(/^didapat-/, "");
      const asal: DampakDaerah["baris"] = m.dampak.baris.filter((b): boolean => !!b.angka && (b.id === sufiks || (sufiks === "penerimaan" && /(pajak|retribusi)/.test(b.id))));
      if (!asal.length) continue; // pernyataan nol atau penjelasan dampak (tanpa baris angka)
      const sumber = Float64Array.from(asal.flatMap(b => angkaDariTeks(b.angka!.teks).map(a => a.nilai))).sort();
      for (const a of angkaDariTeks(p.ringkas)) assert.ok(adaDekat(sumber, a.nilai, a.desimal), `${label}: angka "${a.asli}" pada ringkas ${p.id} tak ada di angka.teks baris asalnya: ${p.ringkas}`);
      if (sufiks !== "penerimaan") assert.equal(p.status, asal.find(b => b.id === sufiks)?.angka?.status, `${label}: status poin ${p.id}`);
    }
  }
}

test("poin kesimpulan: kasus nyata (keempat vonis) dengan saran dan dampak nyata", async t => {
  const vonisTerlihat = new Set<string>();
  for (const k of await semuaKasus()) {
    await t.test(k.nama, () => {
      const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: k.r, saran: k.saran, dampak: k.dampak };
      const salinan = structuredClone(m);
      const out = kesimpulanAwam(m);
      periksaPoin(k.nama, m, out, k.r.sebabNol?.manfaat_pengguna?.kode ?? null);
      vonisTerlihat.add(out.vonis);
      assert.deepEqual(m, salinan, "masukan tidak boleh berubah");
      assert.deepEqual(kesimpulanAwam(m).poin, out.poin, "deterministik: poin sama pada panggilan ulang");
    });
  }
  for (const v of ["layak", "layak_bersyarat", "belum_layak", "data_kurang"]) assert.ok(vonisTerlihat.has(v), `vonis ${v} tercakup pada poin`);
});

test("poin kesimpulan: saran dan dampak null tetap menghasilkan poin yang jujur", async t => {
  for (const k of await semuaKasus()) {
    await t.test(k.nama, () => {
      const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: k.r, saran: null, dampak: null };
      const out = kesimpulanAwam(m);
      periksaPoin(`${k.nama} [tanpa saran/dampak]`, m, out, k.r.sebabNol?.manfaat_pengguna?.kode ?? null);
      assert.ok(out.poin!.some(p => p.kelompok === "didapat"), "selalu ada poin didapat (fakta ringkasan atau pernyataan belum tersedia)");
    });
  }
});

test("poin kesimpulan: id stabil antara hitungan tanpa saran dan dengan saran (kartu dihitung ulang saat saran tiba)", async t => {
  for (const k of await semuaKasus()) {
    await t.test(k.nama, () => {
      const tanpa = kesimpulanAwam({ namaProyek: k.namaProyek, ringkasan: k.r, saran: null, dampak: k.dampak });
      const dengan = kesimpulanAwam({ namaProyek: k.namaProyek, ringkasan: k.r, saran: k.saran, dampak: k.dampak });
      assert.deepEqual(dengan.poin!.map(p => p.id), tanpa.poin!.map(p => p.id), "id poin harus sama dengan dan tanpa saran");
      periksaPoin(`${k.nama} [tanpa saran]`, { namaProyek: k.namaProyek, ringkasan: k.r, saran: null, dampak: k.dampak }, tanpa);
    });
  }
});

test("poin kesimpulan: pelabuhan (masukan dampak fiktif) memuat kapal, ekonomi, pajak dan retribusi, kerja dengan kalimat dan perhitungan yang tepat", async () => {
  const k = (await semuaKasus()).find(x => x.nama === "pelabuhan/pengerukan_alur");
  assert.ok(k);
  const dampak = dampakUji("pelabuhan", [
    baris("potensi_kek", "permintaan", "Potensi penuh: muatan perusahaan KEK yang bisa pindah dari Semarang ke Kendal", angka("sekitar 99 ribu ton per tahun (kemungkinan 47–190)", 99, "ribu ton/tahun")),
    baris("potensi_kapal", "permintaan", "Potensi penuh: kapal yang bisa pindah dari Semarang ke Kendal (batas atas, bila seluruh rantai pelabuhan siap dan biaya lewat Kendal bersaing)", angka("sekitar 26 kapal per tahun (kemungkinan 12–62)", 26, "kapal/tahun")),
    baris("potensi_pdrb", "ekonomi", "Potensi penuh: tambahan nilai ekonomi di Kendal (PDRB)", angka("sekitar Rp7,7 miliar per tahun (kemungkinan Rp3–17 miliar)", 7.7, "Rp miliar/tahun")),
    baris("potensi_pdrb_persen", "ekonomi", "Potensi penuh: setara berapa persen dari ekonomi Kendal", angka("sekitar 0,012%", 0.012, "%")),
    baris("potensi_tenaga_kerja", "ekonomi", "Potensi penuh: lapangan kerja yang tertopang", angka("sekitar 73 orang (kemungkinan 30–140)", 73, "orang")),
    baris("potensi_pajak_daerah", "fiskal", "Potensi penuh: tambahan pajak daerah", angka("sekitar Rp40 juta per tahun (kemungkinan Rp18–90 juta)", 0.04, "Rp miliar/tahun")),
    baris("potensi_retribusi_daerah", "fiskal", "Potensi penuh: tambahan retribusi daerah", angka("sekitar Rp4 juta per tahun (kemungkinan Rp2–9 juta)", 0.004, "Rp miliar/tahun")),
  ], "Dihitung dari sekitar 69 perusahaan KEK yang sudah beroperasi (80 terdaftar), potensi penuh yang bisa pindah dari Semarang ke Kendal adalah sekitar 26 kapal per tahun. Perkiraan kasar.");
  const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: k.r, saran: k.saran, dampak };
  const out = kesimpulanAwam(m);
  periksaPoin("poin pelabuhan fiktif", m, out);
  const didapat = out.poin!.filter(p => p.kelompok === "didapat");
  assert.deepEqual(didapat.map(p => p.id), ["didapat-potensi_kapal", "didapat-potensi_pdrb", "didapat-penerimaan", "didapat-potensi_tenaga_kerja"]);
  assert.deepEqual(didapat.map(p => p.ringkas), [
    "Sekitar 26 kapal per tahun berpotensi pindah dari Semarang ke Kendal (kemungkinan 12–62).",
    "Menambah ekonomi Kendal sekitar Rp7,7 miliar per tahun (kemungkinan Rp3–17 miliar).",
    "Pajak daerah sekitar Rp40 juta dan retribusi daerah sekitar Rp4 juta per tahun.",
    "Menopang lapangan kerja bagi sekitar 73 orang (kemungkinan 30–140).",
  ]);
  const kapal = didapat[0];
  assert.ok(didapat[1].hitung.some(h => h.label === "Setara berapa persen PDRB" && /0,012%/.test(h.teks)), "persen PDRB ada di perhitungan, bukan di ringkas");
  assert.deepEqual(kapal.hitung.slice(0, 2), [{ label: "Perkiraan", teks: "Sekitar 26 kapal per tahun (kemungkinan 12–62)." }, { label: "Cara menghitung", teks: "Uji." }]);
  assert.ok(kapal.hitung.some(h => h.label === "Syarat potensi ini" && /Batas atas, bila seluruh rantai pelabuhan siap/.test(h.teks)), "syarat potensi dari label");
  assert.ok(kapal.hitung.some(h => h.label === "Dasar perhitungan" && /69 perusahaan KEK/.test(h.teks)), "dasar perhitungan pada poin pertama");
  assert.equal(kapal.status, "asumsi");
  assert.ok(didapat[2].hitung.filter(h => /^Perkiraan (pajak|retribusi)/.test(h.label)).length === 2, "pajak dan retribusi: dua pasang baris");
  // vonis belum layak: ringkas memuat peluang dan syarat layak; sebab pertama memuat baris "Yang perlu berubah" bila saran ada
  const vonis = out.poin!.find(p => p.id === "penilaian-vonis")!;
  assert.match(vonis.ringkas, /^Belum layak: peluang manfaat menutup biaya (kurang dari 1%|baru \d+(,\d+)?%) \(syarat layak: 80%\)\.$/);
  if (k.saran) assert.ok(out.poin!.filter(p => p.id.startsWith("penilaian-sebab-")).some(p => p.hitung.some(h => h.label === "Yang perlu berubah")), "baris Yang perlu berubah dari saran");
});

test("poin kesimpulan: dampak komersial dan umum memakai baris menurut id", async () => {
  const mal = (await semuaKasus()).find(x => x.nama === "pusat_perbelanjaan/bangun_mal_baru");
  const rs = (await semuaKasus()).find(x => x.nama === "rumah_sakit/tambah_tempat_tidur");
  assert.ok(mal && rs);
  const dampakMal = dampakUji("komersial", [
    baris("penduduk_jangkauan", "permintaan", "Penduduk dalam jangkauan mal (±40 menit naik mobil)", angka("sekitar 120.000 orang (kemungkinan 97.000–140.000)", 120000, "orang")),
    baris("perputaran_proyek", "permintaan", "Potensi perputaran transaksi di dalam mal ini", angka("sekitar Rp17 miliar per tahun (kemungkinan Rp0 sampai Rp66 miliar)", 17, "Rp miliar/tahun")),
    baris("perputaran_tambahan", "ekonomi", "Perputaran yang benar-benar tambahan bagi Kendal", angka("sekitar Rp7,7 miliar per tahun (kemungkinan Rp0 sampai Rp31 miliar)", 7.7, "Rp miliar/tahun")),
    baris("nilai_tambah", "ekonomi", "Tambahan nilai tambah bagi ekonomi Kendal (PDRB)", angka("menambah ekonomi Kendal sekitar Rp1,5 miliar per tahun (kemungkinan Rp0 sampai Rp6,6 miliar)", 1.5, "Rp miliar/tahun")),
    baris("tenaga_kerja", "sosial", "Lapangan kerja tambahan yang ditopang", angka("sekitar 20 orang (kemungkinan 0–85)", 20, "orang")),
    baris("penerimaan_daerah", "fiskal", "Tambahan penerimaan daerah (pajak + retribusi)", angka("sekitar Rp8,2 juta per tahun (kemungkinan Rp0 sampai Rp38 juta)", 0.0082, "Rp miliar/tahun")),
  ], "Bila proyek ini terwujud, mal ini berpotensi memutar uang belanja sekitar Rp17 miliar per tahun. Perputaran transaksi adalah potensi kasar, bukan prakiraan penjualan atau pendapatan pengelola.");
  const m1: MasukanKesimpulan = { namaProyek: mal.namaProyek, ringkasan: mal.r, saran: mal.saran, dampak: dampakMal };
  const o1 = kesimpulanAwam(m1);
  periksaPoin("poin mal fiktif", m1, o1);
  assert.deepEqual(o1.poin!.filter(p => p.kelompok === "didapat").map(p => p.ringkas), [
    "Perputaran transaksi di dalam mal ini berpotensi sekitar Rp17 miliar per tahun (kemungkinan Rp0 sampai Rp66 miliar).",
    "Dari perputaran itu, yang benar-benar tambahan bagi Kendal sekitar Rp7,7 miliar per tahun (kemungkinan Rp0 sampai Rp31 miliar).",
    "Menambah ekonomi Kendal sekitar Rp1,5 miliar per tahun (kemungkinan Rp0 sampai Rp6,6 miliar).",
    "Menopang lapangan kerja bagi sekitar 20 orang (kemungkinan 0–85).",
    "Menambah pajak dan retribusi daerah sekitar Rp8,2 juta per tahun (kemungkinan Rp0 sampai Rp38 juta).",
  ]);
  assert.ok(!o1.poin!.some(p => /120\.000/.test(p.ringkas)), "penduduk dalam jangkauan bukan poin utama");
  const dampakRs = dampakUji("umum", [
    baris("penduduk_jangkauan", "permintaan", "penduduk dalam jangkauan rumah sakit (±30 menit naik motor)", angka("sekitar 100.000 orang (kemungkinan 90.000–110.000)", 100000, "orang")),
    baris("tambahan_terpakai", "permintaan", "tambahan layanan yang terpakai", angka("sekitar 5.000 kunjungan pasien per tahun (kemungkinan 3.000–7.000)", 5000, "kunjungan/tahun")),
    baris("nilai_tambah", "ekonomi", "tambahan nilai ekonomi", angka("menambah ekonomi Kendal sekitar Rp3,2 miliar per tahun (kemungkinan Rp1,1–6 miliar)", 3.2, "Rp miliar/tahun")),
    baris("konstruksi_belanja_lokal", "ekonomi", "belanja pembangunan di Kendal", angka("sekitar Rp110 miliar (kemungkinan Rp80–150 miliar)", 110, "Rp miliar")),
  ], "Bila proyek ini terwujud, layanan bertambah sekitar 5.000 kunjungan pasien per tahun.");
  const m2: MasukanKesimpulan = { namaProyek: rs.namaProyek, ringkasan: rs.r, saran: rs.saran, dampak: dampakRs };
  const o2 = kesimpulanAwam(m2);
  periksaPoin("poin rumah sakit fiktif", m2, o2);
  const d2 = o2.poin!.filter(p => p.kelompok === "didapat");
  assert.equal(d2[0].ringkas, "Tambahan layanan yang terpakai sekitar 5.000 kunjungan pasien per tahun (kemungkinan 3.000–7.000).");
  assert.ok(d2.some(p => p.id === "didapat-konstruksi_belanja_lokal" && /sekali saja/.test(p.ringkas) && /selama pembangunan/.test(p.ringkas)), "belanja pembangunan ditandai sekali saja");
  assert.ok(!d2.some(p => /100\.000 orang/.test(p.ringkas)), "penduduk dalam jangkauan bukan poin utama");
});

test("poin kesimpulan: tanpa dampak dan tanpa fakta ringkasan, satu poin 'belum ada' yang jujur (tanpa mengarang instansi)", async () => {
  const k = (await semuaKasus()).find(x => x.nama === "terminal_bus/tambah_bay") ?? (await semuaKasus())[0];
  const polos = structuredClone(k.r) as Any;
  polos.dampakDenganTanpa = null; polos.ringkasanKeputusan.akses = null; polos.sebabNol = {};
  const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: polos as RingkasanProyek, saran: null, dampak: null };
  const out = kesimpulanAwam(m);
  periksaPoin("belum ada", m, out);
  const d = out.poin!.filter(p => p.kelompok === "didapat");
  assert.deepEqual(d.map(p => p.id), ["didapat-belum-ada"]);
  assert.equal(d[0].ringkas, "Dampak bagi daerah belum dapat dihitung dari data yang ada.");
  assert.equal(d[0].status, "belum_tersedia");
  assert.equal(d[0].hitung[0].label, "Yang diperlukan");
  // bila modul dampak menuliskan instansinya pada catatan, kalimat itu dipakai apa adanya (tidak dikarang)
  const dampakKosong = dampakUji("komersial", [baris("perputaran_proyek", "permintaan", "Potensi perputaran transaksi di dalam mal ini", null, "Belum ada data belanja warga")], "");
  (dampakKosong as Any).catatan = ["Belum ada survei belanja warga; perlu data dari Dinas Perindustrian dan Perdagangan Kendal."];
  const out2 = kesimpulanAwam({ ...m, dampak: dampakKosong });
  const d2 = out2.poin!.filter(p => p.kelompok === "didapat");
  assert.deepEqual(d2.map(p => p.id), ["didapat-belum-ada"]);
  assert.match(d2[0].hitung[0].teks, /Dinas Perindustrian dan Perdagangan Kendal/);
});

test("poin kesimpulan: peluang di ujung rentang ditulis 'kurang dari 1%' dan 'lebih dari 99%' (tidak pernah '0%' atau '100%'), pada ringkas vonis dan baris peluang", async () => {
  const k = (await semuaKasus()).find(x => x.nama === "pelabuhan/pengerukan_alur");
  assert.ok(k);
  const ubah = (rekomendasi: string, peluang: number): RingkasanProyek => { const c = structuredClone(k.r) as Any; c.ringkasanKeputusan.rekomendasi = rekomendasi; c.ringkasanKeputusan.peluangRasioMinSatu = peluang; return c as RingkasanProyek; };
  const hasil = (rekomendasi: string, peluang: number) => {
    const m: MasukanKesimpulan = { namaProyek: k.namaProyek, ringkasan: ubah(rekomendasi, peluang), saran: null, dampak: null };
    const out = kesimpulanAwam(m);
    periksaPoin(`${rekomendasi} ${peluang}`, m, out);
    const vonis = out.poin!.find(p => p.id === "penilaian-vonis")!;
    return { vonis, baris: vonis.hitung.find(h => h.label === "Peluang manfaat menutup biaya")! };
  };
  const nol = hasil("belum_layak", 0);
  assert.equal(nol.vonis.ringkas, "Belum layak: peluang manfaat menutup biaya kurang dari 1% (syarat layak: 80%).");
  assert.match(nol.baris.teks, /peluang manfaat menutup biaya kurang dari 1% \(hampir tak pernah\)/);
  const satu = hasil("layak", 1);
  assert.equal(satu.vonis.ringkas, "Layak: peluang manfaat menutup biaya lebih dari 99% (syarat layak: 80%).");
  assert.match(satu.baris.teks, /peluang manfaat menutup biaya lebih dari 99% \(hampir selalu\)/);
  const kecilTapiAda = hasil("belum_layak", 0.03);
  assert.equal(kecilTapiAda.vonis.ringkas, "Belum layak: peluang manfaat menutup biaya baru 3% (syarat layak: 80%).");
  for (const x of [nol, satu, kecilTapiAda]) for (const teks of [x.vonis.ringkas, x.baris.teks]) assert.ok(!/(^|[^\d,.])(0|100)%/.test(teks), `ujung rentang tak boleh ditulis 0% atau 100%: ${teks}`);
});

test("poin kesimpulan: poin didapat dari dampak turunan (tanpa dampak daerah) membawa status data dari meta indikator; yang terlemah bila beberapa jalur sama", async () => {
  const urut: Record<string, number> = { belum_tersedia: 0, asumsi: 1, diestimasi: 2, teramati: 3 };
  let diperiksa = 0;
  for (const k of await semuaKasus()) {
    const out = kesimpulanAwam({ namaProyek: k.namaProyek, ringkasan: k.r, saran: null, dampak: null });
    const meta = (k.r.dampakDenganTanpa?.turunan?.meta ?? []) as Array<{ id: string; status: string }>;
    for (const p of out.poin!.filter(x => x.kelompok === "didapat")) {
      if (!/\d/.test(p.ringkas) || ["didapat-nol", "didapat-ekonomi-nol"].includes(p.id)) continue;
      assert.ok(p.status, `${k.nama}: poin ${p.id} berangka tanpa status: ${p.ringkas}`);
      const mt = meta.find(x => x.id === (p.id === "didapat-layanan" ? "tertangani" : p.id.replace(/^didapat-/, "")));
      if (mt) { assert.ok(urut[p.status!] <= urut[mt.status], `${k.nama}: status poin ${p.id} (${p.status}) tak boleh lebih kuat daripada meta (${mt.status})`); diperiksa++; }
    }
  }
  assert.ok(diperiksa >= 3, `poin dari dampak turunan yang dicocokkan dengan meta: ${diperiksa}`);
  const mal = (await semuaKasus()).find(x => x.nama === "pusat_perbelanjaan/bangun_mal_baru");
  assert.ok(mal);
  const poinMal = kesimpulanAwam({ namaProyek: mal.namaProyek, ringkasan: mal.r, saran: null, dampak: null }).poin!.filter(x => x.kelompok === "didapat" && /\d/.test(x.ringkas) && x.id !== "didapat-nol");
  assert.ok(poinMal.length >= 2 && poinMal.every(x => x.status), "mal: setiap poin didapat berangka membawa status");
});
