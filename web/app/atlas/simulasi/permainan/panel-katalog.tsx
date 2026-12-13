"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Plus, Sparkles, Trash2 } from "lucide-react";
import type { TemplatProyek, UsulanProyek } from "./mesin/dampak-tipe.ts";
import type { Project, ProjectCheck, Scenario } from "./mesin/jenis.ts";
import { buatProyekLogistik, usulanKeProject, usulkanDariSkenario } from "./mesin/logistik.ts";
import type { Konteks } from "./mesin/simulasi.ts";
import { ARKETIPE_KUSTOM, KUNCI_KUSTOM_SESI, biayaAwal, drafKosong, galatDrafKolom, galatFormKatalog, kanalKustom, katalogTemplat, muatKustom, pratinjauKatalog, serialKustom, slug, validasiKustom, type DrafAksi, type DrafTahap, type DrafTemplat } from "./katalog-mesin.ts";
import { barisBiayaImpas, dariHasilSistem, dariMesin, kalimatPeluang, labelPratinjau, labelTahapDari, pesanUsulanAwam, tampilanPeluang } from "./dampak-view.ts";
import { namaUsulan, ringkasUsulan } from "./mesin/usulan.ts";
import { DampakTurunan } from "./panel-dampak-turunan.tsx";
import { PratinjauKeputusan } from "./panel-keputusan.tsx";
import { Istilah, KalimatIstilah } from "./panel-panduan.tsx";
import { STATUS_LABEL, idAngka, nf0, nf1, nf2, rp } from "./format.ts";
import { hasilDariCek, idProyek, setelahPaint, type HasilPasang } from "./bantu.ts";
import { Medan, MedanAngka, MedanTeks } from "./medan.tsx";
import { PanelUnggahPdf, type TerapanDokumen } from "./panel-unggah-pdf.tsx";
import "./panel-tambahan.css";

export interface PropsKatalog {
  ctx: Pick<Konteks, "world">;
  scn: Pick<Scenario, "proyek" | "tahunAwal" | "horizon" | "anggaranTahunanRpMiliar">;
  /** lokasi yang dipilih di peta (draf proyek) */ lon?: number; lat?: number;
  menempatkan?: boolean; onTempatkan?: () => void;
  /** dipanggil dengan Project jenis "logistik" siap dipasang pada skenario; mengembalikan hasil (diterima atau ditolak beserta alasan dan saran). Hasil kosong (penangan lama) dianggap diterima. */ onPasang?: (p: Project) => HasilPasang;
  /** menaikkan anggaran tahunan (Rp miliar) atas permintaan pengguna dari tombol saran penolakan; tanpa ini tombol itu tidak ditampilkan */ onAturAnggaran?: (miliar: number) => void;
  /** pengumuman tunggal untuk pembaca layar (penolakan dan catatan penting dibacakan lewat sini; kotaknya sendiri tidak menjadi wilayah live) */ umumkan?: (teks: string) => void;
  /** pemeriksaan proyek oleh mesin (cekProyek) atas skenario saat ini; dipakai agar penolakan anggaran langsung terlihat lengkap dengan saran, apa pun yang dilakukan penangan pemasangan */ cek?: (p: Project) => ProjectCheck;
  templatAwal?: string;
  /** dipanggil bila PDF yang diunggah menyebut desa: memindahkan titik lokasi draf proyek (pengguna tetap dapat memindahkannya di peta) */ onLokasi?: (lon: number, lat: number) => void;
}

// templat buatan pengguna disimpan selama sesi peramban (state modul + sessionStorage, tidak dikirim ke mana pun); induk dapat membacanya lewat `templatKustomSesi()`.
// Proyek yang dipasang dari templat kustom juga membawa SALINAN templatnya (umum.templatKustom), jadi tetap lengkap tanpa daftar ini.
let kustomSesi: TemplatProyek[] = [];
let sesiDimuat = false;
function muatSesi(): TemplatProyek[] {
  if (!sesiDimuat && typeof window !== "undefined") {
    sesiDimuat = true;
    try {
      const dari = muatKustom(window.sessionStorage.getItem(KUNCI_KUSTOM_SESI));
      if (dari.length) kustomSesi = [...dari.filter(x => !kustomSesi.some(y => y.id === x.id)), ...kustomSesi];
    } catch { /* penyimpanan sesi tidak tersedia: cukup state modul */ }
  }
  return kustomSesi;
}
function simpanSesi(daftar: TemplatProyek[]) {
  kustomSesi = daftar;
  try { window.sessionStorage.setItem(KUNCI_KUSTOM_SESI, serialKustom(daftar)); } catch { /* kuota penuh atau dinonaktifkan */ }
}
export const templatKustomSesi = (): TemplatProyek[] => muatSesi();

const pct = (v: number) => `${nf0.format(Math.round(v * 100))} %`;
const PUSAT_KENDAL = { lon: 110.2, lat: -7.0 };

/** Penolakan yang tetap tampil (bukan toast): alasan dari mesin, saran, dan proyek yang ditolak agar dapat dicoba ulang. */
interface Tolakan { alasan: string[]; saranAnggaranMiliar?: number; saranMulaiTahun?: number; proyek: Project; sumber: "form" | "usulan"; isian: string; anggaran: string }
interface Menunggu { proyek: Project; sumber: "form" | "usulan"; awal: string }
const tandaProyek = (p: Project) => [p.umum?.templatId, p.umum?.aksiId, p.umum?.besaran, p.biayaRpMiliar, p.mulai, p.tahunBangun, p.lon, p.lat].join("|");

export function PanelKatalog({ ctx, scn, lon, lat, menempatkan, onTempatkan, onPasang, onAturAnggaran, umumkan, cek, templatAwal, onLokasi }: PropsKatalog) {
  const id = useId();
  const [kustom, setKustom] = useState<TemplatProyek[]>(kustomSesi);
  // templat kustom dari sessionStorage dimuat setelah mount (render server dan klien awal sama)
  useEffect(() => { setKustom(sebelum => { const d = muatSesi(); return d.length === sebelum.length ? sebelum : d; }); }, []);
  const semua = useMemo(() => [...katalogTemplat(), ...kustom], [kustom]);
  const idKatalog = useMemo(() => new Set(katalogTemplat().map(t => t.id)), []);
  const [tid, setTid] = useState(templatAwal ?? semua[0].id);
  const tp = semua.find(x => x.id === tid) ?? semua[0];
  const [aksiId, setAksiId] = useState(tp.aksi[0].id);
  const aksi = tp.aksi.find(x => x.id === aksiId) ?? tp.aksi[0];
  const [besaran, setBesaran] = useState<number>(aksi.besaranBawaan);
  const [biaya, setBiaya] = useState<number | undefined>(undefined); // undefined = biaya bawaan templat
  const [mulai, setMulai] = useState(scn.tahunAwal + 1);
  const [durasi, setDurasi] = useState(aksi.durasiBawaanTahun);
  const [membuat, setMembuat] = useState(false);
  const [usulan, setUsulan] = useState<UsulanProyek[] | null>(null);
  const [usulanMenghitung, setUsulanMenghitung] = useState(false);
  const batalUsulan = useRef<(() => void) | null>(null);
  useEffect(() => () => { batalUsulan.current?.(); }, []);
  const [terpasang, setTerpasang] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Tolakan | null>(null);
  const [menunggu, setMenunggu] = useState<Menunggu | null>(null);
  const [catatan, setCatatan] = useState<string | null>(null);

  const bawaan = useMemo(() => biayaAwal(tp, aksi.id, besaran), [tp, aksi.id, besaran]);
  const biayaPakai = biaya ?? +bawaan.miliar.toFixed(2);
  const statusBiaya: "asumsi" | "diestimasi" = biaya === undefined ? bawaan.status : "diestimasi";
  const titik = lon !== undefined && lat !== undefined ? { lon, lat } : tp.lokasiBawaan ? { lon: tp.lokasiBawaan.lon, lat: tp.lokasiBawaan.lat } : null;
  const pakai = titik ?? PUSAT_KENDAL;
  const galatForm = useMemo(() => galatFormKatalog(aksi, { besaran, biaya: biayaPakai, mulai, durasi }, scn.tahunAwal, scn.horizon), [aksi, besaran, biayaPakai, mulai, durasi, scn.tahunAwal, scn.horizon]);
  const adaGalatForm = Object.keys(galatForm).length > 0;
  const hasil = useMemo(() => adaGalatForm ? { galat: "Perbaiki isian yang bertanda galat di atas untuk melihat hasil pratinjau." }
    : pratinjauKatalog(ctx, tp, { aksiId: aksi.id, besaran, biayaMiliar: biayaPakai, statusBiaya, tahunMulai: mulai, durasi, lon: pakai.lon, lat: pakai.lat, tahunAwal: scn.tahunAwal, horizon: scn.horizon }, kustom),
    [adaGalatForm, ctx, tp, aksi.id, besaran, biayaPakai, statusBiaya, mulai, durasi, pakai.lon, pakai.lat, scn.tahunAwal, scn.horizon, kustom]);
  const adaGalat = "galat" in hasil;
  const dampakView = useMemo(() => ("galat" in hasil ? null : dariHasilSistem(hasil.hasil, tp)), [hasil, tp]);

  const anggaranKini = JSON.stringify(scn.anggaranTahunanRpMiliar);
  const isianKini = [tp.id, aksi.id, besaran, biayaPakai, mulai, durasi, pakai.lon, pakai.lat].join("|");
  const tolakAktif = tolak && tolak.anggaran === anggaranKini && (tolak.sumber === "usulan" || tolak.isian === isianKini) ? tolak : null;

  const onPasangRef = useRef(onPasang); onPasangRef.current = onPasang;
  const fokusSetelah = useRef<"tolak" | "pasang" | null>(null);
  const tombolPasang = useRef<HTMLButtonElement>(null);
  const kotakTolak = useRef<HTMLDivElement>(null);

  const gantiTemplat = (baru: string) => {
    const t = semua.find(x => x.id === baru) ?? semua[0];
    setTid(t.id); setAksiId(t.aksi[0].id); setBesaran(t.aksi[0].besaranBawaan); setDurasi(t.aksi[0].durasiBawaanTahun); setBiaya(undefined); setTerpasang(null); setTolak(null);
  };
  const gantiAksi = (baru: string) => {
    const k = tp.aksi.find(x => x.id === baru) ?? tp.aksi[0];
    setAksiId(k.id); setBesaran(k.besaranBawaan); setDurasi(k.durasiBawaanTahun); setBiaya(undefined); setTerpasang(null); setTolak(null);
  };
  const tahapSasaran = tp.tahap.find(h => h.id === aksi.tahapSasaran);
  const rangeBiaya = aksi.biayaPerSatuan.rentang;
  const rasioR = rangeBiaya.dasar > 0 ? { rendah: rangeBiaya.rendah / rangeBiaya.dasar, tinggi: rangeBiaya.tinggi / rangeBiaya.dasar } : { rendah: 1, tinggi: 1 };
  const nama = (t: string) => semua.find(x => x.id === t)?.label ?? t;

  /** Proyek dari isian formulir; id unik per percobaan (dua proyek jenis dan tahun yang sama tetap dapat dipasang), templat kustom ikut disalin ke proyek. */
  const susunProyek = (mulaiPakai: number): Project => {
    const p = buatProyekLogistik({ id: `logistik-${tp.id}-${aksi.id}-${mulaiPakai}-${idProyek()}`, nama: `${tp.label}: ${aksi.label}`, templatId: tp.id, aksiId: aksi.id, mulai: mulaiPakai, besaran, lon: pakai.lon, lat: pakai.lat, tahunBangun: durasi, biayaRpMiliar: biayaPakai }, kustom);
    return sertakanTemplat({ ...p, umum: p.umum ? { ...p.umum, statusBiaya } : p.umum });
  };
  /** Sabuk dan pengikat: proyek dari templat di luar katalog bawaan selalu membawa salinan templatnya. */
  const sertakanTemplat = (p: Project): Project => {
    const u = p.umum;
    if (!u || u.templatKustom || idKatalog.has(u.templatId)) return p;
    const t = semua.find(x => x.id === u.templatId);
    return t ? { ...p, umum: { ...u, templatKustom: t } } : p;
  };

  /** Satu pintu pemasangan (formulir, usulan, percobaan ulang): periksa dengan mesin, panggil penangan, dan tampilkan hasilnya; tidak pernah menyatakan "terpasang" bila ditolak. */
  const kirim = (p0: Project, sumber: "form" | "usulan"): boolean => {
    setCatatan(null);
    const p = sertakanTemplat(p0);
    const t = semua.find(x => x.id === p.umum?.templatId);
    const tungguUjungDua = t?.arketipe === "ruas_jaringan" && p.umum?.lon2 === undefined; // ruas jalan: induk meminta ujung kedua di peta lebih dulu
    let h: HasilPasang | undefined;
    if (cek && !tungguUjungDua) { const c = cek(p); if (!c.ok) h = hasilDariCek(c); }
    if (!h || h.ok) h = onPasangRef.current?.(p) ?? { ok: true }; // penangan lama tanpa nilai kembali dianggap menerima
    if (h.ok) { setTolak(null); setTerpasang(p.nama); return true; }
    setTerpasang(null);
    setTolak({ alasan: h.alasan, saranAnggaranMiliar: h.saranAnggaranMiliar, saranMulaiTahun: h.saranMulaiTahun, proyek: p, sumber, isian: tandaProyek(p), anggaran: anggaranKini });
    // penolakan sungguhan dibacakan lewat pengumuman tunggal; menunggu ujung kedua ruas sudah diumumkan induk ("Pilih ujung kedua ruas jalan di peta.")
    if (!tungguUjungDua) umumkan?.(`Proyek belum dapat dipasang. ${h.alasan.slice(0, 3).map(idAngka).join(" ")}${h.saranAnggaranMiliar !== undefined ? ` Saran: naikkan anggaran tahunan ke ${rp(h.saranAnggaranMiliar)}.` : ""}`);
    return false;
  };
  const kirimRef = useRef(kirim); kirimRef.current = kirim;

  // percobaan ulang setelah anggaran dinaikkan: tunggu skenario induk benar-benar berubah (penangan baru melihat anggaran baru), lalu pasang lagi satu kali
  useEffect(() => {
    if (!menunggu) return;
    if (anggaranKini !== menunggu.awal) { const m = menunggu; setMenunggu(null); kirimRef.current(m.proyek, m.sumber); return; }
    const t = setTimeout(() => { setMenunggu(null); const c = "Anggaran belum berubah. Ubah anggaran tahunan lewat pengatur anggaran di layar, lalu tekan Pasang proyek lagi."; setCatatan(c); umumkan?.(c); }, 1800);
    return () => clearTimeout(t);
  }, [menunggu, anggaranKini]);
  // fokus tidak boleh jatuh ke halaman saat pesan penolakan hilang: kembalikan ke tombol Pasang (atau kotak penolakan bila masih ada)
  useEffect(() => {
    const ke = fokusSetelah.current;
    if (!ke || menunggu) return; // masih menunggu anggaran berubah: tunda
    fokusSetelah.current = null;
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return; // fokus masih pada elemen yang ada: biarkan
    (ke === "tolak" && tolakAktif ? kotakTolak.current : tombolPasang.current)?.focus();
  });

  const bisaPasang = Boolean(onPasang) && !adaGalatForm && !adaGalat;
  const fokusGalatPertama = () => {
    const k = (["besaran", "biaya", "mulai", "durasi"] as const).find(x => galatForm[x]);
    if (k) document.getElementById(`${id}-${k}`)?.focus();
  };
  const pasang = () => {
    if (!onPasang) return;
    if (!bisaPasang) { fokusGalatPertama(); return; }
    kirim(susunProyek(mulai), "form");
  };
  const naikkanAnggaran = () => {
    if (!tolak || tolak.saranAnggaranMiliar === undefined || !onAturAnggaran) return;
    fokusSetelah.current = "tolak";
    setMenunggu({ proyek: tolak.proyek, sumber: tolak.sumber, awal: anggaranKini });
    onAturAnggaran(tolak.saranAnggaranMiliar);
  };
  const geserMulai = () => {
    if (!tolak || tolak.saranMulaiTahun === undefined) return;
    const y = tolak.saranMulaiTahun;
    if (tolak.sumber === "form") setMulai(y);
    fokusSetelah.current = "tolak";
    kirim({ ...tolak.proyek, mulai: y }, tolak.sumber);
  };
  const tutupTolak = () => { fokusSetelah.current = "pasang"; setTolak(null); };

  // Pengusul menilai tiap calon dengan simulasi penuh (sekitar 1–2 detik untuk 6 usulan): keterangan "Menghitung usulan…" tampil lebih dulu, hitungan dimulai SESUDAH paint.
  const usulkan = () => {
    if (batalUsulan.current) return; // sedang menghitung: klik berikutnya diabaikan (tombol tetap dapat difokus)
    setUsulanMenghitung(true);
    batalUsulan.current = setelahPaint(() => {
      let hasil: UsulanProyek[] = [];
      try { hasil = usulkanDariSkenario(ctx, scn, { n: 6, tahun: mulai, templatTambahan: kustom }); } catch { hasil = []; }
      batalUsulan.current = null;
      setUsulan(hasil); setUsulanMenghitung(false);
    });
  };
  const pasangUsulan = (u: UsulanProyek) => {
    if (!onPasang) { gantiTemplat(u.templatId); setAksiId(u.aksiId); setBesaran(u.besaran); setDurasi(u.durasiTahun); setMulai(u.tahunMulai); setBiaya(u.biayaMiliar); return; }
    const t = semua.find(x => x.id === u.templatId);
    let p = usulanKeProject(u, `${nama(u.templatId)}: ${t?.aksi.find(a => a.id === u.aksiId)?.label ?? u.aksiId}`);
    if (scn.proyek.some(x => x.id === p.id)) p = { ...p, id: `${p.id}-${idProyek()}` };
    kirim(p, "usulan");
  };

  /** Terapan dari lembar tinjauan PDF: hanya mengisi formulir (pratinjau dan pemeriksaan anggaran tetap berlaku); tidak memasang proyek. */
  const terapkanDokumen = (t: TerapanDokumen) => {
    if (t.jenis && t.jenis !== tid) gantiTemplat(t.jenis);
    if (t.besaran !== undefined) setBesaran(t.besaran);
    if (t.biayaMiliar !== undefined) setBiaya(t.biayaMiliar);
    if (t.tahunMulai !== undefined) setMulai(t.tahunMulai);
    if (t.durasiTahun !== undefined) setDurasi(t.durasiTahun);
    if (t.lonLat) onLokasi?.(t.lonLat.lon, t.lonLat.lat);
    setTerpasang(null); setTolak(null);
    const nama: Record<string, string> = { jenis: "jenis", biaya: "biaya", mulai: "tahun mulai", durasi: "lama bangun", ukuran: "ukuran", desa: "lokasi" };
    const asal = Object.entries(t.asal).map(([k, x]) => `${nama[k] ?? k} hal. ${x.halaman}${x.dariOcr ? " (OCR, perlu dicek)" : ""}${x.keyakinan === "mungkin" ? " (mungkin)" : ""}`).join("; ");
    const c = `Formulir diisi dari ${t.namaBerkas}${asal ? ` — ${asal}` : ""}. Nilai ini estimasi dari dokumen. Periksa pratinjau, lalu tekan Pasang proyek bila sudah sesuai.`;
    setCatatan(c); umumkan?.(c);
  };
  const aksiUntukJenis = (jenisId: string) => (jenisId === tid ? aksi : semua.find(x => x.id === jenisId)?.aksi[0]);

  const lokasiTeks = titik ? `${nf2.format(titik.lat)}; ${nf2.format(titik.lon)}${lon === undefined && tp.lokasiBawaan ? ` (${tp.lokasiBawaan.nama})` : ""}` : "belum dipilih (pratinjau memakai pusat Kendal)";
  const bantuPasang = !onPasang ? "Belum terhubung ke skenario: pratinjau saja."
    : adaGalatForm ? "Perbaiki isian yang bertanda galat dulu."
      : adaGalat ? "Pratinjau belum dapat dihitung; periksa isian."
        : `Akan dipasang: ${tp.label}, ${rp(biayaPakai)}, mulai ${mulai}.`;

  return <div className="rsc-katalog" data-testid="panel-katalog">
    <PanelUnggahPdf zona={ctx.world.zones} templat={semua.map(x => ({ id: x.id, label: x.label }))} aksiUntuk={aksiUntukJenis} tahunAwal={scn.tahunAwal} tahunAkhir={scn.tahunAwal + scn.horizon - 1} onTerapkan={terapkanDokumen} umumkan={umumkan} />
    <div className="rs-baris rsc-baris2 rsc-jk">
      <label>Templat
        <select value={tid} onChange={e => gantiTemplat(e.target.value)} data-testid="pilih-templat">{semua.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      </label>
      <label>Aksi
        <select value={aksi.id} onChange={e => gantiAksi(e.target.value)} data-testid="pilih-aksi">{tp.aksi.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      </label>
    </div>
    <p className="rs-ok rsc-kat-sasaran" data-testid="deskripsi-aksi">{tahapSasaran ? <>Menaikkan tahap: <b>{tahapSasaran.label}</b>.</> : "Aksi proyek terpilih."}</p>
    <details className="rsc-detail rsc-kat-tentang" data-testid="deskripsi-templat"><summary>Tentang jenis proyek dan aksi ini</summary>
      <p className="rs-ok">{tp.deskripsiAwam}</p>
      <p className="rs-ok">{aksi.deskripsiAwam}</p>
      <p className="rs-ok">Penggerak permintaan: {tp.permintaan.penggerak}.</p>
    </details>

    <div className="rs-lokasi rsc-lokasi">
      <span className="rsc-koord">Lokasi: <b data-testid="lokasi-katalog">{lokasiTeks}</b></span>
      {onTempatkan && <div className="rsc-tombol2"><button type="button" aria-pressed={menempatkan} onClick={onTempatkan}>{menempatkan ? "Klik titik pada peta…" : "Pilih titik di peta"}</button></div>}
    </div>

    <div className="rs-baris rsc-baris2">
      <MedanAngka id={`${id}-besaran`} label={<>Besaran ({aksi.satuanBesaran})</>} galat={galatForm.besaran} value={besaran} min={aksi.besaranMin} max={aksi.besaranMaks} step="any" onUbah={v => { setBesaran(v); setBiaya(undefined); setTolak(null); }} data-testid="besaran" />
      <MedanAngka id={`${id}-biaya`} label="Biaya total (Rp miliar)" galat={galatForm.biaya} value={biayaPakai} min={0} step="any" onUbah={v => { setBiaya(v); setTolak(null); }} data-testid="biaya-katalog" />
    </div>
    <p className="rs-ok" data-testid="catatan-biaya">Biaya berstatus <b>{STATUS_LABEL[aksi.biayaPerSatuan.status] ?? aksi.biayaPerSatuan.status}</b>: bawaan {rp(bawaan.miliar)}, rentang wajar {rp(biayaPakai * rasioR.rendah)} sampai {rp(biayaPakai * rasioR.tinggi)}. Ubah bila Anda punya angka sendiri.{biaya !== undefined && <> <button type="button" className="rsc-lagi rsc-lagi-baris" onClick={() => setBiaya(undefined)}>Pakai biaya bawaan</button></>}</p>
    <div className="rs-baris rsc-baris2">
      <MedanAngka id={`${id}-mulai`} label="Tahun mulai" galat={galatForm.mulai} value={mulai} bulat tahun min={scn.tahunAwal} max={scn.tahunAwal + scn.horizon - 1} onUbah={v => { setMulai(v); setTolak(null); }} data-testid="mulai-katalog" />
      <MedanAngka id={`${id}-durasi`} label="Lama bangun (tahun)" galat={galatForm.durasi} value={durasi} bulat min={1} max={6} onUbah={v => { setDurasi(v); setTolak(null); }} data-testid="durasi-katalog" />
    </div>

    {!adaGalat && <PratinjauKeputusan k={dariMesin(hasil.hasil.keputusan, labelTahapDari(tp))} judul="Perkiraan cepat (pratinjau)" />}
    <section className="rs-pratinjau rsc-pratinjau rsc-prat-katalog" aria-label="Hasil pratinjau proyek" data-testid="pratinjau-katalog" data-menyasar={adaGalat ? "?" : hasil.pr.menyasar ? "ya" : "tidak"}>
      {adaGalat ? <p className="rs-ok" data-testid="galat-pratinjau">{hasil.galat}</p> : <>
        <p className="rsc-prat-judul">Hasil pratinjau tahun {hasil.pr.tahun} (proyek sudah beroperasi) · skenario permintaan dasar · berstatus asumsi</p>
        <dl>
          <div><dt>Kapasitas sistem</dt><dd data-testid="kapasitas-sebelum-sesudah">{nf1.format(hasil.pr.kapasitasSebelum)} → {nf1.format(hasil.pr.kapasitasSesudah)} <small>{hasil.pr.satuanLayanan}/tahun</small></dd></div>
          <div><dt>Pemakaian kapasitas</dt><dd>{pct(hasil.pr.utilisasiSebelum)} → {pct(hasil.pr.utilisasiSesudah)}</dd></div>
          <div><dt>Biaya per satuan layanan</dt><dd>Rp{nf1.format(hasil.pr.biayaSatuanSebelum)} → Rp{nf1.format(hasil.pr.biayaSatuanSesudah)} ribu</dd></div>
        </dl>
        <KalimatIstilah className="rs-ok" data-testid="titik-sempit-kini"><Istilah id="titik_sempit">Penghambat</Istilah> saat ini: <b>{hasil.pr.titikSempitSebelum}</b>{hasil.pr.titikSempitSesudah !== hasil.pr.titikSempitSebelum && <>; sesudah proyek: <b>{hasil.pr.titikSempitSesudah}</b></>}. <small>Penghambat adalah tahap yang kapasitasnya paling kecil, sehingga menentukan hasil seluruh sistem.</small></KalimatIstilah>
        <div className="rs-ok" data-testid="menyasar">Apakah proyek ini menyasar penghambat? <b>{hasil.pr.menyasar ? "Ya" : "Tidak"}</b>. {hasil.pr.menyasar ? "" : "Menambah kapasitas yang bukan penghambat tidak menambah hasil sistem. "}<details className="rsc-detail rsc-penjelasan-sempit"><summary>Penjelasan dari mesin</summary><p>{idAngka(hasil.pr.penjelasan)}</p></details></div>
        <small className="rs-ok">Dibanding tanpa proyek.</small>
      </>}
    </section>
    {!adaGalat && <details className="rsc-detail" data-testid="dampak-pratinjau"><summary>Rincian dampak: dengan dan tanpa proyek</summary><DampakTurunan data={dampakView} judul="Dampak turunan" tahunAcuan={hasil.pr.tahun} /></details>}

    <div className="rsc-tombol2">
      <button type="button" onClick={usulkan} aria-disabled={usulanMenghitung ? true : undefined} aria-busy={usulanMenghitung} data-testid="usul-sistem"><Sparkles size={14} aria-hidden="true" /> {usulanMenghitung ? "Menghitung usulan…" : "Biarkan sistem mengusulkan proyek"}</button>
      <button type="button" aria-expanded={membuat} aria-controls={`${id}-baru`} onClick={() => setMembuat(v => !v)} data-testid="buat-jenis"><Plus size={14} aria-hidden="true" /> Buat jenis proyek baru</button>
    </div>
    {usulanMenghitung && <p className="rs-ok rsc-usulan-tunggu" data-testid="usulan-menghitung">Setiap calon dinilai dengan simulasi penuh, sekitar 1–2 detik. Halaman tertahan sebentar sampai selesai.</p>}
    {usulan && !usulanMenghitung && <DaftarUsulan usulan={usulan} onPasang={pasangUsulan} semua={semua} aktif={Boolean(onPasang)} />}
    {membuat && <FormTemplat idForm={`${id}-baru`} idAda={semua.map(x => x.id)}
      onSimpan={t => { simpanSesi([...kustomSesi, t]); setKustom(kustomSesi); setMembuat(false); setTid(t.id); setAksiId(t.aksi[0].id); setBesaran(t.aksi[0].besaranBawaan); setDurasi(t.aksi[0].durasiBawaanTahun); setBiaya(undefined); setTolak(null); setTerpasang(null); }} />}

    <div className={`rsc-bawah rsc-bawah-katalog${membuat ? " rsc-bawah-statis" : ""}`} data-testid="aksi-katalog">
      <div className="rsc-pasang-katalog">
        <button ref={tombolPasang} type="button" className="rs-primer" aria-disabled={bisaPasang ? undefined : true} aria-describedby={`${id}-pasang-bantu`} onClick={pasang} data-testid="pasang-katalog"><Check size={16} aria-hidden="true" /> Pasang proyek</button>
        <small id={`${id}-pasang-bantu`} data-testid="bantu-pasang">{bantuPasang}</small>
      </div>
      {tolakAktif && <div className="rsc-tolak-katalog" data-testid="tolak-katalog" ref={kotakTolak} tabIndex={-1}>
        <div className="rsc-tolak-teks" data-testid="teks-tolak">
          <p className="rsc-tolak-judul"><b>Proyek belum dapat dipasang</b></p>
          <ul className="rsc-daftar" data-testid="alasan-tolak">{tolakAktif.alasan.slice(0, 3).map(a => <li key={a}>{idAngka(a)}</li>)}{tolakAktif.alasan.length > 3 && <li>dan {tolakAktif.alasan.length - 3} alasan lain.</li>}</ul>
        </div>
        <div className="rsc-tolak-aksi">
          {tolakAktif.saranAnggaranMiliar !== undefined && onAturAnggaran && <button type="button" onClick={naikkanAnggaran} data-testid="naikkan-anggaran">Naikkan anggaran ke {rp(tolakAktif.saranAnggaranMiliar)} lalu pasang</button>}
          {tolakAktif.saranMulaiTahun !== undefined && <button type="button" onClick={geserMulai} data-testid="geser-mulai">Mulai tahun {tolakAktif.saranMulaiTahun}, lalu pasang</button>}
          <button type="button" onClick={tutupTolak} data-testid="tutup-tolak">Tutup pesan</button>
        </div>
        {tolakAktif.saranAnggaranMiliar !== undefined && !onAturAnggaran && <p className="rs-ok">Naikkan anggaran tahunan menjadi sedikitnya {rp(tolakAktif.saranAnggaranMiliar)}, lalu tekan Pasang proyek lagi.</p>}
      </div>}
      {catatan && <p className="rs-ok rsc-catatan-pasang" data-testid="catatan-pasang">{catatan}</p>}
      {terpasang && <p className="rs-ok" data-testid="status-pasang-katalog">Terpasang: {terpasang}.</p>}
    </div>
  </div>;
}

function DaftarUsulan({ usulan, onPasang, semua, aktif }: { usulan: UsulanProyek[]; onPasang: (u: UsulanProyek) => void; semua: TemplatProyek[]; aktif: boolean }) {
  // pesan dari mesin di atas daftar: berapa yang layak dan, bila tak ada, jujur menyebutnya beserta yang terdekat; semua teks mesin lewat penyaring istilah yang sama
  const ringkas = ringkasUsulan(usulan);
  return <section className="rsc-usulan" data-testid="daftar-usulan" aria-label="Usulan proyek dari sistem" data-layak={ringkas.jumlahLayak} data-pratinjau={ringkas.pratinjau ? "ya" : "tidak"}>
    <h4>Usulan sistem</h4>
    <p className="rs-ok" data-testid="usulan-pesan">{pesanUsulanAwam(ringkas.pesan)}{usulan.length === 0 ? " Naikkan anggaran atau geser tahun mulai." : ""}</p>
    {usulan.length > 0 && <ol>{usulan.map(u => { const t = semua.find(x => x.id === u.templatId); const a = t?.aksi.find(x => x.id === u.aksiId);
      const pel = tampilanPeluang(u), pra = labelPratinjau(u), impas = barisBiayaImpas(u.biayaImpas);
      return <li key={`${u.templatId}-${u.aksiId}-${u.peringkat}`} data-templat={u.templatId} data-rekomendasi={u.rekomendasi} data-pratinjau={pra ? "ya" : "tidak"}>
        <b>{u.peringkat}. {namaUsulan(u)}{u.pratinjau ? " (pratinjau)" : ""}</b>
        <span>{nf1.format(u.besaran)} {a?.satuanBesaran ?? ""}, {rp(u.biayaMiliar)} ({u.statusBiaya === "asumsi" ? "asumsi" : "diestimasi"}), mulai {u.tahunMulai}, lama {u.durasiTahun} tahun</span>
        <span>Lokasi: {u.lokasi.zoneId ? `desa ${u.lokasi.zoneId}, ` : ""}{nf2.format(u.lokasi.lat)}; {nf2.format(u.lokasi.lon)}</span>
        <span>Rasio manfaat-biaya {nf2.format(u.rasioManfaatBiaya.p50)} (rentang wajar {nf2.format(u.rasioManfaatBiaya.p10)} sampai {nf2.format(u.rasioManfaatBiaya.p90)}, mencakup 80% skenario)</span>
        <span data-testid="usulan-peluang">Peluang manfaat ≥ biaya {kalimatPeluang(pel)}</span>
        {pra && <span className="rs-peringatan" role="note" data-testid="usulan-pratinjau">{pra}</span>}
        {impas && <span data-testid="usulan-biaya-impas" data-keadaan={impas.keadaan}><b>{impas.label}</b>{impas.labelDalamKalimat ? " " : ": "}{impas.teks}{impas.bersyarat ? <span className="rsc-impas-bersyarat" data-testid="usulan-impas-bersyarat">{impas.bersyarat}</span> : null}</span>}
        <span>{u.titikSempitYangDisasar ? `Menyasar titik sempit: ${t?.tahap.find(h => h.id === u.titikSempitYangDisasar)?.label ?? u.titikSempitYangDisasar}` : "Tidak menyasar titik sempit saat ini"}{u.taatAnggaran ? "" : "; melampaui anggaran tahunan"}</span>
        <small>{u.alasan.map(x => idAngka(x)).join(" ")}</small>
        <div className="rsc-tombol2"><button type="button" onClick={() => onPasang(u)}>{aktif ? "Pasang usulan ini" : "Pakai di formulir"}</button></div>
      </li>; })}</ol>}
  </section>;
}

/**
 * Form templat kustom: nama, pola proyek, tahap berantai (satuan, kapasitas), aksi (biaya per satuan wajib lebih dari Rp0), penggerak, kanal.
 * Tiap kolom yang belum benar menampilkan pesannya di sampingnya begitu disentuh (atau saat Simpan ditekan), bukan hanya di ringkasan.
 */
function FormTemplat({ idForm, idAda, onSimpan }: { idForm: string; idAda: string[]; onSimpan: (t: TemplatProyek) => void }) {
  const [d, setD] = useState<DrafTemplat>(drafKosong);
  const [coba, setCoba] = useState(false);
  const [sentuh, setSentuh] = useState<ReadonlySet<string>>(new Set());
  const kanal = useMemo(kanalKustom, []);
  const g = useMemo(() => galatDrafKolom(d, idAda), [d, idAda]);
  const daftarGalat = Object.values(g);
  const v = useMemo(() => validasiKustom(d, idAda), [d, idAda]);
  const sah = v.galat.length === 0;
  const ubah = (b: Partial<DrafTemplat>) => setD(x => ({ ...x, ...b }));
  const ubahTahap = (i: number, b: Partial<DrafTahap>) => ubah({ tahap: d.tahap.map((x, j) => (j === i ? { ...x, ...b } : x)) });
  const ubahAksi = (i: number, b: Partial<DrafAksi>) => ubah({ aksi: d.aksi.map((x, j) => (j === i ? { ...x, ...b } : x)) });
  const fid = (k: string) => `${idForm}-${k.replace(/\./g, "-")}`;
  const tampil = (k: string): string | null => (coba || sentuh.has(k)) ? g[k] ?? null : null;
  const sentuhi = (k: string) => () => setSentuh(s => (s.has(k) ? s : new Set(s).add(k)));
  const fokusPertama = () => { const k = Object.keys(g).find(x => document.getElementById(fid(x))); if (k) document.getElementById(fid(k))?.focus(); };
  const simpan = () => {
    setCoba(true);
    if (!sah || !v.templat) { fokusPertama(); return; }
    onSimpan(v.templat);
  };
  return <form className="rsc-form-templat" id={idForm} data-testid="form-templat" aria-label="Buat jenis proyek baru" noValidate onSubmit={e => { e.preventDefault(); e.stopPropagation(); simpan(); }}>
    <h4>Jenis proyek baru</h4>
    <MedanTeks id={fid("nama")} label="Nama" value={d.nama} onChange={e => ubah({ nama: e.target.value })} onBlur={sentuhi("nama")} galat={tampil("nama")} data-testid="templat-nama" autoComplete="off" />
    <Medan id={fid("arketipe")} label="Pola proyek (cara dampak dihitung)">{s => <select {...s} value={d.arketipe} onChange={e => ubah({ arketipe: e.target.value as DrafTemplat["arketipe"] })}>{ARKETIPE_KUSTOM.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>}</Medan>
    <MedanTeks id={fid("penggerak")} label="Penggerak permintaan" bantu="Apa yang membuat kebutuhan layanan ini naik, misalnya jumlah penduduk." value={d.penggerak} placeholder="mis. jumlah penduduk" onChange={e => ubah({ penggerak: e.target.value })} onBlur={sentuhi("penggerak")} galat={tampil("penggerak")} data-testid="templat-penggerak" />
    <div className="rs-baris rsc-baris2">
      <MedanAngka id={fid("permintaanAwal")} label="Permintaan awal per tahun" value={d.permintaanAwal} min={0} step="any" nolKosong onUbah={v2 => ubah({ permintaanAwal: v2 })} onBlur={sentuhi("permintaanAwal")} galat={tampil("permintaanAwal")} data-testid="templat-permintaan" />
      <MedanAngka id={fid("pertumbuhanPct")} label="Pertumbuhan (% per tahun)" value={d.pertumbuhanPct} min={0} max={30} step="any" onUbah={v2 => ubah({ pertumbuhanPct: v2 })} onBlur={sentuhi("pertumbuhanPct")} galat={tampil("pertumbuhanPct")} />
    </div>
    <fieldset><legend>Tahap berantai (yang tersempit menentukan hasil)</legend>
      {d.tahap.map((h, i) => <div key={i} className="rsc-baris-tahap" data-testid="baris-tahap">
        <MedanTeks id={fid(`tahap.${i}.label`)} label={`Tahap ${i + 1}`} value={h.label} onChange={e => ubahTahap(i, { label: e.target.value })} onBlur={sentuhi(`tahap.${i}.label`)} galat={tampil(`tahap.${i}.label`)} />
        <MedanTeks id={fid(`tahap.${i}.satuan`)} label="Satuan kapasitas" value={h.satuan} placeholder="mis. orang/tahun" onChange={e => ubahTahap(i, { satuan: e.target.value })} onBlur={sentuhi(`tahap.${i}.satuan`)} galat={tampil(`tahap.${i}.satuan`)} />
        <MedanAngka id={fid(`tahap.${i}.kapasitas`)} label="Kapasitas awal" value={h.kapasitas} min={0} step="any" nolKosong onUbah={v2 => ubahTahap(i, { kapasitas: v2 })} onBlur={sentuhi(`tahap.${i}.kapasitas`)} galat={tampil(`tahap.${i}.kapasitas`)} />
        {d.tahap.length > 1 && <button type="button" className="rs-ikon" aria-label={`Hapus tahap ${i + 1}`} onClick={() => ubah({ tahap: d.tahap.filter((_, j) => j !== i), aksi: d.aksi.map(k => ({ ...k, tahap: k.tahap === i ? 0 : k.tahap > i ? k.tahap - 1 : k.tahap })) })}><Trash2 size={14} aria-hidden="true" /></button>}
      </div>)}
      <button type="button" onClick={() => ubah({ tahap: [...d.tahap, { label: "", satuan: d.tahap[0]?.satuan ?? "", kapasitas: 0 }] })}><Plus size={14} aria-hidden="true" /> Tambah tahap</button>
    </fieldset>
    <fieldset><legend>Aksi proyek</legend>
      {d.aksi.map((k, i) => <div key={i} className="rsc-baris-tahap" data-testid="baris-aksi">
        <MedanTeks id={fid(`aksi.${i}.label`)} label={`Aksi ${i + 1}`} value={k.label} onChange={e => ubahAksi(i, { label: e.target.value })} onBlur={sentuhi(`aksi.${i}.label`)} galat={tampil(`aksi.${i}.label`)} />
        <Medan id={fid(`aksi.${i}.tahap`)} label="Menaikkan tahap" galat={tampil(`aksi.${i}.tahap`)}>{s => <select {...s} value={k.tahap} onChange={e => ubahAksi(i, { tahap: Number(e.target.value) })}>{d.tahap.map((h, j) => <option key={j} value={j}>{h.label || `Tahap ${j + 1}`}</option>)}</select>}</Medan>
        <MedanTeks id={fid(`aksi.${i}.satuan`)} label="Satuan besaran" value={k.satuan} placeholder="mis. unit" onChange={e => ubahAksi(i, { satuan: e.target.value })} onBlur={sentuhi(`aksi.${i}.satuan`)} galat={tampil(`aksi.${i}.satuan`)} />
        <MedanAngka id={fid(`aksi.${i}.kapasitasPerSatuan`)} label="Tambahan kapasitas per satuan" value={k.kapasitasPerSatuan} min={0} step="any" nolKosong onUbah={v2 => ubahAksi(i, { kapasitasPerSatuan: v2 })} onBlur={sentuhi(`aksi.${i}.kapasitasPerSatuan`)} galat={tampil(`aksi.${i}.kapasitasPerSatuan`)} />
        <MedanAngka id={fid(`aksi.${i}.biaya`)} label="Biaya per satuan (Rp miliar)" bantu="Wajib lebih dari Rp0." value={k.biayaPerSatuanMiliar} min={0} step="any" nolKosong onUbah={v2 => ubahAksi(i, { biayaPerSatuanMiliar: v2 })} onBlur={sentuhi(`aksi.${i}.biaya`)} galat={tampil(`aksi.${i}.biaya`)} />
        <MedanAngka id={fid(`aksi.${i}.besaranBawaan`)} label={`Besaran awal (${k.satuan.trim() || "satuan"})`} value={k.besaranBawaan} min={0} step="any" nolKosong onUbah={v2 => ubahAksi(i, { besaranBawaan: v2 })} onBlur={sentuhi(`aksi.${i}.besaranBawaan`)} galat={tampil(`aksi.${i}.besaranBawaan`)} />
        {d.aksi.length > 1 && <button type="button" className="rs-ikon" aria-label={`Hapus aksi ${i + 1}`} onClick={() => ubah({ aksi: d.aksi.filter((_, j) => j !== i) })}><Trash2 size={14} aria-hidden="true" /></button>}
      </div>)}
      <button type="button" onClick={() => ubah({ aksi: [...d.aksi, { label: "", satuan: "", tahap: 0, kapasitasPerSatuan: 0, biayaPerSatuanMiliar: 0, besaranBawaan: 10 }] })}><Plus size={14} aria-hidden="true" /> Tambah aksi</button>
    </fieldset>
    <fieldset id={fid("kanal")} tabIndex={-1} aria-describedby={tampil("kanal") ? `${fid("kanal")}-galat` : undefined}><legend>Kanal dampak yang dihitung</legend>
      <div className="rsc-kanal">{kanal.map(x => <label key={x.id} className="rsc-pilih"><input type="checkbox" checked={d.kanal.includes(x.id)} onChange={e => { sentuhi("kanal")(); ubah({ kanal: e.target.checked ? [...d.kanal, x.id] : d.kanal.filter(y => y !== x.id) }); }} /><span>{x.label}</span></label>)}</div>
      {tampil("kanal") && <p id={`${fid("kanal")}-galat`} className="rsc-galat-kolom" data-testid="galat-kolom">{tampil("kanal")}</p>}
    </fieldset>
    <div data-testid="galat-templat" className="rsc-galat-templat">
      {daftarGalat.length > 0 ? <>
        <p className="rs-ok" role={coba ? "alert" : undefined}><b>{coba ? "Belum dapat disimpan" : "Yang masih perlu diisi"}:</b></p>
        <ul className="rsc-daftar">{daftarGalat.slice(0, 6).map(x => <li key={x}>{x}</li>)}{daftarGalat.length > 6 && <li>dan {daftarGalat.length - 6} lagi.</li>}</ul></>
        : !sah ? <ul className="rsc-daftar">{v.galat.slice(0, 6).map(x => <li key={x}>{x}</li>)}</ul>
          : <p className="rs-ok" data-testid="pratinjau-templat">Siap disimpan sebagai “{d.nama.trim()}”. Semua angka berstatus asumsi dengan rentang; hasilnya baru bermakna bila Anda mengisinya dari data nyata.</p>}
    </div>
    <button type="submit" className="rs-primer" data-testid="simpan-templat" aria-disabled={sah ? undefined : true}>Simpan jenis proyek</button>
  </form>;
}

export { slug };
