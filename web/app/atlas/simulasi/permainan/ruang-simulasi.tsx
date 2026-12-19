"use client";

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDown, BookOpen, ChevronDown, ChevronUp, CircleHelp, Layers, Cpu, PanelLeft, PanelRight, Redo2, Table2, Undo2, Trash2, X } from "lucide-react";
import type { MapFocus } from "../../../kabupaten/map";
import { FAMILIES, MODES, type Family, type Mode, type Project, type ProjectCheck, type Scenario, type YearResult, type Zone } from "./mesin/jenis.ts";
import { ASSUMPTIONS, FAMILY_PARAMS } from "./mesin/parameter.ts";
import { haversineKm, waktuTempuhMenit } from "./mesin/rumus.ts";
import { dataKeluarga, keluargaUntukRataRata, normalisasiDunia, type DuniaBerkas } from "./mesin/dunia.ts";
import { panaskan } from "./mesin/cache.ts";
import { adalahLogistik, cariTemplat, daftarTemplat, hasilLogistik, keProyekUmum, usulanKeProject, usulkanDariSkenario } from "./mesin/logistik.ts";
import { templatDariUmum } from "./mesin/templat-proyek.ts";
import type { UsulanProyek } from "./mesin/dampak-tipe.ts";
import { ringkasanProyek, type RingkasanProyek } from "./mesin/ringkasan-proyek.ts";
import type { SaranLayak } from "./mesin/saran-dampak-tipe.ts";
import { AMBANG_DESA_BERUBAH_WARGA, bandingkanAlternatif, buatKonteks, cekProyek, mulaiOperasi, interaksi, keluargaTahun, manfaat, saranTapak, simulasi, tahunEvaluasi, type Konteks, type SaranTapak } from "./mesin/simulasi.ts";
import { CAUSE_LABEL, FAMILY_COLOR, JENIS_LABEL, deltaColor, gapColor, gapTeks, idAngka, nf0, nf1, rp } from "./format.ts";
import { hasilZona, idProyek, peristiwaTahun, setelahPaint, tandaUkur, terdekat, type HasilPasang } from "./bantu.ts";
import { namaUsulan, ringkasUsulan } from "./mesin/usulan.ts";
import { PetaSimulasi, type HaloDesa, type PenandaProyekUmum, type PenandaUsulan } from "./peta-simulasi.tsx";
import { PanelZona } from "./panel-zona.tsx";
import { PanelProyek, biayaBawaan } from "./panel-proyek.tsx";
import { LiniMasa } from "./lini-masa.tsx";
import { PanelRumus } from "./panel-rumus.tsx";
import { PanelModel } from "./panel-model.tsx";
import { PanelPanduan } from "./panel-panduan.tsx";
import { KolomAngka } from "./kolom-angka.tsx";
import { DampakTurunan } from "./panel-dampak-turunan.tsx";
import { ApaYangDiputuskan, KartuKeputusan } from "./panel-keputusan.tsx";
import { PanelDampakDaerah } from "./panel-dampak-daerah.tsx";
import { PanelMakro } from "./panel-makro.tsx";
import { PanelSaranLayak } from "./panel-saran-layak.tsx";
import { HasilBanding, kalimatKesimpulanBanding } from "./panel-banding.tsx";
import { barisBiayaImpas, dariRingkasanProyek, dariTimeline, hitungAwamProyek, hitungSaranLayak, kalimatPeluang, kesimpulanDariMesin, labelPratinjau, pesanUsulanAwam, tampilanPeluang, type AwamProyek } from "./dampak-view.ts";
import { KartuFasilitas } from "./kartu-fasilitas.tsx";
import { PemilihDesa } from "./panel-pemilih-desa.tsx";
import { muatArtefak, type ArtefakModel } from "./mesin/ml/model.ts";
import { prakiraanFasilitas } from "./mesin/ml/prakiraan.ts";
import "./ruang-simulasi.css";

const DATA = "/data/permainan/dunia-kendal.v1.json";
const DATA_MODEL = "/data/permainan/model-pemakaian.v1.json";
const HORIZON = 10;
/**
 * Sampel Monte Carlo lapisan peta (hanya perubahan per desa dan zona pengaruh; hasilnya berlabel pratinjau di mesin dan tidak pernah menjadi kartu keputusan).
 * Kartu keputusan proyek terakhir TIDAK menimpa jumlah sampel: ia memakai bawaan mesin (SAMPEL_RINGKASAN = 400, batas dasar keputusan), sehingga kartu tak pernah berlabel
 * pratinjau. Waktu pasang sampai kartu tampil diukur di peramban (lihat laporan); hitungan kartu dijadwalkan sesudah paint dengan pengganti "Menghitung hasil…" bertinggi tetap.
 */
const SAMPEL_PETA = 60;
/**
 * Jeda sebelum hitungan kartu proyek terakhir dimulai: pemasangan, pita status, dan peta sempat tampil dulu (paint) sebelum hitungan Monte Carlo menahan halaman,
 * dan perubahan anggaran atau moda yang beruntun (mengetik) hanya memicu satu hitungan. Selama itu kartu diganti pengganti "Menghitung hasil…" bertinggi tetap.
 */
const JEDA_KARTU_MS = 600;
const SEMPIT = "(max-width: 960px)";
/** Layar desktop setinggi ini atau lebih: grafik lini masa terbuka sejak awal; di bawahnya peta diberi tinggi lebih dulu dan grafik dilipat. */
const TINGGI_GRAFIK_TERBUKA = 1000;
const TAMPILAN_LABEL: Record<Tampilan, string> = { skenario: "dengan proyek", dasar: "tanpa proyek", selisih: "perubahan" };

// Berkas statis dimuat sekali per sesi halaman (promise bersama): pemasangan ulang komponen tidak mengunduh ulang.
const cache = new Map<string, Promise<unknown>>();
function muatSekali<T>(url: string): Promise<T> {
  let p = cache.get(url) as Promise<T> | undefined;
  if (!p) {
    p = fetch(url).then(async res => { if (!res.ok) throw new Error(`Berkas tidak ditemukan (${res.status}).`); return await res.json() as T; });
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return p;
}

/** Proyek yang muncul/hilang antara dua keadaan portofolio (untuk pengumuman urungkan/ulangi). */
function bedaProyek(dari: Project[], ke: Project[]) {
  const idDari = new Set(dari.map(p => p.id)), idKe = new Set(ke.map(p => p.id));
  return { hilang: dari.filter(p => !idKe.has(p.id)), muncul: ke.filter(p => !idDari.has(p.id)) };
}
const daftarNama = (ps: Project[]) => ps.map(p => p.nama || "proyek tanpa nama").join(", ");
type Tampilan = "skenario" | "dasar" | "selisih";
type ModeTitik = "satu" | "semua";
type WarnaDesa = "keluarga" | "rata" | "tanpa";
/**
 * Jumlah desa menurut mesin untuk satu proyek pada tahun evaluasinya: angka yang sama dengan kartu keputusan. `berubah` null bila proyek tidak mengubah akses
 * (hanya zona pengaruh); `zonaIds` = desa yang berubah (disorot di peta); `memburuk` = di antaranya yang warga terlayaninya berkurang.
 */
interface DesaMesin { tahun: number; berubah: number | null; dalamZona: number; zonaIds: string[] | null; memburuk: number }
const MODA_LABEL: Record<Mode, string> = { jalan: "Jalan kaki", motor: "Sepeda motor", mobil: "Mobil", angkutan: "Angkutan umum" };
const BANTU_MODA = "Dipakai untuk menghitung waktu tempuh warga ke fasilitas.";
const BANTU_ANGGARAN = "Batas dana yang dapat dibelanjakan semua proyek dalam satu tahun; proyek ditolak bila melampauinya.";

/** Kalimat mesin yang tampil di panel (catatan, pesan usulan) melewati penyaring istilah yang sama dengan kartu keputusan (format.ts): Φ = warga terlayani, ΔΦ = tambahan warga terlayani, dan seterusnya. */
const awamkan = idAngka;

/** Satuan kesenjangan: tampil ringkas sebagai "poin", dibaca pembaca layar sebagai "poin persentase"; penjelasan lengkap ada di legenda, label, dan Panduan. */
const Poin = () => <><span aria-hidden="true">poin</span><span className="rs-sr">poin persentase</span></>;

/** Rata-rata kesenjangan per desa pada satu tahun, atas keluarga yang diberikan (desa tanpa sasaran di keluarga tertentu dilewati). */
function rataPerZona(th: YearResult | undefined, fams: Family[]): Map<string, number> {
  const jml = new Map<string, { s: number; n: number }>();
  if (th) for (const f of fams) for (const z of th.perKeluarga[f].zones) {
    if (z.gapPp === null || z.gapPp === undefined) continue;
    const a = jml.get(z.zoneId) ?? { s: 0, n: 0 };
    a.s += z.gapPp; a.n++; jml.set(z.zoneId, a);
  }
  return new Map([...jml].map(([id, a]) => [id, a.s / a.n]));
}

type TolakHasil = Extract<HasilPasang, { ok: false }>;

/**
 * Menyusun penolakan beserta saran dari hasil cekProyek: alasan apa adanya dari mesin; anggaran tahunan minimal (bilangan bulat miliar,
 * diverifikasi ulang lewat cekProyek pada skenario beranggaran baru); tahun mulai paling awal yang layak bila menggeser tahun cukup.
 */
function susunTolak(ctx: Konteks, scn: Scenario, calon: Project, cek: ProjectCheck): TolakHasil {
  const hasil: TolakHasil = { ok: false, alasan: (cek.alasan.length ? cek.alasan : ["Proyek tidak dapat dipasang."]).map(idAngka) };
  const batasKini = scn.anggaranTahunanRpMiliar;
  if (typeof batasKini === "number" && cek.pelanggaran.length) {
    const perlu = Math.ceil(Math.max(...cek.pelanggaran.map(v => v.terpakai)) - 1e-9);
    for (let b = Math.max(perlu, Math.floor(batasKini) + 1); b <= perlu + 3; b++) {
      if (cekProyek(ctx, { ...scn, anggaranTahunanRpMiliar: b }, calon).ok) { hasil.saranAnggaranMiliar = b; break; }
    }
  }
  const mulai = cek.pelanggaran.find(v => v.saranMulai !== null)?.saranMulai;
  if (typeof mulai === "number") hasil.saranMulaiTahun = mulai;
  return hasil;
}
const kalimatTolak = (h: TolakHasil) => `${h.alasan.join(" ")}${h.saranAnggaranMiliar !== undefined ? ` Saran: naikkan anggaran tahunan ke ${rp(h.saranAnggaranMiliar)}.` : ""}`;

/** Penolakan yang masih berlaku: pesannya tetap di tempat aksi sampai anggaran, portofolio, atau pilihan berubah (bukan hilang sendiri). */
interface Tolak { sumber: "usulan" | "alternatif" | "peta" | "formulir"; calon: Project; hasil: TolakHasil; anggaran: number; kini: Project[]; idx?: number; label?: "A" | "B"; ujungDua?: boolean }

function PesanTolak({ idt, t, onNaik, onGeser, onTutup }: { idt: string; t: TolakHasil; onNaik: () => void; onGeser: () => void; onTutup: () => void }) {
  return <div className="rs-tolak-pasang" data-testid={`tolak-${idt}`}>
    <p><b>Belum dapat dipasang</b></p>
    <ul>{t.alasan.slice(0, 3).map(a => <li key={a}>{a}</li>)}{t.alasan.length > 3 && <li>dan {t.alasan.length - 3} alasan lain.</li>}</ul>
    <div className="rs-tolak-aksi">
      {t.saranAnggaranMiliar !== undefined && <button type="button" className="rs-primer" onClick={onNaik} data-testid={`naikkan-anggaran-${idt}`}>Naikkan anggaran ke {rp(t.saranAnggaranMiliar)} lalu pasang</button>}
      {t.saranMulaiTahun !== undefined && <button type="button" onClick={onGeser} data-testid={`geser-mulai-${idt}`}>Mulai tahun {t.saranMulaiTahun}, lalu pasang</button>}
      <button type="button" onClick={onTutup} data-testid={`tutup-tolak-${idt}`}>Tutup pesan</button>
    </div>
  </div>;
}

/** Pengaturan lapisan peta: titik fasilitas (satu jenis layanan atau beberapa/semua, dengan kotak centang dan warna) dan warna desa. */
function Lapisan(p: {
  idp: string; mode: ModeTitik; setMode: (m: ModeTitik) => void; tampil: Set<Family>; setTampil: (s: Set<Family>) => void;
  warna: WarnaDesa; setWarna: (w: WarnaDesa) => void; tampilan?: Tampilan; setTampilan?: (t: Tampilan) => void; jumlah: Record<Family, number>;
}) {
  const alih = (f: Family) => { const s = new Set(p.tampil); if (s.has(f)) s.delete(f); else s.add(f); p.setTampil(s); };
  return <div className="rs-lap" data-testid={`lapisan-${p.idp}`}>
    <fieldset className="rs-seg rs-seg2"><legend>Titik fasilitas di peta</legend>
      {([["satu", "Satu jenis layanan"], ["semua", "Semua jenis"]] as const).map(([k, l]) =>
        <label key={k} className={p.mode === k ? "on" : ""}><input type="radio" name={`${p.idp}-titik`} checked={p.mode === k} onChange={() => p.setMode(k)} data-testid={`titik-${k}-${p.idp}`} />{l}</label>)}
    </fieldset>
    {p.mode === "semua" && <div className="rs-cek" role="group" aria-label="Jenis fasilitas yang ditampilkan">
      <div className="rs-cek-aksi">
        <button type="button" onClick={() => p.setTampil(new Set(FAMILIES))}>Semua</button>
        <button type="button" onClick={() => p.setTampil(new Set())}>Tidak ada</button>
        <small>{p.tampil.size} dari {FAMILIES.length} jenis</small>
      </div>
      <ul>{FAMILIES.map(f => <li key={f}><label><input type="checkbox" checked={p.tampil.has(f)} onChange={() => alih(f)} />
        <i style={{ background: FAMILY_COLOR[f] }} aria-hidden="true" /><span>{FAMILY_PARAMS[f].label}</span><small>{nf0.format(p.jumlah[f])}</small></label></li>)}</ul>
    </div>}
    <label className="rs-fld">Warna desa
      <select value={p.warna} onChange={e => p.setWarna(e.target.value as WarnaDesa)} data-testid={`warna-desa-${p.idp}`}>
        <option value="keluarga">Jenis layanan terpilih</option>
        <option value="rata">Rata-rata semua jenis layanan</option>
        <option value="tanpa">Tanpa warna</option>
      </select></label>
    {p.tampilan && p.setTampilan && <label className="rs-fld">Tampilan peta
      <select value={p.tampilan} onChange={e => p.setTampilan!(e.target.value as Tampilan)}>
        <option value="skenario">Dengan proyek</option><option value="dasar">Tanpa proyek</option><option value="selisih">Perubahan (selisih)</option>
      </select></label>}
  </div>;
}

/** Legenda warna desa, pola perubahan, dan zona pengaruh proyek; selalu terlihat di sudut peta (bukan di dasar panel). */
function Legenda({ tampilan, warnaDesa, adaRuas, desaHalo, desaSorot }: { tampilan: Tampilan; warnaDesa: WarnaDesa; adaRuas: boolean; desaHalo: number; desaSorot: number }) {
  return <div className="rs-legenda" role="group" aria-label="Legenda peta" data-testid="legenda-peta">
    {tampilan === "selisih" ? <>
      <span className="rs-skala" style={{ background: `linear-gradient(90deg, ${deltaColor(-30)}, ${deltaColor(0)}, ${deltaColor(30)})` }} aria-hidden="true" />
      <span className="rs-skala-label">−30 memburuk · 0 sama · +30 membaik (poin persentase)</span>
      <span className="rs-pola"><i className="rs-pola-naik" aria-hidden="true" />garis miring = membaik</span>
      <span className="rs-pola"><i className="rs-pola-turun" aria-hidden="true" />titik = memburuk</span></>
      : warnaDesa === "tanpa" ? <span>Desa tidak diwarnai</span>
      : <>
        <span className="rs-skala" style={{ background: `linear-gradient(90deg, ${gapColor(0)}, ${gapColor(35)}, ${gapColor(100)})` }} aria-hidden="true" />
        <span className="rs-skala-label">0 poin = semua warga terlayani · 100 poin = belum ada yang terlayani (satuan: poin persentase)</span>
        <span className="rs-pola"><i style={{ background: gapColor(null) }} aria-hidden="true" />tanpa sasaran</span></>}
    {desaHalo > 0 && <span className="rs-pola rs-halo-leg" data-testid="legenda-halo"><i className="rs-halo-kotak" aria-hidden="true" />area kuning = zona pengaruh proyek ({nf0.format(desaHalo)} desa)</span>}
    {desaSorot > 0 && <span className="rs-pola rs-sorot-leg" data-testid="legenda-sorot"><i className="rs-sorot-kotak" aria-hidden="true" />garis putih = desa yang berubah ({nf0.format(desaSorot)} desa)</span>}
    {adaRuas && <span className="rs-skala-label">Ruas jalan mengubah waktu tempuh sepeda motor, mobil, dan angkutan umum; moda jalan kaki tidak berubah.</span>}
  </div>;
}
type Muat = { status: "memuat" } | { status: "gagal"; pesan: string } | { status: "siap"; ctx: Konteks };
interface Riwayat { lalu: Project[][]; kini: Project[]; depan: Project[][] }

export interface RuangSimulasiProps {
  /** Usulan proyek dari sistem: penanda di peta; klik memanggil `onPilihUsulan`. */
  usulan?: PenandaUsulan[];
  onPilihUsulan?: (id: string) => void;
  /** Zona pengaruh proyek umum (bobot 0–1 per desa): area kuning di peta. */
  halo?: HaloDesa[];
  /** Titik tetap berlabel di peta (mis. pelabuhan Kendal dari data A4). */
  titikTetap?: { id: string; nama: string; lon: number; lat: number }[];
}

export function RuangSimulasi({ usulan, onPilihUsulan, halo, titikTetap }: RuangSimulasiProps = {}) {
  const idKendali = useId();
  const [muat, setMuat] = useState<Muat>({ status: "memuat" });
  const [percobaan, setPercobaan] = useState(0);
  const [riwayat, setRiwayat] = useState<Riwayat>({ lalu: [], kini: [], depan: [] });
  const [anggaran, setAnggaran] = useState(20);
  const [moda, setModa] = useState<Mode>("motor");
  const [family, setFamily] = useState<Family>("kesehatan");
  const [tampilan, setTampilan] = useState<Tampilan>("skenario");
  const [tahun, setTahun] = useState(ASSUMPTIONS.tahunDasar);
  const [playing, setPlaying] = useState(false);
  const [zonaId, setZonaId] = useState<string>();
  const [fasilitasId, setFasilitasId] = useState<string>();
  const [draft, setDraft] = useState<Project | null>(null);
  const [menempatkan, setMenempatkan] = useState(false);
  /** Proyek jalan (ruas) menunggu titik kedua (ujung koridor): klik berikutnya di peta menjadi lon2/lat2. */
  const [ruasTunda, setRuasTunda] = useState<Project | null>(null);
  const [alt, setAlt] = useState<{ A?: Project; B?: Project }>({});
  const [tol, setTol] = useState({ warga: 100, menit: 0.05 });
  const [focus, setFocus] = useState<MapFocus>();
  const [dialog, setDialog] = useState<"rumus" | "model" | "panduan" | null>(null);
  const [kiriBuka, setKiriBuka] = useState(true);
  const [kananBuka, setKananBuka] = useState(false);
  const [petunjukTutup, setPetunjukTutup] = useState(false);
  const [kpiLain, setKpiLain] = useState(false);
  const [modeTitik, setModeTitik] = useState<ModeTitik>("satu");
  const [tampilFam, setTampilFam] = useState<Set<Family>>(() => new Set(FAMILIES));
  const [warnaDesa, setWarnaDesa] = useState<WarnaDesa>("keluarga");
  const [penandaBaru, setPenandaBaru] = useState<{ key: string; nama: string; lon: number; lat: number } | null>(null);
  const [sempit, setSempit] = useState(false);
  const [artefak, setArtefak] = useState<ArtefakModel | null>(null);
  const awal = useRef(false);
  const [info, setInfo] = useState("");
  /** Pesan di pita status berasal dari pemasangan proyek: tampilkan tombol "Lihat hasil". */
  const [infoHasil, setInfoHasil] = useState(false);
  const [reduksi, setReduksi] = useState(false);
  const [grafikBuka, setGrafikBuka] = useState(false);
  const [hasilBaru, setHasilBaru] = useState(0);
  /** Kartu hasil proyek di atas rincian desa (sesaat sesudah proyek dipasang); memilih desa mengembalikan rincian desa ke atas. */
  const [hasilDiAtas, setHasilDiAtas] = useState(false);
  const hasilDiAtasRef = useRef(false);
  hasilDiAtasRef.current = hasilDiAtas;
  /** Menunggu hitungan hasil proyek selesai agar panel kanan digulirkan ulang ke kartu (dibatalkan bila pengguna menggulir sendiri). */
  const menungguHasil = useRef(false);
  const [tolak, setTolak] = useState<Tolak | null>(null);
  const kananRef = useRef<HTMLElement>(null);
  const kiriRef = useRef<HTMLElement>(null);
  const petaRef = useRef<HTMLDivElement>(null);
  const panggungRef = useRef<HTMLDivElement>(null);
  const hasilRef = useRef<HTMLDivElement>(null);
  const portoRef = useRef<HTMLHeadingElement>(null);

  // Satu-satunya pengumum untuk pembaca layar (wilayah aria-live di bawah): pesan aksi dan ringkasan tahun digabung menjadi SATU pembaruan.
  const [siaran, setSiaran] = useState({ teks: "", n: 0 });
  const [aksi, setAksi] = useState({ teks: "", n: 0 });
  const aksiDiumumkan = useRef(0);
  const ringkasTerakhir = useRef("");
  const siar = useCallback((teks: string) => setAksi(a => ({ teks, n: a.n + 1 })), []);

  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduksi(m.matches);
    const f = () => setReduksi(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  useEffect(() => {
    const m = window.matchMedia(SEMPIT);
    setSempit(m.matches);
    const f = () => setSempit(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  // Pesan yang memuat tombol "Lihat hasil" bertahan lebih lama (waktu baca dan bantuan untuk pengguna lambat); pesan biasa tetap singkat.
  useEffect(() => { if (!info) { setInfoHasil(false); return; } const t = setTimeout(() => setInfo(""), infoHasil ? 30000 : 12000); return () => clearTimeout(t); }, [info, infoHasil]);

  // Artefak model pemakaian hanya dibutuhkan kartu fasilitas (prakiraan): diunduh saat fasilitas pertama dipilih, bukan saat halaman dibuka.
  useEffect(() => {
    if (!fasilitasId || artefak) return;
    const k = new AbortController();
    muatSekali<unknown>(DATA_MODEL).then(j => { if (!k.signal.aborted) setArtefak(muatArtefak(j)); }).catch(() => undefined);
    return () => k.abort();
  }, [fasilitasId, artefak]);

  useEffect(() => {
    const kontrol = new AbortController();
    setMuat({ status: "memuat" });
    muatSekali<DuniaBerkas>(DATA).then(berkas => {
      if (kontrol.signal.aborted) return;
      // grafik lini masa: terbuka di layar sempit (halaman menggulir) dan layar desktop tinggi; dilipat di desktop biasa agar peta mendominasi
      setGrafikBuka(window.innerWidth <= 960 || window.innerHeight >= TINGGI_GRAFIK_TERBUKA);
      setMuat({ status: "siap", ctx: buatKonteks(normalisasiDunia(berkas)) });
    }).catch(e => { if (!kontrol.signal.aborted) setMuat({ status: "gagal", pesan: e instanceof Error ? e.message : "Tidak dapat memuat dunia." }); });
    return () => kontrol.abort();
  }, [percobaan]);

  // Tinggi panggung = sisa tinggi layar sebenarnya di bawah header situs, supaya lini masa tidak terpotong di bawah lipatan (desktop).
  useEffect(() => {
    if (muat.status !== "siap") return;
    const el = panggungRef.current;
    if (!el) return;
    let raf = 0;
    const hitung = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (window.innerWidth <= 960) { el.style.removeProperty("--rs-tinggi"); return; }
        const atas = el.getBoundingClientRect().top + window.scrollY;
        el.style.setProperty("--rs-tinggi", `${Math.round(Math.min(1040, Math.max(540, window.innerHeight - atas - 6)))}px`);
      });
    };
    hitung();
    window.addEventListener("resize", hitung);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(hitung) : null;
    ro?.observe(document.body);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", hitung); ro?.disconnect(); };
  }, [muat.status]);

  const ctx = muat.status === "siap" ? muat.ctx : null;
  const tahunAwal = ctx?.world.tahunDasar ?? ASSUMPTIONS.tahunDasar;
  const proyek = riwayat.kini;
  const scn = useMemo<Scenario | null>(() => ctx ? { proyek, anggaranTahunanRpMiliar: anggaran, moda, tahunAwal, horizon: HORIZON } : null, [ctx, proyek, anggaran, moda, tahunAwal]);
  const timeline = useMemo(() => ctx && scn ? simulasi(ctx, scn) : null, [ctx, scn]);
  // Anggaran terbaru disimpan juga di ref: "Naikkan anggaran lalu pasang" dalam satu ketukan harus memeriksa proyek terhadap anggaran BARU walau render belum selesai.
  const anggaranRef = useRef(anggaran);
  anggaranRef.current = anggaran;
  const aturAnggaran = useCallback((m: number) => { if (!Number.isFinite(m) || m <= 0) return; anggaranRef.current = m; setAnggaran(m); }, []);
  const tolakAktif = tolak && tolak.anggaran === anggaran && tolak.kini === riwayat.kini ? tolak : null;
  // Proyek berbasis templat: penanda berikon, zona pengaruh (area kuning) dari hasil logistik, dan titik tetap (mis. pelabuhan) dari lokasi bawaan templat.
  const proyekUmum = useMemo<PenandaProyekUmum[]>(() => proyek.filter(adalahLogistik).flatMap(p => {
    const u = keProyekUmum(p); if (!u) return [];
    // templat kustom ikut dibawa proyek (Project.umum.templatKustom): pencarian lewat templatDariUmum, bukan cariTemplat(templatId) yang hanya mengenal katalog bawaan
    return [{ id: p.id, nama: p.nama, lon: u.lon, lat: u.lat, ikon: templatDariUmum(p.umum)?.ikon, lon2: p.umum?.lon2, lat2: p.umum?.lat2 }];
  }), [proyek]);
  // Sumber lapisan Perubahan untuk proyek berbasis templat: ringkasanProyek(...).perubahanPerDesa. Simpul dan kawasan (bobot pengaruh 0–1) menjadi zona pengaruh;
  // akses, layanan, dan ruas (deltaCakupanPp) melengkapi selisih kesenjangan bila selisih dari lini masa nol. Hanya desa berbobot > 0 yang masuk zona pengaruh
  // (sama dengan yang digambar peta). Defensif: kegagalan mesin tidak merusak peta.
  const dariMesin = useMemo<{ halo: HaloDesa[]; cakupan: Map<string, number> }>(() => {
    const halo = new Map<string, number>(), cakupan = new Map<string, number>();
    if (!ctx || !scn || !proyekUmum.length) return { halo: [], cakupan };
    const mulaiUkur = typeof performance !== "undefined" ? performance.now() : 0;
    for (const pu of proyekUmum) {
      try {
        const r = ringkasanProyek(ctx, scn, pu.id, { sampel: SAMPEL_PETA });
        if (!r) continue;
        for (const d of r.perubahanPerDesa) {
          if (r.satuanDelta === "bobot_pengaruh") { const b = Math.min(1, Math.max(0, d.delta)); if (b > 0) halo.set(d.zoneId, Math.max(halo.get(d.zoneId) ?? 0, b)); }
          else if (Math.abs(d.deltaCakupanPp) > 0) cakupan.set(d.zoneId, (cakupan.get(d.zoneId) ?? 0) + d.deltaCakupanPp);
        }
      } catch { /* mesin belum menyediakan ringkasan untuk templat ini */ }
    }
    if (!halo.size) {
      try { for (const sis of hasilLogistik(ctx, scn, "dasar", { sampel: SAMPEL_PETA }).sistem) for (const z of sis.hasil.zonaPengaruh) if (z.bobot > 0) halo.set(z.zoneId, Math.max(halo.get(z.zoneId) ?? 0, z.bobot)); } catch { /* abaikan */ }
    }
    tandaUkur("rs-peta-hitung", mulaiUkur);
    return { halo: [...halo].map(([zoneId, bobot]) => ({ zoneId, bobot })), cakupan };
  }, [ctx, scn, proyekUmum]);
  const haloLogistik = dariMesin.halo;
  // Ringkasan keputusan dan dampak turunan untuk proyek terakhir yang dipasang (semua jenis; mesin: ringkasanProyek). Dihitung hanya saat tidak sedang menyusun draf.
  const proyekTerakhir = proyek[proyek.length - 1];
  type HasilKartu = { untuk: string; v: ReturnType<typeof dariRingkasanProyek> | null; desa: DesaMesin | null; mentah: RingkasanProyek | null; awam: AwamProyek | null };
  const [ringkasanHitung, setRingkasanHitung] = useState<HasilKartu | null>(null);
  useEffect(() => {
    if (!ctx || !scn || !proyekTerakhir) { setRingkasanHitung(null); return; }
    if (draft) return; // formulir terbuka: hasil lama disimpan, dihitung ulang sesudah formulir ditutup
    const id = proyekTerakhir.id;
    // ditunda agar pemasangan proyek, pita status, dan peta tampil dulu; hitungan Monte Carlo berjalan setelahnya. Jumlah sampel = bawaan mesin (kartu tak pernah berlabel pratinjau).
    const t = setTimeout(() => {
      let v: ReturnType<typeof dariRingkasanProyek> | null = null;
      let desa: DesaMesin | null = null;
      let mentah: RingkasanProyek | null = null;
      let awam: AwamProyek | null = null;
      const mulaiUkur = typeof performance !== "undefined" ? performance.now() : 0;
      try {
        const r = ringkasanProyek(ctx, scn, id);
        if (r) {
          v = dariRingkasanProyek(r);
          // dampak bagi daerah dan kesimpulan awam: SINKRON bersama kartu (murah); saran agar layak menyusul sesudah kartu tampil (efek di bawah)
          mentah = r;
          awam = hitungAwamProyek(ctx, scn, id, proyekTerakhir.nama, r);
          // jumlah desa langsung dari mesin (nDesaBerubah / nDesaDalamZona), bukan panjang daftar seluruh desa; indeksDesaBerubah menjadi desa yang disorot di peta
          const zonaIds = r.indeksDesaBerubah ? r.indeksDesaBerubah.flatMap(i => ctx.world.zones[i] ? [ctx.world.zones[i].id] : []) : null;
          const deltaDesa = new Map(r.perubahanPerDesa.map(d => [d.zoneId, d.delta]));
          const memburuk = r.satuanDelta === "warga_terlayani" && zonaIds ? zonaIds.filter(z => (deltaDesa.get(z) ?? 0) <= -AMBANG_DESA_BERUBAH_WARGA).length : 0;
          desa = { tahun: r.tahunEvaluasi, berubah: r.nDesaBerubah, dalamZona: r.nDesaDalamZona, zonaIds, memburuk };
        }
      } catch { v = null; desa = null; mentah = null; awam = null; }
      tandaUkur("rs-kartu-hitung", mulaiUkur);
      setRingkasanHitung({ untuk: id, v, desa, mentah, awam });
    }, JEDA_KARTU_MS);
    return () => clearTimeout(t);
  }, [ctx, scn, proyekTerakhir, draft]);
  // Saran agar layak: hitungan lambat (sekitar 1–3 detik) yang dimulai SESUDAH kartu tampil (setelah paint), bukan di penangan klik. Selama itu bagian saran berstatus "memuat" (turunan, tanpa kedipan).
  // Dibatalkan bila proyek, tahun mulai, atau formulir berganti (kartu dihitung ulang): hasil lama tidak pernah dipasangkan dengan kartu baru karena disimpan bersama `rujukan` kartunya.
  // Kunci ISI (bukan identitas objek): scn dibuat ulang tiap anggaran, moda, atau daftar proyek berganti; saran hanya dihitung ulang bila masukan yang memengaruhinya benar-benar berbeda.
  const kunciMasukan = useMemo(() => scn && proyekTerakhir ? JSON.stringify([proyekTerakhir.id, scn.proyek, scn.anggaranTahunanRpMiliar, scn.moda, scn.tahunAwal, scn.horizon]) : null, [scn, proyekTerakhir]);
  const [saranHitung, setSaranHitung] = useState<{ kunci: string; untukId: string; saran: SaranLayak | null; kesimpulan: ReturnType<typeof kesimpulanDariMesin> } | null>(null);
  const saranUntuk = useRef<string | null>(null);
  useEffect(() => {
    const h = ringkasanHitung;
    if (!ctx || !scn || !proyekTerakhir || draft || !h || !h.mentah || h.untuk !== proyekTerakhir.id || !kunciMasukan || saranUntuk.current === kunciMasukan) return;
    const id = h.untuk, nama = proyekTerakhir.nama, kunci = kunciMasukan;
    // pembersih efek membatalkan hitungan yang belum mulai; hasil yang terlambat tetap dipasangkan dengan kuncinya sendiri, jadi tidak pernah dipakai untuk masukan lain
    return setelahPaint(() => {
      const mulaiUkur = typeof performance !== "undefined" ? performance.now() : 0;
      const saran = hitungSaranLayak(ctx, scn, id);
      tandaUkur("rs-saran-hitung", mulaiUkur);
      saranUntuk.current = kunci;
      setSaranHitung({ kunci, untukId: id, saran, kesimpulan: saran ? kesimpulanDariMesin(nama, h.mentah!, saran, h.awam?.dampak ?? null) : null });
    }, 300);
  }, [ringkasanHitung, kunciMasukan, ctx, scn, proyekTerakhir, draft]);
  // Kartu hasil muncul sekaligus (keputusan dan dampak) setelah hitungan proyek TERAKHIR selesai; selama itu tampil pengganti bertinggi tetap.
  // Hasil proyek sebelumnya tidak pernah ditampilkan untuk proyek baru, dan tidak ada kartu yang menyelip di atas kartu lain (tanpa lompatan tata letak).
  const menghitungHasil = Boolean(proyekTerakhir) && ringkasanHitung?.untuk !== proyekTerakhir?.id;
  const ringkasan = !menghitungHasil && ringkasanHitung ? ringkasanHitung.v : null;
  const dampakView = useMemo(() => ringkasan?.dampak ?? (timeline && proyek.length ? dariTimeline(timeline, family) : null), [ringkasan, timeline, proyek.length, family]);
  // tampilan awam kartu: kesimpulan (dengan saran bila sudah ada), dampak bagi daerah, dan saran; bagian saran "memuat" sampai hitungannya untuk kartu INI selesai
  const hasilKartuIni = !menghitungHasil && ringkasan ? ringkasanHitung : null;
  // saran untuk masukan yang sama = segar; proyek yang sama tetapi masukan berganti = saran terakhir tetap tampil ("Memperbarui saran…") agar kartu tidak menciut lalu membesar lagi
  const saranSegar = hasilKartuIni && saranHitung && saranHitung.kunci === kunciMasukan ? saranHitung : null;
  const saranIni = saranSegar ?? (hasilKartuIni && saranHitung && saranHitung.untukId === proyekTerakhir?.id ? saranHitung : null);
  const saranMemuat = Boolean(hasilKartuIni?.mentah) && !saranSegar;
  const kesimpulanKartu = saranIni?.kesimpulan ?? hasilKartuIni?.awam?.kesimpulan ?? null;
  const haloGabung = useMemo(() => (halo ?? haloLogistik).filter(h => h.bobot > 0), [halo, haloLogistik]);
  const titikPelabuhan = useMemo(() => titikTetap ?? daftarTemplat().filter(t => t.lokasiBawaan && t.arketipe !== "ruas_jaringan").map(t => ({ id: `tetap-${t.id}`, nama: t.lokasiBawaan!.nama, lon: t.lokasiBawaan!.lon, lat: t.lokasiBawaan!.lat })), [titikTetap]);

  // Usulan sistem (hasil usulkanDariSkenario): dihitung atas permintaan pengguna; penanda di peta, kartu detail, tombol pasang.
  const [usulanDalam, setUsulanDalam] = useState<UsulanProyek[] | null>(null);
  const [usulanPilih, setUsulanPilih] = useState<number | null>(null);
  const [usulanMenghitung, setUsulanMenghitung] = useState(false);
  // Pengusul menilai tiap calon dengan simulasi penuh (sekitar 1–2 detik untuk 5 usulan): tombol berubah menjadi "Menghitung usulan…" dan hitungan baru dimulai SESUDAH paint,
  // jadi keterangan itu benar-benar terlihat sebelum halaman tertahan. Klik ganda diabaikan selama menghitung.
  const batalUsulan = useRef<(() => void) | null>(null);
  useEffect(() => () => { batalUsulan.current?.(); }, []);
  const cariUsulan = useCallback(() => {
    if (!ctx || !scn || batalUsulan.current) return;
    setUsulanMenghitung(true);
    batalUsulan.current = setelahPaint(() => {
      let hasil: UsulanProyek[] = [];
      try { hasil = usulkanDariSkenario(ctx, scn, { n: 5 }); } catch { hasil = []; }
      setUsulanDalam(hasil); setUsulanPilih(null);
      batalUsulan.current = null;
      setUsulanMenghitung(false);
      siar(`Usulan sistem selesai dihitung. ${pesanUsulanAwam(ringkasUsulan(hasil).pesan)}`);
    });
  }, [ctx, scn, siar]);
  const usulanRingkas = useMemo(() => (usulanDalam ? ringkasUsulan(usulanDalam) : null), [usulanDalam]);
  const penandaUsulan = useMemo<PenandaUsulan[] | undefined>(() => usulan ?? usulanDalam?.map((u, i) => ({
    id: String(i), nama: namaUsulan(u),
    lon: u.lokasi.lon, lat: u.lokasi.lat, lon2: u.lokasi.lon2, lat2: u.lokasi.lat2, ikon: cariTemplat(u.templatId)?.ikon, terpilih: i === usulanPilih })), [usulan, usulanDalam, usulanPilih]);
  const pilihUsulan = useCallback((id: string) => { if (onPilihUsulan) onPilihUsulan(id); else setUsulanPilih(Number(id)); }, [onPilihUsulan]);
  const familyRef = useRef(family);
  familyRef.current = family;

  // Pemanasan cache saat idle (potongan kecil, < 50 ms) agar interaksi pertama dan pergantian moda tidak menanggung hitungan dingin.
  useEffect(() => {
    if (!ctx) return;
    const urut = [familyRef.current, ...FAMILIES.filter(f => f !== familyRef.current)];
    const p = panaskan(ctx, urut, { tahunAwal, horizon: HORIZON, moda });
    let batal = false, id: number | undefined, pakaiIdle = false;
    const ric = (window as unknown as { requestIdleCallback?: (f: (d: { timeRemaining(): number }) => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const cic = (window as unknown as { cancelIdleCallback?: (n: number) => void }).cancelIdleCallback;
    const jadwal = () => {
      if (batal) return;
      if (ric) { pakaiIdle = true; id = ric(d => { if (batal) return; const sisa = Math.max(4, Math.min(40, d.timeRemaining())); const lagi = p.langkah(sisa - 2); if (lagi) jadwal(); }, { timeout: 500 }); }
      else { pakaiIdle = false; id = window.setTimeout(() => { if (batal) return; if (p.langkah(10)) jadwal(); }, 30); }
    };
    jadwal();
    return () => { batal = true; if (id !== undefined) { if (pakaiIdle && cic) cic(id); else clearTimeout(id); } };
  }, [ctx, moda, tahunAwal]);

  // Buka pada jenis layanan dengan kesenjangan terbesar di antara yang punya ≥10 fasilitas (alur menit pertama).
  useEffect(() => {
    if (!ctx || awal.current) return;
    awal.current = true;
    let terbaik: Family = "kesehatan", nilai = -1;
    for (const f of FAMILIES) {
      if (ctx.idxKeluarga[f].length < 10 || dataKeluarga(ctx.world)[f].dataKurang) continue;
      const g = keluargaTahun(ctx, [], f, ctx.world.tahunDasar, "motor").gapRataPp ?? -1;
      if (g > nilai) { nilai = g; terbaik = f; }
    }
    setFamily(terbaik);
    setTahun(ctx.world.tahunDasar);
  }, [ctx]);

  useEffect(() => {
    if (!playing || reduksi) return;
    const id = setInterval(() => setTahun(y => {
      if (y >= tahunAwal + HORIZON - 1) { setPlaying(false); return y; }
      return y + 1;
    }), 1100);
    return () => clearInterval(id);
  }, [playing, reduksi, tahunAwal]);

  const idxTahun = Math.min(HORIZON - 1, Math.max(0, tahun - tahunAwal));
  const thSkenario = timeline?.tahun[idxTahun], thDasar = timeline?.dasar[idxTahun];
  const zonaSk = useMemo(() => thSkenario ? hasilZona(thSkenario, family) : new Map(), [thSkenario, family]);
  const zonaDs = useMemo(() => thDasar ? hasilZona(thDasar, family) : new Map(), [thDasar, family]);

  const famRata = useMemo(() => ctx ? keluargaUntukRataRata(ctx.world) : [], [ctx]);
  const dataKel = useMemo(() => ctx ? dataKeluarga(ctx.world) : null, [ctx]);
  const rataSk = useMemo(() => warnaDesa === "rata" ? rataPerZona(thSkenario, famRata) : null, [warnaDesa, thSkenario, famRata]);
  const rataDs = useMemo(() => warnaDesa === "rata" ? rataPerZona(thDasar, famRata) : null, [warnaDesa, thDasar, famRata]);
  // kesenjangan desa menurut dasar warna yang dipilih (jenis layanan terpilih atau rata-rata semua jenis layanan)
  const gapSk = useCallback((id: string) => rataSk ? rataSk.get(id) ?? null : zonaSk.get(id)?.gapPp ?? null, [rataSk, zonaSk]);
  const gapDs = useCallback((id: string) => rataDs ? rataDs.get(id) ?? null : zonaDs.get(id)?.gapPp ?? null, [rataDs, zonaDs]);
  /** Perubahan per desa (poin persentase, positif = kesenjangan turun akibat proyek). */
  const perbaikan = useMemo(() => {
    const r: Record<string, number | null> = {};
    if (!ctx) return r;
    for (const z of ctx.world.zones) {
      const a = gapSk(z.id), b = gapDs(z.id);
      let v = a !== null && b !== null ? b - a : null;
      const m = dariMesin.cakupan.get(z.id);
      if (m !== undefined && (v === null || Math.abs(v) < 0.05)) v = m;
      r[z.id] = v;
    }
    return r;
  }, [ctx, gapSk, gapDs, dariMesin]);
  // Hitungan desa memakai ukuran yang sama dengan yang digambar peta: pola perubahan (|nilai| ≥ 0,05) dan zona pengaruh (bobot > 0).
  const ubah = useMemo(() => {
    let membaik = 0, memburuk = 0, tetap = 0;
    const kena = new Set<string>();
    for (const [id, v] of Object.entries(perbaikan)) {
      if (v === null) continue;
      if (v >= 0.05) { membaik++; kena.add(id); } else if (v <= -0.05) { memburuk++; kena.add(id); } else tetap++;
    }
    for (const h of haloGabung) kena.add(h.zoneId);
    return { membaik, memburuk, tetap, terdampak: kena.size, zonaPengaruh: haloGabung.length };
  }, [perbaikan, haloGabung]);
  // Jumlah desa langsung dari mesin (nDesaBerubah / nDesaDalamZona, angka yang sama dengan kartu keputusan) hanya dipakai bila ringkasannya memang untuk satu-satunya proyek
  // dan untuk tahun yang sedang ditampilkan; selain itu (beberapa proyek, tahun lain, hitungan belum selesai) pita memakai hitungan peta pada tahun tampilan itu.
  const desaMesin = useMemo(() => {
    const d = ringkasanHitung;
    return proyek.length === 1 && d && d.untuk === proyek[0].id && d.desa && d.desa.tahun === tahun ? d.desa : null;
  }, [ringkasanHitung, proyek, tahun]);
  const sorotDesa = useMemo(() => tampilan === "selisih" && desaMesin?.zonaIds && desaMesin.zonaIds.length > 0 ? desaMesin.zonaIds : undefined, [tampilan, desaMesin]);

  const warnaZona = useMemo(() => {
    const w: Record<string, string> = {};
    if (!ctx) return w;
    for (const z of ctx.world.zones) {
      w[z.id] = tampilan === "selisih" ? deltaColor(perbaikan[z.id] ?? null)
        : warnaDesa === "tanpa" ? "#3d4d55" : gapColor(tampilan === "skenario" ? gapSk(z.id) : gapDs(z.id));
    }
    return w;
  }, [ctx, tampilan, warnaDesa, perbaikan, gapSk, gapDs]);
  const keluargaTampil = useMemo(() => modeTitik === "satu" ? [family] : FAMILIES.filter(f => tampilFam.has(f)), [modeTitik, family, tampilFam]);
  const jumlahFas = useMemo(() => Object.fromEntries(FAMILIES.map(f => [f, ctx?.idxKeluarga[f]?.length ?? 0])) as Record<Family, number>, [ctx]);

  const zonaIdx = ctx && zonaId ? ctx.world.zones.findIndex(z => z.id === zonaId) : -1;
  const zona = ctx && zonaIdx >= 0 ? ctx.world.zones[zonaIdx] : undefined;
  const tetangga = useMemo(() => {
    if (!ctx || zonaIdx < 0) return [];
    const dasarDekat = terdekat(ctx.world, zonaIdx, family, moda, 5);
    // fasilitas hasil proyek "bangun" yang sudah beroperasi pada tahun terpilih ikut dalam daftar (konsisten dengan waktu tempuh terdekat di rantai sebab-akibat)
    const z = ctx.world.zones[zonaIdx];
    const baru = proyek.filter(p => p.jenis === "bangun" && p.family === family && typeof p.lon === "number" && typeof p.lat === "number" && mulaiOperasi(p) <= tahun)
      .map(p => ({ menit: waktuTempuhMenit(haversineKm(z.lon, z.lat, p.lon as number, p.lat as number), moda, ASSUMPTIONS) * (ctx.skalaBaru[moda]),
        fas: { id: `proyek:${p.id}`, nama: `${p.nama} (proyek Anda)`, family, lon: p.lon as number, lat: p.lat as number, zoneId: z.id, kapasitas: p.kapasitas, statusKapasitas: "asumsi" as const } }));
    return [...dasarDekat, ...baru].sort((a, b) => a.menit - b.menit || a.fas.id.localeCompare(b.fas.id)).slice(0, 5);
  }, [ctx, zonaIdx, family, moda, proyek, tahun]);

  // Riwayat disimpan juga di ref supaya pintasan papan ketik yang berulang dalam satu putaran render tidak memakai keadaan basi.
  const riwayatRef = useRef(riwayat);
  const setRiw = useCallback((next: Riwayat) => { riwayatRef.current = next; setRiwayat(next); }, []);
  const umumkan = useCallback((teks: string) => { siar(teks); setInfo(teks); }, [siar]);
  const komit = useCallback((next: Project[]) => { const r = riwayatRef.current; setRiw({ lalu: [...r.lalu, r.kini].slice(-50), kini: next, depan: [] }); }, [setRiw]);
  /** Jaring pengaman fokus: bila elemen yang difokus hilang (mis. formulir dilepas), fokus pindah ke panel rincian atau peta, tidak jatuh ke body. */
  const jagaFokus = useCallback((ke?: "peta") => {
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && document.contains(a)) return;
      const kanan = kananRef.current;
      const kananTampak = Boolean(kanan) && getComputedStyle(kanan!).visibility !== "hidden" && getComputedStyle(kanan!).display !== "none";
      // pesan di bawah peta ditutup: fokus kembali ke peta (bukan ke panel rincian); aksi lain: ke panel rincian bila tampak
      const t = ke !== "peta" && kananTampak ? kanan : petaRef.current;
      t?.focus({ preventScroll: true });
    }, 80);
  }, []);
  const tutupTolak = useCallback(() => { setTolak(null); jagaFokus("peta"); }, [jagaFokus]);
  const urungkan = useCallback(() => {
    const r = riwayatRef.current;
    if (!r.lalu.length) { siar("Tidak ada yang dapat dibatalkan."); return; }
    const ke = r.lalu[r.lalu.length - 1];
    const { hilang, muncul } = bedaProyek(r.kini, ke);
    setRiw({ lalu: r.lalu.slice(0, -1), kini: ke, depan: [r.kini, ...r.depan] });
    umumkan(`Dibatalkan: ${hilang.length ? daftarNama(hilang) : muncul.length ? `penghapusan ${daftarNama(muncul)}` : "perubahan terakhir"}. Portofolio kini ${ke.length} proyek.`);
    jagaFokus();
  }, [setRiw, umumkan, siar, jagaFokus]);
  const ulangi = useCallback(() => {
    const r = riwayatRef.current;
    if (!r.depan.length) { siar("Tidak ada yang dapat diulang."); return; }
    const ke = r.depan[0];
    const { hilang, muncul } = bedaProyek(r.kini, ke);
    setRiw({ lalu: [...r.lalu, r.kini], kini: ke, depan: r.depan.slice(1) });
    umumkan(`Diulang: ${muncul.length ? daftarNama(muncul) : hilang.length ? `penghapusan ${daftarNama(hilang)}` : "perubahan berikutnya"}. Portofolio kini ${ke.length} proyek.`);
    jagaFokus();
  }, [setRiw, umumkan, siar, jagaFokus]);

  const bukaRincian = useCallback(() => {
    setKananBuka(true);
    setTimeout(() => {
      const el = kananRef.current;
      if (!el) return;
      el.scrollIntoView({ block: "start", behavior: reduksi ? "auto" : "smooth" });
      el.focus({ preventScroll: true });
    }, 0);
  }, [reduksi]);

  /**
   * Membawa panel rincian ke kartu hasil proyek (ringkasan keputusan dan dampak). Layar lebar: hanya panel yang menggulir (halaman diam);
   * layar sempit: halaman menggulir ke kartu. `fokus`: pindahkan fokus papan ketik ke kartu (tombol "Lihat hasil"); selain itu fokus tidak berpindah.
   */
  const gulirKeHasil = useCallback((fokus: boolean) => {
    const panel = kananRef.current, h = hasilRef.current;
    if (!panel || !h) return;
    const perilaku: ScrollBehavior = reduksi ? "auto" : "smooth";
    if (window.matchMedia(SEMPIT).matches) h.scrollIntoView({ block: "start", behavior: perilaku });
    // kartu hasil paling atas: gulir ke puncak panel (tombol navigasi di atasnya tetap terlihat); kartu di bawah rincian desa: gulir sampai puncak kartu
    else panel.scrollTo({ top: hasilDiAtasRef.current ? 0 : Math.max(0, panel.scrollTop + h.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8), behavior: perilaku });
    if (fokus) h.focus({ preventScroll: true });
  }, [reduksi]);
  const lihatHasil = useCallback(() => { setKananBuka(true); setTimeout(() => gulirKeHasil(true), 0); }, [gulirKeHasil]);
  // Setelah proyek dipasang. Layar lebar: panel rincian otomatis menggulir ke kartu hasil (fokus tidak berpindah). Layar sempit: halaman TIDAK melompat ke kartu;
  // peta dengan lapisan Perubahan, konfirmasi, dan tombol "Lihat hasil" dibawa ke tampilan (tombol itu yang membawa ke kartu).
  useEffect(() => {
    if (!hasilBaru) return;
    const t = setTimeout(() => {
      if (window.matchMedia(SEMPIT).matches) { petaRef.current?.scrollIntoView({ block: "start", behavior: reduksi ? "auto" : "smooth" }); return; }
      gulirKeHasil(false);
    }, 120);
    return () => clearTimeout(t);
  }, [hasilBaru]); // eslint-disable-line react-hooks/exhaustive-deps
  // Hitungan hasil selesai: kartu keputusan dan dampak menggantikan pengganti "Menghitung…". Bila pengguna belum menggulir sendiri, panel (layar lebar) digulirkan ulang
  // ke puncak kartu supaya kartu terlihat utuh, bukan terhenti di tepi bawah panel.
  useEffect(() => {
    if (menghitungHasil || !menungguHasil.current) return;
    menungguHasil.current = false;
    if (window.matchMedia(SEMPIT).matches) return;
    const t = setTimeout(() => gulirKeHasil(false), 0);
    return () => clearTimeout(t);
  }, [menghitungHasil, gulirKeHasil]);
  /** Rincian desa tampil lagi di puncak panel (tombol "Ke rincian desa" saat kartu hasil berada di atas). */
  const keRincianDesa = useCallback(() => {
    setHasilDiAtas(false); menungguHasil.current = false;
    setTimeout(() => { const el = kananRef.current; if (!el) return; el.scrollTo({ top: 0 }); el.focus({ preventScroll: true }); }, 0);
  }, []);

  // Pintasan Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y (juga Cmd): tidak aktif saat mengetik di kolom isian atau saat dialog terbuka.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (document.querySelector("dialog[open]")) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); urungkan(); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); ulangi(); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [urungkan, ulangi]);

  // Tautan "Lihat Panduan lengkap" di panel Rumus/Model memberi tahu lewat peristiwa jendela.
  useEffect(() => {
    const f = () => setDialog("panduan");
    window.addEventListener("rs:buka-panduan", f);
    return () => window.removeEventListener("rs:buka-panduan", f);
  }, []);

  /**
   * `fokus`: pilihan datang dari tabel/daftar/pencarian (bukan klik peta), jadi pindahkan fokus keyboard ke panel hasil.
   * `gulir`: bawa panel hasil ke layar (hanya untuk tabel di bawah halaman). Pencarian desa di atas peta tidak menggulir:
   * pada layar sempit peta tetap terlihat dan rincian dibuka lewat tombol "Lihat rincian" di bawah peta.
   */
  const pilihZona = useCallback((id: string, fokus = false, gulir = fokus) => {
    if (!ctx) return;
    const z = ctx.world.zones.find(x => x.id === id);
    if (!z) return;
    setZonaId(id);
    setKananBuka(true);
    setPetunjukTutup(true);
    // memilih desa = rincian desa kembali ke atas panel (kartu hasil di bawahnya, tombol "Ke hasil proyek" di puncak panel)
    if (hasilDiAtasRef.current) { setHasilDiAtas(false); menungguHasil.current = false; setTimeout(() => kananRef.current?.scrollTo({ top: 0 }), 0); }
    setFocus({ key: `${id}:${Date.now()}`, center: [z.lon, z.lat], zoom: 12.4, pitch: 50 });
    if (fokus) setTimeout(() => {
      const el = kananRef.current;
      if (!el) return;
      const narrow = window.matchMedia(SEMPIT).matches;
      if (!narrow) { el.scrollIntoView({ block: "nearest", behavior: reduksi ? "auto" : "smooth" }); el.focus({ preventScroll: true }); return; }
      if (gulir) { el.scrollIntoView({ block: "nearest", behavior: reduksi ? "auto" : "smooth" }); el.focus({ preventScroll: true }); }
    }, 60);
  }, [ctx, reduksi]);

  /** `dariPeta`: ketukan pada titik fasilitas di peta; peta tetap di tempat (tanpa lompatan halaman), rincian dibuka lewat tombol di bawah peta. */
  const pilihFasilitas = useCallback((id: string, dariPeta = false) => {
    if (!ctx || id.startsWith("proyek:") || id === "draf") return;
    const f = ctx.world.facilities.find(x => x.id === id);
    if (!f) return;
    setFasilitasId(id);
    setFamily(f.family);
    setDraft(d => d && (d.jenis === "kapasitas" || d.jenis === "jam") && d.family === f.family ? { ...d, fasilitasId: id } : d);
    pilihZona(f.zoneId, !dariPeta);
    const dz = ctx.world.zones.find(z => z.id === f.zoneId);
    umumkan(`Membuka desa ${dz?.nama ?? "terkait"} tempat fasilitas “${f.nama}” berada.`);
  }, [ctx, pilihZona, umumkan]);

  const buatDraft = useCallback((z?: typeof zona) => {
    if (!ctx) return;
    const p = FAMILY_PARAMS[family];
    const d: Project = { id: "draf", nama: "", jenis: "bangun", family, lon: z?.lon, lat: z?.lat, kapasitas: p.kapasitasProyek,
      mulai: Math.min(tahunAwal + HORIZON - 1, tahunAwal + 1), tahunBangun: 1, biayaRpMiliar: biayaBawaan({ jenis: "bangun", family, kapasitas: p.kapasitasProyek }) };
    setDraft(d);
    setKananBuka(true); setPetunjukTutup(true);
  }, [ctx, family, tahunAwal]);

  /** Memeriksa proyek terhadap skenario TERBARU (portofolio dan anggaran dari ref, bukan dari render yang mungkin basi). */
  const periksaProyek = (calon: Project): { cek: ProjectCheck; scnBaru: Scenario } | null => {
    if (!ctx || !scn) return null;
    const scnBaru: Scenario = { ...scn, proyek: riwayatRef.current.kini, anggaranTahunanRpMiliar: anggaranRef.current };
    return { cek: cekProyek(ctx, scnBaru, calon), scnBaru };
  };
  /**
   * Bagian bersama semua jalur pemasangan yang LOLOS pemeriksaan: portofolio (riwayat/undo), lapisan Perubahan, dan tahun evaluasi.
   * HUD berpindah ke tahun evaluasi mesin (operasi paling akhir + masa ramp-up), tahun yang sama dengan pratinjau dan tabel dampak.
   */
  const selesaiPasang = (calon: Project, scnBaru: Scenario): number => {
    const semua = [...scnBaru.proyek, calon];
    komit(semua);
    const ke = tahunEvaluasi(ctx!, scnBaru, semua);
    setDraft(null); setMenempatkan(false); setRuasTunda(null);
    setKananBuka(true); setPetunjukTutup(true);
    setPlaying(false); setTahun(ke); setTampilan("selisih");
    setTolak(null); setInfoHasil(true); setHasilBaru(n => n + 1);
    setHasilDiAtas(true); menungguHasil.current = true; // jawaban atas aksi pengguna tampil paling atas di panel rincian: kartu hasil di atas rincian desa
    return ke;
  };
  const pesanTahun = (calon: Project, ke: number) => `${ke === tahun ? `Tahun tetap ${ke}` : `Tahun digeser ke ${ke}`} (tahun evaluasi: mulai berdampak ${mulaiOperasi(calon)}, dampak penuh ${ke}).`;
  const tolakDiPeta = (calon: Project, hasil: TolakHasil, sumber: "peta" | "formulir", ujungDua = false) => {
    setTolak({ sumber, calon, hasil, anggaran: anggaranRef.current, kini: riwayatRef.current.kini, ujungDua });
    siar(`Proyek belum dapat dipasang. ${kalimatTolak(hasil)}`);
    jagaFokus();
  };

  const pasang = (): HasilPasang => {
    if (!draft || !ctx) return { ok: false, alasan: ["Belum ada rancangan proyek yang dapat dipasang."] };
    // Desa proyek: kapasitas/jam mengikuti desa FASILITAS yang diubah; bangun/rute mengikuti desa terdekat dari TITIK proyek.
    // Dalam kedua kasus bukan desa yang kebetulan terpilih di panel; panel dan peta sesudah pemasangan menampilkan desa yang sama.
    const fas = (draft.jenis === "kapasitas" || draft.jenis === "jam") && draft.fasilitasId ? ctx.world.facilities.find(f => f.id === draft.fasilitasId) : undefined;
    let z: Zone | undefined = fas ? ctx.world.zones.find(k => k.id === fas.zoneId) : undefined;
    const lon = fas?.lon ?? draft.lon, lat = fas?.lat ?? draft.lat;
    if (!z && typeof lon === "number" && typeof lat === "number") {
      let terbaik = Infinity;
      for (const kz of ctx.world.zones) { const d = haversineKm(kz.lon, kz.lat, lon, lat); if (d < terbaik) { terbaik = d; z = kz; } }
    }
    z ??= zona;
    const p: Project = { ...draft, id: idProyek(), nama: `${JENIS_LABEL[draft.jenis]} · ${FAMILY_PARAMS[draft.family].label}${z ? ` · ${z.nama}` : ""}` };
    const per = periksaProyek(p);
    if (!per) return { ok: false, alasan: ["Dunia belum dimuat."] };
    if (!per.cek.ok) {
      // jalur cadangan: formulir biasanya sudah menonaktifkan tombol Pasang; bila tetap sampai sini, penolakan tidak boleh diam
      const hasil = susunTolak(ctx, per.scnBaru, p, per.cek);
      tolakDiPeta(p, hasil, "formulir");
      return hasil;
    }
    const ke = selesaiPasang(p, per.scnBaru);
    if (typeof lon === "number" && typeof lat === "number") setFocus({ key: `pasang:${p.id}`, center: [lon, lat], zoom: 12.4, pitch: 50 });
    if (z) setZonaId(z.id);
    setFasilitasId(fas?.id);
    // Tunjukkan perubahannya di peta: lapisan perubahan, jenis layanan proyek, penanda berdenyut berlabel nama.
    setFamily(p.family); setWarnaDesa(w => w === "tanpa" ? "keluarga" : w);
    if (typeof lon === "number" && typeof lat === "number") setPenandaBaru({ key: p.id, nama: p.nama, lon, lat });
    umumkan(`Proyek dipasang${z ? ` di ${z.nama}` : ""}. ${pesanTahun(p, ke)}`);
    // Formulir dilepas setelah pemasangan: fokus pindah ke panel rincian (bukan body); panel lalu menggulir ke kartu hasil.
    setTimeout(() => kananRef.current?.focus({ preventScroll: true }), 0);
    return { ok: true };
  };
  /**
   * Memasang proyek berbasis templat (katalog infrastruktur) lewat jalur yang sama dengan proyek lain: cekProyek, riwayat (undo/redo), anggaran, peta Perubahan.
   * Mengembalikan hasil JUJUR: ditolak (alasan dari mesin, saran anggaran dan tahun mulai) tidak pernah tampil sebagai terpasang. Panel pemanggil menampilkan hasilnya sendiri;
   * pemasangan dari peta (ujung kedua ruas) tidak punya panel, sehingga penolakannya ditampilkan di pita status oleh `tolakDiPeta`.
   */
  const pasangUmum = (calon: Project, ujungDua = false): HasilPasang => {
    if (!ctx || !scn) return { ok: false, alasan: ["Dunia belum dimuat."] };
    const t = templatDariUmum(calon.umum); // templat kustom ikut dibawa proyek: bukan cariTemplat(templatId)
    if (!ujungDua && t?.arketipe === "ruas_jaringan" && calon.umum && calon.umum.lon2 === undefined) {
      setRuasTunda(calon); setMenempatkan(false); setDraft(null);
      if (window.matchMedia(SEMPIT).matches) petaRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
      umumkan("Pilih ujung kedua ruas jalan di peta.");
      return { ok: false, alasan: ["Belum dipasang: tandai ujung kedua ruas jalan di peta (ketuk atau klik peta), lalu proyek dipasang."] };
    }
    const per = periksaProyek(calon);
    if (!per) return { ok: false, alasan: ["Dunia belum dimuat."] };
    if (!per.cek.ok) return susunTolak(ctx, per.scnBaru, calon, per.cek);
    const ke = selesaiPasang(calon, per.scnBaru);
    if (typeof calon.lon === "number" && typeof calon.lat === "number") {
      setPenandaBaru({ key: calon.id, nama: calon.nama, lon: calon.lon, lat: calon.lat });
      setFocus({ key: `umum:${calon.id}`, center: [calon.lon, calon.lat], zoom: 11.6, pitch: 40 });
    }
    umumkan(`Proyek dipasang: ${calon.nama}. ${pesanTahun(calon, ke)}`);
    jagaFokus();
    return { ok: true };
  };
  /** Pemasangan usulan sistem (kartu di panel kiri): penolakan tampil tetap di bawah tombol, lengkap dengan tombol "Naikkan anggaran ... lalu pasang". */
  const pasangUsulan = (u: UsulanProyek, idx: number, calonAda?: Project) => {
    if (!ctx) return;
    const nama = `${cariTemplat(u.templatId)?.label ?? u.templatId}: ${cariTemplat(u.templatId)?.aksi.find(x => x.id === u.aksiId)?.label ?? u.aksiId}`;
    const calon = calonAda ?? usulanKeProject(u, nama);
    const per = periksaProyek(calon);
    if (!per) return;
    if (!per.cek.ok) {
      const hasil = susunTolak(ctx, per.scnBaru, calon, per.cek);
      setTolak({ sumber: "usulan", calon, hasil, anggaran: anggaranRef.current, kini: riwayatRef.current.kini, idx });
      siar(`Usulan belum dapat dipasang. ${kalimatTolak(hasil)}`);
      return;
    }
    const ke = selesaiPasang(calon, per.scnBaru);
    setUsulanPilih(null);
    setPenandaBaru({ key: calon.id, nama: calon.nama, lon: u.lokasi.lon, lat: u.lokasi.lat });
    setFocus({ key: `usulan:${calon.id}`, center: [u.lokasi.lon, u.lokasi.lat], zoom: 12.4, pitch: 50 });
    umumkan(`Usulan dipasang: ${calon.nama}. ${pesanTahun(calon, ke)}`);
    setTimeout(() => kananRef.current?.focus({ preventScroll: true }), 0);
    jagaFokus();
  };
  /** Pemasangan alternatif A/B hasil perbandingan; melewati cekProyek yang sama seperti pemasangan biasa (anggaran, horizon, ID). */
  const pasangAlternatif = (label: "A" | "B", calonAda?: Project) => {
    const pilih = alt[label];
    if (!pilih || !ctx) return;
    const calon: Project = calonAda ?? { ...pilih, id: idProyek(), nama: `Pilihan ${label}` };
    const per = periksaProyek(calon);
    if (!per) return;
    if (!per.cek.ok) {
      const hasil = susunTolak(ctx, per.scnBaru, calon, per.cek);
      setTolak({ sumber: "alternatif", calon, hasil, anggaran: anggaranRef.current, kini: riwayatRef.current.kini, label });
      siar(`Alternatif ${label} belum dapat dipasang. ${kalimatTolak(hasil)}`);
      return;
    }
    const ke = selesaiPasang(calon, per.scnBaru);
    setAlt({});
    umumkan(`Alternatif ${label} dipasang: ${calon.nama}. ${pesanTahun(calon, ke)}`);
    setTimeout(() => kananRef.current?.focus({ preventScroll: true }), 0);
    jagaFokus();
  };
  const simpanAlt = (label: "A" | "B") => {
    if (!draft) return;
    setAlt(a => ({ ...a, [label]: { ...draft, id: `alt-${label}`, nama: `Alternatif ${label}`, alternatif: { grup: "g1", label } } }));
  };
  const hapus = (id: string) => komit(proyek.filter(p => p.id !== id));

  const cariTapak = useCallback((d: Project): SaranTapak[] => {
    if (!ctx || !scn || !timeline) return [];
    const th = timeline.tahun[HORIZON - 1].perKeluarga[d.family].zones;
    const kandidat = [...th].sort((a, b) => (b.permintaan - (b.terlayani ?? 0)) - (a.permintaan - (a.terlayani ?? 0))).slice(0, 60).map(z => z.zoneId);
    return saranTapak(ctx, scn, d.family, d.kapasitas, d.mulai, d.tahunBangun, 5, Math.min(tahunAwal + HORIZON - 1, d.mulai + d.tahunBangun + ASSUMPTIONS.rampTahun), kandidat);
  }, [ctx, scn, timeline, tahunAwal]);

  const fasilitasDekat = useMemo(() => {
    if (!ctx || !draft) return [];
    const dekat = zonaIdx >= 0 ? terdekat(ctx.world, zonaIdx, draft.family, moda, 12).map(t => t.fas) : ctx.world.facilities.filter(f => f.family === draft.family).slice(0, 12);
    const pilih = draft.fasilitasId ? ctx.world.facilities.find(f => f.id === draft.fasilitasId) : undefined;
    return pilih && !dekat.some(f => f.id === pilih.id) ? [pilih, ...dekat] : dekat;
  }, [ctx, draft, zonaIdx, moda]);

  // Tabel ringkas per proyek: manfaat marginal dan interaksi pasangan (F9, F14).
  const rincian = useMemo(() => {
    if (!ctx || !scn || !proyek.length) return { baris: [], interaksi: [] as { a: Project; b: Project; nilai: number; mandiri: number }[] };
    const th = tahunAwal + HORIZON - 1;
    const baris = proyek.map(p => ({ p, marginal: manfaat(ctx, moda, proyek, proyek.filter(x => x.id !== p.id), p.family, th).dTerlayani }));
    const pasangan: { a: Project; b: Project; nilai: number; mandiri: number }[] = [];
    for (let i = 0; i < proyek.length; i++) for (let j = i + 1; j < proyek.length; j++) {
      if (proyek[i].family !== proyek[j].family) continue;
      const r = interaksi(ctx, moda, proyek[i], proyek[j], th);
      pasangan.push({ a: proyek[i], b: proyek[j], nilai: r.interaksi, mandiri: r.mandiriP + r.mandiriQ });
    }
    return { baris, interaksi: pasangan };
  }, [ctx, scn, proyek, moda, tahunAwal]);

  const fasTerpilih = ctx && fasilitasId ? ctx.world.facilities.find(f => f.id === fasilitasId) : undefined;
  const prakiraan = useMemo(() => {
    if (!ctx || !artefak || !fasTerpilih) return null;
    try { return prakiraanFasilitas(ctx, proyek, fasTerpilih.family, tahun, moda, fasTerpilih.id, artefak); } catch { return null; }
  }, [ctx, artefak, fasTerpilih, proyek, tahun, moda]);

  const adaDraft = Boolean(draft);
  useEffect(() => {
    kananRef.current?.scrollTo({ top: 0 });
    // Layar sempit: panel kanan berada di bawah peta; bawa ke tampilan agar formulir proyek tidak tersembunyi.
    if (adaDraft && typeof window !== "undefined" && window.matchMedia("(max-width: 960px)").matches)
      kananRef.current?.scrollIntoView({ block: "start", behavior: reduksi ? "auto" : "smooth" });
    if (adaDraft) kananRef.current?.focus({ preventScroll: true });
  }, [adaDraft, fasilitasId, zonaId]); // eslint-disable-line react-hooks/exhaustive-deps

  const banding = useMemo(() => ctx && scn && alt.A && alt.B ? bandingkanAlternatif(ctx, scn, [alt.A], [alt.B], tol) : null, [ctx, scn, alt, tol]);
  // Kesimpulan perbandingan A/B dibacakan lewat pengumuman tunggal, hanya ketika kalimatnya berubah (setelah pengguna menyimpan A/B); judul hasilnya sendiri tidak live.
  const kalimatBanding = banding ? kalimatKesimpulanBanding(banding) : "";
  const bandingDiumumkan = useRef("");
  useEffect(() => {
    if (!kalimatBanding) { bandingDiumumkan.current = ""; return; }
    if (bandingDiumumkan.current === kalimatBanding) return;
    bandingDiumumkan.current = kalimatBanding;
    siar(`Perbandingan A dan B: ${kalimatBanding}`);
  }, [kalimatBanding, siar]);

  // Ringkasan satu tahun untuk pembaca layar: KPI, peringatan anggaran, dan peristiwa tahun itu. Peristiwa hanya dibacakan di sini (daftar peristiwa di lini masa tidak live).
  const ringkasTeks = useMemo(() => {
    const th = timeline?.tahun[Math.min(HORIZON - 1, Math.max(0, tahun - tahunAwal))];
    if (!th || !ctx) return "";
    const g = th.perKeluarga[family].gapRataPp;
    const lampau = timeline!.tahun.flatMap((t, k) => t.anggaran.layak ? [] : [tahunAwal + k]);
    const kejadian = peristiwaTahun(ctx, proyek, tahun);
    return `Tahun ${tahun}. ${FAMILY_PARAMS[family].label}: kesenjangan rata-rata ${g === null ? "tidak tersedia" : `${nf1.format(g)} poin persentase`}. Anggaran terpakai ${rp(th.anggaran.terpakai)} dari ${rp(th.anggaran.batas)}.`
      + (lampau.length ? ` Peringatan: anggaran terlampaui pada ${lampau.join(", ")}.` : "")
      + (kejadian.length ? ` Peristiwa: ${kejadian.join(" ")}` : "");
  }, [timeline, tahun, tahunAwal, family, ctx, proyek]);
  // Penyusun siaran: pesan aksi (mis. "Proyek dipasang") dan ringkasan tahun yang ikut berubah digabung menjadi SATU pembaruan, ditunda sebentar agar tidak berulang
  // saat penggeser tahun diseret. Saat animasi Putar berjalan tidak ada pengumuman per tahun: ringkasan hanya tiap 5 tahun, dan sekali lagi saat berhenti.
  useEffect(() => {
    const adaAksi = aksi.n !== aksiDiumumkan.current;
    if (playing && !adaAksi) return; // saat Putar berjalan: tanpa pengumuman per tahun (lihat efek berikutnya)
    const t = setTimeout(() => {
      const bagian: string[] = [];
      if (aksi.n !== aksiDiumumkan.current) { bagian.push(aksi.teks); aksiDiumumkan.current = aksi.n; }
      if (!playing && ringkasTeks && ringkasTeks !== ringkasTerakhir.current) { bagian.push(ringkasTeks); ringkasTerakhir.current = ringkasTeks; }
      if (bagian.length) setSiaran(s => ({ teks: bagian.join(" "), n: s.n + 1 }));
    }, adaAksi ? 250 : 700);
    return () => clearTimeout(t);
  }, [aksi, ringkasTeks, playing]);
  useEffect(() => {
    if (!playing || !ringkasTeks) return;
    if ((tahun - tahunAwal) % 5 === 0 && tahun !== tahunAwal && ringkasTeks !== ringkasTerakhir.current) {
      ringkasTerakhir.current = ringkasTeks;
      setSiaran(s => ({ teks: ringkasTeks, n: s.n + 1 }));
    }
  }, [playing, tahun, tahunAwal, ringkasTeks]);
  const opsiDesa = useMemo(() => ctx ? ctx.world.zones.map(z => ({ id: z.id, nama: z.nama, kecamatan: z.kecamatan })) : [], [ctx]);

  /** Pintasan lompat (pembaca layar dan papan ketik): urutan DOM di layar sempit tidak sama dengan urutan tampilan, jadi tersedia tautan langsung ke bagian utama. */
  const lompat = (ke: "peta" | "hasil" | "kendali") => {
    if (ke === "peta") { const kanvas = petaRef.current?.querySelector<HTMLElement>("canvas"); (kanvas ?? petaRef.current)?.focus(); return; }
    if (ke === "kendali") { setKiriBuka(true); setTimeout(() => kiriRef.current?.focus(), 0); return; }
    setKananBuka(true);
    setTimeout(() => { if (hasilRef.current) gulirKeHasil(true); else kananRef.current?.focus(); }, 0);
  };

  if (muat.status !== "siap") {
    return <section className="rs" data-testid="ruang-simulasi" aria-busy={muat.status === "memuat"}>
      <div className="rs-status" role={muat.status === "gagal" ? "alert" : "status"}>
        {muat.status === "memuat" ? "Memuat dunia Kendal (desa dan fasilitas)…" : <>
          <strong>Dunia permainan belum dapat dimuat.</strong> <span>{muat.pesan}</span>
          <button type="button" onClick={() => setPercobaan(n => n + 1)}>Coba lagi</button></>}
      </div>
    </section>;
  }
  const w = ctx!.world, p = FAMILY_PARAMS[family];
  const fy = thSkenario!.perKeluarga[family], fd = thDasar!.perKeluarga[family];
  const cakupanPersen = fy.permintaanTotal > 0 ? 100 * fy.terlayaniTotal / fy.permintaanTotal : null;
  // jenis layanan berdata kurang (ambang dari mesin/dunia.ts) membuat rata-rata menyesatkan: dikeluarkan dari rata-rata dan diberi penanda di daftar
  const keluargaRata = famRata;
  const gapRataSemua = keluargaRata.map(f => thSkenario!.perKeluarga[f].gapRataPp).filter((v): v is number => v !== null);
  const total = gapRataSemua.reduce((s, v) => s + v, 0) / Math.max(1, gapRataSemua.length);
  const belanjaLokal = thSkenario!.belanja.belanjaKeluarga + thSkenario!.belanja.belanjaLokalOperasiRpMiliar;
  const peristiwa = peristiwaTahun(ctx!, proyek, tahun);
  const gapSelisih = fd.gapRataPp !== null && fy.gapRataPp !== null ? fd.gapRataPp - fy.gapRataPp : null;
  const tahunLampau = timeline!.tahun.flatMap((t, k) => t.anggaran.layak ? [] : [tahunAwal + k]);
  const urutZona = [...fy.zones].sort((a, b) => (b.gapPp ?? -1) - (a.gapPp ?? -1) || b.permintaan - a.permintaan).slice(0, 40);
  const zonaNama = (id: string) => w.zones.find(z => z.id === id);

  const akhirTahun = tahunAwal + HORIZON - 1;
  const ringkasUbahMode = proyek.length > 0 && tampilan === "selisih";
  const urutKeluarga = FAMILIES;
  // Penjelasan label KPI: tooltip untuk penunjuk tetikus, dan teks tersembunyi visual supaya pembaca layar (dan papan ketik) ikut membacanya.
  const kpi = (label: string, title?: string) => <span title={title}>{label}{title && <span className="rs-sr">. {title}</span>}</span>;
  // Pengaturan skenario (moda dan anggaran): di bilah atas pada layar lebar; pada layar sempit dirender di bawah aksi peta agar peta, petunjuk, dan tombol + Proyek tetap di layar pertama.
  const setelanKendali = <div className="rs-setelan" role="group" aria-label="Pengaturan skenario" data-testid="pengaturan">
    <div className="rs-fld rs-fld-moda">
      <label htmlFor={`${idKendali}-moda`}>Moda perjalanan</label>
      <select id={`${idKendali}-moda`} value={moda} aria-describedby={`${idKendali}-moda-k`} title={BANTU_MODA} onChange={e => setModa(e.target.value as Mode)}>
        {MODES.map(m => <option key={m} value={m}>{MODA_LABEL[m]}{w.waktu?.[m] ? "" : " (garis lurus)"}</option>)}
      </select>
      <span id={`${idKendali}-moda-k`} className="rs-sr">{BANTU_MODA}</span>
    </div>
    <div className="rs-fld rs-fld-ang">
      <label htmlFor={`${idKendali}-ang`}>Anggaran per tahun (Rp miliar)</label>
      <KolomAngka id={`${idKendali}-ang`} min={1} step={1} value={anggaran} aria-describedby={`${idKendali}-ang-k`} title={BANTU_ANGGARAN} onUbah={aturAnggaran} />
      <span id={`${idKendali}-ang-k`} className="rs-sr">{BANTU_ANGGARAN}</span>
    </div>
  </div>;
  // Tahun evaluasi tunggal: tahun di HUD, pita status, pratinjau, dan tabel dampak. Bila proyek baru mulai berdampak di tahun lain, ditulis eksplisit.
  const mulaiBerdampak = proyek.length ? Math.max(...proyek.map(mulaiOperasi)) : null;
  const catatTahun = mulaiBerdampak !== null && tahun < mulaiBerdampak ? `mulai berdampak ${mulaiBerdampak}` : "tahun yang dinilai";
  const namaPerubahan = proyek.length === 1 ? proyek[0].nama : `${proyek.length} proyek`;
  /** Kalimat jumlah desa di pita: angka mesin (sama dengan kartu keputusan dan tanda di peta) bila tersedia, selain itu hitungan peta pada tahun tampilan. */
  const kalimatDesaStrip = desaMesin
    ? ((desaMesin.berubah ?? desaMesin.dalamZona) === 0 ? "tidak ada desa yang berubah"
      : `${nf0.format(desaMesin.berubah ?? desaMesin.dalamZona)} desa terdampak${desaMesin.berubah === null ? " (dalam zona pengaruh)" : desaMesin.memburuk ? ` (warga terlayani berkurang di ${nf0.format(desaMesin.memburuk)})` : ""}`)
    : ubah.terdampak === 0 ? `belum ada desa yang berubah pada ${p.label.toLowerCase()}`
      : `${nf0.format(ubah.terdampak)} desa terdampak (${nf0.format(ubah.membaik)} membaik${ubah.memburuk ? `, ${nf0.format(ubah.memburuk)} memburuk` : ""}${ubah.zonaPengaruh ? `, ${nf0.format(ubah.zonaPengaruh)} dalam zona pengaruh` : ""})`;
  const tolakStrip = tolakAktif && (tolakAktif.sumber === "peta" || tolakAktif.sumber === "formulir") ? tolakAktif : null;
  /** Mencoba lagi pemasangan yang ditolak setelah anggaran dinaikkan; bila masih ditolak, pesan penolakan baru tampil (tidak pernah diam). */
  const gunaUlangTolak = (t: Tolak) => {
    if (t.sumber === "formulir") { pasang(); return; }
    const h = pasangUmum(t.calon, true);
    if (!h.ok) tolakDiPeta(t.calon, h, "peta", true);
  };
  const adaAwasAnggaran = tahunLampau.length > 0;
  const adaHasil = !draft && (menghitungHasil || Boolean(ringkasan || dampakView));
  // Panel rincian terdiri atas dua blok bernama (kunci tetap, jadi tidak dipasang ulang saat urutannya berganti): rincian desa dan kartu hasil proyek.
  // Sesaat sesudah proyek dipasang kartu hasil berada di atas; memilih desa mengembalikan rincian desa ke atas.
  const blokDesa = zona
    ? <Fragment key="desa">
      {fasTerpilih && <KartuFasilitas fas={fasTerpilih} tahun={tahun} prakiraan={prakiraan} adaModel={Boolean(artefak)} onTutup={() => setFasilitasId(undefined)} />}
      <PanelZona zona={zona} family={family} mode={moda} tahun={tahun} skenario={zonaSk.get(zona.id)} dasar={zonaDs.get(zona.id)}
        tetangga={tetangga} onPasang={() => buatDraft(zona)} onFasilitas={id => pilihFasilitas(id)}
        onDesaTerburuk={urutZona[0] ? () => pilihZona(urutZona[0].zoneId, true) : undefined} /></Fragment>
    : <div key="mulai" className="rs-mulai"><h3>Mulai dari peta</h3>
      <p>Warna desa menunjukkan kesenjangan layanan {p.label.toLowerCase()}: persentase warga yang belum terlayani (merah = kesenjangan besar). Klik desa merah untuk melihat penyebab, lalu pasang proyek dan putar waktu.</p>
      <p className="rs-peringatan">Penduduk berstatus estimasi; kapasitas dan parameter berstatus asumsi. Ini ruang uji sebab-akibat, bukan prediksi resmi.</p></div>;
  // titik sempit dan catatan perhitungan: di dalam lipatan "Rincian teknis" pada tampilan awam kartu; di bawah kartu bila kartu memakai tampilan teknis lama
  const catatanHitung = ringkasan ? <>
    {ringkasan.titikSempit && <p className="rs-ok" data-testid="titik-sempit">{ringkasan.titikSempit}</p>}
    {ringkasan.catatan.slice(0, 3).map(c => <p key={c} className="rs-ok"><small>{awamkan(c)}</small></p>)}
    {ringkasan.catatan.length > 3 && <details className="rsc-detail" data-testid="catatan-lain">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Catatan lain dari perhitungan ({ringkasan.catatan.length - 3})</summary>
      {ringkasan.catatan.slice(3).map(c => <p key={c} className="rs-ok"><small>{awamkan(c)}</small></p>)}
    </details>}
  </> : null;
  const blokHasil = adaHasil ? <div key="hasil" className="rs-hasil" id="rs-hasil" ref={hasilRef} tabIndex={-1} role="region" aria-label="Hasil proyek: ringkasan keputusan dan dampak" data-testid="hasil-proyek">
    {menghitungHasil && <p className="rs-menghitung" data-testid="hasil-menghitung" aria-busy="true">Menghitung hasil proyek: keputusan dan dampak…</p>}
    {!menghitungHasil && ringkasan && proyekTerakhir && <section className="rs-keputusan" data-testid="keputusan-proyek" aria-label={`Keputusan untuk proyek ${proyekTerakhir.nama}`}>
      <KartuKeputusan k={ringkasan.keputusan} judul={`Ringkasan keputusan: ${proyekTerakhir.nama}`}
        awam={kesimpulanKartu ? {
          kesimpulan: kesimpulanKartu,
          makro: <PanelMakro makro={hasilKartuIni?.awam?.makro ?? null} jenisProyekLabel={templatDariUmum(proyekTerakhir.umum)?.label} />,
          dampak: <PanelDampakDaerah dampak={hasilKartuIni?.awam?.dampak ?? null} jenisProyekLabel={templatDariUmum(proyekTerakhir.umum)?.label} />,
          saran: <PanelSaranLayak saran={saranIni?.saran ?? null} memuat={saranMemuat} kunci={proyekTerakhir.id} />,
          rincianTambahan: catatanHitung,
        } : undefined} />
      {!kesimpulanKartu && catatanHitung}
      <ApaYangDiputuskan />
    </section>}
    {!menghitungHasil && dampakView && <details className="rsc-detail rs-dampak-lipat" data-testid="dampak-turunan-lipat">
      <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> Dampak turunan: dengan vs tanpa proyek (rincian)</summary>
      <DampakTurunan data={dampakView} tahunAcuan={tahun} />
    </details>}
  </div> : null;
  return <section className="rs" aria-labelledby="rs-judul" data-testid="ruang-simulasi">
    <h1 id="rs-judul" className="rs-sr">Ruang simulasi Kendal</h1>
    {/* Satu-satunya wilayah pengumuman (aria-live): pesan aksi dan ringkasan tahun digabung; tidak ada wilayah live lain di halaman ini. */}
    <p className="rs-sr" role="status" aria-live="polite" aria-atomic="true" data-testid="pengumuman">{siaran.teks + (siaran.n % 2 ? "\u200B" : "")}</p>
    <nav className="rs-lompat" aria-label="Lompat ke bagian" data-testid="lompat">
      <button type="button" onClick={() => lompat("peta")} data-testid="lompat-peta">Lompat ke peta</button>
      <button type="button" onClick={() => lompat("hasil")} data-testid="lompat-hasil">Lompat ke hasil</button>
      <button type="button" onClick={() => lompat("kendali")} data-testid="lompat-kendali">Lompat ke kendali</button>
    </nav>
    <div className="rs-stage" ref={panggungRef}>
      <div className="rs-atas">
        <div className="rs-alat-panel" role="toolbar" aria-label="Tampilkan atau sembunyikan panel" data-testid="bilah-panel">
          <button type="button" className="rs-alat" aria-expanded={kiriBuka} aria-controls="rs-kiri" aria-label="Panel kendali" data-testid="toggle-kiri"
            title={kiriBuka ? "Sembunyikan panel kendali" : "Tampilkan panel kendali"} onClick={() => setKiriBuka(v => !v)}>
            <PanelLeft size={16} aria-hidden="true" /><span>Kendali</span></button>
          <button type="button" className="rs-alat" aria-expanded={kananBuka} aria-controls="rs-kanan" aria-label="Panel rincian" data-testid="toggle-kanan"
            title={kananBuka ? "Sembunyikan panel rincian" : "Tampilkan panel rincian"} onClick={() => { const buka = !kananBuka; setKananBuka(buka); setPetunjukTutup(true); if (buka && window.matchMedia(SEMPIT).matches) bukaRincian(); }}>
            <PanelRight size={16} aria-hidden="true" /><span>Rincian</span></button>
        </div>
        <div className="rs-cari" data-testid="cari-desa"><PemilihDesa zonas={opsiDesa} value={zonaId ?? null} onPilih={id => pilihZona(id, true, false)} label="Cari desa" /></div>
        {/* Moda dan anggaran selalu terlihat di bilah atas (tidak lagi di dasar panel kiri yang harus digulir); di layar sempit pindah ke bawah baris aksi peta. */}
        {!sempit && setelanKendali}
        <div className="rs-dok-wadah">
          <div className="rs-alat-dok" role="toolbar" aria-label="Dokumentasi" data-testid="bilah-dokumentasi">
            <button type="button" className="rs-alat" data-testid="btn-rumus" onClick={() => setDialog("rumus")}><BookOpen size={16} aria-hidden="true" /><span>Rumus</span></button>
            <button type="button" className="rs-alat" data-testid="btn-model" onClick={() => setDialog("model")}><Cpu size={16} aria-hidden="true" /><span className="rs-nama-model"><span className="rs-kartu">Kartu </span>model</span></button>
            <button type="button" className="rs-alat" data-testid="btn-panduan" aria-label="Panduan" title="Panduan: cara bermain, arti warna, istilah" onClick={() => setDialog("panduan")}><CircleHelp size={16} aria-hidden="true" /><span className="rs-alat-teks">Panduan</span></button>
          </div>
          {/* Catatan kejujuran data: selalu terlihat di bilah atas; kalimat lengkapnya dibacakan pembaca layar dan ada di kartu awal panel rincian. */}
          <p className="rs-asumsi" role="note"><b>Asumsi ilustratif</b> · bukan prediksi resmi<span className="rs-sr"> — penduduk berstatus estimasi, kapasitas dan parameter berstatus asumsi; ruang uji sebab-akibat.</span></p>
        </div>
        <div className="rs-kpi" role="group" aria-label="Ringkasan tahun berjalan (angka berstatus asumsi atau estimasi, bukan data teramati)" data-testid="hud-kpi" data-lain={kpiLain ? "buka" : "tutup"}>
          <div className="rs-k-tahun">{kpi("Tahun evaluasi", "Tahun yang dinilai di seluruh tampilan: angka ini, peta, pita status, dan tabel dampak")}<b>{tahun}</b><small className="rs-k-batas">{catatTahun}</small></div>
          <div className="rs-k-anggaran">{kpi(`Anggaran ${tahun}`)}<b className={thSkenario!.anggaran.layak ? "" : "lebih"}>{rp(thSkenario!.anggaran.terpakai)}</b>
            {!thSkenario!.anggaran.layak ? <small className="turun rs-k-awas" title={`Pengeluaran proyek melebihi batas anggaran tahun ini (${rp(thSkenario!.anggaran.batas)})`}>⚠ Melebihi batas</small>
              : tahunLampau.length > 0 ? <small className="turun rs-k-awas" title={`Anggaran terlampaui pada ${tahunLampau.join(", ")}. Batas tahun ini ${rp(thSkenario!.anggaran.batas)}`}>⚠ Terlampaui {tahunLampau.length === 1 ? tahunLampau[0] : `${tahunLampau.length} tahun`}</small>
                : <small className="rs-k-batas">dari {rp(thSkenario!.anggaran.batas)}</small>}</div>
          <div className="rs-k-layani"><span>Terlayani<span className="rs-k-kel"> · {p.label}</span></span><b>{cakupanPersen === null ? "—" : `${nf0.format(cakupanPersen)}%`}</b></div>
          <div className="rs-k-gap">{kpi("Kesenjangan rata-rata", "Persentase warga yang belum terlayani, dihitung dalam poin persentase; makin kecil makin baik")}<b>{fy.gapRataPp === null ? "—" : <>{nf1.format(fy.gapRataPp)} <Poin /></>}</b>
            {gapSelisih !== null && Math.abs(gapSelisih) >= 0.05 ? <small className={gapSelisih >= 0 ? "naik" : "turun"}>{gapSelisih >= 0 ? "−" : "+"}{nf1.format(Math.abs(gapSelisih))}<span className="rs-sr"> poin persentase</span><span className="rs-d-p"> vs tanpa proyek</span></small>
              : <small className="rs-k-batas">belum terlayani</small>}</div>
          <div className="rs-k-belanja">{kpi("Belanja lokal tahun ini")}<b>{rp(belanjaLokal)}</b>
            {belanjaLokal < 0 && <small className="rs-k-awas" title="Negatif: warga kehilangan penghematan saat fasilitas ditutup">negatif: penghematan hilang</small>}</div>
          <div className="rs-k-rata">{kpi(`Rata-rata ${keluargaRata.length} jenis layanan`, "Hanya jenis layanan yang datanya cukup; jenis layanan bertanda data kurang tidak dihitung")}<b>{nf1.format(total)} <Poin /></b></div>
          <button type="button" className="rs-kpi-lain" aria-expanded={kpiLain} aria-label={kpiLain ? "Sembunyikan angka lainnya" : "Tampilkan angka lainnya: tahun, belanja lokal, rata-rata jenis layanan"} onClick={() => setKpiLain(v => !v)}><ChevronDown size={18} aria-hidden="true" /></button>
        </div>
      </div>

      <div className="rs-ruang" data-kiri={kiriBuka ? "buka" : "tutup"} data-kanan={kananBuka ? "buka" : "tutup"}>
        <aside className="rs-kiri rs-kaca" id="rs-kiri" aria-label="Kendali permainan" data-buka={kiriBuka} ref={kiriRef} tabIndex={-1}>
          <div className="rs-tombol rs-aksi">
            <button type="button" onClick={() => { setDraft(null); buatDraft(zona); }} className="rs-primer">+ Proyek</button>
            <button type="button" className="rs-riw" aria-label="Urungkan" title="Urungkan (Ctrl+Z)" aria-keyshortcuts="Control+Z Meta+Z" onClick={urungkan} aria-disabled={!riwayat.lalu.length}><Undo2 size={15} aria-hidden="true" /><span>Urungkan</span></button>
            <button type="button" className="rs-riw" aria-label="Ulangi" title="Ulangi (Ctrl+Shift+Z atau Ctrl+Y)" aria-keyshortcuts="Control+Shift+Z Control+Y Meta+Shift+Z" onClick={ulangi} aria-disabled={!riwayat.depan.length}><Redo2 size={15} aria-hidden="true" /><span>Ulangi</span></button>
          </div>
          <h3 id="rs-judul-keluarga">Jenis layanan <small>kesenjangan, poin persentase</small></h3>
          <ul className="rs-keluarga" aria-labelledby="rs-judul-keluarga" data-testid="daftar-keluarga">
            {urutKeluarga.map(f => {
              const g = thSkenario!.perKeluarga[f].gapRataPp;
              return <li key={f}><button type="button" aria-pressed={f === family} className={f === family ? "on" : ""} onClick={() => setFamily(f)}>
                <i style={{ background: FAMILY_COLOR[f] }} aria-hidden="true" /><span>{FAMILY_PARAMS[f].label}{dataKel?.[f].dataKurang && <em className="rs-kurang" title={dataKel[f].alasan ?? "data kurang"}>data kurang</em>}</span>
                <b style={{ color: gapTeks(g) }}>{g === null ? "—" : nf0.format(g)}</b></button></li>;
            })}
          </ul>
          <p className="rs-ok rs-hint">Dibuka pada jenis layanan dengan kesenjangan terbesar yang punya ≥10 fasilitas. Jenis layanan berfasilitas sedikit (mis. kebencanaan) tampak sangat merah karena jangkauannya terbatas.</p>
          <p className="rs-ok rs-hint rs-hint-set" data-testid="bantu-pengaturan">Pengaturan di bilah atas: <b>Moda perjalanan</b> menentukan waktu tempuh warga ke fasilitas; <b>Anggaran per tahun</b> adalah batas dana semua proyek dalam satu tahun, dan proyek yang melampauinya ditolak.</p>
          <h3 id="rs-judul-usulan">Usulan sistem</h3>
          <div className="rs-usulan-wadah" data-testid="usulan-sistem" aria-labelledby="rs-judul-usulan" role="group">
            <button type="button" className="rs-sekunder" onClick={cariUsulan} disabled={usulanMenghitung} aria-busy={usulanMenghitung} data-testid="cari-usulan">{usulanMenghitung ? "Menghitung usulan…" : usulanDalam ? "Hitung ulang usulan" : "Cari usulan proyek"}</button>
            {usulanMenghitung && <p className="rs-ok rs-usulan-tunggu" data-testid="usulan-menghitung">Setiap calon dinilai dengan simulasi penuh, sekitar 1–2 detik. Halaman tertahan sebentar sampai selesai.</p>}
            {usulanRingkas && !usulanMenghitung && <p className="rs-ok rs-usulan-pesan" data-testid="usulan-pesan" data-layak={usulanRingkas.jumlahLayak} data-pratinjau={usulanRingkas.pratinjau ? "ya" : "tidak"}>{pesanUsulanAwam(usulanRingkas.pesan)}</p>}
            {usulanDalam && usulanDalam.length > 0 && <ul>
              {usulanDalam.map((u, i) => <li key={i}><button type="button" aria-pressed={usulanPilih === i} onClick={() => setUsulanPilih(usulanPilih === i ? null : i)}>
                <b>{i + 1}.</b> <span>{namaUsulan(u)}{u.pratinjau ? " (pratinjau)" : ""}</span></button></li>)}
            </ul>}
            {usulanDalam && usulanPilih !== null && usulanDalam[usulanPilih] && (() => {
              const u = usulanDalam[usulanPilih];
              const pel = tampilanPeluang(u), pra = labelPratinjau(u), impas = barisBiayaImpas(u.biayaImpas);
              return <div className="rs-usulan-kartu" data-testid="kartu-usulan" data-rekomendasi={u.rekomendasi} data-pratinjau={pra ? "ya" : "tidak"}>
                <b>{cariTemplat(u.templatId)?.label} · {rp(u.biayaMiliar)} ({u.statusBiaya})</b>
                <p>Mulai {u.tahunMulai}, konstruksi {u.durasiTahun} tahun. Rasio manfaat-biaya {nf1.format(u.rasioManfaatBiaya.p50)} (rentang wajar 80% skenario: {nf1.format(u.rasioManfaatBiaya.p10)} sampai {nf1.format(u.rasioManfaatBiaya.p90)}), dinilai selama umur ekonomis aset; berstatus asumsi. Di atas 1 berarti manfaat melebihi biaya.</p>
                <p data-testid="usulan-peluang">Peluang manfaat ≥ biaya {kalimatPeluang(pel)}.</p>
                {pra && <p className="rs-peringatan" role="note" data-testid="usulan-pratinjau">{pra}</p>}
                {impas && <p data-testid="usulan-biaya-impas" data-keadaan={impas.keadaan}><b>{impas.label}</b>{impas.labelDalamKalimat ? " " : ": "}{impas.teks}{impas.bersyarat ? <span className="rsc-impas-bersyarat" data-testid="usulan-impas-bersyarat">{impas.bersyarat}</span> : null}</p>}
                <ul>{u.alasan.slice(0, 3).map(a => <li key={a}>{idAngka(a)}</li>)}</ul>
                {!u.taatAnggaran && <p className="rs-k-awas">Melebihi anggaran tahunan pada sebagian tahun.</p>}
                <button type="button" className="rs-primer" onClick={() => pasangUsulan(u, usulanPilih)} data-testid="pasang-usulan">Pasang usulan</button>
                {tolakAktif?.sumber === "usulan" && tolakAktif.idx === usulanPilih && <PesanTolak idt="usulan" t={tolakAktif.hasil}
                  onNaik={() => { aturAnggaran(tolakAktif.hasil.saranAnggaranMiliar!); pasangUsulan(u, usulanPilih, tolakAktif.calon); }}
                  onGeser={() => pasangUsulan(u, usulanPilih, { ...tolakAktif.calon, mulai: tolakAktif.hasil.saranMulaiTahun! })}
                  onTutup={tutupTolak} />}
              </div>;
            })()}
          </div>
          <h3 id="rs-judul-porto" tabIndex={-1} ref={portoRef}>Portofolio ({proyek.length})</h3>
          {proyek.length === 0 ? <p className="rs-ok">Belum ada proyek. Pilih desa merah di peta lalu pasang proyek.</p> : <ul className="rs-porto" data-testid="portofolio">
            {rincian.baris.map(({ p: pr, marginal }) => <li key={pr.id}>
              <span><b>{pr.nama}</b><small>{pr.mulai}–{pr.mulai + pr.tahunBangun} · {rp(pr.biayaRpMiliar)} · {marginal >= 0 ? "+" : ""}{nf0.format(marginal)} warga terlayani (tambahan marginal)</small></span>
              <button type="button" className="rs-ikon" aria-label={`Hapus ${pr.nama}`} onClick={() => { hapus(pr.id); siar(`Proyek dihapus: ${pr.nama}. Ctrl+Z membatalkan.`); setTimeout(() => portoRef.current?.focus({ preventScroll: true }), 0); }}><Trash2 size={14} aria-hidden="true" /></button>
            </li>)}
            {rincian.interaksi.map(i => <li key={i.a.id + i.b.id} className="rs-interaksi">
              <small>Interaksi {i.a.nama.split(" · ").pop()} + {i.b.nama.split(" · ").pop()}: <b className={i.nilai < -0.5 ? "turun" : i.nilai > 0.5 ? "naik" : ""}>{nf0.format(i.nilai)} warga</b> ({i.nilai < -0.5 ? "tumpang tindih" : i.nilai > 0.5 ? "saling menguatkan" : "independen"})</small>
            </li>)}
          </ul>}
        </aside>

        <div className="rs-tengah">
          <div className="rs-peta-bungkus">
          <div className="rs-peta" ref={petaRef} data-testid="rs-peta" tabIndex={-1}>
            <PetaSimulasi warnaZona={warnaZona} zonaTerpilih={zonaId} fasilitas={w.facilities} proyek={proyek} draft={draft} keluargaTampil={keluargaTampil}
              selisihZona={tampilan === "selisih" ? perbaikan : undefined} halo={haloGabung} sorot={sorotDesa} proyekUmum={proyekUmum} penandaBaru={penandaBaru} usulan={penandaUsulan} onUsulan={pilihUsulan} titikTetap={titikPelabuhan}
              fasilitasTerpilih={fasilitasId} focus={focus} menempatkan={menempatkan || ruasTunda !== null} onZona={id => pilihZona(id)} onFasilitas={id => pilihFasilitas(id, true)}
              onTitik={(lon, lat) => {
                if (ruasTunda) {
                  const u = ruasTunda.umum; setRuasTunda(null);
                  if (u) { const calon = { ...ruasTunda, umum: { ...u, lon2: lon, lat2: lat } }; const h = pasangUmum(calon, true); if (!h.ok) tolakDiPeta(calon, h, "peta", true); }
                  return;
                }
                setDraft(d => d ? { ...d, lon, lat } : d); setMenempatkan(false); if (window.matchMedia(SEMPIT).matches) kananRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
              }} />
          </div>
            {/* Legenda dan lapisan sebagai tempelan di sudut peta (bukan di dasar panel kiri): tampilan peta, legenda warna, zona pengaruh, dan pengaturan titik. */}
            <aside className="rs-lapis-peta" aria-label="Legenda dan lapisan peta" data-testid="legenda-lapisan">
              <fieldset className="rs-seg rs-tampil"><legend>Tampilan peta</legend>
                {([["skenario", "Dengan proyek"], ["dasar", "Tanpa proyek"], ["selisih", "Perubahan"]] as const).map(([k, l]) =>
                  <label key={k} className={tampilan === k ? "on" : ""}><input type="radio" name="tampilan" checked={tampilan === k} onChange={() => setTampilan(k)} />{l}</label>)}
              </fieldset>
              <Legenda tampilan={tampilan} warnaDesa={warnaDesa} adaRuas={proyekUmum.some(u => u.lon2 !== undefined)} desaHalo={ubah.zonaPengaruh} desaSorot={sorotDesa?.length ?? 0} />
              <details className="rs-lapis-buka" data-testid="lapisan-peta-wadah">
                <summary><Layers size={15} aria-hidden="true" /> Lapisan peta</summary>
                <Lapisan idp="peta" mode={modeTitik} setMode={setModeTitik} tampil={tampilFam} setTampil={setTampilFam} warna={warnaDesa} setWarna={setWarnaDesa} jumlah={jumlahFas} />
              </details>
            </aside>
          </div>
          {/* Satu baris status di bawah peta dengan tinggi tetap (tidak menggeser panggung): petunjuk, penempatan titik, penolakan, konfirmasi, desa terpilih, atau konteks peta. Tidak menimpa tombol 3D, lencana, zoom, atau atribusi. */}
          <div className="rs-konteks" data-testid="strip-konteks" data-zona={zona && !draft && !ringkasUbahMode ? "ya" : "tidak"} data-proyek={proyek.length > 0 ? "ya" : "tidak"}>
            {menempatkan || ruasTunda ? <div className="rs-strip rs-titik" data-testid="strip-titik">
              <p>{ruasTunda ? "Ketuk atau klik peta untuk menandai ujung kedua ruas jalan (titik pertama sudah dipilih)." : "Ketuk atau klik peta untuk menaruh titik proyek."}</p>
              <button type="button" className="rs-strip-tombol" onClick={() => { setMenempatkan(false); setRuasTunda(null); jagaFokus("peta"); }}>Batal</button></div>
              : tolakStrip ? <div className="rs-strip rs-tolak-strip" data-testid="strip-tolak">
                <p><b>Belum dipasang:</b> {tolakStrip.hasil.alasan[0]}</p>
                {tolakStrip.hasil.saranAnggaranMiliar !== undefined && <button type="button" className="rs-strip-tombol" data-testid="naikkan-anggaran-strip"
                  onClick={() => { aturAnggaran(tolakStrip.hasil.saranAnggaranMiliar!); gunaUlangTolak(tolakStrip); }}>Naikkan anggaran ke {rp(tolakStrip.hasil.saranAnggaranMiliar)} lalu pasang</button>}
                <button type="button" className="rs-tutup" aria-label="Tutup pesan penolakan" onClick={tutupTolak}><X size={16} aria-hidden="true" /></button></div>
              : info ? <div className="rs-strip rs-info" data-testid="strip-info">
                <p>{info}</p>
                {infoHasil && adaHasil ? <button type="button" className="rs-strip-tombol" data-testid="lihat-hasil" onClick={lihatHasil}>Lihat hasil ↓</button>
                  : zona && <button type="button" className="rs-strip-tombol rs-info-rincian" onClick={bukaRincian}>Lihat rincian ↓</button>}
                <button type="button" className="rs-tutup" aria-label="Sembunyikan pesan" onClick={() => { setInfo(""); jagaFokus("peta"); }}><X size={16} aria-hidden="true" /></button></div>
              : !zona && !draft && !petunjukTutup ? <div className="rs-strip rs-petunjuk" role="note" data-testid="strip-petunjuk">
                <p><b>Cara bermain</b> ① klik desa merah di peta · ② baca penyebab · ③ pasang proyek · ④ putar tahun</p>
                <button type="button" className="rs-tutup" aria-label="Tutup petunjuk cara bermain" data-testid="tutup-petunjuk" onClick={() => { setPetunjukTutup(true); jagaFokus("peta"); }}><X size={16} aria-hidden="true" /></button></div>
              : <>
                <div className="rs-strip rs-ctx" data-testid="strip-ctx">
                  <p>{ringkasUbahMode
                    ? <><b>Perubahan akibat {namaPerubahan}</b> · tahun {tahun}{tahun < (mulaiBerdampak ?? 0) ? `, mulai berdampak ${mulaiBerdampak}` : ""} · {kalimatDesaStrip}.</>
                    : <>Peta: <b>{p.label}</b>, {tahun}, {TAMPILAN_LABEL[tampilan]}. {zona ? <>Desa terpilih: <b>{zona.nama}</b>.</> : "Klik desa di peta untuk memilihnya."}</>}</p>
                  {proyek.length > 0 && <button type="button" className="rs-strip-tombol" data-testid="banding-peta" onClick={() => setTampilan(t => t === "selisih" ? "dasar" : t === "dasar" ? "skenario" : "selisih")}>
                    {tampilan === "selisih" ? "Lihat tanpa proyek" : tampilan === "dasar" ? "Lihat dengan proyek" : "Lihat perubahan"}</button>}
                </div>
                {zona && !draft && !ringkasUbahMode && <button type="button" className="rs-strip rs-dipilih" data-testid="strip-dipilih" onClick={bukaRincian}>{zona.nama} dipilih · Lihat rincian ↓</button>}</>}
          </div>
          <div className="rs-aksi-peta" data-testid="aksi-peta" role="group" aria-label="Aksi cepat">
            <label className="rs-kel-pilih"><span className="rs-sr">Jenis layanan</span>
              <select value={family} data-testid="pilih-keluarga" onChange={e => setFamily(e.target.value as Family)}>
                {urutKeluarga.map(f => { const g = thSkenario!.perKeluarga[f].gapRataPp; return <option key={f} value={f}>{FAMILY_PARAMS[f].label}{dataKel?.[f].dataKurang ? " (data kurang)" : ""}{g === null ? "" : ` · ${nf0.format(g)} poin`}</option>; })}
              </select></label>
            <button type="button" className="rs-ikon" aria-label="Urungkan" title="Urungkan (Ctrl+Z)" aria-keyshortcuts="Control+Z Meta+Z" onClick={urungkan} aria-disabled={!riwayat.lalu.length}><Undo2 size={16} aria-hidden="true" /></button>
            <button type="button" className="rs-ikon" aria-label="Ulangi" title="Ulangi (Ctrl+Shift+Z atau Ctrl+Y)" aria-keyshortcuts="Control+Shift+Z Control+Y Meta+Shift+Z" onClick={ulangi} aria-disabled={!riwayat.depan.length}><Redo2 size={16} aria-hidden="true" /></button>
            <button type="button" onClick={() => { setDraft(null); buatDraft(zona); }} className="rs-primer rs-proyek-peta">+ Proyek</button>
          </div>
          {sempit && setelanKendali}
          <details className="rs-lapisan-sempit" data-testid="lapisan-sempit-wadah">
            <summary><Layers size={16} aria-hidden="true" /> Lapisan peta
              <span className="rs-titik-ringkas" aria-hidden="true">{(modeTitik === "semua" ? FAMILIES.filter(f => tampilFam.has(f)) : [family]).map(f => <i key={f} style={{ background: FAMILY_COLOR[f] }} />)}</span></summary>
            <Lapisan idp="sempit" mode={modeTitik} setMode={setModeTitik} tampil={tampilFam} setTampil={setTampilFam} warna={warnaDesa} setWarna={setWarnaDesa} tampilan={tampilan} setTampilan={setTampilan} jumlah={jumlahFas} />
          </details>

          <div className="rs-bawah rs-kaca" data-ringkas={grafikBuka ? "tidak" : "ya"} data-testid="bilah-waktu">
            <div className="rs-bawah-isi" id="rs-lini-wadah">
              <LiniMasa tahunAwal={tahunAwal} horizon={HORIZON} tahun={tahun} onTahun={y => { setPlaying(false); setTahun(y); setInfo(""); }} playing={playing} reduksi={reduksi} onPlay={() => {
                if (reduksi) { setTahun(y => (y >= akhirTahun ? tahunAwal : y + 1)); return; }
                if (!playing && tahun >= akhirTahun) setTahun(tahunAwal);
                siar(playing ? "Waktu dijeda." : "Memutar waktu: ringkasan dibacakan tiap 5 tahun dan saat dijeda.");
                setPlaying(v => !v);
              }}
                gapDasar={timeline!.dasar.map(t => t.perKeluarga[family].gapRataPp)} gapSkenario={timeline!.tahun.map(t => t.perKeluarga[family].gapRataPp)}
                anggaran={timeline!.tahun.map(t => ({ terpakai: t.anggaran.terpakai, batas: t.anggaran.batas }))} peristiwa={peristiwa} labelKeluarga={p.label.toLowerCase()} />
            </div>
            <button type="button" className="rs-grafik-tombol" aria-expanded={grafikBuka} aria-controls="rs-lini-wadah" data-testid="toggle-grafik" title={grafikBuka ? "Sembunyikan grafik" : "Tampilkan grafik"} onClick={() => setGrafikBuka(v => !v)}>
              {grafikBuka ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}<span className="rs-grafik-teks">{grafikBuka ? "Sembunyikan grafik" : "Tampilkan grafik"}</span></button>
            {adaAwasAnggaran && <p className="rs-awas-anggaran" data-testid="awas-anggaran">⚠ Anggaran terlampaui pada {tahunLampau.join(", ")}: total biaya proyek melebihi batas {rp(thSkenario!.anggaran.batas)} per tahun. Naikkan anggaran, kecilkan proyek, atau geser tahun mulai.</p>}
          </div>
        </div>

        <aside className="rs-kanan rs-kaca" id="rs-kanan" aria-label="Rincian desa dan proyek" ref={kananRef} tabIndex={-1} data-buka={kananBuka}
          onWheel={() => { menungguHasil.current = false; }} onTouchMove={() => { menungguHasil.current = false; }} onKeyDown={() => { menungguHasil.current = false; }}>
          <button type="button" className="rs-ke-peta" onClick={() => petaRef.current?.scrollIntoView({ block: "start", behavior: reduksi ? "auto" : "smooth" })}>↑ Kembali ke peta</button>
          {adaHasil && !hasilDiAtas && <button type="button" className="rs-ke-hasil" data-testid="ke-hasil" onClick={() => gulirKeHasil(true)}><ArrowDown size={14} aria-hidden="true" /> Ke hasil proyek</button>}
          {adaHasil && hasilDiAtas && zona && !draft && <button type="button" className="rs-ke-hasil" data-testid="ke-desa" onClick={keRincianDesa}><ArrowDown size={14} aria-hidden="true" /> Ke rincian desa {zona.nama}</button>}
          {draft ? <PanelProyek ctx={ctx!} scn={scn!} draft={draft} fasilitasDekat={fasilitasDekat} menempatkan={menempatkan}
            onUbah={bag => setDraft(d => d ? { ...d, ...bag } : d)} onTempatkan={() => { if (!menempatkan && window.matchMedia(SEMPIT).matches) petaRef.current?.scrollIntoView({ block: "start", behavior: reduksi ? "auto" : "smooth" }); if (!menempatkan) siar("Ketuk atau klik peta untuk menaruh titik proyek."); setMenempatkan(m => !m); }} onPasang={pasang}
            onAlternatif={simpanAlt} onBatal={() => { setDraft(null); setMenempatkan(false); setTimeout(() => kananRef.current?.focus({ preventScroll: true }), 0); }} cariTapak={cariTapak} onPasangUmum={pasangUmum} onAturAnggaran={aturAnggaran} umumkan={siar} />
            : hasilDiAtas && blokHasil ? [blokHasil, blokDesa] : [blokDesa, blokHasil]}
          {(alt.A || alt.B) && <div className="rs-alt" data-testid="panel-alternatif">
            <h4>Alternatif A dan B</h4>
            {(["A", "B"] as const).map(l => alt[l] && <p key={l}><b>{l}</b> {alt[l]!.nama.replace(/^Alternatif \w/, "") || FAMILY_PARAMS[alt[l]!.family].label}: {rp(alt[l]!.biayaRpMiliar)}, relokasi {alt[l]!.relocatedHouseholds ?? "belum diketahui"} KK
              <button type="button" className="rs-ikon" aria-label={`Hapus alternatif ${l}`} onClick={() => setAlt(a => ({ ...a, [l]: undefined }))}><Trash2 size={13} aria-hidden="true" /></button></p>)}
            <div className="rs-baris">
              <label>Toleransi warga<KolomAngka min={0} value={tol.warga} onUbah={v => setTol(t => ({ ...t, warga: v }))} /></label>
              <label>Toleransi menit<KolomAngka min={0} step={0.01} value={tol.menit} onUbah={v => setTol(t => ({ ...t, menit: v }))} /></label>
            </div>
            {banding ? <HasilBanding banding={banding} tahun={tahunAwal + HORIZON - 1} tahunPratinjau={tahun} onPasang={label => pasangAlternatif(label)} /> : <p className="rs-ok">Simpan dua rancangan (A dan B) untuk membandingkan.</p>}
            {tolakAktif?.sumber === "alternatif" && tolakAktif.label && <PesanTolak idt="alternatif" t={tolakAktif.hasil}
              onNaik={() => { aturAnggaran(tolakAktif.hasil.saranAnggaranMiliar!); pasangAlternatif(tolakAktif.label!, tolakAktif.calon); }}
              onGeser={() => pasangAlternatif(tolakAktif.label!, { ...tolakAktif.calon, mulai: tolakAktif.hasil.saranMulaiTahun! })}
              onTutup={tutupTolak} />}
          </div>}
        </aside>
      </div>
    </div>

    <div className="rs-bawahpeta">
      <details className="rs-tabel">
        <summary><Table2 size={15} aria-hidden="true" /> Tabel pengganti peta: 40 desa dengan kesenjangan terbesar ({p.label.toLowerCase()}, {tahun})</summary>
        <div className="rs-gulung" tabIndex={0} role="region" aria-label="Tabel kesenjangan desa, dapat digulir"><table>
          <caption>Kesenjangan menurut desa; tombol memilih desa pada peta.</caption>
          <thead><tr><th scope="col">Desa</th><th scope="col">Kecamatan</th><th scope="col">Kesenjangan (poin persentase)</th><th scope="col">Penyebab</th></tr></thead>
          <tbody>{urutZona.map(z => { const zz = zonaNama(z.zoneId); return <tr key={z.zoneId}>
            <th scope="row"><button type="button" onClick={() => pilihZona(z.zoneId, true)}>{zz?.nama}</button></th><td>{zz?.kecamatan}</td>
            <td>{z.gapPp === null ? "—" : nf1.format(z.gapPp)}</td><td>{z.penyebab ? CAUSE_LABEL[z.penyebab.kode] ?? z.penyebab.kode : "—"}</td></tr>; })}</tbody>
        </table></div>
      </details>
      <p className="rs-foot">Batas: BIG. Fasilitas: Overture dan OpenStreetMap, kapasitas tidak tersedia sehingga memakai nilai bawaan asumsi. Penduduk per desa diestimasi.</p>
    </div>

    <Dialog buka={dialog === "rumus"} judul="Rumus dan parameter" onTutup={() => setDialog(d => d === "rumus" ? null : d)}><PanelRumus /></Dialog>
    <Dialog buka={dialog === "model"} judul="Kartu model" onTutup={() => setDialog(d => d === "model" ? null : d)}><PanelModel /></Dialog>
    <Dialog buka={dialog === "panduan"} judul="Panduan ruang simulasi" onTutup={() => setDialog(d => d === "panduan" ? null : d)}><PanelPanduan dunia={ctx?.world} /></Dialog>
  </section>;
}

function Dialog({ buka, judul, onTutup, children }: { buka: boolean; judul: string; onTutup: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (buka && !d.open) d.showModal();
    if (!buka && d.open) d.close();
  }, [buka]);
  return <dialog ref={ref} className="rs-dialog" aria-label={judul} onClose={onTutup} onClick={e => { if (e.target === ref.current) onTutup(); }}>
    <header><h3>{judul}</h3><button type="button" className="rs-ikon" aria-label="Tutup" onClick={onTutup}>×</button></header>
    {buka && children}
  </dialog>;
}
