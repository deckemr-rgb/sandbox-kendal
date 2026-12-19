// Uji PENGIKAT mesin akses/anggaran: nilai emas hitung tangan dan sifat yang gagal bila rumus diubah satu karakter. Ditulis setelah uji mutasi mandiri peninjau independen (R11)
// menunjukkan enam mutan yang selamat: A1 (ΔΦ tertimbang memakai cakupan DENGAN proyek), A3 (pelanggaran anggaran lama ikut menolak), A12 (utilisasi bersih tanpa pembagi τ),
// A16 (tahun evaluasi tanpa rampa), A17 (saran tapak tanpa jarak minimum) dan F9 (proyek rute hanya berlaku bagi keluarganya sendiri). Tiap uji menyebut mutan yang dibunuhnya.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AMBANG_DESA_BERUBAH_MENIT, AMBANG_DESA_BERUBAH_WARGA, BAGIAN_TERTINGGAL, JARAK_MIN_SARAN_KM, bandingkanKeadaan, buatKonteks, cekProyek, keluargaTahun, manfaat, manfaatGabungan, proyekRelevan, saranTapak, tahunEvaluasi } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import { FAMILIES, type FamilyYear, type Project, type World, type ZoneFamilyResult } from "./jenis.ts";
import { haversineKm } from "./rumus.ts";
import { buatProyekLogistik } from "./logistik.ts";
import { normalisasiDunia } from "./dunia.ts";
import { readFileSync } from "node:fs";

const baru = (over: Partial<Project> = {}): Project => ({ id: "p1", nama: "Puskesmas baru", jenis: "bangun", family: "kesehatan",
  lon: 110.1, lat: -7.0, kapasitas: 9000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 12, ...over });

// ---- A1 dan A12 (dan Δt, kuintil, Gini): bandingkanKeadaan pada keadaan sintetis yang dihitung dengan tangan ----------------------------------------------------------------

const zona = (id: string, permintaan: number, terlayani: number, cakupan: number, t: number | null, status: ZoneFamilyResult["status"] = "computed"): ZoneFamilyResult =>
  ({ zoneId: id, family: "kesehatan", permintaan, aksesA: null, cakupan, terlayani, gapPp: 100 * (1 - cakupan), tMinMenit: t, status });
const keadaan = (zones: ZoneFamilyResult[], kapasitasTotal: number, gapRataPp: number): FamilyYear => ({
  family: "kesehatan", zones, permintaanTotal: zones.reduce((s, z) => s + z.permintaan, 0), terlayaniTotal: zones.reduce((s, z) => s + (z.terlayani ?? 0), 0),
  gapRataPp, tMinRataMenit: null, kapasitasTotal, fasilitasAktif: 4 });

test("bandingkanKeadaan: nilai emas hitung tangan; ΔΦ tertimbang memakai cakupan TANPA proyek (mutan A1) dan utilisasi bersih dibagi τ (mutan A12)", () => {
  const c = buatKonteks(duniaMini());
  assert.deepEqual(c.world.zones.slice(0, 4).map(z => z.penduduk), [1500, 2700, 1900, 3100], "penduduk fixture dipakai bobot Δt");
  assert.equal(c.params.kesehatan.targetPerOrang, 3, "τ kesehatan");
  assert.equal(BAGIAN_TERTINGGAL, 0.2);
  // TANPA proyek: z0 (kebutuhan 400, terlayani 100, cakupan 0,25, 20 mnt); z1 (600, 480, 0,8, 10); z2 di luar jangkauan (500, 0, 0); z3 (700, 350, 0,5, 15)
  const tanpa = keadaan([zona("z0", 400, 100, 0.25, 20), zona("z1", 600, 480, 0.8, 10), zona("z2", 500, 0, 0, null, "di_luar_daerah_tangkapan"), zona("z3", 700, 350, 0.5, 15)], 3000, 50);
  // DENGAN proyek (kapasitas +2.400): z0 300 (0,75; 12 mnt); z1 540 (0,9; 8 mnt); z2 kini terjangkau 250 (0,5; 30 mnt); z3 tak berubah
  const dengan = keadaan([zona("z0", 400, 300, 0.75, 12), zona("z1", 600, 540, 0.9, 8), zona("z2", 500, 250, 0.5, 30), zona("z3", 700, 350, 0.5, 15)], 5400, 30);
  const m = bandingkanKeadaan(c, dengan, tanpa);
  assert.equal(m.dTerlayani, 1440 - 930, "ΔΦ = 510");
  // Σ Δterlayani × (1 − cakupan TANPA) = 200·0,75 + 60·0,2 + 250·1 + 0·0,5 = 412 (mutan A1 memakai cakupan DENGAN: 200·0,25 + 60·0,1 + 250·0,5 = 181)
  assert.ok(Math.abs(m.dTerlayaniTertimbang! - 412) < 1e-9, `tertimbang ${m.dTerlayaniTertimbang}`);
  assert.ok(Math.abs(m.dTerlayaniTertinggal! - 450) < 1e-9, "desa bercakupan tanpa < 0,5: z0 (+200) dan z2 (+250)");
  assert.equal(m.zonaBaru, 1); assert.equal(m.zonaHilang, 0); assert.equal(m.wargaBaruTerjangkau, 500);
  // desa yang benar-benar berubah (terlayani, waktu terdekat, atau status jangkauan): z0, z1, z2; z3 sama persis ⇒ bukan "desa terdampak"
  assert.equal(m.nDesaBerubah, 3); assert.deepEqual(m.indeksDesaBerubah, [0, 1, 2]);
  // Δt dihitung pada desa yang punya fasilitas di KEDUA keadaan, terboboti penduduk: ((1500·20 + 2700·10 + 3100·15) − (1500·12 + 2700·8 + 3100·15)) ÷ 7300 = 17.400 ÷ 7.300
  assert.ok(Math.abs(m.dMenit - 17_400 / 7_300) < 1e-12, `Δt ${m.dMenit}`);
  assert.equal(m.dGapPp, 20);
  // kuintil terendah menurut cakupan tanpa proyek: kebutuhan 2.200 × 0,2 = 440 terpenuhi oleh z2 saja (500) ⇒ ΔΦ kuintil = 250
  assert.equal(m.dTerlayaniKuintil, 250);
  // kapasitas tambahan: 2.400 ÷ τ(3) = 800 orang sasaran; utilisasi bersih = 510 ÷ 800 (mutan A12 tanpa ÷ τ memberi 510 ÷ 2.400)
  assert.equal(m.kapasitasTambahanOrang, 800);
  assert.ok(Math.abs(m.utilisasiBersih! - 0.6375) < 1e-12, `utilisasi ${m.utilisasiBersih}`);
  // Gini cakupan (berbobot kebutuhan): 0,38758553… tanpa → 0,14015151… dengan; penurunan 24,7434017… poin (hitung tangan, python Decimal)
  assert.ok(Math.abs(m.penurunanGini! - 24.74340175953079) < 1e-9, `Gini ${m.penurunanGini}`);
  // tak ada tambahan kapasitas ⇒ utilisasi bersih tidak terdefinisi (bukan 0 atau tak hingga)
  const sama = bandingkanKeadaan(c, { ...dengan, kapasitasTotal: 3000 }, tanpa);
  assert.equal(sama.kapasitasTambahanOrang, 0); assert.equal(sama.utilisasiBersih, null);
});

test("ΔΦ tertimbang dan utilisasi bersih pada keluaran mesin nyata: cocok dengan penjumlahan per desa dari keadaan tanpa proyek dan tidak bisa memakai cakupan DENGAN proyek", () => {
  const c = buatKonteks(duniaMini());
  const k: Project = { id: "k1", nama: "Tambah kapasitas", jenis: "kapasitas", family: "kesehatan", fasilitasId: "kes-3", kapasitas: 6000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 4 };
  // dunia padat agar kapasitas menahan dan cakupan berubah antara dua keadaan
  const w: World = { ...duniaMini(), zones: duniaMini().zones.map(z => ({ ...z, penduduk: z.penduduk * 40 })) };
  const cp = buatKonteks(w);
  const a = keluargaTahun(cp, [k], "kesehatan", 2032, "motor"), b = keluargaTahun(cp, [], "kesehatan", 2032, "motor");
  const m = manfaat(cp, "motor", [k], [], "kesehatan", 2032);
  let benar = 0, salah = 0;
  a.zones.forEach((za, i) => { const zb = b.zones[i]; if (zb.cakupan !== null && za.cakupan !== null && za.terlayani !== null && zb.terlayani !== null) { benar += (za.terlayani - zb.terlayani) * (1 - zb.cakupan); salah += (za.terlayani - zb.terlayani) * (1 - za.cakupan); } });
  assert.ok(Math.abs(m.dTerlayaniTertimbang! - benar) < 1e-9, `${m.dTerlayaniTertimbang} vs ${benar}`);
  assert.ok(Math.abs(benar - salah) > 1, `uji bermakna: berbobot cakupan tanpa (${benar}) ≠ cakupan dengan (${salah})`);
  assert.ok(m.dTerlayani > 100, "proyek menambah warga terlayani");
  const tau = cp.params.kesehatan.targetPerOrang;
  assert.ok(Math.abs(m.kapasitasTambahanOrang! - (a.kapasitasTotal - b.kapasitasTotal) / tau) < 1e-9);
  assert.ok(Math.abs(m.utilisasiBersih! - m.dTerlayani / m.kapasitasTambahanOrang!) < 1e-12);
  assert.ok(m.utilisasiBersih! > 0 && m.utilisasiBersih! <= 1 + 1e-9, `utilisasi bersih ≤ 1 (aliran tak melebihi kapasitas): ${m.utilisasiBersih}`);
  void c;
});

test("jumlah desa berubah: desa yang berubah status jangkauannya dihitung walau selisih terlayani dan waktunya di bawah ambang tampil (mutan N4); riak di bawah ambang pada desa lain tidak", () => {
  const c = buatKonteks(duniaMini());
  const tanpa = keadaan([zona("z0", 400, 0, 0, null, "di_luar_daerah_tangkapan"), zona("z1", 600, 100, 0.2, 10)], 1000, 50);
  const dengan = keadaan([zona("z0", 400, 0.2, 0.0005, 0.01), zona("z1", 600, 100.2, 0.2003, 10.01)], 1000, 50);
  const m = bandingkanKeadaan(c, dengan, tanpa);
  assert.ok(0.2 < AMBANG_DESA_BERUBAH_WARGA && 0.01 < AMBANG_DESA_BERUBAH_MENIT, "kedua selisih di bawah ambang");
  assert.equal(m.nDesaBerubah, 1); assert.deepEqual(m.indeksDesaBerubah, [0], "z0 berubah status (kini terjangkau); z1 hanya riak di bawah ambang");
  const sama = bandingkanKeadaan(c, tanpa, tanpa);
  assert.equal(sama.nDesaBerubah, 0); assert.deepEqual(sama.indeksDesaBerubah, []);
});

test("jumlah desa berubah: hanya desa yang terlayani atau waktu terdekatnya bergeser berarti (bukan seluruh desa dalam zona); gabungan lintas keluarga = gabungan himpunan, bukan jumlah", () => {
  const w = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
  const c = buatKonteks(w);
  assert.equal(AMBANG_DESA_BERUBAH_WARGA, 0.5); assert.equal(AMBANG_DESA_BERUBAH_MENIT, 0.05);
  const z90 = w.zones[90];
  const k = buatProyekLogistik({ templatId: "rumah_sakit", aksiId: "tambah_tempat_tidur", mulai: 2027, besaran: 200, lon: z90.lon, lat: z90.lat, id: "rs-90" });
  const x: Project = { id: "sd-90", nama: "SD baru", jenis: "bangun", family: "pendidikan", lon: z90.lon, lat: z90.lat, kapasitas: 700, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 3 };   // keluarga lain di titik yang sama ⇒ himpunan desa berubah beririsan
  const mk = manfaat(c, "motor", [k], [], "kesehatan", 2032), mx = manfaat(c, "motor", [x], [], "pendidikan", 2032);
  const a = keluargaTahun(c, [k], "kesehatan", 2032, "motor"), b = keluargaTahun(c, [], "kesehatan", 2032, "motor");
  const tampak = a.zones.flatMap((za, i) => (Math.abs((za.terlayani ?? 0) - (b.zones[i].terlayani ?? 0)) >= 0.5 || Math.abs((za.tMinMenit ?? 0) - (b.zones[i].tMinMenit ?? 0)) >= 0.05 || (za.status === "computed") !== (b.zones[i].status === "computed") ? [i] : []));
  assert.ok(mk.nDesaBerubah! >= 10 && mk.nDesaBerubah! < c.world.zones.length / 4, `sebagian kecil desa berubah: ${mk.nDesaBerubah} dari ${c.world.zones.length}`);
  assert.deepEqual(mk.indeksDesaBerubah, tampak, "tepat desa yang terlayani/waktunya bergeser berarti");
  const kosong = manfaat(c, "motor", [], [], "kesehatan", 2032);
  assert.equal(kosong.nDesaBerubah, 0); assert.deepEqual(kosong.indeksDesaBerubah, []);
  const g = manfaatGabungan(c, "motor", [k, x], [], 2032);
  const gabungan = [...new Set([...(mk.indeksDesaBerubah ?? []), ...(mx.indeksDesaBerubah ?? [])])].sort((p, q) => p - q);
  const irisan = (mk.indeksDesaBerubah ?? []).filter(i => (mx.indeksDesaBerubah ?? []).includes(i));
  assert.ok(irisan.length > 0, "rumah sakit dan sekolah di titik yang sama: ada desa yang berubah di kedua keluarga");
  assert.deepEqual(g.indeksDesaBerubah, gabungan); assert.equal(g.nDesaBerubah, gabungan.length);
  assert.equal(g.nDesaBerubah, mk.nDesaBerubah! + mx.nDesaBerubah! - irisan.length, "satu desa yang berubah di dua keluarga dihitung sekali (gabungan, bukan jumlah)");
  assert.ok(g.nDesaBerubah! < mk.nDesaBerubah! + mx.nDesaBerubah!);
});

// ---- A3: pelanggaran anggaran LAMA tidak ikut menolak proyek yang tidak menambahnya -----------------------------------------------------------------------------------------------

test("anggaran: tahun yang sudah terlampaui proyek terpasang tidak menolak proyek yang tidak menambah belanja tahun itu (mutan A3); yang menambah tetap ditolak", () => {
  const c = buatKonteks(duniaMini());
  const scn = skenarioKosong(2026, 10, 10);
  const besar = baru({ id: "besar", biayaRpMiliar: 30, mulai: 2028, tahunBangun: 1 });          // 30 miliar pada 2028 > batas 10 (terpasang sudah melampaui)
  const dasar = { ...scn, proyek: [besar] };
  const kecil = baru({ id: "kecil", biayaRpMiliar: 2, mulai: 2031, tahunBangun: 1 });           // belanja 2 miliar pada 2031, jauh di bawah batas
  const r = cekProyek(c, dasar, kecil);
  assert.equal(r.ok, true, `proyek kecil tahun 2031 tidak boleh ditolak karena pelanggaran lama 2028: ${r.ringkas}`);
  assert.deepEqual(r.pelanggaran, []);
  const lama = r.terlampauiTerpasang ?? [];
  assert.equal(lama.length, 1);
  assert.equal(lama[0].tahun, 2028);
  assert.ok(Math.abs(lama[0].selisih - 20) < 1e-9, "30 − 10");
  assert.match(r.ringkas ?? "", /Proyek terpasang sudah melampaui anggaran pada 2028/);
  // proyek yang menambah belanja tahun yang sudah terlampaui: ditolak, selisih dihitung dari total (30 + 3 − 10 = 23)
  const menambah = baru({ id: "tambah", biayaRpMiliar: 3, mulai: 2028, tahunBangun: 1 });
  const t = cekProyek(c, dasar, menambah);
  assert.equal(t.ok, false);
  assert.deepEqual(t.pelanggaran.map(v => v.tahun), [2028]);
  assert.ok(Math.abs(t.pelanggaran[0].selisih - 23) < 1e-9 && Math.abs(t.pelanggaran[0].terpakai - 33) < 1e-9 && t.pelanggaran[0].batas === 10);
  // tanpa proyek terpasang, proyek kecil lolos dan tak ada catatan terpasang
  const bersih = cekProyek(c, scn, kecil);
  assert.equal(bersih.ok, true); assert.deepEqual(bersih.terlampauiTerpasang, []);
});

// ---- A16: tahun evaluasi = operasi paling akhir + rampa, paling lambat akhir horizon -----------------------------------------------------------------------------------------------

test("tahun evaluasi = tahun operasi paling akhir + masa rampa, dibatasi akhir horizon (mutan A16)", () => {
  const c = buatKonteks(duniaMini());
  const scn = skenarioKosong(2026, 12, 40);                                                       // 2026–2037
  assert.equal(c.asumsi.rampTahun, 2, "masa rampa bawaan");
  const p1 = baru({ id: "a", mulai: 2027, tahunBangun: 2 });                                      // beroperasi 2029 ⇒ dampak penuh 2031
  assert.equal(tahunEvaluasi(c, scn, [p1]), 2031);
  const p2 = baru({ id: "b", mulai: 2030, tahunBangun: 1 });                                      // beroperasi 2031 ⇒ 2033; himpunan memakai yang TERAKHIR
  assert.equal(tahunEvaluasi(c, scn, [p1, p2]), 2033);
  assert.equal(tahunEvaluasi(c, scn, [p2, p1]), 2033, "urutan tak berpengaruh");
  const lambat = baru({ id: "c", mulai: 2035, tahunBangun: 1 });                                  // 2036 + 2 = 2038 > akhir ⇒ 2037
  assert.equal(tahunEvaluasi(c, scn, [lambat]), 2037);
  assert.equal(tahunEvaluasi(c, scn, []), 2037, "tanpa proyek: akhir horizon");
  const ubah = buatKonteks(duniaMini()); ubah.asumsi = { ...ubah.asumsi, rampTahun: 4 };
  assert.equal(tahunEvaluasi(ubah, scn, [p1]), 2033, "mengikuti asumsi masa rampa");
});

// ---- A17: saran tapak dijarangkan secara spasial -----------------------------------------------------------------------------------------------------------------------------

/** dunia mini dengan kisi desa dan fasilitas dirapatkan menjadi 1 km (0,009°) sehingga desa berdampingan lebih dekat daripada JARAK_MIN_SARAN_KM */
const rapat = (): World => {
  const w = duniaMini();
  const pos = (i: number) => ({ lon: 110.05 + (i % 6) * 0.009, lat: -7.05 + Math.floor(i / 6) * 0.009 });
  const idx = new Map(w.zones.map((z, i) => [z.id, i]));
  return { ...w, zones: w.zones.map((z, i) => ({ ...z, ...pos(i) })), facilities: w.facilities.map(f => ({ ...f, ...pos(idx.get(f.zoneId)!) })) };
};

test("saran tapak: setiap pasang saran berjarak ≥ JARAK_MIN_SARAN_KM dan jarak ke saran sebelumnya dilaporkan (mutan A17)", () => {
  const c = buatKonteks(rapat()), scn = skenarioKosong();
  assert.equal(JARAK_MIN_SARAN_KM, 2);
  assert.ok(haversineKm(c.world.zones[0].lon, c.world.zones[0].lat, c.world.zones[1].lon, c.world.zones[1].lat) < JARAK_MIN_SARAN_KM, "desa berdampingan < 2 km (uji bermakna)");
  const a = saranTapak(c, scn, "kesehatan", 9000, 2027, 1, 5);
  assert.equal(a.length, 5);
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
    const d = haversineKm(a[i].lon, a[i].lat, a[j].lon, a[j].lat);
    assert.ok(d >= JARAK_MIN_SARAN_KM - 1e-9, `${a[i].zoneId} dan ${a[j].zoneId} hanya ${d.toFixed(2)} km`);
  }
  assert.equal(a[0].jarakSaranSebelumnyaKm, null);
  for (let i = 1; i < a.length; i++) {
    const terdekat = Math.min(...a.slice(0, i).map(t => haversineKm(a[i].lon, a[i].lat, t.lon, t.lat)));
    assert.ok(Math.abs(a[i].jarakSaranSebelumnyaKm! - terdekat) < 1e-9 && a[i].jarakSaranSebelumnyaKm! >= JARAK_MIN_SARAN_KM - 1e-9);
  }
  // pada kisi 3,3 km (dunia mini asli) tak ada desa yang dekat: saran tetap lima dan semuanya ≥ 2 km
  const asli = saranTapak(buatKonteks(duniaMini()), scn, "kesehatan", 9000, 2027, 1, 5);
  assert.equal(asli.length, 5);
});

// ---- F9: proyek rute berlaku bagi SEMUA keluarga ------------------------------------------------------------------------------------------------------------------------------

test("proyek rute memengaruhi semua keluarga, bukan hanya keluarga yang tercantum (mutan F9)", () => {
  const c = buatKonteks(duniaMini());
  const rute: Project = { id: "r1", nama: "Perbaikan jalan", jenis: "rute", family: "kesehatan", lon: 110.11, lat: -7.0, radiusKm: 6, kelokanBaru: 1.05, kapasitas: 0, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 3 };
  for (const f of FAMILIES) assert.deepEqual(proyekRelevan([rute], f), [rute], `rute relevan bagi ${f}`);
  const kes: Project = baru({ id: "k", family: "kesehatan" });
  assert.deepEqual(proyekRelevan([kes], "pendidikan"), [], "proyek biasa hanya bagi keluarganya");
  // pengaruh nyata pada keluarga lain: waktu tempuh pendidikan turun di sekitar rute
  const m = manfaat(c, "motor", [rute], [], "pendidikan", 2032);
  assert.ok(m.dMenit > 0, `Δt pendidikan ${m.dMenit}`);
  const a = keluargaTahun(c, [rute], "pendidikan", 2032, "motor"), b = keluargaTahun(c, [], "pendidikan", 2032, "motor");
  assert.ok(a.tMinRataMenit! < b.tMinRataMenit!, "rata-rata waktu terdekat pendidikan turun karena rute berkeluarga kesehatan");
});
