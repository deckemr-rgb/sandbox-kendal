// Uji F6/F9 (Φ sebagai aliran maksimum), proyek rute untuk semua keluarga, perbandingan A/B lintas keluarga, dan saran tapak.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bangunAdjacency, bobotAdjacency, duaLangkah, hitungKeluarga, type Adjacency } from "./akses.ts";
import { alirkanKebutuhan, LAPISAN_KESEDIAAN } from "./aliran.ts";
import { alirkanKebutuhanAcuan, bangunAdjacencyAcuan } from "./aliran-acuan.ts";
import { bangunAdjacencyCepat, duaLangkahCepat, hitungBobotCepat } from "./aliran-adjacency.ts";
import { bandingkanAlternatif, buatKonteks, cekProyek, interaksi, JARAK_MIN_SARAN_KM, keluargaTahun, keluargaTerdampak, manfaat, manfaatGabungan, rakitKeluarga, saranTapak, simulasi, type Konteks } from "./simulasi.ts";
import { duniaMini, skenarioKosong } from "./fixture.ts";
import { normalisasiDunia } from "./dunia.ts";
import { FAMILIES, type Family, type Mode, type Project, type World } from "./jenis.ts";
import { FAMILY_PARAMS } from "./parameter.ts";
import { haversineKm } from "./rumus.ts";

let duniaNyata: { world: World; ctx: Konteks } | null = null;
function nyata() {
  if (!duniaNyata) {
    const world = normalisasiDunia(JSON.parse(readFileSync(new URL("../../../../../public/data/permainan/dunia-kendal.v1.json", import.meta.url), "utf8")));
    duniaNyata = { world, ctx: buatKonteks(world) };
  }
  return duniaNyata;
}

/** Pembangkit acak deterministik (mulberry32) agar uji properti dapat diulang. */
function acak(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const rute = (id: string, family: Family, lon: number, lat: number, kelokanBaru: number, radiusKm: number): Project =>
  ({ id, nama: id, jenis: "rute", family, lon, lat, kelokanBaru, radiusKm, kapasitas: 0, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 5 });

/** Definisi LAMA Φ = Σ D·min(1, A/τ), dipertahankan di sini hanya sebagai pembanding regresi. */
function phiLama(m: ReturnType<typeof rakitKeluarga>["masukan"]): number {
  const dl = duaLangkah(m.permintaan, m.fasilitas.map(f => f.kapasitas), m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
  return m.permintaan.reduce((s, D, z) => s + D * Math.min(1, dl.A[z] / m.p.targetPerOrang), 0);
}

test("ΔΦ proyek rute tidak pernah negatif: 120 penempatan acak × 12 keluarga (dunia nyata, moda jalan dan motor)", () => {
  const { world, ctx } = nyata();
  const rnd = acak(20261212);
  let naik = 0, total = 0, terburuk = 0;
  for (let i = 0; i < 120; i++) {
    const z = world.zones[Math.floor(rnd() * world.zones.length)];
    const lon = z.lon + (rnd() - 0.5) * 0.04, lat = z.lat + (rnd() - 0.5) * 0.04;
    const p = rute(`r${i}`, FAMILIES[i % FAMILIES.length], lon, lat, 1 + rnd() * 0.25, 1 + rnd() * 7);
    const moda: Mode = i % 2 === 0 ? "motor" : "jalan";
    for (const f of FAMILIES) {
      const dasar = keluargaTahun(ctx, [], f, 2030, moda), dengan = keluargaTahun(ctx, [p], f, 2030, moda);
      assert.ok(dasar.permintaanTotal > 0);
      const d = dengan.terlayaniTotal - dasar.terlayaniTotal;
      terburuk = Math.min(terburuk, d); total++; if (d > 1e-6) naik++;
      assert.ok(d >= -1e-6, `ΔΦ=${d} untuk rute ${i} (${moda}/${f}) di ${z.nama}`);
    }
  }
  // uji tidak boleh hampa: sebagian besar penempatan memang menambah warga terlayani
  assert.ok(naik >= 0.25 * total, `hanya ${naik} dari ${total} kombinasi menaikkan Φ`);
  assert.ok(terburuk > -1e-6);
});

test("regresi: kasus yang dilaporkan peninjau (rute kelokan 1,1 radius 5 km) menurunkan Φ lama tetapi tidak Φ baru", () => {
  const { world, ctx } = nyata();
  // cari penempatan yang membuktikan cacat definisi lama; uji gagal bila tidak ada, supaya regresi ini tidak hampa
  let kasus = 0;
  for (const f of ["pendidikan", "kesehatan"] as const) {
    const dasar = rakitKeluarga(ctx, [], f, 2030, "motor").masukan, dasarPhi = phiLama(dasar), dasarBaru = keluargaTahun(ctx, [], f, 2030, "motor").terlayaniTotal;
    for (const z of world.zones.filter((_, i) => i % 10 === 0)) {
      const p = rute("r", f, z.lon, z.lat, 1.1, 5);
      const lama = phiLama(rakitKeluarga(ctx, [p], f, 2030, "motor").masukan) - dasarPhi;
      const baru = keluargaTahun(ctx, [p], f, 2030, "motor").terlayaniTotal - dasarBaru;
      assert.ok(baru >= -1e-6);
      if (lama < -100) kasus++;
    }
  }
  assert.ok(kasus >= 3, `definisi lama hanya menurun pada ${kasus} penempatan`);
});

test("rute memperpendek waktu semua keluarga, bukan hanya keluarga proyek; penghematan warga muncul di keluarga lain", () => {
  const { world, ctx } = nyata();
  const z = world.zones[120];
  const p = rute("r", "pendidikan", z.lon, z.lat, 1.0, 6);
  assert.deepEqual(keluargaTerdampak([p]), [...FAMILIES]);
  const kes0 = keluargaTahun(ctx, [], "kesehatan", 2030, "motor"), kes1 = keluargaTahun(ctx, [p], "kesehatan", 2030, "motor");
  assert.ok((kes1.tMinRataMenit as number) < (kes0.tMinRataMenit as number) - 1e-9, "waktu tempuh kesehatan harus membaik karena jalan lebih cepat");
  const m = manfaat(ctx, "motor", [p], [], "kesehatan", 2030);
  assert.ok(m.dMenit > 0 && m.dTerlayani >= -1e-6);
  const g = manfaatGabungan(ctx, "motor", [p], [], 2030);
  assert.equal(g.keluarga.length, FAMILIES.length);
  const manual = FAMILIES.reduce((s, f) => s + manfaat(ctx, "motor", [p], [], f, 2030).dTerlayani, 0);
  assert.ok(Math.abs(g.dTerlayani - manual) < 1e-6);
  // proyek non-rute tetap hanya memengaruhi keluarganya
  const b: Project = { id: "b", nama: "b", jenis: "bangun", family: "pendidikan", lon: z.lon, lat: z.lat, kapasitas: 400, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 5 };
  assert.deepEqual(keluargaTerdampak([b]), ["pendidikan"]);
  assert.equal(keluargaTahun(ctx, [b], "kesehatan", 2030, "motor").terlayaniTotal, kes0.terlayaniTotal);
  // simulasi penuh: penghematan warga ikut dari keluarga lain
  const scn = { ...skenarioKosong(2026, 6, 100), proyek: [{ ...p, mulai: 2026, tahunBangun: 1 }] };
  const h = simulasi(ctx, scn).tahun.at(-1)!;
  assert.ok(h.belanja.penghematanWargaRpMiliar > 0);
});

test("F6 aliran maksimum: kendala kapasitas dan jumlah terlayani (dunia nyata, semua keluarga)", () => {
  const { ctx } = nyata();
  for (const f of FAMILIES) {
    const r = keluargaTahun(ctx, [], f, 2028, "motor"), p = FAMILY_PARAMS[f];
    const kapOrang = r.kapasitasTotal / p.targetPerOrang;
    assert.ok(r.terlayaniTotal <= r.permintaanTotal + 1e-6, `${f}: terlayani > permintaan`);
    assert.ok(r.terlayaniTotal <= kapOrang + 1e-6, `${f}: terlayani ${r.terlayaniTotal} melebihi kapasitas ${kapOrang} orang`);
    assert.ok(r.terlayaniTotal > 0);
    let jumlah = 0;
    for (const z of r.zones) { if (z.terlayani === null) continue; assert.ok(z.terlayani >= -1e-9 && z.terlayani <= z.permintaan + 1e-9); jumlah += z.terlayani; }
    assert.ok(Math.abs(jumlah - r.terlayaniTotal) < 1e-6, `${f}: Σ zona ≠ Φ`);
  }
});

/** Penyelesai aliran maksimum independen (Edmonds–Karp pada matriks rapat) untuk memeriksa optimalitas. */
function alirMaksPembanding(permintaan: number[], kapOrang: number[], adj: { f: number[]; t: number[] }[], bobot: number[][]): number {
  const K = LAPISAN_KESEDIAAN, Z = permintaan.length, J = kapOrang.length, N = 2 + Z * K + J, S = 0, T = 1;
  const c = Array.from({ length: N }, () => new Float64Array(N));
  for (let z = 0; z < Z; z++) for (let k = 0; k < K; k++) {
    c[S][2 + z * K + k] = permintaan[z] / K;
    adj[z].f.forEach((j, n) => { if (kapOrang[j] > 0 && bobot[z][n] >= (k + 0.5) / K) c[2 + z * K + k][2 + Z * K + j] = 1e18; });
  }
  for (let j = 0; j < J; j++) c[2 + Z * K + j][T] = kapOrang[j];
  let total = 0;
  for (;;) {
    const induk = new Int32Array(N).fill(-1); induk[S] = S; const q = [S];
    for (let h = 0; h < q.length && induk[T] < 0; h++) for (let v = 0; v < N; v++) if (induk[v] < 0 && c[q[h]][v] > 1e-12) { induk[v] = q[h]; q.push(v); }
    if (induk[T] < 0) break;
    let b = Infinity; for (let v = T; v !== S; v = induk[v]) b = Math.min(b, c[induk[v]][v]);
    for (let v = T; v !== S; v = induk[v]) { c[induk[v]][v] -= b; c[v][induk[v]] += b; }
    total += b;
  }
  return total;
}

test("Φ = nilai aliran maksimum: sama dengan penyelesai independen pada dunia mini, beragam kapasitas dan kernel", () => {
  const c = buatKonteks(duniaMini());
  const rnd = acak(7);
  for (const f of ["kesehatan", "pendidikan"] as const) {
    for (const pengali of [0.1, 0.5, 1, 3]) {
      const { masukan: m } = rakitKeluarga(c, [], f, 2027, "motor");
      const kap = m.fasilitas.map((x, k) => (x.kapasitas * pengali * (0.5 + rnd())) / m.p.targetPerOrang * (k % 5 === 4 ? 0 : 1));
      const bobot = bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
      const ref = alirMaksPembanding(m.permintaan, kap, m.adj, bobot);
      // hasil harus sama berapa pun ronde awal hangatnya (awal hangat hanya memengaruhi pembagian antarzona, bukan nilai maksimum)
      for (const ronde of [0, 1, 3, 8]) {
        const sendiri = alirkanKebutuhan(m.permintaan, kap, m.adj, bobot, ronde);
        assert.ok(Math.abs(sendiri.total - ref) < 1e-6 * Math.max(1, ref), `${f}×${pengali} ronde ${ronde}: ${sendiri.total} vs ${ref}`);
        let s = 0; sendiri.perZona.forEach(v => { s += v; }); assert.ok(Math.abs(s - sendiri.total) < 1e-6);
        sendiri.perZona.forEach((v, z) => assert.ok(v <= m.permintaan[z] + 1e-9));
      }
    }
  }
});

test("Φ tidak turun bila kapasitas ditambah atau fasilitas dibangun (dunia nyata, acak)", () => {
  const { world, ctx } = nyata();
  const rnd = acak(99);
  for (let i = 0; i < 24; i++) {
    const f = FAMILIES[i % FAMILIES.length], z = world.zones[Math.floor(rnd() * world.zones.length)];
    const dasar = keluargaTahun(ctx, [], f, 2030, "motor").terlayaniTotal;
    const bangun: Project = { id: "b", nama: "b", jenis: "bangun", family: f, lon: z.lon, lat: z.lat, kapasitas: FAMILY_PARAMS[f].kapasitasProyek * (0.2 + rnd()), mulai: 2026, tahunBangun: 1, biayaRpMiliar: 1 };
    assert.ok(keluargaTahun(ctx, [bangun], f, 2030, "motor").terlayaniTotal >= dasar - 1e-6);
    const fas = world.facilities.filter(x => x.family === f)[Math.floor(rnd() * world.facilities.filter(x => x.family === f).length)];
    const tambah: Project = { id: "k", nama: "k", jenis: "kapasitas", family: f, fasilitasId: fas.id, kapasitas: FAMILY_PARAMS[f].kapasitasProyek, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 1 };
    assert.ok(keluargaTahun(ctx, [tambah], f, 2030, "motor").terlayaniTotal >= dasar - 1e-6);
  }
});

test("kernel dibaca sebagai kesediaan: fasilitas jauh (bobot rendah) melayani sebagian warga saja, fasilitas berbobot 1 melayani semua", () => {
  const c = buatKonteks(duniaMini());
  const { masukan: m } = rakitKeluarga(c, [], "kesehatan", 2027, "motor");
  const kapBesar = m.fasilitas.map(f => (f.kapasitas > 0 ? 1e12 : 0));
  const hasil = alirkanKebutuhan(m.permintaan, kapBesar, m.adj, bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min));
  m.adj.forEach((row, z) => {
    if (!(m.permintaan[z] > 0)) return;
    const cov = hasil.perZona[z] / m.permintaan[z];
    assert.ok(cov >= -1e-12 && cov <= 1 + 1e-9);
    if (row.f.length === 0) assert.equal(hasil.perZona[z], 0);
  });
  // lapisan tertinggi hanya terlayani bila ada fasilitas dengan bobot ≥ (K − ½)/K
  const lapisanTerlayani = (z: number) => Math.round(hasil.perZona[z] / (m.permintaan[z] / LAPISAN_KESEDIAAN));
  const bobot = bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
  m.adj.forEach((_, z) => {
    const wTerbaik = bobot[z].length ? Math.max(...bobot[z]) : 0;
    const harapan = Array.from({ length: LAPISAN_KESEDIAAN }, (_, k) => (k + 0.5) / LAPISAN_KESEDIAAN).filter(th => wTerbaik >= th).length;
    assert.equal(lapisanTerlayani(z), harapan, `desa ${z}: lapisan terlayani tidak cocok dengan bobot terbaik ${wTerbaik}`);
  });
});

test("F7 tetap berlaku dan diagnosis penyebab konsisten dengan aliran (cakupan < 1 selalu membawa penyebab)", () => {
  const { ctx } = nyata();
  for (const f of ["pendidikan", "pemerintahan", "keselamatan"] as const) {
    const { masukan: m } = rakitKeluarga(ctx, [], f, 2028, "motor");
    const dl = duaLangkah(m.permintaan, m.fasilitas.map(x => x.kapasitas), m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
    const sigmaDA = m.permintaan.reduce((s, D, z) => s + D * dl.A[z], 0);
    const tercakup = m.fasilitas.reduce((s, x, k) => s + (dl.penyebut[k] > 0 ? x.kapasitas : 0), 0);
    assert.ok(Math.abs(sigmaDA - tercakup) < 1e-6 * Math.max(1, tercakup));
    const r = keluargaTahun(ctx, [], f, 2028, "motor");
    for (const z of r.zones) if (z.cakupan !== null && z.cakupan < 1 - 1e-9) assert.ok(z.penyebab, `${f}/${z.zoneId} tanpa penyebab`);
  }
});

test("F13 anggaran dan cekProyek tidak berubah oleh Φ baru atau rute lintas keluarga", () => {
  const { ctx } = nyata();
  const scn = skenarioKosong(2027, 6, 10);
  const p = rute("r", "kesehatan", 110.2, -6.95, 1.1, 5);
  assert.equal(cekProyek(ctx, scn, { ...p, biayaRpMiliar: 3, mulai: 2027 }).ok, true);
  assert.equal(cekProyek(ctx, scn, { ...p, biayaRpMiliar: 30, mulai: 2027 }).ok, false);
});

test("bandingkanAlternatif: menit dan kesenjangan = rata-rata terboboti kebutuhan keluarga, bukan jumlah menit antarkeluarga", () => {
  const { world, ctx } = nyata();
  const scn = skenarioKosong(2027, 8, 200);
  const zP = world.zones[40], zK = world.zones[200];
  const A: Project[] = [{ id: "A1", nama: "A1", jenis: "bangun", family: "pendidikan", lon: zP.lon, lat: zP.lat, kapasitas: 800, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 5, relocatedHouseholds: 0 },
    { id: "A2", nama: "A2", jenis: "bangun", family: "kesehatan", lon: zK.lon, lat: zK.lat, kapasitas: 36000, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 5, relocatedHouseholds: 0 }];
  const B: Project[] = [{ id: "B1", nama: "B1", jenis: "bangun", family: "pendidikan", lon: zK.lon, lat: zK.lat, kapasitas: 800, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 5, relocatedHouseholds: 0 }];
  const tahun = 2034;
  const h = bandingkanAlternatif(ctx, scn, A, B, { warga: 1, menit: 0.1 }, tahun);
  const pe = manfaat(ctx, "motor", A, [], "pendidikan", tahun), ke = manfaat(ctx, "motor", A, [], "kesehatan", tahun);
  assert.ok(pe.dMenit > 0 && ke.dMenit > 0, "kedua keluarga harus menghemat waktu agar uji bermakna");
  const wP = pe.permintaanTotal as number, wK = ke.permintaanTotal as number;
  const rata = (wP * pe.dMenit + wK * ke.dMenit) / (wP + wK);
  assert.ok(Math.abs(h.A.dMenit - rata) < 1e-9, `A.dMenit ${h.A.dMenit} ≠ rata-rata terboboti ${rata}`);
  assert.ok(h.A.dMenit < pe.dMenit + ke.dMenit - 1e-9, "tidak boleh menjumlahkan menit lintas keluarga");
  assert.ok(h.A.dMenit <= Math.max(pe.dMenit, ke.dMenit) + 1e-12);
  const gapRata = (wP * pe.dGapPp + wK * ke.dGapPp) / (wP + wK);
  assert.ok(Math.abs(h.A.dGapPp - gapRata) < 1e-9);
  assert.ok(Math.abs(h.A.dTerlayani - (pe.dTerlayani + ke.dTerlayani)) < 1e-6);
  // alternatif dengan himpunan keluarga lain diukur pada himpunan keluarga gabungan yang sama (B tidak menyentuh kesehatan ⇒ kontribusi nol, bukan dilewati)
  const pb = manfaat(ctx, "motor", B, [], "pendidikan", tahun);
  assert.ok(Math.abs(h.B.dMenit - (wP * pb.dMenit) / (wP + wK)) < 1e-9);
});

test("F14 interaksi: rute × bangun sekeluarga dijumlahkan atas keluarga terdampak, definisi gabungan − mandiri tetap", () => {
  const { world, ctx } = nyata();
  const z = world.zones[60];
  const P = rute("r", "kesehatan", z.lon, z.lat, 1.0, 6);
  const Q: Project = { id: "q", nama: "q", jenis: "bangun", family: "pendidikan", lon: z.lon, lat: z.lat, kapasitas: 800, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 3 };
  const i = interaksi(ctx, "motor", P, Q, 2030);
  assert.ok(Math.abs(i.interaksi - (i.gabungan - i.mandiriP - i.mandiriQ)) < 1e-9);
  const manual = FAMILIES.reduce((s, f) => s + keluargaTahun(ctx, [P, Q], f, 2030, "motor").terlayaniTotal - keluargaTahun(ctx, [], f, 2030, "motor").terlayaniTotal, 0);
  assert.ok(Math.abs(i.gabungan - manual) < 1e-6);
});

test("saran tapak: jarak minimum antarsaran, deterministik, dan saran tidak kembar (dunia nyata)", () => {
  const { ctx } = nyata();
  const scn = { ...skenarioKosong(2027, 10, 100), moda: "motor" as const };
  const f: Family = "kesehatan";
  const jalan = () => saranTapak(ctx, scn, f, FAMILY_PARAMS[f].kapasitasProyek, 2027, 2, 6, 2036);
  const a = jalan(), b = jalan();
  assert.deepEqual(a, b);
  assert.equal(a.length, 6);
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) assert.ok(haversineKm(a[i].lon, a[i].lat, a[j].lon, a[j].lat) >= JARAK_MIN_SARAN_KM - 1e-9, `saran ${i} dan ${j} terlalu dekat`);
  // saran berikutnya mencatat jarak ke saran yang lebih tinggi
  assert.equal(a[0].jarakSaranSebelumnyaKm, null);
  for (const s of a.slice(1)) assert.ok((s.jarakSaranSebelumnyaKm as number) >= JARAK_MIN_SARAN_KM - 1e-9);
  // tidak kembar: ΔΦ boleh sama (kapasitas proyek terpakai penuh) tetapi ukuran pembeda harus bervariasi
  const unik = new Set(a.map(s => `${s.dMenit.toFixed(2)}|${s.dTerlayaniTertinggal.toFixed(0)}`));
  assert.ok(unik.size >= 4, `saran terlalu seragam: ${[...unik].join(" ; ")}`);
  // ΔΦ saran pertama berada dalam pita setara dengan ΔΦ terbaik di seluruh desa
  assert.ok(a[0].setaraDenganTerbaik);
  // urutan: tidak ada saran yang ΔΦ-nya jauh (>1 %) di atas saran yang lebih tinggi peringkatnya
  for (let i = 1; i < a.length; i++) assert.ok(a[i].dTerlayani <= a[i - 1].dTerlayani * 1.011 + 1e-6);
});

test("format angka: teks bukti dan alasan memakai koma desimal, tanpa titik desimal mentah atau notasi ilmiah (semua keluarga, dunia nyata)", () => {
  const { ctx } = nyata();
  let diperiksa = 0;
  for (const f of FAMILIES) for (const tahun of [2026, 2034]) {
    for (const z of keluargaTahun(ctx, [], f, tahun, "motor").zones) {
      if (!z.penyebab) continue;
      diperiksa++;
      // titik pemisah ribuan id-ID ("12.345 warga") sah; titik desimal mentah dan notasi ilmiah tidak
      const tanpaRibuan = z.penyebab.bukti.replace(/\d{1,3}(?:\.\d{3})+(?!\d)/g, "");
      assert.ok(!/\d\.\d/.test(tanpaRibuan) && !/e-\d/.test(z.penyebab.bukti), `${f}/${z.zoneId}: "${z.penyebab.bukti}"`);
    }
  }
  assert.ok(diperiksa > 1000);
  // target per orang yang sangat kecil tidak boleh tampil sebagai 0,000 atau 6e-5
  const kes = keluargaTahun(ctx, [], "keselamatan", 2026, "motor").zones.find(z => z.penyebab?.kode === "kapasitas_kurang" || z.penyebab?.kode === "jauh");
  assert.ok(kes);
  // jam buka pecahan pada alasan cekProyek
  const mini = duniaMini(); mini.facilities[0] = { ...mini.facilities[0], jam: [7.5, 15] };
  const c = buatKonteks(mini);
  const hasil = cekProyek(c, skenarioKosong(2027, 6, 40), { id: "j", nama: "j", jenis: "jam", family: "kesehatan", fasilitasId: mini.facilities[0].id, jamTambah: 20, kapasitas: 0, mulai: 2027, tahunBangun: 1, biayaRpMiliar: 1 });
  assert.equal(hasil.ok, false);
  assert.match(hasil.alasan.join(" "), /sekarang buka 7,5 jam/);
  assert.ok(!/\d\.\d/.test(hasil.alasan.join(" ")));
});

// ---- kesetaraan jalur cepat (aliran.ts, aliran-adjacency.ts) terhadap implementasi acuan -------------------------------------------------

/** Instans acak: urutan fasilitas tiap zona diacak (urutan busur memengaruhi pembagian aliran), bobot di sekitar batas tingkat, kapasitas dan kebutuhan nol/langka/melimpah. */
function instansAcak(rnd: () => number) {
  const Z = 1 + Math.floor(rnd() * 30), J = 1 + Math.floor(rnd() * 25);
  const khusus = [0, 0.1, 0.124999, 0.125, 0.3, 0.374999, 0.375, 0.5, 0.624999, 0.625, 0.8, 0.875, 0.999, 1, 1.0000001];
  const skalaKap = [20, 300, 3000, 1e6][Math.floor(rnd() * 4)], rapat = 0.15 + 0.85 * rnd();
  const permintaan = Array.from({ length: Z }, () => (rnd() < 0.1 ? 0 : rnd() < 0.05 ? 1e-12 : 1 + rnd() * 2000));
  const kapOrang = Array.from({ length: J }, () => (rnd() < 0.15 ? 0 : rnd() * skalaKap));
  const adj: Adjacency[] = [], bobot: number[][] = [];
  for (let z = 0; z < Z; z++) {
    const f: number[] = [], t: number[] = [], w: number[] = [];
    const urutan = Array.from({ length: J }, (_, j) => j).sort(() => rnd() - 0.5);
    for (const j of urutan) if (rnd() < rapat) { f.push(j); t.push(rnd() * 60); w.push(rnd() < 0.4 ? khusus[Math.floor(rnd() * khusus.length)] : rnd()); }
    adj.push({ f, t, tMin: t.length ? Math.min(...t) : Infinity }); bobot.push(w);
  }
  return { permintaan, kapOrang, adj, bobot, ronde: [0, 1, 2, 2, 2, 3][Math.floor(rnd() * 6)] };
}

function samaAliran(a: { total: number; perZona: Float64Array }, b: { total: number; perZona: Float64Array }, label: string) {
  assert.equal(a.total, b.total, `${label}: Φ`);
  assert.equal(a.perZona.length, b.perZona.length, `${label}: banyak zona`);
  for (let z = 0; z < a.perZona.length; z++) assert.equal(a.perZona[z], b.perZona[z], `${label}: zona ${z}`);
}

test("kesetaraan aliran.ts dengan acuan pada 320 instans acak (bit-identik, termasuk aliran per zona) dan dengan Edmonds–Karp independen pada 120 di antaranya", () => {
  const rnd = acak(20261213);
  let berarti = 0, pembanding = 0;
  for (let i = 0; i < 320; i++) {
    const { permintaan, kapOrang, adj, bobot, ronde } = instansAcak(rnd);
    const baru = alirkanKebutuhan(permintaan, kapOrang, adj, bobot, ronde), lama = alirkanKebutuhanAcuan(permintaan, kapOrang, adj, bobot, ronde);
    samaAliran(baru, lama, `instans ${i}`);
    if (lama.total > 0) berarti++;
    if (i % 8 < 3) {
      const ref = alirMaksPembanding(permintaan, kapOrang, adj, bobot);
      assert.ok(Math.abs(baru.total - ref) <= 1e-9 * Math.max(1, ref), `instans ${i}: ${baru.total} vs Edmonds–Karp ${ref}`);
      pembanding++;
    }
  }
  assert.ok(berarti >= 250, `hanya ${berarti} instans yang berarti (Φ > 0)`);
  assert.equal(pembanding, 120);
});

test("cache topologi: panggilan berulang pada adjacency yang sama (kapasitas berbeda, pola nol berbeda, ronde berbeda) tetap identik dengan acuan", () => {
  const rnd = acak(5150);
  for (let i = 0; i < 12; i++) {
    const { permintaan, kapOrang, adj, bobot } = instansAcak(rnd);
    for (let u = 0; u < 8; u++) {
      const kap = kapOrang.map((c, j) => (u % 3 === 0 ? c * (0.2 + rnd() * 2) : u % 3 === 1 ? (rnd() < 0.2 ? 0 : c * 1.5 + 1) : (j % 4 === u % 4 ? 0 : c)));
      const perm = permintaan.map((d, z) => (u === 5 && z % 3 === 0 ? 0 : d * (0.5 + rnd())));
      samaAliran(alirkanKebutuhan(perm, kap, adj, bobot, 1 + (u % 3)), alirkanKebutuhanAcuan(perm, kap, adj, bobot, 1 + (u % 3)), `instans ${i} variasi ${u}`);
    }
  }
});

test("dunia nyata: aliran.ts identik dengan acuan untuk 12 keluarga × 3 tahun × 2 moda, dengan dan tanpa proyek (bangun, kapasitas, rute); jalur hitungKeluarga ikut sama", () => {
  const { world, ctx } = nyata();
  const rnd = acak(8128);
  let n = 0;
  const z = (i: number) => world.zones[(i * 31) % world.zones.length];
  for (const f of FAMILIES) for (const tahun of [2026, 2030, 2035]) for (const moda of ["motor", "jalan"] as const) {
    const fas = world.facilities.filter(x => x.family === f)[0];
    const variasi: Project[][] = [[],
      [{ id: "b", nama: "b", jenis: "bangun", family: f, lon: z(3).lon, lat: z(3).lat, kapasitas: FAMILY_PARAMS[f].kapasitasProyek * (0.5 + rnd()), mulai: 2026, tahunBangun: 1, biayaRpMiliar: 1 }],
      [{ id: "k", nama: "k", jenis: "kapasitas", family: f, fasilitasId: fas.id, kapasitas: FAMILY_PARAMS[f].kapasitasProyek, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 1, penutupan: 0.5 }],
      [rute("r", f, z(9).lon, z(9).lat, 1.0 + rnd() * 0.2, 2 + rnd() * 5), { id: "b2", nama: "b2", jenis: "bangun", family: f, lon: z(17).lon, lat: z(17).lat, kapasitas: 300, mulai: 2027, tahunBangun: 2, biayaRpMiliar: 1 }]];
    for (const proyek of variasi) {
      const { masukan: m } = rakitKeluarga(ctx, proyek, f, tahun, moda);
      const kap = m.fasilitas.map(x => x.kapasitas / m.p.targetPerOrang), bobot = bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
      const lama = alirkanKebutuhanAcuan(m.permintaan, kap, m.adj, bobot);
      samaAliran(alirkanKebutuhan(m.permintaan, kap, m.adj, bobot), lama, `${f}/${tahun}/${moda}/${proyek.length}`);
      // jalur produksi (hitungKeluarga memakai penyelesai yang diekspor akses.ts) memberi angka zona yang sama
      const hasil = hitungKeluarga(m, { penyebab: false });
      hasil.zones.forEach((zz, zi) => { if (zz.terlayani !== null) assert.ok(Math.abs(zz.terlayani - Math.min(m.permintaan[zi], lama.perZona[zi])) <= 1e-9 * Math.max(1, zz.terlayani), `${f} zona ${zi}`); });
      n++;
    }
  }
  assert.equal(n, 12 * 3 * 2 * 4);
});

test("dunia mini (tanpa matriks jalan): aliran.ts identik dengan acuan untuk semua kapasitas", () => {
  const c = buatKonteks(duniaMini());
  const rnd = acak(31);
  for (const f of ["kesehatan", "pendidikan"] as const) for (const pengali of [0.05, 0.3, 1, 4, 50]) {
    const { masukan: m } = rakitKeluarga(c, [], f, 2027, "motor");
    const kap = m.fasilitas.map(x => (x.kapasitas * pengali * (0.5 + rnd())) / m.p.targetPerOrang);
    const bobot = bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
    samaAliran(alirkanKebutuhan(m.permintaan, kap, m.adj, bobot), alirkanKebutuhanAcuan(m.permintaan, kap, m.adj, bobot), `${f}×${pengali}`);
  }
});

test("kasus tepi aliran: nol zona atau nol fasilitas, semua kapasitas nol, kebutuhan nol, kapasitas tak hingga", () => {
  const kosong = alirkanKebutuhan([], [], [], []);
  assert.equal(kosong.total, 0); assert.equal(kosong.perZona.length, 0);
  const adj: Adjacency[] = [{ f: [0, 1], t: [5, 8], tMin: 5 }, { f: [1], t: [3], tMin: 3 }, { f: [], t: [], tMin: Infinity }], bobot = [[1, 0.6], [0.9], []];
  for (const [perm, kap] of [[[10, 20, 30], [0, 0]], [[0, 0, 0], [50, 50]], [[10, 20, 30], [Infinity, Infinity]], [[10, 20, 30], [1e-12, 1e12]], [[5, 5, 5], [3, 4]]] as [number[], number[]][]) {
    samaAliran(alirkanKebutuhan(perm, kap, adj, bobot), alirkanKebutuhanAcuan(perm, kap, adj, bobot), `perm ${perm} kap ${kap}`);
  }
  // zona tanpa fasilitas tidak terlayani; kapasitas tak hingga melayani semua lapisan yang bersedia
  const r = alirkanKebutuhan([10, 20, 30], [Infinity, Infinity], adj, bobot);
  assert.equal(r.perZona[2], 0);
  assert.ok(Math.abs(r.perZona[0] - 10) < 1e-12 && Math.abs(r.perZona[1] - 20) < 1e-12);
  // bobot 0,6 dibulatkan ke tingkat 2 dari 4 lapisan: hanya separuh kebutuhan zona bersedia memakai fasilitas itu
  const satu: Adjacency[] = [{ f: [0], t: [5], tMin: 5 }];
  const r2 = alirkanKebutuhan([10], [Infinity], satu, [[0.6]]);
  assert.ok(Math.abs(r2.perZona[0] - 5) < 1e-12);
});

test("bangunAdjacencyCepat identik dengan acuan (Map/Set) pada dunia nyata: 12 keluarga × 2 moda × {tanpa proyek, bangun, rute+bangun} × 2 batas jangkauan; dan tanpa matriks", () => {
  const { world, ctx } = nyata();
  const z = (i: number) => world.zones[(i * 29) % world.zones.length];
  const sama = (a: Adjacency[], b: Adjacency[], label: string) => {
    assert.equal(a.length, b.length);
    a.forEach((x, i) => { assert.equal(x.tMin, b[i].tMin, `${label} zona ${i} tMin`); assert.deepEqual(x.f, b[i].f, `${label} zona ${i} f`); assert.deepEqual(x.t, b[i].t, `${label} zona ${i} t`); });
  };
  let n = 0;
  for (const f of FAMILIES) for (const moda of ["motor", "jalan"] as const) for (const v of [0, 1, 2]) {
    const proyek: Project[] = v === 0 ? [] : v === 1 ? [{ id: "b", nama: "b", jenis: "bangun", family: f, lon: z(5).lon, lat: z(5).lat, kapasitas: 100, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 1 }]
      : [rute("r", f, z(11).lon, z(11).lat, 1.0, 6), { id: "b", nama: "b", jenis: "bangun", family: f, lon: z(13).lon, lat: z(13).lat, kapasitas: 100, mulai: 2026, tahunBangun: 1, biayaRpMiliar: 1 }];
    const { masukan: m, indeksDunia } = rakitKeluarga({ ...ctx, cache: { adj: new Map(), dasar: new Map() } }, proyek, f, 2031, moda);
    const ruteAktif = proyek.filter(x => x.jenis === "rute").map(x => ({ lon: x.lon as number, lat: x.lat as number, radiusKm: x.radiusKm ?? 5, kelokanBaru: x.kelokanBaru ?? ctx.asumsi.kelokan }));
    for (const t0 of [m.p.kernel.t0Min, 2 * m.p.kernel.t0Min]) {
      sama(bangunAdjacencyCepat(world, m.fasilitas, indeksDunia, moda, t0, ctx.asumsi, ruteAktif, ctx.skalaBaru[moda]), bangunAdjacencyAcuan(world, m.fasilitas, indeksDunia, moda, t0, ctx.asumsi, ruteAktif, ctx.skalaBaru[moda]), `${f}/${moda}/${v}/${t0}`);
      n++;
    }
  }
  assert.equal(n, 144);
  // tanpa matriks: semua fasilitas dari garis lurus
  const tanpa = { ...world, waktu: undefined } as World;
  const { masukan: m2, indeksDunia: id2 } = rakitKeluarga(ctx, [], "kesehatan", 2030, "motor");
  sama(bangunAdjacencyCepat(tanpa, m2.fasilitas, id2, "motor", 30, ctx.asumsi, [], 1.1), bangunAdjacencyAcuan(tanpa, m2.fasilitas, id2, "motor", 30, ctx.asumsi, [], 1.1), "tanpa matriks");
  // dan yang diekspor akses.ts (produksi) sama dengan acuan
  sama(bangunAdjacency(world, m2.fasilitas, id2, "motor", m2.p.kernel.t0Min, ctx.asumsi, [], ctx.skalaBaru.motor), bangunAdjacencyAcuan(world, m2.fasilitas, id2, "motor", m2.p.kernel.t0Min, ctx.asumsi, [], ctx.skalaBaru.motor), "produksi");
});

test("duaLangkahCepat dan hitungBobotCepat identik bit demi bit dengan duaLangkah dan bobotAdjacency (dunia nyata, dunia mini, kasus tepi)", () => {
  const { ctx } = nyata();
  const samaBit = (a: ArrayLike<number | null>, b: ArrayLike<number | null>, label: string) => {
    assert.equal(a.length, b.length, label);
    for (let i = 0; i < a.length; i++) assert.ok(Object.is(a[i], b[i]), `${label}[${i}]: ${a[i]} vs ${b[i]}`);
  };
  const periksa = (m: ReturnType<typeof rakitKeluarga>["masukan"], label: string) => {
    const w1 = bobotAdjacency(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min), w2 = hitungBobotCepat(m.adj, m.p.kernel.tipe, m.p.kernel.t0Min);
    w1.forEach((r, z) => samaBit(r, w2[z], `${label} bobot zona ${z}`));
    const kap = m.fasilitas.map(x => x.kapasitas);
    const a = duaLangkah(m.permintaan, kap, m.adj, m.p.kernel.tipe, m.p.kernel.t0Min, w1), b = duaLangkahCepat(m.permintaan, kap, m.adj, w1);
    for (const k of ["R", "A", "penyebut", "crowd", "beban"] as const) samaBit(a[k], b[k], `${label} ${k}`);
  };
  let n = 0;
  for (const f of FAMILIES) for (const tahun of [2026, 2031, 2035]) for (const moda of ["motor", "jalan"] as const) { periksa(rakitKeluarga(ctx, [], f, tahun, moda).masukan, `${f}/${tahun}/${moda}`); n++; }
  const mini = buatKonteks(duniaMini());
  for (const f of ["kesehatan", "pendidikan"] as const) { periksa(rakitKeluarga(mini, [], f, 2027, "motor").masukan, `mini ${f}`); n++; }
  assert.equal(n, 74);
  // kapasitas nol dan kebutuhan nol memberi null/Infinity yang sama
  const adj: Adjacency[] = [{ f: [0, 1], t: [5, 8], tMin: 5 }, { f: [1, 2], t: [3, 4], tMin: 3 }, { f: [], t: [], tMin: Infinity }];
  const bobot = hitungBobotCepat(adj, "linear", 10);
  const a = duaLangkah([10, 0, 5], [0, 4, 8], adj, "linear", 10, bobot), b = duaLangkahCepat([10, 0, 5], [0, 4, 8], adj, bobot);
  for (const k of ["R", "A", "penyebut", "crowd", "beban"] as const) samaBit(a[k], b[k], `kasus tepi ${k}`);
});
